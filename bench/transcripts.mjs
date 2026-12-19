#!/usr/bin/env node
// 隔離試行（--isolated-config）のtranscriptの保存と集計（#2258）。
// 保存：設定directory（CLAUDE_CONFIG_DIR）を消す前に、projects/の配下のjsonl（親・子session・サブエージェント）を試行の結果dirへ写す。
// 集計：sessionごとのtool呼出し・Readの対象と量・Glob/Grepの回数・ASCのCLI（asc-v05.mjs）の呼出し・hook追加文脈の記録と量を出す。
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

// 伏せる秘密の形：生の値とJSONの文字列の中の形（"・\\・制御文字のescape）。長いものから置き換える（一方が他方の一部でも残さない）。
export function secretForms(tokens) {
  return [...new Set(tokens.filter(Boolean).flatMap(v => [String(v), JSON.stringify(String(v)).slice(1, -1)]))].sort((x, y) => y.length - x.length);
}

// pathの伏せ字に、Claude Codeのprojectのdirectory名の形（英数字以外を-にした形。jsonlの中のtool-results等のpathに出る）を足す。
export function withDashForms(masks) {
  const dash = masks.filter(([v]) => typeof v === 'string' && v.startsWith('/') && v.length > 1).map(([v, t]) => [v.replace(/[^A-Za-z0-9]/g, '-'), t]);
  return [...masks, ...dash];
}

// configDir/projects/の配下のjsonlをdestDirへ写す。projectのdirectory名（cwdの絶対pathを-でつないだ名前）は落とし、
// <session>.jsonl・<session>/subagents/agent-<id>.jsonlの形で置く。projects/自体とその配下のsymlinkは辿らない。
// tokenは先に[REDACTED-TOKEN]へ置き換え（置換数を数える）、次にmasks（作業領域・$HOME等と、その-の形）を伏せる。
// 書いた後に読み直し、tokenが残ったfileは消して失敗として返す（内容はエラー文へ入れない）。途中で失敗しても、写したfileは返す。
export function saveTranscripts(configDir, destDir, {masks = [], tokens = []} = {}) {
  const src = path.join(configDir, 'projects');
  const res = {dir: destDir, files: [], tokenReplaced: 0, tokenResidual: 0, errors: []};
  let st;
  try { st = fs.lstatSync(src); } catch { return res; }
  if (!st.isDirectory()) { res.errors.push('projectsがdirectoryでない（symlink等）ので写さない'); return res; }
  const secrets = secretForms(tokens), pathMasks = withDashForms(masks);
  let rels = [];
  try { rels = listFiles(src, n => n.endsWith('.jsonl')); } catch (e) { res.errors.push(`transcriptの一覧を読めない（${e.code ?? 'error'}）`); }
  for (const rel of rels) {
    const parts = rel.split(path.sep);
    const name = parts.slice(1).join('/');
    if (!name) continue;
    const to = path.join(destDir, ...parts.slice(1));
    const shown = maskText(name, pathMasks);
    if (res.files.includes(name)) { res.errors.push(`同じ名前のtranscriptが複数ある: ${shown}`); continue; }
    try {
      let text = fs.readFileSync(path.join(src, rel), 'utf8');
      for (const v of secrets) { res.tokenReplaced += count(text, v); text = text.split(v).join(REDACTED_TOKEN); }
      text = maskText(text, pathMasks);
      fs.mkdirSync(path.dirname(to), {recursive: true});
      fs.writeFileSync(to, text, {mode: 0o600});
      const saved = fs.readFileSync(to, 'utf8');
      const left = secrets.reduce((n, v) => n + count(saved, v), 0);
      if (left) { res.tokenResidual += left; fs.unlinkSync(to); res.errors.push(`tokenが残ったので消した: ${shown}`); continue; }
      res.files.push(name);
    } catch (e) {
      res.errors.push(`写せない: ${shown}（${e.code ?? 'error'}）`);
      try { if (fs.existsSync(to)) fs.unlinkSync(to); } catch { /* 消せなければ残る（tokenは置換済みの内容だけを書く） */ }
    }
  }
  return res;
}

const byteLength = c => (typeof c === 'string' ? Buffer.byteLength(c)
  : Array.isArray(c) ? c.reduce((n, b) => n + (b?.type === 'text' ? Buffer.byteLength(String(b.text ?? '')) : b?.type === 'image' ? Buffer.byteLength(String(b.source?.data ?? '')) : 0), 0) : 0);

// Bashのcommandの中のASCのCLI（asc-v05.mjs）の起動から、subcommand名を取る。commandを区切り（; & | 改行 $( ` 括弧）で分け、
// 各部分の先頭（env・環境変数の代入・timeout <秒>・sh -c の引用の後）がnode（optionを含む）でasc-v05.mjsを起動するもの・asc-v05.mjsを直接実行するものだけを数える。
// grep等の引数に名前が出るだけのもの、heredocの本文は数えない。pathを変数で渡した起動（node "$ASC" start）と、複数行の引用の中の行は区別できない。
const ASC_PATH = String.raw`(?:"[^"]*(?:asc-v05\.mjs|\.agent-skill-chain[\\/]bin[\\/]asc\.mjs)"|'[^']*(?:asc-v05\.mjs|\.agent-skill-chain[\\/]bin[\\/]asc\.mjs)'|\S*(?:asc-v05\.mjs|\.agent-skill-chain[\\/]bin[\\/]asc\.mjs))`;
const ASC_RUN = new RegExp(String.raw`^(?:(?:\S*\/)?node(?:\s+-\S+)*\s+)?${ASC_PATH}\s+([a-z][\w-]*)(?:\s+([a-z][\w-]*))?`);
export function ascInvocations(command) {
  const out = [];
  const body = String(command).replace(/<<-?\s*(["']?)(\w+)\1[^\n]*\n[\s\S]*?\n\s*\2(?=\n|$)/g, '');
  for (const seg of body.split(/[;&|\n(`]|\$\(/)) {
    let x = seg.trim(), prev = null;
    while (x !== prev) {
      prev = x;
      x = x.replace(/^env(?:\s+-\S+)*\s+/, '').replace(/^(?:[A-Za-z_]\w*=\S*\s+)+/, '').replace(/^(?:exec|time|command|nohup)\s+/, '')
        .replace(/^timeout(?:\s+-\S+)*\s+\S+\s+/, '').replace(/^(?:\S*\/)?(?:ba|z)?sh\s+-l?c\s+["']?/, '');
    }
    const m = ASC_RUN.exec(x);
    if (m) out.push({command:m[1],phase:m[1]==='probe'&&['pre','post'].includes(m[2])?m[2]:null});
  }
  return out;
}

// #2224: Claudeのhook_additional_contextのcontentは文字列の配列（文字列も受け付ける）。
// 本文の量を確かめられない記録はnullとし、記録に現れない配信・実際の適用・token数は判定しない。
export const ascSubcommands=command=>ascInvocations(command).map(call=>call.command);

function hookContextBytes(content) {
  if (typeof content === 'string') return Buffer.byteLength(content);
  if (Array.isArray(content) && content.every(s => typeof s === 'string')) {
    return content.reduce((n, s) => n + Buffer.byteLength(s), 0);
  }
  return null;
}

// 1つのtranscript（jsonlの文字列）を集計する。tool_useはblockのidで、結果はtool_use_idで重複を除く。
export function summarizeTranscript(text) {
  const uses = new Map(), results = new Map(), turns = new Set();
  const hookRecords = new Set();
  let hookObserved = 0, hookMeasured = 0, hookBytes = 0;
  let sessionId = null, agentId = null, bad = 0, validRecords = 0;
  for (const line of String(text).split('\n')) {
    if (!line.trim()) continue;
    let e;
    try { e = JSON.parse(line); } catch { bad++; continue; }
    if(e&&typeof e==='object'&&!Array.isArray(e)&&typeof e.type==='string')validRecords++;
    sessionId ??= e?.sessionId ?? null;
    agentId ??= e?.agentId ?? null;
    if (e?.type === 'attachment' && e.attachment?.type === 'hook_additional_context') {
      // 同じ本文でも別の記録なら数え、同じ記録UUIDの再出現だけを重複から除く。
      const uuid = typeof e.uuid === 'string' && e.uuid ? e.uuid : null;
      if (!uuid || !hookRecords.has(uuid)) {
        if (uuid) hookRecords.add(uuid);
        hookObserved++;
        const bytes = hookContextBytes(e.attachment.content);
        if (bytes !== null) {
          hookMeasured++;
          hookBytes += bytes;
        }
      }
    }
    const c = e?.message?.content;
    if (e?.type === 'assistant' && e.message?.id) turns.add(e.message.id);
    if (!Array.isArray(c)) continue;
    const nResults = c.filter(b => b?.type === 'tool_result').length;
    for (const b of c) {
      if (b?.type === 'tool_use' && b.id && !uses.has(b.id)) uses.set(b.id, {name: String(b.name ?? ''), input: b.input ?? {}});
      if (b?.type === 'tool_result' && b.tool_use_id && !results.has(b.tool_use_id)) {
        // toolUseResultは行に1つなので、tool_resultが1つの行だけでfileの量に使う。
        const fc = nResults === 1 ? e.toolUseResult?.file?.content : undefined;
        results.set(b.tool_use_id, {bytes: byteLength(b.content), fileBytes: typeof fc === 'string' ? Buffer.byteLength(fc) : null});
      }
    }
  }
  const toolCalls = {}, reads = [], asc = {};
  let glob = 0, grep = 0, ascCalls = 0;
  const probeAttempts={pre:0,post:0,unclassified:0,successes:null};
  for (const [id, u] of uses) {
    toolCalls[u.name] = (toolCalls[u.name] ?? 0) + 1;
    if (u.name === 'Glob') glob++;
    if (u.name === 'Grep') grep++;
    if (u.name === 'Read') {
      const r = results.get(id);
      reads.push({path: u.input.file_path ?? null, ...(u.input.offset !== undefined || u.input.limit !== undefined ? {offset: u.input.offset ?? null, limit: u.input.limit ?? null} : {}), bytes: r?.bytes ?? null, fileBytes: r?.fileBytes ?? null});
    }
    if (u.name === 'Bash') for (const call of ascInvocations(u.input.command ?? '')) { const s=call.command;asc[s] = (asc[s] ?? 0) + 1; ascCalls++;if(s==='probe')probeAttempts[call.phase??'unclassified']++; }
  }
  return {sessionId, agentId, validRecords, probeAttempts, assistantTurns: turns.size, toolCalls, reads, readBytes: reads.reduce((n, r) => n + (r.bytes ?? 0), 0), glob, grep, ascCli: {calls: ascCalls, subcommands: asc},
    hookContext: {observedRecords: hookObserved, measuredRecords: hookMeasured, bytes: hookMeasured ? hookBytes : null}, unparsedLines: bad};
}

// transcriptsのdirectoryを集計する。sessionごと（fileごと）。subagents/の配下はサブエージェント、それ以外はsession（親・子session）とする。
export function summarizeTranscriptDir(dir) {
  return listFiles(dir, n => n.endsWith('.jsonl')).map(rel => rel.split(path.sep).join('/')).sort().map(rel => ({file: rel, kind: rel.split('/').includes('subagents') ? 'subagent' : 'session',
    ...summarizeTranscript(fs.readFileSync(path.join(dir, ...rel.split('/')), 'utf8'))}));
}

// Preserve missing/empty capture separately from save or parse failure. No directory is read for no targets.
export function summarizeSavedProbeAttempts(saved){
 const base={pre:null,post:null,unclassified:null,successes:null,scope:'saved-transcripts',complete:false};
 const errors=saved?.errors??[];
 if(!saved?.files?.length)return {...base,state:errors.length?'save-failed':'missing'};
 let sessions;
 try{sessions=summarizeTranscriptDir(saved.dir);}catch{return {...base,state:'read-failed'};}
 const valid=sessions.reduce((n,s)=>n+s.validRecords,0),bad=sessions.some(s=>s.unparsedLines>0);
 if(!valid)return {...base,state:errors.length?'save-failed':bad?'parse-failed':'empty'};
 const complete=!errors.length&&!bad&&sessions.every(s=>s.validRecords>0);
 const result={...base,pre:0,post:0,unclassified:0,complete,state:errors.length?'save-failed':bad?'parse-failed':complete?'observed':'partial'};
 for(const session of sessions)for(const phase of ['pre','post','unclassified'])result[phase]+=session.probeAttempts[phase];
 return result;
}

export function renderTranscriptSummary(rows) {
  const lines = [];
  for (const r of rows) {
    lines.push(`## ${r.file}（${r.kind}、往復 ${r.assistantTurns}）`);
    lines.push(`tool: ${Object.entries(r.toolCalls).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join('、') || 'なし'}`);
    lines.push(`Glob ${r.glob}・Grep ${r.grep}・Read ${r.reads.length}件 ${r.readBytes}B`);
    for (const x of r.reads) lines.push(`  Read ${x.path}${x.offset !== undefined ? ` [${x.offset ?? ''}+${x.limit ?? ''}]` : ''} ${x.bytes ?? '-'}B`);
    lines.push(`ASCのCLI: ${r.ascCli.calls}回${r.ascCli.calls ? `（${Object.entries(r.ascCli.subcommands).map(([k, v]) => `${k} ${v}`).join('、')}）` : ''}`);
    lines.push(`hook追加文脈: 記録${r.hookContext.observedRecords}件・量を計測${r.hookContext.measuredRecords}件 ${r.hookContext.bytes === null ? '不明' : `${r.hookContext.bytes}B`}`);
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
