import { describe, expect, it } from 'vitest';
import { TIP_IDS, pendingTips, tipBit, tipSeen, tipsEnabled, tipsOfCard } from '../src/battle/tips';
import { CARD_LIST } from '../src/data/cards';
import { hira } from '../src/i18n/ja-hira';
import { kanji } from '../src/i18n/ja-kanji';
import { arrange, deckOf, ok, patchCard, startMain } from './helpers';

/** ミニアップデート②：新しい仕組みの解説 */

const cardsWith = (id: string) => CARD_LIST.filter((c) => tipsOfCard(c).includes(id as never)).map((c) => c.id);

describe('T01 どのカードが どの仕組みの解説のきっかけになるか（cards.json の効果から）', () => {
  it('鏡＝しんじゅ・ベンチ攻撃＝ぎゅうにく・そば・手札枚数＝しゃーく・攻撃力上昇＝さむらい', () => {
    expect(cardsWith('mirror')).toEqual(['shinju']);
    expect(cardsWith('bench')).toEqual(['gyuniku', 'soba']);
    expect(cardsWith('hand')).toEqual(['shark']);
    expect(cardsWith('power')).toEqual(['samurai']);
  });
  it('スリップダメージ＝技に相手への持続ダメージ（「+」のダメージ）があるカード', () => {
    expect(cardsWith('slip')).toEqual(['hasami', 'tsunobasami', 'ootoro', 'dokusage', 'tomodachi', 'surimu']);
    // 持続回復だけのカード（ゆきだるま・みつだるま）は入らない
    expect(cardsWith('slip')).not.toContain('yukidaruma');
  });
  it('セーブの印のビットは TIP_IDS の順（並びを変えない）', () => {
    expect(TIP_IDS).toEqual(['mirror', 'bench', 'slip', 'hand', 'power', 'hidden']);
    expect(tipBit('mirror')).toBe(1);
    expect(tipBit('hidden')).toBe(32);
    expect(tipSeen(35, 'bench')).toBe(true);
    expect(tipSeen(35, 'slip')).toBe(false);
  });
  it('観戦とチュートリアルでは出さない【仮】。ほかの対戦では出す', () => {
    expect(tipsEnabled('spectate', false)).toBe(false);
    expect(tipsEnabled('cpu', true)).toBe(false);
    for (const m of ['cpu', 'online', 'local'] as const) expect(tipsEnabled(m, false)).toBe(true);
  });
  it('文はにほんご・日本語の両方にある', () => {
    for (const d of [hira, kanji]) for (const id of TIP_IDS) {
      expect(d.battle.tips.title[id].length).toBeGreaterThan(0);
      expect(d.battle.tips.text[id].length).toBeGreaterThan(0);
    }
  });
});

describe('T02 場に出た仕組み（自分・相手、バトル場・ベンチ）', () => {
  it('両者の場から見つけ、まだ見ていないものだけを TIP_IDS の順に出す', () => {
    let s = startMain({ decks: { p1: deckOf([['shinju', 5], ['dokusage', 10]]), p2: deckOf([['samurai', 5], ['soba', 10]]) } });
    s = arrange(s, 'p1', { active: 'shinju', bench: ['dokusage'] });
    s = arrange(s, 'p2', { active: 'samurai', bench: ['soba'] });
    expect(pendingTips(s, 0).map((t) => t.id)).toEqual(['mirror', 'bench', 'slip', 'power']);
    // 見たものは出さない
    expect(pendingTips(s, tipBit('mirror') | tipBit('slip')).map((t) => t.id)).toEqual(['bench', 'power']);
    // きっかけのカード
    expect(s.cards[pendingTips(s, 0).find((t) => t.id === 'bench')!.uid].no).toBe(CARD_LIST.find((c) => c.id === 'soba')!.no);
  });
  it('裏向きのおてあげは、表になるまで そのカードの仕組みを出さない（「裏向き出し」だけ）', () => {
    let s = startMain({ decks: { p1: deckOf([['oteage', 10], ['shinobi', 5]]), p2: deckOf([['oteage', 5], ['samurai', 10]]) } });
    s = arrange(s, 'p1', { active: 'oteage' });
    s = arrange(s, 'p2', { active: 'oteage', bench: ['samurai'] });
    const sam = s.players.p2.bench[0];
    s = patchCard(s, sam, { faceDown: 1 });
    expect(pendingTips(s, 0).map((t) => t.id)).toEqual(['hidden']);
    s = patchCard(s, sam, { faceDown: null });
    expect(pendingTips(s, 0).map((t) => t.id)).toEqual(['power']);
  });
  it('解説は対戦の状態を変えない（エンジンには関係しない）', () => {
    const s = startMain({ decks: { p1: deckOf([['shinju', 15]]), p2: deckOf([['shinju', 15]]) } });
    const before = JSON.stringify(s);
    pendingTips(s, 0);
    expect(JSON.stringify(s)).toBe(before);
    ok(s, { type: 'END_TURN', player: 'p1' });
  });
});
