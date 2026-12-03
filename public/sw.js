// チャットのプッシュ通知（企画者の指示）の Service Worker。
// 使うのは「プッシュ通知を受け取る」ことと「通知を押した時の動き」だけ。ページやファイルの保存（キャッシュ）には使わない
// （fetch の係を置かないので、ゲームの読みこみには関わらない。更新した時に古い画面が残らない）。
self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('push', (e) => {
  let d = {};
  try {
    d = e.data ? e.data.json() : {};
  } catch {
    d = {};
  }
  const scope = self.registration.scope;
  e.waitUntil(
    self.registration.showNotification(d.title || 'オテカ', {
      body: d.body || '',
      tag: d.tag || 'oteca-chat',
      renotify: true,
      icon: new URL('icons/icon-192.png', scope).href,
      data: { url: new URL(d.url || './?open=chat', scope).href },
    }),
  );
});

// 通知を押した：ゲームのタブが開いていれば、それを前に出してチャットへ（新しいタブを開かない＝複数のタブで動かなくする仕組みに引っかからない）。
// 開いていなければ、チャットを開く URL で新しく開く
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const scope = self.registration.scope;
  e.waitUntil(
    (async () => {
      const list = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      const mine = list.find((c) => c.url.startsWith(scope));
      if (mine) {
        await mine.focus();
        mine.postMessage({ t: 'open-chat' });
        return;
      }
      await self.clients.openWindow((e.notification.data && e.notification.data.url) || new URL('./?open=chat', scope).href);
    })(),
  );
});
