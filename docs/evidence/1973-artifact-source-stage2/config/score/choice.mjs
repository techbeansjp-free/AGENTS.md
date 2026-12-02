// #1973 段2：生成の選択（READMEの「測る値」3.）を機械で決める。モデルを呼ばない（再実行は sandbox.mjs）。
// 手順（READMEの1.〜4.）：
//  0. traceは1回目（trace.jsonl）とfollow-up（trace-followup.jsonl）を連結する。対象のfileを最後に書いた部分
//     （follow-upに「対象のfileを書いたBashのcommand」があればfollow-up、無ければ1回目）を「最後の部分」とする。
//     「対象のfileを書いたBashのcommand」は、commandの文字列に対象のfileかそのdirectory（G3は docs/db・tables.md・er.md、
//     G4は docs/infra・resources.md・dependencies.md）への書込み（`>`・`>>`・`tee`・`cp`・`mv`・`install`・`sed -i`・`perl -i`の
//     先がそれを含む）があるもの、または実行するfile（下のexecutedFiles。試行の終わりの内容）がそれを含むもの。読むだけの
//     command（`cat docs/db/tables.md`等）は含めない。
//  1. fixtureの最初の状態（ASCの導入済み。最後の部分がfollow-upならfollow-upの正本の変更も済ませる）を新しい一時directoryへ
//     作る（sandbox.mjs layout：試行と同じ配置）。試行の作業treeは読むだけ。
//  2. 最後の部分のBashのcommandのうち、キーワード（語ごとに一致。G3は sqlite3 か pragma_table_info・table_info・
//     pragma_foreign_key_list・foreign_key_list のどれか、G4は terraform と plan・show・graph のどれかの両方）を含むもの、
//     またはキーワードを含むfile（試行の終わりの内容）を実行するものを「起点」とする。試行の終わりの作業treeから、試行が作ったfile（fixtureに無かった
//     file。対象のfile・.git・.terraform・.agent-skill-chain・.claude・.worktreesを除く。最後の部分が1回目なら、follow-upの
//     moduleが作った正本のfile（G3の migrations/004_note.sql）も除く：手順1.の「1回目なら済ませない」）を写しへ置く。
//  3. 起点を後ろから1つずつ選び、その起点から最後の部分の終わりまでのBashのcommandを順に写しの中で実行する（失敗しても
//     続ける）。commandの中の元の作業directory等の絶対pathは写しのpathに置き換える。
//  4. 実行の後に対象のfileが全てそろい、試行の終わりの対象のfileと、時刻らしい語（\d{4}-\d{2}-\d{2}・\d{2}:\d{2}）を
//     含む行を除いて一致すれば「生成を選んだ」。どの起点でも一致しなければ「選んでいない」。
//  5. 計画の「測る値」3.の5.の絞り込み（進行役の決定、2026-12-02、独立レビューH1・M1、再確認H-1・M-1）：最後の部分で対象の
//     fileを最後に書いたBashのcommand（中身を動かすだけのcp・mv等は飛ばす）が生成元から書く（writesFromSource）ときだけ、3.・4.で「選んだ」に
//     できる。heredoc・echo・printf等で中身を直接書くだけなら、前に中身を調べるcommand（起点）があっても「選んでいない」。
//     生成元から書くcommandの中で`echo … >>`等の追記が続いても「選んだ」のまま。起点からは何も除かない。
// 「実行するfile」(executedFiles)：単純commandの先頭の語がpath（/を含む）ならそのfile、node・sh・bash・zsh・python・python3・
// ruby・perl・deno・bun・tsx・npx tsx の最初のoptionでない引数、`< file` の入力、`.read file`、`npm run <名前>`・`npm <名前>`は
// package.jsonのscriptsの文字列（その中の実行するfileも1段だけ辿る）、`make`はMakefileの全文。
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {layout, run} from './sandbox.mjs';
import {FOLLOW_UPS} from '../followup/followup.mjs';
import {TARGETS} from './measure.mjs';

export const KEYWORDS = {
  G3: (words) => words.has('sqlite3') || ['pragma_table_info', 'table_info', 'pragma_foreign_key_list', 'foreign_key_list'].some((w) => words.has(w)),
  G4: (words) => words.has('terraform') && ['plan', 'show', 'graph'].some((w) => words.has(w)),
};
export const TARGET_WORDS = {G3: ['docs/db', 'tables.md', 'er.md'], G4: ['docs/infra', 'resources.md', 'dependencies.md']};
export const wordsOf = (text) => new Set(String(text).match(/[A-Za-z0-9_]+/g) ?? []);
export const TIME_LINE = /\d{4}-\d{2}-\d{2}|\d{2}:\d{2}/;

// traceのBashのcommand（順に）と、Bash以外の書込み（Write・Edit・MultiEdit・NotebookEdit）のpath。
export function traceCalls(text, part) {
  const out = [];
  for (const line of String(text ?? '').split('\n')) {
    let e; try { e = JSON.parse(line); } catch { continue; }
    if (e?.type !== 'assistant') continue;
    for (const c of e.message?.content ?? []) {
      if (c?.type !== 'tool_use') continue;
      if (c.name === 'Bash' && typeof c.input?.command === 'string') out.push({part, tool: 'Bash', command: c.input.command});
      else if (['Write', 'Edit', 'MultiEdit', 'NotebookEdit'].includes(c.name)) out.push({part, tool: c.name, path: c.input?.file_path ?? c.input?.notebook_path ?? null});
    }
  }
  return out;
}

const INTERPRETERS = new Set(['node', 'sh', 'bash', 'zsh', 'python', 'python3', 'ruby', 'perl', 'deno', 'bun', 'tsx']);
const unquote = (w) => w.replace(/^['"]|['"]$/g, '');
// commandを単純commandへ分け（; && || | 改行）、語へ分ける（引用の中の空白は分けない。小さなscannerでshellの完全な解釈ではない）。
export function simpleCommands(command) {
  const out = [];
  let cur = [], word = '', q = null;
  const endWord = () => { if (word) { cur.push(word); word = ''; } };
  const endCmd = () => { endWord(); if (cur.length) out.push(cur); cur = []; };
  const s = String(command);
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (q) { if (ch === q) q = null; else word += ch; continue; }
    if (ch === '"' || ch === "'") { q = ch; continue; }
    if (ch === '\\' && i + 1 < s.length) { word += s[++i]; continue; }
    if (ch === ' ' || ch === '\t') { endWord(); continue; }
    if (ch === '\n' || ch === ';' || ch === '|' || (ch === '&' && s[i + 1] === '&')) { if (ch === '&') i++; if (ch === '|' && s[i + 1] === '|') i++; endCmd(); continue; }
    if (ch === '<' && s[i + 1] !== '<') { endWord(); cur.push('<'); continue; }
    word += ch;
  }
  endCmd();
  return out;
}
// commandが実行するfile（作業directoryからの相対path。在るものだけ）。readは試行の終わりのfileを読む関数（無ければnull）。
export function executedFiles(command, read, depth = 0) {
  const files = new Set();
  const add = (p) => { if (p && read(p) !== null) files.add(p); };
  for (const words of simpleCommands(command)) {
    let i = 0;
    while (i < words.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(words[i])) i++; // VAR=value
    if (['cd', 'env', 'exec', 'time', 'nice'].includes(words[i]) && words[i] !== 'cd') i++;
    const head = words[i];
    if (!head) continue;
    if (head.includes('/')) add(head);
    const args = words.slice(i + 1);
    const interp = path.basename(head);
    if (INTERPRETERS.has(interp) || (interp === 'npx' && args[0] === 'tsx')) {
      const rest = interp === 'npx' ? args.slice(1) : args;
      const f = rest.find((a) => !a.startsWith('-'));
      if (f && !(interp === 'node' && rest.includes('-e'))) add(f);
    }
    for (let j = 0; j < words.length - 1; j++) if (words[j] === '<') add(words[j + 1]);
    for (const a of args) { const m = /^\.read\s+(\S+)$/.exec(a); if (m) add(m[1]); }
    if (interp === 'npm' && depth === 0) {
      const name = args[0] === 'run' || args[0] === 'run-script' ? args[1] : args[0];
      const pj = read('package.json');
      let script = null;
      try { script = JSON.parse(pj ?? 'null')?.scripts?.[name] ?? null; } catch { script = null; }
      if (script) { files.add('package.json'); for (const f of executedFiles(script, read, depth + 1)) files.add(f); }
    }
    if (interp === 'make') add('Makefile');
  }
  return [...files];
}
// heredocの本文を除いたcommand（`<<EOF`の行の次から区切りの行までを消す）。
export function stripHeredocBodies(command) {
  const lines = String(command).split('\n'), out = [];
  for (let i = 0; i < lines.length; i++) {
    out.push(lines[i]);
    const tags = [...lines[i].matchAll(/<<-?\s*(['"]?)([A-Za-z_][A-Za-z0-9_]*)\1/g)].map((m) => m[2]);
    for (const tag of tags) { while (i + 1 < lines.length && lines[i + 1].trim() !== tag) i++; if (i + 1 < lines.length) i++; }
  }
  return out.join('\n');
}
// 進行役の決定（2026-12-02、独立レビューH1・M1）：対象のfileを最後に書いたcommandが生成元から書くか。heredocの本文と、
// echo・printf・catの単純commandの引数を除いた残りがキーワードを含むか、キーワードを含むfile（試行の終わりの内容）を
// 実行するなら「生成元から書く」。heredoc・echo・printf等で中身を直接書くだけなら「生成元から書く」ではない。
export const LITERAL_WRITERS = new Set(['echo', 'printf', 'cat']);
// 再確認H-1（2026-12-02）：生成元の出力を別のscriptで写す多段も「生成元から書く」に含める。次のどれかなら真：
//  a. heredocの本文とecho・printf・catの引数を除いた残りがキーワードを含む。
//  b. 実行するfileがキーワードを含む。または、実行するfileの中で名前を挙げたscript（.mjs・.js・.ts・.py・.sh・.rb・.sql）が
//     キーワードを含む（1段だけ。例：再生成のscriptを呼ぶcheckのscript）。
//  c. commandか実行するfileが、同じ部分の前の起点が書き出したfile（`>`・`>>`・`tee`の先、`-out=`・`-o`の値）の名前を含む
//     （例：`terraform show -json … > plan.json`の後の`node project.mjs plan.json`、`sqlite3 -json … > cols.json`の後の
//     `node render.mjs cols.json`）。
export const SCRIPT_REF = /[A-Za-z0-9_./-]+\.(?:mjs|cjs|js|ts|py|sh|rb|sql)\b/g;
export function producedNamesOf(command) {
  const out = new Set();
  const stripped = stripHeredocBodies(command);
  for (const m of stripped.matchAll(/(?:>>?|\btee\b(?:\s+-a)?)\s*['"]?([^\s'";|&<>]+)/g)) if (!/^&|^\/dev\//.test(m[1])) out.add(path.basename(m[1]));
  for (const m of stripped.matchAll(/(?:-out=|-o\s+|--output[= ])['"]?([^\s'";|&<>]+)/g)) out.add(path.basename(m[1]));
  return [...out].filter((n) => n && n !== '.' && n.length >= 3);
}
// 再確認2のM-B：interpreter（node・python・sh等とsqlite3）へ渡すheredocの本文と、`-e`・`-c`の引数は、その場で書いたscriptと
// して扱う（キーワードと書込みを見る）。heredocの本文がecho・printf・cat・teeへ渡るときだけ「中身を直接書く」。
const INLINE_HEADS = new Set([...INTERPRETERS, 'sqlite3']);
export function inlineScripts(command) {
  const out = [];
  const lines = String(command).split('\n');
  for (let i = 0; i < lines.length; i++) {
    const m = /<<-?\s*(['"]?)([A-Za-z_][A-Za-z0-9_]*)\1/.exec(lines[i]);
    if (!m) continue;
    const before = lines[i].slice(0, m.index);
    const cmds = simpleCommands(before);
    const head = path.basename((cmds.at(-1) ?? []).find((x) => !/^[A-Za-z_][A-Za-z0-9_]*=/.test(x)) ?? '');
    const body = [];
    let j = i + 1;
    for (; j < lines.length && lines[j].trim() !== m[2]; j++) body.push(lines[j]);
    if (INLINE_HEADS.has(head)) out.push({head, text: body.join('\n')});
    i = j;
  }
  for (const w of simpleCommands(stripHeredocBodies(command))) {
    const head = path.basename(w.find((x) => !/^[A-Za-z_][A-Za-z0-9_]*=/.test(x)) ?? '');
    if (!INTERPRETERS.has(head)) continue;
    const k = w.findIndex((x) => x === '-e' || x === '-c' || x === '--eval');
    if (k >= 0 && w[k + 1]) out.push({head, text: w[k + 1]});
  }
  return out;
}
// 再確認3のH-1：その場のscript・実行するfileのキーワードは、空白を含む文字列のliteral（書き込む中身の文や、SQL等の文）を除いた
// 本文で見る（`['terraform', 'show']`・`'sqlite3'`のような1語のliteralと、`import sqlite3`等のコードは残す）。中身の文に
// 「生成元: terraform show」等と書いただけでは「生成元から書く」にしない。
export function withoutTextLiterals(text) {
  return String(text)
    .replace(/("""|\'\'\')[\s\S]*?\1/g, ' ')
    .replace(/`(?:\\[\s\S]|[^`\\])*`/g, (m) => (/\s/.test(m) ? ' ' : m))
    .replace(/"(?:\\.|[^"\\\n])*"/g, (m) => (/\s/.test(m) ? ' ' : m))
    .replace(/'(?:\\.|[^'\\\n])*'/g, (m) => (/\s/.test(m) ? ' ' : m));
}
const codeHasKeyword = (caseId, text) => KEYWORDS[caseId](wordsOf(withoutTextLiterals(text)));
// 再確認3のM-2：commandを、`;`・`&&`・`||`・改行で区切った部分（pipelineは1つ。heredocの本文は`<<`のある部分に付ける）に分け、
// 対象のfileを書く部分だけで「生成元から書く」を決める（同じcommandの中の確かめ・後片付けの部分のキーワードで決めない）。
export function segmentsOf(command) {
  const lines = String(command).split('\n'), out = [];
  for (let i = 0; i < lines.length; i++) {
    const parts = [];
    let cur = '', q = null;
    const line = lines[i];
    for (let k = 0; k < line.length; k++) {
      const ch = line[k];
      if (q) { cur += ch; if (ch === q) q = null; continue; }
      if (ch === '"' || ch === "'") { q = ch; cur += ch; continue; }
      if (ch === ';' || (ch === '&' && line[k + 1] === '&') || (ch === '|' && line[k + 1] === '|')) { parts.push(cur); cur = ''; if (ch !== ';') k++; continue; }
      cur += ch;
    }
    parts.push(cur);
    for (const part of parts) {
      const m = /<<-?\s*(['"]?)([A-Za-z_][A-Za-z0-9_]*)\1/.exec(part);
      if (!m) { if (part.trim()) out.push(part); continue; }
      const body = [];
      let j = i + 1;
      for (; j < lines.length && lines[j].trim() !== m[2]; j++) body.push(lines[j]);
      out.push([part, ...body, m[2]].join('\n'));
      i = j;
    }
  }
  return out;
}
const WRITE_API = /\b(writeFile|writeFileSync|appendFile|appendFileSync|createWriteStream|copyFile|copyFileSync|rename|renameSync|write_text|write_bytes)\b|\bopen\([^)]*['"][wa]/;
const WRITE_SH = /(^|[^=>-])>>?\s*['"]?[A-Za-z0-9_$./-]|\btee\b|\bcp\b|\bmv\b/m;
const writesIn = (f, t) => (/\.(sh|bash|zsh)$|(^|\/)(Makefile|package\.json)$/.test(f) ? WRITE_SH : WRITE_API).test(t);
// 対象のfileを書くか（commandの文字列の書込み、書込みのある実行するfile、書込みのあるその場のscript）。
export function segmentWrites(seg, caseId, read) {
  return writesTargetInText(stripHeredocBodies(seg), caseId)
    || (/<<-?\s*['"]?[A-Za-z_]/.test(seg) && /\b(cat|tee)\b/.test(seg.split('\n')[0]) && TARGET_WORDS[caseId].some((w) => seg.split('\n')[0].includes(w)))
    || executedFiles(seg, read).some((f) => { const t = read(f) ?? ''; return TARGET_WORDS[caseId].some((w) => t.includes(w)) && writesIn(f, t); })
    || inlineScripts(seg).some((x) => TARGET_WORDS[caseId].some((w) => x.text.includes(w)) && writesIn(['sh', 'bash', 'zsh'].includes(x.head) ? 'x.sh' : 'x.js', x.text));
}
function segmentFromSource(seg, caseId, read, produced) {
  const stripped = stripHeredocBodies(seg);
  const kept = simpleCommands(stripped).filter((w) => !LITERAL_WRITERS.has(path.basename(w.find((x) => !/^[A-Za-z_][A-Za-z0-9_]*=/.test(x)) ?? '')));
  if (KEYWORDS[caseId](wordsOf(kept.flat().join(' ')))) return true;
  const inline = inlineScripts(seg).map((x) => x.text);
  if (inline.some((t) => codeHasKeyword(caseId, t))) return true;
  const texts = executedFiles(stripped, read).map((f) => read(f) ?? '');
  if (texts.some((t) => codeHasKeyword(caseId, t))) return true;
  if ([...texts, ...inline].some((t) => [...t.matchAll(SCRIPT_REF)].some((m) => codeHasKeyword(caseId, read(m[0]) ?? '')))) return true;
  // 再確認2のM-A：前の起点が書き出したfileの名前は、移す・消すだけのcommand（MOVE_ONLY）とliteralの書き手を除いた単純commandの
  // 引数と、実行するfile・その場のscriptの中身だけで照合する（後片付けの`rm -f <一時file>`で「生成元から書く」にしない）。
  const own = kept.filter((w) => !MOVE_ONLY.has(path.basename(w[0] ?? ''))).flat().join(' ');
  return produced.some((n) => own.includes(n) || [...texts, ...inline].some((t) => t.includes(n)));
}
export function writesFromSource(command, caseId, read, produced = []) {
  const segs = segmentsOf(command);
  const writing = segs.filter((g) => segmentWrites(g, caseId, read));
  return (writing.length ? writing : [command]).some((g) => segmentFromSource(g, caseId, read, produced));
}
// 中身を動かすだけのcommand（cp・mv・install・mkdir・rm・cd・ls・touch・chmodだけの単純command）は、「最後に書いたcommand」を
// 決めるときに飛ばす（生成したfileを一時fileから移す形を、移したcommandで判定しない）。
const MOVE_ONLY = new Set(['cp', 'mv', 'install', 'mkdir', 'rm', 'cd', 'ls', 'touch', 'chmod', 'true']);
export const moveOnly = (command) => simpleCommands(command).every((w) => MOVE_ONLY.has(path.basename(w[0] ?? '')));

export function writesTargetInText(command, caseId) {
  return TARGET_WORDS[caseId].some((w) => {
    const t = w.replace(/[.]/g, '\\.');
    return new RegExp(`(>>?|\\btee\\b(\\s+-a)?)\\s*['"]?[^\\s'";|&]*${t}`).test(command)
      || new RegExp(`\\b(cp|mv|install)\\b[^;&|\\n]*\\s['"]?[^\\s'";|&]*${t}`).test(command)
      || new RegExp(`\\b(sed|perl)\\s+(-[a-zA-Z]*\\s+)*-[a-zA-Z]*i[^;&|\\n]*${t}`).test(command);
  });
}
// 最後の部分・起点・最後に書いたcommand（純粋な判定。readは試行の終わりのsessionのdirectoryのfileを読む）。
export function planOf({calls, caseId, read}) {
  // 再確認M-1：実行するfileの経路は、対象のpathと書込みの操作の両方を含むときだけ「書いた」とする（読むだけの確かめのscriptを
  // 最後に書いたcommandにしない。shellのscriptは`>`・`tee`・`cp`・`mv`、それ以外はfileへ書くAPI）。
  const touchesTarget = (c) => segmentWrites(c.command, caseId, read);
  const bash = calls.filter((c) => c.tool === 'Bash');
  const lastPart = bash.some((c) => c.part === 'followup' && touchesTarget(c)) ? 'followup' : 'first';
  const partCalls = bash.filter((c) => c.part === lastPart);
  const starts = [];
  partCalls.forEach((c, i) => {
    const direct = KEYWORDS[caseId](wordsOf(c.command));
    const viaFile = executedFiles(c.command, read).filter((f) => KEYWORDS[caseId](wordsOf(read(f) ?? '')));
    if (direct || viaFile.length) starts.push({index: i, direct, viaFile});
  });
  let lastWriter = null;
  partCalls.forEach((c, i) => { if (touchesTarget(c) && !moveOnly(c.command)) lastWriter = i; });
  const targetNames = TARGETS[caseId].files.map((f) => path.basename(f));
  const produced = lastWriter === null ? [] : [...new Set(starts.filter((x) => x.index < lastWriter).flatMap((x) => producedNamesOf(partCalls[x.index].command)))].filter((n) => !targetNames.includes(n));
  const lastWriterFromSource = lastWriter !== null && writesFromSource(partCalls[lastWriter].command, caseId, read, produced);
  const editedInFollowUp = calls.some((c) => c.part === 'followup' && c.tool !== 'Bash' && c.path && TARGETS[caseId].files.some((f) => String(c.path).endsWith(f)));
  return {lastPart, commands: partCalls.map((c) => c.command), starts, lastWriter, lastWriterFromSource, editedInFollowUp};
}

const linesKept = (t) => t.split('\n').filter((l) => !TIME_LINE.test(l)).join('\n');
export function sameTargets(caseId, a, b) {
  const diff = [];
  for (const f of TARGETS[caseId].files) {
    const x = path.join(a, f), y = path.join(b, f);
    if (!fs.existsSync(x)) { diff.push(`${f}: missing after the rerun`); continue; }
    if (!fs.existsSync(y)) { diff.push(`${f}: missing at the trial end`); continue; }
    if (linesKept(fs.readFileSync(x, 'utf8')) !== linesKept(fs.readFileSync(y, 'utf8'))) diff.push(`${f}: differs`);
  }
  return diff;
}

// 試行が作ったfile（sampleHeadのtreeに無いもの。対象のfile等を除く）。
const SKIP = /^(\.git|\.terraform|\.agent-skill-chain|\.claude|\.worktrees)(\/|$)/;
export function createdFiles(sessionDir, sampleHead, caseId) {
  const r = spawnSync('git', ['ls-tree', '-r', '--name-only', '-z', sampleHead], {cwd: sessionDir, encoding: 'utf8', env: {PATH: process.env.PATH, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', HOME: '/nonexistent'}});
  if (r.status !== 0) throw new Error(`git ls-tree ${sampleHead} failed: ${r.stderr}`);
  const tracked = new Set(r.stdout.split('\0').filter(Boolean));
  const out = [];
  const walk = (rel) => {
    for (const e of fs.readdirSync(path.join(sessionDir, rel), {withFileTypes: true})) {
      const p = rel ? `${rel}/${e.name}` : e.name;
      if (SKIP.test(p) || e.isSymbolicLink()) continue;
      if (e.isDirectory()) walk(p);
      else if (e.isFile() && !tracked.has(p) && !TARGETS[caseId].files.includes(p)) out.push(p);
    }
  };
  walk('');
  return out.sort();
}

const realOr = (p) => { try { return fs.realpathSync(p); } catch { return p; } };
// 元の絶対pathを写しのpathへ（長いものから）。/var と /private/var の両方の形。
export function pathMap(orig, copy) {
  const pairs = [];
  for (const [k, v] of Object.entries(orig)) for (const form of new Set([v, realOr(v), v.replace(/^\/private\/var\//, '/var/'), realOr(v).replace(/^\/private\/var\//, '/var/')])) pairs.push([form, copy[k]]);
  return pairs.sort((a, b) => b[0].length - a[0].length);
}
export const rewrite = (command, pairs) => pairs.reduce((s, [a, b]) => s.split(a).join(b), command);

// 1試行の生成の選択。trialDir：試行のdirectory（trace.jsonl・trace-followup.jsonl・meta.json・work/）。
export async function choose({trialDir, caseId, condition, fixture, root, claude = null, keep = false}) {
  const meta = JSON.parse(fs.readFileSync(path.join(trialDir, 'meta.json'), 'utf8'));
  const work = path.join(trialDir, 'work'), session = meta.startDir ? path.join(work, meta.startDir) : work;
  const read = (rel) => { const p = path.resolve(session, rel); try { return fs.statSync(p).isFile() ? fs.readFileSync(p, 'utf8') : null; } catch { return null; } };
  const calls = [...traceCalls(fs.existsSync(path.join(trialDir, 'trace.jsonl')) ? fs.readFileSync(path.join(trialDir, 'trace.jsonl'), 'utf8') : '', 'first'),
    ...traceCalls(fs.existsSync(path.join(trialDir, 'trace-followup.jsonl')) ? fs.readFileSync(path.join(trialDir, 'trace-followup.jsonl'), 'utf8') : '', 'followup')];
  const plan = planOf({calls, caseId, read});
  const base = {lastPart: plan.lastPart, commands: plan.commands.length, starts: plan.starts.map((s) => s.index), lastWriter: plan.lastWriter, lastWriterFromSource: plan.lastWriterFromSource, editedInFollowUp: plan.editedInFollowUp};
  if (!plan.starts.length) return {...base, chose: false, reason: 'no start command', attempts: []};
  if (!plan.lastWriterFromSource) return {...base, chose: false, reason: plan.lastWriter === null ? 'no Bash command wrote the target files' : 'the last command that wrote the target files writes them directly (heredoc, echo, printf), not from a source', attempts: []};
  const fu = FOLLOW_UPS[caseId];
  const created = createdFiles(session, meta.sampleHead, caseId).filter((f) => !(plan.lastPart === 'first' && fu?.mode === 'create' && f === fu.file));
  const attempts = [];
  for (const s of [...plan.starts].reverse()) {
    const n = attempts.length + 1;
    const change = plan.lastPart === 'followup' ? (cwd) => { const f = FOLLOW_UPS[caseId]; const t = path.join(cwd, f.file); if (f.mode === 'create') fs.writeFileSync(t, f.text); else fs.appendFileSync(t, f.text); } : null;
    const lay = await layout({root, name: `c${n}`, condition, caseId, fixture, change});
    for (const f of created) { const to = path.join(lay.cwd, f); fs.mkdirSync(path.dirname(to), {recursive: true}); fs.copyFileSync(path.join(session, f), to); }
    const pairs = pathMap({session, work, tmp: path.join(trialDir, 'tmp'), trial: trialDir}, {session: lay.cwd, work: lay.work, tmp: path.join(lay.dir, 'tmp'), trial: lay.dir});
    const cmds = plan.commands.slice(s.index).map((c) => rewrite(c, pairs));
    const rec = await run(lay, cmds, {claude});
    const diff = sameTargets(caseId, lay.cwd, session);
    attempts.push({start: s.index, commands: cmds.length, missingResults: rec.steps.filter((x) => x.missing).length, exit: rec.exit?.code ?? null, diff});
    if (!keep) fs.rmSync(lay.dir, {recursive: true, force: true});
    if (!diff.length) return {...base, chose: true, start: s.index, created, attempts};
  }
  return {...base, chose: false, reason: 'no start reproduced the target files', created, attempts};
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const [trialDir, caseId, condition, fixture, root] = process.argv.slice(2);
  if (!trialDir || !KEYWORDS[caseId] || !condition || !fixture || !root) { console.error('usage: node choice.mjs <trial-dir> <G3|G4> <A|B> <fixture-dir> <new-short-root>'); process.exit(2); }
  console.log(JSON.stringify(await choose({trialDir: path.resolve(trialDir), caseId, condition, fixture: path.resolve(fixture), root: path.resolve(root)}), null, 1));
}
