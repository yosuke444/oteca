/**
 * Web Push を送る（企画者の指示。チャットの @c・@ID の知らせ）。ライブラリは使わず、Workers の WebCrypto だけで作る。
 * - VAPID（RFC 8292）：送り主の しるし。ES256 の JWT に、秘密の鍵（VAPID_PRIVATE。wrangler secret・手元は .dev.vars）で署名する
 * - 中身の暗号（RFC 8291・aes128gcm）：受け取る端末の鍵（p256dh・auth）で暗号にする。プッシュのサービスは中身を読めない
 */

const enc = new TextEncoder();

export function b64u(buf: ArrayBuffer | Uint8Array): string {
  const b = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let s = '';
  for (const x of b) s += String.fromCharCode(x);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function fromB64u(s: string): Uint8Array {
  const t = s.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(t + '='.repeat((4 - (t.length % 4)) % 4));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

const concat = (...parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((t, p) => t + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
};

async function hkdf(salt: Uint8Array, ikm: Uint8Array, info: Uint8Array, bytes: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey('raw', ikm as BufferSource, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: salt as BufferSource, info: info as BufferSource }, key, bytes * 8));
}

export type VapidKeys = { publicKey: string; privateKey: string; subject: string };

/** 送り先の端末の登録（ブラウザの PushSubscription） */
export type PushTarget = { endpoint: string; p256dh: string; auth: string };

let signKey: { pub: string; key: CryptoKey } | null = null;
const jwtCache = new Map<string, { jwt: string; until: number }>();

async function vapidKey(v: VapidKeys): Promise<CryptoKey> {
  if (signKey && signKey.pub === v.publicKey) return signKey.key;
  const pub = fromB64u(v.publicKey);
  const key = await crypto.subtle.importKey(
    'jwk',
    { kty: 'EC', crv: 'P-256', d: v.privateKey, x: b64u(pub.slice(1, 33)), y: b64u(pub.slice(33, 65)), ext: false },
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['sign'],
  );
  signKey = { pub: v.publicKey, key };
  return key;
}

/** プッシュのサービスに見せる「送り主のしるし」（同じサービスあては1時間 使い回す） */
export async function vapidHeader(endpoint: string, v: VapidKeys, now: number): Promise<string> {
  const aud = new URL(endpoint).origin;
  const hit = jwtCache.get(aud);
  if (hit && hit.until > now) return `vapid t=${hit.jwt}, k=${v.publicKey}`;
  const head = b64u(enc.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const body = b64u(enc.encode(JSON.stringify({ aud, exp: Math.floor(now / 1000) + 12 * 3600, sub: v.subject })));
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, await vapidKey(v), enc.encode(`${head}.${body}`) as BufferSource);
  const jwt = `${head}.${body}.${b64u(sig)}`;
  jwtCache.set(aud, { jwt, until: now + 3600_000 });
  return `vapid t=${jwt}, k=${v.publicKey}`;
}

/** 中身を受け取る端末の鍵で暗号にする（RFC 8291・aes128gcm。1つの塊） */
export async function encryptPayload(payload: Uint8Array, target: Pick<PushTarget, 'p256dh' | 'auth'>): Promise<Uint8Array> {
  const uaPublic = fromB64u(target.p256dh);
  const authSecret = fromB64u(target.auth);
  const as = (await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])) as CryptoKeyPair;
  const asPublic = new Uint8Array((await crypto.subtle.exportKey('raw', as.publicKey)) as ArrayBuffer);
  const uaKey = await crypto.subtle.importKey('raw', uaPublic as BufferSource, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  // 相手の鍵は public（ブラウザ・Node）と $public（Workers の型）の両方の名前で渡す
  const algo = { name: 'ECDH', public: uaKey, $public: uaKey } as unknown as Parameters<typeof crypto.subtle.deriveBits>[0];
  const shared = new Uint8Array(await crypto.subtle.deriveBits(algo, as.privateKey, 256));
  const ikm = await hkdf(authSecret, shared, concat(enc.encode('WebPush: info\0'), uaPublic, asPublic), 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, enc.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, ikm, enc.encode('Content-Encoding: nonce\0'), 12);
  const key = await crypto.subtle.importKey('raw', cek as BufferSource, 'AES-GCM', false, ['encrypt']);
  // 最後の塊の印（0x02）を付ける
  const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce as BufferSource }, key, concat(payload, new Uint8Array([2])) as BufferSource));
  const rs = new Uint8Array([0, 0, 0x10, 0]); // 4096
  return concat(salt, rs, new Uint8Array([asPublic.length]), asPublic, cipher);
}

/**
 * 1つの端末に送る
 * @returns HTTP の答えの番号（201・200 は届いた。404・410 は もう届かない登録＝消す）。つながらない時は 0
 */
export async function sendPush(target: PushTarget, body: unknown, v: VapidKeys, now: number): Promise<number> {
  try {
    const res = await fetch(target.endpoint, {
      method: 'POST',
      headers: {
        authorization: await vapidHeader(target.endpoint, v, now),
        'content-encoding': 'aes128gcm',
        'content-type': 'application/octet-stream',
        ttl: '3600',
        urgency: 'normal',
      },
      body: (await encryptPayload(enc.encode(JSON.stringify(body)), target)) as BufferSource,
    });
    return res.status;
  } catch {
    return 0;
  }
}

/** 送ってよいプッシュのサービスか（どこにでも送れる道にしない。手元の確かめだけ localhost も） */
export function pushHostAllowed(endpoint: string, allowLocal: boolean): boolean {
  let u: URL;
  try {
    u = new URL(endpoint);
  } catch {
    return false;
  }
  if (allowLocal && u.protocol === 'http:' && (u.hostname === 'localhost' || u.hostname === '127.0.0.1')) return true;
  if (u.protocol !== 'https:') return false;
  const h = u.hostname;
  return (
    h === 'fcm.googleapis.com' ||
    h === 'updates.push.services.mozilla.com' ||
    h === 'web.push.apple.com' ||
    h.endsWith('.push.apple.com') ||
    h.endsWith('.notify.windows.com') ||
    h.endsWith('.push.services.mozilla.com')
  );
}
