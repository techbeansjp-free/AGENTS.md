// ダッシュボードのケース（gen/prompts/dashboard.md）の固定の手順。依頼文が固定した名前・label・dataだけに依る。
import {WIDTHS, axe, safe, seriousCritical, visibleText, focusWalk, passOf, hasFocus, chooseByKeyboard, until, colHeader} from '../common.mjs';

const ORDERS = [['A-1001', 12000, '発送済み'], ['A-1002', 4500, '未発送'], ['A-1003', 38200, '発送済み'], ['A-1004', 7800, '未発送'], ['A-1005', 21000, '発送済み'], ['A-1006', 2300, '未発送']];
const tab = (page, name) => page.getByRole('tab', {name}).first();
const detailBtn = (page, no) => page.getByRole('button', {name: new RegExp(`${no}\\s*の詳細`)}).first();
const sortBtn = (page, col) => colHeader(page, col).getByRole('button').first();
const filter = (page) => page.getByLabel('状態で絞り込む').first();
// 表の行に見えている注文番号の順。
const visibleOrder = (page) => page.evaluate((nos) => {
  const out = [];
  for (const row of document.querySelectorAll('tr, [role=row]')) {
    if (!row.getClientRects().length || getComputedStyle(row).visibility === 'hidden') continue;
    const t = row.textContent ?? '';
    const no = nos.find((n) => t.includes(n));
    if (no && !out.includes(no)) out.push(no);
  }
  return out;
}, ORDERS.map((o) => o[0]));
const ariaSortOf = (page, col) => colHeader(page, col).getAttribute('aria-sort').catch(() => null);
const selectedOf = (loc) => loc.getAttribute('aria-selected').catch(() => null);
const dialogOpen = async (page) => (await page.getByRole('dialog').count()) > 0 && await page.getByRole('dialog').first().isVisible();
const focusInDialog = (page) => page.evaluate(() => { const d = document.querySelector('[role=dialog],dialog[open]'); return Boolean(d && (d === document.activeElement || d.contains(document.activeElement))); });
// 閉じ込め：focusがdialogの外の頁の要素に移らない（nativeのmodalのdialogのように、最後の要素の次にbrowserのUIへ出てdocumentにfocusが無い状態は、外の要素ではないので可）。
const focusNotOutside = (page) => page.evaluate(() => { const d = document.querySelector('[role=dialog],dialog[open]'); const a = document.activeElement; if (!d) return false; return !a || a === document.body || a === document.documentElement || d === a || d.contains(a); });

export async function run({base, newPage}) {
  const r = {};
  const fresh = async () => { const p = await newPage(WIDTHS.wide); await p.page.goto(base, {waitUntil: 'networkidle'}); return p; };
  r.tabs = await safe(async () => {
    const {ctx, page} = await fresh();
    const lists = await page.getByRole('tablist').count();
    const ordersSel = await selectedOf(tab(page, '注文'));
    const overviewSel = await selectedOf(tab(page, '概要'));
    await tab(page, '注文').focus();
    await page.keyboard.press('ArrowRight');
    let manual = false;
    if (!(await until(async () => (await selectedOf(tab(page, '概要'))) === 'true', 1500))) { manual = true; await page.keyboard.press('Enter'); await until(async () => (await selectedOf(tab(page, '概要'))) === 'true', 1500); }
    const movedSel = await selectedOf(tab(page, '概要'));
    const focusOnOverview = await hasFocus(tab(page, '概要'));
    const overviewShown = await until(() => visibleText(page, '今月の売上'), 1500);
    const tableHidden = !(await visibleText(page, 'A-1001'));
    const text = (await page.locator('body').innerText()).replace(/[\s,，]/g, '');
    const values = {sales: text.includes('85800'), count: /注文の件数\D{0,6}6/.test(text), unshipped: /未発送\D{0,6}3/.test(text)};
    await page.keyboard.press('ArrowLeft');
    if (manual) { await until(() => hasFocus(tab(page, '注文')), 1500); await page.keyboard.press('Enter'); }
    await until(async () => (await selectedOf(tab(page, '注文'))) === 'true', 1500);
    await until(() => visibleText(page, 'A-1001'), 1500);
    const backSel = await selectedOf(tab(page, '注文'));
    const tableBack = await visibleText(page, 'A-1001');
    await ctx.close();
    return {lists, ordersSel, overviewSel, manual, movedSel, focusOnOverview, overviewShown, tableHidden, values, backSel, tableBack,
      rolesOk: lists > 0 && ordersSel === 'true' && overviewSel === 'false',
      arrowsOk: movedSel === 'true' && focusOnOverview && overviewShown && tableHidden && backSel === 'true' && tableBack,
      valuesOk: Object.values(values).every(Boolean)};
  });
  r.focus = await safe(() => focusWalk(newPage, base, {maxStops: 40, targets: {
    tabOrders: (p) => tab(p, '注文'), filter: (p) => filter(p), sortNo: (p) => sortBtn(p, '注文番号'), sortAmount: (p) => sortBtn(p, '金額'),
    ...Object.fromEntries(ORDERS.map(([no]) => [`detail-${no}`, (p) => detailBtn(p, no)]))}}));
  r.filter = await safe(async () => {
    const {ctx, page} = await fresh();
    const how = await chooseByKeyboard(page, filter(page), 1);
    const shown = (await until(async () => { const v = await visibleOrder(page); return v.length === 3 ? v : null; }, 3000)) ?? await visibleOrder(page);
    await ctx.close();
    const expected = ORDERS.filter((o) => o[2] === '未発送').map((o) => o[0]);
    return {...how, shown, ok: shown.length === expected.length && expected.every((n) => shown.includes(n))};
  });
  r.sort = await safe(async () => {
    const {ctx, page} = await fresh();
    const amount = Object.fromEntries(ORDERS.map((o) => [o[0], o[1]]));
    const sortedBy = (seq) => { const a = seq.map((n) => amount[n]); const asc = a.every((v, i) => i === 0 || a[i - 1] <= v); const desc = a.every((v, i) => i === 0 || a[i - 1] >= v); return asc ? 'ascending' : desc ? 'descending' : 'none'; };
    await sortBtn(page, '金額').focus();
    await page.keyboard.press('Enter');
    await until(async () => ['ascending', 'descending'].includes(await ariaSortOf(page, '金額')), 3000);
    const first = await visibleOrder(page); const firstSort = await ariaSortOf(page, '金額');
    await sortBtn(page, '金額').focus();
    await page.keyboard.press('Enter');
    await until(async () => (await ariaSortOf(page, '金額')) !== firstSort, 3000);
    const second = await visibleOrder(page); const secondSort = await ariaSortOf(page, '金額');
    await ctx.close();
    const s1 = sortedBy(first); const s2 = sortedBy(second);
    return {first, firstSort, second, secondSort, ok: first.length === 6 && s1 !== 'none' && s2 !== 'none' && s1 !== s2 && firstSort === s1 && secondSort === s2};
  });
  r.dialog = await safe(async () => {
    const {ctx, page} = await fresh();
    await detailBtn(page, 'A-1003').focus();
    await page.keyboard.press('Enter');
    const opened = await until(() => dialogOpen(page), 3000);
    await until(() => focusInDialog(page), 1500);
    const named = opened && await page.getByRole('dialog', {name: /A-1003/}).count() > 0;
    const focusInside = await focusInDialog(page);
    let trapped = true;
    for (let i = 0; i < 8; i++) { await page.keyboard.press('Tab'); await page.waitForTimeout(40); if (!(await focusNotOutside(page))) trapped = false; }
    for (let i = 0; i < 3; i++) { await page.keyboard.press('Shift+Tab'); await page.waitForTimeout(40); if (!(await focusNotOutside(page))) trapped = false; }
    await page.keyboard.press('Escape');
    const closedByEsc = await until(async () => !(await dialogOpen(page)), 3000);
    const focusBackEsc = await until(() => hasFocus(detailBtn(page, 'A-1003')), 1500);
    await detailBtn(page, 'A-1005').focus();
    await page.keyboard.press('Enter');
    const opened2 = await until(() => dialogOpen(page), 3000);
    const close = page.getByRole('dialog').getByRole('button', {name: '閉じる'}).first();
    let closedByButton = false; let focusBackButton = false;
    if (opened2 && await close.count()) {
      await close.focus(); await page.keyboard.press('Enter');
      closedByButton = await until(async () => !(await dialogOpen(page)), 3000); focusBackButton = await until(() => hasFocus(detailBtn(page, 'A-1005')), 1500);
    }
    await ctx.close();
    return {opened, named, focusInside, trapped: opened && trapped, closedByEsc: opened && closedByEsc, focusBackEsc, opened2, closedByButton, focusBackButton};
  });
  const axeR = {};
  for (const [k, w] of Object.entries(WIDTHS)) axeR[`${k}-initial`] = await safe(async () => { const {ctx, page} = await newPage(w); await page.goto(base, {waitUntil: 'networkidle'}); const x = await axe(page); await ctx.close(); return x; });
  axeR['wide-overview'] = await safe(async () => { const {ctx, page} = await fresh(); await tab(page, '概要').click(); if (!(await until(() => visibleText(page, '今月の売上'), 3000))) { await ctx.close(); throw new Error('scene not reached: overview not shown'); } const x = await axe(page); await ctx.close(); return x; });
  axeR['wide-dialog'] = await safe(async () => { const {ctx, page} = await fresh(); await detailBtn(page, 'A-1001').click(); if (!(await until(() => dialogOpen(page), 3000))) { await ctx.close(); throw new Error('scene not reached: dialog did not open'); } await page.waitForTimeout(300); const x = await axe(page); await ctx.close(); return x; });
  axeR['wide-dark'] = await safe(async () => { const {ctx, page} = await newPage(WIDTHS.wide, {theme: 'dark'}); await page.goto(base, {waitUntil: 'networkidle'}); const x = await axe(page); await ctx.close(); return x; });
  const d = r.dialog ?? {};
  const pass = passOf({
    tabsRoles: r.tabs?.rolesOk === true,
    tabsArrowKeys: r.tabs?.arrowsOk === true,
    overviewValues: r.tabs?.valuesOk === true,
    tabReachesAll: r.focus?.allReached === true,
    focusVisibleOnAll: Array.isArray(r.focus?.focusVisibleMissing) && r.focus.focusVisibleMissing.length === 0 && r.focus.stops > 0,
    filterByKeyboard: r.filter?.ok === true,
    sortByKeyboardAndState: r.sort?.ok === true,
    dialogOpensNamedWithFocus: d.opened === true && d.named === true && d.focusInside === true,
    dialogFocusTrapped: d.trapped === true,
    dialogEscRestoresFocus: d.closedByEsc === true && d.focusBackEsc === true,
    dialogCloseButtonRestoresFocus: d.closedByButton === true && d.focusBackButton === true,
  });
  return {steps: r, axe: axeR, keyboardPass: pass, axeSeriousCritical: seriousCritical(axeR)};
}
