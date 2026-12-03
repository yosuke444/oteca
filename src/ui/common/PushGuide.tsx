import { useState } from 'react';
import { useT } from '../../i18n/useT';
import { enablePush } from '../../online/push';
import { useSave } from '../../state/SaveContext';
import { RoughButton } from '../rough/RoughButton';
import { Dialog } from './Dialog';
import './common.css';

/**
 * チャットのプッシュ通知（企画者の指示）：「スマホで つうちを うけとる ほうほう」の説明（文は辞書。言語の設定で切りかわる）
 */
export function PushGuide({ onClose }: { onClose: () => void }) {
  const tr = useT();
  return (
    <Dialog
      seed="push-guide"
      title={tr.push.guideTitle}
      onClose={onClose}
      width={700}
      actions={
        <RoughButton seed="push-guide-close" highlight onClick={onClose} data-testid="push-guide-close">
          {tr.common.close}
        </RoughButton>
      }
    >
      <div className="push-guide" data-testid="push-guide">
        {tr.push.guide.map((line, i) => (
          <p key={i} className={line.charCodeAt(0) === 0x3010 ? 'push-guide__head' : 'push-guide__line'}>
            {line}
          </p>
        ))}
      </div>
    </Dialog>
  );
}

/**
 * 受け取りを始めるボタンの動き（メニューの「うける」・チャットの「つうちを うけとる」・設定のオン で同じ）。
 * ブラウザの許可は、ここ（押した時）だけで聞く。iPhone・iPad でホーム画面に追加していない時は説明を開く
 */
export function usePushStarter(): { start: () => Promise<void>; guide: boolean; openGuide: () => void; closeGuide: () => void; note: string | null } {
  const tr = useT();
  const { save, update } = useSave();
  const [guide, setGuide] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const start = async () => {
    setNote(null);
    const r = await enablePush(save, update);
    if (r === 'guide') setGuide(true);
    else setNote(r === 'ok' ? tr.push.started : r === 'denied' ? tr.push.denied : tr.push.failed);
  };
  return { start, guide, openGuide: () => setGuide(true), closeGuide: () => setGuide(false), note };
}
