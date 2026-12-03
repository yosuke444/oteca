import { CHAT, type ChatFileKind } from './chatConfig';
import { sniffChatFile } from './fileType';

/**
 * 送る前のファイルの用意（ブラウザ）。種類は中身（先頭のバイト）で決める。
 * jpg・png は長い辺 1280px まで縮めて、1MB に収める（描き直すので、写真の位置などの情報も外れる）。
 * gif・mp3・mp4 は そのまま（2MB まで）。
 */

export type Prepared = { ok: true; blob: Blob; kind: ChatFileKind; w: number; h: number; size: number } | { ok: false; reason: 'type' | 'size' | 'empty' | 'broken' };

async function head(file: Blob, n = 64): Promise<Uint8Array> {
  return new Uint8Array(await file.slice(0, n).arrayBuffer());
}

/** gif の大きさ（先頭の 6〜9 バイト） */
function gifSize(b: Uint8Array): [number, number] {
  return b.length >= 10 ? [b[6] | (b[7] << 8), b[8] | (b[9] << 8)] : [0, 0];
}

function toBlob(canvas: HTMLCanvasElement, type: string, quality?: number): Promise<Blob | null> {
  return new Promise((res) => canvas.toBlob(res, type, quality));
}

/** 画像を縮めて 1MB に収める */
async function shrinkImage(file: Blob, kind: 'jpg' | 'png'): Promise<Prepared> {
  let bmp: ImageBitmap;
  try {
    bmp = await createImageBitmap(file);
  } catch {
    return { ok: false, reason: 'broken' };
  }
  try {
    return await drawSmall(bmp, kind);
  } finally {
    bmp.close();
  }
}

async function drawSmall(bmp: ImageBitmap, kind: 'jpg' | 'png'): Promise<Prepared> {
  const max = CHAT.imageMaxSide;
  const scale = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const w = Math.max(1, Math.round(bmp.width * scale));
  const h = Math.max(1, Math.round(bmp.height * scale));
  const limit = CHAT.fileMax[kind];
  let cw = w;
  let ch = h;
  // それでも大きい時は、jpg の画質を下げ、さらに小さくする
  for (let step = 0; step < 6; step++) {
    const canvas = document.createElement('canvas');
    canvas.width = cw;
    canvas.height = ch;
    const g = canvas.getContext('2d');
    if (!g) return { ok: false, reason: 'broken' };
    if (kind === 'jpg' || step > 0) {
      // jpg にする時は透明な所を白に
      g.fillStyle = '#fff';
      g.fillRect(0, 0, cw, ch);
    }
    g.drawImage(bmp, 0, 0, cw, ch);
    const tries: [string, number | undefined][] = kind === 'png' && step === 0 ? [['image/png', undefined]] : [['image/jpeg', 0.86], ['image/jpeg', 0.72], ['image/jpeg', 0.58]];
    for (const [type, qv] of tries) {
      const b = await toBlob(canvas, type, qv);
      if (b && b.size <= limit) {
        const k = sniffChatFile(await head(b));
        if (k === 'jpg' || k === 'png') return { ok: true, blob: b, kind: k, w: cw, h: ch, size: b.size };
      }
    }
    cw = Math.max(1, Math.round(cw * 0.8));
    ch = Math.max(1, Math.round(ch * 0.8));
  }
  return { ok: false, reason: 'size' };
}

export async function prepareChatFile(file: Blob): Promise<Prepared> {
  if (file.size === 0) return { ok: false, reason: 'empty' };
  const h = await head(file);
  const kind = sniffChatFile(h);
  if (!kind) return { ok: false, reason: 'type' };
  if (kind === 'jpg' || kind === 'png') return shrinkImage(file, kind);
  // 大きさだけを見る（中身を全部は読まない。種類は先頭で決めた）
  if (file.size > CHAT.fileMax[kind]) return { ok: false, reason: 'size' };
  const [w, hh] = kind === 'gif' ? gifSize(h) : [0, 0];
  return { ok: true, blob: file, kind, w, h: hh, size: file.size };
}
