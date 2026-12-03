import raw from '../data/ngwords.json';

/**
 * チャットの NG ワード（企画者の一覧は src/data/ngwords.json）。端末と Worker の両方で同じ確かめ方をする。
 * 比べる前に文字をそろえる：全角・半角（NFKC）・大文字・小文字・カタカナ → ひらがな、空白と記号を外す
 * （「し ね」「シ・ネ」「ｼﾈ」「Ｓｅｘ」も見つかる）。
 */

/** 比べる形にそろえる */
export function normalizeForNg(text: string): string {
  return (
    text
      .normalize('NFKC')
      .toLowerCase()
      // カタカナ → ひらがな（ァ〜ヶ）
      .replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60))
      // 字（ひらがな・カタカナ・漢字・英字）と数字のほかは外す（空白・記号・絵文字）。のばす音「ー」は字として残す
      .replace(/[^\p{L}\p{N}]/gu, '')
  );
}

/** 一覧（そろえた形。空のものは外す） */
export function ngList(words: readonly string[] = (raw as { words: string[] }).words): string[] {
  return [...new Set(words.map(normalizeForNg).filter((w) => w.length > 0))];
}

const LIST = ngList();

/** 文の中に NG ワードがあれば、その（そろえた形の）ことば。無ければ null */
export function findNgWord(text: string, list: readonly string[] = LIST): string | null {
  const t = normalizeForNg(text);
  if (!t) return null;
  for (const w of list) if (t.includes(w)) return w;
  return null;
}
