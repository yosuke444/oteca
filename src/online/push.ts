import { useSyncExternalStore } from 'react';
import { apiBase } from '../config/api';
import type { SaveData } from '../save/saveData';
import { ensureIdentity } from './rankingApi';

/**
 * チャットのプッシュ通知（企画者の指示）の端末の側。
 * - ブラウザの「通知を許可しますか？」は、ボタン（うける・つうちを うけとる・設定のオン）を押した時だけ出す
 * - Service Worker（public/sw.js）は、受け取りと押した時の動きだけ。登録するのも、受け取りを始める時だけ
 * - 受け取るか・もう聞いたか は、この端末だけの記録（localStorage。引き継ぎコードで別の端末に移さない＝通知の登録は端末ごとのため）
 * - iPhone・iPad でホーム画面に追加していない時（Safari のタブ）は通知を受け取れないので、やり方の説明を出す
 */

type Update = (fn: (d: SaveData) => void) => void;
export type PushPref = { asked?: 'yes' | 'no'; on?: boolean };
export type PushResult = 'ok' | 'guide' | 'denied' | 'error';

const PREF_KEY = 'oteca.push';
const listeners = new Set<() => void>();
let version = 0;

export function readPushPref(): PushPref {
  try {
    const v = JSON.parse(localStorage.getItem(PREF_KEY) ?? '{}') as PushPref;
    return v && typeof v === 'object' ? v : {};
  } catch {
    return {};
  }
}
function writePushPref(p: PushPref): void {
  try {
    localStorage.setItem(PREF_KEY, JSON.stringify(p));
  } catch {
    // 覚えられない時は、次に開いた時にまた聞く
  }
  version += 1;
  listeners.forEach((f) => f());
}
export function setPushAsked(v: 'yes' | 'no'): void {
  writePushPref({ ...readPushPref(), asked: v });
}

/** 受け取りがオンか（画面の描き直し用） */
export function usePushOn(): boolean {
  useSyncExternalStore(
    (f) => {
      listeners.add(f);
      return () => listeners.delete(f);
    },
    () => version,
    () => 0,
  );
  return !!readPushPref().on;
}

const nav = (): (Navigator & { standalone?: boolean }) | null => (typeof navigator === 'undefined' ? null : navigator);

export function isIos(): boolean {
  const n = nav();
  if (!n) return false;
  return /iPad|iPhone|iPod/.test(n.userAgent) || (n.platform === 'MacIntel' && (n.maxTouchPoints ?? 0) > 1);
}
export function isStandalone(): boolean {
  return (typeof matchMedia !== 'undefined' && matchMedia('(display-mode: standalone)').matches) || nav()?.standalone === true;
}
export function pushSupported(): boolean {
  return typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
}
/** 押した時に、やり方の説明を出すか（iPhone・iPad でホーム画面に追加していない・この ブラウザでは受け取れない） */
export function needPushGuide(): boolean {
  return (isIos() && !isStandalone()) || !pushSupported();
}
export function pushPermission(): NotificationPermission | 'unsupported' {
  return typeof Notification === 'undefined' ? 'unsupported' : Notification.permission;
}

/**
 * メニューで「チャットの つうちを うけとる？」を聞くか。
 * 「うける」「うけない」を選んだ・もう許可している・ブラウザで断った 人には聞かない。「あとで」はこの起動の間だけ聞かない
 */
export function shouldAskPush(pref: PushPref, permission: NotificationPermission | 'unsupported', laterThisSession: boolean): boolean {
  if (laterThisSession || pref.asked === 'yes' || pref.asked === 'no' || pref.on) return false;
  return permission === 'default' || permission === 'unsupported';
}
let later = false;
export function pushAskedLater(): boolean {
  return later;
}
export function setPushLater(): void {
  later = true;
}

function keyBytes(b64u: string): Uint8Array {
  const t = b64u.replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(t + '='.repeat((4 - (t.length % 4)) % 4)), (c) => c.charCodeAt(0));
}

async function api(path: string, body?: unknown): Promise<Response | null> {
  const base = apiBase();
  if (!base) return null;
  try {
    return await fetch(`${base}${path}`, body === undefined ? { cache: 'no-store' } : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  } catch {
    return null;
  }
}

async function registration(): Promise<ServiceWorkerRegistration> {
  const base = import.meta.env.BASE_URL;
  await navigator.serviceWorker.register(`${base}sw.js`, { scope: base });
  return navigator.serviceWorker.ready;
}

/** サーバーに この端末を登録する（言語の設定もいっしょに） */
async function sendSub(save: SaveData, update: Update, sub: PushSubscription): Promise<boolean> {
  const id = await ensureIdentity(save, update);
  if (!id) return false;
  const r = await api('/push/subscribe', { userId: id.userId, token: id.token, sub: sub.toJSON(), lang: save.settings.lang === 'kanji' ? 'kanji' : 'hira' });
  return !!r?.ok;
}

/** 受け取りを始める（ボタンを押した時だけ呼ぶ。ここでブラウザの許可を聞く） */
export async function enablePush(save: SaveData, update: Update): Promise<PushResult> {
  if (needPushGuide()) return 'guide';
  let perm: NotificationPermission;
  try {
    perm = await Notification.requestPermission();
  } catch {
    return 'error';
  }
  if (perm !== 'granted') return 'denied';
  try {
    const keyRes = await api('/push/key');
    const key = keyRes?.ok ? ((await keyRes.json()) as { key?: string }).key : undefined;
    if (!key) return 'error';
    const reg = await registration();
    const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(key) as BufferSource }));
    if (!(await sendSub(save, update, sub))) return 'error';
    writePushPref({ ...readPushPref(), on: true, asked: 'yes' });
    return 'ok';
  } catch {
    return 'error';
  }
}

/** 受け取りをやめる（設定でオフ）：サーバーの登録も消す */
export async function disablePush(save: SaveData, update: Update): Promise<void> {
  writePushPref({ ...readPushPref(), on: false });
  if (!pushSupported()) return;
  try {
    const reg = await navigator.serviceWorker.getRegistration(import.meta.env.BASE_URL);
    const sub = await reg?.pushManager.getSubscription();
    if (!sub) return;
    const id = await ensureIdentity(save, update);
    if (id) await api('/push/unsubscribe', { userId: id.userId, token: id.token, sub: { endpoint: sub.endpoint } });
    await sub.unsubscribe();
  } catch {
    // 端末の登録が消せなくても、サーバーの登録は消えている（届かない）
  }
}

/** 起動した時：オンの人は、この端末の登録をサーバーに出し直す（言語の設定・送り先が変わっていても届くように） */
export async function syncPush(save: SaveData, update: Update): Promise<void> {
  if (!readPushPref().on || !pushSupported() || pushPermission() !== 'granted') return;
  try {
    const reg = await navigator.serviceWorker.getRegistration(import.meta.env.BASE_URL);
    const sub = await reg?.pushManager.getSubscription();
    if (sub) await sendSub(save, update, sub);
    else writePushPref({ ...readPushPref(), on: false });
  } catch {
    // つながらない時は次に
  }
}
