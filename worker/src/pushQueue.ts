import { chatDay } from '../../src/chat/chatConfig';
import { hira } from '../../src/i18n/ja-hira';
import { kanji } from '../../src/i18n/ja-kanji';
import type { Env } from './env';
import { type PushTarget, sendPush } from './webpush';

/**
 * チャットのプッシュ通知を送る順番待ち（企画者の指示）。届け係（GiftHub。Durable Object）の中で動かす。
 * - @c：全員（通知をオンにしている人）へ。ただし全体で10分に1回まで・1人1日3回まで（区切りはデイリーと同じ時刻）
 * - @ID：その人へ。同じ人あては1分に1回までにまとめる（まとめた分は、1分たった時に1回だけ送る）
 * - 送った本人と、その時ゲームを開いて表に出している人（届け係につないでいる人）には送らない
 * - 無料プランの上限（1回の処理で外に送れる数・計算の時間）に引っかからないように、アラームで20こずつ送る
 * - 届かなくなった登録（404・410）は D1 から消す。メッセージの文は通知に入れない
 */

/** 1回のアラームで送る数（無料プランは1回の処理で外へのリクエスト50まで。D1 の分を残す） */
export const PUSH_BATCH = 20;
const ALL_WINDOW_MS = 10 * 60_000;
const ID_WINDOW_MS = 60_000;
const ALL_PER_DAY = 3;

type Sql = DurableObjectState['storage']['sql'];
type ChatMsg = { id: number; userId: string; name: string; all: boolean };

export class PushQueue {
  private ready = false;
  constructor(
    private readonly state: DurableObjectState,
    private readonly env: Env,
    /** その人が今ゲームを開いて表に出しているか（届け係につないでいるか） */
    private readonly online: (userId: string) => boolean,
  ) {}

  private get sql(): Sql {
    const sql = this.state.storage.sql;
    if (!this.ready) {
      sql.exec(`CREATE TABLE IF NOT EXISTS push_q (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT NOT NULL, kind TEXT NOT NULL, endpoint TEXT NOT NULL, p256dh TEXT NOT NULL, auth TEXT NOT NULL, lang TEXT NOT NULL, name TEXT NOT NULL, due INTEGER NOT NULL)`);
      sql.exec(`CREATE TABLE IF NOT EXISTS push_user (user_id TEXT PRIMARY KEY, day INTEGER NOT NULL DEFAULT 0, all_count INTEGER NOT NULL DEFAULT 0, next_id_at INTEGER NOT NULL DEFAULT 0)`);
      sql.exec(`CREATE TABLE IF NOT EXISTS push_kv (k TEXT PRIMARY KEY, v INTEGER NOT NULL)`);
      this.ready = true;
    }
    return sql;
  }

  private kv(k: string): number {
    return Number(this.sql.exec(`SELECT v FROM push_kv WHERE k = ?`, k).toArray()[0]?.v ?? 0);
  }
  private setKv(k: string, v: number): void {
    this.sql.exec(`INSERT INTO push_kv (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v`, k, v);
  }
  private user(id: string): { day: number; all_count: number; next_id_at: number } {
    const r = this.sql.exec(`SELECT day, all_count, next_id_at FROM push_user WHERE user_id = ?`, id).toArray()[0] as { day: number; all_count: number; next_id_at: number } | undefined;
    return r ?? { day: 0, all_count: 0, next_id_at: 0 };
  }
  private windows() {
    const n = (v: string | undefined, d: number) => (v && /^\d+$/.test(v) ? Number(v) : d);
    return { all: n(this.env.PUSH_ALL_WINDOW_MS, ALL_WINDOW_MS), id: n(this.env.PUSH_ID_WINDOW_MS, ID_WINDOW_MS) };
  }

  /** 登録している端末（D1） */
  private async subsOf(userIds: string[] | null, exclude: string): Promise<(PushTarget & { user_id: string; lang: string })[]> {
    const q = userIds
      ? this.env.DB.prepare(`SELECT endpoint, user_id, p256dh, auth, lang FROM push_subs WHERE user_id IN (SELECT value FROM json_each(?)) AND user_id <> ?`).bind(JSON.stringify(userIds), exclude)
      : this.env.DB.prepare(`SELECT endpoint, user_id, p256dh, auth, lang FROM push_subs WHERE user_id <> ?`).bind(exclude);
    return (await q.all<PushTarget & { user_id: string; lang: string }>()).results;
  }

  private add(t: PushTarget & { user_id: string; lang: string }, kind: 'all' | 'id', name: string, due: number): void {
    this.sql.exec(`INSERT INTO push_q (user_id, kind, endpoint, p256dh, auth, lang, name, due) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`, t.user_id, kind, t.endpoint, t.p256dh, t.auth, t.lang, name, due);
  }

  /** 新しいチャットのメッセージ：知らせる人を順番待ちに入れる */
  async onChat(m: ChatMsg, to: string[], now: number): Promise<{ all: number; id: number }> {
    const win = this.windows();
    const day = chatDay(now);
    const done = new Set<string>();
    let allN = 0;
    let idN = 0;
    if (m.all && now - this.kv('last_all') >= win.all) {
      this.setKv('last_all', now);
      const byUser = new Map<string, (PushTarget & { user_id: string; lang: string })[]>();
      for (const s of await this.subsOf(null, m.userId)) byUser.set(s.user_id, [...(byUser.get(s.user_id) ?? []), s]);
      for (const [uid, subs] of byUser) {
        if (this.online(uid)) continue;
        const u = this.user(uid);
        const count = u.day === day ? u.all_count : 0;
        if (count >= ALL_PER_DAY) continue;
        this.sql.exec(
          `INSERT INTO push_user (user_id, day, all_count) VALUES (?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET day = excluded.day, all_count = excluded.all_count`,
          uid,
          day,
          count + 1,
        );
        for (const s of subs) this.add(s, 'all', m.name, now);
        done.add(uid);
        allN += 1;
      }
    }
    const ids = [...new Set(to)].filter((x) => x !== m.userId && !done.has(x) && !this.online(x));
    if (ids.length) {
      const subs = await this.subsOf(ids, m.userId);
      for (const uid of ids) {
        const mine = subs.filter((s) => s.user_id === uid);
        if (!mine.length) continue;
        const u = this.user(uid);
        const pending = this.sql.exec(`SELECT id FROM push_q WHERE user_id = ? AND kind = 'id' AND due > ?`, uid, now).toArray();
        if (pending.length) {
          // 1分の間に もう1つ：待っている通知の名前を新しくするだけ（まとめて1回）
          this.sql.exec(`UPDATE push_q SET name = ? WHERE user_id = ? AND kind = 'id' AND due > ?`, m.name, uid, now);
          continue;
        }
        const due = Math.max(now, u.next_id_at);
        for (const s of mine) this.add(s, 'id', m.name, due);
        this.sql.exec(`INSERT INTO push_user (user_id, next_id_at) VALUES (?, ?) ON CONFLICT(user_id) DO UPDATE SET next_id_at = excluded.next_id_at`, uid, due + win.id);
        idN += 1;
      }
    }
    await this.schedule(now);
    return { all: allN, id: idN };
  }

  /** いちばん早い送る時刻にアラームを合わせる */
  private async schedule(now: number): Promise<void> {
    const r = this.sql.exec(`SELECT MIN(due) AS d FROM push_q`).toArray()[0] as { d: number | null } | undefined;
    if (r?.d === null || r?.d === undefined) return;
    const at = Math.max(r.d, now);
    const cur = await this.state.storage.getAlarm();
    if (cur === null || cur > at) await this.state.storage.setAlarm(at);
  }

  /** アラーム：時刻の来たものを20こまで送る。残りは次のアラームで */
  async alarm(now: number): Promise<void> {
    const rows = this.sql.exec(`SELECT id, user_id, kind, endpoint, p256dh, auth, lang, name FROM push_q WHERE due <= ? ORDER BY due, id LIMIT ?`, now, PUSH_BATCH).toArray() as {
      id: number;
      user_id: string;
      kind: string;
      endpoint: string;
      p256dh: string;
      auth: string;
      lang: string;
      name: string;
    }[];
    const vapid = this.env.VAPID_PUBLIC && this.env.VAPID_PRIVATE ? { publicKey: this.env.VAPID_PUBLIC, privateKey: this.env.VAPID_PRIVATE, subject: this.env.VAPID_SUBJECT || 'https://yosuke444.github.io/oteca/' } : null;
    const gone: string[] = [];
    let sent = 0;
    for (const r of rows) {
      this.sql.exec(`DELETE FROM push_q WHERE id = ?`, r.id);
      // その時ゲームを開いて表に出していれば送らない（ゲームの中の印だけ）
      if (!vapid || this.online(r.user_id)) continue;
      const d = r.lang === 'kanji' ? kanji : hira;
      const name = r.name || d.chat.nameless;
      const body = { title: d.push.title, body: r.kind === 'all' ? d.push.callAll(name) : d.push.callYou(name), tag: `oteca-chat-${r.kind}`, url: './?open=chat' };
      const status = await sendPush(r, body, vapid, now);
      if (status === 404 || status === 410) gone.push(r.endpoint);
      if (status >= 200 && status < 300) sent += 1;
    }
    if (gone.length) await this.env.DB.prepare(`DELETE FROM push_subs WHERE endpoint IN (SELECT value FROM json_each(?))`).bind(JSON.stringify(gone)).run();
    this.setKv('sent', this.kv('sent') + sent);
    this.setKv('gone', this.kv('gone') + gone.length);
    // まだ時刻の来ているものが残っていれば すぐ次へ（1回の処理の上限に引っかからないように分ける）
    const left = this.sql.exec(`SELECT MIN(due) AS d FROM push_q`).toArray()[0] as { d: number | null } | undefined;
    if (left?.d !== null && left?.d !== undefined) await this.state.storage.setAlarm(Math.max(left.d, now + 200));
  }

  /** 確かめ用（手元だけ）：数と、時刻の決まりを戻す */
  test(op: string): Record<string, unknown> {
    if (op === 'reset') {
      this.sql.exec(`DELETE FROM push_kv`);
      this.sql.exec(`DELETE FROM push_user`);
      this.sql.exec(`DELETE FROM push_q`);
    }
    if (op === 'allow-all') this.setKv('last_all', 0);
    return { sent: this.kv('sent'), gone: this.kv('gone'), queued: Number(this.sql.exec(`SELECT COUNT(*) AS n FROM push_q`).toArray()[0]?.n ?? 0) };
  }
}
