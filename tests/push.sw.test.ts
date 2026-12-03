import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';

/**
 * チャットのプッシュ通知（企画者の指示）の Service Worker（public/sw.js）：
 * ⑦ 通知を押すとチャット画面を開く。開いているタブがあれば新しく開かずに、それを前に出してチャットへ。
 * 受け取りと押した時だけで、ページやファイルの保存（fetch の係・キャッシュ）は しない
 */

const SRC = readFileSync('public/sw.js', 'utf8');
const SCOPE = 'https://yosuke444.github.io/oteca/';

type Handler = (e: unknown) => void;
function load(windows: { url: string }[]) {
  const handlers: Record<string, Handler> = {};
  const log: string[] = [];
  const clients = windows.map((w) => ({
    url: w.url,
    focus: async () => void log.push(`focus ${w.url}`),
    postMessage: (m: unknown) => void log.push(`message ${JSON.stringify(m)}`),
  }));
  const self = {
    addEventListener: (k: string, f: Handler) => void (handlers[k] = f),
    skipWaiting: () => {},
    registration: {
      scope: SCOPE,
      showNotification: async (title: string, o: { body: string; data: { url: string } }) => void log.push(`show ${title} ${o.body} ${o.data.url}`),
    },
    clients: {
      matchAll: async () => clients,
      openWindow: async (url: string) => void log.push(`open ${url}`),
    },
  };
  runInNewContext(SRC, { self, URL });
  const fire = async (k: string, e: Record<string, unknown>) => {
    let wait: Promise<unknown> = Promise.resolve();
    handlers[k]({ ...e, waitUntil: (p: Promise<unknown>) => (wait = p) });
    await wait;
  };
  return { handlers, log, fire };
}

const note = (url = `${SCOPE}?open=chat`) => ({ close: () => {}, data: { url } });

describe('PS01 Service Worker（public/sw.js）', () => {
  it('受け取りと押した時の係だけ（fetch の係・キャッシュは無い）', () => {
    const { handlers } = load([]);
    expect(Object.keys(handlers).sort()).toEqual(['install', 'notificationclick', 'push']);
    expect(SRC).not.toMatch(/caches\.|addEventListener\('fetch'/);
  });
  it('届いたら通知を出す（押した時に開く URL はチャット）', async () => {
    const { fire, log } = load([]);
    await fire('push', { data: { json: () => ({ title: 'オテカ', body: 'あおさんが チャットで あなたを よんでいるよ', url: './?open=chat' }) } });
    expect(log).toEqual([`show オテカ あおさんが チャットで あなたを よんでいるよ ${SCOPE}?open=chat`]);
  });
  it('⑦ ゲームのタブが開いていれば、新しく開かずに それを前に出して、チャットへ', async () => {
    const { fire, log } = load([{ url: 'https://example.com/' }, { url: `${SCOPE}?debug=1` }]);
    await fire('notificationclick', { notification: note() });
    expect(log).toEqual([`focus ${SCOPE}?debug=1`, 'message {"t":"open-chat"}']);
  });
  it('⑦ 開いていなければ、チャットを開く URL で新しく開く', async () => {
    const { fire, log } = load([{ url: 'https://example.com/' }]);
    await fire('notificationclick', { notification: note() });
    expect(log).toEqual([`open ${SCOPE}?open=chat`]);
  });
});
