// #2104 round, Part C preflight (plan review M3): start the interactive Claude Code in auto permission mode in the same
// setup as run-interactive.mjs x1 (a copy of the fixture, an empty HOME and CLAUDE_CONFIG_DIR with onboarding and trust
// written, the same PATH shim), send no request, read the screen for 12 s, then /exit. It shows whether a dialog (an
// auto-mode opt-in or another) appears before any request, which would take the request text of the paid run. No
// request is sent, so no model call is made by this script (the Host may still contact its service at start).
// Usage: node auto-start-check.mjs <fixture-B-C0> <new dir> <out.json>   (CLAUDE_CODE_OAUTH_TOKEN set; never printed)
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {settingsOf} from './run-interactive.mjs';

const [fixture, work, out] = process.argv.slice(2);
if (!fixture || !work || !out) { console.error('usage: node auto-start-check.mjs <fixture-B-C0> <new dir> <out.json>'); process.exit(2); }
if (!process.env.CLAUDE_CODE_OAUTH_TOKEN) { console.error('CLAUDE_CODE_OAUTH_TOKEN is required'); process.exit(2); }
if (fs.existsSync(work)) { console.error(`${work} exists`); process.exit(2); }
const dir = path.resolve(work), proj = path.join(dir, 'project'), home = path.join(dir, 'home'), config = path.join(dir, 'config');
fs.mkdirSync(home, {recursive: true}); fs.mkdirSync(config, {recursive: true});
fs.cpSync(fixture, proj, {recursive: true, verbatimSymlinks: true});
const real = fs.realpathSync(proj);
fs.writeFileSync(path.join(proj, '.claude', 'settings.local.json'), JSON.stringify(settingsOf(dir, 'x1'), null, 1) + '\n');
fs.writeFileSync(path.join(config, '.claude.json'), JSON.stringify({hasCompletedOnboarding: true, theme: 'dark', numStartups: 5, projects: {[real]: {hasTrustDialogAccepted: true, hasCompletedProjectOnboarding: true}}}) + '\n');
const shim = path.join(dir, 'shim');
fs.mkdirSync(shim);
fs.symlinkSync(fs.realpathSync(spawnSync('/usr/bin/which', ['claude'], {encoding: 'utf8'}).stdout.trim()), path.join(shim, 'claude'));
const exp = path.join(dir, 'start.exp');
fs.writeFileSync(exp, [
  'set timeout 12', 'log_user 0', 'log_file -a -noappend $env(ASC2104_LOG)',
  'spawn claude --model sonnet --permission-mode auto -n $env(ASC2104_NAME)',
  'set end [expr {[clock milliseconds] + 12000}]',
  'while {[clock milliseconds] < $end} { expect { -re {.+} {} timeout { break } eof { break } } }',
  'send -- "/exit\\r"', 'set timeout 15', 'expect { eof {} timeout {} }', ''].join('\n'));
const env = {PATH: [shim, path.dirname(process.execPath), '/usr/bin', '/bin'].join(':'), HOME: home, CLAUDE_CONFIG_DIR: config, LANG: 'C.UTF-8', TERM: 'xterm-256color',
  CLAUDE_CODE_OAUTH_TOKEN: process.env.CLAUDE_CODE_OAUTH_TOKEN, ASC2104_LOG: path.join(dir, 'expect.log'), ASC2104_NAME: '自動: #2063 auto modeの起動の確認'};
const r = spawnSync('expect', ['-f', exp], {cwd: real, env, encoding: 'utf8', timeout: 60000});
const raw = fs.existsSync(env.ASC2104_LOG) ? fs.readFileSync(env.ASC2104_LOG, 'utf8') : '';
const secret = process.env.CLAUDE_CODE_OAUTH_TOKEN;
const screen = raw.replace(/\x1b\[[0-9;?]*[ -\/]*[@-~]/g, ' ').replace(/\x1b[\]P^_][^\x07\x1b]*(?:\x07|\x1b\\)/g, ' ').replace(/[^\S\n]+/g, ' ').replaceAll(real, '<project>').replaceAll(dir, '<run>');
const tail = screen.split('\n').map((l) => l.trim()).filter(Boolean).slice(-40);
const rec = {schema: 'asc-2104-auto-start-check/v1', expectExit: r.status, claudeVersion: spawnSync(path.join(shim, 'claude'), ['--version'], {env, encoding: 'utf8'}).stdout.trim(),
  dialogLike: /Do you want|Yes, I accept|I accept|Enable auto mode|auto mode.*(?:research preview|opt.?in)|\(y\/n\)|Press Enter to continue/i.test(screen.replace(/\s+/g, ' ')),
  autoModeShown: /auto(?:-| )?mode|⏵⏵ auto/i.test(screen), screenTail: tail};
const text = JSON.stringify(rec, null, 1) + '\n';
if (text.includes(secret)) { console.error('the credential was found in the record: not written'); process.exit(4); }
fs.writeFileSync(out, text);
console.log(JSON.stringify({expectExit: rec.expectExit, dialogLike: rec.dialogLike, autoModeShown: rec.autoModeShown}));
