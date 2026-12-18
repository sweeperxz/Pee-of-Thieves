// Регрессионный прогон существующих сценарных тестов из tools/test-*.mjs.
// При необходимости сам поднимает dev-сервер Vite и гасит его после прогона.
// Запуск: npm run test:regression            — основной набор (menu, sail, combat, boss, flow2)
//         npm run test:regression -- all     — все сценарные тесты
//         npm run test:regression -- combat boss — выборочно по имени
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BASE_URL = process.env.GAME_URL || 'http://127.0.0.1:5173';
const CORE = ['test-menu.mjs', 'test-sail.mjs', 'test-combat.mjs', 'test-boss.mjs', 'test-flow2.mjs'];
const ALL = ['test-menu.mjs', 'test-play.mjs', 'test-sail.mjs', 'test-combat.mjs', 'test-boss.mjs', 'test-flow2.mjs', 'test-ocean.mjs'];
const args = process.argv.slice(2);
let suite;
if (!args.length) suite = CORE;
else if (args.includes('all')) suite = ALL;
else {
  suite = args.map((a) => {
    const name = a.startsWith('test-') ? a : `test-${a}`;
    return name.endsWith('.mjs') ? name : `${name}.mjs`;
  });
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function serverUp() {
  try { const r = await fetch(BASE_URL, { signal: AbortSignal.timeout(2000) }); return r.ok; } catch { return false; }
}

let server = null;
if (!(await serverUp())) {
  console.log(`[regression] dev-сервер не найден — запускаю Vite для ${BASE_URL}`);
  const port = new URL(BASE_URL).port || '5173';
  server = spawn(process.execPath, [path.join(ROOT, 'node_modules/vite/bin/vite.js'), '--host', '127.0.0.1', '--port', port, '--strictPort'], {
    cwd: ROOT, stdio: 'ignore',
  });
  let up = false;
  for (let i = 0; i < 60 && !up; i++) { await sleep(500); up = await serverUp(); }
  if (!up) { console.error('[regression] не удалось поднять dev-сервер'); server.kill(); process.exit(1); }
}

function runOne(file) {
  return new Promise((resolve) => {
    const started = Date.now();
    const child = spawn(process.execPath, [path.join(ROOT, 'tools', file)], {
      cwd: ROOT, env: { ...process.env, GAME_URL: BASE_URL }, stdio: 'inherit',
    });
    const timer = setTimeout(() => { console.error(`\n[regression] ${file}: таймаут 12 минут`); child.kill('SIGKILL'); }, 12 * 60 * 1000);
    child.on('exit', (code, signal) => {
      clearTimeout(timer);
      resolve({ file, ok: code === 0 && !signal, code, signal, ms: Date.now() - started });
    });
  });
}

const results = [];
for (const file of suite) {
  console.log(`\n===== ${file} =====`);
  results.push(await runOne(file));
}

if (server) server.kill('SIGTERM');
const failed = results.filter((r) => !r.ok);
console.log('\n===== Итог регрессии =====');
for (const r of results) console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.file}  ${(r.ms / 1000).toFixed(1)} с${r.ok ? '' : ` (code=${r.code} signal=${r.signal || '-'})`}`);
console.log(`${results.length - failed.length}/${results.length} прошло`);
process.exit(failed.length ? 1 : 0);
