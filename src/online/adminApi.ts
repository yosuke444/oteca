import { apiBase } from '../config/api';

/**
 * 管理者メニュー（v2.0-J。SPEC §7 S20）とサーバーの やりとり。
 * パスワード（管理キー）は Worker が確かめる。端末には覚えない（ログインで受け取る「管理の合言葉」だけを、このページの間だけ覚える）。
 * 管理者になっている状態は、ページを閉じるか再読み込みするまで（企画者の指示。チャットの「けす」。保存領域には書かない＝メモリだけ）。
 */

const TIMEOUT_MS = 10000;

type Session = { session: string; expires: number };

/** 管理の合言葉（メモリだけ。ページを閉じる・再読み込みすると消える） */
let current: Session | null = null;

function readSession(): Session | null {
  return current && current.expires > Date.now() ? current : null;
}

function writeSession(s: Session | null): void {
  current = s;
}

/** 管理者になっているか（ページを閉じる・再読み込みするまで） */
export function isAdmin(): boolean {
  return readSession() !== null;
}

/** 管理者メニューから出る（サーバーの合言葉も消す。つながらなくても、端末からは消す） */
export function logoutAdmin(): void {
  const s = readSession();
  writeSession(null);
  if (s) void call('/admin/logout', { session: s.session }, { 'x-admin-session': s.session });
}

export type AdminResult<T> = { ok: true; data: T } | { ok: false; status: number; data: Record<string, unknown> | null };

async function call<T>(path: string, body: unknown, headers: Record<string, string> = {}): Promise<AdminResult<T>> {
  const base = apiBase();
  if (!base) return { ok: false, status: 0, data: null };
  const ctl = new AbortController();
  const id = setTimeout(() => ctl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(`${base}${path}`, { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'text/plain;charset=UTF-8', ...headers }, signal: ctl.signal });
    const data = (await res.json().catch(() => null)) as Record<string, unknown> | null;
    return res.ok ? { ok: true, data: data as T } : { ok: false, status: res.status, data };
  } catch {
    return { ok: false, status: 0, data: null };
  } finally {
    clearTimeout(id);
  }
}

/**
 * パスワードで入る。正しければ「管理の合言葉」をタブの間だけ覚える
 * @returns ok／wrong（あと left 回）／locked（until まで入れない）／offline
 */
export async function loginAdmin(password: string): Promise<{ kind: 'ok' } | { kind: 'wrong'; left: number } | { kind: 'locked'; until: number } | { kind: 'offline' }> {
  const r = await call<Session>('/admin-login', { password });
  if (r.ok) {
    writeSession({ session: r.data.session, expires: r.data.expires });
    return { kind: 'ok' };
  }
  if (r.status === 423) return { kind: 'locked', until: Number(r.data?.until ?? 0) };
  if (r.status === 401) return { kind: 'wrong', left: Number(r.data?.left ?? 0) };
  return { kind: 'offline' };
}

/** 管理者の道を呼ぶ（合言葉が切れていたら忘れる） */
export async function adminCall<T>(path: string, body: unknown = {}): Promise<AdminResult<T>> {
  const s = readSession();
  if (!s) return { ok: false, status: 401, data: null };
  const r = await call<T>(path, body, { 'x-admin-session': s.session });
  if (!r.ok && (r.status === 401 || r.status === 423)) writeSession(null);
  return r;
}
