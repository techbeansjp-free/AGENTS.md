#!/usr/bin/env node
// Moves node:test files with scripts/bdd-codemod.mjs and proves nothing was lost, per file:
// 1. the tests node:test reports (names in order, passed/skipped counts) equal the scenarios cucumber reports;
// 2. the assert calls of the node:test file equal those of the step file (counted on the syntax tree);
// 3. the V8 functions executed under src/, bin/, scripts/ and v05/ (spawned CLIs included, NODE_V8_COVERAGE is
//    inherited) after the move are a superset of those before.
//   node scripts/bdd-proof.mjs <test/test_x.mjs ...> [--layer unit|integration|e2e] [--report <file.json>]
// Exit 0 only when every file converted and every comparison holds. A failing comparison leaves the moved files in
// place for inspection; restore the node:test file with git.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {parse} from '@babel/parser';
import {runAll} from './bdd-run.mjs';

const ROOT=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const REPORTER=path.join(ROOT,'scripts/bdd-proof-reporter.mjs');
const node=process.execPath;

/** Executed functions in V8 coverage dumps, as `file#name@offset`, for files of the product (not tests, not deps). */
export function functionSet(dir){
 const set=new Set();
 for(const f of fs.readdirSync(dir).filter(f=>f.endsWith('.json'))){
  let data;try{data=JSON.parse(fs.readFileSync(path.join(dir,f),'utf8'));}catch{continue;}
  for(const s of data.result??[]){
   if(!s.url.startsWith('file:'))continue;
   const rel=path.relative(ROOT,fileURLToPath(s.url)).split(path.sep).join('/');
   if(!/^(src|bin|scripts|v05)\//.test(rel)||/^scripts\/bdd-/.test(rel))continue;
   for(const fn of s.functions)if(fn.ranges[0]?.count>0)set.add(`${rel}#${fn.functionName}@${fn.ranges[0].startOffset}`);
  }
 }
 return set;
}

export function assertCount(src){
 const ast=parse(src,{sourceType:'module',allowAwaitOutsideFunction:true,plugins:['importAttributes']});
 let n=0;
 const walk=node=>{
  if(!node||typeof node.type!=='string')return;
  if(node.type==='CallExpression'){const c=node.callee;const head=c.type==='MemberExpression'?c.object:c;if(head.type==='Identifier'&&head.name==='assert')n++;}
  for(const [k,v] of Object.entries(node)){if(k==='loc')continue;if(Array.isArray(v))v.forEach(walk);else if(v&&typeof v.type==='string')walk(v);}
 };
 walk(ast.program);return n;
}

const collapse=name=>String(name).replace(/\s+/g,' ').trim();
/** node:test names → the step texts the adapter gives them (repeated names get ` [k]`). */
export function stepNames(names){const seen=new Map();return names.map(n=>{const b=collapse(n);const k=(seen.get(b)??0)+1;seen.set(b,k);return k===1?b:`${b} [${k}]`;});}

function before(file){
 const cov=fs.mkdtempSync(path.join(os.tmpdir(),'asc-proof-before-'));const out=path.join(cov,'events.json');
 const env={...process.env,NODE_V8_COVERAGE:cov,BDD_PROOF_OUT:out};delete env.NODE_TEST_CONTEXT;
 const r=spawnSync(node,['--test',`--test-reporter=${REPORTER}`,file],{cwd:ROOT,env,encoding:'utf8',maxBuffer:256*1024*1024});
 const events=JSON.parse(fs.readFileSync(out,'utf8'));
 return {exit:r.status,tests:events,functions:functionSet(cov),asserts:assertCount(fs.readFileSync(path.join(ROOT,file),'utf8'))};
}

async function after(feature,stepsFile){
 const cov=fs.mkdtempSync(path.join(os.tmpdir(),'asc-proof-after-'));
 const saved=process.env.NODE_V8_COVERAGE;process.env.NODE_V8_COVERAGE=cov;
 let r;try{r=await runAll([path.join(ROOT,feature)]);}finally{if(saved===undefined)delete process.env.NODE_V8_COVERAGE;else process.env.NODE_V8_COVERAGE=saved;}
 const scenarios=r.features[0]?.scenarios??[];
 // Only this feature's problems: the suite-wide ratchet can list files other moves have not reached yet.
 return {problems:r.problems.filter(p=>p.startsWith(feature)),scenarios,functions:functionSet(cov),asserts:assertCount(fs.readFileSync(path.join(ROOT,stepsFile),'utf8'))};
}

export function compare(b,a){
 const failures=[];
 const oldNames=stepNames(b.tests.map(t=>t.name));
 const newNames=a.scenarios.map(s=>s.name.replace(/^SCN-\S+ /,''));
 if(JSON.stringify(oldNames)!==JSON.stringify(newNames))failures.push({kind:'names',missing:oldNames.filter(n=>!newNames.includes(n)),added:newNames.filter(n=>!oldNames.includes(n))});
 const count=(xs,s)=>xs.filter(x=>x===s).length;
 const oldStatus=b.tests.map(t=>t.skip?'SKIPPED':t.pass?'PASSED':'FAILED'),newStatus=a.scenarios.map(s=>s.status);
 for(const s of ['PASSED','SKIPPED','FAILED'])if(count(oldStatus,s)!==count(newStatus,s))failures.push({kind:'status',status:s,before:count(oldStatus,s),after:count(newStatus,s)});
 if(b.asserts!==a.asserts)failures.push({kind:'asserts',before:b.asserts,after:a.asserts});
 const lost=[...b.functions].filter(f=>!a.functions.has(f));
 if(lost.length)failures.push({kind:'functions',lost:lost.slice(0,50),lostCount:lost.length});
 return {failures,map:oldNames.map((n,i)=>({test:b.tests[i].name,scenario:a.scenarios[i]?.id??null})),
  counts:{tests:b.tests.length,scenarios:a.scenarios.length,skippedBefore:count(oldStatus,'SKIPPED'),skippedAfter:count(newStatus,'SKIPPED'),assertsBefore:b.asserts,assertsAfter:a.asserts,functionsBefore:b.functions.size,functionsAfter:a.functions.size}};
}

if(process.argv[1]===fileURLToPath(import.meta.url)){
 const args=process.argv.slice(2);
 const opt=n=>{const i=args.indexOf(n);if(i<0)return undefined;const v=args[i+1];args.splice(i,2);return v;};
 const layer=opt('--layer'),reportFile=opt('--report');
 const reports=[];
 for(const file of args){
  const b=before(file);
  const conv=spawnSync(node,[path.join(ROOT,'scripts/bdd-codemod.mjs'),'convert',file,...(layer?['--layer',layer]:[])],{cwd:ROOT,encoding:'utf8'});
  if(conv.status!==0){reports.push({file,converted:false,detail:conv.stdout+conv.stderr});continue;}
  const [c]=JSON.parse(conv.stdout);
  const a=await after(c.feature,c.steps);
  const cmp=compare(b,a);
  if(a.problems.length)cmp.failures.push({kind:'run',problems:a.problems.map(p=>p.slice(0,2000))});
  reports.push({file,converted:true,feature:c.feature,steps:c.steps,warnings:c.warnings??[],ok:!cmp.failures.length,...cmp});
 }
 if(reportFile)fs.writeFileSync(reportFile,JSON.stringify(reports,null,1));
 for(const r of reports)console.log(`${r.ok?'✔':'✖'} ${r.file} → ${r.feature??'(not converted)'} ${JSON.stringify(r.counts??r.detail)}${r.failures?.length?` ${JSON.stringify(r.failures).slice(0,3000)}`:''}`);
 // Warnings (a test registered under a condition) do not fail the proof: check the moved scenarios on the other platforms.
 for(const r of reports)for(const w of r.warnings??[])console.log(`⚠ ${r.file}: ${w}; the feature lists only the tests this machine registered (docs/bdd-migration.md)`);
 process.exitCode=reports.every(r=>r.ok)?0:1;
}
