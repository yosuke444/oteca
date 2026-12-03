import { CPU_LEVELS, type CpuLevel } from '../cpu/brains';
import { DAILY } from '../daily/daily';
import { ECONOMY } from '../economy/rewards';
import { DEFAULT_RULES } from '../engine/rules';
import { DRAW } from '../gacha/gacha';
import { DECK_SLOTS } from '../save/saveData';
import { STORY } from '../story/story';
import { TRADE_MAX_CARDS, TRADE_MAX_KINDS } from '../trade/trade';
import { RANKING, RATING } from '../config/rating';
import { ROOM_MAX } from '../net/session';

/**
 * 「このモードの せつめい」（SPEC §7 共通・UPDATE_v2_1 §5）に出す数。
 * 文は辞書（guide）にあり、数はここで各データ（economy.json・packs.json・story.json・daily.json・RuleSet・rating.ts）から集める。
 * 数値を変えても、説明の文が自動でそろう。
 */

/** 説明を付けるモード */
export const GUIDE_MODES = ['online', 'cpu', 'story', 'gacha', 'deck', 'trade', 'daily', 'ranking'] as const;
export type GuideMode = (typeof GUIDE_MODES)[number];

/** % の文字（小数1けたまで） */
const pct = (p: number) => String(Math.round(p * 1000) / 10);

export type GuideNumbers = ReturnType<typeof guideNumbers>;

/** 説明に入れる、ほかの辞書の言葉（CPU の強さの名前と一言・ミッションの文。ModeGuide が今の言語の辞書から作る） */
export type GuideWords = {
  levels: Record<CpuLevel, string>;
  levelNotes: Record<CpuLevel, string>;
  /** daily.missions と同じ順のミッションの文（目標の数入り） */
  missions: string[];
};

/** 数字を出す時刻の書き方（例 15・10・5〜1。続いている所は〜でまとめる） */
function marksText(marks: readonly number[]): string {
  const xs = [...marks].sort((a, b) => b - a);
  const out: string[] = [];
  for (let i = 0; i < xs.length; ) {
    let j = i;
    while (j + 1 < xs.length && xs[j + 1] === xs[j] - 1) j++;
    out.push(j - i >= 2 ? `${xs[i]}〜${xs[j]}` : xs.slice(i, j + 1).join('・'));
    i = j + 1;
  }
  return out.join('・');
}

export function guideNumbers() {
  const offers = DRAW.offers;
  return {
    online: {
      friend: ECONOMY.onlineReward.friend,
      rate: ECONOMY.onlineReward.rate,
      dailyLimit: ECONOMY.dailyRewardLimit,
      minTurns: ECONOMY.minTurnsEach,
      rateStart: RATING.initial,
      roomMax: ROOM_MAX,
      /** 操作の制限時間（企画者の指示）と、数字を出す時刻（15・10・5〜1） */
      turnSeconds: DEFAULT_RULES.turnSeconds,
      marks: marksText(DEFAULT_RULES.countdownMarks),
    },
    cpu: {
      levels: CPU_LEVELS.map((l: CpuLevel) => ({ level: l, coins: ECONOMY.cpuWinReward[l] })),
      /** コインをもらえる勝ちは1日この回数まで（v2.7） */
      dailyLimit: ECONOMY.cpuDailyLimit,
    },
    story: {
      stages: STORY.stages.length,
      bosses: STORY.stages.filter((s) => s.kind === 'boss').length,
      normalFirst: STORY.rewards.normal.first,
      normalAgain: STORY.rewards.normal.again,
      bossFirst: STORY.rewards.boss.first,
      bossAgain: STORY.rewards.boss.again,
    },
    gacha: {
      offers: offers.map((o) => ({ bags: o.bags, price: o.price, guarantee: o.lastBagSuper })),
      superRate: pct(DRAW.superRate),
      guaranteeBags: DRAW.offers.filter((o) => o.lastBagSuper).map((o) => o.bags),
      superToCoins: DRAW.superToCoins,
    },
    deck: {
      size: DEFAULT_RULES.deckSize,
      superMax: DEFAULT_RULES.superMaxPerDeck,
      slots: DECK_SLOTS,
    },
    trade: { kinds: TRADE_MAX_KINDS, cards: TRADE_MAX_CARDS },
    ranking: { rateStart: RATING.initial, hours: RANKING.batchHoursJst, top: RANKING.top },
    daily: {
      resetHour: DAILY.resetHour,
      pick: DAILY.pick,
      missions: DAILY.missions.map((m) => ({ id: m.id, target: m.target, coins: m.coins })),
      allClearBags: DAILY.allClear.bags,
      allClearCoins: DAILY.allClear.coins,
    },
  };
}
