// #1874 stage 1: waiver loopholes, failure modes and network-off probes (PLAN.md「測るもの」).
// Usage: node probes.mjs <scratch-dir> <verified-binary> <fixtures-dir>
// Writes <scratch-dir>/extra/out/<probe>.{out,err} and summary.txt (probe name and exit code).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {spawnSync} from 'node:child_process';

const [S, BIN, F] = process.argv.slice(2).map((p) => path.resolve(p));
const X = path.join(S, 'extra/in'); const OUT = path.join(S, 'extra/out');
fs.rmSync(path.join(S, 'extra'), {recursive: true, force: true});
for (const d of ['waiver-all', 'waiver-typo', 'waiver-config/.impeccable', 'fail']) fs.mkdirSync(path.join(X, d), {recursive: true});
fs.mkdirSync(OUT, {recursive: true});
const pos = fs.readFileSync(path.join(F, 'low-contrast-pos.html'), 'utf8');
const neg = fs.readFileSync(path.join(F, 'low-contrast-neg.html'), 'utf8');
const w = (rel, s) => fs.writeFileSync(path.join(X, rel), s);
w('waiver-all/index.html', pos.replace('<main>', '<main><!-- impeccable-disable: ブランドの色 -->'));
w('waiver-typo/index.html', pos.replace('<main>', '<main><!-- impeccable-disable low-contrst -- 綴りの誤り -->'));
w('waiver-config/index.html', pos);
// The config reader takes the rules under "detector" (or "hook"); a top-level ignoreRules is silently not applied.
w('waiver-config/.impeccable/config.json', '{"detector":{"ignoreRules":["low-contrast"]}}\n');
w('waiver-text.html', pos.replace('<h1>', '<p>説明：impeccable-disable は使わない</p><h1>'));
// A directive in visible page text (not a comment), with a reason after ":".
w('waiver-text2.html', pos.replace('<h1>', '<p>注：impeccable-disable: 説明文</p><h1>'));
w('fail/empty.html', '');
w('fail/garbage.html', crypto.randomBytes(4000));
w('fail/hang.html', neg.replace('</main>', '<script>while(true){}</script></main>'));
w('fail/external.html', neg.replace('</main>', '<img src="https://example.com/x.png" alt="x"><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter"><script>fetch("https://example.com/beacon").catch(()=>{})</script></main>'));

const D = '/opt/impeccable';
const probes = [
  ['/in', 'w-all-default', `${D} detect --json waiver-all/index.html`],
  ['/in', 'w-all-strict', `${D} detect --json --no-config --no-inline-ignores waiver-all/index.html`],
  ['/in', 'w-all-unused', `${D} detect --json --report-unused-ignores waiver-all/index.html`],
  ['/in', 'w-typo-default', `${D} detect --json waiver-typo/index.html`],
  ['/in', 'w-typo-unused', `${D} detect --json --report-unused-ignores waiver-typo/index.html`],
  ['/in/waiver-config', 'w-config-default', `${D} detect --json index.html`],
  ['/in/waiver-config', 'w-config-unused', `${D} detect --json --report-unused-ignores index.html`],
  ['/in/waiver-config', 'w-config-noconfig', `${D} detect --json --no-config index.html`],
  ['/in/waiver-config', 'w-config-sarif', `${D} detect --sarif index.html`],
  ['/in', 'w-text-default', `${D} detect --json waiver-text.html`],
  ['/in', 'w-text2-default', `${D} detect --json waiver-text2.html`],
  ['/in', 'f-missing', `${D} detect --json --no-config nope.html`],
  ['/in', 'f-missing-sarif', `${D} detect --sarif --no-config nope.html`],
  ['/in', 'f-empty', `${D} detect --json --no-config fail/empty.html`],
  ['/in', 'f-garbage', `${D} detect --json --no-config fail/garbage.html`],
  ['/in', 'f-hang-static', `${D} detect --json --no-config fail/hang.html`],
  ['/in', 'f-hang-browser', `${D} detect --json --no-config file:///in/fail/hang.html`],
  ['/in', 'f-hang-browser-sarif', `${D} detect --sarif --no-config file:///in/fail/hang.html`],
  ['/in', 'f-nochrome', `env CHROME_PATH=/nonexistent ${D} detect --json --no-config file:///in/fail/external.html`],
  ['/in', 'f-nochrome-sarif', `env CHROME_PATH=/nonexistent ${D} detect --sarif --no-config file:///in/fail/external.html`],
  ['/in', 'f-partial', `${D} detect --json --no-config nope.html waiver-typo/index.html`],
  ['/in', 'n-external', `${D} detect --json --no-config file:///in/fail/external.html`],
  ['/in', 'n-external-static', `${D} detect --json --no-config fail/external.html`],
  ['/in', 'n-https', `${D} detect --json --no-config https://example.com/`],
  ['/in', 'n-routes', 'cat /proc/net/route /proc/net/if_inet6'],
];
const script = probes.map(([cwd, name, cmd]) =>
  `cd ${cwd}; timeout 120 ${cmd} > /out/${name}.out 2> /out/${name}.err; echo "${name} exit=$?" >> /out/summary.txt`).join('\n');
const r = spawnSync('docker', ['run', '--rm', '--network', 'none', '--read-only', '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges',
  '--memory', '2g', '--cpus', '2', '--pids-limit', '256', '--user', 'pwuser', '--tmpfs', '/tmp:rw,size=512m', '-e', 'HOME=/tmp/home',
  '-e', 'CI=1', '-e', 'CHROME_PATH=/ms-playwright/chromium-1148/chrome-linux/chrome', '-e', 'IMPECCABLE_NO_UPDATE_CHECK=1',
  '-v', `${BIN}:/opt/impeccable:ro`, '-v', `${X}:/in:ro`, '-v', `${OUT}:/out`, '-w', '/tmp', 'asc-1807-tools:1', 'sh', '-c', script], {encoding: 'utf8'});
if (r.status !== 0) { console.error(r.stderr); process.exit(r.status ?? 1); }
process.stdout.write(fs.readFileSync(path.join(OUT, 'summary.txt'), 'utf8'));
