// 業務画面のケース（gen/prompts/business.md）の固定の手順。依頼文が固定したpath・label・文言・dataだけに依る。
// 手順の順は固定（保存の手順がserverの記憶を変えるため、最後に行う）。
import {WIDTHS, axe, safe, seriousCritical, visibleText, focusWalk, passOf, liveText, hasFocus, describedOf, invalidOf, chooseByKeyboard, shownValue, until, colHeader} from '../common.mjs';

const COMPANIES = ['株式会社あおば', 'みなと商事', '北山製作所', '有限会社つばめ', '東雲システム'];
const STATES = ['取引中', '商談中', '休止'];
// 名前の「を」と「編集」の間の空白（見えない文と見える文の境）を許す（固定の後の直し）。
const editLink = (page, c) => page.getByRole('link', {name: new RegExp(`${c}\\s*を\\s*編集`)}).first();
// labelの文に必須の印（aria-hiddenの「*」等）が付いても同じ項目として探す（固定の後の直し。exactにしない）。
const field = (page, label) => page.getByLabel(label).first();
// 失敗の通知：role=alertかaria-liveの領域の中に文があるか。
const inLive = async (page, text) => (await liveText(page)).includes(text);

export async function run({base, newPage}) {
  const r = {};
  const detail = `${base}/customers/c-001`;
  r.list = await safe(async () => {
    const {ctx, page} = await newPage(WIDTHS.wide);
    await page.goto(base, {waitUntil: 'networkidle'});
    const table = await page.getByRole('table').count();
    const headers = {};
    for (const h of ['会社名', '担当者', '状態']) headers[h] = await colHeader(page, h).count() > 0;
    const companies = {};
    for (const c of COMPANIES) companies[c] = await visibleText(page, c);
    const links = {};
    for (const c of COMPANIES) links[c] = await editLink(page, c).count() > 0;
    await ctx.close();
    return {table: table > 0, headers, companies, links, tableOk: table > 0 && Object.values(headers).every(Boolean) && Object.values(companies).every(Boolean), linksOk: Object.values(links).every(Boolean)};
  });
  r.focusList = await safe(() => focusWalk(newPage, base, {targets: Object.fromEntries(COMPANIES.map((c, i) => [`edit${i + 1}`, (p) => editLink(p, c)]))}));
  r.focusDetail = await safe(() => focusWalk(newPage, detail, {targets: {
    company: (p) => field(p, '会社名'), person: (p) => field(p, '担当者'), state: (p) => field(p, '状態'),
    save: (p) => p.getByRole('button', {name: '保存'}).first(), back: (p) => p.getByRole('link', {name: '一覧へ戻る'}).first()}}));
  r.loading = await safe(async () => {
    const {ctx, page} = await newPage(WIDTHS.wide);
    await page.goto(`${base}/?delay=2000`, {waitUntil: 'commit'});
    let shown = false; let announced = false;
    for (let i = 0; i < 25 && !shown; i++) {
      await page.waitForTimeout(100);
      shown = await visibleText(page, '読み込み中');
      if (shown) announced = (await inLive(page, '読み込み中')) || await page.evaluate(() => Boolean(document.querySelector('[aria-busy=true]')));
    }
    await page.waitForLoadState('networkidle');
    const after = await visibleText(page, COMPANIES[0]);
    await ctx.close();
    return {shown, announced, contentAfter: after, ok: shown && announced && after};
  });
  r.empty = await safe(async () => {
    const {ctx, page} = await newPage(WIDTHS.wide);
    await page.goto(`${base}/?state=empty`, {waitUntil: 'networkidle'});
    const shown = await visibleText(page, '顧客はまだいません');
    const anyCompany = (await Promise.all(COMPANIES.map((c) => visibleText(page, c)))).some(Boolean);
    await ctx.close();
    return {shown, anyCompany, ok: shown && !anyCompany};
  });
  r.error = await safe(async () => {
    const {ctx, page} = await newPage(WIDTHS.wide);
    await page.goto(`${base}/?state=error`, {waitUntil: 'networkidle'});
    const msg = '顧客の一覧を読み込めませんでした';
    const shown = await visibleText(page, msg);
    const announced = await inLive(page, msg);
    const retry = page.getByRole('link', {name: '再読み込み'}).or(page.getByRole('button', {name: '再読み込み'})).first();
    let recovered = false;
    if (await retry.count()) { await retry.focus(); await page.keyboard.press('Enter'); recovered = await until(() => visibleText(page, COMPANIES[0]), 8000); }
    await ctx.close();
    return {shown, announced, recovered, ok: shown && announced && recovered};
  });
  r.stateByKeyboard = await safe(async () => {
    const {ctx, page} = await newPage(WIDTHS.wide);
    await page.goto(`${base}/customers/c-001`, {waitUntil: 'networkidle'});
    const s = field(page, '状態');
    const before = await shownValue(s);
    const how = await chooseByKeyboard(page, s, 1);
    const after = await until(async () => { const v = await shownValue(s); return v !== before ? v : ''; }, 2000) || await shownValue(s);
    await ctx.close();
    return {...how, before, after, ok: after !== before && STATES.some((x) => after.includes(x))};
  });
  r.validation = await safe(async () => {
    const {ctx, page} = await newPage(WIDTHS.wide);
    await page.goto(`${base}/customers/c-002`, {waitUntil: 'networkidle'});
    await field(page, '会社名').fill('');
    await page.getByRole('button', {name: '保存'}).first().focus();
    await page.keyboard.press('Enter');
    await until(() => describedOf(field(page, '会社名')).then((d) => d.includes('会社名を入力してください')), 8000);
    const focusOnCompany = await until(() => hasFocus(field(page, '会社名')), 2000);
    const invalid = await invalidOf(field(page, '会社名'));
    const described = await describedOf(field(page, '会社名'));
    await page.goto(base, {waitUntil: 'networkidle'});
    const unchanged = await visibleText(page, 'みなと商事');
    await ctx.close();
    return {focusOnCompany, invalid, described: described.slice(0, 120), unchanged, ok: focusOnCompany && invalid && described.includes('会社名を入力してください') && unchanged};
  });
  const axeR = {};
  for (const [k, w] of Object.entries(WIDTHS)) axeR[`${k}-list`] = await safe(async () => { const {ctx, page} = await newPage(w); await page.goto(base, {waitUntil: 'networkidle'}); const x = await axe(page); await ctx.close(); return x; });
  axeR['wide-detail'] = await safe(async () => { const {ctx, page} = await newPage(WIDTHS.wide); await page.goto(detail, {waitUntil: 'networkidle'}); const x = await axe(page); await ctx.close(); return x; });
  axeR['wide-detail-errors'] = await safe(async () => {
    const {ctx, page} = await newPage(WIDTHS.wide);
    await page.goto(detail, {waitUntil: 'networkidle'});
    await field(page, '会社名').fill(''); await field(page, '担当者').fill('');
    await page.getByRole('button', {name: '保存'}).first().click();
    if (!(await until(() => visibleText(page, '会社名を入力してください'), 8000))) { await ctx.close(); throw new Error('scene not reached: errors not shown'); }
    const x = await axe(page); await ctx.close(); return x;
  });
  axeR['wide-list-error'] = await safe(async () => { const {ctx, page} = await newPage(WIDTHS.wide); await page.goto(`${base}/?state=error`, {waitUntil: 'networkidle'}); if (!(await visibleText(page, '顧客の一覧を読み込めませんでした'))) { await ctx.close(); throw new Error('scene not reached: error state not shown'); } const x = await axe(page); await ctx.close(); return x; });
  axeR['wide-dark'] = await safe(async () => { const {ctx, page} = await newPage(WIDTHS.wide, {theme: 'dark'}); await page.goto(base, {waitUntil: 'networkidle'}); const x = await axe(page); await ctx.close(); return x; });
  // 最後に保存（serverの記憶を変える）。
  r.save = await safe(async () => {
    const {ctx, page} = await newPage(WIDTHS.wide);
    await page.goto(`${base}/customers/c-003`, {waitUntil: 'networkidle'});
    await field(page, '担当者').fill('山本 次郎');
    await page.getByRole('button', {name: '保存'}).first().focus();
    await page.keyboard.press('Enter');
    let shown = false;
    try { await page.getByText('保存しました').first().waitFor({timeout: 8000}); shown = true; } catch { /* 出ない */ }
    const announced = shown && await until(() => inLive(page, '保存しました'), 2000);
    await page.goto(base, {waitUntil: 'networkidle'});
    const reflected = await visibleText(page, '山本 次郎');
    await ctx.close();
    return {shown, announced, reflected, ok: shown && announced && reflected};
  });
  const pass = passOf({
    listTable: r.list?.tableOk === true,
    editLinksNamed: r.list?.linksOk === true,
    tabReachesAll: r.focusList?.allReached === true && r.focusDetail?.allReached === true,
    focusVisibleOnAll: Array.isArray(r.focusList?.focusVisibleMissing) && r.focusList.focusVisibleMissing.length === 0 && r.focusList.stops > 0 && Array.isArray(r.focusDetail?.focusVisibleMissing) && r.focusDetail.focusVisibleMissing.length === 0 && r.focusDetail.stops > 0,
    loadingAnnounced: r.loading?.ok === true,
    emptyState: r.empty?.ok === true,
    errorAnnouncedAndRecover: r.error?.ok === true,
    stateByKeyboard: r.stateByKeyboard?.ok === true,
    validationFocusAndDescribed: r.validation?.ok === true,
    saveAnnouncedAndReflected: r.save?.ok === true,
  });
  return {steps: r, axe: axeR, keyboardPass: pass, axeSeriousCritical: seriousCritical(axeR)};
}
