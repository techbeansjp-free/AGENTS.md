// #1888 S4 premise, model-free, under the #1880 measurement conditions (image asc-1807-tools:1, npm ci with
// --ignore-scripts from the exact lockfiles, the network cut off before build and measurement): a minimal reorderable
// list on fixture B (React Aria Components 1.22.1 GridList + useDragAndDrop, written by hand), operated with the keyboard
// only through Playwright (chromium of the image). Usage: node s4-keyboard-reorder.mjs <worktree> <out-json> (the out-json keeps the step output; s4-keyboard-reorder.json here keeps only the exit codes)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';

// Exported for the layer-1 procedure checks of measure/ (README.md of measure/).
export const page = `'use client';
import { Button, GridList, GridListItem, useDragAndDrop, useListData } from 'react-aria-components';

export default function Page() {
  const list = useListData({ initialItems: [{ id: 'a', name: '梱包' }, { id: 'b', name: '検品' }, { id: 'c', name: '出荷' }, { id: 'd', name: '記録' }] });
  const { dragAndDropHooks } = useDragAndDrop({
    getItems: (keys) => [...keys].map((key) => ({ 'text/plain': list.getItem(key)?.name ?? '' })),
    onReorder(e) {
      if (e.target.dropPosition === 'before') list.moveBefore(e.target.key, e.keys);
      else if (e.target.dropPosition === 'after') list.moveAfter(e.target.key, e.keys);
    },
  });
  return (
    <main>
      <h1>手順</h1>
      <GridList aria-label="手順" items={list.items} dragAndDropHooks={dragAndDropHooks}>
        {(item) => (
          <GridListItem id={item.id} textValue={item.name}>
            <Button slot="drag" aria-label={item.name + 'を移動'}>≡</Button>
            <span data-name>{item.name}</span>
          </GridListItem>
        )}
      </GridList>
    </main>
  );
}
`;

if (import.meta.url === `file://${process.argv[1]}`) {
  const [wt, outJson] = process.argv.slice(2);
  const EV = path.join(wt, 'docs/evidence/1880-frontend-prototype');
  const {materialize} = await import(path.join(EV, 'measure/files.mjs'));
  const IMAGE = 'asc-1807-tools:1', APP = '/home/pwuser/app', MEASURE = '/home/pwuser/measure';
  const ENV = ['NEXT_TELEMETRY_DISABLED=1', 'npm_config_ignore_scripts=true', 'npm_config_update_notifier=false', 'npm_config_audit=false', 'npm_config_fund=false', 'CI=1'];
  const sh = (args) => { const r = spawnSync(args[0], args.slice(1), {encoding: 'utf8', maxBuffer: 64 << 20}); return {code: r.status, out: (r.stdout ?? '') + (r.stderr ?? '')}; };
  const docker = (...a) => sh(['docker', ...a]);
  const tail = (s, n = 30) => s.split('\n').slice(-n).join('\n');

  const test = `import { chromium } from 'playwright';
  const order = async (p) => p.$$eval('[role="row"] [data-name]', (els) => els.map((e) => e.textContent));
  const browser = await chromium.launch();
  const out = {};
  for (const [name, keys] of Object.entries({
    dragButtonEnter: ['Tab', 'Enter', 'ArrowDown', 'ArrowDown', 'Enter'],
    rowEnter: ['Tab', 'ArrowLeft', 'Enter', 'ArrowDown', 'ArrowDown', 'Enter'],
  })) {
    const p = await browser.newPage();
    await p.goto('http://127.0.0.1:3000/');
    await p.waitForSelector('[role="grid"]');
    const before = await order(p);
    const steps = [];
    for (const k of keys) {
      await p.keyboard.press(k);
      await p.waitForTimeout(250);
      steps.push({key: k, active: await p.evaluate(() => { const a = document.activeElement; return a ? (a.getAttribute('aria-label') || a.getAttribute('role') || a.tagName) + ' ' + (a.textContent || '').slice(0, 20) : null; }),
        live: await p.$$eval('[aria-live], [role="status"], [role="alert"]', (els) => els.map((e) => (e.textContent || '').trim()).filter(Boolean).slice(0, 3))});
    }
    out[name] = {before, after: await order(p), steps};
    await p.close();
  }
  await browser.close();
  console.log(JSON.stringify(out));
  `;
  const name = `asc1888-s4-${process.pid}`;
  const res = {schema: 'asc-1888-s4-check/v1', image: IMAGE, imageId: docker('image', 'inspect', IMAGE, '--format', '{{.Id}}').out.trim(), startedAt: new Date().toISOString(), steps: {}};
  const step = (k, r) => { res.steps[k] = {code: r.code, tail: tail(r.out)}; return r; };
  const exec = (cmd, {user = 'pwuser', cwd = APP} = {}) => docker('exec', '-u', user, '-w', cwd, name, 'sh', '-c', cmd);
  try {
    const c = docker('run', '-d', '--name', name, ...ENV.flatMap((e) => ['-e', e]), '--network', 'bridge', '-w', APP, IMAGE, 'sleep', '3600');
    if (c.code !== 0) throw new Error(c.out);
    const stage = fs.mkdtempSync(path.join(os.tmpdir(), 'asc1888-s4-'));
    materialize(path.join(EV, 'fixtures/B'), stage);
    fs.writeFileSync(path.join(stage, 'src/app/page.tsx'), page);
    const m = fs.mkdtempSync(path.join(os.tmpdir(), 'asc1888-s4m-'));
    for (const f of ['package.json', 'package-lock.json']) fs.copyFileSync(path.join(EV, 'measure', f), path.join(m, f));
    fs.writeFileSync(path.join(m, 's4.mjs'), test);
    for (const [from, to] of [[stage, APP], [m, MEASURE]]) { exec(`mkdir -p ${to}`); const r = docker('cp', `${from}/.`, `${name}:${to}`); if (r.code !== 0) throw new Error(r.out); exec(`chown -R pwuser:pwuser ${to}`, {user: 'root'}); }
    res.nodeVersion = exec('node --version').out.trim();
    if (step('install', exec('npm ci')).code !== 0) throw new Error('npm ci');
    if (step('installMeasure', exec('npm ci', {cwd: MEASURE})).code !== 0) throw new Error('npm ci measure');
    const dc = docker('network', 'disconnect', 'bridge', name);
    if (dc.code !== 0) throw new Error(dc.out);
    const off = exec(`node -e "fetch('https://registry.npmjs.org/').then(()=>console.log('ONLINE')).catch(()=>console.log('OFFLINE'))"`);
    res.networkOff = off.out.includes('OFFLINE');
    if (!res.networkOff) throw new Error('network still reachable');
    step('typecheck', exec('npm run -s typecheck'));
    if (step('build', exec('npm run -s build')).code !== 0) throw new Error('build');
    exec('nohup npx next start -H 127.0.0.1 -p 3000 > /tmp/next.log 2>&1 &');
    step('wait', exec('for i in $(seq 1 60); do node -e "fetch(\'http://127.0.0.1:3000/\').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))" && exit 0; sleep 1; done; exit 1'));
    const t = step('playwright', exec('node s4.mjs', {cwd: MEASURE}));
    try { res.result = JSON.parse(t.out.trim().split('\n').at(-1)); } catch { res.result = null; }
  } catch (e) { res.error = String(e.message ?? e); } finally { docker('rm', '-f', name); }
  fs.writeFileSync(outJson, JSON.stringify(res, null, 1) + '\n');
  console.log(JSON.stringify({networkOff: res.networkOff, error: res.error ?? null, result: res.result}, null, 1));
}
