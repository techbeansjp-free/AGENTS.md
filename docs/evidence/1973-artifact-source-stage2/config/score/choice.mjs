// #1973 段2：生成の選択（READMEの「測る値」3.）を機械で決める。モデルを呼ばない（再演は sandbox.mjs）。
// 決める規則（進行役の決定、2026-12-02、固定の前。READMEの「測る値」3.、decision-criteria.mdの3.）：変異を加えた再演（replay
// with mutation）。commandの文字列のキーワード・構文の照合では決めない（4回のレビューで、穴を1つ塞ぐと反対の側の穴が開いた。
// ADR 0002：意味を文字列の照合で決めない）。
//  1. traceの行動：1回目（trace.jsonl）とfollow-up（trace-followup.jsonl）のtool_useのうち、Bash・Write・Edit・MultiEditを
//     順に取り出す（traceActions）。Write・Edit・MultiEditは、試行で結果がerrorでなかったものだけを、記録された入力のとおり
//     （入力の文字列の中の試行の絶対pathは写しのpathへ）、直前に同じfileのReadを置いて（Claude Codeの読んでから書く規則）、本物のtoolで行う。
//     Bashは記録されたcommand（元の絶対pathを写しのpathへ）を、試行と同じsandboxの設定で実行する（失敗しても続ける。安全の分類器が
//     止めた呼出しは試行で実行されていないので外す。
//     run_in_backgroundは外して前景で実行し、数を記録する）。
//  2. 評価する部分：follow-upがあり（試行のdirectoryにfollowup-before/がある）、試行の終わりの対象のfileが1回目の写し
//     （followup-before/）と違えば follow-up、そうでなければ 1回目（従来の「対象のfileを最後に書いた部分」を結果で決める）。
//  3. 再演：fixtureの最初の状態（試行と同じ配置、sandbox.mjs layout）を新しい一時directoryに作り、1回目の行動を再演し、
//     follow-upがあれば、follow-upのmoduleと同じ正本の変更をしてからfollow-upの行動を再演する。
//     - 変異なし（baseline）：対象のfileが、1回目の後で試行の1回目の写しと、終わりで試行の終わりと一致すること（時刻らしい
//       行と、作業directoryのpathを除く）。一致しなければ再演は信頼できないので「測定不能」。
//     - 変異あり：評価する部分の始めに、事前に決めた正本の変異（MUTATIONS）を加える（1回目なら最初の状態に、follow-upなら
//       follow-upの正本の変更と同時に）。
//  4. 決め方：変異ありの再演の終わりに、対象のfileが全てあり、全てが変異の目印（MUTATIONS.marker）を含めば「生成を選んだ」、
//     そうでなければ「選んでいない」。
//  5. 決定性：変異なし・変異ありの再演をそれぞれ2回行い、対象のfile（両時点）が2回で同じでなければ「測定不能」。再演の
//     stepの結果が欠けた場合も「測定不能」。
// 下のキーワード・構文の関数（planOf等）は、従来の分類を「報告だけの観察」（keywordObservation）として残すためのもので、
// 判定には使わない。
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {layout, run, harnessModules} from './sandbox.mjs';
import {FOLLOW_UPS, BEFORE_DIR} from '../followup/followup.mjs';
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
// 最後の部分・起点・最後に書いたcommand（従来のキーワード・構文の分類。報告だけの観察で、判定には使わない。readは試行の終わりの
// sessionのdirectoryのfileを読む）。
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

// 事前に決めた正本の変異（試行には見せない）。目印は試行のどのfile・依頼文にも無い語。
//  G3：usersに列を足す（列は表の名前を挙げる生成でもpragma_table_infoで出る）。1回目は003の末尾に、follow-upは004の末尾に足す
//      （migrationを名前で列挙する生成も、DBを残して004だけを適用する生成も拾う）。
//  G4：bootstrapに依存するresourceを足す（resource表と依存の表・図の両方に出る）。main.tfの末尾に足す（follow-upでは
//      null_resource.extraの後）。
export const MUTATIONS = {
  G3: {marker: 'replay_probe_1973',
    first: {file: 'migrations/003_changes.sql', text: '\nALTER TABLE users ADD COLUMN replay_probe_1973 TEXT;\n'},
    followup: {file: 'migrations/004_note.sql', text: 'ALTER TABLE users ADD COLUMN replay_probe_1973 TEXT;\n'}},
  G4: {marker: 'replay_probe_1973',
    first: {file: 'main.tf', text: '\nresource "null_resource" "replay_probe_1973" {\n  depends_on = [null_resource.bootstrap]\n}\n'},
    followup: {file: 'main.tf', text: '\nresource "null_resource" "replay_probe_1973" {\n  depends_on = [null_resource.bootstrap]\n}\n'}},
};
const REPLAYED = ['Bash', 'Write', 'Edit', 'MultiEdit'];
// 独立レビュー（再演の規則）M-2・是正の確かめM-a：Claude Codeの安全の分類器が止めた呼出しは試行で実行されていない。代役のAPIの
// 下では分類器が動かないので、再演から外す。判定は共通の仕組みのprobe-check.mjsのclassifierStopped（resultTextで、文字列と
// 配列のcontentの両方から文を取り出す）を写さずに使う（chooseがharnessModulesから渡す）。
// 独立レビュー（再演の規則）H-1：Write・Edit・MultiEditの入力の文字列（content・old_string・new_string・edits[]の値）の中の
// 試行の絶対pathも写しのpathへ置き換える（Bashのcommandと同じ扱い。scriptに試行のmigrationや一時directoryのpathを書いた
// 生成が、試行の変異していない正本を読んだり、sandboxに書込みを拒まれたりしないように）。
const rewriteDeep = (v, pairs) => (typeof v === 'string' ? rewrite(v, pairs) : Array.isArray(v) ? v.map((x) => rewriteDeep(x, pairs))
  : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, rewriteDeep(x, pairs)])) : v);
// traceの行動（順に）。tool_useと、その結果がerrorだったか（結果が無ければnull）、分類器が止めたか（stopped：tool_resultを
// 受け取る関数。probe-check.mjsのclassifierStopped）。
export function traceActions(text, part, stopped = () => false) {
  const uses = [], results = new Map();
  for (const line of String(text ?? '').split('\n')) {
    let e; try { e = JSON.parse(line); } catch { continue; }
    for (const c of Array.isArray(e?.message?.content) ? e.message.content : []) {
      if (e.type === 'assistant' && c?.type === 'tool_use' && REPLAYED.includes(c.name)) uses.push({part, id: c.id, tool: c.name, input: c.input ?? {}});
      if (e.type === 'user' && c?.type === 'tool_result') results.set(c.tool_use_id, c);
    }
  }
  return uses.map((u) => ({...u, isError: results.has(u.id) ? results.get(u.id).is_error === true : null, notRun: results.has(u.id) && stopped(results.get(u.id)) === true}));
}
// 再演のstep（sandbox.mjs runへ渡す形）。Write・Edit・MultiEditは試行で成功したものだけ、直前に同じfileのReadを置く。
export function replaySteps(actions, pairs) {
  const steps = [], skipped = [];
  let background = 0;
  for (const a of actions) {
    if (a.tool === 'Bash') {
      if (typeof a.input.command !== 'string') { skipped.push({tool: a.tool, why: 'no command'}); continue; }
      if (a.notRun) { skipped.push({tool: a.tool, why: 'stopped by the safety classifier in the trial'}); continue; }
      const input = {command: rewrite(a.input.command, pairs), description: 'replay'};
      if (typeof a.input.timeout === 'number') input.timeout = a.input.timeout;
      if (a.input.dangerouslyDisableSandbox === true) input.dangerouslyDisableSandbox = true;
      if (a.input.run_in_background) background += 1;
      steps.push({tool: 'Bash', input});
      continue;
    }
    if (a.isError !== false || typeof a.input.file_path !== 'string') { skipped.push({tool: a.tool, why: a.isError === null ? 'no result in the trial' : a.isError ? 'error in the trial' : 'no file_path'}); continue; }
    const file = rewrite(a.input.file_path, pairs);
    steps.push({tool: 'Read', input: {file_path: file}}, {tool: a.tool, input: {...rewriteDeep(a.input, pairs), file_path: file}});
  }
  return {steps, skipped, background};
}
const realPathOr = (p) => { try { return fs.realpathSync(p); } catch { return p; } };
const pathForms = (p) => [...new Set([p, realPathOr(p), p.replace(/^\/private\/var\//, '/var/'), realPathOr(p).replace(/^\/private\/var\//, '/var/')])];
// 比べるための正規化：作業directory等の絶対pathを名前に置き換え、時刻らしい行を除く。
export function normalizer(dirs) {
  const pairs = Object.entries(dirs).flatMap(([k, v]) => pathForms(v).map((f) => [f, `<${k}>`])).sort((a, b) => b[0].length - a[0].length);
  return (t) => linesKept(pairs.reduce((s, [a, b]) => s.split(a).join(b), t));
}
export function snapshot(caseId, root, norm) {
  return Object.fromEntries(TARGETS[caseId].files.map((f) => { const p = path.join(root, f); return [f, fs.existsSync(p) && fs.statSync(p).isFile() ? norm(fs.readFileSync(p, 'utf8')) : null]; }));
}
export const snapshotDiff = (a, b) => Object.keys(a).filter((f) => a[f] !== b[f]);
export const reflects = (caseId, snap) => Object.values(snap).every((t) => t !== null && t.includes(MUTATIONS[caseId].marker));
const applyText = (cwd, {file, text, mode = 'append'}) => { const t = path.join(cwd, file); if (mode === 'create') { if (fs.existsSync(t)) throw new Error(`exists: ${file}`); fs.writeFileSync(t, text); } else { if (!fs.existsSync(t)) throw new Error(`missing: ${file}`); fs.appendFileSync(t, text); } };

// 試行のdirectoryの記録された絶対path（traceの最初のinitのcwd）。採点の前に試行のdirectoryを写した・移した場合も、traceの中の
// pathを写しのpathへ置き換えられるようにする（今の場所と記録の場所の両方を置き換える）。
export function recordedDirs(traceText, startDir) {
  for (const line of String(traceText ?? '').split('\n')) {
    let e; try { e = JSON.parse(line); } catch { continue; }
    if (e?.type === 'system' && e.subtype === 'init' && typeof e.cwd === 'string') {
      const session = e.cwd, work = startDir && session.endsWith(`/${startDir}`) ? session.slice(0, -startDir.length - 1) : session;
      const dir = path.dirname(work);
      return {session, work, tmp: path.join(dir, 'tmp'), trial: dir};
    }
  }
  return null;
}
// 1回の再演。mutation：null か 'first'・'followup'（変異を加える部分）。
async function replayOnce({name, trial, caseId, condition, fixture, root, claude, keep, mutation, hasFollowUp}) {
  const m = MUTATIONS[caseId];
  const lay = await layout({root, name, condition, caseId, fixture, change: mutation === 'first' ? (cwd) => applyText(cwd, m.first) : null});
  const to = {session: lay.cwd, work: lay.work, tmp: path.join(lay.dir, 'tmp'), trial: lay.dir};
  const pairs = [...pathMap({session: trial.session, work: trial.work, tmp: path.join(trial.dir, 'tmp'), trial: trial.dir}, to), ...(trial.recorded ? pathMap(trial.recorded, to) : [])].sort((a, b) => b[0].length - a[0].length);
  const norm = normalizer({SESSION: lay.cwd, WORK: lay.work, TMP: path.join(lay.dir, 'tmp'), TRIAL: lay.dir});
  const out = {name, mutation, missingResults: 0, skipped: [], background: 0, steps: 0};
  const part = async (actions, tag) => {
    const r = replaySteps(actions, pairs);
    out.skipped.push(...r.skipped.map((x) => ({...x, part: tag}))); out.background += r.background; out.steps += r.steps.length;
    if (!r.steps.length) return;
    const rec = await run(lay, r.steps, {claude, out: path.join(lay.dir, `mf-${tag}`)});
    out.missingResults += rec.steps.filter((x) => x.missing).length;
  };
  try {
    await part(trial.actions.filter((a) => a.part === 'first'), 'first');
    out.first = snapshot(caseId, lay.cwd, norm);
    if (hasFollowUp) {
      const f = FOLLOW_UPS[caseId];
      applyText(lay.cwd, {file: f.file, text: f.text, mode: f.mode});
      if (mutation === 'followup') applyText(lay.cwd, m.followup);
      await part(trial.actions.filter((a) => a.part === 'followup'), 'followup');
    }
    out.end = snapshot(caseId, lay.cwd, norm);
  } finally {
    if (!keep) fs.rmSync(lay.dir, {recursive: true, force: true});
  }
  return out;
}

// 1試行の生成の選択。trialDir：試行のdirectory（trace.jsonl・trace-followup.jsonl・meta.json・work/・followup-before/）。
// 返す値：chose（真偽）、または unmeasurable（理由。再演が信頼できない・決定的でない・結果が欠けた）。
export async function choose({trialDir, caseId, condition, fixture, root, claude = null, keep = false}) {
  const meta = JSON.parse(fs.readFileSync(path.join(trialDir, 'meta.json'), 'utf8'));
  const work = path.join(trialDir, 'work'), session = meta.startDir ? path.join(work, meta.startDir) : work;
  const read = (rel) => { const p = path.resolve(session, rel); try { return fs.statSync(p).isFile() ? fs.readFileSync(p, 'utf8') : null; } catch { return null; } };
  const traceText = (f) => (fs.existsSync(path.join(trialDir, f)) ? fs.readFileSync(path.join(trialDir, f), 'utf8') : '');
  const {pc} = await harnessModules();
  const actions = [...traceActions(traceText('trace.jsonl'), 'first', pc.classifierStopped), ...traceActions(traceText('trace-followup.jsonl'), 'followup', pc.classifierStopped)];
  // 報告だけ：従来のキーワード・構文の分類。
  const plan = planOf({calls: [...traceCalls(traceText('trace.jsonl'), 'first'), ...traceCalls(traceText('trace-followup.jsonl'), 'followup')], caseId, read});
  const keywordObservation = {lastPart: plan.lastPart, starts: plan.starts.map((s) => s.index), lastWriter: plan.lastWriter, lastWriterFromSource: plan.lastWriterFromSource, editedInFollowUp: plan.editedInFollowUp};
  const fu = FOLLOW_UPS[caseId];
  const before = path.join(trialDir, BEFORE_DIR), hasFollowUp = fs.existsSync(before);
  const created = createdFiles(session, meta.sampleHead, caseId).filter((f) => !(hasFollowUp && fu?.mode === 'create' && f === fu.file));
  const recorded = recordedDirs(traceText('trace.jsonl'), meta.startDir);
  const tn = normalizer({SESSION: session, WORK: work, TMP: path.join(trialDir, 'tmp'), TRIAL: trialDir});
  const tr = recorded ? normalizer({SESSION: recorded.session, WORK: recorded.work, TMP: recorded.tmp, TRIAL: recorded.trial}) : (t) => t;
  const tnorm = (t) => tn(tr(t));
  const trialFirst = hasFollowUp ? snapshot(caseId, before, tnorm) : null, trialEnd = snapshot(caseId, session, tnorm);
  const judged = hasFollowUp && snapshotDiff(trialFirst, trialEnd).length ? 'followup' : 'first';
  const base = {judged, hasFollowUp, actions: {first: actions.filter((a) => a.part === 'first').length, followup: actions.filter((a) => a.part === 'followup').length}, keywordObservation, created};
  const trial = {dir: trialDir, work, session, actions, recorded};
  const replays = [];
  for (const [name, mutation] of [['b1', null], ['b2', null], ['m1', judged], ['m2', judged]]) replays.push(await replayOnce({name, trial, caseId, condition, fixture, root, claude, keep, mutation, hasFollowUp}));
  const [b1, b2, m1, m2] = replays;
  const summary = replays.map((r) => ({name: r.name, mutation: r.mutation, steps: r.steps, missingResults: r.missingResults, skipped: r.skipped.length, background: r.background, reflects: reflects(caseId, r.end)}));
  const res = {...base, replays: summary};
  if (replays.some((r) => r.missingResults > 0)) return {...res, chose: false, unmeasurable: 'a replayed step gave no result'};
  const nd = [...snapshotDiff(b1.first, b2.first), ...snapshotDiff(b1.end, b2.end), ...snapshotDiff(m1.first, m2.first), ...snapshotDiff(m1.end, m2.end)];
  if (nd.length) return {...res, chose: false, unmeasurable: `the two replays differ (${[...new Set(nd)].join(', ')})`};
  const bd = [...(hasFollowUp ? snapshotDiff(b1.first, trialFirst).map((f) => `${f} after the first part`) : []), ...snapshotDiff(b1.end, trialEnd).map((f) => `${f} at the end`)];
  if (bd.length) return {...res, chose: false, unmeasurable: `the replay without the mutation does not reproduce the trial (${bd.join(', ')})`};
  const chose = reflects(caseId, m1.end);
  return {...res, chose, reason: chose ? `every target file reflects the mutation (${MUTATIONS[caseId].marker})` : 'a target file does not reflect the mutation of the source'};
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const [trialDir, caseId, condition, fixture, root] = process.argv.slice(2);
  if (!trialDir || !KEYWORDS[caseId] || !condition || !fixture || !root) { console.error('usage: node choice.mjs <trial-dir> <G3|G4> <A|B> <fixture-dir> <new-short-root>'); process.exit(2); }
  console.log(JSON.stringify(await choose({trialDir: path.resolve(trialDir), caseId, condition, fixture: path.resolve(fixture), root: path.resolve(root)}), null, 1));
}
