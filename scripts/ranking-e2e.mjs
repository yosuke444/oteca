// ランキング（企画者の指示）：全員を出す・トロフィのマーク・スクロールで続き の確認とスクショ。npm run dev（ポート 5175）のまま node scripts/ranking-e2e.mjs
// 手元の Worker を別に起動し（ポート 8788）、200人を入れる（10文字の名前・トロフィあり）。開く速さを測る。1280×720・844×390・390×844 でスクショ
import { chromium } from '@playwright/test';
import { BASE, SIZES } from './pw.mjs';
import { LOCAL_ADMIN_KEY as ADMIN, api, startWorker } from './worker-dev.mjs';

const problems = [];
const notes = [];
const check = (ok, msg) => !ok && problems.push(msg);
const w = await startWorker(8788);
const W = w.base;

// 10文字の名前（今の名前の上限は8文字なので、それより長い名前でも はみ出さないかを確かめる）
const TEN = ['じゅうもじの なまえだよ', 'ながいなまえのトロフィ', 'ＡＢＣＤＥＦＧＨＩＪ', 'おてあげマスター１０', 'トロフィあつめの名人'];
const names = Array.from({ length: 200 }, (_, i) => TEN[i % TEN.length].slice(0, 10) + (i < 5 ? '' : ''));
const trophies = Array.from({ length: 200 }, (_, i) => (i % 7 === 0 ? 3 : i % 5 === 0 ? 1 : i % 11 === 0 ? 12 : 0));
const seed = await api(W, '/admin/rank-test', { method: 'POST', admin: ADMIN, origin: null, body: { n: 200, days: 30, base: 730000000000000, names, trophies, trophyStart: 100 } });
check(seed.json?.ids?.length === 200, '200人を入れられない');

async function routeWorker(ctx) {
  await ctx.route('http://localhost:8787/**', (route) => route.fetch({ url: route.request().url().replace('http://localhost:8787', W) }).then((res) => route.fulfill({ response: res })).catch(() => route.abort().catch(() => {})));
  await ctx.routeWebSocket(/^ws:\/\/localhost:8787\//, (ws) => ws.close());
}

async function toMenu(page, size) {
  await page.goto(BASE + '?debug=1');
  await page.waitForTimeout(1200);
  for (let i = 0; i < 3; i++) {
    await page.evaluate(async () => {
      const cs = await import('/src/save/cookieStore.ts');
      const sd = await import('/src/save/saveData.ts');
      const d = sd.createDefaultSave();
      d.playerName = 'あお';
      d.tutorial = { done: true, gachaInviteShown: true, step: 0 };
      d.loginBonus.claimedAt = Date.now();
      d.tipsSeen = 63;
      d.updateNoticeSeen = true;
      cs.persist({ jar: cs.browserCookieJar(), local: window.localStorage, secure: false }, d);
      localStorage.setItem('oteca.push', JSON.stringify({ asked: 'no' }));
    });
    await page.goto(BASE + '?debug=1');
    await page.waitForTimeout(1500);
    await page.mouse.click(size.width / 2, size.height / 2);
    if (await page.locator('.stage .menu-scene').first().waitFor({ timeout: 8000 }).then(() => true, () => false)) return;
  }
  throw new Error('メニューが出ない');
}

const browser = await chromium.launch();
try {
  for (const size of [...SIZES, { name: '390x844', width: 390, height: 844 }]) {
    const portrait = size.width < size.height;
    const base = portrait ? SIZES[1] : size;
    for (const lang of ['hira', 'kanji']) {
      const ctx = await browser.newContext({ viewport: { width: base.width, height: base.height } });
      await routeWorker(ctx);
      const page = await ctx.newPage();
      await toMenu(page, base);
      if (lang === 'kanji') await page.evaluate(() => window.__otecaGo('settings', null)).then(() => page.locator('[data-testid]').first().waitFor());
      if (lang === 'kanji') {
        await page.getByText('日本語', { exact: true }).click();
        await page.waitForTimeout(300);
      }
      // 開く速さ（ランキングの画面を開いてから、1行目が出るまで）
      const t0 = Date.now();
      await page.evaluate(() => window.__otecaGo('ranking', null));
      await page.locator('[data-testid="ranking-row"]').first().waitFor({ timeout: 15000 });
      const openMs = Date.now() - t0;
      await page.waitForTimeout(600);
      if (size === SIZES[0]) notes.push(`${size.name} ${lang}：200人のランキングを開いてから最初の行が出るまで ${openMs}ms`);
      const first = await page.locator('[data-testid="ranking-row"]').count();
      // はみ出さない：名前は「…」になり、トロフィのマークは名前の欄の中に収まる
      const fit = await page.evaluate(() =>
        [...document.querySelectorAll('.ranking-table__name')].every((cell) => {
          const c = cell.getBoundingClientRect();
          const t = cell.querySelector('.ranking-trophy');
          if (!t) return true;
          const r = t.getBoundingClientRect();
          return r.right <= c.right + 1 && r.left >= c.left - 1;
        }),
      );
      check(fit, `${size.name} ${lang} トロフィのマークが名前の欄からはみ出している`);
      const marks = await page.evaluate(() => [...document.querySelectorAll('[data-testid="ranking-trophy"]')].map((t) => ({ n: Number(t.getAttribute('data-count')), text: t.textContent })));
      check(marks.length > 0 && marks.every((m) => (m.n >= 2 ? m.text === `×${m.n}` : m.text === '')), `${size.name} ${lang} ③④ トロフィのマークと数：${JSON.stringify(marks.slice(0, 5))}`);
      if (portrait) await page.setViewportSize({ width: size.width, height: size.height });
      await page.waitForTimeout(300);
      await page.screenshot({ path: `screenshots/ranking_${size.name}_${lang}.png` });
      if (portrait) await page.setViewportSize({ width: base.width, height: base.height });
      // ⑥ 下にスクロールすると続きが読み込まれる
      for (let i = 0; i < 12; i++) {
        await page.getByTestId('ranking-rows').evaluate((el) => (el.scrollTop = el.scrollHeight));
        await page.waitForTimeout(400);
      }
      const total = await page.locator('[data-testid="ranking-row"]').count();
      check(first === 100 && total >= 200, `${size.name} ${lang} ⑥ スクロールで続きが読み込まれる（${first} → ${total}）`);
      if (size === SIZES[0] && lang === 'hira') {
        await page.screenshot({ path: `screenshots/ranking_${size.name}_${lang}_bottom.png` });
        notes.push(`スクロールで読み込んだ後の行の数：${first} → ${total}`);
      }
      await ctx.close();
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
