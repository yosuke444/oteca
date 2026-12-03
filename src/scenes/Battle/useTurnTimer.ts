import { type MutableRefObject, useEffect, useRef, useState } from 'react';
import type { BattleSetup } from '../../battle/setup';
import { TurnClock, crossedMark, timerSlots, turnTimerEnabled } from '../../battle/turnTimer';
import type { Match } from '../../controllers/match';
import type { Action, Side } from '../../engine/types';
import { currentOnline } from '../../net/online';

/** 画面のまん中に出す数字（id が変わるたびに出し直す） */
export type CountdownMark = { n: number; first: boolean; id: number };

/** 数え直す間隔 */
const TICK_MS = 100;
/** 残り時間を相手に知らせ直す間隔（数え始め・止めた・続けた時は すぐ） */
const RESEND_MS = 2000;

/**
 * 操作の制限時間（企画者の指示。フレンド対戦・レート対戦だけ）。
 * - 自分が操作する番：演出が終わって操作できる間だけ減らす（演出の間は止める）。0 になったら、時間切れの操作を ふつうの操作として出す
 *   （自分の端末だけが出す。相手の端末は届いた操作を通すだけ＝両方で同じ結果・二重にならない）
 * - 残り時間は相手にも知らせる（clock。見せるためだけ）。相手の番の数字は、それをもとに出す（2つの画面の数字の時刻がそろう）
 * - 相手の通信が切れている間は、相手の番の数字を止める（切れた時の決まり＝30秒で切れた方の負け は今までどおり）
 */
export function useTurnTimer(setup: BattleSetup, matchRef: MutableRefObject<Match | null>, matchId: number, busy: boolean, submit: (a: Action) => void): CountdownMark | null {
  const [mark, setMark] = useState<CountdownMark | null>(null);
  const busyRef = useRef(busy);
  busyRef.current = busy;
  const submitRef = useRef(submit);
  submitRef.current = submit;

  useEffect(() => {
    if (!turnTimerEnabled(setup) || matchId === 0) return;
    const link = currentOnline();
    const match = matchRef.current;
    if (!link || !match) return;
    const me: Side = setup.me;
    const rules = match.state.rules[me];
    const total = rules.turnSeconds * 1000;
    const marks = rules.countdownMarks;
    const first = Math.max(...marks);
    const clock = new TurnClock(me, total, RESEND_MS);
    let opp: { key: string; left: number; running: boolean; at: number } | null = null;
    let shown = { key: '', ms: Infinity };
    let seq = 0;
    let last = performance.now();
    const offClock = link.on('clock', (c) => {
      opp = { ...c, at: performance.now() };
    });

    const tick = () => {
      const now = performance.now();
      const dt = now - last;
      last = now;
      const s = match.state;
      // 演出が終わって、自分が操作できる間だけ減らす
      const r = clock.step(s, match.idle && !busyRef.current, dt, now, setup.seed, match.log.length);
      if (r.send) link.session.sendClock(r.send.key, r.send.left, r.send.running);
      if (r.action) submitRef.current(r.action);
      let showKey: string | null = null;
      let showMs = 0;
      if (r.mine) {
        showKey = r.mine.key;
        showMs = r.mine.left;
      } else {
        const o = timerSlots(s).find((x) => x.side !== me);
        const o2 = opp as { key: string; left: number; running: boolean; at: number } | null;
        if (o && o2 && o2.key === o.key) {
          // 相手の通信が切れている間は止める
          const live = o2.running && link.session.connection === 'ok';
          showKey = o.key;
          showMs = live ? o2.left - (now - o2.at) : o2.left;
          if (!live) opp = { ...o2, left: showMs, at: now };
        }
      }
      if (showKey !== null) {
        const before = shown.key === showKey ? shown.ms : total + 1;
        const m = crossedMark(before, showMs, marks);
        if (m !== null) setMark({ n: m, first: m === first, id: ++seq });
        shown = { key: showKey, ms: showMs };
      }
    };
    const id = window.setInterval(tick, TICK_MS);
    return () => {
      window.clearInterval(id);
      offClock();
    };
  }, [matchId]);

  return mark;
}
