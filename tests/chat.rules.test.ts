import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { hira } from '../src/i18n/ja-hira';
import { kanji } from '../src/i18n/ja-kanji';

/** チャットのルール（企画者の文）と、イベントの2枚目の付箋の文 */

const KANJI = `ここはみんなで使う場所なので、誰かが不快になるようなことはしないようにしましょう！
具体的には…
・誰かの悪口
・暴言
・下ネタ
・連投
などです！
みんなでいいチャットにしていきましょう！
（ルールの違反を繰り返した場合、アカウントが一定期間凍結されることがあります）`;

const HIRA = `ここは みんなで つかう ばしょ なので、だれかが いやな きもちに なることは しないように しましょう！
たとえば…
・だれかの わるぐち
・ひどい ことば
・しもねた
・つづけて なんかいも おくること
などです！
みんなで いい チャットに していきましょう！
（ルールを なんども やぶると、しばらくの あいだ アカウントが つかえなく なることが あります）`;

describe('CR01 チャットのルール', () => {
  it('⑥ 言語の設定で文が切りかわる（企画者の文そのまま。ほかの文言と同じ辞書）', () => {
    expect(kanji.chat.rules.join('\n')).toBe(KANJI);
    expect(hira.chat.rules.join('\n')).toBe(HIRA);
    expect([hira.chat.rulesButton, kanji.chat.rulesButton]).toEqual(['チャットの ルール', 'チャットのルール']);
  });
  it('ルールの文は ひらがなの自動の変換を通さない（そのまま出す）', () => {
    const src = readFileSync('src/scenes/Chat/ChatScene.tsx', 'utf8');
    const block = src.slice(src.indexOf('{rulesOpen && ('), src.indexOf('{deleteOf && ('));
    expect(block).toContain('tr.chat.rules.map');
    expect(block).not.toMatch(/kanaOf|ChatText/);
  });
});

describe('EV01 イベントの2枚目の付箋の文', () => {
  it('ひらがな「タッチして あそべるよ！」・漢字「タッチして遊べるよ！」', () => {
    expect(hira.event.touchToPlay).toBe('タッチして あそべるよ！');
    expect(kanji.event.touchToPlay).toBe('タッチして遊べるよ！');
  });
});
