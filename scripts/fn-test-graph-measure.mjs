/**
 * The measured half of the function-level test graph, and the comparison of the static graph with a coverage tool.
 * Development only (scripts/ is not distributed).
 *
 * measure: runs each test file alone (`node --test <file>`) with NODE_V8_COVERAGE set to a directory of its own, so the
 * V8 coverage of every process the file starts (a CLI started as a child inherits the variable) belongs to that file.
 * The same run also writes the report of Node's own test coverage (--experimental-test-coverage, lcov), the tool the
 * graph is compared with. A function V8 counted at least once is "executed": run, not verified. Measuring one test at a
 * time (--per-test <file>) is only on demand: it runs the file once per test.
 * The record holds the hash of every function's body when it was measured, so a later build finds what went stale.
 * It is written outside the repository and never committed.
 *
 * compare: for every measured test file, the source functions the static graph says it reaches against the ones it
 * executed. A function reached but not executed is a false positive; executed but not reached is a miss, with its
 * cause. A miss in a test whose static reach has no unread place is silent: nothing told the reader the graph was
 * incomplete. Over either limit in .agent-skill-chain/fn-test-graph.json (silent_miss_limit for silent misses,
 * miss_limit for all misses whatever their cause), it fails (exit 2).
 * It also checks the graph's measured edges against the lcov of the same run (the projection of V8's ranges onto the
 * functions), and gives both rates.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawn,spawnSync} from 'node:child_process';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {performance} from 'node:perf_hooks';
import {setTimeout,clearTimeout} from 'node:timers';
import {MODULE,bodyHash} from './fn-test-graph-extract.mjs';
import {BuildError,DEFAULT_ROOT,MEASUREMENT_SCHEMA,MISSED_FUNCTION,OUTSIDE,adjacency,affectedTests,changedFiles,changedFunctions,missedFunctionFindings,readConfig,readMeasurement,reach,roleSets,staticGraph,trackedFiles,usableRun} from './fn-test-graph.mjs';

const {TEST_SIDE}=roleSets();

const fail=message=>{throw new BuildError(`fn-test-graph: ${message}`);};
const compare=(a,b)=>a<b?-1:a>b?1:0;
export const DEFAULT_TIMEOUT_SECONDS=900;
/** The shape of a run's block file: {schema, files: {file: [process: [function: [[start, end, count], ...]]]}}. */
export const BLOCKS_SCHEMA='fn-test-graph-blocks/v2';
const POSSIBLE=new Set(['calls','may_reach']),CERTAIN=new Set(['calls']);

const jst=date=>new Date(date.getTime()+9*3600e3).toISOString().replace('T',' ').replace(/\.\d+Z$/,' JST');
function git(root,...args){const p=spawnSync('git',args,{cwd:root,encoding:'utf8'});return p.status===0?p.stdout.trim():null;}

/** The V8 range of every unit of the parsed files: `${file}` → Map(`${start}:${end}` → {id, hash, module, testSide}). */
function rangeIndex(graph){
 const index=new Map();
 for(const rec of graph.recs.values()){
  const m=new Map(),testSide=TEST_SIDE.has(graph.roleOf.get(rec.file));
  // Where V8 starts the function: a static method's range begins after the word static.
  rec.units.forEach((u,i)=>m.set(`${u.v8start??u.start}:${u.end}`,{id:rec.ids[i],hash:u.hash,module:i===0,testSide}));
  index.set(rec.file,m);
 }
 return index;
}
/** Units V8 counted in one coverage directory, with which process ran them. */
export function readCoverage(dir,root,index,testFile){
 const executed=new Map(),inMain=new Set(),entered=new Set(),blocks=new Map();
 let processes=0,unmapped=0;
 // V8 writes the URL with its characters escaped (a space is %20): the prefix is the root's URL, escaped the same way.
 const prefix=`${pathToFileURL(fs.realpathSync(root)).href}/`,alt=`${pathToFileURL(path.resolve(root)).href}/`;
 for(const name of fs.readdirSync(dir).filter(n=>/^coverage-.*\.json$/.test(n)).sort()){
  let data;
  try{data=JSON.parse(fs.readFileSync(path.join(dir,name),'utf8'));}catch{continue;}
  processes++;
  const here=new Set();
  let main=false,entry=false,testSide=false;
  for(const script of data.result??[]){
   const url=script.url??'';
   const rel=url.startsWith(prefix)?url.slice(prefix.length):url.startsWith(alt)?url.slice(alt.length):null;
   if(rel===null)continue;
   const file=decodeURIComponent(rel);
   const units=index.get(file);
   if(!units)continue;
   // Every range V8 gave, per process and per function (the function's range first, then its blocks), for the branch
   // graph (scripts/branch-cfg.mjs). Counts are not summed across processes: V8 leaves out a block whose count is its
   // function's, so a sum by range would lose the runs of a process that left it out.
   if(!blocks.has(file))blocks.set(file,[]);
   blocks.get(file).push((script.functions??[]).map(fn=>(fn.ranges??[]).map(r=>[r.startOffset,r.endOffset,r.count])));
   for(const fn of script.functions??[]){
    const range=fn.ranges?.[0];
    if(!range||range.count<=0)continue;
    const unit=units.get(`${range.startOffset}:${range.endOffset}`);
    if(!unit){unmapped++;continue;}
    here.add(unit.id);executed.set(unit.id,unit.hash);
    if(unit.module&&file===testFile)main=true;
    if(unit.module&&file.startsWith('bin/'))entry=true;
    if(unit.module&&unit.testSide)testSide=true;
   }
  }
  // Entered from an entry: a process that ran a bin file and loaded no test file. A test that imports bin/ in its own
  // process calls the functions itself; that is not a real start from the entry.
  for(const id of here){if(main)inMain.add(id);if(entry&&!testSide)entered.add(id);}
 }
 return {executed,inMain,entered,processes,unmapped,blocks};
}
/** The functions of an lcov report: `${file}:${line}` → hit (true if any function starting on that line ran). */
// Names in lcov are not unique (two functions named `blocks`, many anonymous ones), so the i-th FNDA of a file is
// paired with its i-th FN, the order Node writes them in; a name that differs at the same place fails.
export function readLcov(text,root){
 const out=new Map(),seen=new Map();let file=null,fns=[],at=0;
 for(const line of text.split(/\r?\n/)){
  if(line.startsWith('SF:')){const sf=line.slice(3);file=path.isAbsolute(sf)?path.relative(root,sf).split(path.sep).join('/'):sf;fns=[];at=0;seen.clear();}
  else if(line.startsWith('FN:')&&file){const [where,...name]=line.slice(3).split(',');fns.push({line:Number(where),name:name.join(',')});}
  else if(line.startsWith('FNDA:')&&file){
   const [count,...name]=line.slice(5).split(',');
   const fn=fns[at++];
   if(!fn||fn.name!==name.join(','))fail(`lcov の FN と FNDA の並びが合わない: ${file}（${name.join(',')}）`);
   // One key per function: its line, its name and which of the functions of that name on that line it is.
   const base=`${file}:${fn.line}\t${fn.name}`,nth=(seen.get(base)??0)+1;seen.set(base,nth);
   const key=`${base}\t${nth}`;out.set(key,(out.get(key)??false)||Number(count)>0);
  }
 }
 return out;
}
/** The file and the `file:line` of an lcov key (`file:line`, or `file:line<TAB>name<TAB>n` for one function). */
const lineOfKey=key=>key.split('\t')[0];
const fileOfKey=key=>{const at=lineOfKey(key);return at.slice(0,at.lastIndexOf(':'));};
/** Whether a TAP report has a test point of this name (TAP escapes \\, # and new lines in names). */
const tapHas=(text,name)=>{
 const escaped=name.replace(/\\/g,'\\\\').replace(/#/g,'\\#').replace(/\n/g,'\\n');
 return text.split(/\r?\n/).some(line=>/^\s*(?:not )?ok \d+ - /.test(line)&&line.replace(/^\s*(?:not )?ok \d+ - /,'').replace(/ # (?:SKIP|TODO).*$/,'')===escaped);
};
const tapCount=(text,word)=>Number(new RegExp(`^# ${word} (\\d+)`,'m').exec(text)?.[1]??NaN);

function runOne(root,file,{pattern=null,timeoutMs}){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'asc-fn-cov-'));
 const cov=path.join(dir,'v8'),lcov=path.join(dir,'lcov.info'),tap=path.join(dir,'tap.txt');
 fs.mkdirSync(cov);
 const args=['--test','--experimental-test-coverage','--test-reporter=lcov',`--test-reporter-destination=${lcov}`,'--test-reporter=tap',`--test-reporter-destination=${tap}`];
 if(pattern!==null)args.push(`--test-name-pattern=${pattern}`);
 args.push(file);
 const started=performance.now();
 return new Promise(resolve=>{
  // Started from inside a test, NODE_TEST_CONTEXT would make this run report to that test's runner instead of running
  // on its own; an outer NODE_V8_COVERAGE is replaced by this run's directory.
  const env={...process.env,NODE_V8_COVERAGE:cov};
  delete env.NODE_TEST_CONTEXT;
  // #2921: a measurement runs every feature of the BDD suite, whatever list of features the shell carries.
  delete env.ASC_BDD_FEATURES;delete env.ASC_BDD_FEATURES_BY;
  const child=spawn(process.execPath,args,{cwd:root,env,stdio:'ignore',detached:process.platform!=='win32'});
  const timer=setTimeout(()=>{try{process.kill(-child.pid,'SIGKILL');}catch{/* gone */}},timeoutMs);
  child.on('close',(code,signal)=>{clearTimeout(timer);resolve({dir,cov,lcov,tap,code,signal,seconds:(performance.now()-started)/1000});});
 });
}

/**
 * One run per test case of a file, picked by --test-name-pattern. Node matches the pattern against the name each test
 * has when it runs, and runs every test whose own name, or a suite's around it, matches. A case is run alone only when
 * its title is a literal no other test or suite of the file has; any other (a template, a title used twice) is
 * recorded as not measured, never as a run that passed nothing. A case with no test inside must report one test.
 */
function perTestJobs(file,rec){
 const tests=rec.units.map((u,i)=>({u,i})).filter(({u})=>u.kind==='test'&&(u.level==='case'||u.level==='suite'));
 const uses=new Map();for(const {u} of tests)uses.set(u.own,(uses.get(u.own)??0)+1);
 const templated=tests.some(({u})=>!u.literal);
 const inside=i=>tests.some(({u})=>{let at=u.parent;while(at>0){if(at===i)return true;at=rec.units[at].parent;}return false;});
 return tests.filter(({u})=>u.level==='case').map(({u,i})=>{
  const job={file,test:rec.ids[i],hash:u.hash,pattern:null,expected:inside(i)?null:1};
  if(!u.literal)return {...job,reason:'題が template なので、Node が照合する名前が実行するまで決まらない'};
  if(uses.get(u.own)>1)return {...job,reason:'同じ題の試験か suite が file に他にもあり、1 件だけを走らせられない'};
  if(templated&&!job.expected)return {...job,reason:'題が template の試験が file にあり、この試験の中の試験と同じ名前になり得る'};
  return {...job,own:u.own,pattern:`^${u.own.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')}$`};
 });
}

/** Measures the given test files (all of npm test's when none is given). Returns the record. */
// Two files at a time by default: each file may start many processes of its own, and a shared machine bears the sum.
export async function measure(root,{files=null,jobs=2,blocksDir=null,perTest=null,timeoutSeconds=DEFAULT_TIMEOUT_SECONDS,graph=null}={}){
 const started=new Date(),clock=performance.now();
 // A graph built by the caller is reused (the npm test builds one for the selection, the measure and the comparison).
 graph??=staticGraph(root,{files:trackedFiles(root)});
 const index=rangeIndex(graph);
 const testFiles=files??graph.files.filter(f=>graph.roleOf.get(f)==='test'&&/^test\/test_.*\.mjs$/.test(f));
 const jobsList=[];
 for(const file of testFiles){
  const rec=graph.recs.get(file);
  if(!rec)fail(`試験の file として読めない: ${file}`);
  if(perTest===file)jobsList.push(...perTestJobs(file,rec));
  else jobsList.push({file,test:rec.ids[0],hash:rec.units[0].hash,pattern:null,expected:null});
 }
 const runs=[];let next=0;
 const worker=async()=>{
  while(next<jobsList.length){
   const job=jobsList[next++];
   if(job.reason){runs.push({test:job.test,file:job.file,hash:job.hash,exit:null,signal:null,seconds:0,processes:0,unmapped:0,reason:job.reason,executed:[],childOnly:[],entered:[],lcov:[]});continue;}
   const out=await runOne(root,job.file,{pattern:job.pattern,timeoutMs:timeoutSeconds*1000});
   const cov=readCoverage(out.cov,root,index,job.file);
   const lcov=fs.existsSync(out.lcov)?readLcov(fs.readFileSync(out.lcov,'utf8'),root):new Map();
   const tap=fs.existsSync(out.tap)?fs.readFileSync(out.tap,'utf8'):'';
   // The hashes in the record are of the source as it was read before the runs. A file the run loaded that differs
   // now may have run in another version: the run is not used.
   const changedFiles=[...cov.blocks.keys()].filter(f=>{const rec=graph.recs.get(f);let text=null;try{text=fs.readFileSync(path.join(root,f),'utf8');}catch{/* gone */}return !rec||text===null||bodyHash(text)!==rec.units[0].hash;}).sort();
   runs.push({test:job.test,file:job.file,hash:job.hash,exit:out.code,signal:out.signal,seconds:Number(out.seconds.toFixed(2)),processes:cov.processes,unmapped:cov.unmapped,
    pass:tapCount(tap,'pass'),fail:tapCount(tap,'fail'),skipped:tapCount(tap,'skipped'),expected:job.expected,
    ...(changedFiles.length?{reason:`測っている間に読み込んだ file が変わった（${changedFiles.slice(0,5).join('、')}）`}:{}),
    // A pattern that matches no test still reports one: the file itself. The case must be in the TAP by its name.
    ...(job.own===undefined?{}:{matched:tapHas(tap,job.own)}),
    executed:[...cov.executed].sort(([a],[b])=>compare(a,b)),childOnly:[...cov.executed.keys()].filter(id=>!cov.inMain.has(id)).sort(),entered:[...cov.entered].sort(),
    lcov:[...lcov].filter(([key])=>index.has(fileOfKey(key))).sort(([a],[b])=>compare(a,b))});
   if(blocksDir){
    // One file per run: for each parsed file, each process that loaded it, each function V8 reported, its ranges as
    // [start, end, count] (the function's own range first).
    const name=`${runs.length}-${job.test.replace(/[^A-Za-z0-9._-]+/g,'_').slice(0,120)}.json`;
    const data={schema:BLOCKS_SCHEMA,files:Object.fromEntries([...cov.blocks].sort(([a],[b])=>compare(a,b)))};
    fs.writeFileSync(path.join(blocksDir,name),JSON.stringify(data));
    runs.at(-1).blocks=path.join(blocksDir,name);
   }
   fs.rmSync(out.dir,{recursive:true,force:true});
  }
 };
 await Promise.all(Array.from({length:Math.min(jobs,jobsList.length)},worker));
 runs.sort((a,b)=>compare(a.test,b.test));
 const dirty=git(root,'status','--porcelain');
 return {schema:MEASUREMENT_SCHEMA,commit:git(root,'rev-parse','HEAD'),dirty:dirty===null?null:dirty!=='',platform:`${process.platform}-${process.arch}`,node:process.version,
  started:jst(started),seconds:Number(((performance.now()-clock)/1000).toFixed(1)),cpu_count:os.availableParallelism(),load:os.loadavg().map(v=>Number(v.toFixed(1))),jobs,runs};
}

/** An earlier record with the runs of a new one put in place of the runs of the same tests. */
// A new run that could not be used does not take the place of a usable old one: the old one is kept, and the failed
// try is listed (update_failed), so a failed retry never turns a measurement that could be compared into one that
// cannot.
export function updateRecord(old,fresh){
 const oldRuns=new Map(old.runs.map(r=>[r.test,r]));
 const failed=[],taken=[];
 for(const run of fresh.runs){
  if(!usableRun(run)&&oldRuns.has(run.test)&&usableRun(oldRuns.get(run.test))){failed.push({test:run.test,exit:run.exit,signal:run.signal??null,reason:run.reason??null});continue;}
  taken.push(run);
 }
 const replaced=new Set(taken.map(r=>r.test));
 const runs=[...old.runs.filter(r=>!replaced.has(r.test)),...taken].sort((a,b)=>compare(a.test,b.test));
 return {...fresh,runs,updated_from:{started:old.started,commit:old.commit,kept:runs.length-taken.length},update_failed:failed};
}

/** The static graph against the measurement, per measured test file. */
// onlyFunctions: only these functions are counted (the pairs, the misses, the false positives); the every-run check counts
// the affected test files on the functions the change wrote, the misses the change can make. skipPairs: the pairs
// `${test file}\t${function}` not counted (the known misses), and only those: the same function run by another test file
// is counted.
export function compareGraph(root,record,{config=readConfig(root),graph=null,onlyFunctions=null,skipPairs=null}={}){
 graph??=staticGraph(root,{files:trackedFiles(root)});
 const byId=new Map(graph.nodes.map(n=>[n.id,n]));
 const isSource=id=>{const n=byId.get(id);return n&&n.kind==='function'&&n.props.role==='source'&&!id.endsWith(`#${MODULE}`);};
 const only=onlyFunctions&&new Set(onlyFunctions);
 const skip=skipPairs&&new Set(skipPairs);
 const counted=(id,file)=>isSource(id)&&(!only||only.has(id))&&!skip?.has(`${file}\t${id}`);
 const certainNext=adjacency(graph.edges,CERTAIN),possibleNext=adjacency(graph.edges,POSSIBLE);
 const unreadAt=new Set(graph.unread.map(u=>u.node));
 const totals={compared_runs:0,stale_functions:0,pairs_executed:0,certain:{tp:0,fp:0,fn:0},possible:{tp:0,fp:0,fn:0},misses:{},silent:0,stale:0,lcov:{both:0,graph_only:0,lcov_only:0}};
 const examples={false_positive:[],miss:{},silent:[],lcov_mismatch:[],stale:[]};
 const anyExecuted=new Set(),anyCertain=new Set(),anyPossible=new Set(),lcovHit=new Map();
 const skippedRuns=[];
 for(const run of record.runs){
  if(!run.test.startsWith('test:')||run.test.includes('#'))continue;
  const file=run.file;
  if(byId.get(run.test)?.props.hash!==run.hash){totals.stale++;continue;}
  // A run that did not finish measured only part of the file: compared, it would make every reached function a false
  // positive. It is left out and listed as not measured.
  if(!usableRun(run)){skippedRuns.push(`${file}（終了コード ${run.exit}${run.signal?`、${run.signal}`:''}、coverage の file ${run.processes}）`);continue;}
  const starts=graph.nodes.filter(n=>n.file===file&&(n.kind==='test'||n.kind==='helper')).map(n=>n.id);
  const certain=reach(starts,certainNext),possible=reach(starts,possibleNext);
  const complete=![...possible].some(id=>unreadAt.has(id));
  // A function changed or gone since the run is not compared silently: the run counts as stale and the comparison
  // fails until it is measured again.
  const changed=run.executed.filter(([id,hash])=>!id.endsWith(`#${MODULE}`)&&byId.get(id)?.props.hash!==hash&&(byId.get(id)===undefined||isSource(id)));
  if(changed.length){totals.stale_functions+=changed.length;if(examples.stale.length<10)examples.stale.push(`${file} → ${changed[0][0]}`);}
  totals.compared_runs++;
  const executed=new Set(run.executed.filter(([id,hash])=>byId.get(id)?.props.hash===hash).map(([id])=>id).filter(id=>counted(id,file)));
  const childOnly=new Set(run.childOnly);
  const linkedFiles=new Set([...possible].filter(id=>id.endsWith(`#${MODULE}`)).map(id=>byId.get(id)?.file));
  totals.pairs_executed+=executed.size;
  for(const id of executed)anyExecuted.add(id);
  for(const [kind,set] of [['certain',certain],['possible',possible]]){
   const source=[...set].filter(id=>counted(id,file));
   for(const id of source){if(executed.has(id))totals[kind].tp++;else{totals[kind].fp++;if(kind==='possible'&&examples.false_positive.length<10)examples.false_positive.push(`${file} → ${id}`);}}
   for(const id of executed)if(!set.has(id))totals[kind].fn++;
   for(const id of source)(kind==='certain'?anyCertain:anyPossible).add(id);
  }
  for(const id of executed){
   if(possible.has(id))continue;
   const node=byId.get(id);
   // A miss is explained only when its file is not linked at all and the test reaches an unread place, which may be
   // what loads it. A function of a file the graph does link, but not the function, is a miss of the extractor:
   // silent, whatever else the test reaches.
   const linked=linkedFiles.has(node.file);
   const cause=`${childOnly.has(id)?'起動した process の中':'試験の process の中'}・${linked?'file は線でつながるが、関数への線が無い（callback・method・getter・event など）':'file を読み込む線が無い（動的 import・require・起動）'}`;
   totals.misses[cause]=(totals.misses[cause]??0)+1;
   const list=(examples.miss[cause]??=[]);
   if(list.length<10)list.push(`${file} → ${id}`);
   if(linked||complete){totals.silent++;if(examples.silent.length<15)examples.silent.push(`${file} → ${id}（${cause}）`);}
  }
  // The projection of V8's ranges onto functions, against the lcov of the same run, by the line each function starts on.
  const mine=new Map();
  for(const [id] of run.executed){const n=byId.get(id);if(n&&!id.endsWith(`#${MODULE}`)&&n.kind!=='test')mine.set(`${n.file}:${n.line}`,true);}
  const lcovLines=new Map();
  for(const [key,hit] of run.lcov){
   if(isSourceFile(graph,key))lcovHit.set(key,(lcovHit.get(key)??false)||hit);
   lcovLines.set(lineOfKey(key),(lcovLines.get(lineOfKey(key))??false)||hit);
  }
  for(const [key,hit] of lcovLines){
   if(!hit)continue;
   if(mine.has(key))totals.lcov.both++;else{totals.lcov.lcov_only++;if(examples.lcov_mismatch.length<10)examples.lcov_mismatch.push(`${file}: lcov だけ ${key}`);}
  }
  const lcovSet=new Set([...lcovLines].filter(([,hit])=>hit).map(([key])=>key));
  for(const key of mine.keys())if(!lcovSet.has(key)&&!/^test\//.test(key)){totals.lcov.graph_only++;if(examples.lcov_mismatch.length<10)examples.lcov_mismatch.push(`${file}: グラフだけ ${key}`);}
 }
 const fn=k=>totals[k].fn,tp=k=>totals[k].tp,fp=k=>totals[k].fp;
 const metric=k=>({precision:tp(k)+fp(k)?tp(k)/(tp(k)+fp(k)):null,recall:tp(k)+fn(k)?tp(k)/(tp(k)+fn(k)):null});
 const denominator=graph.nodes.filter(n=>n.kind==='function'&&n.props.role==='source'&&!n.id.endsWith(`#${MODULE}`)).length;
 const lcovSource=[...lcovHit];
 const silentRatio=totals.pairs_executed?totals.silent/totals.pairs_executed:0;
 // All misses, whatever their cause, against a limit of their own: unread places that explain a miss still hide it.
 const missCount=Object.values(totals.misses).reduce((a,b)=>a+b,0);
 const missRatio=totals.pairs_executed?missCount/totals.pairs_executed:0;
 const limit=config.silentMissLimit??null,missLimit=config.missLimit??null;
 const overSilent=limit!==null&&silentRatio>limit.ratio,overMiss=missLimit!==null&&missRatio>missLimit.ratio;
 // Not a pass when nothing could be compared, or a run or a function changed since it was measured.
 const invalid=[
  ...(totals.compared_runs===0||totals.pairs_executed===0?['比べられた run が無い（試験の file 全体の run で、使えて、測った後に変わっていない物）']:[]),
  ...(totals.stale?[`測った後に変わった試験の file が ${totals.stale} 件ある`]:[]),
  ...(totals.stale_functions?[`測った後に変わったか消えた関数が ${totals.stale_functions} 件ある`]:[]),
 ];
 return {totals,examples,certain:metric('certain'),possible:metric('possible'),silent_ratio:silentRatio,limit,miss_count:missCount,miss_ratio:missRatio,miss_limit:missLimit,
  over:overSilent||overMiss,over_silent:overSilent,over_miss:overMiss,invalid,skippedRuns,
  rates:{denominator,graph_certain:anyCertain.size,graph_possible:anyPossible.size,executed:anyExecuted.size,
   tool_functions:lcovSource.length,tool_hit:lcovSource.filter(([,hit])=>hit).length,tool_keys:lcovSource.some(([key])=>key.includes('\t'))?'function':'line'}};
}
/**
 * The check the npm test runs every time, in two parts, each compared on its own against both limits, so the misses of
 * one part are not diluted by the other.
 * - The sample (fixed): every function, as the limits were set from. A sample run that cannot be used fails.
 * - The test files the change from the base affects (affectedTests: their covers edges reach a function of a changed
 *   source file), at most config.affected.cap, each run stopped at config.affected.timeout_seconds. They are compared on
 *   the functions the change wrote (changedFunctions), so the misses counted are the ones the change can make: a miss in
 *   code the change did not touch is the sample's and the whole measurement's to find. An affected run that cannot be
 *   used (stopped at its limit, failed), and a part in which no changed function ran, is not compared and is listed, as
 *   are the test files over the cap and the changed source files no covers edge reaches.
 * One static graph serves the selection, the measure and the comparison.
 */
export async function everyRunCheck(root,{config=readConfig(root),env=process.env,exclude=[],jobs=2}={}){
 if(!config.affected)fail('.agent-skill-chain/fn-test-graph.json に affected（cap・timeout_seconds・reason）が無い');
 const graph=staticGraph(root,{files:trackedFiles(root)});
 const change=changedFiles(root,{env});
 const affected=affectedTests(graph,change.files,{exclude:[...config.sample,...exclude],cap:config.affected.cap});
 const written=changedFunctions(root,graph,change.commit,affected.changedSource);
 const failures=[];
 // The known misses (known, check missed-function): a changed function listed there is not counted in the test files the
 // entry lists, and is reported; the same function run without an edge by another test file is counted. A listed entry
 // the graph now reaches, whose function is gone, or whose test file is not a test file of the graph, fails as
 // stale-known, as the build does.
 const knownMissed=config.known.filter(k=>k.check===MISSED_FUNCTION);
 const held=new Set(missedFunctionFindings(graph,knownMissed).map(f=>f.node));
 for(const k of knownMissed)if(!held.has(k.node))failures.push(`stale-known ${MISSED_FUNCTION} ${k.node}: .agent-skill-chain/fn-test-graph.json の known に当たる見落としが無い（関数が無いか、線が届くか、tests の file が試験の file でない）。消すか直す`);
 const skipPairs=knownMissed.filter(k=>held.has(k.node)&&written.has(k.node)).flatMap(k=>k.tests.map(file=>`${file}\t${k.node}`)).sort(compare);
 const listed=skipPairs.map(p=>p.replace('\t',' → '));
 const run=async(files,timeoutSeconds,onlyFunctions,skipPairs=null)=>{
  const record=await measure(root,{files,jobs,graph,timeoutSeconds});
  const compared=compareGraph(root,record,{config,graph,onlyFunctions,skipPairs});
  const unusable=record.runs.filter(r=>!usableRun(r)).map(r=>`${r.file}（終了コード ${r.exit}${r.signal?`、${r.signal}`:''}${r.reason?`、${r.reason}`:''}、${r.seconds} 秒）`);
  return {files,record,compared,unusable};
 };
 const judge=(name,c)=>{
  for(const reason of c.invalid)failures.push(`${name}: ${reason}`);
  if(c.over)failures.push(`${name}: 黙った見落とし ${c.totals.silent}、見落とし ${c.miss_count} / ${c.totals.pairs_executed}（${[...c.examples.silent,...Object.values(c.examples.miss).flat()].slice(0,10).join('、')}）`);
 };
 let sample=null;
 if(!config.sample.length)failures.push('sample が無い');
 else{
  sample=await run(config.sample,DEFAULT_TIMEOUT_SECONDS,null);
  if(sample.unusable.length)failures.push(`sample の run が使えない: ${sample.unusable.join('、')}`);
  judge('sample',sample.compared);
 }
 let measured=null;
 if(affected.selected.length&&written.size){
  measured=await run(affected.selected.map(s=>s.file),config.affected.timeoutSeconds,written,skipPairs);
  // Nothing to compare (every run unusable, or no changed function ran) is listed, not passed silently and not failed.
  measured.notCompared=measured.compared.totals.compared_runs===0||measured.compared.totals.pairs_executed===0;
  if(!measured.notCompared)judge('affected',measured.compared);
 }
 return {base:change,cap:config.affected.cap,affected,changedFunctions:[...written].sort(compare),knownMissed:listed,sample,measured,failures};
}
/** What the every-run check measured and left out, for the test's output. */
export function everyRunReport(result){
 const {base,affected,sample,measured}=result,list=xs=>xs.length?xs.join('、'):'なし';
 // The test files the run did not compare (over the cap, or stopped at the limit or failed): named, with the commands that
 // measure them at measure's own limit and compare them.
 const left=[...affected.leftOut.map(s=>s.file),...(measured?measured.record.runs.filter(r=>!usableRun(r)).map(r=>r.file):[])];
 const ratio=c=>`見落とし ${c.miss_count} / ${c.totals.pairs_executed}（${pct(c.miss_ratio)}）、黙った見落とし ${c.totals.silent}（${pct(c.silent_ratio)}）`;
 return [
  `変更の base: ${base.commit}（${base.how}）、変わった file ${base.files.length}、そのうちソース ${affected.changedSource.length}`,
  `sample: ${sample?`${sample.files.length} file、${sample.record.seconds} 秒、${ratio(sample.compared)}`:'無い'}`,
  `影響を受ける試験（候補 ${affected.selected.length+affected.leftOut.length}、上限 ${result.cap}）: ${list(affected.selected.map(s=>`${s.file}（関数 ${s.functions.length}）`))}`,
  `変更が書いた関数（新しいか、本文が base と違う）: ${result.changedFunctions.length}`,
  `known の見落としで数えなかった組（${MISSED_FUNCTION}。試験の file → 関数）: ${list(result.knownMissed??[])}`,
  ...(measured?[`影響を受ける試験の測定（変更が書いた関数で比べる）: ${measured.record.seconds} 秒、${measured.notCompared?'比べられなかった（使える run が無いか、変更が書いた関数を通った run が無い）':ratio(measured.compared)}`,`影響を受ける試験のうち比べなかった run（測れなかった）: ${list(measured.unusable)}`]:[]),
  `上限を超えて測らなかった試験: ${list(affected.leftOut.map(s=>`${s.file}（関数 ${s.functions.length}）`))}`,
  `sample などで除いた試験: ${list(affected.excluded)}`,
  `covers の線が届かない、変わったソース: ${list(affected.uncovered)}`,
  ...(left.length?[`比べなかった試験を手で測って比べる（1 file の時間の上限は measure の既定の ${DEFAULT_TIMEOUT_SECONDS} 秒。--timeout-seconds で変えられる）: node scripts/fn-test-graph-measure.mjs measure --out <記録> ${left.map(f=>`--file ${f}`).join(' ')} の後に node scripts/fn-test-graph-measure.mjs compare --measurement <記録>`]:[]),
 ];
}
const sourceFiles=new WeakMap();
function isSourceFile(graph,key){
 let set=sourceFiles.get(graph);
 if(!set){set=new Set(graph.files.filter(f=>graph.roleOf.get(f)==='source'));sourceFiles.set(graph,set);}
 return set.has(fileOfKey(key));
}

const pct=v=>v===null?'—':`${(100*v).toFixed(1)}%`;
export function compareReport(result,record){
 const {totals:t,rates:r}=result,lines=[];
 lines.push(`グラフと coverage の道具（node --experimental-test-coverage と NODE_V8_COVERAGE）の比較`);
 lines.push(`測定: ${record.started}、commit ${record.commit}${record.dirty?'（未 commit の変更あり）':''}、${record.platform}、Node ${record.node}、${record.runs.length} 回、${record.seconds} 秒（並列 ${record.jobs}、load ${record.load.join(' ')}）`);
 if(t.stale)lines.push(`- 測った後に変わった試験の file: ${t.stale} 件（比べていない。測り直す）`);
 if(result.skippedRuns.length)lines.push(`- 測れなかった run（比べていない）: ${result.skippedRuns.length} 件（${result.skippedRuns.slice(0,10).join('、')}）`);
 lines.push('',`## 試験の file × ソースの関数（実測で通った組 ${t.pairs_executed}）`);
 lines.push(`- 呼ぶ式でつながる線だけ（calls）: 適合率 ${pct(result.certain.precision)}、再現率 ${pct(result.certain.recall)}（一致 ${t.certain.tp}、誤検出 ${t.certain.fp}、見落とし ${t.certain.fn}）`);
 lines.push(`- かもしれないを含む: 適合率 ${pct(result.possible.precision)}、再現率 ${pct(result.possible.recall)}（一致 ${t.possible.tp}、誤検出 ${t.possible.fp}、見落とし ${t.possible.fn}）`);
 lines.push('- 誤検出の例（グラフでは届くのに実行されていない）:',...result.examples.false_positive.map(x=>`  - ${x}`));
 lines.push(`- 見落とし（実行されたのに線が無い）: ${result.miss_count} 件、実測の組の ${pct(result.miss_ratio)}${result.miss_limit?`（基準 ${pct(result.miss_limit.ratio)}: ${result.miss_limit.reason}）`:'（基準は未設定）'}。原因:`);
 for(const [cause,n] of Object.entries(t.misses).sort((a,b)=>b[1]-a[1]))lines.push(`  - ${cause}: ${n} 件。例: ${(result.examples.miss[cause]??[]).slice(0,3).join('、')}`);
 lines.push(`- 黙った見落とし（file はつながるのに関数への線が無いか、読めない所も無いのに線が無い）: ${t.silent} 件、実測の組の ${pct(result.silent_ratio)}${result.limit?`（基準 ${pct(result.limit.ratio)}: ${result.limit.reason}）`:'（基準は未設定）'}`);
 for(const x of result.examples.silent.slice(0,10))lines.push(`  - ${x}`);
 lines.push('',`## グラフの実測の線と lcov の照合（関数の始まる行で）: 一致 ${t.lcov.both}、lcov だけ ${t.lcov.lcov_only}、グラフだけ ${t.lcov.graph_only}`,...result.examples.lcov_mismatch.map(x=>`  - ${x}`));
 lines.push('',`## 関数の率（分母: 役割 source の関数 ${r.denominator}）`);
 lines.push(`- グラフ（呼ぶ式でつながる線）: ${r.graph_certain}（${pct(r.graph_certain/r.denominator)}）`);
 lines.push(`- グラフ（かもしれないを含む）: ${r.graph_possible}（${pct(r.graph_possible/r.denominator)}）`);
 lines.push(`- 実測（V8 の範囲を関数へ写した物）: ${r.executed}（${pct(r.executed/r.denominator)}）`);
 lines.push(`- 道具（lcov の FN、読み込まれた source の file だけ。${r.tool_keys==='line'?'古い記録なので行の単位（同じ行の関数は 1 つに数える）':'関数の単位'}）: ${r.tool_hit} / ${r.tool_functions}（${pct(r.tool_functions?r.tool_hit/r.tool_functions:null)}）。グラフの分母では ${pct(r.tool_hit/r.denominator)}`);
 lines.push(`- 率の差（道具 − グラフ、グラフの分母で）: 呼ぶ式でつながる線 ${pct((r.tool_hit-r.graph_certain)/r.denominator)}、かもしれないを含む ${pct((r.tool_hit-r.graph_possible)/r.denominator)}`);
 lines.push('','道具が測るのは「実行された」ことで、「確かめた（assert）」ことではない。coverage の率が高くても、結果を確かめているとは限らない。');
 lines.push('','## このグラフで見えない物',...OUTSIDE.map(([k,v])=>`- ${k}: ${v}`));
 for(const reason of result.invalid)lines.push('',`✖ 比較が成り立たない: ${reason}。測り直す${result.examples.stale.length?`（例: ${result.examples.stale.slice(0,3).join('、')}）`:''}`);
 if(result.over_silent)lines.push('',`✖ 黙った見落としが基準を超えた（${pct(result.silent_ratio)} > ${pct(result.limit.ratio)}）。抽出器を直すか、読めない所として出す`);
 if(result.over_miss)lines.push('',`✖ 見落とし（原因によらず）が基準を超えた（${pct(result.miss_ratio)} > ${pct(result.miss_limit.ratio)}）。抽出器を直す`);
 return lines.join('\n')+'\n';
}

function options(argv){
 const o={root:DEFAULT_ROOT,files:[],jobs:null,out:null,perTest:null,measurement:null,update:null,timeout:DEFAULT_TIMEOUT_SECONDS,sample:false,json:false};
 for(let i=0;i<argv.length;i++){
  const a=argv[i],value=()=>{if(i+1>=argv.length)fail(`${a} に値が要る`);return argv[++i];};
  if(a==='--root')o.root=path.resolve(value());
  else if(a==='--file')o.files.push(value());
  else if(a==='--jobs')o.jobs=Number(value());
  else if(a==='--out')o.out=path.resolve(value());
  else if(a==='--per-test')o.perTest=value();
  else if(a==='--measurement')o.measurement=path.resolve(value());
  else if(a==='--update')o.update=path.resolve(value());
  else if(a==='--timeout-seconds')o.timeout=Number(value());
  else if(a==='--sample')o.sample=true;
  else if(a==='--json')o.json=true;
  else fail(`知らない引数: ${a}`);
 }
 return o;
}
export async function main(command,argv){
 const o=options(argv);
 if(command==='measure'){
  const files=o.sample?readConfig(o.root).sample:o.files.length?o.files:o.perTest?[o.perTest]:null;
  if(o.sample&&files.length===0)fail('.agent-skill-chain/fn-test-graph.json に sample が無い');
  const out=o.out??path.join(fs.mkdtempSync(path.join(os.tmpdir(),'asc-fn-measure-')),'measurement.json');
  const blocksDir=`${out.replace(/\.json$/,'')}-blocks`;
  fs.mkdirSync(blocksDir,{recursive:true});
  const measured=await measure(o.root,{files,jobs:o.jobs??undefined,perTest:o.perTest,timeoutSeconds:o.timeout,blocksDir});
  // --update: only the given files are measured again; their runs replace the old ones and the rest are kept.
  const record=o.update?updateRecord(readMeasurement(o.update),measured):measured;
  fs.writeFileSync(out,JSON.stringify(record));
  process.stdout.write(`測定: ${record.runs.length} 回、${record.seconds} 秒、記録 ${out}（block の範囲 ${blocksDir}）\n`);
  return record.runs.some(r=>r.exit!==0)?2:0;
 }
 if(!o.measurement)fail('compare には --measurement <file> が要る');
 const record=readMeasurement(o.measurement);
 const result=compareGraph(o.root,record);
 process.stdout.write(o.json?JSON.stringify(result,null,1)+'\n':compareReport(result,record));
 return result.over||result.invalid.length?2:0;
}

if(process.argv[1]&&fileURLToPath(import.meta.url)===fs.realpathSync(process.argv[1])){
 main(process.argv[2],process.argv.slice(3)).then(code=>{process.exitCode=code;},error=>{process.stderr.write(`${error instanceof BuildError?error.message:error.stack}\n`);process.exitCode=1;});
}
