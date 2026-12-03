import { readFileSync, readdirSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { hira } from '../src/i18n/ja-hira';
import { kanji } from '../src/i18n/ja-kanji';
import * as chatApi from '../src/online/chatApi';
import type { ChatMessage } from '../src/online/chatApi';
import { ChatMessageView } from '../src/scenes/Chat/ChatMessageView';

/**
 * チャット（企画者の指示で仕様を変えた）：通報・3人の通報で消える仕組みは無い。一般の人が自分のメッセージを消す・直す（編集する）もの も無い。
 * 消せるのは管理者だけ（管理画面でパスワードを入れている間だけ「けす」。Worker が管理の合言葉を確かめる）。
 * → 一般の人には 通報・削除・編集のボタンが どこにも無いこと、管理者の時だけ「けす」が出ること を確かめる
 */

vi.mock('../src/state/SaveContext', async () => {
  const { createDefaultSave } = await import('../src/save/saveData');
  const save = createDefaultSave(false);
  return { useSave: () => ({ save }) };
});

const ME = '123451234512345';
const OTHER = '543215432154321';
const msg = (o: Partial<ChatMessage> = {}): ChatMessage => ({
  id: 1,
  parent: null,
  userId: OTHER,
  name: 'あお',
  text: 'こんにちは',
  at: Date.parse('2026-12-03T12:00:00+09:00'),
  file: { id: 'a'.repeat(32), kind: 'png', size: 1000, shard: 0, w: 100, h: 80 },
  all: false,
  goods: 2,
  replies: 1,
  good: false,
  deleted: false,
  ...o,
});
const noop = () => {};
const render = (m: ChatMessage, inThread = false, admin = false) =>
  renderToStaticMarkup(createElement(ChatMessageView, { m, myId: ME, root: null, lite: false, inThread, onGood: noop, onReply: inThread ? undefined : noop, onAdminDelete: admin ? noop : undefined }));

/** 通報・削除・編集を思わせる ことば（ひらがな・漢字）と、目印 */
const WORDS = /通報|つうほう|削除|さくじょ|消す|けす|消去|編集|へんしゅう|直す|なおす|取り消す|report|delete|edit|remove/i;
const TESTIDS = /data-testid="chat-(report|delete|edit|remove)/;

describe('CN01 一般の人には 通報・削除・編集のボタンが無い。管理者だけ「けす」', () => {
  it('メッセージに出るボタンは グッド・返信・ファイルの保存 だけ（自分のもの・人のもの・返信欄の中・ファイルあり）', () => {
    for (const html of [render(msg()), render(msg({ userId: ME })), render(msg(), true), render(msg({ userId: ME, parent: 9 }), true), render(msg({ file: null }))]) {
      const ids = [...html.matchAll(/<button[^>]*data-testid="([^"]+)"/g)].map((m) => m[1]);
      expect(ids.every((id) => ['chat-good', 'chat-reply', 'chat-download'].includes(id)), ids.join()).toBe(true);
      expect(html).not.toMatch(TESTIDS);
      // ボタンの文字にも無い
      const labels = [...html.matchAll(/<button[^>]*>([\s\S]*?)<\/button>/g)].map((m) => m[1].replace(/<[^>]+>/g, ''));
      for (const l of labels) expect(l).not.toMatch(WORDS);
    }
  });
  it('① 管理者の時だけ、すべてのメッセージと返信に「けす」（自分のもの・人のもの・返信欄の中）。消したものには出さない', () => {
    for (const html of [render(msg(), false, true), render(msg({ userId: ME }), false, true), render(msg({ parent: 9 }), true, true), render(msg({ userId: ME, parent: 9 }), true, true)]) {
      expect(html).toContain('data-testid="chat-admin-delete"');
      expect(html).toContain(`>${hira.chat.adminDelete}<`);
    }
    for (const html of [render(msg()), render(msg({ userId: ME })), render(msg({ parent: 9 }), true)]) expect(html).not.toContain('chat-admin-delete');
    const del = render(msg({ deleted: true, text: '', file: null }), false, true);
    expect(del).not.toContain('chat-admin-delete');
    expect(del).toContain(hira.chat.deleted);
    // 消したメッセージにも返信欄のボタンは残る（返信を見られる）・グッドは出さない
    expect(del).toContain('data-testid="chat-reply"');
    expect(del).not.toContain('data-testid="chat-good"');
  });
  it('一般の人に向けた 通報・自分で消す・直す の ことばは無い', () => {
    for (const d of [hira, kanji]) {
      const keys = [...Object.keys(d.chat), ...Object.keys(d.chat.errors)];
      for (const k of ['report', 'reportTitle', 'reportText', 'reportYes', 'reported', 'delete', 'edit', 'own', 'again', 'limit']) expect(keys).not.toContain(k);
      const texts = Object.values(d.chat)
        .flatMap((v) => (typeof v === 'string' ? [v] : typeof v === 'object' ? Object.values(v as object) : []))
        .filter((v): v is string => typeof v === 'string');
      for (const t of texts) expect(t, t).not.toMatch(/通報|つうほう|へんしゅう|編集/);
    }
  });
  it('チャットの画面のコードに、通報・削除・編集の目印もボタンも無い', () => {
    for (const f of readdirSync('src/scenes/Chat').filter((n) => n.endsWith('.tsx'))) {
      const src = readFileSync(`src/scenes/Chat/${f}`, 'utf8');
      expect(src, f).not.toMatch(/chat-(report|delete(?!d)|edit|remove)|onReport|onDelete|onEdit|chatReport|chatDelete|chatEdit/);
    }
  });
  it('サーバーを呼ぶ道にも無い（読む・送る・グッド・見た だけ）', () => {
    expect(Object.keys(chatApi).filter((k) => typeof (chatApi as Record<string, unknown>)[k] === 'function').sort()).toEqual(['chatAdminDelete', 'chatFileUrl', 'chatGood', 'chatList', 'chatPost', 'chatSeen', 'chatUnread']);
    const worker = readFileSync('worker/src/chat.ts', 'utf8');
    expect(worker).not.toMatch(/\/chat\/(report|delete|edit)|chat_reports/);
    // 消すのは管理者の道だけ（管理の合言葉・管理キーを確かめる /admin/ の下）
    expect(readFileSync('src/online/chatApi.ts', 'utf8')).toContain("adminCall<{ ok: true }>('/admin/chat-delete'");
    expect(readFileSync('worker/migrations/0006_chat.sql', 'utf8')).not.toMatch(/chat_reports|reports/);
  });
});
