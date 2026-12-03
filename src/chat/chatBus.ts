import { useSyncExternalStore } from 'react';
import type { ChatMessage, Ident } from '../online/chatApi';
import { chatUnread } from '../online/chatApi';

/**
 * チャットのリアルタイム（企画者の指示）：届け係（トロフィあげと同じ WebSocket）で届いたものを、チャットの画面と「知らせの印」に配る。
 * - チャットの画面の外：@c と自分あての @ID を数えて、メニューのチャットのボタンに印を出す
 *   （対戦中・ガチャの演出中はメニューが出ていないので割り込まない。メニューに戻った時に印が見える）
 * - ゲームを閉じていた人：起動した時に、サーバーに「前回チャットを見た後の知らせ」の数を聞く
 */

/** 新しいメッセージ・管理者が消したメッセージ */
export type ChatEvent = { t: 'chat'; m: ChatMessage; to: string[] } | { t: 'chat-del'; id: number; parent: number | null };

const listeners = new Set<(e: ChatEvent) => void>();
const unreadListeners = new Set<() => void>();
let unread = 0;
let open = false;
/** チャットの画面を開いた後に届いた、いちばん新しいメッセージ（出る時に「見た」と知らせる） */
let lastSeenInChat = 0;
let lastFetch = 0;

const notifyUnread = () => unreadListeners.forEach((f) => f());

/** 届け係から来た文（チャットでなければ false） */
export function chatReceive(raw: unknown, myId: string): boolean {
  if (typeof raw !== 'string' || !raw.startsWith('{')) return false;
  let e: ChatEvent;
  try {
    e = JSON.parse(raw) as ChatEvent;
  } catch {
    return false;
  }
  if (e?.t === 'chat-del') {
    if (typeof e.id !== 'number') return false;
    listeners.forEach((f) => f(e));
    return true;
  }
  if (e?.t !== 'chat' || !e.m || typeof e.m.id !== 'number') return false;
  if (open) lastSeenInChat = Math.max(lastSeenInChat, e.m.id);
  else if (e.m.userId !== myId && (e.m.all || (Array.isArray(e.to) && e.to.includes(myId)))) {
    unread = Math.min(99, unread + 1);
    notifyUnread();
  }
  listeners.forEach((f) => f(e));
  return true;
}

export function onChatEvent(f: (e: ChatEvent) => void): () => void {
  listeners.add(f);
  return () => listeners.delete(f);
}

/** チャットの画面を開いた・出た（開いている間は印を数えない。開いたら印は消える） */
export function setChatOpen(v: boolean): number {
  open = v;
  if (v) {
    unread = 0;
    lastSeenInChat = 0;
    notifyUnread();
  }
  return lastSeenInChat;
}

/** 起動した時・メニューに戻った時（つながっていない間）：サーバーに数を聞く（1分に1回まで） */
export async function refreshChatUnread(id: Ident | null, force = false): Promise<void> {
  if (!id || open) return;
  const now = Date.now();
  if (!force && now - lastFetch < 60_000) return;
  lastFetch = now;
  const r = await chatUnread(id);
  if (r.ok && !open) {
    unread = Math.max(unread, Math.min(99, r.data.count));
    notifyUnread();
  }
}

export function chatUnreadCount(): number {
  return unread;
}

export function useChatUnread(): number {
  return useSyncExternalStore(
    (f) => {
      unreadListeners.add(f);
      return () => unreadListeners.delete(f);
    },
    () => unread,
    () => 0,
  );
}

/** テスト用 */
export function resetChatBus(): void {
  unread = 0;
  open = false;
  lastSeenInChat = 0;
  lastFetch = 0;
  notifyUnread();
}
