// 特別対戦イベント（ミニアップデート③）の確認とスクリーンショット。npm run dev（ポート 5175）のまま node scripts/event-e2e.mjs
// 流れ：メニューのポップ → パックを選ぶ → 自分のデッキ → ちょうせん！ → 対戦（つよい CPU・敵のデッキ）→ 決着まで自動で進める
//   → 勝ったら「パックを 3ふくろ あける！」→ 3袋の開封 → まとめ → メニュー（ポップが消えている・読み込み直しても出ない）
// 負けた時は、もう挑めない（ポップが消える）ことを確かめ、勝った時のリザルトはリザルト画面を直接開いて確かめる（story の確認と同じやり方）
// LANG_UI=kanji で漢字、REDUCE=1 で「演出をへらす」。SIZE=844 で 844×390 だけ
import { BASE, SIZES, launch, openPage } from './pw.mjs';
import { scanPage } from './layoutScan.mjs';

const NL = String.fromCharCode(10);
const problems = [];
const notes = [];
const REDUCE = process.env.REDUCE === '1';
const KANJI = process.env.LANG_UI === 'kanji';
const browser = await launch();
const tagOf = (size) => `${size.name}${REDUCE ? 'r' : ''}${KANJI ? 'k' : ''}`;
const L = KANJI ? { go: '挑戦！' } : { go: 'ちょうせん！' };

async function start(size) {
  const p = await openPage(browser, size, '?debug=1&api=off');
  await p.page.waitForTimeout(1500);
  await p.page.evaluate(async ({ reduce, kanji }) => {
    const cs = await import('/src/save/cookieStore.ts');
    const sd = await import('/src/save/saveData.ts');
    const cards = await import('/src/data/cards.ts');
    const d = sd.createDefaultSave();
    for (const c of cards.CARD_LIST) d.collection[c.no] = 9;
    // 攻撃の強いデッキ（決着を早く。スーパーは めでゅーさ 1枚）
    const no = (id) => cards.CARD_LIST.find((c) => c.id === id).no;
    d.decks[1] = { name: 'つよい', cards: [no('medusa'), ...Array(4).fill(no('bakeage')), ...Array(4).fill(no('yatsuashi')), ...Array(3).fill(no('bakuhatsu')), ...Array(3).fill(no('otesage'))] };
    d.tutorial = { done: true, gachaInviteShown: true, step: 0 };
    d.loginBonus.claimedAt = Date.now();
    d.settings.reduceFx = reduce;
    d.settings.lang = kanji ? 'kanji' : 'hira';
    d.tipsSeen = 63;
    cs.persist({ jar: cs.browserCookieJar(), local: window.localStorage, secure: false }, d);
  }, { reduce: REDUCE, kanji: KANJI });
  await p.page.goto(BASE + '?debug=1&api=off');
  await p.page.waitForTimeout(2000);
  await p.page.mouse.click(size.width / 2, size.height / 2);
  await p.page.locator('.stage .menu-scene').first().waitFor();
  // 開始・終了の日時ができたので、開催中の時刻にずらしてから試す（?debug=1 の時刻の道具。scripts/event-time-e2e.mjs）
  await p.page.evaluate(async () => {
    const ev = await import('/src/event/event.ts');
    (await import('/src/online/serverClock.ts')).setDebugNow(ev.EVENT.startMs + 60_000);
  });
  await p.page.getByTestId('menu-event').and(p.page.locator('[data-phase="open"]')).waitFor({ timeout: 5000 });
  return p;
}

const readSave = (page) =>
  page.evaluate(async () => {
    const cs = await import('/src/save/cookieStore.ts');
    return cs.load({ jar: cs.browserCookieJar(), local: window.localStorage, secure: false });
  });
const shot = (page, tag, name) => page.screenshot({ path: `screenshots/event_${tag}_${name}.png` });
async function scan(page, tag, name) {
  for (const f of await scanPage(page)) problems.push(`${tag} ${name}：${f}`);
}

/** 対戦を決着まで自動で進める（自分の番：選ぶ待ちは最初のカード・くりだしは最初のベンチ・ベンチが空いていれば出す・それ以外はターンおわり） */
async function playOut(page) {
  const T = { timeout: 3000 };
  const tryClick = (loc) => loc.click(T).then(() => true, () => false);
  for (let i = 0; i < 500; i++) {
    const state = await page.locator('.battle-board').getAttribute('data-state', { timeout: 1500 }).catch(() => null);
    if (state === null) return 'left';
    if (state === 'over') return 'over';
    if (state !== 'mine') {
      await page.waitForTimeout(250);
      continue;
    }
    if (await page.getByTestId('choose-panel').count()) {
      await tryClick(page.locator('[data-testid="choose-card"]').first());
      await tryClick(page.locator('.dialog').getByRole('button', { name: KANJI ? '決定' : 'けってい' }));
    } else if ((await page.locator('.battle-prompt').count()) && (await page.locator('.battle-slot--me.battle-slot--bench .battle-card').count())) {
      // くりだし：ベンチのおてあげを押す
      await tryClick(page.locator('.battle-slot--me.battle-slot--bench .battle-card').first());
    } else {
      // 準備（バトル場）・ベンチに出す：手札のいちばん上のおてあげを選んで、出せるボタンを押す
      const slots = page.locator('.battle-hand__slot');
      const n = await slots.count();
      let done = false;
      for (let k = n - 1; k >= 0 && !done; k--) {
        if (!(await tryClick(slots.nth(k)))) continue;
        const btn = page.locator('.battle-actionbar button').filter({ hasText: KANJI ? /バトル場に出す|ベンチに出す/ : /バトルばに だす|ベンチに だす/ }).first();
        if (await btn.count()) done = await tryClick(btn);
        else await tryClick(page.locator('.battle-actionbar button').last());
      }
      if (!done) await tryClick(page.locator('.battle-end__btn').first());
    }
    await page.waitForTimeout(300);
  }
  return 'timeout';
}

async function flow(size) {
  const tag = tagOf(size);
  const { page, ctx, errors } = await start(size);
  try {
    // ① メニューのポップ
    const pop = page.getByTestId('menu-event');
    await pop.waitFor();
    const popText = await pop.innerText();
    const want = KANJI ? ['特別対戦イベント！', 'アップデートで実装予定の、新キャラ達と戦っちゃおう！'] : ['とくべつ たいせん イベント！', 'アップデートで じっそう よていの、しんキャラたちと たたかっちゃおう！'];
    for (const w of want) if (!popText.replace(/\s+/g, '').includes(w.replace(/\s+/g, ''))) problems.push(`${tag} ポップの文言が違う：${popText}`);
    await scan(page, tag, 'menu');
    await shot(page, tag, '01_menu_pop');
    // ② パックを選ぶ（タッチでもクリックでも：ここではタップ）
    // ポップはゆっくり はねている（止まらない）ので、Playwright の「止まるまで待つ」を使わずに押す
    await pop.click({ force: true });
    await page.getByTestId('event-scene').waitFor();
    await page.waitForTimeout(500);
    const names = await page.locator('.event-scene__name').allInnerTexts();
    if (names.join() !== '大海原,ザ・ジャパニーズ,トンチキフード') problems.push(`${tag} パックの並び：${names}`);
    const body = await page.locator('.stage').innerText();
    for (const enemy of ['しゃーく', 'はなび', 'ほっとどっぐ']) if (body.includes(enemy)) problems.push(`${tag} 挑む前に敵のデッキ（${enemy}）が見えている`);
    await scan(page, tag, 'packs');
    await shot(page, tag, '02_packs');
    await page.getByTestId('event-pack-tonchiki').click();
    await page.getByTestId('deck-slot-1').waitFor();
    await shot(page, tag, '03_deck');
    await page.getByTestId('deck-slot-1').click();
    await page.getByTestId('event-start').waitFor();
    await page.waitForTimeout(300);
    await scan(page, tag, 'confirm');
    await shot(page, tag, '04_confirm');
    await page.getByTestId('event-start').click();
    // ③ 対戦：始まった時点で挑戦を使った
    await page.locator('.battle-board').waitFor({ timeout: 20000 });
    let s = await readSave(page);
    if (s.eventPlayed !== 'mini2026') problems.push(`${tag} 対戦が始まっても挑戦を使っていない：${s.eventPlayed}`);
    const oppName = await page.locator('.battle-name--opp').innerText();
    if (!oppName.includes('トンチキフード')) problems.push(`${tag} 相手の名前：${oppName}`);
    await page.waitForTimeout(2500);
    await shot(page, tag, '05_battle');
    const out = await playOut(page);
    await page.locator('.result').waitFor({ timeout: 30000 });
    await page.waitForTimeout(1500);
    const won = (await page.getByTestId('event-open').count()) > 0;
    notes.push(`${tag} 実際の対戦：${out === 'over' || out === 'left' ? (won ? 'かち' : 'まけ') : out}`);
    await scan(page, tag, 'result');
    await shot(page, tag, won ? '06_result_win' : '06_result_lose');
    s = await readSave(page);
    if (s.cpuStats.some((r) => r.wins + r.losses > 0)) problems.push(`${tag} CPU対戦の成績に数えている`);
    if (s.coins !== 200) problems.push(`${tag} コインが変わった：${s.coins}`);
    if (!won) {
      // 負けた：もう挑めない。勝った時のリザルトは直接開いて確かめる
      await page.evaluate(() =>
        window.__otecaGo('result', {
          setup: { mode: 'cpu', cpuLevel: 'strong', decks: { p1: [1], p2: [52] }, names: { p1: 'プレイヤー', p2: 'トンチキフード チーム' }, seed: 'x', me: 'p1', record: false, event: { pack: 'tonchiki' } },
          winner: 'p1',
          reason: 'ko',
          stats: { turns: 12, turnCounts: { p1: 6, p2: 6 }, sides: { p1: { damage: 300, kos: 3, mvpNo: 1, mvpDamage: 150 }, p2: { damage: 60, kos: 1, mvpNo: 52, mvpDamage: 60 } } },
          log: [],
          finalHash: '00000000',
        }),
      );
      await page.getByTestId('event-open').waitFor({ timeout: 15000 });
      await page.waitForTimeout(1500);
      await shot(page, tag, '06_result_win');
    }
    const before = await readSave(page);
    const ownedBefore = Object.values(before.collection).reduce((a, b) => a + b, 0);
    // ④ 勝った：3袋（カードは もう足してある）→ 開封 → まとめ
    await page.getByTestId('event-open').click();
    await page.locator('.gacha-open, .gacha-summary, [data-testid="gacha-summary"]').first().waitFor({ timeout: 15000 });
    await page.waitForTimeout(800);
    await shot(page, tag, '07_open');
    for (let i = 0; i < 40 && !(await page.getByTestId('gacha-summary').count()); i++) {
      await page.mouse.click(size.width / 2, size.height / 2);
      await page.waitForTimeout(700);
    }
    await page.getByTestId('gacha-summary').waitFor({ timeout: 30000 });
    await page.waitForTimeout(800);
    const got = await page.locator('[data-testid^="gacha-result-"]').count();
    if (got !== 3) problems.push(`${tag} まとめのカードが ${got} 枚（3枚のはず）`);
    const cardNames = await page.locator('.gacha-summary').innerText();
    if (!['チーズ', 'ぎゅうにく', 'すーぷ', 'しょくけん', 'ほっとどっぐ'].some((n) => cardNames.includes(n))) problems.push(`${tag} トンチキフードのカードが出ていない`);
    await scan(page, tag, 'summary');
    await shot(page, tag, '08_summary');
    s = await readSave(page);
    const ownedAfter = Object.values(s.collection).reduce((a, b) => a + b, 0);
    if (ownedAfter !== ownedBefore) problems.push(`${tag} 開けた時にカードの数が変わった（${ownedBefore} → ${ownedAfter}。足すのは勝った時の1回だけ）`);
    if (Object.keys(s.ownedPacks).length) problems.push(`${tag} もっている パックに入った`);
    // ⑤ メニュー：ポップが消えている（読み込み直しても）
    await page.getByTestId('gacha-event-close').click();
    await page.locator('.stage .menu-scene').first().waitFor();
    await page.waitForTimeout(600);
    if (await page.getByTestId('menu-event').count()) problems.push(`${tag} 挑戦した後もポップが出ている`);
    await shot(page, tag, '09_menu_after');
    await page.reload();
    await page.waitForTimeout(2500);
    await page.mouse.click(size.width / 2, size.height / 2);
    await page.locator('.stage .menu-scene').first().waitFor();
    await page.waitForTimeout(600);
    if (await page.getByTestId('menu-event').count()) problems.push(`${tag} 読み込み直すとポップが出る`);
    // ガチャの画面に3つのパックは出ない
    await page.getByTestId('menu-gacha').click();
    await page.waitForTimeout(1200);
    const gachaText = await page.locator('.stage').innerText();
    for (const n of ['トンチキフード', '大海原', 'ザ・ジャパニーズ']) if (gachaText.includes(n)) problems.push(`${tag} ガチャの画面に ${n} が出ている`);
  } catch (e) {
    problems.push(`${tag}：${String(e).split(NL).slice(0, 3).join(' ')}`);
    await shot(page, tag, 'fail').catch(() => {});
  }
  for (const e of errors) problems.push(`${tag} コンソール：${e}`);
  await ctx.close();
}

try {
  for (const size of SIZES) {
    if (process.env.SIZE && !size.name.startsWith(process.env.SIZE)) continue;
    await flow(size);
  }
} finally {
  await browser.close();
}
console.log(notes.join(NL));
console.log(problems.length ? `問題 ${problems.length}件${NL}${problems.join(NL)}` : '問題なし');
