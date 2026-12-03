import { createRequire } from 'node:module';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { type KanaTokenizer, kataToHira, readWord, toHiragana } from '../src/chat/kana';
import { primeKanaForTest, resetKanaCache } from '../src/chat/kanaClient';
import type { ChatMessage } from '../src/online/chatApi';
import { ChatMessageView } from '../src/scenes/Chat/ChatMessageView';

/**
 * にほんごモードのチャット：漢字を ひらがなに直して見せる（企画者の指示。表示だけ）。
 * 読みは kuromoji.js ＋ IPADIC（ブラウザでは Web Worker で読む。ここでは同じ辞書を Node で読む）
 */

let lang: 'hira' | 'kanji' = 'hira';
vi.mock('../src/state/SaveContext', async () => {
  const { createDefaultSave } = await import('../src/save/saveData');
  return {
    useSave: () => {
      const save = createDefaultSave(false);
      save.settings.lang = lang;
      return { save };
    },
  };
});

let tk: KanaTokenizer;
beforeAll(async () => {
  const require = createRequire(import.meta.url);
  const kuromoji = require('kuromoji') as { builder(o: { dicPath: string }): { build(cb: (err: unknown, t: KanaTokenizer) => void): void } };
  tk = await new Promise<KanaTokenizer>((ok, ng) => kuromoji.builder({ dicPath: 'node_modules/kuromoji/dict' }).build((err, t) => (err ? ng(err) : ok(t))));
}, 30_000);

const ME = '123451234512345';
const msg = (text: string, o: Partial<ChatMessage> = {}): ChatMessage => ({
  id: 1,
  parent: null,
  userId: '543215432154321',
  name: '山田先生',
  text,
  at: Date.parse('2026-12-03T12:00:00+09:00'),
  file: null,
  all: false,
  goods: 0,
  replies: 0,
  deleted: false,
  ...o,
});
const render = (m: ChatMessage) => renderToStaticMarkup(createElement(ChatMessageView, { m, myId: ME, root: null, lite: false, onGood: () => {} }));

describe('CK01 漢字を ひらがなに（① にほんごモード）', () => {
  it('ふつうの文の漢字が ひらがなになる（送りがなは そのまま）', () => {
    expect(toHiragana('今日は先生と友達で遊んだ', tk)).toBe('きょうはせんせいとともだちであそんだ');
    expect(toHiragana('明日も学校に行く', tk)).toBe('あしたもがっこうにいく');
  });
  it('③ カタカナ・英字・数字・記号は そのまま（漢字とカタカナが1つの語でもカタカナは残す）', () => {
    expect(toHiragana('ゲーム機でABC123を買った！', tk)).toBe('ゲームきでABC123をかった！');
    expect(toHiragana('ＣＰＵ対戦は 3回 勝った?', tk)).toBe('ＣＰＵたいせんは 3かい かった?');
    expect(toHiragana('かな だけの ぶん', tk)).toBe('かな だけの ぶん');
    expect(readWord('ゲーム機', 'ゲームキ')).toBe('ゲームき');
    expect(readWord('食べる', 'タベル')).toBe('たべる');
    // 読みが分からない・合わない時は そのまま
    expect(readWord('煕', undefined)).toBe('煕');
    expect(readWord('ゲーム機', 'ゲエムキ')).toBe('ゲーム機');
    expect(kataToHira('カタカナー')).toBe('かたかなー');
  });
});

describe('CK02 チャットの画面に出す時', () => {
  it('① にほんごモード：ただの文の漢字だけが ひらがな。③ URL・@c・@ID・名前・ID は そのまま', () => {
    lang = 'hira';
    resetKanaCache();
    const text = '今日 https://example.com/漢字 を見て @c @12345-12345-12345 先生';
    // 画面は「ただの文」の部分ごとに直す（URL・@ は渡さない）
    for (const part of ['今日 ', ' を見て ', ' ', ' 先生']) primeKanaForTest(part, toHiragana(part, tk));
    const html = render(msg(text));
    expect(html).toContain('きょう ');
    expect(html).toContain(' をみて ');
    expect(html).toContain(' せんせい');
    expect(html).toContain('href="https://example.com/%E6%BC%A2%E5%AD%97"');
    expect(html).toContain('>https://example.com/漢字<');
    expect(html).toContain('>@c<');
    expect(html).toContain('>@12345-12345-12345<');
    // 送り主の名前は そのまま
    expect(html).toContain('>山田先生<');
  });
  it('① 辞書を読み終わるまで（まだ直していない文）は、送られたままの文', () => {
    lang = 'hira';
    resetKanaCache();
    expect(render(msg('明日も学校'))).toContain('>明日も学校<');
  });
  it('② 日本語モード：送られたままの文（直したものがあっても使わない）', () => {
    lang = 'kanji';
    resetKanaCache();
    primeKanaForTest('今日は先生と遊んだ', 'きょうはせんせいとあそんだ');
    const html = render(msg('今日は先生と遊んだ'));
    expect(html).toContain('>今日は先生と遊んだ<');
    expect(html).not.toContain('きょう');
    lang = 'hira';
  });
});
