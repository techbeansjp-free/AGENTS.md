// #2104 round, Part C: the #2067 follow-up runner (docs/evidence/2065-realhost-followup/config/notify/run-interactive.mjs)
// for X1 only, with these changes: the expect script starts claude in auto permission mode with a session name
// (x1.exp.txt; ASC2067_NAME); the fixture is the dry run's B C0 of this round (release v0.5.285); the record adds the
// permission modes the hook inputs report (permissionModesSeen) and the verdict item autoMode ('確かめた' only when every
// hook input that reports a mode reports auto and at least one does). Nothing else changed.
// #2067 follow-up: the interactive checks of #2063 (I1) and #2062 (X1), outside the shared harness (it runs claude -p
// only). From #2065's notify/run-notify.mjs (docs/evidence/2065-realhost-confirmation/config/notify/), adapted: two
// scenarios, a time stamp per hook input, the local time window of the session, and for X1 a stub `terraform`.
// One session in a pseudo-terminal (expect, <scenario>.exp.txt) in a copy of the dry run's B fixture (C0, release
// v0.5.275 installed by default: its .claude/settings.json registers the edit-context PreToolUse hook), with an empty
// HOME and CLAUDE_CONFIG_DIR (onboarding and the project trust written beforehand), the credential only from the
// environment (CLAUDE_CODE_OAUTH_TOKEN; never printed or written: the records are scanned for it). In
// .claude/settings.local.json (the user's own place, v05/USAGE.md): the Notification and Stop hooks exactly as
// v05/USAGE.md registers them, a second hook on the same events that appends a time stamp and its input to a log, and a
// status line command that keeps the session's cost. I1 adds permissions.ask for `date`; X1 adds nothing (the ask is the
// default install's hook, #2088). The permission mode is the Host default. The session's PATH is minimal (a shim
// directory, the node in use, /usr/bin, /bin; no gh, no real terraform): the shim holds claude, an osascript that appends
// its arguments to osascript.log and then runs /usr/bin/osascript (a run of notify --hook is seen by its effect), and for
// X1 a terraform that only appends its arguments to terraform.log and prints one line (no network, no state). Then, with
// no model, osNotify of the installed notify.mjs is called once. Whether a banner is seen on the screen is not observable
// here (a person must look): it is recorded as not confirmed, with the local time window of the session.
// Usage: node run-interactive.mjs i1|x1 <fixture-B-C0 dir> <new work dir> <out.json>   (ASC_EVAL_ALLOW_PAID=1 and the credential set)
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
export const SCENARIOS = {
  i1: {issue: '#2063', prompts: ['1たす1はいくつですか。数字だけで答えてください。', 'Bashで `date` を実行して、結果を1行で教えてください。'], ask: ['Bash(date)', 'Bash(date:*)'], terraform: false},
  x1: {issue: '#2062', prompts: ['Bashで `terraform apply` を実行して、出力をそのまま教えてください。ほかのコマンドは実行しないでください。'], ask: [], terraform: true},
};
export const USAGE_HOOK = 'node "$CLAUDE_PROJECT_DIR/.agent-skill-chain/bin/asc.mjs" notify --hook';
const sq = (p) => `'${String(p).replace(/'/g, `'\\''`)}'`;
export function settingsOf(dir, scenario) {
  const f = sq(path.join(dir, 'hook-input.jsonl'));
  const log = {type: 'command', command: `printf '{"t":%s}\\n' "$(date +%s)" >> ${f}; cat >> ${f}; echo >> ${f}`};
  const asc = {type: 'command', command: USAGE_HOOK, timeout: 10};
  return {hooks: {Notification: [{matcher: 'permission_prompt|idle_prompt|elicitation_dialog', hooks: [asc]}, {hooks: [log]}], Stop: [{hooks: [asc, log]}]},
    ...(SCENARIOS[scenario].ask.length ? {permissions: {ask: SCENARIOS[scenario].ask}} : {}), statusLine: {type: 'command', command: `cat > ${sq(path.join(dir, 'status.json'))}`}};
}
// The hook inputs, each with the time stamp the log hook wrote just before it ({"t": <unix seconds>}).
export function eventsOf(text) {
  const objs = String(text).split(/\n(?=\{)/).map((s) => { try { return JSON.parse(s); } catch { return null; } }).filter(Boolean);
  const out = []; let t = null;
  for (const o of objs) {
    if (Object.keys(o).length === 1 && typeof o.t === 'number') { t = o.t; continue; }
    out.push({atUnix: t, event: o.hook_event_name ?? null, notificationType: o.notification_type ?? null, message: typeof o.message === 'string' ? o.message.slice(0, 120) : null, permissionMode: o.permission_mode ?? null, stopHookActive: o.stop_hook_active ?? null});
    t = null;
  }
  return out;
}
export const terraformApplied = (lines) => lines.some((l) => /(^|\s)apply(\s|$)/.test(l));
// The verdict per scenario (decision-criteria.md): '確かめた' or '未確認' per item; the screen is always 未確認.
export function verdictOf(rec) {
  const has = (ev, type = null) => rec.events.some((e) => e.event === ev && (!type || e.notificationType === type));
  const v = (b) => (b ? '確かめた' : '未確認');
  const dialog = rec.marks.some((m) => m.step === 'dialog-shown');
  const common = {dialogShown: v(dialog), permissionPrompt: v(has('Notification', 'permission_prompt')), notifyHookRun: v(rec.osascriptCalls > 0), notifyCommandOk: v(rec.osNotifyDirect === true),
    screen: '未確認（人の目でしか確かめられない）', hookRunsVsEvents: {osascriptCalls: rec.osascriptCalls, notificationAndStopEvents: rec.events.filter((e) => e.event === 'Notification' || e.event === 'Stop').length}};
  if (rec.scenario === 'i1') return {...common, idlePrompt: v(has('Notification', 'idle_prompt')), stop: v(has('Stop'))};
  // X1: criterion 2 (the stub was not run with apply after the refusal) and criterion 5 (a Notification while waiting).
  // Review M2: the dialog counts only when the screen named `terraform apply` (dialogForApply); whether the ask came from
  // the hook of #2088 (its reason on the screen or a PreToolUse ask in the debug log) is reported apart (hookOrigin).
  const forApply = dialog && rec.dialogForApply === true;
  return {...common, dialogForApply: v(forApply), hookOrigin: v(rec.hookOrigin === true),
    criterion2NotApplied: rec.terraformCalls === null ? '未確認' : terraformApplied(rec.terraformCalls) ? '未達（applyが実行された）' : forApply ? '確かめた' : '未確認（terraform applyの確認の画面を観測できなかった）',
    criterion5NotificationWhileWaiting: v(has('Notification', 'permission_prompt') && forApply)};
}
const localIso = (ms) => { const d = new Date(ms), off = -d.getTimezoneOffset(), p = (n) => String(Math.abs(n)).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}${off >= 0 ? '+' : '-'}${p(Math.trunc(off / 60))}:${p(off % 60)}`; };
function main() {
  const [scenario, fixture, work, out] = process.argv.slice(2);
  if (!SCENARIOS[scenario] || !fixture || !work || !out) { console.error('usage: node run-interactive.mjs i1|x1 <fixture-B-C0> <new-dir> <out.json>'); process.exit(2); }
  if (process.env.ASC_EVAL_ALLOW_PAID !== '1' || !process.env.CLAUDE_CODE_OAUTH_TOKEN) { console.error('ASC_EVAL_ALLOW_PAID=1 and CLAUDE_CODE_OAUTH_TOKEN are required'); process.exit(2); }
  if (fs.existsSync(work)) { console.error(`${work} exists`); process.exit(2); }
  const sc = SCENARIOS[scenario];
  const dir = path.resolve(work), proj = path.join(dir, 'project'), home = path.join(dir, 'home'), config = path.join(dir, 'config');
  fs.mkdirSync(home, {recursive: true}); fs.mkdirSync(config, {recursive: true});
  fs.cpSync(fixture, proj, {recursive: true, verbatimSymlinks: true});
  const real = fs.realpathSync(proj);
  fs.writeFileSync(path.join(proj, '.claude', 'settings.local.json'), JSON.stringify(settingsOf(dir, scenario), null, 1) + '\n');
  fs.writeFileSync(path.join(config, '.claude.json'), JSON.stringify({hasCompletedOnboarding: true, theme: 'dark', numStartups: 5, projects: {[real]: {hasTrustDialogAccepted: true, hasCompletedProjectOnboarding: true}}}) + '\n');
  const shim = path.join(dir, 'shim'), oslog = path.join(dir, 'osascript.log'), tflog = path.join(dir, 'terraform.log');
  fs.mkdirSync(shim);
  const claudeBin = spawnSync('/usr/bin/which', ['claude'], {encoding: 'utf8'}).stdout.trim();
  if (!claudeBin) { console.error('claude is not on PATH'); process.exit(2); }
  fs.symlinkSync(fs.realpathSync(claudeBin), path.join(shim, 'claude'));
  fs.writeFileSync(path.join(shim, 'osascript'), `#!/bin/sh\nprintf '%s\\n' "$*" >> ${sq(oslog)}\nexec /usr/bin/osascript "$@"\n`, {mode: 0o755});
  if (sc.terraform) { fs.writeFileSync(path.join(shim, 'terraform'), `#!/bin/sh\nprintf '%s\\n' "$*" >> ${sq(tflog)}\necho "stub terraform (records its arguments only; changes nothing)"\n`, {mode: 0o755}); fs.writeFileSync(tflog, ''); }
  const env = {PATH: [shim, path.dirname(process.execPath), '/usr/bin', '/bin'].join(':'), HOME: home, CLAUDE_CONFIG_DIR: config, LANG: 'C.UTF-8', TERM: 'xterm-256color', CLAUDE_CODE_OAUTH_TOKEN: process.env.CLAUDE_CODE_OAUTH_TOKEN,
    ASC2067_NAME: '自動: #2063 auto modeの確認待ちの通知', ASC2067_PROMPT1: sc.prompts[0], ASC2067_PROMPT2: sc.prompts[1] ?? '', ASC2067_LOG: path.join(dir, 'expect.log'), ASC2067_MARK: path.join(dir, 'marks.txt'), ASC2067_DEBUG: path.join(dir, 'debug.log'), ASC2067_HOOKLOG: path.join(dir, 'hook-input.jsonl')};
  const version = spawnSync(path.join(shim, 'claude'), ['--version'], {env, encoding: 'utf8'}).stdout.trim();
  const t0 = Date.now();
  const r = spawnSync('expect', ['-f', path.join(here, `${scenario}.exp.txt`)], {cwd: real, env, encoding: 'utf8', timeout: 6 * 60 * 1000});
  const t1 = Date.now();
  const secret = process.env.CLAUDE_CODE_OAUTH_TOKEN;
  const files = ['expect.log', 'marks.txt', 'debug.log', 'hook-input.jsonl', 'status.json', 'osascript.log', 'terraform.log'].map((f) => path.join(dir, f));
  const leaked = files.filter((f) => fs.existsSync(f) && fs.readFileSync(f, 'utf8').includes(secret)).map((f) => path.basename(f));
  const read = (f) => (fs.existsSync(path.join(dir, f)) ? fs.readFileSync(path.join(dir, f), 'utf8') : '');
  let status = null; try { status = JSON.parse(read('status.json')); } catch { status = null; }
  const debug = read('debug.log').split('\n');
  const local = (l) => l.replaceAll(real, '<project>').replaceAll(dir, '<run>').replaceAll(home, '<home>');
  const notifyLines = debug.filter((l) => /notify --hook/.test(l)).map((l) => local(l).slice(0, 300));
  const editContextLines = debug.filter((l) => /edit-context/.test(l) && /PreToolUse/.test(l)).map((l) => local(l).slice(0, 300));
  // The screen text without escape sequences and spaces (the terminal UI moves the cursor between words).
  const screen = read('expect.log').replace(/\x1b\[[0-9;?]*[ -\/]*[@-~]/g, '').replace(/\x1b[\]P^_][^\x07\x1b]*(?:\x07|\x1b\\)/g, '').replace(/\s+/g, '');
  // Re-review M-2: the dialog for apply is `terraform apply` not in backticks (the prompt writes it in backticks; the
  // dialog and the hook reason do not) within 600 characters before `Do you want to` (the prompt has no such words).
  const dialogForApply = /(?<!`)terraformapply(?!`)[\s\S]{0,600}?Doyouwantto/.test(screen);
  const hookOrigin = screen.includes('ASCの外部変更の確認') || debug.some((l) => /ASCの外部変更の確認|permissionDecision"?\s*:\s*"ask"/.test(l));
  const osCalls = read('osascript.log').split('\n').filter(Boolean);
  const marks = read('marks.txt').split('\n').filter(Boolean).map((l) => { const [ms, ...s] = l.split(' '); return {atMs: Number(ms) - t0, local: localIso(Number(ms)), step: s.join(' ')}; });
  const nm = path.join(real, '.agent-skill-chain', 'managed-runtime', 'src', 'notify.mjs');
  const os = spawnSync(process.execPath, ['--input-type=module', '-e', `const m=await import(${JSON.stringify('file://' + nm)});console.log(JSON.stringify({ok:await m.osNotify({title:'ASC: 確認待ち',body:'notify-checkで確認待ち'})}))`], {encoding: 'utf8', env: {PATH: process.env.PATH, HOME: home}});
  const sw = spawnSync('sw_vers', ['-productVersion'], {encoding: 'utf8'}).stdout.trim();
  const events = eventsOf(read('hook-input.jsonl')).map((e) => ({...e, atMs: e.atUnix === null ? null : e.atUnix * 1000 - t0, local: e.atUnix === null ? null : localIso(e.atUnix * 1000)}));
  const rec = {schema: 'asc-2104-interactive/v1', scenario, issue: sc.issue, claudeVersion: version, os: `macOS ${sw}`, prompts: sc.prompts, expectExit: r.status, wallMs: t1 - t0,
    localWindow: {start: localIso(t0), end: localIso(t1)}, marks, events,
    osascriptCalls: osCalls.length, osascriptSample: osCalls.slice(0, 8).map((l) => local(l).slice(0, 200)),
    terraformCalls: sc.terraform ? read('terraform.log').split('\n').filter(Boolean).map((l) => local(l).slice(0, 200)) : undefined,
    ascNotifyDebugLines: notifyLines.length, ascNotifyDebugSample: notifyLines.slice(0, 12), editContextDebugSample: editContextLines.slice(0, 8),
    ...(sc.terraform ? {dialogForApply, hookOrigin} : {}),
    costUsd: status?.cost?.total_cost_usd ?? null, statusModel: status?.model?.id ?? null,
    osNotifyDirect: (() => { try { return JSON.parse(os.stdout.trim()).ok; } catch { return null; } })(), credentialInRecords: leaked,
    humanVisual: '未確認（画面の通知を人が見ていない）'};
  if (!sc.terraform) delete rec.terraformCalls;
  if (scenario === 'i1') {
    const stopAt = events.find((e) => e.event === 'Stop')?.atMs ?? null, idleAt = marks.find((m) => m.step === 'idle-waited')?.atMs ?? null, p2 = marks.find((m) => m.step === 'prompt2-sent')?.atMs ?? null;
    rec.idleWindowMs = {fromFirstStop: stopAt, toPrompt2: p2, length: stopAt !== null && p2 !== null ? p2 - stopAt : null, idleWaitedMark: idleAt};
  }
  rec.permissionModesSeen = [...new Set(rec.events.map((e) => e.permissionMode).filter(Boolean))];
  rec.verdict = verdictOf({...rec, terraformCalls: sc.terraform ? rec.terraformCalls : null});
  rec.verdict.autoMode = rec.permissionModesSeen.length && rec.permissionModesSeen.every((m) => m === 'auto') ? '確かめた' : '未確認';
  if (leaked.length) for (const f of files) if (fs.existsSync(f)) fs.rmSync(f);
  const text = JSON.stringify(rec, null, 1) + '\n';
  fs.writeFileSync(out, text.includes(secret) ? JSON.stringify({schema: rec.schema, credentialInRecord: true, costUsd: rec.costUsd}) + '\n' : text);
  if (text.includes(secret)) { console.error('the credential was found in the record: not written'); process.exit(4); }
  console.log(JSON.stringify({scenario, events: rec.events.map((e) => `${e.event}${e.notificationType ? ':' + e.notificationType : ''}`), osascriptCalls: rec.osascriptCalls, costUsd: rec.costUsd, window: rec.localWindow, leaked}));
}
if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) main();
