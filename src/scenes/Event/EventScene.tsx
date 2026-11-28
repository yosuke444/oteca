import { useState } from 'react';
import { flushSync } from 'react-dom';
import { type BattleSetup, randomSeed } from '../../battle/setup';
import { EVENT, eventDeck, eventOpen, eventPack, markEventPlayed } from '../../event/event';
import { packName } from '../../data/packs';
import { usableDecks } from '../../save/collection';
import { DeckPicker } from '../../ui/deck/DeckPicker';
import { useNav } from '../../router';
import { useSave } from '../../state/SaveContext';
import { RoughButton } from '../../ui/rough/RoughButton';
import { Sticky } from '../../ui/common/Sticky';
import { Dialog } from '../../ui/common/Dialog';
import { PackArt } from '../Gacha/PackArt';
import { useLang, useT } from '../../i18n/useT';
import '../Cpu/cpu.css';
import '../Gacha/gacha.css';
import './event.css';

type Step = 'pack' | 'mine';
const STEPS: Step[] = ['pack', 'mine'];

/**
 * 特別対戦イベント（ミニアップデート③）：3つのパックから1つ → 自分のデッキ（CPU対戦と同じ選び方）→ 確かめて対戦。
 * 敵のデッキは見せない。対戦が始まる時に、挑戦を使ったことにする（同じ保存で。負け・降参・途中で閉じても もう挑めない）。
 * 通信は使わない（オフラインでも遊べる）
 */
export function EventScene() {
  const { go } = useNav();
  const { save, update } = useSave();
  const tr = useT();
  const lang = useLang();
  const [step, setStep] = useState<Step>('pack');
  const [packId, setPackId] = useState<string | null>(null);
  const [mine, setMine] = useState(-1);
  const usable = usableDecks(save);
  const open = eventOpen(save);
  const pack = packId ? eventPack(packId) : undefined;

  const back = () => {
    if (step === 'mine') setStep('pack');
    else go('menu');
  };

  const start = () => {
    if (!pack || mine < 0 || !eventOpen(save)) return;
    const setup: BattleSetup = {
      mode: 'cpu',
      cpuLevel: EVENT.cpuLevel,
      decks: { p1: save.decks[mine].cards, p2: eventDeck(pack.id) },
      names: { p1: save.playerName, p2: tr.event.cpuName(packName(pack, lang)) },
      seed: randomSeed(),
      me: 'p1',
      // CPU対戦の成績には数えない（コインも無し）。デイリーミッションには数える（daily.ts）【仮】
      record: false,
      event: { pack: pack.id },
    };
    // 対戦が始まる時に、挑戦を使ったことにする（保存してから対戦へ）
    flushSync(() => update((d) => markEventPlayed(d)));
    go('battle', setup);
  };

  return (
    <div className="cpu-scene event-scene" data-testid="event-scene">
      <h1 className="cpu-scene__title">{tr.event.title}</h1>
      <RoughButton seed="event-back" className="cpu-scene__back" onClick={back}>
        {tr.common.back}
      </RoughButton>

      <ol className="cpu-scene__steps">
        {STEPS.map((s, i) => (
          <li key={s} className={s === step ? 'is-now' : STEPS.indexOf(step) > i ? 'is-done' : ''}>
            <span className="num">{i + 1}</span> {tr.event.steps[s]}
          </li>
        ))}
      </ol>

      {!open && <p className="cpu-scene__none red-pen" data-testid="event-closed">{tr.event.closed}</p>}

      {open && step === 'pack' && (
        <>
          <p className="cpu-scene__ask">{tr.event.askPack}</p>
          <div className="event-scene__packs">
            {EVENT.packs.map((e) => {
              const p = eventPack(e.pack)!;
              return (
                <button
                  key={e.pack}
                  type="button"
                  className="event-scene__pack"
                  data-testid={`event-pack-${e.pack}`}
                  onClick={() => {
                    setPackId(e.pack);
                    setStep('mine');
                  }}
                >
                  <span className="event-scene__art">
                    <PackArt pack={p} />
                  </span>
                  <span className="event-scene__name">{packName(p, lang)}</span>
                  <span className="event-scene__style blue-pen">{tr.event.style[e.style]}</span>
                </button>
              );
            })}
          </div>
          <p className="event-scene__note pencil">{tr.event.note}</p>
        </>
      )}

      {open && step === 'mine' && (
        <>
          <p className="cpu-scene__ask">{tr.event.askMine}</p>
          <div className="cpu-scene__decks">
            <DeckPicker
              save={save}
              current={mine >= 0 ? mine : save.selectedDeck}
              mode="battle"
              onPick={(i) => {
                setMine(i);
                if (save.selectedDeck !== i) update((d) => void (d.selectedDeck = i));
              }}
            />
          </div>
        </>
      )}

      {open && step === 'mine' && pack && (
        <Sticky seed="event-summary" color="yellow" angle={-2} className="cpu-scene__summary">
          {tr.event.summaryPack(packName(pack, lang))}
        </Sticky>
      )}

      {open && step === 'mine' && mine >= 0 && pack && (
        <Dialog
          seed="event-confirm"
          title={tr.event.confirmTitle}
          onClose={() => setMine(-1)}
          actions={
            <>
              <RoughButton seed="event-confirm-no" onClick={() => setMine(-1)}>
                {tr.common.cancel}
              </RoughButton>
              <RoughButton seed="event-confirm-yes" highlight onClick={start} data-testid="event-start">
                {tr.event.confirmYes}
              </RoughButton>
            </>
          }
        >
          <p>{tr.event.summaryPack(packName(pack, lang))}</p>
          <p>{tr.event.confirmText}</p>
        </Dialog>
      )}

      {usable.every((u) => !u) && <p className="cpu-scene__none red-pen">{tr.cpu.none}</p>}
    </div>
  );
}
