// バランスのデータ（2026-12-03。企画者の指示）のまとめ。カードの数値は変えない。前回（docs/balance/ の直下）は消さない。
//   シミュレーション：BALANCE=1 BALANCE_DATE=2026-12-03 npx vitest run tests-balance/d2026-12-03 --maxWorkers=15（CPU の時間は1つの組 約45分。スリープすると止まる）
//   まとめ：node scripts/balance-2026-12-03.mjs（docs/balance/2026-12-03/raw/ から）
// 結果：docs/balance/2026-12-03/ の CSV と 2026-12-03_balance.md
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';

const DATE = '2026-12-03';
const DIR = process.env.BALANCE_OUT ?? `docs/balance/${DATE}`;
const RAW = `${DIR}/raw`;
const NL = String.fromCharCode(10);
const cards = JSON.parse(readFileSync('src/data/cards.json', 'utf8')).cards;
const byNo = new Map(cards.map((c) => [c.no, c]));
const limited = JSON.parse(readFileSync('src/data/packs.json', 'utf8')).limited;
const NEW = cards.filter((c) => c.no >= 49 && c.no <= 63).map((c) => c.no);
const csv = (rows) => String.fromCharCode(0xfeff) + rows.map((r) => r.map((v) => (typeof v === 'string' && /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v)).join(',')).join(NL) + NL;
const kindOf = (c) => (c.kind === 'item' ? 'アイテム' : c.rarity === 'super' ? (limited.includes(c.id) ? 'スーパー（限定）' : 'スーパー') : limited.includes(c.id) ? '通常（限定）' : '通常');
const group = (c) => (c.kind === 'item' ? 'item' : c.rarity === 'super' || limited.includes(c.id) ? 'super' : 'normal');
const GROUP_NAME = { normal: '通常', super: 'スーパー・限定', item: 'アイテム' };
const sign = (x, d = 1) => `${x >= 0 ? '+' : ''}${x.toFixed(d)}`;
const pct = (x, d = 1) => (Number.isFinite(x) ? `${(x * 100).toFixed(d)}%` : '-');

// ---------------------------------------------------------------- 読み込み
const deck = {};
for (const f of readdirSync(RAW).filter((n) => n.startsWith('deck-'))) Object.assign(deck, JSON.parse(readFileSync(`${RAW}/${f}`, 'utf8')));
const duel = {};
for (const f of readdirSync(RAW).filter((n) => n.startsWith('duel-'))) Object.assign(duel, JSON.parse(readFileSync(`${RAW}/${f}`, 'utf8')));
const base = deck['null-0'];
const DECKS = Object.keys(base);
const mv = (st) => {
  const m = st.score / st.games;
  return { m, v: Math.max(0, st.scoreSq / st.games - m * m) / st.games };
};
const baseMv = Object.fromEntries(DECKS.map((d) => [d, mv(base[d])]));

/** 条件ごと：デッキ差（ポイント）・誤差（95%。±ポイント）・デッキ別・試合・引き分け など */
const rows = [];
for (const [key, per] of Object.entries(deck)) {
  if (key === 'null-0') continue;
  const [no, copies] = key.split('-').map(Number);
  const c = byNo.get(no);
  let dsum = 0;
  let vsum = 0;
  const perDeck = {};
  const tot = {};
  for (const d of DECKS) {
    const t = mv(per[d]);
    perDeck[d] = (t.m - baseMv[d].m) * 100;
    dsum += t.m - baseMv[d].m;
    vsum += t.v + baseMv[d].v;
    for (const [k, v] of Object.entries(per[d])) tot[k] = (tot[k] ?? 0) + v;
  }
  const delta = (dsum / DECKS.length) * 100;
  const err = 1.96 * Math.sqrt(vsum / DECKS.length ** 2) * 100;
  rows.push({ no, copies, c, delta, err, perDeck, tot, isNew: NEW.includes(no) });
}
const rowOf = (no, copies) => rows.find((r) => r.no === no && r.copies === copies);
const baseGames = DECKS.reduce((t, d) => t + base[d].games, 0);
const baseRate = DECKS.reduce((t, d) => t + base[d].score, 0) / baseGames;
const baseErr = 1.96 * Math.sqrt(DECKS.reduce((t, d) => t + baseMv[d].v, 0) / DECKS.length ** 2) * 100;

// ---------------------------------------------------------------- 順位（グループの中。1枚のデッキ差の大きい順）
const rank = {};
for (const g of ['normal', 'super', 'item']) {
  const list = rows.filter((r) => r.copies === 1 && group(r.c) === g).sort((a, b) => b.delta - a.delta);
  list.forEach((r, i) => (rank[r.no] = { g, rank: i + 1, of: list.length }));
  const more = g === 'normal' ? 3 : g === 'item' ? 2 : null;
  if (more) {
    const l2 = rows.filter((r) => r.copies === more && group(r.c) === g).sort((a, b) => b.delta - a.delta);
    l2.forEach((r, i) => (rank[r.no].rankMore = i + 1));
  }
}

// ---------------------------------------------------------------- 今の強いカード 上位5枚（No 1〜48 のおてあげ。1枚のデッキ差）
const top5 = rows.filter((r) => r.copies === 1 && r.no <= 48 && r.c.kind === 'otege').sort((a, b) => b.delta - a.delta).slice(0, 5).map((r) => r.no);
const duelOf = (n, o) => duel[`${n}-${o}`];

// ---------------------------------------------------------------- CSV
const deckCsv = [
  ['No', '名前', '種類', '新しいカード', '入れた枚数', 'デッキ差（ポイント。3デッキの平均）', '誤差（95%。±ポイント）', 'デッキA', 'デッキB', 'デッキC', '試合', '引き分け（決着しない）', '場に出した試合の割合（おてあげ）', '試合の終わりに手札に残った割合', '1試合あたりのアイテム（入れかえた側）', '1試合あたりの交代（入れかえた側）'],
  ...[...rows]
    .sort((a, b) => a.no - b.no || a.copies - b.copies)
    .map((r) => [
      r.no, r.c.name, kindOf(r.c), r.isNew ? '○' : '', r.copies, sign(r.delta, 2), r.err.toFixed(2), ...DECKS.map((d) => sign(r.perDeck[d], 2)), r.tot.games, pct(r.tot.draws / r.tot.games, 2),
      r.c.kind === 'otege' ? pct(r.tot.placedGames / r.tot.games) : '', pct(r.tot.inHand / (r.tot.games * r.copies)), (r.tot.items / r.tot.games).toFixed(2), (r.tot.swaps / r.tot.games).toFixed(2),
    ]),
];
writeFileSync(`${DIR}/${DATE}_deck.csv`, csv(deckCsv));

const rankCsv = [['グループ', '順位（1枚）', '全体の数', 'No', '名前', '種類', '新しいカード', 'デッキ差 1枚', '誤差 1枚', '順位（3枚・アイテムは2枚）', 'デッキ差 3枚・2枚', '誤差 3枚・2枚']];
for (const g of ['normal', 'super', 'item']) {
  for (const r of rows.filter((x) => x.copies === 1 && group(x.c) === g).sort((a, b) => b.delta - a.delta)) {
    const more = rowOf(r.no, g === 'normal' ? 3 : g === 'item' ? 2 : 0);
    rankCsv.push([GROUP_NAME[g], rank[r.no].rank, rank[r.no].of, r.no, r.c.name, kindOf(r.c), r.isNew ? '○' : '', sign(r.delta, 2), r.err.toFixed(2), more ? rank[r.no].rankMore : '', more ? sign(more.delta, 2) : '', more ? more.err.toFixed(2) : '']);
  }
}
writeFileSync(`${DIR}/${DATE}_rank.csv`, csv(rankCsv));

const newOtege = NEW.filter((n) => byNo.get(n).kind === 'otege');
const duelCsv = [['No', '名前', ...top5.map((o) => `${byNo.get(o).name} との勝率`), ...top5.map((o) => `${byNo.get(o).name} 引き分け`), '試合（1組）']];
for (const n of newOtege) duelCsv.push([n, byNo.get(n).name, ...top5.map((o) => (duelOf(n, o).rate * 100).toFixed(1) + '%'), ...top5.map((o) => duelOf(n, o).draws), 2000]);
writeFileSync(`${DIR}/${DATE}_duel_top5.csv`, csv(duelCsv));

// CPU の使い方（新しいカード）
const cpu = [];
for (const n of NEW) {
  const c = byNo.get(n);
  for (const r of rows.filter((x) => x.no === n)) {
    const t = r.tot;
    cpu.push({
      no: n, name: c.name, copies: r.copies, kind: c.kind,
      placed: c.kind === 'otege' ? t.placedGames / t.games : NaN,
      inHand: t.inHand / (t.games * r.copies),
      usePerGame: c.kind === 'item' ? t.itemUse / t.games : NaN,
      skipPerGame: c.kind === 'item' ? t.itemSkipTurns / t.games : NaN,
      fdNoAttack: t.fdNoAttack, fdWorse: t.fdWorse, fdChances: t.fdBetterChances, fdMissed: t.fdBetterMissed,
      bt: t.btChoices, btKoAvail: t.btKoAvail, btKoPicked: t.btKoPicked,
      powTurns: t.powTurns, powSwapOut: t.powSwapOut,
      sharkDiscard: t.sharkDiscard, sharkOtege: t.sharkDiscardOtege,
      draws: t.draws / t.games,
    });
  }
}
writeFileSync(
  `${DIR}/${DATE}_cpu.csv`,
  csv([
    ['No', '名前', '入れた枚数', '場に出した試合の割合（おてあげ）', '試合の終わりに手札に残った割合', 'アイテムを使った回数（1試合あたり）', '使えるのに使わずに終えたターン（1試合あたり）', 'しょくけん：攻撃の無いターンに使った', 'しょくけん：1の目が平均より弱い時に使った', 'しょくけん：1の目が平均より強い場面', 'しょくけん：そのうち使わなかった', 'ベンチへのダメージ：相手を選んだ回数', '倒せる相手がいた', 'そのうち倒せる相手を選んだ', 'さむらい：攻撃力が上がったままのターン', '攻撃力が上がったまま交代', 'しゃーく：捨てる選び', 'おてあげを捨てた', '引き分け（決着しない）'],
    ...cpu.map((x) => [x.no, x.name, x.copies, pct(x.placed), pct(x.inHand), Number.isFinite(x.usePerGame) ? x.usePerGame.toFixed(2) : '', Number.isFinite(x.skipPerGame) ? x.skipPerGame.toFixed(2) : '', x.fdNoAttack, x.fdWorse, x.fdChances, x.fdMissed, x.bt, x.btKoAvail, x.btKoPicked, x.powTurns, x.powSwapOut, x.sharkDiscard, x.sharkOtege, pct(x.draws, 2)]),
  ]),
);

// ---------------------------------------------------------------- markdown
const md = [];
md.push(`# バランスのデータ（${DATE}）`, '');
md.push('調整案は書かない。数字だけ。カードの数値は変えていない。前回（v2.7）の結果は `docs/balance/` の直下にそのまま残してある。', '');
md.push('## 調べ方', '');
md.push('- 対象：main と update-next の cards.json を比べて、新しく入れたカード15枚（No 49〜63）。数値・効果を変えたカードは無い。基準として、ほかの全カード（No 1〜48。トロフィあげは外す）も同じ方法で測った。');
md.push('- 前回のシミュレーション（`tests-balance/lib.ts`）の基準のデッキ3つ（基本のおてあげ5種類×3枚。前回と同じ中身）を使った。入れかえる札（A＝よつあし・B＝さんぼん・C＝はさみ）を、調べるカードに入れかえる。');
md.push('  - 通常のおてあげ：1枚・3枚／アイテム：1枚・2枚／スーパー・限定：1枚');
md.push(`- CPU は両方「つよい」。1つの条件につき 3デッキ × 668試合 ＝ 2004試合（先攻・後攻は半分ずつ。決まった種）。入れかえない時（基準どうし）は 3デッキ × 2000試合 ＝ ${baseGames}試合で、勝率 ${(baseRate * 100).toFixed(1)}%（誤差 ±${baseErr.toFixed(2)}）。`);
md.push('- デッキ差：入れかえたデッキの勝率 − 入れかえない時の勝率（デッキごとに引いて3デッキで平均。ポイント）。誤差は95%の範囲（入れかえない時の ぶれも入れる）。引き分けは 0.5勝。');
md.push(`- 上位5枚との1対1：前回と同じ「おてあげ1体どうし（アイテム・ベンチ・山札・手札なし）」の対戦を、1組 2000試合（先攻・後攻は半分ずつ）。上位5枚は、今あるおてあげ（No 1〜48）の「1枚のデッキ差」の上位5枚：${top5.map((o) => byNo.get(o).name).join('・')}。`);
md.push('  - この対戦はベンチと手札が無いので、ベンチへのダメージ（ぎゅうにく・そば の 1〜5）と、手札の枚数で決まるダメージ・回復（しゃーく）は 0 になる。ほっとどっぐ の交代も起きない。');
md.push('- 動かし方：`BALANCE=1 BALANCE_DATE=2026-12-03 npx vitest run tests-balance/d2026-12-03 --maxWorkers=15` → `node scripts/balance-2026-12-03.mjs`', '');

md.push('## 新しく入れたカード', '');
md.push(`| No | カード | 種類 | 枚数 | デッキ差 | 誤差（±） | ${top5.map((o) => `vs ${byNo.get(o).name}`).join(' | ')} |`);
md.push(`|---|---|---|---|---|---|${top5.map(() => '---').join('|')}|`);
for (const n of NEW) {
  for (const r of rows.filter((x) => x.no === n).sort((a, b) => a.copies - b.copies)) {
    const d = r.copies === 1 && r.c.kind === 'otege' ? top5.map((o) => pct(duelOf(n, o).rate)) : top5.map(() => '');
    md.push(`| ${n} | ${r.c.name} | ${kindOf(r.c)} | ${r.copies} | ${sign(r.delta)} | ${r.err.toFixed(1)} | ${d.join(' | ')} |`);
  }
}
md.push('');

for (const g of ['normal', 'super', 'item']) {
  const more = g === 'normal' ? 3 : g === 'item' ? 2 : null;
  md.push(`## 全カードの順位：${GROUP_NAME[g]}（1枚のデッキ差の大きい順）`, '');
  md.push(more ? `| 順位 | No | カード | 新 | デッキ差 1枚 | 誤差 | 順位 ${more}枚 | デッキ差 ${more}枚 | 誤差 |` : '| 順位 | No | カード | 新 | デッキ差 1枚 | 誤差 |');
  md.push(more ? '|---|---|---|---|---|---|---|---|---|' : '|---|---|---|---|---|---|');
  for (const r of rows.filter((x) => x.copies === 1 && group(x.c) === g).sort((a, b) => b.delta - a.delta)) {
    const m = more ? rowOf(r.no, more) : null;
    md.push(`| ${rank[r.no].rank} | ${r.no} | ${r.c.name} | ${r.isNew ? '○' : ''} | ${sign(r.delta)} | ${r.err.toFixed(1)} |${m ? ` ${rank[r.no].rankMore} | ${sign(m.delta)} | ${m.err.toFixed(1)} |` : ''}`);
  }
  md.push('');
}

md.push('## CPU（つよい）の使い方：新しいカード', '');
md.push('| No | カード | 枚数 | 場に出した試合 | 終わりに手札に残った | アイテムを使った（1試合） | 使えるのに使わず終えたターン（1試合） | 引き分け |');
md.push('|---|---|---|---|---|---|---|---|');
for (const x of cpu) md.push(`| ${x.no} | ${x.name} | ${x.copies} | ${pct(x.placed)} | ${pct(x.inHand)} | ${Number.isFinite(x.usePerGame) ? x.usePerGame.toFixed(2) : '-'} | ${Number.isFinite(x.skipPerGame) ? x.skipPerGame.toFixed(2) : '-'} | ${pct(x.draws, 2)} |`);
md.push('');
const sum = (no, k) => cpu.filter((x) => x.no === no).reduce((t, x) => t + x[k], 0);
md.push('| 確かめたこと | 数 |', '|---|---|');
md.push(`| しょくけん：攻撃の無いターン（先攻の1ターン目）に使った | ${sum(53, 'fdNoAttack')} |`);
md.push(`| しょくけん：1の目のダメージが6つの目の平均より小さい時に使った | ${sum(53, 'fdWorse')} |`);
md.push(`| しょくけん：1の目のダメージが平均より大きく、使えた場面 → そのうち使わずにターンを終えた | ${sum(53, 'fdChances')} → ${sum(53, 'fdMissed')} |`);
md.push(`| ぎゅうにく・そば：ベンチへのダメージで、倒せる相手がいた → そのうち倒せる相手を選んだ | ${sum(50, 'btKoAvail') + sum(59, 'btKoAvail')} → ${sum(50, 'btKoPicked') + sum(59, 'btKoPicked')}（選んだ回数 ${sum(50, 'bt') + sum(59, 'bt')}） |`);
md.push(`| さむらい：攻撃力が上がったままのターン → そのうち自分で交代した | ${sum(62, 'powTurns')} → ${sum(62, 'powSwapOut')} |`);
md.push(`| しゃーく：手札を1枚捨てる選び → おてあげを捨てた | ${sum(55, 'sharkDiscard')} → ${sum(55, 'sharkOtege')} |`);
md.push('');
md.push('### CPU の使い方で、数字がゆがんでいるかもしれない所', '');
{
  const zero = rows.filter((r) => r.copies === 1 && r.c.kind === 'otege' && r.tot.placedGames / r.tot.games < 0.01).sort((a, b) => a.no - b.no);
  md.push(`- 場に出した試合が1%未満（1枚の時）のおてあげ：${zero.map((r) => `${r.c.name}${r.isNew ? '（新）' : ''}`).join('・')}。CPU は手札のおてあげのうち、見積もりの価値（otegeValue）が一番高いものを出すので、基準のデッキのおてあげより価値が低く見積もられるカードは、ほとんど場に出ない。このカードのデッキ差は「カードの強さ」より「使える札が1枚減った」に近い。`);
}
md.push(`- しょくけん：使ったのは 1試合 ${(cpu.filter((x) => x.no === 53).reduce((t, x) => t + x.usePerGame, 0) / 2).toFixed(2)}回（1枚・2枚の平均）。1の目のダメージが平均より大きい場面 ${sum(53, 'fdChances')} 回のうち ${sum(53, 'fdMissed')} 回は使わなかった。CPU が使うのは「1の目で倒せる」か「1の目の よさ が平均より15以上高い」時だけ。使ってはいけない場面（攻撃の無いターン・1の目が弱い時）に使ったのは ${sum(53, 'fdNoAttack') + sum(53, 'fdWorse')}回。`);
md.push('- リサイクル：使った回数 0。基準のデッキにはほかのアイテムが無く、リサイクルは自分を選べないので、使える場面が1回も無かった（使えるのに使わなかったターンも 0）。');
md.push(`- しゃーく：捨てる選び ${sum(55, 'sharkDiscard')} 回は全部おてあげ。基準のデッキはおてあげだけなので、ほかに選べるカードが無い。`);
md.push('- 1対1（上位5枚）：ベンチ・手札が無いので、ぎゅうにく・そば（1〜5の目）・しゃーく・ほっとどっぐ の交代は、本来の効果が出ない。');
md.push('- シミュレーションの記録で、13の組が「時間切れ（8時間）」と出た。パソコンがスリープして止まっていた間も時間に数えたため。結果は全部の条件で全試合そろっている（1条件 2004試合、基準 6000試合）。次からは時間切れを24時間にした。');
md.push('');
md.push('## ファイル', '');
md.push(`- ${DATE}_deck.csv（全部の条件）・${DATE}_rank.csv（グループの中の順位）・${DATE}_duel_top5.csv（上位5枚との1対1）・${DATE}_cpu.csv（CPU の使い方）。Excel で開ける（UTF-8）`);
md.push('- raw/：シミュレーションの結果そのもの（JSON）');
md.push('- シミュレーション：tests-balance/d2026-12-03/（lib2.ts）、まとめ：scripts/balance-2026-12-03.mjs');
writeFileSync(`${DIR}/${DATE}_balance.md`, md.join(NL) + NL);
console.log('ok', rows.length, '条件', 'top5', top5.map((o) => byNo.get(o).name).join(','));
