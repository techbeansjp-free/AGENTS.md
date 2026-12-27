// Step definitions moved 1:1 from node:test run their original body through this adapter.
// - `Then` is cucumber's own function (re-exported, so cucumber records the step file's line as the definition).
//   With BDD_COLLECT=1 it records the step texts instead, so the codemod writes the .feature in the same order.
// - `nodeTest(name, opts, fn, meta)` returns [step text, cucumber options, step function] and gives `fn` a
//   node:test-like context `t`: t.after (run in registration order after the body, also on failure, as node:test
//   does), t.mock (a MockTracker restored after each scenario), t.skip/t.todo (the scenario ends as skipped),
//   t.test (subtests run inline, in order; a subtest's skip ends only the subtest), t.plan (counted through t.assert), t.name, t.signal, t.diagnostic.
import {mock as rootMock} from 'node:test';
import assert from 'node:assert/strict';
import * as cucumber from '@cucumber/cucumber';

const collecting=process.env.BDD_COLLECT==='1';
const collected=[];
export const Then=collecting?(text,options)=>{collected.push({text,...options.bdd});}:cucumber.Then;
// File-level test.before/test.after of node:test: once per feature process. Not run while collecting step texts.
export const BeforeAll=collecting?()=>{}:cucumber.BeforeAll;
export const AfterAll=collecting?()=>{}:cucumber.AfterAll;
// node:test has no per-test timeout by default; the runner bounds each feature process instead.
if(collecting)process.once('beforeExit',()=>{process.stdout.write(`${JSON.stringify(collected)}\n`);});
else cucumber.setDefaultTimeout(-1);

const seen=new Map();
/** The step text of a test name: whitespace collapsed and trimmed (Gherkin trims it), and the k-th repetition of the
 * same name in one step file suffixed with ` [k]` so every step text stays unique. */
export function stepName(name){
 const base=String(name).replace(/\s+/g,' ').trim();
 const k=(seen.get(base)??0)+1;seen.set(base,k);
 return k===1?base:`${base} [${k}]`;
}
/** A cucumber expression that matches exactly `text`. */
export const exact=text=>text.replace(/[\\(){}/]/g,c=>`\\${c}`);

function context(name,state){
 const after=[];const tracker=new rootMock.constructor();const controller=new globalThis.AbortController();
 let planned;let asserted=0;
 const t={
  name,fullName:name,signal:controller.signal,mock:tracker,
  after(fn){after.push(fn);},
  diagnostic(message){state.diagnostics.push(String(message));},
  skip(message){state.skipped=message??true;},
  todo(message){state.skipped=message??'todo';},
  plan(count){planned=count;},
  assert:new Proxy(assert,{get(target,key){const v=target[key];return typeof v==='function'?(...a)=>{asserted++;return v(...a);}:v;}}),
  async test(subName,opts,fn){
   if(typeof opts==='function'){fn=opts;opts={};}
   opts??={};const full=`${name} > ${subName}`;
   if(opts.skip||opts.todo){state.diagnostics.push(`subtest skipped: ${full}`);return;}
   // As in node:test, a subtest's skip/todo ends only the subtest; the parent scenario keeps its own result.
   const sub={skipped:undefined,diagnostics:state.diagnostics};
   await run(full,fn,sub);
   if(sub.skipped!==undefined)state.diagnostics.push(`subtest skipped: ${full}`);
  },
 };
 return {t,async finish(error){
  controller.abort();
  let first=error;
  for(const fn of after){try{await fn(t);}catch(e){first??=e;}}
  tracker.restoreAll();tracker.reset();
  if(first===undefined&&planned!==undefined&&asserted!==planned)first=new assert.AssertionError({message:`plan expected ${planned} assertions, got ${asserted}`});
  if(first!==undefined)throw first;
 }};
}

async function run(name,fn,state){
 const {t,finish}=context(name,state);
 let error;
 try{
  // node:test also accepts a callback-style test (two parameters): it ends when done is called.
  if(fn.length>=2)await new Promise((resolve,reject)=>{fn(t,e=>e?reject(e):resolve());});
  else await fn(t);
 }catch(e){error=e;}
 await finish(error);
}

/** [step text, cucumber options, step function] for one test moved from node:test. */
export function nodeTest(name,opts,fn,meta={}){
 opts??={};
 const text=stepName(name);
 const timeout=Number.isFinite(opts.timeout)?opts.timeout:-1;
 const step=async function(){
  if(opts.skip||opts.todo)return 'skipped';
  const state={skipped:undefined,diagnostics:[]};
  await run(text,fn,state);
  for(const d of state.diagnostics)this.log(d);
  return state.skipped===undefined?undefined:'skipped';
 };
 return collecting?[text,{bdd:{mayskip:Boolean(meta.mayskip)}},step]:[exact(text),{timeout},step];
}
