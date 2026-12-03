-- チャットのプッシュ通知（企画者の指示）：端末ごとの受け取りの登録（1人が いくつもの端末で受け取れる）。
-- endpoint：ブラウザの PushSubscription の送り先。p256dh・auth：中身を暗号にする端末の鍵。lang：通知の文の言語（hira・kanji）
-- 届かなくなった登録（404・410）は、送った時に消す。設定でオフにした時も消す
CREATE TABLE IF NOT EXISTS push_subs (
  endpoint TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  lang TEXT NOT NULL DEFAULT 'hira',
  created INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS push_subs_user ON push_subs (user_id);
