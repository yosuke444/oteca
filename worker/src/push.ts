import { isUserId } from '../../src/save/userId';
import type { Env } from './env';
import type { Db } from './ranking';
import { sameText, sha256Hex } from './util';
import { pushHostAllowed } from './webpush';

/**
 * チャットのプッシュ通知（企画者の指示）の受け取りの登録。
 * - GET /push/key：VAPID の公開の鍵（端末が登録する時に使う。秘密の鍵は wrangler secret・手元は .dev.vars）
 * - POST /push/subscribe：この端末で受け取る（1人が いくつもの端末で。同じ端末の登録は上書き＝言語の設定も新しくする）
 * - POST /push/unsubscribe：この端末で受け取るのをやめる（設定でオフ）
 * 本人の確かめは、ランキングと同じユーザーID と token
 */

/** 1人が登録できる端末の数（多い時は古い方から消す） */
const DEVICES_PER_USER = 10;

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
}

async function authed(c: Db, userId: unknown, token: unknown): Promise<boolean> {
  if (!isUserId(userId) || typeof token !== 'string' || !/^[0-9a-f]{32}$/.test(token)) return false;
  const row = (await c.all<{ token_hash: string }>(`SELECT token_hash FROM players WHERE id = ?`, userId))[0];
  return !!row?.token_hash && sameText(row.token_hash, await sha256Hex(token));
}

const isKey = (v: unknown, min: number, max: number): v is string => typeof v === 'string' && /^[A-Za-z0-9_-]+$/.test(v) && v.length >= min && v.length <= max;

export async function pushRoute(p: string, req: Request, c: Db, env: Env, now: number): Promise<Response | null> {
  if (!p.startsWith('/push/')) return null;
  if (p === '/push/key' && req.method === 'GET') {
    if (!env.VAPID_PUBLIC) return json({ error: 'off' }, 503);
    return json({ key: env.VAPID_PUBLIC });
  }
  if (req.method !== 'POST') return json({ error: 'not found' }, 404);
  const b = ((await req.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  if (!(await authed(c, b.userId, b.token))) return json({ error: 'auth' }, 401);
  const sub = (b.sub ?? {}) as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } };
  const endpoint = typeof sub.endpoint === 'string' && sub.endpoint.length <= 1000 ? sub.endpoint : '';
  if (p === '/push/unsubscribe') {
    if (!endpoint) return json({ error: 'bad' }, 400);
    const r = await c.run(`DELETE FROM push_subs WHERE endpoint = ? AND user_id = ?`, endpoint, b.userId);
    return json({ ok: true, removed: r.meta.changes ?? 0 });
  }
  if (p === '/push/subscribe') {
    if (!env.VAPID_PUBLIC) return json({ error: 'off' }, 503);
    if (!endpoint || !pushHostAllowed(endpoint, env.PUSH_ALLOW_LOCAL === '1')) return json({ error: 'endpoint' }, 400);
    if (!isKey(sub.keys?.p256dh, 80, 100) || !isKey(sub.keys?.auth, 16, 30)) return json({ error: 'bad' }, 400);
    const lang = b.lang === 'kanji' ? 'kanji' : 'hira';
    await c.run(
      `INSERT INTO push_subs (endpoint, user_id, p256dh, auth, lang, created) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(endpoint) DO UPDATE SET user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth, lang = excluded.lang`,
      endpoint,
      b.userId,
      sub.keys!.p256dh,
      sub.keys!.auth,
      lang,
      now,
    );
    // 多すぎる端末は古い方から消す
    await c.run(
      `DELETE FROM push_subs WHERE user_id = ? AND endpoint NOT IN (SELECT endpoint FROM push_subs WHERE user_id = ? ORDER BY created DESC LIMIT ?)`,
      b.userId,
      b.userId,
      DEVICES_PER_USER,
    );
    return json({ ok: true });
  }
  return json({ error: 'not found' }, 404);
}
