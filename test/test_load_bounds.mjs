// #2438: the bounds for a stuck run say so apart from the result under test, and pass every other outcome on unchanged.
import {test} from 'node:test';import assert from 'node:assert/strict';
import {removeStoppedWorkRoot,removeWorkRoot,runWorkRootOf,workRootOf} from './helpers/bench-work-root.mjs';
import {tempDir} from './helpers/temp-dir.mjs';
import {benchRootParent,darwinUserTempDir} from '../bench/lib.mjs';
import fs from 'node:fs';import path from 'node:path';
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

test('syncBeforeBound: the deadline error thrown once the bound passed is named a timeout; an earlier one or another error is thrown as it is',()=>{
 const deadline=/^Host verification transport failed$/;
 const transport=()=>{throw Error('Host verification transport failed');};
 const late=(fail=transport)=>()=>{const end=Date.now()+50;while(Date.now()<end);fail();};
 assert.throws(()=>syncBeforeBound(late(),20,deadline,'a call'),e=>e.code==='ASC_TEST_BOUND'&&e.cause?.message==='Host verification transport failed'&&e.message==='a call: stopped at the 20 ms bound for a stuck run, not the result under test');
 assert.throws(()=>syncBeforeBound(transport,CHILD_BOUND_MS,deadline,'a call'),e=>e.code===undefined&&e.message==='Host verification transport failed');
 // CodeRabbit on #2440: a reply that ended just before the bound and failed to parse keeps its own message.
 assert.throws(()=>syncBeforeBound(late(()=>{throw Error('Host response missing or invalid');}),20,deadline,'a call'),e=>e.code===undefined&&e.message==='Host response missing or invalid');
 assert.equal(syncBeforeBound(()=>7,CHILD_BOUND_MS,deadline,'a call'),7);
});

test('bench work areas: only a name mkdtemp gives is removed, and only when the line names it whole in the directory run.mjs uses',t=>{
 const root=tempDir('asc-load-bounds-');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 // The kind of name bench/run.mjs gets for its work area: asc-bench- and 6 characters. A TMPDIR under the Claude Code
 // temporary directory is moved out of it by run.mjs (benchRootParent), as is the work area it names.
 const tmp=tempDir('tmp-',root),parent=benchRootParent(tmp,[darwinUserTempDir(),'/tmp']).dir;
 // Named as run.mjs names it: joined to that directory as it is, not by its real path.
 const named=dir=>path.join(parent,path.basename(dir));
 const area=named(tempDir('asc-bench-',parent)),other=path.join(root,'asc-bench-other-dir'),plain=path.join(root,'kept');
 t.after(()=>fs.rmSync(area,{recursive:true,force:true}));
 for(const d of [other,plain])fs.mkdirSync(d);
 assert.equal(workRootOf(`x\n作業領域: ${area}\ny`),area);assert.equal(workRootOf('no line'),null);
 removeWorkRoot(other);removeWorkRoot(plain);removeWorkRoot(null);
 assert.deepEqual([fs.existsSync(other),fs.existsSync(plain)],[true,true],'a name mkdtemp does not give is kept');
 // CodeRabbit on #2440: a path holding any character the pattern takes as a line end is not read cut short.
 const kept=named(tempDir('asc-bench-',parent));t.after(()=>fs.rmSync(kept,{recursive:true,force:true}));
 for(const end of ['\n','\r','\u2028','\u2029']){
  const line=`作業領域: ${kept}${end}more/asc-bench-zzzzzz\n`;
  // Only a newline cuts the line where the pattern reads it whole: that case is left to the check of the directory.
  assert.equal(workRootOf(line),end==='\n'?kept:null,JSON.stringify(end));
  // CodeRabbit on #2440: the reading after a normal end (runWorkRootOf) gives nothing either.
  assert.equal(runWorkRootOf({stderr:line},{env:{...process.env,TMPDIR:`${kept}${end}more`}}),null,JSON.stringify(end));
  removeStoppedWorkRoot({stderr:line},{env:{...process.env,TMPDIR:`${kept}${end}more`}});
  assert.equal(fs.existsSync(kept),true,`a TMPDIR holding ${JSON.stringify(end)} removes nothing`);
 }
 const nested=tempDir('asc-bench-',plain);
 removeStoppedWorkRoot({stderr:`作業領域: ${nested}\n`},{env:{...process.env,TMPDIR:tmp}});
 assert.equal(fs.existsSync(nested),true,'an area outside the directory run.mjs uses is kept');
 removeStoppedWorkRoot({stderr:`作業領域: ${area}\n`},{env:{...process.env,TMPDIR:tmp}});
 assert.equal(fs.existsSync(area),false,'the work area the stopped run named is removed, also when moved out of the Claude Code temporary directory');
});
