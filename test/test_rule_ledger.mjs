/**
 * #2116: the rule ledger (docs/asc-rule-ledger.json) says which carrier holds each rule of skills/asc/SKILL.md: the
 * entry itself, a machine check (CLI/hook export), an injection (a hook that gives a reference section before the
 * operation) or a reference section. Shortening the entry is safe only while every claim holds, so this test fails when
 * a heading is missing from the ledger, a claimed carrier does not exist, an injected section is over the size cap, a
 * rule that must stay in the entry (the permission boundaries) left it, or a rule left the entry with only a reference.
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
// The permission boundaries without an operation that could trigger an injection (the decided plan): they stay in the
// entry. Listed here, not only in the ledger, so dropping one from the ledger fails too.
const MUST_STAY=['merge-grant-explicit','merge-not-inferred','merge-grant-stages','merge-grant-excludes-release','merge-autodeploy','batch-answer-scope','no-merge-on-unanswered-provisional','no-inferred-permission','draft-undraft-merge'];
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
