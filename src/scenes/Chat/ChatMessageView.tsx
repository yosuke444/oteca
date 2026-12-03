import { memo, useEffect, useRef, useState } from 'react';
import { tokenizeChat } from '../../chat/chatText';
import { useLang, useT } from '../../i18n/useT';
import { kanaOf, useKanaVersion } from '../../chat/kanaClient';
import { type ChatFile, type ChatMessage, chatFileUrl } from '../../online/chatApi';
import { formatUserId } from '../../save/userId';

/**
 * チャットの1つのメッセージ（企画者の指示。グッドと返信。一般の人には通報・消す・直す のボタンは無い。
 * 管理者になっている間だけ「けす」ボタン（onAdminDelete がある時だけ出す。消せるかは Worker が管理の合言葉で決める））。文は部品に分けて「ただの文字」として出す（HTML として入れない）。
 * URL（http・https だけ）は別のタブで開くリンク、@c と @ID は色を変える（自分あては さらに目立たせる）。
 * 画像・音・動画は、画面に近づいた時だけ読む（遠くに離れて画面から外れたら、読んだものも捨てる）。
 */

const pad = (n: number) => String(n).padStart(2, '0');

export function ChatText({ text, myId }: { text: string; myId: string }) {
  // にほんごモード（ひらがな）：ただの文の部分だけ、漢字を ひらがなに直して見せる（URL・@c・@ID・名前は そのまま。表示だけ）
  const hira = useLang() === 'hira';
  useKanaVersion(hira);
  const shown = (s: string) => (hira ? kanaOf(s) : s);
  return (
    <>
      {tokenizeChat(text).map((t, i) => {
        if (t.k === 'url')
          return (
            <a key={i} className="chat-link" href={t.href} target="_blank" rel="noopener noreferrer">
              {t.s}
            </a>
          );
        if (t.k === 'all') return (
          <span key={i} className="chat-mention chat-mention--me" data-testid="chat-mention-all">
            {t.s}
          </span>
        );
        if (t.k === 'user')
          return (
            <span key={i} className={t.id === myId ? 'chat-mention chat-mention--me' : 'chat-mention'}>
              {t.s}
            </span>
          );
        return <span key={i}>{shown(t.s)}</span>;
      })}
    </>
  );
}

/** 画面に近づいたか（root の上下 600px） */
function useNear(root: HTMLElement | null, enabled: boolean): [React.RefObject<HTMLDivElement>, boolean] {
  const ref = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    if (!enabled || near || !ref.current) return;
    if (typeof IntersectionObserver === 'undefined') {
      setNear(true);
      return;
    }
    const io = new IntersectionObserver((es) => es.some((e) => e.isIntersecting) && setNear(true), { root, rootMargin: '600px 0px' });
    io.observe(ref.current);
    return () => io.disconnect();
  }, [root, enabled, near]);
  return [ref, near];
}

/** ファイルを読んで、この部品が消えるまで使う URL（消えたら捨てる） */
function useBlobUrl(f: ChatFile, load: boolean): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!load) return;
    const src = chatFileUrl(f);
    if (!src) return;
    let alive = true;
    let made: string | null = null;
    // 中身は変わらないので、2回目からは端末に覚えたものを使う（Worker を使わない）
    fetch(src, { cache: 'force-cache' })
      .then((r) => (r.ok ? r.blob() : null))
      .then((b) => {
        if (!alive || !b) return;
        made = URL.createObjectURL(b);
        setUrl(made);
      })
      .catch(() => {});
    return () => {
      alive = false;
      if (made) URL.revokeObjectURL(made);
    };
  }, [f.id, load]);
  return url;
}

async function download(f: ChatFile, name: string) {
  const src = chatFileUrl(f);
  if (!src) return;
  const r = await fetch(src, { cache: 'force-cache' }).catch(() => null);
  if (!r?.ok) return;
  const url = URL.createObjectURL(await r.blob());
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

function Media({ f, root, lite, msgId }: { f: ChatFile; root: HTMLElement | null; lite: boolean; msgId: number }) {
  const tr = useT();
  const [tapped, setTapped] = useState(false);
  const [ref, near] = useNear(root, !lite || tapped);
  const url = useBlobUrl(f, (near && !lite) || tapped);
  const isImage = f.kind === 'jpg' || f.kind === 'png' || f.kind === 'gif';
  // 大きさは先に決めておく（読み終わっても並びが動かない＝スクロールがずれない）
  const box = isImage && f.w && f.h ? { width: Math.min(280, f.w * (Math.min(200, f.h) / f.h)), aspectRatio: `${f.w} / ${f.h}` } : undefined;
  return (
    <div ref={ref} className={`chat-media chat-media--${f.kind}`} style={box} data-testid={`chat-media-${f.kind}`}>
      {lite && !tapped ? (
        <button type="button" className="chat-media__tap" onClick={() => setTapped(true)}>
          {tr.chat.tapToLoad(tr.chat.fileKind[f.kind])}
        </button>
      ) : !url ? (
        <span className="chat-media__wait pencil">{tr.chat.fileKind[f.kind]}…</span>
      ) : isImage ? (
        <img src={url} alt="" draggable={false} data-testid="chat-img" />
      ) : f.kind === 'mp3' ? (
        <audio src={url} controls preload="metadata" data-testid="chat-audio" />
      ) : (
        <video src={url} controls preload="metadata" playsInline data-testid="chat-video" />
      )}
      <button type="button" className="chat-media__dl" onClick={() => void download(f, `oteca-${msgId}.${f.kind}`)} data-testid="chat-download">
        {tr.chat.download}
      </button>
    </div>
  );
}

export type MsgProps = {
  m: ChatMessage;
  myId: string;
  root: HTMLElement | null;
  lite: boolean;
  /** 返信欄の中（返信ボタンを出さない） */
  inThread?: boolean;
  onGood: (m: ChatMessage) => void;
  onReply?: (m: ChatMessage) => void;
  /** 管理者の時だけ渡す（「けす」ボタン） */
  onAdminDelete?: (m: ChatMessage) => void;
};

export const ChatMessageView = memo(function ChatMessageView({ m, myId, root, lite, inThread, onGood, onReply, onAdminDelete }: MsgProps) {
  const tr = useT();
  const d = new Date(m.at);
  const toMe = !m.deleted && m.userId !== myId && (m.all || tokenizeChat(m.text).some((t) => t.k === 'user' && t.id === myId));
  const mine = m.userId === myId;
  return (
    <div className={`chat-msg${toMe ? ' chat-msg--to-me' : ''}${mine ? ' chat-msg--mine' : ''}${m.deleted ? ' chat-msg--deleted' : ''}`} data-id={m.id} data-testid="chat-msg">
      <div className="chat-msg__head">
        <span className="chat-msg__name">{m.name || tr.chat.nameless}</span>
        <span className="chat-msg__id">{formatUserId(m.userId)}</span>
        <span className="chat-msg__time">{tr.chat.time(d.getMonth() + 1, d.getDate(), pad(d.getHours()), pad(d.getMinutes()))}</span>
        {toMe && <span className="chat-msg__tome red-pen">{tr.chat.toMe}</span>}
      </div>
      {m.deleted ? (
        <p className="chat-msg__text chat-msg__deleted pencil" data-testid="chat-deleted">
          {tr.chat.deleted}
        </p>
      ) : (
        <>
          {m.text && (
            <p className="chat-msg__text">
              <ChatText text={m.text} myId={myId} />
            </p>
          )}
          {m.file && <Media f={m.file} root={root} lite={lite} msgId={m.id} />}
        </>
      )}
      <div className="chat-msg__foot">
        {!m.deleted && (
          <button type="button" className={`chat-act chat-act--good${m.good ? ' is-on' : ''}`} onClick={() => onGood(m)} data-testid="chat-good" aria-pressed={!!m.good}>
            👍 {tr.chat.good} {m.goods > 0 ? m.goods : ''}
          </button>
        )}
        {!inThread && onReply && (
          <button type="button" className="chat-act chat-act--reply" onClick={() => onReply(m)} data-testid="chat-reply">
            💬 {tr.chat.replies(m.replies)}
          </button>
        )}
        {onAdminDelete && !m.deleted && (
          <button type="button" className="chat-act chat-act--admin-delete" onClick={() => onAdminDelete(m)} data-testid="chat-admin-delete">
            {tr.chat.adminDelete}
          </button>
        )}
      </div>
    </div>
  );
});
