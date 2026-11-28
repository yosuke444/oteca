import { useState } from 'react';
import type { Action, GameState, Side } from '../../engine/types';
import { useT } from '../../i18n/useT';
import { BattleCard } from '../../ui/card/BattleCard';
import { CardBack } from '../../ui/card/CardBack';
import { Dialog } from '../../ui/common/Dialog';
import { RoughButton } from '../../ui/rough/RoughButton';

/**
 * 「カードを選ぶ」パネル（SPEC §8-2・§4-5 ⑤。v2.0）。
 * 手札を捨てる・山札から選ぶ（ひきかえカード）・ベンチの誰と交代するか を、同じ部品で選ぶ。
 * 山札は順番が分からないよう、カードNo の順に並べる。
 * 山札から選ぶ時は、選べないカード（スーパーおてあげ。v2.4）も灰色で見せ、押すと「スーパーおてあげ は えらべません」。
 */
export function ChoosePanel({ view, me, onSubmit, onDetail }: { view: GameState; me: Side; onSubmit: (a: Action) => void; onDetail: (uid: string) => void }) {
  const tr = useT();
  const pc = view.pendingChoice;
  const [picked, setPicked] = useState<string[]>([]);
  const [warn, setWarn] = useState(0);
  if (!pc || pc.player !== me) return null;
  const need = Math.min(pc.count, pc.options.length);
  // 山札から選ぶ時は、山札のカードを全部（選べないものも）No の順に
  const shown = pc.kind === 'search' ? [...view.players[me].deck].sort((a, b) => view.cards[a].no - view.cards[b].no || (a < b ? -1 : 1)) : pc.options;
  const hasLocked = shown.some((u) => !pc.options.includes(u));
  const C = tr.battle.choose;
  const title =
    pc.kind === 'discard'
      ? C.discard(need)
      : pc.kind === 'search'
        ? C.search(need)
        : pc.kind === 'benchTarget'
          ? C.benchTarget(pc.amount ?? 0)
          : pc.kind === 'recycle'
            ? C.recycle
            : pc.kind === 'hiddenBench'
              ? C.hiddenBench
              : C.switch;
  // 相手の裏向きのおてあげ（シノビ。ミニアップデート①）は、選ぶ時も裏のまま
  const hidden = (uid: string) => view.cards[uid].owner !== me && view.cards[uid].faceDown !== null;
  const toggle = (uid: string) =>
    setPicked((cur) => (cur.includes(uid) ? cur.filter((u) => u !== uid) : need === 1 ? [uid] : cur.length < need ? [...cur, uid] : cur));
  return (
    <Dialog
      seed={`choose-${pc.kind}`}
      title={title}
      width={1060}
      actions={
        <>
          <span className="choose-panel__count num">{tr.battle.choose.picked(picked.length, need)}</span>
          <RoughButton
            seed="choose-ok"
            highlight={picked.length === need}
            disabled={picked.length !== need}
            onClick={() => onSubmit({ type: 'CHOOSE', player: me, uids: picked })}
          >
            {tr.battle.choose.ok}
          </RoughButton>
        </>
      }
    >
      <div className={`choose-panel choose-panel--${pc.kind}`} data-testid="choose-panel">
        {shown.map((uid) => {
          const card = view.cards[uid];
          const def = view.cardDefs[card.no];
          const on = picked.includes(uid);
          const locked = !pc.options.includes(uid);
          return (
            <button
              key={uid}
              type="button"
              className={`choose-panel__card ${on ? 'is-picked' : ''} ${locked ? 'is-locked' : ''}`}
              aria-pressed={on}
              aria-disabled={locked}
              data-testid={locked ? 'choose-locked' : 'choose-card'}
              onClick={() => (locked ? setWarn((n) => n + 1) : toggle(uid))}
              onContextMenu={(e) => {
                e.preventDefault();
                if (!hidden(uid)) onDetail(uid);
              }}
            >
              {hidden(uid) ? (
                <span className={`choose-panel__back ${on ? 'is-picked' : ''}`}>
                  <CardBack seed={`choose-back-${uid}`} width={110} height={154} />
                </span>
              ) : (
                <BattleCard def={def} card={card} size="hand" view={view} onField={pc.kind === 'switch' || pc.kind === 'benchTarget'} highlight={on} selected={on} />
              )}
            </button>
          );
        })}
      </div>
      {hasLocked && (
        <p key={warn} className={`choose-panel__warn red-pen ${warn > 0 ? 'is-shake' : ''}`} data-testid="choose-no-super">
          {tr.battle.choose.noSuper}
        </p>
      )}
      {pc.kind === 'search' && <p className="choose-panel__note pencil">{tr.battle.choose.deckNote}</p>}
    </Dialog>
  );
}
