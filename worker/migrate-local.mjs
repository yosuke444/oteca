// 手元（--local）の D1 に表を作る：ランキングのデータベースと、チャットのファイルのデータベース8つ（oteca-chat-files-0〜7）。
//   node migrate-local.mjs [--persist-to <フォルダ>]（npm run local・scripts/worker-dev.mjs から使う）。本番（--remote）には触らない
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const LOCAL_DATABASES = ['oteca-ranking', ...Array.from({ length: 8 }, (_, i) => `oteca-chat-files-${i}`)];

export function migrateLocal(extra = []) {
  const cwd = fileURLToPath(new URL('.', import.meta.url));
  for (const name of LOCAL_DATABASES) {
    const r = spawnSync('npx', ['wrangler', 'd1', 'migrations', 'apply', name, '--local', ...extra], { cwd, shell: true, encoding: 'utf8', env: { ...process.env, CI: '1' } });
    if (r.status !== 0) throw new Error(`${name} の表を作れませんでした\n${r.stdout}\n${r.stderr}`);
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  migrateLocal(process.argv.slice(2));
  console.log(`手元の D1 に表を作りました：${LOCAL_DATABASES.join('・')}`);
}
