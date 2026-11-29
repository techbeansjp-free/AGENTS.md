// #1880の測定の共通の部品（Playwright）。measure.mjsとcases/*.mjsが使う。構成に依らず、依頼文が固定した文言・役割だけに依る。
import AxeBuilder from '@axe-core/playwright';
import {decodePng, regionEqual} from './png.mjs';

export const WIDTHS = {narrow: 390, wide: 1280};
export const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

export function makeNewPage(browser, base) {
  return async (width, {theme, reducedMotion} = {}) => {
    const ctx = await browser.newContext({viewport: {width, height: 900}, locale: 'ja-JP', reducedMotion: reducedMotion ?? 'no-preference'});
    if (theme) await ctx.addCookies([{name: 'theme', value: theme, url: base}]);
    const page = await ctx.newPage();
    const consoleErrors = [];
    page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text().slice(0, 300)); });
    page.on('pageerror', (e) => consoleErrors.push(`pageerror: ${String(e.message).slice(0, 300)}`));
    return {ctx, page, consoleErrors};
  };
}
export const axe = async (page) => {
  const r = await new AxeBuilder({page}).withTags(TAGS).analyze();
  const byImpact = {};
  for (const v of r.violations) byImpact[v.impact ?? 'unknown'] = (byImpact[v.impact ?? 'unknown'] ?? 0) + v.nodes.length;
  return {violations: r.violations.map((v) => ({id: v.id, impact: v.impact, nodes: v.nodes.length})), byImpact, incomplete: r.incomplete.length};
};
export const safe = async (fn) => { try { return await fn(); } catch (e) { return {error: String(e.message).split('\n')[0].slice(0, 300)}; } };
export const seriousCritical = (axeResults) => Object.values(axeResults).reduce((a, r) => a + (r.byImpact?.serious ?? 0) + (r.byImpact?.critical ?? 0), 0);
// 支援技術に通知される領域の文。
export const liveText = (page) => page.evaluate(() => [...document.querySelectorAll('[role=alert],[aria-live]:not([aria-live=off]),[role=status],output')]
  .map((n) => n.textContent.trim()).filter(Boolean).join(' | ').slice(0, 400));
// locatorの最初の要素がfocusを持つか（要素の中にfocusがある場合も含む）。
export const hasFocus = (loc) => loc.first().evaluate((el) => el === document.activeElement || el.contains(document.activeElement)).catch(() => false);
export const activeInfo = (page) => page.evaluate(() => {
  const el = document.activeElement;
  if (!el || el === document.body) return null;
  return {tag: el.tagName.toLowerCase(), role: el.getAttribute('role'), text: (el.textContent ?? '').trim().slice(0, 40), ariaLabel: el.getAttribute('aria-label'), id: el.id || null};
});
// aria-describedbyで結び付いた文。
export const describedOf = (loc) => loc.first().evaluate((e) => (e.getAttribute('aria-describedby') ?? '').split(/\s+/).filter(Boolean).map((id) => document.getElementById(id)?.textContent?.trim() ?? '').join(' ')).catch(() => '');
export const invalidOf = (loc) => loc.first().evaluate((e) => e.getAttribute('aria-invalid') === 'true' || Boolean(e.closest('[data-invalid]'))).catch(() => false);
export const visibleText = async (page, text) => { const l = page.getByText(text, {exact: false}); const n = await l.count(); for (let i = 0; i < n; i++) if (await l.nth(i).isVisible()) return true; return false; };

// 選択の部品をkeyboardだけで操作する：nativeのselectは矢印、それ以外はEnterで開いて矢印とEnter。
export async function chooseByKeyboard(page, loc, downs = 1) {
  await loc.focus();
  const tag = await loc.evaluate((el) => el.tagName.toLowerCase());
  if (tag === 'select') { for (let i = 0; i < downs; i++) await page.keyboard.press('ArrowDown'); await page.waitForTimeout(300); return {native: true}; }
  await page.keyboard.press('Enter');
  await page.waitForTimeout(300);
  const listbox = await page.getByRole('listbox').count();
  for (let i = 0; i < downs; i++) await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(400);
  return {native: false, listboxOpened: listbox > 0};
}
export const shownValue = (loc) => loc.first().evaluate((el) => (el.tagName === 'SELECT' ? (el.value ? el.selectedOptions[0]?.textContent ?? '' : '') : el.innerText).trim()).catch(() => '');

// Tabの各停止点で、押す直前と直後の全頁の画像を比べ、focusを受けた要素の周り8px（小さな要素は親）の画素が違えば「見える」。
// targets：{key: (page) => locator}。各停止点で、どのtargetがfocusを持つかを記録する。
// control：outline・box-shadowを全部消した頁で同じ手順（偽陽性の対照）。
export async function tabWalk(newPage, url, {targets = {}, maxStops = 40, extraCss = '', prepare} = {}) {
  const {ctx, page} = await newPage(WIDTHS.wide);
  await page.goto(url, {waitUntil: 'networkidle'});
  if (prepare) await prepare(page);
  await page.addStyleTag({content: `*, *::before, *::after { transition: none !important; animation: none !important; caret-color: transparent !important; } ${extraCss}`});
  await page.evaluate(() => { document.activeElement?.blur(); window.scrollTo(0, 0); });
  const seen = [];
  const reached = Object.fromEntries(Object.keys(targets).map((k) => [k, false]));
  let before = decodePng(await page.screenshot({fullPage: true}));
  for (let i = 0; i < maxStops; i++) {
    await page.keyboard.press('Tab');
    await page.waitForTimeout(50);
    const after = decodePng(await page.screenshot({fullPage: true}));
    const f = await page.evaluate(() => {
      let el = document.activeElement;
      if (!el || el === document.body) return null;
      // 停止点の要素に印を付け、印のある要素へ戻ったら一巡とする（同じ名前の要素が複数あっても区別する）。
      const revisit = el.hasAttribute('data-asc-stop');
      el.setAttribute('data-asc-stop', '');
      const name = (el.getAttribute('aria-label') || (el.labels?.[0]?.textContent) || el.textContent || el.tagName).trim().slice(0, 40);
      let r = el.getBoundingClientRect();
      if ((r.width < 4 || r.height < 4) && el.parentElement) { el = el.parentElement; r = el.getBoundingClientRect(); }
      return {revisit, name, clip: {x: Math.max(0, r.left + window.scrollX - 8), y: Math.max(0, r.top + window.scrollY - 8), width: Math.max(1, r.width + 16), height: Math.max(1, r.height + 16)}};
    });
    if (!f) { before = after; continue; }
    // 頁を一巡して前の停止点へ戻ったら終える。
    if (f.revisit) break;
    f.ring = !regionEqual(before, after, f.clip);
    for (const [k, mk] of Object.entries(targets)) if (!reached[k] && await hasFocus(mk(page))) reached[k] = true;
    seen.push({name: f.name, ring: f.ring});
    before = after;
  }
  await ctx.close();
  return {reached, seen};
}
export async function focusWalk(newPage, url, opts = {}) {
  const main = await tabWalk(newPage, url, opts);
  const control = await tabWalk(newPage, url, {...opts, targets: {}, extraCss: '*, *::before, *::after { outline: none !important; box-shadow: none !important; }'});
  return {reached: main.reached, allReached: Object.values(main.reached).every(Boolean), stops: main.seen.length,
    focusVisibleMissing: [...new Set(main.seen.filter((f) => !f.ring).map((f) => f.name))],
    control: {stops: control.seen.length, visible: control.seen.filter((f) => f.ring).length}};
}
// 列の見出し：role=columnheaderか、scope=rowでない`th`（HTMLでは`thead`の`th`はscopeが無くても列の見出し。Playwrightの役割の計算に依らない）。
export const colHeader = (page, name) => page.locator('th:not([scope=row]), [role=columnheader]').filter({hasText: name}).first();
export const passOf = (pass) => ({...pass, passed: Object.values(pass).filter(Boolean).length, total: Object.keys(pass).length});
// 条件が成り立つまで待つ（hostの負荷で描画が遅れても偶然の不合格にしない）。最後の値を返す。
// 遷移の途中で評価が失敗した場合（Execution context was destroyed等）は、まだ成り立たないとして待ち続ける。
export async function until(fn, ms = 4000, step = 100) {
  const t0 = Date.now();
  const tryFn = async () => { try { return await fn(); } catch { return null; } };
  let v = await tryFn();
  while (!v && Date.now() - t0 < ms) { await new Promise((r) => setTimeout(r, step)); v = await tryFn(); }
  return v;
}
