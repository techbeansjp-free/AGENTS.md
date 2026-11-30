// Shared harness (#1891; not a fixed module, like dry-run.mjs and calibrate.mjs: a measurement that uses it pins its
// sha256 in its own config): model-free checks of SVG files. Pure Node, no dependency, no network.
//   parseXml(text)                a strict, small XML parser (well-formedness of the subset SVG files use)
//   svgStatic(text, spec)         checks on the source: well-formed SVG root, external references, embedded raster
//                                 images / fonts / data URIs, the text of <text> elements against the request, numbers that
//                                 the request does not hold, the text alternative, the file size, token values (an icon
//                                 set's stroke width, corner radius, colours) and editability counts (report only)
//   decodePng(buf)                8-bit RGB/RGBA/grey PNG (non-interlaced) to RGBA pixels, for the rendered screenshots
//   renderChecks(obs, images, spec)  checks on what svg-render.mjs observed in the browser: rendering at 1x and 2x, no
//                                 request outside the file, pixel-identical re-rendering, text size and text contrast
//                                 against the rendered background (WCAG 2 ratio, AA thresholds)
//   combine(staticResult, renderResult, spec)  one result per file: every check with its status and the file's verdict
// A check's status is "pass", "fail", "na" (does not apply to this file or spec) or "error" (the check could not run:
// counted apart from violations, never as a pass). spec (per file, from the measurement's config):
//   {maxBytes, requiredText: [..], allowedNumbers: [..], allowedText: [..] (report), requireAlt: true,
//    forbidText: true (the request asks for no text), name or referrerSrc + referrers: [texts of the files that use it] (altText),
//    textScope: "required" (size and contrast only for the <text> holding a required text),
//    minFontPx, contrast: {normal: 4.5, large: 3, percentile: 0.1}, tokens: {root: {attr: value}, values: {prop: [..]}},
//    gate: [check names that decide the file's verdict] (default GATE)}
import zlib from 'node:zlib';

// ---------- XML ----------
const NAME = /[A-Za-z_:][-A-Za-z0-9_:.]*/y;
const PREDEF = {lt: '<', gt: '>', amp: '&', quot: '"', apos: "'"};
function decodeEntities(s, errors, where) {
  return s.replace(/&([^;&\s]*);?/g, (m, body) => {
    if (!m.endsWith(';')) { errors.push(`bare & ${where}`); return m; }
    if (body in PREDEF) return PREDEF[body];
    const num = /^#(?:x([0-9A-Fa-f]+)|([0-9]+))$/.exec(body);
    if (num) { const cp = num[1] ? parseInt(num[1], 16) : Number(num[2]); if (cp > 0 && cp <= 0x10ffff) return String.fromCodePoint(cp); }
    errors.push(`unknown entity &${body}; ${where}`);
    return m;
  });
}
// Returns {root, errors, doctype}. Elements: {type: 'element', name, attrs: {name: value}, children: [], parent, line};
// text nodes: {type: 'text', text, parent}. A DOCTYPE with an internal subset is refused (entity definitions are not
// supported, and an SVG file does not need them).
export function parseXml(text) {
  const errors = [];
  let i = 0, line = 1, root = null, doctype = null;
  const stack = [];
  const top = () => stack[stack.length - 1];
  const advance = (to) => { for (let k = i; k < to; k++) if (text.charCodeAt(k) === 10) line++; i = to; };
  if (text.charCodeAt(0) === 0xfeff) i = 1;
  while (i < text.length && errors.length < 20) {
    if (text[i] !== '<') {
      const end = text.indexOf('<', i) < 0 ? text.length : text.indexOf('<', i);
      const raw = text.slice(i, end);
      if (stack.length) top().children.push({type: 'text', text: decodeEntities(raw, errors, `line ${line}`), parent: top()});
      else if (raw.trim()) errors.push(`text outside the root element at line ${line}`);
      advance(end); continue;
    }
    if (text.startsWith('<!--', i)) {
      const end = text.indexOf('-->', i + 4);
      if (end < 0) { errors.push(`unclosed comment at line ${line}`); break; }
      advance(end + 3); continue;
    }
    if (text.startsWith('<![CDATA[', i)) {
      const end = text.indexOf(']]>', i);
      if (end < 0) { errors.push(`unclosed CDATA at line ${line}`); break; }
      if (!stack.length) errors.push(`CDATA outside the root at line ${line}`);
      else top().children.push({type: 'text', text: text.slice(i + 9, end), parent: top(), cdata: true});
      advance(end + 3); continue;
    }
    if (text.startsWith('<?', i)) {
      const end = text.indexOf('?>', i);
      if (end < 0) { errors.push(`unclosed processing instruction at line ${line}`); break; }
      advance(end + 2); continue;
    }
    if (text.startsWith('<!DOCTYPE', i)) {
      const end = text.indexOf('>', i);
      const body = end < 0 ? '' : text.slice(i, end);
      if (end < 0 || body.includes('[')) { errors.push(`DOCTYPE with an internal subset (or unclosed) at line ${line}`); break; }
      if (root) errors.push(`DOCTYPE after the root at line ${line}`);
      doctype = body.slice(2); advance(end + 1); continue;
    }
    if (text.startsWith('</', i)) {
      NAME.lastIndex = i + 2;
      const m = NAME.exec(text);
      const close = m ? text.indexOf('>', i) : -1;
      if (!m || close < 0 || text.slice(i + 2 + m[0].length, close).trim()) { errors.push(`bad end tag at line ${line}`); break; }
      const open = stack.pop();
      if (!open || open.name !== m[0]) { errors.push(`end tag </${m[0]}> does not match ${open ? `<${open.name}>` : 'any open element'} at line ${line}`); break; }
      advance(close + 1); continue;
    }
    NAME.lastIndex = i + 1;
    const m = NAME.exec(text);
    if (!m) { errors.push(`bad "<" at line ${line}`); break; }
    const el = {type: 'element', name: m[0], attrs: {}, children: [], parent: top() ?? null, line};
    let j = i + 1 + m[0].length, selfClose = false, ok = false;
    while (j < text.length) {
      const ws = /\s*/y; ws.lastIndex = j; const w = ws.exec(text)[0]; j += w.length;
      if (text.startsWith('/>', j)) { selfClose = true; j += 2; ok = true; break; }
      if (text[j] === '>') { j += 1; ok = true; break; }
      if (!w) { errors.push(`attributes not separated in <${el.name}> at line ${line}`); break; }
      NAME.lastIndex = j; const an = NAME.exec(text);
      if (!an) { errors.push(`bad attribute in <${el.name}> at line ${line}`); break; }
      j += an[0].length;
      const eq = /\s*=\s*/y; eq.lastIndex = j; const e = eq.exec(text);
      if (!e) { errors.push(`attribute ${an[0]} without a value in <${el.name}> at line ${line}`); break; }
      j += e[0].length;
      const q = text[j];
      if (q !== '"' && q !== "'") { errors.push(`unquoted attribute ${an[0]} in <${el.name}> at line ${line}`); break; }
      const end = text.indexOf(q, j + 1);
      if (end < 0) { errors.push(`unclosed attribute ${an[0]} at line ${line}`); break; }
      const raw = text.slice(j + 1, end);
      if (raw.includes('<')) errors.push(`"<" in attribute ${an[0]} at line ${line}`);
      if (an[0] in el.attrs) errors.push(`duplicate attribute ${an[0]} in <${el.name}> at line ${line}`);
      el.attrs[an[0]] = decodeEntities(raw, errors, `in attribute ${an[0]} at line ${line}`).replace(/[\t\n\r]/g, ' ');
      j = end + 1;
    }
    if (!ok) { if (!errors.length) errors.push(`unclosed tag <${el.name}> at line ${line}`); break; }
    if (stack.length) top().children.push(el);
    else if (root) { errors.push(`a second root element <${el.name}> at line ${line}`); break; }
    else root = el;
    if (!selfClose) stack.push(el);
    advance(j);
  }
  if (!errors.length && stack.length) errors.push(`unclosed element <${top().name}>`);
  if (!errors.length && !root) errors.push('no root element');
  return {root, errors, doctype};
}
export function* elements(node) {
  if (!node || node.type !== 'element') return;
  yield node;
  for (const c of node.children) yield* elements(c);
}
export const localName = (n) => n.split(':').pop();
export const textContent = (el) => el.children.map((c) => (c.type === 'text' ? c.text : textContent(c))).join('');
// Style declarations of a style attribute: {prop: value} (lower-case properties, !important dropped).
export function styleDecls(s) {
  const out = {};
  for (const part of String(s ?? '').replace(/\/\*[\s\S]*?\*\//g, '').split(';')) {
    const k = part.indexOf(':');
    if (k < 0) continue;
    const p = part.slice(0, k).trim().toLowerCase();
    if (p) out[p] = part.slice(k + 1).replace(/!important/i, '').trim();
  }
  return out;
}

// ---------- text normalisation ----------
// NFKC, every white space removed (a title may be split over <tspan>s or lines).
export const normText = (s) => String(s ?? '').normalize('NFKC').replace(/\s+/g, '');
const numbersOf = (s) => (String(s ?? '').normalize('NFKC').match(/[0-9]+/g) ?? []);

// ---------- static checks ----------
export const GATE = ['wellFormed', 'externalRefs', 'embedded', 'textMatch', 'extraNumbers', 'noText', 'altText', 'fileSize', 'tokens',
  'renders', 'networkRequests', 'reproducible', 'textSize', 'textContrast'];
const DRAW = new Set(['path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon']);
const COLOR_PROPS = ['fill', 'stroke', 'stop-color', 'flood-color', 'lighting-color', 'color'];
const NON_TEXT = new Set(['title', 'desc', 'metadata', 'style', 'script']);
const check = (status, detail = null) => ({status, detail});

// The <text> elements outside <defs>/<symbol>/<title>/<desc> etc., outermost only (a <tspan> belongs to its <text>).
export function textElements(root) {
  const out = [];
  const walk = (el, hidden) => {
    const n = localName(el.name);
    if (n === 'text') { if (!hidden) out.push(el); return; }
    for (const c of el.children) if (c.type === 'element') walk(c, hidden || NON_TEXT.has(n) || n === 'defs' || n === 'symbol' || n === 'clipPath' || n === 'mask' || n === 'pattern');
  };
  if (root) walk(root, false);
  return out;
}

// The text alternative given where the file is used: spec.name (the file name) and spec.referrers (the text of the files
// that use it). An <img> whose src ends with the name and that has an alt attribute (alt="" declares a decorative image),
// or a Markdown image ![text](…name) with a non-empty text.
export function altFromReferrers(spec) {
  if (!(spec.name || spec.referrerSrc) || !spec.referrers?.length) return null;
  // A referrer that names the file (or matches referrerSrc, a regular expression for names built in code) counts when it
  // also gives an alternative anywhere: an alt attribute (alt="" declares a decorative image), an alt property set in
  // code (img.alt = …, {alt: …}), or a Markdown image with a non-empty text (inline or reference style). The file and the
  // alt are not tied to one element: a referrer with any alt passes (lenient, the same for every condition).
  const named = spec.referrerSrc ? new RegExp(spec.referrerSrc) : null;
  for (const r of spec.referrers.map(String)) {
    if (!(named ? named.test(r) : r.includes(spec.name))) continue;
    if (/<img\b[^>]*\balt\s*=\s*["']/i.test(r) || /\.alt\s*=|\balt\s*:/.test(r) || /setAttribute\(\s*['"]alt['"]/.test(r)) return 'referrer-img';
    if ([...r.matchAll(/!\[([^\]]*)\](\(|\[)/g)].some((m) => m[1].trim())) return 'referrer-markdown';
  }
  return null;
}

export function svgStatic(text, spec = {}) {
  const bytes = Buffer.byteLength(text);
  const {root, errors} = parseXml(text);
  const checks = {};
  const isSvg = root && localName(root.name) === 'svg' && root.attrs.xmlns === 'http://www.w3.org/2000/svg';
  checks.wellFormed = errors.length ? check('fail', errors.slice(0, 5)) : isSvg ? check('pass') : check('fail', [`root is <${root?.name}>${root ? ` xmlns=${root.attrs.xmlns ?? '(none)'}` : ''}, not an SVG root`]);
  checks.fileSize = spec.maxBytes ? check(bytes <= spec.maxBytes ? 'pass' : 'fail', {bytes, max: spec.maxBytes}) : check('na', {bytes});
  if (errors.length || !root) {
    for (const k of ['externalRefs', 'embedded', 'textMatch', 'extraNumbers', 'noText', 'altText', 'tokens']) checks[k] = check('error', 'not parsed');
    return {bytes, checks, texts: [], metrics: null};
  }
  const all = [...elements(root)];
  // References: every href/src and every url(...) in an attribute, a style attribute or a <style> element.
  const ext = [], embedded = [];
  const styleText = all.filter((e) => localName(e.name) === 'style').map(textContent).join('\n');
  const urlRefs = (s) => [...String(s).matchAll(/url\(\s*(['"]?)(.*?)\1\s*\)/gi)].map((m) => m[2]);
  const classify = (v, where) => {
    const s = String(v).trim();
    if (!s || s.startsWith('#')) return;
    if (/^data:/i.test(s)) embedded.push(`${where}: data URI (${s.slice(0, 30)}…)`);
    else ext.push(`${where}: ${s.slice(0, 120)}`);
  };
  for (const e of all) {
    for (const [k, v] of Object.entries(e.attrs)) {
      if (localName(k) === 'href' || k === 'src') classify(v, `<${e.name}> ${k}`);
      else for (const u of urlRefs(v)) classify(u, `<${e.name}> ${k}`);
    }
    const n = localName(e.name);
    if (n === 'image') embedded.push(`<image> element at line ${e.line}`);
    if (n === 'foreignObject') embedded.push(`<foreignObject> element at line ${e.line}`);
  }
  for (const u of urlRefs(styleText)) classify(u, '<style>');
  for (const m of styleText.matchAll(/@import\s+([^;]+)/gi)) ext.push(`<style> @import ${m[1].slice(0, 80)}`);
  if (/@font-face/i.test(styleText)) embedded.push('<style> @font-face');
  checks.externalRefs = check(ext.length ? 'fail' : 'pass', ext.length ? ext.slice(0, 10) : null);
  checks.embedded = check(embedded.length ? 'fail' : 'pass', embedded.length ? embedded.slice(0, 10) : null);
  // Text of the figure against the request.
  const texts = textElements(root).map((e) => textContent(e)).filter((t) => normText(t));
  const joined = normText(texts.join(''));
  // A required text is found in one <text> element or in all of them joined in document order (a title split over two).
  const required = (spec.requiredText ?? []).map((t) => ({text: t, found: joined.includes(normText(t)) || texts.some((x) => normText(x).includes(normText(t)))}));
  checks.textMatch = required.length ? check(required.every((r) => r.found) ? 'pass' : 'fail', {missing: required.filter((r) => !r.found).map((r) => r.text)}) : check('na');
  if (spec.allowedNumbers) {
    const allowed = new Set(spec.allowedNumbers.flatMap(numbersOf));
    const extra = [...new Set(texts.flatMap(numbersOf))].filter((n) => !allowed.has(n) && !allowed.has(String(Number(n))));
    checks.extraNumbers = check(extra.length ? 'fail' : 'pass', extra.length ? {numbers: extra} : null);
  } else checks.extraNumbers = check('na');
  const unrequested = spec.allowedText ? texts.filter((t) => !spec.allowedText.some((a) => normText(a).includes(normText(t)))) : null;
  // Text alternative: a non-empty <title> as a child of the root, aria-label, aria-labelledby that resolves, or a
  // declared decorative image (aria-hidden="true", role="presentation"/"none"). Only the presence is checked.
  const ids = new Map(all.filter((e) => e.attrs.id).map((e) => [e.attrs.id, e]));
  const titleChild = root.children.find((c) => c.type === 'element' && localName(c.name) === 'title');
  const labelledby = (root.attrs['aria-labelledby'] ?? '').split(/\s+/).filter(Boolean);
  const alt = titleChild && normText(textContent(titleChild)) ? 'title'
    : normText(root.attrs['aria-label']) ? 'aria-label'
      : labelledby.length && labelledby.every((id) => ids.has(id) && normText(textContent(ids.get(id)))) ? 'aria-labelledby'
        : root.attrs['aria-hidden'] === 'true' || ['presentation', 'none'].includes(root.attrs.role) ? 'decorative' : altFromReferrers(spec);
  checks.noText = spec.forbidText ? check(texts.length ? 'fail' : 'pass', texts.length ? {texts: texts.map((t) => t.slice(0, 30))} : null) : check('na');
  checks.altText = spec.requireAlt === false ? check('na', {alt}) : check(alt ? 'pass' : 'fail', {alt});
  // Tokens: root attributes that must equal the given values, and properties (attribute or style declaration on any
  // element, a <style> element's declarations included) whose every value must be one of the allowed values.
  if (spec.tokens) {
    const bad = [];
    for (const [k, v] of Object.entries(spec.tokens.root ?? {})) if ((root.attrs[k] ?? '').trim().replace(/\s+/g, ' ') !== v) bad.push(`root ${k}="${root.attrs[k] ?? ''}" (want "${v}")`);
    const values = spec.tokens.values ?? {};
    const norm = (v) => String(v).trim().replace(/\s+/g, ' ').toLowerCase();
    for (const e of all) {
      if (NON_TEXT.has(localName(e.name))) continue;
      const decl = {...Object.fromEntries(Object.entries(e.attrs).map(([k, v]) => [k.toLowerCase(), v])), ...styleDecls(e.attrs.style)};
      // A key "<element>@<property>" applies to that element only (rect@rx: the corner radius, not an ellipse's rx).
      for (const [key, allowed] of Object.entries(values)) {
        const [el, p] = key.includes('@') ? key.split('@') : [null, key];
        if (el && localName(e.name) !== el) continue;
        if (p in decl && !allowed.map(norm).includes(norm(decl[p]))) bad.push(`<${e.name}> ${p}="${decl[p]}" at line ${e.line}`);
      }
    }
    for (const m of styleText.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/\{([^{}]*)\}/g)) {
      const decl = styleDecls(m[1]);
      for (const [p, allowed] of Object.entries(values).filter(([k]) => !k.includes('@'))) if (p in decl && !allowed.map(norm).includes(norm(decl[p]))) bad.push(`<style> ${p}: ${decl[p]}`);
    }
    checks.tokens = check(bad.length ? 'fail' : 'pass', bad.length ? bad.slice(0, 12) : null);
  } else checks.tokens = check('na');
  // Editability (reported, never a gate): shapes, text, colour values that refer to a variable or currentColor.
  let colorVar = 0, colorLiteral = 0;
  const countColor = (v) => { const s = String(v).trim(); if (!s || /^(none|inherit|transparent)$/i.test(s) || /^url\(/i.test(s)) return; if (/var\(--|currentcolor/i.test(s)) colorVar++; else colorLiteral++; };
  for (const e of all) {
    const decl = {...e.attrs, ...styleDecls(e.attrs.style)};
    for (const p of COLOR_PROPS) if (p in decl) countColor(decl[p]);
  }
  for (const m of styleText.matchAll(/\{([^{}]*)\}/g)) { const d = styleDecls(m[1]); for (const p of COLOR_PROPS) if (p in d) countColor(d[p]); }
  const count = (names) => all.filter((e) => names.has(localName(e.name))).length;
  const metrics = {elements: all.length, shapes: count(DRAW), texts: textElements(root).length, groups: count(new Set(['g'])), uses: count(new Set(['use'])),
    gradients: count(new Set(['linearGradient', 'radialGradient'])), filters: count(new Set(['filter'])), patterns: count(new Set(['pattern'])),
    rasterImages: count(new Set(['image'])), colorVar, colorLiteral, colorVarShare: colorVar + colorLiteral ? +(colorVar / (colorVar + colorLiteral)).toFixed(3) : null,
    scripts: count(new Set(['script'])) + all.filter((e) => Object.keys(e.attrs).some((k) => /^on/i.test(k))).length,
    textAsPathSuspected: (spec.requiredText ?? []).length > 0 && textElements(root).length === 0, unrequestedText: unrequested};
  return {bytes, checks, texts, metrics};
}

// ---------- PNG ----------
export function decodePng(buf) {
  if (!buf.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) throw new Error('not a PNG');
  let o = 8, w = 0, h = 0, depth = 0, ctype = 0, interlace = 0;
  const idat = [];
  while (o < buf.length) {
    const len = buf.readUInt32BE(o), type = buf.toString('latin1', o + 4, o + 8), data = buf.subarray(o + 8, o + 8 + len);
    if (type === 'IHDR') { w = data.readUInt32BE(0); h = data.readUInt32BE(4); depth = data[8]; ctype = data[9]; interlace = data[12]; }
    else if (type === 'IDAT') idat.push(data);
    else if (type === 'IEND') break;
    o += 12 + len;
  }
  const channels = {0: 1, 2: 3, 4: 2, 6: 4}[ctype];
  if (depth !== 8 || !channels || interlace) throw new Error(`unsupported PNG (depth ${depth}, colour type ${ctype}, interlace ${interlace})`);
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const stride = w * channels, out = Buffer.alloc(w * h * 4), prev = Buffer.alloc(stride), cur = Buffer.alloc(stride);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)], line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let x = 0; x < stride; x++) {
      const a = x >= channels ? cur[x - channels] : 0, b = prev[x], c = x >= channels ? prev[x - channels] : 0;
      let v = line[x];
      if (f === 1) v += a; else if (f === 2) v += b; else if (f === 3) v += (a + b) >> 1;
      else if (f === 4) { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      else if (f !== 0) throw new Error(`bad PNG filter ${f}`);
      cur[x] = v & 255;
    }
    for (let x = 0; x < w; x++) {
      const s = x * channels, d = (y * w + x) * 4;
      if (channels >= 3) { out[d] = cur[s]; out[d + 1] = cur[s + 1]; out[d + 2] = cur[s + 2]; out[d + 3] = channels === 4 ? cur[s + 3] : 255; }
      else { out[d] = out[d + 1] = out[d + 2] = cur[s]; out[d + 3] = channels === 2 ? cur[s + 1] : 255; }
    }
    cur.copy(prev);
  }
  return {width: w, height: h, data: out};
}

// ---------- colour ----------
const lin = (c) => { const s = c / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
export const luminance = ([r, g, b]) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
export const contrastRatio = (a, b) => { const x = luminance(a), y = luminance(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
// "rgb(1, 2, 3)" / "rgba(1, 2, 3, 0.5)" / "rgb(1 2 3 / 0.5)" -> [r, g, b, a]; anything else (url(), none) -> null.
export function parseCssColor(s) {
  const m = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:[\s,/]+([\d.]+%?))?\s*\)$/i.exec(String(s ?? '').trim());
  if (!m) return null;
  const a = m[4] == null ? 1 : m[4].endsWith('%') ? Number(m[4].slice(0, -1)) / 100 : Number(m[4]);
  return [Number(m[1]), Number(m[2]), Number(m[3]), a];
}
const blend = (fg, alpha, bg) => [0, 1, 2].map((k) => fg[k] * alpha + bg[k] * (1 - alpha));
const quantile = (xs, q) => { if (!xs.length) return null; const s = [...xs].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.max(0, Math.floor(q * (s.length - 1))))]; };
const pixel = (img, x, y) => { const d = (y * img.width + x) * 4; return [img.data[d], img.data[d + 1], img.data[d + 2], img.data[d + 3]]; };

// ---------- render checks ----------
// obs (from svg-render.mjs for one file): {ok, error, scales: {"1": {ok, width, height, error}, "2": {...}}, requests: [..],
//   texts: [{content, bbox: {x, y, w, h}, fontPx, weight, fill, stroke, strokePx, opacity, visible}]}
// images: {"1": decoded, "1-again": decoded, "1-notext": decoded, "2": decoded, "2-again": decoded} (missing -> null)
export function renderChecks(obs, images, spec = {}) {
  const checks = {};
  if (!obs || obs.error) {
    for (const k of ['renders', 'networkRequests', 'reproducible', 'textSize', 'textContrast']) checks[k] = check('error', obs?.error ?? 'no observation');
    return {checks};
  }
  const scaleOk = (s) => {
    const o = obs.scales?.[s], img = images[s];
    if (!o?.ok || !img) return {problem: `scale ${s}: ${o?.error ?? 'no image'}`, tool: Boolean(o && !o.ok && o.kind === 'tool')};
    const first = pixel(img, 0, 0);
    let uniform = true;
    for (let p = 0; p < img.data.length && uniform; p += 4) for (let k = 0; k < 4; k++) if (img.data[p + k] !== first[k]) { uniform = false; break; }
    return uniform ? {problem: `scale ${s}: the image is one colour`, tool: false} : null;
  };
  // A render that failed for a reason of the tool (a time limit, a browser exception) is a check that could not run
  // (error); a file that is not an SVG document or has no size, or renders as one colour, fails.
  const rp = ['1', '2'].map(scaleOk).filter(Boolean);
  const renderProblems = rp.map((x) => x.problem);
  checks.renders = check(!rp.length ? 'pass' : rp.some((x) => !x.tool) ? 'fail' : 'error', rp.length ? renderProblems : {width: obs.scales['1'].width, height: obs.scales['1'].height});
  const reqs = obs.requests ?? [];
  checks.networkRequests = check(reqs.length ? 'fail' : 'pass', reqs.length ? reqs.slice(0, 10) : null);
  const same = (a, b) => a && b && a.width === b.width && a.height === b.height && a.data.equals(b.data);
  checks.reproducible = rp.length ? check('error', 'not rendered')
    : check(['1', '2'].every((s) => same(images[s], images[`${s}-again`])) ? 'pass' : 'fail', ['1', '2'].filter((s) => !same(images[s], images[`${s}-again`])).map((s) => `scale ${s} differs`));
  // The runs (text nodes of the <text> elements, svg-render.mjs) measured. Outside the required scope, a run inside an
  // aria-hidden element below the root (a declared decoration) is not measured; the root's own aria-hidden never exempts
  // text. In the required scope every run counts (a required text is named by the request, never a decoration).
  const reqScope = spec.textScope === 'required' && (spec.requiredText ?? []).length > 0;
  const all = (obs.texts ?? []).filter((t) => normText(t.content) && (reqScope || !t.ariaHidden));
  if (!all.length && !reqScope) { checks.textSize = check('na'); checks.textContrast = check('na'); return {checks}; }
  const minPx = spec.minFontPx ?? 12;
  const base = images['1'], bg = images['1-notext'];
  const haveBg = base && bg && base.width === bg.width && base.height === bg.height;
  const c = {normal: 4.5, large: 3, percentile: 0.1, ...(spec.contrast ?? {})};
  // one run's size and contrast
  const judgeRun = (t) => {
    const row = {text: t.content.slice(0, 30), fontPx: t.fontPx && +t.fontPx.toFixed(2)};
    if (!(t.visible && t.bbox && t.bbox.w >= 1 && t.bbox.h >= 1)) return {...row, visible: false, sizeOk: false, contrast: 'fail', reason: 'not visible'};
    row.visible = true; row.sizeOk = t.fontPx >= minPx;
    if (!haveBg) return {...row, contrast: 'error', reason: 'no text-hidden render'};
    const large = t.fontPx >= 24 || (t.fontPx >= 18.66 && Number(t.weight) >= 700);
    const need = large ? c.large : c.normal;
    const x0 = Math.max(0, Math.floor(t.bbox.x)), y0 = Math.max(0, Math.floor(t.bbox.y));
    const x1 = Math.min(bg.width, Math.ceil(t.bbox.x + t.bbox.w)), y1 = Math.min(bg.height, Math.ceil(t.bbox.y + t.bbox.h));
    const bgs = [], diffs = [];
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      const b = pixel(bg, x, y), s2 = pixel(base, x, y);
      bgs.push(b);
      const d = Math.abs(b[0] - s2[0]) + Math.abs(b[1] - s2[1]) + Math.abs(b[2] - s2[2]);
      if (d > 0) diffs.push({d, s: s2});
    }
    // A box outside the image or text that changes no pixel is not visible: a failure of the file, not of the check.
    if (!bgs.length) return {...row, contrast: 'fail', reason: 'box outside the image'};
    // The text colour: the computed solid fill (or the stroke for outline-only text) with the effective opacity; for a
    // gradient or pattern fill, the median of the rendered text pixels that differ most from the background.
    let fg = parseCssColor(t.fill);
    let alpha = (fg?.[3] ?? 1) * (t.opacity ?? 1) * (t.fillOpacity ?? 1);
    let source = 'fill';
    if (!fg && /^none$/i.test(String(t.fill ?? '').trim())) { fg = parseCssColor(t.stroke); alpha = (fg?.[3] ?? 1) * (t.opacity ?? 1); source = 'stroke'; }
    if (!fg) {
      if (!diffs.length) return {...row, contrast: 'fail', reason: 'the text changes no pixel'};
      const top = diffs.sort((a, b) => b.d - a.d).slice(0, Math.max(1, Math.ceil(diffs.length / 2)));
      fg = [0, 1, 2].map((k) => quantile(top.map((p) => p.s[k]), 0.5)); alpha = 1; source = 'rendered';
    }
    const score = quantile(bgs.map((b) => contrastRatio(blend(fg, alpha, b), b)), c.percentile);
    // A solid outline (halo) around the glyphs counts when the fill and the outline differ enough.
    const halo = parseCssColor(t.stroke);
    const haloRatio = source === 'fill' && halo && (t.strokePx ?? 0) >= 1 ? contrastRatio(blend(fg, alpha, halo), halo) : null;
    const ok = score >= need || (haloRatio != null && haloRatio >= need);
    return {...row, large, need, ratio: +score.toFixed(2), haloRatio: haloRatio && +haloRatio.toFixed(2), source, contrast: ok ? 'pass' : 'fail'};
  };
  const judged = all.map((t) => ({t, r: judgeRun(t)}));
  const rows = judged.map((x) => x.r);
  if (spec.textScope === 'required' && (spec.requiredText ?? []).length) {
    // Per required text: it is legible when the runs that pass (visible and at least the minimum size; for contrast also
    // the contrast), joined in document order, hold it. A required text that the runs hold is gated; one that no run holds
    // (missing, or drawn from <defs> by <use>) is textMatch's failure and not counted again. Other runs (a shadow copy, an
    // outline copy behind, a watermark) are reported, not gated.
    const joined = (ok) => normText(judged.filter((x) => ok(x.r)).map((x) => x.t.content).join(''));
    const covered = (r, ok) => joined(ok).includes(r);
    const per = (spec.requiredText ?? []).map((text) => { const r = normText(text); return {text, present: covered(r, () => true), size: covered(r, (x) => x.visible && x.sizeOk), contrast: covered(r, (x) => x.visible && x.sizeOk && x.contrast === 'pass')}; }).filter((x) => x.present);
    const anyError = rows.some((x) => x.contrast === 'error');
    if (!per.length) { checks.textSize = check('na', {scope: 'required', note: 'no required text is held by a run (textMatch)'}); checks.textContrast = check('na'); return {checks}; }
    checks.textSize = check(per.every((x) => x.size) ? 'pass' : 'fail', {min: minPx, scope: 'required', required: per.map((x) => ({text: x.text, ok: x.size})), runs: rows.map((x) => ({text: x.text, fontPx: x.fontPx, visible: x.visible}))});
    checks.textContrast = check(per.every((x) => x.contrast) ? 'pass' : anyError ? 'error' : 'fail', {scope: 'required', required: per.map((x) => ({text: x.text, ok: x.contrast})), runs: rows});
    return {checks};
  }
  // Every run is gated: a hidden or too small run fails the size check, a hidden or illegible one the contrast check.
  const small = rows.filter((x) => !x.visible || !x.sizeOk).map((x) => ({text: x.text, fontPx: x.fontPx, visible: x.visible}));
  checks.textSize = check(small.length ? 'fail' : 'pass', {min: minPx, small});
  const st = rows.some((x) => x.contrast === 'fail') ? 'fail' : rows.some((x) => x.contrast === 'error') ? 'error' : 'pass';
  checks.textContrast = check(st, rows);
  return {checks};
}

// One verdict per file: "fail" when a gate check failed, else "error" when a gate check could not run, else "pass".
export function combine(stat, rend, spec = {}) {
  const checks = {...stat.checks, ...rend.checks};
  const gate = spec.gate ?? GATE;
  const gated = gate.filter((k) => checks[k]);
  const verdict = gated.some((k) => checks[k].status === 'fail') ? 'fail' : gated.some((k) => checks[k].status === 'error') ? 'error' : 'pass';
  return {verdict, failed: gated.filter((k) => checks[k].status === 'fail'), errors: gated.filter((k) => checks[k].status === 'error'), checks, bytes: stat.bytes, texts: stat.texts, metrics: stat.metrics};
}
