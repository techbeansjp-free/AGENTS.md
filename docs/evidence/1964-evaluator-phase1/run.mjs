// #1964 Phase 1, host side: runs measure.mjs in a disposable asc-1807-tools:1 container with the restrictions of #1835
// layer 1 / #1903 (--network none, read-only root, no capabilities, non-root). The image id is checked against the
// #1815 conditions.json pin through #1835 run-layer1.mjs (imported, not copied). Also records the image's fonts
// (fc-list files with sha256) and the browsers' directories.
// Usage: node run.mjs <out-dir>      (out-dir must not exist; outside the repository)
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {IMAGE, IMAGE_ID} from '../1835-design-eval-layers/harness/run-layer1.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const out = path.resolve(process.argv[2] ?? '');
if (!process.argv[2] || fs.existsSync(out)) throw new Error('usage: node run.mjs <new out-dir>');
const id = spawnSync('docker', ['image', 'inspect', IMAGE, '--format', '{{.Id}}'], {encoding: 'utf8'}).stdout.trim();
if (!IMAGE_ID || id !== IMAGE_ID) throw new Error(`refused: ${IMAGE} is ${id || 'missing'}, expected ${IMAGE_ID}`);
fs.mkdirSync(out, {recursive: true});
const script = [
  "fc-list --format '%{file}\\n' | sort -u | xargs sha256sum > /out/fonts.sha256",
  "fc-match -f '%{file}\\t%{index}\\t%{family}\\n' 'Noto Sans CJK JP' > /out/fc-match.txt",
  'ls /ms-playwright > /out/browsers.txt',
  'node /h/measure.mjs /h/cases.json /in /out "$(cut -f1 /out/fc-match.txt)" "$(cut -f2 /out/fc-match.txt)"',
].join(' && ');
const t0 = Date.now();
const r = spawnSync('docker', ['run', '--rm', '--pull', 'never', '--network', 'none', '--read-only', '--tmpfs', '/tmp:rw,size=512m', '--shm-size', '1g',
  '--memory', '3g', '--cpus', '2', '--pids-limit', '512', '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges', '--user', 'pwuser',
  '--label', 'asc.issue=1964', '-v', `${path.join(HERE, 'fixtures')}:/in:ro`, '-v', `${HERE}:/h:ro`, '-v', `${out}:/out`, '-e', 'HOME=/tmp',
  IMAGE, 'sh', '-c', script], {stdio: ['ignore', 'inherit', 'inherit']});
fs.writeFileSync(path.join(out, 'run.json'), JSON.stringify({image: IMAGE, imageId: id, exitCode: r.status, seconds: (Date.now() - t0) / 1000}, null, 1));
if (r.status !== 0) { console.error(`docker exited ${r.status}`); process.exit(1); }
