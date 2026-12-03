// #1964 Phase 0: independent check of the closed-form models in README.md (pill geometry, CSS corner rules, text
// centring, contrast, Oklab, area encoding, easing). Node only, no dependency, no browser, no model call, no network.
// Each row has a kind: 'independent' (a second route that does not reuse the closed form: numerical integration,
// geometric sampling, bisection, another matrix path), 'search' (a numeric solve of the same inequality: checks the
// algebra, not the geometric premise), 'issue-value' (a value printed in Issue #1964) or 'arithmetic' (the formula
// evaluated once, an identity or a worked example: no second route). It proves the arithmetic only, not that any
// model improves what people see.
// Usage: node docs/evidence/1964-computable-design/derive-check.mjs   (exit code 1 if any check fails)
const TOL = 1e-6;
const rows = [];
const check = (kind, id, got, want, tol = TOL) => {
  const ok = Number.isFinite(got) && Number.isFinite(want) && Math.abs(got - want) <= tol;
  rows.push({kind, id, got: +got.toFixed(9), want: +want.toFixed(9), ok});
};
const integrate = (f, a, b, n = 200000) => { // composite Simpson
  const h = (b - a) / n; let s = f(a) + f(b);
  for (let i = 1; i < n; i++) s += f(a + i * h) * (i % 2 ? 4 : 2);
  return (s * h) / 3;
};

// M1 box centre on the cap centre: P = r - I/2 with r = H/2 (borderless, symmetric pill, W >= H)
const B = [ // id, H, I, base padding, issue's expected correction
  ['B01', 32, 16, 16, -8], ['B02', 40, 20, 20, -10], ['B03', 48, 24, 20, -8],
  ['B04', 56, 24, 16, 0], ['B05', 64, 32, 24, -8], ['B06', 48, 24, 8, 4],
];
for (const [id, H, I, base, want] of B) {
  const P = H / 2 - I / 2;
  // independent route: search the padding whose icon-box centre is nearest to the cap centre (H/2), step 1/1024 px
  let best = 0, bestErr = Infinity;
  for (let p = 0; p <= H; p += 1 / 1024) { const e = Math.abs(p + I / 2 - H / 2); if (e < bestErr) { bestErr = e; best = p; } }
  check('search', `M1 ${id} P`, P, best);
  check('issue-value', `M1 ${id} correction`, P - base, want);
}
// M1 with a border b: the arc centre is r from the border-box edge, so padding-left = r - b - I/2
check('arithmetic', 'M1 border H48 I24 b2', 24 - 2 - 12, 10);
// Domain with a border is I <= H - 2b (the icon fits the inner height): padding-left = H/2 - b - I/2 >= 0 iff that holds.
// I <= H alone is not enough: H48 I46 b2 gives -1 px (negative padding is invalid CSS) and 46 > the inner height 44.
check('arithmetic', 'M1 border H48 I46 b2 outside I<=H-2b', 48 / 2 - 2 - 46 / 2, -1);
check('arithmetic', 'M1 border H48 I44 b2 boundary I=H-2b', 48 / 2 - 2 - 44 / 2, 0);
{ // search: over integer H, b, I with I <= H, padding-left >= 0 holds exactly when I <= H - 2b
  let mismatch = 0;
  for (let H = 1; H <= 96; H++) for (let b = 0; b <= 8; b++) for (let I = 0; I <= H; I++) {
    if ((H / 2 - b - I / 2 >= 0) !== (I <= H - 2 * b)) mismatch++;
  }
  check('search', 'M1 border padding>=0 iff I<=H-2b', mismatch, 0);
}

// M2 ink centre: icon box 24, ink x in [4, 22] -> inkCenterX 13, P = r - 13 (1 px less than the box-centre P)
check('arithmetic', 'M2 ink H48', 24 - (4 + 22) / 2, 11);

// M3 area-average missing width of one cap: r(1 - pi/4)
for (const H of [32, 40, 48, 56, 64]) {
  const r = H / 2;
  const numeric = integrate((t) => r - Math.sqrt(Math.max(0, r * r - t * t)), -r, r) / (2 * r);
  check('independent', `M3 H${H} closed=numeric`, r * (1 - Math.PI / 4), numeric, 1e-5);
}
for (const [H, want] of [[32, 3.433629], [40, 4.292037], [48, 5.150444], [56, 6.008851], [64, 6.867259]]) {
  check('issue-value', `M3 H${H} issue table`, (H / 2) * (1 - Math.PI / 4), want, 1e-6);
}

// M4 band-limited average missing width over the ink band [t1, t2] (centre line t = 0)
const F = (r, t) => (t * Math.sqrt(r * r - t * t) + r * r * Math.asin(t / r)) / 2;
const band = (r, t1, t2) => r - (F(r, t2) - F(r, t1)) / (t2 - t1);
for (const [r, t1, t2] of [[20, -7, 7], [20, -9, 5], [24, -10, 10], [16, -16, 16]]) {
  const numeric = integrate((t) => r - Math.sqrt(r * r - t * t), t1, t2) / (t2 - t1);
  check('independent', `M4 r${r} [${t1},${t2}]`, band(r, t1, t2), numeric, 1e-5);
}
check('arithmetic', 'M4 full band = M3', band(20, -20, 20), 20 * (1 - Math.PI / 4));

// M5 clearance: the ink box (vertical extent with max |t| = tm) keeps Euclidean distance >= d from the arc.
// gap from the outer edge g = r - sqrt((r - d)^2 - tm^2), defined only when tm <= r - d. Rectangle button: g = d.
const gap = (r, d, tm) => (tm <= r - d ? r - Math.sqrt((r - d) ** 2 - tm ** 2) : NaN);
// Independent route without the corner premise: sample the pill boundary (the right arc and the straight top/bottom
// edges), take the Euclidean distance from each sample to the ink rectangle {x <= xr, |t| <= tm}, and bisect xr so
// that the minimum distance equals d. Coordinates: arc centre at the origin, button edge at x = r.
const minDist = (r, tm, xr) => {
  let m = r - tm; // straight edges y = +-r for x <= 0 sit r - tm away from the rectangle
  for (let i = 0; i <= 20000; i++) {
    const th = -Math.PI / 2 + (Math.PI * i) / 20000, px = r * Math.cos(th), py = r * Math.sin(th);
    m = Math.min(m, Math.hypot(Math.max(0, px - xr), Math.max(0, Math.abs(py) - tm)));
  }
  return m;
};
for (const [r, d, tm] of [[20, 8, 7], [24, 8, 10], [16, 4, 6]]) {
  let lo = -r, hi = r;
  for (let i = 0; i < 60; i++) { const mid = (lo + hi) / 2; (minDist(r, tm, mid) >= d ? (lo = mid) : (hi = mid)); }
  check('independent', `M5 r${r} d${d} tm${tm}`, gap(r, d, tm), r - lo, 1e-4);
}
rows.push({kind: 'arithmetic', id: 'M5 r20 d8 tm13 infeasible', got: String(gap(20, 8, 13)), want: 'NaN', ok: Number.isNaN(gap(20, 8, 13))});

// M6 counter-example: semicircle area centroid is 4r/(3 pi) from the diameter. Centring a 24 px icon on it (H 48)
// gives P = r - 4r/(3pi) - I/2 = 1.81 px: a geometric quantity, not an alignment target.
{
  const r = 24;
  const numericCx = integrate((x) => x * 2 * Math.sqrt(r * r - x * x), 0, r) / (Math.PI * r * r / 2);
  check('independent', 'M6 centroid', 4 * r / (3 * Math.PI), numericCx, 1e-5);
  check('arithmetic', 'M6 P on centroid H48 I24', r - 4 * r / (3 * Math.PI) - 12, 1.81408, 1e-5);
}

// M7 CSS corner overlap (css-backgrounds-3 4.5): f = min(L_i / S_i); every radius is multiplied by f when f < 1.
const clamp = (W, H, tl, tr, br, bl) => {
  const f = Math.min(1, W / (tl + tr), W / (bl + br), H / (tl + bl), H / (tr + br));
  return [tl, tr, br, bl].map((v) => v * f);
};
check('arithmetic', 'M7 9999px pill H48', clamp(200, 48, 9999, 9999, 9999, 9999)[0], 24);
// left 9999px, right 8px: the right corners shrink to 8 * 48 / 19998 px, not 8 px
check('arithmetic', 'M7 asymmetric right corner', clamp(200, 48, 9999, 8, 8, 9999)[1], 8 * 48 / 19998);
// M8 inner radius (4.2): padding-edge radius = max(0, outer radius - border width)
check('arithmetic', 'M8 inner radius', Math.max(0, 24 - 2), 22);

// M9 text: y down, baseline b, ink ascent A, descent D -> inkCenter = b + (D - A)/2; targetBaseline = c + (A - D)/2
{
  const A = 11.3, D = 1.7, b = 30, c = 24;
  const tb = c + (A - D) / 2;
  check('arithmetic', 'M9 shifted ink centre = c', tb + (D - A) / 2, c);
  check('arithmetic', 'M9 shift', tb - b, -1.2);
}
// M10 em-box centre vs line-box centre in a CSS line box: delta = (Af - Df)/2 - (Ae - De)/2 (em units, y down).
// Af, Df: ascent/descent the UA uses for the content area; Ae, De: ideographic em-box top/bottom.
// Values below are hypothetical (not read from any font file).
{
  const Af = 1.16, Df = 0.288, Ae = 0.88, De = 0.12, LH = 1.5;
  const top = 0, b = top + (LH - (Af + Df)) / 2 + Af;
  const emCentre = b - (Ae - De) / 2;
  check('independent', 'M10 delta', emCentre - (top + LH / 2), (Af - Df) / 2 - (Ae - De) / 2);
  // OpenType example (Kozuka Mincho Extra Light): em-box -120..880, ICF -79..839 -> same centre 380
  check('arithmetic', 'M10 Kozuka ICF centre = em centre', (-79 + 839) / 2, (-120 + 880) / 2);
}

// M11 WCAG 2.2 relative luminance and contrast ratio
const lin = (c8) => { const c = c8 / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
const lum = ([r, g, b]) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
const ratio = (x, y) => { const [a, b] = [lum(x), lum(y)].sort((p, q) => q - p); return (a + 0.05) / (b + 0.05); };
check('arithmetic', 'M11 #767676 on #fff', ratio([118, 118, 118], [255, 255, 255]), 4.542, 5e-4);
check('arithmetic', 'M11 black on white', ratio([0, 0, 0], [255, 255, 255]), 21);

// M12 Oklab (Ottosson 2020, matrices updated 2021-01-25): white -> L = 1, a = b = 0 (to about 1e-4)
const oklab = ([r8, g8, b8]) => {
  const [r, g, b] = [r8, g8, b8].map(lin);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s];
};
const w = oklab([255, 255, 255]);
check('arithmetic', 'M12 white L', w[0], 1, 1e-4); check('arithmetic', 'M12 white a', w[1], 0, 1e-4);
check('arithmetic', 'M12 white b', w[2], 0, 1e-4);
// independent route for a chromatic colour: linear sRGB -> XYZ (sRGB D65 matrix) -> LMS with the post's M1 for XYZ
// -> cube root -> M2. Agreement within 2e-3 checks the combined first matrix row by row (white only checks row sums).
const oklabViaXyz = ([r8, g8, b8]) => {
  const [r, g, b] = [r8, g8, b8].map(lin);
  const X = 0.4124564 * r + 0.3575761 * g + 0.1804375 * b;
  const Y = 0.2126729 * r + 0.7151522 * g + 0.0721750 * b;
  const Z = 0.0193339 * r + 0.1191920 * g + 0.9503041 * b;
  const l = Math.cbrt(0.8189330101 * X + 0.3618667424 * Y - 0.1288597137 * Z);
  const m = Math.cbrt(0.0329845436 * X + 0.9293118715 * Y + 0.0361456387 * Z);
  const s = Math.cbrt(0.0482003018 * X + 0.2643662691 * Y + 0.6338517070 * Z);
  return [0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s];
};
for (const c of [[255, 0, 0], [0, 128, 0], [30, 60, 200]]) {
  const [p, q] = [oklab(c), oklabViaXyz(c)];
  ['L', 'a', 'b'].forEach((k, i) => check('independent', `M12 rgb(${c}) ${k} direct=via XYZ`, p[i], q[i], 2e-3));
}
// lightness and luminance are different scales: mid grey #777 has Oklab L ~0.57 but relative luminance ~0.18
check('arithmetic', 'M12 #777 Oklab L', oklab([119, 119, 119])[0], 0.569262, 1e-6);
check('arithmetic', 'M12 #777 relative luminance', lum([119, 119, 119]), 0.184475, 1e-6);

// M13 area encoding: radius = sqrt(k v / pi). Radius proportional to v makes the area ratio (v2/v1)^2.
{
  const k = 10, v1 = 1, v2 = 4, rad = (v) => Math.sqrt(k * v / Math.PI);
  check('arithmetic', 'M13 area ratio correct', (rad(v2) / rad(v1)) ** 2, v2 / v1);
  check('arithmetic', 'M13 area ratio radius-proportional', (v2 / v1) ** 2, 16);
}

// M14 cubic-bezier (css-easing-1): solve x(t) = input, output y(t). ease = (0.25, 0.1, 0.25, 1) at x = 0.5.
const bez = (p1, p2, t) => 3 * (1 - t) ** 2 * t * p1 + 3 * (1 - t) * t * t * p2 + t ** 3;
const ease = (x1, y1, x2, y2, x) => { let lo = 0, hi = 1; for (let i = 0; i < 100; i++) { const m = (lo + hi) / 2; (bez(x1, x2, m) < x ? (lo = m) : (hi = m)); } return bez(y1, y2, (lo + hi) / 2); };
{
  // independent route: dense sampling of the curve and linear interpolation at x = 0.5
  let prev = [0, 0], yAt = NaN;
  for (let i = 1; i <= 2000000; i++) { const t = i / 2000000, p = [bez(0.25, 0.25, t), bez(0.1, 1, t)]; if (p[0] >= 0.5) { yAt = prev[1] + (p[1] - prev[1]) * (0.5 - prev[0]) / (p[0] - prev[0]); break; } prev = p; }
  check('independent', 'M14 ease(0.5)', ease(0.25, 0.1, 0.25, 1, 0.5), yAt, 1e-6);
}

// M15 device pixel snapping: one device pixel is 1/DPR CSS px; rounding to device pixels moves an edge by <= 0.5/DPR.
for (const dpr of [1, 2, 3]) check('arithmetic', `M15 DPR${dpr} half device px`, 0.5 / dpr, [0.5, 0.25, 1 / 6][dpr - 1]);
// M15 tolerance window for a mask whose measured centre may be off by e CSS px (snapping only: e = 0.5/DPR).
// A shift D (E02: 1 CSS px) is always detected iff D - e > t; a true offset s (E01/E11: 0) is never flagged iff s + e <= t.
// So t must lie in [s + e, D - e). Width of that window, in CSS px: negative or zero means no tolerance works.
const win = (dpr, D = 1, s = 0) => (D - 0.5 / dpr) - (s + 0.5 / dpr);
check('arithmetic', 'M15 DPR1 window E02 vs 0 (none)', win(1), 0);
check('arithmetic', 'M15 DPR2 window E02 vs 0', win(2), 0.5);
check('arithmetic', 'M15 DPR3 window E02 vs 0', win(3), 2 / 3);
// 1 device px at DPR1 (t = 1 CSS px): the E02 shift measured with e = 0.5 can be as low as 0.5 <= t, so E02 can pass
rows.push({kind: 'arithmetic', id: 'M15 DPR1 t=1 device px misses E02', got: String(1 - 0.5 > 1), want: 'false', ok: !(1 - 0.5 > 1)});
// even an error-free measurement (e = 0) misses it: the rule is "difference > t" and 1 > 1 is false
rows.push({kind: 'arithmetic', id: 'M15 DPR1 t=1 device px misses E02 at e=0', got: String(1 - 0 > 1), want: 'false', ok: !(1 - 0 > 1)});
// e = 0.5/DPR assumes one rounded edge against an exact reference; if the reference is also measured from the mask,
// two roundings combine and e can approach 1/DPR, so Phase 1 re-checks the window with the measured e.
// at DPR2 and DPR3, t = 1 device px lies in [e, 1 - e)
for (const dpr of [2, 3]) {
  const t = 1 / dpr, e = 0.5 / dpr;
  rows.push({kind: 'arithmetic', id: `M15 DPR${dpr} t=1 device px in window`, got: String(t >= e && t < 1 - e), want: 'true', ok: t >= e && t < 1 - e});
}

const failed = rows.filter((r) => !r.ok);
const byKind = {};
for (const r of rows) byKind[r.kind] = (byKind[r.kind] ?? 0) + 1;
console.log(JSON.stringify({schema: 'asc-1964-derive-check/v2', checks: rows.length, failed: failed.length, byKind, rows}, null, 1));
process.exitCode = failed.length ? 1 : 0;
