// `code-graph check <repo>`: reads .agent-skill-chain/code-graph.json, starts the project's extractors in their order,
// checks each output's shape, merges them, runs the checks and reports. Exit 0: no problem (known, excluded, unsure and
// checks with no subjects are still shown); 1: could not check (config, an extractor, an output's shape); 2: a problem.
// The results are written outside the repository (a new directory), before a run with problems ends.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawn,spawnSync} from 'node:child_process';
import {setTimeout,clearTimeout} from 'node:timers';
import {startedCommandDecision} from './edit-context.mjs';
import {ISOLATED_GIT_ARGS,isolatedGitEnv} from './source-limits.mjs';
import {allowances,appendAll,confirm,inspect,merge,outputErrors,text} from './code-graph.mjs';

export const CONFIG_FILE='.agent-skill-chain/code-graph.json';
export const CONFIG_SCHEMA='code-graph-config/v1';
export const DEFAULT_TIMEOUT_SECONDS=120;
// An extractor prints the whole repository's graph; Node's default 1 MB buffer is far too small.
export const OUTPUT_LIMIT_BYTES=256*1024*1024;

const fail=message=>{throw Error(`code-graph: ${message}`);};
const isObject=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const nonEmpty=v=>typeof v==='string'&&v!=='';

// ---- Paths in the configuration: `*` and `?` within one part, `**` for any number of parts, from the repository root.
const validGlob=v=>nonEmpty(v)&&!v.startsWith('/')&&!/^[A-Za-z]:/.test(v)&&!v.includes('\\')&&!v.split('/').includes('..');
export function globMatcher(pattern){
 const parts=pattern.split('/'),last=parts.length-1;
 const source=parts.map((part,at)=>{
  if(part==='**')return at===last?'.*':'(?:[^/]*/)*';
  const one=part.replace(/[.+^${}()|[\]\\]/g,'\\$&').replace(/\*/g,'[^/]*').replace(/\?/g,'[^/]');
  return at===last?one:`${one}/`;
 }).join('');
 const re=new RegExp(`^${source}$`,'s');
 return file=>re.test(file);
}
const anyOf=patterns=>{const tests=patterns.map(globMatcher);return file=>tests.some(t=>t(file));};

/** The configuration, checked: every key is known and every value has its shape, or it fails. */
export function readConfig(root){
 const file=path.join(root,CONFIG_FILE);
 let raw,config;
 try{raw=fs.readFileSync(file,'utf8');}catch(error){fail(error.code==='ENOENT'?`${CONFIG_FILE} が無い。code-graph check は設定の無い project を合格にしない`:`${CONFIG_FILE} を読めない（${error.code??error.message}）`);}
 try{config=JSON.parse(raw);}catch{fail(`${CONFIG_FILE} が JSON でない`);}
 const wrong=what=>fail(`${CONFIG_FILE}: ${what}`);
 if(!isObject(config))wrong('object でない');
 for(const key of Object.keys(config))if(!['schema','extractors','ignored','annotated'].includes(key))wrong(`定義の無い ${key} がある`);
 if(config.schema!==CONFIG_SCHEMA)wrong(`schema が ${CONFIG_SCHEMA} でない`);
 if(!Array.isArray(config.extractors)||config.extractors.length===0)wrong('extractors が 1 つ以上の配列でない');
 const names=new Set();
 const extractors=config.extractors.map((x,at)=>{
  const where=`extractors[${at}]`;
  if(!isObject(x))wrong(`${where} が object でない`);
  for(const key of Object.keys(x))if(!['name','command','covers','timeout_seconds'].includes(key))wrong(`${where} に定義の無い ${key} がある`);
  if(!nonEmpty(x.name)||names.has(x.name))wrong(`${where}.name が空か、ほかと同じ`);
  names.add(x.name);
  if(!Array.isArray(x.command)||x.command.length===0||!x.command.every(nonEmpty))wrong(`${where}.command が空でない文字列の配列でない（shell を通さず、引数の配列で起動する）`);
  if(!Array.isArray(x.covers)||x.covers.length===0||!x.covers.every(validGlob))wrong(`${where}.covers が repo の根からの path の配列でない`);
  if(x.timeout_seconds!==undefined&&!(Number.isInteger(x.timeout_seconds)&&x.timeout_seconds>0))wrong(`${where}.timeout_seconds が正の整数でない`);
  return {name:x.name,command:x.command,covers:x.covers,timeoutSeconds:x.timeout_seconds??DEFAULT_TIMEOUT_SECONDS};
 });
 const ignored=config.ignored??[];
 if(!Array.isArray(ignored)||!ignored.every(x=>isObject(x)&&Object.keys(x).every(k=>k==='files'||k==='reason')&&validGlob(x.files)&&nonEmpty(x.reason)))wrong('ignored が {files, reason} の配列でない（理由が要る）');
 const annotated=config.annotated??[];
 if(!Array.isArray(annotated)||!annotated.every(validGlob))wrong('annotated が repo の根からの path の配列でない');
 return {extractors,ignored,annotated};
}

// ---- Starting one extractor: argv (no shell), the repository root as the working directory and the last argument,
// the earlier outputs on stdin, stderr shown as it is. Its process group is killed at the limit and once it has exited,
// so a child it left behind cannot hold the output open.
const killGroup=child=>{
 try{if(process.platform==='win32')child.kill('SIGKILL');else process.kill(-child.pid,'SIGKILL');}catch{/* already gone */}
};
// The extractor's group is not this process's group, so a signal that ends this command (a caller's time limit, Ctrl-C)
// would not reach it: while it runs, ending this process ends the group first.
const ENDING_SIGNALS={SIGINT:130,SIGTERM:143,SIGHUP:129};
function endWithThis(child){
 const handlers=Object.entries(ENDING_SIGNALS).map(([signal,code])=>[signal,()=>{killGroup(child);process.exit(code);}]);
 const onExit=()=>killGroup(child);
 for(const [signal,handler] of handlers)process.once(signal,handler);
 process.once('exit',onExit);
 return ()=>{for(const [signal,handler] of handlers)process.removeListener(signal,handler);process.removeListener('exit',onExit);};
}
export function runExtractor(argv,root,input,{timeoutMs,limitBytes=OUTPUT_LIMIT_BYTES}){
 return new Promise(resolve=>{
  let child,size=0,done=false,timer,release=()=>{};
  const chunks=[];
  const finish=result=>{if(done)return;done=true;clearTimeout(timer);release();resolve(result);};
  try{child=spawn(argv[0],argv.slice(1),{cwd:root,stdio:['pipe','pipe','inherit'],detached:process.platform!=='win32',windowsHide:true});}
  catch(error){finish({failure:`起動できない（${error.code??error.message}）`});return;}
  release=endWithThis(child);
  const stop=failure=>{if(child.pid)killGroup(child);child.stdout.destroy();finish({failure});};
  timer=setTimeout(()=>stop(`時間切れ（${timeoutMs/1000} 秒）`),timeoutMs);
  child.on('error',error=>stop(`起動できない（${error.code??error.message}）`));
  child.stdout.on('data',chunk=>{size+=chunk.length;if(size>limitBytes)stop(`出力が ${limitBytes} byte を超えた`);else chunks.push(chunk);});
  child.on('exit',()=>killGroup(child));
  child.on('close',(code,signal)=>{
   if(code!==0)return finish({failure:signal?`signal ${signal} で終わった`:`終了コード ${code} で終わった`});
   finish({stdout:Buffer.concat(chunks).toString('utf8')});
  });
  child.stdin.on('error',()=>{/* an extractor that does not read stdin may close it first */});
  child.stdin.end(input);
 });
}

/** Files Git lists (relative, /), or null when it is not a Git repository or Git cannot list them. */
function gitFiles(root,...options){
 const p=spawnSync('git',[...ISOLATED_GIT_ARGS,'ls-files','-z',...options],{cwd:root,env:isolatedGitEnv(),encoding:'utf8',maxBuffer:OUTPUT_LIMIT_BYTES,timeout:60000});
 if(p.error||p.status!==0)return null;
 return p.stdout.split('\0').filter(Boolean);
}
const isFileAt=(root,name)=>{try{return fs.statSync(path.join(root,name)).isFile();}catch{return false;}};
function allFiles(root){
 return fs.readdirSync(root,{recursive:true}).map(name=>String(name).split(path.sep).join('/'))
  .filter(name=>!name.split('/').includes('.git')&&isFileAt(root,name));
}

const place=({file,line})=>`${file}:${line}`;
function report({root,extractors,graph,inspected,unhandled,outputDir}){
 const {findings,tally}=inspected;
 const by=status=>findings.filter(f=>f.status===status);
 const problems=by('problem'),lines=[];
 const section=(title,rows,none='なし')=>{lines.push('',`## ${title}`,...(rows.length?rows.map(r=>`- ${r}`):[`- ${none}`]));};
 const finding=f=>`${f.check} ${f.node}（${place(f)}）: ${f.detail}${f.reason?`。理由: ${f.reason}`:''}`;
 lines.push(`コードグラフの検査: ${root}`);
 lines.push(`抽出器: ${extractors.map(x=>`${x.name}（点 ${x.nodes}、線 ${x.edges}、読めない所 ${x.unread}）`).join('、')}`);
 lines.push(`結果: problem ${problems.length}、known ${by('known').length}、excluded ${by('excluded').length}、unsure ${by('unsure').length}`+
  (problems.length?'。problem があるので失敗（終了コード 2）':'。problem は無い（終了コード 0）'));
 section('problem（例外の無い問題。失敗させる）',problems.map(finding));
 section('known（code-graph-gap の付いた、分かっている抜け）',by('known').map(finding));
 section('excluded（code-graph-allow の付いた、直さなくてよい物）',by('excluded').map(finding));
 section(`unsure（ソースからは決められない。${by('unsure').length} 件）`,by('unsure').map(finding));
 const empty=tally.filter(t=>t.subjects===0);
 section('検査ごとの照合',tally.filter(t=>t.subjects>0).map(t=>`${t.check}: 対象 ${t.subjects}、一致 ${t.matched}、problem ${t.problem}、known ${t.known}、excluded ${t.excluded}、unsure ${t.unsure}`));
 section(`対象なし（照合する対象が 0 件。合格ではない。${empty.length} 件）`,empty.map(t=>t.check));
 section(`読めない所（${graph.unread.length} 件。線が無いことを、つながりが無いことと読まない）`,graph.unread.map(u=>`${place(u)} ${u.node??'(点が決まらない)'}: ${u.what}`));
 section(`まとめで採らなかった物（${graph.set_aside.length} 件。理由つき）`,graph.set_aside.map(a=>`${a.id}（${place(a)}）: ${a.reason}`));
 if(unhandled===null)section('未対応の file',[],'未対応は分からない（Git の repo でないか、Git で追跡する file を読めない）');
 else section(`未対応の file（Git が追跡し、どの抽出器の covers にも ignored にも当たらない。${unhandled.length} 件）`,unhandled);
 section('扱わない問い（コードグラフが答えを持たない）',graph.outside.map(o=>`${o.topic}: ${o.reason}`));
 section('coverage（抽出器が自分で数えた数）',graph.coverage.map(c=>`${c.what}: ${c.total} のうち ${c.projected}`));
 lines.push('','「一致」は、抽出器が取り出した範囲で矛盾が無いというだけで、変更が正しい証拠ではない。');
 lines.push(`結果の file: ${path.join(outputDir,'code-graph.json')}、${path.join(outputDir,'code-graph.sqlite')}`);
 return lines.join('\n')+'\n';
}

/**
 * Checks the repository. Throws (exit 1) when it cannot check; otherwise writes the results to outputDir (a new
 * directory; by default one under the system temporary directory) and returns {exitCode, report, outputDir}.
 * decide: the guards' judgement of each extractor's argv; any decision (deny or ask) stops before that extractor starts,
 * since nobody can confirm inside the CLI.
 */
export async function codeGraphCheck(repo,{outputDir=null,decide}={}){
 if(!nonEmpty(repo))fail('対象の repo の path が要る');
 let root;
 try{root=fs.realpathSync(path.resolve(repo));}catch{fail(`対象の repo が無い: ${repo}`);}
 if(!fs.statSync(root).isDirectory())fail(`対象の repo が directory でない: ${repo}`);
 // The results never go into the repository: they would be changes for the next commit, and exceptions to read.
 const inside=dir=>{const relative=path.relative(root,dir);return relative===''||(!relative.startsWith('..')&&!path.isAbsolute(relative));};
 if(outputDir!==null){
  if(fs.existsSync(outputDir))fail(`--output-dir には新しい directory を指定する: ${outputDir}`);
  let parent;
  try{parent=fs.realpathSync(path.dirname(path.resolve(outputDir)));}catch{fail(`--output-dir の親の directory が無い: ${outputDir}`);}
  if(inside(path.join(parent,path.basename(outputDir))))fail(`--output-dir は対象の repo の外に指定する: ${outputDir}`);
 }
 const config=readConfig(root);
 const parts=[],summary=[],chained={nodes:[],edges:[],unread:[],coverage:[]};
 for(const extractor of config.extractors){
  const argv=[...extractor.command,root];
  const guard=startedCommandDecision(argv,root,decide);
  if(guard)fail(`抽出器 ${extractor.name} を起動しない: ASC の確認が${guard.decision==='deny'?'拒否':'利用者への確認'}と判定した（${String(guard.reason).replace(/\s+/g,' ').slice(0,200)}）。CLI の中では確認できないため止める`);
  const run=await runExtractor(argv,root,JSON.stringify(chained),{timeoutMs:extractor.timeoutSeconds*1000});
  if(run.failure)fail(`抽出器 ${extractor.name} が失敗した: ${run.failure}。残りの結果だけでは検査しない`);
  let output;
  try{output=JSON.parse(run.stdout);}catch{fail(`抽出器 ${extractor.name} の出力が JSON でない`);}
  const errors=outputErrors(output);
  if(errors.length)fail(`抽出器 ${extractor.name} の出力の形が違う: ${errors.slice(0,10).join('、')}${errors.length>10?` ほか ${errors.length-10} 件`:''}`);
  try{output.nodes.forEach(confirm);}catch(error){fail(`抽出器 ${extractor.name} の出力の点が違う: ${error.message}`);}
  parts.push(output);
  summary.push({name:extractor.name,nodes:output.nodes.length,edges:output.edges.length,unread:output.unread.length});
  for(const key of Object.keys(chained))appendAll(chained[key],output[key]??[]);
 }
 let graph;
 try{graph=merge(parts);}catch(error){fail(`抽出器の出力をまとめられない: ${error.message}`);}
 // Unhandled files are the tracked ones. Exceptions are also read from files not yet added (and not ignored): the
 // extractors read the working tree, and a test before the commit must see the same exceptions as one after it.
 const tracked=gitFiles(root);
 const present=tracked===null?allFiles(root):[...tracked,...(gitFiles(root,'--others','--exclude-standard')??[])];
 const annotatedTest=anyOf(config.annotated);
 const annotated=present.filter(file=>annotatedTest(file)&&isFileAt(root,file));
 const covered=anyOf([...config.extractors.flatMap(x=>x.covers),...config.ignored.map(x=>x.files)]);
 const unhandled=tracked===null?null:tracked.filter(file=>!covered(file)).sort();
 const allowed=allowances(root,annotated);
 const dir=outputDir===null?fs.mkdtempSync(path.join(os.tmpdir(),'asc-code-graph-')):(fs.mkdirSync(outputDir),fs.realpathSync(outputDir));
 if(inside(fs.realpathSync(dir)))fail(`結果の directory が対象の repo の中にある: ${dir}`);
 const inspected=inspect(graph,allowed,path.join(dir,'code-graph.sqlite'));
 fs.writeFileSync(path.join(dir,'code-graph.json'),text(graph,inspected));
 const problems=inspected.findings.some(f=>f.status==='problem');
 return {exitCode:problems?2:0,report:report({root,extractors:summary,graph,inspected,unhandled,outputDir:dir}),outputDir:dir};
}
