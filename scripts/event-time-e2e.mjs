// 特別対戦イベントの開始・終了の日時の確認とスクリーンショット。npm run dev（ポート 5175）と、手元の Worker（cd worker → npm run local）のまま
//   node scripts/event-time-e2e.mjs
// ① 開始前：付箋に開始の日時（文字が切れていない）。押しても開かない
// ④ 端末の時計を開始より後に進めても、サーバー（手元の Worker の /time）の時刻が開始前なら開かない
// ⑤ メニューを開いたまま、開始の時刻・終了の時刻をまたぐと、読み込み直さずに切りかわる（② 開始後は開ける ③ 終了後は出ない）
//   ⑤ は ?debug=1 のデバッグ画面の「イベントの じこく」（はじまる 10びょう まえ・おわる 10びょう まえ）で時刻をずらして試す
import { BASE, SIZES, launch, openPage } from './pw.mjs';

const problems = [];
const notes = [];
const browser = await launch();
const START = Date.parse('2026-12-08T15:30:00+09:00');
const WHEN = { hira: '12がつ 8にち 15:30から！', kanji: '2026年12月8日 15:30から！' };

/** セーブを用意してメニューを開く。deviceAhead：端末の時計を進めるミリ秒 */
async function start(size, { lang = 'hira', deviceAhead = 0 } = {}) {
  const p = await openPage(browser, size, '?debug=1');
  if (deviceAhead) {
    await p.page.context().addInitScript((off) => {
      const real = Date.now.bind(Date);
      Date.now = () => real() + off;
    }, deviceAhead);
  }
  await p.page.waitForTimeout(1500);
  await p.page.evaluate(async (lang) => {
    const cs = await import('/src/save/cookieStore.ts');
    const sd = await import('/src/save/saveData.ts');
    const cards = await import('/src/data/cards.ts');
    const d = sd.createDefaultSave();
    for (const c of cards.CARD_LIST) d.collection[c.no] = 9;
    d.tutorial = { done: true, gachaInviteShown: true, step: 0 };
    d.loginBonus.claimedAt = Date.now();
    d.settings.lang = lang;
    d.tipsSeen = 63;
    cs.persist({ jar: cs.browserCookieJar(), local: window.localStorage, secure: false }, d);
  }, lang);
  await p.page.goto(BASE + '?debug=1');
  await p.page.waitForTimeout(2000);
  await p.page.mouse.click(size.width / 2, size.height / 2);
  await p.page.locator('.stage .menu-scene').first().waitFor().catch(async (e) => {
    await p.page.screenshot({ path: 'screenshots/event_time_fail.png' });
    throw e;
  });
  return p;
}
const go = (page, r) => page.evaluate((r) => window.__otecaGo(r, null), r);
const phase = (page) => page.getByTestId('menu-event').getAttribute('data-phase', { timeout: 3000 }).catch(() => null);
const check = (ok, msg) => {
  if (!ok) problems.push(msg);
};

/** 付箋と日時の文字が、画面（ステージ）の中に収まって切れていないか */
async function fits(page) {
  return page.evaluate(() => {
    const stage = document.querySelector('.stage').getBoundingClientRect();
    const btn = document.querySelector('[data-testid="menu-event"]').getBoundingClientRect();
    const when = document.querySelector('[data-testid="menu-event-when"]');
    const w = when.getBoundingClientRect();
    const note = document.querySelector('.menu-scene__event-note').getBoundingClientRect();
    const inside = (r, o) => r.left >= o.left - 1 && r.right <= o.right + 1 && r.top >= o.top - 1 && r.bottom <= o.bottom + 1;
    return { text: when.textContent, overflow: when.scrollWidth > when.clientWidth + 1, inNote: inside(w, note), inStage: inside(btn, stage) };
  });
}

for (const size of SIZES) {
  const tag = size.name;
  for (const lang of ['hira', 'kanji']) {
    // ① ④ 端末の時計は開始の1日あと。サーバーの時刻（今日）は開始前
    const { page, errors } = await start(size, { lang, deviceAhead: START + 24 * 3600e3 - Date.now() });
    const synced = await page.evaluate(async () => {
      const c = await import('/src/online/serverClock.ts');
      await c.syncServerClock();
      return { synced: c.serverClockSynced(), now: c.serverNow(), device: Date.now() };
    });
    check(synced.synced, `${tag} ${lang} サーバーの時刻を聞けていない（手元の Worker は動いている？）`);
    check(synced.device > START && synced.now < START, `${tag} ${lang} ④ 端末の時計 ${new Date(synced.device).toISOString()}・サーバーの時刻 ${new Date(synced.now).toISOString()}`);
    await page.waitForTimeout(1500);
    check((await phase(page)) === 'before', `${tag} ${lang} ④ 端末の時計を進めても 開始前 のはず：${await phase(page)}`);
    const f = await fits(page);
    check(f.text === WHEN[lang], `${tag} ${lang} ① 日時の文字：${f.text}`);
    check(!f.overflow && f.inNote && f.inStage, `${tag} ${lang} ① 日時の文字が切れている：${JSON.stringify(f)}`);
    await page.screenshot({ path: `screenshots/event_time_${tag}_${lang}_before.png` });
    // 押せないボタン（aria-disabled）でも、押したことにして試す
    await page.getByTestId('menu-event').click({ force: true });
    await page.waitForTimeout(1200);
    check((await page.locator('.stage [data-testid="event-scene"]').count()) === 0 && (await page.locator('.stage .menu-scene').count()) === 1, `${tag} ${lang} ① 開始前に押したら開いた`);
    const errs = errors.filter((e) => !/favicon|ERR_CONNECTION|Failed to load resource/.test(e));
    if (errs.length) problems.push(`${tag} ${lang} エラー：${errs.slice(0, 3).join(' / ')}`);
    notes.push(`${tag} ${lang}：${f.text}`);
    await page.context().close();
  }

  // ⑤ メニューを開いたまま時刻をまたぐ（デバッグ画面の「イベントの じこく」）
  const { page, errors } = await start(size);
  await go(page, 'debug');
  await page.getByTestId('debug-event-before').click();
  await go(page, 'menu');
  await page.locator('.stage .menu-scene').first().waitFor();
  check((await phase(page)) === 'before', `${tag} ⑤ はじまる10秒前なのに ${await phase(page)}`);
  await page.waitForFunction(() => document.querySelector('[data-testid="menu-event"]')?.getAttribute('data-phase') === 'open', null, { timeout: 15000 }).catch(() => {});
  check((await phase(page)) === 'open', `${tag} ⑤② 開始の時刻をまたいでも開催中にならない：${await phase(page)}`);
  await page.screenshot({ path: `screenshots/event_time_${tag}_open.png` });
  await page.getByTestId('menu-event').click({ force: true });
  const opened = await page.locator('.stage [data-testid="event-scene"]').first().waitFor({ timeout: 5000 }).then(() => true, () => false);
  check(opened, `${tag} ② 開始の後に押しても開かない`);
  await go(page, 'debug');
  await page.getByTestId('debug-event-ending').click();
  await go(page, 'menu');
  await page.locator('.stage .menu-scene').first().waitFor();
  check((await phase(page)) === 'open', `${tag} ⑤ おわる10秒前なのに ${await phase(page)}`);
  await page.waitForFunction(() => !document.querySelector('[data-testid="menu-event"]'), null, { timeout: 15000 }).catch(() => {});
  check((await page.getByTestId('menu-event').count()) === 0, `${tag} ⑤③ 終了の時刻をまたいでも付箋が消えない`);
  await page.screenshot({ path: `screenshots/event_time_${tag}_after.png` });
  // もどす：今日（開始前）
  await go(page, 'debug');
  await page.getByTestId('debug-event-real').click();
  await go(page, 'menu');
  await page.locator('.stage .menu-scene').first().waitFor();
  check((await phase(page)) === 'before', `${tag} もどしたら開始前のはず：${await phase(page)}`);
  const errs = errors.filter((e) => !/favicon|ERR_CONNECTION|Failed to load resource/.test(e));
  if (errs.length) problems.push(`${tag} ⑤ エラー：${errs.slice(0, 3).join(' / ')}`);
  await page.context().close();
}

// 公開用ビルドの代わりに：?debug=1 が無い時は、デバッグの時刻の道具は使えない
{
  const p = await openPage(browser, SIZES[0], '');
  await p.page.waitForTimeout(1500);
  const allowed = await p.page.evaluate(async () => (await import('/src/online/serverClock.ts')).debugClockAllowed());
  check(allowed === false, '?debug=1 が無いのに時刻をずらせる');
  await p.page.context().close();
}

await browser.close();
console.log(notes.join('\n'));
console.log(problems.length ? problems.join('\n') : '問題なし');
