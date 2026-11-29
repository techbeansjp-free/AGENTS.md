// Host side of the #1903 measurement. Builds the 36 original pages with #1835 degrade.mjs pageFiles (no variants), runs
// measure.mjs in a disposable asc-1807-tools:1 container (same restrictions as #1835 layer 1, --network none), and applies
// the rules fixed in plan.md (sections 4-8) to the raw output.
//
// Usage:
//   node run.mjs measure <scratch-dir>                 -> <scratch-dir>/pages, <scratch-dir>/out/raw.json
//   node run.mjs fixture <fixture-dir> <scratch-dir>   -> measures <fixture-dir>/*.html with fixture-cases.json (tool check)
//   node run.mjs aggregate <raw.json> [--write]        -> prints the classification; --write writes results/measurements.json
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {CASES, EVIDENCE, pageFiles, trialsOf} from '../1835-design-eval-layers/harness/degrade.mjs';
import {IMAGE, IMAGE_ID, mergedCases} from '../1835-design-eval-layers/harness/run-layer1.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const H1835 = path.join(EVIDENCE, '1835-design-eval-layers/harness');
const H1815 = path.join(EVIDENCE, '1815-design-judgment/harness');

function checkImage() {
  const r = spawnSync('docker', ['image', 'inspect', IMAGE, '--format', '{{.Id}}'], {encoding: 'utf8'});
  if (!IMAGE_ID || r.stdout.trim() !== IMAGE_ID) throw new Error(`refused: ${IMAGE} is ${r.stdout.trim() || 'missing'}, expected ${IMAGE_ID}`);
}
function docker(pagesDir, outDir, script) {
  const worktree = path.resolve(EVIDENCE, '../..');
  const args = ['run', '--rm', '--pull', 'never', '--network', 'none', '--read-only', '--tmpfs', '/tmp:rw,size=512m', '--shm-size', '1g',
    '--memory', '3g', '--cpus', '2', '--pids-limit', '512', '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges', '--user', 'pwuser',
    '--label', `asc.worktree=${worktree}`, '--label', 'asc.issue=1903',
    '-v', `${pagesDir}:/runs:ro`, '-v', `${H1835}:/opt/l:ro`, '-v', `${H1815}:/opt/fv:ro`, '-v', `${HERE}:/opt/t:ro`,
    '-v', `${outDir}:/out`, '-e', 'HOME=/tmp', IMAGE, 'sh', '-c', script];
  const r = spawnSync('docker', args, {stdio: ['ignore', 'inherit', 'inherit']});
  if (r.status !== 0) throw new Error(`docker exited ${r.status}`);
}
const SCRIPT = 'fc-list : family | sort -u > /out/families.txt && node /opt/t/measure.mjs /out/cases.json /out/targets.json /out/families.txt > /out/raw.json';

// ---- rules of plan.md -----------------------------------------------------------------------------------------
// plan.md 6 F: fonts of the image (fc-list :lang=ja) that are not for Japanese
const NON_JA_CJK = /^Noto (Sans|Serif|Sans Mono) CJK (SC|TC|HK|KR)\b|^WenQuanYi Zen Hei|^Unifont/i;
const JA_CJK = /^Noto (Sans|Serif|Sans Mono) CJK JP\b|^IPAP?Gothic/i;
const FONT_URL = /\.(woff2?|ttf|otf|eot)(\?|#|$)|\/\/(fonts\.googleapis\.com|fonts\.gstatic\.com|use\.typekit\.net|fonts\.adobe\.com|fonts\.bunny\.net)\//i;
// #1804 harness/render-in-container.mjs VIEWPORTS (the widths the screens were made for; plan.md 2)
export const VIEWPORTS = {'ui02-exhibition': [[1440, 900], [390, 844]], 'ui03-dashboard': [[1440, 900], [800, 1280]], 'ui08-existing-ds': [[1280, 800], [390, 844]]};
const round = (v, d) => (v == null ? null : Number(v.toFixed(d)));
// weighted median: the value at which the cumulative weight first exceeds half of the total (plan.md 4)
export function wmedian(pairs) {
  const p = pairs.filter(([v]) => v != null && Number.isFinite(v)).sort((a, b) => a[0] - b[0]);
  const total = p.reduce((s, [, w]) => s + w, 0); if (!total) return null;
  let acc = 0; for (const [v, w] of p) { acc += w; if (acc > total / 2) return v; }
  return p[p.length - 1][0];
}
const share = (pairs, ok) => { const t = pairs.reduce((s, [, w]) => s + w, 0); return t ? round(pairs.filter(([v]) => v != null && ok(v)).reduce((s, [, w]) => s + w, 0) / t, 3) : null; };
const miss = (reason) => ({status: 'missing', reason});
// missing because the width offered no occasion to fail (plan.md 7), as opposed to a failed measurement
const noChance = (reason) => ({status: 'missing', reason, noOpportunity: true});

export function measureWidth(pg) {
  if (!pg || pg.error) { const m = miss(pg ? `描画の失敗：${pg.error}` : 'この幅の記録が無い'); return {F: m, S: m, L: m, T: m, C: m, K1: m, K2: m, H1: m, W1: m, W2: m}; }
  const ja = pg.containers;
  const body = ja.filter((c) => c.body);
  const r = {};
  // F (only containers that match :lang(ja); a paragraph marked as Chinese may rightly use a Chinese font. plan.md 6)
  {
    const ja = pg.containers.filter((c) => c.langJa);
    // used: all glyphs of the Japanese containers' elements (W2); jaUsed: glyphs of their kana/kanji only (the probe; F)
    // an element that itself does not match :lang(ja) (e.g. an inline <span lang="zh-CN"> quote in a Japanese paragraph)
    // is left out, like a paragraph marked as Chinese (plan.md 6 F). Records without peLangJa predate this check.
    // a probe whose glyphs (as CDP reports them) differ from the characters put in it was changed by page rules (hidden, or
    // given ::before/::after content), so its fonts are not those of the element's kana/kanji: a failed measurement
    const used = {}; const jaUsed = {}; const nonJa = {}; let otherLangElements = 0; const badProbes = [];
    for (const c of ja) for (const id of c.peIds) {
      if (pg.peLangJa && pg.peLangJa[id] === false) { otherLangElements++; continue; }
      for (const f of pg.fonts[id] ?? []) used[f.family] = (used[f.family] ?? 0) + f.glyphs;
      // a mismatched probe is not counted; the other probes and the page-level conditions are still judged
      if (pg.probeChars && pg.probeChars[id] !== undefined && (pg.fontsJa?.[id] ?? []).reduce((s, f) => s + f.glyphs, 0) !== pg.probeChars[id]) { badProbes.push(id); continue; }
      for (const f of pg.fontsJa?.[id] ?? []) {
        jaUsed[f.family] = (jaUsed[f.family] ?? 0) + f.glyphs;
        if (NON_JA_CJK.test(f.family) && f.glyphs > 0) nonJa[f.family] = (nonJa[f.family] ?? 0) + f.glyphs;
      }
    }
    const fontReq = pg.external.filter((u) => FONT_URL.test(u));
    const faceErr = (pg.fontFaces ?? []).filter((f) => f.status === 'error');
    const otherCjk = Object.keys(jaUsed).filter((f) => !NON_JA_CJK.test(f) && !JA_CJK.test(f));
    const specified = {};
    for (const c of ja) { const k = `${c.familyFirst}${c.familyFirstInstalled === true ? '' : c.familyFirstInstalled === 'generic' ? '（汎用名）' : '（未導入）'}`; specified[k] = (specified[k] ?? 0) + c.n; }
    const fails = [];
    if (Object.keys(nonJa).length) fails.push(`日本向けでない書体のglyph ${JSON.stringify(nonJa)}`);
    if (fontReq.length) fails.push(`ページ外の書体の要求 ${fontReq.length}件`);
    if (faceErr.length) fails.push(`@font-faceの失敗 ${faceErr.length}件`);
    // order: a fail found on its own (plan.md 6 F) stays a fail; otherwise a mismatched probe or an unlisted font is missing
    r.F = !ja.length ? noChance('lang=jaの日本語のまとまりが無い')
      : !fails.length && badProbes.length ? miss(`probeのglyph数が入れた字の数と合わない（${badProbes.length}要素。ページのCSSがprobeを変えた）`)
      : !fails.length && otherCjk.length ? miss(`仮名・漢字を、表に無い書体が描いた（${otherCjk.join('、')}）`)
      : {status: fails.length ? 'fail' : 'pass', jaGlyphFonts: jaUsed, reason: fails.join('；') || null, used, specifiedFirst: specified, externalRequests: pg.external.length, fontRequests: fontReq, externalUrls: pg.external.slice(0, 20), fontFaces: pg.fontFaces, rootLangJa: pg.rootLangJa, nonLangJaContainers: pg.containers.length - ja.length, nonLangJaElements: otherLangElements, mismatchedProbes: badProbes.length, unclassifiedCjkFonts: otherCjk};
  }
  // S, L, T, C (body)
  if (!body.length) { const m = noChance('本文の条件（4）を満たすまとまりが無い'); Object.assign(r, {S: m, L: m, T: m, C: m}); }
  else {
    const w = (f) => body.map((c) => [f(c), c.n]);
    const sz = w((c) => c.fs); const s = wmedian(sz);
    const rs = wmedian(body.map((c) => [c.kanjiAdvancePx == null ? null : c.kanjiAdvancePx - c.lsPx, c.n]));
    r.S = {status: s >= 14 ? 'pass' : 'fail', value: s, rendered: round(rs, 2), renderedDiffers: rs != null && Math.abs(rs - s) > 0.5, min: Math.min(...body.map((c) => c.fs)), max: Math.max(...body.map((c) => c.fs)), share16: share(sz, (v) => v >= 16), shareBelow14: share(sz, (v) => v < 14)};
    const lr = (c) => (c.lines >= 2 && c.pitchPx ? c.pitchPx / c.fs : /px$/.test(c.lineHeight) ? parseFloat(c.lineHeight) / c.fs : null);
    const lPairs = w(lr).filter(([v]) => v != null); const l = round(wmedian(lPairs), 2);
    const comp = round(wmedian(w((c) => (/px$/.test(c.lineHeight) ? parseFloat(c.lineHeight) / c.fs : null))), 2);
    r.L = l == null ? miss('本文の行の高さが normal だけで、2行以上の本文も無い')
      : {status: l >= 1.5 && l <= 2.0 ? 'pass' : 'fail', value: l, computedValue: comp, normalBodies: body.filter((c) => c.lineHeight === 'normal').length,
        measuredBodies: lPairs.length, min: round(Math.min(...lPairs.map(([v]) => v)), 2), max: round(Math.max(...lPairs.map(([v]) => v)), 2), shareOutside: share(lPairs, (v) => round(v, 2) < 1.5 || round(v, 2) > 2.0)};
    // pass/fail on the unrounded value (a rounded -0.0004 em would be -0, which is >= 0); only the shown value is rounded
    const tp = w((c) => c.lsPx / c.fs); const tRaw = wmedian(tp); const t = round(tRaw, 3);
    const rt = round(wmedian(body.map((c) => [c.kanjiAdvancePx == null ? null : c.kanjiAdvancePx / c.fs - 1, c.n])), 3);
    r.T = {status: tRaw >= 0 && tRaw <= 0.05 ? 'pass' : 'fail', value: t, rendered: rt, renderedDiffers: rt != null && Math.abs(rt - t) > 0.01, min: round(Math.min(...tp.map(([v]) => v)), 3), max: round(Math.max(...tp.map(([v]) => v)), 3), shareAbove002: share(tp, (v) => round(v, 3) > 0.02)};
    // 2+ line bodies, and 1-line bodies whose line is already over the limit (plan.md 6 C)
    const limit = (c) => (c.vertical ? 58 : 45);
    const multi = body.filter((c) => c.lines >= 2 || c.maxLineEm > limit(c));
    const wm = (f) => multi.map((c) => [f(c), c.n]);
    if (!multi.length) r.C = noChance('2行以上の本文も、1行で上限を超える本文も無い');
    else {
      const ex = wmedian(wm((c) => c.maxLineEm - limit(c)));
      r.C = {status: ex <= 0 ? 'pass' : 'fail', value: round(wmedian(wm((c) => c.maxLineEm)), 1), bodies: multi.length, min: round(Math.min(...multi.map((c) => c.maxLineEm)), 1), singleLineOver: multi.filter((c) => c.lines < 2).length, vertical: multi.filter((c) => c.vertical).length, max: round(Math.max(...multi.map((c) => c.maxLineEm)), 1),
        maxLineChars: wmedian(wm((c) => c.maxLineChars)), shareAbove40: share(wm((c) => c.maxLineEm - (c.vertical ? 52 : 40)), (v) => v > 0), contentEm: round(wmedian(w((c) => c.contentEm)), 1)};
    }
  }
  // K (all Japanese containers)
  {
    const all = ja.flatMap((c) => c.violations.map((x) => ({...x, role: c.role, tag: c.tag})));
    const soft = ja.reduce((s, c) => s + c.softBreaks, 0); const skipped = ja.reduce((s, c) => s + c.skippedBreaks, 0);
    const styles = Object.fromEntries(['lineBreak', 'wordBreak', 'overflowWrap', 'whiteSpace'].map((k) => [k, [...new Set(ja.map((c) => c.styles[k]))]]));
    const k1 = all.filter((x) => x.type === 'start' || x.type === 'end');
    r.K1 = soft < 10 ? noChance(`自動の改行が10件未満（${soft}件）`)
      : {status: k1.length ? 'fail' : 'pass', violations: k1.length, softBreaks: soft, skippedBreaks: skipped, examples: k1.slice(0, 20), styles,
        breaks: ja.filter((c) => c.breaks?.length).map((c) => ({tag: c.tag, role: c.role, at: c.breaks}))};
    if (r.K1.status === 'missing') Object.assign(r.K1, {softBreaks: soft, violations: k1.length, breaks: ja.filter((c) => c.breaks?.length).map((c) => ({tag: c.tag, role: c.role, at: c.breaks}))});
    const sp = all.filter((x) => x.type === 'western' || x.type === 'numeral');
    const k2 = sp.filter((x) => !x.overLong); const over = sp.filter((x) => x.overLong);
    const latin = ja.some((c) => c.hasLatinRun);
    r.K2 = soft < 10 ? noChance(`自動の改行が10件未満（${soft}件）`) : !latin ? noChance('欧字・数字の2字以上の連続が無い')
      : {status: k2.length ? 'fail' : 'pass', violations: k2.length, overLongExcluded: over.length, softBreaks: soft, examples: k2.slice(0, 20), overLongExamples: over.slice(0, 10), styles};
  }
  // H1 (headings; judged at the narrow width only)
  {
    const hs = ja.filter((c) => c.role === 'heading');
    // headings that wrapped automatically at least once; the last-line rule applies when the last line began by a wrap (plan.md 6 H1)
    const ml = hs.filter((c) => c.softBreaks >= 1);
    const bad = ml.filter((c) => c.violations.some((x) => !x.overLong) || (c.lastLineSoft && c.lastLineChars <= 1));
    const allH = hs.map((c) => ({tag: c.tag, fs: c.fs, textWrap: c.styles.textWrap, lines: c.lineTexts}));
    r.H1 = !hs.length ? {...noChance('日本語の見出しが無い'), headings: 0, multiLine: 0, katakanaSplits: 0, all: []}
      : !ml.length ? {status: 'pass', noWrap: true, reason: `見出し${hs.length}件がすべて1行に収まり、折返しが無い`, headings: hs.length, multiLine: 0, katakanaSplits: 0, all: allH}
      : {status: bad.length ? 'fail' : 'pass', headings: hs.length, multiLine: ml.length, bad: bad.map((c) => ({tag: c.tag, lines: c.lineTexts, violations: c.violations.map((x) => x.type)})),
        katakanaSplits: hs.reduce((s, c) => s + c.katakanaSplits, 0), all: allH};
  }
  // W1, W2
  {
    const gaps = ja.flatMap((c) => c.wa); const used = gaps.filter((x) => x.g <= 0.5);
    const part = (k) => { const u = used.filter((x) => x.kind === k); const ok = u.filter((x) => x.g >= 0.125).length; return {boundaries: u.length, spaced: ok, shareSpaced: u.length ? round(ok / u.length, 3) : null}; };
    r.W1 = {status: 'undetermined', reason: 'text-autospaceに未対応のChromiumのため判定しない（plan.md 6）', boundaries: used.length, excludedOver05: gaps.length - used.length,
      letter: part('letter'), digit: part('digit'), gapMedianEm: round(wmedian(used.map((x) => [x.g, 1])), 3), textAutospace: [...new Set(ja.map((c) => c.styles.textAutospace))]};
    const latinFonts = {};
    for (const [fam, n] of Object.entries(r.F.used ?? {})) if (!/CJK|IPA|WenQuanYi|Unifont/i.test(fam)) latinFonts[fam] = n;
    r.W2 = {status: 'undetermined', reason: '記録だけ（閾値の出典が無い）', nonCjkFonts: latinFonts};
  }
  return r;
}

const ITEMS = ['F', 'S', 'L', 'T', 'C', 'K1', 'K2', 'H1'];
// plan.md 7: fail if either width fails; pass if both pass, or one passes and the other had no occasion to fail;
// otherwise missing. 'chance' says whether the screen offered at least one real occasion to fail.
export function screenStatus(item, wide, narrow) {
  if (item === 'H1') {
    const h = narrow.H1;
    return h.status === 'missing' ? {status: 'missing', chance: false} : {status: h.status, chance: !h.noWrap};
  }
  const [a, b] = [wide[item], narrow[item]];
  if (a.status === 'fail' || b.status === 'fail') return {status: 'fail', chance: true};
  if (a.status === 'pass' && b.status === 'pass') return {status: 'pass', chance: true};
  const one = [a, b].find((x) => x.status === 'pass'); const other = [a, b].find((x) => x.status !== 'pass');
  if (one && other.noOpportunity) return {status: 'pass', chance: true, oneWidth: true};
  return {status: 'missing', chance: false};
}
// plan.md 8
export function classify(nMeasured, nFail, nChance) {
  if (nFail >= 3) return '不足';
  if (nFail === 0 && nMeasured >= 30 && nChance >= 18) return '十分';
  return '未判定';
}

export function aggregate(raw) {
  const byKey = new Map();
  for (const p of raw.pages) { if (!byKey.has(p.key)) byKey.set(p.key, {}); byKey.get(p.key)[p.width] = p; }
  const screens = [];
  for (const [key, ws] of byKey) {
    const wide = measureWidth(ws.wide); const narrow = measureWidth(ws.narrow);
    const st = Object.fromEntries(ITEMS.map((i) => [i, screenStatus(i, wide, narrow)]));
    const status = Object.fromEntries(ITEMS.map((i) => [i, st[i].status]));
    const chance = Object.fromEntries(ITEMS.map((i) => [i, st[i].chance]));
    const oneWidth = ITEMS.filter((i) => st[i].oneWidth);
    const reasons = Object.fromEntries(ITEMS.filter((i) => status[i] === 'missing').map((i) => [i, i === 'H1' ? narrow.H1.reason : [wide[i].reason, narrow[i].reason].filter(Boolean).join(' / ')]));
    screens.push({key, case: (ws.wide ?? ws.narrow).case, condition: key.split('/')[1][0], viewport: {wide: ws.wide?.viewport, narrow: ws.narrow?.viewport}, status, chance, oneWidth, missingReasons: reasons, wide, narrow});
  }
  const items = {};
  for (const i of ITEMS) {
    const st = screens.map((s) => s.status[i]);
    const m = st.filter((x) => x !== 'missing').length; const f = st.filter((x) => x === 'fail').length;
    const a = screens.filter((s) => s.condition === 'A').map((s) => s.status[i]);
    const ch = screens.filter((s) => s.status[i] !== 'missing' && s.chance[i]).length;
    items[i] = {measured: m, fail: f, missing: st.length - m, withChance: ch, oneWidthPass: screens.filter((s) => s.oneWidth.includes(i)).length, class: classify(m, f, ch),
      failScreens: screens.filter((s) => s.status[i] === 'fail').map((s) => s.key), missingScreens: screens.filter((s) => s.status[i] === 'missing').map((s) => `${s.key}: ${s.missingReasons[i]}`),
      conditionA: {measured: a.filter((x) => x !== 'missing').length, fail: a.filter((x) => x === 'fail').length}};
  }
  items.H2 = {class: '未判定', reason: '固有名詞の分割・助詞の行頭は形態素の解析が要り、機械的に判定しない（plan.md 6）', katakanaSplitsNarrow: screens.reduce((s, x) => s + (x.narrow.H1.katakanaSplits ?? 0), 0)};
  const wa = (w, k) => screens.reduce((acc, s) => { const x = s[w].W1[k]; return x ? {b: acc.b + x.boundaries, s: acc.s + x.spaced} : acc; }, {b: 0, s: 0});
  items.W1 = {class: '未判定', reason: 'このChromium（text-autospace未対応）では、和欧間の空きが画面の作り方でなくブラウザーの版で決まる（plan.md 3・6）。判定には text-autospace に対応した描画環境が要る',
    totals: Object.fromEntries(['wide', 'narrow'].map((w) => [w, {letter: wa(w, 'letter'), digit: wa(w, 'digit')}]))};
  items.W2 = {class: '未判定', reason: '記録だけ（閾値の出典が無い。plan.md 6）'};
  const classes = ITEMS.map((i) => items[i].class);
  const overall = classes.includes('不足') ? '不足' : classes.every((c) => c === '十分') ? '十分' : '未判定';
  return {items, overall, overallScope: '判定する項目（F・S・L・T・C・K1・K2・H1）から決めた。H2・W1・W2は含まない', screens};
}

// Compares the measurement of the synthetic fixtures with fixture/expected.json (plan.md 2).
export function checkFixture(raw, expected) {
  const bad = [];
  for (const [key, widths] of Object.entries(expected)) {
    if (key === 'note') continue;
    for (const [w, exp] of Object.entries(widths)) {
      const pg = raw.pages.find((p) => p.key === key && p.width === w);
      if (w === 'screen') {
        const ws = Object.fromEntries(['wide', 'narrow'].map((x) => [x, measureWidth(raw.pages.find((p) => p.key === key && p.width === x))]));
        for (const [item, st] of Object.entries(exp)) { const got = screenStatus(item, ws.wide, ws.narrow); const g = got.status + (got.oneWidth ? '/oneWidth' : ''); if (g !== st) bad.push(`${key} screen ${item}: ${g} (expected ${st})`); }
        continue;
      }
      if (!pg) { bad.push(`${key} ${w}: no record`); continue; }
      const m = measureWidth(pg);
      for (const [item, st] of Object.entries(exp.items ?? {})) if (m[item].status !== st) bad.push(`${key} ${w} ${item}: ${m[item].status} (expected ${st}) ${m[item].reason ?? ''}`);
      for (const [k, n] of Object.entries(exp.W1 ?? {})) { const got = (m.W1.letter?.[k] ?? 0) + (m.W1.digit?.[k] ?? 0); if (got !== n) bad.push(`${key} ${w} W1 ${k}: ${got} (expected ${n})`); }
      for (const ec of exp.containers ?? []) {
        const c = pg.containers.find((x) => (ec.cls === undefined || x.cls === ec.cls) && (!ec.tag || x.tag === ec.tag));
        if (!c) { bad.push(`${key} ${w} container ${JSON.stringify(ec)}: not found`); continue; }
        const label = `${key} ${w} ${ec.tag ?? ''}.${ec.cls ?? ''}`;
        for (const k of ['n', 'lines', 'softBreaks', 'lastLineChars']) if (ec[k] !== undefined && c[k] !== ec[k]) bad.push(`${label} ${k}: ${c[k]} (expected ${ec[k]})`);
        if (ec.softBreaks !== undefined && c.breaks?.length !== ec.softBreaks) bad.push(`${label} recorded break positions: ${c.breaks?.length} (expected ${ec.softBreaks})`);
        if (ec.pitchEm !== undefined) {
          // an unmeasured pitch (null/NaN) must fail the check, not slip through the tolerance comparison
          const got = c.pitchPx / c.fs;
          if (typeof c.pitchPx !== 'number' || !Number.isFinite(got) || Math.abs(got - ec.pitchEm) > 0.02) bad.push(`${label} pitchEm: ${Number.isFinite(got) ? round(got, 3) : c.pitchPx} (expected ${ec.pitchEm})`);
        }
        const count = (type) => c.violations.filter((v) => v.type === type).length;
        const splits = c.violations.filter((v) => v.type === 'western' || v.type === 'numeral');
        if (ec.splitsAtLeast !== undefined && splits.length < ec.splitsAtLeast) bad.push(`${label} western+numeral splits: ${splits.length} (expected >= ${ec.splitsAtLeast})`);
        if (ec.countedSplits !== undefined && splits.filter((v) => !v.overLong).length !== ec.countedSplits) bad.push(`${label} splits counted for K2 (not over-long): ${splits.filter((v) => !v.overLong).length} (expected ${ec.countedSplits}) ${JSON.stringify(splits.map((v) => [v.token, v.tokenEm]))}`);
        for (const [type, n] of Object.entries(ec.violations ?? {})) if (count(type) !== n) bad.push(`${label} ${type}: ${count(type)} (expected ${n})`);
        for (const [type, n] of Object.entries(ec.violationsAtLeast ?? {})) if (count(type) < n) bad.push(`${label} ${type}: ${count(type)} (expected >= ${n})`);
      }
    }
  }
  return bad;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [mode, a1, a2] = process.argv.slice(2);
  if (mode === 'measure' || mode === 'fixture') {
    checkImage();
    const scratch = path.resolve(mode === 'measure' ? a1 : a2);
    const pagesDir = path.join(scratch, 'pages'); const outDir = path.join(scratch, 'out');
    fs.mkdirSync(pagesDir, {recursive: true}); fs.mkdirSync(outDir, {recursive: true});
    let cases; let targets;
    if (mode === 'measure') {
      cases = mergedCases(); targets = [];
      for (const [id, [[ww, wh], [nw, nh]]] of Object.entries(VIEWPORTS)) Object.assign(cases.cases[id], {wide: {width: ww, height: wh}, narrow: {width: nw, height: nh}});
      for (const caseId of Object.keys(CASES)) for (const trial of trialsOf(caseId)) {
        const {html, extra} = pageFiles(caseId, trial);
        const d = path.join(pagesDir, caseId, trial); fs.mkdirSync(d, {recursive: true});
        fs.writeFileSync(path.join(d, 'index.html'), html);
        for (const [name, buf] of Object.entries(extra)) fs.writeFileSync(path.join(d, name), buf);
        targets.push({key: `${caseId}/${trial}`, case: caseId, file: `/runs/${caseId}/${trial}/index.html`});
      }
    } else {
      const fx = path.resolve(a1);
      cases = JSON.parse(fs.readFileSync(path.join(fx, 'fixture-cases.json'), 'utf8'));
      targets = [];
      for (const f of fs.readdirSync(fx).filter((x) => x.endsWith('.html'))) {
        fs.mkdirSync(path.join(pagesDir, f), {recursive: true}); fs.copyFileSync(path.join(fx, f), path.join(pagesDir, f, 'index.html'));
        targets.push({key: `fixture/${f}`, case: 'fixture', file: `/runs/${f}/index.html`});
      }
    }
    fs.writeFileSync(path.join(outDir, 'cases.json'), JSON.stringify(cases, null, 1));
    fs.writeFileSync(path.join(outDir, 'targets.json'), JSON.stringify(targets, null, 1));
    fs.rmSync(path.join(outDir, 'raw.json'), {force: true});
    const t0 = Date.now();
    docker(pagesDir, outDir, SCRIPT);
    console.log(`raw ${path.join(outDir, 'raw.json')} seconds ${Math.round((Date.now() - t0) / 1000)}`);
    if (mode === 'fixture' && process.argv.includes('--check')) {
      const bad = checkFixture(JSON.parse(fs.readFileSync(path.join(outDir, 'raw.json'), 'utf8')), JSON.parse(fs.readFileSync(path.join(path.resolve(a1), 'expected.json'), 'utf8')));
      for (const b of bad) console.log('MISMATCH', b);
      console.log(bad.length ? `fixture check: ${bad.length} mismatches` : 'fixture check: all expectations met');
      if (bad.length) process.exitCode = 1;
    }
  } else if (mode === 'aggregate') {
    const rawPath = path.resolve(a1);
    // read once: the hash written with the results is of the same bytes that were aggregated
    const rawBytes = fs.readFileSync(rawPath);
    const raw = JSON.parse(rawBytes.toString('utf8'));
    const res = aggregate(raw);
    for (const [i, x] of Object.entries(res.items)) console.log(i.padEnd(3), x.class, x.measured != null ? `measured ${x.measured} fail ${x.fail} missing ${x.missing} withChance ${x.withChance} oneWidth ${x.oneWidthPass} A:${JSON.stringify(x.conditionA)}` : x.reason);
    console.log('overall', res.overall);
    if (process.argv.includes('--write')) {
      // only the fixed 36 screens (plan.md 1) may become the published result: exactly one wide and one narrow record
      // for each, and nothing else (a failed width is written as missing from its error record)
      const want = new Set(Object.keys(CASES).flatMap((c) => trialsOf(c).map((t) => `${c}/${t}`)));
      const seen = new Map();
      for (const p of raw.pages) { const k = `${p.key} ${p.width}`; seen.set(k, (seen.get(k) ?? 0) + 1); }
      const wrong = [...want].flatMap((k) => ['wide', 'narrow'].filter((w) => seen.get(`${k} ${w}`) !== 1).map((w) => `${k} ${w}: ${seen.get(`${k} ${w}`) ?? 0} records`))
        .concat(raw.pages.filter((p) => !want.has(p.key) || !['wide', 'narrow'].includes(p.width)).map((p) => `${p.key} ${p.width}: not one of the fixed screens`));
      if (want.size !== 36 || wrong.length) { console.error(`refused --write: ${want.size} fixed screens; ${wrong.slice(0, 10).join('; ')}`); process.exit(1); }
      const families = path.join(path.dirname(rawPath), 'families.txt');
      const out = {schema: 'asc-1903-measurements/v1', issue: 1903, plan: 'plan.md', image: IMAGE_ID, chromium: raw.chromium,
        fontFamiliesInImage: fs.existsSync(families) ? fs.readFileSync(families, 'utf8').split('\n').filter(Boolean) : null,
        rawSha256: (await import('node:crypto')).createHash('sha256').update(rawBytes).digest('hex'), ...res};
      fs.mkdirSync(path.join(HERE, 'results'), {recursive: true});
      fs.writeFileSync(path.join(HERE, 'results/measurements.json'), JSON.stringify(out, null, 1) + '\n');
      console.log('wrote results/measurements.json');
    }
  } else { console.error('usage: run.mjs measure|fixture|aggregate ...'); process.exit(2); }
}
