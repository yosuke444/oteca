// チャット（企画者の指示）の Worker の確かめ（scripts/worker-test.mjs から呼ぶ。手元の wrangler dev・まっさらな D1）
// ①150字 ②NG ワード ③10秒（サーバー）④ファイルの量 ⑤中身で種類 ⑦@c・@ID の知らせ ⑧グッド ⑨返信 ⑩⑪一般の人の通報・削除・編集は無い ②③④⑤管理者だけが消せる ⑫30日 ⑬なりすまし ⑭停止中
import { LOCAL_ADMIN_KEY as ADMIN, ORIGIN, api, pid, register, sleep, until } from './worker-dev.mjs';
import { readFileSync } from 'node:fs';

const PROTOCOL = Number(/PROTOCOL_VERSION = ([0-9]+);/.exec(readFileSync(new URL('../src/config/version.ts', import.meta.url), 'utf8'))[1]);
const MB = 1024 * 1024;

/** 先頭が正しい種類のバイト列（大きさ n） */
function fileOf(kind, n) {
  const head = {
    jpg: [0xff, 0xd8, 0xff, 0xe0],
    png: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
    gif: [...'GIF89a'].map((c) => c.charCodeAt(0)),
    mp3: [...'ID3'].map((c) => c.charCodeAt(0)),
    mp4: [0, 0, 0, 0x18, ...'ftypisom'].map((c) => (typeof c === 'string' ? c.charCodeAt(0) : c)),
    svg: [...'<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'].map((c) => c.charCodeAt(0)),
  }[kind];
  const b = new Uint8Array(Math.max(n, head.length));
  for (let i = head.length; i < b.length; i++) b[i] = (i * 31) % 251;
  b.set(head);
  return b;
}

export async function chatChecks(B, check) {
  const admin = (body) => api(B, '/admin/chat-test', { method: 'POST', admin: ADMIN, origin: null, body });
  const post = async (u, body = {}, file = null, fileName = 'x.bin') => {
    const fd = new FormData();
    fd.set('meta', JSON.stringify({ userId: u.id, token: u.token, v: PROTOCOL, ...body }));
    if (file) fd.set('file', new Blob([file]), fileName);
    const r = await fetch(`${B}/chat/post`, { method: 'POST', headers: { Origin: ORIGIN }, body: fd });
    return { status: r.status, json: await r.json().catch(() => null) };
  };
  const send = async (u, text, extra = {}) => {
    await admin({ op: 'cooldown', userId: u.id });
    return post(u, { text, ...extra });
  };
  const call = (u, path, body) => api(B, path, { method: 'POST', body: { userId: u.id, token: u.token, v: PROTOCOL, ...body } });
  const list = (u, q = '') => api(B, `/chat/list?userId=${u.id}&token=${u.token}&v=${PROTOCOL}${q}`);
  const unread = async (u) => (await api(B, `/chat/unread?userId=${u.id}&token=${u.token}&v=${PROTOCOL}`)).json?.count;

  console.log('チャット（企画者の指示）');
  const U = [];
  for (let i = 0; i < 8; i++) U.push(await register(B, pid(900 + i, 'c'), `ちゃっと${i}`));
  const [A, Bo, C, D, E, F, G, H] = U;

  // 届け係（WebSocket）：B と C がつないでおく
  const sock = (u) => {
    const ws = new WebSocket(`${B.replace(/^http/, 'ws')}/gift-link?userId=${u.id}&token=${u.token}`, { headers: { Origin: ORIGIN } });
    const s = { ws, msgs: [], open: false };
    ws.onopen = () => (s.open = true);
    ws.onmessage = (e) => s.msgs.push(JSON.parse(String(e.data)));
    ws.onerror = () => {};
    return s;
  };
  const wsB = sock(Bo);
  const wsC = sock(C);
  await until(() => wsB.open && wsC.open, 8000);
  // 未読の数え始め（はじめて聞いた時は今までを数えない）
  await unread(Bo);
  await unread(C);

  // 古い版・token 違い
  check('古い版の端末は入れない（426）', (await api(B, `/chat/list?userId=${A.id}&token=${A.token}&v=${PROTOCOL - 1}`)).status === 426);
  check('token が違えば読めない（401）', (await api(B, `/chat/list?userId=${A.id}&token=${'0'.repeat(32)}&v=${PROTOCOL}`)).status === 401);

  // ① 150字
  check('① 150字は送れる', (await send(A, 'あ'.repeat(150))).status === 200);
  const long = await send(A, 'あ'.repeat(151));
  check('① 151字は送れない（サーバー）', long.status === 400 && long.json?.error === 'long', JSON.stringify(long));
  check('文もファイルも無いものは送れない', (await send(A, '   ')).json?.error === 'empty');

  // ② NG ワード
  const ngs = await Promise.all(['しね', 'シ・ネ', 'ｼﾈ', 'し ね', 'ＳＨＩＴ'].map(async (t, i) => (await send(U[i], `おまえ ${t}`)).json?.error));
  check('② NG ワード（書き方を変えたものも）は送れない（サーバー）', ngs.every((e) => e === 'ng'), JSON.stringify(ngs));

  // ③ 10秒（サーバー）：同時に2つ送っても1つだけ
  await admin({ op: 'cooldown', userId: D.id });
  const [p1, p2] = await Promise.all([post(D, { text: 'いち' }), post(D, { text: 'に' })]);
  const st = [p1.status, p2.status].sort();
  check('③ 10秒以内の2つ目は送れない（同時に送っても1つだけ。サーバー）', st[0] === 200 && st[1] === 429 && [p1, p2].find((x) => x.status === 429).json.wait > 0, JSON.stringify([p1, p2]));
  const third = await post(D, { text: 'さん' });
  check('③ 続けて送っても 429（残りの時間を返す）', third.status === 429 && third.json.wait > 0 && third.json.wait <= 10000);

  // ⑬ なりすまし：ほかの人の ID を送っても、token が合わなければ送れない。名前はサーバーの登録の名前
  await admin({ op: 'cooldown', userId: E.id });
  const fake = await post({ id: A.id, token: E.token }, { text: 'Aのふり' });
  check('⑬ 別人の ID と自分の token では送れない（401）', fake.status === 401);
  const named = await post(E, { text: 'なまえ', name: 'にせもの', userId2: A.id });
  check('⑬ 名前とIDはサーバーが決める（端末の名前は使わない）', named.status === 200 && named.json.message.userId === E.id && named.json.message.name === 'ちゃっと4');
  // 名前を変えても、昔のメッセージは昔の名前
  await api(B, '/profile', { method: 'POST', body: { userId: E.id, token: E.token, name: 'あたらしい', optIn: true } });
  const old = (await list(E)).json.messages.find((m) => m.id === named.json.message.id);
  check('送った時の名前のまま（あとで名前を変えても）', old?.name === 'ちゃっと4');

  // ⑤ 種類は中身で
  const svg = await send(F, '', {}).then(() => admin({ op: 'cooldown', userId: F.id })).then(() => post(F, { text: '' }, fileOf('svg', 100), 'cat.png'));
  check('⑤ 拡張子を png にした svg は送れない', svg.status === 400 && svg.json?.error === 'type', JSON.stringify(svg));
  await admin({ op: 'cooldown', userId: F.id });
  const fakeJpg = await post(F, {}, new TextEncoder().encode('<html><script>alert(1)</script></html>'), 'x.jpg');
  check('⑤ 拡張子を jpg にした html は送れない', fakeJpg.status === 400 && fakeJpg.json?.error === 'type');
  await admin({ op: 'cooldown', userId: F.id });
  const bigJpg = await post(F, {}, fileOf('jpg', MB + 1));
  check('jpg は 1MB まで（サーバー）', bigJpg.status === 400 && bigJpg.json?.error === 'size');
  await admin({ op: 'cooldown', userId: F.id });
  const gif = await post(F, { text: 'ファイルだけ でも' }, fileOf('gif', 2 * MB), 'a.mp3');
  check('⑤ 中身が gif なら名前が mp3 でも gif として受け取る', gif.status === 200 && gif.json.message.file.kind === 'gif', JSON.stringify(gif.json));
  const fr = await fetch(`${B}/chat/file?s=${gif.json.message.file.shard}&id=${gif.json.message.file.id}`, { headers: { Origin: ORIGIN } });
  const fb = new Uint8Array(await fr.arrayBuffer());
  const want = fileOf('gif', 2 * MB);
  check('ファイルを返す時は正しい Content-Type と nosniff（中身は同じ。2MB は分けて入れて戻す）', fr.status === 200 && fr.headers.get('content-type') === 'image/gif' && fr.headers.get('x-content-type-options') === 'nosniff' && fb.length === want.length && fb.every((x, i) => x === want[i]));
  await admin({ op: 'cooldown', userId: F.id });
  const fileOnly = await post(F, {}, fileOf('mp3', 1000));
  check('文なしで ファイルだけ送れる（mp3）', fileOnly.status === 200 && fileOnly.json.message.text === '' && fileOnly.json.message.file.kind === 'mp3');

  // ④ 1人1日 10ファイル・20MB、全体 100MB
  const G2 = await register(B, pid(950, 'c'), 'ふぁいる');
  let ok = 0;
  let last;
  for (let i = 0; i < 11; i++) {
    await admin({ op: 'cooldown', userId: G2.id });
    last = await post(G2, {}, fileOf('png', 1000));
    if (last.status === 200) ok += 1;
  }
  check('④ 1人1日10ファイルまで（11こ目は送れない）', ok === 10 && last.status === 429 && last.json?.error === 'full_user', JSON.stringify({ ok, last }));
  const G3 = await register(B, pid(951, 'c'), 'おおきい');
  ok = 0;
  for (let i = 0; i < 11; i++) {
    await admin({ op: 'cooldown', userId: G3.id });
    last = await post(G3, {}, fileOf('mp4', 2 * MB));
    if (last.status === 200) ok += 1;
  }
  check('④ 1人1日20MBまで（2MB × 10 で止まる）', ok === 10 && last.status === 429, JSON.stringify({ ok, last }));
  const sizes = (await list(G3, '&open=1')).json.me;
  check('自分の残り（開いた時）：ファイル10・20MB', sizes.files === 10 && sizes.bytes === 20 * MB, JSON.stringify(sizes));
  await admin({ op: 'day', bytes: 100 * MB - 1000 });
  await admin({ op: 'cooldown', userId: H.id });
  const allFull = await post(H, {}, fileOf('png', 2000));
  check('④ 全体1日100MBを超えると送れない（「きょうは もう ファイルを おくれません」）', allFull.status === 429 && allFull.json?.error === 'full_all');
  check('④ 量の上限で止まった時は、10秒も使わない（すぐ文を送れる）', (await post(H, { text: 'もじ' })).status === 200);
  await admin({ op: 'cooldown', userId: H.id });
  check('④ 全体の残りに入るファイルは送れる', (await post(H, {}, fileOf('png', 900))).status === 200);
  await admin({ op: 'day', bytes: 0 });

  // ⑦ @c は全員、@ID はその人だけ（知らせ）。リアルタイム（届け係）
  wsB.msgs.length = 0;
  wsC.msgs.length = 0;
  const allMsg = await send(A, '@c みんな あつまれ');
  const toB = await send(A, `@${Bo.id.slice(0, 5)}-${Bo.id.slice(5, 10)}-${Bo.id.slice(10)} だけに`);
  await until(() => wsB.msgs.length >= 2 && wsC.msgs.length >= 2, 5000);
  const gotB = wsB.msgs.filter((m) => m.t === 'chat');
  const gotC = wsC.msgs.filter((m) => m.t === 'chat');
  check('⑦ 新しいメッセージはつないでいる全員にすぐ届く（届け係の WebSocket）', gotB.some((m) => m.m.id === allMsg.json.message.id) && gotC.some((m) => m.m.id === toB.json.message.id));
  check('⑦ @c は全員あて・@ID はその人だけあて（知らせの宛先）', gotB.find((m) => m.m.id === allMsg.json.message.id)?.m.all === true && JSON.stringify(gotC.find((m) => m.m.id === toB.json.message.id)?.to) === JSON.stringify([Bo.id]));
  const ub = await unread(Bo);
  const uc = await unread(C);
  const ua = await unread(A);
  check('⑦ 閉じていた人：次に開いた時の知らせの数（B は @c と @B で2、C は @c だけで1、送った A は0）', ub === 2 && uc === 1 && ua === 0, JSON.stringify({ ub, uc, ua }));
  await list(Bo, '&open=1');
  check('チャットを開いたら、知らせは見たことになる', (await unread(Bo)) === 0);

  // ⑧ グッド
  const target = allMsg.json.message.id;
  const g1 = await call(Bo, '/chat/good', { id: target });
  const g2 = await call(C, '/chat/good', { id: target });
  const g3 = await call(Bo, '/chat/good', { id: target });
  check('⑧ グッドは1人1回（付ける → もう一度で取り消す）。数が出る', g1.json?.good === true && g1.json.goods === 1 && g2.json.goods === 2 && g3.json?.good === false && g3.json.goods === 1, JSON.stringify([g1.json, g2.json, g3.json]));
  const seenGood = (await list(C)).json.messages.find((m) => m.id === target);
  check('⑧ 読んだ時に、自分が付けたか・数が分かる', seenGood?.good === true && seenGood.goods === 1);

  // ⑨ 返信
  wsC.msgs.length = 0;
  const r1 = await send(Bo, 'へんじ 1', { parent: target });
  const r2 = await send(C, `へんじ 2 @${A.id}`, { parent: target });
  const rr = await send(D, 'へんじへの へんじ', { parent: r1.json.message.id });
  check('⑨ 返信できる。返信への返信は無い（404）', r1.status === 200 && r2.status === 200 && rr.status === 404);
  const th = (await list(A, `&parent=${target}`)).json;
  check('⑨ 返信欄で読める（親と返信。順番）', th.parent?.id === target && th.parent.replies === 2 && th.messages.map((m) => m.text).join('|') === `へんじ 1|へんじ 2 @${A.id}`, JSON.stringify(th).slice(0, 300));
  check('⑨ ふつうの一覧には返信は出ない（数だけ）', !(await list(A)).json.messages.some((m) => m.parent !== null));
  await until(() => wsC.msgs.some((m) => m.m?.id === r1.json.message.id), 4000);
  check('⑨ 返信もリアルタイムで届く（親の id 付き）', wsC.msgs.some((m) => m.m?.id === r1.json.message.id && m.m.parent === target));
  check('⑨ 返信の中の @ID も知らせになる', (await unread(A)) === 1);
  check('返信にも150字・NG の決まりが効く', (await send(D, 'い'.repeat(151), { parent: target })).json?.error === 'long' && (await send(D, 'しね', { parent: target })).json?.error === 'ng');

  // ⑩⑪ 通報・削除・編集の道は無い（企画者の指示で仕様を変えた。メッセージが消えるのは30日たった時だけ）
  const victims = [];
  for (let i = 0; i < 5; i++) victims.push((await send(A, `のこる メッセージ ${i}`)).json.message.id);
  const noRoutes = [];
  for (const path of ['/chat/report', '/chat/delete', '/chat/edit', '/chat/remove', '/chat/update']) {
    noRoutes.push((await call(Bo, path, { id: victims[0], text: 'かえた' })).status);
    noRoutes.push((await call(A, path, { id: victims[0], text: 'かえた' })).status);
  }
  check('⑩ 通報・削除・編集の道は無い（人のもの・自分のもの どちらも 404）', noRoutes.every((x) => x === 404), JSON.stringify(noRoutes));
  const still = (await list(G)).json.messages.find((m) => m.id === victims[0]);
  check('⑪ 何をしてもメッセージは そのまま（文・ファイルは残る。「けされました」も無い）', still?.text === 'のこる メッセージ 0' && still.deleted === false && (await list(G, `&parent=${target}`)).json.messages.length === 2);
  const fr2 = await fetch(`${B}/chat/file?s=${gif.json.message.file.shard}&id=${gif.json.message.file.id}`, { headers: { Origin: ORIGIN } });
  check('⑪ ファイルも30日たつまでは読める', fr2.status === 200);

  // 管理者だけが消せる（企画者の指示）：② 文とファイルを消して「けされました」・返信は残る ③ すぐ全員へ ④ 管理キー・管理の合言葉が無ければ消せない ⑤ かんりログ
  const adminDel = (id, headers = {}) => api(B, '/admin/chat-delete', { method: 'POST', origin: null, headers, body: { id } });
  const before4 = (await list(G)).json.messages.find((m) => m.id === victims[1]);
  const noKey = await adminDel(victims[1]);
  const userTry = await api(B, '/admin/chat-delete', { method: 'POST', body: { id: victims[1], userId: A.id, token: A.token } });
  const wrongKey = await api(B, '/admin/chat-delete', { method: 'POST', admin: 'nope', origin: null, body: { id: victims[1] }, headers: { 'CF-Connecting-IP': '203.0.113.77' } });
  const fakeSession = await adminDel(victims[1], { 'x-admin-session': 'ab'.repeat(32) });
  const after4 = (await list(G)).json.messages.find((m) => m.id === victims[1]);
  check('④ 管理キー・管理の合言葉なしで Worker の消す処理を直接呼んでも消せない（401）', [noKey, userTry, wrongKey, fakeSession].every((r) => r.status === 401) && after4.deleted === false && after4.text === before4.text, JSON.stringify([noKey.status, userTry.status, wrongKey.status, fakeSession.status]));
  // 管理画面と同じ：パスワードで入って、管理の合言葉で消す（返信が2つある親を消す）
  const login = await api(B, '/admin-login', { method: 'POST', body: { password: ADMIN }, headers: { 'CF-Connecting-IP': '203.0.113.78' } });
  const sessionH = { 'x-admin-session': login.json?.session ?? '' };
  wsB.msgs.length = 0;
  const gifMsg = gif.json.message;
  const d1 = await adminDel(target, sessionH);
  const d2 = await adminDel(gifMsg.id, sessionH);
  const replyOfTarget = (await list(G, `&parent=${target}`)).json.messages[0];
  const d3 = await adminDel(replyOfTarget.id, sessionH);
  const gone = (await list(G)).json.messages.find((m) => m.id === target);
  const th2 = (await list(G, `&parent=${target}`)).json;
  check('② 管理者が消すと文とファイルが消えて「けされました」（deleted）。返信欄は残って見られる', d1.status === 200 && gone?.deleted === true && gone.text === '' && gone.file === null && th2.parent?.deleted === true && th2.messages.length === 2, JSON.stringify({ d1: d1.status, gone, n: th2.messages?.length }));
  check('② 返信を消した時も同じ（返信は「けされました」になって残る）', d3.status === 200 && th2.messages.find((m) => m.id === replyOfTarget.id)?.deleted === true && th2.messages.find((m) => m.id === replyOfTarget.id)?.text === '');
  const fileGone = await fetch(`${B}/chat/file?s=${gifMsg.file.shard}&id=${gifMsg.file.id}`, { headers: { Origin: ORIGIN } });
  check('② 消したメッセージのファイルも消える（404）', d2.status === 200 && fileGone.status === 404);
  await until(() => wsB.msgs.filter((m) => m.t === 'chat-del').length >= 3, 4000);
  const dels = wsB.msgs.filter((m) => m.t === 'chat-del');
  check('③ 消したことは開いている全員にすぐ届く（返信は親の id 付き）', dels.some((m) => m.id === target && m.parent === null) && dels.some((m) => m.id === replyOfTarget.id && m.parent === target));
  check('消したメッセージにはグッド・新しい返信は付けられない（見るだけ）', (await call(C, '/chat/good', { id: target })).status === 409 && (await send(C, 'まだ？', { parent: target })).status === 409);
  const logs = (await api(B, '/admin/log', { method: 'POST', origin: null, headers: sessionH, body: { page: 0 } })).json.rows.filter((r) => r.action === 'chat-delete');
  const lg = logs.find((r) => JSON.parse(r.detail).msgId === target);
  check('⑤ かんりログに記録が残る（どのメッセージ・送り主のID・消した日時）', logs.length === 3 && lg?.target === A.id && Math.abs(lg.at - Date.now()) < 60_000 && typeof JSON.parse(lg.detail).sentAt === 'number' && JSON.parse(logs.find((r) => JSON.parse(r.detail).msgId === replyOfTarget.id).detail).parent === target, JSON.stringify(logs));
  check('もう一度消しても記録は増えない', (await adminDel(target, sessionH)).json?.already === true && (await api(B, '/admin/log', { method: 'POST', origin: null, headers: sessionH, body: { page: 0 } })).json.rows.filter((r) => r.action === 'chat-delete').length === 3);
  check('一般の人の道で消す・直すことは今までどおりできない（404）', (await call(A, '/chat/delete', { id: victims[2] })).status === 404 && (await call(A, '/chat/edit', { id: victims[2], text: 'x' })).status === 404);

  // ⑭ 停止中は読めるが書けない
  await api(B, '/admin/suspend', { method: 'POST', admin: ADMIN, origin: null, body: { userId: H.id, days: 7, reason: '' } });
  await admin({ op: 'cooldown', userId: H.id });
  const sp = await post(H, { text: 'かけない' });
  const sl = await list(H, '&open=1');
  check('⑭ 停止中は書けない（投稿・グッド 403）が、読める', sp.status === 403 && (await call(H, '/chat/good', { id: victims[4] })).status === 403 && sl.status === 200 && sl.json.me.suspended !== null);
  await api(B, '/admin/unsuspend', { method: 'POST', admin: ADMIN, origin: null, body: { userId: H.id } });

  // ⑫ 30日たったメッセージとファイルが消える（返信・グッド・通報の記録・知らせも）
  const before = (await admin({ op: 'count' })).json;
  // 今までのものを ぜんぶ31日前にする → 古い親への新しい返信（親といっしょに消える）→ 新しいメッセージ（残る）
  await admin({ op: 'age', days: 31 });
  await admin({ op: 'cooldown', userId: G.id });
  const lateReply = await post(G, { text: 'ふるい おやへ', parent: victims[4] });
  const young = await send(G, 'あたらしい');
  const cl = await admin({ op: 'cleanup' });
  const left = (await admin({ op: 'count' })).json;
  const remain = (await list(A)).json.messages;
  check(
    '⑫ 30日たったメッセージ・返信・グッド・知らせ・ファイルが消える（新しいものは残る）',
    cl.json.messages > 0 && left.goods === 0 && left.mentions === 0 && remain.length >= 1 && remain.every((m) => m.at > Date.now() - 30 * 86400e3) && remain.length === 1 && remain[0].id === young.json.message.id && lateReply.status === 200 && left.messages === 1 && left.fileParts === 0,
    JSON.stringify({ cl: cl.json, before, left, remain: remain.map((m) => m.text) }),
  );
  const oldFile = await fetch(`${B}/chat/file?s=${fileOnly.json.message.file.shard}&id=${fileOnly.json.message.file.id}`, { headers: { Origin: ORIGIN } });
  check('⑫ 消えたファイルは返さない（404）', oldFile.status === 404);

  // 無料枠を守る：投稿が多すぎる日は止まる・開いた回数が多い日は読む量を減らす
  await admin({ op: 'day', posts: 15000, opens: 15000 });
  await admin({ op: 'cooldown', userId: G.id });
  const busy = await post(G, { text: 'こんでる' });
  const lite = (await list(G, '&open=1')).json;
  check('無料枠を守る：全体の投稿が1日の上限になったら送れない・開いた回数が多い日は読む量を減らす（lite）', busy.status === 503 && lite.lite === true && lite.me.busy === true);
  await admin({ op: 'day', posts: 0, opens: 0 });

  wsB.ws.close();
  wsC.ws.close();
  await sleep(100);
}
