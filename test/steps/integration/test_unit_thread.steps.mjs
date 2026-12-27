// Moved 1:1 from test/test_unit_thread.mjs by scripts/bdd-codemod.mjs; the feature is test/features/integration/test_unit_thread.feature.
const __origUrl=new URL('../../test_unit_thread.mjs',import.meta.url).href;
import {tempDir} from '../../helpers/temp-dir.mjs';
import {Then,nodeTest} from '../../support/node-test.mjs';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import {pathToFileURL} from 'node:url';import {runControllerThread} from '../../../src/unit-thread.mjs';import {WAIT_BOUND_MS} from '../../helpers/load-bounds.mjs';
function worker(t,source){const root=tempDir('asc-thread-test-');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));const file=path.join(root,'worker.mjs');fs.writeFileSync(file,"import {parentPort} from 'node:worker_threads';\n"+source);return pathToFileURL(file);}
Then(...nodeTest('controller result does not conceal a later failing exit',undefined,async t=>{
 const module=worker(t,"parentPort.postMessage({type:'result',result:{status:'pass'}});process.exitCode=2;");await assert.rejects(runControllerThread(module,{},()=>{}),/without result/);
},{mayskip:false}));
Then(...nodeTest('controller error and missing result both reject',undefined,async t=>{
 for(const source of ["throw Error('controller crash')",''])await assert.rejects(runControllerThread(worker(t,source),{},()=>{}),/controller crash|without result/);
},{mayskip:false}));
Then(...nodeTest('synchronous work in another controller cannot starve network preflight',{skip:process.platform!=='linux'||process.env.ASC_TEST_ISOLATION==='0'},async t=>{
 const netModule=new URL('../src/agent-network-preflight.mjs',__origUrl).href,processModule=new URL('../src/restricted-agent.mjs',__origUrl).href;
 // #2427: told by the order of events, not by the probe's elapsed time: this controller holds its thread until the test
 // releases it after the probe has finished (a probe starved by it would wait until the bound, and the wait times out).
 const blocked=worker(t,"import {workerData} from 'node:worker_threads';const hold=new Int32Array(workerData.release);parentPort.postMessage({type:'event',event:'holding'});const woken=Atomics.wait(hold,0,0,"+WAIT_BOUND_MS+");parentPort.postMessage({type:'result',result:{woken}});");
 // Positive control uses a real host loopback connection. Negative response is
 // explicitly a test double: this test checks scheduling, not OS isolation.
 const probing=worker(t,`import {networkPreflight} from ${JSON.stringify(netModule)};import {runBoundedProcess} from ${JSON.stringify(processModule)};const start=performance.now();const evidence=await networkPreflight({executable:'negative-test-double',sandbox:[],env:{},run:(binary,args,options)=>binary==='negative-test-double'?Promise.resolve({stdout:JSON.stringify({completed:true,network:'denied'})}):runBoundedProcess(binary,args,options)});parentPort.postMessage({type:'result',result:{elapsed:performance.now()-start,evidence}});`);
 const release=new SharedArrayBuffer(4);let holding;const held=new Promise(r=>{holding=r;});
 // A controller that fails before 'holding' settles busy (rejects), not held: race them so the failure shows at once.
 const busy=runControllerThread(blocked,{release},event=>{if(event==='holding')holding();});await Promise.race([held,busy]);
 let probe;const hold=new Int32Array(release);
 try{probe=await runControllerThread(probing,{},()=>{});}finally{Atomics.store(hold,0,1);Atomics.notify(hold,0);}
 assert.equal(probe.evidence.positiveConnections,1);
 // Posting 'holding' and the wait are one synchronous run of the worker, so its thread is held from the message on:
 // 'not-equal' (released before the wait began) is held as much as 'ok'; only 'timed-out' means the probe did not end.
 assert.notEqual((await busy).woken,'timed-out','the probe finished while the other controller still held its thread');
},{mayskip:true}));


Then(...nodeTest('failure diagnostics are preserved without becoming a successful result',undefined,async t=>{
 const module=worker(t,"parentPort.postMessage({type:'failure',error:'unit blocked',diagnostic:{status:'blocked',calls:[{role:'review',usage:null}]}});parentPort.postMessage({type:'result',result:{status:'pass'}});");
 await assert.rejects(runControllerThread(module,{},()=>{}),error=>{assert.match(error.message,/unit blocked/);assert.equal(error.workflowDiagnostic.calls[0].usage,null);return true;});
},{mayskip:false}));

Then(...nodeTest('trusted worker threads atomically share admission budget without global session state',undefined,async t=>{
 const {createExecutionBudget}=await import('../../../src/execution-budget.mjs');
 const shared=createExecutionBudget({maxAgentCalls:7});
 const module=worker(t,`import {workerData} from 'node:worker_threads';import {restoreExecutionBudget} from ${JSON.stringify(new URL('../src/execution-budget.mjs',__origUrl).href)};const b=restoreExecutionBudget(workerData);let admitted=0;for(let i=0;i<10;i++){try{b.admit();admitted++;}catch{}}parentPort.postMessage({type:'result',result:{admitted}});`);
 const results=await Promise.all(Array.from({length:4},()=>runControllerThread(module,shared.shared,()=>{})));
 assert.equal(results.reduce((n,r)=>n+r.admitted,0),7);assert.equal(shared.snapshot().admittedAgentCalls,7);
 const independent=createExecutionBudget({maxAgentCalls:1});independent.admit();assert.equal(independent.snapshot().admittedAgentCalls,1);
 for(const bad of [null,[],{unknown:1},{maxAgentCalls:-1},{maxAgentCalls:1.1},{maxElapsedSeconds:Infinity}])assert.throws(()=>createExecutionBudget(bad),/Invalid/);
 assert.throws(()=>createExecutionBudget({maxElapsedSeconds:0}).admit(),/time budget/);
},{mayskip:false}));
