import type { CardDef, GameState, Side } from '../engine/types';
import type { BattleMode } from './setup';

/**
 * 新しい仕組みの解説（ミニアップデート②）。対戦中に、その仕組みを持つカードが場に出た時に、自分の画面にだけ出す。
 * 1つの仕組みは1回見たらもう出さない（セーブの tipsSeen。ビットの並びはこの TIP_IDS の順。並びを変えない・足す時は後ろに）。
 * どのカードが当てはまるかは、カード名ではなく効果のデータから決める。
 * 画面にだけ使う（エンジン・通信・対戦の結果には関係しない）。
 */
export const TIP_IDS = ['mirror', 'bench', 'slip', 'hand', 'power', 'hidden'] as const;
export type TipId = (typeof TIP_IDS)[number];

export const tipBit = (id: TipId): number => 1 << TIP_IDS.indexOf(id);
export const tipSeen = (seen: number, id: TipId): boolean => (seen & tipBit(id)) !== 0;

/** そのカードの技が持つ仕組み（鏡・ベンチ攻撃・スリップダメージ・手札枚数・攻撃力上昇） */
export function tipsOfCard(def: CardDef | undefined): TipId[] {
  if (!def || def.kind !== 'otege') return [];
  const effects = def.moves.flatMap((m) => m.effects);
  const out: TipId[] = [];
  if (effects.some((e) => e.type === 'mirror')) out.push('mirror');
  if (effects.some((e) => e.type === 'benchDamage')) out.push('bench');
  // スリップダメージ：相手への持続ダメージ（「+」のダメージ）
  if (effects.some((e) => e.type === 'damage' && (e.then ?? []).some((x) => x > 0))) out.push('slip');
  if (effects.some((e) => (e.type === 'damage' || e.type === 'heal') && e.perHandCard !== undefined)) out.push('hand');
  if (effects.some((e) => e.type === 'powerUp')) out.push('power');
  return out;
}

/** 解説を出す対戦か：観戦とチュートリアルでは出さない【仮】 */
export function tipsEnabled(mode: BattleMode, tutorial: boolean): boolean {
  return mode !== 'spectate' && !tutorial;
}

/**
 * 今の場（両者のバトル場・ベンチ）で、まだ見ていない仕組み（TIP_IDS の順。同時にいくつもなら、この順に1つずつ出す【仮】）と、
 * それぞれのきっかけになったカード。裏向きのおてあげは、表になるまで そのカードの仕組みを出さない（「裏向き出し」だけ出す）
 */
export function pendingTips(view: GameState, seen: number): { id: TipId; uid: string }[] {
  const found = new Map<TipId, string>();
  for (const side of ['p1', 'p2'] as Side[]) {
    const ps = view.players[side];
    for (const uid of [ps.active, ...ps.bench]) {
      if (!uid) continue;
      const c = view.cards[uid];
      if (!c) continue;
      if (c.faceDown !== null) {
        if (!found.has('hidden')) found.set('hidden', uid);
        continue;
      }
      for (const id of tipsOfCard(view.cardDefs[c.no])) if (!found.has(id)) found.set(id, uid);
    }
  }
  return TIP_IDS.filter((id) => found.has(id) && !tipSeen(seen, id)).map((id) => ({ id, uid: found.get(id)! }));
}
