// Japanese typography measurement of rendered pages (#1903). Runs in the #1807 tool container (asc-1807-tools:1,
// --network none), opening each page with #1835 harness/browser.mjs (mounted read-only at /opt/l; its clock module at
// /opt/fv). For each page and each of the case's two widths it records, per "container" (the nearest ancestor of a text
// node whose computed display is not inline/contents), the computed style of the dominant text element and the rendered
// lines (one Range rect per character). Fonts actually used come from CDP CSS.getPlatformFontsForNode. Aggregation and
// the pass/fail rules of plan.md are applied on the host (run.mjs); this file only measures.
// Usage (in container): node measure.mjs <cases.json> <targets.json> <families.txt> > raw.json
//   targets: [{key: "<case>/<trial>", case, file}]
import fs from 'node:fs';
import {chromium} from 'playwright-core';
import {openPage} from '/opt/l/browser.mjs';

const [casesPath, targetsPath, familiesPath] = process.argv.slice(2);
const cases = JSON.parse(fs.readFileSync(casesPath, 'utf8')).cases;
const targets = JSON.parse(fs.readFileSync(targetsPath, 'utf8'));
const families = fs.readFileSync(familiesPath, 'utf8').split('\n').flatMap((l) => l.split(',')).map((s) => s.trim().toLowerCase()).filter(Boolean);

// In-page measurement. Returns plain data only.
function measurePage() {
  const JA = /[぀-ゟ゠-ヿㇰ-ㇿ㐀-䶿一-鿿豈-﫿々]/u;
  const KANA_KANJI = /[ぁ-ゖゝゞァ-ヺヽヾㇰ-ㇿ㐀-䶿一-鿿豈-﫿々]/u;
  const LAT = /[A-Za-z0-9]/;
  const KANJI = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/u;
  const KATA = /[ァ-ヺーㇰ-ㇿｦ-ﾟ]/u;
  const START_NG = new Set([...'）〕］｝〉》」』】〙〗〟｠’”»)]}', ...'‐゠–〜', ...'！？‼⁇⁈⁉!?', ...'：；:;', ...'。．.', ...'、，,']);
  const END_NG = new Set([...'（〔［｛〈《「『【〘〖〝｟‘“«([{']);
  const TRAIL_PUNCT = new Set([...'）〕］｝〉》」』】〙〗〟｠’”»)]}。．.、，,']);
  const PRESERVE_NL = new Set(['pre', 'pre-wrap', 'pre-line', 'break-spaces']);
  const csCache = new Map();
  const cs = (e) => { let s = csCache.get(e); if (!s) { s = getComputedStyle(e); csCache.set(e, s); } return s; };
  const isInlineDisplay = (d) => d === 'inline' || d === 'contents';
  const containerOf = (el) => { for (let e = el; e; e = e.parentElement) if (!isInlineDisplay(cs(e).display)) return e; return document.body; };
  const REPLACED = new Set(['IMG', 'svg', 'SVG', 'VIDEO', 'CANVAS', 'IFRAME', 'OBJECT', 'EMBED', 'INPUT', 'SELECT', 'TEXTAREA', 'METER', 'PROGRESS', 'math', 'MATH']);
  // visually hidden text (clip/clip-path or a box of 1px or less with overflow clipped) is not seen (plan.md 4)
  const hiddenCache = new Map();
  const clippedAway = (el) => {
    if (hiddenCache.has(el)) return hiddenCache.get(el);
    let v = false;
    const s = cs(el); const b = el.getBoundingClientRect();
    if (/rect\(\s*0(px)?[\s,]+0(px)?[\s,]+0(px)?[\s,]+0(px)?\s*\)/.test(s.clip) || /inset\(\s*50%/.test(s.clipPath)) v = true;
    else if (s.overflow !== 'visible' && (b.width <= 1 || b.height <= 1)) v = true;
    else if (el.parentElement && el.parentElement !== document.body) v = clippedAway(el.parentElement);
    hiddenCache.set(el, v); return v;
  };
  const groups = new Map();
  const group = (c) => { let g = groups.get(c); if (!g) { g = []; groups.set(c, g); } return g; };
  const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  for (let n = w.nextNode(); n; n = w.nextNode()) {
    if (n.nodeType === 1) {
      if (['SCRIPT', 'STYLE', 'TEMPLATE', 'NOSCRIPT'].includes(n.tagName)) continue;
      const parent = n.parentElement; if (!parent) continue;
      const d = cs(n).display;
      if (d === 'none') continue; // not rendered: neither a break nor an atomic box (plan.md 4)
      if (n.tagName === 'BR') group(containerOf(parent)).push({forced: true});
      else if (!isInlineDisplay(d)) group(containerOf(parent)).push(d.startsWith('inline') ? {atomic: true} : {forced: true});
      else if (REPLACED.has(n.tagName)) group(containerOf(parent)).push({atomic: true}); // inline replaced element (img, svg, ...)
      continue;
    }
    const pe = n.parentElement;
    if (!pe || pe.closest('script,style,template,noscript')) continue;
    if (!n.textContent.length) continue;
    if (!pe.checkVisibility({visibilityProperty: true, opacityProperty: true}) || clippedAway(pe)) continue;
    const c = containerOf(pe);
    // a text node directly in a flex/grid container is an anonymous item of its own (plan.md 4)
    if (c === pe && /flex|grid/.test(cs(c).display)) group(c).push({forced: true});
    group(c).push({node: n, pe});
  }
  const range = document.createRange();
  const peIndex = new Map();
  const peId = (pe) => { if (!peIndex.has(pe)) peIndex.set(pe, peIndex.size); return peIndex.get(pe); };
  const out = [];
  for (const [c, items] of groups) {
    const ccs = cs(c);
    const vertical = /^(vertical|sideways)/.test(ccs.writingMode);
    // character sequence with markers
    const seq = [];
    for (const it of items) {
      if (it.forced || it.atomic) { seq.push(it); continue; }
      const t = it.node.textContent; const ws = cs(it.pe).whiteSpace;
      let i = 0;
      for (const ch of t) {
        const len = ch.length;
        if (/\s/.test(ch)) {
          if (ch === '\n' && PRESERVE_NL.has(ws)) seq.push({forced: true}); else seq.push({space: true});
          i += len; continue;
        }
        range.setStart(it.node, i); range.setEnd(it.node, i + len); i += len;
        const r = [...range.getClientRects()].find((x) => x.width > 0 || x.height > 0);
        if (!r) continue;
        const fs = parseFloat(cs(it.pe).fontSize);
        // inline axis start/end, block axis start/end
        const [i0, i1] = vertical ? [r.top, r.bottom] : [r.left, r.right];
        // block-direction position of the character (plan.md 4): horizontal: box bottom (close to the baseline, so mixed
        // sizes on one line differ by only ~0.29 x the size difference); vertical: box centre (central baseline), mirrored for rl
        const bp = !vertical ? r.bottom : /lr$/.test(ccs.writingMode) ? (r.left + r.right) / 2 : -(r.left + r.right) / 2;
        seq.push({ch, i0, i1, bp, fs, pe: it.pe});
      }
    }
    const chars = seq.filter((s) => s.ch);
    if (!chars.length) continue;
    const jaCount = chars.filter((s) => JA.test(s.ch)).length;
    if (!jaCount) continue;
    // lines
    const lines = []; let cur = null; let pendingForced = false; let pendingAtomic = false; let pendingSpace = 0;
    for (const s of seq) {
      if (s.forced) { pendingForced = true; continue; }
      if (s.atomic) { pendingAtomic = true; continue; }
      if (s.space) { pendingSpace++; continue; }
      // new line: the position moved in the block direction by more than half of the larger character size (plan.md 4).
      // Character boxes are the font's ascent+descent, not the line height, so boxes of adjacent lines can overlap.
      if (!cur || s.bp - cur.bp > 0.5 * Math.max(cur.maxFs, s.fs)) {
        cur = {chars: [], bp: s.bp, maxFs: s.fs, forcedBefore: pendingForced || !lines.length, atomicBefore: pendingAtomic, spaceBefore: pendingSpace};
        lines.push(cur);
      } else { cur.bp = Math.max(cur.bp, s.bp); cur.maxFs = Math.max(cur.maxFs, s.fs); }
      cur.chars.push({...s, spaceBefore: pendingSpace, atomicBefore: cur.chars.length ? pendingAtomic : false});
      pendingForced = false; pendingAtomic = false; pendingSpace = 0;
    }
    // dominant text element (most characters)
    const tally = new Map();
    for (const s of chars) tally.set(s.pe, (tally.get(s.pe) ?? 0) + 1);
    const dom = [...tally.entries()].sort((a, b) => b[1] - a[1])[0][0];
    const dcs = cs(dom);
    const fs = parseFloat(dcs.fontSize);
    const heading = !!c.closest('h1,h2,h3,h4,h5,h6,[role=heading]');
    const control = !!c.closest('button,nav,label,select,option,input,textarea');
    const lineText = (l) => l.chars.map((s, j) => (j && s.spaceBefore ? ' ' : '') + s.ch).join('');
    const ctx = (li, before) => {
      const a = lines[li - 1].chars.map((s) => s.ch).join('').slice(-10); const b = lines[li].chars.map((s) => s.ch).join('').slice(0, 10);
      return `${a}⏎${b}`;
    };
    const pad = vertical ? parseFloat(ccs.paddingTop) + parseFloat(ccs.paddingBottom) : parseFloat(ccs.paddingLeft) + parseFloat(ccs.paddingRight);
    const contentPx = (vertical ? c.clientHeight : c.clientWidth) - pad;
    const violations = []; const breaks = []; let softBreaks = 0; let skippedBreaks = 0;
    for (let li = 1; li < lines.length; li++) {
      if (lines[li].forcedBefore) continue;
      if (lines[li].atomicBefore) { skippedBreaks++; continue; }
      softBreaks++; breaks.push(ctx(li)); // every automatic break position (plan.md 5 K1)
      const pl = lines[li - 1].chars; const prev = pl[pl.length - 1].ch; const prev2 = pl.length > 1 ? pl[pl.length - 2].ch : '';
      const nl = lines[li].chars; const next = nl[0].ch; const next2 = nl.length > 1 ? nl[1].ch : '';
      if (START_NG.has(next)) violations.push({type: 'start', ch: next, ctx: ctx(li)});
      if (END_NG.has(prev)) violations.push({type: 'end', ch: prev, ctx: ctx(li)});
      let split = null;
      if (!lines[li].spaceBefore) {
        if (LAT.test(prev) && LAT.test(next)) split = 'western';
        else if ((/[,.:]/.test(prev) && /[0-9]/.test(prev2) && /[0-9]/.test(next)) || (/[0-9]/.test(prev) && /[,.:]/.test(next) && /[0-9]/.test(next2))) split = 'numeral';
      }
      if (split) {
        // the token (run of [A-Za-z0-9] and ._-/:@, plus a comma between digits as in 12,345,678; no space, across soft
        // breaks) and its rendered length. Spaces, forced breaks and atomic boxes still end the token.
        const flat = []; for (let k = 0; k < lines.length; k++) lines[k].chars.forEach((s, j) => flat.push({s, k, j}));
        const at = flat.findIndex((f) => f.k === li && f.j === 0);
        const TOK = /[A-Za-z0-9._\-\/:@]/; const DIGIT = /[0-9]/;
        // a comma joins only when it sits between digits with no space on either side (12,345 yes; 1,234, 567 ends at 234)
        const tok = (x) => TOK.test(flat[x].s.ch) || (flat[x].s.ch === ',' && x > 0 && x + 1 < flat.length && DIGIT.test(flat[x - 1].s.ch) && DIGIT.test(flat[x + 1].s.ch) && !flat[x].s.spaceBefore && !flat[x + 1].s.spaceBefore);
        const joined = (x) => x > 0 && !flat[x].s.spaceBefore && !(flat[x].j === 0 ? lines[flat[x].k].forcedBefore || lines[flat[x].k].atomicBefore : flat[x].s.atomicBefore);
        let a0 = at - 1; while (a0 > 0 && tok(a0 - 1) && joined(a0)) a0--;
        let a1 = at; while (a1 + 1 < flat.length && tok(a1 + 1) && joined(a1 + 1)) a1++;
        const tokenPx = flat.slice(a0, a1 + 1).reduce((acc, f) => acc + (f.s.i1 - f.s.i0), 0);
        violations.push({type: split, ch: prev + next, ctx: ctx(li), token: flat.slice(a0, a1 + 1).map((f) => f.s.ch).join('').slice(0, 60), tokenEm: Number((tokenPx / fs).toFixed(2)), overLong: tokenPx > contentPx});
      }
    }
    // geometry
    const lineEm = (l) => (Math.max(...l.chars.map((s) => s.i1)) - Math.min(...l.chars.map((s) => s.i0))) / fs;
    let maxLine = 0; let maxLineChars = 0;
    for (const l of lines) { const e = lineEm(l); if (e > maxLine) { maxLine = e; maxLineChars = l.chars.length; } }
    const starts = lines.map((l) => l.bp);
    const pitches = []; for (let k = 1; k < lines.length; k++) pitches.push(Math.abs(starts[k] - starts[k - 1]));
    pitches.sort((a, b) => a - b);
    const pitch = pitches.length ? pitches[Math.floor((pitches.length - 1) / 2)] : null;
    const contentEm = contentPx / fs;
    // kanji-to-kanji advance on the same line within the same element (plan.md 5, S and T rendered)
    const adv = [];
    for (const l of lines) for (let k = 1; k < l.chars.length; k++) {
      const a = l.chars[k - 1]; const b = l.chars[k];
      if (a.pe === b.pe && !b.spaceBefore && !b.atomicBefore && KANJI.test(a.ch) && KANJI.test(b.ch)) adv.push(b.i0 - a.i0);
    }
    adv.sort((x, y) => x - y);
    const kanjiAdvancePx = adv.length ? Number(adv[Math.floor((adv.length - 1) / 2)].toFixed(3)) : null;
    // Japanese / Western boundaries on the same line
    const wa = [];
    for (const l of lines) {
      for (let k = 1; k < l.chars.length; k++) {
        const a = l.chars[k - 1]; const b = l.chars[k];
        if (b.spaceBefore > 1 || b.atomicBefore) continue;
        if (!((KANA_KANJI.test(a.ch) && LAT.test(b.ch)) || (LAT.test(a.ch) && KANA_KANJI.test(b.ch)))) continue;
        const lat = LAT.test(a.ch) ? a.ch : b.ch;
        // unrounded: run.mjs compares it with 0.125 em and 0.5 em and rounds only what it shows
        wa.push({g: (b.i0 - a.i1) / ((a.fs + b.fs) / 2), kind: /[0-9]/.test(lat) ? 'digit' : 'letter'});
      }
    }
    const rec = {
      tag: c.tagName.toLowerCase(), cls: (c.getAttribute('class') ?? '').slice(0, 40), role: heading ? 'heading' : control ? 'control' : 'other',
      n: chars.length, ja: jaCount, vertical, fs, lineHeight: dcs.lineHeight, lsPx: dcs.letterSpacing === 'normal' ? 0 : parseFloat(dcs.letterSpacing),
      family: dcs.fontFamily, langJa: c.matches(':lang(ja)'),
      styles: {lineBreak: dcs.lineBreak, wordBreak: dcs.wordBreak, overflowWrap: dcs.overflowWrap, whiteSpace: dcs.whiteSpace, textWrap: dcs.textWrap ?? null, textAutospace: dcs.textAutospace ?? null},
      lines: lines.length, softBreaks, skippedBreaks, pitchPx: pitch, maxLineEm: maxLine /* unrounded: C is judged on it (run.mjs rounds the shown values) */, maxLineChars, contentEm: Number(contentEm.toFixed(2)),
      kanjiAdvancePx, kanjiPairs: adv.length, hasLatinRun: /[A-Za-z0-9]{2}/.test(seq.map((s) => (s.ch ?? ' ')).join('')),
      violations, breaks, wa, peIds: [...new Set(chars.map((s) => peId(s.pe)))],
    };
    if (heading) {
      rec.lineTexts = lines.map(lineText);
      const last = lines[lines.length - 1].chars.map((s) => s.ch);
      while (last.length && TRAIL_PUNCT.has(last[last.length - 1])) last.pop(); // only trailing punctuation (plan.md 6 H1)
      rec.lastLineChars = last.length;
      const ll = lines[lines.length - 1];
      rec.lastLineSoft = lines.length >= 2 && !ll.forcedBefore && !ll.atomicBefore; // the last line was started by an automatic break
      let kata = 0;
      for (let li = 1; li < lines.length; li++) {
        if (lines[li].forcedBefore || lines[li].atomicBefore) continue;
        const pl = lines[li - 1].chars;
        if (KATA.test(pl[pl.length - 1].ch) && KATA.test(lines[li].chars[0].ch)) kata++;
      }
      rec.katakanaSplits = kata;
    }
    // body candidate flag (plan.md 4): not heading, not in a control, >= 20 visible non-space characters
    rec.body = !heading && !control && chars.length >= 20;
    out.push(rec);
  }
  // after all geometry is taken: mark the text elements (their fonts are read before any probe is added; see addProbes).
  // peLangJa: whether each text element itself matches :lang(ja), so that an inline quote marked as another language
  // (e.g. <span lang="zh-CN"> inside a Japanese paragraph) is left out of F (plan.md 6 F)
  const peLangJa = {};
  for (const [pe, id] of peIndex) { pe.setAttribute('data-asc1903-f', String(id)); peLangJa[id] = pe.matches(':lang(ja)'); }
  const fontFaces = [...document.fonts].map((f) => ({family: f.family, status: f.status}));
  return {fontFaces, htmlLang: document.documentElement.getAttribute('lang'), rootLangJa: document.documentElement.matches(':lang(ja)'), containers: out, peCount: peIndex.size, peLangJa};
}

// Adds to each marked text element an absolutely positioned probe holding only its kana/kanji, so that the fonts that drew
// Japanese glyphs are read apart from symbols and Latin (plan.md 5 F). The probe's font properties are pinned (inline
// !important) to the element's computed values, so that page rules that match the probe but not the element's own text
// (e.g. `p > *`, `*`) cannot change the font the probe is drawn with; display/visibility are pinned so that such rules
// cannot hide it. Rules that still reach the probe (e.g. `p > *::before{content:…}`) are caught on the host by comparing
// the glyphs CDP reports for the probe with the number of characters put in it (returned here).
function addProbes() {
  const KANA_KANJI = /[ぁ-ゖゝゞァ-ヺヽヾㇰ-ㇿ㐀-䶿一-鿿豈-﫿々]/u;
  const FIXED = [['display', 'inline'], ['visibility', 'visible'], ['content-visibility', 'visible']];
  const PIN = ['font-family', 'font-weight', 'font-style', 'font-stretch', 'font-size', 'font-variant-east-asian', 'font-feature-settings', 'font-variation-settings', 'font-kerning', 'font-optical-sizing', 'font-synthesis'];
  // read every element's text and computed values first, then add the probes, so that an added probe cannot change the
  // values read for a later element (e.g. through :last-child or :has())
  const plan = [];
  for (const pe of document.querySelectorAll('[data-asc1903-f]')) {
    const ja = [...new Set([...pe.childNodes].filter((x) => x.nodeType === 3).flatMap((x) => [...x.textContent]).filter((ch) => KANA_KANJI.test(ch)))];
    if (!ja.length) continue;
    const s = getComputedStyle(pe);
    plan.push({pe, ja, pinned: PIN.map((k) => [k, s.getPropertyValue(k)]).filter(([, v]) => v)});
  }
  const chars = {};
  const SVG_NS = 'http://www.w3.org/2000/svg';
  for (const {pe, ja, pinned} of plan) {
    const id = pe.getAttribute('data-asc1903-f');
    // inside SVG text an HTML element is not rendered: the probe is then an SVG <tspan>
    const svg = pe.namespaceURI === SVG_NS;
    const probe = svg ? document.createElementNS(SVG_NS, 'tspan') : document.createElement('asc-probe');
    probe.setAttribute('data-asc1903-p', id);
    if (!svg) probe.style.cssText = 'position:absolute;left:0;top:0;white-space:nowrap;pointer-events:none';
    for (const [k, v] of [...(svg ? FIXED.filter(([k]) => k !== 'display') : FIXED), ...pinned]) probe.style.setProperty(k, v, 'important');
    probe.textContent = ja.join('');
    pe.appendChild(probe);
    chars[id] = ja.length;
  }
  void document.body.getBoundingClientRect(); // lay out the probes before CDP reads their fonts
  return chars;
}

const browser = await chromium.launch({chromiumSandbox: false});
const result = {schema: 'asc-1903-raw/v1', chromium: browser.version(), pages: []};
for (const t of targets) {
  const spec = cases[t.case];
  for (const which of ['wide', 'narrow']) {
    const vp = spec[which];
    const rec = {key: t.key, case: t.case, width: which, viewport: {width: vp.width, height: vp.height}};
    let opened;
    // contexts opened for this width; closed even when openPage fails after creating its context (e.g. a goto timeout)
    const before = new Set(browser.contexts());
    try {
      opened = await openPage(browser, t.file, {width: vp.width, height: vp.height, fixedNow: spec.fixedNow});
      let timer;
      Object.assign(rec, await Promise.race([opened.page.evaluate(measurePage),
        new Promise((_, rej) => { timer = setTimeout(() => rej(new Error('timeout: measurement over 120 s')), 120000); })]).finally(() => clearTimeout(timer)));
      const cdp = await opened.ctx.newCDPSession(opened.page);
      await cdp.send('DOM.enable'); await cdp.send('CSS.enable');
      let {root} = await cdp.send('DOM.getDocument', {depth: -1});
      const fontsOf = async (selector, attr) => {
        const {nodeIds: ids} = await cdp.send('DOM.querySelectorAll', {nodeId: root.nodeId, selector});
        const res = {};
        for (const id of ids) {
          const {attributes} = await cdp.send('DOM.getAttributes', {nodeId: id});
          const idx = attributes[attributes.indexOf(attr) + 1];
          const {fonts: f} = await cdp.send('CSS.getPlatformFontsForNode', {nodeId: id});
          res[idx] = f.map((x) => ({family: x.familyName, custom: x.isCustomFont, glyphs: x.glyphCount}));
        }
        return res;
      };
      // fonts of the elements' own text first (W2), then the probes (F), so that probe glyphs never enter rec.fonts
      rec.fonts = await fontsOf('[data-asc1903-f]', 'data-asc1903-f');
      rec.probeChars = await opened.page.evaluate(addProbes);
      ({root} = await cdp.send('DOM.getDocument', {depth: -1})); // the probes are new nodes; refresh the document
      rec.fontsJa = await fontsOf('[data-asc1903-p]', 'data-asc1903-p');
      for (const c of rec.containers) {
        const first = c.family.split(',')[0].trim().replace(/^["']|["']$/g, '');
        c.familyFirst = first;
        c.familyFirstInstalled = ['serif', 'sans-serif', 'monospace', 'cursive', 'fantasy', 'system-ui', 'ui-sans-serif', 'ui-serif', 'ui-monospace'].includes(first.toLowerCase()) ? 'generic' : families.includes(first.toLowerCase());
      }
      rec.external = opened.external; rec.pageErrors = opened.errors;
    } catch (e) { rec.error = String(e).split('\n')[0]; }
    for (const ctx of browser.contexts()) if (!before.has(ctx)) await ctx.close().catch(() => {});
    result.pages.push(rec);
    console.error(`measured ${t.key} ${which}${rec.error ? ' ERROR ' + rec.error : ''}`);
  }
}
await browser.close();
console.log(JSON.stringify(result));
