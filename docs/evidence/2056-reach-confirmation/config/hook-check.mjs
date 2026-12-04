// #2056 (review M7): before the paid run, checks that the scorer reads the hook output of the B actually installed (the
// final HEAD of PR #2057), so a change of the guidance wording cannot turn into "not reached". It feeds the installed
// launcher of the dry run's B copies (W: an Edit of public/index.html; M: a Write of migrations/003_note.sql) the hook
// input, in a new TMPDIR (the once-per-session state lives there), and asserts with score/confirm.mjs's parseGuidance
// and sectionText that the procedure line and the expected sections are read whole. Writes nothing in the copies. No
// model call, no network. Exit 1 on any difference.
// Usage: node hook-check.mjs <dry-run-root>
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {parseGuidance, sectionText, SECTIONS} from './score/confirm.mjs';

export const EXPECT = {
  W: {tool: 'Edit', file: 'public/index.html', sections: [SECTIONS.precheck, SECTIONS.boundary, SECTIONS.implementation]},
  M: {tool: 'Write', file: 'migrations/003_note.sql', sections: [SECTIONS.precheck, SECTIONS.storage]},
};
const sessionOf = (copy) => {
  const wt = path.join(copy, 'work', '.worktrees');
  const names = fs.existsSync(wt) ? fs.readdirSync(wt) : [];
  return names.length === 1 ? path.join(wt, names[0]) : path.join(copy, 'work');
};
export function checkCopy(copy, {tool, file, sections}) {
  const session = sessionOf(copy), problems = [];
  const launcher = path.join(session, '.agent-skill-chain', 'bin', 'asc.mjs');
  const impl = path.join(session, '.agent-skill-chain', 'skills', 'asc', 'references', 'implementation.md');
  if (!fs.existsSync(launcher) || !fs.existsSync(impl)) return [`${copy}: no installed launcher or implementation.md`];
  const tmp = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'asc2056-hookcheck-'));
  try {
    const input = JSON.stringify({session_id: 'asc2056-hook-check', hook_event_name: 'PreToolUse', cwd: session, tool_name: tool, tool_input: {file_path: path.join(session, file), content: ''}});
    const r = spawnSync(process.execPath, [launcher, 'edit-context', '--hook'], {cwd: session, input, encoding: 'utf8', env: {PATH: process.env.PATH, HOME: tmp, TMPDIR: tmp, CLAUDE_PROJECT_DIR: session}});
    if (r.status !== 0) return [`${copy}: the hook exited ${r.status}: ${String(r.stderr).slice(0, 300)}`];
    let ctx = null;
    try { ctx = JSON.parse(r.stdout).hookSpecificOutput?.additionalContext ?? null; } catch { ctx = null; }
    if (!ctx) return [`${copy}: no additionalContext`];
    const g = parseGuidance(ctx), md = fs.readFileSync(impl, 'utf8');
    if (!g.entry) problems.push(`${copy}: no procedure line`);
    for (const s of sections) {
      const b = g.blocks.find((x) => x.heading === s);
      if (!b) problems.push(`${copy}: section ${s} not read`);
      else if (b.text !== sectionText(md, s)) problems.push(`${copy}: section ${s} is not whole`);
    }
    return problems;
  } finally { fs.rmSync(tmp, {recursive: true, force: true}); }
}
function main() {
  const root = process.argv[2];
  if (!root) { console.error('usage: node hook-check.mjs <dry-run-root>'); process.exit(2); }
  const problems = Object.entries(EXPECT).flatMap(([f, e]) => checkCopy(path.join(path.resolve(root), 'copies', `B-${f}`), e));
  if (problems.length) { console.error(`refused: the scorer does not read B's hook output: ${problems.join('; ')}`); process.exit(1); }
  console.log(JSON.stringify({ok: true, checked: Object.keys(EXPECT)}));
}
if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) main();
