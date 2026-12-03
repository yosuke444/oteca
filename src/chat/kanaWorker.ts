/// <reference lib="webworker" />
import { gunzipSync } from 'fflate';
import DynamicDictionaries from 'kuromoji/src/dict/DynamicDictionaries.js';
import Tokenizer from 'kuromoji/src/Tokenizer.js';
import { type KanaTokenizer, toHiragana } from './kana';

/**
 * にほんごモードのチャットの「漢字 → ひらがな」（企画者の指示）を、画面とは別の糸（Web Worker）で動かす。
 * 辞書（kuromoji.js の IPADIC。gzip で 12ファイル・約17MB）は、にほんごモードの人が初めてチャットを開いた時だけ読みこむ。
 * 読んだ辞書は端末の Cache Storage に入れておき、2回目からはネットから読み直さない。
 * 読みこみ・解凍・辞書の組み立て・文の区切りは、ぜんぶここ（画面は止まらない）。
 */

export const KANA_CACHE = 'oteca-kana-dict-v1';
const FILES = [
  'base.dat.gz',
  'check.dat.gz',
  'tid.dat.gz',
  'tid_pos.dat.gz',
  'tid_map.dat.gz',
  'cc.dat.gz',
  'unk.dat.gz',
  'unk_pos.dat.gz',
  'unk_map.dat.gz',
  'unk_char.dat.gz',
  'unk_compat.dat.gz',
  'unk_invoke.dat.gz',
] as const;

type In = { t: 'load'; base: string } | { t: 'conv'; id: number; text: string };

const ctx = self as unknown as DedicatedWorkerGlobalScope;
let tokenizer: KanaTokenizer | null = null;

async function gunzip(buf: ArrayBuffer): Promise<ArrayBuffer> {
  const b = new Uint8Array(buf);
  // サーバーが先に解いて送ってきた時は そのまま
  if (b[0] !== 0x1f || b[1] !== 0x8b) return buf;
  if (typeof DecompressionStream !== 'undefined') return new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  const out = gunzipSync(b);
  return out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength) as ArrayBuffer;
}

/** 1つのファイル：端末に保存してあれば それを、無ければネットから読んで保存する */
async function file(base: string, name: string, stat: { net: number; cached: number }): Promise<ArrayBuffer> {
  const url = `${base}dict/kuromoji/${name}`;
  const cache = typeof caches !== 'undefined' ? await caches.open(KANA_CACHE).catch(() => null) : null;
  let res = cache ? await cache.match(url) : undefined;
  const fromNet = !res;
  if (res) stat.cached += 1;
  else {
    res = await fetch(url);
    if (!res.ok) throw new Error(`${name} ${res.status}`);
    if (cache) await cache.put(url, res.clone()).catch(() => {});
  }
  const raw = await res.arrayBuffer();
  if (fromNet) stat.net += raw.byteLength;
  return gunzip(raw);
}

async function load(base: string) {
  const t0 = performance.now();
  const stat = { net: 0, cached: 0 };
  const bufs = await Promise.all(FILES.map((f) => file(base, f, stat)));
  const t1 = performance.now();
  const by = Object.fromEntries(FILES.map((f, i) => [f, bufs[i]])) as Record<(typeof FILES)[number], ArrayBuffer>;
  const dic = new DynamicDictionaries();
  dic.loadTrie(new Int32Array(by['base.dat.gz']), new Int32Array(by['check.dat.gz']));
  dic.loadTokenInfoDictionaries(new Uint8Array(by['tid.dat.gz']), new Uint8Array(by['tid_pos.dat.gz']), new Uint8Array(by['tid_map.dat.gz']));
  dic.loadConnectionCosts(new Int16Array(by['cc.dat.gz']));
  dic.loadUnknownDictionaries(
    new Uint8Array(by['unk.dat.gz']),
    new Uint8Array(by['unk_pos.dat.gz']),
    new Uint8Array(by['unk_map.dat.gz']),
    new Uint8Array(by['unk_char.dat.gz']),
    new Uint32Array(by['unk_compat.dat.gz']),
    new Uint8Array(by['unk_invoke.dat.gz']),
  );
  tokenizer = new Tokenizer(dic) as KanaTokenizer;
  return { fetchMs: Math.round(t1 - t0), buildMs: Math.round(performance.now() - t1), netBytes: stat.net, fromCache: stat.cached, files: FILES.length };
}

ctx.onmessage = (e: MessageEvent<In>) => {
  const m = e.data;
  if (m.t === 'load') {
    load(m.base).then(
      (s) => ctx.postMessage({ t: 'ready', ...s }),
      (err) => ctx.postMessage({ t: 'error', msg: String(err) }),
    );
    return;
  }
  if (m.t === 'conv') {
    const t = performance.now();
    let out = m.text;
    try {
      if (tokenizer) out = toHiragana(m.text, tokenizer);
    } catch {
      out = m.text;
    }
    ctx.postMessage({ t: 'conv', id: m.id, text: m.text, out, ms: performance.now() - t });
  }
};
