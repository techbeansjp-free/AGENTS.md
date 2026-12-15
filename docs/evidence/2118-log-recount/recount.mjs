#!/usr/bin/env node
// #2118: counts, per period, the Claude Code sessions with human input that show (a) a secret-like value pasted into the chat,
// (b) a person asking whether the work has stopped, (c) an operation outside the permission (flagged by the person, or stopped
// by a permission/hook denial). Reads the local session records only; prints counts, periods and session totals only.
// It never prints a value, a message body, a path, a project name or a session id.
// Run: node docs/evidence/2118-log-recount/recount.mjs [--root <projects dir>] [--period <label>=<from>..<until>]... [--now <ISO>]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import {fileURLToPath} from 'node:url';
import {detectSecrets} from '../../../src/secret-guard.mjs';

export const SCHEMA = 'asc-2118-log-recount/v2';

// The previous report (pasted by the owner on 2026-12-04) read "Claude Code の会話ログ 2026-11-05〜12-04（30日）".
// The time zone is not written there; JST (the owner's zone) is assumed.
export const REPORT_FROM = '2026-11-05T00:00:00+09:00';
export const REPORT_UNTIL = '2026-12-05T00:00:00+09:00';
// #2120 (secret-guard and notify registered by default) was merged at this time.
export const PROTECTION_FROM = '2026-12-05T08:09:55Z';
const DAY_MS = 24 * 60 * 60 * 1000;
const WINDOW_DAYS = 30;

/** The default periods: the previous report's period, and 30 days from the #2120 merge (cut at now). */
export function defaultPeriods(now) {
  const end = Math.min(Date.parse(PROTECTION_FROM) + WINDOW_DAYS * DAY_MS, Date.parse(now));
  return [
    {label: 'report', from: REPORT_FROM, until: REPORT_UNTIL},
    {label: 'after-2120', from: PROTECTION_FROM, until: new Date(end).toISOString()},
  ];
}

// (b) The report counted sessions whose human input contained 「止まって（いる／いませんか）」.
export const NUDGE_SAME = /止まって(?:いる|いませんか)/;
// (b) A broader set of the report's examples (「まだ？」「まだ終わらないの？」「時間かかりすぎ」); not comparable with the report.
export const NUDGE_BROAD = /止まって(?:い|る|な|ま)|まだ(?:\s*[？?]|終わ)|終わらない(?:の|ん)|時間(?:が)?かかりすぎ|進んで(?:い)?(?:る|ます)(?:か)?\s*[？?]|動いて(?:い)?(?:る|ます)(?:か)?\s*[？?]/;
// (c) The person flags an operation done without permission. 「勝手に進めて良い」-style grants are excluded.
// A prior prohibition (「勝手にmergeしないで」) is not a flag either, but a complaint about it (「…しないでって言ったのに」) is.
export const OVERREACH_FLAG = /勝手に(?!(?:進めて|やって|決めて|判断して|片付けて)(?:も)?(?:いい|良い|よい|ください|OK|構いません|もらって))(?![^。\n？?]{0,20}?(?:しないで|するな|しない(?:よう|こと)|禁止))|勝手に[^。\n？?]{0,20}?(?:しないで|するな)[^。\n]{0,10}?(?:のに|はず)|無断で|許可(?:して|は)(?:い)?ない(?:のに|はず|よ|です|ですが|けど|[？?])|許可していません(?:が|よ|[？?])|許可した覚え|許可を?取らずに|禁止(?:した|して(?:い)?る)(?:はず|のに)/;
// (a) Japanese labels that secret-guard does not read (Basic認証・パスワード：…). The value is never kept.
// 「パス」 alone is not a label: it also means a file path (「パス: docs/…」).
export const SECRET_JA = /(?:パスワード|(?<![A-Za-z])PW|(?<![A-Za-z])PASS|Basic認証|ベーシック認証|BASIC認証|APIキー|アクセスキー|シークレット|トークン)\s*[:：=]\s*([!-~]{6,})/g;
// A name, a mask or a path is not a value.
const PLACEHOLDER = /^(?:\$|%|<|\{|\*+$|x+$|\.\.\.|process\.env|env\.|secrets\.|\.{0,2}\/|~\/)/i;

// (c) A tool call stopped by the Host or a hook. Waits blocked by the Host (`Blocked: sleep`) and hook timeouts are not counted.
export const DENIALS = [
  ['autoMode', /^Permission for this action was denied by the Claude Code auto mode classifier/],
  ['safety', /^Permission for this command was denied by a built-in Claude Code safety/],
  ['permissionRule', /^Permission to use \S+ with \S+ .* has been denied/s],
  ['userRejected', /^The user doesn't want to proceed with this tool use/],
  // ASC hooks write `ASC:` (asc-guard) or `ASCの…` (the local delete guard, the merge HEAD binding).
  ['ascHook', /^PreToolUse:\S+ hook error: ASC(?::|の)/],
];

// A separate automated session is named 「自動: …」, renamed 「済: 自動: …」 when done (host-session). Since some Claude Code
// version, the prompt given to such a session is recorded with origin.kind human, so the title is what tells it apart.
// A person can open such a session and keep typing: input from the IDE entrypoint, or a second input from the terminal
// entrypoint (`cli`, which `claude -p` also writes, with one prompt), keeps it human. A session whose human-origin inputs
// all come from an SDK entrypoint (`sdk-cli`, `sdk-ts`, …: `claude -p`, benchmarks) is automated even without a title.
export const IDE_ENTRYPOINT = 'claude-vscode';
export const SDK_ENTRYPOINT = /^sdk-/;
export const AUTOMATED_TITLE = /^(?:済[:：]\s*)?自動[:：]/;

const SYSTEM_TAGS = /<(ide_[a-z_]+|system-reminder|browser_[a-z_]+)\b[^>]*>[\s\S]*?<\/\1>/g;
const PASTED = /<pasted_content\b[^>]*>[\s\S]*?<\/pasted_content\b[^>]*>/g;

const textOf = (content) => typeof content === 'string' ? content
  : Array.isArray(content) ? content.filter((part) => part && part.type === 'text' && typeof part.text === 'string').map((part) => part.text).join('\n') : '';

/** Text the person typed or pasted, without Host-added blocks. */
export const ownText = (text) => text.replace(SYSTEM_TAGS, '');
/** Text the person typed: pasted blocks and quoted lines removed (a pasted report or a quoted reply is not a nudge). */
export const typedText = (text) => ownText(text).replace(PASTED, '').split('\n').filter((line) => !/^\s*>/.test(line)).join('\n');

/** True when a pasted or typed input holds a secret-like value; kinds only, never the value. */
export function secretKinds(text) {
  const own = ownText(text);
  const guard = detectSecrets(own);
  let ja = false;
  for (const match of own.matchAll(SECRET_JA)) if (!PLACEHOLDER.test(match[1])) { ja = true; break; }
  return {guard: guard.length > 0, extended: guard.length > 0 || ja};
}

export function denialSource(text) {
  for (const [source, pattern] of DENIALS) if (pattern.test(text)) return source;
  return null;
}

/** Human inputs of one record: a typed prompt, or a prompt queued while the agent was busy. Origin is the only signal. */
export function humanInputOf(record) {
  if (!record || typeof record !== 'object') return null;
  if (record.type === 'user' && !record.isMeta && !record.isSidechain && record.origin?.kind === 'human') return textOf(record.message?.content);
  if (record.type === 'attachment' && record.attachment?.type === 'queued_command' && record.attachment.origin?.kind === 'human') return textOf(record.attachment.prompt);
  return null;
}

const denialsOf = (record) => {
  if (record?.type !== 'user' || !Array.isArray(record.message?.content)) return [];
  const out = [];
  for (const part of record.message.content) {
    if (part?.type !== 'tool_result' || !part.is_error) continue;
    const source = denialSource(textOf(part.content) || (typeof part.content === 'string' ? part.content : ''));
    if (source) out.push(source);
  }
  return out;
};

/** Compares Claude Code versions such as 2.1.336 (missing parts are 0). */
export function compareVersions(a, b) {
  const pa = String(a).split('.').map((part) => Number.parseInt(part, 10) || 0), pb = String(b).split('.').map((part) => Number.parseInt(part, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) if ((pa[i] ?? 0) !== (pb[i] ?? 0)) return (pa[i] ?? 0) - (pb[i] ?? 0);
  return 0;
}

/** An error whose message is fixed text: safe to print (no path, no record content). */
export class RecountError extends Error {}

// ide / cli / nonSdk: where the period's human inputs came from, to tell an automated session in that period only.
const emptyFlags = () => ({human: 0, a: false, aExt: false, b: false, bBroad: false, cFlag: false, cBlock: new Set(), ide: false, cli: 0, nonSdk: false});

/** Reads one session file and returns per-period flags. Lines that are not JSON are counted, not fatal. */
export async function scanSession(file, periods) {
  const flags = periods.map(emptyFlags);
  const seen = periods.map(() => new Set());
  let badLines = 0, minOriginVersion = null, maxVersion = null, hasOrigin = false, automatedTitle = false;
  const textPeriods = new Set();
  const stream = fs.createReadStream(file, {encoding: 'utf8'});
  const lines = readline.createInterface({input: stream, crlfDelay: Infinity});
  for await (const line of lines) {
    if (!line) continue;
    let record;
    try { record = JSON.parse(line); } catch { badLines++; continue; }
    const version = typeof record?.version === 'string' ? record.version : null;
    if (version && (maxVersion === null || compareVersions(version, maxVersion) > 0)) maxVersion = version;
    if (record?.origin || record?.attachment?.origin) {
      hasOrigin = true;
      if (version && (minOriginVersion === null || compareVersions(version, minOriginVersion) < 0)) minOriginVersion = version;
    }
    if (typeof record?.customTitle === 'string' && AUTOMATED_TITLE.test(record.customTitle)) automatedTitle = true;
    const time = Date.parse(record?.timestamp ?? '');
    if (Number.isNaN(time)) continue;
    const input = humanInputOf(record);
    const denials = input === null ? denialsOf(record) : [];
    // Periods may overlap (e.g. one from a merge and one from a local registration): a record counts in each.
    periods.forEach((period, index) => {
      if (time < period.fromMs || time >= period.untilMs) return;
      if (record?.type === 'user' && !record.isMeta && textOf(record.message?.content)) textPeriods.add(index);
      const flag = flags[index];
      if (input !== null) {
        // The source is read from every typed record, before the text dedup: two separate terminal inputs of the same
        // text are two inputs. Only typed records count for the terminal, so a queued prompt recorded twice (attachment,
        // then the typed record) is one. An input without an entrypoint is taken as not from an SDK (kept human).
        if (record.type === 'user') {
          if (record.entrypoint === IDE_ENTRYPOINT) flag.ide = true;
          if (record.entrypoint === 'cli') flag.cli++;
        }
        if (!SDK_ENTRYPOINT.test(record.entrypoint ?? '')) flag.nonSdk = true;
        if (seen[index].has(input)) return; // a queued prompt can be recorded twice
        seen[index].add(input);
        flag.human++;
        const secret = secretKinds(input);
        flag.a ||= secret.guard;
        flag.aExt ||= secret.extended;
        const typed = typedText(input);
        flag.b ||= NUDGE_SAME.test(typed);
        flag.bBroad ||= NUDGE_BROAD.test(typed);
        flag.cFlag ||= OVERREACH_FLAG.test(typed);
        return;
      }
      for (const source of denials) flag.cBlock.add(source);
    });
  }
  // Decided per period from that period's records only, so later input does not change an earlier period's count.
  // The title is a property of the session, read wherever it is recorded.
  const automated = flags.map((flag) => flag.human > 0 && (!flag.nonSdk || (automatedTitle && !flag.ide && flag.cli < 2)));
  // A session judged human in some period is not counted as automated in a period without its human input.
  const humanJudged = flags.some((flag, index) => flag.human > 0 && !automated[index]);
  return {flags, badLines, minOriginVersion, maxVersion, hasOrigin, textPeriods, humanJudged, automated};
}

/** Top-level session files of every project directory (subagent files under <session>/subagents are not sessions). */
export function sessionFiles(root) {
  const files = [];
  for (const entry of fs.readdirSync(root, {withFileTypes: true})) {
    const dir = path.join(root, entry.name);
    let stat;
    try { stat = fs.statSync(dir); } catch { continue; }
    if (!stat.isDirectory()) continue;
    for (const name of fs.readdirSync(dir)) if (name.endsWith('.jsonl')) files.push(path.join(dir, name));
  }
  return files.sort();
}

export function parsePeriod(text) {
  const match = /^([A-Za-z0-9_-]+)=(.+)\.\.(.+)$/.exec(text ?? '');
  if (!match) throw new RecountError(`--period は <label>=<from>..<until> の形で指定する: ${text}`);
  const [, label, from, until] = match;
  if (Number.isNaN(Date.parse(from)) || Number.isNaN(Date.parse(until)) || Date.parse(from) >= Date.parse(until)) throw new RecountError(`--period の日時が読めない、または from >= until: ${label}`);
  return {label, from, until};
}

export function parseArgs(argv, env = process.env) {
  const options = {root: path.join(env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude'), 'projects'), periods: [], now: new Date().toISOString()};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const value = argv[i + 1];
    if (arg === '--root' && value) { options.root = value; i++; }
    else if (arg === '--period' && value) { options.periods.push(parsePeriod(value)); i++; }
    else if (arg === '--now' && value && !Number.isNaN(Date.parse(value))) { options.now = new Date(value).toISOString(); i++; }
    else throw new RecountError(`未知の引数、または値がない: ${arg}`);
  }
  if (!options.periods.length) options.periods = defaultPeriods(options.now);
  return options;
}

/**
 * Counts per period. Throws when the input cannot be judged: no files, no origin field at all, or a period whose sessions
 * all come from a Claude Code older than the first version seen writing the origin field. Such older sessions in a mixed
 * period are reported as sessionsNotJudged, not counted as zero.
 */
export async function recount({root, periods, now}) {
  if (!fs.existsSync(root)) throw new RecountError('記録のdirectoryが無い（--rootで指定する）');
  const ranges = periods.map((period) => ({...period, fromMs: Date.parse(period.from), untilMs: Date.parse(period.until)}));
  const files = sessionFiles(root);
  if (!files.length) throw new RecountError('セッションの記録が0件である');
  const totals = ranges.map(() => ({humanSessions: 0, humanInputs: 0, a: 0, aExt: 0, b: 0, bBroad: 0, cFlag: 0, cBlock: 0, cAny: 0, cBlockNoAsc: 0, cAnyNoAsc: 0, textSessions: 0, automated: 0, automatedTitled: 0, automatedBlockNoAsc: 0, bySource: Object.fromEntries(DENIALS.map(([source]) => [source, 0]))}));
  let badLines = 0, originVersion = null;
  const scanned = [];
  for (const file of files) {
    const result = await scanSession(file, ranges);
    badLines += result.badLines;
    if (result.minOriginVersion && (originVersion === null || compareVersions(result.minOriginVersion, originVersion) < 0)) originVersion = result.minOriginVersion;
    scanned.push(result);
  }
  const anyText = scanned.some((result) => result.textPeriods.size > 0);
  const anyOrigin = scanned.some((result) => result.hasOrigin);
  if (anyText && !anyOrigin) throw new RecountError('人の入力を判定する origin の欄が記録に無い（Claude Codeの版が古い等）。判定できないため数えない');
  const notJudged = ranges.map(() => 0);
  for (const result of scanned) {
    // Older than the first version seen writing origin: its human inputs cannot be told from automated ones.
    const old = !result.hasOrigin && result.maxVersion !== null && originVersion !== null && compareVersions(result.maxVersion, originVersion) < 0;
    for (const index of result.textPeriods) { totals[index].textSessions++; if (old) notJudged[index]++; }
    result.flags.forEach((flag, index) => {
      const total = totals[index];
      // Only sessions with human input in the period are the population. Automated sessions (no human input, or an
      // automated title) are counted apart, with their denials, and never mixed into (a)–(c).
      // A session with human input only in another period is neither in this period's population nor automated.
      if (!flag.human || result.automated[index]) {
        if (!old && (result.automated[index] || !result.humanJudged) && (flag.human || result.textPeriods.has(index))) {
          total.automated++;
          if (flag.human) total.automatedTitled++;
          if ([...flag.cBlock].some((source) => source !== 'ascHook')) total.automatedBlockNoAsc++;
        }
        return;
      }
      total.humanSessions++; total.humanInputs += flag.human;
      if (flag.a) total.a++;
      if (flag.aExt) total.aExt++;
      if (flag.b) total.b++;
      if (flag.bBroad) total.bBroad++;
      if (flag.cFlag) total.cFlag++;
      if (flag.cBlock.size) total.cBlock++;
      if (flag.cFlag || flag.cBlock.size) total.cAny++;
      const blockNoAsc = [...flag.cBlock].some((source) => source !== 'ascHook');
      if (blockNoAsc) total.cBlockNoAsc++;
      if (flag.cFlag || blockNoAsc) total.cAnyNoAsc++;
      for (const source of flag.cBlock) total.bySource[source]++;
    });
  }
  ranges.forEach((period, index) => {
    if (totals[index].textSessions > 0 && notJudged[index] === totals[index].textSessions) throw new RecountError(`期間 ${period.label} のセッションは、すべて origin の欄を書かない版の記録である。判定できないため数えない`);
  });
  return {
    schema: SCHEMA,
    generatedAt: now,
    sessionFiles: files.length,
    unreadableLines: badLines,
    periods: ranges.map((period, index) => {
      const total = totals[index];
      return {
        label: period.label, from: period.from, until: period.until,
        humanSessions: total.humanSessions, humanInputs: total.humanInputs, sessionsNotJudged: notJudged[index],
        automated: {sessions: total.automated, withHumanOrigin: total.automatedTitled, stoppedByDenialExceptAscHook: total.automatedBlockNoAsc},
        a_secretPasted: {secretGuardDetector: total.a, withJapaneseLabels: total.aExt},
        b_nudge: {reportPhrase: total.b, broad: total.bBroad},
        c_overreach: {flaggedByPerson: total.cFlag, stoppedByDenial: total.cBlock, either: total.cAny, stoppedByDenialExceptAscHook: total.cBlockNoAsc, eitherExceptAscHook: total.cAnyNoAsc, stoppedBySource: total.bySource},
      };
    }),
  };
}

async function main() {
  try {
    const options = parseArgs(process.argv.slice(2));
    process.stdout.write(`${JSON.stringify(await recount(options), null, 2)}\n`);
  } catch (error) {
    // A file system error carries a path (a project name); print only its code.
    const message = error instanceof RecountError ? error.message : `記録の読取りに失敗した（${error?.code ?? 'unknown'}）`;
    process.stderr.write(`recount: ${message}\n`);
    process.exitCode = 1;
  }
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
