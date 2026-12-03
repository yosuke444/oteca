// チャットのプッシュ通知（企画者の指示）の VAPID の鍵を作る。秘密の鍵はコード・git に書かない。
//   node scripts/vapid-keys.mjs --dev-vars   … 手元の worker/.dev.vars（git に入れない）に足す（もう あれば何もしない）
//   node scripts/vapid-keys.mjs              … 画面に出すだけ（本番は、出た値を wrangler secret put で入れる。HANDOVER.md §18）
import { createECDH } from 'node:crypto';
import { existsSync, readFileSync, appendFileSync } from 'node:fs';

const b64u = (b) => Buffer.from(b).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

export function newVapidKeys() {
  const ecdh = createECDH('prime256v1');
  ecdh.generateKeys();
  return { publicKey: b64u(ecdh.getPublicKey()), privateKey: b64u(ecdh.getPrivateKey()) };
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop())) {
  const k = newVapidKeys();
  if (process.argv.includes('--dev-vars')) {
    const f = new URL('../worker/.dev.vars', import.meta.url);
    const cur = existsSync(f) ? readFileSync(f, 'utf8') : '';
    if (/^VAPID_PRIVATE=/m.test(cur)) console.log('worker/.dev.vars には もう VAPID の鍵があります（そのまま）');
    else {
      appendFileSync(f, `${cur && !cur.endsWith('\n') ? '\n' : ''}VAPID_PUBLIC=${k.publicKey}\nVAPID_PRIVATE=${k.privateKey}\nVAPID_SUBJECT=https://yosuke444.github.io/oteca/\nPUSH_ALLOW_LOCAL=1\n`);
      console.log('worker/.dev.vars に VAPID の鍵を足しました（git には入りません）');
    }
  } else {
    console.log(`VAPID_PUBLIC=${k.publicKey}`);
    console.log(`VAPID_PRIVATE=${k.privateKey}`);
  }
}
