/** Maintainer-only (run `node scripts/distribution-size.mjs [--base <ref>] [--markdown]`): measures the size of the files package.json `files` distributes, optionally against a git ref.
 * Visibility only: it never fails on growth (SKILL.md has its own cap test). Not itself distributed. */
import fs from 'node:fs';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const ENTRY='skills/asc/SKILL.md',USAGE='v05/USAGE.md';
const git=(root,args)=>execFileSync('git',args,{cwd:root,maxBuffer:256*1024*1024});

// A source lists the distributed files and reads their bytes: the working tree, or a git ref.
function workingTree(root){
 const walk=dir=>fs.readdirSync(path.join(root,dir),{withFileTypes:true}).flatMap(e=>{
  const rel=`${dir}/${e.name}`;return e.isDirectory()?walk(rel):e.isFile()?[rel]:[];
 });
 return {
  manifest:()=>JSON.parse(fs.readFileSync(path.join(root,'package.json'),'utf8')),
  isDirectory:name=>fs.existsSync(path.join(root,name))&&fs.statSync(path.join(root,name)).isDirectory(),
  list:name=>walk(name),
  size:name=>fs.existsSync(path.join(root,name))?fs.statSync(path.join(root,name)).size:null,
 };
}
function gitRef(root,ref){
 const tree=new Map(); // path -> bytes, from one ls-tree call
 const out=git(root,['ls-tree','-r','-l','-z',ref]).toString('utf8');
 for(const row of out.split('\0').filter(Boolean)){
  const tab=row.indexOf('\t'),meta=row.slice(0,tab).trim().split(/\s+/);
  if(meta[1]==='blob')tree.set(row.slice(tab+1),Number(meta[3]));
 }
 return {
  manifest:()=>JSON.parse(git(root,['show',`${ref}:package.json`]).toString('utf8')),
  isDirectory:name=>[...tree.keys()].some(file=>file.startsWith(name+'/')),
  list:name=>[...tree.keys()].filter(file=>file.startsWith(name+'/')),
  size:name=>tree.has(name)?tree.get(name):null,
 };
}

export function measure(source){
 const files=(source.manifest().files??[]).map(name=>path.posix.normalize(name).replace(/^\.\//,'').replace(/\/+$/,'')),paths=new Set();
 for(const name of files){
  if(source.isDirectory(name))source.list(name).forEach(file=>paths.add(file));else paths.add(name);
 }
 const sizes=new Map();
 for(const name of paths){const bytes=source.size(name);if(bytes!==null)sizes.set(name,bytes);}
 const sum=pick=>[...sizes].filter(([name])=>pick(name)).reduce((total,[,bytes])=>total+bytes,0);
 const skillSet=name=>name===ENTRY||(name.startsWith('skills/asc/references/')&&name.endsWith('.md'));
 return {
  files:sizes.size,
  total:sum(()=>true),
  markdown:sum(name=>name.endsWith('.md')),
  entry:sizes.get(ENTRY)??0,
  skill:sum(skillSet),
  usage:sizes.get(USAGE)??0,
 };
}
export const LABELS=[
 ['total','配布物の全体'],['markdown','Markdown合計'],['entry',`常に読む入口 ${ENTRY}`],
 ['skill','asc Skill一式 (SKILL.md + references/*.md)'],['usage',USAGE],
];
const fmt=n=>n.toLocaleString('en-US');
const signed=n=>(n>0?'+':n<0?'-':'')+fmt(Math.abs(n));

export function render({head,base,baseRef,markdown}){
 const rows=LABELS.map(([key,label])=>({label,head:head[key],base:base?.[key],delta:base?head[key]-base[key]:undefined}));
 if(markdown){
  const lines=['### 配布物の大きさ (bytes)','',base?`| 対象 | HEAD | base (${baseRef}) | 差 |`:'| 対象 | HEAD |',base?'|---|---:|---:|---:|':'|---|---:|'];
  for(const r of rows)lines.push(base?`| ${r.label} | ${fmt(r.head)} | ${fmt(r.base)} | ${signed(r.delta)} |`:`| ${r.label} | ${fmt(r.head)} |`);
  lines.push('',`配布ファイル数: ${head.files}`+(base?` (base ${base.files})`:''),'','増減の表示のみで、この段階では失敗させない。');
  return lines.join('\n')+'\n';
 }
 const lines=[`files: ${head.files}`+(base?` (base ${base.files})`:'')];
 for(const r of rows)lines.push(`${r.label}: ${fmt(r.head)}`+(base?` (base ${fmt(r.base)}, ${signed(r.delta)})`:''));
 return lines.join('\n')+'\n';
}

function main(argv){
 let baseRef,markdown=false,notice=false,root=process.cwd();
 for(let i=0;i<argv.length;i++){
  if(argv[i]==='--base')baseRef=argv[++i];
  else if(argv[i]==='--markdown')markdown=true;
  else if(argv[i]==='--notice')notice=true;
  else if(argv[i]==='--root')root=path.resolve(argv[++i]);
  else throw Error(`Unknown argument: ${argv[i]}`);
 }
 const head=measure(workingTree(root));
 let base;
 if(baseRef){
  try{base=measure(gitRef(root,baseRef));}
  catch(error){process.stderr.write(`base ${baseRef} could not be measured; HEAD only: ${error.message.split('\n')[0]}\n`);baseRef=undefined;}
 }
 process.stdout.write(render({head,base,baseRef,markdown}));
 if(notice&&base){
  const grown=LABELS.filter(([key])=>head[key]>base[key]).map(([key,label])=>`${label} ${signed(head[key]-base[key])}`);
  if(grown.length)process.stderr.write(`::notice title=配布物の大きさ::${grown.join(', ')} bytes (base ${baseRef})\n`);
 }
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))main(process.argv.slice(2));
