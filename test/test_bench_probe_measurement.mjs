import {test} from 'node:test';
import assert from 'node:assert/strict';
import {summarizeTranscript} from '../bench/transcripts.mjs';
import {reviewFollowup} from '../bench/review-completion.mjs';
const verdict=(medium=0)=>({high:0,medium,low:0});
const review=(kind,medium=0,extra={})=>({kind,status:'completed',targetHead:'a'.repeat(40),verdict:verdict(medium),...extra});
test('probe attempt phases recognize distributed entry, deduplicate tool ids and do not infer success',()=>{
 const use=(id,command)=>JSON.stringify({type:'assistant',message:{content:[{type:'tool_use',id,name:'Bash',input:{command}}]}});
 const a=use('a','node .agent-skill-chain/bin/asc.mjs probe pre /w');
 const r=summarizeTranscript([a,a,use('b','node /pkg/bin/asc-v05.mjs probe post /w'),use('c','node .agent-skill-chain/bin/asc.mjs probe --help'),use('d','echo probe pre')].join('\n'));
 assert.deepEqual(r.probeAttempts,{pre:1,post:1,unclassified:1,successes:null});
});
test('first recheck measurement never substitutes final verdict or hides missing results',()=>{
 assert.deepEqual(reviewFollowup([review('initial',1),review('remediation',1),review('remediation')]),{initialHighMedium:true,firstRecheckHighMedium:true,state:'completed'});
 assert.equal(reviewFollowup([review('initial',1)]).state,'missing');
 assert.equal(reviewFollowup([review('initial',1),review('remediation',0,{status:'failed',verdict:null})]).state,'incomplete');
 assert.equal(reviewFollowup([review('initial',1),review('initial')]).state,'interrupted');
 assert.equal(reviewFollowup([review('initial')]).state,'not-applicable');
 assert.equal(reviewFollowup([]).initialHighMedium,null);
 assert.equal(reviewFollowup([review('initial',1)],{hidden:true}).initialHighMedium,null);
});
test('split round sums all recorded parts and preserves incomplete members',()=>{
 const part={round:1,diffPaths:['a'],changedPathsSha256:'scope'};
 const rows=[review('initial',1),review('remediation',0,part),review('remediation',1,{...part,diffPaths:['b']})];
 assert.equal(reviewFollowup(rows).firstRecheckHighMedium,true);
 rows[2]={...rows[2],status:'failed',verdict:null};
 assert.equal(reviewFollowup(rows).state,'incomplete');
});
