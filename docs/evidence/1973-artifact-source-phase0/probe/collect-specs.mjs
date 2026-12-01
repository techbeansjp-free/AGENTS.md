// #1973 Phase 0: read-only inventory of the spec templates (no model call, nothing written except stdout).
// Usage: node docs/evidence/1973-artifact-source-phase0/probe/collect-specs.mjs <repo-root> [--placement]
// Default: one TSV row per template file under v05/templates/specs/details (path, bytes, mermaid diagram kinds,
// table header rows, placeholder ID prefixes, lines mentioning generation). --placement: the placement table rows,
// parsed by the same function as spec-check (#1830), so the inventory and the checker read the table identically.
import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';

const root=path.resolve(process.argv[2]??'.');
const specs=path.join(root,'v05/templates/specs');
const {cells,placementTable}=await import(pathToFileURL(path.join(root,'src/spec-check.mjs')).href);
const clean=value=>String(value).replace(/[\t\r\n]+/g,' ');

if(process.argv.includes('--placement')){
 const rows=placementTable(fs.readFileSync(path.join(specs,'00_利用案内.md'),'utf8'));
 console.log(['no','kind','canonical','prefixes'].join('\t'));
 rows.forEach((row,index)=>console.log([index+1,row.kind,row.canonical,row.prefixes.join('/')||'-'].map(clean).join('\t')));
 process.exit(0);
}

const files=[];
const walk=directory=>{
 for(const entry of fs.readdirSync(directory,{withFileTypes:true}).sort((a,b)=>a.name.localeCompare(b.name))){
  const full=path.join(directory,entry.name);
  if(entry.isDirectory())walk(full);else if(entry.isFile()&&entry.name.endsWith('.md'))files.push(full);
 }
};
walk(path.join(specs,'details'));

console.log(['path','bytes','mermaid','tableHeaders','idPrefixes','generationLines'].join('\t'));
for(const file of files){
 const text=fs.readFileSync(file,'utf8'),lines=text.split(/\r?\n/);
 const mermaid=[],headers=[],generation=[];
 let fence=null;
 lines.forEach((line,index)=>{
  const marker=/^\s*(`{3,})(\S*)/.exec(line);
  if(marker){
   if(!fence){fence=marker[2]||'text';if(fence==='mermaid'){const kind=lines[index+1]?.trim().split(/\s+/)[0];if(kind)mermaid.push(kind);}}
   else fence=null;
   return;
  }
  if(fence)return;
  if(line.trim().startsWith('|')&&/^\|?\s*:?-{3,}/.test(lines[index+1]?.trim()??''))headers.push(cells(line).join(' | '));
  if(/生成|自動|generat/i.test(line))generation.push(index+1);
 });
 const prefixes=[...new Set([...text.matchAll(/\b([A-Z]{2,5})-(?:\d{3}|XXX|\.\.\.|\{)/g)].map(match=>match[1]))].sort();
 console.log([path.relative(specs,file).normalize('NFC'),Buffer.byteLength(text),mermaid.join(',')||'-',headers.join(' ; ')||'-',prefixes.join(',')||'-',generation.join(',')||'-'].map(clean).join('\t'));
}
