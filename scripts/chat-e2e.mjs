// チャット（企画者の指示）の確認とスクリーンショット。npm run dev（ポート 5175）のまま node scripts/chat-e2e.mjs
// - 手元の Worker を まっさらな保存領域で別に起動し（scripts/worker-dev.mjs。ポート 8788）、ゲームの localhost:8787 への通信をそこへ向ける
// - 2つのタブ（別の人。別々のブラウザの入れ物）：リアルタイムで届く・知らせの印が付く・返信欄
// - メッセージ1000件：開いた時の速さ・上にスクロールした時の軽さ（画面に持っている数）
// - スクショ：文・画像・mp3・mp4・返信欄・知らせの印（1280×720・844×390）。通報・削除・編集のボタンが無いこと
import { chromium } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { BASE, SIZES } from './pw.mjs';
import { LOCAL_ADMIN_KEY as ADMIN, api, startWorker } from './worker-dev.mjs';

const PROTOCOL = Number(/PROTOCOL_VERSION = ([0-9]+);/.exec(readFileSync(new URL('../src/config/version.ts', import.meta.url), 'utf8'))[1]);
const problems = [];
const notes = [];
const check = (ok, msg) => {
  if (!ok) problems.push(msg);
};
const w = await startWorker(8788);
const W = w.base;
const admin = (body) => api(W, '/admin/chat-test', { method: 'POST', admin: ADMIN, origin: null, body });
const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });

/** 別の人（別の入れ物）。ゲームの localhost:8787 への通信を手元の新しい Worker へ */
async function person(size, name, n) {
  const ctx = await browser.newContext({ viewport: { width: size.width, height: size.height }, deviceScaleFactor: 1 });
  await ctx.route('http://localhost:8787/**', (route) => route.fetch({ url: route.request().url().replace('http://localhost:8787', W) }).then((res) => route.fulfill({ response: res })));
  // WebSocket は、ここで Origin を付けて手元の Worker へつなぎ直して中継する（Playwright の connectToServer は Origin を付けないので、Worker に断られる）
  await ctx.routeWebSocket(/^ws:\/\/localhost:8787\//, (ws) => {
    const server = new WebSocket(ws.url().replace('ws://localhost:8787', W.replace(/^http/, 'ws')), { headers: { Origin: 'http://localhost:5175' } });
    const queue = [];
    server.onopen = () => queue.splice(0).forEach((m) => server.send(m));
    server.onmessage = (e) => ws.send(String(e.data));
    server.onclose = (e) => ws.close({ code: e.code === 1005 || e.code === 1006 ? 1000 : e.code, reason: e.reason });
    server.onerror = () => {};
    ws.onMessage((m) => (server.readyState === 1 ? server.send(m) : queue.push(m)));
    ws.onClose(() => server.close());
  });
  const page = await ctx.newPage();
  page.setDefaultTimeout(30000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto(BASE + '?debug=1');
  await page.waitForTimeout(1200);
  const id = `${n}${String(Date.now()).slice(-8)}${String(n).repeat(6)}`.slice(0, 15).replace(/^0/, '1');
  await page.evaluate(
    async ({ name, id }) => {
      const cs = await import('/src/save/cookieStore.ts');
      const sd = await import('/src/save/saveData.ts');
      const d = sd.createDefaultSave();
      d.playerName = name;
      d.userId = id;
      d.tutorial = { done: true, gachaInviteShown: true, step: 0 };
      d.loginBonus.claimedAt = Date.now();
      d.tipsSeen = 63;
      d.updateNoticeSeen = true;
      cs.persist({ jar: cs.browserCookieJar(), local: window.localStorage, secure: false }, d);
    },
    { name, id },
  );
  await page.goto(BASE + '?debug=1');
  await page.waitForTimeout(1500);
  await page.mouse.click(size.width / 2, size.height / 2);
  await page.locator('.stage .menu-scene').first().waitFor();
  return { ctx, page, errors, id };
}
const go = (page, r) => page.evaluate((r) => window.__otecaGo(r, null), r);
const saveOf = (page) =>
  page.evaluate(async () => {
    const cs = await import('/src/save/cookieStore.ts');
    return cs.load({ jar: cs.browserCookieJar(), local: window.localStorage, secure: false });
  });
const openChat = async (page) => {
  await page.getByTestId('menu-chat').click();
  await page.getByTestId('chat-scene').waitFor();
  await page.getByTestId('chat-input').waitFor({ timeout: 15000 });
};
const say = async (page, text, { reply = false } = {}) => {
  const box = reply ? page.getByTestId('chat-compose-reply') : page.getByTestId('chat-compose');
  await box.getByTestId('chat-input').fill(text);
  await box.getByTestId('chat-send').click();
  await page.waitForTimeout(400);
};
const cool = async (page) => {
  const s = await saveOf(page);
  await admin({ op: 'cooldown', userId: s.userId });
};
const shot = (page, tag, name) => page.screenshot({ path: `screenshots/chat_${tag}_${name}.png` });

/** 小さい mp3（無音の MPEG1 Layer3 の枠を並べる）と、ブラウザで作る mp4 */
function silentMp3() {
  const frame = new Uint8Array(417);
  frame.set([0xff, 0xfb, 0x90, 0x64]);
  const out = new Uint8Array(417 * 40);
  for (let i = 0; i < 40; i++) out.set(frame, i * 417);
  return Buffer.from(out);
}
async function makeMp4(page) {
  const b64 = await page.evaluate(async () => {
    if (!MediaRecorder.isTypeSupported('video/mp4')) return null;
    const c = document.createElement('canvas');
    c.width = 320;
    c.height = 180;
    const g = c.getContext('2d');
    const rec = new MediaRecorder(c.captureStream(15), { mimeType: 'video/mp4' });
    const parts = [];
    rec.ondataavailable = (e) => parts.push(e.data);
    rec.start();
    for (let i = 0; i < 20; i++) {
      g.fillStyle = `hsl(${i * 18}, 70%, 60%)`;
      g.fillRect(0, 0, 320, 180);
      g.fillStyle = '#222';
      g.font = '40px sans-serif';
      g.fillText(`oteca ${i}`, 60, 100);
      await new Promise((r) => setTimeout(r, 60));
    }
    rec.stop();
    await new Promise((r) => (rec.onstop = r));
    const buf = new Uint8Array(await new Blob(parts).arrayBuffer());
    let s = '';
    for (const x of buf) s += String.fromCharCode(x);
    return btoa(s);
  });
  return b64 ? Buffer.from(b64, 'base64') : null;
}
const attach = async (page, name, mimeType, buffer, text = '') => {
  const box = page.getByTestId('chat-compose');
  await box.getByTestId('chat-file-input').setInputFiles({ name, mimeType, buffer });
  await box.getByTestId('chat-file-chip').waitFor({ timeout: 10000 });
  if (text) await box.getByTestId('chat-input').fill(text);
  await box.getByTestId('chat-send').click();
  await page.waitForTimeout(800);
};

try {
  // ---------------------------------------------------------------- 1000件の速さ（1280×720）
  {
    const size = SIZES[0];
    const A = await person(size, 'あお', 1);
    await openChat(A.page);
    const sa = await saveOf(A.page);
    check(sa.userIdRegistered, 'チャットを開いたらユーザーID を登録する');
    await admin({ op: 'seed', n: 1000, userId: sa.userId, name: 'たくさん' });
    await go(A.page, 'menu');
    await A.page.locator('.stage .menu-scene').first().waitFor();
    const t0 = Date.now();
    await A.page.getByTestId('menu-chat').click();
    await A.page.locator('[data-testid="chat-msg"]').first().waitFor();
    const openMs = Date.now() - t0;
    await A.page.waitForTimeout(800);
    const atBottom = await A.page.getByTestId('chat-list').evaluate((el) => el.scrollHeight - el.scrollTop - el.clientHeight < 5);
    const lastText = await A.page.locator('[data-testid="chat-msg"]').last().innerText();
    check(atBottom && lastText.includes('メッセージ 1000'), `開いたら一番下（最新）から：${atBottom} ${lastText.slice(0, 40)}`);
    // 上へスクロールし続ける（古い方を少しずつ読む。持っている数は 120 まで）
    const frames = await A.page.evaluate(async () => {
      const el = document.querySelector('[data-testid="chat-list"]');
      const gaps = [];
      let last = performance.now();
      let maxDom = 0;
      let run = true;
      const tick = (t) => {
        gaps.push(t - last);
        last = t;
        maxDom = Math.max(maxDom, el.querySelectorAll('[data-testid="chat-msg"]').length);
        if (run) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
      const start = performance.now();
      while (performance.now() - start < 60000) {
        el.scrollTop = Math.max(0, el.scrollTop - 600);
        await new Promise((r) => setTimeout(r, 50));
        if (el.querySelector('.chat-msg__text')?.textContent === 'メッセージ 1') break;
      }
      run = false;
      const first = el.querySelector('.chat-msg__text')?.textContent ?? '';
      gaps.sort((a, b) => a - b);
      return { frames: gaps.length, p50: gaps[Math.floor(gaps.length * 0.5)], p95: gaps[Math.floor(gaps.length * 0.95)], max: gaps[gaps.length - 1], maxDom, first: first.slice(0, 40), ms: performance.now() - start };
    });
    notes.push(`1000件：開いてから最初のメッセージが出るまで ${openMs}ms。上へスクロールして一番古いところまで ${Math.round(frames.ms)}ms、描く間隔 ふつう ${frames.p50.toFixed(1)}ms・95% ${frames.p95.toFixed(1)}ms・最大 ${frames.max.toFixed(1)}ms、画面に持っていたメッセージは最大 ${frames.maxDom}件`);
    check(frames.first === 'メッセージ 1', `一番古いところまで読めた：${frames.first}`);
    check(frames.maxDom <= 120 + 30, `遠い所は画面から外す（最大 ${frames.maxDom}件）`);
    // 下に戻る：「いちばん あたらしい ところへ」で最新に
    await A.page.getByTestId('chat-new').click();
    await A.page.waitForTimeout(800);
    check((await A.page.locator('[data-testid="chat-msg"]').last().innerText()).includes('メッセージ 1000'), '最新に戻れる');
    await A.ctx.close();
    await admin({ op: 'age', days: 31 });
    await admin({ op: 'cleanup' });
  }

  for (const size of SIZES) {
    const tag = size.name;
    // ---------------------------------------------------------------- 2つのタブ（別の人）
    const A = await person(size, 'あお', 2);
    const B = await person(size, 'みどり', 3);
    const Cc = await person(size, 'きいろ', 4);
    await openChat(A.page);
    await openChat(Cc.page);
    await go(Cc.page, 'menu');
    // B は一度開いて登録してからメニューへ（知らせの印を見る）
    await openChat(B.page);
    await go(B.page, 'menu');
    await B.page.locator('.stage .menu-scene').first().waitFor();
    await B.page.waitForTimeout(1500);
    const sb = await saveOf(B.page);
    const bId = sb.userId;
    await cool(A.page);
    await say(A.page, 'こんにちは！ @c みんな あつまれ https://example.com/oteca');
    await B.page.getByTestId('menu-chat-badge').waitFor({ timeout: 8000 }).catch(() => {});
    const badge1 = await B.page.getByTestId('menu-chat-badge').innerText().catch(() => '');
    check(badge1 === '1', `${tag} ⑦ @c：チャットの外の人に印（1）が付く（リアルタイム）：${badge1}`);
    await cool(A.page);
    await say(A.page, `@${bId.slice(0, 5)}-${bId.slice(5, 10)}-${bId.slice(10)} さん、たいせん しよう`);
    await B.page.waitForFunction(() => document.querySelector('[data-testid="menu-chat-badge"]')?.textContent === '2', null, { timeout: 8000 }).catch(() => {});
    check((await B.page.getByTestId('menu-chat-badge').innerText().catch(() => '')) === '2', `${tag} ⑦ @ID：その人に印が付く（2）`);
    const cBadge = await Cc.page.getByTestId('menu-chat-badge').innerText().catch(() => '');
    check(cBadge === '1', `${tag} ⑦ @ID：ほかの人には付かない（C は @c の1だけ）：${cBadge}`);
    await shot(B.page, tag, '1_menu_badge');

    // ファイル（A）
    const png = await A.page.screenshot({ type: 'png', clip: { x: 0, y: 0, width: 600, height: 400 } });
    const jpg = await A.page.screenshot({ type: 'jpeg', quality: 80, clip: { x: 0, y: 0, width: 400, height: 300 } });
    await cool(A.page);
    await attach(A.page, 'shot.png', 'image/png', png, 'がめんの しゃしん');
    await cool(A.page);
    await attach(A.page, 'photo.jpg', 'image/jpeg', jpg);
    await cool(A.page);
    await attach(A.page, 'sound.mp3', 'audio/mpeg', silentMp3(), 'おと だよ');
    const mp4 = await makeMp4(A.page);
    if (mp4) {
      await cool(A.page);
      await attach(A.page, 'movie.mp4', 'video/mp4', mp4, 'どうが だよ');
    } else notes.push(`${tag} このブラウザは mp4 を作れないので、動画は試していない`);
    // 拡張子を変えた svg は送れない（端末）
    await A.page.getByTestId('chat-compose').getByTestId('chat-file-input').setInputFiles({ name: 'evil.png', mimeType: 'image/png', buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>') });
    await A.page.waitForTimeout(400);
    const typeErr = await A.page.getByTestId('chat-error').innerText().catch(() => '');
    check(/しゅるい|種類/.test(typeErr), `${tag} ⑤ 拡張子を png にした svg は送れない（端末）：${typeErr}`);
    // ⑥ javascript: はリンクにならない
    await cool(A.page);
    await say(A.page, 'javascript:alert(1) と <b>ふとじ</b>');
    const jsLinks = await A.page.locator('.chat-link').evaluateAll((as) => as.map((a) => a.getAttribute('href')));
    check(jsLinks.length >= 1 && jsLinks.every((h) => /^https?:/.test(h)), `${tag} ⑥ リンクは http(s) だけ：${jsLinks}`);
    check((await A.page.locator('.chat-msg__text b').count()) === 0, `${tag} 文は HTML として入れない`);
    const relOk = await A.page.locator('.chat-link').first().evaluate((a) => a.target === '_blank' && a.rel === 'noopener noreferrer');
    check(relOk, `${tag} ③ リンクは別のタブ（noopener noreferrer）`);
    // ① 151字・② NG（端末）
    await A.page.getByTestId('chat-compose').getByTestId('chat-input').fill('あ'.repeat(151));
    const left = await A.page.getByTestId('chat-compose').getByTestId('chat-left').innerText();
    await A.page.getByTestId('chat-compose').getByTestId('chat-send').click({ force: true });
    check(left.includes('-1'), `${tag} ① 残りの字数を出す（151字で -1）：${left}`);
    await cool(A.page);
    await A.page.waitForTimeout(300);
    await A.page.getByTestId('chat-compose').getByTestId('chat-input').fill('シ・ネ');
    await A.page.getByTestId('chat-compose').getByTestId('chat-send').click();
    await A.page.waitForTimeout(300);
    const ngErr = await A.page.getByTestId('chat-error').innerText().catch(() => '');
    check(/つかえない|使えない/.test(ngErr), `${tag} ② NG ワードは「つかえない ことばが はいっています」：${ngErr}`);
    await A.page.getByTestId('chat-compose').getByTestId('chat-input').fill('');
    // ③ 10秒（端末）：送ったら送るボタンに残り秒数
    await say(A.page, 'さいごの ひとこと');
    const sendLabel = await A.page.getByTestId('chat-compose').getByTestId('chat-send').innerText();
    check(/あと\s*\d+\s*(びょう|秒)/.test(sendLabel), `${tag} ③ 送ったら10秒は送れない（ボタンに残り秒数）：${sendLabel}`);

    // B がチャットを開く：印が消え、A の新しいメッセージがリアルタイムで出る
    await openChat(B.page);
    await B.page.waitForTimeout(1500);
    const nB = await B.page.locator('[data-testid="chat-msg"]').count();
    await cool(A.page);
    await say(A.page, 'リアルタイムで とどくかな？');
    await B.page.waitForFunction((n) => document.querySelectorAll('[data-testid="chat-msg"]').length > n, nB, { timeout: 8000 }).catch(() => {});
    check((await B.page.locator('[data-testid="chat-msg"]').last().innerText()).includes('リアルタイムで とどくかな'), `${tag} 新しいメッセージがリアルタイムで出る（2つのタブ）`);
    check((await B.page.locator('.chat-msg--to-me').count()) >= 2, `${tag} 自分あて（@c・@ID）は目立たせる`);
    // 画像・音・動画が出る（画面に近づいた時に読む）
    await B.page.waitForTimeout(1500);
    const media = { img: await B.page.locator('[data-testid="chat-img"]').count(), audio: await B.page.locator('[data-testid="chat-audio"]').count(), video: await B.page.locator('[data-testid="chat-video"]').count() };
    check(media.img >= 2 && media.audio >= 1 && (media.video >= 1 || !mp4), `${tag} 画像・mp3・mp4 がその場で見られる：${JSON.stringify(media)}`);
    const autoplay = await B.page.locator('[data-testid="chat-video"]').evaluateAll((vs) => vs.some((v) => !v.paused || v.autoplay));
    check(!autoplay, `${tag} 動画は自動で再生しない`);
    await shot(B.page, tag, '2_chat');
    // 上を見ている時：勝手にスクロールせず「あたらしい メッセージ ○けん ↓」
    await B.page.getByTestId('chat-list').evaluate((el) => (el.scrollTop = 0));
    await B.page.waitForTimeout(600);
    await cool(A.page);
    await say(A.page, 'うえを みている ときの テスト');
    await B.page.getByTestId('chat-new').waitFor({ timeout: 8000 }).catch(() => {});
    const nb = await B.page.getByTestId('chat-new').innerText().catch(() => '');
    check(/1/.test(nb), `${tag} 上を見ている時は「あたらしい メッセージ 1けん ↓」：${nb}`);
    await shot(B.page, tag, '3_new_button');
    await B.page.getByTestId('chat-new').click();
    await B.page.waitForTimeout(600);

    // ⑧ グッド・⑨ 返信欄（B が A の最初のメッセージに）
    const firstA = B.page.locator('[data-testid="chat-msg"]', { hasText: 'みんな あつまれ' }).first();
    await firstA.getByTestId('chat-good').click();
    await B.page.waitForTimeout(500);
    const g1 = await firstA.getByTestId('chat-good').innerText();
    await firstA.getByTestId('chat-good').click();
    await B.page.waitForTimeout(500);
    const g2 = await firstA.getByTestId('chat-good').innerText();
    await firstA.getByTestId('chat-good').click();
    await B.page.waitForTimeout(500);
    check(/1/.test(g1) && !/1/.test(g2), `${tag} ⑧ グッドの付け外し：${g1} → ${g2}`);
    await firstA.getByTestId('chat-reply').click();
    await B.page.getByTestId('chat-thread').waitFor({ timeout: 8000 }).catch(async (e) => {
      await shot(B.page, tag, 'fail_thread');
      throw new Error(`返信欄が開かない：${B.errors.slice(0, 4).join(' / ')}`);
    });
    await cool(B.page);
    await say(B.page, `へんじ だよ @${(await saveOf(A.page)).userId}`, { reply: true });
    const inThread = await B.page.getByTestId('chat-thread').locator('[data-testid="chat-msg"]').count();
    check(inThread === 2, `${tag} ⑨ 返信欄で書いて読める（親と返信）：${inThread}`);
    // A の画面で返信の数がリアルタイムで増える
    const aFirst = A.page.locator('[data-testid="chat-msg"]', { hasText: 'みんな あつまれ' }).first();
    await A.page.waitForTimeout(1200);
    check(/1/.test(await aFirst.getByTestId('chat-reply').innerText()), `${tag} ⑨ 返信の数がリアルタイムで増える`);
    await shot(B.page, tag, '4_thread');
    await B.page.getByTestId('chat-thread-close').click();

    // 通報・削除・編集のボタンは どこにも無い（自分のメッセージ・人のメッセージ・返信欄の中。押せるものの文字にも無い）
    const WORDS = /通報|つうほう|削除|さくじょ|けす|消す|編集|へんしゅう|なおす|直す/;
    const noButtons = async (page, where) => {
      const testids = await page.locator('[data-testid^="chat-report"],[data-testid^="chat-delete"],[data-testid^="chat-edit"],[data-testid="chat-deleted"]').count();
      const labels = await page.locator('.chat-scene button, .chat-scene [role="button"]').evaluateAll((bs) => bs.map((b) => b.textContent ?? ''));
      // 長押し・右クリックで出る手元のメニューも無い
      const menus = await page.locator('[data-testid="chat-msg"]').first().evaluate(async (el) => {
        el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true }));
        await new Promise((r) => setTimeout(r, 200));
        return document.querySelectorAll('.chat-scene [role="menu"], .chat-scene .chat-menu').length;
      });
      check(testids === 0 && labels.every((l) => !WORDS.test(l)) && menus === 0, `${tag} 通報・削除・編集のボタンが無い（${where}）：${testids} ${labels.filter((l) => WORDS.test(l))} ${menus}`);
    };
    await noButtons(B.page, '人のメッセージ');
    await noButtons(A.page, '自分のメッセージ');
    const mineFirst = A.page.locator('[data-testid="chat-msg"]', { hasText: 'みんな あつまれ' }).first();
    await mineFirst.getByTestId('chat-reply').click();
    await A.page.getByTestId('chat-thread').waitFor();
    await A.page.waitForTimeout(500);
    await noButtons(A.page, '返信欄の中');
    await shot(A.page, tag, '5_thread_mine');
    await A.page.getByTestId('chat-thread-close').click();

    // ---------------------------------------------------------------- 管理者だけが消せる（企画者の指示）
    // ① 管理画面でパスワードを入れた時だけ「けす」（A は O＋T でパスワードを入れる。B は一般の人）
    check((await A.page.getByTestId('chat-admin-delete').count()) === 0, `${tag} ① パスワードを入れる前は「けす」が無い`);
    await go(A.page, 'settings');
    await A.page.waitForTimeout(600);
    await A.page.keyboard.down('KeyO');
    await A.page.keyboard.down('KeyT');
    await A.page.keyboard.up('KeyT');
    await A.page.keyboard.up('KeyO');
    await A.page.getByTestId('admin-password').fill(ADMIN);
    await A.page.getByTestId('admin-login-go').click();
    await A.page.getByTestId('admin-scene').waitFor();
    await go(A.page, 'chat');
    await A.page.getByTestId('chat-input').waitFor({ timeout: 15000 });
    await A.page.waitForTimeout(800);
    const nMsgA = await A.page.locator('[data-testid="chat-msg"]').count();
    const nDelA = await A.page.getByTestId('chat-admin-delete').count();
    check(nMsgA > 0 && nDelA === nMsgA, `${tag} ① 管理者の時は、すべてのメッセージに「けす」（${nDelA}/${nMsgA}）`);
    check((await B.page.getByTestId('chat-admin-delete').count()) === 0, `${tag} ① ほかの人（パスワードを入れていない）には出ない`);
    await shot(A.page, tag, '6_admin');
    const parentA = A.page.locator('[data-testid="chat-msg"]', { hasText: 'みんな あつまれ' }).first();
    await parentA.getByTestId('chat-reply').click();
    await A.page.getByTestId('chat-thread').waitFor();
    await A.page.waitForTimeout(600);
    const inTh = A.page.getByTestId('chat-thread');
    check((await inTh.getByTestId('chat-admin-delete').count()) === (await inTh.locator('[data-testid="chat-msg"]').count()), `${tag} ① 返信欄の中の返信にも「けす」`);
    await shot(A.page, tag, '7_admin_thread');
    // 返信を消す → 確認 → けされました（B の返信欄にもリアルタイム）
    await B.page.locator('[data-testid="chat-msg"]', { hasText: 'みんな あつまれ' }).first().getByTestId('chat-reply').click();
    await B.page.getByTestId('chat-thread').waitFor();
    await inTh.locator('[data-testid="chat-msg"]', { hasText: 'へんじ だよ' }).first().getByTestId('chat-admin-delete').click();
    await A.page.getByTestId('chat-admin-delete-yes').waitFor();
    await shot(A.page, tag, '8_admin_confirm');
    await A.page.getByTestId('chat-admin-delete-yes').click();
    await B.page.getByTestId('chat-thread').getByTestId('chat-deleted').waitFor({ timeout: 8000 }).catch(() => {});
    check((await B.page.getByTestId('chat-thread').getByTestId('chat-deleted').count()) === 1, `${tag} ② ③ 返信を消すと「けされました」（ほかのタブにもリアルタイム）`);
    await B.page.getByTestId('chat-thread-close').click();
    await A.page.getByTestId('chat-thread-close').click();
    // 親を消す
    await parentA.getByTestId('chat-admin-delete').click();
    await A.page.getByTestId('chat-admin-delete-yes').click();
    const delB = B.page.locator('[data-testid="chat-msg"]', { has: B.page.getByTestId('chat-deleted') }).first();
    await delB.waitFor({ timeout: 8000 }).catch(() => {});
    check((await delB.count()) === 1 && !(await delB.innerText()).includes('みんな あつまれ'), `${tag} ② ③ 消すと「このメッセージは けされました」（ほかのタブにもリアルタイム）`);
    await B.page.getByTestId('chat-list').evaluate((el) => (el.scrollTop = 0));
    await B.page.waitForTimeout(600);
    await shot(B.page, tag, '9_deleted');
    await delB.getByTestId('chat-reply').click();
    await B.page.getByTestId('chat-thread').waitFor();
    await B.page.waitForTimeout(600);
    check((await B.page.getByTestId('chat-thread').locator('[data-testid="chat-msg"]').count()) === 2, `${tag} ② 消したメッセージの返信欄は残って見られる`);
    check((await B.page.getByTestId('chat-compose-reply').count()) === 0, `${tag} 消したメッセージには新しい返信を書けない`);
    await shot(B.page, tag, '10_deleted_thread');
    await B.page.getByTestId('chat-thread-close').click();
    // ⑤ かんりログ
    const logRows = (await api(W, '/admin/log', { method: 'POST', admin: ADMIN, origin: null, body: { page: 0 } })).json.rows.filter((r) => r.action === 'chat-delete');
    check(logRows.length >= 2 && logRows.every((r) => /^[0-9]{15}$/.test(r.target) && JSON.parse(r.detail).msgId > 0), `${tag} ⑤ かんりログに記録（${logRows.length}件）`);
    // 管理者の状態は再読み込みまで（管理キー・合言葉を端末に保存しない）
    const stored = await A.page.evaluate(() => JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage }) + document.cookie);
    check(!stored.includes(ADMIN) && !/adminSession|admin-session/.test(stored), `${tag} 管理キー・管理の合言葉を端末に保存しない`);
    await A.page.reload();
    await A.page.waitForTimeout(1500);
    await A.page.mouse.click(size.width / 2, size.height / 2);
    await A.page.locator('.stage .menu-scene').first().waitFor();
    await openChat(A.page);
    await A.page.waitForTimeout(800);
    check((await A.page.getByTestId('chat-admin-delete').count()) === 0, `${tag} 再読み込みしたら管理者ではなくなる（「けす」が出ない）`);

    for (const p of [A, B, Cc]) {
      const errs = p.errors.filter((e) => !/favicon|ERR_CONNECTION|Failed to load resource|net::ERR/.test(e));
      if (errs.length) problems.push(`${tag} エラー：${errs.slice(0, 3).join(' / ')}`);
      await p.ctx.close();
    }
    await admin({ op: 'age', days: 31 });
    await admin({ op: 'cleanup' });
  }
} catch (e) {
  problems.push(`とちゅうでエラー：${e?.stack ?? e}`);
} finally {
  await browser.close();
  w.stop();
}
console.log(notes.join('\n'));
console.log(problems.length ? problems.join('\n') : '問題なし');
