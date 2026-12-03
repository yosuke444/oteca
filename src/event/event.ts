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
 * サーバーは使わない（オフラインでも遊べる）。開始・終了の日時（startAt・endAt）だけは、メニューでサーバーの時刻と比べる（src/online/serverClock.ts。つながらない時は端末の時計）。
 */

export type EventStyle = 'tank' | 'attack' | 'special';
export type EventPackEntry = { pack: string; style: EventStyle; deck: [string, number][] };
/** startAt・endAt：開始・終了の日時（ISO の文字。日本時間 +09:00）。startMs・endMs は読みこんだ時に足す */
export type EventData = { version: number; enabled: boolean; startAt: string; endAt: string; startMs: number; endMs: number; id: string; cpuLevel: CpuLevel; bags: number; packs: EventPackEntry[] };

export function parseEventData(data: unknown): EventData {
  const d = data as EventData;
  const check = (ok: boolean, msg: string) => {
    if (!ok) throw new Error(`event.json: ${msg}`);
  };
  check(typeof d?.version === 'number' && typeof d.enabled === 'boolean', 'version・enabled が不正です');
  const ms = (v: unknown) => (typeof v === 'string' && /T\d\d:\d\d(:\d\d)?(Z|[+-]\d\d:\d\d)$/.test(v) ? Date.parse(v) : NaN);
  const startMs = ms(d.startAt);
  const endMs = ms(d.endAt);
  check(Number.isFinite(startMs) && Number.isFinite(endMs), 'startAt・endAt は 2026-12-08T15:30:00+09:00 の形にしてください（時差を付ける）');
  check(startMs < endMs, 'endAt は startAt より後にしてください');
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
  return { ...d, startMs, endMs };
}

export const EVENT: EventData = parseEventData(raw);

/** メニューにポップを出すか（イベントを出していて、まだ挑戦していない）。日時は見ない（日時は eventPhase。イベントの画面は日時を見ない） */
export function eventOpen(save: Pick<SaveData, 'eventPlayed'>, ev: EventData = EVENT): boolean {
  return ev.enabled && save.eventPlayed !== ev.id;
}

/** 開始前・開催中・終了後（now はサーバーの時刻。src/online/serverClock.ts の serverNow） */
export type EventPhase = 'before' | 'open' | 'after';
export function eventPhase(now: number, ev: EventData = EVENT): EventPhase {
  return now < ev.startMs ? 'before' : now < ev.endMs ? 'open' : 'after';
}

/** 次に phase が変わる時刻（変わらない時は null） */
export function nextPhaseAt(now: number, ev: EventData = EVENT): number | null {
  return now < ev.startMs ? ev.startMs : now < ev.endMs ? ev.endMs : null;
}

/** 日本時間の 年・月・日・時:分（端末のタイムゾーンによらない） */
export function jstParts(ms: number): { y: number; m: number; d: number; hm: string } {
  const t = new Date(ms + 9 * 3600 * 1000);
  const hm = `${t.getUTCHours()}:${String(t.getUTCMinutes()).padStart(2, '0')}`;
  return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate(), hm };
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
