import fs from 'node:fs';
import path from 'node:path';
import {readHookInput,LATE_INPUT_WAIT_MS} from './resume-context.mjs';

/**
 * Opt-in, read-only check of a user's spec tree against its own placement table (#1830, table from #1827).
 * 1. Every ID of a table kind referenced from the quality-warranty documents (the WAR canonical) must be defined in a
 *    canonical document of that ID kind: as the first cell of a table row or the first word of a heading.
 * 2. The same value written in two documents for the same ID (a table row naming the ID repeats a cell of another
 *    document's row naming that ID) is reported, unless every such document is a canonical document of the ID kind.
 * Prose, code blocks and cells that hold an ID, a link, a code span or a {placeholder} are not compared. A value is a
 * cell after the row's first (key) cell with a digit (versions, thresholds, periods) or of at least MIN_TEXT characters: the short labels the templates
 * offer as choices (分類・品質特性・状態, e.g. セキュリティ) repeat across documents without copying a value. Nothing is written; the user decides what to change.
 */
const MAX_FILES=2000,MAX_BYTES=1000000,MIN_DIGIT=2,MIN_TEXT=10;
const HEADER=['情報の種類','正本','ID','参照だけにする文書'];

function readText(file){
 const stat=fs.lstatSync(file);
 if(!stat.isFile())throw Error(`Not a regular file: ${file}`);
 if(stat.size>MAX_BYTES)throw Error(`Spec file exceeds ${MAX_BYTES} bytes: ${file}`);
 return fs.readFileSync(file,'utf8');
}

/** Split a Markdown table row into trimmed cells, keeping escaped pipes inside a cell. */
export function cells(line){
 const body=line.trim().replace(/^\|/,'').replace(/(?<!\\)\|$/,'');
 return body.split(/(?<!\\)\|/).map(cell=>cell.trim());
}

/** Lines outside fenced code, with 1-based line numbers. */
function structural(text){
 const out=[];let fence=null;
 text.split(/\r?\n/).forEach((line,index)=>{
  // An opening fence may carry an info string; a closing fence is the marker alone (CommonMark).
  const marker=(fence?/^\s*(`{3,}|~{3,})\s*$/:/^\s*(`{3,}|~{3,})/).exec(line)?.[1];
  if(marker&&(!fence||marker[0]===fence[0]&&marker.length>=fence.length)){fence=fence?null:marker;return;}
  if(!fence)out.push({line,number:index+1});
 });
 return out;
}

/** Table body rows (header and separator excluded) and headings of a Markdown text. */
function parse(text){
 const rows=[],headings=[];let block=[];
 const flush=()=>{
  if(block.length>=2&&/^\|?\s*:?-{3,}/.test(block[1].line.trim()))for(const row of block.slice(2))rows.push({cells:cells(row.line),number:row.number});
  block=[];
 };
 for(const entry of structural(text)){
  if(entry.line.trim().startsWith('|')){block.push(entry);continue;}
  flush();
  const heading=/^#{1,6}\s+(.*)$/.exec(entry.line);
  if(heading)headings.push({text:heading[1].trim(),number:entry.number});
 }
 flush();
 return {rows,headings};
}

/** Read the placement table ("## 置き場の表") of the user's guide. */
export function placementTable(text){
 const lines=text.split(/\r?\n/),start=lines.findIndex(line=>/^##\s+置き場の表\s*$/.test(line));
 if(start<0)throw Error('Placement table heading "## 置き場の表" not found');
 const after=lines.slice(start+1),first=after.findIndex(line=>line.trim().startsWith('|'));
 if(first<0)throw Error('Placement table not found under "## 置き場の表"');
 const table=[];for(const line of after.slice(first)){if(!line.trim().startsWith('|'))break;table.push(line);}
 if(table.length<3||JSON.stringify(cells(table[0]))!==JSON.stringify(HEADER))throw Error(`Placement table header must be: | ${HEADER.join(' | ')} |`);
 return table.slice(2).map(line=>{
  const [kind,canonicalCell,idCell]=cells(line),canonical=/`([^`]+)`/.exec(canonicalCell??'')?.[1];
  if(!kind||!canonical||idCell===undefined)throw Error(`Unreadable placement table row: ${line}`);
  const prefixes=idCell==='-'?[]:idCell.split('/').map(id=>id.trim());
  if(prefixes.some(id=>!/^[A-Z][A-Z0-9]*$/.test(id)))throw Error(`Unreadable ID prefix in placement table row: ${line}`);
  return {kind,canonical:path.posix.normalize(canonical.normalize('NFC')),prefixes};
 });
}

function listMarkdown(root){
 const files=[];
 const walk=relative=>{
  for(const entry of fs.readdirSync(path.join(root,relative),{withFileTypes:true}).sort((a,b)=>a.name.localeCompare(b.name))){
   if(entry.name.startsWith('.')||entry.isSymbolicLink())continue;
   const child=relative?`${relative}/${entry.name.normalize('NFC')}`:entry.name.normalize('NFC');
   if(entry.isDirectory())walk(child);
   else if(entry.isFile()&&entry.name.endsWith('.md')){files.push(child);if(files.length>MAX_FILES)throw Error(`More than ${MAX_FILES} Markdown files under ${root}`);}
  }
 };
 walk('');
 return files;
}

/** A canonical path matches itself; a "...テンプレート.md" canonical also matches its numbered copies (01_FN-001_名称.md). */
function matches(canonical,file){
 if(file===canonical)return true;
 const base=path.posix.basename(canonical),number=/^(\d+)_.*テンプレート\.md$/.exec(base)?.[1];
 return number!==undefined&&path.posix.dirname(file)===path.posix.dirname(canonical)&&path.posix.basename(file).startsWith(`${number}_`);
}

function idPattern(prefixes){
 const names=[...prefixes].sort((a,b)=>b.length-a.length).join('|');
 return new RegExp(`(?<![A-Za-z0-9_-])(?:${names})-[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*(?![A-Za-z0-9_])`,'g');
}

function normalizeValue(cell){return cell.normalize('NFKC').replace(/\s+/g,' ').trim();}
function isValue(cell,pattern){
 const value=normalizeValue(cell);
 const length=[...value.replace(/\s/g,'')].length;
 if(length<(/\d/.test(value)?MIN_DIGIT:MIN_TEXT))return false;
 pattern.lastIndex=0;if(pattern.test(value))return false;
 return !/\{[^}]*\}|\[[^\]]*\]\([^)]*\)|`/.test(value);
}

/** Check a spec directory (holding the guide and details/); returns findings without changing any file. */
export function checkSpecs(specsDirectory,{table}={}){
 const specs=fs.realpathSync(specsDirectory),details=path.join(specs,'details');
 if(!fs.statSync(details,{throwIfNoEntry:false})?.isDirectory())throw Error(`details/ directory not found: ${details}`);
 const tableFile=table===undefined?path.join(specs,'00_利用案内.md'):path.resolve(table);
 const rows=placementTable(readText(tableFile));
 const prefixes=new Set(rows.flatMap(row=>row.prefixes));
 if(!prefixes.size)throw Error('Placement table names no ID prefix');
 const pattern=idPattern(prefixes),byLength=[...prefixes].sort((a,b)=>b.length-a.length);
 const idPrefix=id=>byLength.find(prefix=>id.startsWith(`${prefix}-`));
 const canonicalOf=prefix=>rows.filter(row=>row.prefixes.includes(prefix)).map(row=>row.canonical);
 const isCanonical=(prefix,file)=>canonicalOf(prefix).some(canonical=>matches(canonical,file));
 const shown=file=>`details/${file}`;
 const docs=listMarkdown(details).map(file=>({file,text:readText(path.join(details,file))}));
 const parsed=new Map(docs.map(doc=>[doc.file,parse(doc.text)]));
 const ids=text=>{pattern.lastIndex=0;return [...text.matchAll(pattern)].map(match=>match[0]);};

 // 1. Definitions: first cell of a table row, or first word of a heading, in a canonical document of the kind.
 const defined=new Set();
 for(const [file,{rows:tableRows,headings}] of parsed){
  const candidates=[...tableRows.map(row=>row.cells[0]??''),...headings.map(heading=>heading.text.split(/\s+/)[0])];
  for(const candidate of candidates){const id=ids(candidate);if(id.length===1&&id[0]===candidate&&isCanonical(idPrefix(candidate),file))defined.add(candidate);}
 }
 // The quality-warranty documents are the canonical documents of the WAR kind (#1828); none means nothing to check.
 const warranty=prefixes.has('WAR')?docs.filter(doc=>isCanonical('WAR',doc.file)):[];
 const brokenReferences=[];
 for(const doc of warranty){
  for(const {line,number} of structural(doc.text))for(const id of ids(line)){
   if(!defined.has(id))brokenReferences.push({file:shown(doc.file),line:number,id,canonical:canonicalOf(idPrefix(id)).map(shown)});
  }
 }

 // 2. The same value written in rows of two or more documents that name the same ID.
 const occurrences=new Map();
 for(const [file,{rows:tableRows}] of parsed)for(const row of tableRows){
  const rowIds=new Set(row.cells.flatMap(ids));
  // The first cell is the row's key (an ID, or a label such as 観点 that another table keys by the same words), not a value.
  for(const cell of row.cells.slice(1)){
   if(!isValue(cell,pattern))continue;
   for(const id of rowIds){
    const key=JSON.stringify([id,normalizeValue(cell)]);
    if(!occurrences.has(key))occurrences.set(key,[]);
    const places=occurrences.get(key);if(!places.some(place=>place.file===file&&place.line===row.number))places.push({file,line:row.number});
   }
  }
 }
 // One finding per value and set of places, listing every ID the rows share (a row naming REQ and AC is one finding).
 const findings=new Map();
 for(const [key,places] of occurrences){
  const [id,value]=JSON.parse(key),files=new Set(places.map(place=>place.file));
  if(files.size<2||[...files].every(file=>isCanonical(idPrefix(id),file)))continue;
  const locations=places.map(place=>({file:shown(place.file),line:place.line})),group=JSON.stringify([value,locations]);
  if(!findings.has(group))findings.set(group,{ids:[],value,locations,canonical:[]});
  const finding=findings.get(group);finding.ids.push(id);
  for(const canonical of canonicalOf(idPrefix(id)).map(shown))if(!finding.canonical.includes(canonical))finding.canonical.push(canonical);
 }
 const duplicates=[...findings.values()];
 return {schema:'asc-spec-check/v1',specs,table:tableFile,warranty:warranty.map(doc=>shown(doc.file)),passed:!brokenReferences.length&&!duplicates.length,brokenReferences,duplicates,writes:false};
}

/*
 * `spec-check --hook` (#2097): a Claude Code PostToolUse hook (Edit|Write|MultiEdit). After an edit of a spec file (a
 * Markdown file under details/, or the guide 00_利用案内.md, of a directory whose guide has the placement table), it runs
 * checkSpecs and tells the agent, through additionalContext, the findings whose places include the edited file (all of
 * them when the guide was edited), with the other places. The fact and the judgement it leaves to the agent and the user
 * are written apart. It never blocks. Every other edit, a failure or a broken input prints nothing and exits 0 (fail open).
 * The spec directory is searched upward from the edited file, never above the project directory.
 */
const GUIDE='00_利用案内.md',HOOK_TOOLS=new Set(['Edit','Write','MultiEdit']),HOOK_INPUT_BYTES=8*1024*1024,MAX_REPORTED=20;

/** The spec directory of an edited file inside root, with the file's path in it; null for any other file. */
export function specDirectoryOf(file,root){
 if(typeof file!=='string'||!file.endsWith('.md')||typeof root!=='string'||!path.isAbsolute(root))return null;
 const top=fs.realpathSync(root),real=fs.realpathSync(path.resolve(top,file));
 const inside=dir=>dir===top||dir.startsWith(top.endsWith(path.sep)?top:top+path.sep);
 // ASC's own distributed copy of the spec templates (at any depth, e.g. packages/app/.agent-skill-chain/) is not the
 // user's specs (edit-context skips ASC files too).
 if(!inside(real)||path.relative(top,real).split(path.sep).includes('.agent-skill-chain'))return null;
 for(let dir=path.dirname(real);inside(dir);dir=path.dirname(dir)){
  const edited=path.relative(dir,real).split(path.sep).join('/').normalize('NFC');
  if((edited===GUIDE||edited.startsWith('details/'))&&fs.statSync(path.join(dir,'details'),{throwIfNoEntry:false})?.isDirectory()){
   const guide=path.join(dir,GUIDE);
   if(fs.statSync(guide,{throwIfNoEntry:false})?.isFile()&&/^##\s+置き場の表\s*$/m.test(readText(guide)))return {specs:dir,edited};
  }
  if(dir===top)break;
 }
 return null;
}

/** A POSIX shell single-quoted word: no expansion of $, backquotes or quotes inside. */
const shellQuote=text=>`'${text.replaceAll("'","'\\''")}'`;

/** The additionalContext text for the findings that concern the edited file; null when there are none. */
export function hookMessage(result,edited,shownSpecs){
 const all=edited===GUIDE,mine=location=>all||location.file===edited;
 const mark=location=>`${location.file}:${location.line}${location.file===edited?'（編集したファイル）':''}`;
 // A broken reference also concerns the canonical document that should define the ID (an edit that removed it).
 const inDetails=file=>file.startsWith('details/')?file.slice('details/'.length):null,editedDetail=inDetails(edited);
 const defines=r=>editedDetail!==null&&r.canonical.some(c=>inDetails(c)!==null&&matches(inDetails(c),editedDetail));
 const duplicates=result.duplicates.filter(d=>d.locations.some(mine)),broken=result.brokenReferences.filter(r=>mine(r)||defines(r));
 const lines=[
  ...duplicates.map(d=>`- 二重記載: ID ${d.ids.join('・')}の値「${d.value}」が${d.locations.length}か所にある: ${d.locations.map(mark).join('、')}。置き場の表の正本: ${d.canonical.join('、')||'なし'}。`),
  ...broken.map(r=>`- 参照切れ: ${mark(r)}が参照するID ${r.id}が、正本（${r.canonical.join('、')||'置き場の表に無い'}）に定義されていない。`)
 ];
 if(!lines.length)return null;
 const rest=lines.length>MAX_REPORTED?[`- ほか${lines.length-MAX_REPORTED}件。`]:[];
 return [
  `ASC spec-check: 編集した${shownSpecs}/${edited}について、仕様書の機械検査で次を検出した（仕様書は書き換えていない）。`,
  '検出した事実:',...lines.slice(0,MAX_REPORTED),...rest,
  `判断が要ること（Agentと利用者が決める）: ${[...(duplicates.length?['二重記載は、どちらを正本に残し、他を参照に置き換えるかは判断が要る。']:[]),...(broken.length?['参照切れは、正本に定義を足すか、参照を直すかを決める。']:[])].join('')}`,
  `全件はproject directoryで node .agent-skill-chain/bin/asc.mjs spec-check ${shellQuote(shownSpecs)} を実行すると見られる。`
 ].join('\n');
}

/** The whole hook output for one PostToolUse input; null prints nothing. */
export function specCheckHookOutput(input,{projectDir=process.env.CLAUDE_PROJECT_DIR}={}){
 if(!HOOK_TOOLS.has(input?.tool_name))return null;
 const file=input.tool_input?.file_path;
 if(typeof file!=='string'||!file.endsWith('.md'))return null;
 const root=typeof projectDir==='string'&&path.isAbsolute(projectDir)?projectDir:input.cwd;
 if(typeof root!=='string'||!path.isAbsolute(root))return null;
 const found=specDirectoryOf(path.isAbsolute(file)?file:path.resolve(input.cwd??root,file),root);
 if(!found)return null;
 const shownSpecs=path.relative(fs.realpathSync(root),found.specs).split(path.sep).join('/')||'.';
 const text=hookMessage(checkSpecs(found.specs),found.edited,shownSpecs);
 return text&&JSON.stringify({hookSpecificOutput:{hookEventName:'PostToolUse',additionalContext:text}});
}

/** The CLI entry (bin/asc-v05.mjs and the project launcher's in-process path): never fails, never blocks. */
export async function runSpecCheckHook(stream=process.stdin,{write=s=>process.stdout.write(s),projectDir=process.env.CLAUDE_PROJECT_DIR}={}){
 try{
  const raw=await readHookInput(stream,{timeoutMs:LATE_INPUT_WAIT_MS,maxBytes:HOOK_INPUT_BYTES,untilJson:true});
  const output=specCheckHookOutput(JSON.parse(raw),{projectDir});
  if(output)write(`${output}\n`);
 }catch{/* fail open: a failed check never stops or interrupts the edit */}
 finally{process.exitCode=0;}
}
