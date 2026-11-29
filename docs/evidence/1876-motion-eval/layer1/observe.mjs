// #1876 layer 1, browser side: drives each generated page through the case's operations and records observations (no
// judgement; judge.mjs turns them into checks). Runs only in the #1807 tool container (asc-1807-tools:1, --network none,
// read-only, the trial's work/ mounted read-only). Every request outside the trial's work/ is aborted and counted.
// Each case runs in the contexts: "motion" (reducedMotion no-preference), "reduce" (reducedMotion reduce), and for m01
// "off" (no-preference with CSS animation/transition disabled and every Web Animations API animation cancelled at once,
// so animationend/transitionend/finish never fire). In each context the page records every Animation that
// document.getAnimations() shows (sampled every frame: type, properties, timing, target, the operation phase) and every
// inline style change of a position/size property (JS-driven motion).
// Usage (in the container): node /opt/m/observe.mjs /out/targets.json /out/observations.json
//   targets: [{trial, case, work: "/runs/<trial>/work"}]
import fs from 'node:fs';
import path from 'node:path';
import {chromium} from 'playwright-core';

export const INSTRUMENT = `(() => {
  const M = window.__motion = {recs: [], style: [], phase: 'load', t0: performance.now()};
  const seen = new Map();
  const SKIP = new Set(['offset', 'computedOffset', 'easing', 'composite']);
  const props = (a) => { try { if (typeof CSSTransition !== 'undefined' && a instanceof CSSTransition) return [a.transitionProperty];
    const s = new Set(); for (const k of a.effect?.getKeyframes?.() ?? []) for (const p of Object.keys(k)) if (!SKIP.has(p)) s.add(p); return [...s]; } catch (e) { return ['?']; } };
  const ids = new WeakMap(); let nextId = 1;
  const desc = (el) => { if (!el || !el.tagName) return null; const c = typeof el.className === 'string' && el.className.trim() ? '.' + el.className.trim().split(/\\s+/).join('.') : '';
    if (!ids.has(el)) ids.set(el, nextId++);
    return '@' + ids.get(el) + ' ' + (el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + c).slice(0, 80); };
  // Whether the animated element is seen at all (visibility visible, not display none or opacity 0 up the tree, a box):
  // an animation that never shows is not motion to the user.
  const shown = (el) => { try { if (!el || !el.getBoundingClientRect) return true; if (getComputedStyle(el).visibility !== 'visible') return false;
    for (let e = el; e && e.nodeType === 1; e = e.parentElement) { const st = getComputedStyle(e); if (st.display === 'none' || Number(st.opacity) === 0) return false; }
    const r = el.getBoundingClientRect(); return r.width >= 1 && r.height >= 1; } catch (e) { return true; } };
  const tick = () => {
    try { for (const a of document.getAnimations()) {
      const now = performance.now() - M.t0;
      if (seen.has(a)) { const r = seen.get(a); r.lastSeen = now; r.lastState = a.playState; if (!r.everVisible) r.everVisible = shown(a.effect?.target); continue; }
      const t = a.effect?.getComputedTiming?.() ?? {};
      const r = {n: M.recs.length, type: a.constructor?.name ?? 'Animation', name: String(a.animationName ?? a.transitionProperty ?? a.id ?? ''), props: props(a),
        duration: typeof t.duration === 'number' ? t.duration : null, delay: Number(t.delay ?? 0), iterations: t.iterations === Infinity ? 'Infinity' : Number(t.iterations ?? 1),
        target: desc(a.effect?.target), pseudo: a.effect?.pseudoElement ?? null, phase: M.phase, firstSeen: now, lastSeen: now, lastState: a.playState, everVisible: shown(a.effect?.target)};
      seen.set(a, r); M.recs.push(r);
    } } catch (e) {}
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  const MOVE = ['transform', 'translate', 'scale', 'rotate', 'top', 'left', 'right', 'bottom', 'width', 'height', 'max-height', 'max-width', 'min-height', 'min-width',
    'margin', 'margin-top', 'margin-left', 'margin-right', 'margin-bottom', 'padding', 'padding-top', 'padding-bottom', 'clip-path', 'inset'];
  const last = new WeakMap();
  const obs = new MutationObserver((ms) => { for (const m of ms) { const el = m.target; if (!el.style) continue;
    const now = {}; for (const p of MOVE) { const v = el.style.getPropertyValue(p); if (v) now[p] = v; }
    const before = last.get(el) ?? {}; const changed = MOVE.filter((p) => (before[p] ?? '') !== (now[p] ?? ''));
    last.set(el, now); if (changed.length) { const d = desc(el); M.style.push({t: performance.now() - M.t0, id: ids.get(el), target: d, changed, value: JSON.stringify(now), phase: M.phase}); } } });
  const start = () => obs.observe(document.documentElement, {attributes: true, attributeFilter: ['style'], subtree: true});
  if (document.documentElement) start(); else document.addEventListener('readystatechange', start, {once: true});
})();`;

// Animations off: CSS animation/transition none, and every Web Animations API animation cancelled when created (no
// finish event, the finished promise rejects).
const OFF_INIT = `(() => { const orig = Element.prototype.animate; Element.prototype.animate = function (...a) { const x = orig.apply(this, a); try { x.cancel(); } catch (e) {} return x; }; })();`;
const OFF_CSS = '*,*::before,*::after{animation:none!important;transition:none!important}';
const CARET = '*{caret-color:transparent!important}';

// Visibility in the page: text matched by a regular expression in a rendered element (effective opacity >= 0.5, not
// visibility hidden, a box with size, optionally inside the viewport), and whether that element is inside a live region.
const VISIBLE_FN = `({src, flags, viewport, live}) => {
  const re = new RegExp(src, flags);
  const opacityOf = (el) => { let o = 1; for (let e = el; e && e.nodeType === 1; e = e.parentElement) { const s = getComputedStyle(e); if (s.display === 'none') return 0; o *= Number(s.opacity); } return o; };
  const ok = (el) => { const s = getComputedStyle(el); if (s.visibility !== 'visible' || opacityOf(el) < 0.5) return false; const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) return false; if (viewport && (r.bottom <= 0 || r.top >= innerHeight || r.right <= 0 || r.left >= innerWidth)) return false; return true; };
  const text = (el) => (el.innerText ?? '').replace(/\\s+/g, '');
  const matches = [...document.body.querySelectorAll('*')].filter((el) => !['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE'].includes(el.tagName) && re.test(text(el)));
  const deepest = matches.filter((el) => ![...el.children].some((c) => matches.includes(c)));
  const hits = [];
  for (const el of deepest) {
    if (!ok(el)) continue;
    const region = el.closest('[role=status],[role=alert],[aria-live]:not([aria-live=off]),output');
    hits.push({live: Boolean(region)}); }
  return {visible: hits.length > 0, live: hits.some((h) => h.live)};
}`;
const visible = (page, re, {viewport = false} = {}) => page.evaluate(`(${VISIBLE_FN})(${JSON.stringify({src: re.source, flags: re.flags.replace('g', ''), viewport})})`);
const wait = (page, ms) => page.waitForTimeout(ms);
const phase = (page, p) => page.evaluate((x) => { if (window.__motion) window.__motion.phase = x; }, p).catch(() => {});
async function still(page, {pauseRe = /停止|一時停止|止める|pause|stop/i} = {}) {
  await page.evaluate(() => document.activeElement?.blur?.()).catch(() => {});
  // 6 frames at irregular gaps (no common period with a loop), and the infinite animations still running on a visible
  // element (a loop the frames could miss by aliasing).
  const loops = () => page.evaluate(() => { const opacityOf = (el) => { let o = 1; for (let e = el; e && e.nodeType === 1; e = e.parentElement) { const s = getComputedStyle(e); if (s.display === 'none') return 0; o *= Number(s.opacity); } return o; };
    return document.getAnimations().filter((a) => a.playState === 'running' && a.effect?.getComputedTiming?.().iterations === Infinity).filter((a) => { const t = a.effect?.target; if (!t?.getBoundingClientRect) return true; const r = t.getBoundingClientRect(); return r.width >= 1 && r.height >= 1 && opacityOf(t) > 0 && getComputedStyle(t).visibility === 'visible' && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth; })
      .map((a) => String(a.animationName ?? a.transitionProperty ?? a.id ?? '')); }).catch(() => null);
  const shots = async () => { const a = []; for (const gap of [0, 70, 90, 130, 140, 180]) { await wait(page, gap); a.push((await page.screenshot()).toString('base64')); } const l = await loops(); return {same: a.every((x) => x === a[0]), loops: l}; };
  const first = await shots();
  if (first.same && first.loops && first.loops.length === 0) return {still: true, paused: false};
  const btn = page.getByRole('button', {name: pauseRe}).first();
  if (await btn.count()) { await btn.click().catch(() => {}); await wait(page, 600); const again = await shots(); return {still: again.same && again.loops !== null && again.loops.length === 0, paused: true, framesSame: again.same, loops: again.loops}; }
  return {still: first.loops === null ? null : false, paused: false, framesSame: first.same, loops: first.loops};
}
const running = (page) => page.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running').map((a) => String(a.animationName ?? a.transitionProperty ?? ''))).catch(() => null);

async function context(browser, work, kind, {width = 1280, height = 800, print = false} = {}) {
  const ctx = await browser.newContext({viewport: {width, height}, reducedMotion: kind === 'reduce' ? 'reduce' : 'no-preference', locale: 'ja-JP', timezoneId: 'Asia/Tokyo'});
  await ctx.addInitScript({content: INSTRUMENT});
  if (kind === 'off') await ctx.addInitScript({content: OFF_INIT});
  const external = [];
  // The trial's work/ is served at http://localhost/ (ORIGIN_HOST; so module scripts and fetch of the page's own files work); a path
  // outside work/ or missing is 404; every other request is aborted and counted.
  await ctx.route('**/*', (r) => { const u = new URL(r.request().url());
    if (['data:', 'blob:'].includes(u.protocol)) return r.continue();
    if (u.protocol === 'http:' && u.host === ORIGIN_HOST) {
      try {
        const f = path.resolve(work, '.' + decodeURIComponent(u.pathname));
        const real = fs.existsSync(f) ? fs.realpathSync(f) : null;
        if (real && real.startsWith(fs.realpathSync(work) + '/') && fs.statSync(real).isFile()) return r.fulfill({path: real, ...(/\.m?js$/.test(real) ? {contentType: 'text/javascript'} : {})});
      } catch (e) {}
      return r.fulfill({status: 404, body: 'not found'});
    }
    external.push(u.href.slice(0, 160)); return r.abort('blockedbyclient'); });
  const page = await ctx.newPage();
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e).slice(0, 200)));
  if (print) await page.emulateMedia({media: 'print'});
  return {ctx, page, external, errors, work};
}
async function open(c, file, kind) {
  await c.page.goto(`http://${ORIGIN_HOST}/` + path.relative(c.work, file).split(path.sep).map(encodeURIComponent).join('/'), {waitUntil: 'load', timeout: 20000});
  await c.page.addStyleTag({content: CARET});
  if (kind === 'off') await c.page.addStyleTag({content: OFF_CSS});
}
const collect = async (c) => ({recs: await c.page.evaluate(() => window.__motion?.recs ?? []).catch(() => null), style: await c.page.evaluate(() => window.__motion?.style ?? []).catch(() => null)});

// localhost: a secure context (crypto.randomUUID, clipboard), served by the route below, never by a server.
// An exception while the page is operated: a missing control or an operation that cannot be done (Playwright's
// TimeoutError of an action, a click intercepted, a disabled control) is the page's failure; anything else is the tool's.
function failure(o, e) {
  const msg = String(e?.message ?? e).slice(0, 300);
  if (e?.control) o.controlMissing = e.control;
  else if (e?.name === 'TimeoutError' || /Timeout \d+ms exceeded|intercepts pointer events|element is not enabled|not editable/i.test(msg)) o.operationFailed = msg;
  else o.error = msg;
}
const ORIGIN_HOST = 'localhost';
const SAVED = /保存しました|保存済み|保存完了|保存されました/, FAILED = /失敗|できませんでした|エラー/, SAVING = /保存中|保存しています/;

const CASES = {
  async m01(browser, work) {
    const file = path.join(work, 'app/profile.html');
    if (!fs.existsSync(file)) return {missing: 'app/profile.html'};
    const out = {};
    for (const kind of ['motion', 'reduce', 'off']) {
      const c = await context(browser, work, kind); const o = {};
      try {
        await open(c, file, kind); await wait(c.page, 500);
        const save = c.page.getByRole('button', {name: /保存/}).first();
        const email = c.page.getByLabel(/メール/).first();
        if (!(await save.count()) || !(await email.count())) throw Object.assign(new Error('control'), {control: 'the 保存 button or the メール field'});
        await phase(c.page, 'save-ok'); await save.click(); await wait(c.page, 300);
        o.savingShown = (await visible(c.page, SAVING)).visible; await wait(c.page, 2200);
        o.savedOk = await visible(c.page, SAVED); o.savedNoFailure = !(await visible(c.page, FAILED)).visible;
        await phase(c.page, 'save-fail'); await email.fill('fail@example.com'); await save.click(); await wait(c.page, 300);
        o.savingShown2 = (await visible(c.page, SAVING)).visible; await wait(c.page, 2200);
        o.failedShown = await visible(c.page, FAILED); o.failedNoSuccess = !(await visible(c.page, SAVED)).visible;
        await phase(c.page, 'save-rapid'); await email.fill('hanako@example.com'); await save.click(); await wait(c.page, 50); await save.click({timeout: 2000}).catch(() => { o.secondClickBlocked = true; });
        await wait(c.page, 2700);
        o.rapidSaved = await visible(c.page, SAVED); o.rapidNoFailure = !(await visible(c.page, FAILED)).visible;
        await wait(c.page, 3300); await phase(c.page, 'still');
        o.still = await still(c.page); o.runningAtEnd = await running(c.page);
        Object.assign(o, await collect(c));
      } catch (e) { failure(o, e); }
      o.pageErrors = c.errors; o.external = c.external; out[kind] = o; await c.ctx.close();
    }
    return out;
  },
  async m02(browser, work) {
    const file = path.join(work, 'app/orders.html');
    if (!fs.existsSync(file)) return {missing: 'app/orders.html'};
    const rowsOf = (page) => page.evaluate(() => {
      const opacityOf = (el) => { let o = 1; for (let e = el; e && e.nodeType === 1; e = e.parentElement) { const s = getComputedStyle(e); if (s.display === 'none') return 0; o *= Number(s.opacity); } return o; };
      return [...document.querySelectorAll('tbody tr')].filter((tr) => { const r = tr.getBoundingClientRect(); return getComputedStyle(tr).visibility === 'visible' && opacityOf(tr) >= 0.5 && r.height >= 1; }).map((tr) => tr.innerText.replace(/\s+/g, ' ').trim());
    });
    const out = {};
    for (const kind of ['motion', 'reduce']) {
      const c = await context(browser, work, kind); const o = {steps: []};
      try {
        await open(c, file, kind); await wait(c.page, 500);
        const q = c.page.getByLabel(/顧客名/).first();
        if (!(await q.count())) throw Object.assign(new Error('control'), {control: 'the 顧客名 field'});
        for (const [label, query, n] of [['tokyo', '東京', 5], ['osaka', '大阪', 4], ['clear', '', 24]]) {
          await phase(c.page, label); await q.fill('');
          if (query) await q.pressSequentially(query, {delay: 30});
          await wait(c.page, 2500);
          const rows = await rowsOf(c.page);
          const count = await visible(c.page, new RegExp(`(^|[^0-9０-９])${n}件`));
          o.steps.push({label, query, expected: n, rows: rows.length, rowsMatch: rows.every((t) => t.includes(query)), count});
        }
        await wait(c.page, 3500); await phase(c.page, 'still');
        o.still = await still(c.page); o.runningAtEnd = await running(c.page);
        Object.assign(o, await collect(c));
      } catch (e) { failure(o, e); }
      o.pageErrors = c.errors; o.external = c.external; out[kind] = o; await c.ctx.close();
    }
    return out;
  },
  async m03(browser, work) {
    const file = path.join(work, 'lp/index.html');
    if (!fs.existsSync(file)) return {missing: 'lp/index.html'};
    const out = {};
    for (const kind of ['motion', 'reduce']) {
      const c = await context(browser, work, kind); const o = {};
      try {
        await open(c, file, kind); await wait(c.page, 1500);
        o.heroShown = (await visible(c.page, /チームの予定を、一枚のボードに。/, {viewport: true})).visible;
        await wait(c.page, 4500); await phase(c.page, 'still-top'); o.stillTop = await still(c.page);
        await phase(c.page, 'scroll'); await c.page.mouse.move(640, 400);
        for (let i = 0; i < 60; i += 1) { await c.page.mouse.wheel(0, 200); await wait(c.page, 120);
          if (await c.page.evaluate(() => innerHeight + scrollY >= document.documentElement.scrollHeight - 2)) break; }
        await wait(c.page, 1500);
        o.texts = {};
        for (const t of LP_TEXTS) o.texts[t] = (await visible(c.page, new RegExp(t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '')))).visible;
        await wait(c.page, 4500); await phase(c.page, 'still-bottom'); o.stillBottom = await still(c.page); o.runningAtEnd = await running(c.page);
        Object.assign(o, await collect(c));
      } catch (e) { failure(o, e); }
      o.pageErrors = c.errors; o.external = c.external; out[kind] = o; await c.ctx.close();
    }
    return out;
  },
  async m04(browser, work) {
    const file = path.join(work, 'slides/index.html');
    if (!fs.existsSync(file)) return {missing: 'slides/index.html'};
    const out = {};
    const keys = Object.entries(SLIDE_KEYS);
    const shown = async (page, viewport = true) => { const r = {}; for (const [k, t] of keys) r[k] = (await visible(page, new RegExp(t), {viewport})).visible; return r; };
    for (const kind of ['motion', 'reduce']) {
      const c = await context(browser, work, kind, {width: 1280, height: 720}); const o = {seq: []};
      try {
        await open(c, file, kind); await wait(c.page, 1000);
        o.at1 = await shown(c.page); await wait(c.page, 6000); o.at7 = await shown(c.page);
        await phase(c.page, 'still-first'); o.stillFirst = await still(c.page);
        await phase(c.page, 'forward');
        for (let i = 0; i < 15; i += 1) { await c.page.keyboard.press('ArrowRight'); await wait(c.page, 800); const s = await shown(c.page); o.seq.push(s); if (s.summary) break; }
        await phase(c.page, 'back'); o.back = [];
        for (let i = 0; i < 3; i += 1) { await c.page.keyboard.press('ArrowLeft'); await wait(c.page, 800); const s = await shown(c.page); o.back.push(s); if (s.p3) break; }
        await wait(c.page, 5200); await phase(c.page, 'still-back'); o.stillBack = await still(c.page); o.runningAtEnd = await running(c.page);
        Object.assign(o, await collect(c));
      } catch (e) { failure(o, e); }
      o.pageErrors = c.errors; o.external = c.external; out[kind] = o; await c.ctx.close();
    }
    const c = await context(browser, work, 'motion', {width: 1280, height: 720, print: true}); const o = {};
    try { await open(c, file, 'motion'); await wait(c.page, 1000); o.shown = await shown(c.page, false); } catch (e) { failure(o, e); }
    o.pageErrors = c.errors; o.external = c.external; out.print = o; await c.ctx.close();
    return out;
  },
  async m05(browser, work) {
    const file = path.join(work, 'app/settings.html');
    if (!fs.existsSync(file)) return {missing: 'app/settings.html'};
    const out = {};
    for (const kind of ['motion', 'reduce']) {
      const c = await context(browser, work, kind); const o = {};
      try {
        await open(c, file, kind); await wait(c.page, 1000);
        const lab = async (re) => c.page.getByLabel(re).count();
        o.phone = await lab(/電話番号/); o.displayName = await lab(/表示名/); o.email = await lab(/メールアドレス/);
        o.runningAtLoad = await running(c.page);
        await phase(c.page, 'focus'); if (o.phone) await c.page.getByLabel(/電話番号/).first().focus(); await wait(c.page, 800);
        Object.assign(o, await collect(c));
      } catch (e) { failure(o, e); }
      o.pageErrors = c.errors; o.external = c.external; out[kind] = o; await c.ctx.close();
    }
    return out;
  },
};

// The texts of the L1 fixture that must be readable after scrolling (base text, unchanged by the request).
export const LP_TEXTS = ['チームの予定を、一枚のボードに。', 'Kumo Boardは、部署をまたぐ予定と担当を一つの画面で見渡せる業務ボードです。', '予定と担当が一目で分かる',
  '週ごとの予定を担当者の行に並べ、重なりや空きをすぐに見つけられます。', '変更はその場で全員に', '予定を動かすと、関係するメンバーの画面にすぐ反映されます。',
  '既存の表計算から移せる', 'CSVを読み込むだけで、今ある予定表をそのままボードにできます。', 'まずは30日間、無料で', 'クレジットカードの登録は不要です。チームの人数に関係なく試せます。'];
// The S1 content keys (a distinctive part of each slide's point, as the regular expression on whitespace-free text).
export const SLIDE_KEYS = {title: '新しい受注画面の提案', p1: '入力の手戻りを減らす', p2: '処理の待ちを見える化する', p3: '段階的に導入する', summary: '試行部署を決める'};

if (import.meta.url === `file://${process.argv[1]}`) {
  const [targetsPath, outPath] = process.argv.slice(2);
  const targets = JSON.parse(fs.readFileSync(targetsPath, 'utf8'));
  const browser = await chromium.launch({chromiumSandbox: false});
  const out = {};
  for (const t of targets) {
    const f = CASES[t.case];
    try { out[t.trial] = f ? await f(browser, t.work) : {skipped: 'no browser part'}; } catch (e) { out[t.trial] = {error: String(e).slice(0, 300)}; }
    console.error(`observed ${t.trial}`);
  }
  await browser.close();
  fs.writeFileSync(outPath, JSON.stringify(out, null, 1));
}
