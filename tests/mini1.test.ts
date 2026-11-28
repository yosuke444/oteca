import { describe, expect, it } from 'vitest';
import { CARD_LIST, cardById } from '../src/data/cards';
import { DEFAULT_RULES, applyAction, getLegalActions, validateAction } from '../src/engine';
import { roundTo5 } from '../src/engine/core';
import type { GameState, Side } from '../src/engine/types';
import { arrange, deckOf, eventsOf, forceDice, ok, patchCard, startMain, type Layout } from './helpers';

/**
 * ミニアップデート①：交代は1ターンに1回まで・新カード15枚（No 49〜63）
 */

function game(p1: [string, number][], p2: [string, number][], l1: Layout, l2: Layout, rules?: NonNullable<Parameters<typeof startMain>[0]>['rules']): GameState {
  let s = startMain({ decks: { p1: deckOf(p1), p2: deckOf(p2) }, rules });
  s = arrange(s, 'p1', l1);
  return arrange(s, 'p2', l2);
}
const end = (s: GameState, ...dice: number[]) => ok(forceDice(s, ...dice), { type: 'END_TURN', player: s.currentPlayer });
const act = (s: GameState, side: Side) => s.players[side].active!;
const hand = (s: GameState, side: Side, id: string) => s.players[side].hand.filter((u) => s.cardDefs[s.cards[u].no].id === id);
const dmgOf = (r: { state: GameState; events: ReturnType<typeof applyAction>['events'] }) => eventsOf(r.events, 'Damaged').map((d) => [r.state.cards[d.uid].owner, d.amount]);

describe('M00 データ', () => {
  it('No 49〜63 の15枚があり、どれも1〜6の目が過不足なく割り当てられている（技の無いアイテムを除く）', () => {
    const added = CARD_LIST.filter((c) => c.no >= 49 && c.no <= 63);
    expect(added.map((c) => c.name)).toEqual(['チーズ', 'ぎゅうにく', 'すーぷ', 'ほっとどっぐ', 'しょくけん', 'しんじゅ', 'しゃーく', 'そうなん', '海月', 'リサイクル', 'そば', 'はなび', 'たぬき', 'さむらい', 'シノビ']);
    for (const c of added) {
      if (c.kind !== 'otege') continue;
      expect(c.moves.flatMap((m) => m.faces).sort(), c.name).toEqual([1, 2, 3, 4, 5, 6]);
    }
    expect(added.filter((c) => c.kind === 'otege' && c.rarity === 'super').map((c) => c.id)).toEqual(['hotdog', 'shark', 'hanabi']);
  });
  it('交代の上限は RuleSet にある（既定は1）', () => {
    expect(DEFAULT_RULES.swapsPerTurn).toBe(1);
  });
  it('端数：いちばん近い5の倍数。ちょうど真ん中なら大きい方（23.3→25・22.5→25・21→20）', () => {
    expect(roundTo5(70, 3)).toBe(25);
    expect(roundTo5(45, 2)).toBe(25);
    expect(roundTo5(21)).toBe(20);
    expect(roundTo5(15, 2)).toBe(10); // 7.5 → 10
    expect(roundTo5(5, 2)).toBe(5); // 2.5 → 5
    expect(roundTo5(0)).toBe(0);
  });
});

describe('M01 交代は1ターンに1回まで', () => {
  const base = () => game([['oteage', 15]], [['oteage', 15]], { active: 'oteage', bench: ['oteage', 'oteage'] }, { active: 'oteage', bench: ['oteage'] });
  it('1回交代したら、2回目は swapLimit で弾かれ、合法手にも出ない', () => {
    let s = base();
    const [b1] = s.players.p1.bench;
    s = ok(s, { type: 'SWAP', player: 'p1', benchUid: b1 }).state;
    expect(s.players.p1.swapsThisTurn).toBe(1);
    for (const u of s.players.p1.bench) expect(validateAction(s, { type: 'SWAP', player: 'p1', benchUid: u })).toBe('swapLimit');
    expect(getLegalActions(s, 'p1').some((a) => a.type === 'SWAP')).toBe(false);
    // 次の自分のターンには、また1回できる
    s = end(s).state;
    s = end(s, 1).state;
    expect(s.players.p1.swapsThisTurn).toBe(0);
    expect(getLegalActions(s, 'p1').some((a) => a.type === 'SWAP')).toBe(true);
  });
  it('RuleSet の swapsPerTurn を 2 にすると2回できる（プレイヤー別）', () => {
    let s = game([['oteage', 15]], [['oteage', 15]], { active: 'oteage', bench: ['oteage', 'oteage'] }, { active: 'oteage' }, { p1: { swapsPerTurn: 2 } });
    s = ok(s, { type: 'SWAP', player: 'p1', benchUid: s.players.p1.bench[0] }).state;
    s = ok(s, { type: 'SWAP', player: 'p1', benchUid: s.players.p1.bench[0] }).state;
    expect(validateAction(s, { type: 'SWAP', player: 'p1', benchUid: s.players.p1.bench[0] })).toBe('swapLimit');
  });
  it('倒れた後のくりだしと、技の効果の交代（ぶんぶんぶん・ほっとどっぐ）は数えない', () => {
    // ぶんぶんぶん：技で交代しても、次の自分の操作の交代はできる（数えない）
    let s = game([['bunbunbun', 5], ['oteage', 10]], [['mutsuashi', 15]], { active: 'bunbunbun', bench: ['oteage'] }, { active: 'mutsuashi' });
    let r = end(s, 2);
    expect(r.state.players.p1.swapsThisTurn).toBe(0);
    expect(eventsOf(r.events, 'Swapped')[0].byEffect).toBe(true);
    // ほっとどっぐ（4-6：相手に40・ベンチと交代）：交代しても「攻撃した」まま
    s = game([['hotdog', 1], ['oteage', 14]], [['mutsuashi', 15]], { active: 'hotdog', bench: ['oteage'] }, { active: 'mutsuashi' });
    r = end(s, 4);
    expect(dmgOf(r)).toEqual([['p2', 40]]);
    expect(r.state.players.p1.active).not.toBe(act(s, 'p1'));
    expect(r.state.players.p1.swapsThisTurn).toBe(0);
    expect(eventsOf(r.events, 'TurnEnded')[0].attacked).toBe(true);
    // ほっとどっぐ 1-3 は交代しない
    r = end(s, 3);
    expect(r.state.players.p1.active).toBe(act(s, 'p1'));
    // くりだしは数えない：倒されて ベンチから出した後でも、自分のターンに1回交代できる
    s = game([['oteage', 15]], [['yatsuashi', 15]], { active: 'oteage', bench: ['oteage', 'oteage'] }, { active: 'yatsuashi', bench: ['yatsuashi'] });
    s = patchCard(s, act(s, 'p1'), { hp: 10 });
    s = end(s, 1).state; // p1 攻撃
    r = end(s, 1); // p2 の攻撃で p1 のバトル場が倒れる → くりだし待ち
    s = r.state;
    expect(s.phase).toBe('promote');
    s = ok(s, { type: 'PROMOTE', player: 'p1', benchUid: s.players.p1.bench[0] }).state;
    expect(s.currentPlayer).toBe('p1');
    expect(s.players.p1.swapsThisTurn).toBe(0);
    expect(getLegalActions(s, 'p1').some((a) => a.type === 'SWAP')).toBe(true);
  });
  it('今の決まりはそのまま：交代したターンは攻撃しない・出したばかりは交代で出せない', () => {
    let s = game([['oteage', 15]], [['mutsuashi', 15]], { active: 'oteage', bench: ['oteage'], hand: ['oteage'] }, { active: 'mutsuashi' });
    const placed = hand(s, 'p1', 'oteage')[0];
    s = ok(s, { type: 'PLACE_BENCH', player: 'p1', uid: placed }).state;
    expect(validateAction(s, { type: 'SWAP', player: 'p1', benchUid: placed })).toBe('justPlaced');
    s = ok(s, { type: 'SWAP', player: 'p1', benchUid: s.players.p1.bench[0] }).state;
    const r = end(s, 6);
    expect(eventsOf(r.events, 'TurnEnded')[0].attacked).toBe(false);
    expect(eventsOf(r.events, 'Damaged')).toEqual([]);
  });
});

describe('M49 チーズ：相手のHPが50より多い時は2倍。アイテムの加算は最後', () => {
  it('HP90 には 20×2＝40、5-6 は 40×2＝80。HP50 には 20 のまま。やいばを使うと 20×2＋20＝60', () => {
    const s = game([['cheese', 5], ['himitsu_yaiba', 10]], [['oteage', 15]], { active: 'cheese', hand: ['himitsu_yaiba'] }, { active: 'oteage' });
    expect(dmgOf(end(s, 1))).toEqual([['p2', 40]]);
    expect(dmgOf(end(s, 5))).toEqual([['p2', 80]]);
    const low = patchCard(s, act(s, 'p2'), { hp: 50 });
    expect(dmgOf(end(low, 1))).toEqual([['p2', 20]]);
    const y = ok(s, { type: 'USE_ITEM', player: 'p1', uid: hand(s, 'p1', 'himitsu_yaiba')[0], targetUid: act(s, 'p1') }).state;
    expect(dmgOf(end(y, 1))).toEqual([['p2', 60]]);
  });
});

describe('M50 ぎゅうにく・M59 そば：相手のベンチ1体へのダメージ', () => {
  it('ベンチ2体なら技を使った側が選ぶ。1体なら自動。0体なら何も起きない', () => {
    const s = game([['gyuniku', 15]], [['oteage', 15]], { active: 'gyuniku' }, { active: 'oteage', bench: ['oteage', 'oteage'] });
    let r = end(s, 1);
    expect(r.state.phase).toBe('choose');
    expect(r.state.pendingChoice).toMatchObject({ player: 'p1', kind: 'benchTarget', amount: 10 });
    const target = r.state.players.p2.bench[1];
    r = ok(r.state, { type: 'CHOOSE', player: 'p1', uids: [target] });
    expect(eventsOf(r.events, 'BenchShot')).toEqual([{ type: 'BenchShot', uid: act(s, 'p1'), targetUid: target, amount: 10 }]);
    expect(r.state.cards[target].hp).toBe(80);
    expect(r.state.currentPlayer).toBe('p2');
    // 1体なら自動（5-6 は 20）
    const one = game([['gyuniku', 15]], [['oteage', 15]], { active: 'gyuniku' }, { active: 'oteage', bench: ['oteage'] });
    r = end(one, 5);
    expect(dmgOf(r)).toEqual([['p2', 20]]);
    expect(r.state.cards[one.players.p2.bench[0]].hp).toBe(70);
    // 0体なら何も起きない
    const none = game([['gyuniku', 15]], [['oteage', 15]], { active: 'gyuniku' }, { active: 'oteage' });
    expect(eventsOf(end(none, 5).events, 'Damaged')).toEqual([]);
  });
  it('ベンチを倒したら倒した数に入る。やいば・ドリンクの加算はベンチには乗らない（バトル場への「相手に」には乗る）', () => {
    let s = game([['soba', 5], ['himitsu_yaiba', 10]], [['oteage', 15]], { active: 'soba', hand: ['himitsu_yaiba'] }, { active: 'oteage', bench: ['oteage'] });
    s = patchCard(s, s.players.p2.bench[0], { hp: 15 });
    s = ok(s, { type: 'USE_ITEM', player: 'p1', uid: hand(s, 'p1', 'himitsu_yaiba')[0], targetUid: act(s, 'p1') }).state;
    let r = end(s, 1);
    expect(dmgOf(r)).toEqual([['p2', 15]]);
    expect(eventsOf(r.events, 'Fainted')).toHaveLength(1);
    expect(r.state.players.p1.koCount).toBe(1);
    expect(r.state.players.p2.bench).toEqual([]);
    // そばの 6「相手に50」にはやいばが乗る
    r = end(s, 6);
    expect(dmgOf(r)).toEqual([['p2', 70]]);
  });
});

describe('M51 すーぷ：相手のHPの割合（技を受ける前の、その時の残りHP。5の倍数）', () => {
  it('HP90：1/4＝22.5→25、1/3＝30。HP70：1/4＝17.5→20、1/3＝23.3→25', () => {
    const s = game([['soup', 15]], [['oteage', 15]], { active: 'soup' }, { active: 'oteage' });
    expect(dmgOf(end(s, 1))).toEqual([['p2', 25]]);
    expect(dmgOf(end(s, 4))).toEqual([['p2', 30]]);
    const s70 = patchCard(s, act(s, 'p2'), { hp: 70 });
    expect(dmgOf(end(s70, 2))).toEqual([['p2', 20]]);
    expect(dmgOf(end(s70, 6))).toEqual([['p2', 25]]);
  });
});

describe('M53 しょくけん：このターン、自分が振るサイコロの目が1になる', () => {
  it('ふつうに振ったあと目が1になる（もとの目は rolled）。交代して振らなかった時は何も起きない。次のターンには消える', () => {
    const s = game([['oteage', 10], ['shokuken', 5]], [['mitsume', 15]], { active: 'oteage', bench: ['oteage'], hand: ['shokuken', 'shokuken'] }, { active: 'mitsume' });
    const [k1] = hand(s, 'p1', 'shokuken');
    expect(validateAction(s, { type: 'USE_ITEM', player: 'p1', uid: k1 })).toBeNull();
    let t = ok(s, { type: 'USE_ITEM', player: 'p1', uid: k1 });
    expect(eventsOf(t.events, 'DieForced')).toEqual([{ type: 'DieForced', player: 'p1', value: 1 }]);
    const r = end(t.state, 6);
    expect(eventsOf(r.events, 'DiceRolled')[0]).toMatchObject({ value: 1, rolled: 6 });
    expect(dmgOf(r)).toEqual([['p2', 30]]);
    expect(r.state.players.p1.forcedDie).toBeNull();
    // 相手（みつめ）のサイコロは変わらない
    const r2 = end(r.state, 3);
    expect(eventsOf(r2.events, 'DiceRolled')[0]).toEqual({ type: 'DiceRolled', purpose: 'attack', player: 'p2', value: 3 });
    // 交代して振らなかった：何も起きない
    t = ok(s, { type: 'USE_ITEM', player: 'p1', uid: k1 });
    t = ok(t.state, { type: 'SWAP', player: 'p1', benchUid: t.state.players.p1.bench[0] });
    const r3 = end(t.state);
    expect(eventsOf(r3.events, 'DiceRolled')).toEqual([]);
  });
});

describe('M54 しんじゅ：鏡', () => {
  const base = () => game([['shinju', 5], ['oteage', 10]], [['otesage', 5], ['sanbon', 10]], { active: 'shinju', bench: ['oteage'] }, { active: 'otesage', bench: ['sanbon'] });
  it('相手の次のターンが終わるまで、相手の技でその場で受けたダメージの半分を返す（5の倍数）', () => {
    let r = end(base(), 1);
    expect(eventsOf(r.events, 'MirrorSet')).toHaveLength(1);
    expect(dmgOf(r)).toEqual([['p1', 20]]);
    const shinju = act(r.state, 'p1');
    // 張ったのは p1 のターン。いまは相手（p2）のターンで、このターンが終わるまで
    expect(r.state.cards[shinju].mirrorUntil).toBe(r.state.turnNumber);
    // おてさげ 4-6：60 → 30 を返す
    const opp = act(r.state, 'p2');
    r = end(r.state, 4);
    expect(eventsOf(r.events, 'MirrorReflected')).toEqual([{ type: 'MirrorReflected', uid: shinju, targetUid: opp, amount: 30 }]);
    expect(dmgOf(r)).toEqual([['p1', 60], ['p2', 30]]);
    expect(r.state.cards[opp].hp).toBe(30);
    // 相手のターンが終わったので消えた
    expect(eventsOf(r.events, 'MirrorEnded')).toEqual([{ type: 'MirrorEnded', uid: shinju }]);
    expect(r.state.cards[shinju].mirrorUntil).toBeNull();
  });
  it('おてさげ 1-3 の40は 20 を返す。返したダメージで倒した時は、倒した数に入る', () => {
    let r = end(base(), 1);
    r = { ...r, state: patchCard(r.state, act(r.state, 'p2'), { hp: 20 }) };
    r = end(r.state, 1);
    expect(dmgOf(r)).toEqual([['p1', 40], ['p2', 20]]);
    expect(r.state.players.p1.koCount).toBe(1);
  });
  it('そのダメージでしんじゅが倒れた時は返さない。持続ダメージ・ばくだんは返さない', () => {
    let r = end(base(), 1);
    r = { ...r, state: patchCard(r.state, act(r.state, 'p1'), { hp: 40 }) };
    r = end(r.state, 1);
    expect(eventsOf(r.events, 'MirrorReflected')).toEqual([]);
    // 持続ダメージ（どくさげ）は返さない：今すぐの10だけが 5 になって返る
    let s = game([['shinju', 5]], [['dokusage', 15]], { active: 'shinju' }, { active: 'dokusage' });
    s = end(s, 1).state;
    const r2 = end(s, 1);
    expect(eventsOf(r2.events, 'MirrorReflected').map((e) => e.amount)).toEqual([5]);
  });
  it('返したダメージは、相手の鏡でも返されない。しんじゅがベンチに戻ると鏡は消える', () => {
    let r = end(base(), 1);
    // 相手にも鏡があることにする（しんじゅどうし）
    let s = patchCard(r.state, act(r.state, 'p2'), { mirrorUntil: r.state.turnNumber + 5 });
    r = end(s, 4);
    expect(eventsOf(r.events, 'MirrorReflected')).toHaveLength(1);
    // 交代でベンチへ：鏡が消える
    s = base();
    const sh = act(s, 'p1');
    s = patchCard(s, sh, { mirrorUntil: s.turnNumber + 1 });
    const sw = ok(s, { type: 'SWAP', player: 'p1', benchUid: s.players.p1.bench[0] });
    expect(eventsOf(sw.events, 'MirrorEnded')).toEqual([{ type: 'MirrorEnded', uid: sh }]);
    expect(sw.state.cards[sh].mirrorUntil).toBeNull();
  });
});

describe('M55 しゃーく：手札の枚数', () => {
  it('1-3：相手に（手札×10）。4-6：回復（捨てる前の手札×10）・手札1枚すてる', () => {
    let s = game([['shark', 1], ['oteage', 14]], [['mutsuashi', 15]], { active: 'shark', hand: ['oteage', 'oteage', 'oteage'] }, { active: 'mutsuashi' });
    expect(dmgOf(end(s, 1))).toEqual([['p2', 30]]);
    s = patchCard(s, act(s, 'p1'), { hp: 100 });
    let r = end(s, 4);
    expect(eventsOf(r.events, 'Healed')[0].amount).toBe(30);
    expect(r.state.phase).toBe('choose');
    r = ok(r.state, { type: 'CHOOSE', player: 'p1', uids: [r.state.pendingChoice!.options[0]] });
    expect(r.state.players.p1.hand).toHaveLength(2);
    // 手札が0：相手に0（何も起きない）・回復0・山札の一番上を捨てる（もやすと同じ）
    const empty = game([['shark', 1], ['oteage', 14]], [['mutsuashi', 15]], { active: 'shark' }, { active: 'mutsuashi' });
    expect(eventsOf(end(empty, 2).events, 'Damaged')).toEqual([]);
    const r0 = end(patchCard(empty, act(empty, 'p1'), { hp: 100 }), 5);
    expect(eventsOf(r0.events, 'Healed')).toEqual([]);
    expect(eventsOf(r0.events, 'Discarded')[0].fromDeck).toBe(true);
  });
});

describe('M56 そうなん・M57 海月・M60 はなび', () => {
  it('数値どおり', () => {
    let s = game([['sounan', 15]], [['mutsuashi', 15]], { active: 'sounan' }, { active: 'mutsuashi' });
    s = patchCard(s, act(s, 'p1'), { hp: 50 });
    let r = end(s, 1);
    expect(dmgOf(r)).toEqual([['p2', 10]]);
    expect(eventsOf(r.events, 'Healed')[0].amount).toBe(15);
    r = end(s, 3);
    expect(dmgOf(r)).toEqual([['p2', 15]]);
    expect(eventsOf(r.events, 'Healed')[0].amount).toBe(20);
    s = game([['kurage', 15]], [['mutsuashi', 15]], { active: 'kurage' }, { active: 'mutsuashi' });
    s = patchCard(s, act(s, 'p1'), { hp: 10 });
    expect(eventsOf(end(s, 4).events, 'Healed')[0].amount).toBe(20);
    r = end(s, 5);
    expect(dmgOf(r)).toEqual([['p2', 20]]);
    expect(eventsOf(r.events, 'Healed')[0].amount).toBe(30);
    s = game([['hanabi', 1], ['oteage', 14]], [['mutsuashi', 15]], { active: 'hanabi' }, { active: 'mutsuashi' });
    expect(dmgOf(end(s, 4))).toEqual([['p2', 60]]);
    expect(dmgOf(end(s, 5))).toEqual([['p2', 90], ['p1', 40]]);
  });
});

describe('M58 リサイクル', () => {
  it('捨て場にアイテムが無い時は使えない。2枚以上なら選んで、山札の一番上に置く', () => {
    let s = game([['oteage', 5], ['recycle', 2], ['kusuri', 4], ['himitsu_yaiba', 4]], [['mutsuashi', 15]], { active: 'oteage', hand: ['recycle', 'kusuri', 'himitsu_yaiba'] }, { active: 'mutsuashi' });
    const [rc] = hand(s, 'p1', 'recycle');
    expect(validateAction(s, { type: 'USE_ITEM', player: 'p1', uid: rc })).toBe('noItemInDiscard');
    // 捨て場におてあげだけ：使えない
    s.players.p1.discard.push(s.players.p1.deck.find((u) => s.cards[u].no === cardById('oteage')!.no)!);
    expect(validateAction(s, { type: 'USE_ITEM', player: 'p1', uid: rc })).toBe('noItemInDiscard');
    s = ok(s, { type: 'USE_ITEM', player: 'p1', uid: hand(s, 'p1', 'himitsu_yaiba')[0], targetUid: act(s, 'p1') }).state;
    // 1枚なら自動
    let r = ok(s, { type: 'USE_ITEM', player: 'p1', uid: rc });
    const yaiba = eventsOf(r.events, 'Recycled')[0].uid;
    expect(r.state.cards[yaiba].no).toBe(cardById('himitsu_yaiba')!.no);
    expect(r.state.players.p1.deck[0]).toBe(yaiba);
    expect(r.state.players.p1.discard).toContain(rc);
    // 2枚以上なら選ぶ（使ったリサイクル自身は選べない）
    s.players.p1.discard.push(...s.players.p1.deck.filter((u) => s.cards[u].no === cardById('kusuri')!.no).slice(0, 1));
    r = ok(s, { type: 'USE_ITEM', player: 'p1', uid: rc });
    expect(r.state.pendingChoice).toMatchObject({ kind: 'recycle', player: 'p1' });
    expect(r.state.pendingChoice!.options).not.toContain(rc);
    const pickUid = r.state.pendingChoice!.options.find((u) => r.state.cards[u].no === cardById('kusuri')!.no)!;
    r = ok(r.state, { type: 'CHOOSE', player: 'p1', uids: [pickUid] });
    expect(r.state.players.p1.deck[0]).toBe(pickUid);
  });
});

describe('M61 たぬき：相手のバトル場のおてあげの、同じ目の技を使う', () => {
  it('「相手に」は相手へ、「自分に」「回復」「交代」はたぬきに起きる', () => {
    // 相手：ばけあげ（1-2：相手に300・自分に50）→ たぬきが使うと、相手に300・たぬきに50
    let s = game([['tanuki', 5], ['oteage', 10]], [['bakeage', 5], ['oteage', 10]], { active: 'tanuki', bench: ['oteage'] }, { active: 'bakeage', bench: ['oteage'] });
    let r = end(s, 1);
    expect(eventsOf(r.events, 'MoveCopied')).toEqual([{ type: 'MoveCopied', uid: act(s, 'p1'), fromUid: act(s, 'p2'), moveIndex: 0 }]);
    expect(dmgOf(r)).toEqual([['p2', 300], ['p1', 50]]);
    // 相手：ぶんぶんぶん（2-6：相手に40・ベンチと交代）→ たぬきがベンチと交代する
    s = game([['tanuki', 5], ['oteage', 10]], [['bunbunbun', 5], ['mutsuashi', 10]], { active: 'tanuki', bench: ['oteage'] }, { active: 'bunbunbun', bench: ['mutsuashi'] });
    s = patchCard(s, act(s, 'p2'), { hp: 100, maxHp: 100 });
    r = end(s, 3);
    expect(dmgOf(r)).toEqual([['p2', 40]]);
    expect(r.state.players.p1.bench).toEqual([act(s, 'p1')]);
    // 相手：みつめ 1：回復30 → たぬきが回復
    s = game([['tanuki', 5]], [['mitsume', 15]], { active: 'tanuki' }, { active: 'mitsume' });
    s = patchCard(s, act(s, 'p1'), { hp: 20 });
    r = end(s, 1);
    expect(eventsOf(r.events, 'Healed')).toEqual([expect.objectContaining({ uid: act(s, 'p1'), amount: 30 })]);
  });
  it('相手のバトル場もたぬきの時は何も起きない【仮】', () => {
    const s = game([['tanuki', 15]], [['tanuki', 15]], { active: 'tanuki' }, { active: 'tanuki' });
    const r = end(s, 4);
    expect(eventsOf(r.events, 'MoveCopied')).toEqual([{ type: 'MoveCopied', uid: act(s, 'p1'), fromUid: act(s, 'p2'), moveIndex: null }]);
    expect(eventsOf(r.events, 'Damaged')).toEqual([]);
  });
  it('たぬきが しんじゅ の 1-4 を使うと、たぬきが鏡を張る', () => {
    const s = game([['tanuki', 15]], [['shinju', 15]], { active: 'tanuki' }, { active: 'shinju' });
    const r = end(s, 2);
    expect(eventsOf(r.events, 'MirrorSet')[0].uid).toBe(act(s, 'p1'));
  });
});

describe('M62 さむらい：攻撃力+30（次に交代するまで。重ねがけできる）', () => {
  it('使うたびに +30 ずつ重なり、今すぐのダメージが1以上の技に足す。ベンチに戻ると消える', () => {
    let s = game([['samurai', 5], ['oteage', 10]], [['mutsuashi', 15]], { active: 'samurai', bench: ['oteage'] }, { active: 'mutsuashi' });
    const me = act(s, 'p1');
    let r = end(s, 1);
    expect(eventsOf(r.events, 'PowerChanged')).toEqual([{ type: 'PowerChanged', uid: me, power: 30 }]);
    s = end(r.state, 1).state;
    r = end(s, 2);
    expect(r.state.cards[me].power).toBe(60);
    s = end(r.state, 1).state;
    expect(dmgOf(end(s, 3))).toEqual([['p2', 90]]);
    // ベンチに戻ると消える
    const sw = ok(s, { type: 'SWAP', player: 'p1', benchUid: s.players.p1.bench[0] });
    expect(sw.state.cards[me].power).toBe(0);
    expect(eventsOf(sw.events, 'PowerChanged')).toEqual([{ type: 'PowerChanged', uid: me, power: 0 }]);
  });
});

describe('M63 シノビ：手札のおてあげ1体を、裏向きでベンチに出す', () => {
  it('ベンチに出せるのは1ターンに1体の数に入る。出せない時（満員・もう出した・手札におてあげが無い）は使えない', () => {
    let s = game([['oteage', 10], ['shinobi', 5]], [['mutsuashi', 15]], { active: 'oteage', hand: ['shinobi', 'shinobi', 'oteage', 'oteage'] }, { active: 'mutsuashi' });
    const [n1, n2] = hand(s, 'p1', 'shinobi');
    let r = ok(s, { type: 'USE_ITEM', player: 'p1', uid: n1 });
    expect(r.state.pendingChoice).toMatchObject({ kind: 'hiddenBench', player: 'p1' });
    const pick = r.state.pendingChoice!.options[0];
    r = ok(r.state, { type: 'CHOOSE', player: 'p1', uids: [pick] });
    expect(eventsOf(r.events, 'BenchPlaced')).toEqual([{ type: 'BenchPlaced', player: 'p1', uid: pick, faceDown: true }]);
    s = r.state;
    expect(s.cards[pick].faceDown).toBe(s.players.p1.turnCount);
    expect(s.players.p1.benchPlacedThisTurn).toBe(1);
    expect(validateAction(s, { type: 'USE_ITEM', player: 'p1', uid: n2 })).toBe('benchLimit');
    expect(validateAction(s, { type: 'PLACE_BENCH', player: 'p1', uid: hand(s, 'p1', 'oteage')[0] })).toBe('benchLimit');
    // 出したばかりは交代で出せない
    expect(validateAction(s, { type: 'SWAP', player: 'p1', benchUid: pick })).toBe('justPlaced');
    // 手札におてあげが無い
    const noOtege = game([['oteage', 10], ['shinobi', 5]], [['mutsuashi', 15]], { active: 'oteage', hand: ['shinobi'] }, { active: 'mutsuashi' });
    expect(validateAction(noOtege, { type: 'USE_ITEM', player: 'p1', uid: hand(noOtege, 'p1', 'shinobi')[0] })).toBe('noOtegeInHand');
    // 満員
    const full = game([['oteage', 10], ['shinobi', 5]], [['mutsuashi', 15]], { active: 'oteage', bench: ['oteage', 'oteage'], hand: ['shinobi', 'oteage'] }, { active: 'mutsuashi' });
    expect(validateAction(full, { type: 'USE_ITEM', player: 'p1', uid: hand(full, 'p1', 'shinobi')[0] })).toBe('benchFull');
  });
  it('表になる時：①バトル場に出た時 ②ダメージを受けた時 ③出したターンを1ターン目として、持ち主の3ターン目が来た時', () => {
    const base = () => {
      const s = game([['oteage', 10], ['shinobi', 5]], [['gyuniku', 15]], { active: 'oteage', bench: ['oteage'], hand: ['shinobi', 'oteage'] }, { active: 'gyuniku' });
      const r = ok(s, { type: 'USE_ITEM', player: 'p1', uid: hand(s, 'p1', 'shinobi')[0] });
      return r.state;
    };
    // ③ 3ターン目
    let s = base();
    const hid = s.players.p1.bench[1];
    expect(s.cards[hid].faceDown).not.toBeNull();
    s = end(s, 1).state; // p1 1ターン目おわり
    let r = ok(forceDice(s, 1), { type: 'END_TURN', player: 'p2' }); // ぎゅうにく：ベンチ2体 → 選ぶ
    r = ok(r.state, { type: 'CHOOSE', player: 'p2', uids: [s.players.p1.bench[0]] });
    expect(r.state.cards[hid].faceDown).not.toBeNull(); // 2ターン目：まだ裏
    s = end(r.state, 1).state;
    r = ok(forceDice(s, 1), { type: 'END_TURN', player: 'p2' });
    r = ok(r.state, { type: 'CHOOSE', player: 'p2', uids: [s.players.p1.bench[0]] });
    expect(eventsOf(r.events, 'Revealed')).toEqual([{ type: 'Revealed', uid: hid, reason: 'time' }]);
    expect(r.state.cards[hid].faceDown).toBeNull();
    // ② ダメージを受けた時（表にしてからダメージ）
    s = base();
    s = end(s, 1).state;
    r = ok(forceDice(s, 1), { type: 'END_TURN', player: 'p2' });
    r = ok(r.state, { type: 'CHOOSE', player: 'p2', uids: [hid] });
    const order = r.events.filter((e) => e.type === 'Revealed' || e.type === 'Damaged').map((e) => e.type);
    expect(order).toEqual(['Revealed', 'Damaged']);
    expect(eventsOf(r.events, 'Revealed')[0].reason).toBe('damage');
    // ① バトル場に出た時（次の自分のターンに交代）
    s = base();
    s = end(s, 1).state;
    r = ok(forceDice(s, 1), { type: 'END_TURN', player: 'p2' });
    r = ok(r.state, { type: 'CHOOSE', player: 'p2', uids: [s.players.p1.bench[0]] });
    r = ok(r.state, { type: 'SWAP', player: 'p1', benchUid: hid });
    expect(eventsOf(r.events, 'Revealed')).toEqual([{ type: 'Revealed', uid: hid, reason: 'battle' }]);
  });
});

describe('M63b 裏向きのおてあげの名前は、ログでも相手と観戦には見せない', () => {
  it('出した時・アイテムを使った時は「うらむきの おてあげ」。表になった時に名前が出る', async () => {
    const { logLine } = await import('../src/scenes/Battle/battleText');
    let s = game([['oteage', 10], ['shinobi', 3], ['kimyou_drink', 2]], [['gyuniku', 15]], { active: 'oteage', hand: ['shinobi', 'oteage', 'kimyou_drink'] }, { active: 'gyuniku' });
    const names = { p1: 'A', p2: 'B' };
    let r = ok(s, { type: 'USE_ITEM', player: 'p1', uid: hand(s, 'p1', 'shinobi')[0] });
    const placed = eventsOf(r.events, 'BenchPlaced')[0];
    expect(logLine(placed, s, names, 'p2')).not.toContain('おてあげ を');
    expect(logLine(placed, s, names, 'none')).toBe(logLine(placed, s, names, 'p2'));
    expect(logLine(placed, s, names, 'p1')).toContain('おてあげ');
    s = r.state;
    const hid = placed.uid;
    r = ok(s, { type: 'USE_ITEM', player: 'p1', uid: hand(s, 'p1', 'kimyou_drink')[0], targetUid: hid });
    const used = eventsOf(r.events, 'ItemUsed')[0];
    const line = logLine(used, s, names, 'p2')!;
    expect(line).toContain('うらむき');
    // 表になった時は名前を出す
    const rev = { type: 'Revealed', uid: hid, reason: 'time' } as const;
    expect(logLine(rev, r.state, names, 'p2')).toContain('おてあげ');
    expect(logLine(rev, r.state, names, 'p2')).not.toContain('うらむきの おてあげは うらむき');
  });
});
