import { getLegalActions } from '../engine';
import type { Action, GameState, Side } from '../engine/types';
import { chooseAction } from './choose';
import { forceDieWorth } from './estimate';

/**
 * かんたんCPU（SPEC §7 S99）
 * 1. ベンチが空いていれば出す
 * 2. HPが半分以下で、回復アイテムがあれば使う
 * 3. それ以外はそのまま攻撃（ターン終わり）
 * 交代・やいば・ドリンク・おてあげに使わないアイテムは使わない。後でストーリーモードの敵AIの土台にする。
 * 技の効果で「カードを選ぶ」時は、カードの価値で選ぶ（choose.ts。v2.0）。
 */
export function decideCpuAction(state: GameState, side: Side): Action | null {
  const legal = getLegalActions(state, side);
  if (legal.length === 0) return null;
  const choose = chooseAction(state, side);
  if (choose) return choose;
  const hpOf = (uid: string) => state.cards[uid].hp;
  const maxHpOf = (uid: string) => {
    const d = state.cardDefs[state.cards[uid].no];
    return d.kind === 'otege' ? d.hp : 0;
  };
  const best = <A extends Action>(list: A[], score: (a: A) => number): A => list.reduce((a, b) => (score(b) > score(a) ? b : a));

  // 準備：HPが一番大きいおてあげをバトル場へ
  const setup = legal.filter((a): a is Extract<Action, { type: 'SETUP_ACTIVE' }> => a.type === 'SETUP_ACTIVE');
  if (setup.length > 0) return best(setup, (a) => maxHpOf(a.uid));

  // くりだし：今のHPが一番大きいおてあげ
  const promote = legal.filter((a): a is Extract<Action, { type: 'PROMOTE' }> => a.type === 'PROMOTE');
  if (promote.length > 0) return best(promote, (a) => hpOf(a.benchUid));

  // ミニアップデート①のアイテム（おてあげに使わないもの）：効果の種類で見分ける
  const selfItem = (type: string) =>
    legal.find((a): a is Extract<Action, { type: 'USE_ITEM' }> => {
      if (a.type !== 'USE_ITEM' || a.targetUid !== undefined) return false;
      const item = state.cardDefs[state.cards[a.uid].no];
      return item.kind === 'item' && item.effects.some((e) => e.type === type);
    });

  // 1. ベンチが空いていれば出す（HPが大きい順）。シノビがあれば裏向きで出す
  const bench = legal.filter((a): a is Extract<Action, { type: 'PLACE_BENCH' }> => a.type === 'PLACE_BENCH');
  const hidden = selfItem('hiddenBench');
  if (bench.length > 0 && hidden) return hidden;
  if (bench.length > 0) return best(bench, (a) => maxHpOf(a.uid));

  // 2. HPが半分以下で、回復アイテムがあれば使う（バトル場を先に）
  const ps = state.players[side];
  const heals = legal.filter((a): a is Extract<Action, { type: 'USE_ITEM' }> => {
    if (a.type !== 'USE_ITEM' || a.targetUid === undefined) return false;
    const item = state.cardDefs[state.cards[a.uid].no];
    const c = state.cards[a.targetUid];
    return item.kind === 'item' && item.effects.some((e) => e.type === 'heal') && c.hp * 2 <= c.maxHp;
  });
  if (heals.length > 0) {
    const onActive = heals.filter((a) => a.targetUid === ps.active);
    const pool = onActive.length > 0 ? onActive : heals;
    // 一番HPが減っているおてあげに、一番よく回復するアイテム
    return best(pool, (a) => {
      const c = state.cards[a.targetUid as string];
      const item = state.cardDefs[state.cards[a.uid].no];
      const amount = item.kind === 'item' ? item.effects.reduce((s, e) => s + (e.type === 'heal' ? e.amount : 0), 0) : 0;
      return (c.maxHp - c.hp) * 1000 + Math.min(amount, c.maxHp - c.hp);
    });
  }

  // 2b. リサイクル：使えるなら使う。しょくけん：1の目がよい時だけ（ミニアップデート①）
  const recycle = selfItem('recycle');
  if (recycle) return recycle;
  const force = selfItem('forceDie');
  if (force && forceDieWorth(state, side)) return force;

  // 3. そのまま攻撃
  return legal.find((a) => a.type === 'END_TURN') ?? null;
}
