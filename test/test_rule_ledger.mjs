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
import {ACTION_RULES} from '../src/action-rules.mjs';
import {RULES,MODEL_SELECTION} from '../src/rule-delivery.mjs';
import {sectionText,blockText} from '../src/guidance-section.mjs';
import {reviewLaunch} from '../src/risk-check.mjs';
import {reviewRulesSection,diagnoseFailure,failureLines,preparedNextStep,hostSessionOutput} from '../src/host-session.mjs';
import {fileURLToPath} from 'node:url';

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
 'review-request-target','review-request-uncertain','review-request-independent','review-no-dedicated-worktree','review-route2-limits','review-route2-record','remediation','light-path','other-host-risk-check','submission-record','closing-keyword',
 'skill-routing','boundary-sections','spec-writing','ui-dependencies','rounded-parts','start-context','foundation-predecision','rules-to-reviewer',
 'start-refresh','merge-grant-explicit','merge-not-inferred','merge-grant-stages','merge-grant-scope','merge-grant-excludes-release',
 'merge-autodeploy','grant-persistence','grant-revocation','merge-precheck-headbind','merge-check-steps','post-merge','merge-rules-where','model-selection','fable-astra-explicit',
 'snapshot-explicit','controller-explicit'];
// The permission boundaries and principles without an operation that could trigger an injection (the decided plan).
const MUST_STAY=['principle-quality-speed','principle-min-questions','change-includes-submission','draft-undraft-merge','no-inferred-permission',
 'approval-only-for','owner-decisions','no-merge-on-unanswered-provisional','ask-batched','batch-answer-scope','principle-parallel',
 // #2179 (astra・Fable on #2313): the merge and model boundaries stay in the entry as short sentences (a user may choose
 // the snapshot or the Controller route without any launch the hook sees); the whole rules come with the first launch's
 // result (modelGuidance, test/test_rule_gate.mjs; #2681: no refusal before it), and merge-check gives the merge rule (#2716).
 'merge-grant-explicit','merge-not-inferred','merge-grant-excludes-release',
 'fable-astra-explicit','snapshot-explicit','controller-explicit',
];
// The whole SKILL.md block (paragraph or list item) that holds each must-stay rule, pinned by sha256 (first 16 hex)
// (#2116 re-review N1): the entry text is only the lead of the rule, so shortening the rest of the block must fail
// here until the change is reviewed and this pin is updated on purpose.
const MUST_STAY_BLOCKS={
 'principle-quality-speed':'5315b9961df9f5b6',
 // #2179 (owner decision 2026-12-15): the links to the merge and model-selection sections, which are no longer printed by
 // worktree-create, name the references instead (the link targets only; the words are unchanged).
 // A Reviewer's question about the target's spec proceeds on a provisional decision (review.md「質問の処置」).
 'principle-min-questions':'1e81a5783d313700',
 'change-includes-submission':'17777e499ae0a4c3',
 'draft-undraft-merge':'17777e499ae0a4c3',
 'no-inferred-permission':'cb6b2cadec50718e',
 'approval-only-for':'de22b7dfa1aa7fd8',
 // The owner-decision rule points at that default for the Reviewer's spec questions; the rest is unchanged.
 'owner-decisions':'24f3e9ba74ea4311',
 'no-merge-on-unanswered-provisional':'24f3e9ba74ea4311',
 'ask-batched':'0ef93eacf99c5b05',
 'batch-answer-scope':'0ef93eacf99c5b05',
 'principle-parallel':'a0ba6a41a323048e',
 // #2179 (astra・Fable on #2313): the short merge and model-selection paragraphs that hold these boundaries.
 // #2681: the model paragraph's hook parenthesis now says the rule comes with the first launch's result (no refusal); the
 // three boundary sentences are unchanged.
 'merge-grant-explicit':'09132a14734ff93f','merge-not-inferred':'09132a14734ff93f','merge-grant-excludes-release':'09132a14734ff93f',
 'fable-astra-explicit':'4f8547527fd716d8','snapshot-explicit':'4f8547527fd716d8','controller-explicit':'4f8547527fd716d8',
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
 // #2179: the rules that left the entry, every block (src/rule-delivery.mjs).
 'prompt-context':keys([...RULES['merge-grant'].blocks(),...RULES['model-selection'].blocks()]),
 'gh-pr':keys(RULES['merge-grant'].blocks()),
 'subagent-launch':keys(RULES['model-selection'].blocks()),
 // #2681: the refusal before the first such call (ruleGate) is gone; subagent-launch above gives the whole rule with the result.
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
  assert(r.entry||r.machine?.length||r.injection?.length||r.delivery?.length||r.reference?.length,`${r.id} has no carrier`);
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
 // The entry was shortened by moving whole paragraphs to references (#2116 stage 3): 25 is still well above a misread.
 // #2179: two sections became one-paragraph pointers: 20 is still well above a misread.
 assert(blocks.length>=20,`only ${blocks.length} blocks read`);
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

test('a rule outside the entry has a machine check or an injection, not only a reference',()=>{
 for(const r of rules.filter(r=>!r.entry))assert(r.machine?.length||r.injection?.length||r.delivery?.length,`${r.id} left the entry with no machine check, injection or delivery`);
});

// #2179: a delivery names a block that a CLI prints at the action (src/action-rules.mjs): the block must be one of that
// command's blocks, must be read from the packaged reference (never a silent nothing), and must hold the rule.
function deliveredText(d){
 // #2179: a rule held by a field of the command's JSON (risk-check's `review`, src/risk-check.mjs reviewLaunch) or by the
 // request host-session writes (reviewRulesSection; the first review's, which holds every item): the text the command itself produces.
 if(d.field==='review'){assert.equal(d.cli,'risk-check');return reviewLaunch('/w','main');}
 if(d.field==='request'){assert.equal(d.cli,'host-session');return reviewRulesSection(fileURLToPath(root));}
 // Independent review of #2179 (M1): route 2's limits with a failure that moves the parent to route 2 and with the
 // prepared step, its PR record with a completed --complete (the outputs host-session prints at those moments).
 if(d.field?.startsWith('route2-'))assert.equal(d.cli,'host-session');
 if(d.field==='route2-failure'){const failure=diagnoseFailure({error:'Not logged in · Please run /login',outputDir:'/nonexistent',environment:{}});assert.equal(failure.cause,'authentication');return failureLines({host:'claude',failure});}
 if(d.field==='route2-prepared')return preparedNextStep({request:'/r/request.md',outputDir:'/r'},'/p/bin/asc-v05.mjs');
 if(d.field==='route2-complete')return hostSessionOutput({host:'claude-subagent',status:'completed',agentId:'a1',outputDir:'/r'});
 const rule=ACTION_RULES[d.kind];assert(rule,`unknown delivery kind ${d.kind}`);
 const block=rule.blocks.find(b=>b.lead===d.lead);assert(block,`${d.kind}: no block 「${d.lead}」`);
 const g=guidanceOf(block);assert(g,`${block.file}#${block.heading}「${d.lead}」 is not one block within ${GUIDANCE_MAX_BYTES} B`);
 return g.text;
}
// #2179: the rules the CLIs deliver are pinned like MUST_STAY, so dropping a delivery fails until this list is changed on purpose.
const DELIVERED=['review-new-context','session-naming','review-tool-restriction','review-request-contents','review-no-dedicated-worktree','remediation',
 // #2179: the items of a request left the launch hook (its context came with the review's result, after the request was
 // written): what the parent writes is in risk-check's `review`, what the Reviewer checks is in the request host-session writes.
 'review-request-procedure','review-request-requirement','review-request-target','review-request-independent',
 // #2179 first-review convergence: an uncertain point is treated (a test, or a decision with its basis) before the request.
 'review-request-uncertain',
 // Independent review of #2179 (M1): the route section left the launch hook; route 2's limits and record come with the
 // host-session outputs where route 2 is chosen, prepared and recorded.
 'review-route2-limits','review-route2-record',
 'submission-record','closing-keyword','merge-grant-explicit','merge-not-inferred','merge-grant-stages','merge-grant-scope','merge-grant-excludes-release',
 'merge-autodeploy','grant-persistence','grant-revocation','merge-precheck-headbind','merge-check-steps','post-merge'];
test('a delivered rule is in the block its command prints',()=>{
 const delivered=rules.filter(r=>r.delivery?.length);
 assert.deepEqual(delivered.map(r=>r.id).sort(),[...DELIVERED].sort());
 // mustStayInEntry means it stays in the entry, delivered or not.
 for(const r of delivered)if(r.mustStayInEntry)assert(r.entry&&skill.includes(r.entry),r.id);
 for(const r of delivered)for(const d of r.delivery){
  assert(['merge-check','merge-check --after-merge','risk-check','host-session'].includes(d.cli),`${r.id}: ${d.cli}`);
  assert(deliveredText(d).includes(d.holds??r.entry),`${r.id}: the printed block 「${d.lead}」 does not hold ${d.holds}`);
 }
 // Every block a command prints carries a rule of the ledger.
 for(const [kind,rule] of Object.entries(ACTION_RULES))for(const b of rule.blocks)assert(guidanceOf(b),`${kind}: ${b.lead}`);
});

// #2179: the blocks the CLIs print are pinned like the must-stay blocks of the entry: shortening one fails here until
// the change is reviewed and the pin is updated on purpose (#2179: the merge blocks are the whole section that left the entry).
const DELIVERED_BLOCKS={
 'merge:mergeの許可は利用者が明示して与える。':'87ac1ee9a6864bd9',
 'merge:| 段階 | 利用者の明示 | 範囲 |':'3b95d23faa28d682',
 'merge:「Issueごと」「常に許可」のどちらの許可も':'28bfefa0a37b64bd',
 'merge:同じ会話の中では、merge前に毎回':'954a125f21030152',
 'merge:どの段階のmerge許可も、release':'450e562cab8fe8c4',
 'merge:mergeする前は毎回`merge-check`を実行し':'6a64f7c6f79170ea',
 'afterMerge:許可された提出PRのmergeが完了したら':'5ec600760587b0d4',
 'afterMerge:mergeが本番への反映を起動した場合は':'8e219d4786a318ab',
 'afterMerge:対象remoteをfetchし':'832725ae6538b6e2',
 'afterMerge:PRに関係するIssueの状態も確かめる':'53a2f6d54d399665',
 'review:許可されたDraft PR提出とCI確認を行い':'12076993d9566eb1',
 'submit:許可されたDraft PR提出とCI確認を行い':'12076993d9566eb1',
 'reviewed:許可されたDraft PR提出とCI確認を行い':'12076993d9566eb1',
};
// #2179: the merge section and the model-selection section left the entry and are given whole: the blocks merge-check
// prints and the hooks give (RULES) are every top-level block of the reference section, in order, so a paragraph added to
// the section and not to the blocks fails here (it would be given to no one).
const MODEL_SELECTION_PIN='2a7711c9846f5d18';
function topBlocks(text){
 const out=[];let fence=false,prev='';
 for(const line of text.split('\n')){
  if(/^\s*(?:```|~~~)/.test(line))fence=!fence;
  if(!fence&&line.trim()&&!prev.trim()&&!/^\s/.test(line))out.push(line.replace(/^(?:[-*+]|\d+\.) /,''));
  prev=fence?'x':line;
 }
 return out;
}
test('the rules that left the entry are given whole: every block of their sections',()=>{
 assert.deepEqual(RULES['merge-grant'].blocks(),ACTION_RULES.merge.blocks);
 const grant=sectionText(read('skills/asc/references/merge-grant.md'),'許可の段階と範囲');
 const starts=topBlocks(grant);
 assert.equal(starts.length,ACTION_RULES.merge.blocks.length,`${starts.length} blocks in the section`);
 ACTION_RULES.merge.blocks.forEach((b,k)=>assert(starts[k].startsWith(b.lead),`block ${k}: ${starts[k].slice(0,30)} / ${b.lead}`));
 // Joined, the blocks are the section (blank lines aside).
 const squash=t=>t.replace(/\n+/g,'\n').trim();
 assert.equal(squash(ACTION_RULES.merge.blocks.map(b=>blockText(grant,b.lead)).join('\n')),squash(grant));
 // The model-selection section is given as one whole section.
 assert.deepEqual(RULES['model-selection'].blocks(),[MODEL_SELECTION]);
 assert(guidanceOf(MODEL_SELECTION),'the model-selection section is missing or over the cap');
 // #2179 (owner decision 2026-12-15): it holds the model boundaries that left the entry, so it is pinned like the
 // must-stay blocks: shortening it fails here until the change is reviewed and the pin is updated on purpose.
 const modelSha=crypto.createHash('sha256').update(guidanceOf(MODEL_SELECTION).text).digest('hex').slice(0,16);
 assert.equal(modelSha,MODEL_SELECTION_PIN,'the model-selection section changed; review that the rules still hold, then update the pin');
 // The entry keeps a pointer to each and the boundaries (pinned in MUST_STAY_BLOCKS).
 assert(skill.includes('](references/merge-grant.md#許可の段階と範囲)')&&skill.includes('](references/coordination.md#サブエージェントのモデル選択)'));
});

test('the whole block each CLI prints is unchanged (pinned)',()=>{
 const keys=Object.entries(ACTION_RULES).flatMap(([kind,rule])=>rule.blocks.map(b=>[`${kind}:${b.lead}`,b]));
 assert.deepEqual(keys.map(k=>k[0]).sort(),Object.keys(DELIVERED_BLOCKS).sort());
 for(const [key,b] of keys){
  const sha=crypto.createHash('sha256').update(guidanceOf(b).text).digest('hex').slice(0,16);
  assert.equal(sha,DELIVERED_BLOCKS[key],`${key}: the printed block changed; review that the rules still hold, then update the pin`);
 }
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
 for(const s of [...SECTIONS,...MERGE_SECTIONS,...SUBMIT_SECTIONS,...REVIEW_LAUNCH_SECTIONS,...RESEND_SECTIONS,...RULES['merge-grant'].blocks(),...RULES['model-selection'].blocks()]){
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
   // #2179: a pointer in the entry words a rule otherwise than the block; holds names the block's own words then.
   if(r.entry&&!i.holds?.length)assert(g.text.includes(r.entry),`${r.id}: the block 「${i.lead}」 does not hold ${r.entry}`);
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
 // #2179: a section the hook gives in part (SECTIONS leads) is checked by what it gives.
 const given=SECTIONS.find(s=>(s.file??IMPLEMENTATION)===file&&s.heading===heading&&Array.isArray(s.leads));
 const text=guidanceOf(given??{file,heading})?.text;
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
