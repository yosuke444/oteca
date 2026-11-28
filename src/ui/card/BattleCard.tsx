import { useEffect, useRef, useState, type HTMLAttributes } from 'react';
import { damageBase, moveDamage } from '../../engine/effects';
import { healBlocked } from '../../engine';
import type { CardDef, CardInstance, GameState, OtegeCardDef } from '../../engine/types';
import { DiceDoodle, StarDoodle } from '../common/Doodles';
import { Sticky } from '../common/Sticky';
import { RoughBox } from '../rough/RoughBox';
import { RoughHpBar } from '../rough/RoughHpBar';
import { tiltFrom } from '../rough/seed';
import { itemFxKind } from '../../fx/itemFx';
import { CardArt } from './CardArt';
import { local } from '../../i18n';
import { useLang, useT } from '../../i18n/useT';
import { effectLabel, faceLabel, sortedEffects } from './cardText';
import { BenchBomb } from './LastingMarks';
import { FitLine } from './FitLine';
import { FitText, ItemArt, itemArtUrl } from './ItemArt';
import './card.css';

/** 大きさ（SPEC §6-6）：バトル場 150×210／ベンチ 120×168／手札 110×154 */
export const CARD_SIZE = {
  active: { w: 150, h: 210 },
  bench: { w: 120, h: 168 },
  hand: { w: 110, h: 154 },
} as const;

export type CardSize = keyof typeof CARD_SIZE;

export type BattleCardProps = {
  def: CardDef;
  card: CardInstance;
  size: CardSize;
  /** 表示中の状態（取り消し線の数値計算・場の印に使う）。対戦の外（手に入れたカード。v2.3）では無し */
  view?: GameState;
  /** 場に出ている（HPバーを出す） */
  onField?: boolean;
  /** 「このターン出る数値」を取り消し線方式で出す */
  preview?: boolean;
  /** いま出来る操作（黄色の蛍光ペン） */
  highlight?: boolean;
  /** 選択中（ラインボイル） */
  selected?: boolean;
  /** 使えない（えんぴつ色） */
  dim?: boolean;
  /** 技表の何行目に蛍光ペンを引くか（サイコロの演出） */
  markedMove?: number | null;
} & Omit<HTMLAttributes<HTMLDivElement>, 'children'>;

/** 対戦画面のカード */
export function BattleCard({
  def,
  card,
  size,
  view,
  onField = false,
  preview = false,
  highlight = false,
  selected = false,
  dim = false,
  markedMove = null,
  className,
  style,
  ...rest
}: BattleCardProps) {
  const lang = useLang();
  const { w, h } = CARD_SIZE[size];
  // 鏡を張っている間（しんじゅ。ミニアップデート①）は、カードが鏡のように光を返す見た目
  const mirror = def.kind === 'otege' && onField && card.mirrorUntil !== null;
  const classes = `battle-card battle-card--${size} ${highlight ? 'is-highlight' : ''} ${selected ? 'is-selected' : ''} ${dim ? 'is-dim' : ''} ${mirror ? 'is-mirror' : ''} ${className ?? ''}`;

  if (def.kind === 'item') {
    const art = itemArtUrl(def);
    if (art) {
      // 絵のあるアイテム（v2.3）：名前 → 絵 → 効果の文（残りの高さに収める）
      return (
        <div className={classes} style={{ width: w, height: h, ...style }} data-uid={card.uid} {...rest}>
          <Sticky seed={`note-${card.uid}`} color={def.color ?? 'yellow'} angle={tiltFrom(card.uid, 3)} className="battle-card__note has-art">
            <span className="battle-card__name">{def.name}</span>
            <ItemArt url={art} className="battle-card__item-art" />
            <FitText className="battle-card__text">{local(def.text, lang)}</FitText>
          </Sticky>
          {highlight && <span className="battle-card__marker" aria-hidden />}
        </div>
      );
    }
    return (
      <div className={classes} style={{ width: w, height: h, ...style }} data-uid={card.uid} {...rest}>
        <Sticky seed={`note-${card.uid}`} color={def.color ?? 'yellow'} angle={tiltFrom(card.uid, 3)} className="battle-card__note">
          <span className="battle-card__name">{def.name}</span>
          <span className="battle-card__text">{local(def.text, lang)}</span>
        </Sticky>
        {highlight && <span className="battle-card__marker" aria-hidden />}
      </div>
    );
  }
  return (
    <div className={classes} style={{ width: w, height: h, ...style }} data-uid={card.uid} {...rest}>
      <OtegeFace def={def} card={card} size={size} view={view} onField={onField} preview={preview} selected={selected} dim={dim} highlight={highlight} markedMove={markedMove} />
    </div>
  );
}

function OtegeFace({
  def,
  card,
  size,
  view,
  onField,
  preview,
  selected,
  dim,
  highlight,
  markedMove,
}: {
  def: OtegeCardDef;
  card: CardInstance;
  size: CardSize;
  view?: GameState;
  onField: boolean;
  preview: boolean;
  selected: boolean;
  dim: boolean;
  highlight: boolean;
  markedMove: number | null;
}) {
  const tr = useT();
  const isSuper = def.rarity === 'super';
  /** 金の縁：スーパーとトロフィー（v2.0-J） */
  const gold = isSuper || def.trophy !== undefined;
  const { w } = CARD_SIZE[size];
  // 使えない時もスーパーの金の縁と星は残す（§6-6）。えんぴつ色は透明度で表す
  const stroke = gold ? 'var(--super-gold)' : dim ? 'var(--pencil)' : selected ? 'var(--pen-blue)' : 'var(--ink)';
  // 1つのおてあげに1回だけのアイテム（スポドリ）を使ってもらった印（v2.7。交代しても消えない）
  const usedOnce = onField && view ? [...new Set(card.itemsUsed)].map((no) => view.cardDefs[no]).filter((d) => d?.kind === 'item' && d.oncePerOtege) : [];
  // きみょうなドリンクを使った：この対戦の間は回復できない（v2.7。交代しても消えない）
  const noHeal = onField && !!view && healBlocked(view, card.uid);
  // ミニアップデート①：鏡の残りターン【仮】（張った自分のターンの間は2、相手のターンは1）・相手の今のバトル場（技の数値の計算用）
  const mirrorLeft = onField && view && card.mirrorUntil !== null ? Math.max(1, card.mirrorUntil - view.turnNumber + 1) : null;
  const oppActive = view ? view.players[card.owner === 'p1' ? 'p2' : 'p1'].active : null;
  return (
    <>
      {isSuper && (
        <>
          <StarDoodle seed={`${card.uid}-s1`} size={size === 'active' ? 26 : 18} className="battle-card__star battle-card__star--1" />
          <StarDoodle seed={`${card.uid}-s2`} size={size === 'active' ? 18 : 13} className="battle-card__star battle-card__star--2" />
        </>
      )}
      <RoughBox
        seed={`card-${card.uid}-${size}`}
        className="battle-card__frame"
        paper
        double={gold}
        stroke={stroke}
        innerStroke={gold ? 'var(--ink)' : undefined}
        strokeWidth={selected ? 3.2 : 2.4}
        radius={6}
        fill={highlight ? 'var(--marker-yellow)' : undefined}
        fillStyle="solid"
        boil={isSuper || selected}
      >
        <span className="card-tape" aria-hidden />
        {isSuper && <span className="card-stamp">S</span>}
        <div className="battle-card__head">
          <span className={`battle-card__name ${[...def.name].length >= 7 ? 'is-long' : ''} ${[...def.name].length >= 8 ? 'is-xlong' : ''}`}>{def.name}</span>
        </div>
        <div className={`battle-card__art ${def.moves.length >= 4 ? 'is-many' : ''}`}>
          <CardArt def={def} seed={`${card.uid}-${size}`} />
          <span className="card-hp battle-card__hp">
            <small>HP</small>
            <span className="num">{onField ? card.hp : def.hp}</span>
          </span>
          {(usedOnce.length > 0 || noHeal) && (
            <span className="battle-card__marks">
              {usedOnce.map((d) => (
                <span key={d.no} className="battle-card__used" data-testid="used-mark">
                  {tr.battle.usedMark(d.name)}
                </span>
              ))}
              {noHeal && (
                <span className="battle-card__used battle-card__used--noheal" data-testid="noheal-mark">
                  {tr.battle.noHealMark}
                </span>
              )}
            </span>
          )}
        </div>
        <ul className={`card-moves battle-card__moves ${def.moves.length >= 4 ? 'is-many' : ''}`}>
          {def.moves.map((m, i) => (
            <li key={i} className={`card-moves__row ${markedMove === i ? 'is-marked' : ''}`} data-move={i}>
              {size !== 'hand' && <DiceDoodle seed={`${card.uid}-d${i}`} size={size === 'active' ? 18 : 14} face={m.faces[0]} />}
              <span className="card-moves__faces num">{faceLabel(m.faces)}</span>
              <FitLine className="card-moves__effects">
              {sortedEffects(m.effects).map((e, j) => {
                const l = effectLabel(e, true);
                if (e.type === 'damage' && preview && view) {
                  // ミニアップデート①：手札の枚数・相手のHPで量が決まる技は、書き方はそのままで、このターン出る数値を横に
                  if (e.perHandCard !== undefined || e.targetHpFraction || e.doubleIfTargetHpOver !== undefined) {
                    const now = moveDamage(view, card, damageBase(view, e, card, oppActive));
                    return (
                      <span key={j} className="card-moves__effect is-damage">
                        {l.text} <b className="card-moves__new num">={now}</b>
                      </span>
                    );
                  }
                  // やいば等は今すぐの分にだけ効く（SPEC §4-5 ④）。持続の分（+ の後ろ）はそのまま
                  const now = moveDamage(view, card, e.amount);
                  if (now !== e.amount) {
                    const later = e.then && e.then.length > 0 ? tr.card.plus + e.then.join(tr.card.plus) : '';
                    return (
                      <span key={j} className="card-moves__effect is-damage">
                        <s className="card-moves__old">{e.amount}</s> <b className="card-moves__new num">{now}</b>
                        {later}
                        {tr.card.damageUnit}
                      </span>
                    );
                  }
                }
                return (
                  <span key={j} className={`card-moves__effect is-${l.tone}`}>
                    {l.text}
                  </span>
                );
              })}
              </FitLine>
            </li>
          ))}
        </ul>
        {onField && (
          <div className="battle-card__hpbar">
            <RoughHpBar seed={`hp-${card.uid}`} hp={card.hp} max={card.maxHp} width={w - 58} height={size === 'active' ? 14 : 12} />
            <span className="battle-card__hpnum num">
              {card.hp}/{card.maxHp}
            </span>
          </div>
        )}
      </RoughBox>
      {/* 鏡のつや（しんじゅ。ミニアップデート①。発動の瞬間より弱く、ゆっくり光が流れる） */}
      {mirrorLeft !== null && <span className="mirror-glass" aria-hidden />}
      {/* バフのバッジ（やいば・ドリンク・攻撃力アップ） */}
      {/* 攻撃力アップ（さむらい。ミニアップデート①。交代するまで続く今の値。HPの印の下） */}
      {onField && view && card.power > 0 && (
        <span className="buff-badge buff-badge--power" data-testid="power-badge">
          <small>{tr.battle.powerMark}</small>
          <b className="num">+{card.power}</b>
        </span>
      )}
      {onField && view && (card.attackAdd > 0 || card.attackOverride !== null) && (
        <div className="battle-card__badges">
          {card.attackOverride !== null && <span className="buff-badge buff-badge--drink">={card.attackOverride}</span>}
          {card.attackAdd > 0 && (
            // ドリンク（ふしぎな アイテム）で増えた時は紫、やいばは赤
            <span className={`buff-badge ${card.itemsThisTurn.some((no) => itemFxKind(view.cardDefs[no]) === 'weird') ? 'buff-badge--drink' : 'buff-badge--yaiba'}`}>+{card.attackAdd}</span>
          )}
        </div>
      )}
      {/* 鏡の残りターン：カードの横に青いペンで書き込む（変わるたびに、前の数字を消して書き直す。ミニアップデート①） */}
      {mirrorLeft !== null && <MirrorCount n={mirrorLeft} label={tr.battle.mirrorAria(mirrorLeft)} />}
      {/* 裏向きでベンチに出した（持ち主にだけ見える印。シノビ。ミニアップデート①） */}
      {onField && view && card.faceDown !== null && (
        <Sticky seed={`fd-${card.uid}`} color="purple" angle={6} className="face-down-mark">
          {tr.battle.faceDownMark}
        </Sticky>
      )}
      {/* このターンもう交代した：ベンチのおてあげは交代でバトル場に出せない（交代は1ターンに1回まで。ミニアップデート①） */}
      {onField && view && size === 'bench' && swapDone(view, card) && !justPlaced(view, card) && (
        <Sticky seed={`sw-${card.uid}`} color="blue" angle={-6} className="just-placed swap-done" data-testid="swap-done">
          {tr.battle.swapDone}
        </Sticky>
      )}
      {/* ベンチのおてあげは、ばくだんの札だけを小さく（バトル場の持続効果は、カードの横の表。v2.5） */}
      {onField && view && size === 'bench' && <BenchBomb view={view} uid={card.uid} />}
      {/* 出したばかり（このターンは交代でバトル場に出せない。SPEC §8-3・v1.4） */}
      {onField && view && justPlaced(view, card) && (
        <Sticky seed={`just-${card.uid}`} color="yellow" angle={-8} className="just-placed">
          {tr.battle.justPlaced}
        </Sticky>
      )}
      {/* HPが少ない時の汗（§9-3） */}
      {onField && card.hp > 0 && card.hp / card.maxHp <= 0.25 && (
        <svg className="battle-card__sweat" viewBox="0 0 24 32" width="20" height="27" aria-hidden>
          <path d="M12 3 Q4 16 5 21 Q6 29 12 29 Q18 29 19 21 Q20 16 12 3 Z" />
          <path d="M9 20 Q9 24 12 25" className="battle-card__sweat-shine" />
        </svg>
      )}
    </>
  );
}

/** このターンもう交代したので、ベンチのおてあげを交代で出せないか（ミニアップデート①。持ち主のメインの間だけ出す） */
export function swapDone(view: GameState, card: CardInstance): boolean {
  if (view.currentPlayer !== card.owner || view.phase !== 'main') return false;
  const ps = view.players[card.owner];
  return ps.bench.includes(card.uid) && ps.swapsThisTurn >= view.rules[card.owner].swapsPerTurn;
}

/**
 * 鏡の残りターンの数字（青いペン）。数字が変わったら、前の数字を線で消してから新しい数字を書く（CSS の動き。演出スピード・演出をへらす に従う）
 */
function MirrorCount({ n, label }: { n: number; label: string }) {
  const [old, setOld] = useState<number | null>(null);
  const last = useRef(n);
  useEffect(() => {
    if (last.current === n) return;
    setOld(last.current);
    last.current = n;
    const id = window.setTimeout(() => setOld(null), 900);
    return () => window.clearTimeout(id);
  }, [n]);
  return (
    <span className="mirror-count" aria-label={label} data-testid="mirror-count">
      {old !== null && (
        <span key={`o${old}`} className="mirror-count__num mirror-count__num--old num">
          {old}
        </span>
      )}
      <span key={`n${n}`} className={`mirror-count__num num ${old !== null ? 'is-rewrite' : 'is-write'}`}>
        {n}
      </span>
    </span>
  );
}

/** 手札から出したばかりで、まだ交代でバトル場に出せないか（SPEC §4-4。ふせんは持ち主のターンの間だけ出す） */
export function justPlaced(view: GameState, card: CardInstance): boolean {
  if (card.benchedOnTurn === null || view.currentPlayer !== card.owner || view.phase === 'setup') return false;
  const ps = view.players[card.owner];
  return ps.bench.includes(card.uid) && ps.turnCount - card.benchedOnTurn < view.rules[card.owner].swapCooldownTurns;
}
