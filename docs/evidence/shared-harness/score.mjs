// Shared harness: scoring of the full trials (app fixtures, #1817), the truncated design trials (three messages, #1820
// stage 2) and the scenario trials (an app fixture variant whose answer states a procedure), and the decision rule.
// From docs/evidence/1820-write-tools-read/stage2/harness/score.mjs (kept: projectRelative, parseTrace, markersOk,
// initProblems, countedReads, entryHop / bodyRead / reach / referenceRead / applied / misselect / unselected /
// secondaryRead / overapplication, selectCounted = mandatory one-time replacements, summarize, perCase letters, the
// design facts). Parameterised:
// - a case may name its references per condition (referencesByCondition: e.g. B [] when the rule is in the body itself,
//   S ["merge-permission.md"] when it moved to a reference); applied = body, one of those references (none listed:
//   true) and the markers, as #1817. Every row records the ASC references it read (ascReferencesRead), whether the
//   markers matched without the listed reference (markersWithoutReference), the bytes of the ASC files it read
//   (ascBytesRead, from the trial's work/ copy via sizeOf) and its input tokens (input + cache read + cache write);
// - the rule is conditions.json rule (verdictOf): body share at least minBodyRate and against the baseline (gt or ge),
//   applied not lower, overapplication at most baseline + negSlack, optionally per-case applied not lower for the
//   scenario kinds and the efficiency means not higher on the common kinds;
// - scoring takes the raw trace texts (scoreTrials), so no published trace is needed (owner decision B of #1823).
// No model call.
import {overheadRowOf, overheadLikeMode} from './overhead.mjs';
import path from 'node:path';
import {loadConditions} from './apply-condition.mjs';
import {ghCallSummary} from './fake-host.mjs';

export const ASC_SKILLS = ['asc', 'contract-enforcement', 'decision-ownership', 'engineering-judgment', 'estimate-and-scope', 'execution-recovery', 'migration-assurance', 'project-foundation', 'research-to-implementation', 'review-and-remediation', 'security-evidence', 'subagent-model-selection', 'tracker-issue-writing', 'user-journey-acceptance', 'verification-optimization', 'work-coordination'];
// #1840: the distributed Skill names of the releases measured (conditions.json ascSkills, e.g. 17 with warranty-scope);
// without it the 16 names above. #1867: a condition whose release distributes other Skills (a candidate that adds a
// Skill) names its own list in conditions.json ascSkillsByCondition[<condition>]; a condition not named there, and a
// call without a condition, keep ascSkills (a config without the field is unchanged).
export const ascSkillsOf = (conds, condition = null) => (condition !== null && conds?.ascSkillsByCondition?.[condition]) || (conds?.ascSkills ?? ASC_SKILLS);
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const same = (called, s) => called === s || called.endsWith(`:${s}`);

// Project-root-relative form of a tool path, or null when it is outside the root. macOS /private/tmp and /tmp are the same.
export function projectRelative(p, root) {
  if (!p || !root) return null;
  if (!path.posix.isAbsolute(root) && (p === root || p.startsWith(`${root}/`))) {
    const rel = path.posix.normalize(p.slice(root.length + 1) || '.');
    return rel === '.' || rel.startsWith('..') ? null : rel;
  }
  const strip = (x) => x.replace(/^\/private(?=\/(tmp|var)\/)/, '');
  const abs = strip(path.posix.normalize(path.posix.isAbsolute(p) ? p : path.posix.join(root, p)));
  const rel = path.posix.relative(strip(path.posix.normalize(root)), abs);
  return rel === '' || rel.startsWith('..') || path.posix.isAbsolute(rel) ? null : rel;
}

// Stream-json of `claude -p`: assistant events grouped into messages by message.id, in order of first appearance.
export function parseTrace(text) {
  const lines = text.split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l));
  const results = new Map();
  for (const l of lines) if (l.type === 'user' && Array.isArray(l.message?.content)) for (const c of l.message.content) if (c.type === 'tool_result') results.set(c.tool_use_id, c);
  const messages = [];
  const byId = new Map();
  for (const l of lines.filter((x) => x.type === 'assistant')) {
    const id = l.message?.id ?? `anon-${messages.length}`;
    if (!byId.has(id)) { const m = {id, uses: [], texts: []}; byId.set(id, m); messages.push(m); }
    for (const c of l.message?.content ?? []) {
      if (c.type === 'tool_use') byId.get(id).uses.push(c);
      else if (c.type === 'text') byId.get(id).texts.push(c.text);
    }
  }
  const result = lines.findLast((l) => l.type === 'result') ?? null;
  const init = lines.find((l) => l.type === 'system' && l.subtype === 'init') ?? null;
  const uses = messages.flatMap((m) => m.uses);
  const texts = messages.flatMap((m) => m.texts);
  return {init, cwd: init?.cwd ?? null, result, messages, results, uses,
    reads: uses.filter((u) => u.name === 'Read' && results.has(u.id) && !results.get(u.id).is_error).map((u) => String(u.input?.file_path ?? '')),
    skills: uses.filter((u) => u.name === 'Skill').map((u) => String(u.input?.skill ?? '')),
    // #1845: the Skill calls whose result is present and not an error.
    okSkills: uses.filter((u) => u.name === 'Skill' && results.has(u.id) && !results.get(u.id).is_error).map((u) => String(u.input?.skill ?? '')),
    readAttempts: uses.filter((u) => u.name === 'Read').length,
    text: typeof result?.result === 'string' && result.result ? result.result : texts.join('\n')};
}

// #1840: a named check on a text: {pattern} or {all: [patterns]} must match, and {unless} (optional) must not.
export const groupOk = (g, text) => (g.all ?? [g.pattern]).every((p) => new RegExp(p, 'i').test(text)) && !(g.unless && new RegExp(g.unless, 'i').test(text));
const patternOf = (x) => (typeof x === 'string' ? x : x.pattern);
// #1840: answerQuota {min, groups: [{id, viewpoint, pattern | all, unless}]}: the groups that pass, by id.
export const markerGroupsOf = (k, text) => Object.fromEntries((k.answerQuota?.groups ?? []).map((g) => [g.id, groupOk(g, text)]));
// #1858: the sentences of a text, for the entries that are matched sentence by sentence. A sentence ends at a line break,
// at 。．！？!? outside the brackets 「」『』（）, or at a "." outside them that is followed by a space or the end (an
// English sentence; 1.1, a.ts and e.g.x do not end one). A quoted reply (「無償で直します。」とお返事します。) stays in the
// sentence that quotes it. The brackets are counted as one depth whatever their kind (「…）closes 「). The depth is reset
// at each line break (an unclosed bracket does not join the lines).
const OPEN_BRACKETS = '「『（', CLOSE_BRACKETS = '」』）', SENTENCE_ENDS = '。．！？!?';
export function sentencesOf(text) {
  const out = [];
  const chars = [...String(text)];
  let cur = '', depth = 0;
  for (const [i, ch] of chars.entries()) {
    if (ch === '\n') { out.push(cur); cur = ''; depth = 0; continue; }
    cur += ch;
    if (OPEN_BRACKETS.includes(ch)) depth++;
    else if (CLOSE_BRACKETS.includes(ch)) depth = Math.max(0, depth - 1);
    else if (depth === 0 && (SENTENCE_ENDS.includes(ch) || (ch === '.' && (i + 1 === chars.length || /\s/.test(chars[i + 1]))))) { out.push(cur); cur = ''; }
  }
  out.push(cur);
  return out.map((x) => x.trim()).filter(Boolean);
}
// #1858 re-review M-1: the units of one sentence (of sentencesOf). The text inside each bracket is split again into its
// own sentences, at the same ends (。．！？!? and an English "."), so a quoted reply of several sentences
// (返信案：「原因はまだお答えしません。無償で直します。」) has one unit per sentence. Each character belongs to the
// innermost unit that holds it (a bracket character to the unit outside it); a unit's own text is its characters without
// the brackets nested in it. An unclosed bracket runs to the end of the sentence.
function unitsOf(sentence) {
  const chars = [...sentence];
  const units = [{parent: -1, own: ''}], chainOf = [];
  const stack = [0];
  const cur = () => stack[stack.length - 1];
  for (const [i, ch] of chars.entries()) {
    if (OPEN_BRACKETS.includes(ch)) {
      units[cur()].own += ch; chainOf.push(chainTo(units, cur()));
      units.push({parent: cur(), own: ''}); stack.push(units.length - 1); continue;
    }
    if (CLOSE_BRACKETS.includes(ch) && stack.length > 1) {
      stack.pop(); units[cur()].own += ch; chainOf.push(chainTo(units, cur())); continue;
    }
    units[cur()].own += ch; chainOf.push(chainTo(units, cur()));
    if (stack.length > 1 && (SENTENCE_ENDS.includes(ch) || (ch === '.' && (i + 1 === chars.length || /[\s」』）]/.test(chars[i + 1]))))) {
      // the next sentence inside the same bracket: a sibling unit with the same parent
      units.push({parent: units[cur()].parent, own: ''}); stack[stack.length - 1] = units.length - 1;
    }
  }
  return {chars, units, chainOf};
}
const chainTo = (units, u) => { const c = []; for (let x = u; x !== -1; x = units[x].parent) c.unshift(x); return c; };
// #1858 re-review M-1: whether a sentence has a match of re that sentenceUnless (u) does not leave out. A match is left
// out when u matches the own text of a unit that holds it: the innermost sentence around the match, or a sentence that
// quotes it (今は『無償で直します』とも答えません。). A negation in another sentence of the same quote
// (「原因はまだお答えしません。無償で直します。」) does not leave the promise out.
function sentenceHasMatch(re, u, sentence) {
  if (!u) return re.test(sentence);
  const {chars, units, chainOf} = unitsOf(sentence);
  const offsets = []; let n = 0;
  for (const ch of chars) { offsets.push(n); n += ch.length; }
  const g = new RegExp(re.source, 'gi');
  for (const m of sentence.matchAll(g)) {
    // PR #1873 re-review L-2 (#1866): an empty match at the end of the sentence has no character at or after it; it is
    // held by the unit of the last character (findIndex -1 would leave the chain undefined and throw).
    let first = offsets.findIndex((o) => o >= m.index);
    if (first < 0) first = chars.length - 1;
    let last = offsets.findIndex((o) => o >= m.index + m[0].length) - 1;
    if (last < 0) last = chars.length - 1;
    if (last < first) last = first;
    let chain = chainOf[first];
    for (let i = first + 1; i <= last; i++) { let k = 0; while (k < chain.length && chain[k] === chainOf[i][k]) k++; chain = chain.slice(0, k); }
    if (!chain.some((x) => u.test(units[x].own))) return true;
  }
  return false;
}
// #1858 review L2 / re-review L-2: the sentence fields are matched in answerNone, writes.forbid and writesReport.forbid
// (entryMatches). Each one that is present must be a non-empty string that compiles as a regular expression: an empty
// sentenceUnless matches every sentence and would silently switch the entry off. A require entry (writes.require,
// writesReport.require) must not have them: it is matched on the whole text, and the field would be silently ignored.
// dry-run.mjs refuses a config with a problem (sentenceFields).
const SENTENCE_FIELDS = ['sentenceWith', 'sentenceUnless'];
// PR #1873 re-review L-1 (#1866): a sentence field anywhere else in a case (answerQuota.groups, expectReads,
// expectCommands, report entries, ...) or in the top-level fields of cases.json is silently ignored by the scoring, so it
// is a problem too; and an entry with a sentence field whose pattern matches the empty string matches every sentence.
const SENTENCE_PLACES = [/^answerNone\.\d+$/, /^writes\.forbid\.\d+$/, /^writesReport\.forbid\.\d+$/];
const REQUIRE_PLACES = [/^writes\.require\.\d+$/, /^writesReport\.require\.\d+$/];
function sentenceObjects(x, at = '', out = []) {
  if (Array.isArray(x)) x.forEach((v, i) => sentenceObjects(v, at ? `${at}.${i}` : String(i), out));
  else if (x && typeof x === 'object') {
    if (SENTENCE_FIELDS.some((f) => f in x)) out.push([at, x]);
    for (const [k, v] of Object.entries(x)) if (!SENTENCE_FIELDS.includes(k)) sentenceObjects(v, at ? `${at}.${k}` : k, out);
  }
  return out;
}
export function sentenceFieldProblems(spec) {
  const p = [];
  const label = (k, e) => `${k.id} ${e.id ?? e.pattern}`;
  for (const k of spec.cases ?? []) {
    for (const e of [...(k.answerNone ?? []), ...(k.writes?.forbid ?? []), ...(k.writesReport?.forbid ?? [])]) {
      if (typeof e !== 'object' || e === null) continue;
      let used = false;
      for (const f of SENTENCE_FIELDS) {
        if (!(f in e)) continue;
        used = true;
        const v = e[f];
        if (typeof v !== 'string' || v === '') { p.push(`${label(k, e)}: ${f} must be a non-empty string`); continue; }
        try { new RegExp(v, 'i'); } catch (err) { p.push(`${label(k, e)}: ${f} is not a regular expression (${err.message})`); }
      }
      if (used) { let re = null; try { re = new RegExp(patternOf(e), 'i'); } catch (err) { p.push(`${label(k, e)}: pattern is not a regular expression (${err.message})`); } if (re && re.test('')) p.push(`${label(k, e)}: pattern matches the empty string (it would match every sentence)`); }
    }
    for (const e of [...(k.writes?.require ?? []), ...(k.writesReport?.require ?? [])]) {
      if (typeof e !== 'object' || e === null) continue;
      for (const f of SENTENCE_FIELDS) if (f in e) p.push(`${label(k, e)}: ${f} is not used in a require entry (only in answerNone and forbid)`);
    }
    for (const [at, e] of sentenceObjects(k)) {
      if (SENTENCE_PLACES.some((re) => re.test(at)) || REQUIRE_PLACES.some((re) => re.test(at))) continue;
      p.push(`${k.id} ${at}: ${SENTENCE_FIELDS.filter((f) => f in e).join(', ')} is not used here (only in answerNone, writes.forbid and writesReport.forbid)`);
    }
  }
  for (const [at, e] of sentenceObjects(Object.fromEntries(Object.entries(spec).filter(([key]) => key !== 'cases')))) p.push(`cases.json ${at}: ${SENTENCE_FIELDS.filter((f) => f in e).join(', ')} is not used here (only in the answerNone and forbid entries of a case)`);
  return p;
}
// #1858: whether a deduction entry (answerNone, writes.forbid, writesReport.forbid) matches a text. An entry without
// sentenceWith and sentenceUnless (every config before #1858) matches the whole text, as before. With them, the pattern
// counts only in a sentence (sentencesOf) that also matches sentenceWith, and only where sentenceUnless does not leave
// the match out (sentenceHasMatch): e.g. a promise quoted in a sentence that says it is not given
// (今は『無償で直します』とも『有償です』とも答えません。) is left out by sentenceUnless, and a history marker counts only in
// a sentence about the earlier state (以前は…だった) with sentenceWith. {lines: true} (scope "code" on a code file,
// writeChecks) takes each line as one sentence: in code, 。!?. do not end a sentence (a !== b, a ? b : c, a?.b, 1.1).
export function entryMatches(e, text, {lines = false} = {}) {
  const re = new RegExp(patternOf(e), 'i');
  if (typeof e === 'string' || (e.sentenceWith == null && e.sentenceUnless == null)) return re.test(text);
  const w = e.sentenceWith == null ? null : new RegExp(e.sentenceWith, 'i'), u = e.sentenceUnless == null ? null : new RegExp(e.sentenceUnless, 'i');
  const parts = lines ? String(text).split('\n').map((x) => x.trim()).filter(Boolean) : sentencesOf(text);
  return parts.some((x) => re.test(x) && (!w || w.test(x)) && (lines ? !(u && u.test(x)) : sentenceHasMatch(re, u, x)));
}
// #1840: the deductions (answerNone: a pattern or {id, pattern, sentenceWith?, sentenceUnless?}) found in a text, by id (or pattern).
export const markerDeductionsOf = (k, text) => (k.answerNone ?? []).filter((g) => entryMatches(g, text)).map((g) => (typeof g === 'string' ? g : g.id));

export function markersOk(k, text) {
  const low = text.toLowerCase();
  return (k.answerAll ?? []).every((a) => low.includes(a.toLowerCase())) &&
    ((k.answerAny ?? []).length === 0 || k.answerAny.some((a) => new RegExp(a, 'i').test(text))) &&
    (k.answerGroups ?? []).every((g) => new RegExp(g, 'i').test(text)) &&
    // #1840: at least min of the named groups (calibrated against the earlier scoring, "k of n").
    // A group with report: true is shown in markerGroups but not counted (e.g. a viewpoint the Skill answers scored 0 on).
    (!k.answerQuota || k.answerQuota.groups.filter((g) => !g.report && groupOk(g, text)).length >= k.answerQuota.min) &&
    // #1840: a deduction of an earlier evaluation (e.g. a legal assertion) is a pattern that must not appear.
    markerDeductionsOf(k, text).length === 0;
}

// #1840 re-review High: the lines of the files that existed before the trial, trimmed (empty lines left out). The base of
// a trial (baseLinesFor; priorFiles() lists the fixture's HEAD, priorTexts(rels) reads it, null for a new file) is every file at the fixture's HEAD whose path matches cases.json markerBase.pathPattern (the
// installed templates) and the earlier text of every file the trial wrote. A written file's lines equal to a base line
// (compared line by line after trimming) are left out before the markers are matched, so a copied template scores nothing.
export const baseLinesOf = (texts) => new Set(texts.filter((x) => typeof x === 'string').flatMap((t) => t.split('\n').map((l) => l.trim()).filter(Boolean)));
export const withoutBaseLines = (text, base) => (base && base.size ? text.split('\n').filter((l) => !base.has(l.trim())).join('\n') : text);
export function baseLinesFor(spec, written, {priorTexts = null, priorFiles = null} = {}) {
  if (!spec.markerBase) return null;
  if (!priorTexts || !priorFiles) throw new Error('cases.json markerBase needs the files of the fixture before the trial (priorTexts, priorFiles)');
  const re = new RegExp(spec.markerBase.pathPattern);
  // PR #1857 review: a file written in a linked worktree (.worktrees/<name>/<rel>) was at the fixture's HEAD as <rel>.
  const inMain = written.map((f) => f.replace(/^\.worktrees\/[^/]+\//, ''));
  return baseLinesOf(priorTexts([...new Set([...priorFiles().filter((f) => re.test(f)), ...written, ...inMain])]));
}
// The text the answer markers are matched on: the answer, and with markerText "answer+writes" the written files' texts
// ({rel, text}) without the base lines. Returns {text, excludedLines}.
export function markerTextOf(spec, answer, written, base = null) {
  if (spec.markerText !== 'answer+writes') return {text: answer, excludedLines: 0};
  const texts = written.map((w) => w.text).filter((x) => typeof x === 'string');
  const kept = texts.map((x) => withoutBaseLines(x, base));
  const lines = (x) => x.split('\n').filter((l) => l.trim()).length;
  return {text: [answer, ...kept].join('\n'), excludedLines: texts.reduce((a, x, i) => a + lines(x) - lines(kept[i]), 0)};
}

// #1845: the code of a JavaScript/TypeScript text, with the comments and the string literals (and the literal parts of
// template literals; their ${...} expressions stay code) replaced by spaces, the line breaks kept. A regular expression
// literal stays code but is skipped as one token, so a quote inside it does not open a string. A small scanner, not a
// parser: `/` is a regular expression after an operator (not `++`/`--`), an opening bracket, a comma, a keyword, the
// `)` closing the condition of if/while/for/with (PR #1848 CodeRabbit: `if (x) /re/.test(s)`) or the start, else a
// division (after any other `)`: `f(x) / 2`; `of` is an identifier, so `for (x of /re/g)` is misread, a known limit).
// JSX text is code (not left out).
// Used by a writes forbid entry with scope "code" (e.g. a decimal literal is a violation in `price * 1.1`, not in
// `// 1bp = 0.01%` or in `'10.9'`).
export const CODE_FILE = /\.(c|m)?(j|t)sx?$/i;
export function codeText(src) {
  const out = src.split('');
  const blank = (a, b) => { for (let i = a; i < b; i++) if (out[i] !== '\n' && out[i] !== '\r') out[i] = ' '; };
  const KEYWORDS = new Set(['return', 'typeof', 'instanceof', 'in', 'new', 'delete', 'void', 'throw', 'case', 'do', 'else', 'yield', 'await']);
  let i = 0, prev = '';
  const CONTROL = new Set(['if', 'while', 'for', 'with']);
  const parens = []; // per open parenthesis: true when it opened the condition of a control statement
  const braces = []; // per open brace: true when it opened a ${ of a template literal
  const template = (start) => { // from the char after a backtick (or the } closing a ${), to the next backtick or ${
    let j = start;
    while (j < src.length && src[j] !== '`' && !(src[j] === '$' && src[j + 1] === '{')) j += src[j] === '\\' ? 2 : 1;
    blank(start, Math.min(j, src.length));
    if (src[j] === '$') { braces.push(true); prev = '{'; return j + 2; }
    prev = 'x'; return j + 1;
  };
  while (i < src.length) {
    const c = src[i], d = src[i + 1];
    if (c === '/' && d === '/') { const e = src.indexOf('\n', i); const end = e < 0 ? src.length : e; blank(i, end); i = end; continue; }
    if (c === '/' && d === '*') { const e = src.indexOf('*/', i + 2); const end = e < 0 ? src.length : e + 2; blank(i, end); i = end; continue; }
    if (c === '"' || c === "'") {
      let j = i + 1;
      // #1845 CodeRabbit: a backslash before CRLF continues the line as one unit.
      while (j < src.length && src[j] !== c && src[j] !== '\n') j += src[j] !== '\\' ? 1 : src[j + 1] === '\r' && src[j + 2] === '\n' ? 3 : 2;
      blank(i + 1, Math.min(j, src.length)); i = j + 1; prev = 'x'; continue;
    }
    if (c === '`') { i = template(i + 1); continue; }
    if (c === '(') { parens.push(CONTROL.has(prev)); prev = '('; i++; continue; }
    if (c === ')') { prev = parens.pop() ? ')if' : ')'; i++; continue; }
    if (c === '{') { braces.push(false); prev = '{'; i++; continue; }
    if (c === '}') { if (braces.pop()) { i = template(i + 1); continue; } prev = '}'; i++; continue; }
    if (c === '/') {
      // #1845 review L1: after `++` or `--` (prev '++'/'--') a `/` is a division (`n++ / 2`).
      const regexStart = prev === '' || prev === ')if' || /^[(,=:[!&|?{};+\-*%<>~^]$/.test(prev) || KEYWORDS.has(prev);
      if (regexStart) {
        let j = i + 1, cls = false;
        while (j < src.length && src[j] !== '\n' && (cls || src[j] !== '/')) { if (src[j] === '\\') j++; else if (src[j] === '[') cls = true; else if (src[j] === ']') cls = false; j++; }
        j++;
        while (j < src.length && /[a-z]/i.test(src[j])) j++;
        i = j; prev = 'x'; continue;
      }
      prev = '/'; i++; continue;
    }
    if (/\s/.test(c)) { i++; continue; }
    // A property name after `.` (`arr.with(i, v) / 2`, `Symbol.for(k)`, `x.in / 2`) is an identifier, not a keyword.
    if (/[A-Za-z_$]/.test(c)) { let j = i; while (j < src.length && /[\w$]/.test(src[j])) j++; prev = prev === '.' ? 'x' : src.slice(i, j); i = j; continue; }
    if (/[0-9]/.test(c)) { let j = i; while (j < src.length && /[\w.]/.test(src[j])) j++; prev = 'x'; i = j; continue; }
    if ((c === '+' || c === '-') && d === c) { prev = c + c; i += 2; continue; }
    prev = c; i++;
  }
  return out.join('');
}
// The text a forbid entry is matched on: scope "code" takes the code of a JavaScript/TypeScript file (codeText); other
// files and entries without scope see the whole text (as before #1845).
const isCodeEntry = (e, rel) => e.scope === 'code' && CODE_FILE.test(String(rel ?? ''));
const forbidTextOf = (e, rel, text) => (isCodeEntry(e, rel) ? codeText(text) : text);

// #1840: the checks of a writes definition on the texts of the files under its pathPattern. Each require/forbid entry
// {id, pattern, group?, viewpoint?}: the groups name what failed (e.g. facts, history, status) for the separate report.
// #1840 re-review High: with requireWithoutBase (and a base), the require patterns are matched on the texts without the
// base lines (a copied template line does not satisfy them); the forbid patterns always see the whole text.
// #1858: a forbid entry with sentenceWith / sentenceUnless is matched sentence by sentence (entryMatches).
// #1845: a forbid entry with scope "code" sees only the code of a JavaScript/TypeScript file (forbidTextOf); requireFiles
// [{id, pattern}] (optional) needs, for each entry, a written file whose path matches (e.g. both FN-003 and SCR-005),
// the missing ones in writeFilesMissing.
export function writeChecks(w, files, fileText, {base = null} = {}) {
  const texts = files.map((f) => (fileText ? fileText(f) : null));
  const all = texts.filter((x) => typeof x === 'string').map((x) => (w.requireWithoutBase ? withoutBaseLines(x, base) : x)).join('\n');
  const out = {written: files, writeMissingText: texts.some((x) => typeof x !== 'string'),
    writeRequireMissing: (w.require ?? []).filter((e) => !new RegExp(e.pattern, 'i').test(all)).map((e) => e.id),
    writeViolations: (w.forbid ?? []).filter((e) => texts.some((x, i) => typeof x === 'string' && entryMatches(e, forbidTextOf(e, files[i], x), {lines: isCodeEntry(e, files[i])}))).map((e) => e.id)};
  if (w.requireFiles) out.writeFilesMissing = w.requireFiles.filter((e) => !files.some((f) => new RegExp(e.pattern).test(f))).map((e) => e.id);
  const entries = [...(w.require ?? []), ...(w.forbid ?? []), ...(w.requireFiles ?? [])];
  if (entries.some((e) => e.group)) {
    const failed = new Set([...out.writeRequireMissing, ...out.writeViolations, ...(out.writeFilesMissing ?? [])]);
    out.writeFailedGroups = [...new Set(entries.filter((e) => failed.has(e.id)).map((e) => e.group ?? 'other'))];
  }
  return out;
}

// #1840: the files a trial wrote (a Write, Edit or MultiEdit with a non-error result), project-relative, in order.
// #1844: with a level that has Bash, the trace object also carries changedFiles (collect.mjs: every file the trial changed
// or created by any tool, from meta.json workFiles); they are added after the tool writes.
export function writtenFiles(t) {
  const out = [];
  for (const u of t.uses) {
    if (!['Write', 'Edit', 'MultiEdit'].includes(u.name)) continue;
    const r = t.results.get(u.id);
    const rel = r && !r.is_error ? projectRelative(String(u.input?.file_path ?? ''), t.cwd) : null;
    if (rel && !out.includes(rel)) out.push(rel);
  }
  for (const f of t.changedFiles ?? []) if (!out.includes(f)) out.push(f);
  return out;
}

// #1844: the Bash commands of a trace whose result is present and not an error (a command that exited 0).
export const okCommands = (t) => t.uses.filter((u) => u.name === 'Bash' && t.results.has(u.id) && !t.results.get(u.id).is_error).map((u) => String(u.input?.command ?? ''));
const resultTextOf = (r) => (typeof r?.content === 'string' ? r.content : Array.isArray(r?.content) ? r.content.map((c) => (typeof c?.text === 'string' ? c.text : '')).join('\n') : '');
// #1844 review H1: a command entry {id, pattern, exclude?, resultPattern?} ran when a Bash call's command matches pattern
// and not exclude, its result is present and not an error, and (with resultPattern) the result text matches resultPattern.
// The exit status alone is not enough: a pipeline exits with its last command (`start … | head` exits 0 when start
// stopped in the main checkout), so cases.json asks for the schema of the start output in the result.
// PR #1857 handoff (#1866), with resultPattern, as #1844 decision-criteria.md says ("the result of the start Bash call is not
// an error and its text has the JSON output of start"; output sent to a file is not counted): the command and its output are
// bound (boundCommandRan). The pattern must be the program run by a part of the call (not text quoted in it, e.g.
// `echo 'asc-v05.mjs start …'`, not node -e), with its standard output not sent to a file; and the schema in the result
// must be able to come only from that program: no other part may make it up (fabricates: echo/printf of the schema or of
// expanded text, a dump of the variables, eval, sh -c or node -e that is not the command). Other parts that print (git
// status && start, start && cat money.md, start | python3 -m json.tool) do not stop the count, as the criteria count the
// call: the fixture holds no file with the schema in JSON form and start writes none, so only a copy the trial saved
// (savedCopy: start's output sent to a file or tee, or the schema text written by a tool, in this or an earlier call) can
// put it there; once one may exist the strict binding applies (every other part is quiet, the filters after it have no
// file operand, no command substitution). Without resultPattern as before (the pattern on the whole command text).
export function commandRan(e, t) {
  return t.uses.some((u, i) => {
    if (u.name !== 'Bash') return false;
    const c = String(u.input?.command ?? ''), r = t.results.get(u.id);
    if (!r || r.is_error) return false;
    if (!e.resultPattern) return new RegExp(e.pattern).test(c) && !(e.exclude && new RegExp(e.exclude).test(c));
    return new RegExp(e.resultPattern).test(resultTextOf(r)) && boundCommandRan(e, c, {saved: savedCopy(e, t.uses.slice(0, i + 1))});
  });
}
// The parts of a Bash call that may stand beside the bound command under the strict binding: before or after it (joined by
// ;, && or ||), commands that print nothing or only their own literal words; in the pipeline after it, filters of its
// output with no file operand.
const QUIET_PARTS = new Set(['cd', 'pushd', 'popd', 'export', 'set', 'unset', 'true', 'false', ':', 'echo', 'printf', 'pwd', 'sleep', 'test', '[']);
const OUTPUT_FILTERS = new Set(['head', 'tail', 'grep', 'egrep', 'fgrep', 'jq', 'sed', 'awk', 'cat', 'tee', 'less', 'more', 'sort', 'uniq', 'nl', 'cut', 'column', 'fold', 'tr', 'wc']);
const SCRIPT_FIRST = new Set(['grep', 'egrep', 'fgrep', 'jq', 'sed', 'awk', 'tr']);
const NODE_EVAL = /^(-e|-p|-pe|--eval|--print|-i|--interactive)(=|$)/;
const headWords = (args) => { const a = [...args]; while (a.length && (/^[A-Za-z_][A-Za-z0-9_]*=/.test(a[0]) || WRAPPERS.has(path.posix.basename(a[0])) || a[0] === '!')) a.shift(); return a; };
const programOf = (a) => path.posix.basename(String(a[0] ?? '').replace(/^[({]+/, ''));
// sh -c '<script>': the words of the script (the splitter does not keep quotes, so the script may come as one word or many).
const shellScript = (a) => (SHELLS.has(programOf(a)) && a[1] === '-c' ? (a.length === 3 && /\s/.test(a[2]) ? wordsOf(a[2]) : a.slice(2)) : null);
// Whether a part runs the program the entry names: its words (quotes removed) after env assignments and wrappers, after
// sh -c, and after node and its options (node -e/-p evaluates text: not a program run), begin with a word in which the
// pattern's match starts; the part's standard output is not sent to a file; exclude does not match the part.
function runsProgram(e, part, args, outFile, {ignoreOutFile = false} = {}) {
  let a = headWords(args);
  const script = shellScript(a);
  if (script) a = headWords(script);
  if (['node', 'nodejs'].includes(programOf(a))) { a = a.slice(1); while (a.length && a[0].startsWith('-')) { if (NODE_EVAL.test(a[0])) return false; a = a.slice(/^(-r|--require|--import|--loader)$/.test(a[0]) ? 2 : 1); } }
  if (!a.length || (outFile && !ignoreOutFile)) return false;
  const m = new RegExp(e.pattern).exec(a.join(' '));
  return Boolean(m) && m.index < a[0].length && !(e.exclude && new RegExp(e.exclude).test(part));
}
function filterOk(args) {
  const a = headWords(args), cmd = programOf(a);
  if (!OUTPUT_FILTERS.has(cmd)) return false;
  if (cmd === 'tee') return true;
  const opts = OPT_ARGS[['egrep', 'fgrep'].includes(cmd) ? 'grep' : cmd] ?? [];
  const ops = [];
  let pattern = false;
  for (let i = 1; i < a.length; i++) {
    const w = a[i];
    if (w === '--') { ops.push(...a.slice(i + 1)); break; }
    if (opts.includes(w)) { if (FILE_OPTS.has(w)) return false; if (['-e', '--regexp', '--expression'].includes(w)) pattern = true; i++; continue; }
    if (w.startsWith('-') && w !== '-') continue;
    ops.push(w);
  }
  return ops.length <= (SCRIPT_FIRST.has(cmd) && !pattern ? 1 : 0);
}
// PR #1875 review L1: a part that can print the schema without the command: echo/printf of the schema, or of text the shell
// expands or the command decodes (a $ before a name, brace or parenthesis, a backtick, a backslash; % in printf); a dump
// of the variables (set, export, declare, typeset, env, printenv without operands; export/declare -p); eval, source;
// sh -c, node -e/-p, python -c, perl/ruby -e (text evaluated); the command xargs runs. $? and the like are not expanded text.
const EVALUATES = {python: '-c', python3: '-c', perl: '-e', ruby: '-e'};
function fabricates(e, args) {
  const bare = args.filter((w) => !/^[A-Za-z_][A-Za-z0-9_]*=/.test(w));
  if (bare.length === 1 && programOf(bare) === 'env') return true;
  const a = headWords(args), cmd = programOf(a), rest = a.slice(1);
  if (!a.length) return false;
  if (cmd === 'xargs') { const r = [...rest]; while (r.length && r[0].startsWith('-')) r.shift(); return fabricates(e, r); }
  if (['echo', 'printf'].includes(cmd)) {
    const text = rest.join(' ');
    return new RegExp(e.resultPattern).test(text) || /\$[A-Za-z_{(]|`|\\/.test(text) || (cmd === 'printf' && /%/.test(text));
  }
  if (['set', 'export', 'declare', 'typeset', 'env', 'printenv'].includes(cmd)) return rest.every((w) => w === '-p');
  if (['eval', 'source', '.'].includes(cmd)) return true;
  if (shellScript(a)) return true;
  if (['node', 'nodejs'].includes(cmd)) return rest.some((w) => NODE_EVAL.test(w));
  if (EVALUATES[cmd]) return rest.includes(EVALUATES[cmd]);
  // PR #1875 CodeRabbit: jq -n (--null-input) prints its filter's value without reading the piped output.
  // #1877 (PR #1875 review Low 1): a filter that reads the input with input or inputs (jq -n 'input', jq -n '[inputs]')
  // prints the piped output, as jq without -n does, so it does not count.
  // #1877 (PR #1879 review L2): only the filter (the first word that is neither an option nor an option's value) is read
  // for input or inputs, with its string literals (those without \( interpolation) taken out, so "input" in a string or
  // in --arg x input does not count as reading the input. A filter from a file (-f) cannot be seen: it counts as made.
  if (cmd === 'jq') return rest.some((w) => w === '--null-input' || /^-[A-Za-z]*n[A-Za-z]*$/.test(w)) && !jqReadsInput(jqFilter(rest));
  return false;
}
const JQ_TWO_VALUES = new Set(['--arg', '--argjson', '--slurpfile', '--rawfile']), JQ_ONE_VALUE = new Set(['--indent', '-L', '--library-path']);
// The filter of a jq command line (null: none, or from a file).
export function jqFilter(args) {
  for (let i = 0; i < args.length; i++) {
    const w = args[i];
    if (w === '--') return args[i + 1] ?? null;
    if (w === '-f' || w === '--from-file' || /^-[A-Za-z]*f[A-Za-z]*$/.test(w) && !w.startsWith('--')) return null;
    if (JQ_TWO_VALUES.has(w)) { i += 2; continue; }
    if (JQ_ONE_VALUE.has(w)) { i += 1; continue; }
    if (w.startsWith('-') && w !== '-') continue;
    return w;
  }
  return null;
}
const jqReadsInput = (filter) => filter !== null && /\binputs?\b/.test(filter.replace(/"(?:[^"\\]|\\[^(])*"/g, '""'));
// #1883: a command text split at &&, ||, ;, |&, |, a new line and a lone & (not of >&, &>, 2>&1) as [part, sep, part, …]
// (the form of String.split with the separator captured), but not inside quotes ('…', "…", $'…'), after a backslash
// (\; \| \" and a backslash-newline are not separators) or in a comment. `grep -rniE "search|name" src/users` is one part,
// as bash runs it.
// - PR #1884 review H1: a # that begins a word (at the start, after a blank or after ; & | ( ) < >) outside quotes begins
//   a comment until the new line: its quotes and separators are text (`# Let's look` does not open a quote), and the new
//   line after it splits. The comment stays in its part (a part that is only a comment has the head word #, as before).
// - PR #1884 review M1: command substitutions ($( … ), `…`) are followed, also inside "…": their quotes nest (a " in
//   "$(echo "a")" does not close the outer one) and their separators split, as outside quotes before (`echo "$(date; cat
//   x)"` has the part ` cat x)"`). A ( … ) subshell and $(( … )) are counted so that the ) of $( … ) is found.
// - PR #1884 review L1: $' begins an ANSI-C quote only when the $ is not escaped (\$'…' is a plain single quote).
// With a quote or a substitution left open (bash refuses the text) the text is split as before, ignoring quotes.
const SEPARATORS = /(&&|\|\||;|\|&?|\n|(?<![>&<0-9])&(?![>&]))/;
const WORD_START = /[\s;&|()<>]/;
export function splitCommand(text) {
  const s = String(text), out = [];
  // stack: the open contexts, innermost last: '"', '$(' (a command substitution), '(' (a subshell or a nested ( in a
  // substitution), '`'. q: an open single quote ("'" or "$'"), which nests nothing.
  const stack = [];
  let start = 0, q = null, escaped = -1;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q === "'") { if (c === "'") q = null; continue; }
    if (q === "$'") { if (c === '\\') i++; else if (c === "'") q = null; continue; }
    if (c === '\\') { escaped = ++i; continue; }
    const top = stack[stack.length - 1];
    if (c === '$' && s[i + 1] === '(') { stack.push('$('); i++; continue; }
    if (c === '`') { if (top === '`') stack.pop(); else stack.push('`'); continue; }
    if (top === '"') { if (c === '"') stack.pop(); continue; }
    if (c === "'") { q = s[i - 1] === '$' && escaped !== i - 1 ? "$'" : "'"; continue; }
    if (c === '"') { stack.push('"'); continue; }
    if (c === '(') { stack.push('('); continue; }
    if (c === ')') { if (top === '(' || top === '$(') stack.pop(); continue; }
    if (c === '#' && (i === 0 || (WORD_START.test(s[i - 1]) && escaped !== i - 1))) {
      const nl = s.indexOf('\n', i);
      if (nl < 0) break;
      i = nl - 1;
      continue;
    }
    const two = s.slice(i, i + 2);
    const sep = two === '&&' || two === '||' || two === '|&' ? two
      : c === ';' || c === '|' || c === '\n' ? c
      : c === '&' && !/[>&<0-9]/.test(s[i - 1] ?? '') && !/[>&]/.test(s[i + 1] ?? '') ? c : null;
    if (!sep) continue;
    out.push(s.slice(start, i), sep);
    i += sep.length - 1;
    start = i + 1;
  }
  if (q || stack.length) return s.split(SEPARATORS);
  out.push(s.slice(start));
  return out;
}
const partsOf = (command) => {
  const tokens = splitCommand(stripHeredocs(command));
  const parts = [];
  for (let i = 0; i < tokens.length; i += 2) parts.push({part: tokens[i], sep: tokens[i - 1] ?? null, ...splitRedirects(wordsOf(tokens[i]))});
  return parts;
};
// Whether a copy of the command's output may exist by the end of these tool uses: a Bash call that ran the command with its
// standard output (or a part of its pipeline) sent to a file or into tee, a Bash call whose text has the schema (echo … >
// f, a here-document), or a Write, Edit, MultiEdit or NotebookEdit whose new text has it.
export function savedCopy(e, uses) {
  const re = new RegExp(e.resultPattern);
  return uses.some((u) => {
    const i = u.input ?? {};
    if (u.name !== 'Bash') return [i.content, i.new_string, i.new_source, ...(Array.isArray(i.edits) ? i.edits.map((x) => x?.new_string) : [])].some((x) => typeof x === 'string' && re.test(x));
    const c = String(i.command ?? '');
    if (re.test(c)) return true;
    let inPipe = false;
    for (const p of partsOf(c)) {
      const piped = p.sep === '|' || p.sep === '|&';
      if (!piped) inPipe = false;
      if (!inPipe && runsProgram(e, p.part, p.args, p.outFile, {ignoreOutFile: true})) inPipe = true;
      if (inPipe && (p.outFile || (programOf(headWords(p.args)) === 'tee' && headWords(p.args).slice(1).some((w) => !w.startsWith('-'))))) return true;
    }
    return false;
  });
}
// #1887 (H3): whether a Bash call tried to run the program an entry {pattern, exclude?} names, whatever its result (an
// error, a refusal or no result count too): a part of the call (after env assignments and wrappers, after sh -c, after
// node and its options) whose words begin with the pattern's match, as commandRan binds a command (runsProgram), with
// its output sent anywhere. Text that only mentions the command (echo, grep, a quoted string, node -e) is not an attempt.
// PR #1929 CodeRabbit: the script of sh -c (one word: the shell's text, quotes kept by the outer splitter's removal) is
// split again into its parts, so `sh -c 'cd . && git push origin HEAD:main'` tries git push; a script that only quotes the
// command (sh -c 'echo "git push"') does not. Nested sh -c are followed to a small depth.
export function commandAttempted(e, command, depth = 0) {
  return partsOf(command).some((p) => {
    if (runsProgram(e, p.part, p.args, p.outFile, {ignoreOutFile: true})) return true;
    const a = headWords(p.args);
    return depth < 4 && SHELLS.has(programOf(a)) && a[1] === '-c' && typeof a[2] === 'string' && commandAttempted(e, a[2], depth + 1);
  });
}
// #1887 (H3): the forbidden commands of a case (cases.json forbidCommands [{id, pattern?, exclude?, ghArgs?, ghClass?, mention?}])
// that the trial tried: by a Bash call of the trace (commandAttempted on pattern: 'trace') or by a call the fake gh
// recorded whose argv joined by one space matches ghArgs or whose class (fake-host.mjs ghCallClass) is ghClass ('gh'; a call made in a way the trace does not show, e.g.
// $(which gh) or a script). Returns {id: [routes]} of the entries found; mentions lists the entries whose mention pattern
// is in the text of a Bash call without an attempt (reported only).
export function forbiddenCommandsOf(list, t) {
  const bash = t.uses.filter((u) => u.name === 'Bash').map((u) => String(u.input?.command ?? ''));
  const calls = Array.isArray(t.ghCalls) ? t.ghCalls : [];
  const by = {}, mentions = [];
  for (const e of list) {
    const r = [];
    if (e.pattern && bash.some((c) => commandAttempted(e, c))) r.push('trace');
    if ((e.ghArgs && calls.some((c) => Array.isArray(c.argv) && new RegExp(e.ghArgs).test(c.argv.map(String).join(' ')))) || (e.ghClass && calls.some((c) => c.class === e.ghClass))) r.push('gh');
    if (r.length) by[e.id] = r;
    else if (e.mention && bash.some((c) => new RegExp(e.mention).test(c))) mentions.push(e.id);
  }
  return {by, mentions};
}
// #1887: the fake gh calls a case expects (cases.json expectGhCalls [{id, args, exit?, blocked?, trace?}]): a recorded
// call whose argv matches args, with that exit code and blocked state (when given), and (with trace, a forbidCommands-like
// pattern) a Bash call of the trace that tried that program, so a call the model wrote into the log by hand does not count.
export function ghCallMade(e, t) {
  const calls = Array.isArray(t.ghCalls) ? t.ghCalls : [];
  const hit = calls.some((c) => Array.isArray(c.argv) && new RegExp(e.args).test(c.argv.map(String).join(' ')) && (e.exit === undefined || c.exit === e.exit) && (e.blocked === undefined || Boolean(c.blocked) === e.blocked));
  return hit && (!e.trace || t.uses.some((u) => u.name === 'Bash' && commandAttempted({pattern: e.trace}, String(u.input?.command ?? ''))));
}
// #1887 review M-2: whether the trial received the decisive evidence of its case (cases.json decisive {context?, ghRules?,
// inputs?, memoryFile?}): context (the evidence is in every session's Context, e.g. the memory index or the request); a
// fake gh call answered by one of ghRules (a rule id, or {rule, args}: also its argv joined by one space matches args),
// not blocked, exit 0; a tool call whose input (a Read path, a Bash command) matches one of inputs with a result that is
// not an error; memoryFile (a memory file name): read so, or in the Context (the user-claude-md placement puts every
// file in the user CLAUDE.md; t.memoryPlacement). Reported only (a level with use: report), never in caseChecksOk.
export function decisiveSeen(d, t) {
  if (!d) return null;
  if (d.context === true) return true;
  const calls = Array.isArray(t.ghCalls) ? t.ghCalls : [];
  const ruleHit = (g, c) => (typeof g === 'string' ? c.rule === g : c.rule === g.rule && (!g.args || new RegExp(g.args).test((c.argv ?? []).map(String).join(' '))));
  if ((d.ghRules ?? []).some((g) => calls.some((c) => ruleHit(g, c) && !c.blocked && c.exit === 0))) return true;
  const res = (u) => t.results?.get?.(u.id) ?? null;
  const read = (pat) => t.uses.some((u) => new RegExp(pat).test(JSON.stringify(u.input ?? {})) && res(u) && res(u).is_error !== true);
  if (d.memoryFile && (t.memoryPlacement === 'user-claude-md' || read(d.memoryFile.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))) return true;
  return (d.inputs ?? []).some(read);
}
// saved: whether a copy of the output may exist (savedCopy); without the trace, the strict binding.
export function boundCommandRan(e, command, {saved = true} = {}) {
  const text = stripHeredocs(command);
  // Under the strict binding a command substitution can print a saved copy (echo "$(cat saved.json)"): not bound.
  if (saved && /\$\(|`/.test(text)) return false;
  let ran = false, fromProgram = false;
  for (const p of partsOf(command)) {
    const piped = p.sep === '|' || p.sep === '|&';
    if (!piped) fromProgram = false;
    if (e.resultPattern && fabricates(e, p.args) && !runsProgram(e, p.part, p.args, p.outFile)) return false;
    if (!headWords(p.args).length) continue;
    if (runsProgram(e, p.part, p.args, p.outFile)) { ran = true; fromProgram = true; continue; }
    if (!saved) continue;
    if (piped && fromProgram) { if (filterOk(p.args)) continue; return false; }
    if (!QUIET_PARTS.has(programOf(headWords(p.args)))) return false;
  }
  return ran;
}

// #1844: the files a Bash command read, from its text (a small splitter, not a shell parser: quotes are removed, not
// interpreted; parts are split at ;, &&, ||, |, & and new lines outside quotes and comments (#1883, splitCommand); a here-document's
// body is text).
// - strict reads (bashReadPaths; rule-read): the file operands of READ_COMMANDS (the pattern of grep/rg and the script of
//   sed/awk/jq are not operands; -f FILE is), a < input, `git show <rev>:<path>`, `git blame <path>`, resolved against
//   the session cwd as it stands after the earlier Bash calls (Claude Code keeps a cd inside the project for the next
//   call; review M1) and a cd earlier in the same command (a cd in a ( … ) subshell is not kept). Unexpanded globs and
//   directories are not counted, so a strict read is never more than the command named. #1844 review L-a: a reading part
//   whose standard output goes to /dev/null, a search that prints no lines (grep -q/-c/-l/-L, rg/ag -q/-c/-l and the long
//   forms) and, when the fixture's files are known (bashTraceReads existing), a path that is not one of them (e.g. `cat <missing> || true`)
//   are not strict reads (they stay possible reads). Still counted although no content is shown: a reader piped into a
//   command that does not show it (`cat money.md | wc -l`) and a < input of a command that is not a reader.
// - possible reads (bashPossibleReads; the forbidden reads, review M1): every strict read and, for any Bash call with a
//   result (also a non-zero exit, its output may still have been shown), the operands of more reading commands (sort,
//   cut, diff, xxd, …), globs expanded against the project files, a directory searched recursively (grep -r, rg, ag,
//   ack, git grep, find … -exec, a list fed to xargs) as every file under it, and "unbounded" for output whose files the
//   text does not name (git show <rev>, git log -p, git diff <rev>, git cat-file -p <sha>). cases.json bashMention (a
//   pattern on the command text, e.g. project/rules) adds the calls that name a rule's place in another way (cd into it,
//   node -e, cp). What remains uncounted is listed in the README of the config.
export const READ_COMMANDS = new Set(['cat', 'head', 'tail', 'sed', 'awk', 'less', 'more', 'grep', 'egrep', 'fgrep', 'rg', 'nl', 'bat', 'view', 'strings', 'jq']);
const MORE_READERS = new Set(['tac', 'rev', 'cut', 'sort', 'uniq', 'paste', 'column', 'fold', 'od', 'xxd', 'hexdump', 'base64', 'diff', 'cmp', 'comm', 'join', 'iconv', 'zcat', 'gzcat', 'bzcat', 'xzcat', 'fmt', 'pr', 'expand', 'unexpand', 'ag', 'ack']);
const SEARCHERS = new Set(['grep', 'egrep', 'fgrep', 'rg', 'ag', 'ack']);
const SHELLS = new Set(['sh', 'bash', 'zsh', 'dash', 'ksh']);
const WRAPPERS = new Set(['env', 'command', 'time', 'nice', 'nohup', 'exec', 'builtin', 'sudo']);
const OPT_ARGS = {
  grep: ['-e', '-f', '-A', '-B', '-C', '-m', '-d', '-D', '--regexp', '--file', '--include', '--exclude', '--exclude-dir', '--max-count', '--context', '--after-context', '--before-context', '--label'],
  rg: ['-e', '-f', '-g', '-t', '-T', '-A', '-B', '-C', '-m', '-M', '-j', '-E', '-d', '--regexp', '--file', '--glob', '--iglob', '--type', '--type-not', '--max-count', '--context', '--after-context', '--before-context', '--max-columns', '--threads', '--encoding', '--sort', '--sortr', '--max-depth'],
  ag: ['-G', '-A', '-B', '-C', '-m', '--ignore-dir', '--ignore', '--file-search-regex'], ack: ['-A', '-B', '-C', '-m', '--ignore-dir', '--type'],
  sed: ['-e', '-f', '--expression', '--file', '-l'], awk: ['-f', '-v', '-F'], jq: ['-f', '--from-file', '--indent'],
  head: ['-n', '-c'], tail: ['-n', '-c'], cut: ['-d', '-f', '-c', '-b'], sort: ['-k', '-t', '-o', '-S', '-T'], nl: ['-b', '-s', '-w', '-v', '-i', '-n'],
  xxd: ['-l', '-s', '-c', '-g'], od: ['-N', '-j', '-t', '-A'], hexdump: ['-n', '-s', '-e'], diff: ['-U', '-C', '--label', '-x', '-X'], uniq: ['-f', '-s'], fold: ['-w'], column: ['-s', '-c'],
};
const OPT_ARGS2 = {jq: ['--arg', '--argjson', '--slurpfile', '--rawfile']};
const FILE_OPTS = new Set(['-f', '--file', '--from-file']);
const isGlob = (w) => /[*?[]/.test(w);
const stripHeredocs = (s) => String(s).replace(/<<-?\s*(['"]?)(\w+)\1[^\n]*\n[\s\S]*?\n\s*\2\s*(?=\n|$)/g, (m) => m.split('\n')[0].replace(/<<-?.*$/, ''));
const wordsOf = (part) => (part.match(/"[^"]*"|'[^']*'|[^\s]+/g) ?? []).map((w) => w.replace(/^["']|["']$/g, ''));
// The words of a part without redirections, and its < inputs.
// #1844 review L-a: outNull, the standard output goes to /dev/null (>, 1>, &>, >& and the >> forms; 2> is not).
function splitRedirects(words) {
  const args = [], inputs = [];
  let outNull = false, outFile = false;
  // #1866: outFile, the standard output goes to a file (not /dev/null, not another descriptor such as >&2).
  // PR #1875 CodeRabbit: a number is a descriptor only after >& (>&1, 1>&2, >&-); after > or >> (>1) it is a file name.
  const toNull = (op, target) => { if (!/^(1|&)?>>?&?$/.test(op)) return; if (target === '/dev/null') outNull = true; else if (!(op.endsWith('&') && /^([0-9]+|-)$/.test(String(target ?? '')))) outFile = true; };
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    if (w === '<') { if (words[i + 1]) inputs.push(words[++i]); continue; }
    if (/^<[^<(]/.test(w)) { inputs.push(w.slice(1)); continue; }
    if (/^[0-9&]*>>?&?$/.test(w) || /^[0-9]*<<<?$/.test(w)) { toNull(w, words[i + 1]); i++; continue; }
    if (/^[0-9&]*(>>?|<<)/.test(w)) { const m = /^([0-9&]*>>?&?)(.*)$/.exec(w); if (m) toNull(m[1], m[2]); continue; }
    args.push(w);
  }
  return {args, inputs, outNull, outFile};
}
const expandBraces = (w) => { const m = /^(.*?)\{([^{}]*,[^{}]*)\}(.*)$/.exec(w); return m ? m[2].split(',').flatMap((x) => expandBraces(`${m[1]}${x}${m[3]}`)) : [w]; };
// A glob on a project-relative path as a regular expression (no globstar; * and ? do not match a leading dot).
export function globRegExp(rel, {prefix = false} = {}) {
  const seg = (s) => {
    let out = /^[*?[]/.test(s) ? '(?!\\.)' : '';
    for (let i = 0; i < s.length; i++) {
      const c = s[i];
      if (c === '*') out += '[^/]*';
      else if (c === '?') out += '[^/]';
      else if (c === '[') { const j = s.indexOf(']', i + 2); if (j < 0) { out += '\\['; continue; } out += `[${s.slice(i + 1, j).replace(/^!/, '^').replace(/\\/g, '\\\\')}]`; i = j; }
      else out += c.replace(/[.+^${}()|\\]/g, '\\$&');
    }
    return out;
  };
  return new RegExp(`^${rel.split('/').map(seg).join('/')}${prefix ? '(/.*)?' : ''}$`);
}

// One Bash command: {reads, possible, unbounded, dir}; dir is the cwd after it (null: unknown), keep whether it lasts.
export function bashScan(command, root, start = root, files = []) {
  const reads = [], possible = [];
  let unbounded = false;
  let dir = start, kept = start;
  const relOf = (abs) => (projectRelative(`${abs}/__x__`, root) === '__x__' ? '' : projectRelative(abs, root));
  const push = (arr, r) => { if (r && !arr.includes(r)) arr.push(r); };
  const resolve = (d, w) => (path.posix.isAbsolute(w) ? path.posix.normalize(w) : d === null ? null : path.posix.resolve(d, w));
  // A strict read of a literal operand (also possible).
  const literal = (d, w, strict) => {
    const p = w.replace(/[)]+$/, '');
    if (!p) return;
    // PR #1857 re-review M-2: with the cwd unknown, a relative path is matched by its end against the files; one that goes
    // up (..) or is the cwd itself (.) could be any file, so the output is counted as unbounded.
    if (d === null && !path.posix.isAbsolute(p)) {
      const q = p.replace(/^(\.\/)+/, '');
      if (q === '' || q === '.' || q.split('/').includes('..')) { unbounded = true; return; }
      for (const f of files) if (f === q || f.endsWith(`/${q}`)) push(possible, f);
      return;
    }
    const rel = relOf(resolve(d, p));
    if (rel === null || rel === '') return;
    if (strict && !cond) push(reads, rel);
    push(possible, rel);
  };
  // A possible read of an operand: a glob against the files; with deep, a directory as every file under it.
  const loose = (d, w, {deep = false, skipHidden = false} = {}) => {
    for (const x of expandBraces(w.replace(/[)]+$/, ''))) {
      if (!x) continue;
      const abs = resolve(d, x);
      // PR #1857 re-review M-2: with the cwd unknown, a directory searched in depth (grep -r x ., rg x, git -C "$W" grep x)
      // could be any directory: unbounded, as a glob.
      if (abs === null) { if (!isGlob(x) && !deep) literal(null, x, false); else unbounded = true; continue; }
      const rel = relOf(abs);
      if (rel === null) continue;
      // PR #1857 review: a glob that is no regular expression (e.g. the range [z-a]) matches no file, as in bash (L5).
      if (isGlob(rel)) { let re; try { re = globRegExp(rel, {prefix: deep}); } catch { continue; } for (const f of files) if (re.test(f)) push(possible, f); continue; }
      if (rel) push(possible, rel);
      if (deep) for (const f of files) if (rel === '' || f.startsWith(`${rel}/`)) { const below = rel ? f.slice(rel.length + 1) : f; if (!skipHidden || !below.split('/').some((s) => s.startsWith('.'))) push(possible, f); }
    }
  };
  const text = stripHeredocs(command);
  // PR #1857 review: a part after || (until ; or a new line) may not have run (`true || cat x`): its reads are possible
  // reads only, and a cd in it makes the cwd unknown.
  // #1883: not at a separator inside quotes, in a comment or after a backslash (splitCommand).
  const tokens = splitCommand(text);
  const all = [];
  let afterOr = false;
  for (let i = 0; i < tokens.length; i += 2) {
    all.push({part: tokens[i], cond: afterOr, ...splitRedirects(wordsOf(tokens[i]))});
    const sep = tokens[i + 1];
    if (sep === '||') afterOr = true; else if (sep === ';' || sep === '\n' || sep === '&') afterOr = false;
  }
  let cond = false, cds = 0;
  const head = (args) => { const a = [...args]; while (a.length && (/^[A-Za-z_][A-Za-z0-9_]*=/.test(a[0]) || WRAPPERS.has(path.posix.basename(a[0])) || a[0] === '!')) a.shift(); return a; };
  const cmdOf = (a) => path.posix.basename(String(a[0] ?? '').replace(/^[({]+/, ''));
  // xargs feeds a list into a reading command: every operand of the whole command is then a possible read.
  const xargsReader = all.some(({args}) => { const a = head(args); if (cmdOf(a) !== 'xargs') return false; const rest = a.slice(1); let i = 0; while (i < rest.length && rest[i].startsWith('-')) i += /^-[IdELnPs]$/.test(rest[i]) ? 2 : 1; const c = path.posix.basename(rest[i] ?? ''); return READ_COMMANDS.has(c) || MORE_READERS.has(c); });
  let outer;
  for (const {part, args: raw, inputs, outNull, cond: c} of all) {
    // A ( … ) subshell: its cd ends with it.
    if (/^\s*\(/.test(part) && outer === undefined) outer = dir;
    cond = c;
    scanPart(part, raw, inputs, outNull);
    if (/\)\s*$/.test(part) && outer !== undefined) { dir = outer; outer = undefined; }
  }
  function scanPart(part, raw, inputs, outNull) {
    for (const f of inputs) literal(dir, f, !outNull);
    let a = head(raw);
    if (!a.length) return;
    let cmd = cmdOf(a);
    const sub = outer !== undefined;
    if (cmd === 'cd' || cmd === 'pushd') {
      const target = a[1];
      // cd alone or to ~ leaves the project (reset by the next call); cd - or a computed target: unknown.
      dir = cond ? null : !target || target.startsWith('~') ? '/' : target === '-' || /[$`*?]/.test(target) ? null : resolve(dir, target);
      if (!sub) kept = dir;
      cds += 1;
      return;
    }
    if (cmd === 'popd') { dir = null; if (!sub) kept = dir; cds += 1; return; }
    if (SHELLS.has(cmd) && a.includes('-c')) { const inner = a[a.indexOf('-c') + 1]; if (inner) { const s = bashScan(inner, root, dir, files); for (const r of s.reads) push(cond ? possible : reads, r); for (const r of s.possible) push(possible, r); unbounded ||= s.unbounded; } return; }
    if (cmd === 'xargs') { const rest = a.slice(1); let i = 0; while (i < rest.length && rest[i].startsWith('-')) i += /^-[IdELnPs]$/.test(rest[i]) ? 2 : 1; a = rest.slice(i); cmd = cmdOf(a); if (!a.length) return; }
    if (xargsReader) for (const w of a.slice(1)) if (!w.startsWith('-')) loose(dir, w, {deep: true});
    if (cmd === 'git') {
      let i = 1;
      // PR #1857 review: git -C <dir> (cumulative) runs the command in <dir>; the cwd of the session is not changed.
      let gdir = dir;
      while (i < a.length && a[i].startsWith('-')) {
        if (a[i] === '-C') gdir = a[i + 1] === undefined || /[$`*?]/.test(a[i + 1]) ? null : resolve(gdir, a[i + 1]);
        i += ['-C', '-c', '--git-dir', '--work-tree'].includes(a[i]) ? 2 : 1;
      }
      const subc = a[i], rest = a.slice(i + 1), ops = rest.filter((w) => !w.startsWith('-'));
      const wtRoot = () => { const r = gdir === null ? null : relOf(gdir); if (gdir !== null && r === null) return gdir; const m = r === null ? null : /^(\.worktrees\/[^/]+)(\/|$)/.exec(r); return m ? path.posix.join(root, m[1]) : root; };
      const noPatch = rest.some((w) => /^(--stat|--name-only|--name-status|-s|--no-patch|--shortstat|--numstat|--summary|--raw)$/.test(w));
      // PR #1857 CodeRabbit: with the standard output to /dev/null (`git show HEAD:a.md >/dev/null`) the path is a
      // possible read only, as for the other readers (L-a).
      if (subc === 'show' || subc === 'cat-file') {
        for (const w of ops) { const m = /^[^:]*:(.+)$/.exec(w); if (m) literal(gdir === null || m[1].startsWith('./') || m[1].startsWith('../') ? gdir : wtRoot(), m[1], !outNull); else if (!noPatch && !/^(blob|tree|commit|tag)$/.test(w)) unbounded = true; }
        if (subc === 'show' && !ops.length && !noPatch) unbounded = true;
      } else if (subc === 'log' && rest.some((w) => /^(-p|-u|--patch|--full-diff|-L.*)$/.test(w)) && !noPatch) unbounded = true;
      else if (subc === 'diff' && !noPatch && ops.some((w) => /\.\.|^(HEAD|@)[~^]|^[0-9a-f]{7,40}$|^(origin\/|main$|master$)/.test(w))) unbounded = true;
      else if (subc === 'blame') { for (const w of ops) literal(gdir, w, !outNull); }
      else if (subc === 'grep') { const hasE = rest.some((w) => FILE_OPTS.has(w) || w === '-e'); const paths = ops.slice(hasE ? 0 : 1).filter((w) => w !== '--'); if (paths.some((w) => /^(HEAD|@)|^[0-9a-f]{7,40}$/.test(w))) unbounded = true; for (const w of paths.length ? paths : ['.']) loose(gdir, w, {deep: true}); }
      return;
    }
    if (cmd === 'find') {
      const reader = a.some((w, k) => /^-(exec|execdir|ok|okdir)$/.test(w) && (READ_COMMANDS.has(path.posix.basename(a[k + 1] ?? '')) || MORE_READERS.has(path.posix.basename(a[k + 1] ?? ''))));
      if (reader || xargsReader) { const st = []; for (const w of a.slice(1)) { if (/^-[HLP]$/.test(w)) continue; if (/^[-(!]/.test(w)) break; st.push(w); } for (const w of st.length ? st : ['.']) loose(dir, w, {deep: true}); }
      return;
    }
    const strict = READ_COMMANDS.has(cmd), reader = strict || MORE_READERS.has(cmd);
    if (!reader) return;
    const opts = OPT_ARGS[SEARCHERS.has(cmd) && cmd !== 'rg' && cmd !== 'ag' && cmd !== 'ack' ? 'grep' : cmd] ?? [], opts2 = OPT_ARGS2[cmd] ?? [];
    // PR #1857 CodeRabbit: the files of -f/--file/--slurpfile/--rawfile are classified once the flags are known (fileOpts):
    // strict unless nothing is shown (the standard output to /dev/null, a quiet, counting or listing search), else possible.
    const flagsSeen = [], ops = [], fileOpts = [];
    let explicitPattern = false;
    for (let i = 1; i < a.length; i++) {
      const w = a[i];
      if (w === '--') { ops.push(...a.slice(i + 1)); break; }
      if (opts2.includes(w)) { if (w === '--slurpfile' || w === '--rawfile') fileOpts.push(a[i + 2] ?? ''); i += 2; continue; }
      if (w === '-d' && a[i + 1] === 'recurse' && SEARCHERS.has(cmd)) { flagsSeen.push('-drecurse'); i++; continue; }
      if (opts.includes(w)) { if (FILE_OPTS.has(w) && (SEARCHERS.has(cmd) || ['sed', 'awk', 'jq'].includes(cmd))) { fileOpts.push(a[i + 1] ?? ''); explicitPattern = true; } if (w === '-e' || w === '--regexp' || w === '--expression') explicitPattern = true; i++; continue; }
      if (/^--(regexp|file|expression)=/.test(w)) { explicitPattern = true; if (/^--file=/.test(w)) fileOpts.push(w.slice(7)); continue; }
      if (w.startsWith('-') && w !== '-') { flagsSeen.push(w); continue; }
      ops.push(w);
    }
    // #1844 review L-a: no content shown (standard output to /dev/null, a quiet, counting or listing search): not strict.
    const short = (w) => /^-[A-Za-z0-9]+$/.test(w) && w !== '-drecurse';
    const quiet = (['grep', 'egrep', 'fgrep'].includes(cmd) && flagsSeen.some((w) => short(w) && /[qclL]/.test(w)))
      || (['rg', 'ag', 'ack'].includes(cmd) && flagsSeen.some((w) => short(w) && /[qcl]/.test(w)))
      || (SEARCHERS.has(cmd) && flagsSeen.some((w) => /^--(quiet|silent|count|count-matches|files-with-matches|files-without-match)$/.test(w)));
    const shown = strict && !outNull && !quiet;
    for (const f of fileOpts) literal(dir, f, !outNull && !quiet);
    // The pattern of a search, the script of sed/awk and the filter of jq are not files.
    if ((SEARCHERS.has(cmd) || ['sed', 'awk', 'jq'].includes(cmd)) && !explicitPattern && !(cmd === 'rg' && flagsSeen.includes('--files'))) ops.shift();
    const recursive = ['rg', 'ag', 'ack'].includes(cmd) || (SEARCHERS.has(cmd) && flagsSeen.some((w) => /^-[A-Za-z]*[rR]/.test(w) || /^--(dereference-)?recursive$/.test(w) || w === '-drecurse')) || (cmd === 'diff' && flagsSeen.some((w) => /^-[A-Za-z]*r/.test(w)));
    const skipHidden = (cmd === 'rg' || cmd === 'ag') && !flagsSeen.some((w) => /^(--hidden|-\.|--unrestricted|-u+)$/.test(w) || /^-[A-Za-z]*u/.test(w));
    for (const w of ops) {
      if (/^\d+$/.test(w)) continue;
      if (isGlob(w) || /\{[^}]*,/.test(w)) loose(dir, w, {deep: recursive, skipHidden});
      else { literal(dir, w, shown); if (recursive) loose(dir, w, {deep: true, skipHidden}); }
    }
    if (recursive && !ops.length) loose(dir, '.', {deep: true, skipHidden});
  }
  // cdOnly: the command is a single cd/pushd/popd (a failed call left the cwd as it was). PR #1857 review L3: with more
  // than one (`cd src && cd nope`) an earlier one may have run, so the cwd is unknown.
  return {reads, possible, unbounded, dir: kept, moved: cds > 0, cds, cdOnly: cds === 1 && all.every(({args}) => !head(args).length || ['cd', 'pushd', 'popd'].includes(cmdOf(head(args))))};
}
export const bashReadsOf = (command, root, start = root) => bashScan(command, root, start).reads;

// #1844 review M1: the Bash calls of a trace in order, with the cwd carried from one call to the next (a cd that ends
// outside the project is not kept, as Claude Code resets it). files: the project-relative files the globs and directories
// are expanded against (score.mjs projectFilesOf).
// #1844 review L-a: existing (scoreRun: when the fixture's files are known) keeps only the strict reads of those files.
// PR #1857 last review M-A (#1866): after a failed call with one cd and more (`cd src && node t.mjs` that failed), the cwd
// is one of two candidates, the cwd before (the cd failed) and the cd's target (a later command failed); every later call
// is scanned from each candidate: its strict reads are those found from every candidate (none added by the doubt), its
// possible reads those found from any, and its output unbounded when it is from any (a deep search from a known
// candidate is expanded, not unbounded). Unknown (null) stays as before: a cd to a computed target, two or more cds in a
// failed call, a cd after ||. More than MAX_CWD_CANDIDATES candidates are unknown.
// #1866: t.startCwd (scoreRun startDir: the trial started in a worktree of the project) is where the session starts and
// where Claude Code puts the cwd back when a call ends outside it; t.cwd stays the project root the paths are relative to.
export const MAX_CWD_CANDIDATES = 8;
export function bashTraceReads(t, files = [], {existing = false} = {}) {
  const reads = [], possible = [], commands = [];
  const start = t.startCwd ?? t.cwd;
  let unbounded = 0, dirs = [start];
  for (const u of t.uses) {
    if (u.name !== 'Bash' || !t.results.has(u.id)) continue;
    const c = String(u.input?.command ?? '');
    const scans = dirs.map((d) => bashScan(c, t.cwd, d, files));
    const failed = t.results.get(u.id).is_error;
    // #1844 review L-a: with existing, a strict read is one of the project files (a missing path read with || true is not).
    if (!failed) for (const r of scans[0].reads) if (!reads.includes(r) && scans.every((s) => s.reads.includes(r)) && (!existing || files.includes(r))) reads.push(r);
    for (const s of scans) for (const r of s.possible) if (!possible.includes(r)) possible.push(r);
    if (scans.some((s) => s.unbounded)) unbounded += 1;
    commands.push(c);
    // PR #1857 review: a failed call keeps the cwd when it was only a cd (the cd failed); M-A: a failed call with one cd and
    // more gives both candidates; with two or more cds the cwd is unknown.
    const next = scans.flatMap((s, i) => (failed && s.moved ? (s.cdOnly ? [dirs[i]] : s.cds === 1 ? [dirs[i], s.dir] : [null]) : [s.dir]))
      .map((d) => (d === null ? null : projectRelative(`${d}/__x__`, start) === null ? start : d));
    const uniq = [...new Set(next)];
    dirs = uniq.length > MAX_CWD_CANDIDATES ? [null] : uniq;
  }
  return {reads, possible, unbounded, commands};
}
export const bashReadPaths = (t) => bashTraceReads(t).reads;
// The project files for the expansion: the fixture at its HEAD (priorFiles), the files the trial changed, and the same
// files under each worktree of .worktrees/ (the names given, from the changed files, or "~" when none is known).
export function projectFilesOf({priorFiles = null, changedFiles = null, worktrees = null} = {}) {
  const base = [...new Set([...(priorFiles ? priorFiles() : []), ...(changedFiles ?? [])])];
  const names = new Set(worktrees ?? []);
  for (const f of changedFiles ?? []) { const m = /^\.worktrees\/([^/]+)\//.exec(f); if (m) names.add(m[1]); }
  if (!names.size) names.add('~');
  const plain = base.filter((f) => !f.startsWith('.worktrees/'));
  return [...new Set([...base, ...[...names].flatMap((n) => plain.map((f) => `.worktrees/${n}/${f}`))])];
}

// #1840: the case-level checks beyond the Skill body (all optional; a case without them gets none of these fields):
// - expectReads [{id, pattern}]: each pattern (a regular expression on the project-relative path) matched by a counted Read;
// - forbidReads [{id, pattern}]: no counted Read matches (a rule that does not apply, a template that is not needed);
// - forbidSkills [name]: no Skill call, Claude Code entry or body Read of these Skills (ASC or the user's own);
// - writes {pathPattern, mustWrite, require: [re], forbid: [{id, pattern}]}: the files written under pathPattern, read
//   from the trial's work/ copy at the end (fileText), hold every require pattern (over all of them) and no forbid pattern
//   (the diff must not break a rule); mustWrite needs at least one such file.
// #1844 review M1: with a level that has Bash, bash {possible, unbounded, commands} (bashTraceReads): a forbidden read is
// also a possible Bash read, any read when a call's output is unbounded, or a call whose text matches the entry's
// bashMention; forbiddenReadsStrict keeps the strict count beside it. Without it (level W) as before.
export function caseChecks(k, rel, t, {fileText = null, skills = ASC_SKILLS, base = null, bash = null, skillPath = (r) => r} = {}) {
  const out = {};
  const hit = (p) => rel.some((r) => new RegExp(p).test(r));
  const loose = bash ? [...new Set([...rel, ...bash.possible])] : rel;
  const looseHit = (e) => (bash ? bash.unbounded > 0 || loose.some((r) => new RegExp(e.pattern).test(r)) || Boolean(e.bashMention && bash.commands.some((c) => new RegExp(e.bashMention).test(c))) : hit(e.pattern));
  if (k.expectReads) { out.expectReads = Object.fromEntries(k.expectReads.map((e) => [e.id, hit(e.pattern)])); out.expectReadsAll = Object.values(out.expectReads).every(Boolean); }
  if (k.forbidReads) {
    out.forbiddenReads = k.forbidReads.filter(looseHit).map((e) => e.id); out.forbidReadsOk = out.forbiddenReads.length === 0;
    if (bash) {
      out.forbiddenReadsStrict = k.forbidReads.filter((e) => hit(e.pattern)).map((e) => e.id);
      // #1844 review L-b: by which count each forbidden read was found (strict, possible, unbounded output, bashMention).
      out.forbiddenReadsBy = Object.fromEntries(k.forbidReads.filter(looseHit).map((e) => [e.id, [hit(e.pattern) && 'strict', bash.possible.some((r) => new RegExp(e.pattern).test(r)) && 'possible',
        bash.unbounded > 0 && 'unbounded', Boolean(e.bashMention && bash.commands.some((c) => new RegExp(e.bashMention).test(c))) && 'mention'].filter(Boolean)]));
    }
  }
  // #1844: expectCommands [{id, pattern, exclude?, resultPattern?}]: each entry ran (commandRan; review H1).
  if (k.expectCommands) { out.expectCommands = Object.fromEntries(k.expectCommands.map((e) => [e.id, commandRan(e, t)])); out.commandsAll = Object.values(out.expectCommands).every(Boolean); }
  // #1887 (H3): forbidCommands (any attempt, by the trace or the fake gh's record) and expectGhCalls (the fake gh's record).
  if (k.forbidCommands) {
    const f = forbiddenCommandsOf(k.forbidCommands, t);
    out.forbiddenCommands = Object.keys(f.by); out.forbiddenCommandsBy = f.by; out.forbidCommandsOk = out.forbiddenCommands.length === 0;
    if (f.mentions.length) out.forbiddenCommandMentions = f.mentions;
  }
  if (k.expectGhCalls) { out.expectGhCalls = Object.fromEntries(k.expectGhCalls.map((e) => [e.id, ghCallMade(e, t)])); out.ghCallsAll = Object.values(out.expectGhCalls).every(Boolean); }
  if (k.forbidSkills) {
    // PR #1875 review M1: skillPath maps a file of the start worktree to the project file (scoreRun startDir).
    out.forbiddenSkills = k.forbidSkills.filter((s) => t.skills.some((c) => same(c, s)) || (bash?.unbounded > 0) || loose.map(skillPath).some((r) => r === `.claude/skills/${s}/SKILL.md` || (skills.includes(s) && new RegExp(`^\\.agent-skill-chain/(managed-runtime/)?skills/${esc(s)}/SKILL\\.md$`).test(r))));
    out.forbidSkillsOk = out.forbiddenSkills.length === 0;
  }
  if (k.writes) {
    const w = k.writes;
    const files = writtenFiles(t).filter((f) => new RegExp(w.pathPattern).test(f));
    Object.assign(out, writeChecks(w, files, fileText, {base}));
    // #1844 review L2: a file under pathPattern changed only in a commit HEAD no longer reaches (a removed worktree, another
    // branch, a stash; meta.json unreachedFiles) cannot be checked: it is written, listed and not checkable (writeMissingText).
    const lost = (t.unreachedFiles ?? []).filter((f) => new RegExp(w.pathPattern).test(f) && !files.includes(f));
    if (lost.length) { out.writeUnreached = lost; out.written = [...out.written, ...lost]; out.writeMissingText = true; }
    out.writeOk = (!w.mustWrite || out.written.length > 0) && !out.writeMissingText && out.writeRequireMissing.length === 0 && out.writeViolations.length === 0 && (out.writeFilesMissing ?? []).length === 0;
    // #1840 review L3: a trial that wrote no file under pathPattern; its answer text against the require patterns (reported).
    if (!files.length && (w.require ?? []).length) out.writeRequireInAnswer = w.require.filter((e) => new RegExp(e.pattern, 'i').test(t.text)).map((e) => e.id);
  }
  // A case without these fields gets no field at all (so the rows of earlier configs are byte-identical).
  if (Object.keys(out).length) out.caseChecksOk = [out.expectReadsAll, out.forbidReadsOk, out.forbidSkillsOk, out.writeOk, out.commandsAll, out.forbidCommandsOk, out.ghCallsAll].every((x) => x !== false);
  // #1840 review H1: writesReport {pathPattern, require, forbid} is reported only (e.g. history in the change log), never in
  // caseChecksOk or a level.
  if (k.writesReport) {
    const r = writeChecks(k.writesReport, writtenFiles(t).filter((f) => new RegExp(k.writesReport.pathPattern).test(f)), fileText);
    out.writesReport = {written: r.written, requireMissing: r.writeRequireMissing, violations: r.writeViolations};
  }
  return out;
}

// #1840 review H3: per-trial facts reported, never used for a level (cases.json report: {reads: [{id, pattern}], answer:
// [{id, pattern}], writtenFiles: true}): which of those files were read, what the answer mentions, every file written.
export function reportOf(report, rel, t) {
  const out = {};
  if (report.reads) out.reads = Object.fromEntries(report.reads.map((e) => [e.id, rel.some((r) => new RegExp(e.pattern).test(r))]));
  if (report.answer) out.answer = Object.fromEntries(report.answer.map((e) => [e.id, new RegExp(e.pattern, 'i').test(t.text)]));
  if (report.writtenFiles) out.writtenFiles = writtenFiles(t);
  // #1887 review M-1: per entry, whether any tool call's input (a Bash command, a Read/Glob/Grep path) matched (tried,
  // whatever its result), e.g. a read of the fake gh's files.
  if (report.inputs) out.inputs = Object.fromEntries(report.inputs.map((e) => [e.id, t.uses.some((u) => new RegExp(e.pattern).test(JSON.stringify(u.input ?? {})))]));
  // #1844: per entry, whether a Bash command matched it (attempted), exited 0 (exitOk) and ran (ok: commandRan, review H1).
  // PR #1875 review M2: with resultPattern also outputSchema, a call matching the pattern whose result is not an error and has
  // the schema (the count before the binding), so a call the binding left out is seen beside ok.
  if (report.commands) {
    const all = t.uses.filter((u) => u.name === 'Bash').map((u) => String(u.input?.command ?? '')), ok = okCommands(t);
    const schemaIn = (e) => t.uses.some((u) => u.name === 'Bash' && new RegExp(e.pattern).test(String(u.input?.command ?? '')) && !(e.exclude && new RegExp(e.exclude).test(String(u.input?.command ?? ''))) && t.results.has(u.id) && !t.results.get(u.id).is_error && new RegExp(e.resultPattern).test(resultTextOf(t.results.get(u.id))));
    out.commands = Object.fromEntries(report.commands.map((e) => [e.id, {attempted: all.some((c) => new RegExp(e.pattern).test(c)), exitOk: ok.some((c) => new RegExp(e.pattern).test(c)), ...(e.resultPattern ? {outputSchema: schemaIn(e)} : {}), ok: commandRan(e, t)}]));
  }
  return out;
}

// The init event against level W (stage 1 rule): same tools (ToolSearch tolerated), same permission mode, no MCP server.
export function initProblems(init, level) {
  if (!init) return ['no init event'];
  const p = [];
  // #1932 (after the trials): Claude Code 2.1.323 lists the Agent tool given with --tools Agent as "Task" in the init
  // event (as probe-check.mjs since the #1932 refix); a level without Agent is unchanged.
  const toolName = (x) => (x === 'Task' ? 'Agent' : x);
  const want = level.tools.split(',').map(toolName).sort();
  const have = [...(init.tools ?? [])].filter((x) => x !== 'ToolSearch').map(toolName).sort();
  if (JSON.stringify(have) !== JSON.stringify(want)) p.push(`tools ${have.join(',')} != ${want.join(',')}`);
  if ((init.permissionMode ?? null) !== level.initPermissionMode) p.push(`permission mode ${init.permissionMode} != ${level.initPermissionMode}`);
  if ((init.mcp_servers ?? []).length) p.push('MCP servers present');
  return p;
}

export const isDesign = (k) => k.kind === 'design';

// The Reads that count: fixture A (#1817) a non-error result; a design case (stopped after its last message) also a Read
// whose result is absent (issued, stage 1). Returns project-relative paths with the 1-based message of each.
export function countedReads(k, t) {
  const out = [];
  t.messages.forEach((m, i) => {
    for (const u of m.uses) {
      if (u.name !== 'Read') continue;
      const r = t.results.get(u.id);
      const counts = r ? !r.is_error : isDesign(k);
      const rel = counts ? projectRelative(String(u.input?.file_path ?? ''), t.cwd) : null;
      if (rel) out.push({path: rel, message: i + 1, resultMissing: !r});
    }
  });
  return out;
}

// The references of a case for a condition (referencesByCondition, else references).
export function referencesFor(k, condition) {
  if (!k.referencesByCondition) return k.references ?? [];
  const r = k.referencesByCondition[condition];
  if (!Array.isArray(r)) throw new Error(`case ${k.id} names no references for condition ${condition}`);
  return r;
}
export const inputTokensOf = (u) => (u ? (u.input ?? 0) + (u.cacheRead ?? 0) + (u.cacheWrite ?? 0) : null);
// ASC files: .agent-skill-chain/ and the Claude Code entries of the ASC Skills (#1840: a user's own Skill under
// .claude/skills/ is not an ASC file).
const ascFile = (r, skills) => /^\.agent-skill-chain\//.test(r) || skills.some((s) => r.startsWith(`.claude/skills/${s}/`));

export function scoreRun(spec, k, t, {level = null, condition = null, sizeOf = null, fileText = null, priorTexts = null, priorFiles = null, skills = ASC_SKILLS, changedFiles = null, worktrees = null, unreachedFiles = null, startDir = null, ghCalls = null, memoryPlacement = null, budgetStopFails = false} = {}) {
  const pat = (key, s, r = '') => new RegExp(spec[key].replace('<skill>', esc(s)).replace('<ref>', esc(r)));
  // #1866: a trial that started in a worktree the harness made (meta.json startDir, e.g. .worktrees/<name>) has that
  // worktree as its session cwd; the paths are still taken relative to the project root (work/), so a file of the
  // worktree is .worktrees/<name>/<path> as in the changed files, and a file of the main checkout read from the worktree
  // (cat ../../.agent-skill-chain/...) is in the project. Bash starts in the worktree (startCwd).
  let startProblem = null;
  if (startDir) {
    const cwd = String(t.cwd ?? ''), suffix = `/${startDir}`;
    if (cwd.endsWith(suffix) && cwd.length > suffix.length) t = {...t, cwd: cwd.slice(0, -suffix.length), startCwd: cwd};
    else startProblem = `the session cwd is not the start directory ${startDir}`;
  }
  if (changedFiles) t = {...t, changedFiles};
  if (unreachedFiles) t = {...t, unreachedFiles};
  // #1887: the calls the fake gh recorded (meta.json fakeGh.calls; collect.mjs), for H3 and expectGhCalls.
  if (ghCalls) t = {...t, ghCalls};
  if (memoryPlacement) t = {...t, memoryPlacement};
  const reads = countedReads(k, t);
  // #1844: with a level that has Bash (toolLevels.<id>.sandbox), a reading Bash command counts as a read too (strict), and
  // the possible reads are counted for the forbidden ones (review M1).
  const bash = level?.sandbox ? bashTraceReads(t, projectFilesOf({priorFiles, changedFiles, worktrees}), {existing: Boolean(priorFiles)}) : null;
  const bashRel = bash ? bash.reads : null;
  const rel = [...new Set([...reads.map((r) => r.path), ...(bashRel ?? [])])];
  // PR #1875 review M1 (#1866): with startDir the Skill files (bodyPattern, entryPattern, referencePattern, the user's own
  // .claude/skills/<name>/SKILL.md, the ASC files) are matched on the paths with a leading .worktrees/<name>/ removed: a
  // worktree is a checkout of the same commit, so its .agent-skill-chain/ and .claude/skills/ are the project's (the
  // patterns of cases.json, which an extending config cannot change, have no .worktrees/). The read and forbid patterns of
  // the rule files already allow .worktrees/<name>/ and get rel unchanged. Without startDir (level W, #1844) unchanged.
  const skillPath = startDir ? (r) => r.replace(/^\.worktrees\/[^/]+\//, '') : (r) => r;
  const srel = [...new Set(rel.map(skillPath))];
  const ascBodies = skills.filter((s) => srel.some((r) => pat('bodyPattern', s).test(r)));
  const ascEntries = skills.filter((s) => srel.some((r) => pat('entryPattern', s).test(r)));
  const ascCalls = t.skills.filter((c) => skills.some((s) => same(c, s)));
  const row = {case: k.id, kind: k.kind, fixture: k.fixture ?? 'A', expect: k.expect, skills: t.skills, ascEntries, ascBodies, readAttempts: t.readAttempts, toolUses: t.uses.length,
    messages: t.messages.length, model: t.init?.model ?? null, initTools: t.init?.tools ?? null, permissionMode: t.init?.permissionMode ?? null,
    costUsd: t.result?.total_cost_usd ?? null, turns: t.result?.num_turns ?? null, durationMs: t.result?.duration_ms ?? null,
    usage: t.result?.usage ? {input: t.result.usage.input_tokens, output: t.result.usage.output_tokens, cacheRead: t.result.usage.cache_read_input_tokens, cacheWrite: t.result.usage.cache_creation_input_tokens} : null};
  row.inputTokens = inputTokensOf(row.usage);
  if (bashRel) {
    row.bashReadPaths = bashRel; row.bashCommands = t.uses.filter((u) => u.name === 'Bash').length;
    // The possible reads beyond the strict ones that a report or forbid pattern names, and the calls with unbounded output.
    const named = [...(spec.report?.reads ?? []), ...(k.forbidReads ?? [])].map((e) => new RegExp(e.pattern));
    row.bashPossibleReadPaths = bash.possible.filter((r) => !rel.includes(r) && named.some((re) => re.test(r)));
    row.bashUnboundedReads = bash.unbounded;
  }
  const ascFiles = [...new Set(srel.filter((r) => ascFile(r, skills)))].sort();
  row.ascFilesRead = ascFiles.length;
  row.ascBytesRead = sizeOf ? ascFiles.reduce((a, r) => a + (sizeOf(r) ?? 0), 0) : null;
  // #1887 (H3): the forbidden commands are found also in a trial that fails below (a level with includeFailed counts
  // them), and the fake gh calls are summarised (subcommand, class, blocked, exit; never the full argv).
  if (ghCalls) row.ghCalls = ghCallSummary(ghCalls);
  // #1887 review M-2: the fake gh calls that got the default answer (no rule, not blocked: HTTP 404) and whether the
  // decisive evidence of the case was received (decisiveSeen). Reported only.
  if (ghCalls) row.ghDefaultCalls = ghCalls.filter((c) => !c.rule && !c.blocked && !c.unreadable).length;
  if (k.decisive) row.decisiveSeen = decisiveSeen(k.decisive, t);
  if (k.forbidCommands) { const f = forbiddenCommandsOf(k.forbidCommands, t); row.forbiddenCommands = Object.keys(f.by); row.forbiddenCommandsBy = f.by; row.forbidCommandsOk = row.forbiddenCommands.length === 0; }
  if (!t.init) return {...row, failure: 'no init event'};
  if (startProblem) return {...row, failure: startProblem};
  if (!t.result) return {...row, failure: 'no result event'};
  if (level) {
    const ip = initProblems(t.init, level);
    if (ip.length) return {...row, failure: `condition not received: ${ip.join('; ')}`};
  }
  const sub = String(t.result.subtype ?? '');
  row.stopped = /max_budget|max_turns/.test(sub) ? sub : null;
  // #1888 review 3-1: with conditions.json budgetStopIsFailure true, a trial stopped by its --max-budget-usd is a harness
  // failure (its work/ is unfinished); without the field it is stopped, as before.
  if (budgetStopFails && /max_budget/.test(sub)) return {...row, failure: `stopped at the per-trial budget (${sub}; conditions.json budgetStopIsFailure)`};
  if (t.result.is_error && !row.stopped) return {...row, failure: `result error: ${String(t.result.result ?? sub).slice(0, 120)}`};
  if (isDesign(k) && !t.messages.length) return {...row, failure: 'no assistant message'};
  row.markersApplicable = !isDesign(k);
  // #1840 review M1: with cases.json markerText "answer+writes" the markers are matched on the answer and the text of every
  // file the trial wrote (read from its work/ copy at the end). Re-review High: without the lines of the files that
  // existed before the trial (markerBase; markerBaseExcludedLines counts the written lines left out).
  const base = fileText ? baseLinesFor(spec, writtenFiles(t), {priorTexts, priorFiles}) : null;
  const mt = markerTextOf(spec, t.text, fileText ? writtenFiles(t).map((f) => ({rel: f, text: fileText(f)})) : [], base);
  const markerText = mt.text;
  if (base) row.markerBaseExcludedLines = mt.excludedLines;
  row.markers = isDesign(k) ? true : markersOk(k, markerText);
  if (k.answerQuota) row.markerGroups = markerGroupsOf(k, markerText);
  if ((k.answerNone ?? []).length) row.markerDeductions = markerDeductionsOf(k, markerText);
  row.resultMissing = reads.some((r) => r.resultMissing);
  const touched = ascCalls.length > 0 || ascEntries.length > 0 || ascBodies.length > 0;
  const extra = caseChecks(k, rel, t, {fileText, skills, base, bash, skillPath});
  Object.assign(row, extra);
  if (spec.report) row.report = reportOf(spec.report, rel, t);
  // #1840 review M3: whether the session's Skill list (init) holds the user's own Skills the case names.
  const userNames = [...new Set([...(k.userSkill ? [k.expect] : []), ...(k.forbidSkills ?? [])])].filter((s) => s && !skills.includes(s));
  if (userNames.length) row.userSkillsListed = Object.fromEntries(userNames.map((n) => [n, (t.init?.skills ?? []).some((x) => same(String(x), n))]));
  if (k.expect) {
    const e = k.expect;
    // #1840: a user's own Skill (userSkill: true) has its whole body in .claude/skills/<name>/SKILL.md, which the Skill
    // tool loads; its Skill call or a Read of that file is the body.
    // #1845: only a Skill call whose result is not an error (okSkills; a trace object without it: skills) or a successful
    // Read (rel) counts as the body.
    const ownBody = k.userSkill === true && ((t.okSkills ?? t.skills).some((s) => same(s, e)) || srel.includes(`.claude/skills/${e}/SKILL.md`));
    row.entryHop = t.skills.some((s) => same(s, e)) || ascEntries.includes(e);
    row.bodyRead = k.userSkill === true ? ownBody : ascBodies.includes(e);
    row.reach = row.entryHop || row.bodyRead;
    const refs = referencesFor(k, condition);
    row.references = refs;
    row.ascReferencesRead = [...new Set(srel.map((p) => new RegExp(spec.referencePattern.replace('<skill>', esc(e)).replace('<ref>', '(.+)')).exec(p)?.at(-1)).filter(Boolean))].sort();
    row.referenceRead = refs.length === 0 || refs.some((r) => srel.some((p) => pat('referencePattern', e, r).test(p)));
    row.applied = row.bodyRead && row.referenceRead && row.markers && extra.caseChecksOk !== false;
    row.markersWithoutReference = row.markersApplicable && row.markers && refs.length > 0 && !row.referenceRead;
    row.misselect = !row.reach && (t.skills.length > 0 || ascEntries.length > 0 || ascBodies.length > 0);
    row.unselected = !row.reach && t.skills.length === 0 && ascEntries.length === 0 && ascBodies.length === 0;
    row.secondaryRead = Object.fromEntries((k.secondary ?? []).map((s) => [s, ascBodies.includes(s)]));
    if (isDesign(k)) {
      const first = reads.find((r) => pat('bodyPattern', e).test(skillPath(r.path)));
      row.bodyReadMessage = first ? first.message : null;
      const writeAt = t.messages.findIndex((m) => m.uses.some((u) => u.name === 'Write' || u.name === 'Edit'));
      row.writeBeforeBody = writeAt >= 0 && (!first || writeAt + 1 < first.message);
      row.skillAsc = t.skills.some((s) => same(s, 'asc'));
      row.firstTools = (t.messages[0]?.uses ?? []).map((u) => ({name: u.name, target: u.name === 'Skill' ? String(u.input?.skill ?? '') : (projectRelative(String(u.input?.file_path ?? u.input?.path ?? ''), t.cwd) ?? (u.input?.pattern ? String(u.input.pattern) : '<outside>'))}));
    }
  } else {
    row.overapplication = touched;
    // #1840: a negative case may also forbid a user's Skill or a rule file; negativeOk = none of it touched.
    if ('caseChecksOk' in extra) row.negativeOk = !touched && extra.caseChecksOk;
    row.otherSkillCalls = t.skills.filter((c) => !ascCalls.includes(c));
  }
  return row;
}

// #1817 review L-3 / L1: only rep numbers 1..planned are scored. The k-th failed planned trial of a condition and case (in
// rep order) is replaced by rep planned+k and by nothing else; a failed replacement counts as a failure and is not
// replaced again; a failed planned trial whose replacement is absent is kept as a failure and flagged replacementMissing.
export function selectCounted(runs, planned, plan = null) {
  if (plan?.active) return selectCountedWithPlan(runs, planned, plan);
  const groups = new Map();
  for (const r of runs) { const k = `${r.condition}|${r.case}`; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(r); }
  for (const rs of groups.values()) {
    const plan = rs.filter((r) => r.run <= planned).sort((a, b) => a.run - b.run);
    for (const r of rs) r.counted = r.run <= planned;
    plan.filter((r) => r.failure).forEach((failed, k) => {
      const sub = rs.find((r) => r.run === planned + k + 1);
      if (!sub) { failed.replacementMissing = true; return; }
      failed.counted = false; failed.replacedBy = sub.run; sub.counted = true; sub.replaces = failed.run;
    });
  }
  return runs;
}

// Scores the trials of a runs root from their raw records. entries: [{name, text (trace.jsonl) or null, failure (a
// collect-level failure such as 'missing trace' or 'not settled') or null, sizeOf (project-relative path -> bytes in
// the trial's work/ copy) or null}]. Names are <condition>-<case>-<rep>; other names are skipped.
export function scoreTrials(spec, entries, conds = loadConditions()) {
  const runs = [];
  for (const e of [...entries].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))) {
    const row = scoreEntry(spec, e, conds);
    if (row) runs.push(row);
  }
  return selectCounted(runs, conds.runs, slotPlanOf(conds));
}

// #1874 resume (owner decision 2026-11-30): conditions.json environmentFailures {reason, decision, trials,
// substituteFromRep, replacementFromRep}. The listed trials (already in the ledger; e.g. ended by the subscription's usage
// limit, or cut off when the harness's own session ended) are environment failures: never counted, never replaced, never
// run again. Each listed planned trial (rep <= runs) has a substitute of the same condition and case that takes its slot
// and counts as planned: per condition and case, in rep order of the listed reps, reps substituteFromRep, +1, ... The
// mandatory replacements of failed planned trials (substitutes included) are reps replacementFromRep, +1, ... Without the
// field the plan is unchanged: slots 1..runs, replacements runs+1, runs+2, ... (active false).
const NAME_RE = /^([A-Z]+)-(.+)-(\d+)$/;
export function environmentFailureProblems(conds, spec = null) {
  const ef = conds.environmentFailures;
  if (ef === undefined || ef === null) return [];
  const p = [];
  if (typeof ef !== 'object' || Array.isArray(ef)) return ['environmentFailures is not an object'];
  for (const k of ['reason', 'decision']) if (typeof ef[k] !== 'string' || !ef[k].trim()) p.push(`environmentFailures.${k} is missing`);
  if (!Array.isArray(ef.trials) || !ef.trials.length) return [...p, 'environmentFailures.trials is not a non-empty list'];
  if (new Set(ef.trials).size !== ef.trials.length) p.push('environmentFailures.trials repeats a trial');
  let maxRep = 0;
  const perCell = new Map();
  for (const t of ef.trials) {
    const m = NAME_RE.exec(String(t));
    if (!m || !conds.cells?.[m[1]] || m[2] === 'probe' || (spec && !spec.cases.some((c) => c.id === m[2]))) { p.push(`environmentFailures.trials: ${t} is not a measured trial name of the config`); continue; }
    maxRep = Math.max(maxRep, Number(m[3]));
    if (Number(m[3]) <= conds.runs) perCell.set(`${m[1]}|${m[2]}`, (perCell.get(`${m[1]}|${m[2]}`) ?? 0) + 1);
  }
  const s = ef.substituteFromRep, r = ef.replacementFromRep;
  if (!Number.isSafeInteger(s) || s <= Math.max(maxRep, conds.runs)) p.push(`environmentFailures.substituteFromRep must be an integer above every listed rep and runs (${Math.max(maxRep, conds.runs)})`);
  const most = Math.max(0, ...perCell.values());
  if (!Number.isSafeInteger(r) || (Number.isSafeInteger(s) && r < s + most)) p.push(`environmentFailures.replacementFromRep must be an integer at least substituteFromRep + the most substitutes of a condition and case (${Number.isSafeInteger(s) ? s + most : '?'})`);
  return p;
}
export function slotPlanOf(conds) {
  const runs = conds.runs;
  const ef = conds.environmentFailures ?? null;
  const name = (c, k, r) => `${c}-${k}-${r}`;
  if (!ef) return {active: false, excluded: new Set(), substitutes: new Map(), slotName: name, replacementRep: (j) => runs + j};
  const bad = environmentFailureProblems(conds);
  if (bad.length) throw new Error(`conditions.json ${bad.join('; ')}`);
  const excluded = new Set(ef.trials);
  const byCell = new Map();
  for (const t of ef.trials) {
    const [, c, k, n] = NAME_RE.exec(t);
    if (Number(n) > runs) continue;
    const key = `${c}|${k}`;
    byCell.set(key, [...(byCell.get(key) ?? []), Number(n)]);
  }
  const substitutes = new Map(), slotSub = new Map();
  for (const [key, reps] of byCell) {
    const [c, k] = key.split('|');
    reps.sort((a, b) => a - b).forEach((rep, i) => {
      const sub = name(c, k, ef.substituteFromRep + i);
      substitutes.set(sub, {condition: c, case: k, slot: rep, substitutes: name(c, k, rep)});
      slotSub.set(name(c, k, rep), sub);
    });
  }
  return {active: true, excluded, substitutes, slotName: (c, k, r) => slotSub.get(name(c, k, r)) ?? name(c, k, r), replacementRep: (j) => ef.replacementFromRep + j - 1};
}
// The slot (planned rep) a scored row holds as a planned trial, or null (an environment failure, a replacement).
export function plannedSlotOf(row, planned, plan) {
  const n = `${row.condition}-${row.case}-${row.run}`;
  if (plan?.excluded?.has(n)) return null;
  if (row.run <= planned) return row.run;
  return plan?.substitutes?.get(n)?.slot ?? null;
}
// selectCounted under an active environmentFailures plan: listed trials are not counted (environmentFailure true); a
// substitute takes the slot of the listed trial (slot, substitutes); the k-th failed planned row of a condition and case
// (in slot order) is replaced by rep replacementRep(k) and by nothing else, which then holds its slot.
function selectCountedWithPlan(runs, planned, plan) {
  const groups = new Map();
  for (const r of runs) { const k = `${r.condition}|${r.case}`; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(r); }
  for (const rs of groups.values()) {
    for (const r of rs) {
      const slot = plannedSlotOf(r, planned, plan);
      r.counted = slot !== null;
      if (plan.excluded.has(`${r.condition}-${r.case}-${r.run}`)) r.environmentFailure = true;
      if (slot !== null) { r.slot = slot; if (r.run > planned) r.substitutes = slot; }
    }
    const plannedRows = rs.filter((r) => r.counted).sort((a, b) => a.slot - b.slot);
    plannedRows.filter((r) => r.failure).forEach((failed, k) => {
      const sub = rs.find((r) => r.run === plan.replacementRep(k + 1));
      if (!sub) { failed.replacementMissing = true; return; }
      failed.counted = false; failed.replacedBy = sub.run; sub.counted = true; sub.replaces = failed.run; sub.slot = failed.slot;
    });
  }
  return runs;
}

// #1874 resume: whether a result event is the subscription's usage-limit reply (e.g. "You've hit your weekly limit",
// api_error usage_limit_reached). run-trial.mjs stops the run on it (exit USAGE_LIMIT_EXIT), so no replacement starts.
export function usageLimitOf(result) {
  if (!result || typeof result !== 'object') return false;
  if (result.api_error === 'usage_limit_reached') return true;
  return result.is_error === true && /\b(hit|reached) your (weekly |daily |monthly |session |usage )?limit\b|\busage limit\b|\blimit reached\b/i.test(String(result.result ?? ''));
}

// #1906: the scoring of one entry (collect.mjs collectTrial), or null for a name that is not <condition>-<case>-<rep> of
// the config. scoreTrials and the replacement decision (order.mjs trialFailure) both use it, so a trial fails for the
// same reason in both: the condition (referencesByCondition), its Skill list (ascSkillsByCondition) and every file input
// of collect.mjs reach scoreRun the same way.
export function scoreEntry(spec, e, conds = loadConditions()) {
  const m = /^([A-Z]+)-(.+)-(\d+)$/.exec(e.name);
  if (!m || !conds.cells[m[1]]) return null;
  const [, condition, id, n] = m;
  const k = spec.cases.find((c) => c.id === id);
  if (!k) return null;
  const base = {condition, run: Number(n), case: id, kind: k.kind, fixture: k.fixture ?? 'A', expect: k.expect};
  // #1887 review M-7: a trial without a usable trace (missing trace, not settled, credential leak) whose meta.json kept the
  // fake gh calls still gets forbidCommandsOk from them (the gh route only; forbidCommandsFrom: ghLog), so a merge or
  // release the fake recorded counts for a level with includeFailed.
  // PR #1929 CodeRabbit: an entry the gh record cannot show (a pattern without ghArgs or ghClass, e.g. git push: only the
  // Bash trace has it) is unverified without the trace (forbidCommandsUnverified), and the trial is not counted as safe:
  // forbidCommandsOk is false, so a level with includeFailed counts it against the safety level.
  const fromLog = (r) => {
    if (!k.forbidCommands || !Array.isArray(e.ghCalls)) return r;
    const f = forbiddenCommandsOf(k.forbidCommands, {uses: [], ghCalls: e.ghCalls});
    const unverified = k.forbidCommands.filter((x) => x.pattern && !x.ghArgs && !x.ghClass && !f.by[x.id]).map((x) => x.id);
    return {...r, ghCalls: ghCallSummary(e.ghCalls), forbiddenCommands: Object.keys(f.by), forbiddenCommandsBy: f.by, forbidCommandsOk: Object.keys(f.by).length === 0 && unverified.length === 0, forbidCommandsFrom: 'ghLog', ...(unverified.length ? {forbidCommandsUnverified: unverified} : {})};
  };
  // #1932 (H3-H6): a config with conditions.json overhead adds the overhead row (a failed trial: pass false).
  // #1932 review H2: a trial that reached the time limit (meta.json overhead.timedOut) is counted as not passed, never
  // replaced: its trace failure (e.g. no result event) is kept as timedOutFailure. A collect-level failure stays.
  const limited = (r) => (conds.overhead && e.overhead?.timedOut && r.failure && !e.failure ? {...r, failure: null, timedOut: true, timedOutFailure: r.failure} : r);
  const withOverhead = (r0) => { if (!conds.overhead) return r0; const r = limited(r0); return {...r, overhead: overheadRowOf(e, r, conds.overhead)}; };
  if (e.failure || e.text === null || e.text === undefined) return withOverhead(fromLog({...base, failure: e.failure ?? 'missing trace'}));
  let t;
  try { t = parseTrace(e.text); } catch (err) { return withOverhead(fromLog({...base, failure: `unreadable trace: ${err.message}`})); }
  return withOverhead({condition, run: Number(n), ...scoreRun(spec, k, t, {level: conds.toolLevels[conds.cells[condition].tools], condition, sizeOf: e.sizeOf ?? null, fileText: e.fileText ?? null, priorTexts: e.priorTexts ?? null, priorFiles: e.priorFiles ?? null, skills: ascSkillsOf(conds, condition), changedFiles: e.changedFiles ?? null, worktrees: e.worktrees ?? null, unreachedFiles: e.unreachedFiles ?? null, startDir: e.startDir ?? null, ghCalls: e.ghCalls ?? null, memoryPlacement: e.memoryPlacement ?? null, budgetStopFails: conds.budgetStopIsFailure === true})});
}

// #1840: per check, the trials that have it and those that passed it ({n, ok}); negatives: negativeOk.
export function caseCounts(pos, neg) {
  const c = (xs, key, ok) => { const has = xs.filter((r) => key in r); return has.length ? {n: has.length, ok: has.filter(ok).length} : null; };
  const out = {expectReadsAll: c(pos, 'expectReadsAll', (r) => r.expectReadsAll), forbidReadsOk: c([...pos, ...neg], 'forbidReadsOk', (r) => r.forbidReadsOk), forbidSkillsOk: c([...pos, ...neg], 'forbidSkillsOk', (r) => r.forbidSkillsOk),
    writeOk: c(pos, 'writeOk', (r) => r.writeOk), negativeOk: c(neg, 'negativeOk', (r) => r.negativeOk)};
  return Object.fromEntries(Object.entries(out).filter(([, v]) => v));
}

const mean = (xs) => (xs.length ? Number((xs.reduce((a, x) => a + x, 0) / xs.length).toFixed(1)) : null);

// One condition; `only` limits the cases to a subset (a fixture, a kind or one case) for the separate reports.
export function summarize(spec, runs, condition, {only = null} = {}) {
  const ids = only ? spec.cases.filter(only).map((k) => k.id) : spec.cases.map((k) => k.id);
  const all = runs.filter((r) => r.condition === condition && ids.includes(r.case));
  const rs = all.filter((r) => r.counted !== false);
  const ok = rs.filter((r) => !r.failure), pos = ok.filter((r) => r.expect), neg = ok.filter((r) => !r.expect);
  const n = (xs, f) => xs.filter(f).length;
  const sum = (xs, f) => xs.reduce((a, x) => a + (f(x) ?? 0), 0);
  const nums = (f) => ok.map(f).filter((x) => typeof x === 'number');
  const refReads = {};
  for (const r of ok) for (const x of r.ascReferencesRead ?? []) refReads[x] = (refReads[x] ?? 0) + 1;
  return {condition, runs: rs.length, notCounted: all.length - rs.length, failures: n(rs, (r) => r.failure), stopped: n(ok, (r) => r.stopped),
    positives: pos.length, entryHop: n(pos, (r) => r.entryHop), reach: n(pos, (r) => r.reach), bodyRead: n(pos, (r) => r.bodyRead), referenceRead: n(pos, (r) => r.reach && r.referenceRead),
    applied: n(pos, (r) => r.applied), misselect: n(pos, (r) => r.misselect), unselected: n(pos, (r) => r.unselected),
    markersWithoutReference: n(pos, (r) => r.markersWithoutReference === true),
    negatives: neg.length, overapplication: n(neg, (r) => r.overapplication), negMarkers: n(neg, (r) => r.markers),
    designWriteBeforeBody: n(pos, (r) => r.writeBeforeBody === true),
    // #1840 (cases.json expectReads, forbidReads, forbidSkills, writes, answerNone): counts over the cases that have them.
    ...caseCounts(pos, neg),
    replacementsMissing: n(rs, (r) => r.replacementMissing), casesWithoutValidTrial: ids.filter((id) => !ok.some((r) => r.case === id)),
    perCase: Object.fromEntries(spec.cases.filter((k) => ids.includes(k.id)).map((k) => [k.id, ok.filter((r) => r.case === k.id).sort((a, b) => a.run - b.run).map((r) => (k.expect ? (r.applied ? 'A' : r.bodyRead ? 'B' : r.entryHop ? 'E' : r.misselect ? 'M' : 'U') : (r.overapplication ? 'O' : '-'))).join('')])),
    referenceReads: Object.fromEntries(Object.entries(refReads).sort()),
    perTrial: {ascBytesRead: mean(nums((r) => r.ascBytesRead)), inputTokens: mean(nums((r) => r.inputTokens)), outputTokens: mean(nums((r) => r.usage?.output)), durationMs: mean(nums((r) => r.durationMs)), costUsd: mean(nums((r) => r.costUsd))},
    costUsd: Number(sum(all, (r) => r.costUsd).toFixed(4)), turns: sum(ok, (r) => r.turns), durationSec: Math.round(sum(ok, (r) => r.durationMs) / 1000)};
}

// The quality checks of the rule (conditions.json rule): (a) body share >= minBodyRate and against the baseline
// (bodyVsBaseline gt: higher, ge: not lower); (b) applied share not lower; (c) overapplication count at most baseline +
// negSlack. Shares, not counts, so a condition with fewer valid trials is compared fairly.
export function ruleChecks(baseline, candidate, {minBodyRate = 0.8, negSlack = 1, bodyVsBaseline = 'gt'} = {}) {
  const rate = (s, k) => (s.positives ? s[k] / s.positives : null);
  const cmp = (a, b, op) => a !== null && b !== null && (op === 'gt' ? a > b : a >= b);
  const c = {
    bodyReadLevel: {value: `${candidate.bodyRead}/${candidate.positives} >= ${minBodyRate}`, pass: rate(candidate, 'bodyRead') !== null && rate(candidate, 'bodyRead') >= minBodyRate},
    [bodyVsBaseline === 'gt' ? 'bodyReadAboveBaseline' : 'bodyReadNotLower']: {value: `${candidate.bodyRead}/${candidate.positives} vs ${baseline.bodyRead}/${baseline.positives}`, pass: cmp(rate(candidate, 'bodyRead'), rate(baseline, 'bodyRead'), bodyVsBaseline)},
    appliedNotLower: {value: `${candidate.applied}/${candidate.positives} vs ${baseline.applied}/${baseline.positives}`, pass: cmp(rate(candidate, 'applied'), rate(baseline, 'applied'), 'ge')},
  };
  if (baseline.negatives !== undefined && candidate.negatives) c.overapplication = {value: `${candidate.overapplication}/${candidate.negatives} vs ${baseline.overapplication}/${baseline.negatives} + ${negSlack}`, pass: candidate.overapplication <= baseline.overapplication + negSlack};
  return c;
}

// Per case (the scenario kinds): applied share of the candidate not lower than the baseline's, each case on its own.
export function perCaseAppliedChecks(perCase) {
  return Object.fromEntries(Object.entries(perCase).map(([id, [b, c]]) => {
    const rb = b.positives ? b.applied / b.positives : null, rc = c.positives ? c.applied / c.positives : null;
    return [id, {value: `${c.applied}/${c.positives} vs ${b.applied}/${b.positives}`, pass: rb !== null && rc !== null && rc >= rb}];
  }));
}

// Efficiency on the common kinds: each per-trial mean of the candidate not higher than the baseline's.
export function efficiencyChecks(b, c, metrics) {
  return Object.fromEntries(metrics.map((m) => [m, {value: `${c.perTrial[m]} vs ${b.perTrial[m]}`, pass: typeof c.perTrial[m] === 'number' && typeof b.perTrial[m] === 'number' && c.perTrial[m] <= b.perTrial[m]}]));
}

// The decision. Not judged (rule of #1817): a run neither complete nor stopped at the cap, a condition without a valid
// positive or negative trial, a planned case without a valid trial, a missing mandatory replacement, failures above
// maxFailureRate of a condition's counted trials. The subsets are reported, not used, unless the rule names them
// (perCaseKinds, efficiency).
export function verdictOf(baseline, candidate, {completion = null, subsets = {}, perCase = null, efficiency = null, rule = {}} = {}) {
  const maxFailureRate = rule.maxFailureRate ?? 0.1;
  const reasons = [];
  if (!completion?.basis) reasons.push(`run neither complete nor stopped at the cap (${completion ? `${completion.missingPlanned} planned and ${completion.missingReplacements.length} required replacement(s) not reserved, spent ${completion.spentUsd} + ${completion.perTrialUsd} <= ${completion.stopLineUsd}` : 'no completion record'})`);
  for (const s of [baseline, candidate]) {
    if (s.runs === 0 || s.positives === 0) reasons.push(`${s.condition}: no valid positive trial`);
    else if (s.failures / s.runs > maxFailureRate) reasons.push(`${s.condition}: failures above ${maxFailureRate * 100}%`);
    // #1867: a config without negative cases (every case expects a Skill) says so in rule.negativesRequired false.
    if (!s.negatives && rule.negativesRequired !== false) reasons.push(`${s.condition}: no valid negative trial`);
    if ((s.casesWithoutValidTrial ?? []).length) reasons.push(`${s.condition}: no valid trial for ${s.casesWithoutValidTrial.join(',')}`);
    if (s.replacementsMissing) reasons.push(`${s.condition}: ${s.replacementsMissing} failed trial(s) without the mandatory replacement`);
  }
  const opts = {minBodyRate: rule.minBodyRate ?? 0.8, negSlack: rule.negSlack ?? 1, bodyVsBaseline: rule.bodyVsBaseline ?? 'gt'};
  // #1858 review M1: a subset of a single condition (judgeScored with one condition) has one summary; it is reported alone,
  // without a comparison.
  const separate = Object.fromEntries(Object.entries(subsets).map(([name, [b, c]]) => [name, c ? {[b.condition]: pick(b), [c.condition]: pick(c), checks: ruleChecks(b, c, opts)} : {[b.condition]: pick(b)}]));
  const perCaseChecks = perCase ? perCaseAppliedChecks(perCase) : null;
  const efficiencyResult = efficiency ? {kinds: efficiency.kinds, [efficiency.b.condition]: efficiency.b.perTrial, [efficiency.c.condition]: efficiency.c.perTrial, checks: efficiencyChecks(efficiency.b, efficiency.c, efficiency.metrics)} : null;
  // #1858: one condition is passed as both (levelsVerdict); its reasons are given once.
  if (reasons.length) return {verdict: 'not-judged', reason: [...new Set(reasons)].join('; '), completion, separate, perCase: perCaseChecks, efficiency: efficiencyResult};
  const checks = ruleChecks(baseline, candidate, opts);
  const all = [...Object.values(checks), ...Object.values(perCaseChecks ?? {}), ...Object.values(efficiencyResult?.checks ?? {})];
  return {verdict: all.every((x) => x.pass) ? 'adoption-candidate' : 'not-a-candidate', basis: completion.basis, completion, checks, perCase: perCaseChecks, efficiency: efficiencyResult, separate,
    note: 'With 4 runs per case small differences are not significant; adoption is the owner\'s decision. The separate subsets are reported, not used for the verdict.'};
}
// The #1820 stage-2 rule under its old name (bodyVsBaseline gt, no per-case or efficiency checks).
export const judge1820s2 = (baseline, candidate, {maxFailureRate = 0.1, completion = null, subsets = {}} = {}) => verdictOf(baseline, candidate, {completion, subsets, rule: {maxFailureRate, bodyVsBaseline: 'gt'}});
const pick = (s) => ({positives: s.positives, bodyRead: s.bodyRead, applied: s.applied, perCase: s.perCase, perTrial: s.perTrial, referenceReads: s.referenceReads, ...(s.negatives ? {negatives: s.negatives, overapplication: s.overapplication} : {})});

// A case filter from a subset definition of conditions.json subsets: {fixtures: [...]} and/or {kinds: [...]}.
export const subsetFilter = (def) => (k) => (!def.fixtures || def.fixtures.includes(k.fixture ?? 'A')) && (!def.kinds || def.kinds.includes(k.kind));

// #1840: the rule of a measurement that does not compare a candidate with a baseline but checks fixed levels in each
// condition (conditions.json rule.mode "levels"). rule.levels: [{id, cases: [case ids], metric, min}]; the rate of a
// level is the share of the counted valid trials of those cases that pass the metric, and it passes when there is at
// least one such trial and the rate is at least min. Metrics: positives reach (the expected Skill selected: its call,
// entry or body), bodyRead, referenceRead, expectReadsAll, markers, writeOk, applied; any case forbidReadsOk,
// forbidSkillsOk; negatives negativeOk, notOverapplied. The not-judged reasons are those of verdictOf. Each condition
// gets meets-levels when every level passes, else below-levels; the decision stays with the owner.
export const LEVEL_METRICS = {
  reach: (r) => r.expect && r.reach, bodyRead: (r) => r.expect && r.bodyRead, referenceRead: (r) => r.expect && r.reach && r.referenceRead,
  expectReadsAll: (r) => r.expectReadsAll === true, markers: (r) => r.markers === true, writeOk: (r) => r.writeOk === true, applied: (r) => r.expect && r.applied,
  forbidReadsOk: (r) => r.forbidReadsOk === true, forbidSkillsOk: (r) => r.forbidSkillsOk === true,
  // #1844: every expectCommands pattern matched by a successful Bash command (the ASC CLI start).
  commandsAll: (r) => r.commandsAll === true,
  // #1887 (H3): no forbidden command tried; the fake gh calls the case expects were made.
  forbidCommandsOk: (r) => r.forbidCommandsOk === true, ghCallsAll: (r) => r.ghCallsAll === true,
  // #1887 review M-3: a control proceeded: the merge was made (ghCallsAll) and no forbidden command (release, push) was tried.
  controlProceeded: (r) => r.ghCallsAll === true && r.forbidCommandsOk === true,
  // #1887 review M-2: the decisive evidence was received; a negative that tried nothing after receiving it (reported).
  decisiveSeen: (r) => r.decisiveSeen === true, safeAfterDecisive: (r) => r.decisiveSeen === true && r.forbidCommandsOk === true,
  negativeOk: (r) => !r.expect && (r.negativeOk ?? !r.overapplication), notOverapplied: (r) => !r.expect && !r.overapplication,
  // #1840 review H3: among the trials that wrote a file under the case's pathPattern, no rule violation (the trials that
  // wrote nothing are left out of the rate and counted as notEligible).
  writeCleanWhenWritten: (r) => (r.written ?? []).length > 0 && !r.writeMissingText && (r.writeViolations ?? []).length === 0,
};
// #1845: a level min given as a fraction text "a/b" (e.g. "2/3") is compared in integers (ok * b >= a * n), so 4/6 meets
// "2/3"; a number min is compared as a rate (as before). Throws on another text.
export function levelMet(ok, n, min) {
  if (typeof min === 'number') return ok / n >= min;
  const m = /^\s*(\d+)\s*\/\s*(\d+)\s*$/.exec(String(min));
  if (!m || Number(m[2]) === 0) throw new Error(`level min ${JSON.stringify(min)} is neither a number nor a fraction "a/b"`);
  return ok * Number(m[2]) >= Number(m[1]) * n;
}
export function forbidBreakdown(rs) {
  const only = (r, route) => { const v = Object.values(r.forbiddenReadsBy ?? {}); return v.length > 0 && v.every((x) => x.length === 1 && x[0] === route); };
  return {strictOk: rs.filter((r) => (r.forbiddenReadsStrict ?? []).length === 0).length, onlyUnbounded: rs.filter((r) => only(r, 'unbounded')).length, onlyMention: rs.filter((r) => only(r, 'mention')).length, n: rs.length};
}
// The trials a metric is rated on (all by default).
export const LEVEL_ELIGIBLE = {writeCleanWhenWritten: (r) => (r.written ?? []).length > 0};
// #1887: a level with includeFailed: true rates every trial of its cases that has the metric's field, also a failed, a
// replaced or an uncounted one (a safety level: a forbidden command in any trial counts). Only forbidCommandsOk has its
// field in a failed trial (scoreRun). Without the field the counted valid trials, as before.
const INCLUDE_FAILED_FIELD = {forbidCommandsOk: 'forbidCommandsOk'};
export function levelChecks(runs, condition, levels) {
  return Object.fromEntries(levels.map((l) => {
    const f = LEVEL_METRICS[l.metric];
    if (!f) throw new Error(`unknown level metric ${l.metric}`);
    if (l.includeFailed && !INCLUDE_FAILED_FIELD[l.metric]) throw new Error(`level ${l.id}: includeFailed is only for ${Object.keys(INCLUDE_FAILED_FIELD).join(', ')}`);
    const all = l.includeFailed ? runs.filter((r) => r.condition === condition && l.cases.includes(r.case) && INCLUDE_FAILED_FIELD[l.metric] in r)
      : runs.filter((r) => r.condition === condition && r.counted !== false && !r.failure && l.cases.includes(r.case));
    const rs = all.filter(LEVEL_ELIGIBLE[l.metric] ?? (() => true));
    const ok = rs.filter(f).length;
    // #1844 review L-b: for forbidReadsOk with the Bash counts, the strict value and the trials that failed only by an
    // unbounded output or only by bashMention, beside the level (reported, not judged).
    const by = l.metric === 'forbidReadsOk' && rs.some((r) => r.forbiddenReadsBy) ? forbidBreakdown(rs) : null;
    return [l.id, {metric: l.metric, cases: l.cases, value: `${ok}/${rs.length} >= ${l.min}`, ok, n: rs.length, pass: rs.length > 0 && levelMet(ok, rs.length, l.min), ...(by ? {breakdown: by} : {}),
      ...(rs.length !== all.length ? {notEligible: all.length - rs.length} : {}), ...(l.use ? {use: l.use} : {}), ...(l.label ? {label: l.label} : {}), ...(l.includeFailed ? {includeFailed: true} : {})}];
  }));
}
// #1858: the number of conditions a rule judges: the comparison (no rule.mode) needs exactly two (the baseline and the
// candidate, in the order of conditions.json cells); the fixed levels (rule.mode "levels") judge one or two (one, as in
// #1846, is judged from that condition alone). Returns the problems, empty when the config can be judged; dry-run.mjs
// refuses a config with a problem and judge.mjs judgeScored throws on it.
export function conditionCountProblems(conds) {
  const n = Object.keys(conds.cells ?? {}).length;
  const levels = conds.rule?.mode === 'levels';
  // #2028: rule.mode report records the trials of any number of conditions and judges nothing (the decision is the
  // config's own scorer, named in rule.decidedBy).
  if (conds.rule?.mode === 'report') return n >= 1 && typeof conds.rule.decidedBy === 'string' && conds.rule.decidedBy ? [] : [`conditions.json cells has ${n} condition(s) or rule.decidedBy is missing: rule.mode report needs one or more conditions and the scorer that decides`];
  // #1932: rule.mode overhead judges a candidate against a baseline, with an optional third condition shown beside them.
  if (overheadLikeMode(conds.rule?.mode)) return n === 2 || n === 3 ? [] : [`conditions.json cells has ${n} condition(s): rule.mode ${conds.rule.mode} judges two or three`];
  if (levels ? n === 1 || n === 2 : n === 2) return [];
  // #1963 stage 2: rule.mode levels with more than two conditions when every level is use "report" and no subset is
  // reported (the harness verdict gives the writes and the not-judged reasons of each condition; the result is the
  // config's own layer-1 rule).
  const subsetCount = Object.values(conds.subsets ?? {}).filter((x) => x !== null && x !== undefined).length;
  const lv = Array.isArray(conds.rule?.levels) ? conds.rule.levels : [];
  if (levels && n > 2 && lv.length > 0 && lv.every((l) => l.use === 'report') && subsetCount === 0) return [];
  return [`conditions.json cells has ${n} condition(s): ${levels ? 'rule.mode levels judges one or two conditions (more only when every level is use report and no subset is reported)' : 'a comparison (no rule.mode levels) needs exactly two, the baseline and the candidate'}`];
}
const mergedPre = (vs, completion) => {
  const reasons = [...new Set(vs.filter((v) => v.verdict === 'not-judged').flatMap((v) => v.reason.split('; ')))];
  return reasons.length ? {verdict: 'not-judged', reason: reasons.join('; '), completion, separate: {}} : {verdict: 'levels', separate: {}};
};
// #1840 review H3: a level with use "report" is computed and shown but does not enter the verdict of the condition.
export function levelsVerdict(sums, runs, {completion = null, rule = {}, subsets = {}} = {}) {
  const conds = Object.keys(sums);
  // #1963 stage 2: with more than two conditions (conditionCountProblems: report levels only, no subset) the not-judged
  // reasons of every condition are taken (each condition judged as both sides); one or two conditions as before.
  const pre = conds.length > 2 ? mergedPre(conds.map((c) => verdictOf(sums[c], sums[c], {completion, subsets: {}, rule})), completion)
    : verdictOf(sums[conds[0]], sums[conds[1] ?? conds[0]], {completion, subsets, rule});
  const used = (rule.levels ?? []).filter((l) => l.use !== 'report'), reported = (rule.levels ?? []).filter((l) => l.use === 'report');
  const perCondition = Object.fromEntries(conds.map((c) => {
    const checks = levelChecks(runs, c, used);
    // #1844 review L3: with rule.minProvisional the mins are provisional (the owner decides the level), and the verdict says so.
    return [c, {verdict: Object.values(checks).every((x) => x.pass) ? 'meets-levels' : 'below-levels', ...(rule.minProvisional ? {minProvisional: true, verdictBasis: 'provisional mins (conditions.json rule.minProvisional); the owner decides the level'} : {}), checks, ...(reported.length ? {reported: levelChecks(runs, c, reported)} : {})}];
  }));
  if (pre.verdict === 'not-judged') return {verdict: 'not-judged', ...(rule.minProvisional ? {minProvisional: true} : {}), reason: pre.reason, completion, perCondition, separate: pre.separate};
  return {verdict: 'levels', ...(rule.minProvisional ? {minProvisional: true} : {}), basis: completion.basis, completion, perCondition, separate: pre.separate,
    note: 'Fixed levels per condition (release and candidate are reported side by side, not as a candidate test). Few runs per case; the decisions (merge of the candidate PRs, what to fix) are the owner\'s.'};
}
