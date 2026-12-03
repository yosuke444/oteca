-- チャット（企画者の指示）。チャンネルは1つ。ファイルの中身は別のデータベース（oteca-chat-files-0〜7。migrations-files）に置き、ここには目印だけ
-- parent：返信なら親のメッセージの id（返信への返信は無い）。name：送った時の名前（あとで名前を変えても昔のまま）
-- deleted：違う3人から通報されて消した（文とファイルは消して、返信欄は残す）。30日たったものは行ごと消す（Cron）
CREATE TABLE IF NOT EXISTS chat_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  parent INTEGER,
  user_id TEXT NOT NULL,
  name TEXT NOT NULL,
  text TEXT NOT NULL,
  created INTEGER NOT NULL,
  file_id TEXT,
  file_kind TEXT,
  file_size INTEGER,
  file_shard INTEGER,
  file_w INTEGER,
  file_h INTEGER,
  mention_all INTEGER NOT NULL DEFAULT 0,
  goods INTEGER NOT NULL DEFAULT 0,
  replies INTEGER NOT NULL DEFAULT 0,
  reports INTEGER NOT NULL DEFAULT 0,
  deleted INTEGER NOT NULL DEFAULT 0
);
-- 返信欄を読む（返信だけに索引。ふつうのメッセージは書く行を増やさない）
CREATE INDEX IF NOT EXISTS chat_replies ON chat_messages (parent, id) WHERE parent IS NOT NULL;

-- グッド（1人1回）
CREATE TABLE IF NOT EXISTS chat_goods (
  msg_id INTEGER NOT NULL,
  user_id TEXT NOT NULL,
  PRIMARY KEY (msg_id, user_id)
) WITHOUT ROWID;

-- 通報（1人が同じメッセージに1回）
CREATE TABLE IF NOT EXISTS chat_reports (
  msg_id INTEGER NOT NULL,
  user_id TEXT NOT NULL,
  created INTEGER NOT NULL,
  PRIMARY KEY (msg_id, user_id)
) WITHOUT ROWID;

-- 知らせ（@ID はその人、@c は user_id '*'）。閉じていた人が次に開いた時の件数に使う
CREATE TABLE IF NOT EXISTS chat_mentions (
  user_id TEXT NOT NULL,
  msg_id INTEGER NOT NULL,
  sender TEXT NOT NULL,
  PRIMARY KEY (user_id, msg_id)
) WITHOUT ROWID;

-- 1人ごと：最後に送った時刻（10秒）・その日のファイルの数と合計・その日の通報の回数・最後に見たメッセージ
CREATE TABLE IF NOT EXISTS chat_users (
  user_id TEXT PRIMARY KEY,
  last_post INTEGER NOT NULL DEFAULT 0,
  file_day INTEGER NOT NULL DEFAULT 0,
  files INTEGER NOT NULL DEFAULT 0,
  bytes INTEGER NOT NULL DEFAULT 0,
  report_day INTEGER NOT NULL DEFAULT 0,
  reports INTEGER NOT NULL DEFAULT 0,
  seen INTEGER NOT NULL DEFAULT 0
);

-- 全体の1日（デイリーと同じ区切り）：投稿の数・ファイルの合計・チャットを開いた回数（無料枠を守る）
CREATE TABLE IF NOT EXISTS chat_days (
  day INTEGER PRIMARY KEY,
  posts INTEGER NOT NULL DEFAULT 0,
  bytes INTEGER NOT NULL DEFAULT 0,
  opens INTEGER NOT NULL DEFAULT 0
);
