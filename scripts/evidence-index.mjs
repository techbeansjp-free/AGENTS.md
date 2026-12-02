#!/usr/bin/env node
// #2003 E: the evaluation index is built from the records, never committed. Each record keeps its own one-line
// conclusion on the first line of its index file (a directory's README.md, or the record itself when it is a .md file):
//   <!-- evidence-summary: <conclusion> -->
// Relative links in the conclusion are written from docs/evidence/, where the index is read. A new record therefore
// changes no shared file. `node scripts/evidence-index.mjs [root]` prints the index; test/test_evidence_index.mjs checks
// every record with the same functions.
import fs from 'node:fs';import path from 'node:path';import {fileURLToPath} from 'node:url';

export const MARKER=/^<!-- evidence-summary: (.*) -->$/;
// docs/evidence/: every entry except the README and dotfiles, including ones that are not evaluation records
// (shared-harness), whose conclusion says so. v05/evaluation/: every entry except dotfiles and the evaluation code and
// data (.mjs, .json). In both, an entry that is neither a directory nor a .md file is reported, not skipped.
export const SOURCES=[
 {dir:'docs/evidence',link:'',include:name=>name!=='README.md'&&!name.startsWith('.')},
 {dir:'v05/evaluation',link:'../../v05/evaluation/',include:(name,isDir)=>!name.startsWith('.')&&(isDir||!/\.(mjs|json)$/.test(name))},
];
const LINK_BASE='docs/evidence';
// Only the inline form [text](target) is allowed, without a title or angle brackets, so every link can be checked.
const INLINE_LINK=/\]\(([^()\s<>"]+)\)/g;

/** Whether `text` has a `|` that is not escaped (an odd number of backslashes escapes it). */
function unescapedPipe(text){
 for(let i=0;i<text.length;i++){if(text[i]!=='|')continue;let n=0;while(n<i&&text[i-1-n]==='\\')n++;if(n%2===0)return true;}
 return false;
}

/** The conclusion of one index file, or the reason it is missing or malformed. */
export function summaryOf(root,file){
 if(!fs.existsSync(file))return {error:`${path.basename(file)}が無い`};
 if(!fs.statSync(file).isFile())return {error:`${path.basename(file)}がfileでない`};
 const first=fs.readFileSync(file,'utf8').split('\n')[0].replace(/\r$/,'');
 const text=MARKER.exec(first)?.[1];
 if(text===undefined)return {error:'1行目が<!-- evidence-summary: … -->でない'};
 if(text.trim()==='')return {error:'結論が空'};
 if(text!==text.trim())return {error:'結論の前後に空白がある'};
 if(/-->|<!--/.test(text))return {error:'結論に-->または<!--がある'};
 if(unescapedPipe(text))return {error:'結論に表を壊す|がある（\\|と書く）'};
 const targets=[...text.matchAll(INLINE_LINK)].map(m=>m[1]);
 if(text.split('](').length-1!==targets.length||/\]\[/.test(text))return {error:'[文](path)の形でないリンクがある（題名・山括弧・参照形式・括弧を含むURLは使わない）'};
 const broken=targets.filter(target=>!/^[a-z][a-z0-9+.-]*:/i.test(target)&&!target.startsWith('#')).filter(target=>{
  let rel;try{rel=decodeURIComponent(target.replace(/#.*$/,''));}catch{return true;}
  return !fs.existsSync(path.join(root,LINK_BASE,rel));
 });
 if(broken.length)return {error:`docs/evidence/から辿れないリンク：${broken.join(', ')}`};
 return {summary:text};
}

/** Every record under the sources, sorted by name within each source. A source that is missing has `error`. */
export function collect(root=fileURLToPath(new URL('..',import.meta.url))){
 return SOURCES.map(source=>{
  const dir=path.join(root,source.dir);
  if(!fs.existsSync(dir))return {dir:source.dir,records:[],error:'directoryが無い'};
  const records=fs.readdirSync(dir,{withFileTypes:true})
   .filter(entry=>source.include(entry.name,entry.isDirectory()))
   .map(entry=>entry.name).sort()
   .map(name=>{
    const isDir=fs.statSync(path.join(dir,name)).isDirectory();
    const link=`${source.link}${name}${isDir?'/':''}`;
    const result=isDir?summaryOf(root,path.join(dir,name,'README.md'))
     :name.endsWith('.md')?summaryOf(root,path.join(dir,name)):{error:'.mdでないfile（directoryに入れてREADME.mdを置く）'};
    return {name,path:`${source.dir}/${name}`,link,...result};
   });
  return {dir:source.dir,records};
 });
}

/** Every problem as `path: reason`. A source without records is a problem: an empty walk is not a pass. */
export function problems(sources){
 return sources.flatMap(s=>[
  ...(s.error?[`${s.dir}: ${s.error}`]:s.records.length===0?[`${s.dir}: 記録が0件`]:[]),
  ...s.records.filter(r=>r.error).map(r=>`${r.path}: ${r.error}`),
 ]);
}

export function render(sources){
 const table=records=>['| 記録 | 結論 |','| --- | --- |',...records.filter(r=>r.summary!==undefined).map(r=>`| [${r.name}](${r.link}) | ${r.summary} |`)].join('\n');
 return sources.map(({dir,records})=>`\`${dir}/\`の評価記録：\n\n${table(records)}\n`).join('\n');
}

if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 // Optional argument: the repository root to read (default: this checkout).
 const sources=collect(process.argv[2]?path.resolve(process.argv[2]):undefined);const errors=problems(sources);
 process.stdout.write(render(sources));
 if(errors.length){process.stderr.write(`結論の1行が無い・書式違反の記録：\n${errors.join('\n')}\n`);process.exitCode=1;}
}
