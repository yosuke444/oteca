import { useSyncExternalStore } from 'react';
import { hasKanji } from './kana';

/**
 * にほんごモードのチャットの「漢字 → ひらがな」（企画者の指示）の画面側。
 * - startKana：にほんごモードの人がチャットを開いた時だけ呼ぶ（辞書を読む Web Worker を作る。日本語モード・チャットを開かない人は読まない）
 * - kanaOf：直した文（まだなら、送られたままの文を返して、裏で直す。直し終わったら画面を描き直す）
 * - 一度直した文は覚えておく（同じ文を何度も直さない）
 */

export type KanaState = 'idle' | 'loading' | 'ready' | 'error';
export type KanaLoadStat = { fetchMs: number; buildMs: number; netBytes: number; fromCache: number; files: number };

const CACHE_MAX = 3000;
let state: KanaState = 'idle';
let worker: Worker | null = null;
let version = 0;
let nextId = 1;
const done = new Map<string, string>();
const asked = new Set<string>();
const listeners = new Set<() => void>();
/** 測った値（確かめ用） */
export const kanaStats: { load: KanaLoadStat | null; convMs: number[]; startedAt: number; readyAt: number } = { load: null, convMs: [], startedAt: 0, readyAt: 0 };

const bump = () => {
  version += 1;
  listeners.forEach((f) => f());
};

export function kanaState(): KanaState {
  return state;
}

/** 辞書を読みはじめる（何回呼んでも1回だけ） */
export function startKana(): void {
  if (state !== 'idle' || typeof Worker === 'undefined') return;
  state = 'loading';
  kanaStats.startedAt = performance.now();
  try {
    worker = new Worker(new URL('./kanaWorker.ts', import.meta.url), { type: 'module' });
  } catch {
    state = 'error';
    return;
  }
  worker.onmessage = (e: MessageEvent) => {
    const m = e.data as { t: string; text?: string; out?: string; ms?: number } & Partial<KanaLoadStat>;
    if (m.t === 'ready') {
      state = 'ready';
      kanaStats.readyAt = performance.now();
      kanaStats.load = { fetchMs: m.fetchMs ?? 0, buildMs: m.buildMs ?? 0, netBytes: m.netBytes ?? 0, fromCache: m.fromCache ?? 0, files: m.files ?? 0 };
      bump();
    } else if (m.t === 'error') {
      // 読めなかった：送られたままの文を出しつづける
      state = 'error';
      bump();
    } else if (m.t === 'conv' && typeof m.text === 'string') {
      if (done.size >= CACHE_MAX) done.delete(done.keys().next().value as string);
      done.set(m.text, m.out ?? m.text);
      asked.delete(m.text);
      if (typeof m.ms === 'number') kanaStats.convMs.push(m.ms);
      bump();
    }
  };
  worker.onerror = () => {
    state = 'error';
    bump();
  };
  worker.postMessage({ t: 'load', base: import.meta.env.BASE_URL });
}

/** 直した文（まだ直していなければ、送られたままの文。裏で直しはじめる） */
export function kanaOf(text: string): string {
  if (!hasKanji(text)) return text;
  const got = done.get(text);
  if (got !== undefined) return got;
  if (state === 'ready' && worker && !asked.has(text)) {
    asked.add(text);
    worker.postMessage({ t: 'conv', id: nextId++, text });
  }
  return text;
}

/** 直した文が増えた・辞書を読み終えた時に描き直す */
export function useKanaVersion(enabled: boolean): number {
  return useSyncExternalStore(
    (f) => {
      if (!enabled) return () => {};
      listeners.add(f);
      return () => listeners.delete(f);
    },
    () => (enabled ? version : 0),
    () => 0,
  );
}

/** テスト用：覚えたものを忘れる */
export function resetKanaCache(): void {
  done.clear();
  asked.clear();
}

/** テスト用：直した文を先に入れておく（Web Worker の無い所で、画面の出し方を確かめる） */
export function primeKanaForTest(text: string, out: string): void {
  done.set(text, out);
  bump();
}
