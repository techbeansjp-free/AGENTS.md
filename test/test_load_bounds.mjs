// #2438: the bounds for a stuck run say so apart from the result under test, and pass every other outcome on unchanged.
import {test} from 'node:test';import assert from 'node:assert/strict';
import {spawnBounded,execFileBounded,beforeBound,syncBeforeBound,notAtBound,CHILD_BOUND_MS,WAIT_BOUND_MS,TEST_BOUND_MS} from './helpers/load-bounds.mjs';
const sleeper=['-e','setInterval(()=>{},1000)'];

test('the bounds are ordered: a wait inside a child, the child, then the test',()=>{
 assert.ok(WAIT_BOUND_MS<CHILD_BOUND_MS&&CHILD_BOUND_MS<TEST_BOUND_MS);
});

test('spawnBounded: a stopped child fails as a timeout after stopped() saw it; any end of its own is returned as it is',()=>{
 const seen=[];
 assert.throws(()=>spawnBounded(process.execPath,sleeper,{encoding:'utf8'},{bound:200,stopped:c=>seen.push([c.error.code,typeof c.stderr])}),e=>e instanceof assert.AssertionError&&/did not end within the 200 ms bound for a stuck run \(a timeout, not the result under test\)/.test(e.message));
 assert.deepEqual(seen,[['ETIMEDOUT','string']],'stopped() gets the stopped child, with what it wrote');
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
  await assert.rejects(beforeBound(Promise.reject(deadline),isDeadline,'a call'),e=>e.code==='ASC_TEST_BOUND'&&e.cause===deadline&&/^a call: ran into the bound for a stuck run .*a timeout, not the result under test/.test(e.message));
  await assert.rejects(beforeBound(Promise.reject(deadline),isDeadline,'a call'),/deadline exceeded/,'the deadline text is kept');
 }
 const other=Object.assign(Error('failed: 3'),{code:'ASC_PROVIDER_EXIT'});
 await assert.rejects(beforeBound(Promise.reject(other),'ASC_HOST_TRANSPORT_TIMEOUT','a call'),e=>e===other);
 assert.equal(await beforeBound(Promise.resolve(42),'ASC_HOST_TRANSPORT_TIMEOUT','a call'),42);
 assert.equal(notAtBound(other),true);
 await assert.rejects(assert.rejects(beforeBound(Promise.reject(deadline),'ASC_HOST_TRANSPORT_TIMEOUT','a call'),notAtBound),/ran into the bound/);
});

test('syncBeforeBound: an error thrown once the bound passed is named a timeout; an earlier one is thrown as it is',()=>{
 const transport=()=>{throw Error('Host verification transport failed');};
 const late=()=>{const end=Date.now()+50;while(Date.now()<end);transport();};
 assert.throws(()=>syncBeforeBound(late,20,'a call'),e=>e.code==='ASC_TEST_BOUND'&&/ran into the 20 ms bound for a stuck run .*transport failed/.test(e.message));
 assert.throws(()=>syncBeforeBound(transport,CHILD_BOUND_MS,'a call'),e=>e.code===undefined&&e.message==='Host verification transport failed');
 assert.equal(syncBeforeBound(()=>7,CHILD_BOUND_MS,'a call'),7);
});
