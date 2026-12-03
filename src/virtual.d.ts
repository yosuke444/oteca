/** 戦闘曲の一覧（vite.config.ts の battleBgm が public/audio/bgm/battle/ を数えて作る。SPEC §10-2） */
declare module 'virtual:battle-bgm' {
  /** id はファイル名から拡張子を除いたもの（例 battle_01）。files は .mp3（と、あれば同名の .ogg） */
  const tracks: { id: string; files: string[] }[];
  export default tracks;
}

/** public/audio/ の中の音のファイル（例 bgm/bgm_title.mp3、se/se_click.mp3）。vite.config.ts の battleBgm が作る */
declare module 'virtual:audio-files' {
  const files: string[];
  export default files;
}

declare module 'virtual:image-files' {
  /** public/images・public/packs・public/story・public/cards の中の絵（例 images/coin.webp、packs/pack_ganso.webp） */
  const files: string[];
  export default files;
}

/** kuromoji.js の中身（チャットの「漢字 → ひらがな」。src/chat/kanaWorker.ts）。辞書の読みこみは自分で行うので、組み立ての部品だけを使う */
declare module 'kuromoji/src/dict/DynamicDictionaries.js' {
  export default class DynamicDictionaries {
    loadTrie(base: Int32Array, check: Int32Array): this;
    loadTokenInfoDictionaries(tokenInfo: Uint8Array, pos: Uint8Array, targetMap: Uint8Array): this;
    loadConnectionCosts(cc: Int16Array): this;
    loadUnknownDictionaries(unk: Uint8Array, unkPos: Uint8Array, unkMap: Uint8Array, catMap: Uint8Array, compat: Uint32Array, invoke: Uint8Array): this;
  }
}
declare module 'kuromoji/src/Tokenizer.js' {
  import type DynamicDictionaries from 'kuromoji/src/dict/DynamicDictionaries.js';
  export default class Tokenizer {
    constructor(dic: DynamicDictionaries);
    tokenize(text: string): { surface_form: string; reading?: string }[];
  }
}
