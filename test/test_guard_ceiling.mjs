/**
 * The ceiling of the hook's stops on ordinary commands (scripts/guard-ordinary.mjs). Every ordinary row is given to the
 * whole hook's decision (toolDecision) on the stubbed file system of the replay (scripts/guard-replay.mjs: every path an
 * empty directory, .git only at the row's cwd; HOME and the platform fixed), so the result is the same on any machine.
 * A row that asks or is denied and is not listed in CEILING fails, and so does a listed row that no longer stops (the
 * ceiling is lowered in the same change); the protected operations still stop at least as strongly as recorded.
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ORDINARY,PROTECTED,CEILING,CORPUS,CWD,overCeiling} from '../scripts/guard-ordinary.mjs';
import {installForwarders,withFs,stubFs,ENV,PLATFORM} from '../scripts/guard-replay.mjs';

// as the replay loads a guard: the forwarders are installed before the guard is loaded
installForwarders();
const {toolDecision}=await import('../src/edit-context.mjs');
// the hook asks when a decision throws (FAILED_CHECK), so a throw counts as an ask here too
const decide=command=>withFs(stubFs(CWD),()=>{try{return toolDecision({session_id:'ceiling',tool_use_id:'t',tool_name:'Bash',tool_input:{command},cwd:CWD},{env:{...ENV},platform:PLATFORM})?.decision??'pass';}catch{return 'ask';}});
const RANK={pass:0,ask:1,deny:2};

test('the rows are unique and hand-written; the ceiling names only rows of the set',()=>{
 const ids=ORDINARY.map(r=>r[0]);
 assert.equal(new Set(ids).size,ids.length);
 assert.ok(ORDINARY.length>=80);
 assert.equal(new Set(PROTECTED.map(r=>r[0])).size,PROTECTED.length);
 for(const k of ['ask','deny'])for(const id of CEILING[k])assert.ok(ids.includes(id),id);
 assert.match(CEILING.commit,/^[0-9a-f]{7,40}$/);
 assert.match(CORPUS.commit,/^[0-9a-f]{7,40}$/);
 for(const k of ['toolDecision','externalStub','externalRealFs'])assert.ok(CORPUS[k].ask>=0&&CORPUS[k].deny>=0,k);
});

test('no ordinary command stops beyond the recorded ceiling, and the ceiling is not above what stops',()=>{
 const decisions=new Map(ORDINARY.map(([id,c])=>[id,decide(c)]));
 const {over,under}=overCeiling(decisions,CEILING);
 assert.deepEqual(over,[],'ordinary commands newly stopped: fix the guard, or (only for a reviewed reason) list them in CEILING');
 assert.deepEqual(under,[],'rows listed in CEILING no longer stop: lower the ceiling in this change');
});

test('a row that stops beyond the ceiling fails, a swap at the same count fails, and back within it passes',()=>{
 const base=new Map([['a','pass'],['b','ask'],['c','pass']]),ceiling={ask:['b'],deny:[]};
 assert.deepEqual(overCeiling(base,ceiling),{over:[],under:[]});
 assert.deepEqual(overCeiling(new Map([...base,['c','ask']]),ceiling).over,['c: ask, not listed as ask']);
 assert.deepEqual(overCeiling(new Map([...base,['b','deny']]),ceiling).over,['b: deny, not listed as deny']);
 const swapped=overCeiling(new Map([['a','ask'],['b','pass'],['c','pass']]),ceiling);
 assert.deepEqual(swapped,{over:['a: ask, not listed as ask'],under:['b: pass, listed as ask']});
});

test('production changes still ask and irreversible deletes and unbound merges are still denied (at least as recorded)',()=>{
 const weak=[];
 for(const [id,c,least] of PROTECTED){const d=decide(c);if(!(RANK[d]>=RANK[least]))weak.push(`${id}: ${d}, needs ${least}`);}
 assert.deepEqual(weak,[]);
});
