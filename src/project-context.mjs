/** Discover owner context without loading rule bodies into Agent output. */
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
function name(value){
 if(typeof value!=='string'||!value||value.includes('\\')||value.includes('\0')||path.posix.isAbsolute(value)||/^[A-Za-z]:/.test(value)||value.split('/').some(p=>!p||p==='.'||p==='..'))throw Error('Project context requires project-relative paths');
 return value;
}
function read(root,relative,optional=false,contents=false){
 let current=root;
 for(const part of name(relative).split('/')){
  current=path.join(current,part);let st;
  try{st=fs.lstatSync(current);}catch(e){if((e.code==='ENOENT'||e.code==='ENOTDIR')&&optional)return null;throw e;}
  if(st.isSymbolicLink())throw Error('Project context must not traverse symlinks: '+relative);
 }
 const fd=fs.openSync(current,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK);
 try{
  if(!fs.fstatSync(fd).isFile())throw Error('Project context must be a file: '+relative);
  if(contents)return fs.readFileSync(fd);
  const hash=createHash('sha256'),buffer=Buffer.alloc(65536);let bytes=0,count;
  while((count=fs.readSync(fd,buffer,0,buffer.length,null))>0){hash.update(buffer.subarray(0,count));bytes+=count;}
  return {sha256:hash.digest('hex'),bytes};
 }finally{fs.closeSync(fd);}
}
// A directory named with one trailing slash on a changed path is the same path (#1882). Strip at most one slash:
// '/', 'a//' and 'a//b/' still reach name() as absolute or with an empty segment, so the checks stay as strict.
// Manifest path and appliesTo values are validated unchanged.
// #2179: an install registered for Claude Code whose CLAUDE.md has no v2 read trigger block (the one that imports the ASC
// entry) loads the entry through Skill(asc) in every session; the next step is named here. Nothing when --apply would do
// nothing: a declined read trigger or upgrade, an adopted or present block the owner removed (never added again), another Host, or
// a record that cannot be read. A v1 block that --apply cannot replace (edited, by hand) gets the manual step.
export function coreImportNotice(root){
 try{
  const bytes=read(root,'.agent-skill-chain/distribution.json',true,true);if(!bytes)return null;
  const record=JSON.parse(bytes),trigger=record.readTrigger??{};
  if(!Array.isArray(record.registeredHosts)||!record.registeredHosts.includes('.claude')||trigger.declined===true||trigger.upgradeDeclined===true)return null;
  const text=read(root,'CLAUDE.md',true,true)?.toString()??'';
  if(text.includes('<!-- asc:read-trigger v2 -->'))return null;
  // A block adopted or recorded as present and then removed by the owner is never added again.
  if(((Array.isArray(trigger.adopted)&&trigger.adopted.length)||trigger.present===true)&&!text.includes('<!-- asc:read-trigger v1 -->'))return null;
  return 'CLAUDE.md does not import the ASC entry (no asc:read-trigger v2 block); sessions load it through Skill(asc). Next step: project-assets <project-directory> --apply with this release (it replaces an unedited v1 block; an edited one is shown as readTrigger.upgradeManual to replace by hand).';
 }catch{return null;}
}
const changedPath=value=>name(typeof value==='string'&&value.length>1&&value.endsWith('/')&&!value.endsWith('//')?value.slice(0,-1):value);
export function projectContext(root,paths=[]){
 if(!Array.isArray(paths))throw Error('Expected changed paths');paths=paths.map(changedPath);
 const manifest='.agent-skill-chain/project/context.json',bytes=read(root,manifest,true,true);
 const rules=new Map(),observed=new Map();
 const add=(p,scope=[],optional=false)=>{
  name(p);if(!Array.isArray(scope))throw Error('Expected appliesTo path prefixes');scope.forEach(name);
  const selected=!paths.length||!scope.length||paths.some(changed=>scope.some(prefix=>changed===prefix||changed.startsWith(prefix+'/')));
  if(!selected)return;
  // Cache only this invocation; required references must still reject missing files.
  // Existing files have identical content regardless of optional/required discovery.
  // Retry a missing optional lookup when the manifest makes that reference required.
  if(!observed.has(p)||(observed.get(p)===null&&!optional))observed.set(p,read(root,p,optional));
  const body=observed.get(p);if(body!==null)rules.set(p,{path:p,...body});
 };
 for(const p of ['AGENTS.md','CLAUDE.md','.agent-skill-chain/project/00_利用案内.md'])add(p,[],true);
 for(const changed of paths){
  const parts=changed.split('/');parts.pop();
  for(let i=1;i<=parts.length;i++)for(const file of ['AGENTS.md','CLAUDE.md'])add(parts.slice(0,i).join('/')+'/'+file,[],true);
 }
 if(bytes){
  const config=JSON.parse(bytes);
  if(config.schema!=='asc-project-context/v1'||!Array.isArray(config.rules)||Object.keys(config).some(k=>!['schema','rules'].includes(k)))throw Error('Unsupported project context manifest');
  for(const rule of config.rules){
   if(!rule||Object.keys(rule).some(k=>!['path','appliesTo'].includes(k)))throw Error('Invalid project context rule');
   add(rule.path,rule.appliesTo??[]);
  }
 }
 // Legacy configuration is an input to interpret, not an automatically executed policy engine.
 const legacy='.agent-skill-chain/project-policy.json';add(legacy,[],true);const old=observed.get(legacy);
 const projectDir=path.join(root,'.agent-skill-chain/project');
 const references=[...rules.values()];
 return {schema:'asc-project-context-selection/v1',selection:paths.length?'path-prefix':'all-manifest-scopes',paths,
  ...(bytes?{manifest:{path:manifest,sha256:digest(bytes)}}:{}),references,
  digest:digest(JSON.stringify({manifest:bytes?digest(bytes):null,paths,references})),
  notices:[...(!paths.length?['Nested AGENTS.md/CLAUDE.md are not scanned; rerun start --path for every intended and actual changed path before implementation and final review.']:[]),...(old?['Legacy project-policy.json requires Host interpretation; no automatic v0.4 policy execution or permission grant.']:[]),
   ...(!bytes&&fs.existsSync(projectDir)?['Project rules directory exists without context.json; read its index or identify applicable rules before implementation.']:[]),
   ...[coreImportNotice(root)].filter(Boolean)],
  authority:'Project context does not grant permissions. Host must read applicable rules, resolve conflicts and pass the same references to independent review; selection is not semantic compliance.',
 };
}
