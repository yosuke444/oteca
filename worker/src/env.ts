/** Worker の束縛（wrangler.toml） */
export type Env = {
  DB: D1Database;
  MATCHMAKER: DurableObjectNamespace;
  /** 届け係（v2.7。トロフィあげを渡した瞬間に知らせる） */
  GIFT_HUB: DurableObjectNamespace;
  /** チャットのファイル（D1 のファイル専用のデータベース8つ。送った日で4日ずつ順に使う） */
  FILES0: D1Database;
  FILES1: D1Database;
  FILES2: D1Database;
  FILES3: D1Database;
  FILES4: D1Database;
  FILES5: D1Database;
  FILES6: D1Database;
  FILES7: D1Database;
  /**
   * チャットのプッシュ通知（企画者の指示）：VAPID の鍵。公開の鍵は VAPID_PUBLIC、秘密の鍵は VAPID_PRIVATE（wrangler secret put。手元は .dev.vars）。
   * VAPID_SUBJECT は送り主の連絡先（https の URL か mailto:）。無ければプッシュ通知は送らない
   */
  VAPID_PUBLIC?: string;
  VAPID_PRIVATE?: string;
  VAPID_SUBJECT?: string;
  /** 手元の確かめだけ：http://localhost の送り先を許す（1）・@c と @ID の間隔を短くする（ミリ秒） */
  PUSH_ALLOW_LOCAL?: string;
  PUSH_ALL_WINDOW_MS?: string;
  PUSH_ID_WINDOW_MS?: string;
  /** 管理キー（wrangler secret put ADMIN_KEY） */
  ADMIN_KEY?: string;
  /** 1 の時だけ、読み書きした行数をレスポンスのヘッダーに付ける（負荷の見積もり用。ローカルだけ） */
  METRICS?: string;
  /** 公開しているゲームの version.json（v2.7。受付係が今の版を知るため。wrangler.toml の vars） */
  GAME_VERSION_URL?: string;
  /**
   * TURN（v2.7。Cloudflare Realtime の TURN キー）：直接つながらない回線でも WebRTC でつながるように。
   * wrangler secret put TURN_KEY_ID ／ TURN_KEY_TOKEN で設定する（無ければ TURN は使わない）
   */
  TURN_KEY_ID?: string;
  TURN_KEY_TOKEN?: string;
};
