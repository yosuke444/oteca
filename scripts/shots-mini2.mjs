// ミニアップデート②の確認とスクリーンショット（1280×720・844×390）。npm run dev（ポート 5175）のまま node scripts/shots-mini2.mjs
// 新しい仕組みのカードが場に出ると解説が出る・1回見たら もう出ない（読み込み直しても）・同時に いくつもなら順に1つずつ
// LANG_UI=kanji で漢字
import { BASE, SIZES, launch, openPage } from './pw.mjs';
import { scanPage } from './layoutScan.mjs';

const NL = String.fromCharCode(10);
const problems = [];
const REDUCE = process.env.REDUCE === '1';
const KANJI = process.env.LANG_UI === 'kanji';
const browser = await launch();
const no = {};

async function start(size) {
  const p = await openPage(browser, size, '?debug=1&api=off');
  await p.page.waitForTimeout(1500);
  const nos = await p.page.evaluate(async ({ reduce, kanji }) => {
    const cs = await import('/src/save/cookieStore.ts');
    const sd = await import('/src/save/saveData.ts');
    const cards = await import('/src/data/cards.ts');
    const d = sd.createDefaultSave();
    for (const c of cards.CARD_LIST) d.collection[c.no] = 9;
    d.tutorial = { done: true, gachaInviteShown: true, step: 0 };
    d.loginBonus.claimedAt = Date.now();
    d.settings.reduceFx = reduce;
    // しくみの せつめい（ミニアップデート②）は見たことにする（この台本は演出を見るため）
    d.tipsSeen = 0;
    d.settings.lang = kanji ? 'kanji' : 'hira';
    cs.persist({ jar: cs.browserCookieJar(), local: window.localStorage, secure: false }, d);
    return Object.fromEntries(cards.CARD_LIST.map((c) => [c.id, c.no]));
  }, { reduce: REDUCE, kanji: KANJI });
  Object.assign(no, nos);
  await p.page.goto(BASE + '?debug=1&api=off');
  await p.page.waitForTimeout(2000);
  await p.page.mouse.click(size.width / 2, size.height / 2);
  await p.page.locator('.stage .menu-scene').first().waitFor();
  return p;
}

const go = (page, r, payload) => page.evaluate(([r, p]) => window.__otecaGo(r, p), [r, payload ?? null]);
const idle = (page) =>
  page.waitForFunction(() => document.querySelector('.stage .battle-board')?.getAttribute('data-state') !== 'busy', null, { timeout: 40000 }).then(() => page.waitForTimeout(250));

async function shot(page, name) {
  await page.screenshot({ path: `screenshots/mini2${REDUCE ? 'r' : ''}${KANJI ? 'k' : ''}_${name}.png` });
}
async function scan(page, tag, name) {
  for (const f of await scanPage(page)) problems.push(`${tag} ${name}：${f}`);
}

/** カードを ためす（ふたりで あやつる）で始める。a・b は { active, bench, hand }（カードの id） */
async function sandbox(page, a, b, dice) {
  await go(page, 'menu');
  await page.locator('.stage .menu-scene').first().waitFor();
  await page.waitForTimeout(400);
  const fill = (s) => ({ active: no[s.active], bench: (s.bench ?? []).map((x) => no[x]), hand: (s.hand ?? []).map((x) => no[x]), lasting: [], deck: Array(8).fill(no.oteage) });
  await page.evaluate(
    ({ p1, p2, dice }) => {
      window.__otecaGo('battle', { mode: 'local', decks: { p1: [1], p2: [1] }, names: { p1: '1P', p2: '2P' }, seed: 'mini1', me: 'p1', record: false, debug: true, sandbox: { p1, p2 }, forcedDice: dice });
    },
    { p1: fill(a), p2: fill(b), dice },
  );
  await page.locator('.stage .battle-board').first().waitFor();
  await idle(page);
}
const endTurn = (page) => page.locator('.stage .battle-end__btn').first().click();
const tapCard = (page, uid) => page.locator(`.stage [data-uid="${uid}"]`).first().click();
const actionBtn = (page, text) => page.locator('.battle-actionbar').getByRole('button', { name: text }).first().click();

/** 解説：しんじゅ（鏡）と そば（ベンチ攻撃）が場に → 鏡 → ベンチ攻撃 の順に1つずつ。もう一度 対戦しても出ない */
async function tips(page, tag) {
  await sandbox(page, { active: 'shinju' }, { active: 'soba' }, []);
  const seen = [];
  for (let i = 0; i < 2; i++) {
    const dlg = page.locator('.battle-tip').first();
    await dlg.waitFor({ timeout: 10000 });
    seen.push(await dlg.getAttribute('data-testid'));
    await page.waitForTimeout(300);
    await scan(page, tag, `tip${i}`);
    await shot(page, `${tag}_tip_${i}`);
    await page.getByTestId('tip-ok').click();
    // 次の解説に入れ替わるか、閉じるまで待つ
    await page.waitForFunction((was) => document.querySelector('.battle-tip')?.getAttribute('data-testid') !== was, seen[i]);
  }
  if (seen.join() !== 'tip-mirror,tip-bench') problems.push(`${tag} 解説の順：${seen.join()}`);
  await page.waitForTimeout(800);
  if (await page.locator('.battle-tip').count()) problems.push(`${tag} 3つめの解説が出た`);
  // 読み込み直して、もう一度 同じカードで対戦：出ない
  await page.goto(BASE + '?debug=1&api=off');
  await page.waitForTimeout(2000);
  await page.mouse.click(400, 300);
  await page.locator('.stage .menu-scene').first().waitFor();
  await sandbox(page, { active: 'shinju' }, { active: 'soba' }, []);
  await page.waitForTimeout(1500);
  if (await page.locator('.battle-tip').count()) problems.push(`${tag} 見た解説が また出た`);
}

try {
  for (const size of SIZES) {
    const tag = size.name;
    const { page, ctx, errors } = await start(size);
    const run = async (name, fn) => {
      if (process.env.ONLY && process.env.ONLY !== name) return;
      try {
        await fn();
      } catch (e) {
        problems.push(`${tag} ${name}：${String(e).split(NL).slice(0, 3).join(' ')}`);
        await shot(page, `${tag}_fail_${name}`).catch(() => {});
      }
    };
    await run('tips', () => tips(page, tag));
    for (const e of errors) problems.push(`${tag} コンソール：${e}`);
    await ctx.close();
  }
} finally {
  await browser.close();
}
console.log(problems.length ? `問題 ${problems.length}件${NL}${problems.join(NL)}` : '問題なし');
