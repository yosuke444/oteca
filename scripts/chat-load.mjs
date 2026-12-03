// チャット（企画者の指示）の負荷を手元の Worker で測る（1回の操作ごとの Worker・D1・DO）。node scripts/chat-load.mjs
// 結果は worker/LOAD.md の「チャット」の表の元にする
import { readFileSync } from 'node:fs';
import { LOCAL_ADMIN_KEY as ADMIN, api, pid, register, startWorker } from './worker-dev.mjs';

const PROTOCOL = Number(/PROTOCOL_VERSION = ([0-9]+);/.exec(readFileSync(new URL('../src/config/version.ts', import.meta.url), 'utf8'))[1]);
const w = await startWorker(8789);
const B = w.base;
const admin = (body) => api(B, '/admin/chat-test', { method: 'POST', admin: ADMIN, origin: null, body });
const out = {};
const add = (k, c) => {
  const o = (out[k] ??= { n: 0, d1Read: 0, d1Written: 0, doRequests: 0 });
  o.n += 1;
  o.d1Read += c.d1Read;
  o.d1Written += c.d1Written;
  o.doRequests += c.doRequests;
};
async function postRaw(u, body, file) {
  const fd = new FormData();
  fd.set('meta', JSON.stringify({ userId: u.id, token: u.token, v: PROTOCOL, ...body }));
  if (file) fd.set('file', new Blob([file]), 'f');
  const r = await fetch(`${B}/chat/post`, { method: 'POST', headers: { Origin: 'http://localhost:5173' }, body: fd });
  const n = (k) => Number(r.headers.get(k) ?? 0);
  return { json: await r.json(), count: { d1Read: n('x-d1-rows-read'), d1Written: n('x-d1-rows-written'), doRequests: n('x-do-requests') } };
}
try {
  const U = [];
  for (let i = 0; i < 6; i++) U.push(await register(B, pid(300 + i, 'f'), `n${i}`));
  // 3000件あるところで測る（30日で 300人 × 20件 × 30日 ＝ 18万件の時も、読む行は ほぼ同じ：索引と LIMIT）
  await admin({ op: 'seed', n: 3000, userId: U[5].id });
  const q = (u) => `userId=${u.id}&token=${u.token}&v=${PROTOCOL}`;
  const ids = [];
  for (let i = 0; i < 10; i++) {
    const u = U[i % 5];
    await admin({ op: 'cooldown', userId: u.id });
    const r = await postRaw(u, { text: `ふつうの ぶん ${i}${i % 3 === 0 ? ' @c' : ''}` });
    add('投稿（文）', r.count);
    ids.push(r.json.message.id);
  }
  const png = new Uint8Array(300 * 1024);
  png.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const fileMsgs = [];
  for (let i = 0; i < 5; i++) {
    await admin({ op: 'cooldown', userId: U[i].id });
    const r = await postRaw(U[i], { text: '', w: 100, h: 100 }, png);
    add('投稿（ファイル 300KB）', r.count);
    fileMsgs.push(r.json.message);
  }
  for (let i = 0; i < 10; i++) {
    await admin({ op: 'cooldown', userId: U[i % 5].id });
    add('返信', (await postRaw(U[i % 5], { text: `へんじ ${i}`, parent: ids[0] })).count);
  }
  for (let i = 0; i < 5; i++) {
    add('開く（一覧30件・自分の残り・見た印）', (await api(B, `/chat/list?${q(U[i])}&open=1`)).count);
    add('上にスクロール（古い30件）', (await api(B, `/chat/list?${q(U[i])}&before=${ids[0]}`)).count);
    add('返信欄を開く', (await api(B, `/chat/list?${q(U[i])}&parent=${ids[0]}`)).count);
    add('知らせの数（起動した時）', (await api(B, `/chat/unread?${q(U[i])}`)).count);
    add('グッド', (await api(B, '/chat/good', { method: 'POST', body: { userId: U[i].id, token: U[i].token, v: PROTOCOL, id: ids[1] } })).count);
    add('ファイルを読む（300KB）', (await api(B, `/chat/file?s=${fileMsgs[i].file.shard}&id=${fileMsgs[i].file.id}`)).count);
    add('出る時の「見た」', (await api(B, '/chat/seen', { method: 'POST', body: { userId: U[i].id, token: U[i].token, v: PROTOCOL, id: ids[9] } })).count);
  }
  for (let i = 0; i < 3; i++) add('通報', (await api(B, '/chat/report', { method: 'POST', body: { userId: U[i + 1].id, token: U[i + 1].token, v: PROTOCOL, id: ids[0] } })).count);
  // 30日で消す：今のものを ぜんぶ31日前にして消す（1件あたり）
  const before = (await admin({ op: 'count' })).json.messages;
  await admin({ op: 'age', days: 31 });
  const cl = await admin({ op: 'cleanup' });
  out['30日で消す（1件あたり）'] = { n: before, d1Read: cl.count.d1Read, d1Written: cl.count.d1Written, doRequests: 0 };
} finally {
  w.stop();
}
console.log('| 操作 | D1 の読み（1回） | D1 の書き（1回） | DO（1回） |');
console.log('|---|---|---|---|');
for (const [k, o] of Object.entries(out)) console.log(`| ${k} | ${(o.d1Read / o.n).toFixed(1)} | ${(o.d1Written / o.n).toFixed(1)} | ${(o.doRequests / o.n).toFixed(1)} |`);
