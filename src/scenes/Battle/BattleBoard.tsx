import { useEffect, useRef, useState, type ReactNode } from 'react';
import { isCardHidden, isHandHidden } from '../../battle/spectate';
import type { BattleMode } from '../../battle/setup';
import type { Action, GameState, Side } from '../../engine/types';
import { BattleCard, CARD_SIZE } from '../../ui/card/BattleCard';
import { CardBack } from '../../ui/card/CardBack';
import { DrawTags, LastingTable } from '../../ui/card/LastingMarks';
import { DiceDoodle, StarDoodle } from '../../ui/common/Doodles';
import { RoughBox } from '../../ui/rough/RoughBox';
import { RoughButton } from '../../ui/rough/RoughButton';
import { tiltStyle } from '../../ui/rough/seed';
import { drawCounterText } from './battleText';
import { useCardGesture } from './useCardGesture';
import { useT } from '../../i18n/useT';
import { TrophyRow } from '../../ui/common/TrophyRow';
import type { PlayerBadge } from '../../ui/common/trophyBadge';

export type BoardSel = { uid: string };

type Props = {
  view: GameState;
  me: Side;
  names: Record<Side, string>;
  /** レート対戦：両者のレートとトロフィあげの数（v2.2。名前の欄に出す） */
  badges?: Record<Side, PlayerBadge>;
  mode: BattleMode;
  canAct: boolean;
  /** 自分が決める番か（違えば自分の手札・場をえんぴつ色に） */
  myDecision: boolean;
  busy: boolean;
  legal: Action[];
  selected: BoardSel | null;
  targets: Map<string, Action>;
  marked: { uid: string; move: number } | null;
  logLines: string[];
  logOpen: boolean;
  idleSince: number;
  onToggleLog: () => void;
  onOpenMenu: () => void;
  onTapCard: (uid: string) => void;
  onTapZone: (key: string) => void;
  onLongPress: (uid: string) => void;
  onDrop: (uid: string, key: string | null) => void;
  onSelect: (sel: BoardSel | null) => void;
  onPerform: (a: Action) => void;
  onEndTurn: () => void;
};

const other = (s: Side): Side => (s === 'p1' ? 'p2' : 'p1');

/** 対戦画面のレイアウト（SPEC §8-1） */
export function BattleBoard(p: Props) {
  const { view, me } = p;
  const tr = useT();
  const opp = other(me);
  const [drag, setDrag] = useState<{ uid: string; x: number; y: number; w: number; h: number } | null>(null);
  const boardRef = useRef<HTMLDivElement>(null);

  const sources = new Set(p.legal.map((a) => ('uid' in a ? a.uid : 'benchUid' in a ? a.benchUid : '')));
  /**
   * ドラッグできるカード：出来る操作があるカード。自分のメインの番は、手札とベンチのカードも
   * （出したばかりで交代できない・重ねがけ禁止などでも、落とした所で理由の一言を出すため）
   */
  const myMain = p.canAct && view.phase === 'main' && view.currentPlayer === me;
  const draggable = (uid: string) =>
    (p.canAct && p.legal.some((a) => (a.type === 'PLACE_BENCH' || a.type === 'USE_ITEM' || a.type === 'SWAP' || a.type === 'SETUP_ACTIVE') && ('uid' in a ? a.uid === uid : a.benchUid === uid))) ||
    (myMain && (view.players[me].hand.includes(uid) || view.players[me].bench.includes(uid)));

  const toStage = (clientX: number, clientY: number) => {
    const r = boardRef.current!.getBoundingClientRect();
    const s = r.width / 1280;
    return { x: (clientX - r.left) / s, y: (clientY - r.top) / s };
  };

  const gesture = useCardGesture({
    onTap: p.onTapCard,
    onLongPress: p.onLongPress,
    canDrag: draggable,
    onDragStart: (uid, el) => {
      p.onSelect({ uid });
      const r = el.getBoundingClientRect();
      const b = boardRef.current!.getBoundingClientRect();
      const s = b.width / 1280;
      setDrag({ uid, x: (r.left - b.left) / s + r.width / s / 2, y: (r.top - b.top) / s + r.height / s / 2, w: el.offsetWidth, h: el.offsetHeight });
    },
    onDragMove: (info) => {
      const pt = toStage(info.clientX, info.clientY);
      setDrag((d) => (d ? { ...d, x: pt.x, y: pt.y } : d));
    },
    onDrop: (uid, key) => {
      setDrag(null);
      p.onDrop(uid, key);
    },
  });

  /** 黄色く光らせるか：選択中なら行き先、選んでいなければ操作できるカード */
  const isTarget = (key: string) => p.targets.has(key);
  const glow = (uid: string) => (p.selected ? isTarget(`card:${uid}`) : sources.has(uid));
  /** 手札のアイテムを選んでいる時、使えない自分のおてあげは えんぴつ色にする（SPEC §4-7） */
  const selItem = !!p.selected && view.players[me].hand.includes(p.selected.uid) && view.cardDefs[view.cards[p.selected.uid].no].kind === 'item';

  const renderCard = (uid: string, size: 'active' | 'bench' | 'hand', onField: boolean, extra?: { dropKey?: string; faceDown?: boolean }) => {
    const card = view.cards[uid];
    const def = view.cardDefs[card.no];
    const { w, h } = CARD_SIZE[size];
    if (extra?.faceDown) return <CardBack key={uid} seed={`back-${uid}`} width={w} height={h} />;
    // 裏向きでベンチに出したおてあげ（シノビ。ミニアップデート①）：相手と観戦には裏だけ（名前・HP も見せない）
    if (isCardHidden(p.mode, card, me)) {
      return (
        <div key={uid} className={`battle-card battle-card--${size} battle-card--hidden`} style={{ width: w, height: h }} data-uid={uid} data-drop={extra?.dropKey ?? `card:${uid}`} data-testid="hidden-card">
          <CardBack seed={`hidden-${uid}`} width={w} height={h} />
        </div>
      );
    }
    const mine = card.owner === me;
    const isActiveTarget = size === 'active' && isTarget(`active:${me}`) && mine;
    return (
      <BattleCard
        key={uid}
        def={def}
        card={card}
        size={size}
        view={view}
        onField={onField}
        preview={onField && size === 'active' && view.phase === 'main' && view.currentPlayer === card.owner}
        highlight={glow(uid) || isActiveTarget}
        selected={p.selected?.uid === uid}
        dim={mine && (!p.myDecision || (size === 'hand' && p.canAct && !sources.has(uid) && !p.selected) || (onField && selItem && !glow(uid)))}
        markedMove={p.marked?.uid === uid ? p.marked.move : null}
        data-drop={extra?.dropKey ?? `card:${uid}`}
        className={drag?.uid === uid ? 'is-dragging' : ''}
        {...gesture(uid)}
      />
    );
  };

  /** バトル場の枠（空・裏向き・カード） */
  const activeSlot = (side: Side) => {
    const ps = view.players[side];
    const key = `active:${side}`;
    const setupHidden = ps.active === null && ps.setupChoice !== null;
    const isDrop = side === me && isTarget(key);
    return (
      <div className={`battle-slot battle-slot--active battle-slot--${side === me ? 'me' : 'opp'} ${isDrop ? 'is-drop' : ''}`} data-zone={`${side}-active`} data-drop={key} onClick={() => ps.active === null && p.onTapZone(key)}>
        {ps.active ? (
          <div className={`battle-idle ${side === me ? '' : 'battle-idle--opp'}`}>{renderCard(ps.active, 'active', true, { dropKey: key })}</div>
        ) : setupHidden ? (
          <CardBack seed={`setup-${side}`} width={150} height={210} />
        ) : (
          <span className="battle-slot__label pencil">{side === me && view.phase === 'setup' ? tr.battle.slotHere : tr.battle.slotActive}</span>
        )}
      </div>
    );
  };

  const benchSlot = (side: Side, i: number) => {
    const ps = view.players[side];
    const uid = ps.bench[i];
    const key = `bench-empty:${side}`;
    const isDrop = !uid && side === me && isTarget(key);
    return (
      <div className={`battle-slot battle-slot--bench battle-slot--bench${i} battle-slot--${side === me ? 'me' : 'opp'} ${isDrop ? 'is-drop' : ''}`} data-zone={`${side}-bench-${i}`} data-drop={uid ? undefined : key} onClick={() => !uid && p.onTapZone(key)}>
        {uid ? renderCard(uid, 'bench', true) : <span className="battle-slot__label pencil">{tr.battle.slotBench}</span>}
      </div>
    );
  };

  const pile = (side: Side, kind: 'deck' | 'discard') => {
    const ps = view.players[side];
    const n = kind === 'deck' ? ps.deck.length : ps.discard.length;
    const top = kind === 'discard' ? ps.discard[ps.discard.length - 1] : undefined;
    return (
      <div className={`battle-pile battle-pile--${kind} battle-pile--${side === me ? 'me' : 'opp'}`} data-zone={`${side}-${kind}`}>
        {kind === 'deck' ? (
          n > 0 ? <CardBack seed={`deck-${side}`} width={84} height={118} /> : <span className="battle-pile__empty" />
        ) : top ? (
          <div className="battle-pile__top">
            <span className="battle-pile__top-name">{view.cardDefs[view.cards[top].no].name}</span>
          </div>
        ) : (
          <span className="battle-pile__empty" />
        )}
        {kind === 'deck' && <DrawTags view={view} side={side} />}
        <span className="battle-pile__label">
          {kind === 'deck' ? tr.battle.deck : tr.battle.discard} <b className="num">{n}</b>
        </span>
      </div>
    );
  };

  const stars = (side: Side) => {
    const need = view.rules[side].koToWin;
    const got = view.players[side].koCount;
    return (
      <span className="battle-stars" data-zone={`${side}-stars`} aria-label={tr.battle.koAria(got)}>
        {Array.from({ length: need }, (_, i) => (
          <StarDoodle key={i} seed={`star-${side}-${i}`} size={26} className={`battle-star ${i < got ? 'is-on' : ''}`} />
        ))}
      </span>
    );
  };

  const myPs = view.players[me];
  const oppPs = view.players[opp];
  const myTurn = view.phase === 'main' && view.currentPlayer === me;
  const draw = drawCounterText(view, me);
  // 先攻の1ターン目は攻撃できない（SPEC §4-4・v2.0）
  const firstTurn = view.rules[me].firstPlayerFirstTurnNoAttack && view.firstPlayer === me && myPs.turnCount === 1 && view.phase === 'main';
  const endLabel = firstTurn ? (
    <>
      {tr.battle.endTurn}
      <br />
      <small className="battle-end__first">{tr.battle.firstTurnNote}</small>
    </>
  ) : myPs.swappedThisTurn ? (
    <>
      {tr.battle.endTurn}
      <br />
      <small>{tr.battle.noAttack}</small>
    </>
  ) : (
    <>
      {tr.battle.endTurnAttack1}
      <br />
      {tr.battle.endTurnAttack2}
    </>
  );
  const endLegal = p.legal.some((a) => a.type === 'END_TURN');
  const hand = myPs.hand.filter((u) => u !== myPs.setupChoice);
  // 準備で裏向きに置いたカードは、もう手札に数えない
  const oppHand = oppPs.hand.filter((u) => u !== oppPs.setupChoice);
  const selectedActions = p.selected ? p.legal.filter((a) => ('uid' in a ? a.uid : 'benchUid' in a ? a.benchUid : null) === p.selected!.uid) : [];

  return (
    <div className="battle-board" ref={boardRef} data-state={boardState(view.phase, p.canAct, p.busy)}>
      {/* ---------------- 上：あいて ---------------- */}
      <div className="battle-top">
        <RoughBox seed={`name-${opp}`} className="battle-name battle-name--opp" radius={10}>
          <span className="tilt" style={tiltStyle(`name-${opp}`)}>
            {p.names[opp]}
          </span>
          {p.badges && <NameBadge badge={p.badges[opp]} side="opp" />}
        </RoughBox>
        <span className="battle-top__item">
          {tr.battle.ko} {stars(opp)}
        </span>
        <span className="battle-top__item" data-zone={`${opp}-hand`}>
          {tr.battle.hand}
          <span className="battle-top__backs">
            {oppHand.map((u) => (
              <span key={u} className="battle-top__back" />
            ))}
          </span>
          <b className="num">{oppHand.length}</b>
        </span>
        <span className="battle-top__item">
          {tr.battle.deck} <b className="num">{oppPs.deck.length}</b>
        </span>
        <span className="battle-top__item">
          {tr.battle.discard} <b className="num">{oppPs.discard.length}</b>
        </span>
        <div className="battle-top__buttons">
          <RoughButton seed="log-btn" className="battle-top__btn" highlight={p.logOpen} onClick={p.onToggleLog} ariaLabel={tr.battle.logAria}>
            {tr.battle.logButton}
          </RoughButton>
          <RoughButton seed="gear-btn" className="battle-top__btn battle-top__btn--gear" onClick={p.onOpenMenu} ariaLabel={tr.battle.menuAria}>
            ⚙
          </RoughButton>
        </div>
      </div>

      {/* 相手の番の間は、画面上部に「あいての ターン」バナー（§8-3） */}
      {view.phase === 'main' && view.currentPlayer === opp && <div className="battle-opp-banner">{tr.battle.oppBanner}</div>}

      {/* ---------------- あいての場 ---------------- */}
      {benchSlot(opp, 0)}
      {activeSlot(opp)}
      {/* バトル場のおてあげが変わったら作り直す（「+N」の窓を閉じる） */}
      <LastingTable key={`lt-${opp}-${view.players[opp].active ?? ''}`} view={view} side={opp} mine={false} />
      {benchSlot(opp, 1)}
      {pile(opp, 'deck')}
      {pile(opp, 'discard')}

      {/* ---------------- まんなか ---------------- */}
      <div className="battle-fold" aria-hidden />
      <div className={`battle-turn ${view.phase === 'setup' || view.phase === 'over' ? '' : view.currentPlayer === me ? 'is-me' : 'is-opp'}`}>
        {view.phase === 'setup'
          ? tr.battle.phaseSetup
          : view.phase === 'over'
            ? tr.battle.phaseOver
            : view.currentPlayer === me
              ? tr.battle.myTurn
              : tr.battle.oppTurn}
      </div>
      <div className="battle-dice" data-zone="dice" aria-hidden>
        <DiceDoodle seed="dice-home" size={40} face={5} className="battle-dice__icon" />
        <span className="pencil">{tr.battle.diceZone}</span>
        {/* しょくけん（ミニアップデート①）を使ったターン：このターンの目が決まっている印 */}
        {view.phase === 'main' && view.players[view.currentPlayer].forcedDie !== null && (
          <em className="battle-dice__forced red-pen" data-testid="die-forced">
            {tr.battle.dieForcedMark(view.players[view.currentPlayer].forcedDie!)}
          </em>
        )}
      </div>
      <div className={`battle-draw ${draw.soon ? 'is-soon' : ''}`}>{draw.text}</div>

      {/* ---------------- じぶんの場 ---------------- */}
      {benchSlot(me, 0)}
      {activeSlot(me)}
      <LastingTable key={`lt-${me}-${view.players[me].active ?? ''}`} view={view} side={me} mine />
      {benchSlot(me, 1)}
      {pile(me, 'deck')}
      {pile(me, 'discard')}

      {/* ---------------- 下：じぶん ---------------- */}
      <div className="battle-me">
        <RoughBox seed={`name-${me}`} className="battle-name battle-name--me" radius={10}>
          <span className="tilt" style={tiltStyle(`name-${me}`)}>
            {p.names[me]}
          </span>
          {p.badges && <NameBadge badge={p.badges[me]} side="me" />}
        </RoughBox>
        <span className="battle-me__stars">
          {tr.battle.ko} {stars(me)}
        </span>
      </div>

      <div className="battle-hand" data-zone={`${me}-hand`}>
        {hand.map((uid, i) => {
          const n = hand.length;
          const spread = Math.min(92, 600 / Math.max(1, n));
          const off = i - (n - 1) / 2;
          return (
            <div
              key={uid}
              className={`battle-hand__slot ${p.selected?.uid === uid ? 'is-lifted' : ''}`}
              style={{ left: 640 + off * spread - 55, rotate: `${off * 4}deg`, top: Math.abs(off) * Math.abs(off) * 1.4, zIndex: i + 1 }}
            >
              {renderCard(uid, 'hand', false, isHandHidden(p.mode, me, me) ? { faceDown: true } : undefined)}
            </div>
          );
        })}
      </div>

      {/* 選んでいる時の操作ボタン（タップ2回の操作） */}
      {p.selected && selectedActions.length > 0 && (
        <div className="battle-actionbar">
          {selectedActions.some((a) => a.type === 'PLACE_BENCH') && (
            <RoughButton seed="act-bench" highlight onClick={() => p.onPerform(selectedActions.find((a) => a.type === 'PLACE_BENCH')!)}>
              {tr.battle.toBench}
            </RoughButton>
          )}
          {selectedActions.some((a) => a.type === 'SETUP_ACTIVE') && (
            <RoughButton seed="act-setup" highlight onClick={() => p.onPerform(selectedActions.find((a) => a.type === 'SETUP_ACTIVE')!)}>
              {tr.battle.toActive}
            </RoughButton>
          )}
          {selectedActions.some((a) => a.type === 'SWAP') && (
            <RoughButton seed="act-swap" highlight onClick={() => p.onPerform(selectedActions.find((a) => a.type === 'SWAP')!)}>
              {tr.battle.swap}
            </RoughButton>
          )}
          {selectedActions.some((a) => a.type === 'USE_ITEM' && a.targetUid === undefined) && (
            <RoughButton seed="act-use" highlight onClick={() => p.onPerform(selectedActions.find((a) => a.type === 'USE_ITEM' && a.targetUid === undefined)!)}>
              {tr.battle.useSelf}
            </RoughButton>
          )}
          {selectedActions.some((a) => a.type === 'USE_ITEM' && a.targetUid !== undefined) && <span className="battle-actionbar__note">{tr.battle.chooseTarget}</span>}
          <RoughButton seed="act-cancel" onClick={() => p.onSelect(null)}>
            {tr.common.cancel}
          </RoughButton>
        </div>
      )}

      <EndTurnButton label={endLabel} active={endLegal} myTurn={myTurn && p.canAct} idleSince={p.idleSince} onClick={p.onEndTurn} />

      {/* くりだし・準備の案内 */}
      {view.phase === 'promote' && view.pendingPromote.includes(me) && p.legal.some((a) => a.type === 'PROMOTE') && (
        <div className="battle-prompt">{tr.battle.promptPromote}</div>
      )}
      {view.phase === 'setup' && myPs.setupChoice === null && p.legal.some((a) => a.type === 'SETUP_ACTIVE') && (
        <div className="battle-prompt">{tr.battle.promptSetup}</div>
      )}
      {view.phase === 'setup' && p.mode !== 'spectate' && myPs.setupChoice !== null && oppPs.setupChoice === null && (
        <div className="battle-prompt battle-prompt--wait">{tr.battle.promptWait}</div>
      )}

      {/* ログ（余白メモ） */}
      {p.logOpen && (
        <div className="battle-log">
          <div className="battle-log__title">{tr.battle.logTitle}</div>
          <ul className="battle-log__list">
            {p.logLines.map((l, i) => (
              <li key={p.logLines.length - i}>{l}</li>
            ))}
          </ul>
        </div>
      )}

      {/* 選んだカードの拡大表示（小さい画面だけ CSS で出す） */}
      {p.selected && view.cards[p.selected.uid] && (
        <div className="battle-preview" aria-hidden>
          <BattleCard
            def={view.cardDefs[view.cards[p.selected.uid].no]}
            card={view.cards[p.selected.uid]}
            size="hand"
            view={view}
            onField={myPs.bench.includes(p.selected.uid)}
          />
        </div>
      )}

      {/* ドラッグ中のカード */}
      {drag && (
        <div className="battle-ghost" style={{ left: drag.x - drag.w / 2, top: drag.y - drag.h / 2, width: drag.w, height: drag.h }}>
          {(() => {
            const card = view.cards[drag.uid];
            const def = view.cardDefs[card.no];
            const size = myPs.bench.includes(drag.uid) ? 'bench' : 'hand';
            return <BattleCard def={def} card={card} size={size} view={view} onField={size === 'bench'} selected />;
          })()}
        </div>
      )}
    </div>
  );
}

/** ターンおわりボタン。10秒操作が無いと軽く揺れて促す（SPEC §9-3） */
function EndTurnButton({ label, active, myTurn, idleSince, onClick }: { label: ReactNode; active: boolean; myTurn: boolean; idleSince: number; onClick: () => void }) {
  const [nudge, setNudge] = useState(false);
  useEffect(() => {
    setNudge(false);
    if (!myTurn) return;
    const id = window.setTimeout(() => setNudge(true), 10000);
    return () => window.clearTimeout(id);
  }, [myTurn, idleSince]);
  return (
    <div className={`battle-end ${nudge ? 'is-nudge' : ''}`}>
      <RoughButton seed="end-turn" className="battle-end__btn" disabled={!active} highlight={active} strokeWidth={3} onClick={onClick} onDisabledClick={onClick}>
        {label}
      </RoughButton>
    </div>
  );
}

/**
 * 対戦画面の いまの状態（画面には出さない。確認用の自動操作が「演出が終わったか」「自分の番か」を知るための目印）
 * over＝決着／busy＝演出中／wait＝相手の番・相手を待っている／mine＝自分が操作できる
 */
function boardState(phase: string, canAct: boolean, busy: boolean): 'over' | 'busy' | 'wait' | 'mine' {
  if (phase === 'over') return 'over';
  if (busy) return 'busy';
  return canAct ? 'mine' : 'wait';
}

/** 名前の横の、レートとトロフィあげの数（v2.2。レート対戦だけ） */
function NameBadge({ badge, side }: { badge: PlayerBadge | undefined; side: 'me' | 'opp' }) {
  const tr = useT();
  if (!badge) return null;
  return (
    <span className="battle-name__badge" data-testid={`name-badge-${side}`}>
      <span className="battle-name__rate num">{tr.battle.nameRate(badge.rate)}</span>
      <TrophyRow count={badge.trophies} />
    </span>
  );
}
