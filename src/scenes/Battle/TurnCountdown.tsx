import { useT } from '../../i18n/useT';
import type { CountdownMark } from './useTurnTimer';

/**
 * 操作の制限時間の残り（企画者の指示）：画面のまん中に大きな手描きのペン文字。出た瞬間がいちばん目立ち、静かに消える。
 * 少し透ける（不透明度 0.7）。押す所の じゃまをしない（pointer-events: none）。演出を少なくする設定でも出す（動きだけ少なく）
 */
export function TurnCountdown({ mark }: { mark: CountdownMark | null }) {
  const tr = useT();
  if (!mark) return null;
  return (
    <div className="turn-countdown" aria-live="polite" data-testid="turn-countdown">
      <span key={mark.id} className={`turn-countdown__num${mark.n <= 5 ? ' is-last' : ''}`} data-n={mark.n}>
        {tr.battle.countdown(mark.n, mark.first)}
      </span>
    </div>
  );
}
