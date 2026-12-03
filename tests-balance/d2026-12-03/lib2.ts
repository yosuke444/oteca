import { mkdirSync, writeFileSync } from 'node:fs';
import { decide } from '../../src/cpu/brains';
import { seededRand } from '../../src/cpu/random';
import { CARD_DB, CARD_LIST } from '../../src/data/cards';
import { PACK_DATA } from '../../src/data/packs';
import { applyAction, createGame, getLegalActions } from '../../src/engine';
import type { Action, GameState, OtegeCardDef, Side } from '../../src/engine/types';
import { ITEMS, OTEGE, baseDecks, duelRate } from '../lib';

/**
 * バランスのデータ集め（2026-12-03。企画者の指示）。カードの数値は変えない。前回（v2.7。docs/balance/ の直下）の結果は消さない。
 * - 前回のシミュレーション（tests-balance/lib.ts）の基準のデッキ3つ・1対1（duel）を使い、入れる枚数を増やす：
 *   通常のおてあげ 1枚・3枚／アイテム 1枚・2枚／スーパー・限定 1枚（基準のデッキの「入れかえる1枚」の札を、その枚数だけ入れかえる）
 * - CPU は両方「つよい」。1つの条件につき 3デッキ × 668試合 ＝ 2004試合（先攻・後攻は半分ずつ）。入れかえない時（基準どうし）は 3デッキ × 2000試合
 * - 新しいカードの CPU の使い方（使える場面で使ったか・使ってはいけない場面で使ったか）も数える
 * 結果は docs/balance/2026-12-03/raw/*.json。まとめは scripts/balance-2026-12-03.mjs。
 * 動かし方：BALANCE=1 BALANCE_DATE=2026-12-03 npx vitest run tests-balance/d2026-12-03（npm run balance では動かない）
 */

export const ENABLED = process.env.BALANCE_DATE === '2026-12-03';
export const RAW_DIR = 'docs/balance/2026-12-03/raw';
export const PER_DECK = Number(process.env.BALANCE_PER_DECK ?? 668);
export const BASE_PER_DECK = Number(process.env.BALANCE_BASE_PER_DECK ?? 2000);
export const DUEL_GAMES = 2000;
export const PARTS = 13;

export function writeRaw(name: string, data: unknown): void {
  mkdirSync(RAW_DIR, { recursive: true });
  writeFileSync(`${RAW_DIR}/${name}.json`, JSON.stringify(data, null, 1));
}

const limited: string[] = PACK_DATA.limited;
/** 新しく入れたカード（main の cards.json に無い。No 49〜63） */
export const NEW_NOS = CARD_LIST.filter((c) => c.no >= 49 && c.no <= 63).map((c) => c.no);

/** 測る条件：[カード, 枚数]。null は入れかえない時 */
export function conditions(): [number | null, number][] {
  const out: [number | null, number][] = [];
  for (const c of [...OTEGE, ...ITEMS]) {
    if (c.kind === 'item') out.push([c.no, 1], [c.no, 2]);
    else if (c.rarity === 'super' || limited.includes(c.id)) out.push([c.no, 1]);
    else out.push([c.no, 1], [c.no, 3]);
  }
  return out;
}

/** 基準のデッキの swapOut を copies 枚、card に入れかえる */
export function swappedK(deck: { cards: number[]; swapOut: number }, card: number, copies: number): number[] {
  const out = [...deck.cards];
  for (let i = 0; i < copies; i++) out.splice(out.indexOf(deck.swapOut), 1, card);
  return out;
}

/** 目ごとの、相手へのダメージ（今すぐ＋あとから。基本のおてあげの技を比べるため） */
function faceDamage(def: OtegeCardDef, face: number): number {
  const m = def.moves.find((x) => x.faces.includes(face));
  if (!m) return 0;
  return m.effects.reduce((t, e) => t + (e.type === 'damage' ? e.amount + (e.then ?? []).reduce((a, b) => a + b, 0) : 0), 0);
}

export type Stat = {
  games: number;
  score: number;
  scoreSq: number;
  draws: number;
  steps: number;
  /** 調べたカードが試合の終わりに：手札・捨て札（使った）・山札・場 */
  inHand: number;
  used: number;
  inDeck: number;
  onField: number;
  /** 入れかえた側：アイテムを使った回数・交代した回数 */
  items: number;
  swaps: number;
  /** 調べたカードを場（バトル場・ベンチ）に出した試合 */
  placedGames: number;
  // ---- CPU の使い方（新しいカード）
  /** アイテム：使える（合法手にある）のに使わずに終えたターンの数と、使った回数 */
  itemSkipTurns: number;
  itemUse: number;
  /** しょくけん：攻撃の無いターン（先攻の1ターン目）に使った／1の目のダメージが6つの目の平均より小さい時に使った／大きい時に使えたのに使わずにターンを終えた・その場面の数 */
  fdNoAttack: number;
  fdWorse: number;
  fdBetterChances: number;
  fdBetterMissed: number;
  /** ベンチへのダメージの相手選び：選んだ回数・倒せる相手がいた回数・そのうち倒せる相手を選んだ回数 */
  btChoices: number;
  btKoAvail: number;
  btKoPicked: number;
  /** さむらい：攻撃力が上がった状態でターンを終えた回数・攻撃力が上がったまま自分で交代した回数 */
  powTurns: number;
  powSwapOut: number;
  /** しゃーく：手札を捨てる選びで、おてあげを捨てた回数・捨てる選びの回数 */
  sharkDiscard: number;
  sharkDiscardOtege: number;
};

const empty = (): Stat => ({
  games: 0, score: 0, scoreSq: 0, draws: 0, steps: 0, inHand: 0, used: 0, inDeck: 0, onField: 0, items: 0, swaps: 0, placedGames: 0,
  itemSkipTurns: 0, itemUse: 0, fdNoAttack: 0, fdWorse: 0, fdBetterChances: 0, fdBetterMissed: 0, btChoices: 0, btKoAvail: 0, btKoPicked: 0, powTurns: 0, powSwapOut: 0, sharkDiscard: 0, sharkDiscardOtege: 0,
});

/** selfPlay（src/cpu/selfPlay.ts）と同じ進め方に、数える所を足したもの */
function play(test: number[], base: number[], seed: string, first: Side, seedNo: number, card: number | null, st: Stat): void {
  let { state } = createGame({ seed, decks: { p1: test, p2: base }, cardDb: CARD_DB, forcedDice: first === 'p1' ? [6, 1] : [1, 6] });
  const rand = seededRand(seedNo);
  const lastSwap: Record<Side, number> = { p1: -9, p2: -9 };
  const def = card === null ? null : CARD_DB[card];
  const isItem = def?.kind === 'item';
  const itemType = isItem ? (def as { effects: { type: string }[] }).effects[0].type : null;
  let placed = false;
  let steps = 0;
  for (; steps < 2000 && state.phase !== 'over'; steps++) {
    const who: Side | undefined =
      state.phase === 'setup'
        ? (['p1', 'p2'] as Side[]).find((p) => state.players[p].setupChoice === null)
        : state.phase === 'promote'
          ? state.pendingPromote[0]
          : state.phase === 'choose'
            ? state.pendingChoice?.player
            : state.currentPlayer;
    if (!who) throw new Error(`だれも操作できない（${state.phase}）`);
    const noSwap = lastSwap[who] === state.players[who].turnCount - 1;
    const before: GameState = state;
    const action: Action | null = decide('strong', state, who, rand, { noSwap });
    if (!action) throw new Error('手を選べない');
    if (action.type === 'SWAP') lastSwap[who] = state.players[who].turnCount;
    if (who === 'p1') count(before, action, card, isItem, itemType, st);
    const r = applyAction(state, action);
    if (r.rejected) throw new Error(`手が弾かれた：${JSON.stringify(action)} ${r.rejected}`);
    state = r.state;
    if (card !== null && !isItem && !placed) {
      const ps = state.players.p1;
      placed = [ps.active, ...ps.bench].some((u) => u && state.cards[u].no === card);
    }
  }
  st.games += 1;
  st.steps += steps;
  const sc = state.winner === 'p1' ? 1 : state.winner === null ? 0.5 : 0;
  st.score += sc;
  st.scoreSq += sc * sc;
  if (state.winner === null) st.draws += 1;
  if (placed) st.placedGames += 1;
  if (card !== null) {
    const ps = state.players.p1;
    for (const [uid, c] of Object.entries(state.cards)) {
      if (c.owner !== 'p1' || c.no !== card) continue;
      if (ps.hand.includes(uid)) st.inHand += 1;
      else if (ps.deck.includes(uid)) st.inDeck += 1;
      else if (ps.discard.includes(uid)) st.used += 1;
      else st.onField += 1;
    }
  }
}

function count(s: GameState, a: Action, card: number | null, isItem: boolean, itemType: string | null, st: Stat): void {
  const ps = s.players.p1;
  if (a.type === 'USE_ITEM') st.items += 1;
  if (a.type === 'SWAP') {
    st.swaps += 1;
    const act = ps.active ? s.cards[ps.active] : null;
    if (act && act.power > 0) st.powSwapOut += 1;
  }
  if (a.type === 'END_TURN' && s.phase === 'main') {
    const act = ps.active ? s.cards[ps.active] : null;
    if (act && act.power > 0) st.powTurns += 1;
  }
  if (card === null) return;
  // アイテム：使える場面（main の判断のたび）と使ったか
  if (isItem && s.phase === 'main' && s.currentPlayer === 'p1') {
    if (a.type === 'END_TURN' && getLegalActions(s, 'p1').some((x) => x.type === 'USE_ITEM' && s.cards[x.uid].no === card)) st.itemSkipTurns += 1;
    const usedNow = a.type === 'USE_ITEM' && s.cards[a.uid].no === card;
    if (usedNow) st.itemUse += 1;
    if (itemType === 'forceDie') {
      const act = ps.active ? s.cards[ps.active] : null;
      const d = act ? (CARD_DB[act.no] as OtegeCardDef) : null;
      const noAttack = s.rules.p1.firstPlayerFirstTurnNoAttack && s.firstPlayer === 'p1' && ps.turnCount === 1;
      const f1 = d && d.kind === 'otege' ? faceDamage(d, 1) : 0;
      const mean = d && d.kind === 'otege' ? [1, 2, 3, 4, 5, 6].reduce((t, f) => t + faceDamage(d, f), 0) / 6 : 0;
      if (usedNow) {
        if (noAttack) st.fdNoAttack += 1;
        else if (f1 < mean) st.fdWorse += 1;
      }
      if (a.type === 'END_TURN' && !noAttack && ps.forcedDie === null && f1 > mean) {
        const canUse = getLegalActions(s, 'p1').some((x) => x.type === 'USE_ITEM' && s.cards[x.uid].no === card);
        if (canUse) {
          st.fdBetterChances += 1;
          st.fdBetterMissed += 1;
        }
      }
      if (usedNow && !noAttack && f1 > mean) st.fdBetterChances += 1;
    }
  }
  if (a.type === 'CHOOSE' && s.pendingChoice) {
    const pc = s.pendingChoice;
    if (pc.kind === 'benchTarget') {
      st.btChoices += 1;
      const amt = pc.amount ?? 0;
      const ko = pc.options.filter((u) => s.cards[u].hp <= amt);
      if (ko.length) {
        st.btKoAvail += 1;
        if (a.uids.some((u) => ko.includes(u))) st.btKoPicked += 1;
      }
    }
    if (pc.kind === 'discard' && s.cards[pc.sourceUid]?.no === 55) {
      st.sharkDiscard += 1;
      if (a.uids.some((u) => CARD_DB[s.cards[u].no].kind === 'otege')) st.sharkDiscardOtege += 1;
    }
  }
}

/** 1つの条件（基準のデッキ3つ）。先攻・後攻は半分ずつ */
export function measure(card: number | null, copies: number): Record<string, Stat> {
  const out: Record<string, Stat> = {};
  const games = card === null ? BASE_PER_DECK : PER_DECK;
  for (const base of baseDecks()) {
    const st = empty();
    const test = card === null ? base.cards : swappedK(base, card, copies);
    for (let k = 0; k < games; k++) {
      const first: Side = k % 2 === 0 ? 'p1' : 'p2';
      const seedNo = (card ?? 0) * 100003 + copies * 7_000_003 + base.name.charCodeAt(0) * 1009 + k;
      play(test, base.cards, `b1203-${base.name}-${card}-${copies}-${k}`, first, seedNo, card, st);
    }
    out[base.name] = st;
  }
  return out;
}

/** 1つの part（PARTS に分けて同時に動かす）。0 番目は入れかえない時も */
export function runPart(part: number): void {
  const list = conditions().filter((_, i) => i % PARTS === part);
  const out: Record<string, Record<string, Stat>> = {};
  if (part === 0) out['null-0'] = measure(null, 0);
  for (const [card, copies] of list) out[`${card}-${copies}`] = measure(card, copies);
  writeRaw(`deck-${part}`, out);
}

/** 新しいおてあげ と、今あるおてあげ（No 1〜48。トロフィあげは外す）の1対1（前回と同じ duel。先攻・後攻は半分ずつ） */
export function runDuel(half: number): void {
  const news = OTEGE.filter((c) => NEW_NOS.includes(c.no));
  const olds = OTEGE.filter((c) => c.no <= 48);
  const out: Record<string, { rate: number; draws: number }> = {};
  news.forEach((n, i) => {
    if (i % 2 !== half) return;
    for (const o of olds) out[`${n.no}-${o.no}`] = duelRate(n.no, o.no, DUEL_GAMES);
  });
  writeRaw(`duel-${half}`, out);
}
