import { describe, expect, it } from 'vitest';
import { CPU_LEVELS } from '../src/cpu/brains';
import { seededRand } from '../src/cpu/random';
import { selfPlay } from '../src/cpu/selfPlay';
import { CARD_DB } from '../src/data/cards';
import { applyAction, createGame } from '../src/engine';
import { FAST } from './cpu.helpers';
import { deckOf } from './helpers';

/** ミニアップデート①：CPU 同士の対戦（重いので slow） */

describe('M99 CPU は新カードを正しく使える（どの強さでも、決着まで止まらない）', () => {
  const deckA = deckOf([['cheese', 2], ['gyuniku', 2], ['soba', 2], ['hotdog', 1], ['shinju', 2], ['shinobi', 2], ['shokuken', 2], ['recycle', 2]]);
  const deckB = deckOf([['soup', 2], ['tanuki', 2], ['samurai', 2], ['sounan', 1], ['kurage', 2], ['shark', 1], ['shinobi', 2], ['recycle', 1], ['kusuri', 2]]);
  const used = new Set<string>();
  for (const level of CPU_LEVELS) {
    it(level, () => {
      for (let i = 0; i < 20; i++) {
        const decks = i % 2 ? { p1: deckA, p2: deckB } : { p1: deckB, p2: deckA };
        const seed = `m99-${level}-${i}`;
        const r = selfPlay({ levels: { p1: level, p2: level }, decks, cardDb: CARD_DB, seed, first: i % 2 ? 'p1' : 'p2', rand: seededRand(i + 3), search: FAST });
        expect(r.state.phase, `${level} ${i} 試合め`).toBe('over');
        // 使ったアイテム・選ぶ待ちの種類を数える（同じ試合を再生しながら）
        let s = createGame({ seed, decks, cardDb: CARD_DB, forcedDice: i % 2 ? [6, 1] : [1, 6] }).state;
        for (const a of r.actions) {
          if (a.type === 'USE_ITEM') used.add(s.cardDefs[s.cards[a.uid].no].id);
          if (a.type === 'CHOOSE' && s.pendingChoice) used.add(`choose:${s.pendingChoice.kind}`);
          const step = applyAction(s, a);
          expect(step.rejected).toBeUndefined();
          for (const e of step.events) used.add(`event:${e.type}`);
          s = step.state;
        }
      }
    }, 300000);
  }
  it('シノビ・リサイクル・しょくけん・ベンチの対象選び・鏡で返す・たぬき・攻撃力アップ・表になる が起きた', () => {
    for (const k of ['shinobi', 'recycle', 'shokuken', 'choose:benchTarget', 'event:MirrorReflected', 'event:MoveCopied', 'event:PowerChanged', 'event:Revealed', 'event:BenchShot', 'event:DieForced']) {
      expect(used.has(k), k).toBe(true);
    }
  });
});
