// チャットのプッシュ通知（企画者の指示）の Worker の確かめ（scripts/worker-test.mjs から呼ぶ。手元の wrangler dev）。
// プッシュのサービスの代わりに、手元に受け取る係（http://localhost）を立てて、届いたものを端末の鍵で解いて確かめる。
// ② @c で オンの人に届く ③ 10分に1回・1人1日3回 ④ @ID はその人だけ ⑤ 同じ人あては まとめる ⑥ 表に出している人には送らない ⑧ オフで届かない ⑨ 届かない登録が消える
import { createDecipheriv, createECDH, hkdfSync } from 'node:crypto';
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { LOCAL_ADMIN_KEY as ADMIN, ORIGIN, PUSH_TEST_ID_WINDOW_MS, api, pid, register, sleep, until } from './worker-dev.mjs';

const PROTOCOL = Number(/PROTOCOL_VERSION = ([0-9]+);/.exec(readFileSync(new URL('../src/config/version.ts', import.meta.url), 'utf8'))[1]);
const b64u = (b) => Buffer.from(b).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

/** 端末の代わり：鍵を作り、届いたものを解く */
function device(base, path) {
  const ecdh = createECDH('prime256v1');
  ecdh.generateKeys();
  const auth = Buffer.from(Array.from({ length: 16 }, () => Math.floor(Math.random() * 256)));
  return {
    path,
    sub: { endpoint: `${base}/${path}`, keys: { p256dh: b64u(ecdh.getPublicKey()), auth: b64u(auth) } },
    decrypt(body) {
      const salt = body.subarray(0, 16);
      const idlen = body[20];
      const asPublic = body.subarray(21, 21 + idlen);
      const cipher = body.subarray(21 + idlen);
      const ikm = Buffer.from(hkdfSync('sha256', ecdh.computeSecret(asPublic), auth, Buffer.concat([Buffer.from('WebPush: info\0'), ecdh.getPublicKey(), asPublic]), 32));
      const cek = Buffer.from(hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16));
      const nonce = Buffer.from(hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12));
      const d = createDecipheriv('aes-128-gcm', cek, nonce);
      d.setAuthTag(cipher.subarray(cipher.length - 16));
      const plain = Buffer.concat([d.update(cipher.subarray(0, cipher.length - 16)), d.final()]);
      return JSON.parse(plain.subarray(0, plain.length - 1).toString('utf8'));
    },
  };
}

export async function pushChecks(B, check) {
  console.log('チャットのプッシュ通知（企画者の指示）');
  // プッシュのサービスの代わり
  const got = [];
  const goneSet = new Set();
  const server = createServer((req, res) => {
    const parts = [];
    req.on('data', (c) => parts.push(c));
    req.on('end', () => {
      const path = req.url.slice(1);
      got.push({ path, at: Date.now(), headers: req.headers, body: Buffer.concat(parts) });
      res.statusCode = goneSet.has(path) ? 410 : 201;
      res.end();
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://localhost:${server.address().port}`;
  const admin = (body) => api(B, '/admin/chat-test', { method: 'POST', admin: ADMIN, origin: null, body });
  const pushOp = (sub) => admin({ op: 'push', sub });
  const sub = (u, d, lang = 'hira') => api(B, '/push/subscribe', { method: 'POST', body: { userId: u.id, token: u.token, sub: d.sub, lang } });
  const post = async (u, text) => {
    await admin({ op: 'cooldown', userId: u.id });
    const fd = new FormData();
    fd.set('meta', JSON.stringify({ userId: u.id, token: u.token, v: PROTOCOL, text }));
    const r = await fetch(`${B}/chat/post`, { method: 'POST', headers: { Origin: ORIGIN }, body: fd });
    return r.json();
  };
  const to = (path) => got.filter((g) => g.path === path);
  const idOf = (u) => `@${u.id.slice(0, 5)}-${u.id.slice(5, 10)}-${u.id.slice(10)}`;

  try {
    const S = await register(B, pid(500, 'd'), 'おくりて');
    const U1 = await register(B, pid(501, 'd'), 'いち');
    const U2 = await register(B, pid(502, 'd'), 'に');
    const U3 = await register(B, pid(503, 'd'), 'さん');
    const U4 = await register(B, pid(504, 'd'), 'よん');
    const dS = device(base, 's');
    const d1 = device(base, 'u1');
    const d2a = device(base, 'u2a');
    const d2b = device(base, 'u2b');
    const d3 = device(base, 'u3');
    check('VAPID の公開の鍵を返す', (await api(B, '/push/key')).json?.key?.length > 80);
    const subs = [await sub(S, dS), await sub(U1, d1), await sub(U2, d2a, 'kanji'), await sub(U2, d2b, 'kanji'), await sub(U3, d3)];
    check('受け取りの登録（1人が いくつもの端末で）', subs.every((r) => r.status === 200), JSON.stringify(subs.map((r) => r.status)));
    const evil = await api(B, '/push/subscribe', { method: 'POST', body: { userId: U4.id, token: U4.token, sub: { endpoint: 'https://evil.example/x', keys: d1.sub.keys } } });
    const noAuth = await api(B, '/push/subscribe', { method: 'POST', body: { userId: U4.id, token: '0'.repeat(32), sub: device(base, 'x').sub } });
    check('プッシュのサービスでない送り先・token 違いは登録できない', evil.status === 400 && noAuth.status === 401);
    // U3 はゲームを開いて表に出している（届け係につないでいる）
    const ws = new WebSocket(`${B.replace(/^http/, 'ws')}/gift-link?userId=${U3.id}&token=${U3.token}`, { headers: { Origin: ORIGIN } });
    let wsOpen = false;
    const wsMsgs = [];
    ws.onopen = () => (wsOpen = true);
    ws.onmessage = (e) => wsMsgs.push(JSON.parse(String(e.data)));
    ws.onerror = () => {};
    await until(() => wsOpen, 8000);
    await pushOp('reset');

    // ② @c：オンの人（閉じている人）全員に届く。送った本人・⑥ 表に出している人・オフの人には届かない
    const m1 = await post(S, '@c あつまれ');
    await until(() => to('u1').length >= 1 && to('u2a').length >= 1 && to('u2b').length >= 1, 8000);
    await sleep(800);
    check('② @c で、オンにしている人に届く（1人が いくつもの端末でも）', to('u1').length === 1 && to('u2a').length === 1 && to('u2b').length === 1, JSON.stringify(got.map((g) => g.path)));
    check('② 送った本人には届かない', to('s').length === 0);
    check('⑥ ゲームを開いて表に出している人には、プッシュは送らない（ゲームの中の知らせは届く）', to('u3').length === 0 && wsMsgs.some((x) => x.t === 'chat' && x.m.id === m1.message.id));
    const p1 = d1.decrypt(to('u1')[0].body);
    const p2 = d2a.decrypt(to('u2a')[0].body);
    check('通知の文：名前と「みんなを よんでいるよ」（言語の設定ごと）。メッセージの文は入れない', p1.body === 'おくりてさんが チャットで みんなを よんでいるよ' && p2.body === 'おくりてさんがチャットでみんなを呼んでいるよ' && !JSON.stringify(p1).includes('あつまれ'), JSON.stringify([p1, p2]));
    check('プッシュのサービスには VAPID のしるしと暗号の印を付けて送る', /^vapid t=.+, k=.+/.test(to('u1')[0].headers.authorization) && to('u1')[0].headers['content-encoding'] === 'aes128gcm');

    // ③ @c のプッシュは全体で10分に1回まで（チャットの印は付く）
    const m2 = await post(S, '@c もういちど');
    await sleep(1500);
    check('③ 10分たっていない @c はプッシュを送らない', to('u1').length === 1);
    check('③ その @c も、チャットの中の印は今までどおり付く', wsMsgs.some((x) => x.t === 'chat' && x.m.id === m2.message.id && x.m.all === true));
    // 1人1日3回まで（10分の決まりを手で外して試す）
    for (let i = 0; i < 3; i++) {
      await pushOp('allow-all');
      await post(S, `@c ${i}`);
      await sleep(1200);
    }
    check('③ 1人1日3回を超えた @c は送らない（3回まで）', to('u1').length === 3, `${to('u1').length}`);

    // ④ @ID：その人だけ
    await pushOp('reset');
    const before = got.length;
    await post(S, `${idOf(U1)} たいせん しよう`);
    await until(() => got.length > before, 6000);
    await sleep(600);
    const after4 = got.slice(before);
    check('④ @ID で、その人だけに届く', after4.length === 1 && after4[0].path === 'u1' && d1.decrypt(after4[0].body).body === 'おくりてさんが チャットで あなたを よんでいるよ', JSON.stringify(after4.map((g) => g.path)));

    // ⑤ 同じ人あての @ID は まとめる（1分に1回。確かめでは間隔を3秒にしている）
    await sleep(PUSH_TEST_ID_WINDOW_MS + 300);
    const b5 = to('u1').length;
    const t5 = Date.now();
    for (const t of ['ひとつめ', 'ふたつめ', 'みっつめ']) await post(S, `${idOf(U1)} ${t}`);
    await sleep(PUSH_TEST_ID_WINDOW_MS + 2500);
    const got5 = to('u1').slice(b5);
    check(
      '⑤ 同じ人あての @ID は、間隔（本番は1分）に1回にまとまる（3つ送って、すぐ1回・間隔の後に1回）',
      got5.length === 2 && got5[1].at - got5[0].at >= PUSH_TEST_ID_WINDOW_MS - 600 && got5[0].at - t5 < 2500,
      JSON.stringify(got5.map((g) => g.at - t5)),
    );

    // ⑧ オフにすると届かない（その端末の登録を消す）
    const off = await api(B, '/push/unsubscribe', { method: 'POST', body: { userId: U2.id, token: U2.token, sub: { endpoint: d2a.sub.endpoint } } });
    const b8 = got.length;
    await post(S, `${idOf(U2)} オフの テスト`);
    await until(() => got.length > b8, 6000);
    await sleep(800);
    const g8 = got.slice(b8).map((g) => g.path);
    check('⑧ オフにした端末には届かない（ほかの端末には届く）', off.status === 200 && off.json.removed === 1 && g8.join() === 'u2b', JSON.stringify(g8));

    // ⑨ 届かなくなった登録（410）は消える
    goneSet.add('u2b');
    const subsBefore = (await admin({ op: 'count' })).json.pushSubs;
    await sleep(PUSH_TEST_ID_WINDOW_MS + 300);
    await post(S, `${idOf(U2)} とどかない`);
    await until(() => to('u2b').length >= 3, 6000);
    await sleep(800);
    const subsAfter = (await admin({ op: 'count' })).json.pushSubs;
    await sleep(PUSH_TEST_ID_WINDOW_MS + 300);
    const b9 = to('u2b').length;
    await post(S, `${idOf(U2)} もう いちど`);
    await sleep(2000);
    check('⑨ 届かなくなった登録（410）は消える（もう送らない）', subsAfter === subsBefore - 1 && to('u2b').length === b9, JSON.stringify({ subsBefore, subsAfter }));
    ws.close();
  } finally {
    server.close();
  }
}
