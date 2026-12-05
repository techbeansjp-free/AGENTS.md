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
import {pathToFileURL} from 'node:url';
import {SECTIONS,IMPLEMENTATION,GUIDANCE_MAX_BYTES,guidanceOf} from '../src/guidance-section.mjs';
import {MERGE_SECTIONS} from '../src/merge-guard.mjs';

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
 'review-request-target','review-request-independent','review-no-dedicated-worktree','remediation','submission-record','closing-keyword',
 'skill-routing','boundary-sections','spec-writing','ui-dependencies','rounded-parts','start-context','foundation-predecision','rules-to-reviewer',
 'start-refresh','merge-grant-explicit','merge-not-inferred','merge-grant-stages','merge-grant-scope','merge-grant-excludes-release',
 'merge-autodeploy','grant-persistence','grant-revocation','merge-precheck-headbind','post-merge','model-selection','fable-astra-explicit',
 'snapshot-explicit','controller-explicit'];
// The permission boundaries and principles without an operation that could trigger an injection (the decided plan).
const MUST_STAY=['principle-quality-speed','principle-min-questions','change-includes-submission','draft-undraft-merge','no-inferred-permission',
 'approval-only-for','owner-decisions','no-merge-on-unanswered-provisional','ask-batched','batch-answer-scope','principle-parallel',
 'merge-grant-explicit','merge-not-inferred','merge-grant-stages','merge-grant-scope','merge-grant-excludes-release','merge-autodeploy',
 'fable-astra-explicit','snapshot-explicit','controller-explicit'];
// The hooks that inject reference sections and the sections each one gives (file#heading).
const INJECTED={
 'edit-context':new Set(SECTIONS.map(s=>`${s.file??IMPLEMENTATION}#${s.heading}`)),
 'merge-guard':new Set(MERGE_SECTIONS.map(s=>`${s.file}#${s.heading}`)),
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
 assert(blocks.length>=40,`only ${blocks.length} blocks read`);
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

test('a rule outside the entry has a machine check or an injection, not only a reference',()=>{
 for(const r of rules.filter(r=>!r.entry))assert(r.machine?.length||r.injection?.length,`${r.id} left the entry with no machine check or injection`);
});

test('every machine carrier exists and exports the named binding',async()=>{
 for(const r of rules){
  for(const m of r.machine??[]){
   assert(fs.existsSync(new URL(m.file,root)),`${r.id}: ${m.file}`);
   const mod=await import(pathToFileURL(new URL(m.file,root).pathname).href);
   assert(m.export in mod,`${r.id}: ${m.file} does not export ${m.export}`);
  }
 }
});

test('every injection is given by its hook, whole and under the size cap',()=>{
 for(const r of rules){
  for(const i of r.injection??[]){
   assert(INJECTED[i.hook],`${r.id}: unknown hook ${i.hook}`);
   assert(INJECTED[i.hook].has(i.section),`${r.id}: ${i.hook} does not inject ${i.section}`);
  }
 }
 // Every section a hook injects, claimed or not: guidanceOf gives null over the cap, so an oversized one would be lost.
 for(const s of [...SECTIONS,...MERGE_SECTIONS]){
  const g=guidanceOf(s);
  assert(g,`${s.file??IMPLEMENTATION}#${s.heading} is missing or over ${GUIDANCE_MAX_BYTES} B`);
  assert(Buffer.byteLength(g.text)<=GUIDANCE_MAX_BYTES);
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
