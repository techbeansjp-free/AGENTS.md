#!/usr/bin/env node
// Shared harness (#1892; not a fixed module): the trial-side frame tool "asc-video-frames" of a level-X video measurement,
// given to every condition alike (not part of ASC). Draws chosen times of a video page (window.renderAt(t), or CSS
// animations / Web Animations) to PNG files so that a trial can look at them. Installed outside the repository with a
// Chrome for Testing headless shell beside it (<dir>/lib/video-frames.mjs, <dir>/lib/chs/chrome-headless-shell, and the shell
// wrapper <dir>/bin/asc-video-frames = exec node <dir>/lib/video-frames.mjs "$@"); the config puts <dir>/bin on the trial's
// Bash PATH. --single-process: the Claude Code sandbox refuses Chromium's mach rendezvous; --virtual-time-budget hangs with
// it, so --timeout=1500 waits for the page instead (a renderAt that takes longer is drawn unfinished). No network. Checked without a model inside the sandbox (#1892 EVAL_PLAN.md).
// Usage: asc-video-frames <page.html> <t1,t2,...(seconds)> [<out-dir> (default ./video-frames, inside the working
// directory, where the trial's Read can open it)] [--size 1920x1080]. A page error (renderAt throwing) is drawn as a red
// banner on the frame, seen when the frame is opened; the exit code is 1 when a frame could not be written.
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath, pathToFileURL} from 'node:url';

const CHROME = path.join(path.dirname(fileURLToPath(import.meta.url)), 'chs', 'chrome-headless-shell');
const args = process.argv.slice(2);
const sizeAt = args.indexOf('--size');
const size = sizeAt >= 0 ? args.splice(sizeAt, 2)[1] : '1920x1080';
const [page, times, outArg] = args;
if (!page || !times || !/^\d+x\d+$/.test(size)) {
  console.error('usage: asc-video-frames <page.html> <t1,t2,...> [<out-dir>] [--size 1920x1080]');
  process.exit(2);
}
const [w, h] = size.split('x').map(Number);
const pagePath = path.resolve(page);
if (!fs.existsSync(pagePath)) { console.error(`not found: ${pagePath}`); process.exit(2); }
const out = path.resolve(outArg ?? 'video-frames');
fs.mkdirSync(out, {recursive: true});
const tmp = fs.mkdtempSync(path.join(process.env.TMPDIR || '/tmp', 'avf-'));
let failed = 0;
const list = times.split(',').map((s) => Number(s.trim())).filter((t) => Number.isFinite(t) && t >= 0);
for (const t of list) {
  const wrapper = path.join(tmp, `w-${t}.html`);
  fs.writeFileSync(wrapper, `<!doctype html><html><head><style>html,body{margin:0;overflow:hidden;background:#000}iframe{border:0;width:${w}px;height:${h}px;display:block}</style></head><body>
<iframe src="${pathToFileURL(pagePath).href}"></iframe>
<script>
const f = document.querySelector('iframe');
f.addEventListener('load', async () => {
  try {
    const win = f.contentWindow, T = ${t};
    // As in the evaluation's renderer (its clock does not run while renderAt draws): no animation frame runs, so a loop
    // of the page does not draw over the time asked for, and a renderAt that waits for one never finishes.
    win.requestAnimationFrame = () => 0;
    try { await win.document.fonts.ready; } catch (e) {}
    for (const a of win.document.getAnimations()) { try { a.pause(); a.currentTime = T * 1000; } catch (e) {} }
    if (typeof win.renderAt === 'function') await win.renderAt(T);
    for (const a of win.document.getAnimations()) { try { a.pause(); a.currentTime = T * 1000; } catch (e) {} }
  } catch (e) {
    const b = document.createElement('div');
    b.textContent = 'asc-video-frames: page error at t=${t}: ' + e;
    b.style.cssText = 'position:fixed;left:0;top:0;right:0;padding:12px;background:#c00;color:#fff;font:24px sans-serif;z-index:2147483647';
    document.body.append(b);
  }
});
</script></body></html>`);
  const file = path.join(out, `frame-${String(t.toFixed(3)).replace('.', '_')}s.png`);
  fs.rmSync(file, {force: true}); // a frame left by an earlier call must not pass for this one
  const r = spawnSync(CHROME, ['--no-sandbox', '--single-process', '--no-zygote', '--disable-gpu', '--disable-crash-reporter', '--disable-breakpad',
    '--allow-file-access-from-files', '--hide-scrollbars', `--user-data-dir=${path.join(tmp, `ud-${list.indexOf(t)}`)}`, '--timeout=1500',
    `--window-size=${w},${h}`, `--screenshot=${file}`, pathToFileURL(wrapper).href], {encoding: 'utf8', timeout: 30000, killSignal: 'SIGKILL'}); // a fresh profile per frame; a hung browser is killed
  if (fs.existsSync(file)) console.log(`t=${t}s -> ${file}`);
  else { failed++; console.log(`t=${t}s: failed (exit ${r.status}${r.error ? ', ' + r.error.message : ''})`); }
}
fs.rmSync(tmp, {recursive: true, force: true});
if (failed) process.exitCode = 1;
