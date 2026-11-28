import raw from '../data/event.json';
import { cardById } from '../data/cards';
import { type PackDef, PACK_DATA } from '../data/packs';
import { CPU_LEVELS, type CpuLevel } from '../cpu/brains';
import { type Bag, type PullResult, type Rand, applyBags, drawBags } from '../gacha/gacha';
import type { SaveData } from '../save/saveData';

/**
 * 特別対戦イベント（ミニアップデート③）。データは src/data/event.json（出す・出さないも、ここ1か所）。
 * メニューのポップ → 3つのパックから1つ選ぶ → 決まったデッキの CPU（つよい・ふつうのルール）と1回だけ対戦。
 * 勝ったら、そのパックを3袋その場で引く（コインは無し）。挑戦は対戦が始まった時点で使ったことにする（セーブの eventPlayed）。
 * サーバーは使わない（オフラインでも遊べる）。
 */

export type EventStyle = 'tank' | 'attack' | 'special';
export type EventPackEntry = { pack: string; style: EventStyle; deck: [string, number][] };
export type EventData = { version: number; enabled: boolean; id: string; cpuLevel: CpuLevel; bags: number; packs: EventPackEntry[] };

export function parseEventData(data: unknown): EventData {
  const d = data as EventData;
  const check = (ok: boolean, msg: string) => {
    if (!ok) throw new Error(`event.json: ${msg}`);
  };
  check(typeof d?.version === 'number' && typeof d.enabled === 'boolean', 'version・enabled が不正です');
  check(typeof d.id === 'string' && /^[a-z0-9_]{1,24}$/.test(d.id), 'id は英小文字・数字・_ の24文字までにしてください（セーブに入るため）');
  check(CPU_LEVELS.includes(d.cpuLevel), 'cpuLevel が不正です');
  check(Number.isInteger(d.bags) && d.bags >= 1 && d.bags <= 10, 'bags が不正です');
  check(Array.isArray(d.packs) && d.packs.length > 0, 'packs がありません');
  for (const e of d.packs) {
    const p = PACK_DATA.packs.find((x) => x.id === e.pack);
    check(!!p && p.purchasable === false, `パック ${e.pack} は packs.json に無いか、売るパックです`);
    check(['tank', 'attack', 'special'].includes(e.style), `パック ${e.pack} の style が不正です`);
    let n = 0;
    for (const [id, k] of e.deck) {
      check(!!cardById(id) && Number.isInteger(k) && k > 0, `パック ${e.pack} のデッキの ${id} が不正です`);
      n += k;
    }
    check(n === 15, `パック ${e.pack} のデッキが15枚ではありません（${n}枚）`);
  }
  return d;
}

export const EVENT: EventData = parseEventData(raw);

/** メニューにポップを出すか（イベントを出していて、まだ挑戦していない） */
export function eventOpen(save: Pick<SaveData, 'eventPlayed'>, ev: EventData = EVENT): boolean {
  return ev.enabled && save.eventPlayed !== ev.id;
}

export function eventPack(id: string): PackDef | undefined {
  return PACK_DATA.packs.find((p) => p.id === id);
}

export function eventEntry(packId: string, ev: EventData = EVENT): EventPackEntry | undefined {
  return ev.packs.find((e) => e.pack === packId);
}

/** 敵のデッキ（カードNo の15枚。挑む前には画面に出さない） */
export function eventDeck(packId: string, ev: EventData = EVENT): number[] {
  const e = eventEntry(packId, ev);
  if (!e) throw new Error(`イベントのパック ${packId} がありません`);
  return e.deck.flatMap(([id, n]) => Array<number>(n).fill(cardById(id)!.no));
}

/** 挑戦を使ったことにする（対戦が始まる時に、同じ保存で） */
export function markEventPlayed(draft: Pick<SaveData, 'eventPlayed'>, ev: EventData = EVENT): void {
  draft.eventPlayed = ev.id;
}

/** 勝った時の袋を引く（保存はしない） */
export function drawEventBags(packId: string, rand: Rand, ev: EventData = EVENT): Bag[] {
  const p = eventPack(packId);
  if (!p) throw new Error(`イベントのパック ${packId} がありません`);
  return drawBags(p, ev.bags, rand);
}

/** 勝った時：引いた袋のカードを所持数に足す（コインは無し。もっている パックには入れない） */
export function applyEventWin(draft: Pick<SaveData, 'collection'>, bags: Bag[]): PullResult[] {
  return applyBags(draft, bags);
}
