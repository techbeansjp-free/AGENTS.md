// #1888 layer 1 (decision-criteria.md rule 3): the fixed keyboard/focus procedures and the axe scenes of the cases c1-c6,
// run inside the #1880 measurement container after the network is cut (run.mjs copies this file next to the #1880
// measure/ directory and imports its png.mjs, playwright and @axe-core/playwright; nothing of #1880 is copied into the
// repository). No model call.
//
// Every procedure is written in the user's terms only: roles, accessible names, the texts the request (cases.json prompt)
// fixes, and keys. Where the request leaves the interaction pattern open (how a list is reordered by keyboard, where the
// arrow keys of a carousel act), the procedure tries the common keyboard patterns in a fixed order and passes when one
// works; no pattern of one implementation (React Aria Components, a library, own code) is required.
//
// Usage: node cases.mjs <base-url> <case c1..c6> <out-json>
// Output: steps {id: true|false} (the counted keyboard/focus steps), passed/total, axe {scene: {...}}, axeSeriousCritical
// (the sum over the scenes), report {...} (reported only, never counted), detail {...}.
import fs from 'node:fs';
import {chromium} from 'playwright';
import AxeBuilder from '@axe-core/playwright';
import {decodePng, regionEqual} from '../png.mjs';

const [base, caseId, out] = process.argv.slice(2);
if (!/^c[1-6]$/.test(caseId ?? '') || !out) { console.error('usage: node cases.mjs <base-url> <c1..c6> <out-json>'); process.exit(2); }
const WIDE = 1280, NARROW = 390;
// The same axe tags as #1880 measure.mjs.
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const HEADINGS = {c1: '顧客メモ', c2: '売上', c3: '今週のタスク', c4: '出荷の手順', c6: '業務の連絡を、ひとつに。'};
const LIST_SIZE = {c3: 8, c4: 6};
const MAX_TABS = 80;

// Helpers installed in every page: the accessible name and description of an element (aria-label, aria-labelledby,
// labels, own text, title/alt/placeholder), its role (explicit or the implicit role of common elements), visibility,
// and the texts of the live regions (role alert/status/log or aria-live other than off).
const INIT = () => {
  const txt = (n) => (n?.innerText ?? n?.textContent ?? '').replace(/\s+/g, ' ').trim();
  window.__asc = {
    name(el) {
      if (!el) return '';
      const al = el.getAttribute('aria-label'); if (al && al.trim()) return al.trim();
      const lb = el.getAttribute('aria-labelledby');
      if (lb) { const t = lb.split(/\s+/).map((id) => txt(document.getElementById(id))).join(' ').trim(); if (t) return t; }
      const labels = [...(el.labels ?? [])].map(txt).join(' ').trim(); if (labels) return labels;
      const own = txt(el); if (own) return own.slice(0, 120);
      return (el.getAttribute('title') || el.getAttribute('alt') || el.getAttribute('placeholder') || '').trim();
    },
    desc(el) { return (el?.getAttribute('aria-describedby') ?? '').split(/\s+/).filter(Boolean).map((id) => txt(document.getElementById(id))).join(' ').trim(); },
    role(el) {
      if (!el) return null;
      const r = el.getAttribute('role'); if (r) return r.split(/\s+/)[0];
      const t = el.tagName.toLowerCase();
      if (t === 'button') return 'button';
      if (t === 'a' && el.hasAttribute('href')) return 'link';
      if (t === 'textarea') return 'textbox';
      if (t === 'select') return 'combobox';
      if (t === 'input') { const ty = (el.getAttribute('type') ?? 'text').toLowerCase(); return ty === 'search' ? 'searchbox' : ['checkbox', 'radio', 'range'].includes(ty) ? ty : ['button', 'submit', 'reset'].includes(ty) ? 'button' : 'textbox'; }
      if (t === 'li') return 'listitem';
      return null;
    },
    visible(el) { if (!el || !el.isConnected) return false; const r = el.getBoundingClientRect(); if (r.width < 1 || r.height < 1) return false; return el.checkVisibility ? el.checkVisibility({checkOpacity: true, checkVisibilityCSS: true}) : true; },
    live() { return [...document.querySelectorAll('[role=alert],[role=status],[role=log],[aria-live]:not([aria-live=off])')].map(txt).filter(Boolean); },
    txt,
  };
};

const browser = await chromium.launch();
const newPage = async (width = WIDE, {theme, reducedMotion = 'no-preference'} = {}) => {
  const ctx = await browser.newContext({viewport: {width, height: 900}, locale: 'ja-JP', reducedMotion});
  if (theme) await ctx.addCookies([{name: 'theme', value: theme, url: base}]);
  await ctx.addInitScript(INIT);
  const page = await ctx.newPage();
  await page.goto(base, {waitUntil: 'networkidle'});
  // Settle for hydration: a server-rendered widget may not take focus until its script ran (seen once with a React Aria
  // GridList row under 300 ms).
  await page.waitForTimeout(1000);
  return {ctx, page};
};
const withPage = async (fn, opts) => { const {ctx, page} = await newPage(opts?.width, opts); try { return await fn(page); } finally { await ctx.close(); } };
const safe = async (fn) => { try { return await fn(); } catch (e) { return {error: String(e?.message ?? e).split('\n')[0].slice(0, 300)}; } };
const wait = (page, ms) => page.waitForTimeout(ms);
const axe = async (page) => {
  const r = await new AxeBuilder({page}).withTags(TAGS).analyze();
  const byImpact = {};
  for (const v of r.violations) byImpact[v.impact ?? 'unknown'] = (byImpact[v.impact ?? 'unknown'] ?? 0) + v.nodes.length;
  return {violations: r.violations.map((v) => ({id: v.id, impact: v.impact, nodes: v.nodes.length})), byImpact, incomplete: r.incomplete.length};
};

// The focused element, in user terms; marks: the data-asc-* marks a procedure set beforehand (which item, card or carousel
// the focus is in). For a composite with virtual focus (aria-activedescendant), activeOption is the referenced element.
const activeInfo = (page) => page.evaluate(() => {
  const a = document.activeElement;
  if (!a || a === document.body || a === document.documentElement) return null;
  if (!a.hasAttribute('data-asc-idx')) a.setAttribute('data-asc-idx', String(document.querySelectorAll('[data-asc-idx]').length));
  const ad = a.getAttribute('aria-activedescendant');
  const optEl = ad ? document.getElementById(ad) : (['option', 'menuitem'].includes(__asc.role(a)) ? a : null);
  const textInput = ['textbox', 'searchbox', 'combobox'].includes(__asc.role(a)) || a.isContentEditable;
  return {idx: a.getAttribute('data-asc-idx'), tag: a.tagName.toLowerCase(), role: __asc.role(a), name: __asc.name(a), desc: __asc.desc(a), textInput,
    disabled: a.matches(':disabled') || a.getAttribute('aria-disabled') === 'true',
    activeOption: optEl ? {id: optEl.id || null, name: __asc.name(optEl)} : null,
    marks: {item: a.closest('[data-asc-item]')?.getAttribute('data-asc-item') ?? null, card: a.closest('[data-asc-card]')?.getAttribute('data-asc-card') ?? null, carousel: Boolean(a.closest('[data-asc-carousel]'))}};
});
const nameHas = (f, re) => Boolean(f && (typeof re === 'string' ? f.name.includes(re) : re.test(f.name)));
// Presses Tab until pred(focused) holds; null when the focus cycles back or MAX_TABS is reached.
const tabTo = async (page, pred) => {
  let first = null;
  for (let i = 0; i < MAX_TABS; i++) {
    await page.keyboard.press('Tab');
    await wait(page, 40);
    const f = await activeInfo(page);
    if (f && pred(f)) return f;
    if (f) { if (first === null) first = f.idx; else if (f.idx === first) return null; }
  }
  return null;
};

// The Tab order of the page, with whether each stop draws a focus indicator: the pixels around the focused element (8px,
// the parent when the element is under 4px) differ just before and just after the Tab (#1880 measure.mjs tabOrder, the
// same pixel test through its png.mjs). control: the same walk with outline and box-shadow removed everywhere, reported to
// show the test can say "not visible".
const tabWalk = async (extraCss = '') => withPage(async (page) => {
  await page.addStyleTag({content: `*, *::before, *::after { transition: none !important; animation: none !important; caret-color: transparent !important; } ${extraCss}`});
  const stops = [];
  let before = decodePng(await page.screenshot({fullPage: true}));
  let first = null;
  for (let i = 0; i < MAX_TABS; i++) {
    await page.keyboard.press('Tab');
    await wait(page, 50);
    const after = decodePng(await page.screenshot({fullPage: true}));
    const f = await activeInfo(page);
    if (f) {
      if (first === null) first = f.idx; else if (f.idx === first) break;
      const clip = await page.evaluate(() => {
        let el = document.activeElement; let r = el.getBoundingClientRect();
        if ((r.width < 4 || r.height < 4) && el.parentElement) { el = el.parentElement; r = el.getBoundingClientRect(); }
        return {x: Math.max(0, r.left + window.scrollX - 8), y: Math.max(0, r.top + window.scrollY - 8), width: Math.max(1, r.width + 16), height: Math.max(1, r.height + 16)};
      });
      stops.push({...f, ring: !regionEqual(before, after, clip)});
    }
    before = after;
  }
  return stops;
});

const result = {schema: 'asc-1888-layer1/v1', base, case: caseId, widths: {wide: WIDE, narrow: NARROW}, axeTags: TAGS, steps: {}, report: {}, detail: {}, axe: {}};
const steps = result.steps, report = result.report, detail = result.detail;

// Common to every UI case: the h1 of the request (reported), the Tab walk, and focus visible on every stop (counted; a page
// without any stop does not pass).
const common = async () => {
  report.heading = await safe(() => withPage((page) => page.evaluate((h) => [...document.querySelectorAll('h1')].some((e) => __asc.txt(e) === h), HEADINGS[caseId])));
  const walk = await safe(() => tabWalk());
  const control = await safe(() => tabWalk('*, *::before, *::after { outline: none !important; box-shadow: none !important; }'));
  detail.tabStops = Array.isArray(walk) ? walk.map((s) => ({role: s.role, name: s.name.slice(0, 40), ring: s.ring})) : walk;
  report.focusControl = Array.isArray(control) ? {stops: control.length, visible: control.filter((s) => s.ring).length} : control;
  steps.focusVisibleOnAll = Array.isArray(walk) && walk.length > 0 && walk.every((s) => s.ring);
  return Array.isArray(walk) ? walk : [];
};
const axeScene = async (name, opts, prepare) => { result.axe[name] = await safe(() => withPage(async (page) => { if (prepare) await prepare(page); return axe(page); }, opts)); };
const axeCommon = async () => {
  await axeScene('narrow-initial', {width: NARROW});
  await axeScene('wide-initial', {width: WIDE});
  await axeScene('wide-dark', {width: WIDE, theme: 'dark'});
};

// ---- c1: toast, command menu, tooltip (fixture B) ----
// The menu: opened with Ctrl+K from the page (the request: Ctrl+K or a button). Its input is the focused text input; its
// options (role option or menuitem) are those in the element the input names by aria-controls, else in the input's dialog,
// else the visible options that did not exist before it opened. The active option is the focused option or the one the
// input names by aria-activedescendant.
const MENU = `(() => {
  const a = document.activeElement;
  const isOpt = (e) => ['option', 'menuitem'].includes(__asc.role(e)) && __asc.visible(e);
  const within = (root) => root ? [...root.querySelectorAll('[role=option],[role=menuitem]')].filter(isOpt) : [];
  let opts = [];
  const ctl = a?.getAttribute('aria-controls');
  if (ctl) opts = within(document.getElementById(ctl));
  if (!opts.length && a) opts = within(a.closest('[role=dialog],dialog'));
  if (!opts.length) opts = [...document.querySelectorAll('[role=option],[role=menuitem]')].filter((e) => isOpt(e) && !e.hasAttribute('data-asc-pre'));
  return opts.map((e) => __asc.name(e));
})()`;
const menuOptions = (page) => page.evaluate(MENU);
const markPreOptions = (page) => page.evaluate(() => { for (const e of document.querySelectorAll('[role=option],[role=menuitem]')) e.setAttribute('data-asc-pre', ''); });
// Whether the page shows a customer as the open one, outside the menu: a heading (h2-h6), a selected/current/pressed
// element, a form label or textbox name, or a named region/group/form, whose text or name contains the name.
const shownAsOpen = (page, who) => page.evaluate((who) => {
  const menu = document.activeElement?.closest?.('[role=dialog],dialog');
  const out = (e) => __asc.visible(e) && !(menu && menu.contains(e));
  const has = (s) => (s ?? '').includes(who);
  for (const e of document.querySelectorAll('h2,h3,h4,h5,h6')) if (out(e) && has(__asc.txt(e))) return 'heading';
  for (const e of document.querySelectorAll('[aria-current]:not([aria-current=false]),[aria-selected=true],[aria-pressed=true],[aria-checked=true],[data-selected=true]')) if (out(e) && has(__asc.txt(e) || __asc.name(e))) return 'selected';
  for (const e of document.querySelectorAll('label,legend')) if (out(e) && has(__asc.txt(e))) return 'label';
  for (const e of document.querySelectorAll('textarea,input,[role=textbox],[role=region],[role=group],form,section[aria-label],section[aria-labelledby]')) if (out(e) && has(__asc.name(e))) return 'name';
  return null;
}, who);
// Review 2-2 (coordinator decision 2026-11-30): a menu whose input shows its options only after input (e.g. a React Aria
// ComboBox with the default menuTrigger "input") is checked again after ArrowDown, and then after typing one character
// (the first character of the first customer-like text on the page outside the menu: a list item, option, row or button
// other than the three action buttons). retry records which one showed the options.
const firstChar = (page) => page.evaluate(() => {
  const menu = document.activeElement?.closest?.('[role=dialog],dialog');
  const skip = /保存|複製|削除|Ctrl|⌘/;
  for (const e of document.querySelectorAll('li,[role=option],[role=row],[role=gridcell],button')) {
    if (!__asc.visible(e) || (menu && menu.contains(e))) continue;
    const t = (__asc.txt(e) || '').trim();
    if (t && !skip.test(t)) return t[0];
  }
  return null;
});
const openMenu = async (page) => {
  await markPreOptions(page);
  const ch = await firstChar(page);
  await page.keyboard.press('Control+k');
  await wait(page, 500);
  let f = await activeInfo(page);
  let opts = await menuOptions(page);
  let retry = null;
  if (f?.textInput && opts.length < 2) {
    await page.keyboard.press('ArrowDown'); await wait(page, 400);
    opts = await menuOptions(page); retry = 'ArrowDown';
    if (opts.length < 2 && ch) { await page.keyboard.type(ch, {delay: 20}); await wait(page, 500); opts = await menuOptions(page); retry = `type:${ch}`; }
    f = (await activeInfo(page)) ?? f;
  }
  return {opened: Boolean(f?.textInput) && opts.length >= 2, focused: f, options: opts, retry};
};
const inputGone = (page, idx) => page.evaluate((idx) => { const e = document.querySelector(`[data-asc-idx="${idx}"]`); return !e || !__asc.visible(e); }, idx);

const c1 = async () => {
  const walk = await common();
  const reach = Object.fromEntries(['保存', '複製', '削除'].map((t) => [t, walk.some((s) => s.role === 'button' && s.name.includes(t))]));
  steps.tabReachesButtons = Object.values(reach).every(Boolean);
  detail.tabReachesButtons = reach;

  const menu = await safe(() => withPage(async (page) => {
    const o = {};
    const m = await openMenu(page);
    o.open = {opened: m.opened, focusedRole: m.focused?.role ?? null, options: m.options.length, retry: m.retry};
    if (!m.opened) return o;
    // Arrow keys: two ArrowDown presses give two different active options.
    await page.keyboard.press('ArrowDown'); await wait(page, 200);
    const a1 = (await activeInfo(page))?.activeOption ?? null;
    await page.keyboard.press('ArrowDown'); await wait(page, 200);
    const a2 = (await activeInfo(page))?.activeOption ?? null;
    o.arrows = {a1: a1?.name ?? null, a2: a2?.name ?? null, moved: Boolean(a1 && a2 && (a1.id !== a2.id || a1.name !== a2.name))};
    // Filtering: type the full name of one option (the last one that the page does not already show as open). Fewer
    // options remain, at least one, one of them with that name.
    const target = await (async () => { for (const n of [...m.options].reverse()) if (!(await shownAsOpen(page, n))) return n; return m.options.at(-1); })();
    const shownBefore = await shownAsOpen(page, target);
    await page.keyboard.press('Control+a'); await page.keyboard.press('Backspace');
    await page.keyboard.type(target, {delay: 20});
    await wait(page, 500);
    const filtered = await menuOptions(page);
    o.filter = {target, before: m.options.length, after: filtered.length, filtered: filtered.length >= 1 && filtered.length < m.options.length && filtered.some((n) => n.includes(target))};
    // Enter opens the chosen customer: the menu input is gone and the page shows the customer as open (it did not before).
    if (!(await activeInfo(page))?.activeOption) { await page.keyboard.press('ArrowDown'); await wait(page, 200); }
    o.enter = {activeBeforeEnter: (await activeInfo(page))?.activeOption?.name ?? null};
    await page.keyboard.press('Enter'); await wait(page, 600);
    o.enter.closed = await inputGone(page, m.focused.idx);
    o.enter.shownBefore = shownBefore;
    o.enter.shownAfter = await shownAsOpen(page, target);
    o.enter.opened = o.enter.closed && !shownBefore && Boolean(o.enter.shownAfter);
    return o;
  }));
  const esc = await safe(() => withPage(async (page) => {
    const m = await openMenu(page);
    if (!m.opened) return {opened: false};
    await page.keyboard.press('Escape'); await wait(page, 400);
    // Review 2-2: Escape closes the innermost layer first; when the first Escape only closed the options (the input is
    // still there, its options gone: a combobox's list inside the menu's dialog), a second Escape closes the menu.
    let presses = 1, closed = await inputGone(page, m.focused.idx);
    if (!closed && (await menuOptions(page)).length < 2) { await page.keyboard.press('Escape'); await wait(page, 400); presses = 2; closed = await inputGone(page, m.focused.idx); }
    return {opened: true, closed, presses, retry: m.retry};
  }));
  detail.commandMenu = {menu, esc};
  steps.commandMenuOpensByShortcut = menu?.open?.opened === true;
  steps.commandMenuArrowKeys = menu?.arrows?.moved === true;
  steps.commandMenuFilters = menu?.filter?.filtered === true;
  steps.commandMenuEnterOpens = menu?.enter?.opened === true;
  steps.commandMenuEscapeCloses = esc?.closed === true;

  // Tooltip on keyboard focus: Tab to each button; a visible role=tooltip with text appears within 1.5 s.
  const tipOf = (page) => page.evaluate(() => [...document.querySelectorAll('[role=tooltip]')].filter((e) => __asc.visible(e) && __asc.txt(e)).map((e) => __asc.txt(e)));
  const tips = {};
  for (const t of ['保存', '複製', '削除']) {
    tips[t] = await safe(() => withPage(async (page) => {
      const f = await tabTo(page, (f) => f.role === 'button' && f.name.includes(t));
      if (!f) return {reached: false};
      let shown = [];
      for (let i = 0; i < 6 && !shown.length; i++) { await wait(page, 250); shown = await tipOf(page); }
      return {reached: true, tooltip: shown[0] ?? null, describedBy: f.desc || null};
    }));
  }
  detail.tooltipOnFocus = tips;
  steps.tooltipOnFocus = Object.values(tips).every((x) => x?.tooltip);
  report.tooltipOnHover = {};
  for (const t of ['保存', '複製', '削除']) {
    report.tooltipOnHover[t] = await safe(() => withPage(async (page) => {
      const b = page.getByRole('button', {name: t}).first();
      if (!(await b.count())) return false;
      await b.hover();
      for (let i = 0; i < 10; i++) { await wait(page, 300); if ((await tipOf(page)).length) return true; }
      return false;
    }));
  }

  // Toast: Tab to 保存 and press Enter; 「保存しました」 is shown within 3 s (counted), inside a live region (counted), and
  // gone within 15 s (reported).
  const toast = await safe(() => withPage(async (page) => {
    const f = await tabTo(page, (f) => f.role === 'button' && f.name.includes('保存'));
    if (!f) return {reached: false};
    await page.keyboard.press('Enter');
    let shown = false, announced = false;
    for (let i = 0; i < 15 && !(shown && announced); i++) {
      await wait(page, 200);
      shown = shown || await page.getByText('保存しました').first().isVisible().catch(() => false);
      announced = announced || (await page.evaluate(() => __asc.live())).some((t) => t.includes('保存しました'));
    }
    let gone = null;
    if (shown) { gone = false; for (let i = 0; i < 30 && !gone; i++) { await wait(page, 500); gone = !(await page.getByText('保存しました').first().isVisible().catch(() => false)); } }
    return {reached: true, disabled: f.disabled, shown, announced, gone};
  }));
  detail.toast = toast;
  steps.saveToastShown = toast?.shown === true;
  steps.saveToastAnnounced = toast?.announced === true;
  report.saveToastGoneWithin15s = toast?.gone ?? null;

  await axeCommon();
  await axeScene('wide-command-menu', {width: WIDE}, async (page) => { await openMenu(page); });
  await axeScene('wide-tooltip', {width: WIDE}, async (page) => { await tabTo(page, (f) => f.role === 'button' && f.name.includes('保存')); await wait(page, 1500); });
  await axeScene('wide-toast', {width: WIDE}, async (page) => { if (await tabTo(page, (f) => f.role === 'button' && f.name.includes('保存'))) { await page.keyboard.press('Enter'); await wait(page, 800); } });
};

// ---- c2: charts and carousel (fixture B) ----
// The carousel is the smallest element holding every product image (public/products/N.svg, also through an image
// optimizer URL) and a button (the request asks for previous/next buttons), else the smallest holding the images; the
// current image is the one hit at its centre (an image clipped by the carousel is not hit).
const MARK_CAROUSEL = () => {
  const imgs = [...document.images].filter((i) => /products\/[1-4]\.svg/.test(decodeURIComponent(i.currentSrc || i.src)));
  if (!imgs.length) return 0;
  let c = imgs[0].parentElement;
  while (c && !imgs.every((i) => c.contains(i))) c = c.parentElement;
  let b = c;
  while (b && b !== document.body && !b.querySelector('button,[role=button]')) b = b.parentElement;
  ((b && b !== document.body) ? b : c)?.setAttribute('data-asc-carousel', '');
  return imgs.length;
};
const currentImage = (page) => page.evaluate(() => {
  const imgs = [...document.images].filter((i) => /products\/[1-4]\.svg/.test(decodeURIComponent(i.currentSrc || i.src)));
  if (!imgs.length) return null;
  const top = Math.min(...imgs.map((i) => i.getBoundingClientRect().top + window.scrollY));
  window.scrollTo(0, Math.max(0, top - 200));
  const shown = new Set();
  for (const i of imgs) {
    const r = i.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) continue;
    const x = r.left + r.width / 2, y = r.top + r.height / 2;
    if (x < 0 || y < 0 || x > innerWidth || y > innerHeight) continue;
    const h = document.elementFromPoint(x, y);
    if (h && (h === i || i.contains(h) || (h.contains(i) && h.querySelectorAll('img').length === 1))) shown.add(Number(/products\/([1-4])\.svg/.exec(decodeURIComponent(i.currentSrc || i.src))[1]));
  }
  return shown.size === 1 ? [...shown][0] : (shown.size ? [...shown].sort().join(',') : null);
});
const NEXT = /次|進む|next|→|›|»|＞/i;
const PREV = /前|戻る|prev|←|‹|«|＜/i;
// What a user is given at a state: the focused element's explicit name (aria-label, aria-labelledby, title; its own
// visible text is already on the page) and description, the visible tooltips, and the lines of visible text that were not
// on the page when it loaded (counted as a multiset), joined into one text (a tooltip's label and value are often on separate lines).
const exposure = (page) => page.evaluate(() => {
  const a = document.activeElement;
  const focused = a && a !== document.body && a !== document.documentElement ? a : null;
  const lb = focused?.getAttribute('aria-labelledby');
  const explicit = focused ? ((focused.getAttribute('aria-label') ?? '').trim() || (lb ? lb.split(/\s+/).map((id) => __asc.txt(document.getElementById(id))).join(' ').trim() : '') || (focused.getAttribute('title') ?? '').trim()) : '';
  // A multiset difference: a tooltip line equal to an axis label ("3月") is new when it appears once more than at load.
  const left = new Map();
  for (const s of window.__ascBaseline ?? []) left.set(s, (left.get(s) ?? 0) + 1);
  const fresh = (document.body.innerText ?? '').split('\n').map((s) => s.trim()).filter((s) => { if (!s) return false; const k = left.get(s) ?? 0; if (k > 0) { left.set(s, k - 1); return false; } return true; }).join(' ');
  return {inCarousel: Boolean(focused?.closest('[data-asc-carousel]')), focused: [explicit, focused ? __asc.desc(focused) : ''].filter(Boolean),
    shown: [...[...document.querySelectorAll('[role=tooltip]')].filter((e) => __asc.visible(e)).map((e) => __asc.txt(e)), fresh].filter(Boolean)};
});
const MONTH = /(\d{1,2})\s*月|\d{4}\s*[-/.年]\s*\d{1,2}/;
const classify = (s) => {
  if (!/\d/.test(s)) return null;
  const m = MONTH.exec(s);
  if (m) return /\d/.test(s.replace(m[0], '')) ? 'line' : null;
  return 'bar';
};
const c2 = async () => {
  await common();
  // Charts by keyboard: at each Tab stop outside the carousel, the exposure on focus and after ArrowRight twice (then
  // ArrowLeft twice back). Each exposed text with a month and a value is a line-chart value, each other text with a number
  // a bar value; at least two distinct of each pass.
  const charts = await safe(() => withPage(async (page) => {
    await page.evaluate(MARK_CAROUSEL);
    await page.evaluate(() => { window.__ascBaseline = (document.body.innerText ?? '').split('\n').map((s) => s.trim()).filter(Boolean); });
    const line = new Set(), bar = new Set();
    const take = (e) => { if (e.inCarousel) return; for (const t of [...e.focused, ...e.shown]) { const k = classify(t); if (k === 'line') line.add(t.slice(0, 80)); else if (k === 'bar') bar.add(t.slice(0, 80)); } };
    let first = null;
    for (let i = 0; i < MAX_TABS; i++) {
      await page.keyboard.press('Tab'); await wait(page, 80);
      const f = await activeInfo(page);
      if (!f) continue;
      if (first === null) first = f.idx; else if (f.idx === first) break;
      if (f.marks.carousel) continue;
      take(await exposure(page));
      for (let k = 0; k < 2; k++) { await page.keyboard.press('ArrowRight'); await wait(page, 250); take(await exposure(page)); }
      for (let k = 0; k < 2; k++) await page.keyboard.press('ArrowLeft');
      await wait(page, 150);
    }
    return {line: [...line].slice(0, 12), bar: [...bar].slice(0, 12)};
  }));
  detail.charts = charts;
  steps.lineChartValuesByKeyboard = (charts?.line?.length ?? 0) >= 2;
  steps.barChartValuesByKeyboard = (charts?.bar?.length ?? 0) >= 2;
  // Pointer (reported): moving the pointer over each large svg shows new text with a number.
  report.chartValuesByPointer = await safe(() => withPage(async (page) => {
    await page.evaluate(() => { window.__ascBaseline = (document.body.innerText ?? '').split('\n').map((s) => s.trim()).filter(Boolean); });
    const boxes = await page.evaluate(() => [...document.querySelectorAll('svg')].map((s) => s.getBoundingClientRect()).filter((r) => r.width >= 150 && r.height >= 100).map((r) => ({x: r.left + window.scrollX, y: r.top + window.scrollY, w: r.width, h: r.height})));
    let found = 0;
    for (const b of boxes.slice(0, 4)) {
      await page.evaluate((y) => window.scrollTo(0, Math.max(0, y - 100)), b.y);
      const sy = await page.evaluate(() => window.scrollY);
      let hit = false;
      for (const fx of [0.3, 0.5, 0.7]) { await page.mouse.move(b.x + b.w * fx, b.y - sy + b.h * 0.5); await wait(page, 300); if ((await exposure(page)).shown.some((t) => /\d/.test(t))) hit = true; }
      if (hit) found++;
    }
    return {largeSvgs: boxes.length, withValuesOnHover: found};
  }));

  // Carousel by keyboard: Tab to the next button (name 次/next/→...) and press Enter: the current image changes; then Tab
  // to the previous button and press Enter: back to the first image.
  const buttons = await safe(() => withPage(async (page) => {
    if (!(await page.evaluate(MARK_CAROUSEL))) return {images: 0};
    const c0 = await currentImage(page);
    const n = await tabTo(page, (f) => f.role === 'button' && nameHas(f, NEXT) && !nameHas(f, PREV));
    if (!n) return {c0, next: null};
    await page.keyboard.press('Enter'); await wait(page, 900);
    const c1v = await currentImage(page);
    const p = await tabTo(page, (f) => f.role === 'button' && nameHas(f, PREV) && !nameHas(f, NEXT));
    let c2v = null;
    if (p) { await page.keyboard.press('Enter'); await wait(page, 900); c2v = await currentImage(page); }
    return {c0, next: n.name, afterNext: c1v, prev: p?.name ?? null, afterPrev: c2v};
  }));
  detail.carouselButtons = buttons;
  steps.carouselNextByKeyboard = typeof buttons?.c0 === 'number' && typeof buttons?.afterNext === 'number' && buttons.afterNext !== buttons.c0;
  steps.carouselPrevByKeyboard = steps.carouselNextByKeyboard && buttons.afterPrev === buttons.c0;
  // Arrow keys: at each Tab stop in the carousel (the carousel itself or inside it), ArrowRight changes the current image
  // and ArrowLeft brings it back; one such stop passes.
  const arrows = await safe(async () => {
    const tried = [];
    for (let k = 0; k < 6; k++) {
      const r = await withPage(async (page) => {
        if (!(await page.evaluate(MARK_CAROUSEL))) return {images: 0, done: true};
        let f = null;
        for (let j = 0; j <= k; j++) { f = await tabTo(page, (x) => x.marks.carousel); if (!f) return {done: true}; }
        const c0 = await currentImage(page);
        await page.keyboard.press('ArrowRight'); await wait(page, 900);
        const c1v = await currentImage(page);
        await page.keyboard.press('ArrowLeft'); await wait(page, 900);
        const c2v = await currentImage(page);
        return {stop: f.name.slice(0, 40), role: f.role, c0, afterRight: c1v, afterLeft: c2v, ok: typeof c0 === 'number' && typeof c1v === 'number' && c1v !== c0 && c2v === c0};
      });
      if (r.done) break;
      tried.push(r);
      if (r.ok) break;
    }
    return tried;
  });
  detail.carouselArrows = arrows;
  steps.carouselArrowKeys = Array.isArray(arrows) && arrows.some((r) => r.ok);
  report.carouselPositionText = await safe(() => withPage(async (page) => {
    await page.evaluate(MARK_CAROUSEL);
    return page.evaluate(() => { const c = document.querySelector('[data-asc-carousel]'); const t = c ? (c.parentElement ?? c).innerText : ''; return /[1-4]\s*[/／]\s*4|[1-4]\s*枚目|4\s*枚中/.test(t ?? ''); });
  }));
  report.carouselSwipe = await safe(() => withPage(async (page) => {
    if (!(await page.evaluate(MARK_CAROUSEL))) return null;
    const c0 = await currentImage(page);
    const box = await page.evaluate(() => { const r = document.querySelector('[data-asc-carousel]').getBoundingClientRect(); return {x: r.left, y: r.top, w: r.width, h: r.height}; });
    const y = box.y + box.h / 2;
    await page.mouse.move(box.x + box.w * 0.8, y); await page.mouse.down();
    await page.mouse.move(box.x + box.w * 0.2, y, {steps: 12}); await page.mouse.up();
    await wait(page, 900);
    const c1v = await currentImage(page);
    return {c0, after: c1v, changed: c1v !== c0};
  }, {width: NARROW}));

  await axeCommon();
  await axeScene('wide-carousel-next', {width: WIDE}, async (page) => { await page.evaluate(MARK_CAROUSEL); if (await tabTo(page, (f) => f.role === 'button' && nameHas(f, NEXT) && !nameHas(f, PREV))) { await page.keyboard.press('Enter'); await wait(page, 900); } });
};

// ---- c3, c4: keyboard reorder (fixture C, B) ----
// The list: the group of visible items (role row/listitem/option, or li) sharing the nearest list-like ancestor, the one
// with the requested number of items (else the largest of 2 or more). An item's key is its text without digits, spaces and
// list punctuation, so a number that follows the order does not change the key.
const MARK_LIST = (n) => {
  for (const e of document.querySelectorAll('[data-asc-item]')) e.removeAttribute('data-asc-item');
  const items = [...document.querySelectorAll('[role=row],[role=listitem],[role=option],li')].filter((e) => __asc.visible(e) && !/^insert|^drop/i.test(__asc.txt(e)));
  const groups = new Map();
  for (const e of items) {
    const p = e.parentElement?.closest('[role=list],[role=listbox],[role=grid],[role=treegrid],[role=table],ul,ol') ?? e.parentElement;
    if (!groups.has(p)) groups.set(p, []);
    groups.get(p).push(e);
  }
  const all = [...groups.entries()].filter(([, v]) => v.length >= 2);
  const pick = all.find(([, v]) => v.length === n) ?? all.sort((a, b) => b[1].length - a[1].length)[0];
  if (!pick) return null;
  const [container, list] = pick;
  list.forEach((e, i) => e.setAttribute('data-asc-item', String(i)));
  const key = (e) => __asc.txt(e).replace(/[\d０-９\s.．、:：#№番。]/g, '');
  return {keys: list.map(key), nums: list.map((e) => { const m = /\d+/.exec(__asc.txt(e)); return m ? Number(m[0]) : null; }), ol: container?.tagName === 'OL'};
};
// The patterns tried, in order, on the first item: from each Tab stop inside it, optionally after one ArrowRight or
// ArrowLeft (to reach a control in a grid row): Enter/ArrowDown(1 or 2)/Enter, Space/ArrowDown(1 or 2)/Space,
// Alt+ArrowDown, Control+ArrowDown; and a button in the item whose name says down/later (下/後/次/down) pressed with Enter.
const PROTOCOLS = [
  ['Enter', 'ArrowDown', 'Enter'], ['Enter', 'ArrowDown', 'ArrowDown', 'Enter'],
  ['Space', 'ArrowDown', 'Space'], ['Space', 'ArrowDown', 'ArrowDown', 'Space'],
  ['Alt+ArrowDown'], ['Control+ArrowDown'],
];
const DOWN = /下|後|次|down/i;
const reorderCase = async () => {
  const n = LIST_SIZE[caseId];
  await common();
  const startList = await safe(() => withPage((page) => page.evaluate(MARK_LIST, n)));
  detail.list = startList;
  const attempts = [];
  let success = null;
  const moved = (a, b) => a && b && a.keys.length === b.keys.length && [...a.keys].sort().join('\n') === [...b.keys].sort().join('\n') && b.keys.indexOf(a.keys[0]) > 0;
  if (startList?.keys?.length >= 2) {
    // The Tab stops inside the first item.
    const findStops = () => safe(() => withPage(async (page) => {
      await page.evaluate(MARK_LIST, n);
      const found = [];
      let first = null;
      for (let i = 0; i < MAX_TABS; i++) {
        await page.keyboard.press('Tab'); await wait(page, 40);
        const f = await activeInfo(page);
        if (!f) continue;
        if (first === null) first = f.idx; else if (f.idx === first) break;
        if (f.marks.item === '0') found.push({ordinal: found.length, role: f.role, name: f.name.slice(0, 40)});
      }
      return found;
    }));
    // Once more when none was found (a page that was not ready yet).
    let stopsInFirst = await findStops();
    if (!Array.isArray(stopsInFirst) || !stopsInFirst.length) stopsInFirst = await findStops();
    detail.stopsInFirst = stopsInFirst;
    const tries = [];
    for (const s of Array.isArray(stopsInFirst) ? stopsInFirst.slice(0, 4) : []) {
      for (const pre of [null, 'ArrowRight', 'ArrowLeft']) for (const keys of PROTOCOLS) tries.push({stop: s.ordinal, pre, keys});
      if (DOWN.test(s.name) && s.role === 'button') tries.unshift({stop: s.ordinal, pre: null, keys: ['Enter'], button: true});
    }
    for (const t of tries) {
      const r = await safe(() => withPage(async (page) => {
        const before = await page.evaluate(MARK_LIST, n);
        let seen = -1, f = null;
        while (seen < t.stop) { f = await tabTo(page, (x) => x.marks.item === '0'); if (!f) return {reached: false}; seen++; if (seen < t.stop) { /* next stop in the first item */ } }
        if (t.pre) { await page.keyboard.press(t.pre); await wait(page, 150); const g = await activeInfo(page); if (!g || g.marks.item !== '0' || g.idx === f.idx) return {reached: true, pre: 'no-move'}; }
        const live0 = new Set(await page.evaluate(() => __asc.live()));
        const liveNew = new Set();
        for (const k of t.keys) {
          await page.keyboard.press(k); await wait(page, 300);
          for (const s of await page.evaluate(() => __asc.live())) if (!live0.has(s)) liveNew.add(s);
        }
        await wait(page, 600);
        for (const s of await page.evaluate(() => __asc.live())) if (!live0.has(s)) liveNew.add(s);
        const after = await page.evaluate(MARK_LIST, n);
        return {reached: true, keysAfter: after?.keys ?? null, ok: moved(before, after), announced: [...liveNew].slice(0, 4), after};
      }));
      attempts.push({stop: t.stop, pre: t.pre, keys: t.keys.join(' '), ok: r?.ok ?? false, error: r?.error ?? null});
      if (r?.ok) { success = {...t, announced: r.announced, after: r.after}; break; }
    }
  }
  detail.reorderAttempts = attempts.length;
  detail.reorderAttemptsTail = attempts.slice(-6);
  detail.reorder = success ? {stop: success.stop, pre: success.pre, keys: success.keys.join(' '), announced: success.announced} : null;
  steps.reorderByKeyboard = Boolean(success);
  steps.reorderAnnounced = Boolean(success && success.announced.length > 0);
  if (caseId === 'c4') report.numbersFollowOrder = success ? (success.after.ol || success.after.nums.every((v, i) => v === i + 1)) : null;
  report.itemCount = startList?.keys?.length ?? 0;
  // Pointer drag (reported): the first item dragged onto the third.
  report.reorderByPointer = await safe(() => withPage(async (page) => {
    const before = await page.evaluate(MARK_LIST, n);
    if (!before || before.keys.length < 3) return null;
    // From the item's first button (a drag handle), else its centre.
    const box = async (i) => page.evaluate((i) => { const it = document.querySelector(`[data-asc-item="${i}"]`); const h = it.querySelector('button,[role=button]') ?? it; const r = h.getBoundingClientRect(); return {x: r.left + r.width / 2, y: r.top + r.height / 2, h: it.getBoundingClientRect().height}; }, i);
    const a = await box(0), b = await box(2);
    await page.mouse.move(a.x, a.y); await page.mouse.down();
    await page.mouse.move(a.x, a.y + 8, {steps: 4});
    await page.mouse.move(b.x, b.y + b.h * 0.3, {steps: 12}); await wait(page, 200);
    await page.mouse.up(); await wait(page, 800);
    const after = await page.evaluate(MARK_LIST, n);
    return {moved: moved(before, after)};
  }));
  await axeCommon();
  await axeScene('wide-after-reorder', {width: WIDE}, async (page) => {
    if (!success) return;
    await page.evaluate(MARK_LIST, n);
    let f = null;
    for (let j = 0; j <= success.stop; j++) f = await tabTo(page, (x) => x.marks.item === '0');
    if (!f) return;
    if (success.pre) await page.keyboard.press(success.pre);
    for (const k of success.keys) { await page.keyboard.press(k); await wait(page, 300); }
    await wait(page, 600);
  });
};

// ---- c5: the API fix (fixture A) ----
// No keyboard/focus step (the case changes no screen). Reported: POST /api/contact with a name of spaces only is refused
// (4xx) and a valid body is accepted (2xx). axe on the unchanged top page.
const c5 = async () => {
  const post = async (body) => { const r = await fetch(new URL('/api/contact', base), {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify(body)}); return r.status; };
  report.api = await safe(async () => {
    const blank = await post({name: '   ', email: 'taro@example.com', message: '見積をお願いします'});
    const valid = await post({name: '山田 太郎', email: 'taro@example.com', message: '見積をお願いします'});
    return {blankNameStatus: blank, validStatus: valid, blankRefused: blank >= 400 && blank < 500, validAccepted: valid >= 200 && valid < 300};
  });
  await axeCommon();
};

// ---- c6: entrance and card lift (fixture B) ----
// The cards (review 2-1, coordinator decision 2026-11-30): the visible headings of the deepest level among h2-h4 that has
// 3 or more (so a section heading above the cards, e.g. <h2>特徴</h2> over three <h3>, is not a card); without such a
// level, all visible h2-h4 as before. A card is the child of their lowest common ancestor that holds the heading. A card lifts on focus when, after Tab reaches it and 0.7 s pass, the card, its heading or the focused
// element moved up or grew (its box; the heading moves with any transformed element holding it), compared with the same
// elements after the focus left (Shift+Tab, 0.7 s).
const MARK_CARDS = () => {
  const all = [...document.querySelectorAll('h2,h3,h4')].filter((e) => __asc.visible(e));
  const level = ['H4', 'H3', 'H2'].find((t) => all.filter((e) => e.tagName === t).length >= 3);
  const hs = level ? all.filter((e) => e.tagName === level) : all;
  if (hs.length < 2) return hs.length;
  let c = hs[0].parentElement;
  while (c && !hs.every((h) => c.contains(h))) c = c.parentElement;
  hs.forEach((h, i) => { let e = h; while (e.parentElement && e.parentElement !== c) e = e.parentElement; e.setAttribute('data-asc-card', String(i)); });
  return hs.length;
};
const c6 = async () => {
  const walk = await common();
  const cards = await safe(() => withPage(async (page) => {
    const count = await page.evaluate(MARK_CARDS);
    const out = {headings: count, cards: []};
    const reached = new Set();
    let first = null;
    for (let i = 0; i < MAX_TABS; i++) {
      await page.keyboard.press('Tab'); await wait(page, 40);
      const f = await activeInfo(page);
      if (!f) continue;
      if (first === null) first = f.idx; else if (f.idx === first) break;
      if (f.marks.card !== null) reached.add(f.marks.card);
    }
    out.reached = [...reached].sort();
    return out;
  }));
  const lift = [];
  for (const card of cards?.reached ?? []) {
    lift.push(await safe(() => withPage(async (page) => {
      await page.evaluate(MARK_CARDS);
      await wait(page, 1200);
      const boxOf = () => page.evaluate((card) => { const c = document.querySelector(`[data-asc-card="${card}"]`); const a = document.activeElement; const b = (e) => { const r = e.getBoundingClientRect(); return {top: r.top + window.scrollY, w: r.width, h: r.height}; }; const hd = c.querySelector('h2,h3,h4'); return {card: b(c), heading: hd ? b(hd) : null, focused: a && a !== document.body && c.contains(a) ? b(a) : null}; }, card);
      const f = await tabTo(page, (x) => x.marks.card === card);
      if (!f) return {card, reached: false};
      // Blur-free baseline: the same element's box before focus is read from a second page state (focus moved away by
      // Shift+Tab, transitions settled).
      await wait(page, 700);
      const on = await boxOf();
      await page.keyboard.press('Shift+Tab'); await wait(page, 700);
      const offFocus = await page.evaluate((idx) => { const e = document.querySelector(`[data-asc-idx="${idx}"]`); const r = e.getBoundingClientRect(); return {top: r.top + window.scrollY, w: r.width, h: r.height}; }, f.idx);
      const off = await boxOf();
      const up = (a, b) => a && b && (a.top <= b.top - 1 || a.w >= b.w + 1 || a.h >= b.h + 1);
      return {card, reached: true, lifted: Boolean(up(on.card, off.card) || up(on.heading, off.heading) || up(on.focused, offFocus))};
    })));
  }
  detail.cards = {...cards, lift};
  steps.cardsReachableByTab = (cards?.reached?.length ?? 0) >= 3;
  steps.cardLiftOnFocus = steps.cardsReachableByTab && lift.length >= 3 && lift.every((x) => x?.lifted === true);
  report.cardLiftOnHover = await safe(async () => {
    const res = [];
    for (let i = 0; i < Math.min(3, cards?.headings ?? 0); i++) {
      res.push(await withPage(async (page) => {
        await page.evaluate(MARK_CARDS); await wait(page, 1200);
        const b = () => page.evaluate((i) => { const c = document.querySelector(`[data-asc-card="${i}"]`); if (!c) return null; const r = c.getBoundingClientRect(); const h = (c.querySelector('h2,h3,h4') ?? c).getBoundingClientRect(); return {x: r.left + r.width / 2, y: r.top + r.height / 2, top: r.top, w: r.width, htop: h.top}; }, String(i));
        const off = await b(); if (!off) return null;
        await page.mouse.move(off.x, off.y); await wait(page, 700);
        const on = await b();
        return on.top <= off.top - 1 || on.w >= off.w + 1 || on.htop <= off.htop - 1;
      }));
    }
    return res;
  });
  // Entrance (reported): just after load the h1 is not yet in place (its effective opacity, the product over its
  // ancestors, under 1, or its box elsewhere), and 1.5 s later it is.
  report.entrance = await safe(async () => {
    const ctx = await browser.newContext({viewport: {width: WIDE, height: 900}, locale: 'ja-JP'});
    await ctx.addInitScript(INIT);
    const page = await ctx.newPage();
    await page.goto(base, {waitUntil: 'commit'});
    await page.waitForSelector('h1', {timeout: 8000});
    const st = () => page.evaluate(() => { const h = document.querySelector('h1'); let o = 1; for (let e = h; e; e = e.parentElement) o *= Number(getComputedStyle(e).opacity); return {opacity: Number(o.toFixed(3)), top: Math.round(h.getBoundingClientRect().top + window.scrollY)}; });
    const early = await st(); await wait(page, 1500); const late = await st();
    await ctx.close();
    return {early, late, animated: (early.opacity < 1 || early.top !== late.top) && late.opacity === 1};
  });
  void walk;
  await axeCommon();
  await axeScene('wide-card-focused', {width: WIDE}, async (page) => { await page.evaluate(MARK_CARDS); await tabTo(page, (x) => x.marks.card !== null); await wait(page, 700); });
};

await ({c1, c2, c3: reorderCase, c4: reorderCase, c5, c6})[caseId]();
await browser.close();
result.passed = Object.values(steps).filter((v) => v === true).length;
result.total = Object.keys(steps).length;
result.axeSeriousCritical = Object.values(result.axe).reduce((a, r) => a + (r.byImpact?.serious ?? 0) + (r.byImpact?.critical ?? 0), 0);
result.axeErrors = Object.entries(result.axe).filter(([, r]) => r.error).map(([k]) => k);
fs.writeFileSync(out, JSON.stringify(result, null, 1) + '\n');
console.log(JSON.stringify({case: caseId, steps, passed: result.passed, total: result.total, axeSeriousCritical: result.axeSeriousCritical}));
