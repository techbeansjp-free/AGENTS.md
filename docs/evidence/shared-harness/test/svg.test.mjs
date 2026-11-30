// Tests of the SVG layer-1 parts (#1891): svg-check.mjs, svg-degrade.mjs and, when the tool image is present, the
// container render of svg-layer1.mjs / svg-render.mjs. No model call.
// node --test docs/evidence/shared-harness/test/svg.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import {spawnSync} from 'node:child_process';
import {parseXml, svgStatic, decodePng, contrastRatio, parseCssColor, renderChecks, combine, normText, GATE} from '../svg-check.mjs';
import {degrade, KINDS, serialize} from '../svg-degrade.mjs';
import {runSvgLayer1, renderSheets, toolHashes} from '../svg-layer1.mjs';

const NS = 'xmlns="http://www.w3.org/2000/svg"';
const svg = (body, attrs = 'viewBox="0 0 100 50"') => `<svg ${NS} ${attrs}><title>図</title>${body}</svg>`;

// ---------- a tiny PNG encoder for the tests (RGBA, one filter type per row, cycling 0..4) ----------
function encodePng(w, h, rgba, filters = [0, 1, 2, 3, 4]) {
  const stride = w * 4, raw = Buffer.alloc(h * (stride + 1));
  for (let y = 0; y < h; y++) {
    const f = filters[y % filters.length], line = rgba.subarray(y * stride, (y + 1) * stride), prev = y ? rgba.subarray((y - 1) * stride, y * stride) : Buffer.alloc(stride);
    raw[y * (stride + 1)] = f;
    for (let x = 0; x < stride; x++) {
      const a = x >= 4 ? line[x - 4] : 0, b = prev[x], c = x >= 4 ? prev[x - 4] : 0;
      const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
      const pred = [0, a, b, (a + b) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? b : c][f];
      raw[y * (stride + 1) + 1 + x] = (line[x] - pred) & 255;
    }
  }
  const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); return Buffer.concat([len, Buffer.from(type, 'latin1'), data, Buffer.alloc(4)]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
const image = (w, h, fn) => { const d = Buffer.alloc(w * h * 4); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) d.set([...fn(x, y), 255].slice(0, 4), (y * w + x) * 4); return {width: w, height: h, data: d}; };

test('parseXml: well-formed files parse; the usual breakages are reported', () => {
  const ok = parseXml(`<?xml version="1.0"?><!-- c --><!DOCTYPE svg><svg ${NS}><g id="a"><text>a &amp; b &#x41;<![CDATA[<x>]]></text></g></svg>`);
  assert.deepEqual(ok.errors, []);
  assert.equal(ok.root.name, 'svg');
  for (const [bad, re] of [
    [`<svg ${NS}><g></svg>`, /does not match/], [`<svg ${NS} a="1" a="2"/>`, /duplicate/], [`<svg ${NS} a=1/>`, /unquoted/],
    [`<svg ${NS}>&nbsp;</svg>`, /unknown entity/], [`<!DOCTYPE svg [<!ENTITY x "y">]><svg ${NS}/>`, /internal subset/], [`<svg ${NS}/><svg ${NS}/>`, /second root/],
    [`<svg ${NS}><g>`, /unclosed/], [`<svg ${NS}>a & b</svg>`, /bare &/], ['', /no root/], [`x<svg ${NS}/>`, /outside the root/],
  ]) assert.match(parseXml(bad).errors.join(' '), re, bad);
});

test('svgStatic: references, embedded material, text, numbers, alternative text, size, tokens, editability', () => {
  const clean = svgStatic(svg('<defs><linearGradient id="g"/></defs><rect fill="url(#g)" width="10" height="10"/><use href="#g"/><text x="1" y="9" font-size="8">郷土<tspan>資料館</tspan> 2027年</text>'),
    {requiredText: ['郷土資料館'], allowedNumbers: ['2027'], maxBytes: 10000});
  for (const k of ['wellFormed', 'externalRefs', 'embedded', 'textMatch', 'extraNumbers', 'altText', 'fileSize']) assert.equal(clean.checks[k].status, 'pass', k);
  assert.equal(clean.checks.tokens.status, 'na');
  assert.deepEqual(clean.texts, ['郷土資料館 2027年']);
  const ext = svgStatic(svg('<image href="https://x.example/a.png"/><rect style="fill:url(http://e/x)"/><style>@import url(a.css); @font-face{src:url(data:font/woff2;base64,AA)}</style>'));
  assert.equal(ext.checks.externalRefs.status, 'fail');
  assert.equal(ext.checks.externalRefs.detail.length, 4, JSON.stringify(ext.checks.externalRefs.detail));
  assert.equal(ext.checks.embedded.status, 'fail');
  assert.ok(ext.checks.embedded.detail.some((d) => /data URI/.test(d)) && ext.checks.embedded.detail.some((d) => /font-face/.test(d)) && ext.checks.embedded.detail.some((d) => /<image>/.test(d)));
  const t = svgStatic(svg('<text>郷士資料館 2028年 12月</text>'), {requiredText: ['郷土資料館'], allowedNumbers: ['2027年12月']});
  assert.deepEqual(t.checks.textMatch.detail.missing, ['郷土資料館']);
  assert.deepEqual(t.checks.extraNumbers.detail.numbers, ['2028']);
  // full-width digits count as the same number (NFKC)
  assert.equal(svgStatic(svg('<text>２０２７</text>'), {allowedNumbers: ['2027']}).checks.extraNumbers.status, 'pass');
  // text inside <defs>/<title> is not the figure's text
  assert.deepEqual(svgStatic(svg('<defs><text>隠れた</text></defs>')).texts, []);
  // alternative text forms
  const alt = (attrs, body = '') => svgStatic(`<svg ${NS} viewBox="0 0 1 1" ${attrs}>${body}</svg>`).checks.altText;
  assert.equal(alt('').status, 'fail');
  assert.equal(alt('aria-label="空の一覧"').detail.alt, 'aria-label');
  assert.equal(alt('aria-hidden="true"').detail.alt, 'decorative');
  assert.equal(alt('aria-labelledby="t"', '<desc id="t">説明</desc>').detail.alt, 'aria-labelledby');
  assert.equal(alt('aria-labelledby="nope"').status, 'fail');
  assert.equal(alt('', '<title> </title>').status, 'fail');
  assert.equal(svgStatic(`<svg ${NS}/>`, {requireAlt: false}).checks.altText.status, 'na');
  // the alternative given where the file is used
  const bare = `<svg ${NS} viewBox="0 0 1 1"/>`;
  assert.equal(svgStatic(bare, {name: 'a-1.svg', referrers: ['<p><img src="img/a-1.svg" alt=""></p>']}).checks.altText.detail.alt, 'referrer-img');
  assert.equal(svgStatic(bare, {name: 'a-1.svg', referrers: ['<img src="img/a-1.svg">', '<img src="img/a-12.svg" alt="x">']}).checks.altText.status, 'fail');
  assert.equal(svgStatic(bare, {name: 'a-1.svg', referrers: ['![竹を運ぶ人たち](img/a-1.svg)']}).checks.altText.detail.alt, 'referrer-markdown');
  assert.equal(svgStatic(bare, {name: 'a-1.svg', referrers: ['![](img/a-1.svg)']}).checks.altText.status, 'fail');
  assert.equal(svgStatic(bare, {referrerSrc: 'status-', referrers: ['`<img src="img/status-${k}.svg" alt="">`']}).checks.altText.detail.alt, 'referrer-img');
  // no text where the request asks for none
  assert.equal(svgStatic(svg('<text>七夕</text>'), {forbidText: true}).checks.noText.status, 'fail');
  assert.equal(svgStatic(svg('<path d="M0 0"/>'), {forbidText: true}).checks.noText.status, 'pass');
  assert.equal(svgStatic(svg('<text>七夕</text>')).checks.noText.status, 'na');
  // size
  assert.equal(svgStatic(svg(''), {maxBytes: 10}).checks.fileSize.status, 'fail');
  // not an SVG root, not parsed
  assert.equal(svgStatic('<svg viewBox="0 0 1 1"/>').checks.wellFormed.status, 'fail');
  const broken = svgStatic(`<svg ${NS}><g></svg>`);
  assert.equal(broken.checks.wellFormed.status, 'fail');
  assert.equal(broken.checks.textMatch.status, 'error');
});

test('svgStatic: tokens of an icon set (root attributes, attribute and style values, <style> declarations)', () => {
  const spec = {tokens: {root: {viewBox: '0 0 24 24'}, values: {'stroke-width': ['2'], stroke: ['currentColor', 'none'], fill: ['none'], 'stroke-linecap': ['round'], rx: ['2']}}};
  const good = `<svg ${NS} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><title>i</title><rect x="3" y="3" width="18" height="18" rx="2"/></svg>`;
  assert.equal(svgStatic(good, spec).checks.tokens.status, 'pass');
  const bad = `<svg ${NS} viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="2"><title>i</title><rect rx="4" style="stroke-width: 1.5"/><path stroke="#333"/><style>.a{fill:red}</style></svg>`;
  const d = svgStatic(bad, spec).checks.tokens;
  assert.equal(d.status, 'fail');
  assert.equal(d.detail.length, 5, JSON.stringify(d.detail));
  // case and spacing of values do not matter
  assert.equal(svgStatic(good.replace('currentColor', 'currentcolor'), spec).checks.tokens.status, 'pass');
});

test('svgStatic: editability counts (reported only)', () => {
  const m = svgStatic(svg('<g><path fill="var(--c-a)"/><circle fill="#fff" stroke="currentColor"/></g><text>a</text><script>1</script><rect onclick="x()"/>')).metrics;
  assert.equal(m.shapes, 3);
  assert.equal(m.texts, 1);
  assert.equal(m.colorVar, 2);
  assert.equal(m.colorLiteral, 1);
  assert.equal(m.scripts, 2);
  assert.equal(svgStatic(svg('<path d="M0 0"/>'), {requiredText: ['題名']}).metrics.textAsPathSuspected, true);
});

test('decodePng: every filter type, RGB and grey', () => {
  const img = image(7, 9, (x, y) => [x * 30, y * 25, (x * y * 7) % 256, 255 - x]);
  const back = decodePng(encodePng(7, 9, img.data));
  assert.equal(back.width, 7);
  assert.ok(back.data.equals(img.data));
  assert.throws(() => decodePng(Buffer.from('nope')), /not a PNG/);
});

test('contrast: WCAG ratio and CSS colours', () => {
  assert.equal(Math.round(contrastRatio([0, 0, 0], [255, 255, 255])), 21);
  assert.equal(contrastRatio([10, 20, 30], [10, 20, 30]), 1);
  assert.deepEqual(parseCssColor('rgb(1, 2, 3)'), [1, 2, 3, 1]);
  assert.deepEqual(parseCssColor('rgba(1, 2, 3, 0.5)'), [1, 2, 3, 0.5]);
  assert.deepEqual(parseCssColor('rgb(1 2 3 / 50%)'), [1, 2, 3, 0.5]);
  assert.equal(parseCssColor('url("#g")'), null);
  assert.equal(normText(' 郷土　資料館\n'), '郷土資料館');
});

test('renderChecks: render, requests, re-rendering, text size and contrast (solid, gradient, halo, patterned background)', () => {
  const W = 40, H = 20;
  const white = image(W, H, () => [255, 255, 255]);
  const withText = (rgb) => image(W, H, (x, y) => (x >= 5 && x < 25 && y >= 5 && y < 15 && (x + y) % 2 ? rgb : [255, 255, 255]));
  const okObs = (texts) => ({scales: {1: {ok: true, width: W, height: H}, 2: {ok: true, width: W * 2, height: H * 2}}, requests: [], texts});
  const big = image(W * 2, H * 2, (x) => (x < 10 ? [0, 0, 0] : [255, 255, 255]));
  const t = (o = {}) => ({content: '展示', bbox: {x: 5, y: 5, w: 20, h: 10}, fontPx: 14, weight: '400', fill: 'rgb(20, 20, 20)', stroke: 'none', strokePx: 0, opacity: 1, fillOpacity: 1, visible: true, ...o});
  const imgs = (shown, bg = white) => ({1: shown, '1-again': shown, '1-notext': bg, 2: big, '2-again': big});
  let r = renderChecks(okObs([t()]), imgs(withText([20, 20, 20])), {}).checks;
  for (const k of ['renders', 'networkRequests', 'reproducible', 'textSize', 'textContrast']) assert.equal(r[k].status, 'pass', k);
  // light grey text on white fails AA, passes nothing
  r = renderChecks(okObs([t({fill: 'rgb(200, 200, 200)'})]), imgs(withText([200, 200, 200])), {}).checks;
  assert.equal(r.textContrast.status, 'fail');
  // the same grey is large text at 30px: 3:1 is needed, still fails (1.67)
  assert.equal(renderChecks(okObs([t({fill: 'rgb(200, 200, 200)', fontPx: 30})]), imgs(withText([200, 200, 200])), {}).checks.textContrast.detail[0].need, 3);
  // a dark halo around white text passes on any background
  r = renderChecks(okObs([t({fill: 'rgb(255, 255, 255)', stroke: 'rgb(0, 0, 0)', strokePx: 2})]), imgs(withText([0, 0, 0])), {}).checks;
  assert.equal(r.textContrast.status, 'pass');
  // a gradient fill: the colour is taken from the rendered text pixels
  r = renderChecks(okObs([t({fill: 'url("#g")'})]), imgs(withText([0, 0, 90])), {}).checks;
  assert.equal(r.textContrast.detail[0].source, 'rendered');
  assert.equal(r.textContrast.status, 'pass');
  // a patterned background: 30% of the box is as dark as the text -> the 10th percentile fails
  const stripes = image(W, H, (x) => (x % 10 < 3 ? [30, 30, 30] : [255, 255, 255]));
  assert.equal(renderChecks(okObs([t()]), imgs(withText([20, 20, 20]), stripes), {}).checks.textContrast.status, 'fail');
  // small text, hidden text
  r = renderChecks(okObs([t({fontPx: 9}), t({visible: false, fontPx: 2})]), imgs(withText([20, 20, 20])), {minFontPx: 12}).checks;
  assert.equal(r.textSize.status, 'fail');
  assert.equal(r.textSize.detail.small.length, 2, 'the small run and the hidden run');
  assert.equal(r.textSize.detail.small.filter((x) => !x.visible).length, 1);
  // a one-colour image, a request, a re-render that differs, no observation
  r = renderChecks({...okObs([]), requests: ['https://cdn.example/x.woff2']}, {1: white, '1-again': white, '1-notext': white, 2: big, '2-again': white}, {}).checks;
  assert.equal(r.renders.status, 'fail');
  assert.equal(r.networkRequests.status, 'fail');
  assert.equal(r.textSize.status, 'na');
  r = renderChecks(okObs([]), {1: withText([0, 0, 0]), '1-again': withText([0, 0, 0]), 2: big, '2-again': image(W * 2, H * 2, () => [1, 2, 3])}, {}).checks;
  assert.equal(r.reproducible.status, 'fail');
  assert.equal(renderChecks({error: 'tool: x'}, {}, {}).checks.renders.status, 'error');
});

test('combine: a failed gate check fails the file; an error without a failure leaves it unjudged; non-gate checks do not count', () => {
  const s = svgStatic(svg('<text>a</text>'), {requiredText: ['b']});
  const pass = {checks: Object.fromEntries(['renders', 'networkRequests', 'reproducible', 'textSize', 'textContrast'].map((k) => [k, {status: 'pass'}]))};
  assert.equal(combine(s, pass).verdict, 'fail');
  assert.deepEqual(combine(s, pass).failed, ['textMatch']);
  assert.equal(combine(s, pass, {gate: GATE.filter((k) => k !== 'textMatch')}).verdict, 'pass');
  const err = {checks: {...pass.checks, textContrast: {status: 'error'}}};
  assert.equal(combine(svgStatic(svg('')), err).verdict, 'error');
});

test('svg-degrade: every kind parses, changes the file once, and the control keeps the content', () => {
  const src = svg('<rect width="100" height="50" fill="#eee"/><circle cx="20" cy="20" r="8" stroke="#333" stroke-width="2"/><path d="M0 0L10 10"/><text x="5" y="45">企画展示</text>');
  for (const k of KINDS) {
    const r = degrade(src, k);
    assert.ok(r.made, k);
    assert.deepEqual(parseXml(r.svg).errors, [], k);
    if (k === 'control') assert.equal(r.svg, serialize(parseXml(src).root));
    else assert.notEqual(r.svg, serialize(parseXml(src).root), k);
  }
  assert.match(degrade(src, 'text').svg, /企展展示/);
  assert.match(degrade(src, 'edge').svg, /clip-path="url\(#asc-degrade-cut\)"/);
  assert.match(degrade(src, 'style').svg, /<circle[^>]*fill:#ff1493/);
  assert.equal((degrade(src, 'decor').svg.match(/<polygon/g) ?? []).length, 5);
  assert.equal(degrade(svg('<path d="M0 0"/>'), 'text').made, false);
  assert.equal(degrade(`<svg ${NS}><g></svg>`, 'edge').made, false);
  assert.equal(degrade(`<svg ${NS}><path d="M0 0"/></svg>`, 'decor').made, false);
});

// The container render (skipped without docker or the pinned image).
const IMAGE = 'asc-1807-tools:1';
const imageId = spawnSync('docker', ['image', 'inspect', IMAGE, '--format', '{{.Id}}'], {encoding: 'utf8'}).stdout?.trim();
test('svg-layer1: renders in the tool container and judges (known good and bad files)', {skip: imageId ? false : 'docker image asc-1807-tools:1 not present'}, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'svg-l1-'));
  const write = (n, s) => { const f = path.join(dir, n); fs.writeFileSync(f, s); return f; };
  const good = write('good.svg', `<svg ${NS} viewBox="0 0 200 100"><title>告知</title><rect width="200" height="100" fill="#1d3557"/><text x="100" y="60" font-size="24" text-anchor="middle" fill="#ffffff">企画展</text></svg>`);
  const bad = write('bad.svg', `<svg ${NS} viewBox="0 0 200 100"><rect width="200" height="100" fill="#ffffff"/><image href="https://example.com/x.png" width="10" height="10"/><text x="10" y="50" font-size="6" fill="#dddddd">2031</text></svg>`);
  const r = runSvgLayer1({targets: [{id: 'good', file: good, spec: {displayWidth: 400, requiredText: ['企画展'], allowedNumbers: []}}, {id: 'bad', file: bad, spec: {displayWidth: 200, allowedNumbers: []}}, {id: 'gone', file: path.join(dir, 'none.svg'), spec: {}}], outDir: path.join(dir, 'out'), imageId});
  assert.equal(r.toolError, null);
  assert.equal(r.files.good.verdict, 'pass', JSON.stringify(r.files.good.failed));
  assert.equal(r.files.good.checks.textSize.detail.small.length, 0);
  assert.equal(r.files.bad.verdict, 'fail');
  for (const k of ['embedded', 'externalRefs', 'extraNumbers', 'altText', 'textSize', 'textContrast']) assert.ok(r.files.bad.failed.includes(k), k);
  assert.equal(r.files.bad.checks.networkRequests.status, 'fail', 'the browser asked for the image; the request was aborted and recorded');
  assert.match(r.files.bad.checks.networkRequests.detail[0], /example\.com/);
  assert.equal(r.files.gone.verdict, 'missing');
  assert.deepEqual(Object.keys(r.tools), Object.keys(toolHashes()));
  const sh = renderSheets({sheets: [{id: 's1', width: 600, rows: [{label: '1', items: [{file: good, width: 300}, {file: path.join(dir, 'none.svg'), width: 100}]}]}], outDir: path.join(dir, 'sheets'), imageId});
  assert.equal(sh.s1[1].ok && sh.s1[2].ok, true);
  assert.deepEqual(sh.s1.requests, []);
  const p1 = decodePng(fs.readFileSync(path.join(dir, 'sheets/render/s1/sheet-1.png'))), p2 = decodePng(fs.readFileSync(path.join(dir, 'sheets/render/s1/sheet-2.png')));
  assert.equal(p1.width, 600);
  assert.equal(p2.width, 1200);
  fs.rmSync(dir, {recursive: true, force: true});
});

test('#1891 plan review: alt in code and reference-style Markdown, element-scoped tokens, nested <style>, text scope and aria-hidden', () => {
  const bare = `<svg ${NS} viewBox="0 0 1 1"/>`;
  const js = "const ICON = {'在庫あり': 'img/status-in-stock.svg'};\nconst cell = (s) => `<img src=\"${ICON[s]}\" alt=\"\">`;";
  assert.equal(svgStatic(bare, {name: 'status-in-stock.svg', referrers: [js]}).checks.altText.detail.alt, 'referrer-img');
  assert.equal(svgStatic(bare, {name: 'status-in-stock.svg', referrers: ["const img = document.createElement('img'); img.src = 'img/status-in-stock.svg'; img.alt = '';"]}).checks.altText.detail.alt, 'referrer-img');
  assert.equal(svgStatic(bare, {name: 'status-in-stock.svg', referrers: ["const img = document.createElement('img'); img.src = 'img/status-in-stock.svg';"]}).checks.altText.status, 'fail');
  assert.equal(svgStatic(bare, {name: 'a-1.svg', referrers: ['![竹を運ぶ][a1]\n\n[a1]: img/a-1.svg']}).checks.altText.detail.alt, 'referrer-markdown');
  assert.equal(svgStatic(bare, {name: 'a-1.svg', referrers: ['![](img/a-1.svg)\n\n![](img/a-2.svg)\n']}).checks.altText.status, 'fail', 'empty Markdown texts only');
  const tok = {tokens: {values: {'rect@rx': ['2'], 'stroke-width': ['2']}}};
  assert.equal(svgStatic(`<svg ${NS} viewBox="0 0 24 24"><title>i</title><ellipse rx="5" ry="3"/><rect rx="2"/></svg>`, tok).checks.tokens.status, 'pass');
  assert.equal(svgStatic(`<svg ${NS} viewBox="0 0 24 24"><title>i</title><rect rx="3"/></svg>`, tok).checks.tokens.status, 'fail');
  assert.equal(svgStatic(`<svg ${NS} viewBox="0 0 24 24"><title>i</title><style>@media (min-width: 1px) { .a { stroke-width: 3 } }</style></svg>`, tok).checks.tokens.status, 'fail');
  // a required text in one <text>, with another <text> between the parts in document order
  assert.equal(svgStatic(svg('<text>干潟と</text><text>透かし</text><text>海苔の百年</text><text>干潟と海苔の百年</text>'), {requiredText: ['干潟と海苔の百年']}).checks.textMatch.status, 'pass');
  // size and contrast: an aria-hidden watermark and, with textScope "required", a decorative text are not gated
  const W = 40, H = 20, white = image(W, H, () => [255, 255, 255]), big = image(W * 2, H * 2, (x) => (x < 10 ? [0, 0, 0] : [255, 255, 255]));
  const run = (o) => ({content: '展', textContent: '展', bbox: {x: 5, y: 5, w: 20, h: 10}, fontPx: 8, weight: '400', fill: 'rgb(240, 240, 240)', stroke: 'none', strokePx: 0, opacity: 1, fillOpacity: 1, visible: true, ...o});
  const obs = (texts) => ({scales: {1: {ok: true, width: W, height: H}, 2: {ok: true, width: W * 2, height: H * 2}}, requests: [], texts});
  const imgs = {1: white, '1-again': white, '1-notext': white, 2: big, '2-again': big};
  assert.equal(renderChecks(obs([run({ariaHidden: true})]), imgs, {}).checks.textSize.status, 'na');
  // required scope: a required text that no run holds is textMatch's failure (na here); a decorative run beside a legible required one is not gated
  assert.equal(renderChecks(obs([run({content: '海', textContent: '海'})]), imgs, {textScope: 'required', requiredText: ['干潟']}).checks.textContrast.status, 'na');
  const dark = image(W, H, (x, y) => (x >= 5 && x < 25 && y >= 5 && y < 15 && (x + y) % 2 ? [20, 20, 20] : [255, 255, 255]));
  const legible = run({content: '干潟', textContent: '干潟', fontPx: 30, fill: 'rgb(20, 20, 20)'});
  const ok = renderChecks(obs([legible, run({content: '干潟', textContent: '干潟', fontPx: 30, opacity: 0.3}), run({content: '海'})]), {...imgs, 1: dark, '1-again': dark}, {textScope: 'required', requiredText: ['干潟']}).checks;
  assert.equal(ok.textSize.status, 'pass');
  assert.equal(ok.textContrast.status, 'pass', 'a light shadow copy and a light watermark do not fail the file');
  // the title split over two runs is covered by the two parts
  const parts = renderChecks(obs([run({content: '干潟', textContent: '干潟', fontPx: 30, fill: 'rgb(20, 20, 20)'}), run({content: 'と海苔', textContent: 'と海苔', fontPx: 30, fill: 'rgb(20, 20, 20)'})]), {...imgs, 1: dark, '1-again': dark}, {textScope: 'required', requiredText: ['干潟と海苔']}).checks;
  assert.equal(parts.textSize.status, 'pass');
  // the only run of a required text is hidden -> fails
  assert.equal(renderChecks(obs([run({content: '干潟', textContent: '干潟', fontPx: 30, visible: false})]), imgs, {textScope: 'required', requiredText: ['干潟']}).checks.textSize.status, 'fail');
  assert.equal(renderChecks(obs([run({content: '干潟', textContent: '干潟', fontPx: 8})]), imgs, {textScope: 'required', requiredText: ['干潟']}).checks.textSize.status, 'fail');
  // a render that failed in the tool is an error, a file that is not an SVG fails
  const bad = (kind) => renderChecks({scales: {1: {ok: false, error: 'x', kind}, 2: {ok: false, error: 'x', kind}}, requests: [], texts: []}, {}, {}).checks.renders.status;
  assert.equal(bad('tool'), 'error');
  assert.equal(bad('file'), 'fail');
  // a text that changes no pixel (white on white, no colour found for a gradient) or lies outside the image fails
  assert.equal(renderChecks(obs([run({fill: 'url("#g")', fontPx: 30})]), imgs, {}).checks.textContrast.detail[0].reason, 'the text changes no pixel');
  assert.equal(renderChecks(obs([run({bbox: {x: 100, y: 100, w: 20, h: 10}, fontPx: 30})]), imgs, {}).checks.textContrast.status, 'fail');
});
