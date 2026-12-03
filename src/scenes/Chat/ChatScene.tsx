import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { CHAT } from '../../chat/chatConfig';
import { onChatEvent, setChatOpen } from '../../chat/chatBus';
import { useLang, useT } from '../../i18n/useT';
import { startKana } from '../../chat/kanaClient';
import { type ChatMe, type ChatMessage, type Ident, chatAdminDelete, chatGood, chatList, chatSeen } from '../../online/chatApi';
import { ensureIdentity, registerAgain } from '../../online/rankingApi';
import { useNav } from '../../router';
import { useSave } from '../../state/SaveContext';
import { OutdatedDialog, OutdatedGuard } from '../../ui/common/UpdateNotice';
import { Dialog } from '../../ui/common/Dialog';
import { isAdmin } from '../../online/adminApi';
import { usePushOn } from '../../online/push';
import { PushGuide, usePushStarter } from '../../ui/common/PushGuide';
import { RoughBox } from '../../ui/rough/RoughBox';
import { RoughButton } from '../../ui/rough/RoughButton';
import { ChatComposer, type ChatErrorKey } from './ChatComposer';
import { ChatMessageView } from './ChatMessageView';
import './chat.css';

/**
 * チャット（企画者の指示）：チャンネルは1つ。開いたら一番下（最新）から。
 * - 見ている所の近くだけを持つ（上にスクロールしたら古い方を少しずつ読む。120件を超えたら遠い方を外す。下に戻ったら また読む）
 * - 新しいメッセージは届け係の WebSocket ですぐ出す。上の方を見ている時は動かさずに「あたらしい メッセージ ○けん ↓」
 * - 返信欄（1段だけ）・グッド。一般の人には通報・自分で消す・直す は無い（行ごと消えるのは、送ってから30日たった時だけ）
 * - 管理者になっている間（管理画面でパスワードを入れた。ページを閉じる・再読み込みするまで）だけ、すべてのメッセージと返信に「けす」
 */

type Thread = { parent: ChatMessage | null; items: ChatMessage[]; more: boolean; loading: boolean };

const NEAR = 300;

export function ChatScene() {
  const tr = useT();
  const { go } = useNav();
  const { save, update } = useSave();
  const [ident, setIdent] = useState<Ident | null>(null);
  const [phase, setPhase] = useState<'loading' | 'ready' | 'offline'>('loading');
  const [old, setOld] = useState(false);
  const [items, setItems] = useState<ChatMessage[]>([]);
  const [hasOlder, setHasOlder] = useState(false);
  const [hasNewer, setHasNewer] = useState(false);
  const [lite, setLite] = useState(false);
  const [me, setMe] = useState<ChatMe | null>(null);
  const [newCount, setNewCount] = useState(0);
  const [readyAt, setReadyAt] = useState(0);
  const [thread, setThread] = useState<Thread | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  // 管理者か（画面を開いた時に決める。消せるかどうかは Worker が管理の合言葉で決める）
  const [admin] = useState(isAdmin);
  const [deleteOf, setDeleteOf] = useState<ChatMessage | null>(null);
  // チャットのルール（企画者の文。言語の設定で切りかえ。ひらがなの自動の変換は使わない）
  const [rulesOpen, setRulesOpen] = useState(false);
  // プッシュ通知（企画者の指示）：いつでもここから受け取りを始められる。スマホのやり方の説明
  const pushOn = usePushOn();
  const pushStarter = usePushStarter();
  useEffect(() => {
    if (pushStarter.note) say(pushStarter.note);
  }, [pushStarter.note]);
  const [root, setRoot] = useState<HTMLDivElement | null>(null);
  const [threadRoot, setThreadRoot] = useState<HTMLDivElement | null>(null);

  const list = useRef<HTMLDivElement | null>(null);
  // 一覧の入れ物（画像を読む「画面に近いか」の基準にも使う。毎回作り直さない関数にする：作り直すと描き直しが止まらない）
  const listRef = useCallback((el: HTMLDivElement | null) => {
    list.current = el;
    setRoot(el);
  }, []);
  const st = useRef({ items: [] as ChatMessage[], hasOlder: false, hasNewer: false, stick: true, loading: false });
  st.current.items = items;
  st.current.hasOlder = hasOlder;
  st.current.hasNewer = hasNewer;
  const anchor = useRef<{ id: number; top: number } | null>(null);
  const threadRef = useRef<Thread | null>(null);
  threadRef.current = thread;

  const say = (s: string) => {
    setToast(s);
    window.setTimeout(() => setToast((t) => (t === s ? null : t)), 3500);
  };
  const errText = (e: string) => tr.chat.errors[(e in tr.chat.errors ? e : 'server') as ChatErrorKey];

  // にほんごモード（ひらがな）：漢字を ひらがなに直す辞書を読みはじめる（初めての時だけ。読み終わるまでは送られたままの文）
  const lang = useLang();
  useEffect(() => {
    if (lang === 'hira') startKana();
  }, [lang]);

  // ---------------------------------------------------------------- 開く
  useEffect(() => {
    setChatOpen(true);
    let alive = true;
    void (async () => {
      const id = await ensureIdentity(save, update);
      if (!alive) return;
      if (!id) return setPhase('offline');
      setIdent(id);
      let r = await chatList(id, { open: true });
      // サーバーに自分の行が無かった（データベースを作り直した・消された時など）：同じユーザーID と token で登録し直して、もう1回だけ読む（ランキングと同じ）
      if (!r.ok && r.error === 'auth' && (await registerAgain(save, update, id))) r = await chatList(id, { open: true });
      if (!alive) return;
      if (!r.ok) {
        if (r.error === 'old') setOld(true);
        return setPhase('offline');
      }
      st.current.stick = true;
      setItems(r.data.messages);
      setHasOlder(r.data.more);
      setLite(!!r.data.lite);
      setMe(r.data.me ?? null);
      if (r.data.me?.wait) setReadyAt(Date.now() + r.data.me.wait);
      setPhase('ready');
    })();
    return () => {
      alive = false;
      // 見ている間に届いたものも「見た」ことにする（次に開いた時の知らせの数に入れない）
      const last = setChatOpen(false);
      const idNow = identRef.current;
      if (last > 0 && idNow) void chatSeen(idNow, last);
    };
  }, []);
  const identRef = useRef<Ident | null>(null);
  identRef.current = ident;

  // ---------------------------------------------------------------- スクロールの位置を保つ（上に足した・外した時に、見ている所が動かない）
  const captureAnchor = () => {
    const el = list.current;
    if (!el) return;
    const top = el.scrollTop;
    for (const child of el.querySelectorAll<HTMLElement>('[data-id]')) {
      if (child.offsetTop + child.offsetHeight > top) {
        anchor.current = { id: Number(child.dataset.id), top: child.offsetTop - top };
        return;
      }
    }
  };
  useLayoutEffect(() => {
    const el = list.current;
    if (!el) return;
    if (st.current.stick && !st.current.hasNewer) {
      el.scrollTop = el.scrollHeight;
      anchor.current = null;
      return;
    }
    const a = anchor.current;
    anchor.current = null;
    if (!a) return;
    const child = el.querySelector<HTMLElement>(`[data-id="${a.id}"]`);
    if (child) el.scrollTop = child.offsetTop - a.top;
  }, [items]);

  // 足したり外したりは、今の並び（st.current.items）から決めて、まとめて書く（React の「次の値を作る関数」の中で別の値を変えない）
  const loadOlder = async () => {
    const s = st.current;
    if (!ident || s.loading || !s.hasOlder || !s.items.length) return;
    s.loading = true;
    const r = await chatList(ident, { before: s.items[0].id });
    s.loading = false;
    if (!r.ok) return;
    captureAnchor();
    s.stick = false;
    const have = new Set(s.items.map((m) => m.id));
    const merged = [...r.data.messages.filter((m) => !have.has(m.id)), ...s.items];
    setHasOlder(r.data.more);
    // 遠い下の方を外す（下に戻ったら また読む）
    if (merged.length > CHAT.windowMax) setHasNewer(true);
    setItems(merged.slice(0, CHAT.windowMax));
  };
  const loadNewer = async () => {
    const s = st.current;
    if (!ident || s.loading || !s.hasNewer || !s.items.length) return;
    s.loading = true;
    const r = await chatList(ident, { after: s.items[s.items.length - 1].id });
    s.loading = false;
    if (!r.ok) return;
    captureAnchor();
    const have = new Set(s.items.map((m) => m.id));
    const merged = [...s.items, ...r.data.messages.filter((m) => !have.has(m.id))];
    setHasNewer(r.data.more);
    if (!r.data.more) setNewCount(0);
    if (merged.length > CHAT.windowMax) setHasOlder(true);
    setItems(merged.slice(Math.max(0, merged.length - CHAT.windowMax)));
  };
  const toLatest = async () => {
    setNewCount(0);
    if (!st.current.hasNewer) {
      st.current.stick = true;
      list.current?.scrollTo({ top: list.current.scrollHeight });
      return;
    }
    if (!ident) return;
    const r = await chatList(ident);
    if (!r.ok) return;
    st.current.stick = true;
    st.current.hasNewer = false;
    setHasNewer(false);
    setHasOlder(r.data.more);
    setItems(r.data.messages);
  };

  const onScroll = () => {
    const el = list.current;
    if (!el) return;
    const fromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    st.current.stick = fromBottom < 40 && !st.current.hasNewer;
    if (st.current.stick && newCount) setNewCount(0);
    if (el.scrollTop < NEAR) void loadOlder();
    else if (fromBottom < NEAR) void loadNewer();
  };

  useEffect(() => {
    const el = list.current;
    if (phase === 'ready' && el && st.current.hasOlder && el.scrollHeight <= el.clientHeight + NEAR) void loadOlder();
  }, [items, phase]);

  // ---------------------------------------------------------------- リアルタイム
  useEffect(
    () =>
      onChatEvent((e) => {
        if (e.t === 'chat-del') {
          // 管理者が消した：文とファイルを消して「けされました」（返信欄は残す）
          const del = (m: ChatMessage): ChatMessage => (m.id === e.id ? { ...m, deleted: true, text: '', file: null } : m);
          st.current.items = st.current.items.map(del);
          setItems((prev) => prev.map(del));
          setThread((t) => (t ? { ...t, parent: t.parent ? del(t.parent) : null, items: t.items.map(del) } : t));
          return;
        }
        const m = e.m;
        if (m.parent !== null) {
          addReply(m);
          return;
        }
        if (st.current.hasNewer) {
          setNewCount((n) => n + 1);
          return;
        }
        const cur = st.current.items;
        if (cur.some((x) => x.id === m.id)) return;
        if (!st.current.stick && m.userId !== identRef.current?.userId) setNewCount((n) => n + 1);
        if (!st.current.stick && cur.length >= CHAT.windowMax) {
          // 上の方を見ていて、もう持てない：足さずに「あたらしい メッセージ」だけ（下に戻ったら読む）
          st.current.hasNewer = true;
          setHasNewer(true);
          return;
        }
        captureAnchor();
        const merged = [...cur, m];
        if (merged.length > CHAT.windowMax) setHasOlder(true);
        const next = merged.slice(Math.max(0, merged.length - CHAT.windowMax));
        st.current.items = next;
        setItems(next);
      }),
    [],
  );
  /** 数えた返信（自分の返信は、送った答えより先に知らせが届くことがある。どちらが先でも1回だけ数える） */
  const counted = useRef(new Set<number>());
  const addReply = (m: ChatMessage) => {
    if (m.parent === null || counted.current.has(m.id)) return;
    counted.current.add(m.id);
    setItems((prev) => prev.map((x) => (x.id === m.parent ? { ...x, replies: x.replies + 1 } : x)));
    setThread((t) =>
      t && t.parent?.id === m.parent
        ? { ...t, items: t.items.some((x) => x.id === m.id) ? t.items : [...t.items, m], parent: { ...t.parent, replies: t.parent.replies + 1 } }
        : t,
    );
  };

  // ---------------------------------------------------------------- 操作
  const onSent = useCallback((m: ChatMessage) => {
    if (m.parent !== null) {
      addReply(m);
      return;
    }
    if (st.current.hasNewer) {
      void toLatest();
      return;
    }
    st.current.stick = true;
    setItems((prev) => (prev.some((x) => x.id === m.id) ? prev : [...prev, m]));
  }, [ident]);

  const patch = (id: number, f: (m: ChatMessage) => ChatMessage) => {
    setItems((prev) => prev.map((m) => (m.id === id ? f(m) : m)));
    setThread((t) => (t ? { ...t, parent: t.parent?.id === id ? f(t.parent) : t.parent, items: t.items.map((m) => (m.id === id ? f(m) : m)) } : t));
  };
  const blocked = me?.suspended !== null && me?.suspended !== undefined ? tr.chat.suspended : me?.busy ? tr.chat.errors.busy : null;

  const onGood = useCallback(
    async (m: ChatMessage) => {
      if (!ident) return;
      if (blocked) return say(blocked);
      const r = await chatGood(ident, m.id);
      if (r.ok) patch(m.id, (x) => ({ ...x, good: r.data.good, goods: r.data.goods }));
      else if (r.error === 'old') setOld(true);
      else say(errText(r.error));
    },
    [ident, blocked],
  );
  const onAdminDelete = useCallback((m: ChatMessage) => setDeleteOf(m), []);
  const doDelete = async () => {
    const m = deleteOf;
    setDeleteOf(null);
    if (!m) return;
    const r = await chatAdminDelete(m.id);
    if (r.ok) patch(m.id, (x) => ({ ...x, deleted: true, text: '', file: null }));
    else say(tr.chat.adminDeleteFailed);
  };
  const openThread = useCallback(
    async (m: ChatMessage) => {
      if (!ident) return;
      setThread({ parent: m, items: [], more: false, loading: true });
      const r = await chatList(ident, { parent: m.id });
      if (!r.ok) {
        setThread(null);
        return say(errText(r.error));
      }
      setThread({ parent: r.data.parent ?? m, items: r.data.messages, more: r.data.more, loading: false });
    },
    [ident],
  );
  const olderReplies = async () => {
    const t = threadRef.current;
    if (!ident || !t?.parent || !t.items.length) return;
    const r = await chatList(ident, { parent: t.parent.id, before: t.items[0].id });
    if (r.ok) setThread((x) => (x ? { ...x, items: [...r.data.messages, ...x.items], more: r.data.more } : x));
  };

  const myId = save.userId;
  const cooldown = useCallback((at: number) => setReadyAt(at), []);
  const onOld = useCallback(() => setOld(true), []);

  return (
    <div className="chat-scene" data-testid="chat-scene">
      <OutdatedGuard onBack={() => go('menu')} />
      {old && <OutdatedDialog onClose={() => go('menu')} />}
      <h1 className="chat-scene__title">
        <ChatBubbleIcon className="chat-scene__title-icon" /> {tr.chat.title}
      </h1>
      <RoughButton seed="chat-push" className="chat-scene__push" highlight={!pushOn} onClick={() => void pushStarter.start()} data-testid="chat-push">
        {pushOn ? tr.push.chatOn : tr.push.chatButton}
      </RoughButton>
      <RoughButton seed="chat-push-guide" className="chat-scene__push-guide" onClick={pushStarter.openGuide} data-testid="chat-push-guide">
        {tr.push.guideButton}
      </RoughButton>
      {pushStarter.guide && <PushGuide onClose={pushStarter.closeGuide} />}
      <RoughButton seed="chat-rules" className="chat-scene__rules" onClick={() => setRulesOpen(true)} data-testid="chat-rules">
        {tr.chat.rulesButton}
      </RoughButton>
      <RoughButton seed="chat-back" className="chat-scene__back" onClick={() => go('menu')}>
        {tr.common.back}
      </RoughButton>
      {lite && <p className="chat-scene__lite pencil">{tr.chat.lite}</p>}

      <RoughBox seed="chat-panel" className="chat-panel" paper radius={8}>
        <div
          className="chat-list"
          ref={listRef}
          onScroll={onScroll}
          data-testid="chat-list"
        >
          {phase === 'loading' && <p className="chat-list__note pencil">{tr.chat.loading}</p>}
          {phase === 'offline' && <p className="chat-list__note red-pen" data-testid="chat-offline">{tr.chat.offline}</p>}
          {phase === 'ready' && !hasOlder && items.length > 0 && <p className="chat-list__note pencil">{tr.chat.top}</p>}
          {phase === 'ready' && hasOlder && <p className="chat-list__note pencil">{tr.chat.loading}</p>}
          {phase === 'ready' && !items.length && <p className="chat-list__note pencil" data-testid="chat-empty">{tr.chat.empty}</p>}
          {items.map((m) => (
            <ChatMessageView key={m.id} m={m} myId={myId} root={root} lite={lite} onGood={onGood} onReply={openThread} onAdminDelete={admin ? onAdminDelete : undefined} />
          ))}
          {phase === 'ready' && hasNewer && <p className="chat-list__note pencil">{tr.chat.loading}</p>}
        </div>
        {(newCount > 0 || hasNewer) && (
          <button type="button" className="chat-new" onClick={() => void toLatest()} data-testid="chat-new">
            {newCount > 0 ? tr.chat.newMessages(newCount) : tr.chat.toLatest}
          </button>
        )}
      </RoughBox>

      {ident && phase === 'ready' && (
        <ChatComposer seed="chat-main" ident={ident} parent={null} readyAt={readyAt} onCooldown={cooldown} blocked={blocked} onSent={onSent} onOld={onOld} />
      )}

      {thread && ident && (
        <div className="chat-thread" data-testid="chat-thread">
          <RoughBox seed="chat-thread" className="chat-thread__box" paper radius={8}>
            <div className="chat-thread__head">
              <span className="chat-thread__title">{tr.chat.replyTitle}</span>
              <RoughButton seed="chat-thread-close" className="chat-thread__close" onClick={() => setThread(null)} data-testid="chat-thread-close">
                {tr.common.close}
              </RoughButton>
            </div>
            <div className="chat-thread__list" ref={setThreadRoot}>
              {thread.parent && <ChatMessageView m={thread.parent} myId={myId} root={threadRoot} lite={lite} inThread onGood={onGood} onAdminDelete={admin ? onAdminDelete : undefined} />}
              <div className="chat-thread__replies">
                {thread.more && (
                  <button type="button" className="chat-act" onClick={() => void olderReplies()}>
                    {tr.chat.olderReplies}
                  </button>
                )}
                {thread.loading && <p className="chat-list__note pencil">{tr.chat.loading}</p>}
                {!thread.loading && !thread.items.length && <p className="chat-list__note pencil">{tr.chat.noReplies}</p>}
                {thread.items.map((m) => (
                  <ChatMessageView key={m.id} m={m} myId={myId} root={threadRoot} lite={lite} inThread onGood={onGood} onAdminDelete={admin ? onAdminDelete : undefined} />
                ))}
              </div>
            </div>
            {thread.parent && !thread.parent.deleted && (
              <ChatComposer seed="chat-reply" ident={ident} parent={thread.parent.id} readyAt={readyAt} onCooldown={cooldown} blocked={blocked} onSent={onSent} onOld={onOld} />
            )}
          </RoughBox>
        </div>
      )}

      {rulesOpen && (
        <Dialog
          seed="chat-rules"
          title={tr.chat.rulesTitle}
          onClose={() => setRulesOpen(false)}
          actions={
            <RoughButton seed="chat-rules-close" highlight onClick={() => setRulesOpen(false)} data-testid="chat-rules-close">
              {tr.common.close}
            </RoughButton>
          }
        >
          {/* 文が長いので、入りきらない時はルールの中だけスクロールする */}
          <div className="chat-rules-scroll" data-testid="chat-rules-scroll">
            <div className="chat-rules" data-testid="chat-rules-text">
              {tr.chat.rules.map((line, i) => (
                <p key={i} className={line.charCodeAt(0) === 0x30fb ? 'chat-rules__item' : 'chat-rules__line'}>
                  {line}
                </p>
              ))}
            </div>
            {/* ルールの下に、少し間を空けて（企画者の文。段落ごと） */}
            <div className="chat-rules chat-rules__more" data-testid="chat-rules-more">
              {tr.chat.rulesMore.map((para, i) => (
                <p key={i}>{para}</p>
              ))}
            </div>
          </div>
        </Dialog>
      )}
      {deleteOf && (
        <Dialog
          seed="chat-admin-delete"
          title={tr.chat.adminDeleteTitle}
          onClose={() => setDeleteOf(null)}
          actions={
            <>
              <RoughButton seed="chat-admin-delete-no" onClick={() => setDeleteOf(null)}>
                {tr.common.cancel}
              </RoughButton>
              <RoughButton seed="chat-admin-delete-yes" stroke="var(--pen-red)" onClick={() => void doDelete()} data-testid="chat-admin-delete-yes">
                <span className="red-pen">{tr.chat.adminDeleteYes}</span>
              </RoughButton>
            </>
          }
        >
          {tr.chat.adminDeleteText}
        </Dialog>
      )}
      {toast && (
        <p className="chat-toast" data-testid="chat-toast">
          {toast}
        </p>
      )}
    </div>
  );
}

/** 吹き出しの手描きのアイコン（メニューのボタン・見出し） */
export function ChatBubbleIcon({ className, stretch = false }: { className?: string; stretch?: boolean }) {
  return (
    <svg className={className} viewBox="0 0 64 56" preserveAspectRatio={stretch ? 'none' : undefined} aria-hidden>
      <path
        d="M10 8 C 22 3, 44 3, 55 9 C 61 13, 61 31, 55 36 C 47 41, 33 42, 26 41 L 14 51 L 17 39 C 9 36, 4 30, 5 22 C 5 15, 6 11, 10 8 Z"
        fill="var(--paper)"
        stroke="var(--ink)"
        strokeWidth="2.6"
        vectorEffect="non-scaling-stroke"
        strokeLinejoin="round"
        strokeLinecap="round"
      />
      <path d="M12 10 C 24 6, 43 6, 53 11" fill="none" stroke="var(--ink)" strokeWidth="1.2" opacity="0.5" />
    </svg>
  );
}
