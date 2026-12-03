// ランキング（企画者の指示）：全員を出す・トロフィのマーク・続きを読む の Worker の確かめ（scripts/worker-test.mjs から呼ぶ）
// ① 7日以上遊んでいない人も出る ② のらない人・停止中の人は出ない ③④ トロフィの数（渡した記録から） ⑤ 端末の数は使わない ⑥ 続きを読む
import { createHash } from 'node:crypto';
import { LOCAL_ADMIN_KEY as ADMIN, api } from './worker-dev.mjs';

const key = (id) => createHash('sha256').update(id).digest('hex').slice(0, 12);

export async function rankingChecks(B, check, me) {
  console.log('ランキング：全員・トロフィ・続き（企画者の指示）');
  const seed = await api(B, '/admin/rank-test', {
    method: 'POST',
    admin: ADMIN,
    origin: null,
    body: { n: 200, days: 30, base: 720000000000000, names: ['じゅうもじの なまえだよ', 'トロフィ３こ'], trophies: [1, 3, 0], optOut: [5], suspend: [6], trophyStart: 5000 },
  });
  const ids = seed.json?.ids ?? [];
  check('（200人を入れた）', ids.length === 200, JSON.stringify(seed.json).slice(0, 200));
  const t0 = Date.now();
  const first = await api(B, '/ranking');
  const firstMs = Date.now() - t0;
  const all = [...first.json.top];
  let offset = all.length;
  let pages = 0;
  for (;;) {
    const pg = await api(B, `/ranking/page?offset=${offset}`);
    all.push(...pg.json.rows);
    offset += pg.json.rows.length;
    pages += 1;
    if (!pg.json.more || pages > 20) break;
  }
  const keys = all.map((r) => r.key);
  check('⑥ 最初は上位100人、続きは50人ずつ読める（重ならない・順位の順）', first.json.top.length === 100 && pages >= 2 && new Set(keys).size === keys.length && all.every((r, i) => i === 0 || r.rank >= all[i - 1].rank), JSON.stringify({ first: first.json.top.length, pages, n: all.length }));
  check('① 30日遊んでいない人も出る（入れた200人のうち、のらない人・停止中の人の2人を除いた198人）', ids.filter((id, i) => i !== 5 && i !== 6).every((id) => keys.includes(key(id))));
  check('② 「ランキングに のらない」の人と停止中の人は出ない', !keys.includes(key(ids[5])) && !keys.includes(key(ids[6])));
  const row = (i) => all.find((r) => r.key === key(ids[i]));
  check('③ トロフィを持っている人だけ数が付く（持っていない人は 0）', row(0)?.trophies === 1 && row(2)?.trophies === 0 && all.filter((r) => r.trophies > 0).length >= 2);
  check('④ 2つ以上なら その数（3）', row(1)?.trophies === 3 && row(1)?.name === 'トロフィ３こ');
  // ⑤ 端末からトロフィの数を送っても使わない（数えるのは Worker が渡した記録だけ）
  const rowOf = async (id) => {
    const list = [...(await api(B, '/ranking')).json.top];
    for (let o = list.length; ; ) {
      const pg = await api(B, `/ranking/page?offset=${o}`);
      list.push(...pg.json.rows);
      o += pg.json.rows.length;
      if (!pg.json.more) break;
    }
    return list.find((r) => r.key === key(id));
  };
  const before = (await rowOf(me.id))?.trophies;
  await api(B, '/profile', { method: 'POST', body: { userId: me.id, token: me.token, name: me.name, optIn: true, trophies: 99 } });
  await api(B, '/register', { method: 'POST', body: { userId: me.id, token: me.token, name: me.name, trophies: 99 } });
  const after = (await rowOf(me.id))?.trophies;
  check('⑤ 端末からトロフィの数をごまかして送っても、表示は変わらない', before !== undefined && after === before, JSON.stringify({ before, after }));
  // トロフィあげを渡したら、すぐ一覧に出る（写しを作り直す）
  await api(B, '/admin/trophy', { method: 'POST', admin: ADMIN, origin: null, body: { userId: ids[2], number: 6001 } });
  const given = (await api(B, '/ranking')).json.top.find((r) => r.key === key(ids[2]))?.trophies;
  check('トロフィあげを渡すと、すぐ一覧のマークに出る', given === 1, String(given));
  return { firstMs, total: all.length };
}
