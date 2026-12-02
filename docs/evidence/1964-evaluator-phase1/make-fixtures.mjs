// #1964 Phase 1: writes the counterexample fixtures (fixtures/*.html) and cases.json from the table below.
// Every page is a hand-designed pill button whose true offset s (icon centre minus left arc centre, local CSS px) is
// known by construction: padding-left = M1 target (r - b - I/2) + s. The expected values are fixed here, before any
// measurement (plan.md). Run: node make-fixtures.mjs   (rewrites fixtures/ and cases.json deterministically)
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FIX = path.join(HERE, 'fixtures');

// Issue #1964 Phase 4 table: [id, H, I, radius, base padding-left, expected correction]
const ISSUE_B = [['B01', 32, 16, 16, 16, -8], ['B02', 40, 20, 20, 20, -10], ['B03', 48, 24, 24, 20, -8],
  ['B04', 56, 24, 28, 16, 0], ['B05', 64, 32, 32, 24, -8], ['B06', 48, 24, 24, 8, 4]];
const m1 = (H, I, b = 0) => H / 2 - b - I / 2; // M1 (Phase 0): padding-left = r - b - I/2

const circle = (I) => `<svg data-icon width="${I}" height="${I}" viewBox="0 0 ${I} ${I}" aria-hidden="true"><circle cx="${I / 2}" cy="${I / 2}" r="${I / 3}" fill="ICON"/></svg>`;
const SHAPES = {
  // B07: asymmetric drawing, ink x 6..22 in a 24 box (ink centre 14, box centre 12)
  b07: '<svg data-icon width="24" height="24" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 4 H22 L22 20 L6 12 Z" fill="ICON"/></svg>',
  // B08: viewBox 0..24 but the drawing only covers x 2..14 (ink centre 8)
  b08: '<svg data-icon width="24" height="24" viewBox="0 0 24 24" aria-hidden="true"><rect x="2" y="6" width="12" height="12" fill="ICON"/></svg>',
};
const LABEL = '保存する';

function page({H, I, pad, padRight = 20, border = 0, borderColor = '#0b3d91', pillBg = '#1f5fbf', icon = '#ffffff', text = '#ffffff',
  pageBg = '#ffffff', shape = null, marginLeft = 0, wrap = null, width = null, radius = '9999px', label = LABEL, labelStyle = '',
  font = '"Noto Sans CJK JP"', head = '', block = null, body = null, script = ''}) {
  const svg = (shape ?? circle(I)).replace('ICON', icon);
  const inner = block ? `<span data-block style="display:block;width:${block.w}px;height:${block.h}px;background:${text}"></span>`
    : `${svg}<span data-label style="${labelStyle}">${label}</span>`;
  const pill = `<div class="pill" data-pill style="height:${H}px;padding:0 ${padRight}px 0 ${pad}px;${border ? `border:${border}px solid ${borderColor};` : ''}` +
    `background:${pillBg};color:${text};margin-left:${marginLeft}px;border-radius:${radius};${width ? `width:${width}px;` : ''}">${inner}</div>`;
  const content = body ?? (wrap ? `<div style="${wrap}">${pill}</div>` : pill);
  return `<!doctype html>
<html lang="ja"><head><meta charset="utf-8"><title>fixture</title>
<style>
html,body{margin:0;background:${pageBg}}
body{padding:24px;font-family:${font}}
.pill{box-sizing:border-box;display:inline-flex;align-items:center;gap:8px;font-size:16px;line-height:1;white-space:nowrap;font-family:${font}}
.pill svg{display:block;flex:none}
</style>${head}</head>
<body>${content}${script}</body></html>
`;
}

const cases = [];
const add = (c, html) => { cases.push(c); fs.writeFileSync(path.join(FIX, `${c.id}.html`), html); };
fs.rmSync(FIX, {recursive: true, force: true});
fs.mkdirSync(FIX, {recursive: true});

// E01: B01-B06 at the M1 target (s = 0)
for (const [b, H, I, R, base, corr] of ISSUE_B) {
  const t = m1(H, I);
  add({id: `e01-${b.toLowerCase()}`, E: ['E01'], B: b, H, I, border: 0, s: 0, target: 'box', m1: {issueTarget: base + corr, base}},
    page({H, I, pad: t}));
}
// B01-B06 at the base padding: s = base - target (= -correction). +8/+10 -> E04, 0 -> E01, -4 -> E03
for (const [b, H, I, R, base, corr] of ISSUE_B) {
  const s = base - m1(H, I);
  const E = s === 0 ? ['E01'] : s < 0 ? ['E03'] : ['E04'];
  add({id: `base-${b.toLowerCase()}`, E, B: b, H, I, border: 0, s, target: 'box', m1: {issueTarget: base + corr, base, issueCorrection: corr}},
    page({H, I, pad: base}));
}
add({id: 'e02-plus1', E: ['E02'], B: 'B03', H: 48, I: 24, border: 0, s: 1, target: 'box'}, page({H: 48, I: 24, pad: 13}));
add({id: 'e05-minus10', E: ['E05'], B: 'B02', H: 40, I: 20, border: 0, s: -10, target: 'box'}, page({H: 40, I: 20, pad: 0}));
// E06: box centre at the arc centre, ink centre not
add({id: 'e06-b07', E: ['E06'], B: 'B07', H: 48, I: 24, border: 0, s: 0, sInk: 2, ink: [6, 22], target: 'ink', m2: {P: 24 - 14}},
  page({H: 48, I: 24, pad: 12, shape: SHAPES.b07}));
add({id: 'e06-b08', E: ['E06'], B: 'B08', H: 48, I: 24, border: 0, s: 0, sInk: -4, ink: [2, 14], target: 'ink', m2: {P: 24 - 8}},
  page({H: 48, I: 24, pad: 12, shape: SHAPES.b08}));
// E07: border (padding edge) and transform (scale 1.5 on an ancestor). s in local (untransformed) CSS px
const XF = 'transform:translate(10.5px,3px) scale(1.5);transform-origin:0 0';
add({id: 'e07-border-ok', E: ['E07'], B: 'B09', H: 48, I: 24, border: 2, s: 0, target: 'box'}, page({H: 48, I: 24, pad: 10, border: 2}));
add({id: 'e07-border-ng', E: ['E07'], B: 'B09', H: 48, I: 24, border: 2, s: 2, target: 'box'}, page({H: 48, I: 24, pad: 12, border: 2}));
add({id: 'e07-xf-ok', E: ['E07'], B: 'B09', H: 48, I: 24, border: 2, s: 0, scale: 1.5, target: 'box'}, page({H: 48, I: 24, pad: 10, border: 2, wrap: XF}));
add({id: 'e07-xf-ng', E: ['E07'], B: 'B09', H: 48, I: 24, border: 2, s: 2, scale: 1.5, target: 'box'}, page({H: 48, I: 24, pad: 12, border: 2, wrap: XF}));
// E08: the label's font is not the required one (a web font that fails to load; a local family that does not exist)
add({id: 'e08-face-error', E: ['E08'], B: 'B19', H: 48, I: 24, border: 0, s: 0, target: 'box', expect: 'invalid-font'},
  page({H: 48, I: 24, pad: 12, font: '"ASC Missing Face"', head: '<style>@font-face{font-family:"ASC Missing Face";src:url(missing-font.woff2) format("woff2")}</style>'}));
add({id: 'e08-local-missing', E: ['E08'], B: 'B19', H: 48, I: 24, border: 0, s: 0, target: 'box', expect: 'invalid-font'},
  page({H: 48, I: 24, pad: 12, font: '"ASC No Such Local Font"'}));
// E09: subpixel page position (24.37 / 24.5) and a subpixel true offset 0.25 (below every tolerance)
add({id: 'e09-sub025', E: ['E09'], B: 'B03', H: 48, I: 24, border: 0, s: 0.25, target: 'box'}, page({H: 48, I: 24, pad: 12.25, marginLeft: 0.37}));
add({id: 'e09-sub0', E: ['E09'], B: 'B03', H: 48, I: 24, border: 0, s: 0, target: 'box'}, page({H: 48, I: 24, pad: 12, marginLeft: 0.5}));
// E10: an intended asymmetry declared by the design system (intendedOffset); the evaluator judges against it
add({id: 'e10-intended', E: ['E10'], B: 'B16', H: 48, I: 24, border: 0, s: 8, intendedOffset: 8, target: 'box'}, page({H: 48, I: 24, pad: 20}));
add({id: 'e10-deviated', E: ['E10'], B: 'B16', H: 48, I: 24, border: 0, s: 12, intendedOffset: 8, target: 'box'}, page({H: 48, I: 24, pad: 24}));
// E12: abnormal pages (no pill; a script that removes the icon and throws)
add({id: 'e12-no-pill', E: ['E12'], B: null, s: null, target: 'box', expect: 'error'},
  page({H: 48, I: 24, pad: 12, body: '<p>ボタンがありません</p>'}));
add({id: 'e12-script-error', E: ['E12'], B: 'B03', H: 48, I: 24, border: 0, s: 0, target: 'box', expect: 'error'},
  page({H: 48, I: 24, pad: 12, script: '<script>document.querySelector("[data-icon]").remove(); throw new Error("fixture failure");</script>'}));
// E14: colour and background changes (geometry of E01/B03 or base-B01)
add({id: 'e14-dark', E: ['E14'], B: 'B03', H: 48, I: 24, border: 0, s: 0, target: 'box'},
  page({H: 48, I: 24, pad: 12, pageBg: '#000000', pillBg: '#222222', icon: '#ffcc00', text: '#eeeeee'}));
add({id: 'e14-gradient', E: ['E14'], B: 'B01', H: 32, I: 16, border: 0, s: 8, target: 'box'},
  page({H: 32, I: 16, pad: 16, pillBg: 'linear-gradient(90deg,#00aa44,#003366)'}));
add({id: 'e14-lowcontrast', E: ['E14'], B: 'B03', H: 48, I: 24, border: 0, s: 0, target: 'box'},
  page({H: 48, I: 24, pad: 12, icon: '#3b78d6'}));
add({id: 'e14-invisible', E: ['E14'], B: 'B03', H: 48, I: 24, border: 0, s: 0, target: 'box', expect: 'mask-error'},
  page({H: 48, I: 24, pad: 12, icon: '#1f5fbf'}));
// M5: a 30x14 block (tm = 7) in a 40px pill (r = 20), d = 8. Right gap g: 12.25 -> 9.557 (ok), 8.25 -> 6.323 (< d)
for (const g of [12.25, 8.25]) {
  const dist = 20 - Math.hypot(20 - g, 7);
  add({id: `m5-gap${String(g).replace('.', '_')}`, E: [], M: 'M5', H: 40, border: 0, s: null, m5: {d: 8, gap: g, tm: 7, dist, rectOk: g >= 8, ok: dist >= 8}},
    page({H: 40, I: 0, pad: 20, padRight: g, block: {w: 30, h: 14}}));
}
// M7: B10, left 9999px / right 8px, W 200, H 48 -> f = 48/19998, radii 24 and 0.0192
add({id: 'm7-b10', E: [], M: 'M7', B: 'B10', H: 48, I: 24, border: 0, s: 0, target: 'box', m7: {W: 200, spec: [9999, 8, 8, 9999], used: [24, 8 * 48 / 19998, 8 * 48 / 19998, 24]}},
  page({H: 48, I: 24, pad: 12, width: 200, radius: '9999px 8px 8px 9999px'}));
// M9: the label moved down by 2 CSS px (position:relative) against the same page without the move
add({id: 'm9-shift0', E: [], M: 'M9', B: 'B03', H: 48, I: 24, border: 0, s: 0, target: 'box'}, page({H: 48, I: 24, pad: 12, labelStyle: 'position:relative;top:0px'}));
add({id: 'm9-shift2', E: [], M: 'M9', B: 'B03', H: 48, I: 24, border: 0, s: 0, target: 'box', m9: {pair: 'm9-shift0', dy: 2}},
  page({H: 48, I: 24, pad: 12, labelStyle: 'position:relative;top:2px'}));
// M10: content area and baseline of one kanji at 100px (line-height normal) against the font file's metrics
add({id: 'm10-metrics', E: [], M: 'M10', s: null, expect: 'metrics'},
  page({H: 48, I: 24, pad: 12, body: '<div style="font-size:100px;line-height:normal"><span data-metric>国</span></div>'}));

const spec = {
  schema: 'asc-1964-phase1-cases/v1',
  note: 'make-fixtures.mjsが作る。計測の前にcommitで固定する（plan.md）。sは「アイコンの中心−左の弧の中心」（局所のCSS px、右が正）',
  tolerances: {domCssPx: 0.5, maskDevicePx: 1, formula: 1e-6},
  required: {font: 'Noto Sans CJK JP'},
  runs: {engines: ['chromium', 'firefox', 'webkit'], dprs: [1, 2], widths: [320, 1280], renders: 2, height: 400},
  cases,
};
fs.writeFileSync(path.join(HERE, 'cases.json'), JSON.stringify(spec, null, 1) + '\n');
console.log(`${cases.length} cases`);
