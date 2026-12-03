import { seededRand } from '../cpu/random';
import { getLegalActions } from '../engine';
import type { Action, GameState, Side } from '../engine/types';
import type { BattleSetup } from './setup';

/**
 * 操作の制限時間（企画者の指示。フレンド対戦・レート対戦だけ）。ふつうの処理だけ（画面・通信は使わない）。
 * - 数えるのは、操作する人の端末だけ。その人が操作できる間（演出が終わって待っている間）だけ減らす
 * - 時間切れの操作も、その人の端末が「ふつうの操作」として出して送る（ロックステップの決まりのまま。相手の端末は届いた操作を通すだけ）
 *   ＝ 時間切れを出すのは いつも1台だけなので、ずれや二重の処理が起きない
 * - 時間（RuleSet の turnSeconds）と数字を出す時刻（countdownMarks）は RuleSet から
 */

/** 制限時間を使う対戦か（フレンド対戦・レート対戦。CPU対戦・ストーリー・チュートリアル・観戦・ローカルは使わない） */
export function turnTimerEnabled(setup: Pick<BattleSetup, 'mode'>): boolean {
  return setup.mode === 'online';
}

/**
 * 今 操作する人と、その時間の名前（同じ名前の間は残り時間を引き継ぐ）。
 * - 自分のターン（main）と、そのターンの中で自分が選ぶ時（choose）は、1つのターンの時間として続けて数える
 * - 相手のターンの中で選ぶ・くりだす時は、別の時間
 */
export function timerSlots(s: GameState): { side: Side; key: string }[] {
  if (s.phase === 'main') return [{ side: s.currentPlayer, key: `turn-${s.turnNumber}` }];
  if (s.phase === 'choose' && s.pendingChoice) {
    const side = s.pendingChoice.player;
    return [{ side, key: side === s.currentPlayer ? `turn-${s.turnNumber}` : `choose-${side}-${s.turnNumber}` }];
  }
  if (s.phase === 'promote') return s.pendingPromote.map((side) => ({ side, key: `promote-${side}-${s.turnNumber}` }));
  return [];
}

/**
 * 時間切れの操作（その人の端末が出す）。
 * - ターンの途中：ターンおわり（このターンに交代していなければ、いつもどおりサイコロを振って攻撃する。交代していれば攻撃しないで終わる）
 * - 選ぶ途中・くりだし：選べるものの中から、対戦の種付き乱数で選ぶ
 * @param seed 対戦の乱数の種（BattleSetup の seed）。actions：これまでに通った操作の数（同じ場面で同じ選び方になるように）
 */
export function timeoutAction(s: GameState, side: Side, seed: string, actions: number): Action | null {
  const legal = getLegalActions(s, side);
  const rand = seededRand(hashSeed(`timeout-${seed}-${actions}-${side}`));
  const pick = <T>(xs: T[]): T | null => (xs.length ? xs[Math.floor(rand() * xs.length)] : null);
  if (s.phase === 'main' && s.currentPlayer === side) return legal.find((a) => a.type === 'END_TURN') ?? null;
  if (s.phase === 'choose') return pick(legal.filter((a) => a.type === 'CHOOSE'));
  if (s.phase === 'promote') return pick(legal.filter((a) => a.type === 'PROMOTE'));
  return null;
}

/** 文字の種 → 数の種（FNV-1a） */
function hashSeed(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193) >>> 0;
  return h;
}

/**
 * 残り時間が減った時に、画面のまん中に出す数字（出す時刻を越えた時だけ。無ければ null）
 * @param beforeMs 前に見た残り時間。afterMs 今の残り時間
 */
export function crossedMark(beforeMs: number, afterMs: number, marks: readonly number[]): number | null {
  let hit: number | null = null;
  for (const m of marks) if (beforeMs > m * 1000 && afterMs <= m * 1000) hit = hit === null ? m : Math.min(hit, m);
  return hit;
}

/** 1回分の数え（TurnClock.step）の結果 */
export type ClockStep = {
  /** 時間切れの操作（この端末が出す） */
  action: Action | null;
  /** 相手に残り時間を知らせる（変わった時・数秒ごと） */
  send: { key: string; left: number; running: boolean } | null;
  /** 画面の数字に使う、今の残り時間（自分の番。相手の番は相手から届いた値で） */
  mine: { key: string; left: number } | null;
};

/**
 * 自分の操作の時間を数える係（画面の useTurnTimer が使う。ふつうの処理なのでテストできる）。
 * idle（演出が終わって操作できる）の間だけ減らす。0 になったら時間切れの操作を1回だけ返す
 */
export class TurnClock {
  private readonly left = new Map<string, number>();
  private readonly fired = new Set<string>();
  private sent = { key: '', running: false, at: -Infinity };
  constructor(
    private readonly me: Side,
    private readonly totalMs: number,
    private readonly resendMs = 2000,
  ) {}

  step(s: GameState, idle: boolean, dt: number, now: number, seed: string, actions: number): ClockStep {
    const mine = timerSlots(s).find((x) => x.side === this.me);
    if (!mine) return { action: null, send: null, mine: null };
    const cur = this.left.get(mine.key) ?? this.totalMs;
    const next = idle ? cur - dt : cur;
    this.left.set(mine.key, next);
    let send: ClockStep['send'] = null;
    if (mine.key !== this.sent.key || idle !== this.sent.running || now - this.sent.at > this.resendMs) {
      send = { key: mine.key, left: next, running: idle };
      this.sent = { key: mine.key, running: idle, at: now };
    }
    let action: Action | null = null;
    const tag = `${mine.key}#${actions}`;
    if (idle && next <= 0 && !this.fired.has(tag)) {
      this.fired.add(tag);
      action = timeoutAction(s, this.me, seed, actions);
    }
    return { action, send, mine: { key: mine.key, left: next } };
  }
}
