# 素材（画像・音楽）の置き場所とファイル名

> ミニアップデート④で、今のコード（`scripts/prepare-art.mjs` と、絵を読みこむコード）に合わせて書き直しました。

## 絵の差し替えの流れ

1. 元の絵（**PNG だけ**）を `assets-original/` の中に置きます（元の絵は公開しないので、git に入れません）。
   - カード → `assets-original/cards/`　パック → `assets-original/packs/`　ボス → `assets-original/story/`　アイコン・おてあげ → `assets-original/images/`
   - jpg・webp などは読み飛ばされます（何も言われません）。PNG で保存し直してから置きます。
2. `node scripts/prepare-art.mjs` で、表示用の WebP を `public/` に作ります。
   - 置いた絵だけ作る時は、名前を続けて書きます（例 `node scripts/prepare-art.mjs チーズ 大海原`。拡張子なし）。
3. ゲームは `public/` の **.webp** を読みます（パックだけ、.webp が無い時は .png も探します）。
   - 開発サーバーは、`public/` に絵が増えると自動で読み込み直します。
   - 絵が無い時は、仮の絵（手描き）で動きます。

## 作り直し方（prepare-art.mjs）

- まわりの余白と、写りこんだ枠・端の線（色つきの線は4ピクセルまで、一様な濃さの帯は40ピクセルまで）を切り落とします。
  - 背景は白か透明にします（透明は白になります）。一面の色の背景は、端が切られることがあります。
- 縦横の比を変えずに、下の大きさの真ん中に収めます。比が違う時は、余った所が白くなります（切ったり、引き伸ばしたりはしません）。
- 白い所は、画面で乗算になって、方眼のノートや ふせんの色になじみます。
- 1枚 300KB を超える時は、画質を少しずつ下げます。

| 種類 | 作られる大きさ（横×縦） | 比 | 画面での大きさ（1280×720 の時） |
|---|---|---|---|
| おてあげのカード | 800×600 | 4:3 | カードの絵の枠は高さ150px、対戦の場は高さ62px、ベンチ・手札は44px |
| アイテムのカード | 512×512 | 1:1 | ふせんの中に。対戦の場は64px、ベンチは46px、手札は40px、くわしく は130px |
| パック | 600×900 | 2:3 | ガチャは240×360px、開ける袋は180×270px、イベントの画面は170×255px |
| ボス | 800×800 | 1:1 | |
| コイン・プレゼント・あいたはこ・デイリー | 256×256 | 1:1 | |
| おてあげ（images/otege_up） | 余白を切るだけ | | |

- 844×390 などの小さい画面では、全体が小さくなります。
- パックの絵は、袋の手描きと名前の文字の全体と入れ替わります（名前も絵の中に描きます）。
- アイテムの絵は、ふせんの形と色はそのままで、ふせんの中に出ます。

## 元の絵の名前

英字の名前（下の表の左）か、日本語の名前のどちらでも見つかります。**表と1文字でも違うと見つかりません**（変換の最後に「どのカードか わからない」と出ます）。

- 大文字は区別します（`Cheese.png` は見つかりません）。
- 「・」は全角です（半角の「･」は見つかりません）。
- 新しい3つのパックと大会パックは、「パック」を付けた名前では見つかりません（例「大海原パック.png」「大会パック.png」は ×）。
- 「海月」は漢字だけです（「くらげ.png」は ×）。トロフィあげは「トロフィあげ」だけです（「トロフィーあげ」は ×）。
- 同じカードに英字と日本語の両方の名前を置くと、どちらの絵になるか分かりにくくなります。差し替える時は、同じ名前で上書きします。

## カード（`assets-original/cards/` → `public/cards/`）

「今」の ○ は public に絵がある、「仮」は仮の絵（「？」と名前の手描き。アイテムは今までの ふせん）。

| No | 名前 | 種類 | 元の絵の名前 | 作られる絵 | 今 |
|---|---|---|---|---|---|
| 1 | おてあげ | おてあげ | oteage.png ／ おてあげ.png | cards/oteage.webp | ○ |
| 2 | みつめ | おてあげ | mitsume.png ／ みつめ.png | cards/mitsume.webp | ○ |
| 3 | おてさげ | おてあげ | otesage.png ／ おてさげ.png | cards/otesage.webp | ○ |
| 4 | よつあし | おてあげ | yotsuashi.png ／ よつあし.png | cards/yotsuashi.webp | ○ |
| 5 | さんぼん | おてあげ | sanbon.png ／ さんぼん.png | cards/sanbon.webp | ○ |
| 6 | むつあし | おてあげ | mutsuashi.png ／ むつあし.png | cards/mutsuashi.webp | ○ |
| 7 | レボリューション | おてあげ | revolution.png ／ レボリューション.png | cards/revolution.webp | ○ |
| 8 | かみ | おてあげ | kami.png ／ かみ.png | cards/kami.webp | ○ |
| 9 | くすり | アイテム | kusuri.png ／ くすり.png | cards/kusuri.webp | ○ |
| 10 | ひみつのやいば | アイテム | himitsu_yaiba.png ／ ひみつのやいば.png | cards/himitsu_yaiba.webp | ○ |
| 11 | きみょうなドリンク | アイテム | kimyou_drink.png ／ きみょうなドリンク.png | cards/kimyou_drink.webp | ○ |
| 12 | スポドリ | アイテム | supodori.png ／ スポドリ.png | cards/supodori.webp | ○ |
| 13 | はさみ | おてあげ | hasami.png ／ はさみ.png | cards/hasami.webp | ○ |
| 14 | よんほん | おてあげ | yonhon.png ／ よんほん.png | cards/yonhon.webp | ○ |
| 15 | やつあし | おてあげ | yatsuashi.png ／ やつあし.png | cards/yatsuashi.webp | ○ |
| 16 | しかく | おてあげ | shikaku.png ／ しかく.png | cards/shikaku.webp | ○ |
| 17 | ばくはつ | おてあげ | bakuhatsu.png ／ ばくはつ.png | cards/bakuhatsu.webp | ○ |
| 18 | ゆきだるま | おてあげ | yukidaruma.png ／ ゆきだるま.png | cards/yukidaruma.webp | ○ |
| 19 | つのばさみ | おてあげ | tsunobasami.png ／ つのばさみ.png | cards/tsunobasami.webp | ○ |
| 20 | みつしかく | おてあげ | mitsushikaku.png ／ みつしかく.png | cards/mitsushikaku.webp | ○ |
| 21 | みつだるま | おてあげ | mitsudaruma.png ／ みつだるま.png | cards/mitsudaruma.webp | ○ |
| 22 | からあげ | おてあげ | karaage.png ／ からあげ.png | cards/karaage.webp | ○ |
| 23 | とりあし | おてあげ | toriashi.png ／ とりあし.png | cards/toriashi.webp | ○ |
| 24 | はたあげ | おてあげ | hataage.png ／ はたあげ.png | cards/hataage.webp | ○ |
| 25 | かわいあげ | おてあげ | kawaiage.png ／ かわいあげ.png | cards/kawaiage.webp | ○ |
| 26 | ぱわー | おてあげ | power.png ／ ぱわー.png | cards/power.webp | ○ |
| 27 | ばけあげ | おてあげ | bakeage.png ／ ばけあげ.png | cards/bakeage.webp | ○ |
| 28 | しょべるかー | おてあげ | shovelcar.png ／ しょべるかー.png | cards/shovelcar.webp | ○ |
| 29 | ばくだん | おてあげ | bakudan.png ／ ばくだん.png | cards/bakudan.webp | ○ |
| 30 | おおとろ | おてあげ | ootoro.png ／ おおとろ.png | cards/ootoro.webp | ○ |
| 31 | ぶんぶんぶん | おてあげ | bunbunbun.png ／ ぶんぶんぶん.png | cards/bunbunbun.webp | ○ |
| 32 | たからばこ | おてあげ | takarabako.png ／ たからばこ.png | cards/takarabako.webp | ○ |
| 33 | めでゅーさ | おてあげ | medusa.png ／ めでゅーさ.png | cards/medusa.webp | ○ |
| 34 | ぱからぱから | おてあげ | pakarapakara.png ／ ぱからぱから.png | cards/pakarapakara.webp | ○ |
| 35 | 777ほん | おてあげ | hon777.png ／ 777ほん.png | cards/hon777.webp | ○ |
| 36 | ぴえろ | おてあげ | piero.png ／ ぴえろ.png | cards/piero.webp | ○ |
| 37 | さらしあげ | おてあげ | sarashiage.png ／ さらしあげ.png | cards/sarashiage.webp | ○ |
| 38 | もやす | おてあげ | moyasu.png ／ もやす.png | cards/moyasu.webp | ○ |
| 39 | どくさげ | おてあげ | dokusage.png ／ どくさげ.png | cards/dokusage.webp | ○ |
| 40 | ともだち | おてあげ | tomodachi.png ／ ともだち.png | cards/tomodachi.webp | ○ |
| 41 | ほそあげ | おてあげ | hosoage.png ／ ほそあげ.png | cards/hosoage.webp | ○ |
| 42 | すりむ | おてあげ | surimu.png ／ すりむ.png | cards/surimu.webp | ○ |
| 43 | おてあげニンゲン | おてあげ | oteage_ningen.png ／ おてあげニンゲン.png | cards/oteage_ningen.webp | ○ |
| 44 | おてあげザムライ | おてあげ | oteage_zamurai.png ／ おてあげザムライ.png | cards/oteage_zamurai.webp | ○ |
| 45 | おてあげドラゴン | おてあげ | oteage_dragon.png ／ おてあげドラゴン.png | cards/oteage_dragon.webp | ○ |
| 46 | おてあげウサギ | おてあげ | oteage_usagi.png ／ おてあげウサギ.png | cards/oteage_usagi.webp | ○ |
| 47 | ひきかえカード | アイテム | hikikae.png ／ ひきかえカード.png | cards/hikikae.webp | ○ |
| 48 | やばいつぼ | アイテム | yabaitsubo.png ／ やばいつぼ.png | cards/yabaitsubo.webp | ○ |
| 49 | チーズ | おてあげ | cheese.png ／ チーズ.png | cards/cheese.webp | ○ |
| 50 | ぎゅうにく | おてあげ | gyuniku.png ／ ぎゅうにく.png | cards/gyuniku.webp | ○ |
| 51 | すーぷ | おてあげ | soup.png ／ すーぷ.png | cards/soup.webp | ○ |
| 52 | ほっとどっぐ | おてあげ | hotdog.png ／ ほっとどっぐ.png | cards/hotdog.webp | ○ |
| 53 | しょくけん | アイテム | shokuken.png ／ しょくけん.png | cards/shokuken.webp | ○ |
| 54 | しんじゅ | おてあげ | shinju.png ／ しんじゅ.png | cards/shinju.webp | ○ |
| 55 | しゃーく | おてあげ | shark.png ／ しゃーく.png | cards/shark.webp | ○ |
| 56 | そうなん | おてあげ | sounan.png ／ そうなん.png | cards/sounan.webp | ○ |
| 57 | 海月 | おてあげ | kurage.png ／ 海月.png | cards/kurage.webp | ○ |
| 58 | リサイクル | アイテム | recycle.png ／ リサイクル.png | cards/recycle.webp | ○ |
| 59 | そば | おてあげ | soba.png ／ そば.png | cards/soba.webp | ○ |
| 60 | はなび | おてあげ | hanabi.png ／ はなび.png | cards/hanabi.webp | ○ |
| 61 | たぬき | おてあげ | tanuki.png ／ たぬき.png | cards/tanuki.webp | ○ |
| 62 | さむらい | おてあげ | samurai.png ／ さむらい.png | cards/samurai.webp | ○ |
| 63 | シノビ | アイテム | shinobi.png ／ シノビ.png | cards/shinobi.webp | ○ |
| - | トロフィあげ（トロフィー番号のカード。v2.7 から読みこむ） | おてあげ | trophy.png ／ トロフィあげ.png | cards/trophy.webp | ○ |

## パック（`assets-original/packs/` → `public/packs/`）

無い時の仮の絵：手描きの袋にパック名（デイリーは緑と黄色のしまに「デイリー」、大会は青い袋に「たいかい」）。

| パック | 元の絵の名前 | 作られる絵 | 今 |
|---|---|---|---|
| 元祖パック | pack_ganso.png ／ ganso.png ／ 元祖パック.png ／ 元祖.png | packs/pack_ganso.webp | ○ |
| 真・パック | pack_shin.png ／ shin.png ／ 真・パック.png ／ 真.png | packs/pack_shin.webp | ○ |
| よせあつめパック | pack_yoseatsume.png ／ yoseatsume.png ／ よせあつめパック.png ／ よせあつめ.png | packs/pack_yoseatsume.webp | ○ |
| デイリーパック | pack_daily.png ／ daily.png ／ デイリーパック.png ／ デイリー.png | packs/pack_daily.webp | 仮 |
| たいかいパック | pack_taikai.png ／ taikai.png ／ たいかいパック.png ／ たいかい.png | packs/pack_taikai.webp | 仮 |
| トンチキフード | pack_tonchiki.png ／ tonchiki.png ／ トンチキフード.png | packs/pack_tonchiki.webp | ○ |
| 大海原 | pack_ounabara.png ／ ounabara.png ／ 大海原.png | packs/pack_ounabara.webp | ○ |
| ザ・ジャパニーズ | pack_japanese.png ／ japanese.png ／ ザ・ジャパニーズ.png | packs/pack_japanese.webp | ○ |

## ボス（`assets-original/story/` → `public/story/`。ストーリーモード）

無い時は、赤い手描き枠にボスの名前。

| ボス | 元の絵の名前 | 作られる絵 | 今 |
|---|---|---|---|
| おてあげニンゲン | boss_ningen.png ／ ningen.png ／ おてあげニンゲン.png | story/boss_ningen.webp | ○ |
| おてあげウサギ | boss_usagi.png ／ usagi.png ／ おてあげウサギ.png | story/boss_usagi.webp | ○ |
| おてあげザムライ | boss_zamurai.png ／ zamurai.png ／ おてあげザムライ.png | story/boss_zamurai.webp | ○ |
| おてあげドラゴン | boss_dragon.png ／ dragon.png ／ おてあげドラゴン.png | story/boss_dragon.webp | ○ |

## その他の絵（`assets-original/images/` → `public/images/`）

| 絵 | 元の絵の名前 | 作られる絵 | 無い時 | 今 |
|---|---|---|---|---|
| おてあげ（タイトル・メニュー・なまえ・チュートリアルの「おてあげせんせい」など） | otege_up.png ／ おてあげ.png | images/otege_up.webp | 何も出さない（まわりの並びはそのまま） | ○ |
| おてあげコイン | coin.png ／ コイン.png | images/coin.webp | 白旗の手描きコイン | 仮 |
| プレゼントボックス | present.png ／ プレゼント.png | images/present.webp | 手描きの箱 | 仮 |
| 受け取った後の空いた箱 | present_open.png ／ あいたはこ.png ／ 空いた箱.png | images/present_open.webp | 手描きの、ふたが開いて空っぽの箱 | 仮 |
| デイリーミッション（メニューのアイコン） | daily.png ／ デイリー.png | images/daily.webp | 手描きのチェックリスト | 仮 |

## 音楽（`public/audio/bgm/`）

効果音とジングルはプログラムで作るので、ファイルは要りません。音楽はループします。曲が無い場面は無音です。
曲を足したら `node scripts/measure-bgm.mjs` で音の大きさを測り、`src/audio/soundMap.ts` に書きます（戦闘曲は `BATTLE_VOLUME`）。

| 場面 | ファイル名 |
|---|---|
| タイトル・メニュー・なまえ | bgm_title.mp3 |
| デッキ編集・せってい・ルールせつめい・パックガチャ・カードトレード | bgm_deck.mp3 |
| ロビー・CPUたいせん の準備・特別対戦イベント・ストーリーのステージ選択 | bgm_lobby.mp3 |
| 対戦・チュートリアル | battle/battle_01.mp3、battle/battle_02.mp3 …（数は自動。順番はシャッフル） |
| ボス戦（4体共通） | bgm_boss.mp3 |
| ボス戦（ボス別。置いた時だけ共通の曲の代わり） | bgm_boss_ningen.mp3、bgm_boss_zamurai.mp3、bgm_boss_dragon.mp3、bgm_boss_usagi.mp3 |
