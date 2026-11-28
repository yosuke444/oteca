import { describe, expect, it } from 'vitest';
import { seededRand } from '../src/cpu/random';
import { CARD_DB, cardById } from '../src/data/cards';
import { PACK_DATA, SHOP_PACKS } from '../src/data/packs';
import { dailyMatchKind, countsDraws } from '../src/daily/daily';
import { EVENT, applyEventWin, drawEventBags, eventDeck, eventOpen, markEventPlayed, parseEventData } from '../src/event/event';
import { DRAW, cardRate, drawBags, normalGlowRate, superRate } from '../src/gacha/gacha';
import { validateDeck } from '../src/engine';
import { createDefaultSave } from '../src/save/saveData';
import raw from '../src/data/event.json';

/** ミニアップデート③：特別対戦イベント */

const ids = (nos: number[]) => {
  const m: Record<string, number> = {};
  for (const no of nos) m[CARD_DB[no].id] = (m[CARD_DB[no].id] ?? 0) + 1;
  return m;
};

describe('E01 イベントのデータ', () => {
  it('3つのパック（大海原・ザ・ジャパニーズ・トンチキフード）。CPU は つよい。勝ったら3袋。最初は「出す」', () => {
    expect(EVENT.enabled).toBe(true);
    expect(EVENT.cpuLevel).toBe('strong');
    expect(EVENT.bags).toBe(3);
    expect(EVENT.packs.map((p) => [p.pack, p.style])).toEqual([['ounabara', 'tank'], ['japanese', 'attack'], ['tonchiki', 'special']]);
  });
  it('敵のデッキは表のとおり（15枚・デッキのルールを守る）', () => {
    expect(ids(eventDeck('japanese'))).toEqual({ hanabi: 1, tanuki: 2, soba: 3, samurai: 3, shinobi: 3, supodori: 3 });
    expect(ids(eventDeck('ounabara'))).toEqual({ shark: 1, shinju: 2, sounan: 3, kurage: 3, recycle: 2, kusuri: 4 });
    expect(ids(eventDeck('tonchiki'))).toEqual({ hotdog: 1, gyuniku: 2, soup: 3, cheese: 3, shokuken: 2, himitsu_yaiba: 4 });
    for (const e of EVENT.packs) expect(validateDeck(eventDeck(e.pack), CARD_DB)).toEqual([]);
  });
  it('15枚でないデッキ・無いパック・売るパックは読み込みで止まる', () => {
    const bad = structuredClone(raw) as typeof raw;
    bad.packs[0].deck[0] = ['shark', 2];
    expect(() => parseEventData(bad)).toThrow('15枚');
    const bad2 = structuredClone(raw) as typeof raw;
    bad2.packs[0].pack = 'ganso';
    expect(() => parseEventData(bad2)).toThrow('売るパック');
  });
});

describe('E02 挑戦は1回だけ（セーブの eventPlayed）', () => {
  it('まだならポップを出す。対戦が始まる時に使ったことにすると、もう出ない', () => {
    const s = createDefaultSave();
    expect(s.eventPlayed).toBe('');
    expect(eventOpen(s)).toBe(true);
    markEventPlayed(s);
    expect(s.eventPlayed).toBe(EVENT.id);
    expect(eventOpen(s)).toBe(false);
  });
  it('event.json の enabled を false にすると出さない（データの1か所で切り替え）', () => {
    expect(eventOpen(createDefaultSave(), { ...EVENT, enabled: false })).toBe(false);
  });
  it('次のイベント（id が違う）には また挑める', () => {
    const s = createDefaultSave();
    markEventPlayed(s);
    expect(eventOpen(s, { ...EVENT, id: 'next_event' })).toBe(true);
  });
});

describe('E03 勝った時のパック', () => {
  it('中身：スーパー12%（1種類）・ほかは4種類で それぞれ22%', () => {
    for (const [id, sup, others] of [
      ['tonchiki', 'hotdog', ['cheese', 'gyuniku', 'soup', 'shokuken']],
      ['ounabara', 'shark', ['shinju', 'sounan', 'kurage', 'recycle']],
      ['japanese', 'hanabi', ['soba', 'tanuki', 'samurai', 'shinobi']],
    ] as const) {
      const p = PACK_DATA.packs.find((x) => x.id === id)!;
      expect(p.super).toEqual([sup]);
      expect([...p.normal].sort()).toEqual([...others].sort());
      expect(superRate(p)).toBeCloseTo(0.12, 12);
      expect(cardRate(p, sup)).toBeCloseTo(0.12, 12);
      for (const o of others) expect(cardRate(p, o)).toBeCloseTo(0.22, 12);
    }
  });
  it('ガチャの画面には出さない（買えない）。デイリーパック・大会パックの中身は変えない', () => {
    expect(SHOP_PACKS.map((p) => p.id)).toEqual(['ganso', 'shin', 'yoseatsume']);
    const daily = PACK_DATA.packs.find((p) => p.id === 'daily')!;
    const taikai = PACK_DATA.packs.find((p) => p.id === 'taikai')!;
    for (const p of [daily, taikai]) for (const id of ['cheese', 'hotdog', 'shark', 'hanabi', 'shinobi']) expect(p.normal).not.toContain(id);
    expect(daily.normal).toHaveLength(35);
  });
  it('光り方は今のパックと同じ決まり（光った袋のスーパーが半分になる値。12% から計算）【仮】', () => {
    const p = PACK_DATA.packs.find((x) => x.id === 'tonchiki')!;
    expect(normalGlowRate(DRAW, superRate(p))).toBeCloseTo((0.8 * 0.12) / 0.88, 12);
    // 大量に引くと、それぞれの確率に近い（光る袋もある）
    const bags = drawBags(p, 20000, seededRand(7));
    const sup = bags.filter((b) => b.card.super).length / bags.length;
    expect(Math.abs(sup - 0.12)).toBeLessThan(0.01);
    expect(bags.some((b) => b.glow)).toBe(true);
    const cheese = bags.filter((b) => b.card.no === cardById('cheese')!.no).length / bags.length;
    expect(Math.abs(cheese - 0.22)).toBeLessThan(0.015);
  });
  it('勝ったら3袋。カードを所持数に足す（コイン・もっている パックは変えない）。スーパーの2枚目は換金できる', () => {
    const s = createDefaultSave();
    const before = { coins: s.coins, owned: { ...s.ownedPacks } };
    const bags = drawEventBags('japanese', seededRand(3));
    expect(bags).toHaveLength(3);
    const res = applyEventWin(s, bags);
    expect(res).toHaveLength(3);
    expect(s.coins).toBe(before.coins);
    expect(s.ownedPacks).toEqual(before.owned);
    for (const b of bags) expect(s.collection[b.card.no]).toBeGreaterThan(0);
    // 2枚目のスーパー
    const hanabi = cardById('hanabi')!.no;
    const s2 = createDefaultSave();
    s2.collection[hanabi] = 1;
    expect(applyEventWin(s2, [{ card: { no: hanabi, super: true }, glow: true, guaranteed: false }])[0].convertible).toBe(true);
  });
});

describe('E04 成績とデイリーミッション【仮】', () => {
  it('デイリーミッションには CPU対戦と同じに数える（ドローも）。CPU対戦の成績には数えない（record: false）', () => {
    const base = { mode: 'cpu' as const, record: false, reason: 'ko', agree: null, win: true, turnCounts: { p1: 1, p2: 1 }, minTurns: 2 };
    expect(dailyMatchKind({ ...base, event: true })).toBe('cpu');
    expect(dailyMatchKind(base)).toBeNull();
    expect(countsDraws({ mode: 'cpu', record: false, event: { pack: 'japanese' } })).toBe(true);
  });
});
