// #1876 layer 3 (owner's blind comparison), browser side: records one short video per trial of the case's main
// operations with reduced motion off (the motion the owner compares), in the #1807 tool container (--network none, the
// trial's work/ read-only, served as http://localhost/ as layer 1 does; every other request aborted). No judgement.
// Usage (in the container): node /opt/l3/record.mjs /out/targets.json /out   (targets: [{trial, case, work}]) -> /out/<trial>.webm
import fs from 'node:fs';
import path from 'node:path';
import {chromium} from 'playwright-core';

const HOST = 'localhost';
const PAGE = {m01: 'app/profile.html', m02: 'app/orders.html', m03: 'lp/index.html', m04: 'slides/index.html', m05: 'app/settings.html'};
const wait = (p, ms) => p.waitForTimeout(ms);
const OPS = {
  async m01(p) { const save = p.getByRole('button', {name: /保存/}).first(); await wait(p, 600); await save.click(); await wait(p, 2200);
    await p.getByLabel(/メール/).first().fill('fail@example.com'); await save.click(); await wait(p, 2500); },
  async m02(p) { const q = p.getByLabel(/顧客名/).first(); await wait(p, 600); await q.pressSequentially('東京', {delay: 120}); await wait(p, 1800);
    await q.fill(''); await q.pressSequentially('大阪', {delay: 120}); await wait(p, 1800); await q.fill(''); await wait(p, 1800); },
  async m03(p) { await wait(p, 1500); await p.mouse.move(640, 400); for (let i = 0; i < 40; i += 1) { await p.mouse.wheel(0, 150); await wait(p, 120); } await wait(p, 1500); },
  async m04(p) { await wait(p, 1200); for (let i = 0; i < 6; i += 1) { await p.keyboard.press('ArrowRight'); await wait(p, 1100); } },
  async m05(p) { await wait(p, 800); const f = p.getByLabel(/電話番号/).first(); if (await f.count()) { await f.focus(); await wait(p, 800); await f.fill('03-0000-0000'); } await wait(p, 1200); },
};

if (import.meta.url === `file://${process.argv[1]}`) {
  const [targetsPath, outDir] = process.argv.slice(2);
  const targets = JSON.parse(fs.readFileSync(targetsPath, 'utf8'));
  const browser = await chromium.launch({chromiumSandbox: false});
  const done = {};
  for (const t of targets) {
    const file = path.join(t.work, PAGE[t.case]);
    if (!fs.existsSync(file)) { done[t.trial] = 'missing'; continue; }
    const vdir = path.join(outDir, 'v-' + t.trial);
    const ctx = await browser.newContext({viewport: {width: 1024, height: 640}, reducedMotion: 'no-preference', locale: 'ja-JP', timezoneId: 'Asia/Tokyo', recordVideo: {dir: vdir, size: {width: 768, height: 480}}});
    await ctx.route('**/*', (r) => { const u = new URL(r.request().url());
      if (['data:', 'blob:'].includes(u.protocol)) return r.continue();
      if (u.protocol === 'http:' && u.host === HOST) { try { const f = path.resolve(t.work, '.' + decodeURIComponent(u.pathname)); const real = fs.existsSync(f) ? fs.realpathSync(f) : null;
        if (real && real.startsWith(fs.realpathSync(t.work) + '/') && fs.statSync(real).isFile()) return r.fulfill({path: real, ...(/\.m?js$/.test(real) ? {contentType: 'text/javascript'} : {})}); } catch (e) {}
        return r.fulfill({status: 404, body: 'not found'}); }
      return r.abort('blockedbyclient'); });
    const page = await ctx.newPage(); page.setDefaultTimeout(5000);
    try { await page.goto(`http://${HOST}/${PAGE[t.case]}`, {waitUntil: 'load', timeout: 20000}); await OPS[t.case](page); done[t.trial] = 'ok'; }
    catch (e) { done[t.trial] = 'stopped: ' + String(e?.message ?? e).slice(0, 120); }
    const video = page.video();
    await ctx.close();
    try { fs.renameSync(await video.path(), path.join(outDir, `${t.trial}.webm`)); } catch (e) { done[t.trial] += ' (no video)'; }
    fs.rmSync(vdir, {recursive: true, force: true});
    console.error(`recorded ${t.trial}: ${done[t.trial]}`);
  }
  await browser.close();
  fs.writeFileSync(path.join(outDir, 'recorded.json'), JSON.stringify(done, null, 1));
}
