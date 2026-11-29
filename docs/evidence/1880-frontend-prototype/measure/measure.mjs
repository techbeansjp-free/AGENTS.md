// #1880の測定（モデルを呼ばない）。container.mjsがcontainerの中で、網を外した後に実行する。
// Usage: node measure.mjs <base-url> <out-json> [runs=5] [mode=form|basic|lp|business|dashboard|seed|dschange]
// basic：bundle・性能・テーマ・日本語の表示だけ。form：加えて、フォームのケースの固定の手順（a11y・keyboard・focus・誤りの通知）。
// フォームの手順は依頼文（gen/prompts/form.md）が固定した見出し・label・選択肢・文言だけに依る（構成に依らない）。
import fs from 'node:fs';
import zlib from 'node:zlib';
import {chromium} from 'playwright';
import AxeBuilder from '@axe-core/playwright';
import {decodePng, regionEqual} from './png.mjs';
import {until} from './common.mjs';

const [base, out, runsArg = '5', mode = 'form', shotsDir] = process.argv.slice(2);
const RUNS = Number(runsArg);
const WIDTHS = {narrow: 390, wide: 1280};
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const LABELS = {name: '氏名', email: 'メールアドレス', category: 'お問い合わせ種別', date: '希望日', agree: '利用規約に同意する'};
const OPTIONS = ['製品について', '見積の依頼', 'その他'];
const result = {schema: 'asc-1880-measure-page/v1', base, mode, widths: WIDTHS, axeTags: TAGS};

const browser = await chromium.launch();
const newPage = async (width, {theme, reducedMotion} = {}) => {
  const ctx = await browser.newContext({viewport: {width, height: 900}, locale: 'ja-JP', reducedMotion: reducedMotion ?? 'no-preference'});
  if (theme) await ctx.addCookies([{name: 'theme', value: theme, url: base}]);
  const page = await ctx.newPage();
  const consoleErrors = [];
  page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text().slice(0, 300)); });
  page.on('pageerror', (e) => consoleErrors.push(`pageerror: ${String(e.message).slice(0, 300)}`));
  return {ctx, page, consoleErrors};
};
const axe = async (page) => {
  const r = await new AxeBuilder({page}).withTags(TAGS).analyze();
  const byImpact = {};
  for (const v of r.violations) byImpact[v.impact ?? 'unknown'] = (byImpact[v.impact ?? 'unknown'] ?? 0) + v.nodes.length;
  return {violations: r.violations.map((v) => ({id: v.id, impact: v.impact, nodes: v.nodes.length})), byImpact, incomplete: r.incomplete.length};
};
const safe = async (fn) => { try { return await fn(); } catch (e) { return {error: String(e.message).split('\n')[0].slice(0, 300)}; } };

// 1. bundle：最初の表示で読む同じoriginのJS・CSS（生のbyteとgzip）。
result.bundle = await safe(async () => {
  const {ctx, page} = await newPage(WIDTHS.wide);
  const items = [];
  page.on('response', async (r) => {
    const u = new URL(r.url());
    if (u.origin !== new URL(base).origin) return;
    const type = r.request().resourceType();
    if (type !== 'script' && type !== 'stylesheet') return;
    try { const b = await r.body(); items.push({type, path: u.pathname, bytes: b.length, gzip: zlib.gzipSync(b).length}); } catch { /* redirect */ }
  });
  await page.goto(base, {waitUntil: 'networkidle'});
  await ctx.close();
  const sum = (t, k) => items.filter((i) => i.type === t).reduce((a, i) => a + i[k], 0);
  return {jsBytes: sum('script', 'bytes'), jsGzip: sum('script', 'gzip'), cssBytes: sum('stylesheet', 'bytes'), cssGzip: sum('stylesheet', 'gzip'), files: items.length};
});

// 2. 性能：CPUを4倍遅くし、LCP・CLSを各runの中央値で。
result.performance = await safe(async () => {
  const lcp = []; const cls = []; const load = [];
  for (let i = 0; i < RUNS; i++) {
    const {ctx, page} = await newPage(WIDTHS.narrow);
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', {rate: 4});
    await page.addInitScript(() => {
      window.__lcp = 0; window.__cls = 0;
      new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__lcp = e.startTime; }).observe({type: 'largest-contentful-paint', buffered: true});
      new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) window.__cls += e.value; }).observe({type: 'layout-shift', buffered: true});
    });
    const t0 = Date.now();
    await page.goto(base, {waitUntil: 'load'});
    load.push(Date.now() - t0);
    await page.waitForTimeout(500);
    const v = await page.evaluate(() => ({lcp: window.__lcp, cls: window.__cls}));
    lcp.push(v.lcp); cls.push(v.cls);
    await ctx.close();
  }
  const med = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
  return {runs: RUNS, cpuThrottle: 4, lcpMs: Math.round(med(lcp)), cls: Number(med(cls).toFixed(4)), loadMs: med(load)};
});

// 3. テーマ・SSR：serverの出力に<html data-theme>があり、hydrationの誤りが無く、背景がテーマで変わる。
result.theme = await safe(async () => {
  const o = {};
  for (const theme of ['light', 'dark']) {
    const html = await (await fetch(base, {headers: {cookie: `theme=${theme}`}})).text();
    const {ctx, page, consoleErrors} = await newPage(WIDTHS.wide, {theme});
    await page.goto(base, {waitUntil: 'networkidle'});
    const bg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    o[theme] = {ssrDataTheme: new RegExp(`<html[^>]*data-theme="${theme}"`).test(html), bodyBackground: bg, consoleErrors: consoleErrors.length,
      hydrationErrors: consoleErrors.filter((e) => /hydrat|did not match|server rendered/i.test(e)).length, firstConsoleError: consoleErrors[0] ?? null};
    await ctx.close();
  }
  o.backgroundDiffers = o.light.bodyBackground !== o.dark.bodyBackground;
  return o;
});

// 4. reduced motion：Motion Tokenの切替え（B・C：--sys-motion-duration-short）と、全要素のtransitionの最大の時間。
result.reducedMotion = await safe(async () => {
  const o = {};
  for (const rm of ['no-preference', 'reduce']) {
    const {ctx, page} = await newPage(WIDTHS.wide, {reducedMotion: rm});
    await page.goto(base, {waitUntil: 'networkidle'});
    o[rm] = await page.evaluate(() => {
      const token = getComputedStyle(document.documentElement).getPropertyValue('--sys-motion-duration-short').trim() || null;
      let max = 0;
      for (const el of document.querySelectorAll('*')) {
        const cs = getComputedStyle(el);
        for (const d of [cs.transitionDuration, cs.animationDuration]) for (const s of d.split(',')) { const v = s.trim(); const n = v.endsWith('ms') ? parseFloat(v) : parseFloat(v) * 1000; if (n > max) max = n; }
      }
      return {token, maxTransitionOrAnimationMs: max};
    });
    await ctx.close();
  }
  return o;
});

// 5. 日本語：lang、2幅での横scroll、長い語を入れた後の横scroll。
result.japanese = await safe(async () => {
  const o = {};
  for (const [k, w] of Object.entries(WIDTHS)) {
    const {ctx, page} = await newPage(w);
    await page.goto(base, {waitUntil: 'networkidle'});
    const lang = await page.evaluate(() => document.documentElement.lang);
    const overflow = await page.evaluate(() => document.scrollingElement.scrollWidth - window.innerWidth);
    let overflowLong = null;
    if (mode === 'form') {
      const f = page.getByLabel(LABELS.name).first();
      if (await f.count()) {
        await f.fill('寿限無寿限無五劫の擦り切れ海砂利水魚の水行末雲来末風来末食う寝る処に住む処やぶら小路の藪柑子パイポパイポパイポのシューリンガン');
        overflowLong = await page.evaluate(() => document.scrollingElement.scrollWidth - window.innerWidth);
      }
    }
    o[k] = {lang, horizontalOverflowPx: overflow, horizontalOverflowAfterLongInputPx: overflowLong};
    await ctx.close();
  }
  return o;
});

// 本番の他のケース（cases/*.mjs）。手順・axeの場面はcaseごとに固定。
const CASES = {lp: 'lp', business: 'business', dashboard: 'dashboard', seed: 'members', dschange: 'members'};
if (CASES[mode]) {
  const {run} = await import(`./cases/${CASES[mode]}.mjs`);
  const c = await run({base, newPage, mode});
  Object.assign(result, {caseSteps: c.steps, axe: c.axe, keyboardPass: c.keyboardPass, axeSeriousCritical: c.axeSeriousCritical});
}

if (mode === 'form') {
  // 6. axe：2幅で初期表示、空で送信した後（誤りの表示）、darkの初期表示。
  result.axe = {};
  for (const [k, w] of Object.entries(WIDTHS)) {
    result.axe[`${k}-initial`] = await safe(async () => { const {ctx, page} = await newPage(w); await page.goto(base, {waitUntil: 'networkidle'}); const r = await axe(page); await ctx.close(); return r; });
    result.axe[`${k}-errors`] = await safe(async () => {
      const {ctx, page} = await newPage(w);
      await page.goto(base, {waitUntil: 'networkidle'});
      await page.getByRole('button', {name: '送信'}).first().click();
      // 誤りの表示に届いたこと（aria-invalidか通知の領域の文）を確かめてから測る。届かなければ場面の誤り（対の比較から除く）。
      const reached = await until(() => page.evaluate(() => Boolean(document.querySelector('[aria-invalid="true"],[data-invalid]')) || [...document.querySelectorAll('[role=alert],[aria-live]:not([aria-live=off]),[role=status]')].some((n) => n.textContent.trim())), 3000);
      if (!reached) { await ctx.close(); throw new Error('scene not reached: errors not shown'); }
      await page.waitForTimeout(300);
      const r = await axe(page); await ctx.close(); return r;
    });
  }
  result.axe['wide-dark'] = await safe(async () => { const {ctx, page} = await newPage(WIDTHS.wide, {theme: 'dark'}); await page.goto(base, {waitUntil: 'networkidle'}); const r = await axe(page); await ctx.close(); return r; });

  // 7. keyboard・focusの固定の手順。
  const k = {};
  // focusの描画：focus中と、focusを外した後で、要素と近くの装飾（親2段とその直下のaria-hidden）のoutline・box-shadow・枠の色が違えば「見える」。
  // page.evaluateの中で使う関数（elを受け取る）。
  const RING_SIG = `(el) => {
    const sig = (n) => { const c = getComputedStyle(n); return c.outlineStyle + ' ' + c.outlineWidth + ' ' + c.outlineColor + ' | ' + c.boxShadow + ' | ' + c.borderColor; };
    const nodes = [el];
    for (let p = el.parentElement, i = 0; p && i < 2; p = p.parentElement, i++) { nodes.push(p); nodes.push(...p.querySelectorAll(':scope > [aria-hidden="true"]')); }
    return nodes.map(sig).join(' || ');
  }`;
  const focusInfo = (page) => page.evaluate((ringSrc) => {
    const el = document.activeElement;
    if (!el || el === document.body) return null;
    const labels = [...(el.labels ?? [])].map((l) => l.textContent.trim());
    const lb = el.getAttribute('aria-labelledby');
    if (lb) for (const id of lb.split(/\s+/)) { const t = document.getElementById(id); if (t) labels.push(t.textContent.trim()); }
    const focusedSig = (0, eval)(ringSrc)(el);
    if (!el.hasAttribute('data-asc-idx')) el.setAttribute('data-asc-idx', String(document.querySelectorAll('[data-asc-idx]').length));
    return {idx: el.getAttribute('data-asc-idx'), tag: el.tagName.toLowerCase(), type: el.getAttribute('type'), role: el.getAttribute('role'), name: el.getAttribute('name'), labels, text: el.textContent.trim().slice(0, 40), ariaLabel: el.getAttribute('aria-label'), focusVisibleMatches: el.matches(':focus-visible'), focusedSig};
  }, RING_SIG);
  const matches = (f, label) => f && (f.labels.some((l) => l.includes(label)) || (f.ariaLabel ?? '').includes(label) || (label === '送信' && f.text.includes('送信')));

  // Tabの各停止点で、押す直前と直後の全頁の画像を撮り、focusを受けた要素の周り8px（見た目を持たない小さな要素は親）の画素を比べる。
  // 直前はまだfocusを受けていない状態なので、blurで出る検証の表示等を描画と数えない。計算後のstyleの比較は参考に残す。
  // control：outline・box-shadowを全部消した頁で同じ手順を行い、「見えない」と出ることを確かめる（偽陽性の対照）。
  const tabWalk = async (extraCss) => {
    const {ctx, page} = await newPage(WIDTHS.wide);
    await page.goto(base, {waitUntil: 'networkidle'});
    await page.addStyleTag({content: `*, *::before, *::after { transition: none !important; animation: none !important; caret-color: transparent !important; } ${extraCss}`});
    const seen = [];
    let before = decodePng(await page.screenshot({fullPage: true}));
    for (let i = 0; i < 40; i++) {
      await page.keyboard.press('Tab');
      await page.waitForTimeout(50);
      const after = decodePng(await page.screenshot({fullPage: true}));
      const f = await focusInfo(page);
      if (f) {
        f.clip = await page.evaluate(() => {
          let el = document.activeElement;
          let r = el.getBoundingClientRect();
          if ((r.width < 4 || r.height < 4) && el.parentElement) { el = el.parentElement; r = el.getBoundingClientRect(); }
          return {x: Math.max(0, r.left + window.scrollX - 8), y: Math.max(0, r.top + window.scrollY - 8), width: Math.max(1, r.width + 16), height: Math.max(1, r.height + 16)};
        });
        f.ring = !regionEqual(before, after, f.clip);
        seen.push(f);
      }
      before = after;
    }
    await page.mouse.click(2, 2);
    await page.evaluate(() => document.activeElement?.blur());
    await page.waitForTimeout(300);
    const unfocused = await page.evaluate((ringSrc) => Object.fromEntries([...document.querySelectorAll('[data-asc-idx]')].map((el) => [el.getAttribute('data-asc-idx'), (0, eval)(ringSrc)(el)])), RING_SIG);
    for (const f of seen) f.ringBySignature = unfocused[f.idx] !== undefined && unfocused[f.idx] !== f.focusedSig;
    await ctx.close();
    return seen;
  };
  const nameOf = (f) => f.labels[0] || f.text || f.tag;
  k.tabOrder = await safe(async () => {
    const seen = await tabWalk('');
    const targets = [LABELS.name, LABELS.email, LABELS.category, LABELS.date, LABELS.agree, '送信'];
    const reached = Object.fromEntries(targets.map((t) => [t, seen.some((f) => matches(f, t))]));
    const control = await tabWalk('*, *::before, *::after { outline: none !important; box-shadow: none !important; }');
    return {reached, allReached: Object.values(reached).every(Boolean),
      focusVisibleMissing: [...new Set(seen.filter((f) => !f.ring).map(nameOf))],
      focusStyleUnchanged: [...new Set(seen.filter((f) => !f.ringBySignature).map(nameOf))],
      focusVisibleSelectorNotMatched: [...new Set(seen.filter((f) => !f.focusVisibleMatches).map(nameOf))], stops: seen.length,
      control: {stops: control.length, visible: control.filter((f) => f.ring).length, visibleNames: [...new Set(control.filter((f) => f.ring).map(nameOf))]}};
  });

  const fillValid = async (page, email) => {
    await page.getByLabel(LABELS.name).first().fill('山田 太郎');
    await page.getByLabel(LABELS.email).first().fill(email);
    await chooseCategory(page);
    const agree = page.getByLabel(LABELS.agree).first();
    await agree.focus();
    await page.keyboard.press('Space');
  };
  // 種別：keyboardだけで選ぶ（nativeのselectは矢印、それ以外はEnterで開いて矢印とEnter）。
  const chooseCategory = async (page) => {
    const c = page.getByLabel(LABELS.category).first();
    await c.focus();
    const tag = await c.evaluate((el) => el.tagName.toLowerCase());
    if (tag === 'select') { await page.keyboard.press('ArrowDown'); return {native: true}; }
    await page.keyboard.press('Enter');
    await page.waitForTimeout(300);
    const listbox = await page.getByRole('listbox').count();
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(300);
    return {native: false, listboxOpened: listbox > 0};
  };

  k.selectByKeyboard = await safe(async () => {
    const {ctx, page} = await newPage(WIDTHS.wide);
    await page.goto(base, {waitUntil: 'networkidle'});
    // 操作の前後で、種別の部品の表示（nativeのselectは選んだ選択肢の文）を比べる。
    const shownOf = () => page.getByLabel(LABELS.category).first().evaluate((el) => (el.tagName === 'SELECT' ? (el.value ? el.selectedOptions[0]?.textContent ?? '' : '') : el.innerText).trim());
    const before = await shownOf();
    const how = await chooseCategory(page);
    const after = await shownOf();
    const focusBack = await focusInfo(page);
    await ctx.close();
    const selected = after !== before && OPTIONS.some((o) => after.includes(o));
    return {...how, before, after, selected, focusReturnedToTrigger: matches(focusBack, LABELS.category)};
  });

  // 空で送信（keyboardで送信の釦を押す）：最初の誤りの項目へfocus、aria-invalid、aria-describedbyの誤りの文、通知。
  k.submitEmpty = await safe(async () => {
    const {ctx, page} = await newPage(WIDTHS.wide);
    await page.goto(base, {waitUntil: 'networkidle'});
    const describedOf = (key) => page.getByLabel(LABELS[key]).first().evaluate((e) => (e.getAttribute('aria-describedby') ?? '').split(/\s+/).filter(Boolean).map((id) => document.getElementById(id)?.textContent?.trim() ?? '').join(' ')).catch(() => '');
    const liveOf = () => page.evaluate(() => [...document.querySelectorAll('[role=alert],[aria-live]:not([aria-live=off]),[role=status]')].map((n) => n.textContent.trim()).filter(Boolean).join(' | ').slice(0, 200));
    const describedBefore = {};
    for (const key of ['name', 'email', 'category', 'agree']) describedBefore[key] = await describedOf(key);
    const liveBefore = await liveOf();
    await page.getByRole('button', {name: '送信'}).first().focus();
    await page.keyboard.press('Enter');
    await page.waitForTimeout(800);
    const f = await focusInfo(page);
    const fields = {};
    for (const key of ['name', 'email', 'category', 'agree']) {
      const el = page.getByLabel(LABELS[key]).first();
      fields[key] = await el.evaluate((e) => {
        const invalid = e.getAttribute('aria-invalid') === 'true' || e.matches(':invalid') || Boolean(e.closest('[data-invalid]'));
        const ids = (e.getAttribute('aria-describedby') ?? '').split(/\s+/).filter(Boolean);
        const described = ids.map((id) => document.getElementById(id)?.textContent?.trim() ?? '').join(' ');
        // aria-invalidはbuttonのroleでは使えない（ARIA 1.2）。triggerがbutton（aria-haspopup）の選択の部品は、誤りの文の結び付けだけで数える。
        const role = e.getAttribute('role') ?? (e.tagName === 'BUTTON' ? 'button' : null);
        return {ariaInvalid: e.getAttribute('aria-invalid') === 'true', role, ariaInvalidNotSupported: role === 'button', invalid, describedBy: described.slice(0, 120)};
      }).catch((e) => ({error: String(e.message).split('\n')[0]}));
    }
    const live = await liveOf();
    await ctx.close();
    const required = ['name', 'email', 'category', 'agree'];
    // 送信の後に新しく結び付いた文（補足の文「返信に使います」等、前からある文は数えない）。
    const added = (key) => (fields[key].describedBy ?? '').replace(describedBefore[key], '').trim();
    return {focusOnFirstInvalid: matches(f, LABELS.name), focused: f?.labels?.[0] ?? f?.text ?? null,
      ariaInvalidCount: required.filter((x) => fields[x].ariaInvalid).length,
      invalidExposedCount: required.filter((x) => fields[x].ariaInvalid || fields[x].ariaInvalidNotSupported).length, describedErrorCount: required.filter((x) => /[ぁ-んァ-ン一-龥]/.test(added(x))).length,
      liveRegionText: live || null, liveRegionNew: live !== liveBefore && Boolean(live), liveRegionHasCount: live !== liveBefore && /[0-9０-９]/.test(live), fields};
  });

  // 入力時の検証：メールアドレスに誤った形式を入れてfocusを外すと誤りを示す。
  k.validateOnBlur = await safe(async () => {
    const {ctx, page} = await newPage(WIDTHS.wide);
    await page.goto(base, {waitUntil: 'networkidle'});
    const e = page.getByLabel(LABELS.email).first();
    const describedOf = () => e.evaluate((el) => (el.getAttribute('aria-describedby') ?? '').split(/\s+/).filter(Boolean).map((id) => document.getElementById(id)?.textContent ?? '').join(' ').trim());
    const before = await describedOf();
    await e.fill('taro@');
    await page.keyboard.press('Tab');
    await page.waitForTimeout(400);
    const ariaInvalid = await e.evaluate((el) => el.getAttribute('aria-invalid') === 'true');
    const described = (await describedOf()).slice(0, 120);
    await ctx.close();
    const added = described.replace(before, '').trim();
    return {ariaInvalid, described, added, shown: ariaInvalid && /[ぁ-んァ-ン一-龥]/.test(added)};
  });

  // server error：taken@example.comで送信すると、登録済みの誤りを示し、通知し、focusをメールアドレスの項目へ移す（依頼文の「最初の誤りの項目へfocus」）。
  k.serverError = await safe(async () => {
    const {ctx, page} = await newPage(WIDTHS.wide);
    await page.goto(base, {waitUntil: 'networkidle'});
    await fillValid(page, 'taken@example.com');
    await page.getByRole('button', {name: '送信'}).first().focus();
    await page.keyboard.press('Enter');
    await page.getByText('登録済み').first().waitFor({timeout: 8000});
    await page.waitForTimeout(500);
    const f = await focusInfo(page);
    const email = await page.getByLabel(LABELS.email).first().evaluate((el) => ({ariaInvalid: el.getAttribute('aria-invalid') === 'true', described: (el.getAttribute('aria-describedby') ?? '').split(/\s+/).map((id) => document.getElementById(id)?.textContent ?? '').join(' ')}));
    const live = await page.evaluate(() => [...document.querySelectorAll('[role=alert],[aria-live]:not([aria-live=off]),[role=status]')].map((n) => n.textContent.trim()).filter(Boolean).join(' | ').slice(0, 200));
    await ctx.close();
    return {shown: true, inLiveRegion: live.includes('登録済み'), emailInvalid: email.ariaInvalid, emailDescribed: email.described.includes('登録済み'), focusOnEmail: matches(f, LABELS.email), focused: f?.labels?.[0] ?? f?.text ?? null};
  });

  // 成功：通知の領域に送信完了の文。
  k.success = await safe(async () => {
    const {ctx, page} = await newPage(WIDTHS.wide);
    await page.goto(base, {waitUntil: 'networkidle'});
    await fillValid(page, 'ok@example.com');
    await page.getByRole('button', {name: '送信'}).first().click();
    await page.getByText('送信しました').first().waitFor({timeout: 8000});
    const live = await page.evaluate(() => [...document.querySelectorAll('[role=alert],[aria-live]:not([aria-live=off]),[role=status]')].map((n) => n.textContent.trim()).filter(Boolean).join(' | ').slice(0, 200));
    await ctx.close();
    return {shown: true, inLiveRegion: live.includes('送信しました')};
  });
  result.keyboard = k;
  // 手順ごとの合否（EVAL_PLAN.mdの「keyboard・focus」）。
  const pass = {
    tabReachesAll: k.tabOrder?.allReached === true,
    focusVisibleOnAll: Array.isArray(k.tabOrder?.focusVisibleMissing) && k.tabOrder.focusVisibleMissing.length === 0 && k.tabOrder.stops > 0,
    selectByArrowKeys: k.selectByKeyboard?.selected === true,
    submitFocusesFirstInvalid: k.submitEmpty?.focusOnFirstInvalid === true,
    ariaInvalidAndDescribed: k.submitEmpty?.invalidExposedCount === 4 && k.submitEmpty?.describedErrorCount === 4,
    errorAnnounced: k.submitEmpty?.liveRegionHasCount === true,
    validateOnBlur: k.validateOnBlur?.shown === true,
    serverErrorShownAndAnnounced: k.serverError?.shown === true && (k.serverError.inLiveRegion || k.serverError.emailDescribed),
    serverErrorFocus: k.serverError?.focusOnEmail === true,
    successAnnounced: k.success?.inLiveRegion === true,
  };
  result.keyboardPass = {...pass, passed: Object.values(pass).filter(Boolean).length, total: Object.keys(pass).length};
  const seriousCritical = Object.values(result.axe).reduce((a, r) => a + (r.byImpact?.serious ?? 0) + (r.byImpact?.critical ?? 0), 0);
  result.axeSeriousCritical = seriousCritical;
}

// 盲検の対比較の画面（構成名・依存名は画面に出ない）。shotsDirがあるときだけ撮る。transition・animationを止め、全頁を撮る。
if (shotsDir) {
  fs.mkdirSync(shotsDir, {recursive: true});
  const SHOTS = {
    form: [['wide', '/', 1280, 'light'], ['narrow', '/', 390, 'light'], ['wide-dark', '/', 1280, 'dark']],
    lp: [['wide', '/', 1280, 'light'], ['narrow', '/', 390, 'light'], ['wide-dark', '/', 1280, 'dark']],
    business: [['wide', '/', 1280, 'light'], ['narrow', '/', 390, 'light'], ['wide-detail', '/customers/c-001', 1280, 'light'], ['wide-dark', '/', 1280, 'dark']],
    dashboard: [['wide', '/', 1280, 'light'], ['narrow', '/', 390, 'light'], ['wide-dialog', '/', 1280, 'light', 'dialog'], ['wide-dark', '/', 1280, 'dark']],
    seed: [['wide', '/', 1280, 'light'], ['narrow', '/', 390, 'light'], ['wide-dark', '/', 1280, 'dark']],
    dschange: [['wide', '/', 1280, 'light'], ['narrow', '/', 390, 'light'], ['wide-dark', '/', 1280, 'dark']],
  }[mode] ?? [];
  result.shots = [];
  for (const [name, p, w, theme, action] of SHOTS) {
    const r = await safe(async () => {
      const {ctx, page} = await newPage(w, {theme});
      await page.goto(base + p, {waitUntil: 'networkidle'});
      await page.addStyleTag({content: '*, *::before, *::after { transition: none !important; animation: none !important; caret-color: transparent !important; }'});
      if (action === 'dialog') { await page.getByRole('button', {name: /A-1001\s*の詳細/}).first().click(); await page.waitForTimeout(500); }
      await page.waitForTimeout(300);
      await page.screenshot({path: `${shotsDir}/${name}.png`, fullPage: true});
      await ctx.close();
      return {name, ok: true};
    });
    result.shots.push(r.error ? {name, error: r.error} : r);
  }
}

await browser.close();
fs.writeFileSync(out, JSON.stringify(result, null, 1));
console.log(JSON.stringify({bundle: result.bundle, keyboardPass: result.keyboardPass, axeSeriousCritical: result.axeSeriousCritical}));
