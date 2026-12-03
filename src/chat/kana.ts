/**
 * にほんごモード（ひらがな）のチャット：メッセージの文の漢字を ひらがなに直して見せる（企画者の指示。表示だけ。サーバーの文は送られたまま）。
 * 読みは、辞書で文を区切って決める（kuromoji.js ＋ IPADIC。src/chat/kanaWorker.ts で読みこむ）。
 * 直すのは漢字だけ：カタカナ・英字・数字・記号・ひらがなは そのまま（漢字とカタカナが1つの語の中にあっても、カタカナは残す）。
 * URL・@c・@ID・送り主の名前は、ここに渡さない（src/chat/chatText.ts の「ただの文」の部分だけを直す）。
 */

export type KanaToken = { surface_form: string; reading?: string };
export type KanaTokenizer = { tokenize(text: string): KanaToken[] };

const KANJI = /[㐀-䶿一-鿿豈-﫿々〆ヵヶ]/u;
const KANJI_RUN = /[㐀-䶿一-鿿豈-﫿々〆ヵヶ]+/gu;

export function hasKanji(s: string): boolean {
  return KANJI.test(s);
}

/** カタカナ → ひらがな（ァ〜ヶ。のばす音「ー」はそのまま） */
export function kataToHira(s: string): string {
  return s.replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * 1つの語：漢字の所だけ読みに置きかえる（送りがな・カタカナ・英字は語の書き方のまま）。
 * 例「食べる」＋タベル → たべる、「ゲーム機」＋ゲームキ → ゲームき。読みが分からない・合わない時は そのまま
 */
export function readWord(surface: string, reading: string | undefined): string {
  if (!hasKanji(surface) || !reading || reading === '*') return surface;
  const hira = kataToHira(reading);
  const parts = surface.split(KANJI_RUN);
  const kanjis = surface.match(KANJI_RUN) ?? [];
  // 漢字でない所を手がかりに、読みの中の漢字の部分を見つける
  const pattern = new RegExp(`^${parts.map((p) => escape(kataToHira(p))).join('(.+?)')}$`, 'u');
  const m = pattern.exec(hira);
  if (!m) return surface;
  let out = '';
  for (let i = 0; i < parts.length; i++) {
    out += parts[i];
    if (i < kanjis.length) out += m[i + 1];
  }
  return out;
}

/** 文の漢字を ひらがなに（辞書で区切る） */
export function toHiragana(text: string, tk: KanaTokenizer): string {
  if (!hasKanji(text)) return text;
  return tk
    .tokenize(text)
    .map((t) => readWord(t.surface_form, t.reading))
    .join('');
}
