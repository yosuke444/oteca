import daily from '../data/daily.json';

/**
 * チャット（企画者の指示）の決まりの数。端末と Worker の両方がここを読む（同じ決まりで止める）。
 * ルールの数（RuleSet）ではないので、ここに置く。
 */
const MB = 1024 * 1024;

export const CHAT = {
  /** 1つのメッセージの字数（文字。絵文字も1字） */
  maxChars: 150,
  /** 1つ送ったら、次に送れるまで */
  cooldownMs: 10_000,
  /** 1回に読むメッセージの数（ふつう・混んでいる時） */
  pageSize: 30,
  litePageSize: 10,
  /** 画面に持っておくメッセージの数（これより多いと、遠い方を外す） */
  windowMax: 120,
  /** 返信欄で1回に読む数 */
  repliesPage: 50,
  /** ファイルの上限（バイト）。jpg・png は送る前に縮める（長い辺） */
  fileMax: { jpg: 1 * MB, png: 1 * MB, gif: 2 * MB, mp3: 2 * MB, mp4: 2 * MB },
  imageMaxSide: 1280,
  /** 1人1日：ファイルの数・合計。全体1日：合計 */
  userFilesPerDay: 10,
  userBytesPerDay: 20 * MB,
  allBytesPerDay: 100 * MB,
  /** 通報：1人1日の回数・消すまでの人数 */
  reportsPerDay: 3,
  reportsToDelete: 3,
  /** 「消すまでの3人」に数えるのは、登録してから24時間たったアカウントの通報だけ（使い捨てのアカウントで消せないように） */
  reporterMinAgeMs: 24 * 3600_000,
  /** 送ってから消すまで */
  retentionDays: 30,
  /**
   * ファイルを置くデータベース（D1）：8つ（FILES0〜FILES7）を、4日ずつ順に使う（1つに最大 4日 × 100MB ＝ 400MB。無料プランは1つ 500MB まで）。
   * 一回りは32日なので、同じデータベースに戻ってくる時には、前の分（30日で消す）は もう無い
   */
  fileShards: 8,
  shardDays: 4,
  /** D1 の1行は 2,000,000 バイトまでなので、ファイルは分けて入れる */
  chunkBytes: 900_000,
  /**
   * 無料枠を守る（D1 の書き込み 1日10万行）：全体の1日の投稿がこの数になったら送れなくする（前提 6,000件の少し上）。チャットを開いた回数がこの数を超えたら、読む量を減らす
   * （1回に読む数を減らし、画像・音・動画は押した時だけ読む）
   */
  guardPostsPerDay: 8_000,
  guardOpensPerDay: 10_000,
  /** 1日の区切り（デイリーミッションが入れ替わる時刻。日本時間） */
  resetHour: daily.resetHour,
} as const;

export type ChatFileKind = keyof typeof CHAT.fileMax;

/** チャットの「1日」の番号（日本時間の resetHour で切りかわる。デイリーミッションと同じ） */
export function chatDay(now: number): number {
  return Math.floor((now + (9 - CHAT.resetHour) * 3600_000) / 86_400_000);
}

/** その日のファイルを置くデータベースの番号（0〜7） */
export function fileShardOf(day: number): number {
  return Math.floor(day / CHAT.shardDays) % CHAT.fileShards;
}
