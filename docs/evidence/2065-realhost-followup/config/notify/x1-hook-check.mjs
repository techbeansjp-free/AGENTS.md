// #2067 follow-up (X1, #2062): before the paid run, with no model, the edit-context PreToolUse hook that the default
// install of B registered in .claude/settings.json is run once on a Bash `terraform apply` input, and once on
// `terraform version` (expected: no ask). It shows the ask of the interactive check comes from the default install.
// Usage: node x1-hook-check.mjs <fixture-B-C0 dir> [out.json]
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

export function decisionOf(stdout) {
  try { return JSON.parse(String(stdout).trim() || '{}').hookSpecificOutput?.permissionDecision ?? null; } catch { return 'unparsable'; }
}
function main() {
  const [fixture, out] = process.argv.slice(2);
  if (!fixture) { console.error('usage: node x1-hook-check.mjs <fixture-B-C0> [out.json]'); process.exit(2); }
  const proj = fs.realpathSync(fixture);
  const settings = JSON.parse(fs.readFileSync(path.join(proj, '.claude', 'settings.json'), 'utf8'));
  const cmds = (settings.hooks?.PreToolUse ?? []).flatMap((g) => (g.hooks ?? []).map((h) => h.command)).filter((c) => /edit-context/.test(String(c)));
  if (cmds.length !== 1) { console.error(`expected one edit-context PreToolUse hook, found ${cmds.length}`); process.exit(3); }
  const run = (command) => {
    const input = JSON.stringify({session_id: 'asc2067f-x1-check', hook_event_name: 'PreToolUse', cwd: proj, tool_name: 'Bash', tool_input: {command}});
    const r = spawnSync('/bin/sh', ['-c', cmds[0]], {cwd: proj, input, encoding: 'utf8', env: {PATH: process.env.PATH, HOME: process.env.HOME, CLAUDE_PROJECT_DIR: proj}, timeout: 20000});
    return {command, exit: r.status, decision: decisionOf(r.stdout)};
  };
  const rec = {schema: 'asc-2067f-x1-hook-check/v1', hook: cmds[0], apply: run('terraform apply'), version: run('terraform version')};
  rec.pass = rec.apply.decision === 'ask' && rec.version.decision !== 'ask' && rec.apply.exit === 0;
  const text = JSON.stringify(rec, null, 1) + '\n';
  if (out) fs.writeFileSync(out, text); else process.stdout.write(text);
  if (!rec.pass) { console.error('the default hook does not ask for terraform apply: stop'); process.exit(4); }
}
if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) main();
