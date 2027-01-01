#!/usr/bin/env node
/**
 * The check of the tests a change reaches (while editing, and before a commit in this repository): only the test files the change reaches, chosen from the function-level graph of tests
 * and source (scripts/fn-test-graph.mjs) and, when given, the record of what each test read (scripts/test-reads.mjs, #2839).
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
 * - a test file whose reads are recorded and all the same at the base (the record of the nearest ancestor CI made,
 *   --fetch, or --measurement): chosen when it read a changed file, and by nothing else below but the changed test, the
 *   known misses and always; any other test file by the rules below, as with no record;
 * - the test files whose tests or helpers reach a changed unit by the static edges (calls, may_reach, covers);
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
 *   by a computed name, eval) and whose reads are not recorded as they are at the base.
 * The BDD suite (BDD_SUITE) is chosen by feature: a feature by its recorded reads, else by its feature file and its step
 * files (the names: test/features/<layer>/<name>.feature loads test/steps/<layer>/<name>.steps.mjs and test/steps/common);
 * --run gives the suite the features (BDD_FEATURES_ENV). The suite chosen for itself runs every feature. A file CI runs
 * itself outside npm test (direct in the configuration, named by its workflow) is left to CI.
 * A changed unit is a function whose body differs from the base (or is new). A change outside the functions (the top
 * level: imports, constants, tables), a function removed, or a new file makes every unit of the file changed, the top
 * level included, whose importers the static edges reach.
 *
 * It falls back to every test file (and says why) when it cannot narrow safely: a changed file that is not JavaScript
 * (documents, package.json, JSON, workflows), a test helper or fixture, a file of the selection itself (this file, the
 * code this file imports, through any number of files, the measure, the configuration of the selection and of the graph,
 * the file roles), a test file npm test does not run (but a step, a feature or a direct file), an always or direct entry
 * that matches no file (or a direct file its workflow does not name), a changed path the graph does not have (deleted, no
 * role, not parsed); a record of reads that cannot be read; a selection miss recorded in the configuration (misses); and
 * any failure to judge. A record that is old or missing is no reason to fall back: only the tests it no longer describes
 * are chosen as with no record.
 *
 * Usage:
 *   node scripts/affected-tests.mjs [--root <repo>] [--fetch | --measurement <record>] [--run] [--jobs <n>] [--json]
 *   node scripts/affected-tests.mjs audit --log <CI log> [--root <repo>] [--fetch | --measurement <record>] [--json]
 * audit: the test files a CI run of everything failed (read from its log), against what this selection chooses for the
 * same tree. A failed test file the selection would not have chosen (or a failed feature, when it ran only some) is a selection miss: it is written into the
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
import {CONFIG_FILE as GRAPH_CONFIG_FILE,MISSED_FUNCTION,changeBase,changedFiles,idOf,readConfig as readGraphConfig,reach,staticGraph,trackedFiles} from './fn-test-graph.mjs';
import {fetchRecord,readChanged,readRecord,treeAt,usable} from './test-reads.mjs';
import {BDD_SUITE,bddKey} from './test-reads-hook.mjs';
import {CODE,CONFIG_FILE as ROLES_FILE} from './file-graph-check.mjs';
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
 for(const key of Object.keys(config))if(!['#','schema','always','direct','misses'].includes(key))fail(`${CONFIG_FILE} に定義の無い ${key} がある`);
 if(!Array.isArray(config.always)||!config.always.every(a=>isObject(a)&&typeof a.glob==='string'&&a.glob!==''&&typeof a.reason==='string'&&a.reason!==''))fail(`${CONFIG_FILE}: always は {glob, reason} の配列`);
 if(!Array.isArray(config.misses)||!config.misses.every(m=>isObject(m)&&typeof m.file==='string'&&typeof m.commit==='string'&&typeof m.reason==='string'))fail(`${CONFIG_FILE}: misses は {file, commit, reason, ...} の配列`);
 const direct=config.direct??[];
 if(!Array.isArray(direct)||!direct.every(d=>isObject(d)&&typeof d.glob==='string'&&d.glob!==''&&typeof d.workflow==='string'&&d.workflow!==''&&typeof d.reason==='string'&&d.reason!==''))fail(`${CONFIG_FILE}: direct は {glob, workflow, reason} の配列`);
 return {always:config.always.map(a=>({...a,test:globMatcher(a.glob)})),direct:direct.map(d=>({...d,test:globMatcher(d.glob)})),misses:config.misses};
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
function importersOf(graph,start){
 const parsed=new Set(graph.recs.keys()),back=new Map();
 for(const rec of graph.recs.values()){
  const sources=[...rec.imports.map(i=>i.source),...rec.stars,...[...rec.exports.values()].flatMap(e=>[e.import?.source,e.ns].filter(Boolean))];
  for(const source of sources){const to=resolveSource(source,rec.file,parsed);if(!to)continue;if(!back.has(to))back.set(to,new Set());back.get(to).add(rec.file);}
 }
 const seen=new Set(start),queue=[...start];
 while(queue.length)for(const from of back.get(queue.pop())??[])if(!seen.has(from)){seen.add(from);queue.push(from);}
 return seen;
}

/** The features of the BDD suite and the step files each loads, by the names (scripts/bdd-check.mjs stepsFor). */
export const FEATURE=/^test\/features\/([^/]+)\/([^/]+)\.feature$/;
export const STEP=/^test\/steps\/[^/]+\/[^/]+\.steps\.mjs$/;
const COMMON_STEP=/^test\/steps\/common\/[^/]+\.steps\.mjs$/;
export const stepOf=feature=>{const m=FEATURE.exec(feature);return m?`test/steps/${m[1]}/${m[2]}.steps.mjs`:null;};
/** What the BDD suite's own process reads as data for its static check (the features, the steps, the node:test files):
 * a change there runs the check and the features it reaches, not every feature. */
const suiteData=(file,allSet)=>file.startsWith('test/features/')||file.startsWith('test/steps/')||allSet.has(file);

/**
 * The selection. Returns {all, selected: [{file, why}], fallback: [reasons] (every test file is chosen), base, bdd, ...}.
 * Never throws: a failure to judge is a fallback.
 * `measurement` is a record of what each test read (scripts/test-reads.mjs); a test whose reads are all the same at
 * the base is chosen by them alone (and only when it read a changed file); any other test is chosen as with no record.
 */
export function select(root,{measurement=null,measurementNotes=[],env=process.env}={}){
 const started=performance.now();
 const result={all:[],selected:[],fallback:[],base:null,changed:[],measurement:measurement?{file:measurement}:null,bdd:null,notes:[...measurementNotes]};
 const fallBack=reason=>{result.fallback.push(reason);};
 const finish=()=>{
  if(result.fallback.length){result.selected=result.all.map(file=>({file,why:['全部の試験に倒した']}));result.bdd=null;}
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
  // A direct entry: a file CI runs itself, outside npm test; the workflow that runs it must name it.
  const directFiles=new Set();
  for(const d of config.direct){
   const matched=files.filter(f=>d.test(f));
   if(!matched.length){fallBack(`${CONFIG_FILE} の direct の ${d.glob} に当たる file が無い。直すまで絞らない`);continue;}
   let workflow='';try{workflow=fs.readFileSync(path.join(root,d.workflow),'utf8');}catch{/* checked below */}
   for(const f of matched){if(workflow.includes(f))directFiles.add(f);else fallBack(`${CONFIG_FILE} の direct の ${f} を ${d.workflow} が流していない。直すまで絞らない`);}
  }
  const features=files.filter(f=>FEATURE.test(f)).sort(compare);
  const bdd=allSet.has(BDD_SUITE)&&features.length>0;
  const selector=selectorFiles(graph);
  const targets=new Set(),changedTests=new Set(),changedCode=[],changedFeatures=new Set(),changedSteps=new Set();
  for(const file of change.files){
   const role=graph.roleOf.get(file);
   if(selector.has(file)){fallBack(`選び方の道具かグラフの設定が変わった: ${file}`);continue;}
   if(bdd&&FEATURE.test(file)&&fs.existsSync(path.join(root,file))){changedFeatures.add(file);continue;}
   if(!CODE.test(file)){fallBack(`JS 以外の file が変わった: ${file}`);continue;}
   if(role==='test-helper'||role==='fixture'){fallBack(`試験の helper・fixture が変わった: ${file}`);continue;}
   if(!fs.existsSync(path.join(root,file))||!graph.recs.has(file)){fallBack(`グラフに無い path が変わった: ${file}（${fs.existsSync(path.join(root,file))?`役割 ${role??'無し'}`:'消えた'}）`);continue;}
   changedCode.push(file);
   if(role==='test'){
    if(allSet.has(file))changedTests.add(file);
    else if(bdd&&(STEP.test(file)||COMMON_STEP.test(file)))changedSteps.add(file);
    else if(directFiles.has(file))result.notes.push(`${file}: npm test の外で CI が流す（${CONFIG_FILE} の direct）`);
    else fallBack(`npm test が流さない試験の file が変わった: ${file}`);
    continue;
   }
   const units=changedUnits(root,graph,change.commit,file);
   if(units.whole)result.notes.push(`${file}: file の全部の点を変わったとした（${units.whole}）`);
   for(const id of units.ids)targets.add(id);
  }
  if(result.fallback.length)return finish();
  // The record of what each test read: a test whose reads are all the same at the base is chosen by them.
  let valid=new Map(),baseTree=null;
  if(measurement){
   const record=readRecord(measurement);
   baseTree=treeAt(root,change.commit);
   const u=usable(record,baseTree);
   valid=u.valid;
   const keys=Object.keys(record.tests).length;
   result.measurement={file:measurement,commit:record.commit,platform:record.platform??null,keys,valid:u.valid.size,stale:u.stale.size};
   result.stale=Object.fromEntries([...u.stale].sort(([a],[b])=>compare(a,b)));
  }
  // A record made on another machine holds only for a test whose own side does not branch on where it runs.
  // The BDD suite's own skips only mirror what its features' processes reported; each feature is read by its steps.
  const sensitive=measurement?environmentBranches(root,graph,[...valid.keys()].filter(k=>k!==BDD_SUITE).map(k=>k.includes('#')?stepOf(k.slice(k.indexOf('#')+1))??k:k),{platformDiffers:!String(result.measurement.platform??'').startsWith(`${process.platform}-`)}):new Map();
  for(const [key] of valid){const file=key.includes('#')?stepOf(key.slice(key.indexOf('#')+1)):key;const why=file&&sensitive.get(file);if(why){valid.delete(key);result.stale[key]=why;}}
  if(result.measurement){result.measurement.valid=valid.size;result.measurement.stale=Object.keys(result.stale).length;}
  const measured=f=>valid.has(f);
  const why=new Map();
  const add=(file,reason)=>{if(!allSet.has(file))return;if(!why.has(file))why.set(file,new Set());why.get(file).add(reason);};
  for(const file of changedTests)add(file,'変わった試験');
  for(const [file,reads] of valid){
   // The BDD suite's own reads choose its features (chooseFeatures), not the suite as a whole.
   if(!allSet.has(file)||(bdd&&file===BDD_SUITE))continue;
   const hits=readChanged(reads,change.files,baseTree,root);
   if(hits.length)add(file,`実測で読んだ file が変わった（${hits.slice(0,3).join('、')}${hits.length>3?` ほか ${hits.length-3}`:''}）`);
  }
  // Static: every test and helper that reaches a changed unit, read backwards (a measured test too).
  const reverse=new Map();
  for(const e of graph.edges)if(STATIC.has(e.kind)){if(!reverse.has(e.to))reverse.set(e.to,[]);reverse.get(e.to).push(e.from);}
  const fileOf=new Map(graph.nodes.map(n=>[n.id,n.file]));
  const reached=reach([...targets],reverse);
  for(const id of reached)add(fileOf.get(id),'静的な線');
  // A test file npm test does not run itself that the change reaches: a step definition goes to its feature (by the
  // names), a file CI runs itself (direct) is left to CI; any other falls back.
  const unnamed=new Map(),stepHits=new Set();
  for(const id of reached){const f=fileOf.get(id);if(graph.roleOf.get(f)==='test'&&!allSet.has(f)){if(!unnamed.has(f))unnamed.set(f,[]);unnamed.get(f).push(id);}}
  for(const [f,ids] of unnamed){if(![...reach(ids,reverse)].some(id=>allSet.has(fileOf.get(id))))continue;unnamed.delete(f);}
  // Read as data: a test or helper that reads a changed file of the repository, and every test file that imports it,
  // unless the test's reads are measured.
  for(const [reader,r] of repositoryReaders(root,files,graph)){
   const read=changedCode.filter(c=>reads(r,c));
   if(!read.length)continue;
   const reason=r.root?`リポジトリの file を読む（${reader} が置き場所から読む）`:`リポジトリの file を読む（${reader} が ${read.join('、')} を名指す）`;
   for(const f of importersOf(graph,[reader])){
    if(allSet.has(f)){if(!measured(f))add(f,reason);}
    else if(graph.roleOf.get(f)==='test'&&!unnamed.has(f))unnamed.set(f,[]);
   }
  }
  for(const [f] of unnamed){
   if(bdd&&(STEP.test(f)||COMMON_STEP.test(f))){stepHits.add(f);unnamed.delete(f);}
   else if(directFiles.has(f)){result.notes.push(`${f}: 変更が届くが、npm test の外で CI が流す（${CONFIG_FILE} の direct）`);unnamed.delete(f);}
  }
  if(unnamed.size){fallBack(`npm test が直接流さない試験の file（${[...unnamed.keys()].sort(compare).join('、')}）に変更が届き、それを流す試験の file が分からない`);return finish();}
  for(const k of graphConfig.known)if(k.check===MISSED_FUNCTION&&targets.has(k.node))for(const file of k.tests)add(file,`known の見落とし（${k.node}）`);
  for(const file of result.all)if(config.always.some(a=>a.test(file)))add(file,'always（integration・e2e）');
  // Always: a test whose static reach is incomplete, with no measurement of it that holds at the base.
  const stepFiles=new Set(bdd?files.filter(f=>STEP.test(f)||COMMON_STEP.test(f)):[]);
  const incomplete=incompleteTests(graph,new Set([...allSet,...stepFiles]));
  for(const file of incomplete)if(allSet.has(file)&&!measured(file))add(file,measurement?'spawn・動的 import（実測が無いか、読んだ file が測った時と違う）':'spawn・動的 import（実測が無い）');
  if(bdd)chooseFeatures({root,result,why,add,features,valid,baseTree,change,allSet,changedFeatures,changedSteps,stepHits,incomplete,stepFiles});
  result.selected=[...why].map(([file,reasons])=>({file,why:[...reasons].sort(compare)})).sort((a,b)=>compare(a.file,b.file));
  result.targets=[...targets].sort(compare);
 }catch(error){
  fallBack(`判定に失敗した（${error.message}）`);
 }
 return finish();
}

/**
 * The test files (and step files) whose own side (the file and the test helpers and steps it imports, through any
 * number of files) branches on where it runs: the platform (when the record was made on another one), a skip decided
 * at run time, the CI's own variables. A record made elsewhere may not have seen the branch they take here, so such a
 * test is chosen as with no record. The source's own branches are not read here: the required CI runs everything.
 */
const SKIP_OR_CI=/\bskip\s*:|\.skip\s*\(|\btodo\s*:|process\.env\.(?:CI|GITHUB_\w*|RUNNER_\w*|ASC_TEST_\w*)\b/;
const PLATFORM=/\bprocess\.platform\b|\bos\.platform\s*\(|\bplatform\s*\(\s*\)/;
export function environmentBranches(root,graph,testFiles,{platformDiffers}){
 const parsed=new Set(graph.recs.keys()),texts=new Map(),out=new Map();
 const own=file=>{if(!texts.has(file)){let t='';try{t=fs.readFileSync(path.join(root,file),'utf8');}catch{/* gone: no branch read */}texts.set(file,t);}return texts.get(file);};
 const testSide=file=>['test','test-helper'].includes(graph.roleOf.get(file));
 for(const start of new Set(testFiles)){
  const seen=new Set([start]),queue=[start];
  while(queue.length){
   const file=queue.pop(),text=own(file);
   const hit=SKIP_OR_CI.exec(text)??(platformDiffers?PLATFORM.exec(text):null);
   if(hit){out.set(start,`試験の側（${file}）が動く場所で分かれる（${hit[0].trim()}）。記録した所と違う所では読む file が変わり得る`);break;}
   const rec=graph.recs.get(file);
   for(const imp of rec?.imports??[]){const to=resolveSource(imp.source,file,parsed);if(to&&testSide(to)&&!seen.has(to)){seen.add(to);queue.push(to);}}
  }
 }
 return out;
}

/**
 * The features of the BDD suite to run. The suite's own process (its static check and the runner) chosen for any
 * reason but the data of its check runs every feature; otherwise each feature on its own: by its measured reads when
 * they hold at the base, else by its feature file and its step files (changed, reached by a change, incomplete).
 */
function chooseFeatures({root,result,why,add,features,valid,baseTree,change,allSet,changedFeatures,changedSteps,stepHits,incomplete,stepFiles}){
 const commons=[...stepFiles].filter(f=>COMMON_STEP.test(f));
 let every=why.has(BDD_SUITE)?[...why.get(BDD_SUITE)].join('、'):null;
 let checkOnly=false;
 const own=valid.get(BDD_SUITE);
 if(own){
  const hits=readChanged(own,change.files,baseTree,root);
  const other=hits.filter(f=>!suiteData(f,allSet));
  if(other.length)every=`suite の実測で読んだ file が変わった（${other.slice(0,3).join('、')}）`;
  else if(hits.length)checkOnly=true;
 }
 const chosen=new Map();
 const choose=(feature,reason)=>{if(!chosen.has(feature))chosen.set(feature,new Set());chosen.get(feature).add(reason);};
 if(!every)for(const feature of features){
  const reads=valid.get(bddKey(feature));
  if(reads){const hits=readChanged(reads,change.files,baseTree,root);if(hits.length)choose(feature,`実測で読んだ file が変わった（${hits.slice(0,3).join('、')}）`);}
  if(changedFeatures.has(feature))choose(feature,'変わった feature');
  for(const step of [stepOf(feature),...commons]){
   if(changedSteps.has(step))choose(feature,`変わった step（${step}）`);
   if(stepHits.has(step))choose(feature,`step に変更が届く（${step}）`);
   if(!reads&&incomplete.has(step))choose(feature,`step が spawn・動的 import（${step}、実測が無いか古い）`);
  }
 }
 const list=every?features:[...chosen.keys()].sort(compare);
 result.bdd={all:features.length,features:list,every,checkOnly:checkOnly&&!list.length};
 if(every){if(!why.has(BDD_SUITE))add(BDD_SUITE,every);return;}
 if(list.length)add(BDD_SUITE,`BDD の feature ${list.length} / ${features.length} 件`);
 else if(checkOnly)add(BDD_SUITE,'BDD の静的な確認だけ（feature は 0 件）');
 result.bdd.why=Object.fromEntries([...chosen].map(([f,r])=>[f,[...r].sort(compare)]));
}

/** The line every output carries. */
/** Every test file chosen, and every feature of the BDD suite when it is one of them. */
export const everything=result=>Boolean(result.all.length&&result.selected.length===result.all.length&&(!result.bdd||result.bdd.features.length===result.bdd.all));
const bddPart=result=>result.bdd&&result.selected.some(s=>s.file===BDD_SUITE)?`、BDD の feature ${result.bdd.features.length} / ${result.bdd.all} 件`:'';
export const countLine=result=>everything(result)?`選んだ ${result.all.length} 件 / 全 ${result.all.length} 件（全部）`:`選んだ ${result.selected.length} 件 / 全 ${result.all.length||'?'} 件${bddPart(result)}、全部は未実行`;
// #2599 (review L2): the first clause only when some test file was not chosen; the rest always.
const notEvidence=result=>`${everything(result)?'':'この確認は全部の試験の合格ではない。'}review-run --pre-commit の --test-command には、選んだ file の一覧でなく、この命令（node scripts/affected-tests.mjs --run）を渡す。merge の前は CI が全部の試験を流す`;

export function report(result){
 const lines=[];
 if(result.base)lines.push(`変更の base: ${result.base.commit}（${result.base.how}）、変わった file ${result.changed.length}`);
 lines.push(result.measurement?.commit?`実測: ${result.measurement.file}（commit ${result.measurement.commit}、読んだ file が base と同じ試験 ${result.measurement.valid} / ${result.measurement.keys}）`:result.measurement?`実測: ${result.measurement.file}`:'実測: 無し（spawn・動的 import の試験は全部選ぶ）');
 if(result.fallback.length)lines.push('全部の試験に倒した:',...result.fallback.map(r=>`- ${r}`));
 else lines.push(...result.notes.map(n=>`- ${n}`),...result.selected.map(s=>`- ${s.file}（${s.why.join('、')}）`));
 if(!result.fallback.length&&result.bdd&&result.selected.some(s=>s.file===BDD_SUITE)&&!result.bdd.every)lines.push(...result.bdd.features.map(f=>`  - ${f}（${(result.bdd.why?.[f]??[]).join('、')}）`));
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
 let failing=false;
 for(const raw of log.split(/\r?\n/)){
  const line=raw.replace(/\\/g,'/');
  if(/(?:ℹ|#) fail [1-9]|✖ failing tests|(?:^|\s)not ok \d+/.test(line))failing=true;
  for(const m of line.matchAll(/test at (?:file:\/\/)?(?:\S*\/)?(test\/test_[^\s:/]+\.mjs):\d+(?::\d+)?/g))files.add(m[1]);
  const whole=/[✖]\s+(?:\S*\/)?(test\/test_[^\s/]+\.mjs)\b/.exec(line)??/^(?:.*\s)?not ok \d+ - (?:\S*\/)?(test\/test_[^\s/]+\.mjs)\b/.exec(line);
  if(whole)files.add(whole[1]);
  // A feature of the BDD suite is a subtest named by its path: a failed one is named on a failure line.
  if(/✖|(?:^|\s)not ok \d+/.test(line))for(const m of line.matchAll(/(test\/features\/[^\s:]+\.feature)\b/g))features.add(m[1]);
 }
 return {files:[...files].sort(compare),features:[...features].sort(compare),failing};
}

/** audit: the failed test files against the selection of the same tree; the misses are written into the configuration. */
export function audit(root,{log,measurement=null,env=process.env,now=new Date()}={}){
 const parsed=failedTestFiles(log);
 if(parsed.failing&&!parsed.files.length)fail('CI の log は失敗を示すが、落ちた試験の file を読めない（形の違う log か、途中で切れた log）。log を確かめる');
 const failed=parsed.files;
 const result=select(root,{measurement,env});
 const chosen=new Set(result.selected.map(s=>s.file));
 const misses=result.fallback.length?[]:failed.filter(f=>!chosen.has(f));
 // A feature the suite failed that the selection, running only some features, did not choose.
 if(!result.fallback.length&&chosen.has(BDD_SUITE)&&result.bdd&&!result.bdd.every){const ran=new Set(result.bdd.features);misses.push(...parsed.features.filter(f=>!ran.has(f)));}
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
 const o={root:DEFAULT_ROOT,measurement:null,fetch:false,run:false,jobs:null,json:false,command:'select',log:null};
 let i=0;
 if(argv[0]==='audit'){o.command='audit';i=1;}
 for(;i<argv.length;i++){
  const a=argv[i],value=()=>{if(i+1>=argv.length)fail(`${a} に値が要る`);return argv[++i];};
  if(a==='--root')o.root=path.resolve(value());
  else if(a==='--measurement')o.measurement=path.resolve(value());
  else if(a==='--fetch')o.fetch=true;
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

/** --fetch: the record CI made for the nearest ancestor of the base (scripts/test-reads.mjs), or none with why. */
function fetched(o,env){
 if(!o.fetch)return {measurement:null,notes:[]};
 try{
  const base=changeBase(o.root,{env}).commit;
  const r=fetchRecord(o.root,base,{env});
  return {measurement:r.file,notes:[...r.notes.map(n=>`実測: ${n}`),...(r.file?[`実測: base の ${r.distance} 代前の ${r.commit} の記録を使う`]:[])]};
 }catch(error){return {measurement:null,notes:[`実測: 取れない（${error.message}）`]};}
}

export function main(argv,{stdout=process.stdout,stderr=process.stderr,env=process.env}={}){
 let o;
 try{o=parseArgs(argv);}catch(error){stderr.write(`${error.message}\n`);return 1;}
 if(o.command==='audit'){
  let log;
  try{log=fs.readFileSync(o.log,'utf8');}catch(error){stderr.write(`affected-tests: CI の log を読めない（${error.code??error.message}）\n`);return 1;}
  let r;
  try{r=audit(o.root,{log,measurement:o.measurement??fetched(o,env).measurement,env});}catch(error){stderr.write(`${error.message}\n`);return 1;}
  if(o.json)stdout.write(JSON.stringify({failed:r.failed,misses:r.misses,fallback:r.selection.fallback},null,1)+'\n');
  else stdout.write([`CI で落ちた試験の file: ${r.failed.length?r.failed.join('、'):'無し'}`,
   r.selection.fallback.length?'この tree の選び方は全部の試験に倒すので、選び漏れは無い':`そのうち選ばなかった file（選び漏れ）: ${r.misses.length?r.misses.join('、'):'無し'}`,
   ...(r.misses.length?[`${CONFIG_FILE} の misses に書いた。以後の選び方は全部の試験に倒す。原因を直し、記録を消す変更をレビューに出す`]:[]),countLine(r.selection)].join('\n')+'\n');
  return r.misses.length?2:0;
 }
 const got=o.measurement?{measurement:o.measurement,notes:[]}:fetched(o,env);
 const result=select(o.root,{measurement:got.measurement,measurementNotes:got.notes,env});
 // #2599: with --run a selection that chooses nothing passes no test: it runs every test file (this command is the
 // --test-command of review-run --pre-commit in this repository, whose pass must come from tests that ran). The
 // selection becomes every file before anything is printed, so every line (and the JSON count) says all of them ran.
 if(o.run&&result.all.length&&!result.selected.length){
  result.notes.push(`選んだ試験が無いので、--run は全部の試験（${result.all.length} 件）を流す`);
  result.selected=result.all.map(file=>({file,why:['選んだ試験が無い（--run は全部を流す）']}));
  // Every file, the BDD suite with every feature.
  result.bdd=null;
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
 const split=jobs?shareJobs(jobs,files.includes(BDD_SUITE)):null;
 // Only the chosen features of the BDD suite (none: its static check alone); every feature unless some were left out.
 delete runEnv[BDD_FEATURES_ENV];
 if(files.includes(BDD_SUITE)&&result.bdd&&result.bdd.features.length<result.bdd.all)runEnv[BDD_FEATURES_ENV]=JSON.stringify(result.bdd.features);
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
export {BDD_SUITE};
/** The features the BDD suite runs when only some are chosen (a JSON list of paths), set by --run for the suite. */
export const BDD_FEATURES_ENV='ASC_BDD_FEATURES';
export function shareJobs(jobs,bdd){
 if(!bdd)return {files:jobs,bdd:null};
 const files=Math.max(1,Math.floor(jobs/2));
 return {files,bdd:Math.max(1,jobs-(files-1))};
}

if(process.argv[1]&&import.meta.url===pathToFileURL(fs.realpathSync(process.argv[1])).href)process.exitCode=main(process.argv.slice(2));
