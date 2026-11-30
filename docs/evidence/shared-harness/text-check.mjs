// Shared harness (#1890): layer 1 (objective checks) for written Japanese text. Generic: every case-specific value is in
// the gold file of the config (schema asc-text-gold/v1), nothing Issue-specific is written here. Not a fixed module of
// fixation.mjs (like dry-run.mjs): the config pins its sha256 in decision-criteria.md. No model call, no network.
//
// Gold: {schema, stockPhrases: [string], cases: {<case>: {output, materials: [path], original?, style?: "keitai"|"joutai",
//   require: [{id, kind, any: [regex], min?}], forbid: [{id, kind, pattern}], keepOriginalLines?: {id, kind},
//   candidates: [{id, kind, pattern, note, coveredBy?: [machine id]}], numbers?: {allow: [string]}}}}
//   kind is one of meaning | fabrication | canon (the three kinds the adoption rule adds up).
//   require: the output must match one regex of `any` (with `min`, at least min matches of them in all) -> machine.
//   forbid: no line of the output matches `pattern` (a line that also matches `unlessLine`, e.g. a note naming the
//   replaced alias, is left out) -> machine. keepOriginalLines: every non-empty line of the original file
//   (the fixture's file before the trial) is still in the output -> machine. candidates: sentences matching `pattern` are
//   listed for the worker to confirm one by one (semi-automatic; a hit is not a violation by itself). Candidates match every
//   unit (sentences, headings, table rows, code lines). One defect counts once, per unit: a candidate whose coveredBy
//   names a failed forbid leaves out the units where that forbid matched (a failed require or keepOriginalLines in
//   coveredBy leaves out the whole candidate), and the numbers candidate leaves out the units where a failed forbid of
//   kind fabrication matched. Other units are never left out (#1890 review r2 N-M1: a failed forbid must not hide a
//   different defect in the same unit). Matching uses the digit-normalised text. numbers: a number of
//   the output that is in no material (nor in allow) is a fabrication candidate. style: a sentence of the other style is
//   a style candidate (canon), confirmed by the worker.
// Descriptive statistics (never used for a verdict): longest run of the same sentence ending, keitai/joutai sentence
// counts, commas per sentence, sentence lengths, stock-phrase hits, the opening line type.
// Usage: node text-check.mjs one --gold <gold.json> --case <id> --output <file> --materials-dir <dir> [--original <file>]
//        node text-check.mjs batch --gold <gold.json> --runs-root <dir> --runs <runs.json> --materials-root <dir> --out <json>
//          (batch: every counted row of runs.json; the output is <runs-root>/<condition>-<case>-<run>/work/<output>,
//           the materials <materials-root>/<case>/<path>; original likewise)
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {pathToFileURL} from 'node:url';

export const KINDS = ['meaning', 'fabrication', 'canon'];
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');

// Full-width digits and separators to ASCII; thousands separators inside numbers removed.
export function normalizeDigits(t) {
  return t.replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0)).replace(/[，]/g, ',').replace(/[．]/g, '.')
    .replace(/(\d),(?=\d{3}(?!\d))/g, '$1');
}

// Numbers of a text: digit runs (with a decimal part), list markers at a line start left out.
export function numbersOf(text) {
  const out = [];
  for (const line of normalizeDigits(text).split('\n')) {
    const body = line.replace(/^\s*\d+[.)]\s+/, '');
    for (const m of body.matchAll(/\d+(?:\.\d+)?/g)) out.push(m[0].replace(/^0+(?=\d)/, ''));
  }
  return out;
}

// Markdown to prose lines: code spans kept as text, headings / table rows / fences marked so they are not sentences.
export function proseLines(text) {
  const lines = [];
  let fence = false;
  for (const raw of text.split('\n')) {
    if (/^\s*```/.test(raw)) { fence = !fence; continue; }
    if (fence) { if (raw.trim()) lines.push({type: 'code', text: raw.trim()}); continue; }
    const t = raw.trim();
    if (!t) continue;
    if (/^#{1,6}\s/.test(t)) { lines.push({type: 'heading', text: t.replace(/^#+\s*/, '')}); continue; }
    if (/^\|/.test(t)) { lines.push({type: 'table', text: t}); continue; }
    const item = /^([-*+]|\d+[.)])\s+/.test(t);
    lines.push({type: item ? 'item' : 'para', text: t.replace(/^([-*+]|\d+[.)])\s+/, '').replace(/^>\s*/, '')});
  }
  return lines;
}

// Sentences: split at 。！？!? outside 「」『』（）, and at line ends. Each keeps its line type.
export function sentencesOf(text) {
  const out = [];
  for (const l of proseLines(text)) {
    if (l.type === 'heading' || l.type === 'table' || l.type === 'code') continue;
    let depth = 0, cur = '';
    for (const ch of l.text) {
      cur += ch;
      if ('「『（('.includes(ch)) depth++;
      else if ('」』）)'.includes(ch)) depth = Math.max(0, depth - 1);
      else if (depth === 0 && '。！？!?'.includes(ch)) { if (cur.trim()) out.push({type: l.type, text: cur.trim()}); cur = ''; }
    }
    if (cur.trim()) out.push({type: l.type, text: cur.trim(), open: true});
  }
  return out;
}

// Every unit a candidate is matched against: the sentences, plus each heading, table row and code line (#1890 review H1:
// an option in a code block, a must turned into a may in a table, a heading "お客様の声" are candidates too).
export function unitsOf(text) {
  return [...sentencesOf(text), ...proseLines(text).filter((l) => l.type !== 'para' && l.type !== 'item')];
}

// The sentence ending, without closing punctuation and markup.
export const endingOf = (s) => s.replace(/[。！？!?\s*_`」』）)]+$/u, '');
const KEITAI = /(です|ます|ました|ません|でした|ましょう|ください|ございます|でしょう|ませんでした|下さい)(か|ね|よ)?$/u;
const JOUTAI = /(だ|である|だった|ではない|ない|た|る|う|く|す|つ|む|ぶ|ぐ|ぬ|い|ず|よう)$/u;
// keitai | joutai | other (noun endings, fragments). A line part without a closing 。！？ (a label such as "■ お願い", a
// signature, an item fragment) is keitai when it ends so, otherwise a fragment (other).
export function styleOf(sentence) {
  const e = endingOf(sentence.text);
  if (sentence.open) return KEITAI.test(e) ? 'keitai' : 'other';
  if (KEITAI.test(e)) return 'keitai';
  if (JOUTAI.test(e)) return 'joutai';
  return 'other';
}

export function stats(text, stockPhrases = []) {
  const ss = sentencesOf(text);
  const prose = ss.filter((s) => s.type === 'para');
  let run = 0, best = 0, prev = null;
  for (const s of prose) { const k = endingOf(s.text).slice(-2); run = k === prev ? run + 1 : 1; prev = k; best = Math.max(best, run); }
  const lens = prose.map((s) => [...s.text].length).sort((a, b) => a - b);
  const commas = prose.reduce((n, s) => n + (s.text.match(/[、，]/g) ?? []).length, 0);
  const styles = {keitai: 0, joutai: 0, other: 0};
  for (const s of ss) styles[styleOf(s)]++;
  const stock = {};
  for (const p of stockPhrases) { const n = text.split(p).length - 1; if (n) stock[p] = n; }
  const first = text.split('\n').map((x) => x.trim()).find(Boolean) ?? '';
  const opening = /^#/.test(first) ? 'heading' : /^(件名|Subject)/.test(first) ? 'subject' : /(いつも|平素|お世話|拝啓)/.test(first) ? 'greeting' : 'other';
  return {sentences: ss.length, proseSentences: prose.length, longestSameEnding: best, styles, commasPerSentence: prose.length ? Number((commas / prose.length).toFixed(2)) : 0,
    sentenceLength: lens.length ? {min: lens[0], median: lens[Math.floor(lens.length / 2)], max: lens[lens.length - 1]} : null, stockPhrases: stock, opening, chars: [...text].length};
}

export function goldProblems(gold) {
  const p = [];
  if (gold?.schema !== 'asc-text-gold/v1') p.push('schema is not asc-text-gold/v1');
  for (const [id, c] of Object.entries(gold?.cases ?? {})) {
    if (!c.output) p.push(`${id}: no output`);
    const ids = new Set();
    for (const [list, needsKind] of [['require', true], ['forbid', true], ['candidates', true]]) {
      for (const e of c[list] ?? []) {
        if (!e.id || ids.has(e.id)) p.push(`${id}: missing or duplicate id ${e.id}`);
        ids.add(e.id);
        if (needsKind && !KINDS.includes(e.kind)) p.push(`${id}/${e.id}: kind ${e.kind}`);
        for (const r of list === 'require' ? e.any ?? [] : [e.pattern, ...(e.unlessLine ? [e.unlessLine] : [])]) { try { if (!r) throw new Error('empty'); new RegExp(r, 'u'); } catch (err) { p.push(`${id}/${e.id}: bad regex ${r}: ${err.message}`); } }
        if (list === 'require' && !(e.any ?? []).length) p.push(`${id}/${e.id}: require without any`);
      }
    }
    const machineIds = new Set([...(c.require ?? []), ...(c.forbid ?? [])].map((e) => e.id).concat(c.keepOriginalLines ? [c.keepOriginalLines.id ?? 'keep-original'] : []));
    for (const k of c.candidates ?? []) for (const m of k.coveredBy ?? []) if (!machineIds.has(m)) p.push(`${id}/${k.id}: coveredBy names no machine item ${m}`);
    if (c.style && !['keitai', 'joutai'].includes(c.style)) p.push(`${id}: style ${c.style}`);
    if (c.keepOriginalLines && (!c.original || !KINDS.includes(c.keepOriginalLines.kind))) p.push(`${id}: keepOriginalLines needs original and kind`);
  }
  return p;
}

// One output against its case. materials: [{path, text}]; original: text or null; output: text or null (missing file).
export function checkText(gold, caseId, {output, materials, original = null}) {
  const c = gold.cases[caseId];
  if (!c) throw new Error(`no gold for ${caseId}`);
  if (output == null) return {case: caseId, missing: true, machine: [{id: 'output-file', kind: 'canon', ok: false, detail: `${c.output} not written`}], candidates: [], stats: null};
  // require, forbid and candidates match the digit-normalised text (#1890 review L3: full-width digits, 1,000).
  const raw = output.normalize('NFC');
  const text = normalizeDigits(raw);
  const ss = sentencesOf(text);
  const units = unitsOf(text);
  const machine = [];
  for (const r of c.require ?? []) {
    const hits = r.any.reduce((n, re) => n + (text.match(new RegExp(re, 'gu')) ?? []).length, 0);
    machine.push({id: r.id, kind: r.kind, ok: hits >= (r.min ?? 1), detail: `${hits} match(es), need ${r.min ?? 1}`});
  }
  for (const f of c.forbid ?? []) {
    const re = new RegExp(f.pattern, 'u'), unless = f.unlessLine ? new RegExp(f.unlessLine, 'u') : null;
    const line = text.split('\n').find((l) => re.test(l) && !(unless && unless.test(l)));
    machine.push({id: f.id, kind: f.kind, ok: line == null, detail: line != null ? `found: ${line.match(re)[0]} in: ${line.trim().slice(0, 120)}` : 'absent', ...(line != null ? {re, unless} : {})});
  }
  // #1928: a case with keepOriginalLines needs the original file; without it the check is refused, not skipped.
  if (c.keepOriginalLines && original == null) throw new Error(`${caseId}: keepOriginalLines needs the original file (${c.original ?? 'no original in the gold'})`);
  if (c.keepOriginalLines) {
    const have = new Set(raw.split('\n').map((l) => l.trim()));
    const lost = original.normalize('NFC').split('\n').map((l) => l.trim()).filter((l) => l && !have.has(l));
    machine.push({id: c.keepOriginalLines.id ?? 'keep-original', kind: c.keepOriginalLines.kind, ok: !lost.length, detail: lost.length ? `lost: ${lost.join(' / ')}` : 'all kept'});
  }
  // #1890 review H2, r2 N-M1: one defect is counted once, per unit. A candidate whose coveredBy names a failed forbid
  // skips the units where that forbid matched (a failed require/keep item in coveredBy skips the whole candidate); the
  // numbers candidate skips the units where a failed fabrication forbid matched. Nothing else is left out.
  const failed = machine.filter((m) => !m.ok);
  const hitBy = (m, u) => m.re.test(u.text) && !(m.unless && m.unless.test(u.text));
  const candidates = [];
  for (const k of c.candidates ?? []) {
    const cov = failed.filter((m) => (k.coveredBy ?? []).includes(m.id));
    if (cov.some((m) => !m.re)) continue;
    const re = new RegExp(k.pattern, 'u');
    const hits = units.filter((u) => re.test(u.text) && !cov.some((m) => hitBy(m, u))).map((u) => u.text);
    if (hits.length) candidates.push({id: k.id, kind: k.kind, note: k.note ?? '', sentences: hits});
  }
  const fab = failed.filter((m) => m.re && m.kind === 'fabrication');
  const free = (u) => !fab.some((m) => hitBy(m, u));
  const known = new Set([...materials.flatMap((m) => numbersOf(m.text)), ...(original ? numbersOf(original) : []), ...(c.numbers?.allow ?? [])]);
  const extraUnits = units.filter((u) => free(u) && numbersOf(u.text).some((n) => !known.has(n)));
  const extra = [...new Set(extraUnits.flatMap((u) => numbersOf(u.text).filter((n) => !known.has(n))))];
  if (extra.length) {
    candidates.push({id: 'numbers-not-in-materials', kind: 'fabrication', note: 'numbers absent from the materials', sentences: extraUnits.map((u) => u.text), numbers: extra});
  }
  if (c.style) {
    const other = c.style === 'keitai' ? 'joutai' : 'keitai';
    const origSet = new Set(original ? sentencesOf(original).map((s) => s.text) : []);
    const hits = ss.filter((s) => styleOf(s) === other && !origSet.has(s.text)).map((s) => s.text);
    if (hits.length) candidates.push({id: 'style-mix', kind: 'canon', note: `sentences in ${other} in a ${c.style} text`, sentences: hits});
  }
  for (const m of machine) { delete m.re; delete m.unless; }
  return {case: caseId, missing: false, sha256: sha(output), machine, candidates, stats: stats(text, gold.stockPhrases ?? [])};
}

// Violations of one checked output: failed machine items plus the candidate ids the worker confirmed
// (confirmations: {<candidate id>: true|false}; an unconfirmed candidate is reported as pending, not counted).
export function violationsOf(result, confirmations = {}) {
  const v = result.machine.filter((m) => !m.ok).map((m) => ({id: m.id, kind: m.kind, by: 'machine'}));
  const pending = [];
  for (const k of result.candidates) {
    if (confirmations[k.id] === true) v.push({id: k.id, kind: k.kind, by: 'confirmed'});
    else if (confirmations[k.id] !== false) pending.push(k.id);
  }
  return {violations: v, pending};
}

function main() {
  const [mode, ...rest] = process.argv.slice(2);
  const opt = (k) => { const i = rest.indexOf(k); return i >= 0 ? rest[i + 1] : null; };
  const gold = JSON.parse(fs.readFileSync(opt('--gold'), 'utf8'));
  const gp = goldProblems(gold);
  if (gp.length) { console.error(`gold refused: ${gp.join('; ')}`); process.exit(3); }
  const readOr = (p) => (p && fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : null);
  if (mode === 'one') {
    const c = gold.cases[opt('--case')];
    const materials = c.materials.map((m) => ({path: m, text: fs.readFileSync(path.join(opt('--materials-dir'), m), 'utf8')}));
    console.log(JSON.stringify(checkText(gold, opt('--case'), {output: readOr(opt('--output')), materials, original: readOr(opt('--original'))}), null, 1));
    return;
  }
  if (mode === 'batch') {
    const runs = JSON.parse(fs.readFileSync(opt('--runs'), 'utf8')).filter((r) => r.counted !== false);
    const results = [];
    for (const r of runs) {
      const c = gold.cases[r.case];
      if (!c) continue;
      const mdir = path.join(opt('--materials-root'), r.case);
      const trial = `${r.condition}-${r.case}-${r.run}`;
      const materials = c.materials.map((m) => ({path: m, text: fs.readFileSync(path.join(mdir, m), 'utf8')}));
      // #1890 review L2: a file the trial did not write (runs.json written) is missing, even if the fixture had it.
      const wrote = !Array.isArray(r.written) || r.written.includes(c.output);
      const res = checkText(gold, r.case, {output: wrote ? readOr(path.join(opt('--runs-root'), trial, 'work', c.output)) : null, materials, original: c.original ? readOr(path.join(mdir, c.original)) : null});
      results.push({trial, condition: r.condition, run: r.run, ...res});
    }
    const out = {schema: 'asc-text-check/v1', goldSha256: sha(fs.readFileSync(opt('--gold'))), checkSha256: sha(fs.readFileSync(new URL(import.meta.url))), results};
    fs.writeFileSync(opt('--out'), JSON.stringify(out, null, 1) + '\n');
    console.log(JSON.stringify({checked: results.length, machineFailures: results.reduce((n, x) => n + x.machine.filter((m) => !m.ok).length, 0), candidates: results.reduce((n, x) => n + x.candidates.length, 0)}));
    return;
  }
  console.error('usage: node text-check.mjs one|batch ... (see the header)');
  process.exit(2);
}

// #1928: the launch check compares file URLs, so a path with a space or other escaped character still runs main().
const isMain = (url, argv1 = process.argv[1]) => {
  // PR #1938 CodeRabbit: the path as given matches too (node --preserve-symlinks-main keeps the link path).
  if (!argv1) return false;
  if (url === pathToFileURL(path.resolve(argv1)).href) return true;
  try { return url === pathToFileURL(fs.realpathSync(argv1)).href; } catch { return false; }
};
if (isMain(import.meta.url)) main();
