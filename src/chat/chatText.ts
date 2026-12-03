import { CHAT } from './chatConfig';

/**
 * チャットの文の読み方（端末と Worker で同じ）：URL（http・https だけ）・@c（全員に知らせる）・@ユーザーID（その人に知らせる）。
 * 画面には、ここで分けた部品を「ただの文字」として出す（HTML として入れない）。
 */

export type ChatToken =
  | { k: 'text'; s: string }
  | { k: 'url'; s: string; href: string }
  | { k: 'all'; s: string }
  | { k: 'user'; s: string; id: string };

/** URL・@c・@ID を見つける（@c の後ろが英数字なら @c ではない。@ID はハイフンあり・なし。全角の＠も） */
const PATTERN = /(https?:\/\/[^\s<>"'`　]+)|([@＠][cｃCＣ])(?![0-9A-Za-z０-９Ａ-Ｚａ-ｚ_])|([@＠]([1-9]\d{4})[-‐－]?(\d{5})[-‐－]?(\d{5}))(?![0-9])/giu;
/** URL の終わりに付いた句読点・かっこは URL に入れない */
const URL_TAIL = /[).,!?;:、。！？」』）\]]+$/u;

/** http・https の URL だけ（javascript: などは null） */
export function safeHref(s: string): string | null {
  try {
    const u = new URL(s);
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.href : null;
  } catch {
    return null;
  }
}

export function tokenizeChat(text: string): ChatToken[] {
  const out: ChatToken[] = [];
  const pushText = (s: string) => {
    if (!s) return;
    const last = out[out.length - 1];
    if (last?.k === 'text') last.s += s;
    else out.push({ k: 'text', s });
  };
  let at = 0;
  for (const m of text.matchAll(PATTERN)) {
    const i = m.index ?? 0;
    pushText(text.slice(at, i));
    let s = m[0];
    if (m[1]) {
      const tail = URL_TAIL.exec(s)?.[0] ?? '';
      s = s.slice(0, s.length - tail.length);
      const href = safeHref(s);
      if (href) out.push({ k: 'url', s, href });
      else pushText(s);
      at = i + s.length;
      continue;
    }
    if (m[2]) out.push({ k: 'all', s });
    else out.push({ k: 'user', s, id: `${m[4]}${m[5]}${m[6]}` });
    at = i + s.length;
  }
  pushText(text.slice(at));
  return out;
}

/** 知らせる相手：all（@c）と、ユーザーID（重ならない。20人まで） */
export function chatMentions(text: string): { all: boolean; ids: string[] } {
  const toks = tokenizeChat(text);
  return {
    all: toks.some((t) => t.k === 'all'),
    ids: [...new Set(toks.flatMap((t) => (t.k === 'user' ? [t.id] : [])))].slice(0, 20),
  };
}

/** 字数（絵文字などの2つ組の文字も1字） */
export function chatLength(text: string): number {
  return [...text].length;
}

/** 送る前にそろえる：前後の空白を外し、改行は3つ続くまで（行を空けすぎない） */
export function cleanChatText(text: string): string {
  return text
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0009\u000b-\u001f\u007f​-‏‪-‮⁦-⁩]/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** 字数が上限を超えていないか */
export function chatTextOk(text: string): boolean {
  return chatLength(text) <= CHAT.maxChars;
}
