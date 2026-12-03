import { useEffect, useState } from 'react';
import { apiBase } from '../config/api';

/**
 * サーバーの時刻（特別対戦イベントの開始・終了を決める。端末の時計を変えても早く入れないように）。
 * Worker の /time に聞いた時刻を、端末の「動きつづける時計」（performance.now。端末の時計を変えても ずれない）で進めて使う。
 * サーバーにつながらない時だけ、端末の時計（Date.now）を使う。
 * 確かめ用（開発サーバー ＋ ?debug=1 の時だけ）：今の時刻を ずらせる（setDebugShift。公開用ビルドでは使えない）。
 */

const TIMEOUT_MS = 4000;
/** これより古い時は聞き直す */
const RESYNC_MS = 10 * 60 * 1000;

type Sync = { server: number; mono: number };
let sync: Sync | null = null;
let debugShift = 0;
let pending: Promise<boolean> | null = null;
const listeners = new Set<() => void>();

const mono = (): number => (typeof performance !== 'undefined' ? performance.now() : Date.now());
const notify = () => listeners.forEach((f) => f());

/** 今の時刻（サーバーの時刻。聞けていない時は端末の時計） */
export function serverNow(): number {
  const base = sync ? sync.server + (mono() - sync.mono) : Date.now();
  return base + debugShift;
}

/** サーバーの時刻を聞けたか */
export function serverClockSynced(): boolean {
  return sync !== null;
}

/** サーバーに時刻を聞く（つながらない時は false。前に聞けた時刻はそのまま使う） */
export function syncServerClock(force = false): Promise<boolean> {
  if (!force && sync && mono() - sync.mono < RESYNC_MS) return Promise.resolve(true);
  if (pending) return pending;
  const base = apiBase();
  if (!base) return Promise.resolve(false);
  pending = (async () => {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), TIMEOUT_MS);
    try {
      const t0 = mono();
      const res = await fetch(`${base}/time`, { signal: ctl.signal, cache: 'no-store' });
      if (!res.ok) return false;
      const body = (await res.json().catch(() => null)) as { serverNow?: unknown } | null;
      const t1 = mono();
      if (typeof body?.serverNow !== 'number' || !Number.isFinite(body.serverNow)) return false;
      // 行き帰りの真ん中で答えた、とみなす
      sync = { server: body.serverNow, mono: (t0 + t1) / 2 };
      notify();
      return true;
    } catch {
      return false;
    } finally {
      clearTimeout(t);
      pending = null;
    }
  })();
  return pending;
}

/** 時刻を ずらせるか（開発サーバー ＋ ?debug=1 の時だけ。公開用ビルドでは false） */
export function debugClockAllowed(): boolean {
  return (import.meta as { env?: { DEV?: boolean } }).env?.DEV === true && typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('debug') === '1';
}

/** 確かめ用：今の時刻を「at」にする（null で もどす）。使えない時は何もしない */
export function setDebugNow(at: number | null): void {
  if (!debugClockAllowed()) return;
  debugShift = 0;
  if (at !== null) debugShift = at - serverNow();
  notify();
}

/** テスト用：覚えた時刻を忘れる */
export function resetServerClock(): void {
  sync = null;
  debugShift = 0;
  pending = null;
  notify();
}

/** 時刻が聞き直された・ずらされた時に知らせる */
export function onServerClock(f: () => void): () => void {
  listeners.add(f);
  return () => listeners.delete(f);
}

/**
 * 画面を開いたままでも、時刻で決まるもの（pick）が変わったら描き直す（1秒ごとに見る。変わった時だけ描き直す）
 */
export function useServerTime<T>(pick: (now: number) => T): T {
  const [v, setV] = useState(() => pick(serverNow()));
  useEffect(() => {
    const check = () => setV(pick(serverNow()));
    check();
    const id = setInterval(check, 1000);
    const off = onServerClock(check);
    void syncServerClock();
    return () => {
      clearInterval(id);
      off();
    };
    // pick は時刻から決まる純粋な関数（描くたびに作り直されても、同じ結果なら描き直さない）
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return v;
}
