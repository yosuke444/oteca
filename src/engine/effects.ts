import { type Ctx, clearFieldBuffs, dealDamage, discardCards, drawOne, heal, healBlocked, isInPlay, isOver, isSearchable, other, reveal, roundTo5, setHp } from './core';
import { shuffleInPlace } from './rng';
import type {
  CardInstance,
  Effect,
  EffectSourceData,
  EffectType,
  GameState,
  Lasting,
  PendingChoice,
  QueuedEffect,
  Side,
} from './types';

/**
 * 効果の登録表（SPEC §13-3 効果の登録制・§4-5・§5-3）
 * 新しい効果タイプは、types.ts の Effect に1行足して、ここに処理を1つ追加するだけで済む。
 * カード名で個別の処理は書かない（どのカードも効果データの組み合わせ）。
 */

/** 効果がどこから出たか */
export type EffectSource = EffectSourceData;

type Handler<T extends EffectType> = (ctx: Ctx, effect: Extract<Effect, { type: T }>, src: EffectSource) => void;

export const effectHandlers: { [T in EffectType]: Handler<T> } = {
  /**
   * 相手のバトル場にダメージ（技なら §4-5 ④の計算。0 なら何もしない）。
   * 鏡（しんじゅ。ミニアップデート①）を張ったおてあげが技でダメージを受けて生きていれば、半分を技を使ったおてあげに返す
   */
  damage(ctx, effect, src) {
    const target = ctx.s.players[other(src.player)].active;
    if (!target) return;
    const attacker = ctx.s.cards[src.sourceUid];
    const base = src.kind === 'move' ? damageBase(ctx.s, effect, attacker, target) : effect.amount;
    const amount = src.kind === 'move' ? moveDamage(ctx.s, attacker, base) : effect.amount;
    if (amount <= 0) return;
    const bonus = src.kind === 'move' ? ruleBonus(ctx.s, attacker.owner, attacker.attackOverride ?? base) : 0;
    dealDamage(ctx, target, amount, src.player, false, bonus);
    if (src.kind === 'move') reflectByMirror(ctx, target, amount, src.sourceUid);
  },

  /** 回復（技なら自分自身、アイテムなら選んだ対象）。999 は最大まで（最大HPを超えないので同じ） */
  heal(ctx, effect, src) {
    const amount = healAmount(ctx.s, effect, src.player);
    // 回復できないおてあげ（v2.7）：今すぐの回復が0で「あとから」だけの目（すりむ など）でも「×」を出す
    if (amount <= 0 && (effect.then ?? []).some((n) => n > 0) && healBlocked(ctx.s, targetOf(src)) && isInPlay(ctx.s, targetOf(src))) {
      ctx.events.push({ type: 'HealBlocked', uid: targetOf(src) });
      return;
    }
    if (amount <= 0) return;
    heal(ctx, targetOf(src), amount);
  },

  /**
   * 技を使ったおてあげ自身にダメージ。きぜつしたら相手の手柄（SPEC §4-5 ③）。
   * この技で相手を倒し、相手がベンチから次を選んでいる時は、自分のきぜつを後回しにする（相手が出し終わってから。v2.6）
   */
  selfDamage(ctx, effect, src) {
    const c = ctx.s.cards[src.sourceUid];
    if (!c || effect.amount <= 0) return;
    const opp = other(c.owner);
    const knockedOut = src.kind === 'move' && !!src.hitUid && !isInPlay(ctx.s, src.hitUid);
    dealDamage(ctx, c.uid, effect.amount, opp, knockedOut && ctx.s.pendingPromote.includes(opp));
  },

  /** 山札から引く（山札が0なら引けないだけ） */
  draw(ctx, effect, src) {
    for (let i = 0; i < effect.count; i++) drawOne(ctx, src.player);
  },

  /** 手札から選んで捨てる（SPEC §4-5 ⑤） */
  discard(ctx, effect, src) {
    const ps = ctx.s.players[src.player];
    if (effect.count <= 0) return;
    if (ps.hand.length === 0) {
      // 手札が0なら山札の一番上（山札も0なら捨てない）
      if (effect.deckIfNoHand && ps.deck.length > 0) discardCards(ctx, src.player, [ps.deck[0]], true);
      return;
    }
    // 手札が捨てる枚数以下なら、選ばずに全部
    if (ps.hand.length <= effect.count) {
      discardCards(ctx, src.player, [...ps.hand], false);
      return;
    }
    requestChoice(ctx, { player: src.player, kind: 'discard', count: effect.count, options: [...ps.hand], sourceUid: src.sourceUid });
  },

  /** 技を使ったおてあげをベンチと交代：2体なら選ぶ・1体なら自動・0体なら何もしない（SPEC §4-5 ⑤） */
  switchWithBench(ctx, _effect, src) {
    const ps = ctx.s.players[src.player];
    // 技を使ったおてあげがバトル場にいない（自分へのダメージできぜつした等）・HP0（きぜつの後回し。v2.6）なら行わない
    if (ps.active !== src.sourceUid || ps.bench.length === 0 || ctx.s.cards[src.sourceUid].hp <= 0) return;
    if (ps.bench.length === 1) {
      switchByEffect(ctx, src.player, ps.bench[0]);
      return;
    }
    requestChoice(ctx, { player: src.player, kind: 'switch', count: 1, options: [...ps.bench], sourceUid: src.sourceUid });
  },

  /** 時限のきぜつは「登録」だけ（registerLasting）。今すぐは何もしない */
  faintLater() {},

  /** 山札から選んで手札に加え、山札を切る（ひきかえカード）。スーパーおてあげは選べない（v2.4） */
  search(ctx, effect, src) {
    const ps = ctx.s.players[src.player];
    const options = ps.deck.filter((u) => isSearchable(ctx.s, u));
    if (options.length === 0 || effect.count <= 0) return;
    // 山札がぜんぶ選べるカードで、選ぶ枚数以下なら、選ばずに全部加える（選べないカードが混ざる時は、灰色で見せて選ばせる）
    if (options.length === ps.deck.length && ps.deck.length <= effect.count) {
      takeFromDeck(ctx, src.player, options, src.sourceUid);
      return;
    }
    requestChoice(ctx, { player: src.player, kind: 'search', count: effect.count, options, sourceUid: src.sourceUid });
  },

  /** このターンのダメージ加算（重ね掛け可） */
  addAttack(ctx, effect, src) {
    const c = ctx.s.cards[targetOf(src)];
    if (!c || !isInPlay(ctx.s, c.uid)) return;
    c.attackAdd += effect.amount;
    pushBuff(ctx, c);
  },

  /** HPを指定の値にする */
  setHp(ctx, effect, src) {
    setHp(ctx, targetOf(src), effect.value);
  },

  /**
   * 相手のベンチの1体にダメージ（ミニアップデート①）：2体なら技を使った側が選ぶ・1体なら自動・0体なら何もしない。
   * やいば・ドリンクの加算は乗らない。ルール補正（ボスの +10）も乗らない【仮】
   */
  benchDamage(ctx, effect, src) {
    const bench = ctx.s.players[other(src.player)].bench;
    const c = ctx.s.cards[src.sourceUid];
    // 技を使ったおてあげが場にいない（返されたダメージで倒れた等）なら撃たない【仮】
    if (effect.amount <= 0 || bench.length === 0 || !c || !isInPlay(ctx.s, c.uid) || c.hp <= 0) return;
    if (bench.length === 1) {
      shootBench(ctx, src.player, src.sourceUid, bench[0], effect.amount);
      return;
    }
    requestChoice(ctx, { player: src.player, kind: 'benchTarget', count: 1, options: [...bench], sourceUid: src.sourceUid, amount: effect.amount });
  },

  /** 鏡（ミニアップデート①）：相手の次のターンが終わるまで。技を使ったおてあげがバトル場で生きている時だけ */
  mirror(ctx, _effect, src) {
    const c = ctx.s.cards[src.sourceUid];
    if (!c || ctx.s.players[c.owner].active !== c.uid || c.hp <= 0) return;
    c.mirrorUntil = ctx.s.turnNumber + 1;
    ctx.events.push({ type: 'MirrorSet', uid: c.uid, until: c.mirrorUntil });
  },

  /** 攻撃力アップ（ミニアップデート①）：使うたびに重なる。ベンチに戻るか倒れるまで */
  powerUp(ctx, effect, src) {
    const c = ctx.s.cards[src.sourceUid];
    if (!c || !isInPlay(ctx.s, c.uid) || c.hp <= 0 || effect.amount <= 0) return;
    c.power += effect.amount;
    ctx.events.push({ type: 'PowerChanged', uid: c.uid, power: c.power });
  },

  /** 相手の技を使う（たぬき）：技の中身は engine.ts の attack で入れ替える。ここでは何もしない */
  copyOpponentMove() {},

  /** このターンの攻撃のサイコロの目を決める（しょくけん。ミニアップデート①） */
  forceDie(ctx, effect, src) {
    ctx.s.players[src.player].forcedDie = effect.value;
    ctx.events.push({ type: 'DieForced', player: src.player, value: effect.value });
  },

  /** 捨て場のアイテムを1枚選び、山札の一番上に置く（リサイクル。ミニアップデート①）。1枚なら自動【仮】 */
  recycle(ctx, _effect, src) {
    const options = recyclable(ctx.s, src.player, src.sourceUid);
    if (options.length === 0) return;
    if (options.length === 1) {
      putOnDeckTop(ctx, src.player, options[0]);
      return;
    }
    requestChoice(ctx, { player: src.player, kind: 'recycle', count: 1, options, sourceUid: src.sourceUid });
  },

  /** 手札のおてあげ1体を裏向きでベンチに出す（シノビ。ミニアップデート①）。1体なら自動【仮】 */
  hiddenBench(ctx, _effect, src) {
    const options = hiddenBenchOptions(ctx.s, src.player);
    if (options.length === 0) return;
    if (options.length === 1) {
      placeHidden(ctx, src.player, options[0]);
      return;
    }
    requestChoice(ctx, { player: src.player, kind: 'hiddenBench', count: 1, options, sourceUid: src.sourceUid });
  },

  /** 予約：このターンのダメージ上書き */
  overrideAttack(ctx, effect, src) {
    const c = ctx.s.cards[targetOf(src)];
    if (!c || !isInPlay(ctx.s, c.uid)) return;
    c.attackOverride = effect.value;
    pushBuff(ctx, c);
  },

  /** 予約：タイミング付き効果キューに積む（発動は engine.ts の processScheduled） */
  scheduled(ctx, effect, src) {
    ctx.s.scheduled.push({
      owner: src.player,
      timing: effect.timing,
      effect: effect.effect,
      sourceUid: src.sourceUid,
      createdTurn: ctx.s.turnNumber,
    });
  },
};

/** 効果を1つ実行する（決着後は何もしない） */
export function runEffect(ctx: Ctx, effect: Effect, src: EffectSource): void {
  if (isOver(ctx.s)) return;
  const handler = effectHandlers[effect.type] as Handler<EffectType>;
  handler(ctx, effect, src);
}

/**
 * 持続効果・時限の登録（SPEC §4-5 ①②・処理順の6）。
 * then[i] は (i+1) ターン後（付いたおてあげの持ち主のターンの終わりで数える）。0 の回は登録しない。
 * 受けた順番（seq）を1つずつ増やして付ける（古いものほど小さい）。
 */
export function registerLasting(ctx: Ctx, effect: Effect, src: EffectSource): void {
  if (isOver(ctx.s)) return;
  const { s } = ctx;
  const add = (kind: Lasting['kind'], amount: number, targetUid: string | null, turns: number) => {
    const holder = targetUid !== null ? s.cards[targetUid].owner : src.player;
    s.lastingSeq += 1;
    const lasting: Lasting = { seq: s.lastingSeq, owner: src.player, holder, kind, amount, targetUid, turns, sourceUid: src.sourceUid, createdTurn: s.turnNumber };
    s.lasting.push(lasting);
    ctx.events.push({ type: 'LastingAdded', lasting: { ...lasting } });
  };
  const each = (then: number[] | undefined, fn: (amount: number, turns: number) => void) => {
    (then ?? []).forEach((amount, i) => {
      if (amount > 0) fn(amount, i + 1);
    });
  };
  const hit = src.hitUid ?? null;
  // 持続ダメージ・持続回復は、バトル場のおてあげにだけ付く（ベンチに戻ると消える。v2.5）
  const onActive = (uid: string | null) => uid !== null && s.players[s.cards[uid]?.owner ?? src.player].active === uid && s.cards[uid].hp > 0;
  // ばくだんは、場にいれば付く（すでにきぜつしていたら付けない）
  const alive = (uid: string | null) => uid !== null && isInPlay(s, uid);
  switch (effect.type) {
    case 'damage':
      if (onActive(hit)) each(effect.then, (a, t) => add('damage', a, hit, t));
      break;
    case 'heal':
      // 回復できないおてあげ（v2.7）には持続回復を付けない
      if (onActive(src.sourceUid) && !healBlocked(s, src.sourceUid)) each(effect.then, (a, t) => add('heal', a, src.sourceUid, t));
      break;
    case 'selfDamage':
      if (onActive(src.sourceUid)) each(effect.then, (a, t) => add('selfDamage', a, src.sourceUid, t));
      break;
    case 'draw':
      each(effect.then, (a, t) => add('draw', a, null, t));
      break;
    case 'faintLater':
      if (alive(hit) && effect.after >= 1) add('faint', 0, hit, effect.after);
      break;
    default:
      break;
  }
}

/**
 * 回復できなくなったおてあげ（きみょうなドリンク。v2.7）の持続回復を消す（泡になって消える。持続ダメージ・ばくだんは残る）
 */
export function clearLastingHeal(ctx: Ctx, uid: string): void {
  const gone = ctx.s.lasting.filter((l) => l.targetUid === uid && l.kind === 'heal');
  if (gone.length === 0) return;
  ctx.s.lasting = ctx.s.lasting.filter((l) => !gone.includes(l));
  ctx.events.push({ type: 'LastingCleared', uid, seqs: gone.map((l) => l.seq), reason: 'noHeal' });
}

/**
 * バトル場からベンチに戻ったおてあげの、持続ダメージ・持続回復を消す（ばくだんは残る。v2.5）
 */
export function clearLastingOnBench(ctx: Ctx, uid: string): void {
  const gone = ctx.s.lasting.filter((l) => l.targetUid === uid && l.kind !== 'faint');
  if (gone.length === 0) return;
  ctx.s.lasting = ctx.s.lasting.filter((l) => !gone.includes(l));
  ctx.events.push({ type: 'LastingCleared', uid, seqs: gone.map((l) => l.seq) });
}

/** 持続効果・時限を1つ発動する（SPEC §4-5 ②③） */
export function fireLasting(ctx: Ctx, l: Lasting): void {
  const { s } = ctx;
  if (isOver(s)) return;
  if (l.targetUid !== null && !isInPlay(s, l.targetUid)) return;
  ctx.events.push({ type: 'LastingFired', lasting: { ...l } });
  switch (l.kind) {
    case 'damage': {
      // 倒した数は付けたプレイヤーに。ルール補正（ボスの +10）は1回発動するごとに足す（v2.7）
      const bonus = ruleBonus(s, l.owner, l.amount);
      dealDamage(ctx, l.targetUid as string, l.amount + bonus, l.owner, false, bonus);
      break;
    }
    case 'heal':
      heal(ctx, l.targetUid as string, l.amount);
      break;
    case 'selfDamage':
      // 自分へのダメージは、いつでも相手の手柄
      dealDamage(ctx, l.targetUid as string, l.amount, other(s.cards[l.targetUid as string].owner));
      break;
    case 'draw':
      for (let i = 0; i < l.amount; i++) drawOne(ctx, l.owner);
      break;
    case 'faint': {
      const c = s.cards[l.targetUid as string];
      // 時限が来た時に生きていれば、HPに関係なくきぜつ（倒した数はばくだんの持ち主に）
      dealDamage(ctx, c.uid, c.hp, l.owner);
      break;
    }
  }
}

/**
 * 効果の列を順に行う。カードを選ぶ必要が出たら、残りを pendingChoice に預けて止める。
 * @returns 止まった（選ぶ待ち）なら true
 */
export function runQueue(ctx: Ctx, queue: QueuedEffect[], after: PendingChoice['after']): boolean {
  const rest = [...queue];
  while (rest.length > 0) {
    if (isOver(ctx.s)) return false;
    const q = rest.shift() as QueuedEffect;
    if (q.stage === 'register') registerLasting(ctx, q.effect, q.src);
    else runEffect(ctx, q.effect, q.src);
    const pc = ctx.s.pendingChoice;
    if (pc && !isOver(ctx.s)) {
      pc.rest = rest;
      pc.after = after;
      ctx.s.phase = 'choose';
      ctx.events.push({ type: 'ChoiceNeeded', player: pc.player, kind: pc.kind, count: pc.count });
      return true;
    }
  }
  return false;
}

/** 選んだカードで、選ぶ待ちを片付ける（検証は engine.ts の validateAction で済んでいる） */
export function applyChoice(ctx: Ctx, uids: string[]): void {
  const pc = ctx.s.pendingChoice;
  if (!pc) return;
  ctx.s.pendingChoice = null;
  if (pc.kind === 'discard') discardCards(ctx, pc.player, uids, false);
  else if (pc.kind === 'search') takeFromDeck(ctx, pc.player, uids, pc.sourceUid);
  else if (pc.kind === 'switch') switchByEffect(ctx, pc.player, uids[0]);
  else if (pc.kind === 'benchTarget') shootBench(ctx, pc.player, pc.sourceUid, uids[0], pc.amount ?? 0);
  else if (pc.kind === 'recycle') putOnDeckTop(ctx, pc.player, uids[0]);
  else if (pc.kind === 'hiddenBench') placeHidden(ctx, pc.player, uids[0]);
}

/**
 * 技のダメージ計算（SPEC §4-5 ④）
 * 1. 基本値（今すぐの分）→ 2. 基本値が1以上なら + このターンの加算（きみょうなドリンク +50・ひみつのやいば +20）→ 3. 基本値が1以上なら + ルール補正（ボスの +10）
 * （置き換え attackOverride は予約。どのカードも使わない）
 * 画面の「このターン出る数値」の表示にも使う。
 */
export function moveDamage(s: GameState, attacker: CardInstance, base: number): number {
  const b = attacker.attackOverride ?? base;
  if (b <= 0) return 0;
  // 攻撃力アップ（さむらい。ミニアップデート①）も、今すぐのダメージが1以上の時だけ足す
  return Math.max(0, b + attacker.attackAdd + attacker.power + ruleBonus(s, attacker.owner, b));
}

/**
 * 技のダメージの基本値（ミニアップデート①）：アイテムの加算の前の量。
 * 手札の枚数（しゃーく）→ 相手の残りHPの割合（すーぷ。5の倍数）→ 相手のHPが多い時は2倍（チーズ）。
 * 「相手のHP」は技を受ける前の、その時の残りHP。画面の「このターン出る数値」と CPU の見積もりにも使う
 */
export function damageBase(s: GameState, effect: Extract<Effect, { type: 'damage' }>, attacker: CardInstance, targetUid: string | null): number {
  let b = effect.amount;
  if (effect.perHandCard !== undefined) b = effect.perHandCard * s.players[attacker.owner].hand.length;
  const t = targetUid !== null ? s.cards[targetUid] : undefined;
  if (effect.targetHpFraction) b = t ? roundTo5(t.hp * effect.targetHpFraction[0], effect.targetHpFraction[1]) : 0;
  if (effect.doubleIfTargetHpOver !== undefined && t && t.hp > effect.doubleIfTargetHpOver) b *= 2;
  return b;
}

/** 技の回復の量（ミニアップデート①：手札の枚数で決まる回復＝しゃーく。捨てる前の枚数） */
export function healAmount(s: GameState, effect: Extract<Effect, { type: 'heal' }>, player: Side): number {
  return effect.perHandCard !== undefined ? effect.perHandCard * s.players[player].hand.length : effect.amount;
}

/**
 * 鏡で返す（しんじゅ。ミニアップデート①）：鏡を張ったおてあげ（uid）が、技でその場で amount のダメージを受けて生きていれば、
 * 半分（5の倍数）を技を使ったおてあげ（attackerUid）に返す。返したダメージは、もう返されない（ここを通らないため）
 */
function reflectByMirror(ctx: Ctx, uid: string, amount: number, attackerUid: string): void {
  const c = ctx.s.cards[uid];
  if (!c || c.mirrorUntil === null || !isInPlay(ctx.s, uid) || c.hp <= 0 || isOver(ctx.s)) return;
  const a = ctx.s.cards[attackerUid];
  if (!a || a.owner === c.owner || !isInPlay(ctx.s, attackerUid) || a.hp <= 0) return;
  const back = roundTo5(amount, 2);
  if (back <= 0) return;
  ctx.events.push({ type: 'MirrorReflected', uid, targetUid: attackerUid, amount: back });
  dealDamage(ctx, attackerUid, back, c.owner);
}

/** ベンチへのダメージを撃つ（ミニアップデート①） */
function shootBench(ctx: Ctx, player: Side, sourceUid: string, targetUid: string, amount: number): void {
  if (amount <= 0 || !isInPlay(ctx.s, targetUid)) return;
  ctx.events.push({ type: 'BenchShot', uid: sourceUid, targetUid, amount });
  dealDamage(ctx, targetUid, amount, player);
}

/** リサイクルで選べるアイテム（自分の捨て場のアイテム。使っているリサイクル自身は除く【仮】） */
export function recyclable(s: GameState, player: Side, selfUid: string | null): string[] {
  return s.players[player].discard.filter((u) => u !== selfUid && s.cardDefs[s.cards[u]?.no]?.kind === 'item');
}

/** シノビで出せるおてあげ（手札のおてあげ） */
export function hiddenBenchOptions(s: GameState, player: Side): string[] {
  return s.players[player].hand.filter((u) => s.cardDefs[s.cards[u]?.no]?.kind === 'otege');
}

function putOnDeckTop(ctx: Ctx, player: Side, uid: string): void {
  const ps = ctx.s.players[player];
  if (!ps.discard.includes(uid)) return;
  ps.discard = ps.discard.filter((u) => u !== uid);
  ps.deck.unshift(uid);
  ctx.events.push({ type: 'Recycled', player, uid });
}

/** 裏向きでベンチに出す（「ベンチに出せるのは1ターンに1体」に数える。出したばかりの交代の制限も同じ） */
function placeHidden(ctx: Ctx, player: Side, uid: string): void {
  const ps = ctx.s.players[player];
  if (!ps.hand.includes(uid)) return;
  ps.hand = ps.hand.filter((u) => u !== uid);
  ps.bench.push(uid);
  ps.benchPlacedThisTurn += 1;
  const c = ctx.s.cards[uid];
  c.benchedOnTurn = ps.turnCount;
  c.faceDown = ps.turnCount;
  ctx.events.push({ type: 'BenchPlaced', player, uid, faceDown: true });
}

/**
 * ルール補正（RuleSet.attackBonus。ボスの火力アップ）：owner のおてあげが相手に与えるダメージ base が1以上の時だけ足す（v2.7）。
 * 技の今すぐのダメージと、持続ダメージの1回ごとに使う。「相手に0」は0のまま
 */
export function ruleBonus(s: GameState, owner: Side, base: number): number {
  return base > 0 ? s.rules[owner].attackBonus : 0;
}

function requestChoice(ctx: Ctx, c: Omit<PendingChoice, 'rest' | 'after'>): void {
  ctx.s.pendingChoice = { ...c, rest: [], after: { kind: 'main' } };
}

/** 山札から手札へ加え、山札を切る */
function takeFromDeck(ctx: Ctx, player: Side, uids: string[], sourceUid: string): void {
  const ps = ctx.s.players[player];
  ps.deck = ps.deck.filter((u) => !uids.includes(u));
  ps.hand.push(...uids);
  ctx.events.push({ type: 'Searched', player, uids: [...uids], sourceUid });
  shuffleInPlace(ctx.s.rng, ps.deck);
  ctx.events.push({ type: 'DeckShuffled', player });
}

/** 技の効果で交代（交代の制限・「交代したターンは攻撃できない」の対象外） */
function switchByEffect(ctx: Ctx, player: Side, benchUid: string): void {
  const ps = ctx.s.players[player];
  const oldActive = ps.active;
  const i = ps.bench.indexOf(benchUid);
  if (!oldActive || i < 0) return;
  clearLastingOnBench(ctx, oldActive);
  // ベンチに戻ると鏡・攻撃力アップは消える（ミニアップデート①）
  clearFieldBuffs(ctx, oldActive);
  ps.bench[i] = oldActive;
  ps.active = benchUid;
  ctx.s.cards[benchUid].benchedOnTurn = null;
  ctx.events.push({ type: 'Swapped', player, toActive: benchUid, toBench: oldActive, byEffect: true });
  reveal(ctx, benchUid, 'battle');
}

function targetOf(src: EffectSource): string {
  return src.targetUid ?? src.sourceUid;
}

function pushBuff(ctx: Ctx, c: CardInstance): void {
  ctx.events.push({ type: 'BuffChanged', uid: c.uid, attackAdd: c.attackAdd, attackOverride: c.attackOverride });
}
