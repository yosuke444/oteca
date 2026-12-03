import type { RuleSet } from './types';

/** 既定のルールセット（SPEC §4-8）。ルールの数値はここにだけ書く */
export const DEFAULT_RULES: RuleSet = {
  deckSize: 15,
  initialHand: 5,
  drawEveryNTurns: 3,
  koToWin: 3,
  benchMax: 2,
  benchPlacePerTurn: 1,
  superMaxPerDeck: 1,
  attackBonus: 0,
  mulliganIfNoOtege: true,
  swapCooldownTurns: 1,
  firstPlayerFirstTurnNoAttack: true,
  swapsPerTurn: 1,
  turnSeconds: 30,
  countdownMarks: [15, 10, 5, 4, 3, 2, 1],
};

/**
 * 計算で出るダメージ・回復（割合のダメージ・鏡で返すダメージ）の端数（ミニアップデート①）：
 * いちばん近いこの数の倍数にする。ちょうど真ん中なら大きい方
 */
export const ROUND_TO = 5;

/** 大ダメージ演出に切り替えるダメージ量（SPEC §14-3 の big） */
export const BIG_DAMAGE = 60;

/** サイコロの面の数 */
export const DICE_FACES = 6;
