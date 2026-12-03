// チャットのプッシュ通知（企画者の指示）の確認とスクショ。npm run dev（ポート 5175）のまま node scripts/push-e2e.mjs
// A（Playwright の Chromium。ブラウザの許可の窓は代わりの物）：① ボタンを押した時だけ許可を聞く ⑩ 開いた時の「うける」で許可を聞く ⑪ 「あとで」・「うける」「うけない」
//   ⑫ 「スマホで つうちを うけとる ほうほう」・スクショ（つうちを うけとる・設定のオン／オフ・説明。1280×720・844×390・390×844）
// B（パソコンの Chrome）：手元の Worker から本当にプッシュ通知が届く。⑦ 通知を押すとチャットが開く（開いているタブがあれば それが前に出る）
import { chromium } from '@playwright/test';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BASE, SIZES } from './pw.mjs';
import { LOCAL_ADMIN_KEY as ADMIN, api, register, pid, startWorker } from './worker-dev.mjs';

const PROTOCOL = Number(/PROTOCOL_VERSION = ([0-9]+);/.exec(readFileSync(new URL('../src/config/version.ts', import.meta.url), 'utf8'))[1]);
const problems = [];
const notes = [];
const check = (ok, msg) => !ok && problems.push(msg);
const w = await startWorker(8788);
const W = w.base;
const admin = (body) => api(W, '/admin/chat-test', { method: 'POST', admin: ADMIN, origin: null, body });
const ALL = [...SIZES, { name: '390x844', width: 390, height: 844 }];

/** 中継している WebSocket（タブを閉じた時に、こちらから閉じる。Playwright の中継は閉じたことを伝えないことがある） */
const relays = new Set();
/** ゲームの localhost:8787 への通信を手元の新しい Worker へ */
async function routeWorker(ctx) {
  await ctx.route('http://localhost:8787/**', (route) => route.fetch({ url: route.request().url().replace('http://localhost:8787', W) }).then((res) => route.fulfill({ response: res })).catch(() => route.abort().catch(() => {})));
  await ctx.routeWebSocket(/^ws:\/\/localhost:8787\//, (ws) => {
    const server = new WebSocket(ws.url().replace('ws://localhost:8787', W.replace(/^http/, 'ws')), { headers: { Origin: 'http://localhost:5175' } });
    relays.add(server);
    const queue = [];
    server.onopen = () => queue.splice(0).forEach((m) => server.send(m));
    server.onmessage = (e) => ws.send(String(e.data));
    server.onclose = () => ws.close();
    server.onerror = () => {};
    ws.onMessage((m) => (server.readyState === 1 ? server.send(m) : queue.push(m)));
    ws.onClose(() => server.close());
  });
}

/** セーブを用意して（何回か入れ直して）メニューまで */
async function toMenu(page, size, { lang = 'hira', name = 'あお', id } = {}) {
  await page.goto(BASE + '?debug=1');
  await page.waitForTimeout(1200);
  for (let i = 0; i < 3; i++) {
    await page.evaluate(
      async ({ lang, name, id }) => {
        const cs = await import('/src/save/cookieStore.ts');
        const sd = await import('/src/save/saveData.ts');
        const prev = cs.load({ jar: cs.browserCookieJar(), local: window.localStorage, secure: false });
        const d = prev?.userIdRegistered ? prev : sd.createDefaultSave();
        d.playerName = name;
        if (id && !prev?.userIdRegistered) d.userId = id;
        d.settings.lang = lang;
        d.tutorial = { done: true, gachaInviteShown: true, step: 0 };
        d.loginBonus.claimedAt = Date.now();
        d.tipsSeen = 63;
        d.updateNoticeSeen = true;
        cs.persist({ jar: cs.browserCookieJar(), local: window.localStorage, secure: false }, d);
      },
      { lang, name, id },
    );
    await page.goto(BASE + '?debug=1');
    await page.waitForTimeout(1500);
    await page.mouse.click(size.width / 2, size.height / 2);
    if (await page.locator('.stage .menu-scene').first().waitFor({ timeout: 8000 }).then(() => true, () => false)) return;
  }
  throw new Error('メニューが出ない');
}

/** ブラウザの「通知を許可しますか？」の代わり（聞かれた回数を数える。答えは「ことわる」） */
const FAKE_PERMISSION = () => {
  window.__permAsk = 0;
  let perm = 'default';
  if (typeof Notification !== 'undefined') {
    Object.defineProperty(Notification, 'permission', { get: () => perm, configurable: true });
    Notification.requestPermission = async () => {
      window.__permAsk += 1;
      perm = 'denied';
      return perm;
    };
  }
};
const asked = (page) => page.evaluate(() => window.__permAsk);

// ---------------------------------------------------------------- A
const browser = await chromium.launch();
try {
  if (process.env.ONLY_B) throw 'skip';
  const size = SIZES[0];
  // ⑩ ① 開いた時に聞く・「うける」を押した時だけ許可を聞く
  {
    const ctx = await browser.newContext({ viewport: { width: size.width, height: size.height } });
    await routeWorker(ctx);
    await ctx.addInitScript(FAKE_PERMISSION);
    const page = await ctx.newPage();
    await toMenu(page, size);
    const ask = await page.getByTestId('push-ask-yes').waitFor({ timeout: 5000 }).then(() => true, () => false);
    check(ask, '⑩ メニューが出た時に「チャットの つうちを うけとる？」を聞く');
    check((await asked(page)) === 0, '① 聞いただけでは、ブラウザの許可は聞かない');
    await page.screenshot({ path: 'screenshots/push_1280x720_ask.png' });
    await page.getByTestId('push-ask-yes').click();
    await page.waitForTimeout(600);
    check((await asked(page)) === 1, `⑩ 「うける」を押すと許可を聞く（${await asked(page)}）`);
    // ① チャットの画面を開いても聞かない。「つうちを うけとる」を押した時だけ
    await page.getByTestId('menu-chat').click();
    await page.getByTestId('chat-input').waitFor({ timeout: 15000 });
    check((await asked(page)) === 1, '① チャットを開いただけでは聞かない');
    await page.getByTestId('chat-push').click();
    await page.waitForTimeout(600);
    check((await asked(page)) === 2, '① 「つうちを うけとる」を押した時に聞く');
    // ⑪ 「うける」を選んだので、もう聞かない
    await toMenu(page, size);
    check((await page.getByTestId('push-ask-yes').count()) === 0, '⑪ 「うける」を選んだら、次に開いた時は聞かない');
    await ctx.close();
  }
  // ⑪ 「あとで」は次に開いた時にまた聞く・「うけない」は二度と聞かない
  {
    const ctx = await browser.newContext({ viewport: { width: size.width, height: size.height } });
    await routeWorker(ctx);
    await ctx.addInitScript(FAKE_PERMISSION);
    const page = await ctx.newPage();
    await toMenu(page, size);
    await page.getByTestId('push-ask-later').click();
    check((await asked(page)) === 0, '⑪ 「あとで」では許可を聞かない');
    await page.evaluate(() => window.__otecaGo('settings', null));
    await page.evaluate(() => window.__otecaGo('menu', null));
    await page.waitForTimeout(800);
    check((await page.getByTestId('push-ask-yes').count()) === 0, '⑪ 「あとで」：同じ起動の間（メニューに戻っても）は聞かない');
    await toMenu(page, size);
    check((await page.getByTestId('push-ask-no').count()) === 1, '⑪ 「あとで」：次に開いた時にまた聞く');
    await page.getByTestId('push-ask-no').click();
    await toMenu(page, size);
    check((await page.getByTestId('push-ask-yes').count()) === 0, '⑪ 「うけない」：もう聞かない');
    check((await asked(page)) === 0, '⑪ 「うけない」では許可を聞かない');
    await ctx.close();
  }
  // ⑫ スマホのやり方：チャット・設定から開いて閉じる。言語の設定で切りかわる。スクショ（3つの大きさ）
  for (const sz of ALL) {
    const portrait = sz.width < sz.height;
    for (const lang of ['hira', 'kanji']) {
      const ctx = await browser.newContext({ viewport: { width: portrait ? SIZES[1].width : sz.width, height: portrait ? SIZES[1].height : sz.height } });
      await routeWorker(ctx);
      await ctx.addInitScript(FAKE_PERMISSION);
      await ctx.addInitScript(() => localStorage.setItem('oteca.push', JSON.stringify({ asked: 'no' })));
      const page = await ctx.newPage();
      const base = portrait ? SIZES[1] : sz;
      await toMenu(page, base, { lang });
      const shotAt = async (name) => {
        if (portrait) await page.setViewportSize({ width: sz.width, height: sz.height });
        await page.waitForTimeout(300);
        await page.screenshot({ path: `screenshots/push_${sz.name}_${lang}_${name}.png` });
        if (portrait) await page.setViewportSize({ width: base.width, height: base.height });
      };
      // チャット：つうちを うけとる・スマホのやり方
      await page.getByTestId('menu-chat').click();
      await page.getByTestId('chat-input').waitFor({ timeout: 15000 });
      await shotAt('chat');
      await page.getByTestId('chat-push-guide').click();
      await page.getByTestId('push-guide').waitFor();
      const text = await page.getByTestId('push-guide').innerText();
      check(lang === 'hira' ? text.includes('Safari で オテカを ひらく') : text.includes('Safari でオテカを開く'), `${sz.name} ${lang} ⑫ やり方の文が言語の設定で切りかわる`);
      const fits = await page.evaluate(() => {
        const d = document.querySelector('.dialog')?.getBoundingClientRect();
        const st = document.querySelector('.stage').getBoundingClientRect();
        const g = document.querySelector('[data-testid="push-guide"]');
        return !!d && d.top >= st.top - 1 && d.bottom <= st.bottom + 1 && g.scrollWidth <= g.clientWidth + 1;
      });
      check(fits, `${sz.name} ${lang} やり方の説明が画面からはみ出している`);
      await shotAt('guide');
      await page.getByTestId('push-guide-close').click();
      check((await page.getByTestId('push-guide').count()) === 0, `${sz.name} ${lang} ⑫ やり方の説明を閉じられる`);
      // 設定：オン／オフ（オンの見た目は、受け取っている状態にして撮る）
      await page.evaluate(() => window.__otecaGo('settings', null));
      await page.getByTestId('settings-push-off').waitFor();
      await shotAt('settings_off');
      await page.evaluate(() => localStorage.setItem('oteca.push', JSON.stringify({ asked: 'yes', on: true })));
      await page.evaluate(() => window.__otecaGo('menu', null));
      await page.evaluate(() => window.__otecaGo('settings', null));
      await page.getByTestId('settings-push-on').waitFor();
      await page.waitForTimeout(300);
      await shotAt('settings_on');
      await page.getByTestId('settings-push-guide').click();
      check((await page.getByTestId('push-guide').count()) === 1, `${sz.name} ${lang} ⑫ 設定からも やり方が開く`);
      await page.getByTestId('push-guide-close').click();
      await ctx.close();
    }
  }
} catch (e) {
  if (e !== 'skip') problems.push(`A とちゅうでエラー：${e?.stack ?? e}`);
} finally {
  await browser.close();
}

// ---------------------------------------------------------------- B：パソコンの Chrome で本当に届く
let chrome = null;
try {
  // パソコンの Chrome（持ち越しのプロフィール。窓は画面の外。headless の Chrome はプッシュのサービスに登録できない）
  const size = SIZES[0];
  const ctx = await chromium.launchPersistentContext(mkdtempSync(join(tmpdir(), 'oteca-push-')), { channel: 'chrome', headless: false, viewport: { width: size.width, height: size.height }, args: ['--window-position=-2400,-2400'] });
  chrome = ctx;
  await ctx.grantPermissions(['notifications'], { origin: 'http://localhost:5175' });
  await routeWorker(ctx);
  const page = await ctx.newPage();
  await toMenu(page, size, { name: 'うけて' });
  await page.getByTestId('menu-chat').click();
  await page.getByTestId('chat-input').waitFor({ timeout: 15000 });
  await page.getByTestId('chat-push').click();
  await page.getByTestId('chat-toast').waitFor({ timeout: 20000 }).catch(() => {});
  const toast = await page.getByTestId('chat-toast').innerText().catch(() => '');
  const subOk = (await admin({ op: 'count' })).json.pushSubs >= 1;
  check(subOk, `B Chrome で受け取りを始められる（サーバーに登録）：${toast}`);
  const me = await page.evaluate(async () => {
    const cs = await import('/src/save/cookieStore.ts');
    return cs.load({ jar: cs.browserCookieJar(), local: window.localStorage, secure: false }).userId;
  });
  const sw = ctx.serviceWorkers()[0] ?? (await ctx.waitForEvent('serviceworker', { timeout: 10000 }));
  // ゲームを閉じる（表に出していない人にだけ届く）
  await page.close();
  for (const r of relays) r.close();
  // 届け係が「閉じた」と分かるまで待つ
  await new Promise((r) => setTimeout(r, 2000));
  const S = await register(W, pid(600, 'e'), 'おくりて');
  await admin({ op: 'push', sub: 'reset' });
  const fd = new FormData();
  fd.set('meta', JSON.stringify({ userId: S.id, token: S.token, v: PROTOCOL, text: `@${me} あそぼう` }));
  const posted = await (await fetch(`${W}/chat/post`, { method: 'POST', headers: { Origin: 'http://localhost:5173' }, body: fd })).json();
  if (process.env.DEBUG_PUSH) console.log('posted', JSON.stringify(posted).slice(0, 200), 'me', me, 'subs', (await admin({ op: 'count' })).json.pushSubs, JSON.stringify((await admin({ op: 'push', sub: '' })).json));
  let shown = [];
  for (let i = 0; i < 30 && !shown.length; i++) {
    await new Promise((r) => setTimeout(r, 1000));
    shown = await sw.evaluate(async () => (await self.registration.getNotifications()).map((n) => ({ title: n.title, body: n.body })));
  }
  const st = (await admin({ op: 'push', sub: '' })).json;
  check(shown.length === 1 && shown[0].body === 'おくりてさんが チャットで あなたを よんでいるよ', `B パソコンの Chrome に、手元の Worker から本当にプッシュ通知が届く：${JSON.stringify(shown)} ${JSON.stringify(st)}`);
  notes.push(`B 届いた通知：${JSON.stringify(shown)}（Worker が送った数 ${st.sent}）`);
  // ⑦ 通知を押した時（本当の通知を押すことは自動ではできないので、Service Worker の押した時の動きは tests/push.sw.test.ts で確かめる）
  //   開いているタブがある時：Service Worker からの知らせで、そのタブがチャットへ（新しいタブは開かない）
  const tab = await ctx.newPage();
  await toMenu(tab, size, { name: 'うけて' });
  const pagesBefore = ctx.pages().length;
  await sw.evaluate(async () => {
    const list = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const mine = list.find((c) => c.url.startsWith(self.registration.scope));
    mine?.postMessage({ t: 'open-chat' });
  });
  const opened = await tab.getByTestId('chat-scene').waitFor({ timeout: 10000 }).then(() => true, () => false);
  check(opened && ctx.pages().length === pagesBefore, `⑦ 開いているタブがあれば、そのタブがチャットへ（新しいタブを開かない。タブの数 ${ctx.pages().length}）`);
  //   開いているタブが無い時：通知が新しく開く URL（?open=chat）で、チャットが開く
  await tab.close();
  const fresh = await ctx.newPage();
  await fresh.goto(BASE + '?open=chat');
  const viaUrl = await fresh.getByTestId('chat-scene').waitFor({ timeout: 15000 }).then(() => true, () => false);
  check(viaUrl && !fresh.url().includes('open=chat'), `⑦ 通知から新しく開いた時（?open=chat）はチャット画面が開く：${fresh.url()}`);
  await fresh.screenshot({ path: 'screenshots/push_1280x720_open_chat.png' });
} catch (e) {
  problems.push(`B とちゅうでエラー：${e?.stack ?? e}`);
} finally {
  await chrome?.close();
  w.stop();
}
console.log(notes.join('\n'));
console.log(problems.length ? problems.join('\n') : '問題なし');
