# CLAUDE.md — オテカ（おてあげカードバトル）

> **作業の前に、必ず `HANDOVER.md`（引き継ぎ書。git には入れていない手元のファイル）を読むこと。**

このリポジトリは、ブラウザで遊ぶ1対1のオンライン対戦カードゲーム「オテカ」です。
**仕様はすべて `SPEC.md` にあります。作業前に必ず該当章を読んでください。**

## 進め方

- 企画者のアップデートの依頼（v2.x）ごとに作る。頼まれた所だけを直し、頼まれていない所は広げない。
- 報告は短く、企画者が指定した項目の形にする。確かめるように言われた項目は、1つずつ結果を書く。
- 仕様にない判断をした時は、報告の最後に「仕様にない判断」として箇条書きで書く。
- 企画者は Claude Code・ターミナル操作の初心者。企画者に操作を頼む時は、打つコマンドと押す場所を1手順ずつ書く。

## コマンド

- `npm install` … 依存のインストール
- `npm run dev` … 開発サーバー（Cookie は file:// では動かないので必ずこれで確認）
- `npm test` … Vitest の軽いテスト（1分以内。作業中はこれ）
- `npm run test:slow` … 重いテスト（`tests/**/*.slow.test.ts`。各回の最後のコミット前に必ず動かす）
- `npm run ladder` … CPU の強さの順番の確認（とても時間がかかる。CPU の強さを変えた時だけ）
- `npm run build` … 公開用ビルド
- `npm run test:worker` … Worker のテスト（Worker を変えた時）
- `npm run balance` … カードのバランスのシミュレーション（とても長い。頼まれた時だけ）

## 守ること

1. **作らないもの**：SPEC と企画者の依頼に無い機能・カード。ストーリー・パックガチャ・コイン・デイリーミッション・トレード・レート対戦・ランキング・管理画面・贈り物は、もう作ってある（HANDOVER.md）。
2. **カードの数値は `src/data/cards.json` にだけ書く**。コードにカード名・HP・ダメージを直接書かない。数値バランスを勝手に変えない。
3. **ルールの数値は `RuleSet` にだけ書く**（SPEC §4-8）。プレイヤー別に持てる形を崩さない。
4. **`src/engine/` は純粋な処理にする**。React・GSAP・howler・通信・`Math.random()`・`Date.now()` を import／使用しない。乱数は `engine/rng.ts` の種付き乱数だけ。
5. 通信で送るのは **操作（アクション）だけ**。状態そのものは送らない（SPEC §11-3）。
6. 通信ライブラリは `NetTransport` インターフェース越しに使う。
7. セーブデータの形式を変える時は、形式版数を上げ、`migrate.ts` に変換を追加し、テスト V05 を更新する。
8. 演出はエンジンの `GameEvent` を受けて再生する。演出の途中でゲーム状態を書き換えない。
9. 演出は `fxSpeed` と `reduceFx` 設定に必ず従う。
10. 見た目は「白い方眼ノート × ペンの手描き」。色は `ui/theme.css` の CSS変数だけを使う。UI文言は `src/i18n/ja-hira.ts`（ひらがな中心）と `ja-kanji.ts` の辞書にだけ書く（画面のコードに日本語を直書きしない。テスト I01 で確認）。
11. 画像・BGMが無い場合も動くようにする（仮イラスト・無音）。
12. ルールエンジンを変更したら `npm test` を通してから報告する。作業中は `npm test`、各回の最後のコミット前に `npm run test:slow` も実行する。
14. 時間のかかるテスト（数字を1か所ずつ全部変える、ガチャの大量抽選、CPU同士の大量対戦、複数ブラウザの通信など）は `tests/<名前>.slow.test.ts` に書く（`npm test` を1分以内に保つ）。確かめる内容は減らさず、置き場所を分けるだけにする。
13. **効果音とジングルは Claude Code が Web Audio API で合成する**（SPEC §10-3）。音源ファイルを要求しない。音の調整は `src/audio/sfx/recipes.ts` の数値で行う。
15. **管理キー・パスワードは、コード・SPEC・PROGRESS・コミットメッセージに書かない**（管理キーは `worker/.admin-key.txt`。git に入れない）。`assets-original/`・`art_hold/` も git に入れない。
16. Worker を変えて D1 の表を足した時は、`npx wrangler d1 migrations apply oteca-ranking --remote` が成功したのを確かめてから `npx wrangler deploy` する（`&&` でつながない）。

## アップデート期間中の決まり（企画者が「公開して」と言うまで）

- 作業とコミットは、ブランチ **update-next** にだけする。main は公開中の版のまま残す。
- **git push をしない**（どのブランチも）。
- **wrangler deploy をしない**。Worker・D1・Durable Object の本番には触らない（`--remote` の付くコマンドも打たない）。
- Worker はパソコンの中だけで試す（`cd worker` → `npm run local`。開発サーバーのゲームは自動でローカルの Worker につながる。手順は HANDOVER.md §16）。
- 企画者が「公開して」と言った時だけ、update-next を main に取りこんで push し、Worker をデプロイする（守ること16の順番で）。

## 企画者から後で届くもの

- カード画像 → 元の画像を `assets-original/cards/` に置き、`node scripts/prepare-art.mjs` で `public/cards/<id>.webp` を作る（v2.4 から WebP。元の画像のファイル名は日本語でもよい）（おてあげの絵も同じ。`assets-original/images/`。元の画像は公開しないので git に入れない）
- BGM → `public/audio/bgm/`（ファイル名は `src/audio/soundMap.ts` の対応表に合わせる）。戦闘曲は `public/audio/bgm/battle/battle_NN.mp3`（数は自動）。足した曲は `node scripts/measure-bgm.mjs` で測って `BATTLE_VOLUME` に音量を書く。効果音は届かない（自分で作る）
- 追加カードのデータ → `src/data/cards.json` に No 64 から追記（No 49〜63 はミニアップデート①で足した）
