// ホーム画面に追加した時のアイコン（チャットのプッシュ通知・iPhone のため。企画者の指示）を、タイトルのおてあげの絵（public/images/otege_up.webp）から作る。
//   node scripts/make-icons.mjs → public/icons/icon-192.png・icon-512.png・apple-touch-icon.png（180）
// 方眼ノートの紙の色の正方形に、絵を余白をとって真ん中に置く（Playwright の Chromium で描く。絵を差し替えたら作り直す）
import { chromium } from '@playwright/test';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const PAPER = '#fbfbf7'; // src/ui/theme.css の --paper と同じ
const src = `data:image/webp;base64,${readFileSync('public/images/otege_up.webp').toString('base64')}`;
mkdirSync('public/icons', { recursive: true });
const browser = await chromium.launch();
const page = await browser.newPage();
await page.setContent('<html><body></body></html>');
for (const [name, size] of [['icon-192.png', 192], ['icon-512.png', 512], ['apple-touch-icon.png', 180]]) {
  const b64 = await page.evaluate(
    async ({ src, size, paper }) => {
      const img = new Image();
      img.src = src;
      await img.decode();
      const c = document.createElement('canvas');
      c.width = c.height = size;
      const g = c.getContext('2d');
      g.fillStyle = paper;
      g.fillRect(0, 0, size, size);
      // 方眼の線（うすい青）
      g.strokeStyle = 'rgba(120, 170, 230, 0.35)';
      g.lineWidth = Math.max(1, size / 192);
      for (let x = size / 8; x < size; x += size / 8) {
        g.beginPath();
        g.moveTo(x, 0);
        g.lineTo(x, size);
        g.moveTo(0, x);
        g.lineTo(size, x);
        g.stroke();
      }
      const pad = size * 0.1;
      const s = Math.min((size - pad * 2) / img.width, (size - pad * 2) / img.height);
      const w = img.width * s;
      const h = img.height * s;
      g.drawImage(img, (size - w) / 2, (size - h) / 2, w, h);
      return c.toDataURL('image/png').split(',')[1];
    },
    { src, size, paper: PAPER },
  );
  writeFileSync(`public/icons/${name}`, Buffer.from(b64, 'base64'));
  console.log(name, size);
}
await browser.close();
