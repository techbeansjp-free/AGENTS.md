/**
 * #2116: the rule ledger (docs/asc-rule-ledger.json) says which carrier holds each rule of skills/asc/SKILL.md: the
 * entry itself, a machine check (CLI/hook export), an injection (a hook that gives a reference section before the
 * operation) or a reference section. Shortening the entry is safe only while every claim holds, so this test fails when
 * a heading is missing from the ledger, a claimed carrier does not exist, an injected section is over the size cap, a
 * rule that must stay in the entry (the permission boundaries) left it, a rule left the entry with only a reference, the
 * rule ids or the must-stay ids differ from the pinned sets, or a paragraph or list item of SKILL.md holds no rule.
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import crypto from 'node:crypto';
import path from 'node:path';
import {SECTIONS,IMPLEMENTATION,GUIDANCE_MAX_BYTES,guidanceOf} from '../src/guidance-section.mjs';
import {MERGE_SECTIONS,SUBMIT_SECTIONS,REVIEW_LAUNCH_SECTIONS} from '../src/merge-guard.mjs';
import {RESEND_SECTIONS} from '../src/resume-context.mjs';

const root=new URL('..',import.meta.url);
const read=p=>fs.readFileSync(new URL(p,root),'utf8');
const ledger=JSON.parse(read('docs/asc-rule-ledger.json'));
const skill=read(ledger.skill);
const rules=ledger.sections.flatMap(s=>s.rules.map(r=>({...r,heading:s.heading})));
// Snapshots (#2116 review M3): the rule ids and the ids that must stay in the entry are pinned here, not only in the
// ledger, so removing a rule from SKILL.md and the ledger together, or flipping mustStayInEntry to false, fails until
// this test is changed on purpose (adding a rule changes it too: the ledger is reviewed with the test).
const RULE_IDS=['host-own-features','relative-links','packaged-launcher','workspace-before-change','worktree-naming','start-before-implementation',
 'principles-canonical','principle-quality-speed','principle-min-questions','no-requestion-granted','change-includes-submission','draft-undraft-merge',
 'no-inferred-permission','approval-only-for','owner-decisions','no-merge-on-unanswered-provisional','ask-batched','batch-answer-scope',
 'principle-parallel','coordination-read','coordinator-split','implementation-sections','secrets-by-name','writing-rules','asc-update',
 'review-new-context','session-naming','review-tool-restriction','review-request-contents','review-request-procedure','review-request-requirement',
 'review-request-target','review-request-independent','review-no-dedicated-worktree','remediation','light-path','submission-record','closing-keyword',
 'skill-routing','principles-read-trigger','boundary-sections','spec-writing','ui-dependencies','rounded-parts','start-context','foundation-predecision','rules-to-reviewer',
 'start-refresh','merge-grant-explicit','merge-not-inferred','merge-grant-stages','merge-grant-scope','merge-grant-excludes-release',
 'merge-autodeploy','grant-persistence','grant-revocation','merge-precheck-headbind','post-merge','model-selection','fable-astra-explicit',
 'snapshot-explicit','controller-explicit'];
// The permission boundaries and principles without an operation that could trigger an injection (the decided plan).
// #2179: their gist (entry) stays in the entry, and the whole original block moved to a reference (full); both are pinned.
const MUST_STAY=['principle-quality-speed','principle-min-questions','change-includes-submission','draft-undraft-merge','no-inferred-permission',
 'approval-only-for','owner-decisions','no-merge-on-unanswered-provisional','ask-batched','batch-answer-scope','principle-parallel',
 'merge-grant-explicit','merge-not-inferred','merge-grant-stages','merge-grant-scope','merge-grant-excludes-release','merge-autodeploy',
 'fable-astra-explicit','snapshot-explicit','controller-explicit'];
// The whole SKILL.md block (paragraph or list item) that holds each must-stay rule, pinned by sha256 (first 16 hex)
// (#2116 re-review N1): the entry text is only the lead of the rule, so shortening the rest of the block must fail
// here until the change is reviewed and this pin is updated on purpose. Re-pinned by #2179 (the entry keeps the gist).
const MUST_STAY_BLOCKS={
 'principle-quality-speed':'243e45720739c51b',
 'principle-min-questions':'12a4ec8071b5d524',
 'change-includes-submission':'476ed8ac288f76ac',
 'draft-undraft-merge':'476ed8ac288f76ac',
 'no-inferred-permission':'67dce397d58ced99',
 'approval-only-for':'3cff9a3943947f1d',
 'owner-decisions':'b7ad69712c8bdbd5',
 'no-merge-on-unanswered-provisional':'b7ad69712c8bdbd5',
 'ask-batched':'ddb5f7200c8f34ad',
 'batch-answer-scope':'ddb5f7200c8f34ad',
 'principle-parallel':'e0e853c83cc81749',
 'fable-astra-explicit':'84d7afcce4972dd7',
 'snapshot-explicit':'84d7afcce4972dd7',
 'controller-explicit':'84d7afcce4972dd7',
 'merge-grant-explicit':'6d69c23a8a115a80',
 'merge-not-inferred':'6d69c23a8a115a80',
 'merge-grant-stages':'6d69c23a8a115a80',
 'merge-grant-scope':'08e50e015b971bf3',
 'merge-grant-excludes-release':'6d69c23a8a115a80',
 'merge-autodeploy':'08e50e015b971bf3',
};
// #2179: the whole original block of each must-stay rule, moved from SKILL.md to the reference named by its full
// field, pinned by sha256 (first 16 hex) of the block with link targets removed (`](…)` -> `]()`, since a moved
// link is rebased to the new file). Each pin equals that of the same block of SKILL.md before the move (49be7200a), so
// the move kept every word; a change of the moved rule fails here until it is reviewed and the pin is updated.
const FULL_BLOCKS={
 'principle-quality-speed':'174eabf023bc2914',
 'principle-min-questions':'09fd108bec21da49',
 'change-includes-submission':'977e4b260246cd8d',
 'draft-undraft-merge':'977e4b260246cd8d',
 'no-inferred-permission':'f182bbf0151aba13',
 'approval-only-for':'9660b5b0cbe77a7a',
 'owner-decisions':'414fce9af81a2a03',
 'no-merge-on-unanswered-provisional':'414fce9af81a2a03',
 'ask-batched':'9105ff622a5c9ba0',
 'batch-answer-scope':'9105ff622a5c9ba0',
 'principle-parallel':'861b046a246a6cf3',
 'fable-astra-explicit':'142c69a47c10b4c3',
 'snapshot-explicit':'5b4c130456d93c24',
 'controller-explicit':'3eab3ac728ed09cb',
 'merge-grant-explicit':'87ac1ee9a6864bd9',
 'merge-not-inferred':'87ac1ee9a6864bd9',
 'merge-grant-stages':'ae1025ef338110b8',
 'merge-grant-scope':'99d0c3c55822582d',
 'merge-grant-excludes-release':'10cb40705f3684c5',
 'merge-autodeploy':'10cb40705f3684c5',
};

// The hooks that inject reference sections and the sections each one gives (file#heading, and the lead of the block
// when only one block of the section is given).
const key=(section,lead)=>lead?`${section}|${lead}`:section;
const keys=sections=>new Set(sections.map(s=>key(`${s.file??IMPLEMENTATION}#${s.heading}`,s.lead)));
const INJECTED={
 'edit-context':keys(SECTIONS),
 'merge-guard':keys(MERGE_SECTIONS),
 'pr-submit':keys(SUBMIT_SECTIONS),
 'host-session-launch':keys(REVIEW_LAUNCH_SECTIONS),
 'resume-context':keys(RESEND_SECTIONS),
};
// The headings of SKILL.md (outside code fences) with the text up to the next heading.
function skillSections(markdown){
 const out=[];let fence=false,cur=null;
 for(const line of markdown.split('\n')){
  if(/^\s*(?:```|~~~)/.test(line))fence=!fence;
  const h=!fence&&/^(#{1,6}) (.+)$/.exec(line);
  if(h){cur={heading:h[2].trim(),level:h[1].length,text:''};out.push(cur);continue;}
  if(cur)cur.text+=line+'\n';
 }
 return out;
}
const headingIn=(markdown,heading)=>markdown.split('\n').some(l=>/^#{1,6} /.test(l)&&l.replace(/^#{1,6} /,'').trim()===heading);

test('every SKILL.md heading is in the ledger, and every ledger heading is in SKILL.md',()=>{
 const actual=skillSections(skill).map(s=>`${s.level} ${s.heading}`);
 assert.deepEqual(ledger.sections.map(s=>`${s.level} ${s.heading}`),actual);
});

test('rule ids are unique and every rule has a carrier',()=>{
 const ids=rules.map(r=>r.id);
 assert.equal(new Set(ids).size,ids.length);
 for(const r of rules){
  assert.match(r.id,/^[a-z0-9-]+$/,r.id);
  assert(r.entry||r.machine?.length||r.injection?.length||r.reference?.length,`${r.id} has no carrier`);
 }
});

test('the rule ids and the ids that must stay in the entry are the pinned sets',()=>{
 const sorted=a=>[...a].sort();
 assert.deepEqual(sorted(rules.map(r=>r.id)),sorted(RULE_IDS));
 assert.deepEqual(sorted(rules.filter(r=>r.mustStayInEntry).map(r=>r.id)),sorted(MUST_STAY));
});

// The paragraphs and list items of SKILL.md (outside the front matter, code fences and headings; a table is one block).
function skillBlocks(markdown){
 const lines=markdown.split('\n'),out=[];let fence=false,cur=null,i=0;
 if(lines[0]==='---')i=lines.indexOf('---',1)+1;
 for(;i<lines.length;i++){
  const line=lines[i];
  if(/^\s*(?:```|~~~)/.test(line)){fence=!fence;cur=null;continue;}
  if(fence)continue;
  if(!line.trim()||/^#{1,6} /.test(line)){cur=null;continue;}
  if(/^\s*(?:[-*+]|\d+\.) /.test(line)||!cur){cur={line:i+1,text:line};out.push(cur);continue;}
  cur.text+='\n'+line;
 }
 return out;
}

test('every paragraph and list item of SKILL.md holds the entry text of a rule',()=>{
 const entries=rules.map(r=>r.entry).filter(Boolean);
 const blocks=skillBlocks(skill);
 // The entry was shortened by moving whole paragraphs to references (#2116 stage 3, #2179: the core keeps the gist and
 // the triggers, about 20 blocks; the moved blocks are counted by the full-block test below): 18 is above a misread.
 assert(blocks.length>=18,`only ${blocks.length} blocks read`);
 for(const b of blocks)assert(entries.some(e=>b.text.includes(e)),`${ledger.skill}:${b.line} has no rule in the ledger: ${b.text.slice(0,80)}`);
});

test('the entry text of a rule is in its SKILL.md section',()=>{
 const byHeading=new Map(skillSections(skill).map(s=>[s.heading,s.text]));
 for(const r of rules.filter(r=>r.entry))assert(byHeading.get(r.heading)?.includes(r.entry),`${r.id}: not in 「${r.heading}」: ${r.entry}`);
});

test('the permission boundaries stay in the entry',()=>{
 for(const id of MUST_STAY){
  const r=rules.find(x=>x.id===id);
  assert(r,`${id} is missing from the ledger`);
  assert.equal(r.mustStayInEntry,true,id);
 }
 for(const r of rules.filter(r=>r.mustStayInEntry))assert(r.entry&&skill.includes(r.entry),`${r.id} must stay in SKILL.md`);
});

test('the whole block of each must-stay rule is unchanged (pinned)',()=>{
 const blocks=skillBlocks(skill);
 assert.deepEqual(Object.keys(MUST_STAY_BLOCKS).sort(),[...MUST_STAY].sort());
 for(const id of MUST_STAY){
  const r=rules.find(x=>x.id===id),held=blocks.filter(b=>b.text.includes(r.entry));
  assert.equal(held.length,1,`${id}: its entry text is in ${held.length} blocks`);
  const sha=crypto.createHash('sha256').update(held[0].text).digest('hex').slice(0,16);
  assert.equal(sha,MUST_STAY_BLOCKS[id],`${id}: the block at ${ledger.skill}:${held[0].line} changed; review that the rule still holds, then update the pin`);
 }
});

// The blocks of one section of a markdown file (file#heading), with the text up to the next heading of any level.
function sectionBlocks(ref){
 const [file,heading]=ref.split('#'),md=read(file),lines=md.split('\n');
 const at=lines.findIndex(l=>/^#{1,6} /.test(l)&&l.replace(/^#{1,6} /,'').trim()===heading);
 if(at<0)return null;
 let stop=lines.findIndex((l,i)=>i>at&&/^#{1,6} /.test(l));if(stop<0)stop=lines.length;
 return skillBlocks(lines.slice(at+1,stop).join('\n'));
}
const unlinked=text=>text.replace(/\]\([^)]*\)/g,'](');
test('the whole moved block of a rule is in the reference its full field names; must-stay blocks are pinned (#2179)',()=>{
 const withFull=rules.filter(r=>r.full);
 assert(withFull.length>=30,`only ${withFull.length} rules name their moved block`);
 for(const r of withFull){
  const blocks=sectionBlocks(r.full.section);
  assert(blocks,`${r.id}: no section ${r.full.section}`);
  const held=blocks.filter(b=>b.text.includes(r.full.holds));
  assert.equal(held.length,1,`${r.id}: 「${r.full.holds}」 is in ${held.length} blocks of ${r.full.section}`);
  assert(r.reference?.includes(r.full.section),`${r.id}: full is not among its references`);
 }
 assert.deepEqual(Object.keys(FULL_BLOCKS).sort(),[...MUST_STAY].sort());
 for(const id of MUST_STAY){
  const r=rules.find(x=>x.id===id);
  assert(r.full,`${id}: a must-stay rule names where its whole block is`);
  const [held]=sectionBlocks(r.full.section).filter(b=>b.text.includes(r.full.holds));
  const sha=crypto.createHash('sha256').update(unlinked(held.text)).digest('hex').slice(0,16);
  assert.equal(sha,FULL_BLOCKS[id],`${id}: the moved block in ${r.full.section} changed; review that the rule still holds, then update the pin`);
 }
});

test('a rule outside the entry has a machine check or an injection, not only a reference',()=>{
 for(const r of rules.filter(r=>!r.entry))assert(r.machine?.length||r.injection?.length,`${r.id} left the entry with no machine check or injection`);
});

test('every machine carrier exists and exports the named binding',async()=>{
 for(const r of rules){
  for(const m of r.machine??[]){
   assert(fs.existsSync(new URL(m.file,root)),`${r.id}: ${m.file}`);
   const mod=await import(new URL(m.file,root).href);
   assert(m.export in mod,`${r.id}: ${m.file} does not export ${m.export}`);
  }
 }
});

test('every injection is given by its hook, whole and under the size cap',()=>{
 for(const r of rules){
  for(const i of r.injection??[]){
   assert(INJECTED[i.hook],`${r.id}: unknown hook ${i.hook}`);
   assert(INJECTED[i.hook].has(key(i.section,i.lead)),`${r.id}: ${i.hook} does not inject ${key(i.section,i.lead)}`);
  }
 }
 // Every section a hook injects, claimed or not: guidanceOf gives null over the cap, so an oversized one would be lost.
 for(const s of [...SECTIONS,...MERGE_SECTIONS,...SUBMIT_SECTIONS,...REVIEW_LAUNCH_SECTIONS,...RESEND_SECTIONS]){
  const g=guidanceOf(s);
  assert(g,`${key(`${s.file??IMPLEMENTATION}#${s.heading}`,s.lead)} is missing, not one block or over ${GUIDANCE_MAX_BYTES} B`);
  assert(Buffer.byteLength(g.text)<=GUIDANCE_MAX_BYTES);
 }
});

// A lead names one block of SKILL.md or of a reference the entry's paragraph moved to (#2116 stage 3). The block holds
// the rule's entry text; a rule that left the entry is held by the words of holds instead.
test('an injected block holds the entry text of the rule it carries, or its words',()=>{
 for(const r of rules){
  for(const i of (r.injection??[]).filter(i=>i.lead)){
   const [file,heading]=i.section.split('#');
   assert(file===ledger.skill||file.startsWith('skills/asc/references/'),`${r.id}: a lead names a block of ${file}`);
   const g=guidanceOf({file,heading,lead:i.lead});
   assert(g,`${r.id}: no block 「${i.lead}」 in ${i.section}`);
   if(r.entry)assert(g.text.includes(r.entry),`${r.id}: the block 「${i.lead}」 does not hold ${r.entry}`);
   else assert(i.holds?.length&&i.holds.every(w=>g.text.includes(w)),`${r.id}: the block 「${i.lead}」 does not hold the words of holds`);
  }
 }
});

// The sentence of SKILL.md that holds the entry text (a 。 inside （…） does not end it), or null.
function entrySentence(entry){
 const line=skill.split('\n').find(l=>l.includes(entry));
 if(!line)return null;
 const sentences=[];let from=0,depth=0;
 for(let i=0;i<line.length;i++){
  if(line[i]==='（')depth++;else if(line[i]==='）')depth=Math.max(0,depth-1);
  else if(line[i]==='。'&&!depth){sentences.push([from,i+1]);from=i+1;}
 }
 sentences.push([from,line.length]);
 const at=line.indexOf(entry),[a]=sentences.find(([,e])=>e>at);
 const [,b]=sentences.find(([,e])=>e>=at+entry.length);
 return line.slice(a,b);
}
// The files (from the repository root) that a SKILL.md sentence links to.
const linkedFiles=sentence=>[...sentence.matchAll(/\]\(([^)\s#]*)(?:#[^)\s]*)?\)/g)].map(m=>m[1]&&path.posix.normalize(path.posix.join(path.posix.dirname(ledger.skill),m[1])));
// How a whole-section injection (no lead) carries its rule: the section holds the entry text; or the entry's sentence
// tells to read that file (a link to it), so giving the section is the rule; or the section holds every word of holds
// (the rule's own words, where the entry is a pointer elsewhere). Else it carries nothing, and the claim is false.
function carries(r,i){
 const [file,heading]=i.section.split('#');
 const text=guidanceOf({file,heading})?.text;
 if(!text)return false;
 if(text.includes(r.entry))return true;
 if(i.holds?.length)return i.holds.every(w=>text.includes(w));
 const sentence=entrySentence(r.entry);
 return Boolean(sentence)&&linkedFiles(sentence).includes(file);
}
test('a whole-section injection holds the rule it carries: its entry text, a link to it from the entry, or its words',()=>{
 for(const r of rules){
  for(const i of (r.injection??[]).filter(i=>!i.lead))assert(carries(r,i),`${r.id}: ${i.section} does not hold the rule (no entry text, no link from the entry's sentence, no holds)`);
 }
 // A claim without any of them fails (the claims the review found false: the route section holds neither rule).
 for(const id of ['review-new-context','review-tool-restriction']){
  const r=rules.find(x=>x.id===id);
  assert.equal(carries(r,{section:'skills/asc/references/review.md#独立レビューの経路を選ぶ'}),false,id);
 }
});

test('every reference exists with its heading',()=>{
 for(const r of rules){
  for(const ref of r.reference??[]){
   const [file,heading]=ref.split('#');
   assert(fs.existsSync(new URL(file,root)),`${r.id}: ${file}`);
   if(heading!==undefined){
    assert(headingIn(read(file),heading),`${r.id}: ${ref}`);
   }
  }
 }
});
