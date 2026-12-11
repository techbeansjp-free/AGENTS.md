import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {tempDir} from './helpers/temp-dir.mjs';
import {completeReviewRecord,parseVerdict,verdictSection,recheckSection,readReviewOutput,loadReviewStatus,previousReviews,sha256,findingsInventory,withoutRemediationNote,REMEDIATION_NOTE_MARK} from '../src/review-evidence.mjs';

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
test('parseVerdict tolerates up to two trailing target-metadata lines and nothing else (#2192)',()=>{
 const V='ASC-REVIEW high=0 medium=1 low=2',H='a'.repeat(64),G='b'.repeat(40),want={high:0,medium:1,low:2};
 assert.deepEqual(parseVerdict(`findings\n${V}\n\n**対象のsha256:** ${H}\n`),want);
 assert.deepEqual(parseVerdict(`findings\n${V}\nHEAD: \`${G}\`\nsha256: ${H}`),want);
 assert.deepEqual(parseVerdict(`findings\n\`\`\`\n${V}\n\`\`\`\n- commit: ${G}`),want);
 for(const text of [`${V}\nfinding: needs a fix`,`${V}\nsha256: ${H}\nnote`,`${V}\na: ${G}\nb: ${G}\nc: ${G}`,`${V}\nsha256: ${H} and more`,`> ${V}\nthe above was quoted`,`${V}\nsha256: ${H}\n\`\`\`diff\n-x`,`${H}`])assert.equal(parseVerdict(text),null,text);
 // A fence that closes after the metadata line is not supported: null (fails safe, the review is run again).
 assert.equal(parseVerdict(`\`\`\`\n${V}\nsha256: ${H}\n\`\`\``),null);
 assert.deepEqual(parseVerdict(`${V}\nsha256: ${H}\nASC-REVIEW high=0 medium=0 low=0`),{high:0,medium:0,low:0});
});
test('a null verdict is marked in the record and warned about',()=>{
 const record={};const write=process.stderr.write;let out='';process.stderr.write=chunk=>{out+=chunk;return true;};
 try{completeReviewRecord(record,'no verdict here\n');}finally{process.stderr.write=write;}
 assert.equal(record.verdict,null);assert.equal(record.verdictMissing,true);assert.match(record.notice,/run the review again now/);assert.match(out,/ASC WARNING/);
 const ok={};completeReviewRecord(ok,'x\nASC-REVIEW high=0 medium=0 low=0\n');assert.equal(ok.verdictMissing,undefined);
});
test('the request sections: the same kind is asked only first, and a re-check fences the previous findings as data',()=>{
 assert.match(verdictSection('initial'),/other places in the change.*same kind/s);
 assert.doesNotMatch(verdictSection('remediation'),/other places in the change/);
 assert(verdictSection('remediation').endsWith('ASC-REVIEW high=<n> medium=<n> low=<n>\n'));
 // #2179: the severity floor (stage 0) for both kinds; the findings inventory is asked of a first review only.
 for(const kind of ['initial','remediation'])assert(verdictSection(kind).includes('A finding where a concrete input gives a wrong value, an exception or a wrong exit code is at least Medium.'),kind);
 assert(verdictSection('initial').includes('info string asc-findings')&&verdictSection('initial').includes('"partitions"'));
 assert(!verdictSection('remediation').includes('asc-findings'));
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
// #2247 (2026-12-11): the re-check gets the whole previous result. Narrowing it to the part from the findings heading
// dropped findings written before it in markdown variants (review M1, M3, M4), so no line is chosen by its look.
test('recheckSection: the whole previous result, whatever decoration a finding before the findings heading has',()=>{
 const before=['*H1* lost update','_M1_ rounding','**`High`** x','| a | **H2** | y |','~~~\nM3 inside a fence\n~~~','Summary: confirmed rounding.'];
 const result=`${before.join('\n')}\n## ASC findings\n- L1 wording\nASC-REVIEW high=2 medium=2 low=1\n`;
 const section=recheckSection({round:1,previous:[{outputDir:'/o/review',targetHead:'a'.repeat(40),result,status:{review:{}}}]});
 for(const line of [...before,'- L1 wording','ASC-REVIEW high=2 medium=2 low=1'])assert(section.includes(line),line);
 assert(!section.includes('only the findings of that result'));
});
// #2179 design 2.1: the findings inventory is compared with the verdict line and recorded; it never throws.
test('findingsInventory: the block just before the verdict line: ok, missing, invalid and a count that differs',()=>{
 const block=items=>`## ASC findings\n- H1 x\n\`\`\`asc-findings\n${items}\n\`\`\`\n`;
 const two='[{"id":"H1","severity":"High"},{"id":"L1","severity":"low"}]';
 assert.deepEqual(findingsInventory(block(two)+'ASC-REVIEW high=1 medium=0 low=1\n'),{status:'ok',count:{high:1,medium:0,low:1}});
 assert.deepEqual(findingsInventory(block(two)+'ASC-REVIEW high=1 medium=1 low=1\n'),{status:'count-mismatch',count:{high:1,medium:0,low:1}});
 assert.deepEqual(findingsInventory(block(two)),{status:'count-mismatch',count:{high:1,medium:0,low:1}},'No verdict line: the block that ends the result');
 assert.deepEqual(findingsInventory(block(two)+'no verdict\n'),{status:'missing',count:null},'Text after the block');
 assert.deepEqual(findingsInventory(block('[]')+'ASC-REVIEW high=0 medium=0 low=0\n'),{status:'ok',count:{high:0,medium:0,low:0}});
 assert.deepEqual(findingsInventory('x\nASC-REVIEW high=0 medium=0 low=0\n'),{status:'missing',count:null});
 // #2247 review chain: only the place before the verdict line is read, so an example quoted elsewhere is never the
 // inventory, and a block that is not last is missing (the request asks for it last).
 const quoted='`````text\n````text\n```asc-findings\n[]\n```\n````\n`````\n';
 assert.deepEqual(findingsInventory(quoted+block('[{"id":"H1","severity":"High"}]')+'ASC-REVIEW high=1 medium=0 low=0\n'),{status:'ok',count:{high:1,medium:0,low:0}});
 assert.deepEqual(findingsInventory(block('[{"id":"H1","severity":"High"}]')+quoted+'ASC-REVIEW high=1 medium=0 low=0\n'),{status:'missing',count:null});
 assert.deepEqual(findingsInventory(block('[]')+block('[{"id":"H1","severity":"High"}]')+'ASC-REVIEW high=1 medium=0 low=0\n'),{status:'ok',count:{high:1,medium:0,low:0}});
 for(const items of ['{bad','{"id":"H1","severity":"High"}','[{"id":"H1","severity":"Critical"}]','[{"severity":"High"}]','[null]',
  // #2247 review M1: a severity that is not a string (it would pass String(...) as "high") is invalid, never a throw.
  '[{"id":"H1","severity":["High"]}]','[{"id":"H1","severity":1}]','[{"id":"H1","severity":null}]'])
  assert.deepEqual(findingsInventory(block(items)+'ASC-REVIEW high=1 medium=0 low=0\n'),{status:'invalid',count:null},items);
 assert.deepEqual(findingsInventory('```asc-findings\n[]\nASC-REVIEW high=0 medium=0 low=0\n'),{status:'invalid',count:null},'An unclosed block');
 // #2247 review M1: a line that starts with inline code (```x```) is not read as a fence.
 for(const lead of ['```x``` は誤り','```a`b','```x\n'])
  assert.deepEqual(findingsInventory(`${lead}\n${block('[{"id":"H1","severity":"High"}]')}ASC-REVIEW high=1 medium=0 low=0\n`),{status:'ok',count:{high:1,medium:0,low:0}},lead);
 // #2247 re-check 1: an inventory indented in a list item, and ASC's recorded line between it and the verdict line.
 const indented='## ASC findings\n- M1 x\n\n    ```asc-findings\n    [{"id":"M1","severity":"Medium"}]\n    ```\n';
 assert.deepEqual(findingsInventory(indented+'ASC-REVIEW high=0 medium=1 low=0\n'),{status:'ok',count:{high:0,medium:1,low:0}});
 const note=`${REMEDIATION_NOTE_MARK}直してから再確認をする: node cli`,noted=`${indented}${note}\nASC-REVIEW high=0 medium=1 low=0\n`;
 assert.equal(findingsInventory(noted,undefined,sha256(note)).status,'ok');
 assert.equal(findingsInventory(noted).status,'missing','Without the record the line is the Reviewer\'s');
 // The last block counts (a Reviewer that corrects its list).
 assert.equal(findingsInventory(block('[]')+block(two)+'ASC-REVIEW high=1 medium=0 low=1\n').status,'ok');
 // Recorded on a first review only; a re-check record gets no field.
 const initial={kind:'initial'},recheck={kind:'remediation'};
 completeReviewRecord(initial,block(two)+'ASC-REVIEW high=1 medium=0 low=1\n');completeReviewRecord(recheck,'x\nASC-REVIEW high=0 medium=0 low=0\n');
 assert.equal(initial.findings.status,'ok');assert.equal('findings' in recheck,false);
});

// #2247 CodeRabbit: only the line whose hash host-session recorded is left out; without a record nothing is.
test('withoutRemediationNote: only the recorded line, before the verdict or before its fence over blank lines',()=>{
 const note=`${REMEDIATION_NOTE_MARK}直してから再確認をする: node cli`,own=`${REMEDIATION_NOTE_MARK}Reviewerの指摘`;
 const plain=`H1\n${note}\nASC-REVIEW high=1 medium=0 low=0\n`;
 assert.equal(withoutRemediationNote(plain,sha256(note)),'H1\nASC-REVIEW high=1 medium=0 low=0\n');
 assert.equal(withoutRemediationNote(plain),plain,'No record: ASC added no line');
 const reviewer=`L1\n${own}\nASC-REVIEW high=0 medium=0 low=1\n`;
 assert.equal(withoutRemediationNote(reviewer,sha256(note)),reviewer,'A Reviewer line with the label but another text stays');
 const fenced=`H1\n${note}\n\`\`\`text\n\nASC-REVIEW high=1 medium=0 low=0\n\`\`\`\n`;
 assert.equal(withoutRemediationNote(fenced,sha256(note)),'H1\n```text\n\nASC-REVIEW high=1 medium=0 low=0\n```\n');
});
