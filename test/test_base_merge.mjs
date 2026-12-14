import test from 'node:test';
import assert from 'node:assert/strict';
import {baseMergeVerdict} from '../src/base-merge.mjs';

// #2306: the one judgement of a base merge that host-session (launch) and merge-check (submission) share. The rows
// are the partitions of "what each side did to a path since the merge base" and "what the merge holds there".
const f=(filename,sha,status='modified',mode)=>({filename,sha,status,...(mode?{mode}:{})});
const rows=[
 // name, PR side, base side, applied (merge against its base parent), expected: null (clean) or the reason
 ['each side changed another path, and the merge brings the PR side as it is',[f('a','1')],[f('b','2')],[f('a','1')],null],
 ['both sides changed one path to the same content, which the merge keeps',[f('a','1')],[f('a','1')],[],null],
 ['both sides removed one path',[f('a','9','removed')],[f('a','8','removed')],[],null],
 ['both sides changed one path to different content',[f('a','1')],[f('a','2')],[f('a','1')],/^both sides changed a$/],
 ['one side changed a path that the other removed',[f('a','1')],[f('a','0','removed')],[f('a','1','added')],/^both sides changed a$/],
 ['both sides changed one path alike, and the merge holds something else',[f('a','1')],[f('a','1')],[f('a','3')],/the merge differs from the PR side's changes at a$/],
 ['the merge edited the PR change',[f('a','1')],[f('b','2')],[f('a','3')],/differs from the PR side's changes at a$/],
 ['the merge dropped the PR change',[f('a','1')],[f('b','2')],[],/differs from the PR side's changes at a$/],
 ['the merge dropped the base change',[f('a','1')],[f('b','2')],[f('a','1'),f('b','0')],/differs from the PR side's changes at b$/],
 ['the merge added a change of its own',[f('a','1')],[f('b','2')],[f('a','1'),f('c','5','added')],/differs from the PR side's changes at c$/],
 ['the merge kept a path the PR side removed',[f('a','1','removed')],[f('b','2')],[],/differs from the PR side's changes at a$/],
 ['a rename paired on one list only is the same change',[{filename:'n',previous_filename:'o',sha:'1',status:'renamed'}],[f('b','2')],[f('o','7','removed'),f('n','1','added')],null],
 ['a content hash that cannot be read is never equal',[f('a',undefined)],[f('a',undefined)],[],/^both sides changed a$/],
 ['with modes in the lists: the same content under two modes is two changes',[f('a','1','modified','100755')],[f('a','1','modified','100644')],[],/^both sides changed a$/],
 ['with modes in the lists: the merge changed the mode of a PR change',[f('a','1','modified','100644')],[],[f('a','1','modified','100755')],/differs from the PR side's changes at a$/],
];
for(const [name,prSide,baseSide,applied,expected] of rows)test(`base merge: ${name}`,()=>{
 const verdict=baseMergeVerdict({prSide,baseSide,applied});
 if(expected===null){assert.equal(verdict.clean,true,verdict.reason);assert.deepEqual(verdict.paths,[]);}
 else{assert.equal(verdict.clean,false);assert.match(verdict.reason,expected);assert(verdict.paths.length>0,'A merge that is not clean always names a path to check');}
});

test('base merge: lists without modes ask for the trees, and a path both sides changed alike needs one mode on all three',()=>{
 const asked=[],modes=table=>role=>{asked.push(role);return new Map(Object.entries(table[role]));};
 const lists={prSide:[f('a','1'),f('c','4')],baseSide:[f('a','1')],applied:[f('c','4')]};
 const one={a:'100644',c:'100644'};
 assert.equal(baseMergeVerdict({...lists,modes:modes({merge:one,pr:one,base:one})}).clean,true);
 assert.deepEqual(asked,['merge','pr','base']);
 assert.match(baseMergeVerdict({...lists,modes:modes({merge:one,pr:one,base:{a:'100755'}})}).reason,/the merge changed the file mode of a$/);
 assert.match(baseMergeVerdict({...lists,modes:modes({merge:{a:'100644',c:'100755'},pr:one,base:one})}).reason,/the merge changed the file mode of c$/);
 // Nothing both sides changed: the base tree is not read. Something else found first: no tree is read.
 asked.length=0;baseMergeVerdict({prSide:[f('c','4')],baseSide:[],applied:[f('c','4')],modes:modes({merge:one,pr:one})});assert.deepEqual(asked,['merge','pr']);
 asked.length=0;baseMergeVerdict({prSide:[f('c','4')],baseSide:[f('c','5')],applied:[],modes:modes({})});assert.deepEqual(asked,[]);
});
