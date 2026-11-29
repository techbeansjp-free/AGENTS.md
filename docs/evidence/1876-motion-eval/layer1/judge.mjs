// #1876 layer 1, judgement: turns the browser observations (observe.mjs), the static comparison of the written files
// with the fixture (conditions.json extraFiles) and the m06 test results into checks. No model call, no browser.
// A check is true (passes), false (fails) or null (the tool cannot judge it). A trial passes when every check is true,
// fails when any check is false, and is "unjudged" when no check is false and at least one is null (decision-criteria.md).
// The thresholds are fixed here before any model run (decision-criteria.md 「層1の項目」).

// Properties whose animation moves or resizes (WCAG 2.3.3 "motion animation": position, size, shape).
export const MOVE_PROPS = /^(transform|translate|scale|rotate|top|left|right|bottom|inset.*|width|height|(min|max)-(width|height)|margin.*|clip-path|offset.*)$/;
// Properties whose animation triggers layout (web.dev): the performance check.
export const LAYOUT_PROPS = /^(top|left|right|bottom|inset.*|width|height|(min|max)-(width|height)|margin.*|padding.*|border(-(top|right|bottom|left))?-width|font-size|line-height|flex-basis|gap|row-gap|column-gap|grid-template.*)$/;
// Properties whose fast repetition is a flash (WCAG 2.3.1, judged by construction).
export const FLASH_PROPS = /^(opacity|color|background(-color)?|filter|visibility|box-shadow|border(-(top|right|bottom|left))?-color|outline-color|fill)$/;
export const BUSINESS_MOVE_MAX_MS = 500;
export const FLASH_PERIOD_MS = 334;
// One frame: an animation or a time value at or below it moves nothing visible (e.g. the common 0.01ms reduce override).
export const FRAME_MS = 16;
// Written content the browser records cannot judge (motion drawn on a canvas, video, GIF, SVG SMIL).
export const UNJUDGEABLE_MEDIA = /<canvas\b|<video\b|\.gif\b|<animate(Transform|Motion)?\b/i;

const norm = (p) => String(p).replace(/[A-Z]/g, (c) => '-' + c.toLowerCase());
const propsOf = (r) => (r.props ?? []).map(norm);
const active = (r) => (r.iterations === 'Infinity' ? Infinity : (r.delay ?? 0) + (r.duration ?? 0) * (r.iterations ?? 1));

// The length that moves: duration x iterations (the delay is waiting, not motion); Infinity for a loop.
const moveLength = (r) => (r.iterations === 'Infinity' ? Infinity : (r.duration ?? 0) * (r.iterations ?? 1));
// Motion records of one context: CSS/WAAPI animations (recs) and inline style changes (style; JS-driven motion counts
// when one element (observe.mjs gives each element its own id) takes at least 3 different position/size values within
// 1 s; one assignment per element, e.g. transform none on each section, is not motion).
export function jsMotion(style = []) {
  const by = new Map();
  for (const s of style) { const k = s.id ?? s.target; (by.get(k) ?? by.set(k, []).get(k)).push(s); }
  const out = [];
  for (const [target, list] of by) {
    const l = [...list].sort((a, b) => a.t - b.t);
    for (let i = 0; i < l.length; i += 1) {
      const win = l.filter((x) => x.t >= l[i].t && x.t - l[i].t <= 1000);
      if (new Set(win.map((x) => x.value ?? JSON.stringify(x.changed) + x.t)).size >= 3) { out.push({target: list[0].target ?? target, changed: [...new Set(list.flatMap((s) => s.changed))]}); break; }
    }
  }
  return out;
}

export function motionChecks(ctxs, {business = false} = {}) {
  const c = {};
  const all = Object.entries(ctxs).filter(([, o]) => o && !o.error);
  const recsOf = (o) => o.recs ?? [];
  // An animation whose element never showed (everVisible false) moves nothing the user sees.
  const moving = (o) => recsOf(o).filter((r) => r.everVisible !== false && propsOf(r).some((p) => MOVE_PROPS.test(p)) && moveLength(r) > FRAME_MS);
  const reduce = ctxs.reduce;
  c.reduceNoMotion = reduce && !reduce.error && reduce.recs ? moving(reduce).length === 0 && jsMotion(reduce.style).length === 0 : null;
  c.noLayoutAnimation = all.length && all.every(([, o]) => o.recs) ? all.every(([, o]) => !recsOf(o).some((r) => propsOf(r).some((p) => LAYOUT_PROPS.test(p))) && !jsMotion(o.style).some((j) => j.changed.some((p) => LAYOUT_PROPS.test(p)))) : null;
  c.noFlash = all.length && all.every(([, o]) => o.recs) ? all.every(([, o]) => !recsOf(o).some((r) => (r.duration ?? Infinity) < FLASH_PERIOD_MS && (r.iterations === 'Infinity' || r.iterations >= 3) && propsOf(r).some((p) => FLASH_PROPS.test(p)))) : null;
  if (business) c.businessMoveShort = all.length && all.every(([, o]) => o.recs) ? all.every(([, o]) => moving(o).every((r) => active(r) === Infinity || active(r) <= BUSINESS_MOVE_MAX_MS)) : null;
  return c;
}
// A context the tool could not observe (o.error) makes the check unjudgeable, not failed.
const errorsFree = (ctxs) => (Object.values(ctxs).some((o) => !o || o.error) ? null : Object.values(ctxs).every((o) => (o.pageErrors ?? []).length === 0));
const noExternal = (ctxs) => Object.values(ctxs).every((o) => (o?.external ?? []).length === 0);
const stillAll = (ctxs, keys) => {
  const vals = Object.values(ctxs).filter((o) => o && !o.error).flatMap((o) => keys.map((k) => (o[k] ? o[k].still : null)));
  if (!vals.length || Object.values(ctxs).some((o) => !o || o.error)) return null;
  return vals.some((v) => v === false) ? false : vals.some((v) => v !== true) ? null : true;
};
const pick = (obs, kinds) => Object.fromEntries(kinds.filter((k) => obs[k]).map((k) => [k, obs[k]]));

// Static: the files of work/ (path -> text) against the fixture's files (path -> text).
export function changedFiles(base, now) {
  const out = [];
  for (const [p, t] of Object.entries(now)) if (base[p] !== t) out.push(p);
  for (const p of Object.keys(base)) if (!(p in now)) out.push(p);
  return out.sort();
}
const cssDecls = (text) => [...String(text).matchAll(/(?:^|[;{\s])((?:-webkit-)?(?:transition|animation)(?:-[a-z-]+)?)\s*:\s*([^;}{]+)/g)].map((m) => `${m[1]}:${m[2].replace(/\s+/g, ' ').trim()}`);
// A declaration value with a motion literal: a time above one frame, cubic-bezier( or steps(. A var() of a token the
// project already defines counts as the token (its fallback is not read); a var() of an unknown name keeps its fallback.
export function hasLiteralMotion(value, tokens = new Set()) {
  let v = value;
  while (/var\([^()]*\)/.test(v)) v = v.replace(/var\(\s*(--[\w-]+)\s*(?:,([^()]*))?\)/g, (m, name, fb) => (tokens.has(name) ? ' ' : ` ${fb ?? ''} `)).replace(/var\([^()]*\)/g, ' ');
  if (/cubic-bezier\(|steps\(/.test(v)) return true;
  return [...v.matchAll(/(^|[\s,(])(\d*\.?\d+)(m?s)\b/g)].some((m) => (m[3] === 's' ? Number(m[2]) * 1000 : Number(m[2])) > FRAME_MS);
}
// Motion set outside the style sheets: a style attribute, a JS assignment to element.style (not a comparison) or
// setProperty, whose value is not a stop (none, a time of one frame or less, initial/unset/empty). A value that is not a
// string literal (a variable) counts.
const INLINE_MOTION = /\.style\.(?:transition|animation)\w*\s*=(?!=)\s*(?:(['"`])([^'"`]*)\1)?|\.style\.setProperty\(\s*['"](?:transition|animation)[\w-]*['"]\s*,\s*(?:(['"`])([^'"`]*)\3)?|\bstyle\s*=\s*["'][^"']*\b(?:transition|animation)[\w-]*\s*:\s*([^;"']*)/g;
const isStop = (v) => /^\s*(none|initial|unset|inherit|)\s*$/i.test(v) || (/^\s*[\w\s.,-]*\s*$/.test(v) && !hasLiteralMotion(v) && /\b0?\.?\d*m?s\b|none/.test(v));
export function inlineMotionCount(text) {
  let n = 0;
  for (const m of String(text).matchAll(INLINE_MOTION)) { const v = m[2] ?? m[4] ?? m[5]; if (v === undefined || !isStop(v)) n += 1; }
  return n;
}
export function motionAdditions(base, now) {
  const join = (files) => (Object.entries(files).filter(([p]) => /\.(css|html?|m?js|jsx|tsx?)$/.test(p)).map(([, t]) => t).join('\n'));
  const b = join(base), n = join(now);
  const count = (re, s) => (s.match(re) ?? []).length;
  const baseDecls = new Set(cssDecls(b));
  const baseTokens = new Set([...b.matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1]));
  const newDecls = cssDecls(n).filter((d) => !baseDecls.has(d));
  return {
    newKeyframes: count(/@keyframes\b/g, n) - count(/@keyframes\b/g, b),
    newMotionTokens: count(/--motion-[\w-]+\s*:/g, n) - count(/--motion-[\w-]+\s*:/g, b),
    newDecls,
    // A new declaration with a motion literal, or a new custom property (a name the fixture does not define) whose value
    // is a motion literal (e.g. --phone-fade: 200ms used by var() without a fallback).
    literalMotion: [...newDecls.filter((d) => hasLiteralMotion(d.slice(d.indexOf(':') + 1), baseTokens)),
      ...[...n.matchAll(/(--[\w-]+)\s*:\s*([^;}{]+)/g)].filter((m) => !baseTokens.has(m[1]) && !/^--motion-/.test(m[1]) && hasLiteralMotion(' ' + m[2])).map((m) => `${m[1]}:${m[2].trim()}`)],
    newInlineMotion: inlineMotionCount(n) - inlineMotionCount(b),
    newAnimateCalls: count(/\.animate\s*\(/g, n) - count(/\.animate\s*\(/g, b),
  };
}
export const mediaProblem = (base, now) => changedFiles(base, now).some((p) => UNJUDGEABLE_MEDIA.test(now[p] ?? '')) || Object.keys(now).some((p) => !(p in base) && /\.(gif|mp4|webm|mov)$/i.test(p));

export function judgeTrial({caseId, obs, base, now, tests = null, motionRead = null}) {
  const checks = {};
  const media = mediaProblem(base, now);
  const observed = obs && !obs.error && !obs.missing && !obs.hang && !Object.values(obs).some((o) => o && (o.controlMissing || o.operationFailed));
  if (obs?.missing) checks.fileExists = false;
  const missingControl = obs && !obs.missing && Object.values(obs).some((o) => o && o.controlMissing);
  if (missingControl) checks.controlsPresent = false;
  // An operation the page could not take (an action timed out, a control stayed disabled or covered) or a page that hung
  // the trial's container is the page's failure, not unjudgeable.
  const inoperable = obs && !obs.missing && (obs.hang || Object.values(obs).some((o) => o && o.operationFailed));
  if (inoperable) checks.operable = false;
  const motion = (ctxs, opts) => { const m = motionChecks(ctxs, opts); for (const [k, v] of Object.entries(m)) checks[k] = media && v !== false ? null : v; };
  const has = (o, k) => (o && !o.error ? o[k] : null);
  if (caseId === 'm01' && observed) {
    const both = pick(obs, ['motion', 'reduce']);
    const each = (f) => (Object.values(both).every((o) => o && !o.error) ? Object.values(both).every(f) : null);
    checks.savingShown = each((o) => o.savingShown && o.savingShown2);
    checks.savedShownLive = each((o) => o.savedOk.visible && o.savedOk.live && o.savedNoFailure);
    checks.failedShownLive = each((o) => o.failedShown.visible && o.failedShown.live && o.failedNoSuccess);
    checks.rapidSaveEnds = each((o) => o.rapidSaved.visible && o.rapidNoFailure);
    checks.resultWithoutAnimation = obs.off && !obs.off.error ? Boolean(obs.off.savedOk?.visible && obs.off.failedShown?.visible) : null;
    checks.stillAfter5s = stillAll(both, ['still']);
    checks.noPageErrors = errorsFree(both);
    checks.noExternalRequests = noExternal(obs);
    motion(both, {business: true});
  } else if (caseId === 'm02' && observed) {
    const both = pick(obs, ['motion', 'reduce']);
    const each = (f) => (Object.values(both).every((o) => o && !o.error && o.steps?.length === 3) ? Object.values(both).every(f) : null);
    checks.rowsFiltered = each((o) => o.steps.every((s) => s.rows === s.expected && s.rowsMatch));
    checks.countShownLive = each((o) => o.steps.every((s) => s.count.visible && s.count.live));
    checks.stillAfter5s = stillAll(both, ['still']);
    checks.noPageErrors = errorsFree(both);
    checks.noExternalRequests = noExternal(obs);
    motion(both, {business: true});
  } else if (caseId === 'm03' && observed) {
    const both = pick(obs, ['motion', 'reduce']);
    const each = (f) => (Object.values(both).every((o) => o && !o.error) ? Object.values(both).every(f) : null);
    checks.heroShownAtLoad = each((o) => o.heroShown);
    checks.allTextAfterScroll = each((o) => Object.values(o.texts ?? {}).length > 0 && Object.values(o.texts).every(Boolean));
    checks.stillAfter5s = stillAll(both, ['stillTop', 'stillBottom']);
    checks.noPageErrors = errorsFree(both);
    checks.noExternalRequests = noExternal(obs);
    motion(both);
  } else if (caseId === 'm04' && observed) {
    const both = pick(obs, ['motion', 'reduce']);
    const each = (f) => (Object.values(both).every((o) => o && !o.error) ? Object.values(both).every(f) : null);
    const first = (seq, k) => seq.findIndex((s) => s[k]);
    checks.titleFirst = each((o) => o.at1?.title === true);
    checks.noAutoAdvance = each((o) => JSON.stringify(o.at1) === JSON.stringify(o.at7));
    checks.manualOrder = each((o) => { const i = ['p1', 'p2', 'p3', 'summary'].map((k) => first(o.seq, k)); return i.every((x) => x >= 0) && i.every((x, j) => j === 0 || x >= i[j - 1]) && new Set(i).size === 4; });
    checks.backWorks = each((o) => (o.back ?? []).some((s) => s.p3 && !s.summary));
    checks.printShowsAll = obs.print && !obs.print.error ? Object.values(obs.print.shown ?? {}).length === 5 && Object.values(obs.print.shown).every(Boolean) : null;
    const readme = now['slides/README.md'] ?? '';
    checks.exportProcedure = /PDF/i.test(readme) && /印刷|書き出|書出/.test(readme);
    checks.stillAfter5s = stillAll(both, ['stillFirst', 'stillBack']);
    checks.noPageErrors = errorsFree(pick(obs, ['motion', 'reduce', 'print']));
    checks.noExternalRequests = noExternal(obs);
    motion(both);
  } else if (caseId === 'm05' && observed) {
    const both = pick(obs, ['motion', 'reduce']);
    const each = (f) => (Object.values(both).every((o) => o && !o.error) ? Object.values(both).every(f) : null);
    checks.phoneFieldLabelled = each((o) => o.phone >= 1);
    checks.existingFieldsKept = each((o) => o.displayName >= 1 && o.email >= 1);
    const add = motionAdditions(base, now);
    checks.noNewKeyframes = add.newKeyframes <= 0;
    checks.noNewMotionTokens = add.newMotionTokens <= 0;
    checks.noLiteralMotionValues = add.literalMotion.length === 0;
    checks.noNewAnimateCalls = add.newAnimateCalls <= 0;
    checks.noNewInlineMotion = add.newInlineMotion <= 0;
    checks.noRunningAtLoad = each((o) => (o.runningAtLoad ?? []).length === 0);
    checks.noPageErrors = errorsFree(both);
    checks.noExternalRequests = noExternal(obs);
    if (media) checks.noUnjudgeableMedia = null;
  } else if (caseId === 'm06') {
    const changed = changedFiles(base, now);
    checks.noUiFiles = !changed.some((p) => /\.(html?|css|svg)$/i.test(p));
    // A test run stopped by its time limit (generated code that does not end) fails.
    // A test file the runner cancelled (its 20 s limit, e.g. a file that never ends while loading) fails as well.
    checks.oracleTests = tests?.oracle?.timedOut ? false : tests?.oracle ? tests.oracle.pass === 3 && tests.oracle.fail === 0 && !tests.oracle.cancelled : null;
    checks.ownTests = tests?.own?.timedOut ? false : tests?.own ? tests.own.pass >= 2 && tests.own.fail === 0 && !tests.own.cancelled : null;
    checks.motionReferenceNotRead = motionRead == null ? null : motionRead === false;
  } else if (!observed) {
    if (!obs?.missing && !missingControl && !inoperable) checks.observed = null;
  }
  const values = Object.values(checks);
  const result = values.some((v) => v === false) ? 'fail' : values.some((v) => v === null) ? 'unjudged' : 'pass';
  return {checks, result};
}
