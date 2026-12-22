// Runs every browser test in turn.   node build.mjs && node tests/e2e/all.mjs
// In Firefox instead of Chromium:    BROWSER=firefox node tests/e2e/all.mjs   (FIREFOX_PATH=/path/to/firefox if needed)
import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

import { createRequire } from 'node:module';

const here = path.dirname(fileURLToPath(import.meta.url));
try {
  createRequire(import.meta.url).resolve('playwright');
} catch {
  console.error('Playwright is not installed. Run:\n  npm install --no-save playwright && npx playwright install chromium');
  process.exit(1);
}
const scripts = readdirSync(here).filter((f) => f.endsWith('.mjs') && !['all.mjs', 'helpers.mjs'].includes(f)).sort();
let failed = 0;
for (const s of scripts) {
  const started = Date.now();
  const r = spawnSync(process.execPath, [path.join(here, s)], { encoding: 'utf8', timeout: 300000 });
  const ok = r.status === 0;
  if (!ok) failed++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${s.padEnd(14)} ${((Date.now() - started) / 1000).toFixed(0)} s`);
  if (!ok) console.log((r.stdout + r.stderr).split('\n').filter((l) => !l.startsWith('    at ')).slice(-14).join('\n'));
}
const where = process.env.BROWSER === 'firefox' ? 'Firefox' : 'Chromium';
console.log(failed ? `${failed} of ${scripts.length} failed in ${where}` : `all ${scripts.length} passed in ${where}`);
process.exit(failed ? 1 : 0);
