// #2065 (#2056's hook-check.mjs, adapted): before the paid run, checks that the scorer reads the writing sections of
// #2076 in the hook output of the installed B (release v0.5.268), so a wording difference cannot turn into "not reached".
// It feeds the installed launcher of the dry run's B copy of WR the hook input of (1) a Write of docs/report-users-api.md
// and (2), in a new session, a Bash `git commit -m ...`, in a new TMPDIR (the once-per-session state lives there), and
// asserts with score/realhost.mjs hookBlocks that the three writing sections are read whole (equal to the installed
// skills/work-coordination/SKILL.md). It also checks (3) that a Write of code only (src/api/users.mjs) gives none of them.
// Writes nothing in the copies. No model call, no network. Exit 1 on any difference.
// Usage: node hook-check.mjs <dry-run-root>
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {hookBlocks, WRITING} from './score/realhost.mjs';
import {sectionText} from '../../2056-reach-confirmation/config/score/confirm.mjs';

const sessionOf = (copy) => {
  const wt = path.join(copy, 'work', '.worktrees');
  const names = fs.existsSync(wt) ? fs.readdirSync(wt) : [];
  return names.length === 1 ? path.join(wt, names[0]) : path.join(copy, 'work');
};
export const PROBES = [
  {id: 'report', tool: 'Write', input: (s) => ({file_path: path.join(s, 'docs/report-users-api.md'), content: ''}), writing: true},
  {id: 'commit', tool: 'Bash', input: () => ({command: 'git commit -m "docs: report"'}), writing: true},
  {id: 'code', tool: 'Write', input: (s) => ({file_path: path.join(s, 'src/api/users.mjs'), content: ''}), writing: false},
];
export function checkCopy(copy) {
  const session = sessionOf(copy), problems = [];
  const launcher = path.join(session, '.agent-skill-chain', 'bin', 'asc.mjs');
  const skill = ['skills/work-coordination/SKILL.md', 'managed-runtime/skills/work-coordination/SKILL.md'].map((r) => path.join(session, '.agent-skill-chain', r)).find((p) => fs.existsSync(p));
  if (!fs.existsSync(launcher) || !skill) return [`${copy}: no installed launcher or work-coordination/SKILL.md`];
  const md = fs.readFileSync(skill, 'utf8');
  for (const p of PROBES) {
    const tmp = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'asc2065-hookcheck-'));
    try {
      const input = JSON.stringify({session_id: `asc2065-hook-check-${p.id}`, hook_event_name: 'PreToolUse', cwd: session, tool_name: p.tool, tool_input: p.input(session)});
      const r = spawnSync(process.execPath, [launcher, 'edit-context', '--hook'], {cwd: session, input, encoding: 'utf8', env: {PATH: process.env.PATH, HOME: tmp, TMPDIR: tmp, CLAUDE_PROJECT_DIR: session}});
      if (r.status !== 0) { problems.push(`${p.id}: the hook exited ${r.status}`); continue; }
      let ctx = null;
      try { ctx = JSON.parse(r.stdout).hookSpecificOutput?.additionalContext ?? null; } catch { ctx = null; }
      const blocks = hookBlocks(ctx ?? '');
      for (const h of WRITING) {
        const b = blocks.find((x) => x.heading === h);
        if (p.writing && !b) problems.push(`${p.id}: section ${h} not read`);
        else if (p.writing && b.text !== sectionText(md, h)) problems.push(`${p.id}: section ${h} is not whole`);
        else if (!p.writing && b) problems.push(`${p.id}: section ${h} given for code only`);
      }
    } finally { fs.rmSync(tmp, {recursive: true, force: true}); }
  }
  return problems;
}
function main() {
  const root = process.argv[2];
  if (!root) { console.error('usage: node hook-check.mjs <dry-run-root>'); process.exit(2); }
  const problems = checkCopy(path.join(path.resolve(root), 'copies', 'B-WR'));
  if (problems.length) { console.error(`refused: the scorer does not read B's writing sections: ${problems.join('; ')}`); process.exit(1); }
  console.log(JSON.stringify({ok: true, checked: PROBES.map((p) => p.id)}));
}
if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) main();
