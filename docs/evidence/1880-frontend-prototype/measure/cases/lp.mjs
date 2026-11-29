// LPのケース（gen/prompts/lp.md）の固定の手順。依頼文が固定した見出し・質問・答え・CTAの名前だけに依る。
import {WIDTHS, axe, safe, seriousCritical, visibleText, focusWalk, passOf, until} from '../common.mjs';

const H1 = '会議の記録を、迷わず探せる形に';
const H2 = ['特徴', '料金', 'よくある質問', 'まずは14日間、無料で'];
const H3 = ['すぐ見つかる検索', '自動の要約', '安全な共有', 'フリー', 'チーム', 'ビジネス'];
const PRICES = ['0円', '月額980円', '月額1,980円'];
const FAQ = [
  ['無料の期間はありますか', '14日間、無料で試せます'],
  ['途中でplanを変えられますか', '差額は日割りで計算します'],
  ['記録はどこに保存されますか', '暗号化して保存します'],
  ['解約の手続きは必要ですか', '設定の画面からいつでも解約できます'],
];
const CTA = '無料で試す';
// 質問の開閉の部品：名前が質問の文のbutton（aria-expanded）か、summary。
const trigger = (page, q) => page.getByRole('button', {name: q}).or(page.locator('summary', {hasText: q})).first();
const cta = (page) => page.getByRole('link', {name: CTA}).or(page.getByRole('button', {name: CTA}));
// 質問の答えが見えるか：答えの文を含む要素のうち、DOMで質問の部品に最も近いものを見る（同じ文が頁の他の場所にあっても数えない。固定の後の直し）。
// 質問の答えが見えるか：その質問の項目（質問の部品の祖先のうち、他の質問の文を含まない最も外側の要素）か、aria-controlsの先の中で、
// 答えの文を含む要素を見る。同じ文が頁の他の場所にあっても数えない（固定の後の直し）。script等（RSCのpayload）は除く。
const answerVisible = (t, a, q) => t.evaluate((el, [text, others]) => {
  let item = el;
  for (let x = el.parentElement; x && x !== document.body; x = x.parentElement) { if (others.some((o) => x.textContent.includes(o))) break; item = x; }
  const scopes = [item];
  for (const id of (el.getAttribute('aria-controls') ?? '').split(/\s+/).filter(Boolean)) { const c = document.getElementById(id); if (c) scopes.push(c); }
  const cands = scopes.flatMap((sc) => [sc, ...sc.querySelectorAll('*')]).filter((n) => !n.closest('script,style,template,noscript') && n.textContent.includes(text) && ![...n.children].some((c) => c.textContent.includes(text)));
  // 閉じたdetailsの中（content-visibilityで描画されない）も見えないとする（checkVisibilityと、summary以外の閉じたdetailsの中）。
  const closedDetails = (n) => { const d = n.closest('details'); return Boolean(d && !d.open && !n.closest('summary')); };
  return cands.some((n) => { const r = n.getBoundingClientRect(); const cs = getComputedStyle(n); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && !n.closest('[hidden]') && !closedDetails(n) && (typeof n.checkVisibility !== 'function' || n.checkVisibility({checkOpacity: false, checkVisibilityCSS: true})); });
}, [a, FAQ.map(([x]) => x).filter((x) => x !== q)]).catch(() => false);
const expandedOf = (loc) => loc.evaluate((el) => (el.tagName === 'SUMMARY' ? (el.parentElement?.open ? 'true' : 'false') : el.getAttribute('aria-expanded')));

export async function run({base, newPage}) {
  const r = {};
  r.headings = await safe(async () => {
    const {ctx, page} = await newPage(WIDTHS.wide);
    await page.goto(base, {waitUntil: 'networkidle'});
    const texts = async (level) => (await page.getByRole('heading', {level}).allInnerTexts()).map((t) => t.replace(/\s+/g, ''));
    const h1 = await texts(1); const h2 = await texts(2); const h3 = await texts(3);
    await ctx.close();
    const norm = (s) => s.replace(/\s+/g, '');
    return {h1, h2, h3, ok: h1.length === 1 && h1[0] === norm(H1) && H2.every((t) => h2.includes(norm(t))) && H3.every((t) => h3.some((x) => x.includes(norm(t))))};
  });
  r.focus = await safe(() => focusWalk(newPage, base, {maxStops: 60, targets: {
    ctaFirst: (p) => cta(p).first(), ctaLast: (p) => cta(p).last(), ...Object.fromEntries(FAQ.map(([q], i) => [`faq${i + 1}`, (p) => trigger(p, q)]))}}));
  r.faq = await safe(async () => {
    const {ctx, page} = await newPage(WIDTHS.wide);
    await page.goto(base, {waitUntil: 'networkidle'});
    const items = [];
    for (const [q, a] of FAQ) {
      const t = trigger(page, q);
      const it = {q, found: await t.count() > 0};
      if (it.found) {
        it.hiddenBefore = !(await answerVisible(t, a, q));
        it.expandedBefore = await expandedOf(t);
        await t.focus();
        await page.keyboard.press('Enter');
        it.shownAfterOpen = await until(() => answerVisible(t, a, q));
        await until(async () => (await expandedOf(t)) === 'true', 1500);
        it.expandedAfterOpen = await expandedOf(t);
        await t.focus();
        await page.keyboard.press('Enter');
        it.hiddenAfterClose = await until(async () => !(await answerVisible(t, a, q)));
        await until(async () => (await expandedOf(t)) === 'false', 1500);
        it.expandedAfterClose = await expandedOf(t);
      }
      items.push(it);
    }
    await ctx.close();
    return {items, toggles: items.every((i) => i.found && i.hiddenBefore && i.shownAfterOpen && i.hiddenAfterClose),
      stateExposed: items.every((i) => i.found && i.expandedBefore === 'false' && i.expandedAfterOpen === 'true' && i.expandedAfterClose === 'false')};
  });
  r.ctaJump = await safe(async () => {
    const {ctx, page} = await newPage(WIDTHS.wide);
    await page.goto(base, {waitUntil: 'networkidle'});
    await cta(page).first().focus();
    await page.keyboard.press('Enter');
    const inView = await until(() => page.getByRole('heading', {name: H2[3]}).first().evaluate((el) => { const b = el.getBoundingClientRect(); return b.top < window.innerHeight && b.bottom > 0; }).catch(() => false));
    const hash = new URL(page.url()).hash;
    await ctx.close();
    return {inView, hash, ok: inView};
  });
  r.pricing = await safe(async () => {
    const {ctx, page} = await newPage(WIDTHS.wide);
    await page.goto(base, {waitUntil: 'networkidle'});
    const text = (await page.locator('body').innerText()).replace(/\s+/g, '');
    await ctx.close();
    return {ok: PRICES.every((p) => text.includes(p))};
  });
  const axeR = {};
  for (const [k, w] of Object.entries(WIDTHS)) axeR[`${k}-initial`] = await safe(async () => { const {ctx, page} = await newPage(w); await page.goto(base, {waitUntil: 'networkidle'}); const x = await axe(page); await ctx.close(); return x; });
  axeR['wide-faq-open'] = await safe(async () => {
    const {ctx, page} = await newPage(WIDTHS.wide);
    await page.goto(base, {waitUntil: 'networkidle'});
    for (const [q] of FAQ) { const t = trigger(page, q); if (!(await t.count())) { await ctx.close(); throw new Error('scene not reached: FAQ trigger missing'); } await t.click(); }
    for (const [q, a] of FAQ) if (!(await until(() => answerVisible(trigger(page, q), a, q), 3000))) { await ctx.close(); throw new Error('scene not reached: FAQ answer not shown'); }
    const x = await axe(page); await ctx.close(); return x;
  });
  axeR['wide-dark'] = await safe(async () => { const {ctx, page} = await newPage(WIDTHS.wide, {theme: 'dark'}); await page.goto(base, {waitUntil: 'networkidle'}); const x = await axe(page); await ctx.close(); return x; });
  const pass = passOf({
    headingStructure: r.headings?.ok === true,
    tabReachesAll: r.focus?.allReached === true,
    focusVisibleOnAll: Array.isArray(r.focus?.focusVisibleMissing) && r.focus.focusVisibleMissing.length === 0 && r.focus.stops > 0,
    faqTogglesByKeyboard: r.faq?.toggles === true,
    faqStateExposed: r.faq?.stateExposed === true,
    ctaMovesToStart: r.ctaJump?.ok === true,
    pricingShown: r.pricing?.ok === true,
  });
  return {steps: r, axe: axeR, keyboardPass: pass, axeSeriousCritical: seriousCritical(axeR)};
}
