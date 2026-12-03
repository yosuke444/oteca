import { CHAT, type ChatFileKind, chatDay, fileShardOf } from '../../src/chat/chatConfig';
import { chatMentions, chatTextOk, cleanChatText } from '../../src/chat/chatText';
import { CHAT_MIME, checkChatFile } from '../../src/chat/fileType';
import { findNgWord } from '../../src/chat/ngword';
import { isUserId } from '../../src/save/userId';
import { suspendedUntil } from './admin';
import type { Env } from './env';
import { VERSION_CACHE_MS, VERSION_FETCH_MS, currentProtocol, isTooOld, readProtocol } from './logic/version';
import type { Db } from './ranking';
import { randomHex, sameText, sha256Hex } from './util';

/**
 * チャット（企画者の指示）。チャンネルは1つ。送り主のIDと名前はサーバーが登録の情報から決める（端末から来た名前は使わない）。
 * - 字数・NG ワード・10秒・ファイルの種類と大きさ・1日の量・通報は、ぜんぶサーバーでも確かめる（端末と同じ src/chat の決まり）
 * - ファイルは D1 のファイル専用のデータベース8つ（FILES0〜7）に、送った日で4日ずつ順に入れる（R2 は使わない）
 * - 新しいメッセージ・消したメッセージは、届け係（GiftHub。トロフィあげと同じ WebSocket）で開いている全員にすぐ送る
 * - 30日たったものは Cron（chatCleanup）で、返信・グッド・通報の記録・ファイルごと消す
 */

export type ChatCtx = Db & {
  env: Env;
  giftHub(path: string, init?: RequestInit | Request): Promise<Response>;
  /** ファイルのデータベース（0〜7） */
  files(n: number): Db;
};

export type ChatFile = { id: string; kind: ChatFileKind; size: number; shard: number; w: number; h: number };
export type ChatMessage = {
  id: number;
  parent: number | null;
  userId: string;
  name: string;
  text: string;
  at: number;
  file: ChatFile | null;
  all: boolean;
  goods: number;
  replies: number;
  deleted: boolean;
  /** 自分がグッドを付けているか（読む人ごと。知らせには入れない） */
  good?: boolean;
};

type Row = {
  id: number;
  parent: number | null;
  user_id: string;
  name: string;
  text: string;
  created: number;
  file_id: string | null;
  file_kind: string | null;
  file_size: number | null;
  file_shard: number | null;
  file_w: number | null;
  file_h: number | null;
  mention_all: number;
  goods: number;
  replies: number;
  deleted: number;
};
const COLS = `id, parent, user_id, name, text, created, file_id, file_kind, file_size, file_shard, file_w, file_h, mention_all, goods, replies, deleted`;

function toMessage(r: Row): ChatMessage {
  return {
    id: r.id,
    parent: r.parent,
    userId: r.user_id,
    name: r.name,
    text: r.deleted ? '' : r.text,
    at: r.created,
    file:
      !r.deleted && r.file_id && r.file_kind
        ? { id: r.file_id, kind: r.file_kind as ChatFileKind, size: r.file_size ?? 0, shard: r.file_shard ?? 0, w: r.file_w ?? 0, h: r.file_h ?? 0 }
        : null,
    all: r.mention_all === 1,
    goods: r.goods,
    replies: r.replies,
    deleted: r.deleted === 1,
  };
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
}

const isToken = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f]{32}$/.test(v);
const isMsgId = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) > 0;
const num = (v: string | null): number | null => (v !== null && /^\d{1,15}$/.test(v) ? Number(v) : null);

/** 本人か（token）。名前もいっしょに読む（送った時の名前に使う。サーバーの登録の名前だけを信じる） */
async function authUser(c: ChatCtx, userId: unknown, token: unknown): Promise<{ id: string; name: string } | null> {
  if (!isUserId(userId) || !isToken(token)) return null;
  const row = (await c.all<{ token_hash: string; name: string | null; name_banned: number | null }>(`SELECT token_hash, name, name_banned FROM players WHERE id = ?`, userId))[0];
  if (!row || !row.token_hash || !sameText(row.token_hash, await sha256Hex(token))) return null;
  return { id: userId, name: row.name_banned ? '' : (row.name ?? '') };
}

// ---------------------------------------------------------------- 古い版の端末は入れない（オンライン対戦と同じ。公開しているゲームの version.json）
let published: { at: number; p: number | null } | null = null;
async function protocolNow(env: Env, now: number): Promise<number> {
  const url = env.GAME_VERSION_URL;
  if (!url) return currentProtocol(null);
  if (!published || now - published.at >= VERSION_CACHE_MS) {
    let p: number | null = null;
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(VERSION_FETCH_MS) });
      p = res.ok ? readProtocol(await res.json()) : null;
    } catch {
      p = null;
    }
    published = { at: now, p: p ?? published?.p ?? null };
  }
  return currentProtocol(published.p);
}
async function tooOld(env: Env, v: unknown, now: number): Promise<boolean> {
  const n = typeof v === 'string' ? Number(v) : v;
  if (!Number.isInteger(n)) return true;
  return isTooOld(n as number, await protocolNow(env, now));
}

// ---------------------------------------------------------------- 入り口
export async function chatRoute(p: string, req: Request, c: ChatCtx, url: URL, now: number): Promise<Response | null> {
  if (!p.startsWith('/chat/')) return null;
  const q = url.searchParams;

  // ファイル（だれでも読める。id は推測できない32桁）。正しい Content-Type と nosniff。消えたものは 404
  if (p === '/chat/file' && req.method === 'GET') return getFile(c, num(q.get('s')), q.get('id'));

  if (req.method === 'GET') {
    const me = await authUser(c, q.get('userId'), q.get('token'));
    if (!me) return json({ error: 'auth' }, 401);
    if (await tooOld(c.env, q.get('v'), now)) return json({ error: 'old' }, 426);
    if (p === '/chat/list') return list(c, me.id, { before: num(q.get('before')), after: num(q.get('after')), parent: num(q.get('parent')), open: q.get('open') === '1' }, now);
    if (p === '/chat/unread') return unread(c, me.id);
    return json({ error: 'not found' }, 404);
  }
  if (req.method !== 'POST') return json({ error: 'not found' }, 404);

  // 投稿はファイルを付けられるので multipart（meta に JSON、file にファイル）。ほかは JSON
  let b: Record<string, unknown> = {};
  let file: Uint8Array | null = null;
  // 大きすぎる送りものは、中身を読む前に断る（ファイル 2MB ＋ 文と目印）
  if (Number(req.headers.get('content-length') ?? 0) > 2 * 1024 * 1024 + 64 * 1024) return json({ error: 'size' }, 413);
  const type = req.headers.get('content-type') ?? '';
  try {
    if (type.startsWith('multipart/form-data')) {
      const form = await req.formData();
      const meta = form.get('meta');
      b = typeof meta === 'string' ? (JSON.parse(meta) as Record<string, unknown>) : {};
      const f = form.get('file') as unknown;
      if (f && typeof f === 'object' && 'arrayBuffer' in (f as Blob)) {
        // 大きすぎるものは中身を読む前に断る
        if ((f as Blob).size > 2 * 1024 * 1024 + 1024) return json({ error: 'size' }, 413);
        file = new Uint8Array(await (f as Blob).arrayBuffer());
      }
    } else b = ((await req.json()) as Record<string, unknown>) ?? {};
  } catch {
    return json({ error: 'bad' }, 400);
  }
  if (!b || typeof b !== 'object') return json({ error: 'bad' }, 400);
  const me = await authUser(c, b.userId, b.token);
  if (!me) return json({ error: 'auth' }, 401);
  if (await tooOld(c.env, b.v, now)) return json({ error: 'old' }, 426);
  if (p === '/chat/seen') return seen(c, me.id, b.id);
  // 停止中は読めるが書けない（投稿・グッド・通報）
  const sus = await suspendedUntil(c, [me.id], now);
  if (me.id in sus) return json({ error: 'suspended', until: sus[me.id] }, 403);
  if (p === '/chat/post') return post(c, me, b, file, now);
  if (p === '/chat/good') return good(c, me.id, b.id);
  if (p === '/chat/report') return report(c, me.id, b.id, now);
  return json({ error: 'not found' }, 404);
}

// ---------------------------------------------------------------- 読む
async function myGoods(c: ChatCtx, userId: string, ids: number[]): Promise<Set<number>> {
  if (!ids.length) return new Set();
  const rows = await c.all<{ msg_id: number }>(`SELECT msg_id FROM chat_goods WHERE user_id = ? AND msg_id IN (SELECT value FROM json_each(?))`, userId, JSON.stringify(ids));
  return new Set(rows.map((r) => r.msg_id));
}

async function list(c: ChatCtx, userId: string, o: { before: number | null; after: number | null; parent: number | null; open: boolean }, now: number): Promise<Response> {
  const day = chatDay(now);
  let lite = false;
  let me: Record<string, unknown> | undefined;
  if (o.open) {
    // 開いた回数を数える（無料枠を守る：多い日は読む量を減らす）。自分の残り（10秒・ファイル・通報）と停止中か
    const d = (await c.all<{ opens: number; bytes: number; posts: number }>(`INSERT INTO chat_days (day, opens) VALUES (?, 1) ON CONFLICT(day) DO UPDATE SET opens = opens + 1 RETURNING opens, bytes, posts`, day))[0];
    lite = (d?.opens ?? 0) > CHAT.guardOpensPerDay;
    const u = (await c.all<{ last_post: number; file_day: number; files: number; bytes: number; report_day: number; reports: number }>(`SELECT last_post, file_day, files, bytes, report_day, reports FROM chat_users WHERE user_id = ?`, userId))[0];
    const sus = await suspendedUntil(c, [userId], now);
    me = {
      wait: Math.max(0, (u?.last_post ?? 0) + CHAT.cooldownMs - now),
      files: u && u.file_day === day ? u.files : 0,
      bytes: u && u.file_day === day ? u.bytes : 0,
      reports: u && u.report_day === day ? u.reports : 0,
      allBytes: d?.bytes ?? 0,
      busy: (d?.posts ?? 0) >= CHAT.guardPostsPerDay,
      suspended: userId in sus ? sus[userId] : null,
    };
  }
  const size = o.parent !== null ? CHAT.repliesPage : lite ? CHAT.litePageSize : CHAT.pageSize;
  let rows: Row[];
  let parentRow: Row | undefined;
  if (o.parent !== null) {
    parentRow = (await c.all<Row>(`SELECT ${COLS} FROM chat_messages WHERE id = ? AND parent IS NULL`, o.parent))[0];
    if (!parentRow) return json({ error: 'gone' }, 404);
    rows = await c.all<Row>(
      o.before !== null
        ? `SELECT ${COLS} FROM chat_messages WHERE parent = ? AND id < ? ORDER BY id DESC LIMIT ?`
        : o.after !== null
          ? `SELECT ${COLS} FROM chat_messages WHERE parent = ? AND id > ? ORDER BY id ASC LIMIT ?`
          : `SELECT ${COLS} FROM chat_messages WHERE parent = ? AND id > ? ORDER BY id DESC LIMIT ?`,
      o.parent,
      o.before ?? o.after ?? 0,
      size + 1,
    );
  } else if (o.after !== null) {
    rows = await c.all<Row>(`SELECT ${COLS} FROM chat_messages WHERE parent IS NULL AND id > ? ORDER BY id ASC LIMIT ?`, o.after, size + 1);
  } else {
    rows = await c.all<Row>(
      `SELECT ${COLS} FROM chat_messages WHERE parent IS NULL${o.before !== null ? ' AND id < ?' : ''} ORDER BY id DESC LIMIT ?`,
      ...(o.before !== null ? [o.before, size + 1] : [size + 1]),
    );
  }
  const more = rows.length > size;
  rows = rows.slice(0, size);
  if (o.after === null) rows.reverse();
  const all = parentRow ? [parentRow, ...rows] : rows;
  const goods = await myGoods(c, userId, all.map((r) => r.id));
  const out = (r: Row): ChatMessage => ({ ...toMessage(r), good: goods.has(r.id) });
  if (o.open) {
    // 開いた：ここまでの知らせは見たことにする
    await c.run(
      `INSERT INTO chat_users (user_id, seen) VALUES (?, (SELECT COALESCE(MAX(id), 0) FROM chat_messages)) ON CONFLICT(user_id) DO UPDATE SET seen = MAX(seen, excluded.seen)`,
      userId,
    );
  }
  return json({ messages: rows.map(out), parent: parentRow ? out(parentRow) : undefined, more, lite: o.open ? lite : undefined, me });
}

/** 前にチャットを見た後の知らせ（@c と自分あて。自分が送ったものは数えない。99まで） */
async function unread(c: ChatCtx, userId: string): Promise<Response> {
  const u = (await c.all<{ seen: number }>(`SELECT seen FROM chat_users WHERE user_id = ?`, userId))[0];
  if (!u) {
    // はじめて：今までの分は数えない
    await c.run(`INSERT INTO chat_users (user_id, seen) VALUES (?, (SELECT COALESCE(MAX(id), 0) FROM chat_messages)) ON CONFLICT(user_id) DO NOTHING`, userId);
    return json({ count: 0 });
  }
  const n = (
    await c.all<{ n: number }>(
      `SELECT COUNT(*) AS n FROM (SELECT 1 FROM chat_mentions WHERE user_id IN (?, '*') AND msg_id > ? AND sender <> ? LIMIT 99)`,
      userId,
      u.seen,
      userId,
    )
  )[0]?.n;
  return json({ count: n ?? 0 });
}

/** チャットを見ている間に届いたものも、見たことにする（チャットを出る時） */
async function seen(c: ChatCtx, userId: string, id: unknown): Promise<Response> {
  if (!isMsgId(id)) return json({ error: 'bad' }, 400);
  await c.run(`INSERT INTO chat_users (user_id, seen) VALUES (?, ?) ON CONFLICT(user_id) DO UPDATE SET seen = MAX(seen, excluded.seen)`, userId, id);
  return json({ ok: true });
}

// ---------------------------------------------------------------- 送る
async function post(c: ChatCtx, me: { id: string; name: string }, b: Record<string, unknown>, file: Uint8Array | null, now: number): Promise<Response> {
  const text = cleanChatText(typeof b.text === 'string' ? b.text : '');
  if (!chatTextOk(text)) return json({ error: 'long' }, 400);
  if (!text && !file) return json({ error: 'empty' }, 400);
  if (findNgWord(text)) return json({ error: 'ng' }, 400);
  let kind: ChatFileKind | null = null;
  if (file) {
    const chk = checkChatFile(file);
    if (!chk.ok) return json({ error: chk.reason === 'size' ? 'size' : 'type' }, 400);
    kind = chk.kind;
  }
  // 返信：親は返信でない・消されていない・ある
  const parent = b.parent === undefined || b.parent === null ? null : b.parent;
  if (parent !== null) {
    if (!isMsgId(parent)) return json({ error: 'bad' }, 400);
    const pr = (await c.all<{ parent: number | null; deleted: number }>(`SELECT parent, deleted FROM chat_messages WHERE id = ?`, parent))[0];
    if (!pr || pr.parent !== null) return json({ error: 'gone' }, 404);
    if (pr.deleted) return json({ error: 'gone' }, 409);
  }
  const day = chatDay(now);
  // 無料枠を守る：全体の1日の投稿が多すぎる日は止める
  const d = (await c.all<{ posts: number }>(`SELECT posts FROM chat_days WHERE day = ?`, day))[0];
  if ((d?.posts ?? 0) >= CHAT.guardPostsPerDay) return json({ error: 'busy' }, 503);

  // 10秒（同じ時に2回来ても1回だけ通る：条件つきで書いて、書けたかで決める）
  const cool = await c.run(
    `INSERT INTO chat_users (user_id, last_post) VALUES (?, ?) ON CONFLICT(user_id) DO UPDATE SET last_post = excluded.last_post WHERE last_post <= ?`,
    me.id,
    now,
    now - CHAT.cooldownMs,
  );
  if (!cool.meta.changes) {
    const last = (await c.all<{ last_post: number }>(`SELECT last_post FROM chat_users WHERE user_id = ?`, me.id))[0]?.last_post ?? now;
    return json({ error: 'cooldown', wait: Math.max(1, last + CHAT.cooldownMs - now) }, 429);
  }
  const undoCooldown = () => c.run(`UPDATE chat_users SET last_post = 0 WHERE user_id = ? AND last_post = ?`, me.id, now);

  let fileId: string | null = null;
  const shard = fileShardOf(day);
  if (file && kind) {
    // 全体の1日（100MB）→ 1人1日（10ファイル・20MB）の順に取っておく。だめなら戻す
    const all = await c.run(
      `INSERT INTO chat_days (day, bytes) VALUES (?, ?) ON CONFLICT(day) DO UPDATE SET bytes = bytes + excluded.bytes WHERE bytes + excluded.bytes <= ?`,
      day,
      file.length,
      CHAT.allBytesPerDay,
    );
    if (!all.meta.changes || file.length > CHAT.allBytesPerDay) {
      await undoCooldown();
      return json({ error: 'full_all' }, 429);
    }
    const mine = await c.run(
      `UPDATE chat_users SET file_day = ?, files = CASE WHEN file_day = ? THEN files + 1 ELSE 1 END, bytes = CASE WHEN file_day = ? THEN bytes + ? ELSE ? END
       WHERE user_id = ? AND (file_day <> ? OR (files < ? AND bytes + ? <= ?))`,
      day,
      day,
      day,
      file.length,
      file.length,
      me.id,
      day,
      CHAT.userFilesPerDay,
      file.length,
      CHAT.userBytesPerDay,
    );
    if (!mine.meta.changes || file.length > CHAT.userBytesPerDay) {
      await c.run(`UPDATE chat_days SET bytes = bytes - ? WHERE day = ?`, file.length, day);
      await undoCooldown();
      return json({ error: 'full_user' }, 429);
    }
    // ファイルの中身（900,000 バイトずつ）。書けなかったら、取っておいた量と10秒を戻す
    fileId = randomHex(16);
    const parts: { q: string; binds: unknown[] }[] = [];
    for (let i = 0, part = 0; i < file.length; i += CHAT.chunkBytes, part++)
      parts.push({ q: `INSERT INTO chat_files (id, part, kind, created, data) VALUES (?, ?, ?, ?, ?)`, binds: [fileId, part, kind, now, file.slice(i, i + CHAT.chunkBytes)] });
    try {
      await c.files(shard).batch(parts);
    } catch (e) {
      await c.batch([
        { q: `UPDATE chat_days SET bytes = MAX(0, bytes - ?) WHERE day = ?`, binds: [file.length, day] },
        { q: `UPDATE chat_users SET files = MAX(0, files - 1), bytes = MAX(0, bytes - ?) WHERE user_id = ? AND file_day = ?`, binds: [file.length, me.id, day] },
      ]);
      await undoCooldown();
      throw e;
    }
  }
  const w = file && (kind === 'jpg' || kind === 'png' || kind === 'gif') ? clampDim(b.w) : 0;
  const h = w ? clampDim(b.h) : 0;
  const ment = chatMentions(text);
  const ins = await c.run(
    `INSERT INTO chat_messages (parent, user_id, name, text, created, file_id, file_kind, file_size, file_shard, file_w, file_h, mention_all) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    parent,
    me.id,
    me.name,
    text,
    now,
    fileId,
    kind,
    file ? file.length : null,
    file ? shard : null,
    w || null,
    h || null,
    ment.all ? 1 : 0,
  );
  const id = Number(ins.meta.last_row_id);
  const targets = [...(ment.all ? ['*'] : []), ...ment.ids.filter((x) => x !== me.id)];
  await c.batch([
    { q: `INSERT INTO chat_days (day, posts) VALUES (?, 1) ON CONFLICT(day) DO UPDATE SET posts = posts + 1`, binds: [day] },
    ...(parent !== null ? [{ q: `UPDATE chat_messages SET replies = replies + 1 WHERE id = ?`, binds: [parent] }] : []),
    ...(targets.length
      ? [{ q: `INSERT INTO chat_mentions (user_id, msg_id, sender) SELECT value, ?, ? FROM json_each(?) WHERE true ON CONFLICT DO NOTHING`, binds: [id, me.id, JSON.stringify(targets)] }]
      : []),
  ]);
  const msg: ChatMessage = {
    id,
    parent: parent as number | null,
    userId: me.id,
    name: me.name,
    text,
    at: now,
    file: fileId && kind ? { id: fileId, kind, size: file!.length, shard, w, h } : null,
    all: ment.all,
    goods: 0,
    replies: 0,
    deleted: false,
  };
  await broadcast(c, { t: 'chat', m: msg, to: ment.ids.filter((x) => x !== me.id) });
  return json({ ok: true, message: { ...msg, good: false } });
}

const clampDim = (v: unknown) => (Number.isInteger(v) ? Math.min(4096, Math.max(1, v as number)) : 0);

/** 開いている全員に送る（届け係。失敗しても投稿はできている：開き直した時に読める） */
async function broadcast(c: ChatCtx, body: unknown): Promise<void> {
  try {
    await c.giftHub('/chat', { method: 'POST', body: JSON.stringify(body) });
  } catch (e) {
    console.error(e);
  }
}

// ---------------------------------------------------------------- グッド（1人1回。もう一度で取り消し）
async function good(c: ChatCtx, userId: string, id: unknown): Promise<Response> {
  if (!isMsgId(id)) return json({ error: 'bad' }, 400);
  const m = (await c.all<{ deleted: number }>(`SELECT deleted FROM chat_messages WHERE id = ?`, id))[0];
  if (!m) return json({ error: 'gone' }, 404);
  if (m.deleted) return json({ error: 'gone' }, 409);
  const add = await c.run(`INSERT INTO chat_goods (msg_id, user_id) VALUES (?, ?) ON CONFLICT DO NOTHING`, id, userId);
  if (add.meta.changes) {
    const r = await c.all<{ goods: number }>(`UPDATE chat_messages SET goods = goods + 1 WHERE id = ? RETURNING goods`, id);
    return json({ good: true, goods: r[0]?.goods ?? 1 });
  }
  const del = await c.run(`DELETE FROM chat_goods WHERE msg_id = ? AND user_id = ?`, id, userId);
  const r = del.meta.changes
    ? await c.all<{ goods: number }>(`UPDATE chat_messages SET goods = MAX(0, goods - 1) WHERE id = ? RETURNING goods`, id)
    : await c.all<{ goods: number }>(`SELECT goods FROM chat_messages WHERE id = ?`, id);
  return json({ good: false, goods: r[0]?.goods ?? 0 });
}

// ---------------------------------------------------------------- 通報（同じメッセージに1回・1日3回。違う3人で消す。ぜんぶサーバーで数える）
async function report(c: ChatCtx, userId: string, id: unknown, now: number): Promise<Response> {
  if (!isMsgId(id)) return json({ error: 'bad' }, 400);
  const m = (await c.all<{ user_id: string; parent: number | null; deleted: number; file_id: string | null; file_shard: number | null }>(
    `SELECT user_id, parent, deleted, file_id, file_shard FROM chat_messages WHERE id = ?`,
    id,
  ))[0];
  if (!m) return json({ error: 'gone' }, 404);
  if (m.user_id === userId) return json({ error: 'own' }, 400);
  if (m.deleted) return json({ error: 'gone' }, 409);
  if ((await c.all(`SELECT 1 FROM chat_reports WHERE msg_id = ? AND user_id = ?`, id, userId)).length) return json({ error: 'again' }, 409);
  const day = chatDay(now);
  await c.run(`INSERT INTO chat_users (user_id) VALUES (?) ON CONFLICT(user_id) DO NOTHING`, userId);
  const take = await c.run(
    `UPDATE chat_users SET report_day = ?, reports = CASE WHEN report_day = ? THEN reports + 1 ELSE 1 END WHERE user_id = ? AND (report_day <> ? OR reports < ?)`,
    day,
    day,
    userId,
    day,
    CHAT.reportsPerDay,
  );
  if (!take.meta.changes) return json({ error: 'limit' }, 429);
  const ins = await c.run(`INSERT INTO chat_reports (msg_id, user_id, created) VALUES (?, ?, ?) ON CONFLICT DO NOTHING`, id, userId, now);
  if (!ins.meta.changes) {
    await c.run(`UPDATE chat_users SET reports = MAX(0, reports - 1) WHERE user_id = ? AND report_day = ?`, userId, day);
    return json({ error: 'again' }, 409);
  }
  // 作ったばかりのアカウント（24時間たっていない）の通報は、記録はするが「消すまでの3人」には数えない
  // （使い捨てのアカウントを3つ作って、ほかの人のメッセージを消せないように）
  const created = (await c.all<{ created: number }>(`SELECT created FROM players WHERE id = ?`, userId))[0]?.created ?? now;
  if (now - created < CHAT.reporterMinAgeMs) return json({ ok: true, deleted: false });
  const n = (await c.all<{ reports: number }>(`UPDATE chat_messages SET reports = reports + 1 WHERE id = ? RETURNING reports`, id))[0]?.reports ?? 0;
  if (n < CHAT.reportsToDelete) return json({ ok: true, deleted: false });
  // 違う3人：文とファイルを消して「このメッセージは けされました」だけ残す（返信欄は残す）
  await c.batch([
    { q: `UPDATE chat_messages SET deleted = 1, text = '', file_id = NULL, file_kind = NULL, file_size = NULL, file_shard = NULL, file_w = NULL, file_h = NULL, mention_all = 0 WHERE id = ?`, binds: [id] },
    { q: `DELETE FROM chat_mentions WHERE msg_id = ?`, binds: [id] },
  ]);
  if (m.file_id && m.file_shard !== null) await c.files(m.file_shard).run(`DELETE FROM chat_files WHERE id = ?`, m.file_id);
  await broadcast(c, { t: 'chat-del', id, parent: m.parent });
  return json({ ok: true, deleted: true });
}

// ---------------------------------------------------------------- ファイルを返す
async function getFile(c: ChatCtx, shard: number | null, id: string | null): Promise<Response> {
  const none = () => new Response('not found', { status: 404, headers: { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' } });
  if (shard === null || shard >= CHAT.fileShards || !id || !/^[0-9a-f]{32}$/.test(id)) return none();
  const rows = await c.files(shard).all<{ kind: string; data: ArrayBuffer | number[] }>(`SELECT kind, data FROM chat_files WHERE id = ? ORDER BY part`, id);
  if (!rows.length) return none();
  const kind = rows[0].kind as ChatFileKind;
  const parts = rows.map((r) => (r.data instanceof ArrayBuffer ? new Uint8Array(r.data) : Uint8Array.from(r.data)));
  const out = new Uint8Array(parts.reduce((t, x) => t + x.length, 0));
  let at = 0;
  for (const x of parts) {
    out.set(x, at);
    at += x.length;
  }
  return new Response(out, {
    headers: {
      'content-type': CHAT_MIME[kind] ?? 'application/octet-stream',
      'x-content-type-options': 'nosniff',
      // 中身は変わらない（消えたら 404）。端末が覚えておけば、2回目からは Worker を使わない
      'cache-control': 'public, max-age=2592000, immutable',
      'content-security-policy': "default-src 'none'; sandbox",
      'content-disposition': `inline; filename="oteca-${id.slice(0, 8)}.${kind}"`,
    },
  });
}

// ---------------------------------------------------------------- 30日で消す（Cron）
export async function chatCleanup(c: ChatCtx, now: number): Promise<{ messages: number; files: number }> {
  const cutoff = now - CHAT.retentionDays * 86_400_000;
  // id は送った順なので、30日たったものは「ある id より前」にまとまっている。古い方から数えて最初の新しいものを探す
  // （表の全部を読まない：読むのは消すものの数だけ）
  const firstNew = (await c.all<{ id: number }>(`SELECT id FROM chat_messages WHERE created >= ? ORDER BY id LIMIT 1`, cutoff))[0]?.id;
  const cut = firstNew ?? ((await c.all<{ id: number | null }>(`SELECT MAX(id) AS id FROM chat_messages`))[0]?.id ?? 0) + 1;
  // 消すもの：30日たったメッセージと、30日たった親への返信（親といっしょに消す。返信の索引で探す）
  const target = `SELECT id FROM chat_messages WHERE id < ?1 UNION SELECT id FROM chat_messages WHERE parent < ?1 AND parent IS NOT NULL`;
  const files = await c.all<{ file_id: string; file_shard: number }>(`SELECT file_id, file_shard FROM chat_messages WHERE id IN (${target}) AND file_id IS NOT NULL`, cut);
  const messages = (await c.all<{ n: number }>(`SELECT COUNT(*) AS n FROM (${target})`, cut))[0]?.n ?? 0;
  if (messages)
    await c.batch([
      { q: `DELETE FROM chat_goods WHERE msg_id IN (${target})`, binds: [cut] },
      { q: `DELETE FROM chat_reports WHERE msg_id IN (${target})`, binds: [cut] },
      { q: `DELETE FROM chat_mentions WHERE msg_id IN (${target})`, binds: [cut] },
      { q: `DELETE FROM chat_messages WHERE parent < ? AND parent IS NOT NULL`, binds: [cut] },
      { q: `DELETE FROM chat_messages WHERE id < ?`, binds: [cut] },
    ]);
  // 全体の1日の数は40日分だけ残す
  await c.run(`DELETE FROM chat_days WHERE day < ?`, chatDay(now) - 40);
  let removed = 0;
  for (let s = 0; s < CHAT.fileShards; s++) {
    const ids = files.filter((f) => f.file_shard === s).map((f) => f.file_id);
    const db = c.files(s);
    if (ids.length) removed += (await db.run(`DELETE FROM chat_files WHERE id IN (SELECT value FROM json_each(?))`, JSON.stringify(ids))).meta.changes ?? 0;
    // 念のため：30日たったファイル（メッセージが先に消えていた時など）
    removed += (await db.run(`DELETE FROM chat_files WHERE created < ?`, cutoff)).meta.changes ?? 0;
  }
  return { messages, files: removed };
}

// ---------------------------------------------------------------- 確かめ用（管理キーの時だけ。scripts/worker-test.mjs）
export async function chatTestOp(c: ChatCtx, b: Record<string, unknown>, now: number): Promise<Response> {
  switch (b.op) {
    case 'cooldown':
      // 10秒を待たずに次を送れるようにする
      if (!isUserId(b.userId)) return json({ error: 'bad' }, 400);
      await c.run(`UPDATE chat_users SET last_post = 0 WHERE user_id = ?`, b.userId);
      return json({ ok: true });
    case 'age': {
      // メッセージとファイルを days 日前に送ったことにする（ids が無ければ全部）
      const ms = Number(b.days) * 86_400_000;
      if (!Number.isFinite(ms)) return json({ error: 'bad' }, 400);
      const ids = Array.isArray(b.ids) ? (b.ids as unknown[]).filter(isMsgId) : null;
      const rows = await c.all<{ file_id: string | null; file_shard: number | null }>(
        `UPDATE chat_messages SET created = created - ? WHERE ${ids ? 'id IN (SELECT value FROM json_each(?))' : 'true'} RETURNING file_id, file_shard`,
        ...(ids ? [ms, JSON.stringify(ids)] : [ms]),
      );
      for (const r of rows) if (r.file_id && r.file_shard !== null) await c.files(r.file_shard).run(`UPDATE chat_files SET created = created - ? WHERE id = ?`, ms, r.file_id);
      return json({ ok: true, changed: rows.length });
    }
    case 'age-players':
      // 登録した日を days 日前にする（通報を「消すまでの3人」に数える、24時間たったアカウントにする）
      await c.run(`UPDATE players SET created = created - ?`, Number(b.days) * 86_400_000 || 0);
      return json({ ok: true });
    case 'cleanup':
      return json(await chatCleanup(c, Number.isSafeInteger(b.now) ? (b.now as number) : now));
    case 'day': {
      // 今日の全体の数を書きかえる（100MB・混んでいる日の確かめ）
      const day = chatDay(now);
      await c.run(`INSERT INTO chat_days (day) VALUES (?) ON CONFLICT(day) DO NOTHING`, day);
      for (const k of ['bytes', 'posts', 'opens'] as const)
        if (Number.isSafeInteger(b[k])) await c.run(`UPDATE chat_days SET ${k} = ? WHERE day = ?`, b[k], day);
      return json({ ok: true });
    }
    case 'count': {
      const n = async (q: string) => (await c.all<{ n: number }>(q))[0]?.n ?? 0;
      let files = 0;
      for (let s = 0; s < CHAT.fileShards; s++) files += (await c.files(s).all<{ n: number }>(`SELECT COUNT(*) AS n FROM chat_files`))[0]?.n ?? 0;
      return json({
        messages: await n(`SELECT COUNT(*) AS n FROM chat_messages`),
        goods: await n(`SELECT COUNT(*) AS n FROM chat_goods`),
        reports: await n(`SELECT COUNT(*) AS n FROM chat_reports`),
        mentions: await n(`SELECT COUNT(*) AS n FROM chat_mentions`),
        fileParts: files,
      });
    }
    case 'seed': {
      // たくさんのメッセージを入れる（1000件の速さを測る）
      const n = Math.min(5000, Math.max(1, Number(b.n) || 0));
      if (!isUserId(b.userId)) return json({ error: 'bad' }, 400);
      await c.run(
        `WITH RECURSIVE k(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM k WHERE i < ?)
         INSERT INTO chat_messages (user_id, name, text, created) SELECT ?, ?, 'メッセージ ' || i || (CASE WHEN i % 3 = 0 THEN ' ながめの ぶんしょう で ２ぎょうに なる ことも ある よ。' ELSE '' END), ? - (? - i) * 1000 FROM k`,
        n,
        b.userId,
        typeof b.name === 'string' ? b.name : 'seed',
        now,
        n,
      );
      return json({ ok: true });
    }
  }
  return json({ error: 'bad' }, 400);
}
