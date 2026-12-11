#!/usr/bin/env node
// 隔離試行（--isolated-config）のtranscriptの保存と集計（#2258）。
// 保存：設定directory（CLAUDE_CONFIG_DIR）を消す前に、projects/の配下のjsonl（親・子session・サブエージェント）を試行の結果dirへ写す。
// 集計：sessionごとのtool呼出し・Readの対象と量・Glob/Grepの回数・ASCのCLI（asc-v05.mjs）の呼出しを出す。
//   使い方: node bench/transcripts.mjs <transcriptsのdirectory> [--json]
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {maskText, secretMasks} from './lib.mjs';

export const REDACTED_TOKEN = '[REDACTED-TOKEN]';

// 伏せる秘密の値（認証tokenとKEY・TOKEN・SECRET・PASSWORDの名前の環境変数）。値は返すだけで、表示・記録しない。
export function tokenValues(env) {
  const vals = secretMasks(env).map(([v]) => v);
  const t = env.CLAUDE_CODE_OAUTH_TOKEN;
  if (typeof t === 'string' && t && !vals.includes(t)) vals.push(t);
  return vals;
}

const count = (s, v) => (v ? s.split(v).length - 1 : 0);

// dirの配下の通常file（symlinkは辿らない）で、名前がpredに合うものを、dirからの相対pathで返す。
function listFiles(dir, pred, rel = '') {
  const out = [];
  for (const e of fs.readdirSync(path.join(dir, rel), {withFileTypes: true})) {
    const r = path.join(rel, e.name);
    if (e.isDirectory()) out.push(...listFiles(dir, pred, r));
    else if (e.isFile() && pred(e.name)) out.push(r);
  }
  return out;
}

// configDir/projects/の配下のjsonlをdestDirへ写す。projectのdirectory名（cwdの絶対pathを-でつないだ名前。pathの伏せ字が効かない）は落とし、
// <session>.jsonl・<session>/subagents/agent-<id>.jsonlの形で置く。tokenは先に[REDACTED-TOKEN]へ置き換え（置換数を数える）、次にmasks（作業領域・$HOME等）を伏せる。
// 書いた後に読み直し、tokenが残ったfileは消して失敗として返す（内容はエラー文へ入れない）。
export function saveTranscripts(configDir, destDir, {masks = [], tokens = []} = {}) {
  const src = path.join(configDir, 'projects');
  const res = {dir: destDir, files: [], tokenReplaced: 0, tokenResidual: 0, errors: []};
  if (!fs.existsSync(src)) return res;
  const secrets = tokens.filter(Boolean);
  for (const rel of listFiles(src, n => n.endsWith('.jsonl'))) {
    const parts = rel.split(path.sep);
    const name = parts.slice(1).join('/');
    if (!name) continue;
    const to = path.join(destDir, ...parts.slice(1));
    if (res.files.includes(name)) { res.errors.push(`同じ名前のtranscriptが複数ある: ${maskText(name, masks)}`); continue; }
    try {
      let text = fs.readFileSync(path.join(src, rel), 'utf8');
      for (const v of secrets) { res.tokenReplaced += count(text, v); text = text.split(v).join(REDACTED_TOKEN); }
      text = maskText(text, masks);
      fs.mkdirSync(path.dirname(to), {recursive: true});
      fs.writeFileSync(to, text, {mode: 0o600});
      const left = secrets.reduce((n, v) => n + count(fs.readFileSync(to, 'utf8'), v), 0);
      if (left) { res.tokenResidual += left; fs.unlinkSync(to); res.errors.push(`tokenが残ったので消した: ${maskText(name, masks)}`); continue; }
      res.files.push(name);
    } catch (e) {
      res.errors.push(`写せない: ${maskText(name, masks)}（${e.code ?? 'error'}）`);
      try { if (fs.existsSync(to)) fs.unlinkSync(to); } catch { /* 消せなければ残る（tokenは置換済みの内容だけを書く） */ }
    }
  }
  return res;
}

const byteLength = c => (typeof c === 'string' ? Buffer.byteLength(c)
  : Array.isArray(c) ? c.reduce((n, b) => n + (b?.type === 'text' ? Buffer.byteLength(String(b.text ?? '')) : b?.type === 'image' ? Buffer.byteLength(String(b.source?.data ?? '')) : 0), 0) : 0);

// Bashのcommandの中のASCのCLI（asc-v05.mjs）の起動から、subcommand名を取る。commandを区切り（; & | 改行 $( ` 括弧）で分け、
// 各部分の先頭（環境変数の代入の後）がnode（optionを含む）でasc-v05.mjsを起動するもの・asc-v05.mjsを直接実行するものだけを数える。
// grep等の引数に名前が出るだけのものは数えない。
const ASC_PATH = String.raw`(?:"[^"]*asc-v05\.mjs"|'[^']*asc-v05\.mjs'|\S*asc-v05\.mjs)`;
const ASC_RUN = new RegExp(String.raw`^(?:(?:\S*\/)?node(?:\s+-\S+)*\s+)?${ASC_PATH}\s+([a-z][\w-]*)`);
export function ascSubcommands(command) {
  const out = [];
  for (const seg of String(command).split(/[;&|\n(`]|\$\(/)) {
    const m = ASC_RUN.exec(seg.trim().replace(/^(?:[A-Za-z_]\w*=\S*\s+)+/, '').replace(/^(?:exec|time|command)\s+/, ''));
    if (m) out.push(m[1]);
  }
  return out;
}

// 1つのtranscript（jsonlの文字列）を集計する。tool_useはblockのidで、結果はtool_use_idで重複を除く。
export function summarizeTranscript(text) {
  const uses = new Map(), results = new Map(), turns = new Set();
  let sessionId = null, agentId = null, bad = 0;
  for (const line of String(text).split('\n')) {
    if (!line.trim()) continue;
    let e;
    try { e = JSON.parse(line); } catch { bad++; continue; }
    sessionId ??= e?.sessionId ?? null;
    agentId ??= e?.agentId ?? null;
    const c = e?.message?.content;
    if (e?.type === 'assistant' && e.message?.id) turns.add(e.message.id);
    if (!Array.isArray(c)) continue;
    for (const b of c) {
      if (b?.type === 'tool_use' && b.id && !uses.has(b.id)) uses.set(b.id, {name: String(b.name ?? ''), input: b.input ?? {}});
      if (b?.type === 'tool_result' && b.tool_use_id && !results.has(b.tool_use_id)) {
        const fc = e.toolUseResult?.file?.content;
        results.set(b.tool_use_id, {bytes: byteLength(b.content), fileBytes: typeof fc === 'string' ? Buffer.byteLength(fc) : null});
      }
    }
  }
  const toolCalls = {}, reads = [], asc = {};
  let glob = 0, grep = 0, ascCalls = 0;
  for (const [id, u] of uses) {
    toolCalls[u.name] = (toolCalls[u.name] ?? 0) + 1;
    if (u.name === 'Glob') glob++;
    if (u.name === 'Grep') grep++;
    if (u.name === 'Read') {
      const r = results.get(id);
      reads.push({path: u.input.file_path ?? null, ...(u.input.offset !== undefined || u.input.limit !== undefined ? {offset: u.input.offset ?? null, limit: u.input.limit ?? null} : {}), bytes: r?.bytes ?? null, fileBytes: r?.fileBytes ?? null});
    }
    if (u.name === 'Bash') for (const s of ascSubcommands(u.input.command ?? '')) { asc[s] = (asc[s] ?? 0) + 1; ascCalls++; }
  }
  return {sessionId, agentId, assistantTurns: turns.size, toolCalls, reads, readBytes: reads.reduce((n, r) => n + (r.bytes ?? 0), 0), glob, grep, ascCli: {calls: ascCalls, subcommands: asc}, unparsedLines: bad};
}

// transcriptsのdirectoryを集計する。sessionごと（fileごと）。subagents/の配下はサブエージェント、それ以外はsession（親・子session）とする。
export function summarizeTranscriptDir(dir) {
  return listFiles(dir, n => n.endsWith('.jsonl')).map(rel => rel.split(path.sep).join('/')).sort().map(rel => ({file: rel, kind: rel.split('/').includes('subagents') ? 'subagent' : 'session',
    ...summarizeTranscript(fs.readFileSync(path.join(dir, ...rel.split('/')), 'utf8'))}));
}

export function renderTranscriptSummary(rows) {
  const lines = [];
  for (const r of rows) {
    lines.push(`## ${r.file}（${r.kind}、往復 ${r.assistantTurns}）`);
    lines.push(`tool: ${Object.entries(r.toolCalls).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join('、') || 'なし'}`);
    lines.push(`Glob ${r.glob}・Grep ${r.grep}・Read ${r.reads.length}件 ${r.readBytes}B`);
    for (const x of r.reads) lines.push(`  Read ${x.path}${x.offset !== undefined ? ` [${x.offset ?? ''}+${x.limit ?? ''}]` : ''} ${x.bytes ?? '-'}B`);
    lines.push(`ASCのCLI: ${r.ascCli.calls}回${r.ascCli.calls ? `（${Object.entries(r.ascCli.subcommands).map(([k, v]) => `${k} ${v}`).join('、')}）` : ''}`);
  }
  return lines.join('\n');
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const dir = args.find(a => !a.startsWith('--'));
  if (!dir || !fs.existsSync(dir)) { console.error('使い方: node bench/transcripts.mjs <transcriptsのdirectory> [--json]'); process.exit(2); }
  const rows = summarizeTranscriptDir(path.resolve(dir));
  console.log(args.includes('--json') ? JSON.stringify(rows, null, 1) : renderTranscriptSummary(rows));
}
