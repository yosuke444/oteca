import { useEffect, useRef, useState } from 'react';
import { CHAT } from '../../chat/chatConfig';
import { chatLength, cleanChatText } from '../../chat/chatText';
import { findNgWord } from '../../chat/ngword';
import { type Prepared, prepareChatFile } from '../../chat/prepareFile';
import { useT } from '../../i18n/useT';
import { type ChatMessage, type Ident, chatPost } from '../../online/chatApi';
import { RoughButton } from '../../ui/rough/RoughButton';

/**
 * チャットの入力（企画者の指示）：150字（残りの字数）・NG ワード・10秒（送るボタンに残り秒数）・ファイル1つ（文なしでも送れる）。
 * サーバーでも同じ決まりで止めるので、ここは先に知らせるだけ。
 */

export type ChatErrorKey = keyof ReturnType<typeof useT>['chat']['errors'];

type Props = {
  ident: Ident;
  parent: number | null;
  /** 次に送れる時刻（10秒。メインと返信欄で共通） */
  readyAt: number;
  onCooldown: (readyAt: number) => void;
  /** 書けない（停止中・混んでいる日） */
  blocked: string | null;
  onSent: (m: ChatMessage) => void;
  onOld: () => void;
  seed: string;
};

export function ChatComposer({ ident, parent, readyAt, onCooldown, blocked, onSent, onOld, seed }: Props) {
  const tr = useT();
  const [text, setText] = useState('');
  const [file, setFile] = useState<(Prepared & { ok: true }) | null>(null);
  const [busy, setBusy] = useState<'prep' | 'send' | null>(null);
  const [err, setErr] = useState<ChatErrorKey | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const input = useRef<HTMLInputElement>(null);
  // 10秒の残り
  useEffect(() => {
    if (readyAt <= Date.now()) return;
    const id = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(id);
  }, [readyAt]);
  const wait = Math.max(0, Math.ceil((readyAt - now) / 1000));
  const left = CHAT.maxChars - chatLength(text);
  const clean = cleanChatText(text);

  const pick = async (f: File | undefined) => {
    if (!f) return;
    setErr(null);
    setBusy('prep');
    const p = await prepareChatFile(f);
    setBusy(null);
    if (!p.ok) {
      setErr(p.reason);
      return;
    }
    setFile(p);
  };

  const send = async () => {
    if (busy || blocked) return;
    if (wait > 0) return setErr('cooldown');
    if (left < 0) return setErr('long');
    if (!clean && !file) return setErr('empty');
    if (findNgWord(clean)) return setErr('ng');
    setErr(null);
    setBusy('send');
    const r = await chatPost(ident, { text: clean, parent, file: file?.blob ?? null, w: file?.w || undefined, h: file?.h || undefined });
    setBusy(null);
    if (r.ok) {
      setText('');
      setFile(null);
      onCooldown(Date.now() + CHAT.cooldownMs);
      setNow(Date.now());
      onSent(r.data.message);
      return;
    }
    if (r.error === 'old') return onOld();
    if (r.error === 'cooldown' && typeof r.data?.wait === 'number') onCooldown(Date.now() + (r.data.wait as number));
    setNow(Date.now());
    setErr((r.error in tr.chat.errors ? r.error : 'server') as ChatErrorKey);
  };

  return (
    <div className="chat-compose" data-testid={parent ? 'chat-compose-reply' : 'chat-compose'}>
      {blocked && <p className="chat-compose__blocked red-pen" data-testid="chat-blocked">{blocked}</p>}
      <div className="chat-compose__row">
        <textarea
          className="chat-compose__input"
          value={text}
          rows={2}
          placeholder={parent ? tr.chat.replyPlaceholder : tr.chat.placeholder}
          disabled={!!blocked}
          onChange={(e) => {
            setText(e.target.value);
            if (err === 'long' || err === 'ng' || err === 'empty') setErr(null);
          }}
          onKeyDown={(e) => {
            // Ctrl（Mac は ⌘）＋ Enter で送る。ふつうの Enter は改行（スマホの変換と ぶつからないように）
            if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
              e.preventDefault();
              void send();
            }
          }}
          data-testid="chat-input"
        />
        <div className="chat-compose__side">
          <RoughButton seed={`${seed}-file`} className="chat-compose__file" disabled={!!blocked || !!busy} onClick={() => input.current?.click()} data-testid="chat-attach">
            📎 {tr.chat.attach}
          </RoughButton>
          <RoughButton
            seed={`${seed}-send`}
            className="chat-compose__send"
            highlight={!blocked && wait === 0 && !busy && (!!clean || !!file) && left >= 0}
            disabled={!!blocked || !!busy || wait > 0}
            onClick={() => void send()}
            data-testid="chat-send"
          >
            {busy === 'send' ? tr.chat.sending : wait > 0 ? tr.chat.wait(wait) : tr.chat.send}
          </RoughButton>
        </div>
      </div>
      <div className="chat-compose__info">
        <span className={left < 0 ? 'chat-compose__left red-pen' : left <= 20 ? 'chat-compose__left blue-pen' : 'chat-compose__left pencil'} data-testid="chat-left">
          {tr.chat.left(left)}
        </span>
        {busy === 'prep' && <span className="pencil">{tr.chat.preparing}</span>}
        {file && (
          <span className="chat-compose__chip" data-testid="chat-file-chip">
            {tr.chat.fileChip(tr.chat.fileKind[file.kind], Math.ceil(file.size / 1024))}
            <button type="button" onClick={() => setFile(null)}>
              {tr.chat.removeFile}
            </button>
          </span>
        )}
        {!file && busy !== 'prep' && <span className="pencil chat-compose__note">{tr.chat.attachNote}</span>}
        {err && (
          <span className="chat-compose__err red-pen" data-testid="chat-error">
            {tr.chat.errors[err]}
          </span>
        )}
      </div>
      <input
        ref={input}
        type="file"
        hidden
        accept="image/jpeg,image/png,image/gif,audio/mpeg,video/mp4,.jpg,.jpeg,.png,.gif,.mp3,.mp4"
        onChange={(e) => {
          void pick(e.target.files?.[0]);
          e.target.value = '';
        }}
        data-testid="chat-file-input"
      />
    </div>
  );
}
