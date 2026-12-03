import { createDecipheriv, createECDH, createPublicKey, hkdfSync, verify } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { b64u, encryptPayload, fromB64u, pushHostAllowed, vapidHeader } from '../worker/src/webpush';

/** チャットのプッシュ通知（企画者の指示）：Worker の暗号（RFC 8291）と送り主のしるし（VAPID・RFC 8292）を、Node の暗号で読み戻して確かめる */

/** 受け取る側（ブラウザの代わり）：鍵を作って、届いたものを解く */
function browser() {
  const ecdh = createECDH('prime256v1');
  ecdh.generateKeys();
  const auth = new Uint8Array(16).map(() => Math.floor(Math.random() * 256));
  return {
    p256dh: b64u(new Uint8Array(ecdh.getPublicKey())),
    auth: b64u(auth),
    decrypt(body: Uint8Array): string {
      const salt = body.slice(0, 16);
      const idlen = body[20];
      const asPublic = body.slice(21, 21 + idlen);
      const cipher = body.slice(21 + idlen);
      const shared = ecdh.computeSecret(asPublic);
      const info = Buffer.concat([Buffer.from('WebPush: info\0'), ecdh.getPublicKey(), asPublic]);
      const ikm = Buffer.from(hkdfSync('sha256', shared, auth, info, 32));
      const cek = Buffer.from(hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16));
      const nonce = Buffer.from(hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12));
      const d = createDecipheriv('aes-128-gcm', cek, nonce);
      d.setAuthTag(cipher.slice(cipher.length - 16));
      const plain = Buffer.concat([d.update(cipher.slice(0, cipher.length - 16)), d.final()]);
      expect(plain[plain.length - 1]).toBe(2);
      return plain.slice(0, plain.length - 1).toString('utf8');
    },
  };
}

function vapidKeys() {
  const ecdh = createECDH('prime256v1');
  ecdh.generateKeys();
  return { publicKey: b64u(new Uint8Array(ecdh.getPublicKey())), privateKey: b64u(new Uint8Array(ecdh.getPrivateKey())), subject: 'https://yosuke444.github.io/oteca/' };
}

describe('PC01 プッシュ通知の暗号', () => {
  it('端末の鍵で暗号にした中身を、端末が解ける（aes128gcm）', async () => {
    const b = browser();
    const body = JSON.stringify({ title: 'オテカ', body: 'あおさんが チャットで あなたを よんでいるよ' });
    const out = await encryptPayload(new TextEncoder().encode(body), b);
    expect(new DataView(out.buffer, 16, 4).getUint32(0)).toBe(4096);
    expect(b.decrypt(out)).toBe(body);
    // 毎回ちがう鍵・ちがう塩（同じ中身でも同じ暗号にならない）
    expect(b64u(await encryptPayload(new TextEncoder().encode(body), b))).not.toBe(b64u(out));
  });
  it('送り主のしるし（VAPID）：送り先のサービスあての ES256 の JWT で、公開の鍵で確かめられる', async () => {
    const v = vapidKeys();
    const h = await vapidHeader('https://fcm.googleapis.com/fcm/send/abc', v, Date.parse('2026-12-10T00:00:00Z'));
    const m = /^vapid t=([^,]+), k=(.+)$/.exec(h)!;
    expect(m[2]).toBe(v.publicKey);
    const [head, claims, sig] = m[1].split('.');
    const c = JSON.parse(Buffer.from(fromB64u(claims)).toString('utf8'));
    expect(c.aud).toBe('https://fcm.googleapis.com');
    expect(c.sub).toBe(v.subject);
    expect(c.exp * 1000).toBeGreaterThan(Date.parse('2026-12-10T00:00:00Z'));
    const pub = fromB64u(v.publicKey);
    const key = createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: b64u(pub.slice(1, 33)), y: b64u(pub.slice(33, 65)) }, format: 'jwk' });
    expect(verify('sha256', Buffer.from(`${head}.${claims}`), { key, dsaEncoding: 'ieee-p1363' }, Buffer.from(fromB64u(sig)))).toBe(true);
  });
  it('送ってよいのはプッシュのサービスだけ（どこにでも送れる道にしない）', () => {
    expect(pushHostAllowed('https://fcm.googleapis.com/fcm/send/x', false)).toBe(true);
    expect(pushHostAllowed('https://web.push.apple.com/abc', false)).toBe(true);
    expect(pushHostAllowed('https://updates.push.services.mozilla.com/wpush/v2/x', false)).toBe(true);
    expect(pushHostAllowed('https://evil.example/fcm.googleapis.com', false)).toBe(false);
    expect(pushHostAllowed('http://fcm.googleapis.com/x', false)).toBe(false);
    expect(pushHostAllowed('http://localhost:9000/x', false)).toBe(false);
    expect(pushHostAllowed('http://localhost:9000/x', true)).toBe(true);
  });
});
