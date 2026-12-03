import { describe, expect, it } from 'vitest';
import { hira } from '../src/i18n/ja-hira';
import { kanji } from '../src/i18n/ja-kanji';
import { shouldAskPush } from '../src/online/push';

/** チャットのプッシュ通知（企画者の指示）：メニューで聞くか・スマホのやり方の文 */

describe('PU01 「チャットの つうちを うけとる？」を聞くか（⑪）', () => {
  it('まだ選んでいない・ブラウザがまだ聞いていない人に聞く', () => {
    expect(shouldAskPush({}, 'default', false)).toBe(true);
    // iPhone の Safari のタブ（通知が無い）：「うける」で やり方を出すために聞く
    expect(shouldAskPush({}, 'unsupported', false)).toBe(true);
  });
  it('「あとで」：この起動の間は聞かない（次に開いた時はまた聞く）', () => {
    expect(shouldAskPush({}, 'default', true)).toBe(false);
    expect(shouldAskPush({}, 'default', false)).toBe(true);
  });
  it('「うける」「うけない」を選んだ人・オンの人には もう聞かない', () => {
    expect(shouldAskPush({ asked: 'yes' }, 'default', false)).toBe(false);
    expect(shouldAskPush({ asked: 'no' }, 'default', false)).toBe(false);
    expect(shouldAskPush({ on: true }, 'default', false)).toBe(false);
  });
  it('すでに許可している人・ブラウザで断った人には聞かない', () => {
    expect(shouldAskPush({}, 'granted', false)).toBe(false);
    expect(shouldAskPush({}, 'denied', false)).toBe(false);
  });
});

describe('PU02 スマホで つうちを うけとる ほうほう（⑫ 言語の設定で切りかわる・企画者の文そのまま）', () => {
  it('ひらがな', () => {
    expect(hira.push.guide.join('\n')).toBe(`【iPhone・iPad】
1. Safari で オテカを ひらく
2. がめんの したの「きょうゆう」ボタン（しかくから うえむきの やじるし）を おす
3.「ホームがめんに ついか」を おして、「ついか」を おす
4. ホームがめんに できた オテカから ひらく
5. 「つうちを うけとる」を おして、「きょか」を おす
※ iOS 16.4 より あたらしい ものだけ つかえます
【Android】
1. Chrome で オテカを ひらく
2. 「つうちを うけとる」を おして、「きょか」を おす
【ことわって しまった とき】
・iPhone：「せってい」アプリ →「つうち」→「オテカ」→「つうちを きょか」を オン
・Android：アドレスの よこの マーク →「きょか」または「つうち」→ きょか`);
  });
  it('漢字', () => {
    expect(kanji.push.guide.join('\n')).toBe(`【iPhone・iPad】
1. Safari でオテカを開く
2. 画面の下の「共有」ボタン（四角から上向きの矢印）を押す
3.「ホーム画面に追加」を押して、「追加」を押す
4. ホーム画面にできたオテカから開く
5.「通知を受け取る」を押して、「許可」を押す
※ iOS 16.4 以降で使えます
【Android】
1. Chrome でオテカを開く
2.「通知を受け取る」を押して、「許可」を押す
【断ってしまった時】
・iPhone：「設定」アプリ →「通知」→「オテカ」→「通知を許可」をオン
・Android：アドレスの横のマーク →「権限」または「通知」→ 許可`);
  });
  it('通知の文（名前だけ。メッセージの文は入れない）', () => {
    expect(hira.push.callAll('あお')).toBe('あおさんが チャットで みんなを よんでいるよ');
    expect(kanji.push.callAll('あお')).toBe('あおさんがチャットでみんなを呼んでいるよ');
    expect(hira.push.callYou('あお')).toBe('あおさんが チャットで あなたを よんでいるよ');
    expect(kanji.push.callYou('あお')).toBe('あおさんがチャットであなたを呼んでいるよ');
  });
});
