import { gsap } from 'gsap';
import type { GameEvent } from '../../engine/types';
import { dieSvg } from '../dice';
import { holdDie } from '../dieSlot';
import type { FxEnv, StepContext } from '../env';
import { type Box, type Point, STAGE_CENTER, boxOf, centerOf, rand, spawn, spawnSvg } from '../overlay';
import { cardCenter, drawPaths, flash, onomatopoeia, particles, penWrite, shake } from '../parts';
import { play, wait } from '../timing';
import { t } from '../../i18n';

/**
 * ミニアップデート①の新しい仕組みの演出（企画者がテーマを決めたもの）
 * 1. 鏡を張る時 2. 鏡を張っている間（カードの見た目と数字は BattleCard・card.css） 3. 鏡で返す時
 * 4. ベンチへのダメージ 5. 裏から表になる時 6. 出目が1になる時 7. 攻撃力が上がる時
 * 強さの順は「発動の瞬間 ＞ 発動前の予告 ＞ 発動後の名残り」。名残りは必ず消える。
 * どれも見た目だけを動かす（ゲームの状態は書き換えない）。時間は GSAP 全体の速さ（fxSpeed）で短くなり、
 * 「演出をへらす」の時は粒子・画面揺れ・フラッシュを出さない（parts の道具がそうしている）。
 * そのほか【仮演出】（今ある演出の組み合わせ）：たぬきの まねる・リサイクル・しょくけんを使った時・鏡が消えた時
 */

/** 黄色のキラキラ（鏡の光） */
const YELLOW = ['var(--super-gold)', 'var(--fx-onom-fill)', 'var(--pen-yellow)', 'var(--fx-flash)'];

/** 4つの角を持つ光の星（キラリ）の SVG */
function glintSvg(size: number): string {
  const r = size / 2;
  const k = r * 0.16;
  const d = `M0 ${-r} C${k} ${-k} ${k} ${-k} ${r} 0 C${k} ${k} ${k} ${k} 0 ${r} C${-k} ${k} ${-k} ${k} ${-r} 0 C${-k} ${-k} ${-k} ${-k} 0 ${-r} Z`;
  return `<svg viewBox="${-r} ${-r} ${size} ${size}" width="${size}" height="${size}"><path d="${d}" fill="var(--fx-flash)" stroke="var(--super-gold)" stroke-width="${Math.max(2, size / 40)}" stroke-linejoin="round"/></svg>`;
}

/**
 * 光の反射がキラリと光る（鏡を張る時・返す時の共通）：
 * 予告＝カードがすっと明るくなる → 瞬間＝光の帯がカードを斜めに走り、角に大きな星がキラリ・光の輪・黄色のキラキラが飛ぶ → 名残り＝小さな粒が舞って消える
 */
async function mirrorGlint(env: FxEnv, uid: string, strong: boolean): Promise<void> {
  const card = env.cardEl(uid);
  const b = boxOf(env, card);
  if (!b) return;
  const c = { x: b.x + b.w / 2, y: b.y + b.h / 2 };
  env.sound('se_mirror');
  // 予告：カードがふっと明るく、少し持ち上がる
  if (card) await play(gsap.to(card, { y: -6, scale: 1.03, filter: 'brightness(1.18)', duration: 0.18, ease: 'power1.out' }));
  // 瞬間：光の帯（斜めの白い帯がカードの上を走る）
  const sweep = spawn(env, 'fx-mirror-sweep', { x: b.x, y: b.y });
  Object.assign(sweep.style, { width: `${b.w}px`, height: `${b.h}px`, translate: '0 0' });
  gsap.fromTo(sweep, { '--sweep': '-60%' }, { '--sweep': '160%', duration: 0.42, ease: 'power2.inOut', onComplete: () => sweep.remove() });
  // 角の大きな星と、まんなかの小さな星
  const big = spawn(env, 'fx-glint', { x: b.x + b.w - 10, y: b.y + 14 }, glintSvg(strong ? 150 : 110));
  const small = spawn(env, 'fx-glint', { x: b.x + 22, y: b.y + b.h * 0.62 }, glintSvg(strong ? 70 : 54));
  gsap.fromTo(big, { scale: 0, rotate: -45, opacity: 1 }, { keyframes: [{ scale: 1.25, rotate: 20, duration: 0.2, ease: 'back.out(3)' }, { scale: 0, rotate: 70, opacity: 0, duration: 0.35, ease: 'power2.in' }], onComplete: () => big.remove() });
  gsap.fromTo(small, { scale: 0, rotate: 30 }, { keyframes: [{ scale: 1.1, rotate: 0, duration: 0.18, delay: 0.1, ease: 'back.out(3)' }, { scale: 0, rotate: -40, opacity: 0, duration: 0.3 }], onComplete: () => small.remove() });
  // 光の輪
  const ring = spawn(env, 'fx-mirror-ring', c);
  gsap.fromTo(ring, { scale: 0.3, opacity: 0.95 }, { scale: strong ? 3.2 : 2.4, opacity: 0, duration: 0.55, ease: 'power2.out', onComplete: () => ring.remove() });
  if (strong) void flash(env, 0.25, 0.5);
  // 黄色のキラキラを飛ばす
  particles(env, { kind: 'spark', x: c.x, y: c.y, count: strong ? 56 : 34, colors: YELLOW, speed: [180, 620], size: [5, 12], life: [0.5, 1.1], gravity: 120, drag: 0.6, area: 40 });
  particles(env, { kind: 'plus', x: b.x + b.w - 10, y: b.y + 14, count: strong ? 16 : 10, colors: YELLOW, speed: [80, 260], size: [6, 11], life: [0.6, 1.2], gravity: -30, drag: 0.5 });
  void onomatopoeia(env, { x: b.x + b.w + 40, y: b.y + 30 }, t().fx.mirrorShine, strong);
  if (card) gsap.to(card, { y: 0, scale: 1, filter: 'brightness(1)', duration: 0.35, delay: 0.15, ease: 'power2.out', clearProps: 'transform,scale,filter' });
  await wait(strong ? 520 : 380);
  // 名残り：小さな粒がふわっと舞って消える（必ず消える）
  particles(env, { kind: 'spark', x: c.x, y: c.y - 20, count: 10, colors: YELLOW, angle: -Math.PI / 2, spread: 1.2, speed: [30, 90], size: [3, 6], life: [0.5, 0.9], gravity: -40, area: b.w / 2 });
}

// ---------------------------------------------------------------- 1. 鏡を張る時

export async function mirrorSetBefore(env: FxEnv, e: Extract<GameEvent, { type: 'MirrorSet' }>): Promise<void> {
  await mirrorGlint(env, e.uid, true);
}

// ---------------------------------------------------------------- 3. 鏡で返す時

/**
 * しんじゅのダメージの数字が出ていた場所から、返すダメージの数字が出て、敵の方へ飛んでぶつかる。
 * ぶつかった瞬間に、このあとの Damaged（敵のダメージ）を、突進なしの「当たった瞬間」だけで見せる（flags.directHit）
 */
export async function mirrorReflectedBefore(env: FxEnv, e: Extract<GameEvent, { type: 'MirrorReflected' }>, ctx: StepContext): Promise<void> {
  await mirrorGlint(env, e.uid, false);
  const at = cardCenter(env, e.uid);
  const from = { x: at.x + 70, y: at.y - 30 };
  const to = cardCenter(env, e.targetUid);
  const num = spawn(env, 'fx-reflect-num', from, `<span class="fx-reflect-num__n num">${e.amount}</span>`);
  env.sound('se_mirror_back');
  void onomatopoeia(env, { x: from.x + 40, y: from.y - 30 }, t().fx.mirrorBack);
  // 予告：数字がぐっと縮んで光る
  await play(gsap.fromTo(num, { scale: 0.2, rotate: -20, opacity: 0 }, { scale: 1.35, rotate: 6, opacity: 1, duration: 0.2, ease: 'back.out(3)' }));
  await play(gsap.to(num, { scale: 1.1, duration: 0.12, ease: 'power1.inOut' }));
  // 敵の方へ弧を描いて飛ぶ（キラキラの尾）
  const mid = { x: (from.x + to.x) / 2 + (to.x >= from.x ? 80 : -80), y: (from.y + to.y) / 2 - 60 };
  const proxy = { p: 0 };
  let tick = 0;
  await play(
    gsap.to(proxy, {
      p: 1,
      duration: 0.42,
      ease: 'power2.in',
      onUpdate: () => {
        const q = proxy.p;
        const x = (1 - q) * (1 - q) * from.x + 2 * (1 - q) * q * mid.x + q * q * to.x;
        const y = (1 - q) * (1 - q) * from.y + 2 * (1 - q) * q * mid.y + q * q * to.y;
        num.style.left = `${x}px`;
        num.style.top = `${y}px`;
        num.style.rotate = `${q * 540}deg`;
        if (tick++ % 2 === 0) particles(env, { kind: 'spark', x, y, count: 3, colors: YELLOW, speed: [20, 80], size: [3, 7], life: [0.25, 0.5], gravity: 0 });
      },
    }),
  );
  // ぶつかった：数字がはじけて消える（ダメージは次の Damaged で受ける）
  particles(env, { kind: 'spark', x: to.x, y: to.y, count: 30, colors: YELLOW, speed: [150, 480], size: [4, 10], life: [0.4, 0.8], gravity: 200 });
  gsap.to(num, { scale: 2, opacity: 0, duration: 0.18, ease: 'power2.out', onComplete: () => num.remove() });
  ctx.flags.directHit = e.targetUid;
}

// ---------------------------------------------------------------- 4. ベンチへのダメージ（そば・ぎゅうにく）

/** 少し溜めてから、赤い弾幕を、狙ったベンチのおてあげへ飛ばす。当たった時にダメージを受ける（次の Damaged を突進なしで） */
export async function benchShotBefore(env: FxEnv, e: Extract<GameEvent, { type: 'BenchShot' }>, ctx: StepContext): Promise<void> {
  const attacker = env.cardEl(e.uid);
  const from = cardCenter(env, e.uid);
  const to = cardCenter(env, e.targetUid);
  const target = env.cardEl(e.targetUid);
  const tb = boxOf(env, target);
  // 予告（溜め）：狙ったおてあげに赤い照準、攻撃側に赤い粒が集まって、ぶるぶる震える
  env.sound('se_barrage_charge');
  const sight = spawnSvg(
    env,
    'fx-sight',
    `<g fill="none" stroke="var(--pen-red)" stroke-width="4" stroke-linecap="round"><circle cx="${to.x}" cy="${to.y}" r="46"/><path d="M${to.x - 66} ${to.y} H${to.x - 30} M${to.x + 30} ${to.y} H${to.x + 66} M${to.x} ${to.y - 66} V${to.y - 30} M${to.x} ${to.y + 30} V${to.y + 66}"/></g>`,
  );
  void drawPaths(sight.querySelectorAll('circle, path'), 0.3);
  gsap.fromTo(sight, { opacity: 0 }, { opacity: 1, duration: 0.15 });
  const glow = spawn(env, 'fx-charge', from);
  gsap.fromTo(glow, { scale: 2.2, opacity: 0 }, { scale: 0.6, opacity: 0.95, duration: 0.5, ease: 'power2.in' });
  const motes: HTMLElement[] = [];
  if (!env.reduce()) {
    for (let i = 0; i < 14; i++) {
      const a = rand(0, Math.PI * 2);
      const r = rand(70, 130);
      const m = spawn(env, 'fx-bullet fx-bullet--mote', { x: from.x + Math.cos(a) * r, y: from.y + Math.sin(a) * r });
      motes.push(m);
      gsap.to(m, { left: from.x, top: from.y, scale: 0.4, duration: rand(0.3, 0.5), ease: 'power2.in', onComplete: () => m.remove() });
    }
  }
  if (attacker) gsap.fromTo(attacker, { x: -3 }, { x: 3, duration: 0.05, yoyo: true, repeat: 9, ease: 'none', clearProps: 'transform' });
  await wait(520);
  // 発動の瞬間：赤い弾幕が狙ったおてあげへ
  env.sound('se_barrage');
  void onomatopoeia(env, { x: from.x + 60, y: from.y - 40 }, t().fx.barrage, true);
  gsap.to(glow, { scale: 1.8, opacity: 0, duration: 0.25, onComplete: () => glow.remove() });
  if (attacker) gsap.fromTo(attacker, { scale: 1.06 }, { scale: 1, duration: 0.3, ease: 'power2.out', clearProps: 'transform,scale' });
  const n = env.reduce() ? 5 : 18;
  await Promise.all(
    Array.from({ length: n }, async (_, i) => {
      await wait(i * 38);
      const bullet = spawn(env, 'fx-bullet', from);
      const bend = rand(-90, 90);
      const dx = to.x + rand(-18, 18) - from.x;
      const dy = to.y + rand(-22, 22) - from.y;
      const angle = (Math.atan2(dy, dx) * 180) / Math.PI;
      gsap.set(bullet, { rotate: angle });
      await play(gsap.to(bullet, { keyframes: { x: [0, dx / 2 + bend, dx], y: [0, dy / 2 - Math.abs(bend) * 0.3, dy], easeEach: 'sine.in' }, duration: 0.3, ease: 'none' }));
      particles(env, { kind: 'ink', x: from.x + dx, y: from.y + dy, count: 4, colors: ['var(--pen-red)'], speed: [80, 220], size: [2, 4], life: [0.25, 0.45], gravity: 400 });
      if (target && i % 3 === 0) gsap.fromTo(target, { x: rand(-6, 6) }, { x: 0, duration: 0.12, clearProps: 'transform' });
      bullet.remove();
    }),
  );
  gsap.to(sight, { opacity: 0, duration: 0.2, onComplete: () => sight.remove() });
  motes.forEach((m) => m.remove());
  if (tb) particles(env, { kind: 'spark', x: tb.x + tb.w / 2, y: tb.y + tb.h / 2, count: 20, colors: ['var(--pen-red)', 'var(--fx-self-orange)'], speed: [120, 400], size: [4, 9], life: [0.35, 0.7], gravity: 300 });
  ctx.flags.directHit = e.targetUid;
}

// ---------------------------------------------------------------- 5. 裏から表になる時（シノビ）

/**
 * 煙が出て、カードを覆い隠す。煙が晴れると、表になったカードが出てくる。
 * この演出の間も操作できないようにはしない：待たずに（流しっぱなしで）動かし、すぐ次へ進む。
 * 相手と観戦の画面では、表にする前の裏の絵を写しておき、煙で隠れたら写しを消す
 */
export function revealedBefore(env: FxEnv, e: Extract<GameEvent, { type: 'Revealed' }>): Promise<void> {
  const card = env.cardEl(e.uid);
  const b = boxOf(env, card);
  if (!b) return Promise.resolve();
  const c = { x: b.x + b.w / 2, y: b.y + b.h / 2 };
  // いま裏が見えている人の画面：裏の写しを残す（表に変わったのを煙が隠すまで）
  const back = card?.querySelector('.card-back') as HTMLElement | null;
  const copy = back ? (back.cloneNode(true) as HTMLElement) : null;
  if (copy) {
    const holder = spawn(env, 'fx-reveal-copy', { x: b.x, y: b.y });
    Object.assign(holder.style, { width: `${b.w}px`, height: `${b.h}px`, translate: '0 0' });
    holder.appendChild(copy);
    gsap.to(holder, { opacity: 0, duration: 0.12, delay: 0.32, onComplete: () => holder.remove() });
  }
  env.sound('se_smoke');
  void onomatopoeia(env, { x: c.x + b.w * 0.6, y: c.y - b.h * 0.35 }, t().fx.smoke, true);
  const puffs = env.reduce() ? 5 : 11;
  for (let i = 0; i < puffs; i++) {
    const a = (i / puffs) * Math.PI * 2 + rand(-0.3, 0.3);
    const r = i === 0 ? 0 : rand(18, Math.min(b.w, b.h) * 0.42);
    const size = rand(0.75, 1.15) * Math.max(b.w, b.h) * 0.62;
    const p = spawn(env, 'fx-smoke-puff', { x: c.x + Math.cos(a) * r * 0.7, y: c.y + Math.sin(a) * r });
    Object.assign(p.style, { width: `${size}px`, height: `${size}px` });
    gsap
      .timeline({ onComplete: () => p.remove() })
      // 覆い隠す（0.3秒でもくもく広がる）
      .fromTo(p, { scale: 0.15, opacity: 0, rotate: rand(-40, 40) }, { scale: 1, opacity: 1, rotate: '+=30', duration: 0.3, delay: i * 0.015, ease: 'power2.out' })
      // 少し留まって
      .to(p, { scale: 1.08, duration: 0.25, ease: 'sine.inOut' })
      // 晴れる（外へ流れて消える）
      .to(p, { x: Math.cos(a) * rand(40, 90), y: Math.sin(a) * rand(30, 70) - 30, scale: 1.5, opacity: 0, duration: 0.7, ease: 'power1.out' });
  }
  particles(env, { kind: 'dust', x: c.x, y: c.y + b.h * 0.3, count: 14, colors: ['var(--pencil)'], angle: -Math.PI / 2, spread: Math.PI, speed: [60, 200], size: [5, 10], life: [0.5, 0.9], gravity: -20, area: b.w / 2 });
  if (card) gsap.fromTo(card, { scale: 0.94 }, { scale: 1, duration: 0.45, delay: 0.5, ease: 'back.out(2.5)', clearProps: 'transform,scale' });
  return Promise.resolve();
}

// ---------------------------------------------------------------- 6. 出目が1になる時（しょくけん）

/** いつもどおり振ったあとのサイコロ（die）が光に包まれて、目が value に変わる */
export async function dieGlowTo(env: FxEnv, die: HTMLElement, value: number): Promise<void> {
  const at = centerOf(env, die) ?? STAGE_CENTER;
  await wait(220);
  env.sound('se_die_glow');
  // 予告：サイコロのまわりに光が集まる
  const glow = spawn(env, 'fx-die-glow', at);
  holdDie(glow);
  const rays = spawnSvg(
    env,
    'fx-die-rays',
    `<g stroke="var(--super-gold)" stroke-width="5" stroke-linecap="round">${Array.from({ length: 12 }, (_, i) => {
      const a = (i / 12) * Math.PI * 2;
      return `<path d="M${at.x + Math.cos(a) * 52} ${at.y + Math.sin(a) * 52} L${at.x + Math.cos(a) * 96} ${at.y + Math.sin(a) * 96}"/>`;
    }).join('')}</g>`,
  );
  holdDie(rays);
  gsap.fromTo(glow, { scale: 0.2, opacity: 0 }, { scale: 1.3, opacity: 1, duration: 0.4, ease: 'power2.out' });
  await Promise.all([drawPaths(rays.querySelectorAll('path'), 0.3, 0.02), play(gsap.to(die, { scale: 1.25, duration: 0.4, ease: 'power2.out' }))]);
  gsap.to(rays, { rotate: 45, transformOrigin: `${at.x}px ${at.y}px`, duration: 0.6, ease: 'power1.out' });
  // 瞬間：光に包まれて、目が変わる
  void flash(env, 0.22, 0.45);
  die.innerHTML = dieSvg(value);
  particles(env, { kind: 'spark', x: at.x, y: at.y, count: 40, colors: YELLOW, speed: [160, 520], size: [4, 10], life: [0.4, 0.9], gravity: 160 });
  void onomatopoeia(env, { x: at.x + 70, y: at.y - 40 }, t().fx.dieGlow, true);
  await play(gsap.fromTo(die, { scale: 1.6, rotate: -20 }, { scale: 1, rotate: rand(-8, 8), duration: 0.35, ease: 'back.out(3)' }));
  // 名残り：光がしぼんで消える
  gsap.to([glow, rays], { opacity: 0, duration: 0.3, onComplete: () => (glow.remove(), rays.remove()) });
}

// ---------------------------------------------------------------- 7. 攻撃力が上がる時（さむらい）

/** 剣を研ぐアニメーションの絵（砥石の上を刃が3回すべる）→ さむらいが赤いオーラに一瞬メラメラと包まれる */
export async function powerChangedBefore(env: FxEnv, e: Extract<GameEvent, { type: 'PowerChanged' }>, ctx: StepContext): Promise<void> {
  const c = env.view().cards[e.uid];
  ctx.flags.powerBefore = c?.power ?? 0;
  if (!c || e.power <= c.power) return;
  const card = env.cardEl(e.uid);
  const b = boxOf(env, card);
  if (!b) return;
  // 剣を研ぐ絵（カードの上に紙を1枚重ねて、ペン描きで。サイコロおきばと重ならないように、カードのまんなか）
  const cx = b.x + b.w / 2;
  const cy = b.y + b.h / 2 - 22;
  const panel = spawn(env, 'fx-sharpen-panel', { x: cx, y: cy + 22 });
  gsap.fromTo(panel, { scale: 0.3, rotate: -12, opacity: 0 }, { scale: 1, rotate: -3, opacity: 1, duration: 0.2, ease: 'back.out(2.5)' });
  const stone = spawnSvg(
    env,
    'fx-whetstone',
    `<g fill="var(--paper)" stroke="var(--ink)" stroke-width="3.5" stroke-linejoin="round" stroke-linecap="round">
      <path d="M${cx - 92} ${cy + 18} L${cx + 92} ${cy + 14} L${cx + 96} ${cy + 40} L${cx - 96} ${cy + 44} Z"/>
      <path d="M${cx - 80} ${cy + 30} L${cx - 60} ${cy + 26} M${cx - 30} ${cy + 33} L${cx + 4} ${cy + 28} M${cx + 36} ${cy + 31} L${cx + 70} ${cy + 26}" stroke="var(--pencil)" stroke-width="2.4"/>
    </g>`,
  );
  const sword = spawnSvg(
    env,
    'fx-sword',
    `<g stroke="var(--ink)" stroke-width="3.5" stroke-linejoin="round" stroke-linecap="round">
      <path d="M${cx - 70} ${cy + 8} L${cx + 58} ${cy - 4} L${cx + 82} ${cy + 4} L${cx + 58} ${cy + 12} L${cx - 70} ${cy + 16} Z" fill="var(--fx-shine)"/>
      <path d="M${cx - 66} ${cy + 12} L${cx + 60} ${cy + 4}" stroke="var(--pencil)" stroke-width="1.6"/>
      <path d="M${cx - 74} ${cy - 6} L${cx - 70} ${cy + 30}" stroke-width="5"/>
      <path d="M${cx - 76} ${cy + 12} L${cx - 118} ${cy + 15}" stroke="var(--pen-red)" stroke-width="9"/>
    </g>`,
  );
  await Promise.all([drawPaths(stone.querySelectorAll('path'), 0.25), drawPaths(sword.querySelectorAll('path'), 0.3, 0.03)]);
  // 3回研ぐ（シャッ シャッ）。当たる所から火花
  env.sound('se_sharpen');
  void onomatopoeia(env, { x: cx + 110, y: cy - 30 }, t().fx.sharpen);
  for (let i = 0; i < 3; i++) {
    await play(gsap.fromTo(sword, { x: -26 }, { x: 26, duration: 0.16, ease: 'power1.inOut' }));
    particles(env, { kind: 'spark', x: cx + 30, y: cy + 16, count: 10, colors: ['var(--super-gold)', 'var(--pen-red)', 'var(--fx-self-orange)'], angle: -Math.PI / 4, spread: 1.2, speed: [140, 360], size: [3, 7], life: [0.25, 0.5], gravity: 600 });
    await play(gsap.to(sword, { x: -26, duration: 0.14, ease: 'power1.inOut' }));
  }
  // 刃がキラッ
  const shine = spawn(env, 'fx-glint', { x: cx + 70, y: cy + 4 }, glintSvg(60));
  gsap.fromTo(shine, { scale: 0, rotate: -30 }, { keyframes: [{ scale: 1, rotate: 10, duration: 0.15 }, { scale: 0, opacity: 0, duration: 0.2 }], onComplete: () => shine.remove() });
  await wait(160);
  gsap.to([stone, sword, panel], { opacity: 0, y: -10, duration: 0.25, onComplete: () => (stone.remove(), sword.remove(), panel.remove()) });
  // 赤いオーラに一瞬メラメラと包まれる
  env.sound('se_aura');
  const flames = spawnSvg(env, 'fx-aura', auraFlames(b));
  const tongues = flames.querySelectorAll('path');
  void onomatopoeia(env, { x: b.x + b.w + 30, y: b.y + 20 }, t().fx.aura, true);
  if (card) gsap.fromTo(card, { filter: 'drop-shadow(0 0 0 var(--pen-red))' }, { filter: 'drop-shadow(0 0 14px var(--pen-red))', duration: 0.2, yoyo: true, repeat: 3, clearProps: 'filter' });
  void shake(env, false);
  particles(env, { kind: 'spark', x: b.x + b.w / 2, y: b.y + b.h, count: 26, colors: ['var(--pen-red)', 'var(--fx-self-orange)', 'var(--super-gold)'], angle: -Math.PI / 2, spread: 0.8, speed: [120, 320], size: [4, 9], life: [0.4, 0.8], gravity: -200, area: b.w / 2 });
  await play(
    gsap
      .timeline()
      .fromTo(flames, { opacity: 0, scale: 0.8, transformOrigin: `${b.x + b.w / 2}px ${b.y + b.h}px` }, { opacity: 1, scale: 1, duration: 0.15, ease: 'power2.out' })
      .to(tongues, { scaleY: () => rand(1.15, 1.45), transformOrigin: '50% 100%', duration: 0.09, yoyo: true, repeat: 5, stagger: 0.02, ease: 'sine.inOut' }, 0.1)
      .to(flames, { opacity: 0, scale: 1.1, duration: 0.25 }, '>-0.05'),
  );
  flames.remove();
}

/** カードのまわりの炎の舌（赤とオレンジ） */
function auraFlames(b: Box): string {
  const out: string[] = [];
  const n = 14;
  const per = (2 * (b.w + b.h)) / n;
  for (let i = 0; i < n; i++) {
    // カードの縁を一周する位置
    let d = i * per;
    let p: Point;
    let nx = 0;
    let ny = 0;
    if (d < b.w) (p = { x: b.x + d, y: b.y }), (ny = -1);
    else if ((d -= b.w) < b.h) (p = { x: b.x + b.w, y: b.y + d }), (nx = 1);
    else if ((d -= b.h) < b.w) (p = { x: b.x + b.w - d, y: b.y + b.h }), (ny = 1);
    else (d -= b.w), (p = { x: b.x, y: b.y + b.h - d }), (nx = -1);
    const h = rand(26, 44);
    const w = rand(14, 22);
    const tip = { x: p.x + nx * h + (ny !== 0 ? rand(-6, 6) : 0), y: p.y + ny * h - (nx !== 0 ? rand(8, 18) : 0) };
    const side = { x: -ny * w, y: nx * w };
    const color = i % 2 ? 'var(--pen-red)' : 'var(--fx-self-orange)';
    out.push(
      `<path d="M${p.x - side.x} ${p.y - side.y} Q${p.x + nx * h * 0.4 - side.x * 0.6} ${p.y + ny * h * 0.4 - side.y * 0.6} ${tip.x} ${tip.y} Q${p.x + nx * h * 0.4 + side.x * 0.6} ${p.y + ny * h * 0.4 + side.y * 0.6} ${p.x + side.x} ${p.y + side.y} Z" fill="${color}" fill-opacity="0.75" stroke="var(--pen-red)" stroke-width="2"/>`,
    );
  }
  return out.join('');
}

export async function powerChangedAfter(env: FxEnv, e: Extract<GameEvent, { type: 'PowerChanged' }>, ctx: StepContext): Promise<void> {
  const before = (ctx.flags.powerBefore as number | undefined) ?? 0;
  if (e.power <= before) return;
  // 名残り：攻撃力のバッジがポンと出る（そのあとは card.css のゆっくり脈打つ動きだけ）
  const badge = env.cardEl(e.uid)?.querySelector('.buff-badge--power');
  if (badge) await play(gsap.fromTo(badge, { scale: 0, rotate: -40 }, { scale: 1, rotate: 0, duration: 0.3, ease: 'back.out(3)', clearProps: 'transform' }));
}

// ---------------------------------------------------------------- 【仮演出】（今ある演出の組み合わせ）

/** 【仮演出】たぬき：相手の技表の行に蛍光ペン → 相手からたぬきへ鉛筆の点線の矢印 →「まねっこ！」（まねできない時は「まねできない…」） */
export async function moveCopiedAfter(env: FxEnv, e: Extract<GameEvent, { type: 'MoveCopied' }>): Promise<void> {
  const at = cardCenter(env, e.uid);
  if (e.fromUid === null || e.moveIndex === null) {
    env.sound('se_error');
    const text = await penWrite(env, { x: at.x + 80, y: at.y - 60 }, t().fx.noCopy, 'fx-write--opp', 0.3);
    await wait(500);
    await play(gsap.to(text, { opacity: 0, duration: 0.2 }));
    text.remove();
    return;
  }
  const from = cardCenter(env, e.fromUid);
  env.markMove(e.fromUid, e.moveIndex);
  const d = `M${from.x} ${from.y} Q${(from.x + at.x) / 2 + 120} ${(from.y + at.y) / 2} ${at.x} ${at.y}`;
  const arrow = spawnSvg(env, 'fx-trail', `<path d="${d}" fill="none" stroke="var(--pencil)" stroke-width="3" stroke-dasharray="8 7" stroke-linecap="round"/>`);
  env.sound('se_pen');
  await drawPaths(arrow.querySelectorAll('path'), 0.35);
  void onomatopoeia(env, { x: at.x + 60, y: at.y - 40 }, t().fx.copy);
  await wait(380);
  gsap.to(arrow, { opacity: 0, duration: 0.25, onComplete: () => arrow.remove() });
}

/** 【仮演出】リサイクル：捨て札のアイテムが、くるっと回りながら山札の上へ */
export async function recycledBefore(env: FxEnv, e: Extract<GameEvent, { type: 'Recycled' }>): Promise<void> {
  const from = centerOf(env, env.zoneEl(`${e.player}-discard`)) ?? STAGE_CENTER;
  const to = centerOf(env, env.zoneEl(`${e.player}-deck`)) ?? STAGE_CENTER;
  const v = env.view();
  const name = v.cardDefs[v.cards[e.uid]?.no]?.name ?? '';
  const note = spawn(env, 'fx-note fx-note--discard', from, `<b>${name}</b>`);
  env.sound('se_card_draw');
  void onomatopoeia(env, { x: (from.x + to.x) / 2, y: Math.min(from.y, to.y) - 40 }, t().fx.recycle);
  await play(gsap.to(note, { keyframes: { left: [from.x, (from.x + to.x) / 2, to.x], top: [from.y, Math.min(from.y, to.y) - 90, to.y], easeEach: 'sine.inOut' }, rotate: 360, scale: 0.8, duration: 0.55, ease: 'none' }));
  await play(gsap.to(note, { opacity: 0, duration: 0.15 }));
  note.remove();
}

/** 【仮演出】しょくけんを使った：サイコロおきばが光って、「めが 1に なる」を赤ペンで書く */
export async function dieForcedAfter(env: FxEnv, e: Extract<GameEvent, { type: 'DieForced' }>): Promise<void> {
  const zone = env.zoneEl('dice');
  const at = centerOf(env, zone) ?? STAGE_CENTER;
  particles(env, { kind: 'spark', x: at.x, y: at.y, count: 16, colors: YELLOW, speed: [80, 260], size: [3, 7], life: [0.4, 0.7], gravity: 100 });
  if (zone) gsap.fromTo(zone, { scale: 1.15 }, { scale: 1, duration: 0.3, ease: 'back.out(3)', clearProps: 'transform,scale' });
  const text = await penWrite(env, { x: at.x, y: at.y - 60 }, t().battle.dieForcedMark(e.value), 'fx-write--opp', 0.3);
  await wait(350);
  await play(gsap.to(text, { opacity: 0, duration: 0.2 }));
  text.remove();
}

/** 【仮演出】鏡が消えた：カードから小さな光の粒が少しこぼれて消える（張る時より ずっと弱い） */
export async function mirrorEndedBefore(env: FxEnv, e: Extract<GameEvent, { type: 'MirrorEnded' }>): Promise<void> {
  const b = boxOf(env, env.cardEl(e.uid));
  if (!b) return;
  particles(env, { kind: 'spark', x: b.x + b.w / 2, y: b.y + b.h / 2, count: 10, colors: YELLOW, angle: Math.PI / 2, spread: 1.4, speed: [30, 100], size: [2, 5], life: [0.4, 0.7], gravity: 200, area: b.w / 2 });
}
