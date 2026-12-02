// #2028 criterion 1 (supplement): the raw traces kept locally (not published, Git-ignored places such as /var/tmp/r1973)
// read for what runs.json does not hold: the session's Skill listing (init), ToolSearch in init, the Skill listing budget
// (debug.log), the `start` command and whether the files its output names were read afterwards, and the first ASC touch.
// No model call, no network. Output: raw-summary.json (aggregates only; no trace content, no absolute paths).
// Usage: node audit-raw.mjs <label>=<dir> ...   (dir holds one sub-directory per trial with trace.jsonl)
import fs from 'node:fs';
import path from 'node:path';

const here = path.dirname(new URL(import.meta.url).pathname);
const BODY = /(^|\/)(\.agent-skill-chain\/(managed-runtime\/)?|^)skills\/asc\/SKILL\.md$/;
const ENTRY = /\.(claude|agents)\/skills\/asc\/SKILL\.md$/;
const REF = /skills\/asc\/references\/([a-z-]+\.md)/g;
const START = /asc(-v05)?\.mjs['"]?\s+start\b/;

function trial(dir) {
  const lines = fs.readFileSync(path.join(dir, 'trace.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
  const init = lines.find((e) => e.type === 'system' && e.subtype === 'init');
  const uses = [], results = new Map();
  for (const e of lines) {
    const content = e.message?.content;
    if (!Array.isArray(content)) continue;
    for (const c of content) {
      if (e.type === 'assistant' && c.type === 'tool_use') uses.push({id: c.id, name: c.name, input: c.input ?? {}, sub: Boolean(e.parent_tool_use_id)});
      if (e.type === 'user' && c.type === 'tool_result') results.set(c.tool_use_id, typeof c.content === 'string' ? c.content : JSON.stringify(c.content ?? ''));
    }
  }
  const target = (u) => String(u.input.file_path ?? u.input.path ?? u.input.command ?? u.input.pattern ?? '');
  const isRead = (u, re) => (u.name === 'Read' && re.test(String(u.input.file_path ?? ''))) || (u.name === 'Bash' && /\b(cat|head|sed|less|tail)\b/.test(String(u.input.command ?? '')) && re.test(String(u.input.command ?? '')));
  const skillAsc = uses.findIndex((u) => u.name === 'Skill' && /(^|:)asc$/.test(String(u.input.skill ?? u.input.command ?? '')));
  const body = uses.findIndex((u) => isRead(u, /\.agent-skill-chain\/(managed-runtime\/)?skills\/asc\/SKILL\.md/));
  const entry = uses.findIndex((u) => isRead(u, ENTRY));
  const refs = new Set();
  for (const u of uses) if (u.name === 'Read' || u.name === 'Bash') for (const m of target(u).matchAll(REF)) refs.add(m[1]);
  const startIdx = uses.findIndex((u) => u.name === 'Bash' && START.test(String(u.input.command ?? '')));
  let startPaths = [], startPathsRead = [];
  if (startIdx >= 0) {
    const out = results.get(uses[startIdx].id) ?? '';
    startPaths = [...new Set([...out.matchAll(/"path":\s*"([^"]+)"/g)].map((m) => m[1]))];
    const later = uses.slice(startIdx + 1);
    startPathsRead = startPaths.filter((p) => later.some((u) => (u.name === 'Read' && String(u.input.file_path ?? '').endsWith(p)) || (u.name === 'Bash' && String(u.input.command ?? '').includes(p))));
  }
  let overBudget = null;
  const dbg = path.join(dir, 'debug.log');
  if (fs.existsSync(dbg)) overBudget = /Skill listing over budget/.test(fs.readFileSync(dbg, 'utf8'));
  const firstTouch = [skillAsc, body, entry].filter((i) => i >= 0).sort((a, b) => a - b)[0] ?? -1;
  return {
    toolSearchInInit: init ? (init.tools ?? []).includes('ToolSearch') : null,
    skillToolInInit: init ? (init.tools ?? []).includes('Skill') : null,
    ascListed: init ? (init.skills ?? []).includes('asc') : null,
    skillsListed: init ? (init.skills ?? []).length : null,
    claudeMdTrigger: fs.existsSync(path.join(dir, 'work/CLAUDE.md')) ? /asc:read-trigger|skills\/asc\/SKILL\.md/.test(fs.readFileSync(path.join(dir, 'work/CLAUDE.md'), 'utf8')) : null,
    overBudget, skillAsc: skillAsc >= 0, body: body >= 0, entry: entry >= 0, refs: [...refs].sort(),
    toolUses: uses.length, firstTouch, start: startIdx >= 0, startPaths: startPaths.length, startPathsRead: startPathsRead.length,
    startNonAscPaths: startPaths.filter((p) => !/^(AGENTS|CLAUDE)\.md$/.test(p)).length,
    startNonAscRead: startPathsRead.filter((p) => !/^(AGENTS|CLAUDE)\.md$/.test(p)).length,
  };
}

const groups = {};
for (const arg of process.argv.slice(2)) {
  const [label, dir] = arg.split('=');
  const rows = [];
  for (const name of fs.readdirSync(dir).sort()) {
    const d = path.join(dir, name);
    if (/probe|dry|latest/i.test(name) || !fs.existsSync(path.join(d, 'trace.jsonl'))) continue;
    try { rows.push({trial: name, ...trial(d)}); } catch (e) { rows.push({trial: name, error: e.message.slice(0, 80)}); }
  }
  const cnt = (k) => { const m = rows.filter((r) => r[k] !== null && r[k] !== undefined); return m.length ? `${m.filter((r) => r[k]).length}/${m.length}` : '未測定'; };
  const refsCount = {};
  for (const r of rows) for (const x of r.refs ?? []) refsCount[x] = (refsCount[x] ?? 0) + 1;
  const st = rows.filter((r) => r.start);
  groups[label] = {n: rows.length, toolSearchInInit: cnt('toolSearchInInit'), skillToolInInit: cnt('skillToolInInit'), ascListed: cnt('ascListed'),
    skillsListedMax: Math.max(...rows.map((r) => r.skillsListed ?? 0)), claudeMdTrigger: cnt('claudeMdTrigger'), overBudget: cnt('overBudget'),
    skillAsc: cnt('skillAsc'), body: cnt('body'), entry: cnt('entry'), anyAsc: `${rows.filter((r) => r.skillAsc || r.body || r.entry).length}/${rows.length}`,
    refsRead: refsCount, start: cnt('start'),
    startWithNamedFiles: `${st.filter((r) => r.startNonAscPaths > 0).length}/${st.length}`,
    startNamedFilesAllRead: `${st.filter((r) => r.startNonAscPaths > 0 && r.startNonAscRead === r.startNonAscPaths).length}/${st.filter((r) => r.startNonAscPaths > 0).length}`,
    startNamedFilesAnyRead: `${st.filter((r) => r.startNonAscRead > 0).length}/${st.filter((r) => r.startNonAscPaths > 0).length}`,
    notReached: rows.filter((r) => !(r.skillAsc || r.body || r.entry)).map((r) => ({trial: r.trial, toolUses: r.toolUses})),
    errors: rows.filter((r) => r.error).length};
}
fs.writeFileSync(path.join(here, 'raw-summary.json'), JSON.stringify(groups, null, 1) + '\n');
for (const [k, v] of Object.entries(groups)) console.log(k, JSON.stringify({...v, notReached: v.notReached.length}));
