#!/usr/bin/env node
// #2003 E: the evaluation index is built from the records, never committed. Each record keeps its own one-line
// conclusion on the first line of its index file (a directory's README.md, or the record itself when it is a .md file):
//   <!-- evidence-summary: <conclusion> -->
// Relative links in the conclusion are written from docs/evidence/, where the index is read. A new record therefore
// changes no shared file. `node scripts/evidence-index.mjs` prints the index; test/test_evidence_index.mjs checks
// every record with the same functions.
import fs from 'node:fs';import path from 'node:path';import {fileURLToPath} from 'node:url';

export const MARKER=/^<!-- evidence-summary: (.*) -->$/;
// docs/evidence/: every entry except the README and dotfiles, including ones that are not evaluation records
// (shared-harness), whose conclusion says so. v05/evaluation/: directories and .md files; its .mjs/.json files are
// evaluation code and data, not records.
export const SOURCES=[
 {dir:'docs/evidence',link:'',include:name=>name!=='README.md'&&!name.startsWith('.')},
 {dir:'v05/evaluation',link:'../../v05/evaluation/',include:(name,isDir)=>!name.startsWith('.')&&(isDir||name.endsWith('.md'))},
];
const LINK_BASE='docs/evidence';

/** The conclusion of one index file, or the reason it is missing or malformed. */
export function summaryOf(root,file){
 if(!fs.existsSync(file))return {error:`${path.basename(file)}が無い`};
 const first=fs.readFileSync(file,'utf8').split('\n')[0].replace(/\r$/,'');
 const text=MARKER.exec(first)?.[1];
 if(text===undefined)return {error:'1行目が<!-- evidence-summary: … -->でない'};
 if(text.trim()==='')return {error:'結論が空'};
 if(text!==text.trim())return {error:'結論の前後に空白がある'};
 if(/-->|<!--/.test(text))return {error:'結論に-->または<!--がある'};
 if(/(^|[^\\])\|/.test(text))return {error:'結論に表を壊す|がある（\\|と書く）'};
 const broken=[...text.matchAll(/\]\(([^)\s]+)\)/g)].map(m=>m[1])
  .filter(target=>!/^[a-z][a-z0-9+.-]*:/i.test(target)&&!target.startsWith('#'))
  .filter(target=>!fs.existsSync(path.join(root,LINK_BASE,decodeURIComponent(target.replace(/#.*$/,'')))));
 if(broken.length)return {error:`docs/evidence/から辿れないリンク：${broken.join(', ')}`};
 return {summary:text};
}

/** Every record under the sources, sorted by name within each source. Throws nothing; problems are in `error`. */
export function collect(root=fileURLToPath(new URL('..',import.meta.url))){
 return SOURCES.map(source=>{
  const dir=path.join(root,source.dir);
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

export function render(sources){
 const table=records=>['| 記録 | 結論 |','| --- | --- |',...records.filter(r=>r.summary!==undefined).map(r=>`| [${r.name}](${r.link}) | ${r.summary} |`)].join('\n');
 return sources.map(({dir,records})=>`\`${dir}/\`の評価記録：\n\n${table(records)}\n`).join('\n');
}

if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const sources=collect();const errors=sources.flatMap(s=>s.records.filter(r=>r.error).map(r=>`${r.path}: ${r.error}`));
 process.stdout.write(render(sources));
 if(errors.length){process.stderr.write(`結論の1行が無い・書式違反の記録：\n${errors.join('\n')}\n`);process.exitCode=1;}
}
