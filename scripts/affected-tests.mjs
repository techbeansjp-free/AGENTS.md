#!/usr/bin/env node
/**
 * The check of the tests a change reaches (while editing, and before a commit in this repository): only the test files the change reaches, chosen from the function-level graph of tests
 * and source (scripts/fn-test-graph.mjs) and, when given, a measurement of it (scripts/fn-test-graph-measure.mjs).
 * Development only: scripts/ is not distributed.
 *
 * #2599 (#2681 item 10, Fable and Astra agreed 2026-12-29): in this repository it is also the check before a commit:
 * `review-run <wt> --pre-commit`, whose --test-command is this command (the command itself, never a list of the files
 * it chose), given by defaultTestCommand of this repository's light-path.json (#2836). The review gets the command and its counts, not "every test passed"; the pass is reused
 * only for the same tree and the same command; before the merge the required CI runs every test file. It is not
 * declared as testCommand in light-path.json (that would make merge-check, local-check and the re-check gate run it),
 * and it is not distributed: a project without a required check passes merge-check on the recorded command alone.
 * Every output says how many of all were chosen, and whether the whole suite has run; a selection of none runs all.
 * #2836: --run first takes one of the machine's test slots (default 2 here, ASC_TEST_SLOTS), and without --jobs runs
 * at most the CPUs shared by the slots as test processes at once, the cucumber processes of the BDD suite included; the
 * wait and its reason are printed (localSlotEnv, localJobs, shareJobs).
 *
 * What it chooses (the test files `npm test` runs; the working tree against the base of the change, not HEAD):
 * - the test files whose tests or helpers reach a changed unit by the static edges (calls, may_reach, covers), or whose
 *   run in the measurement executed it;
 * - the test files a known miss (.agent-skill-chain/fn-test-graph.json, check missed-function) lists for a changed
 *   function;
 * - the changed test files;
 * - the test files that read the repository's own files as data (repositoryReaders): a test, or a helper or step it
 *   imports, that takes the repository's directory from where it is (import.meta, so every new URL(…, import.meta.url)
 *   whatever it names; __dirname, process.cwd(), a call on '.') is chosen for every changed code file; one that names a
 *   path of the repository in a string (a tracked file or directory) is chosen when a changed file is that path or
 *   under it;
 * - always: the test files the configuration lists (.agent-skill-chain/affected-tests.json, always: the ones that run the
 *   package as a user would), and the test files whose static reach is incomplete (a process started or a module loaded
 *   by a computed name, eval) and that have no usable run in the measurement, or whose body changed since it.
 * #2921: the BDD suite (test/test_bdd_suite.mjs) runs only the features whose step file (or a step file that imports it)
 * the change reaches or changed, by the inverse of stepsFor (scripts/bdd-check.mjs), given to the suite by --run in
 * ASC_BDD_FEATURES (with the marker ASC_BDD_FEATURES_BY). A changed feature file is data other tests read: every test
 * file, as before. The suite runs whole for any reason of its own (a line to it, an incomplete reach without a fresh run
 * of it, a measured line of its run into code of no step file, every feature reached). A test file of the configuration's outside (run only by a CI workflow) that the change reaches is noted.
 * A changed unit is a function whose body differs from the base (or is new). A change outside the functions (the top
 * level: imports, constants, tables), a function removed, or a new file makes every unit of the file changed, the top
 * level included, whose importers the static edges reach.
 *
 * It falls back to every test file (and says why) when it cannot narrow safely: a changed file that is not JavaScript
 * (documents, package.json, JSON, workflows), a test helper or fixture, a file of the selection itself (this file, the
 * code this file imports, through any number of files, the measure, the configuration of the selection and of the graph,
 * the file roles), a test file npm test does not run (a step file of a feature aside), an always or outside entry that matches no file, a changed path the graph does
 * not have (deleted, no role, not parsed); a measurement made at another commit than the base, with uncommitted
 * changes, or whose recorded body hash differs from a function of a file the change did not touch; a selection miss
 * recorded in the configuration (misses); and any failure to judge.
 *
 * Usage:
 *   node scripts/affected-tests.mjs [--root <repo>] [--measurement <record>] [--run] [--jobs <n>] [--json]
 *   node scripts/affected-tests.mjs audit --log <CI log> [--root <repo>] [--measurement <record>] [--json]
 * audit: the test files a CI run of everything failed (read from its log), against what this selection chooses for the
 * same tree. A failed test file the selection would not have chosen is a selection miss: it is written into the
 * configuration's misses (exit 2), and from then on every selection falls back to every test file until the cause (the
 * graph, the extractor, this selection) is fixed and the entry removed in a reviewed change.
 * Exit 0: chosen (with --run: the chosen tests passed); 1: could not choose or run (no list of every test file, a
 * chosen test failed, a log that reports failures but names no file); 2 (audit): a selection miss was recorded.
 */
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {performance} from 'node:perf_hooks';
import {globMatcher} from '../src/code-graph-ontology.mjs';
import {extractFile,resolveSource} from './fn-test-graph-extract.mjs';
import {ISOLATED_GIT_ARGS,isolatedGitEnv} from '../src/source-limits.mjs';
import {CONFIG_FILE as GRAPH_CONFIG_FILE,MISSED_FUNCTION,changedFiles,idOf,readConfig as readGraphConfig,readMeasurement,reach,staticGraph,trackedFiles,usableRun} from './fn-test-graph.mjs';
import {CODE,CONFIG_FILE as ROLES_FILE} from './file-graph-check.mjs';
import {featuresByStep,FEATURES_BY,FEATURES_BY_ENV,FEATURES_ENV} from './bdd-check.mjs';
import os from 'node:os';
import {SLOTS_ENV,WAIT_ENV,slotNote,slotSettings,testSlotLease} from '../src/test-slots.mjs';

const HERE=path.dirname(fileURLToPath(import.meta.url));
export const DEFAULT_ROOT=path.resolve(HERE,'..');
export const CONFIG_FILE='.agent-skill-chain/affected-tests.json';
export const CONFIG_SCHEMA='affected-tests/v1';
/**
 * The files of the selection that are not code it imports: a change to one of them changes what is chosen, so it never
 * narrows itself. The code of the selection is this file and everything it imports (selectorFiles), read from the graph,
 * so a new import cannot be forgotten here. The measure is listed: it makes the records the selection reads.
 */
export const SELECTOR_CONFIG=[CONFIG_FILE,GRAPH_CONFIG_FILE,ROLES_FILE,'scripts/fn-test-graph-measure.mjs'];
export const SELECTOR_ENTRY='scripts/affected-tests.mjs';
/** This file and every file it imports, statically, through any number of files (imports, re-exports), and the configuration. */
export function selectorFiles(graph){
 const parsed=new Set(graph.recs.keys());
 const seen=new Set([SELECTOR_ENTRY,...SELECTOR_CONFIG]),queue=[SELECTOR_ENTRY];
 // A repository without this file (the selection run on another one with --root): none of its code is the selection's.
 while(queue.length){
  const rec=graph.recs.get(queue.pop());
  if(!rec)continue;
  const sources=[...rec.imports.map(i=>i.source),...rec.stars,...[...rec.exports.values()].flatMap(e=>[e.import?.source,e.ns].filter(Boolean))];
  for(const source of sources){const to=resolveSource(source,rec.file,parsed);if(to&&!seen.has(to)){seen.add(to);queue.push(to);}}
 }
 return seen;
}
const git=(root,args)=>spawnSync('git',[...ISOLATED_GIT_ARGS,...args],{cwd:root,env:isolatedGitEnv(),encoding:'utf8',maxBuffer:256*1024*1024});
/** The edges a test reaches a unit by, read backwards from the changed units. */
const STATIC=new Set(['calls','may_reach','covers']);
const compare=(a,b)=>a<b?-1:a>b?1:0;
const isObject=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);

export class SelectError extends Error{}
const fail=message=>{throw new SelectError(`affected-tests: ${message}`);};

/** The configuration: always (globs with a reason) and misses (the recorded selection misses). Any doubt fails. */
export function readConfig(root){
 let config;
 try{config=JSON.parse(fs.readFileSync(path.join(root,CONFIG_FILE),'utf8'));}catch(error){fail(`${CONFIG_FILE} を読めない（${error.code??error.message}）`);}
 if(!isObject(config)||config.schema!==CONFIG_SCHEMA)fail(`${CONFIG_FILE} の schema が ${CONFIG_SCHEMA} でない`);
 for(const key of Object.keys(config))if(!['#','schema','always','outside','misses'].includes(key))fail(`${CONFIG_FILE} に定義の無い ${key} がある`);
 if(!Array.isArray(config.always)||!config.always.every(a=>isObject(a)&&typeof a.glob==='string'&&a.glob!==''&&typeof a.reason==='string'&&a.reason!==''))fail(`${CONFIG_FILE}: always は {glob, reason} の配列`);
 if(config.outside!==undefined&&!(Array.isArray(config.outside)&&config.outside.every(a=>isObject(a)&&typeof a.glob==='string'&&a.glob!==''&&typeof a.reason==='string'&&a.reason!=='')))fail(`${CONFIG_FILE}: outside は {glob, reason} の配列`);
 if(!Array.isArray(config.misses)||!config.misses.every(m=>isObject(m)&&typeof m.file==='string'&&typeof m.commit==='string'&&typeof m.reason==='string'))fail(`${CONFIG_FILE}: misses は {file, commit, reason, ...} の配列`);
 return {always:config.always.map(a=>({...a,test:globMatcher(a.glob)})),outside:(config.outside??[]).map(a=>({...a,test:globMatcher(a.glob)})),misses:config.misses};
}

/** The test files npm test runs: the globs of `node --test <globs>` in package.json, matched against the files. */
export function npmTestFiles(root,files){
 let scripts;
 try{scripts=JSON.parse(fs.readFileSync(path.join(root,'package.json'),'utf8')).scripts;}catch(error){fail(`package.json を読めない（${error.code??error.message}）`);}
 const command=String(scripts?.test??'');
 const m=/^node --test((?: [^\s'"`$|&;<>()]+)+)$/.exec(command.trim());
 if(!m)fail(`npm test（${command||'無い'}）が node --test <glob> の形でないので、全部の試験を決められない`);
 const globs=m[1].trim().split(' ').filter(a=>!a.startsWith('-'));
 if(!globs.length)fail(`npm test（${command}）に試験の file の glob が無い`);
 const tests=globs.map(globMatcher);
 const all=files.filter(f=>tests.some(t=>t(f))).sort(compare);
 if(!all.length)fail(`npm test の glob（${globs.join(' ')}）に当たる file が無い`);
 return all;
}

/** The text of a file with each top-level function (a unit directly under the module) replaced by its name. */
function skeleton(text,rec){
 const spans=rec.units.filter(u=>u.parent===0).sort((a,b)=>a.start-b.start);
 let out='',at=0;
 for(const u of spans){if(u.start<at)continue;out+=text.slice(at,u.start)+`\0${u.name}\0`;at=u.end;}
 return out+text.slice(at);
}
/**
 * The units a change wrote in one parsed file: the functions whose body differs from the base or that are new; every
 * unit of the file (the top level included) when the file is new, a function is gone, or the text outside the
 * functions differs. `whole` says which.
 */
export function changedUnits(root,graph,base,file){
 const rec=graph.recs.get(file);
 const all=rec.ids.slice();
 const p=git(root,['show',`${base}:${file}`]);
 if(p.status!==0)return {ids:all,whole:'base に無い file'};
 let prior;
 try{prior=extractFile(file,p.stdout,rec.role);}catch{return {ids:all,whole:'base の file を読めない'};}
 const old=new Map();
 prior.units.forEach((unit,i)=>{const id=idOf(prior,i);old.set(id,[...(old.get(id)??[]),unit.hash]);});
 const now=new Map();
 rec.units.forEach((unit,i)=>{const id=rec.ids[i];now.set(id,[...(now.get(id)??[]),unit.hash]);});
 if([...old.keys()].some(id=>!now.has(id)))return {ids:all,whole:'消えた関数がある'};
 const current=fs.readFileSync(path.join(root,file),'utf8');
 if(skeleton(current,rec)!==skeleton(p.stdout,prior))return {ids:all,whole:'関数の外が変わった'};
 const ids=[...now].filter(([id,hashes])=>id!==rec.ids[0]&&JSON.stringify(hashes)!==JSON.stringify(old.get(id)??null)).map(([id])=>id);
 return {ids,whole:null};
}

/** The test files whose static reach comes to a place it cannot read: their reach may be anything. */
function incompleteTests(graph,testFiles){
 const reverse=new Map();
 for(const e of graph.edges)if(e.kind==='calls'||e.kind==='may_reach'){if(!reverse.has(e.to))reverse.set(e.to,[]);reverse.get(e.to).push(e.from);}
 const fileOf=new Map(graph.nodes.map(n=>[n.id,n.file]));
 return new Set([...reach(graph.unread.map(u=>u.node),reverse)].map(id=>fileOf.get(id)).filter(f=>testFiles.has(f)));
}

/** Forms by which a file takes the repository's own directory, whatever it then reads from it. */
const ROOT_ANCHOR=/\bimport\.meta\.(?:url|dirname|filename)\b|\b__dirname\b|\b__filename\b|\bprocess\.cwd\s*\(/;
const QUOTED=/(['"`])([^'"`\s$\\]+)\1/g;
/** A call whose first argument is the current directory (the repository when npm test runs), string methods aside. */
const DOT_ARG=/([A-Za-z_$][\w$]*)\s*\(\s*(['"`])\.\/?\2\s*[,)]/g;
const STRING_METHODS=new Set(['split','join','startsWith','endsWith','includes','indexOf','lastIndexOf','replace','replaceAll','padStart','padEnd','at','concat','search','match','matchAll']);
/**
 * The test files and helpers that read the repository's own files as data, not by importing or running them (a check
 * of every source file, a test that parses a document): no edge of the graph reaches them from a changed file.
 * Read from the text, on the safe side: `root` when the file takes the repository's directory in any form (it may read
 * anything under it), and the paths it names in strings (a tracked file or directory). Every new URL(…, import.meta.url)
 * takes the directory, whatever it names: from a URL, a directory and then any path can be reached, and telling a file
 * from a directory by the shape of the string misses forms. A comment counts too: reading more is safe, reading less is
 * a miss.
 */
export function repositoryReaders(root,files,graph){
 const tracked=new Set(files),dirs=new Set();
 for(const f of files){const parts=f.split('/');for(let i=1;i<parts.length;i++)dirs.add(parts.slice(0,i).join('/'));}
 const readers=new Map();
 for(const file of files){
  const role=graph.roleOf.get(file);
  if((role!=='test'&&role!=='test-helper')||!CODE.test(file))continue;
  let text;
  try{text=fs.readFileSync(path.join(root,file),'utf8');}catch{continue;}
  let rootDir=false;
  const paths=new Set();
  if(ROOT_ANCHOR.test(text))rootDir=true;
  for(const m of text.matchAll(DOT_ARG))if(!STRING_METHODS.has(m[1]))rootDir=true;
  for(const m of text.matchAll(QUOTED)){const name=m[2].replace(/^\.\//,'').replace(/\/$/,'');if(tracked.has(name)||dirs.has(name))paths.add(name);}
  if(rootDir||paths.size)readers.set(file,{root:rootDir,paths});
 }
 return readers;
}
/** Whether a reader reads a changed file. */
const reads=(reader,file)=>reader.root||[...reader.paths].some(p=>file===p||file.startsWith(`${p}/`));
/** Every file that imports one of the given files, through any number of files, the given files included. */
const importBacks=new WeakMap();
function importersOf(graph,start){
 // #2921: the reverse imports are built once per graph (the step files call this once each).
 let back=importBacks.get(graph);
 if(!back){
  const parsed=new Set(graph.recs.keys());back=new Map();
  for(const rec of graph.recs.values()){
   const sources=[...rec.imports.map(i=>i.source),...rec.stars,...[...rec.exports.values()].flatMap(e=>[e.import?.source,e.ns].filter(Boolean))];
   for(const source of sources){const to=resolveSource(source,rec.file,parsed);if(!to)continue;if(!back.has(to))back.set(to,new Set());back.get(to).add(rec.file);}
  }
  importBacks.set(graph,back);
 }
 const seen=new Set(start),queue=[...start];
 while(queue.length)for(const from of back.get(queue.pop())??[])if(!seen.has(from)){seen.add(from);queue.push(from);}
 return seen;
}

/**
 * The measurement, checked against the base and the tree: made at the base, with nothing uncommitted, and every
 * recorded body of a file the change did not touch the same now. Returns the fallback reason, or the runs to use.
 */
function checkMeasurement(record,graph,base,changed){
 if(record.commit!==base)return {fallback:`測定の commit ${record.commit} が変更の base ${base} と違う（base で測り直す）`};
 if(record.dirty!==false)return {fallback:`測定に未 commit の変更があった（dirty ${record.dirty}）。base の clean な tree で測り直す`};
 const byId=new Map(graph.nodes.map(n=>[n.id,n]));
 const usable=record.runs.filter(usableRun);
 for(const run of usable){
  const pairs=[[run.test,run.hash,run.file],...run.executed.map(([id,hash])=>[id,hash,null])];
  for(const [id,hash,file] of pairs){
   const at=file??byId.get(id)?.file??/^[a-z-]+:([^#]+)/.exec(id)?.[1];
   if(!at||changed.has(at)||hash==null)continue;
   const node=byId.get(id);
   if(!node)return {fallback:`測定の ${id} が今のグラフに無い（変わっていない file ${at}）。測り直す`};
   if(node.props.hash!==hash)return {fallback:`本文の hash が測定と違う: ${id}（${hash} → ${node.props.hash}、変わっていない file ${at}）`};
  }
 }
 return {runs:usable};
}

/**
 * The selection. Returns {all, selected: [{file, why}], fallback: [reasons] (every test file is chosen), base, ...}.
 * Never throws: a failure to judge is a fallback.
 */
export function select(root,{measurement=null,env=process.env}={}){
 const started=performance.now();
 const result={all:[],selected:[],features:null,allFeatures:0,fallback:[],base:null,changed:[],measurement:measurement?{file:measurement}:null,notes:[]};
 const fallBack=reason=>{result.fallback.push(reason);};
 const finish=()=>{
  if(result.fallback.length){result.selected=result.all.map(file=>({file,why:['全部の試験に倒した']}));result.features=null;}
  result.seconds=Number(((performance.now()-started)/1000).toFixed(1));
  return result;
 };
 try{
  const files=trackedFiles(root);
  result.all=npmTestFiles(root,files);
  const config=readConfig(root);
  if(config.misses.length)fallBack(`選び漏れの記録がある（${CONFIG_FILE} の misses: ${config.misses.map(m=>m.file).join('、')}）。原因を直して記録を消すまで絞らない`);
  const graphConfig=readGraphConfig(root);
  const change=changedFiles(root,{env});
  result.base={commit:change.commit,how:change.how};
  result.changed=change.files;
  const graph=staticGraph(root,{files});
  const allSet=new Set(result.all);
  // An always entry that matches no test file of npm test (renamed, removed, misspelt) would drop that test silently.
  for(const a of config.always)if(!result.all.some(f=>a.test(f)))fallBack(`${CONFIG_FILE} の always の ${a.glob} に当たる試験の file が無い（改名・削除・書き誤り）。直すまで絞らない`);
  for(const a of config.outside)if(!files.some(f=>a.test(f)))fallBack(`${CONFIG_FILE} の outside の ${a.glob} に当たる file が無い（改名・削除・書き誤り）。直すまで絞らない`);
  const outside=file=>config.outside.find(a=>a.test(file));
  // #2921: the features of the BDD suite and the step files each is loaded for (bdd-check.mjs stepsFor), when npm test runs the suite.
  const bdd=allSet.has(BDD_SUITE)?featuresByStep(root):{steps:new Map(),features:[]};
  result.allFeatures=bdd.features.length;
  // A changed feature (.feature) is not narrowed: it is data other tests read (the graph of scenarios, the suite's lists), so it falls back as a file that is not JavaScript.
  const featureWhy=new Map(),changedSteps=new Set();
  const addFeature=(feature,reason)=>{if(!featureWhy.has(feature))featureWhy.set(feature,new Set());featureWhy.get(feature).add(reason);};
  const selector=selectorFiles(graph);
  const targets=new Set(),changedTests=new Set(),changedCode=[];
  for(const file of change.files){
   const role=graph.roleOf.get(file);
   if(selector.has(file)){fallBack(`選び方の道具かグラフの設定が変わった: ${file}`);continue;}
   if(!CODE.test(file)){fallBack(`JS 以外の file が変わった: ${file}`);continue;}
   if(role==='test-helper'||role==='fixture'){fallBack(`試験の helper・fixture が変わった: ${file}`);continue;}
   if(!fs.existsSync(path.join(root,file))||!graph.recs.has(file)){fallBack(`グラフに無い path が変わった: ${file}（${fs.existsSync(path.join(root,file))?`役割 ${role??'無し'}`:'消えた'}）`);continue;}
   changedCode.push(file);
   if(role==='test'){
    if(allSet.has(file)){changedTests.add(file);continue;}
    // #2921: a step file of a feature: its features run, and its functions are changed units like any code.
    if(!bdd.steps.has(file)){fallBack(`npm test が流さない試験の file が変わった: ${file}`);continue;}
    changedSteps.add(file);
   }
   const units=changedUnits(root,graph,change.commit,file);
   if(units.whole)result.notes.push(`${file}: file の全部の点を変わったとした（${units.whole}）`);
   for(const id of units.ids)targets.add(id);
  }
  if(result.fallback.length)return finish();
  const why=new Map();
  const add=(file,reason)=>{if(!allSet.has(file))return;if(!why.has(file))why.set(file,new Set());why.get(file).add(reason);};
  for(const file of changedTests)add(file,'変わった試験');
  // Static: every test and helper that reaches a changed unit, read backwards.
  const reverse=new Map();
  for(const e of graph.edges)if(STATIC.has(e.kind)){if(!reverse.has(e.to))reverse.set(e.to,[]);reverse.get(e.to).push(e.from);}
  const fileOf=new Map(graph.nodes.map(n=>[n.id,n.file]));
  const reached=reach([...targets],reverse);
  for(const id of reached)add(fileOf.get(id),'静的な線');
  // A test file npm test does not run itself (a step definition, run by the BDD suite through cucumber) that the change
  // reaches: the file that runs it is read from the measurement (a run that executed its code), never guessed.
  const unnamed=new Map();
  for(const id of reached){const f=fileOf.get(id);if(graph.roleOf.get(f)==='test'&&!allSet.has(f)){if(!unnamed.has(f))unnamed.set(f,[]);unnamed.get(f).push(id);}}
  for(const [f,ids] of unnamed){if(![...reach(ids,reverse)].some(id=>allSet.has(fileOf.get(id))))continue;unnamed.delete(f);}
  // Read as data: a test or helper that reads a changed file of the repository, and every test file that imports it. A
  // step definition among them is run by a file npm test runs, read from the measurement as above.
  for(const [reader,r] of repositoryReaders(root,files,graph)){
   const read=changedCode.filter(c=>reads(r,c));
   if(!read.length)continue;
   const reason=r.root?`リポジトリの file を読む（${reader} が置き場所から読む）`:`リポジトリの file を読む（${reader} が ${read.join('、')} を名指す）`;
   for(const f of importersOf(graph,[reader])){
    if(allSet.has(f))add(f,reason);
    else if(graph.roleOf.get(f)==='test'&&!unnamed.has(f))unnamed.set(f,[]);
   }
  }
  // #2921: a step file the change reaches or changed runs its features (the inverse of stepsFor), and so does every step
  // file that imports it (its definitions are registered by the import); a test file npm test runs that imports it is
  // chosen. A file of the configuration's outside (run by a CI workflow, never by npm test) that the change only reaches
  // is noted: every test file of npm test would not run it either. Any other stays unnamed (the measurement, or all).
  const stepReason=f=>changedSteps.has(f)?`変わった step（${f}）`:`step に変更が届く（${f}）`;
  for(const f of [...new Set([...unnamed.keys(),...changedSteps])]){
   if(!bdd.steps.has(f)){
    const o=outside(f);
    if(o){result.notes.push(`${f}: npm test は流さない（${o.reason}）。変更が届いても全部の試験に倒さない`);unnamed.delete(f);}
    continue;
   }
   unnamed.delete(f);
   for(const g of importersOf(graph,[f])){
    if(allSet.has(g))add(g,`${stepReason(f)}を import する`);
    else if(bdd.steps.has(g))for(const feature of bdd.steps.get(g))addFeature(feature,stepReason(f));
    else if(graph.roleOf.get(g)==='test'&&!unnamed.has(g))unnamed.set(g,[]);
   }
  }
  for(const k of graphConfig.known)if(k.check===MISSED_FUNCTION&&targets.has(k.node))for(const file of k.tests)add(file,`known の見落とし（${k.node}）`);
  for(const file of result.all)if(config.always.some(a=>a.test(file)))add(file,'always（integration・e2e）');
  // Measured: the runs of the measurement, when it describes the base.
  const fresh=new Set();
  if(measurement){
   const record=readMeasurement(measurement);
   result.measurement={file:measurement,commit:record.commit,started:record.started,runs:record.runs.length};
   const checked=checkMeasurement(record,graph,change.commit,new Set(change.files));
   if(checked.fallback){fallBack(checked.fallback);return finish();}
   const byId=new Map(graph.nodes.map(n=>[n.id,n]));
   for(const run of checked.runs){
    if(run.hash&&byId.get(run.test)?.props.hash===run.hash)fresh.add(run.file);
    const hit=run.executed.filter(([id])=>targets.has(id)).map(([id])=>id);
    if(!hit.length)continue;
    // #2921: the suite's run is of every feature at once; a unit it executed is put on features only when it is a unit
    // of a step file (run by that step file's features), else the whole suite runs.
    const stepOf=id=>{const file=fileOf.get(id)??/^[a-z-]+:([^#]+)/.exec(id)?.[1];return bdd.steps.has(file)?file:null;};
    if(run.file===BDD_SUITE&&hit.every(stepOf)){for(const id of hit)for(const feature of bdd.steps.get(stepOf(id)))addFeature(feature,`実測の線（${stepOf(id)}）`);}
    else add(run.file,'実測の線');
   }
   for(const [f] of unnamed){
    const runners=checked.runs.filter(run=>fresh.has(run.file)&&run.executed.some(([id])=>fileOf.get(id)===f||id.includes(`:${f}#`)));
    for(const run of runners)add(run.file,`実測で ${f} を流す`);
    if(runners.length)unnamed.delete(f);
   }
   result.measurement.usable=checked.runs.length;
  }
  if(unnamed.size){fallBack(`npm test が直接流さない試験の file（${[...unnamed.keys()].sort(compare).join('、')}）に変更が届き、それを流す試験の file が実測から分からない`);return finish();}
  // Always: a test whose static reach is incomplete, without a usable run of it as it is now.
  for(const file of incompleteTests(graph,allSet))if(!fresh.has(file))add(file,measurement?'spawn・動的 import（実測の線が無いか古い）':'spawn・動的 import（実測が無い）');
  // #2921: the suite runs whole for any reason of its own (a static or measured line to it, an incomplete reach without a
  // fresh run of it); else the features chosen, when they are not all of them.
  if(featureWhy.size){
   if(why.has(BDD_SUITE))result.notes.push(`選んだ feature ${featureWhy.size} 件は、${BDD_SUITE} の全体を流すので分けない（${[...why.get(BDD_SUITE)].sort(compare).join('、')}）`);
   else if(featureWhy.size>=bdd.features.length)add(BDD_SUITE,'変更が全部の feature に届く');
   else{
    add(BDD_SUITE,`選んだ feature ${featureWhy.size} 件だけを流す`);
    result.features=[...featureWhy].map(([feature,reasons])=>({feature,why:[...reasons].sort(compare)})).sort((a,b)=>compare(a.feature,b.feature));
   }
  }
  result.selected=[...why].map(([file,reasons])=>({file,why:[...reasons].sort(compare)})).sort((a,b)=>compare(a.file,b.file));
  result.targets=[...targets].sort(compare);
 }catch(error){
  fallBack(`判定に失敗した（${error.message}）`);
 }
 return finish();
}

/** The line every output carries. */
const whole=result=>result.all.length&&result.selected.length===result.all.length&&!result.features;
const featureCount=result=>result.features?`、${BDD_SUITE} は feature ${result.features.length} 件 / 全 ${result.allFeatures} 件`:'';
export const countLine=result=>whole(result)?`選んだ ${result.all.length} 件 / 全 ${result.all.length} 件（全部）`:`選んだ ${result.selected.length} 件 / 全 ${result.all.length||'?'} 件${featureCount(result)}、全部は未実行`;
// #2599 (review L2): the first clause only when some test file was not chosen; the rest always.
const notEvidence=result=>`${whole(result)?'':'この確認は全部の試験の合格ではない。'}review-run --pre-commit の --test-command には、選んだ file の一覧でなく、この命令（node scripts/affected-tests.mjs --run）を渡す。merge の前は CI が全部の試験を流す`;

export function report(result){
 const lines=[];
 if(result.base)lines.push(`変更の base: ${result.base.commit}（${result.base.how}）、変わった file ${result.changed.length}`);
 lines.push(result.measurement?.commit?`実測: ${result.measurement.file}（commit ${result.measurement.commit}、${result.measurement.started}、使える run ${result.measurement.usable??'-'} / ${result.measurement.runs}）`:result.measurement?`実測: ${result.measurement.file}`:'実測: 無し（--measurement が無い。spawn・動的 import の試験は全部選ぶ）');
 if(result.fallback.length)lines.push('全部の試験に倒した:',...result.fallback.map(r=>`- ${r}`));
 else lines.push(...result.notes.map(n=>`- ${n}`),...result.selected.map(s=>`- ${s.file}（${s.why.join('、')}）`),...(result.features??[]).map(s=>`  - ${s.feature}（${s.why.join('、')}）`));
 lines.push(`${countLine(result)}（選ぶのに ${result.seconds} 秒）`,notEvidence(result));
 return lines.join('\n')+'\n';
}

/**
 * The test files a log of node --test names as failing: the place of a failed test, or a file that failed as a whole.
 * Windows paths are read with / for \. `failing` says whether the log reports a failure at all (a failed count above 0,
 * a failure line, the failing tests' list): a log that reports failures but names no file cannot be audited.
 */
export function failedTestFiles(log){
 const files=new Set(),features=new Set();
 let failing=false,wholeSuiteOnly=false;
 for(const raw of log.split(/\r?\n/)){
  const line=raw.replace(/\\/g,'/');
  if(/(?:ℹ|#) fail [1-9]|✖ failing tests|(?:^|\s)not ok \d+/.test(line))failing=true;
  for(const m of line.matchAll(/test at (?:file:\/\/)?(?:\S*\/)?(test\/test_[^\s:/]+\.mjs):\d+(?::\d+)?/g))files.add(m[1]);
  const whole=/[✖]\s+(?:\S*\/)?(test\/test_[^\s/]+\.mjs)\b/.exec(line)??/^(?:.*\s)?not ok \d+ - (?:\S*\/)?(test\/test_[^\s/]+\.mjs)\b/.exec(line);
  if(whole)files.add(whole[1]);
  // #2921: a feature of the BDD suite that failed (its subtest is named by the feature's path).
  const feature=/(?:[✖]|(?:^|\s)not ok \d+ -)\s+(?:\S*\/)?(test\/features\/[^\s/]+\/[^\s/]+\.feature)\b/.exec(line);
  if(feature)features.add(feature[1]);
  // A problem only a run of every feature reports (bdd-run.mjs stepUsageProblems with wholeSuite).
  if(/shared step definition used by no feature/.test(line))wholeSuiteOnly=true;
 }
 return {files:[...files].sort(compare),features:[...features].sort(compare),failing,wholeSuiteOnly};
}

/** audit: the failed test files against the selection of the same tree; the misses are written into the configuration. */
export function audit(root,{log,measurement=null,env=process.env,now=new Date()}={}){
 const parsed=failedTestFiles(log);
 if(parsed.failing&&!parsed.files.length)fail('CI の log は失敗を示すが、落ちた試験の file を読めない（形の違う log か、途中で切れた log）。log を確かめる');
 const failed=parsed.files;
 const result=select(root,{measurement,env});
 const chosen=new Set(result.selected.map(s=>s.file));
 const misses=result.fallback.length?[]:failed.filter(f=>!chosen.has(f));
 // #2921: with the suite narrowed to features, a failed suite is a miss unless the log names its failed features and each
 // was chosen: a failure the log does not place may be in a feature the selection left out.
 if(!result.fallback.length&&result.features&&failed.includes(BDD_SUITE)&&!misses.includes(BDD_SUITE)){
  const picked=new Set(result.features.map(f=>f.feature));
  if(!parsed.features.length||parsed.features.some(f=>!picked.has(f))||parsed.wholeSuiteOnly)misses.push(BDD_SUITE);
 }
 if(misses.length){
  const file=path.join(root,CONFIG_FILE);
  const config=JSON.parse(fs.readFileSync(file,'utf8'));
  const head=git(root,['rev-parse','HEAD']).stdout?.trim()||null;
  for(const miss of misses)config.misses.push({file:miss,commit:head,base:result.base?.commit??null,found:new Date(now.getTime()+9*3600e3).toISOString().replace('T',' ').replace(/\.\d+Z$/,' JST'),
   reason:'全部を流した CI で落ちたが、この選び方は選ばなかった（選び漏れ）。原因（グラフ・抽出器・選び方）を直してから消す'});
  fs.writeFileSync(file,JSON.stringify(config,null,1)+'\n');
 }
 return {failed,misses,selection:result};
}

function parseArgs(argv){
 const o={root:DEFAULT_ROOT,measurement:null,run:false,jobs:null,json:false,command:'select',log:null};
 let i=0;
 if(argv[0]==='audit'){o.command='audit';i=1;}
 for(;i<argv.length;i++){
  const a=argv[i],value=()=>{if(i+1>=argv.length)fail(`${a} に値が要る`);return argv[++i];};
  if(a==='--root')o.root=path.resolve(value());
  else if(a==='--measurement')o.measurement=path.resolve(value());
  else if(a==='--run'&&o.command==='select')o.run=true;
  else if(a==='--jobs')o.jobs=Number(value());
  else if(a==='--json')o.json=true;
  else if(a==='--log'&&o.command==='audit')o.log=path.resolve(value());
  else fail(`知らない引数: ${a}`);
 }
 if(o.jobs!==null&&!(Number.isInteger(o.jobs)&&o.jobs>=1))fail('--jobs は 1 以上の整数');
 if(o.command==='audit'&&!o.log)fail('audit には --log <CI の log> が要る');
 return o;
}

export function main(argv,{stdout=process.stdout,stderr=process.stderr,env=process.env}={}){
 let o;
 try{o=parseArgs(argv);}catch(error){stderr.write(`${error.message}\n`);return 1;}
 if(o.command==='audit'){
  let log;
  try{log=fs.readFileSync(o.log,'utf8');}catch(error){stderr.write(`affected-tests: CI の log を読めない（${error.code??error.message}）\n`);return 1;}
  let r;
  try{r=audit(o.root,{log,measurement:o.measurement,env});}catch(error){stderr.write(`${error.message}\n`);return 1;}
  if(o.json)stdout.write(JSON.stringify({failed:r.failed,misses:r.misses,fallback:r.selection.fallback},null,1)+'\n');
  else stdout.write([`CI で落ちた試験の file: ${r.failed.length?r.failed.join('、'):'無し'}`,
   r.selection.fallback.length?'この tree の選び方は全部の試験に倒すので、選び漏れは無い':`そのうち選ばなかった file（選び漏れ）: ${r.misses.length?r.misses.join('、'):'無し'}`,
   ...(r.misses.length?[`${CONFIG_FILE} の misses に書いた。以後の選び方は全部の試験に倒す。原因を直し、記録を消す変更をレビューに出す`]:[]),countLine(r.selection)].join('\n')+'\n');
  return r.misses.length?2:0;
 }
 const result=select(o.root,{measurement:o.measurement,env});
 // #2599: with --run a selection that chooses nothing passes no test: it runs every test file (this command is the
 // --test-command of review-run --pre-commit in this repository, whose pass must come from tests that ran). The
 // selection becomes every file before anything is printed, so every line (and the JSON count) says all of them ran.
 if(o.run&&result.all.length&&!result.selected.length){
  result.notes.push(`選んだ試験が無いので、--run は全部の試験（${result.all.length} 件）を流す`);
  result.selected=result.all.map(file=>({file,why:['選んだ試験が無い（--run は全部を流す）']}));result.features=null;
 }
 if(o.json)stdout.write(JSON.stringify({...result,count:countLine(result)},null,1)+'\n');
 else stdout.write(report(result));
 // No list of every test file (npm test unreadable, no Git): nothing can be chosen or run, which is no pass.
 if(!result.all.length){stderr.write(`affected-tests: 全部の試験を決められないので、選べない・流せない（${result.fallback.join(' / ')}）\n`);return 1;}
 if(!o.run)return 0;
 const files=result.selected.map(s=>s.file);
 // #2836: the machine-wide slot of src/test-slots.mjs, on by default here (LOCAL_SLOTS; the distributed default is off).
 const slotEnv=localSlotEnv(env);
 let jobs=o.jobs,lease,slot;
 try{jobs??=localJobs(slotSettings(slotEnv).slots);lease=testSlotLease({env:slotEnv,label:o.root});slot=lease.hold();}
 catch(error){if(!['ASC_TEST_SLOT_WAIT','ASC_TEST_SLOT_SETTING'].includes(error?.code))throw error;stderr.write(`affected-tests: ${error.message}\n`);return 1;}
 const waited=slotNote(slot);
 if(waited)stdout.write(`${waited}。同じ機械の試験の数を抑えるため（${SLOTS_ENV}、既定 ${LOCAL_SLOTS}）\n`);
 const t0=performance.now();
 // NODE_TEST_CONTEXT marks a process the test runner started: node --test under it reports to that runner, not here.
 const runEnv={...env,...lease.env()};delete runEnv.NODE_TEST_CONTEXT;
 // #2921: the suite runs only the chosen features; a value the caller's environment carries never narrows a run of the whole suite.
 delete runEnv[FEATURES_ENV];
 delete runEnv[FEATURES_BY_ENV];
 if(result.features){runEnv[FEATURES_ENV]=JSON.stringify(result.features.map(f=>f.feature));runEnv[FEATURES_BY_ENV]=FEATURES_BY;}
 const split=jobs?shareJobs(jobs,files.includes(BDD_SUITE)):null;
 if(split?.bdd)runEnv.ASC_BDD_CONCURRENCY=String(split.bdd);
 let p;
 try{p=spawnSync(process.execPath,['--test',...(split?[`--test-concurrency=${split.files}`]:[]),...files],{cwd:o.root,stdio:'inherit',env:runEnv});}finally{lease.release();}
 stdout.write(`${countLine(result)}（流すのに ${((performance.now()-t0)/1000).toFixed(1)} 秒、終了コード ${p.status??p.signal}${split?`、同時に流す試験の process ${jobs}（file ${split.files}${split.bdd?`、うち ${BDD_SUITE} の cucumber ${split.bdd}`:''}）`:''}${waited?`、${waited}`:''}）\n${notEvidence(result)}\n`);
 return p.status===0?0:1;
}

/**
 * #2836: in this repository, --run takes one of the machine's test slots (src/test-slots.mjs: a lock directory under the
 * temp directory, shared by every worktree, whose ended holders are removed) before it starts node --test. The number
 * is ASC_TEST_SLOTS when set, else LOCAL_SLOTS; the wait is bounded below the test limit of review-run (testTimeoutMs of
 * light-path.json, one hour), so a wait that is too long stops with its reason before review-run cuts the test.
 */
export const LOCAL_SLOTS=2,LOCAL_WAIT_MS=50*60*1000;
export function localSlotEnv(env){
 const out={...env};
 if(out[SLOTS_ENV]===undefined||out[SLOTS_ENV]==='')out[SLOTS_ENV]=String(LOCAL_SLOTS);
 if(out[WAIT_ENV]===undefined||out[WAIT_ENV]==='')out[WAIT_ENV]=String(LOCAL_WAIT_MS);
 return out;
}
/** The test processes one run starts at once: the CPUs shared by the slots (at least 1), so the slots together start no
 * more test processes than the machine has CPUs (shareJobs); null (the runners' own defaults) with the slots off. */
export const localJobs=(slots,cpus=os.availableParallelism())=>slots>0?Math.max(1,Math.floor(cpus/slots)):null;
/**
 * #2836 (review 001 M1): the test processes of one run within `jobs`. The BDD suite file (BDD_SUITE) starts its own
 * cucumber processes (scripts/bdd-run.mjs, ASC_BDD_CONCURRENCY), so when it is chosen the files node --test runs at once
 * and its cucumber processes share `jobs`: `files` at once (the suite is one of them, waiting on its cucumber
 * processes) and `bdd` cucumber processes, so that the other files and the cucumber processes are at most `jobs`.
 */
export const BDD_SUITE='test/test_bdd_suite.mjs';
export function shareJobs(jobs,bdd){
 if(!bdd)return {files:jobs,bdd:null};
 const files=Math.max(1,Math.floor(jobs/2));
 return {files,bdd:Math.max(1,jobs-(files-1))};
}

if(process.argv[1]&&import.meta.url===pathToFileURL(fs.realpathSync(process.argv[1])).href)process.exitCode=main(process.argv.slice(2));
