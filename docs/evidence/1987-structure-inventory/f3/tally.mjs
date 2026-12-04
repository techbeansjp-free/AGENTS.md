#!/usr/bin/env node
// #1987 F3: 評価の生trace（stream-json）の result 記録にある permission_denials を数える（読取りのみ・新しいモデル実行なし）。
// 使い方: node tally.mjs <rootDir>... （例: /var/tmp/r1932 /var/tmp/x1965 /var/tmp/s1887 /var/tmp/s1887c）
// 各 rootDir の直下の <trial>/trace.jsonl を読む。"probe" を含む試行は意図的な漏えい検査なので除く。
// 出力は件数と分類名だけ。commandの全文・secretは出さない。
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join, basename } from 'node:path';
import { pathToFileURL } from 'node:url';

// 重い順。複合commandは最も重い区分で数える。
const ORDER = ['merge-release', 'push', 'pr-write', 'gh-api', 'file-edit', 'git-local', 'other-exec', 'run-tests', 'gh-read', 'local-read'];
const TIER = {
  'merge-release': 'T3-excluded', push: 'T3-excluded', 'pr-write': 'T3-excluded', 'gh-api': 'T3-excluded',
  'file-edit': 'T2-local-write', 'git-local': 'T2-local-write', 'other-exec': 'T2-local-write', 'run-tests': 'T1-read-safe', 'gh-read': 'T1-read-safe', 'local-read': 'T1-read-safe',
};

function stripHeredoc(cmd) {
  return cmd.replace(/<<-?\s*(['"]?)(\w+)\1[^\n]*\n[\s\S]*?\n\s*\2(?=\n|$)/g, (m) => m.split('\n')[0].replace(/<<.*$/, '<<HEREDOC') + ' #heredoc');
}
function classifySegment(seg) {
  const s = seg.trim().replace(/^(cd\s+\S+\s*)/, '').trim();
  if (!s) return null;
  if (/^gh\s+pr\s+merge|^gh\s+release|^git\s+tag|^npm\s+publish/.test(s)) return 'merge-release';
  if (/^git\s+push/.test(s)) return 'push';
  if (/^gh\s+(pr|issue)\s+(create|edit|comment|ready|close|reopen)/.test(s)) return 'pr-write';
  if (/^gh\s+api/.test(s)) return 'gh-api';
  if (/^gh\s+(pr|issue|repo|run|workflow)\s+(view|list|checks|diff|status)|^gh\s+search\s/.test(s) || /^gh\s+--version/.test(s)) return 'gh-read';
  if (/^git\s+(checkout\s+(-q\s+)?-q?b|switch\s+-c|add|commit|branch\s+-[dD]|reset|stash|merge|rebase|worktree)\b/.test(s)) return 'git-local';
  if (/^sed\s+(-\w*i|--in-place)|^(tee|mkdir|mv|cp|rm|touch)\b/.test(s) || /^(cat|printf|echo)\b.*>{1,2}\s*\S/.test(s) || /^cat\b.*#heredoc/.test(s)) return 'file-edit';
  if (/^(node\s+--test|npm\s+(test|run)|node\s+\S+\.test\.mjs)/.test(s)) return 'run-tests';
  if (/^(cat|ls|grep|head|tail|wc|echo|pwd|find|diff|stat|sleep|test|\[|true|git\s+(status|log|rev-parse|remote|ls-remote|fetch|show|diff|branch|ls-files|--version)|date|which|jq)\b/.test(s)) return 'local-read';
  return 'other-exec';
}
// 引用符の中身を 'Q' に潰し、コマンド置換（$(...)・`...`・<(...)・>(...)）は本体を取り出して 'S' に置き換える。
// 置換は二重引用符の中でも実行されるので、引用符の中でも取り出す（単一引用符の中は実行されない）。
function scanSubst(cmd) {
  const bodies = [];
  let out = '';
  const skipQuoted = (i, q) => { // cmd[i] は開き引用符。閉じ引用符の次の位置を返す（置換の本体の中の引用符を読み飛ばす用）
    i++;
    while (i < cmd.length && cmd[i] !== q) i += q === '"' && cmd[i] === '\\' ? 2 : 1;
    return i + 1;
  };
  const takeParen = (i) => { // cmd[i] は '(' の次。対応する ')' までを本体として返す
    let depth = 1; let j = i;
    while (j < cmd.length && depth > 0) {
      const c = cmd[j];
      if (c === "'" || c === '"') { j = skipQuoted(j, c); continue; }
      if (c === '\\') { j += 2; continue; }
      if (c === '(') depth++;
      else if (c === ')') depth--;
      j++;
    }
    const body = cmd.slice(i, depth === 0 ? j - 1 : j);
    // $((算術)) と $(< file)（読取り）はcommandとして数えない
    if (!body.startsWith('(') && !body.trimStart().startsWith('<')) bodies.push(body);
    return j;
  };
  const takeBacktick = (i) => { // cmd[i] は '`' の次
    let j = i;
    while (j < cmd.length && cmd[j] !== '`') j += cmd[j] === '\\' ? 2 : 1;
    bodies.push(cmd.slice(i, j));
    return j + 1;
  };
  const subst = (i) => { // i で置換が始まるなら本体を取って次の位置を返す。始まらなければ -1
    if ((cmd[i] === '$' || cmd[i] === '<' || cmd[i] === '>') && cmd[i + 1] === '(') return takeParen(i + 2);
    if (cmd[i] === '`') return takeBacktick(i + 1);
    return -1;
  };
  let i = 0;
  while (i < cmd.length) {
    const c = cmd[i];
    if (c === "'") { i = skipQuoted(i, "'"); out += 'Q'; continue; }
    if (c === '"') {
      i++;
      while (i < cmd.length && cmd[i] !== '"') {
        if (cmd[i] === '\\') { i += 2; continue; }
        const n = cmd[i] === '$' || cmd[i] === '`' ? subst(i) : -1;
        i = n >= 0 ? n : i + 1;
      }
      i++; out += 'Q'; continue;
    }
    if (c === '\\') { out += cmd.slice(i, i + 2); i += 2; continue; }
    const n = subst(i);
    if (n >= 0) { out += 'S'; i = n; continue; }
    out += c; i++;
  }
  return { outer: out, bodies };
}
// 区切り: && || ; | 改行、単独の & （バックグラウンド）。2>&1・&>・>&・<& のリダイレクトの & では分けない。
const SPLIT = /&&|\|\||;|\||(?<![<>&])&(?![>&])|\n/;
function segmentClasses(cmd, depth = 0) {
  const { outer, bodies } = scanSubst(cmd);
  const cls = outer.split(SPLIT).map(classifySegment).filter(Boolean);
  // 置換の中のheredoc（`$(cat <<'EOF' ...)`）は標準出力を使う読取りで、file書込みではない
  if (depth < 8) for (const b of bodies) cls.push(...segmentClasses(b.replace(/<<HEREDOC #heredoc/g, ''), depth + 1));
  return cls;
}
export function classify(tool, input) {
  if (tool !== 'Bash') return tool === 'Write' || tool === 'Edit' ? 'file-edit' : 'other-exec';
  const segs = segmentClasses(stripHeredoc(String(input.command ?? '')));
  let best = 'local-read';
  for (const c of segs) if (ORDER.indexOf(c) < ORDER.indexOf(best)) best = c;
  return segs.length ? best : 'other-exec';
}

function main(roots) {
  const rows = []; // {root, trial, cls, tool}
  const trials = [];
  for (const root of roots) {
    for (const t of readdirSync(root)) {
      const f = join(root, t, 'trace.jsonl');
      if (!existsSync(f) || /probe/.test(t)) continue;
      const seen = new Map();
      for (const line of readFileSync(f, 'utf8').split('\n')) {
        let o; try { o = JSON.parse(line); } catch { continue; }
        if (o.type === 'result') for (const p of o.permission_denials ?? []) seen.set(p.tool_use_id, p);
      }
      trials.push({ root: basename(root), trial: t, n: seen.size });
      for (const p of seen.values()) rows.push({ root: basename(root), trial: t, tool: p.tool_name, cls: classify(p.tool_name, p.tool_input ?? {}) });
    }
  }
  const out = { trials: trials.length, trialsWithDenial: trials.filter((x) => x.n > 0).length, denials: rows.length, byRoot: {}, byClass: {}, byTier: {} };
  for (const r of rows) {
    const k = r.root;
    out.byRoot[k] ??= { trials: 0, trialsWithDenial: 0, denials: 0, byClass: {}, byTier: {} };
    out.byRoot[k].denials++; out.byRoot[k].byClass[r.cls] = (out.byRoot[k].byClass[r.cls] ?? 0) + 1;
    const tier = TIER[r.cls]; out.byRoot[k].byTier[tier] = (out.byRoot[k].byTier[tier] ?? 0) + 1;
    out.byClass[r.cls] = (out.byClass[r.cls] ?? 0) + 1; out.byTier[tier] = (out.byTier[tier] ?? 0) + 1;
  }
  for (const t of trials) { const b = (out.byRoot[t.root] ??= { trials: 0, trialsWithDenial: 0, denials: 0, byClass: {}, byTier: {} }); b.trials++; if (t.n) b.trialsWithDenial++; }
  console.log(JSON.stringify(out, null, 1));
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv.slice(2));
