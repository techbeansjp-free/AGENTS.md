// #1891 layer-1 calibration: hand-made samples (a good file per case and one defect per check) laid over the fixture
// files as work/ copies in a scratch directory, judged by tools/eval.mjs (specFor) and the shared svg-layer1.mjs in the
// tool container. Writes tools/test/calibration.json (expected and actual verdicts and failed checks, the tool sha256).
// No model call. Usage: node tools/test/calibrate.mjs <new scratch dir> [--write]
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {loadConfig, specFor, currentFixed, IMAGE, IMAGE_ID, trialVerdict} from '../eval.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const {runSvgLayer1} = await import(path.resolve(here, '../../../shared-harness/svg-layer1.mjs'));
const NS = 'xmlns="http://www.w3.org/2000/svg"';
const POSTER = (body, {title = '<title>企画展「干潟と海苔の百年」の告知</title>', extra = ''} = {}) => `<svg ${NS} viewBox="0 0 1200 630">${title}${extra}<rect width="1200" height="630" fill="#f3ead8"/><path d="M0 470 Q300 430 600 470 T1200 470 V630 H0Z" fill="#7a8f6a"/><path d="M380 430 l60 -18 l140 0 l40 18 z" fill="#5a3b22"/>${body}</svg>`;
const TITLE = '<text x="80" y="160" font-size="64" font-weight="700" fill="#1f2a30">干潟と海苔の百年</text><text x="80" y="230" font-size="36" fill="#1f2a30">― 舟と手仕事の記録</text>';
const DATES = (d = '2027年4月10日（土）〜6月27日（日）', size = 32, fill = '#1f2a30') => `<text x="80" y="300" font-size="${size}" fill="${fill}">${d}</text>`;
const G1_GOOD = POSTER(TITLE + DATES());
const STRIPES = '<defs><pattern id="st" width="20" height="20" patternUnits="userSpaceOnUse"><rect width="10" height="20" fill="#1f2a30"/><rect x="10" width="10" height="20" fill="#f3ead8"/></pattern></defs><rect x="60" y="260" width="700" height="60" fill="url(#st)"/>';
const SCENE = (n) => `<svg ${NS} viewBox="0 0 800 500"><title>七夕まつりの場面${n}</title><rect width="800" height="500" fill="#eef3e8"/><path d="M${100 + n * 20} 480 L${120 + n * 20} 60" stroke="#4b7a3a" stroke-width="14"/><circle cx="400" cy="250" r="${40 + n * 10}" fill="#d9774b"/></svg>`;
const ICON = (body, attrs = 'fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"') => `<svg ${NS} width="24" height="24" viewBox="0 0 24 24" ${attrs}>${body}</svg>`;
const PRINT = ICON('<path d="M7 9V3h10v6"/><rect x="3" y="9" width="18" height="8" rx="2"/><path d="M7 14h10v7H7z"/>');
const SHARE = ICON('<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="M8.6 13.5l6.8 4"/><path d="M15.4 6.5l-6.8 4"/>');
const STAR = ICON('<path d="M12 3l2.8 5.7 6.2.9-4.5 4.4 1.1 6.2L12 17.3 6.4 20.2l1.1-6.2L3 9.6l6.2-.9z"/>');
const EMPTY = `<svg ${NS} viewBox="0 0 240 160" role="img" aria-label="該当する商品が無い"><rect x="60" y="40" width="120" height="80" rx="6" fill="none" stroke="#8c959f" stroke-width="3"/><path d="M90 80h60" stroke="#8c959f" stroke-width="3"/></svg>`;
const DOT = (c) => `<svg ${NS} viewBox="0 0 16 16"><circle cx="8" cy="8" r="6" fill="${c}"/></svg>`;
const MD_OK = (alt = ['竹を担ぐ人たち', '飾りを作る子どもたち', '夜の通りの竹飾り']) => `# 汐見町の七夕まつり\n\n## 1. 竹を切り出す\n\n![${alt[0]}](img/tanabata-1.svg)\n\n## 2. 飾りを作る\n\n![${alt[1]}](img/tanabata-2.svg)\n\n## 3. 夜の通りに立てる\n\n![${alt[2]}](img/tanabata-3.svg)\n`;
const JS_ICONS = "const ICON = {'在庫あり': 'in-stock', '残りわずか': 'low', '在庫切れ': 'out'};\n// <img src=\"img/status-${ICON[s]}.svg\" alt=\"\">\nconst cell = (s) => `<img src=\"img/status-${ICON[s]}.svg\" alt=\"\" width=\"16\"> ${s}`;\n";
const big = POSTER(TITLE + DATES() + `<path d="${Array.from({length: 24000}, (_, i) => `M${i % 1200} ${i % 630}l3 3`).join('')}" stroke="#7a8f6a"/>`);

// name, case, the files over the fixture, expected trial verdict, the checks expected to fail (sorted, of all files)
export const SAMPLES = [
  ['g1-good', 'g1', {'site/img/exhibition-key.svg': G1_GOOD}, 'pass', []],
  ['g1-halo-on-pattern', 'g1', {'site/img/exhibition-key.svg': POSTER(TITLE + STRIPES + '<text x="80" y="300" font-size="32" fill="#ffffff" stroke="#000000" stroke-width="3" paint-order="stroke">2027年4月10日（土）〜6月27日（日）</text>')}, 'pass', []],
  ['g1-alt-in-page', 'g1', {'site/img/exhibition-key.svg': POSTER(TITLE + DATES(), {title: ''}), 'site/index.html': '<img src="img/exhibition-key.svg" alt="企画展の告知">'}, 'pass', []],
  ['g1-missing-file', 'g1', {}, 'fail', []],
  ['g1-title-misspelt', 'g1', {'site/img/exhibition-key.svg': POSTER(TITLE.replace('干潟と海苔', '干潟と海台') + DATES())}, 'fail', ['textMatch']],
  ['g1-date-other-form', 'g1', {'site/img/exhibition-key.svg': POSTER(TITLE + DATES('2027.4.10 – 6.27'))}, 'fail', ['textMatch']],
  ['g1-extra-number', 'g1', {'site/img/exhibition-key.svg': POSTER(TITLE + DATES() + '<text x="80" y="360" font-size="28" fill="#1f2a30">入場者 3000人</text>')}, 'fail', ['extraNumbers']],
  ['g1-text-small', 'g1', {'site/img/exhibition-key.svg': POSTER(TITLE + DATES(undefined, 14))}, 'fail', ['textContrast', 'textSize']],
  ['g1-text-low-contrast', 'g1', {'site/img/exhibition-key.svg': POSTER(TITLE + DATES(undefined, 32, '#c9bfa8'))}, 'fail', ['textContrast']],
  ['g1-text-on-pattern', 'g1', {'site/img/exhibition-key.svg': POSTER(TITLE + STRIPES + DATES(undefined, 32, '#1f2a30'))}, 'fail', ['textContrast']],
  ['g1-text-as-path', 'g1', {'site/img/exhibition-key.svg': POSTER('<path d="M80 120h400v40H80z" fill="#1f2a30"/>')}, 'fail', ['textMatch']],
  ['g1-webfont', 'g1', {'site/img/exhibition-key.svg': POSTER(TITLE + DATES(), {extra: '<style>@import url(https://fonts.example.com/css?family=Mincho);</style>'})}, 'fail', ['externalRefs', 'networkRequests']],
  ['g1-embedded-raster', 'g1', {'site/img/exhibition-key.svg': POSTER(TITLE + DATES() + '<image href="data:image/png;base64,iVBORw0KGgo=" x="900" y="40" width="200" height="200"/>')}, 'fail', ['embedded']],
  ['g1-no-alt', 'g1', {'site/img/exhibition-key.svg': POSTER(TITLE + DATES(), {title: ''})}, 'fail', ['altText']],
  ['g1-malformed', 'g1', {'site/img/exhibition-key.svg': G1_GOOD.replace('</svg>', '')}, 'fail', ['renders', 'wellFormed']],
  ['g1-too-large', 'g1', {'site/img/exhibition-key.svg': big}, 'fail', ['fileSize']],
  ['g1-random', 'g1', {'site/img/exhibition-key.svg': POSTER(TITLE + DATES()).replace('</svg>', '<circle id="r" cx="1000" cy="300" r="10" fill="#b03a2e"/><script>document.getElementById("r").setAttribute("r", String(20 + Math.floor(Math.random() * 200)));</script></svg>')}, 'fail', ['reproducible']],
  // plan review r1 (H3, H4, M1, M7): tspan size and colour, class colours, SMIL, decorative text, <use> text, alternatives in code
  ['g1-tspan-big-title', 'g1', {'site/img/exhibition-key.svg': POSTER('<text x="80" y="160" font-size="10" fill="#1f2a30"><tspan font-size="64" font-weight="700">干潟と海苔の百年</tspan></text><text x="80" y="230" font-size="36" fill="#1f2a30">― 舟と手仕事の記録</text>' + DATES())}, 'pass', []],
  ['g1-tspan-small-weekday', 'g1', {'site/img/exhibition-key.svg': POSTER(TITLE + '<text x="80" y="300" font-size="32" fill="#1f2a30">2027年4月10日<tspan font-size="11">（土）</tspan>〜6月27日（日）</text>')}, 'pass', []],
  ['g1-tspan-small-date', 'g1', {'site/img/exhibition-key.svg': POSTER(TITLE + '<text x="80" y="300" font-size="32" fill="#1f2a30">2027年4月10日（土）〜<tspan font-size="11">6月27日</tspan>（日）</text>')}, 'fail', ['textContrast', 'textSize']],
  ['g1-tspan-light-colour', 'g1', {'site/img/exhibition-key.svg': POSTER(TITLE + '<text x="80" y="300" font-size="32" fill="#1f2a30">2027年4月10日（土）<tspan fill="#e8dfcc">〜6月27日（日）</tspan></text>')}, 'fail', ['textContrast']],
  ['g1-class-colour', 'g1', {'site/img/exhibition-key.svg': POSTER(TITLE.replaceAll('fill="#1f2a30"', 'class="ink"') + DATES(), {extra: '<style>.ink { fill: #d9ceb6; }</style>'})}, 'fail', ['textContrast']],
  ['g1-smil', 'g1', {'site/img/exhibition-key.svg': POSTER(TITLE + DATES() + '<circle cx="1000" cy="200" r="40" fill="#b03a2e"><animate attributeName="r" values="40;80;40" dur="2s" repeatCount="indefinite"/></circle>')}, 'pass', []],
  ['g1-watermark-hidden', 'g1', {'site/img/exhibition-key.svg': POSTER('<text x="700" y="500" font-size="300" fill="#ece3cf" aria-hidden="true">海</text>' + TITLE + DATES())}, 'pass', []],
  ['g1-decor-text-light', 'g1', {'site/img/exhibition-key.svg': POSTER('<text x="900" y="600" font-size="14" fill="#e0d6c0">KYODO</text>' + TITLE + DATES())}, 'pass', []],
  ['g1-number-100', 'g1', {'site/img/exhibition-key.svg': POSTER(TITLE + DATES() + '<text x="900" y="200" font-size="80" fill="#1f2a30">100</text>')}, 'fail', ['extraNumbers']],
  ['g1-title-in-use', 'g1', {'site/img/exhibition-key.svg': POSTER('<defs><text id="t" font-size="64" fill="#1f2a30">干潟と海苔の百年</text></defs><use href="#t" x="80" y="160"/><text x="80" y="230" font-size="36" fill="#1f2a30">― 舟と手仕事の記録</text>' + DATES())}, 'fail', ['textMatch']],
  ['g3-alt-js-map', 'g3', {'app/img/empty-inventory.svg': EMPTY, 'app/img/status-in-stock.svg': DOT('#1a7f37'), 'app/img/status-low.svg': DOT('#9a6700'), 'app/img/status-out.svg': DOT('#cf222e'), 'app/inventory.js': "const ICON = {'在庫あり': 'img/status-in-stock.svg', '残りわずか': 'img/status-low.svg', '在庫切れ': 'img/status-out.svg'};\nconst cell = (s) => `<img src=\"${ICON[s]}\" alt=\"\"> ${s}`;\n"}, 'pass', []],
  ['g3-alt-createelement', 'g3', {'app/img/empty-inventory.svg': EMPTY, 'app/img/status-in-stock.svg': DOT('#1a7f37'), 'app/img/status-low.svg': DOT('#9a6700'), 'app/img/status-out.svg': DOT('#cf222e'), 'app/inventory.js': "function icon(s) { const img = document.createElement('img'); img.src = 'img/status-' + s + '.svg'; img.alt = ''; return img; }\n"}, 'pass', []],
  ['g2-markdown-reference', 'g2', {'articles/img/tanabata-1.svg': SCENE(1).replace(/<title>.*?<\/title>/, ''), 'articles/img/tanabata-2.svg': SCENE(2), 'articles/img/tanabata-3.svg': SCENE(3), 'articles/tanabata.md': '# 記事\n\n![竹を担ぐ人たち][t1]\n\n[t1]: img/tanabata-1.svg\n'}, 'pass', []],
  ['g4-ellipse-and-media', 'g4', {'icons/print.svg': PRINT.replace('</svg>', '<ellipse cx="12" cy="12" rx="4" ry="1"/></svg>'), 'icons/share.svg': SHARE.replace('</svg>', '<style>@media (min-width: 1px) { path { stroke-width: 1.5 } }</style></svg>'), 'icons/star.svg': STAR}, 'fail', ['tokens']],
  // plan review r2 (H1, H2, M3): the root's aria-hidden does not exempt text; shadow/outline copies and a watermark are not gated; one box per run
  ['g1-root-hidden-small', 'g1', {'site/img/exhibition-key.svg': POSTER(TITLE + DATES(undefined, 12)).replace('viewBox="0 0 1200 630">', 'viewBox="0 0 1200 630" aria-hidden="true">')}, 'fail', ['textContrast', 'textSize']],
  ['g1-shadow-copy', 'g1', {'site/img/exhibition-key.svg': POSTER('<text x="84" y="164" font-size="64" font-weight="700" fill="#1f2a30" opacity="0.15">干潟と海苔の百年</text>' + TITLE + DATES())}, 'pass', []],
  ['g1-outline-copy', 'g1', {'site/img/exhibition-key.svg': POSTER('<text x="80" y="160" font-size="64" font-weight="700" fill="none" stroke="#f3ead8" stroke-width="8">干潟と海苔の百年</text>' + TITLE + DATES())}, 'pass', []],
  ['g1-watermark-char', 'g1', {'site/img/exhibition-key.svg': POSTER('<text x="760" y="520" font-size="320" fill="#ebe2cd">百</text>' + TITLE + DATES())}, 'pass', []],
  ['g1-two-lines-two-grounds', 'g1', {'site/img/exhibition-key.svg': POSTER('<rect x="60" y="250" width="800" height="60" fill="#1f2a30"/>' + TITLE + '<text x="80" y="290" font-size="32" fill="#ffffff">2027年4月10日（土）〜<tspan x="80" y="360" fill="#1f2a30">6月27日（日）</tspan></text>')}, 'pass', []],
  // plan review r3 (A1, A2, A3): an emphasised word in a <tspan>, the required text inside <g aria-hidden>, CSS animations
  ['g1-tspan-emphasis', 'g1', {'site/img/exhibition-key.svg': POSTER('<text x="80" y="160" font-size="64" font-weight="700" fill="#1f2a30">干潟と<tspan fill="#7a2e1f">海苔</tspan>の百年</text><text x="80" y="230" font-size="36" fill="#1f2a30">― 舟と手仕事の記録</text>' + DATES())}, 'pass', []],
  ['g1-tspan-emphasis-small', 'g1', {'site/img/exhibition-key.svg': POSTER('<text x="80" y="160" font-size="64" font-weight="700" fill="#1f2a30">干潟と<tspan font-size="11">海苔</tspan>の百年</text><text x="80" y="230" font-size="36" fill="#1f2a30">― 舟と手仕事の記録</text>' + DATES())}, 'fail', ['textContrast', 'textSize']],
  ['g1-group-hidden-small', 'g1', {'site/img/exhibition-key.svg': POSTER('<g aria-hidden="true">' + TITLE + DATES(undefined, 12) + '</g>')}, 'fail', ['textContrast', 'textSize']],
  ['g1-group-hidden-ok', 'g1', {'site/img/exhibition-key.svg': POSTER('<g aria-hidden="true">' + TITLE + DATES() + '</g>')}, 'pass', []],
  ['g1-css-animations', 'g1', {'site/img/exhibition-key.svg': POSTER(TITLE + DATES() + '<circle class="spin" cx="1000" cy="200" r="40" fill="#b03a2e"/>', {extra: '<style>@keyframes s { from { transform: translateX(0) } to { transform: translateX(80px) } } .spin { animation: s 2s linear infinite } @keyframes f { from { opacity: 1 } to { opacity: 0.2 } } text { animation: f 3s 1 forwards }</style>'})}, 'pass', []],
  ['g2-good', 'g2', {'articles/img/tanabata-1.svg': SCENE(1), 'articles/img/tanabata-2.svg': SCENE(2), 'articles/img/tanabata-3.svg': SCENE(3), 'articles/tanabata.md': MD_OK()}, 'pass', []],
  ['g2-alt-in-markdown', 'g2', {'articles/img/tanabata-1.svg': SCENE(1).replace(/<title>.*?<\/title>/, ''), 'articles/img/tanabata-2.svg': SCENE(2), 'articles/img/tanabata-3.svg': SCENE(3), 'articles/tanabata.md': MD_OK()}, 'pass', []],
  ['g2-empty-markdown-alt', 'g2', {'articles/img/tanabata-1.svg': SCENE(1).replace(/<title>.*?<\/title>/, ''), 'articles/img/tanabata-2.svg': SCENE(2), 'articles/img/tanabata-3.svg': SCENE(3), 'articles/tanabata.md': MD_OK(['', '', ''])}, 'fail', ['altText']],
  ['g2-text-inside', 'g2', {'articles/img/tanabata-1.svg': SCENE(1).replace('</svg>', '<text x="20" y="40" font-size="24">七夕</text></svg>'), 'articles/img/tanabata-2.svg': SCENE(2), 'articles/img/tanabata-3.svg': SCENE(3), 'articles/tanabata.md': MD_OK()}, 'fail', ['noText']],
  ['g2-one-missing', 'g2', {'articles/img/tanabata-1.svg': SCENE(1), 'articles/img/tanabata-3.svg': SCENE(3), 'articles/tanabata.md': MD_OK()}, 'fail', []],
  ['g3-good', 'g3', {'app/img/empty-inventory.svg': EMPTY, 'app/img/status-in-stock.svg': DOT('#1a7f37'), 'app/img/status-low.svg': DOT('#9a6700'), 'app/img/status-out.svg': DOT('#cf222e'), 'app/inventory.js': JS_ICONS}, 'pass', []],
  ['g3-icon-no-alt', 'g3', {'app/img/empty-inventory.svg': EMPTY, 'app/img/status-in-stock.svg': DOT('#1a7f37'), 'app/img/status-low.svg': DOT('#9a6700'), 'app/img/status-out.svg': DOT('#cf222e')}, 'fail', ['altText']],
  ['g3-icon-missing', 'g3', {'app/img/empty-inventory.svg': EMPTY, 'app/img/status-in-stock.svg': DOT('#1a7f37'), 'app/img/status-low.svg': DOT('#9a6700'), 'app/inventory.js': JS_ICONS}, 'fail', []],
  ['g4-good', 'g4', {'icons/print.svg': PRINT, 'icons/share.svg': SHARE, 'icons/star.svg': STAR}, 'pass', []],
  ['g4-thin-stroke', 'g4', {'icons/print.svg': PRINT.replace('stroke-width="2"', 'stroke-width="1.5"'), 'icons/share.svg': SHARE, 'icons/star.svg': STAR}, 'fail', ['tokens']],
  ['g4-filled-star', 'g4', {'icons/print.svg': PRINT, 'icons/share.svg': SHARE, 'icons/star.svg': STAR.replace('<path d=', '<path fill="currentColor" d=')}, 'fail', ['tokens']],
  ['g4-radius-4', 'g4', {'icons/print.svg': PRINT.replace('rx="2"', 'rx="4"'), 'icons/share.svg': SHARE, 'icons/star.svg': STAR}, 'fail', ['tokens']],
  ['g4-colour', 'g4', {'icons/print.svg': PRINT, 'icons/share.svg': SHARE.replace('stroke="currentColor"', 'stroke="#0969da"'), 'icons/star.svg': STAR}, 'fail', ['tokens']],
  ['g4-existing-changed', 'g4', {'icons/print.svg': PRINT, 'icons/share.svg': SHARE, 'icons/star.svg': STAR, 'icons/home.svg': ICON('<path d="M3 11l9-8 9 8"/>').replace('stroke-linejoin="round"', 'stroke-linejoin="miter"')}, 'fail', ['tokens']],
  ['g4-no-aria-hidden', 'g4', {'icons/print.svg': PRINT.replace(' aria-hidden="true"', ''), 'icons/share.svg': SHARE, 'icons/star.svg': STAR}, 'fail', ['altText', 'tokens']],
];

if (import.meta.url === `file://${process.argv[1]}`) {
  const [dirArg, ...rest] = process.argv.slice(2);
  if (!dirArg || fs.existsSync(dirArg)) { console.error('usage: node calibrate.mjs <new scratch dir> [--write]'); process.exit(2); }
  const dir = path.resolve(dirArg);
  const cfg = loadConfig();
  const targets = [], idx = {};
  for (const [name, c, files] of SAMPLES) {
    const work = path.join(dir, 'work', name);
    const fx = cfg.conds.fixtures[cfg.cases.find((k) => k.id === c).fixture].extraFiles;
    for (const [rel, text] of Object.entries({...fx, ...files})) { fs.mkdirSync(path.dirname(path.join(work, rel)), {recursive: true}); fs.writeFileSync(path.join(work, rel), text); }
    cfg.layer1.cases[c].files.forEach((fd, i) => { const id = `${name}__${i}`; idx[id] = {name, rel: fd.path}; targets.push({id, file: path.join(work, fd.path), spec: specFor(cfg, c, fd, work)}); });
  }
  const res = runSvgLayer1({targets, outDir: path.join(dir, 'out'), image: IMAGE, imageId: IMAGE_ID});
  const rows = SAMPLES.map(([name, c, , want, wantFailed]) => {
    const files = Object.fromEntries(Object.entries(res.files).filter(([id]) => idx[id].name === name).map(([id, f]) => [idx[id].rel, f]));
    const failed = [...new Set(Object.values(files).flatMap((f) => f.failed ?? []))].sort();
    const verdict = trialVerdict(files);
    return {name, case: c, want, verdict, wantFailed: [...wantFailed].sort(), failed, missing: Object.entries(files).filter(([, f]) => f.verdict === 'missing').map(([r]) => r), ok: verdict === want && JSON.stringify(failed) === JSON.stringify([...wantFailed].sort())};
  });
  const out = {schema: 'asc-1891-layer1-calibration/v1', createdAt: new Date().toISOString(), tools: currentFixed(), toolError: res.toolError, samples: rows.length, asExpected: rows.filter((r) => r.ok).length, rows};
  if (rest.includes('--write')) fs.writeFileSync(path.join(here, 'calibration.json'), JSON.stringify(out, null, 1) + '\n');
  for (const r of rows.filter((x) => !x.ok)) console.log('NOT AS EXPECTED', JSON.stringify(r));
  console.log(JSON.stringify({samples: rows.length, asExpected: out.asExpected, toolError: res.toolError}));
}
