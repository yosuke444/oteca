// 操作の制限時間（企画者の指示）の通しの確認とスクリーンショット。
// 2つのタブでフレンド対戦をして、だれも操作しないで待つ：
//  ・先攻の1ターン目（攻撃できない）→ 30秒で「ターンおわり」。後攻のターン → 30秒で自動で攻撃して終わる
//  ・時間切れのあと、2つの画面の状態ハッシュが同じ
//  ・数字（15!・10・5〜1）が両方の画面に出て、出た時刻の差が0.5秒以内
//  ・「15!」「10」「3」のスクリーンショット（1280×720・844×390・390×844）
// 使い方：npm run dev（ポート 5175）のまま node scripts/turn-timer-e2e.mjs（net=dev：開発サーバーの中継でタブどうしをつなぐ）
import { BASE, launch, openPage, shot } from './pw.mjs';

const Q = '?debug=1&net=dev';
const SIZES = [
  { name: '1280x720', width: 1280, height: 720 },
  { name: '844x390', width: 844, height: 390 },
  { name: '390x844', width: 390, height: 844 },
];
const started = Date.now();
const log = (...a) => console.log(`[${((Date.now() - started) / 1000).toFixed(1)}s]`, ...a);
const problems = [];
const expect = (ok, what) => {
  if (!ok) problems.push(what);
  log(ok ? '✓' : '✗', what);
};

const browser = await launch();
try {
  const open = async (size, name) => {
    const p = await openPage(browser, size, Q);
    await p.page.evaluate(async (name) => {
      const cs = await import('/src/save/cookieStore.ts');
      const sd = await import('/src/save/saveData.ts');
      const storage = { jar: cs.browserCookieJar(), local: window.localStorage, secure: false };
      cs.wipe(storage);
      const d = sd.createDefaultSave();
      d.playerName = name;
      d.tutorial = { done: true, gachaInviteShown: true, step: 0 };
      d.settings.lang = 'hira';
      d.loginBonus.claimedAt = Date.now();
      d.updateNoticeSeen = true;
      cs.persist(storage, d);
    }, name);
    await p.page.reload().catch(() => p.page.goto(BASE + Q));
    await p.page.waitForTimeout(1200);
    await p.page.mouse.click(size.width / 2, size.height / 2);
    await p.page.getByTestId('menu-online').waitFor();
    // 数字が出た時刻を記録する（2つのタブは同じパソコンなので Date.now() で比べられる）
    await p.page.evaluate(() => {
      window.__marks = [];
      new MutationObserver(() => {
        const el = document.querySelector('.turn-countdown__num');
        const key = el ? `${el.dataset.n}|${el.textContent}` : null;
        if (key && window.__lastMark !== el) {
          window.__lastMark = el;
          window.__marks.push({ n: Number(el.dataset.n), text: el.textContent, at: Date.now() });
        }
      }).observe(document.body, { childList: true, subtree: true });
    });
    return p;
  };
  const go = (p, route) => p.page.evaluate((r) => window.__otecaGo(r, null), route);
  const enterRoom = async (p, room) => {
    await go(p, 'lobby');
    await p.page.getByTestId('room-input').waitFor();
    for (const d of room) await p.page.getByRole('button', { name: d, exact: true }).click();
    await p.page.locator('.lobby__join').click();
  };
  const hashOf = (p) => p.page.getByTestId('state-hash').locator('.num').textContent();
  const opsOf = async (p) => Number(((await p.page.getByTestId('state-hash').locator('small').textContent()) ?? '').replace(/\D/g, ''));
  const stateOf = (p) => p.page.locator('.battle-board').getAttribute('data-state');
  /** 準備：手札のおてあげを1枚えらんで「バトルばに だす」 */
  const pickActive = async (p) => {
    await p.page.getByText('バトルばに だす おてあげを えらんでね').waitFor({ timeout: 60000 });
    await p.page.waitForFunction(() => document.querySelector('.battle-board')?.getAttribute('data-state') !== 'busy', null, { timeout: 30000 });
    await p.page.locator('.battle-hand .battle-card:not(.is-dim)').first().click();
    await p.page.getByRole('button', { name: 'バトルばに だす', exact: true }).click();
  };
  /** 同じ操作の数になって、両方の演出が終わるまで待つ */
  const settle = async (A, B, ops) => {
    for (let i = 0; i < 200; i++) {
      const [a, b] = [await opsOf(A), await opsOf(B)];
      if (a >= ops && a === b && (await stateOf(A)) !== 'busy' && (await stateOf(B)) !== 'busy') return a;
      await A.page.waitForTimeout(200);
    }
    return -1;
  };

  for (const size of SIZES) {
    const t = size.name;
    // 縦向きは「よこむきにしてね」が重なって押せないので、横向きで対戦を始めてから縦にする
    const portrait = size.width < size.height;
    const A = await open(portrait ? SIZES[1] : size, 'あおぞら');
    const B = await open(portrait ? SIZES[1] : size, 'たぬき');
    const room = String(Date.now()).slice(-6);
    await enterRoom(A, room);
    await enterRoom(B, room);
    await A.page.locator('.battle-board').waitFor({ timeout: 60000 });
    await B.page.locator('.battle-board').waitFor({ timeout: 60000 });
    await Promise.all([pickActive(A), pickActive(B)]);
    let ops = await settle(A, B, 2);
    expect(ops >= 2, `${t} 準備が終わって、2つの画面の操作の数がそろった（${ops}）`);
    if (portrait) for (const P of [A, B]) await P.page.setViewportSize({ width: size.width, height: size.height });

    // ---- 先攻の1ターン目：だれも操作しない → 30秒で ターンおわり（攻撃できないターン）
    const t0 = Date.now();
    await A.page.locator('.turn-countdown__num[data-n="15"]').waitFor({ timeout: 40000 });
    const first = A;
    await shot(first.page, `turntimer_${t}_15`);
    await first.page.locator('.turn-countdown__num[data-n="10"]').waitFor({ timeout: 10000 });
    await shot(first.page, `turntimer_${t}_10`);
    await first.page.locator('.turn-countdown__num[data-n="3"]').waitFor({ timeout: 10000 });
    await shot(first.page, `turntimer_${t}_3`);
    // 数字は押す所の じゃまをしない
    const pe = await first.page.locator('.turn-countdown').evaluate((el) => getComputedStyle(el).pointerEvents);
    expect(pe === 'none', `${t} 数字は pointer-events: none（${pe}）`);
    ops = await settle(A, B, ops + 1);
    const took = (Date.now() - t0) / 1000;
    expect(ops === 3 && took < 34, `${t} ① だれも操作しないで、30秒でターンが終わった（${took.toFixed(1)}秒。演出の時間をふくむ）`);
    const [h1a, h1b] = [await hashOf(A), await hashOf(B)];
    expect(h1a === h1b, `${t} 1回目の時間切れのあと、両方の状態ハッシュが同じ（${h1a} / ${h1b}）`);

    // ---- 後攻のターン：だれも操作しない → 30秒で自動で攻撃（サイコロ）して終わる
    const before = await opsOf(A);
    const logBefore = await A.page.evaluate(() => document.body.innerText.length);
    ops = await settle(A, B, before + 1);
    const [h2a, h2b] = [await hashOf(A), await hashOf(B)];
    expect(ops > before, `${t} ② 後攻のターンも30秒で終わった`);
    expect(h2a === h2b, `${t} 2回目の時間切れ（攻撃）のあと、両方の状態ハッシュが同じ（${h2a} / ${h2b}）`);
    void logBefore;

    // ---- 数字の時刻：両方の画面に同じ数字が出て、差は0.5秒以内
    const [ma, mb] = [await A.page.evaluate(() => window.__marks), await B.page.evaluate(() => window.__marks)];
    const seq = (m) => m.map((x) => x.text).join(',');
    expect(seq(ma) === seq(mb), `${t} ⑦ 両方の画面に同じ数字（${seq(ma)}）`);
    expect(seq(ma).startsWith('15!,10,5,4,3,2,1'), `${t} ⑥ 15!・10・5〜1 の順に出た`);
    let worst = 0;
    for (let i = 0; i < Math.min(ma.length, mb.length); i++) worst = Math.max(worst, Math.abs(ma[i].at - mb[i].at));
    expect(worst <= 500, `${t} ⑦ 2つの画面の数字の時刻の差は いちばん大きくて ${worst}ms（0.5秒以内）`);
    expect(A.errors.length === 0 && B.errors.length === 0, `${t} エラーなし ${[...A.errors, ...B.errors].slice(0, 3).join(' / ')}`);
    await A.ctx.close();
    await B.ctx.close();
  }
} finally {
  await browser.close();
}
console.log(problems.length ? `\n✗ ${problems.length}件\n- ${problems.join('\n- ')}` : '\n✓ すべて OK');
process.exit(problems.length ? 1 : 0);
