-- チャットのファイル（企画者の指示。R2 は使わない）：oteca-chat-files-0〜7 の8つに同じ表を作る。どれに入れるかは送った日で決める（4日ずつ順に）
-- D1 の1行は 2,000,000 バイトまでなので、900,000 バイトずつに分けて入れる（part 0, 1, 2）。kind は part 0 だけ
CREATE TABLE IF NOT EXISTS chat_files (
  id TEXT NOT NULL,
  part INTEGER NOT NULL,
  kind TEXT NOT NULL,
  created INTEGER NOT NULL,
  data BLOB NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS chat_files_id ON chat_files (id, part);
