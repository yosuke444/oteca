import { describe, expect, it } from 'vitest';
import { TurnClock, crossedMark, timeoutAction, timerSlots, turnTimerEnabled } from '../src/battle/turnTimer';
import { CARD_DB, CARD_LIST } from '../src/data/cards';
import { applyAction, createGame, getLegalActions, hashState } from '../src/engine';
import { DEFAULT_RULES } from '../src/engine/rules';
import type { GameEvent, GameState } from '../src/engine/types';

/** 操作の制限時間（企画者の指示。フレンド対戦・レート対戦だけ） */

const no = (id: string) => CARD_LIST.find((c) => c.id === id)!.no;
const deck = Array(10).fill(no('oteage'));
function game(p1: { active: string; bench?: string[]; hand?: string[] }, p2: { active: string; bench?: string[] }, dice: number[] = [6, 6, 6, 6]): GameState {
  return createGame({
    seed: 'timer',
    decks: { p1: [], p2: [] },
    cardDb: CARD_DB,
    forcedDice: dice,
    rules: { p1: { firstPlayerFirstTurnNoAttack: false }, p2: { firstPlayerFirstTurnNoAttack: false } },
    sandbox: {
      p1: { active: no(p1.active), bench: (p1.bench ?? []).map(no), hand: (p1.hand ?? []).map(no), deck },
      p2: { active: no(p2.active), bench: (p2.bench ?? []).map(no), hand: [], deck },
    },
  }).state;
}
const apply = (s: GameState, a: Parameters<typeof applyAction>[1]) => {
  const r = applyAction(s, a);
  expect(r.rejected).toBeFalsy();
  return r;
};
const ended = (events: GameEvent[]) => events.find((e) => e.type === 'TurnEnded') as Extract<GameEvent, { type: 'TurnEnded' }> | undefined;

describe('TT01 制限時間の決まり（RuleSet）', () => {
  it('時間は30秒、数字は 15・10・5〜1（RuleSet に書く）', () => {
    expect(DEFAULT_RULES.turnSeconds).toBe(30);
    expect(DEFAULT_RULES.countdownMarks).toEqual([15, 10, 5, 4, 3, 2, 1]);
  });
  it('⑧ フレンド対戦・レート対戦だけ（CPU対戦・ストーリー・チュートリアル・ローカル・観戦には無い）', () => {
    expect(turnTimerEnabled({ mode: 'online' })).toBe(true);
    for (const mode of ['cpu', 'local', 'spectate', 'tutorial', 'story'] as const) expect(turnTimerEnabled({ mode: mode as never }), mode).toBe(false);
  });
  it('⑥ 15・10・5・4・3・2・1 の時に数字を出す（0.1秒ずつ減らして、ちょうど1回ずつ）', () => {
    const got: number[] = [];
    for (let ms = 30000; ms > 0; ms -= 100) {
      const m = crossedMark(ms, ms - 100, DEFAULT_RULES.countdownMarks);
      if (m !== null) got.push(m);
    }
    expect(got).toEqual([15, 10, 5, 4, 3, 2, 1]);
  });
});

describe('TT02 時間切れの操作（操作する人の端末だけが出す）', () => {
  it('① 30秒たつと ターンおわり を出す。② 交代していなければ いつもどおりサイコロを振って攻撃する', () => {
    const s = game({ active: 'oteage' }, { active: 'oteage' });
    expect(timerSlots(s)).toEqual([{ side: 'p1', key: `turn-${s.turnNumber}` }]);
    const clock = new TurnClock('p1', DEFAULT_RULES.turnSeconds * 1000);
    let act = null;
    for (let t = 0; t < 31; t++) {
      const r = clock.step(s, true, 1000, t * 1000, 'seed', 0);
      if (r.action) act = { t, a: r.action };
    }
    expect(act).toEqual({ t: 29, a: { type: 'END_TURN', player: 'p1' } });
    const r = apply(s, act!.a);
    expect(ended(r.events)?.attacked).toBe(true);
    expect(r.events.some((e) => e.type === 'DiceRolled' && e.purpose === 'attack')).toBe(true);
  });
  it('③ 交代したターンは、攻撃しないで終わる', () => {
    let s = game({ active: 'oteage', bench: ['hasami'] }, { active: 'oteage' });
    const swap = getLegalActions(s, 'p1').find((a) => a.type === 'SWAP')!;
    s = apply(s, swap).state;
    const a = timeoutAction(s, 'p1', 'seed', 1)!;
    expect(a).toEqual({ type: 'END_TURN', player: 'p1' });
    const r = apply(s, a);
    expect(ended(r.events)?.attacked).toBe(false);
    expect(r.events.some((e) => e.type === 'DiceRolled' && e.purpose === 'attack')).toBe(false);
  });
  it('④ 選ぶ途中なら、対戦の種付き乱数で選ぶ（同じ場面なら同じ選び方＝2つの画面で同じ結果）', () => {
    // 相手のバトル場を倒して、相手がベンチ2体から くりだしを選ぶ
    const s0 = game({ active: 'oteage' }, { active: 'oteage', bench: ['hasami', 'yotsuashi'] });
    const ko = { ...s0, cards: { ...s0.cards, [s0.players.p2.active!]: { ...s0.cards[s0.players.p2.active!], hp: 1 } } };
    const s = apply(ko, { type: 'END_TURN', player: 'p1' }).state;
    expect(s.phase).toBe('promote');
    expect(timerSlots(s).map((x) => x.side)).toEqual(['p2']);
    const a1 = timeoutAction(s, 'p2', 'seed-x', 7)!;
    const a2 = timeoutAction(structuredClone(s), 'p2', 'seed-x', 7)!;
    expect(a1.type).toBe('PROMOTE');
    expect(a2).toEqual(a1);
    expect(getLegalActions(s, 'p2')).toContainEqual(a1);
    expect(hashState(apply(s, a1).state)).toBe(hashState(apply(structuredClone(s), a2).state));
    // 相手（p1）の端末は、相手の番なので何も出さない
    expect(new TurnClock('p1', 30000).step(s, true, 40000, 0, 'seed-x', 7).action).toBeNull();
  });
  it('⑤ 演出の間（操作できない間）は時間が止まる。操作できるようになったら続きから', () => {
    const s = game({ active: 'oteage' }, { active: 'oteage' });
    const clock = new TurnClock('p1', 30000);
    expect(clock.step(s, true, 10000, 0, 'x', 0).mine?.left).toBe(20000);
    // 演出の間は60秒たっても減らない・時間切れにならない
    const busy = clock.step(s, false, 60000, 10000, 'x', 0);
    expect(busy.mine?.left).toBe(20000);
    expect(busy.action).toBeNull();
    expect(clock.step(s, true, 19000, 70000, 'x', 0).mine?.left).toBe(1000);
    expect(clock.step(s, true, 1000, 71000, 'x', 0).action).toEqual({ type: 'END_TURN', player: 'p1' });
    // 同じ場面では1回しか出さない（二重にしない）
    expect(clock.step(s, true, 1000, 72000, 'x', 0).action).toBeNull();
  });
  it('残り時間は相手に知らせる（数え始め・止めた・続けた時）', () => {
    const s = game({ active: 'oteage' }, { active: 'oteage' });
    const clock = new TurnClock('p1', 30000, 2000);
    expect(clock.step(s, true, 100, 0, 'x', 0).send).toEqual({ key: `turn-${s.turnNumber}`, left: 29900, running: true });
    expect(clock.step(s, true, 100, 100, 'x', 0).send).toBeNull();
    expect(clock.step(s, false, 100, 200, 'x', 0).send).toMatchObject({ running: false });
    expect(clock.step(s, true, 100, 300, 'x', 0).send).toMatchObject({ running: true });
  });
});

