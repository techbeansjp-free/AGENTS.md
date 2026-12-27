// Research numbers and freeze tag names (research mode, pre-integration component). Pure functions.
//
//   research    R<NNNN>        e.g. R0012   (4 digits, 0001..9999)
//   experiment  R<NNNN>.<n>    e.g. R0012.3 (n >= 1, no leading zero)
//   freeze tag  research/<R0012 | R0012.3>/<YYYYMMDDTHHMMSSZ>-<plan|mid|result|report>
//
// The stamp is compact UTC: an ISO time with a zone contains ':', which `git check-ref-format` rejects.

export const RESEARCH_RE = /^R(\d{4})$/;
export const EXPERIMENT_RE = /^R(\d{4})\.([1-9]\d*)$/;
export const FREEZE_KINDS = Object.freeze(['plan', 'mid', 'result', 'report']);
const STAMP_RE = /^\d{8}T\d{6}Z$/;
const TAG_RE = /^research\/(R\d{4}(?:\.[1-9]\d*)?)\/(\d{8}T\d{6}Z)-(plan|mid|result|report)$/;

export class NumberingError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'NumberingError';
    this.code = code;
  }
}

export const isResearchNumber = (s) => typeof s === 'string' && RESEARCH_RE.test(s) && s !== 'R0000';
export const isExperimentNumber = (s) => typeof s === 'string' && EXPERIMENT_RE.test(s) && !s.startsWith('R0000.');
export const isNumber = (s) => isResearchNumber(s) || isExperimentNumber(s);

/** The research part of R0012 or R0012.3. */
export function researchOf(number) {
  if (!isNumber(number)) throw new NumberingError('INVALID_NUMBER', `not a research or experiment number: ${String(number)}`);
  return number.split('.')[0];
}

export function formatResearch(n) {
  if (!Number.isInteger(n) || n < 1 || n > 9999) throw new NumberingError('NUMBER_RANGE', 'research number must be 1..9999');
  return `R${String(n).padStart(4, '0')}`;
}

export function formatExperiment(research, n) {
  if (!isResearchNumber(research)) throw new NumberingError('INVALID_NUMBER', `not a research number: ${String(research)}`);
  if (!Number.isInteger(n) || n < 1) throw new NumberingError('NUMBER_RANGE', 'experiment number must be >= 1');
  return `${research}.${n}`;
}

/** Next number after the existing ones (max + 1, never reusing a gap). */
export function nextResearch(existing) {
  let max = 0;
  for (const s of existing) if (isResearchNumber(s)) max = Math.max(max, Number(s.slice(1)));
  return formatResearch(max + 1);
}

export function nextExperiment(research, existing) {
  let max = 0;
  for (const s of existing) {
    const m = EXPERIMENT_RE.exec(s);
    if (m && `R${m[1]}` === research) max = Math.max(max, Number(m[2]));
  }
  return formatExperiment(research, max + 1);
}

/** Compact UTC stamp YYYYMMDDTHHMMSSZ from a Date or epoch ms. */
export function utcStamp(when) {
  const d = new Date(when);
  if (Number.isNaN(d.getTime())) throw new NumberingError('INVALID_TIME', 'invalid time');
  return d.toISOString().replace(/\.\d{3}Z$/, 'Z').replaceAll('-', '').replaceAll(':', '');
}

/** Build and validate a freeze tag name. */
export function freezeTagName(number, stamp, kind) {
  if (!isNumber(number)) throw new NumberingError('INVALID_NUMBER', `not a research or experiment number: ${String(number)}`);
  if (typeof stamp !== 'string' || !STAMP_RE.test(stamp)) throw new NumberingError('INVALID_STAMP', 'stamp must be YYYYMMDDTHHMMSSZ (UTC, no ":")');
  if (!FREEZE_KINDS.includes(kind)) throw new NumberingError('INVALID_KIND', `kind must be one of ${FREEZE_KINDS.join('|')}`);
  return parseFreezeTag(`research/${number}/${stamp}-${kind}`).name;
}

/** Parse a freeze tag name. Rejects anything outside the grammar, including ':' and ISO times with a zone. */
export function parseFreezeTag(name) {
  const m = typeof name === 'string' ? TAG_RE.exec(name) : null;
  if (!m || !isNumber(m[1])) throw new NumberingError('INVALID_TAG', `not a freeze tag name: ${String(name)}`);
  const [, number, stamp, kind] = m;
  // the stamp must be a real UTC time, not only 15 digits in shape
  const iso = `${stamp.slice(0, 4)}-${stamp.slice(4, 6)}-${stamp.slice(6, 8)}T${stamp.slice(9, 11)}:${stamp.slice(11, 13)}:${stamp.slice(13, 15)}Z`;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime()) || d.toISOString().replace('.000Z', 'Z') !== iso) throw new NumberingError('INVALID_STAMP', `not a valid UTC time: ${stamp}`);
  return {name, number, research: researchOf(number), stamp, kind};
}
