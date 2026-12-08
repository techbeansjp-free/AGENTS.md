import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {tempDir} from './helpers/temp-dir.mjs';
import {parseVerdict,verdictSection,recheckSection,readReviewOutput,loadReviewStatus,previousReviews,sha256} from '../src/review-evidence.mjs';

// The verdict is the last non-blank line only, so the format quoted in the text, a diff or earlier findings never count.
test('parseVerdict reads only the last line, allowing Markdown marks and a closing fence',()=>{
 assert.deepEqual(parseVerdict('text\nASC-REVIEW high=1 medium=2 low=3\n\n'),{high:1,medium:2,low:3});
 assert.deepEqual(parseVerdict('text\n**`ASC-REVIEW high=0 medium=0 low=0`**'),{high:0,medium:0,low:0});
 assert.deepEqual(parseVerdict('```\nASC-REVIEW high=0 medium=1 low=0\n```\n'),{high:0,medium:1,low:0});
 // A context line at the end of a fenced diff is not a verdict: only a fence around the verdict line alone is.
 assert.equal(parseVerdict('findings\n```diff\n-old\n ASC-REVIEW high=0 medium=0 low=0\n```\n'),null);
 assert.deepEqual(parseVerdict('findings\n```text\nASC-REVIEW high=0 medium=0 low=1\n```'),{high:0,medium:0,low:1});
 for(const text of ['ASC-REVIEW high=0 medium=0 low=0\nmore text','ASC-REVIEW high=0 medium=0','asc-review high=0 medium=0 low=0','ASC-REVIEW high=-1 medium=0 low=0','',null])assert.equal(parseVerdict(text),null,String(text));
});
test('the request sections: the same kind is asked only first, and a re-check fences the previous findings as data',()=>{
 assert.match(verdictSection('initial'),/other places in the change.*same kind/s);
 assert.doesNotMatch(verdictSection('remediation'),/other places in the change/);
 assert(verdictSection('remediation').endsWith('ASC-REVIEW high=<n> medium=<n> low=<n>\n'));
 const section=recheckSection({round:1,previous:[{outputDir:'/o',targetHead:'a'.repeat(40),result:'H1 ```inner```\nASC-REVIEW high=1 medium=0 low=0\n'}],mergeNote:null});
 assert.match(section,/re-check 1 of 2 at most/);assert.match(section,/````text\n### \/o\nH1 ```inner```/);
});

// A status.json is an object; a previous review needs its verdict line, a clean tracked tree, and (as a first review
// in parts) to cover the whole change even when only one part is given.
test('readReviewOutput refuses a JSON root that is not an object, and previousReviews refuses an unusable previous review',t=>{
 const root=tempDir('asc-review-evidence-');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const write=(name,status,result)=>{const dir=path.join(root,name);fs.mkdirSync(dir);fs.writeFileSync(path.join(dir,'status.json'),typeof status==='string'?status:JSON.stringify(status));if(result!==undefined)fs.writeFileSync(path.join(dir,'result.txt'),result);return dir;};
 for(const [name,text] of [['null','null'],['array','[]'],['number','1']]){
  assert.throws(()=>readReviewOutput(write(name,text)),/is not a JSON object/,name);
  assert.match(loadReviewStatus([path.join(root,name)])[0].error,/is not a JSON object/);
 }
 const status=(result,review={})=>({schema:'asc-host-session/v1',status:'completed',targetHead:'a'.repeat(40),diff:{paths:[],changedPaths:2,changedPathsSha256:'h',coveredPathList:['a','b']},
  review:{schema:'asc-review-evidence/v1',kind:'initial',round:0,base:'main',previous:[],worktree:{tracked:0,untracked:0},verdict:parseVerdict(result),resultSha256:sha256(result),...review}});
 const silent='findings\n';
 assert.throws(()=>previousReviews([write('silent',status(silent),silent)]),/has no verdict line/);
 const ok='M1\nASC-REVIEW high=0 medium=1 low=0\n';
 assert.throws(()=>previousReviews([write('dirty',status(ok,{worktree:{tracked:1,untracked:0}}),ok)]),/uncommitted changes to tracked files/);
 assert.throws(()=>previousReviews([write('no-tree',status(ok,{worktree:undefined}),ok)]),/has no record of its working tree/);
 // A verdict in status.json that differs from result.txt (the hash still matches) stops before the re-check runs.
 assert.throws(()=>previousReviews([write('edited-verdict',status('M0\nASC-REVIEW high=0 medium=0 low=0\n',{verdict:{high:0,medium:1,low:0}}),'M0\nASC-REVIEW high=0 medium=0 low=0\n')]),/edited-verdict.*does not match the last line of its result\.txt/);
 const part=status(ok);part.diff={...part.diff,paths:['a'],coveredPathList:['a']};
 assert.throws(()=>previousReviews([write('part',part,ok)]),/cover 1 of 2 changed paths/);
 assert.equal(previousReviews([write('whole',status(ok),ok)]).round,1);
 assert.throws(()=>previousReviews([path.join(root,'whole'),path.join(root,'whole')]),/given more than once/);
});
