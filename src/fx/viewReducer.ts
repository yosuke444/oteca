import type { GameEvent, GameState, Side } from '../engine/types';

/**
 * 表示用の状態を、イベント1つぶんだけ進める。
 * 演出はこれで「見た目」だけを少しずつ動かす（エンジンの状態は書き換えない。CLAUDE.md 8）。
 * 1つの操作の演出が終わったら、表示はエンジンの正式な状態にそろえる（ずれても直る）。
 */
export function applyEventToView(view: GameState, e: GameEvent): GameState {
  const v = structuredClone(view);
  const ownerOf = (uid: string): Side => v.cards[uid]?.owner ?? 'p1';
  const removeEverywhere = (uid: string) => {
    const ps = v.players[ownerOf(uid)];
    ps.deck = ps.deck.filter((u) => u !== uid);
    ps.hand = ps.hand.filter((u) => u !== uid);
    ps.bench = ps.bench.filter((u) => u !== uid);
    if (ps.active === uid) ps.active = null;
  };

  switch (e.type) {
    case 'Drew': {
      const ps = v.players[e.player];
      ps.deck = ps.deck.filter((u) => u !== e.uid);
      ps.hand.push(e.uid);
      break;
    }
    case 'TurnStarted': {
      v.phase = 'main';
      v.currentPlayer = e.player;
      // 通算ターン番号（エンジンの startTurn と同じ。鏡の残りターンの表示に使う。ミニアップデート①）
      v.turnNumber += 1;
      v.players[e.player].turnCount = e.turn;
      v.players[e.player].benchPlacedThisTurn = 0;
      v.players[e.player].swappedThisTurn = false;
      v.players[e.player].swapsThisTurn = 0;
      v.players[e.player].forcedDie = null;
      break;
    }
    case 'BenchPlaced': {
      const ps = v.players[e.player];
      ps.hand = ps.hand.filter((u) => u !== e.uid);
      ps.bench.push(e.uid);
      ps.benchPlacedThisTurn += 1;
      if (v.cards[e.uid]) {
        v.cards[e.uid].benchedOnTurn = ps.turnCount;
        // 裏向きで出した（シノビ。ミニアップデート①）
        if (e.faceDown) v.cards[e.uid].faceDown = ps.turnCount;
      }
      break;
    }
    case 'Swapped': {
      const ps = v.players[e.player];
      const i = ps.bench.indexOf(e.toActive);
      if (i >= 0) ps.bench[i] = e.toBench;
      ps.active = e.toActive;
      // 技の効果での交代は「交代したターン」にならない（SPEC §4-5 ⑤）
      if (!e.byEffect) {
        ps.swappedThisTurn = true;
        ps.swapsThisTurn += 1;
      }
      if (v.cards[e.toActive]) v.cards[e.toActive].benchedOnTurn = null;
      break;
    }
    case 'ItemUsed': {
      const ps = v.players[e.player];
      ps.hand = ps.hand.filter((u) => u !== e.itemUid);
      ps.discard.push(e.itemUid);
      const item = v.cards[e.itemUid];
      const target = e.targetUid !== null ? v.cards[e.targetUid] : undefined;
      if (item && target) {
        target.itemsThisTurn = [...target.itemsThisTurn, item.no];
        target.itemsUsed = [...target.itemsUsed, item.no];
      }
      break;
    }
    case 'BuffChanged': {
      const c = v.cards[e.uid];
      if (c) {
        c.attackAdd = e.attackAdd;
        c.attackOverride = e.attackOverride;
      }
      break;
    }
    case 'Damaged':
    case 'Healed':
    case 'HpSet': {
      const c = v.cards[e.uid];
      if (c) c.hp = e.hpAfter;
      break;
    }
    case 'Fainted': {
      removeEverywhere(e.uid);
      if (v.cards[e.uid]) {
        v.cards[e.uid].itemsThisTurn = [];
        v.cards[e.uid].benchedOnTurn = null;
        v.cards[e.uid].mirrorUntil = null;
        v.cards[e.uid].power = 0;
        v.cards[e.uid].faceDown = null;
      }
      v.players[ownerOf(e.uid)].discard.push(e.uid);
      v.players[e.by].koCount = e.koCount;
      v.lasting = v.lasting.filter((l) => l.targetUid !== e.uid);
      break;
    }
    case 'NeedPromote': {
      v.phase = 'promote';
      if (!v.pendingPromote.includes(e.player)) v.pendingPromote.push(e.player);
      break;
    }
    case 'Promoted': {
      const ps = v.players[e.player];
      ps.bench = ps.bench.filter((u) => u !== e.uid);
      ps.active = e.uid;
      if (v.cards[e.uid]) v.cards[e.uid].benchedOnTurn = null;
      v.pendingPromote = v.pendingPromote.filter((p) => p !== e.player);
      break;
    }
    case 'ActiveChosen':
      // 裏向きで置いた。どのカードかは相手に見せない（手札から1枚減った見た目は ActivesRevealed で）
      break;
    case 'ActivesRevealed': {
      for (const side of ['p1', 'p2'] as const) {
        const uid = e[side];
        const ps = v.players[side];
        ps.hand = ps.hand.filter((u) => u !== uid);
        ps.active = uid;
        ps.setupChoice = null;
      }
      break;
    }
    case 'GameOver': {
      v.phase = 'over';
      v.winner = e.winner;
      v.endReason = e.reason;
      break;
    }
    case 'TurnEnded':
      // 「このターン」に使ったアイテムの記録を消す（エンジンの clearTurnBuffs と同じ）
      for (const c of Object.values(v.cards)) if (c.itemsThisTurn.length > 0) c.itemsThisTurn = [];
      v.players[e.player].forcedDie = null;
      break;
    // ↓ ミニアップデート①
    case 'MirrorSet':
      if (v.cards[e.uid]) v.cards[e.uid].mirrorUntil = e.until;
      break;
    case 'MirrorEnded':
      if (v.cards[e.uid]) v.cards[e.uid].mirrorUntil = null;
      break;
    case 'PowerChanged':
      if (v.cards[e.uid]) v.cards[e.uid].power = e.power;
      break;
    case 'DieForced':
      v.players[e.player].forcedDie = e.value;
      break;
    case 'Recycled': {
      const ps = v.players[e.player];
      ps.discard = ps.discard.filter((u) => u !== e.uid);
      ps.deck = [e.uid, ...ps.deck.filter((u) => u !== e.uid)];
      break;
    }
    case 'Revealed':
      if (v.cards[e.uid]) v.cards[e.uid].faceDown = null;
      break;
    case 'MoveCopied':
    case 'BenchShot':
    case 'MirrorReflected':
      break;
    // ↓ v2.0（持続効果・カードを選ぶ）
    case 'LastingAdded':
      v.lasting = [...v.lasting, { ...e.lasting }];
      break;
    case 'LastingFired':
      // 発動したものを消す（受けた順番 seq で見分ける）
      v.lasting = v.lasting.filter((l) => l.seq !== e.lasting.seq);
      break;
    case 'LastingTicked':
      // 残りが1ターン進む（行が1つ上がる・「あと」が1減る。v2.5）
      v.lasting = v.lasting.map((l) => (e.seqs.includes(l.seq) ? { ...l, turns: l.turns - 1 } : l));
      break;
    case 'LastingCleared':
      // ベンチに戻って、持続ダメージ・持続回復が消えた（v2.5）
      v.lasting = v.lasting.filter((l) => !e.seqs.includes(l.seq));
      break;
    case 'Discarded': {
      const ps = v.players[e.player];
      if (e.fromDeck) ps.deck = ps.deck.filter((u) => !e.uids.includes(u));
      else ps.hand = ps.hand.filter((u) => !e.uids.includes(u));
      ps.discard.push(...e.uids);
      break;
    }
    case 'Searched': {
      const ps = v.players[e.player];
      ps.deck = ps.deck.filter((u) => !e.uids.includes(u));
      ps.hand.push(...e.uids);
      break;
    }
    case 'ChoiceNeeded':
      v.phase = 'choose';
      break;
    case 'DeckShuffled':
    case 'DiceRolled':
    case 'Mulligan':
    case 'MoveSelected':
      break;
  }
  return v;
}
