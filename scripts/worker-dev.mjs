// 手元の Worker（wrangler dev）を、まっさらな保存領域で起動する（scripts/worker-test.mjs・worker-load.mjs から使う）。
// 保存領域は worker/.wrangler/test-<番号>（git に入れない）。終わったら stop() で止めて消す。
import { spawn, spawnSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { migrateLocal } from '../worker/migrate-local.mjs';
import { newVapidKeys } from './vapid-keys.mjs';

const WORKER_DIR = fileURLToPath(new URL('../worker/', import.meta.url));
/** 手元の Worker の管理キー（worker/.dev.vars の値。本物の管理キーとは別） */
export const LOCAL_ADMIN_KEY = 'local-admin-key';
/** 接続を許された所（CORS） */
export const ORIGIN = 'http://localhost:5173';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** チャットのプッシュ通知の確かめ用：起動ごとに作る VAPID の鍵・手元の送り先（http://localhost）を許す・@ID の間隔を3秒に */
export const PUSH_TEST_ID_WINDOW_MS = 3000;
let vapid = null;
export function testVapid() {
  vapid ??= newVapidKeys();
  return vapid;
}
function pushVars() {
  const k = testVapid();
  return [
    '--var',
    `VAPID_PUBLIC:${k.publicKey}`,
    '--var',
    `VAPID_PRIVATE:${k.privateKey}`,
    '--var',
    'VAPID_SUBJECT:https://yosuke444.github.io/oteca/',
    '--var',
    'PUSH_ALLOW_LOCAL:1',
    '--var',
    `PUSH_ID_WINDOW_MS:${PUSH_TEST_ID_WINDOW_MS}`,
  ];
}

export async function startWorker(port = 8788) {
  const dir = join(WORKER_DIR, '.wrangler', `test-${process.pid}`);
  rmSync(dir, { recursive: true, force: true });
  // ランキングと、チャットのファイルのデータベース8つ（worker/migrate-local.mjs）
  try {
    migrateLocal(['--persist-to', dir]);
  } catch (e) {
    throw new Error(`D1 の表を作れませんでした
${e.message}`);
  }
  const child = spawn('npx', ['wrangler', 'dev', '--test-scheduled', '--port', String(port), '--persist-to', dir, '--var', 'METRICS:1', '--var', 'GAME_VERSION_URL:', '--var', `ADMIN_KEY:${LOCAL_ADMIN_KEY}`, ...pushVars()], {
    cwd: WORKER_DIR,
    shell: true,
    env: { ...process.env, CI: '1' },
  });
  let log = '';
  child.stdout.on('data', (d) => (log += d));
  child.stderr.on('data', (d) => (log += d));
  const base = `http://localhost:${port}`;
  for (let i = 0; i < 120; i++) {
    await sleep(500);
    try {
      const r = await fetch(`${base}/ranking`, { headers: { Origin: ORIGIN } });
      if (r.ok) break;
    } catch {
      // まだ起動していない
    }
    if (i === 119) {
      stop();
      throw new Error(`wrangler dev が起動しませんでした\n${log}`);
    }
  }
  function stop() {
    if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
    else child.kill('SIGTERM');
    // 消せない時（まだ使用中）は次の起動で消す
    for (let i = 0; i < 5; i++) {
      try {
        rmSync(dir, { recursive: true, force: true });
        break;
      } catch {
        spawnSync(process.execPath, ['-e', 'setTimeout(()=>{},500)']);
      }
    }
  }
  return { base, stop, log: () => log };
}

/** API を呼ぶ（Origin を付ける）。答えと、数えたもの（x-* の見出し）を返す */
export async function api(base, path, { method = 'GET', body, admin, origin = ORIGIN, headers: extra = {} } = {}) {
  const headers = { 'content-type': 'application/json', ...extra };
  if (origin) headers.Origin = origin;
  if (admin) headers['x-admin-key'] = admin;
  const r = await fetch(`${base}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    // JSON でない
  }
  const n = (k) => Number(r.headers.get(k) ?? 0);
  return {
    status: r.status,
    json,
    headers: r.headers,
    count: { d1Read: n('x-d1-rows-read'), d1Written: n('x-d1-rows-written'), doRead: n('x-do-rows-read'), doWritten: n('x-do-rows-written'), doRequests: n('x-do-requests') },
  };
}

/** 受付係に WebSocket でつなぐ（player：{ id（ユーザーID）, token }。token で本人を確かめる）。届いたものは msgs に入る */
export function connectLobby(base, player, origin = ORIGIN) {
  const q = player ? `?userId=${player.id}&token=${player.token}` : '';
  const ws = new WebSocket(`${base.replace(/^http/, 'ws')}/lobby${q}`, { headers: { Origin: origin } });
  const c = { ws, msgs: [], closed: false, opened: false, code: 0 };
  ws.onopen = () => (c.opened = true);
  ws.onmessage = (ev) => c.msgs.push(JSON.parse(String(ev.data)));
  ws.onclose = (ev) => {
    c.closed = true;
    c.code = ev.code;
  };
  ws.onerror = () => {};
  c.join = (body) => ws.send(JSON.stringify({ t: 'join', body }));
  c.leave = () => ws.send(JSON.stringify({ t: 'leave' }));
  c.paired = () => c.msgs.find((m) => m.t === 'paired')?.body ?? null;
  c.lastCount = () => [...c.msgs].reverse().find((m) => m.t === 'waiting')?.body.count;
  c.waitOpen = async () => {
    for (let i = 0; i < 600 && !c.opened && !c.closed; i++) await sleep(50);
    return c.opened;
  };
  return c;
}

export async function until(fn, ms = 5000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (fn()) return true;
    await sleep(30);
  }
  return fn();
}

export { sleep };

/** ユーザーID を登録する（token は端末が作る。{ id, token, name, status }） */
export async function register(base, id, name = 'p', optIn = true) {
  const token = newToken();
  const r = await api(base, '/register', { method: 'POST', body: { userId: id, token, name, optIn } });
  return { id, name, token: r.status === 200 ? token : undefined, status: r.status, json: r.json };
}

/** 16桁の16進数の playerId */
/** ユーザーID（15桁の数字。v2.0-J）。prefix（a〜f）ごとに別の番号の帯にする */
export function pid(n, prefix = 'a') {
  return `${'abcdef'.indexOf(prefix) + 1}${String(n).padStart(14, '0')}`;
}

/** 端末が作る token（32桁の16進数） */
export function newToken() {
  return [...crypto.getRandomValues(new Uint8Array(16))].map((x) => x.toString(16).padStart(2, '0')).join('');
}
