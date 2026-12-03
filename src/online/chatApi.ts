import type { ChatFileKind } from '../chat/chatConfig';
import { apiBase } from '../config/api';
import { protocolVersion } from '../config/version';
import { adminCall } from './adminApi';

/**
 * チャット（企画者の指示）の Worker の呼び出し。本人の確かめは、ランキングと同じユーザーID と token。
 * 名前とIDはサーバーが登録の情報から決める（ここからは送らない）。
 */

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
  /** 管理者が消した（文とファイルは無い。返信欄は残る） */
  deleted: boolean;
  good?: boolean;
};
/** 開いた時の自分の様子 */
export type ChatMe = { wait: number; files: number; bytes: number; allBytes: number; busy: boolean; suspended: number | null };
export type ChatListRes = { messages: ChatMessage[]; parent?: ChatMessage; more: boolean; lite?: boolean; me?: ChatMe };
export type Ident = { userId: string; token: string };

/** つながらない・おかしな答え：error に 'offline' */
export type ApiRes<T> = { ok: true; status: number; data: T } | { ok: false; status: number; error: string; data?: Record<string, unknown> };

const TIMEOUT_MS = 8000;

async function call<T>(path: string, init?: RequestInit, timeout = TIMEOUT_MS): Promise<ApiRes<T>> {
  const base = apiBase();
  if (!base) return { ok: false, status: 0, error: 'offline' };
  try {
    const res = await fetch(`${base}${path}`, { ...init, signal: AbortSignal.timeout(timeout), cache: 'no-store' });
    const data = (await res.json().catch(() => null)) as Record<string, unknown> | null;
    if (res.ok && data) return { ok: true, status: res.status, data: data as T };
    return { ok: false, status: res.status, error: typeof data?.error === 'string' ? data.error : res.status === 426 ? 'old' : 'server', data: data ?? undefined };
  } catch {
    return { ok: false, status: 0, error: 'offline' };
  }
}

const q = (id: Ident) => `userId=${id.userId}&token=${id.token}&v=${protocolVersion}`;

export function chatList(id: Ident, o: { open?: boolean; before?: number; after?: number; parent?: number } = {}): Promise<ApiRes<ChatListRes>> {
  const p = [q(id), o.open ? 'open=1' : '', o.before ? `before=${o.before}` : '', o.after ? `after=${o.after}` : '', o.parent ? `parent=${o.parent}` : ''].filter(Boolean).join('&');
  return call(`/chat/list?${p}`);
}

export function chatUnread(id: Ident): Promise<ApiRes<{ count: number }>> {
  return call(`/chat/unread?${q(id)}`);
}

const postJson = <T>(path: string, id: Ident, body: Record<string, unknown>) =>
  call<T>(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ userId: id.userId, token: id.token, v: protocolVersion, ...body }) });

export function chatSeen(id: Ident, msgId: number): Promise<ApiRes<{ ok: true }>> {
  return postJson('/chat/seen', id, { id: msgId });
}

export function chatGood(id: Ident, msgId: number): Promise<ApiRes<{ good: boolean; goods: number }>> {
  return postJson('/chat/good', id, { id: msgId });
}

/** 管理者だけ：メッセージ・返信を消す（Worker が管理の合言葉を確かめる。管理者でなければ断られる） */
export function chatAdminDelete(msgId: number) {
  return adminCall<{ ok: true }>('/admin/chat-delete', { id: msgId });
}

/** 送る（ファイルは1つまで。multipart：meta に JSON、file にファイル） */
export function chatPost(id: Ident, o: { text: string; parent?: number | null; file?: Blob | null; w?: number; h?: number }): Promise<ApiRes<{ ok: true; message: ChatMessage }>> {
  const fd = new FormData();
  fd.set('meta', JSON.stringify({ userId: id.userId, token: id.token, v: protocolVersion, text: o.text, parent: o.parent ?? null, w: o.w, h: o.h }));
  if (o.file) fd.set('file', o.file, 'file');
  return call('/chat/post', { method: 'POST', body: fd }, 30000);
}

/** ファイルの場所（読むのは画面に近づいた時だけ。中身は変わらないので端末が覚えておく） */
export function chatFileUrl(f: ChatFile): string | null {
  const base = apiBase();
  return base ? `${base}/chat/file?s=${f.shard}&id=${f.id}` : null;
}
