// チャットのルール（企画者の指示）の確かめとスクショ。npm run dev（ポート 5175）のまま node scripts/chat-rules-e2e.mjs
// ⑤ ルールが開いて閉じられる ⑥ 言語の設定で文が切りかわる。両方の言語・1280×720・844×390・390×844 でスクショ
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
const shot = (page, tag, name) => page.screenshot({ path: `screenshots/chat_${tag}_${name}.png` });
void saveOf;
void admin;
void PROTOCOL;

const DICT = { hira: readFileSync('src/i18n/ja-hira.ts', 'utf8'), kanji: readFileSync('src/i18n/ja-kanji.ts', 'utf8') };
try {
  for (const size of [...SIZES, { name: '390x844', width: 390, height: 844 }]) {
    const tag = size.name;
    // 縦向きは「よこむきにしてね」が重なるので、横向きで開いてから縦にしてスクショだけ撮る
    const portrait = size.width < size.height;
    for (const lang of ['hira', 'kanji']) {
      const P = await person(portrait ? SIZES[1] : size, lang === 'hira' ? 'すずき' : '山田', lang === 'hira' ? 7 : 8, lang);
      await openChat(P.page);
      // ⑤ チャットのルールが開いて閉じられる
      await P.page.getByTestId('chat-rules').click();
      await P.page.getByTestId('chat-rules-text').waitFor();
      const lines = await P.page.locator('[data-testid="chat-rules-text"] p').allInnerTexts();
      // ⑥ 言語の設定で文が切りかわる（辞書の文そのまま）
      const first = lang === 'hira' ? 'ここは みんなで つかう ばしょ なので' : 'ここはみんなで使う場所なので';
      check(lines.length === 9 && lines[0].startsWith(first) && lines.every((l) => DICT[lang].includes(`'${l}'`)), `${tag} ${lang} ⑥ ルールの文：${lines.join('/')}`);
      // 文字が切れていない（ダイアログの中・画面の中に収まる）
      const fit = await P.page.evaluate(() => {
        const d = document.querySelector('.dialog')?.getBoundingClientRect();
        const t = document.querySelector('[data-testid="chat-rules-text"]').getBoundingClientRect();
        const st = document.querySelector('.stage').getBoundingClientRect();
        return !!d && t.bottom <= d.bottom + 1 && d.top >= st.top - 1 && d.bottom <= st.bottom + 1;
      });
      check(fit, `${tag} ${lang} ルールの文がダイアログ・画面からはみ出している`);
      // 足した文：ルールの下にある。入りきらない時はルールの中だけスクロールして、最後まで読める
      const more = await P.page.locator('[data-testid="chat-rules-more"] p').allInnerTexts();
      check(more.length === 2 && more[0] === (lang === 'hira' ? 'おくった メッセージは 1かげつで きえるから きを つけてね！' : '送ったメッセージは一か月で消えるから注意してね！'), `${tag} ${lang} 足した文：${more.join('/')}`);
      const scroll = await P.page.evaluate(() => {
        const box = document.querySelector('[data-testid="chat-rules-scroll"]');
        const scrolls = box.scrollHeight > box.clientHeight + 1;
        box.scrollTop = box.scrollHeight;
        const last = [...document.querySelectorAll('[data-testid="chat-rules-more"] p')].at(-1).getBoundingClientRect();
        const b = box.getBoundingClientRect();
        return { scrolls, lastVisible: last.bottom <= b.bottom + 1 && last.top >= b.top - 1, overflowX: box.scrollWidth > box.clientWidth + 1 };
      });
      check(scroll.lastVisible && !scroll.overflowX, `${tag} ${lang} 最後まで読めない：${JSON.stringify(scroll)}`);
      notes.push(`${tag} ${lang}：${scroll.scrolls ? 'ルールの中がスクロールする' : '全部が入っている'}`);
      if (portrait) await P.page.setViewportSize({ width: size.width, height: size.height });
      await P.page.waitForTimeout(400);
      await shot(P.page, tag, `rules_${lang}_end`);
      await P.page.evaluate(() => (document.querySelector('[data-testid="chat-rules-scroll"]').scrollTop = 0));
      await shot(P.page, tag, `rules_${lang}`);
      if (portrait) await P.page.setViewportSize({ width: SIZES[1].width, height: SIZES[1].height });
      await P.page.getByTestId('chat-rules-close').click();
      await P.page.waitForTimeout(400);
      check((await P.page.getByTestId('chat-rules-text').count()) === 0 && (await P.page.getByTestId('chat-input').count()) === 1, `${tag} ${lang} ⑤ 閉じるボタンで閉じる`);
      if (P.errors.length) problems.push(`${tag} ${lang} エラー：${P.errors.slice(0, 3).join(' / ')}`);
      await P.ctx.close();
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
