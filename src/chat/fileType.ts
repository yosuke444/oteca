import { CHAT, type ChatFileKind } from './chatConfig';

/**
 * チャットで送れるファイル：mp3・gif・jpg・mp4・png。種類は拡張子ではなく、ファイルの先頭のバイトで決める（端末と Worker の両方）。
 * svg・html・heic など、ほかの種類は送れない。
 */

export const CHAT_MIME: Record<ChatFileKind, string> = {
  jpg: 'image/jpeg',
  png: 'image/png',
  gif: 'image/gif',
  mp3: 'audio/mpeg',
  mp4: 'video/mp4',
};

const startsWith = (b: Uint8Array, sig: number[], at = 0) => b.length >= at + sig.length && sig.every((x, i) => b[at + i] === x);
const ascii = (b: Uint8Array, at: number, n: number) => String.fromCharCode(...b.subarray(at, at + n));

/** mp4 の「種類の名前」（ftyp の major brand）。HEIC（写真）・QuickTime（mov）は入れない */
const MP4_BRANDS = /^(isom|iso[2-9]|mp4[12]|avc1|M4V |M4VP|M4A |dash|mmp4|MSNV|f4v )$/;

/** 先頭のバイトから種類を決める（送れない種類は null） */
export function sniffChatFile(b: Uint8Array): ChatFileKind | null {
  if (startsWith(b, [0xff, 0xd8, 0xff])) return 'jpg';
  if (startsWith(b, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'png';
  if (b.length >= 6 && /^GIF8[79]a$/.test(ascii(b, 0, 6))) return 'gif';
  if (b.length >= 12 && ascii(b, 4, 4) === 'ftyp' && MP4_BRANDS.test(ascii(b, 8, 4))) return 'mp4';
  // mp3：ID3 の札、または MPEG 音声の区切り（11ビットの 1。レイヤーが 00 のもの＝AAC などは入れない）
  if (startsWith(b, [0x49, 0x44, 0x33])) return 'mp3';
  if (b.length >= 2 && b[0] === 0xff && (b[1] & 0xe0) === 0xe0 && ((b[1] >> 1) & 3) !== 0 && ((b[1] >> 3) & 3) !== 1) return 'mp3';
  return null;
}

/** 種類ごとの上限（バイト） */
export function chatFileMax(kind: ChatFileKind): number {
  return CHAT.fileMax[kind];
}

/** 送れるか：'ok'・'type'（送れない種類）・'size'（大きすぎる）・'empty' */
export function checkChatFile(b: Uint8Array): { ok: true; kind: ChatFileKind } | { ok: false; reason: 'type' | 'size' | 'empty' } {
  if (b.length === 0) return { ok: false, reason: 'empty' };
  const kind = sniffChatFile(b);
  if (!kind) return { ok: false, reason: 'type' };
  if (b.length > chatFileMax(kind)) return { ok: false, reason: 'size' };
  return { ok: true, kind };
}
