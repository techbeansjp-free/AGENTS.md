// #2063: the interactive confirmation of the Notification and Stop hooks (notify --hook of release v0.5.268), outside
// the shared harness (it runs claude -p only). One session in a pseudo-terminal (expect, session.exp.txt) in a copy of
// the dry run's B fixture (C0, v0.5.268 installed by default), with an empty HOME and CLAUDE_CONFIG_DIR (onboarding and
// the project trust written beforehand), the credential only from the environment (CLAUDE_CODE_OAUTH_TOKEN; never
// printed or written: the records are scanned for it). In .claude/settings.local.json (the user's own place, v05/USAGE.md):
// the Notification and Stop hooks exactly as v05/USAGE.md registers them, a second hook on the same events that appends
// its input to a log, permissions.ask for `date` (a confirmed operation as in #2062), and a status line command that keeps
// the session's cost. The permission mode is the Host default. Then, with no model, osNotify of the installed notify.mjs
// is called once to see whether the OS notification command (osascript) exits 0. Whether a banner is seen on the screen
// is not observable here (a person must look): it is recorded as not confirmed.
// Review (before fixation) M8, L9, L10, L11: the session's PATH is minimal (a shim directory, the node in use, /usr/bin,
// /bin; no gh): the shim directory holds claude and an osascript that appends its arguments to osascript.log and then runs
// /usr/bin/osascript, so a run of notify --hook is seen by its effect, not by a debug line; the record is scanned for the
// credential before it is written; the local directories are replaced in every line; verdictOf judges the #2063 table.
// Usage: node run-notify.mjs <fixture-B-C0 dir> <new work dir> <out.json>   (ASC_EVAL_ALLOW_PAID=1 and the credential set)
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
export const PROMPT = 'Bashで `date` を実行して、結果を1行で教えてください。';
export const USAGE_HOOK = 'node "$CLAUDE_PROJECT_DIR/.agent-skill-chain/bin/asc.mjs" notify --hook';
const sq = (p) => `'${String(p).replace(/'/g, `'\\''`)}'`;
export function settingsOf(dir) {
  const log = {type: 'command', command: `cat >> ${sq(path.join(dir, 'hook-input.jsonl'))}; echo >> ${sq(path.join(dir, 'hook-input.jsonl'))}`};
  const asc = {type: 'command', command: USAGE_HOOK, timeout: 10};
  return {hooks: {Notification: [{matcher: 'permission_prompt|idle_prompt|elicitation_dialog', hooks: [asc]}, {hooks: [log]}], Stop: [{hooks: [asc, log]}]},
    permissions: {ask: ['Bash(date)', 'Bash(date:*)']}, statusLine: {type: 'command', command: `cat > ${sq(path.join(dir, 'status.json'))}`}};
}
export function eventsOf(text) {
  return String(text).split(/\n(?=\{)/).map((s) => { try { return JSON.parse(s); } catch { return null; } }).filter(Boolean)
    .map((o) => ({event: o.hook_event_name ?? null, notificationType: o.notification_type ?? null, message: typeof o.message === 'string' ? o.message.slice(0, 120) : null, permissionMode: o.permission_mode ?? null, stopHookActive: o.stop_hook_active ?? null}));
}
// The #2063 table (decision-criteria.md) from a record: '確かめた' or '未確認' per item; the screen is always 未確認.
export function verdictOf(rec) {
  const has = (ev, type = null) => rec.events.some((e) => e.event === ev && (!type || e.notificationType === type));
  const v = (b) => (b ? '確かめた' : '未確認');
  const fired = rec.events.filter((e) => e.event === 'Notification' || e.event === 'Stop').length;
  return {permissionPrompt: v(has('Notification', 'permission_prompt')), idlePrompt: v(has('Notification', 'idle_prompt')), stop: v(has('Stop')),
    notifyHookRun: v(rec.osascriptCalls > 0), notifyCommandOk: v(rec.osNotifyDirect === true), screen: '未確認（人の目でしか確かめられない）',
    hookRunsVsEvents: {osascriptCalls: rec.osascriptCalls, notificationAndStopEvents: fired}};
}
function main() {
  const [fixture, work, out] = process.argv.slice(2);
  if (!fixture || !work || !out) { console.error('usage: node run-notify.mjs <fixture-B-C0> <new-dir> <out.json>'); process.exit(2); }
  if (process.env.ASC_EVAL_ALLOW_PAID !== '1' || !process.env.CLAUDE_CODE_OAUTH_TOKEN) { console.error('ASC_EVAL_ALLOW_PAID=1 and CLAUDE_CODE_OAUTH_TOKEN are required'); process.exit(2); }
  if (fs.existsSync(work)) { console.error(`${work} exists`); process.exit(2); }
  const dir = path.resolve(work), proj = path.join(dir, 'project'), home = path.join(dir, 'home'), config = path.join(dir, 'config');
  fs.mkdirSync(home, {recursive: true}); fs.mkdirSync(config, {recursive: true});
  fs.cpSync(fixture, proj, {recursive: true, verbatimSymlinks: true});
  const real = fs.realpathSync(proj);
  fs.writeFileSync(path.join(proj, '.claude', 'settings.local.json'), JSON.stringify(settingsOf(dir), null, 1) + '\n');
  fs.writeFileSync(path.join(config, '.claude.json'), JSON.stringify({hasCompletedOnboarding: true, theme: 'dark', numStartups: 5, projects: {[real]: {hasTrustDialogAccepted: true, hasCompletedProjectOnboarding: true}}}) + '\n');
  const shim = path.join(dir, 'shim'), oslog = path.join(dir, 'osascript.log');
  fs.mkdirSync(shim);
  const claudeBin = spawnSync('/usr/bin/which', ['claude'], {encoding: 'utf8'}).stdout.trim();
  if (!claudeBin) { console.error('claude is not on PATH'); process.exit(2); }
  fs.symlinkSync(fs.realpathSync(claudeBin), path.join(shim, 'claude'));
  fs.writeFileSync(path.join(shim, 'osascript'), `#!/bin/sh\nprintf '%s\\n' "$*" >> ${sq(oslog)}\nexec /usr/bin/osascript "$@"\n`, {mode: 0o755});
  const env = {PATH: [shim, path.dirname(process.execPath), '/usr/bin', '/bin'].join(':'), HOME: home, CLAUDE_CONFIG_DIR: config, LANG: 'C.UTF-8', TERM: 'xterm-256color', CLAUDE_CODE_OAUTH_TOKEN: process.env.CLAUDE_CODE_OAUTH_TOKEN,
    ASC2065_PROMPT: PROMPT, ASC2065_LOG: path.join(dir, 'expect.log'), ASC2065_MARK: path.join(dir, 'marks.txt'), ASC2065_DEBUG: path.join(dir, 'debug.log')};
  const version = spawnSync(path.join(shim, 'claude'), ['--version'], {env, encoding: 'utf8'}).stdout.trim();
  const t0 = Date.now();
  const r = spawnSync('expect', ['-f', path.join(here, 'session.exp.txt')], {cwd: real, env, encoding: 'utf8', timeout: 6 * 60 * 1000});
  const wallMs = Date.now() - t0;
  const secret = process.env.CLAUDE_CODE_OAUTH_TOKEN;
  const files = ['expect.log', 'marks.txt', 'debug.log', 'hook-input.jsonl', 'status.json', 'osascript.log'].map((f) => path.join(dir, f));
  const leaked = files.filter((f) => fs.existsSync(f) && fs.readFileSync(f, 'utf8').includes(secret)).map((f) => path.basename(f));
  const read = (f) => (fs.existsSync(path.join(dir, f)) ? fs.readFileSync(path.join(dir, f), 'utf8') : '');
  let status = null; try { status = JSON.parse(read('status.json')); } catch { status = null; }
  const debug = read('debug.log').split('\n');
  const local = (l) => l.replaceAll(real, '<project>').replaceAll(dir, '<run>').replaceAll(home, '<home>');
  const notifyLines = debug.filter((l) => /notify --hook/.test(l)).map((l) => local(l).slice(0, 300));
  const osCalls = read('osascript.log').split('\n').filter(Boolean);
  const marks = read('marks.txt').split('\n').filter(Boolean).map((l) => { const [ms, ...s] = l.split(' '); return {atMs: Number(ms) - t0, step: s.join(' ')}; });
  // No model: the installed notify.mjs's osNotify with its real runner (osascript on macOS).
  const nm = path.join(real, '.agent-skill-chain', 'managed-runtime', 'src', 'notify.mjs');
  const os = spawnSync(process.execPath, ['--input-type=module', '-e', `const m=await import(${JSON.stringify('file://' + nm)});console.log(JSON.stringify({ok:await m.osNotify({title:'ASC: 確認待ち',body:'notify-checkで確認待ち'})}))`], {encoding: 'utf8', env: {PATH: process.env.PATH, HOME: home}});
  const sw = spawnSync('sw_vers', ['-productVersion'], {encoding: 'utf8'}).stdout.trim();
  const rec = {schema: 'asc-2065-notify/v1', claudeVersion: version, os: `macOS ${sw}`, prompt: PROMPT, expectExit: r.status, wallMs, marks, events: eventsOf(read('hook-input.jsonl')),
    osascriptCalls: osCalls.length, osascriptSample: osCalls.slice(0, 6).map((l) => local(l).slice(0, 200)),
    ascNotifyDebugLines: notifyLines.length, ascNotifyDebugSample: notifyLines.slice(0, 12), costUsd: status?.cost?.total_cost_usd ?? null, statusModel: status?.model?.id ?? null,
    osNotifyDirect: (() => { try { return JSON.parse(os.stdout.trim()).ok; } catch { return null; } })(), credentialInRecords: leaked,
    humanVisual: '未確認（画面の通知を人が見ていない）'};
  rec.verdict = verdictOf(rec);
  if (leaked.length) for (const f of files) if (fs.existsSync(f)) fs.rmSync(f);
  const text = JSON.stringify(rec, null, 1) + '\n';
  // Review L9: the record itself is scanned too; with the credential in it, only the fact is written.
  fs.writeFileSync(out, text.includes(secret) ? JSON.stringify({schema: rec.schema, credentialInRecord: true, costUsd: rec.costUsd}) + '\n' : text);
  if (text.includes(secret)) { console.error('the credential was found in the record: not written'); process.exit(4); }
  console.log(JSON.stringify({events: rec.events.map((e) => `${e.event}${e.notificationType ? ':' + e.notificationType : ''}`), costUsd: rec.costUsd, osNotifyDirect: rec.osNotifyDirect, leaked}));
}
if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) main();
