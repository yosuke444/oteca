import { afterEach, describe, expect, it } from 'vitest';
import { chatReceive, chatUnreadCount, onChatEvent, resetChatBus, setChatOpen } from '../src/chat/chatBus';
import { GIFT_PING } from '../src/online/giftLink';

/** チャットのリアルタイムと知らせの印（届け係の WebSocket で届いたもの） */

const ME = '123451234512345';
const msg = (o: Record<string, unknown>) => JSON.stringify({ t: 'chat', m: { id: 1, parent: null, userId: '999999999999999', name: 'x', text: '', at: 0, file: null, all: false, goods: 0, replies: 0, deleted: false, ...o }, to: o.to ?? [] });

afterEach(() => resetChatBus());

describe('CB01 知らせの印（⑦）', () => {
  it('チャットの画面の外：@c と自分あての @ID だけ数える。ほかの人あて・ふつうの文は数えない', () => {
    chatReceive(msg({ id: 1, all: true }), ME);
    chatReceive(msg({ id: 2, to: [ME] }), ME);
    chatReceive(msg({ id: 3, to: ['111111111111111'] }), ME);
    chatReceive(msg({ id: 4 }), ME);
    expect(chatUnreadCount()).toBe(2);
  });
  it('自分が送った @c は数えない', () => {
    chatReceive(msg({ id: 1, all: true, userId: ME }), ME);
    expect(chatUnreadCount()).toBe(0);
  });
  it('チャットの画面を開いたら印は消え、開いている間は数えない（出る時に、見た所を返す）', () => {
    chatReceive(msg({ id: 1, all: true }), ME);
    setChatOpen(true);
    expect(chatUnreadCount()).toBe(0);
    chatReceive(msg({ id: 7, all: true }), ME);
    expect(chatUnreadCount()).toBe(0);
    expect(setChatOpen(false)).toBe(7);
  });
  it('画面にも配る。トロフィあげの「とどいたよ」はチャットではない', () => {
    const got: unknown[] = [];
    const off = onChatEvent((e) => got.push(e));
    expect(chatReceive(msg({ id: 5 }), ME)).toBe(true);
    // 管理者が消したことも画面に配る（印は数えない）
    expect(chatReceive(JSON.stringify({ t: 'chat-del', id: 5, parent: null }), ME)).toBe(true);
    expect(chatReceive(GIFT_PING, ME)).toBe(false);
    expect(chatReceive('gift', ME)).toBe(false);
    off();
    expect(got.length).toBe(2);
    expect(chatUnreadCount()).toBe(0);
  });
});
