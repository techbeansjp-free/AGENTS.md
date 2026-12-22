// #2438: the bounds for a stuck run say so apart from the result under test, and pass every other outcome on unchanged.
import {test} from 'node:test';import assert from 'node:assert/strict';
import {removeStoppedWorkRoot,removeWorkRoot,workRootOf} from './helpers/bench-work-root.mjs';
import {tempDir} from './helpers/temp-dir.mjs';
import fs from 'node:fs';import os from 'node:os';import path from 'node:path';
import {spawnBounded,execFileBounded,beforeBound,syncBeforeBound,notAtBound,CHILD_BOUND_MS,WAIT_BOUND_MS,TEST_BOUND_MS} from './helpers/load-bounds.mjs';
const sleeper=['-e','setInterval(()=>{},1000)'];

test('the bounds are ordered: a wait inside a child, the child, then the test',()=>{
 assert.ok(WAIT_BOUND_MS<CHILD_BOUND_MS&&CHILD_BOUND_MS<TEST_BOUND_MS);
});

test('spawnBounded: a stopped child fails as a timeout after stopped() saw it; any end of its own is returned as it is',()=>{
 const seen=[];
 assert.throws(()=>spawnBounded(process.execPath,sleeper,{encoding:'utf8'},{bound:200,stopped:c=>seen.push([c.error.code,typeof c.stderr])}),e=>e instanceof assert.AssertionError&&/did not end within the 200 ms bound for a stuck run \(a timeout, not the result under test\)/.test(e.message));
 assert.deepEqual(seen,[['ETIMEDOUT','string']],'stopped() gets the stopped child, with what it wrote');
 assert.throws(()=>spawnBounded(process.execPath,sleeper,{encoding:'utf8'},{bound:200,stopped:()=>{throw Error('EACCES: cannot remove');}}),e=>e instanceof assert.AssertionError&&/did not end within the 200 ms bound for a stuck run \(a timeout, not the result under test\)\n\(removing what it left also failed: EACCES: cannot remove\)/.test(e.message),'a failing clean-up keeps the timeout');
 const failed=spawnBounded(process.execPath,['-e','process.stderr.write("why");process.exit(3)'],{encoding:'utf8'},{stopped:()=>seen.push('not stopped')});
 assert.deepEqual([failed.status,failed.stderr,failed.error,seen.length],[3,'why',undefined,1]);
});

test('execFileBounded: a stopped child fails as a timeout; another failure is thrown as it is',()=>{
 assert.throws(()=>execFileBounded(process.execPath,sleeper,{stdio:'pipe'},200),e=>/did not end within the 200 ms bound for a stuck run/.test(e.message)&&e.cause?.code==='ETIMEDOUT');
 assert.throws(()=>execFileBounded(process.execPath,['-e','process.exit(3)'],{stdio:'pipe'}),e=>e.status===3&&!/bound/.test(e.message));
 assert.equal(execFileBounded(process.execPath,['-e','process.stdout.write("ok")'],{encoding:'utf8'}),'ok');
});

test('beforeBound: only the product deadline (by code or message) becomes ASC_TEST_BOUND, which no other check accepts',async()=>{
 const deadline=Object.assign(Error('Host process deadline exceeded'),{code:'ASC_HOST_TRANSPORT_TIMEOUT'});
 for(const isDeadline of ['ASC_HOST_TRANSPORT_TIMEOUT',/deadline exceeded/]){
  await assert.rejects(beforeBound(Promise.reject(deadline),isDeadline,'a call'),e=>e.code==='ASC_TEST_BOUND'&&e.cause===deadline&&e.message==='a call: stopped at the bound for a stuck run, not the result under test');
  for(const pattern of [/deadline/i,/timeout/i,/exceeded/])await assert.rejects(assert.rejects(beforeBound(Promise.reject(deadline),isDeadline,'a call'),pattern),/stopped at the bound/,`a pattern for the product's own deadline (${pattern}) does not take the stop for the result`);
 }
 const other=Object.assign(Error('failed: 3'),{code:'ASC_PROVIDER_EXIT'});
 await assert.rejects(beforeBound(Promise.reject(other),'ASC_HOST_TRANSPORT_TIMEOUT','a call'),e=>e===other);
 assert.equal(await beforeBound(Promise.resolve(42),'ASC_HOST_TRANSPORT_TIMEOUT','a call'),42);
 assert.equal(notAtBound(other),true);
 await assert.rejects(assert.rejects(beforeBound(Promise.reject(deadline),'ASC_HOST_TRANSPORT_TIMEOUT','a call'),notAtBound),/stopped at the bound/);
});

test('syncBeforeBound: an error thrown once the bound passed is named a timeout; an earlier one is thrown as it is',()=>{
 const transport=()=>{throw Error('Host verification transport failed');};
 const late=()=>{const end=Date.now()+50;while(Date.now()<end);transport();};
 assert.throws(()=>syncBeforeBound(late,20,'a call'),e=>e.code==='ASC_TEST_BOUND'&&e.cause?.message==='Host verification transport failed'&&e.message==='a call: stopped at the 20 ms bound for a stuck run, not the result under test');
 assert.throws(()=>syncBeforeBound(transport,CHILD_BOUND_MS,'a call'),e=>e.code===undefined&&e.message==='Host verification transport failed');
 assert.equal(syncBeforeBound(()=>7,CHILD_BOUND_MS,'a call'),7);
});

test('bench work areas: only a name mkdtemp gives is removed, and nothing when the line may be cut at a newline in the path',t=>{
 const root=tempDir('asc-load-bounds-');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 // The kind of name bench/run.mjs gets for its work area: asc-bench- and 6 characters.
 const area=path.join(root,'asc-bench-a1B2c3'),other=path.join(root,'asc-bench-other-dir'),plain=path.join(root,'kept');
 for(const d of [area,other,plain])fs.mkdirSync(d);
 assert.equal(workRootOf(`x\n作業領域: ${area}\ny`),area);assert.equal(workRootOf('no line'),null);
 removeWorkRoot(other);removeWorkRoot(plain);removeWorkRoot(null);
 assert.deepEqual([fs.existsSync(other),fs.existsSync(plain)],[true,true],'a name mkdtemp does not give is kept');
 removeStoppedWorkRoot({stderr:`作業領域: ${area}\n`},{env:{TMPDIR:`${root}\nmore`}});
 assert.equal(fs.existsSync(area),true,'a TMPDIR holding a newline removes nothing');
 removeStoppedWorkRoot({stderr:`作業領域: ${area}\n`},{env:{TMPDIR:os.tmpdir()}});
 assert.equal(fs.existsSync(area),false,'the work area the stopped run named is removed');
});
