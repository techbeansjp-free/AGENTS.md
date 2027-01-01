#!/usr/bin/env node
// Runs the Gherkin scenarios of test/features with cucumber-js, one process per feature file (as node:test runs one
// process per test file, so module state, process.env and cwd stay isolated per file), in a bounded pool.
//   node scripts/bdd-run.mjs [feature ...] [--json <file>] [--concurrency N]
// A scenario passes only as passed, or as skipped when it carries @conditional-skip (its node:test origin could skip
// at run time). Undefined, ambiguous, pending, unexecuted scenarios, a step definition of the feature's own step
// file that no scenario uses, and a run with no scenario fail.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {setTimeout,clearTimeout} from 'node:timers';
import {fileURLToPath} from 'node:url';
import {staticReport,listFeatures,stepsFor} from './bdd-check.mjs';

const ROOT=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const CUCUMBER=path.join(ROOT,'node_modules/@cucumber/cucumber/bin/cucumber.js');
const SUPPORT=path.join(ROOT,'test/support/node-test.mjs');
/** The longest one feature process may run (the slowest node:test file today takes a few minutes). */
export const FEATURE_BOUND_MS=30*60*1000;

/** Scenario results of one cucumber message stream: [{id, name, uri, line, tags, status}]. */
export function scenarioResults(ndjson){
 const pickles=new Map(),cases=new Map(),started=new Map(),status=new Map();
 const rank={PASSED:0,SKIPPED:1,PENDING:2,UNDEFINED:3,AMBIGUOUS:4,FAILED:5,UNKNOWN:6};
 for(const line of ndjson.split('\n')){
  if(!line.trim())continue;
  const m=JSON.parse(line);
  if(m.pickle)pickles.set(m.pickle.id,m.pickle);
  if(m.testCase)cases.set(m.testCase.id,m.testCase.pickleId);
  if(m.testCaseStarted)started.set(m.testCaseStarted.id,cases.get(m.testCaseStarted.testCaseId));
  if(m.testStepFinished){
   const pid=started.get(m.testStepFinished.testCaseStartedId);
   const s=m.testStepFinished.testStepResult.status;
   const prev=status.get(pid);
   if(prev===undefined||rank[s]>rank[prev.status])status.set(pid,{...m.testStepFinished.testStepResult,status:s});
  }
 }
 return [...pickles.values()].map(p=>({id:p.name.split(' ')[0],name:p.name,uri:p.uri,tags:p.tags.map(t=>t.name),status:status.get(p.id)?.status??'NOT_RUN',message:status.get(p.id)?.message}));
}

const posix=p=>String(p).split(path.sep).join('/').replace(/\\/g,'/');
/** Every step definition of a cucumber message stream with whether some scenario of the stream uses it:
 * [{key: 'uri:line: pattern', uri, used}], uri in `/` form on every platform. */
export function stepUsage(ndjson){
 const defs=new Map(),used=new Set();
 for(const line of ndjson.split('\n')){
  if(!line.trim())continue;
  const m=JSON.parse(line);
  if(m.stepDefinition)defs.set(m.stepDefinition.id,m.stepDefinition);
  if(m.testCase)for(const s of m.testCase.testSteps??[])for(const id of s.stepDefinitionIds??[])used.add(id);
 }
 return [...defs.values()].map(d=>{const uri=posix(d.sourceReference?.uri??'');return {key:`${uri}:${d.sourceReference?.location?.line}: ${d.pattern.source}`,uri,used:used.has(d.id)};});
}
/** Step definitions of `ownSteps` (the feature's own step file) that no scenario of the stream uses: a scenario
 * removed from the feature while its step stays would otherwise stop running unnoticed. */
export function unusedStepDefinitions(ndjson,ownSteps){return stepUsage(ndjson).filter(d=>d.uri===posix(ownSteps)&&!d.used).map(d=>d.key);}

/** Problems of step usage over runs [{feature, own, usage}]: an own step file with no recorded definition (the paths
 * did not match, so nothing would be checked), an own definition no scenario uses, and — when the whole suite ran —
 * a shared definition (test/steps/common) that no feature uses. */
export function stepUsageProblems(runs,{wholeSuite}){
 const problems=[];const shared=new Map();
 for(const r of runs){
  const own=r.usage.filter(d=>d.uri===posix(r.own));
  if(r.usage.length&&!own.length)problems.push(`${r.feature}: no step definition of ${posix(r.own)} was recorded; the unused-step check cannot run`);
  for(const d of own)if(!d.used)problems.push(`${r.feature}: step definition used by no scenario (its test would stop running): ${d.key}`);
  for(const d of r.usage)if(d.uri.startsWith('test/steps/common/'))shared.set(d.key,(shared.get(d.key)??false)||d.used);
 }
 if(wholeSuite)for(const [key,used] of shared)if(!used)problems.push(`shared step definition used by no feature: ${key}`);
 return problems;
}

/** Why a scenario result does not count as passing, or undefined when it does. */
export function verdict(s){
 if(s.status==='PASSED')return undefined;
 if(s.status==='SKIPPED'&&s.tags.includes('@conditional-skip'))return undefined;
 if(s.status==='SKIPPED')return 'skipped without @conditional-skip';
 if(s.status==='NOT_RUN')return 'not executed';
 return s.status.toLowerCase();
}

function runFeature(feature,dir){
 return new Promise(resolve=>{
  const out=path.join(dir,`${path.basename(feature,'.feature')}-${Math.random().toString(36).slice(2)}.ndjson`);
  const env={...process.env};delete env.NODE_TEST_CONTEXT;
  const args=[CUCUMBER,feature,'--import',SUPPORT,...stepsFor(feature).flatMap(s=>['--import',s]),'--format',`message:${out}`,'--format','summary','--strict'];
  const child=spawn(process.execPath,args,{cwd:ROOT,env,stdio:['ignore','pipe','pipe']});
  let log='';const take=d=>{log=(log+d).slice(-20000);};
  child.stdout.on('data',take);child.stderr.on('data',take);
  const timer=setTimeout(()=>{log+=`\nbdd-run: stopped after ${FEATURE_BOUND_MS} ms`;child.kill('SIGKILL');},FEATURE_BOUND_MS);
  const started=Date.now();
  child.on('close',code=>{
   clearTimeout(timer);
   let scenarios=[],usage=[];const own=path.relative(ROOT,stepsFor(feature)[0]);
   try{const text=fs.readFileSync(out,'utf8');scenarios=scenarioResults(text);usage=stepUsage(text);}
   catch(e){log+=`\nbdd-run: cannot read messages: ${e.message}`;}
   resolve({feature:path.relative(ROOT,feature),own,exitCode:code,ms:Date.now()-started,scenarios,usage,log});
  });
 });
}

/** Run features in a pool. Returns {features:[...], problems:[...], warnings:[...]} (problems empty when every scenario counts;
 * warnings are the static check's, printed and not failing). */
// #2836: ASC_BDD_CONCURRENCY (set by scripts/affected-tests.mjs --run inside its test slot) bounds the default.
export const defaultConcurrency=(env=process.env)=>/^[1-9]\d*$/.test(env.ASC_BDD_CONCURRENCY??'')?Number(env.ASC_BDD_CONCURRENCY):Math.max(1,os.availableParallelism()-1);
export async function runAll(features=listFeatures(),{concurrency=defaultConcurrency()}={}){
 const {problems,warnings}=staticReport();
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'asc-bdd-'));
 const results=[];let next=0;
 const worker=async()=>{while(next<features.length){const f=features[next++];results.push(await runFeature(f,dir));}};
 try{await Promise.all(Array.from({length:Math.min(concurrency,features.length)},worker));}
 finally{fs.rmSync(dir,{recursive:true,force:true});}
 results.sort((a,b)=>a.feature.localeCompare(b.feature));
 let total=0;
 for(const r of results){
  if(!r.scenarios.length)problems.push(`${r.feature}: no scenario ran (exit ${r.exitCode})\n${r.log.slice(-3000)}`);
  for(const s of r.scenarios){total++;const why=verdict(s);if(why)problems.push(`${r.feature}: ${s.name}: ${why}${s.message?`\n${s.message.slice(0,3000)}`:''}`);}
  if(r.exitCode!==0&&r.scenarios.every(s=>!verdict(s)))problems.push(`${r.feature}: cucumber exited ${r.exitCode}\n${r.log.slice(-3000)}`);
 }
 if(!total)problems.push('no scenario ran: test/features has no runnable scenario');
 const all=listFeatures();
 problems.push(...stepUsageProblems(results,{wholeSuite:all.length===features.length&&all.every(f=>features.includes(f))}));
 return {features:results,problems,warnings,total};
}

if(process.argv[1]===fileURLToPath(import.meta.url)){
 const args=process.argv.slice(2);
 const opt=n=>{const i=args.indexOf(n);if(i<0)return undefined;const v=args[i+1];args.splice(i,2);return v;};
 const json=opt('--json'),conc=opt('--concurrency');
 const features=args.length?args.map(a=>path.resolve(a)):listFeatures();
 const started=Date.now();
 const r=await runAll(features,conc?{concurrency:Number(conc)}:{});
 const by=s=>r.features.flatMap(f=>f.scenarios).filter(x=>x.status===s).length;
 if(json)fs.writeFileSync(json,JSON.stringify(r,null,1));
 for(const p of r.problems)console.error(`✖ ${p}`);
 for(const w of r.warnings)console.error(`⚠ ${w}`);
 console.log(`bdd-run: features ${r.features.length} scenarios ${r.total} passed ${by('PASSED')} skipped ${by('SKIPPED')} problems ${r.problems.length} (${Date.now()-started} ms)`);
 process.exitCode=r.problems.length?1:0;
}
