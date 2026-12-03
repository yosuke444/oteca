// チャットの「漢字 → ひらがな」（企画者の指示）の確認とスクショ。npm run dev（ポート 5175）のまま node scripts/chat-kana-e2e.mjs
// ① にほんごモードでは漢字が ひらがなになる ② 日本語モードでは変わらない ④ サーバーの文は変わらない ⑤ 辞書は2回目から読みこまない
// 日本語モードの人・チャットを開かない人は辞書を読まない。辞書の大きさ・読みこみの時間・1件を直す時間を測る
import { chromium } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { BASE, SIZES } from './pw.mjs';
import { LOCAL_ADMIN_KEY as ADMIN, api, startWorker } from './worker-dev.mjs';

const PROTOCOL = Number(/PROTOCOL_VERSION = ([0-9]+);/.exec(readFileSync(new URL('../src/config/version.ts', import.meta.url), 'utf8'))[1]);
const problems = [];
const notes = [];
const check = (ok, msg) => !ok && problems.push(msg);
const w = await startWorker(8788);
const W = w.base;
const admin = (body) => api(W, '/admin/chat-test', { method: 'POST', admin: ADMIN, origin: null, body });
const browser = await chromium.launch();

async function person(size, name, n, lang) {
  const ctx = await browser.newContext({ viewport: { width: size.width, height: size.height }, deviceScaleFactor: 1 });
  await ctx.route('http://localhost:8787/**', (route) => route.fetch({ url: route.request().url().replace('http://localhost:8787', W) }).then((res) => route.fulfill({ response: res })));
  await ctx.routeWebSocket(/^ws:\/\/localhost:8787\//, (ws) => {
    const server = new WebSocket(ws.url().replace('ws://localhost:8787', W.replace(/^http/, 'ws')), { headers: { Origin: 'http://localhost:5175' } });
    const queue = [];
    server.onopen = () => queue.splice(0).forEach((m) => server.send(m));
    server.onmessage = (e) => ws.send(String(e.data));
    server.onclose = () => ws.close();
    server.onerror = () => {};
    ws.onMessage((m) => (server.readyState === 1 ? server.send(m) : queue.push(m)));
    ws.onClose(() => server.close());
  });
  // 辞書のファイルを読みに行った回数（ページと Web Worker の両方。端末に保存したものから読んだ時は数えない）
  const dict = { net: 0 };
  ctx.on('request', (r) => r.url().includes('/dict/kuromoji/') && (dict.net += 1));
  const page = await ctx.newPage();
  page.setDefaultTimeout(30000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(BASE + '?debug=1');
  await page.waitForTimeout(1200);
  const id = `${n}${String(Date.now()).slice(-8)}${String(n).repeat(6)}`.slice(0, 15).replace(/^0/, '1');
  await page.evaluate(
    async ({ name, id, lang }) => {
      const cs = await import('/src/save/cookieStore.ts');
      const sd = await import('/src/save/saveData.ts');
      const d = sd.createDefaultSave();
      d.playerName = name;
      d.userId = id;
      d.settings.lang = lang;
      d.tutorial = { done: true, gachaInviteShown: true, step: 0 };
      d.loginBonus.claimedAt = Date.now();
      d.tipsSeen = 63;
      d.updateNoticeSeen = true;
      cs.persist({ jar: cs.browserCookieJar(), local: window.localStorage, secure: false }, d);
    },
    { name, id, lang },
  );
  const toMenu = async () => {
    await page.goto(BASE + '?debug=1');
    await page.waitForTimeout(1500);
    await page.mouse.click(size.width / 2, size.height / 2);
    await page.locator('.stage .menu-scene').first().waitFor();
  };
  await toMenu();
  return { ctx, page, errors, dict, toMenu };
}
const openChat = async (page) => {
  await page.getByTestId('menu-chat').click();
  await page.getByTestId('chat-input').waitFor({ timeout: 15000 });
};
const saveOf = (page) =>
  page.evaluate(async () => {
    const cs = await import('/src/save/cookieStore.ts');
    return cs.load({ jar: cs.browserCookieJar(), local: window.localStorage, secure: false });
  });
const stats = (page) => page.evaluate(async () => (await import('/src/chat/kanaClient.ts')).kanaStats);
const shot = (page, tag, name) => page.screenshot({ path: `screenshots/chat_kana_${tag}_${name}.png` });

const TEXT = '今日は先生と友達で遊んだ！ 明日も学校で対戦しよう。ゲーム機 ABC123 https://example.com/漢字 @c';

try {
  for (const size of SIZES) {
    const tag = size.name;
    const K = await person(size, '山田', 5, 'kanji');
    const H = await person(size, 'すずき', 6, 'hira');
    // チャットを開かない人は辞書を読まない
    await H.page.waitForTimeout(1500);
    check(H.dict.net === 0, `${tag} チャットを開かない人は辞書を読まない（${H.dict.net}）`);
    // 日本語モードの人：チャットを開いても辞書を読まない。文は送られたまま
    await openChat(K.page);
    const ks = await saveOf(K.page);
    await admin({ op: 'cooldown', userId: ks.userId });
    await K.page.getByTestId('chat-compose').getByTestId('chat-input').fill(TEXT);
    await K.page.getByTestId('chat-compose').getByTestId('chat-send').click();
    await K.page.waitForTimeout(1500);
    check(K.dict.net === 0, `${tag} ② 日本語モードの人は辞書を読まない（${K.dict.net}）`);
    const kText = await K.page.locator('.chat-msg__text').last().innerText();
    check(kText === TEXT, `${tag} ② 日本語モード：送られたままの文：${kText}`);
    // ④ サーバーの文は送られたまま
    const raw = (await api(W, `/chat/list?userId=${ks.userId}&token=${ks.ranking.token}&v=${PROTOCOL}`)).json.messages.at(-1);
    check(raw?.text === TEXT, `${tag} ④ サーバーに保存される文は変わらない：${raw?.text}`);
    // にほんごモードの人：初めてチャットを開いた時に辞書を読む。読み終わるまでは送られたまま → ひらがなに切りかわる
    if (tag === SIZES[0].name) await H.page.evaluate(async () => caches.delete('oteca-kana-dict-v1'));
    const t0 = Date.now();
    await openChat(H.page);
    const firstText = await H.page.locator('.chat-msg__text').last().innerText();
    const switched = await H.page
      .waitForFunction(() => [...document.querySelectorAll('.chat-msg__text')].at(-1)?.textContent?.startsWith('きょうは'), null, { timeout: 60000 })
      .then(() => true, () => false);
    const waitMs = Date.now() - t0;
    const hText = await H.page.locator('.chat-msg__text').last().innerText();
    check(switched, `${tag} ① にほんごモードでは漢字が ひらがなになる：${hText}`);
    check(firstText === TEXT || firstText === hText, `${tag} 読み終わるまでは送られたままの文：${firstText}`);
    // ③ カタカナ・英字・数字・URL・@ は そのまま。名前も そのまま
    check(hText.includes('ゲームき ABC123') && hText.includes('https://example.com/漢字') && hText.includes('@c'), `${tag} ③ カタカナ・英字・数字・URL・@c は そのまま：${hText}`);
    check((await H.page.locator('.chat-msg__name').last().innerText()) === '山田', `${tag} ③ 名前は そのまま`);
    const s1 = await stats(H.page);
    const firstNet = H.dict.net;
    notes.push(`${tag} 1回目：辞書のファイル ${s1.load?.files}こ・ネットから ${(s1.load?.netBytes / 1024 / 1024).toFixed(1)}MB（端末から ${s1.load?.fromCache}こ）・読みこみ ${s1.load?.fetchMs}ms・組み立て ${s1.load?.buildMs}ms・チャットを開いてから ひらがなになるまで ${waitMs}ms`);
    // 画面は止まらない：辞書を読んでいる間もスクロールや入力ができる（ここでは読み終えた後に入力できることだけ確かめる）
    await H.page.getByTestId('chat-compose').getByTestId('chat-input').fill('入力できる');
    check((await H.page.getByTestId('chat-compose').getByTestId('chat-input').inputValue()) === '入力できる', `${tag} 画面は止まらない`);
    await H.page.getByTestId('chat-compose').getByTestId('chat-input').fill('');
    await shot(H.page, tag, 'hira');
    await shot(K.page, tag, 'kanji');
    // ⑤ 2回目（読み込み直した後）：辞書はネットから読まない（端末に保存したものを使う）
    H.dict.net = 0;
    await H.toMenu();
    await openChat(H.page);
    await H.page.waitForFunction(() => [...document.querySelectorAll('.chat-msg__text')].at(-1)?.textContent?.startsWith('きょうは'), null, { timeout: 60000 }).catch(() => {});
    const s2 = await stats(H.page);
    check(H.dict.net === 0 && s2.load?.netBytes === 0 && s2.load?.fromCache === 12, `${tag} ⑤ 辞書は2回目から読みこまない（ネット ${H.dict.net}回・${s2.load?.netBytes}バイト・端末から ${s2.load?.fromCache}こ）`);
    notes.push(`${tag} 2回目：ネットから ${H.dict.net}回（1回目は ${firstNet}回）・端末から ${s2.load?.fromCache}こ・読みこみ ${s2.load?.fetchMs}ms・組み立て ${s2.load?.buildMs}ms`);
    // 1件を直す時間（Web Worker の中）：いろいろな文を20件
    const many = await H.page.evaluate(async () => {
      const k = await import('/src/chat/kanaClient.ts');
      const texts = Array.from({ length: 20 }, (_, i) => `${i}回目：今日は先生と友達で遊んだ。明日も学校で対戦しよう。山札と手札と海月と大海原。`);
      const t = performance.now();
      texts.forEach((x) => k.kanaOf(x));
      await new Promise((r) => {
        const tick = () => (texts.every((x) => k.kanaOf(x) !== x) ? r() : setTimeout(tick, 5));
        tick();
      });
      const conv = k.kanaStats.convMs.slice(-20);
      return { total: performance.now() - t, avg: conv.reduce((a, b) => a + b, 0) / conv.length, max: Math.max(...conv) };
    });
    notes.push(`${tag} 1件を直す時間（Web Worker の中・50字くらい）：平均 ${many.avg.toFixed(2)}ms・最大 ${many.max.toFixed(2)}ms（20件を頼んでから全部そろうまで ${many.total.toFixed(0)}ms）`);
    for (const p of [K, H]) {
      if (p.errors.length) problems.push(`${tag} エラー：${p.errors.slice(0, 3).join(' / ')}`);
      await p.ctx.close();
    }
  }
} catch (e) {
  problems.push(`とちゅうでエラー：${e?.stack ?? e}`);
} finally {
  await browser.close();
  w.stop();
}
console.log(notes.join('\n'));
console.log(problems.length ? problems.join('\n') : '問題なし');
