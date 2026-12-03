import { describe, expect, it } from 'vitest';
import { CHAT, chatDay, fileShardOf } from '../src/chat/chatConfig';
import { chatLength, chatMentions, chatTextOk, cleanChatText, safeHref, tokenizeChat } from '../src/chat/chatText';
import { checkChatFile, sniffChatFile } from '../src/chat/fileType';
import { findNgWord, ngList, normalizeForNg } from '../src/chat/ngword';
import raw from '../src/data/ngwords.json';

/** チャット（企画者の指示）：端末と Worker が同じに使う決まり */

const bytes = (...xs: (number | string)[]) =>
  new Uint8Array(xs.flatMap((x) => (typeof x === 'string' ? [...x].map((c) => c.charCodeAt(0)) : [x])));

describe('C01 字数（① 150字まで）', () => {
  it('150字まで送れる。151字は送れない。絵文字も1字', () => {
    expect(chatTextOk('あ'.repeat(150))).toBe(true);
    expect(chatTextOk('あ'.repeat(151))).toBe(false);
    expect(chatLength('😀'.repeat(150))).toBe(150);
    expect(chatTextOk('😀'.repeat(151))).toBe(false);
  });
  it('前後の空白・見えない文字を外し、空行は1つまで', () => {
    expect(cleanChatText('  あ\u200b\r\n\n\n\nい  ')).toBe('あ\n\nい');
  });
});

describe('C02 NG ワード（② 書き方を変えても見つかる）', () => {
  it('一覧はデータファイル（src/data/ngwords.json）。子ども向けの基本的なことばが入っている', () => {
    expect(raw.words.length).toBeGreaterThan(20);
    expect(ngList()).toContain('しね');
  });
  it('ひらがな・カタカナ・全角・半角・空白・記号・大文字を変えても見つかる', () => {
    for (const s of ['しね', 'シネ', 'ｼﾈ', 'し ね', 'し・ね', 'し　ね！', 'お前 シ_ネ よ', 'ころ💀す']) expect(findNgWord(s), s).not.toBeNull();
    expect(normalizeForNg('ｼﾈ！ Ａb')).toBe('しねab');
    expect(findNgWord('Ｆ ｕ ｃ ｋ')).not.toBeNull();
  });
  it('ふつうの文は通る', () => {
    for (const s of ['こんにちは！', 'はなび つよい', '@c たいせん しよう', 'https://example.com']) expect(findNgWord(s), s).toBeNull();
  });
  it('一覧を変えれば、その一覧で止まる（企画者が足したり消したりできる）', () => {
    expect(findNgWord('ぴーまん きらい', ngList(['ピーマン']))).toBe('ぴーまん');
    expect(findNgWord('しね', ngList([]))).toBeNull();
  });
});

describe('C03 ファイルの種類は中身で（⑤）', () => {
  it('jpg・png・gif・mp3・mp4 を先頭のバイトで見分ける', () => {
    expect(sniffChatFile(bytes(0xff, 0xd8, 0xff, 0xe0, 0, 0))).toBe('jpg');
    expect(sniffChatFile(bytes(0x89, 'PNG', 0x0d, 0x0a, 0x1a, 0x0a, 0))).toBe('png');
    expect(sniffChatFile(bytes('GIF89a', 0, 0))).toBe('gif');
    expect(sniffChatFile(bytes('GIF87a'))).toBe('gif');
    expect(sniffChatFile(bytes('ID3', 4, 0))).toBe('mp3');
    expect(sniffChatFile(bytes(0xff, 0xfb, 0x90, 0x64))).toBe('mp3');
    expect(sniffChatFile(bytes(0, 0, 0, 0x20, 'ftypisom', 0, 0))).toBe('mp4');
    expect(sniffChatFile(bytes(0, 0, 0, 0x20, 'ftypmp42', 0, 0))).toBe('mp4');
  });
  it('拡張子を変えたファイル（svg・html・exe・heic・mov・AAC）は送れない', () => {
    expect(sniffChatFile(bytes('<svg xmlns="http://www.w3.org/2000/svg">'))).toBeNull();
    expect(sniffChatFile(bytes('<?xml version="1.0"?><svg>'))).toBeNull();
    expect(sniffChatFile(bytes('<html><script>alert(1)</script>'))).toBeNull();
    expect(sniffChatFile(bytes('MZ', 0x90, 0))).toBeNull();
    expect(sniffChatFile(bytes(0, 0, 0, 0x18, 'ftypheic', 0))).toBeNull();
    expect(sniffChatFile(bytes(0, 0, 0, 0x14, 'ftypqt  ', 0))).toBeNull();
    expect(sniffChatFile(bytes(0xff, 0xf1, 0x50, 0x80))).toBeNull();
    expect(checkChatFile(new Uint8Array(0))).toEqual({ ok: false, reason: 'empty' });
  });
  it('上限：jpg・png 1MB、gif・mp3・mp4 2MB', () => {
    const big = (head: Uint8Array, n: number) => {
      const b = new Uint8Array(n);
      b.set(head);
      return b;
    };
    const jpg = bytes(0xff, 0xd8, 0xff, 0xe0);
    const gif = bytes('GIF89a');
    expect(checkChatFile(big(jpg, 1024 * 1024))).toEqual({ ok: true, kind: 'jpg' });
    expect(checkChatFile(big(jpg, 1024 * 1024 + 1))).toEqual({ ok: false, reason: 'size' });
    expect(checkChatFile(big(gif, 2 * 1024 * 1024))).toEqual({ ok: true, kind: 'gif' });
    expect(checkChatFile(big(gif, 2 * 1024 * 1024 + 1))).toEqual({ ok: false, reason: 'size' });
  });
});

describe('C04 URL・@c・@ID（⑥）', () => {
  it('http・https の URL だけリンクにする。javascript: などはリンクにしない', () => {
    expect(tokenizeChat('みて https://example.com/a?b=1。')).toEqual([
      { k: 'text', s: 'みて ' },
      { k: 'url', s: 'https://example.com/a?b=1', href: 'https://example.com/a?b=1' },
      { k: 'text', s: '。' },
    ]);
    for (const s of ['javascript:alert(1)', 'JaVaScRiPt:alert(1)', 'data:text/html,<b>x</b>', 'vbscript:x', 'file:///c:/x', '//evil.example', 'http:/x'])
      expect(tokenizeChat(s).every((t) => t.k === 'text'), s).toBe(true);
    expect(safeHref('javascript:alert(1)')).toBeNull();
    // URL の中に javascript: を入れても、リンク先は http(s) のまま
    const t = tokenizeChat('http://x.example/javascript:alert(1)').find((x) => x.k === 'url');
    expect(t && t.k === 'url' && t.href.startsWith('http://x.example/')).toBe(true);
  });
  it('HTML の文字はそのまま（部品はただの文字）', () => {
    expect(tokenizeChat('<img src=x onerror=alert(1)>')).toEqual([{ k: 'text', s: '<img src=x onerror=alert(1)>' }]);
  });
  it('@c は全員、@ID（ハイフンあり・なし・全角の＠）はその人', () => {
    expect(chatMentions('@c あつまれ')).toEqual({ all: true, ids: [] });
    expect(chatMentions('＠Ｃ あつまれ')).toEqual({ all: true, ids: [] });
    expect(chatMentions('@cat は ちがう')).toEqual({ all: false, ids: [] });
    expect(chatMentions('@12345-67890-12345 と @123456789012345 と @12345-67890-12345')).toEqual({ all: false, ids: ['123456789012345'] });
    expect(chatMentions('@11111-11111-11111 @22222222222222222')).toEqual({ all: false, ids: ['111111111111111'] });
    expect(tokenizeChat('やあ @c と @12345-67890-12345').map((x) => x.k)).toEqual(['text', 'all', 'text', 'user']);
  });
});

describe('C05 1日の区切りとファイルの置き場所', () => {
  it('1日はデイリーミッションと同じ時刻（日本時間の resetHour）で切りかわる', () => {
    const at = (s: string) => Date.parse(s);
    const h = String(CHAT.resetHour).padStart(2, '0');
    expect(chatDay(at(`2026-12-10T${h}:00:00+09:00`)) - chatDay(at(`2026-12-10T${h}:00:00+09:00`) - 1)).toBe(1);
    expect(chatDay(at(`2026-12-10T${h}:00:00+09:00`) + 23 * 3600e3)).toBe(chatDay(at(`2026-12-10T${h}:00:00+09:00`)));
  });
  it('ファイルは 8つのデータベースを4日ずつ順に使う（一回り32日。30日で消すので重ならない）', () => {
    const shards = Array.from({ length: 64 }, (_, i) => fileShardOf(20000 + i));
    expect(new Set(shards).size).toBe(8);
    for (let i = 0; i < 64; i++) expect(fileShardOf(20000 + i)).toBe(fileShardOf(20000 + i + 32));
    expect(CHAT.fileShards * CHAT.shardDays).toBeGreaterThan(CHAT.retentionDays);
    // 1つのデータベースに入る最大：4日 × 100MB ＝ 400MB（無料プランは1つ 500MB）
    expect(CHAT.shardDays * CHAT.allBytesPerDay).toBeLessThanOrEqual(400 * 1024 * 1024);
    expect(CHAT.chunkBytes).toBeLessThan(2_000_000);
  });
});
