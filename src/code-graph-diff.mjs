// The 「コードグラフの差」 section of review-run's request: the code graph of the base and of HEAD, made by the project's
// own extractors, and what differs between them. A Reviewer has read-only tools and cannot ask the code graph itself, so
// the difference is written into the request. It stops nothing: when it cannot be made, the reason is said, marked 未確認
// (never "no difference"). The base is checked out clean, without the packages the project installed: when the base and
// the work tree declare the same dependencies (package.json and the lockfiles), the base's extractor resolves them from
// the work tree's node_modules (linked, nothing installed or fetched); when they differ, or when an installed package is a
// link to the project's own files this change touched (a workspace package), the base side is 未確認. A project without .agent-skill-chain/code-graph.json (at the base and at HEAD) has no section, and
// node:sqlite is never loaded for it: the code graph's modules are imported only after a configuration is found.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {cleanCheckout} from './clean-checkout.mjs';
import {ISOLATED_GIT_ARGS,isolatedGitEnv} from './source-limits.mjs';

export const CODE_GRAPH_CONFIG='.agent-skill-chain/code-graph.json';
export const CODE_GRAPH_HEADING='## コードグラフの差（ASCがbaseとHEADでプロジェクトの抽出器を動かし、比べた。止めない）';
export const CODE_GRAPH_RECHECK_HEADING='### コードグラフの差';
/** The most items listed; the rest are counted in one line, the lowest in priority left out first. */
export const DIFF_MAX=60;
const ITEM_MAX=300;

const compare=(a,b)=>a<b?-1:a>b?1:0;
const key=value=>JSON.stringify(value);
const sorted=value=>{
 if(Array.isArray(value))return value.map(sorted);
 if(value===null||typeof value!=='object')return value;
 return Object.fromEntries(Object.entries(value).sort(([a],[b])=>compare(a,b)).map(([k,v])=>[k,sorted(v)]));
};
/** Text from the change (node ids, unread notes, exception reasons) as one line: a newline in it could forge a heading. */
export const oneLine=(value,max=ITEM_MAX)=>{
 const text=String(value).replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g,' ').replace(/\s+/g,' ').trim();
 return text.length>max?`${text.slice(0,max-1)}…`:text;
};

// ---- Priority: what loosens the checks first, then what concerns permission, secret values and deletion.
const PERMISSION_NODES=new Set(['permission','condition','role','exclusion']);
const PERMISSION_EDGES=new Set(['requires','narrows','checks','guarded_by','may_reach','granted_to','stored_as','covers','refuses','may_refuse','excludes','exposes']);
const SECRET_NODES=new Set(['setting','provider','resource']);
const SECRET_EDGES=new Set(['reads','provides','uses']);
const DELETION_EDGES=new Set(['removes','resets']);
const SECRET_NAME=/secret|token|password|passwd|credential|api[_-]?key|private[_-]?key/i;
const DELETION_NAME=/delete|remove|destroy|purge|erase/i;
/** 1 permission, 2 secret values, 3 deletion, 4 the rest (0 is for the configuration and exceptions). */
function rank({kinds=[],names=[],method}){
 if(kinds.some(k=>PERMISSION_NODES.has(k)||PERMISSION_EDGES.has(k)))return 1;
 if(kinds.some(k=>SECRET_NODES.has(k)||SECRET_EDGES.has(k))||names.some(n=>SECRET_NAME.test(n)))return 2;
 if(kinds.some(k=>DELETION_EDGES.has(k))||method==='DELETE'||names.some(n=>DELETION_NAME.test(n)))return 3;
 return 4;
}

const kindOfId=(id,nodes)=>nodes.get(id)?.kind??String(id).split(':')[0];
/**
 * What differs between two code graphs, as {items, counts}. Edges are compared by (kind, from, to), nodes by id, unread
 * places by (node, what, cause): a link or a node that only moved to another file or line is not a difference.
 * exceptions: the code-graph-allow and -gap lines of each side, compared by (file, check, column, kind, reason).
 * config: each side's configuration (null when that side has none); extractorFiles: the extractor files the change touched.
 */
export function graphDiff({base,head,baseExceptions=[],headExceptions=[],baseConfig=null,headConfig=null,extractorFiles=[]}){
 const items=[];
 const add=(order,text)=>items.push({order,text:oneLine(text)});
 if(key(sorted(baseConfig))!==key(sorted(headConfig))){
  const parts=[...new Set([...Object.keys(baseConfig??{}),...Object.keys(headConfig??{})])].sort(compare)
   .filter(part=>key(sorted(baseConfig?.[part]))!==key(sorted(headConfig?.[part])));
  add(0,`設定 ${CODE_GRAPH_CONFIG} が変わった（${parts.join('、')}）。抽出器・種類・検査・対象の file が変わると、検査が緩むことがある`);
 }
 for(const file of extractorFiles)add(0,`抽出器の file が変わった: ${file}`);
 const exceptionKey=e=>key([e.file,e.check,e.only??null,Boolean(e.known),e.reason??null]);
 const before=new Map(baseExceptions.map(e=>[exceptionKey(e),e])),after=new Map(headExceptions.map(e=>[exceptionKey(e),e]));
 const exceptionText=e=>`code-graph-${e.known?'gap':'allow'}(${e.check}${e.only?` ${e.only}`:''})（${e.file}:${e.line}）: ${e.reason??'（理由なし）'}`;
 for(const [k,e] of after)if(!before.has(k))add(0,`増えた例外 ${exceptionText(e)}`);
 for(const [k,e] of before)if(!after.has(k))add(4,`消えた例外 ${exceptionText(e)}`);

 const baseNodes=new Map((base?.nodes??[]).map(n=>[n.id,n])),headNodes=new Map((head?.nodes??[]).map(n=>[n.id,n]));
 let nodesAdded=0,nodesRemoved=0,nodesChanged=0;
 const nodeRank=n=>rank({kinds:[n.kind],names:[n.id],method:n.props?.method});
 for(const [id,n] of headNodes){
  const old=baseNodes.get(id);
  if(!old){nodesAdded++;add(nodeRank(n),`増えた点 ${id}（${n.file}:${n.line}）`);}
  else if(old.kind!==n.kind||key(sorted(old.props??{}))!==key(sorted(n.props??{}))){
   nodesChanged++;
   add(Math.min(nodeRank(n),nodeRank(old)),`変わった点 ${id}（${n.file}:${n.line}）: ${old.kind} ${key(sorted(old.props??{}))} → ${n.kind} ${key(sorted(n.props??{}))}`);
  }
 }
 for(const [id,n] of baseNodes)if(!headNodes.has(id)){nodesRemoved++;add(nodeRank(n),`消えた点 ${id}（base の ${n.file}:${n.line}）`);}

 const edgeKey=e=>key([e.kind,e.from,e.to]);
 const edgesOf=graph=>{const map=new Map();for(const e of graph?.edges??[])if(!map.has(edgeKey(e)))map.set(edgeKey(e),e);return map;};
 const baseEdges=edgesOf(base),headEdges=edgesOf(head);
 const edgeRank=(e,nodes)=>rank({kinds:[e.kind,kindOfId(e.from,nodes),kindOfId(e.to,nodes)],names:[e.from,e.to],method:nodes.get(e.from)?.props?.method??nodes.get(e.to)?.props?.method});
 let edgesAdded=0,edgesRemoved=0;
 for(const [k,e] of headEdges)if(!baseEdges.has(k)){edgesAdded++;add(edgeRank(e,headNodes),`増えた線 ${e.from} -${e.kind}-> ${e.to}（${e.file}:${e.line}）`);}
 for(const [k,e] of baseEdges)if(!headEdges.has(k)){edgesRemoved++;add(edgeRank(e,baseNodes),`消えた線 ${e.from} -${e.kind}-> ${e.to}（base の ${e.file}:${e.line}）`);}

 const unreadKey=u=>key([u.node??null,u.what,u.cause??null]);
 const unreadOf=graph=>{const map=new Map();for(const u of graph?.unread??[])if(!map.has(unreadKey(u)))map.set(unreadKey(u),u);return map;};
 const baseUnread=unreadOf(base),headUnread=unreadOf(head);
 const unreadRank=(u,nodes)=>u.node?rank({kinds:[kindOfId(u.node,nodes)],names:[u.node]}):4;
 let unreadAdded=0,unreadRemoved=0;
 for(const [k,u] of headUnread)if(!baseUnread.has(k)){unreadAdded++;add(unreadRank(u,headNodes),`増えた読めない所 ${u.node??'(点が決まらない)'}（${u.file}:${u.line}）: ${u.what}`);}
 for(const [k,u] of baseUnread)if(!headUnread.has(k)){unreadRemoved++;add(unreadRank(u,baseNodes),`消えた読めない所 ${u.node??'(点が決まらない)'}（base の ${u.file}:${u.line}）: ${u.what}`);}

 // Stable: by priority, then by the text (the same graphs always give the same lines).
 items.sort((a,b)=>a.order-b.order||compare(a.text,b.text));
 return {items,counts:{nodesAdded,nodesRemoved,nodesChanged,edgesAdded,edgesRemoved,unreadAdded,unreadRemoved,
  exceptionsAdded:[...after.keys()].filter(k=>!before.has(k)).length,exceptionsRemoved:[...before.keys()].filter(k=>!after.has(k)).length}};
}

const counted=graph=>graph?`点 ${graph.nodes.length}・線 ${graph.edges.length}・読めない所 ${graph.unread.length}`:'なし';
/** The lines of the section (without its heading) for a difference graphDiff found. */
export function diffLines({diff,base,head,baseNote=null,max=DIFF_MAX}){
 const c=diff.counts,lines=[];
 lines.push(`- HEAD: ${counted(head)}。base: ${baseNote??counted(base)}`);
 lines.push(`- 差: 点 +${c.nodesAdded} −${c.nodesRemoved} 変化${c.nodesChanged}、線 +${c.edgesAdded} −${c.edgesRemoved}、読めない所 +${c.unreadAdded} −${c.unreadRemoved}、例外 +${c.exceptionsAdded} −${c.exceptionsRemoved}（file と行だけが動いた物は数えない）`);
 if(diff.items.length===0)lines.push('- 比べた範囲に差は無い');
 for(const item of diff.items.slice(0,max))lines.push(`- ${item.text}`);
 if(diff.items.length>max)lines.push(`- ほか ${diff.items.length-max} 件（優先の低い物から省いた。全部は code-graph check の結果を比べて見る）`);
 lines.push(`- 差が無いことも、変更が正しい証拠ではない。HEAD の読めない所 ${head?.unread.length??0} 件の先の線は描かれていない。設定・抽出器・例外の変化は、検査を緩めていないかを見る`);
 return lines;
}
/** The one line of a section that could not be made. */
export const UNCONFIRMED='- 未確認：';
export const failureLine=reason=>`${UNCONFIRMED}コードグラフの差を出せない（${oneLine(reason,400)}）。差が無いとは読まない（差が分からない）。止めない`;
/** Whether the section's lines say the difference is unknown (a failure, or the base side not made), not "no difference". */
export const codeGraphUnconfirmed=lines=>lines.some(line=>line.startsWith(UNCONFIRMED));

// ---- The dependencies the extractors may import: what the project declares, and the packages the work tree installed.
/** The files that declare a project's dependencies (npm, Yarn, pnpm, Bun), at any depth outside node_modules. */
const DEPENDENCY_FILES=new Set(['package.json','package-lock.json','npm-shrinkwrap.json','yarn.lock','pnpm-lock.yaml','pnpm-workspace.yaml','bun.lock','bun.lockb']);
export const isDependencyDeclaration=file=>{const parts=file.split('/');return DEPENDENCY_FILES.has(parts.at(-1))&&!parts.includes('node_modules');};
/** The files that differ between the base commit and the work tree (committed or not, untracked too: the files its
 * node_modules was installed for and links to), sorted. Throws when Git cannot say (that is not "the same"). */
function changedSinceBase(worktree,base){
 const tracked=gitOut(worktree,['diff','--no-renames','--name-only','-z',base,'--']);
 const untracked=gitOut(worktree,['ls-files','-z','--others','--exclude-standard']);
 if(tracked===null||untracked===null)throw Error(`base（${base}）と作業 tree の file を比べられない（git diff・git ls-files が失敗した）`);
 return [...new Set([...tracked.split('\0'),...untracked.split('\0')].filter(Boolean))].sort(compare);
}
const lexists=file=>{try{fs.lstatSync(file);return true;}catch{return false;}};
/** The most entries of node_modules read for links; past it the links are not known, and the base side is 未確認. */
export const PACKAGE_ENTRIES_MAX=2_000_000;
/** Inside root (a real path) and outside every node_modules: the path from root ('' for root itself), else null. */
const ownFile=(root,real)=>{
 const rel=path.relative(root,real);
 return rel.startsWith('..')||path.isAbsolute(rel)||rel.split(path.sep).includes('node_modules')?null:rel.split(path.sep).join('/');
};
/**
 * The work tree's installed packages for the base's extractor: each node_modules beside a package.json the base declares
 * ({at, real}), and the links in them (at any depth, not followed) to the work tree's own files that this change touched.
 * Such a link (a workspace package, a file: or link: package, the project itself) would give the base's extractor HEAD's
 * code, whether the extractor imports it or a package imports it: those make the base side 未確認. A link to an own file
 * the change did not touch reads what the base holds. {declared, sources, stale}.
 */
function installedPackages(worktree,base,changed){
 const listed=gitOut(worktree,['ls-tree','-r','-z','--name-only',base]);
 if(listed===null)throw Error(`git ls-tree ${base} が失敗した`);
 const declared=[...new Set(listed.split('\0').filter(f=>isDependencyDeclaration(f)&&f.split('/').at(-1)==='package.json').map(f=>path.posix.dirname(f)))].sort(compare);
 const tree=fs.realpathSync(worktree),sources=[],stale=[];
 const touches=target=>target===''||changed.some(file=>file===target||file.startsWith(`${target}/`));
 let read=0;
 for(const at of declared){
  let real;try{real=fs.realpathSync(path.join(worktree,at,'node_modules'));if(!fs.statSync(real).isDirectory())continue;}catch{continue;}
  sources.push({at,real});
  const pending=[real];
  while(pending.length){
   const directory=pending.pop();
   let entries;try{entries=fs.readdirSync(directory,{withFileTypes:true});}catch{continue;}
   for(const entry of entries){
    if(++read>PACKAGE_ENTRIES_MAX)throw Error(`node_modules の項目が ${PACKAGE_ENTRIES_MAX} を超え、作業 tree の file を指す link を確かめきれない`);
    const file=path.join(directory,entry.name);
    if(entry.isDirectory()){pending.push(file);continue;}
    if(!entry.isSymbolicLink())continue;
    let to;try{to=fs.realpathSync(file);}catch{continue;}// a broken link resolves nothing
    const target=ownFile(tree,to);
    if(target!==null&&touches(target))stale.push(`${path.relative(tree,file).split(path.sep).join('/')} -> ${target===''?'.':target}`);
   }
  }
 }
 return {declared,sources,stale:stale.sort(compare)};
}
/** Links each source node_modules into the clean checkout of the base (only after it was verified clean), hidden from the
 * file listing by the checkout's own .git/info/exclude. Nothing is installed or fetched. Returns the directories linked. */
function linkPackages(dir,sources){
 const linked=[];
 for(const {at,real} of sources){
  const target=path.join(dir,at,'node_modules');
  if(lexists(target)||!fs.existsSync(path.dirname(target)))continue;
  fs.symlinkSync(real,target,process.platform==='win32'?'junction':'dir');
  linked.push(at);
 }
 if(linked.length){
  fs.mkdirSync(path.join(dir,'.git','info'),{recursive:true});
  fs.appendFileSync(path.join(dir,'.git','info','exclude'),'node_modules\n');
 }
 return linked;
}

// ---- Making the two graphs.
function gitOut(cwd,args){
 const p=spawnSync('git',[...ISOLATED_GIT_ARGS,...args],{cwd,env:isolatedGitEnv(),encoding:'utf8',maxBuffer:64*1024*1024,timeout:60000});
 return p.error||p.status!==0?null:p.stdout;
}
/** Whether the commit holds the configuration. Throws when Git cannot say (a commit it cannot read is not "none"). */
function hasConfig(worktree,commit){
 const listed=gitOut(worktree,['ls-tree',commit,'--',CODE_GRAPH_CONFIG]);
 if(listed===null)throw Error(`git ls-tree ${commit} が失敗した`);
 return listed.trim()!=='';
}
/** The configuration file as JSON (for comparing), or null when it is not there or is not JSON. */
const rawConfig=(root)=>{try{return JSON.parse(fs.readFileSync(path.join(root,CODE_GRAPH_CONFIG),'utf8'));}catch{return null;}};
/** The paths from the repository root an extractor's command names (its arguments that are relative paths). */
const commandFiles=config=>(config?.extractors??[]).flatMap(x=>x.command??[])
 .filter(arg=>typeof arg==='string'&&arg!==''&&!path.isAbsolute(arg)&&!arg.split(/[\\/]/).includes('..'))
 .map(arg=>arg.replace(/\\/g,'/').replace(/^\.\//,''));

/** One side's graph and exceptions: {graph, exceptions, config, raw} or throws with the reason. */
async function side(root,decide,{readConfig,extractGraph,exceptionsOf}){
 const config=readConfig(root);
 const {graph}=await extractGraph(root,config,decide);
 return {graph,exceptions:exceptionsOf(root,config),config,raw:rawConfig(root)};
}

/**
 * The section's lines (heading first) for the change from base (a full SHA, the merge base) to head (the worktree's
 * clean HEAD), or [] when neither side has a configuration. HEAD's graph is made in the worktree (the extractor may use
 * what the project's build left there); the base's in a clean checkout of base, removed afterwards. decide: the guards'
 * judgement of each extractor's argv (an extractor they would not run is a reason, not a run). Never throws.
 * load: the code graph's modules (tests replace them); imported only when a configuration is there.
 */
export async function codeGraphDiffSection(options){
 const heading=options.heading??CODE_GRAPH_HEADING;
 try{return await section({...options,heading});}
 catch(error){return [heading,failureLine(`差を作る途中で失敗した: ${error?.message??error}`)];}
}
async function section({worktree,base,head,decide,heading,max=DIFF_MAX,load=()=>import('./code-graph-check.mjs')}){
 let inBase,inHead;
 try{
  inBase=hasConfig(worktree,base);inHead=hasConfig(worktree,head);
 }catch(error){return [heading,failureLine(`base か HEAD に設定があるかを読めない（${error?.message??error}）`)];}
 if(!inBase&&!inHead)return [];
 let modules;
 try{modules=await load();}catch(error){return [heading,failureLine(`コードグラフの命令を読み込めない: ${error?.message??error}`)];}
 let headSide=null,baseSide=null,baseNote=null;
 const removedLine=`- HEAD で ${CODE_GRAPH_CONFIG} を消した。コードグラフの検査も、この節も、以後は動かない。消してよいかを見る`;
 try{
  if(inHead)headSide=await side(worktree,decide,modules);
 }catch(error){return [heading,failureLine(`HEAD のコードグラフを作れない: ${error?.message??error}`)];}
 if(inBase){
  const root=fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()),'asc-code-graph-base-'));
  let packages=null,linked=[];
  try{
   const changed=changedSinceBase(worktree,base);
   const differ=changed.filter(isDependencyDeclaration);
   // Packages other than the base declares, or a package that is this change's own code, could make another graph:
   // no graph of the base, never a wrong difference.
   const unknown=what=>{
    const line=`${UNCONFIRMED}base 側の差（${what}）。作業 tree に入れた package で base の抽出器が正しく動くとは言えないので、動かしていない。差が無いとは読まない（差が分からない）。止めない`;
    return inHead?[heading,`- HEAD: ${counted(headSide.graph)}。base: 未確認`,line]:[heading,removedLine,line];
   };
   if(differ.length)return unknown(`依存の宣言が違う: ${oneLine(differ.join('、'),300)}`);
   packages=installedPackages(worktree,base,changed);
   if(packages.stale.length)return unknown(`依存の package が、この変更で変えた file を指す: ${oneLine(packages.stale.join('、'),300)}`);
   const dir=path.join(root,'checkout');fs.mkdirSync(dir);
   cleanCheckout(worktree,dir,base,'code-graph diff');
   linked=linkPackages(dir,packages.sources);
   baseSide=await side(dir,decide,modules);
  }catch(error){
   // A project that declares packages none of which the work tree installed: said, so that installing them is the next step.
   const none=packages?.declared.length&&!packages.sources.length?'。作業 tree に node_modules が無いので、base の抽出器は package を使えなかった（依存を入れてから同じ命令で作り直す）':'';
   const failed=failureLine(`base（${base}）のコードグラフを作れない: ${error?.message??error}${none}`);
   // A configuration removed at HEAD is said first, whether or not the base's graph could be made.
   return inHead?[heading,failed]:[heading,removedLine,failed];
  }
  finally{fs.rmSync(root,{recursive:true,force:true});}
 }else baseNote=`${CODE_GRAPH_CONFIG} が無い（この変更で導入する）。HEAD の点と線を、すべて増えた物として出す`;
 const names=gitOut(worktree,['diff','--name-only','-z',base,head]);
 if(names===null)return [heading,failureLine(`base と HEAD の間で変わった file を読めない（git diff ${base} ${head}）`)];
 const changed=new Set(names.split('\0').filter(Boolean));
 // An extractor's own files changed by this change (named in either side's command): they decide what the checks see.
 const extractorFiles=[...new Set([...commandFiles(headSide?.config),...commandFiles(baseSide?.config)])].filter(file=>changed.has(file)).sort(compare);
 if(!inHead){
  return [heading,removedLine,`- base: ${counted(baseSide.graph)}、例外 ${baseSide.exceptions.length} 件`];
 }
 const diff=graphDiff({base:baseSide?.graph??null,head:headSide.graph,baseExceptions:baseSide?.exceptions??[],headExceptions:headSide.exceptions,
  baseConfig:baseSide?.raw??null,headConfig:headSide.raw,extractorFiles});
 return [heading,...diffLines({diff,base:baseSide?.graph??null,head:headSide.graph,baseNote,max})];
}
