// #1874 stage 1: stage the inputs and run `impeccable detect` in an isolated container (PLAN.md).
// Usage: node run.mjs <scratch-dir> <verified-binary>
//   <scratch-dir>/in   staged inputs (36 #1804 pages, #1835 degraded versions of A-r1, fixtures)
//   <scratch-dir>/out  raw outputs: <id>/{static.json,static.sarif,b-<w>x<h>.json,*.err,meta.json}
// The binary must already be verified against engine-checksums.txt (checked again here).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {execFileSync, spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {CASES, trialsOf, pageFiles, degradePage, loadProbe} from '../../1835-design-eval-layers/harness/degrade.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const [scratch, bin] = process.argv.slice(2).map((p) => path.resolve(p));
const EXPECTED_SHA = '739c719efdca8f93e0c7ce1499588c47d26bbde2f8bb63b093cd6a5ccf6a6913';
const IMAGE = 'asc-1807-tools:1';
const CHROME = '/ms-playwright/chromium-1148/chrome-linux/chrome';
const WIDTHS = {
  'ui02-exhibition': ['1440x900', '390x844'],
  'ui03-dashboard': ['1440x900', '800x1280'],
  'ui08-existing-ds': ['1280x800', '390x844'],
  fixture: ['1280x800', '390x844'],
};
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
if (sha(fs.readFileSync(bin)) !== EXPECTED_SHA) { console.error('binary sha256 mismatch: refusing to run'); process.exit(3); }

const IN = path.join(scratch, 'in'); const OUT = path.join(scratch, 'out');
fs.rmSync(IN, {recursive: true, force: true}); fs.mkdirSync(OUT, {recursive: true});
const targets = [];
const put = (rel, html, extra = {}) => {
  const d = path.join(IN, rel); fs.mkdirSync(d, {recursive: true});
  fs.writeFileSync(path.join(d, 'index.html'), html);
  for (const [n, b] of Object.entries(extra)) fs.writeFileSync(path.join(d, n), b);
};
const probe = loadProbe();
for (const c of Object.keys(CASES)) {
  for (const t of trialsOf(c)) {
    const {html, extra} = pageFiles(c, t);
    put(`gen/${c}/${t}`, html, extra);
    targets.push({id: `gen/${c}/${t}`, kind: 'gen', case: c, trial: t, widths: WIDTHS[c]});
  }
  const p = degradePage(c, 'A-r1', probe);
  for (const [v, r] of Object.entries(p.variants)) {
    put(`deg/${c}/A-r1/${v}`, r.html, p.extra);
    targets.push({id: `deg/${c}/A-r1/${v}`, kind: 'deg', case: c, trial: 'A-r1', variant: v, widths: WIDTHS[c]});
  }
  fs.mkdirSync(path.join(OUT, 'deg', c), {recursive: true});
  fs.writeFileSync(path.join(OUT, 'deg', c, 'records.json'), JSON.stringify(p.records, null, 1));
}
const FIX = path.join(here, '..', 'fixtures');
for (const f of fs.readdirSync(FIX).filter((f) => f.endsWith('.html'))) {
  put(`fix/${f.replace(/\.html$/, '')}`, fs.readFileSync(path.join(FIX, f)));
  targets.push({id: `fix/${f.replace(/\.html$/, '')}`, kind: 'fix', widths: WIDTHS.fixture});
}

// One container per target: static JSON, static SARIF, then the browser engine at each width.
const script = (t) => {
  const f = `/in/${t.id}/index.html`; const o = `/out/${t.id}`;
  const step = (name, args) => `s=$(date +%s.%N); timeout 120 /opt/impeccable detect ${args} > ${o}/${name} 2> ${o}/${name}.err; e=$?; echo "${name} $e $s $(date +%s.%N)" >> ${o}/steps.txt`;
  return [
    `mkdir -p ${o}`, ': > ' + `${o}/steps.txt`,
    step('static.json', `--json --no-config ${f}`),
    step('static.sarif', `--sarif --no-config ${f}`),
    ...t.widths.map((w) => step(`b-${w}.json`, `--json --no-config --viewport ${w} file://${f}`)),
  ].join('\n');
};
const docker = (cmd) => spawnSync('docker', ['run', '--rm', '--network', 'none', '--read-only', '--cap-drop', 'ALL',
  '--security-opt', 'no-new-privileges', '--memory', '2g', '--cpus', '2', '--pids-limit', '256', '--user', 'pwuser',
  '--tmpfs', '/tmp:rw,size=512m', '-e', 'HOME=/tmp/home', '-e', 'CI=1', '-e', `CHROME_PATH=${CHROME}`,
  '-e', 'IMPECCABLE_NO_UPDATE_CHECK=1', '-v', `${bin}:/opt/impeccable:ro`, '-v', `${IN}:/in:ro`, '-v', `${OUT}:/out`,
  '-w', '/tmp', IMAGE, 'sh', '-c', cmd], {encoding: 'utf8'});
const only = process.env.ONLY ? new RegExp(process.env.ONLY) : null;
for (const t of targets.filter((t) => !only || only.test(t.id))) {
  const r = docker(script(t));
  fs.writeFileSync(path.join(OUT, t.id, 'meta.json'), JSON.stringify({...t, dockerExit: r.status, dockerErr: r.stderr.slice(0, 2000)}, null, 1));
  process.stdout.write(`${t.id} ${r.status}\n`);
}
fs.writeFileSync(path.join(OUT, 'targets.json'), JSON.stringify({image: execFileSync('docker', ['image', 'inspect', IMAGE, '--format', '{{.Id}}'], {encoding: 'utf8'}).trim(), binarySha256: EXPECTED_SHA, targets}, null, 1));
