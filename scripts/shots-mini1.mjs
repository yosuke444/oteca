// ミニアップデート①の確認とスクリーンショット（1280×720・844×390）。npm run dev（ポート 5175）のまま node scripts/shots-mini1.mjs
// - 交代は1ターンに1回まで（2回目は「こうたい ずみ」の印と一言）
// - 新しい仕組みの演出：鏡を張る・張っている間（数字）・鏡で返す／ベンチへの弾幕／裏から表（煙）／出目が1に／攻撃力アップ
// - シノビの裏向き（持ち主には「うらむき」、相手には裏だけ）・新カードの「くわしく」
// ONLY=名前 で1つの場面だけ。REDUCE=1 で「演出をへらす」。LANG_UI=kanji で漢字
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
    d.tipsSeen = 63;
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
  await page.screenshot({ path: `screenshots/mini1${REDUCE ? 'r' : ''}${KANJI ? 'k' : ''}_${name}.png` });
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

/** 1. 交代は1ターンに1回まで */
async function swapLimit(page, tag) {
  await sandbox(page, { active: 'oteage', bench: ['mitsume', 'otesage'] }, { active: 'mutsuashi' }, []);
  await tapCard(page, 'p1-1');
  await actionBtn(page, KANJI ? '交代' : 'こうたい');
  await page.locator('.dialog').getByRole('button', { name: KANJI ? '交代する' : 'こうたい する' }).click();
  await idle(page);
  const marks = await page.locator('.swap-done').count();
  if (marks !== 2) problems.push(`${tag} 交代したあと「こうたい ずみ」が ${marks} こ（2こ のはず）`);
  await tapCard(page, 'p1-2');
  await page.waitForTimeout(250);
  const toast = await page.locator('.battle-toast').first().textContent().catch(() => '');
  if (!toast?.includes(KANJI ? '交代はこのターンもうできません' : 'こうたいは このターン もう できないよ')) problems.push(`${tag} 2回目の交代の一言が出ない：${toast}`);
  await scan(page, tag, 'swap');
  await shot(page, `${tag}_01_swap_limit`);
}

/** 2〜3. 鏡を張る・張っている間・鏡で返す */
async function mirror(page, tag) {
  await sandbox(page, { active: 'shinju', bench: ['oteage'] }, { active: 'otesage', bench: ['oteage'] }, [1, 4]);
  await endTurn(page);
  await page.waitForSelector('.fx-glint', { timeout: 15000 });
  await page.waitForTimeout(200);
  await shot(page, `${tag}_02_mirror_set`);
  await page.waitForSelector('[data-testid="mirror-count"]', { timeout: 15000 });
  const n1 = await page.locator('.mirror-count__num:not(.mirror-count__num--old)').first().textContent();
  await idle(page);
  await page.waitForTimeout(500);
  const n2 = await page.locator('.mirror-count__num:not(.mirror-count__num--old)').first().textContent();
  if (n2 !== '1') problems.push(`${tag} 相手のターンの鏡の残りが ${n2}（1 のはず。張った時は ${n1}）`);
  await scan(page, tag, 'mirror');
  await shot(page, `${tag}_03_mirror_on`);
  await endTurn(page);
  await page.waitForSelector('.fx-reflect-num', { timeout: 20000 });
  await page.waitForTimeout(REDUCE ? 150 : 330);
  await shot(page, `${tag}_04_mirror_reflect`);
  await idle(page);
  if (await page.getByTestId('mirror-count').count()) problems.push(`${tag} 鏡が消えても数字が残っている`);
  await shot(page, `${tag}_05_mirror_after`);
}

/** 4. ベンチへのダメージ（ぎゅうにく・2体なら選ぶ） */
async function benchShot(page, tag) {
  await sandbox(page, { active: 'gyuniku' }, { active: 'oteage', bench: ['mitsume', 'otesage'] }, [5]);
  await endTurn(page);
  await page.getByTestId('choose-panel').waitFor({ timeout: 20000 });
  await page.waitForTimeout(300);
  await scan(page, tag, 'bench_choose');
  await shot(page, `${tag}_06_bench_choose`);
  await page.getByTestId('choose-card').nth(1).click();
  await page.locator('.dialog').getByRole('button', { name: KANJI ? '決定' : 'けってい' }).click();
  await page.waitForSelector('.fx-bullet:not(.fx-bullet--mote)', { timeout: 15000 });
  await page.waitForTimeout(120);
  await shot(page, `${tag}_07_bench_barrage`);
  await idle(page);
  const hp = await page.locator('.stage [data-uid="p2-2"] .battle-card__hpnum').first().textContent();
  if (hp !== '40/60') problems.push(`${tag} ベンチのおてさげの HP が ${hp}（40/60 のはず）`);
}

/** 5. シノビ → 相手には裏 → ダメージで表に（煙） */
async function shinobi(page, tag) {
  await sandbox(page, { active: 'oteage', hand: ['shinobi', 'mitsume', 'otesage'] }, { active: 'soba' }, [6, 1]);
  await tapCard(page, 'p1-1');
  await actionBtn(page, KANJI ? '使う' : 'つかう');
  await page.getByTestId('choose-panel').waitFor({ timeout: 15000 });
  await page.getByTestId('choose-card').first().click();
  await page.locator('.dialog').getByRole('button', { name: KANJI ? '決定' : 'けってい' }).click();
  await idle(page);
  if (!(await page.locator('.face-down-mark').count())) problems.push(`${tag} 持ち主に「うらむき」の印が出ない`);
  await scan(page, tag, 'shinobi_owner');
  await shot(page, `${tag}_08_shinobi_owner`);
  await endTurn(page);
  await idle(page);
  // ふたりで あやつる：いまは 2P が下（相手のカードは裏）
  const hidden = await page.getByTestId('hidden-card').count();
  if (hidden !== 1) problems.push(`${tag} 相手の画面で裏向きのカードが ${hidden} まい（1まい のはず）`);
  const leaked = await page.locator('.stage .battle-slot--opp .battle-card__name', { hasText: KANJI ? 'みつめ' : 'みつめ' }).count();
  if (leaked) problems.push(`${tag} 相手の画面で裏向きのカードの名前が見えている`);
  await shot(page, `${tag}_09_shinobi_opp`);
  await endTurn(page);
  await page.waitForSelector('.fx-smoke-puff', { timeout: 20000 });
  await page.waitForTimeout(260);
  await shot(page, `${tag}_10_reveal_smoke`);
  await idle(page);
  await page.waitForTimeout(900);
  if (await page.getByTestId('hidden-card').count()) problems.push(`${tag} ダメージを受けても裏のまま`);
  await shot(page, `${tag}_11_reveal_after`);
}

/** 6. しょくけん：目が1に */
async function shokuken(page, tag) {
  await sandbox(page, { active: 'mitsume', hand: ['shokuken'] }, { active: 'mutsuashi' }, [6]);
  await tapCard(page, 'p1-1');
  await actionBtn(page, KANJI ? '使う' : 'つかう');
  await idle(page);
  if (!(await page.getByTestId('die-forced').count())) problems.push(`${tag} サイコロおきばに「めが 1に なる」が出ない`);
  await scan(page, tag, 'shokuken');
  await shot(page, `${tag}_12_shokuken_mark`);
  await endTurn(page);
  await page.waitForSelector('.fx-die-glow', { timeout: 20000 });
  await page.waitForTimeout(REDUCE ? 200 : 520);
  await shot(page, `${tag}_13_die_glow`);
  await idle(page);
}

/** 7. さむらい：剣を研ぐ → 赤いオーラ → 攻撃+30 のバッジ */
async function samurai(page, tag) {
  await sandbox(page, { active: 'samurai' }, { active: 'mutsuashi' }, [1, 1, 2]);
  await endTurn(page);
  await page.waitForSelector('.fx-sword', { timeout: 20000 });
  await page.waitForTimeout(450);
  await shot(page, `${tag}_14_sharpen`);
  await page.waitForSelector('.fx-aura', { timeout: 20000 });
  await page.waitForTimeout(120);
  await shot(page, `${tag}_15_aura`);
  await idle(page);
  await endTurn(page);
  await idle(page);
  await endTurn(page);
  await idle(page);
  const badge = await page.getByTestId('power-badge').first().textContent();
  if (!badge?.includes('60')) problems.push(`${tag} 2回使ったあとの攻撃力のバッジ：${badge}`);
  await scan(page, tag, 'samurai');
  await shot(page, `${tag}_16_power_badge`);
}

/** 新カードの「くわしく」（デッキへんしゅう） */
async function details(page, tag) {
  await go(page, 'deck');
  await page.locator('.stage .list-panel').first().waitFor();
  await page.waitForTimeout(500);
  const names = ['チーズ', 'ぎゅうにく', 'すーぷ', 'ほっとどっぐ', 'しょくけん', 'しんじゅ', 'しゃーく', 'そうなん', '海月', 'リサイクル', 'そば', 'はなび', 'たぬき', 'さむらい', 'シノビ'];
  for (const [i, card] of names.entries()) {
    let tile = page.locator('.list-panel .card-mini', { hasText: card }).first();
    if (!(await tile.count())) {
      await page.getByTestId('deck-filter-super').click().catch(() => {});
      tile = page.locator('.list-panel .card-mini', { hasText: card }).first();
    }
    if (!(await tile.count())) {
      problems.push(`${tag} デッキへんしゅうに ${card} が無い`);
      continue;
    }
    await tile.scrollIntoViewIfNeeded();
    await tile.click({ button: 'right' });
    await page.locator('.dialog .card-detail').first().waitFor();
    await page.waitForTimeout(300);
    await scan(page, tag, `detail_${i}`);
    await shot(page, `${tag}_20_detail_${String(49 + i)}`);
    await page.locator('.dialog').getByRole('button', { name: KANJI ? '閉じる' : 'とじる' }).first().click();
    await page.locator('.dialog').first().waitFor({ state: 'detached' }).catch(() => {});
    await page.waitForTimeout(150);
  }
}

/** 対戦中のカードの技表（短い書き方が収まるか） */
async function faces(page, tag) {
  await sandbox(page, { active: 'cheese', bench: ['soup', 'shark'], hand: ['tanuki', 'samurai', 'gyuniku', 'shinju'] }, { active: 'soba', bench: ['hanabi', 'kurage'] }, []);
  await scan(page, tag, 'faces');
  await shot(page, `${tag}_21_faces`);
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
    await run('swap', () => swapLimit(page, tag));
    await run('mirror', () => mirror(page, tag));
    await run('bench', () => benchShot(page, tag));
    await run('shinobi', () => shinobi(page, tag));
    await run('shokuken', () => shokuken(page, tag));
    await run('samurai', () => samurai(page, tag));
    await run('faces', () => faces(page, tag));
    if (!REDUCE) await run('details', () => details(page, tag));
    for (const e of errors) problems.push(`${tag} コンソール：${e}`);
    await ctx.close();
  }
} finally {
  await browser.close();
}
console.log(problems.length ? `問題 ${problems.length}件${NL}${problems.join(NL)}` : '問題なし');
