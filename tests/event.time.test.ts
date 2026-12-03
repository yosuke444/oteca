import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EVENT, eventPhase, jstParts, nextPhaseAt, parseEventData } from '../src/event/event';
import { hira } from '../src/i18n/ja-hira';
import { kanji } from '../src/i18n/ja-kanji';
import { debugClockAllowed, resetServerClock, serverClockSynced, serverNow, setDebugNow, syncServerClock } from '../src/online/serverClock';
import raw from '../src/data/event.json';

/** 特別対戦イベントの開始・終了の日時（サーバーの時刻で決める） */

const START = Date.parse('2026-12-08T15:30:00+09:00');
const END = Date.parse('2026-12-11T15:30:00+09:00');
const H = 3600 * 1000;

describe('ET01 日時はイベントのデータ（event.json）', () => {
  it('開始 2026年12月8日 15:30・終了 12月11日 15:30（日本時間）。ちょうど3日間', () => {
    expect(raw.startAt).toBe('2026-12-08T15:30:00+09:00');
    expect(raw.endAt).toBe('2026-12-11T15:30:00+09:00');
    expect([EVENT.startMs, EVENT.endMs]).toEqual([START, END]);
    expect(EVENT.endMs - EVENT.startMs).toBe(72 * H);
  });
  it('時差の無い日時・終わりが始まりより前の日時は、読み込みで止まる', () => {
    expect(() => parseEventData({ ...raw, startAt: '2026-12-08T15:30:00' })).toThrow('startAt');
    expect(() => parseEventData({ ...raw, endAt: undefined })).toThrow('startAt');
    expect(() => parseEventData({ ...raw, endAt: raw.startAt })).toThrow('endAt');
  });
  it('開始前の付箋の文字（端末のタイムゾーンによらず日本時間）', () => {
    expect(jstParts(START)).toEqual({ y: 2026, m: 12, d: 8, hm: '15:30' });
    expect(kanji.event.startsAt(jstParts(EVENT.startMs))).toBe('2026年12月8日 15:30から！');
    expect(hira.event.startsAt(jstParts(EVENT.startMs))).toBe('12がつ 8にち 15:30から！');
    expect(jstParts(Date.parse('2026-12-31T15:05:00Z'))).toEqual({ y: 2027, m: 1, d: 1, hm: '0:05' });
  });
});

describe('ET02 開始前・開催中・終了後', () => {
  it('① 開始前 ② 開始の時刻ちょうどから開催中 ③ 終了の時刻ちょうどから終了後', () => {
    expect(eventPhase(START - 1)).toBe('before');
    expect(eventPhase(START)).toBe('open');
    expect(eventPhase(END - 1)).toBe('open');
    expect(eventPhase(END)).toBe('after');
    expect(eventPhase(END + 365 * 24 * H)).toBe('after');
  });
  it('次に切りかわる時刻', () => {
    expect(nextPhaseAt(START - H)).toBe(START);
    expect(nextPhaseAt(START + H)).toBe(END);
    expect(nextPhaseAt(END)).toBeNull();
  });
});

describe('ET03 時刻はサーバーから（端末の時計を変えても早く入れない）', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date', 'performance', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
    resetServerClock();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    resetServerClock();
  });
  const serverSays = (at: () => number) =>
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        expect(String(url)).toMatch(/\/time$/);
        return new Response(JSON.stringify({ serverNow: at() }), { status: 200 });
      }),
    );

  it('④ 端末の時計が開始より後でも、サーバーの時刻が開始前なら開始前（あとで端末の時計を進めても変わらない）', async () => {
    vi.setSystemTime(START + 24 * H); // 端末の時計は1日進んでいる
    serverSays(() => START - 2 * H);
    expect(await syncServerClock()).toBe(true);
    expect(serverClockSynced()).toBe(true);
    expect(eventPhase(serverNow())).toBe('before');
    // 聞いた後に端末の時計をさらに進めても、サーバーの時刻は動かない
    vi.setSystemTime(END + 24 * H);
    expect(eventPhase(serverNow())).toBe('before');
    expect(Math.abs(serverNow() - (START - 2 * H))).toBeLessThan(1000);
    // 本当に時間が経てば、開催中・終了後になる
    vi.advanceTimersByTime(2 * H);
    expect(eventPhase(serverNow())).toBe('open');
    vi.advanceTimersByTime(72 * H);
    expect(eventPhase(serverNow())).toBe('after');
  });

  it('サーバーにつながらない時だけ、端末の時計を使う', async () => {
    vi.setSystemTime(START + H);
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new Error('offline'))));
    expect(await syncServerClock()).toBe(false);
    expect(serverClockSynced()).toBe(false);
    expect(eventPhase(serverNow())).toBe('open');
    // おかしな答え（古い Worker の 404 など）も、つながらない時と同じ
    vi.stubGlobal('fetch', vi.fn(async () => new Response('not found', { status: 404 })));
    expect(await syncServerClock(true)).toBe(false);
    expect(serverNow()).toBe(Date.now());
  });

  it('前に聞けた時刻は、あとでつながらなくなっても使いつづける', async () => {
    vi.setSystemTime(START + 24 * H);
    serverSays(() => START - H);
    await syncServerClock();
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new Error('offline'))));
    expect(await syncServerClock(true)).toBe(false);
    expect(eventPhase(serverNow())).toBe('before');
  });

  it('時刻を ずらす確かめ用の道具は、テスト・公開用ビルドでは使えない（開発サーバー ＋ ?debug=1 の画面だけ）', () => {
    vi.setSystemTime(START - H);
    expect(debugClockAllowed()).toBe(false);
    setDebugNow(END + H);
    expect(eventPhase(serverNow())).toBe('before');
  });
});
