import test from 'node:test';
import assert from 'node:assert/strict';
import {designEscalationOf,designEscalationGroup,DESIGN_ESCALATION_HEADING,FINDINGS_HEADING,verdictSection,openFindingsDetail,overPermissionIds,findingsCatalogue,FINDING_ID_FORM,FINDING_FULL_ID,OPEN_FINDING_ID} from '../src/review-evidence.mjs';
const source='a'.repeat(64),other='b'.repeat(64);
const review={kind:'remediation',previous:[{statusSha256:source}]};
const prior=[{statusSha256:source,status:{review:{kind:'initial',verdict:{high:0,medium:1,low:0}}},result:`${FINDINGS_HEADING}\n- M1: initial finding\nASC-REVIEW high=0 medium=1 low=0`}];
const marker=JSON.stringify({source,resolved:'M1',newFinding:'M2',reason:'same design issue',alternatives:['change boundary']});
const text=(id='M2',counts='high=0 medium=1')=>`${FINDINGS_HEADING}\n- M1 [source ${source}]: resolved\n- ${id}: new finding\n${DESIGN_ESCALATION_HEADING}\n${marker.replace('"M2"',JSON.stringify(id))}\nASC-REVIEW ${counts} low=0`;
const part=result=>({status:{review},result});
test('sibling unresolved finding prevents escalation for the same source and ID',()=>{
 const conflicting=`${FINDINGS_HEADING}\n- M1 [source ${source}]: unresolved (a.mjs:1, still holds)\nASC-REVIEW high=0 medium=1 low=0`;
 assert.equal(designEscalationGroup([part(text()),part(conflicting)],prior).kind,'invalid');
 assert.equal(designEscalationGroup([part(conflicting),part(text())],prior).kind,'invalid');
 assert.equal(designEscalationGroup([part(text()),part(conflicting.replace(` [source ${source}]`,''))],prior).kind,'invalid','ambiguous source does not prove resolution');
 assert.equal(designEscalationGroup([part(text()),part(`${FINDINGS_HEADING}\n- M1 [source ${source}]: resolved\nASC-REVIEW high=0 medium=0 low=0`)],prior).kind,'escalate','consistent sibling resolution remains valid');
 assert.equal(designEscalationGroup([part(text()),part(conflicting.replace(source,other))],prior).kind,'escalate');
 assert.equal(designEscalationGroup([part(text())],prior).kind,'escalate','independent successors are not combined');
});
test('new finding severity must be nonzero in the verdict',()=>{
 assert.equal(designEscalationOf(review,text('H3'),prior).kind,'invalid');
 assert.equal(designEscalationOf(review,text('H3','high=1 medium=0'),prior).kind,'escalate');
 assert.equal(designEscalationOf(review,text(),prior).kind,'escalate');
});
test('only top-level escalation markers and JSON are accepted',()=>{
 const regular=text();assert.equal(designEscalationOf(review,regular,prior).kind,'escalate');
 const indented=regular.replace(DESIGN_ESCALATION_HEADING+'\n'+marker,'    '+DESIGN_ESCALATION_HEADING+'\n    '+marker);
 assert.equal(designEscalationOf(review,indented,prior),null);
 assert.equal(designEscalationOf(review,regular.replace('\n'+marker,'\n    '+marker),prior).kind,'invalid');
 const fenced=regular.replace(DESIGN_ESCALATION_HEADING+'\n'+marker,'```text\n'+DESIGN_ESCALATION_HEADING+'\n'+marker+'\n```');
 assert.equal(designEscalationOf(review,fenced,prior),null);
});
test('recheck request specifies new finding bullet syntax',()=>{
 assert.match(verdictSection('remediation'),/top-level bullet/);
});

// #2887: the request and the readers share one id form. PR #2884: the re-check request gave no form, the Reviewer wrote a
// new Medium as N5, merge-check could not tell the open findings and the design escalation refused newFinding "N5".
const recheck=(newId,counts='high=0 medium=1')=>({status:{review:{kind:'remediation',verdict:Object.fromEntries(counts.split(' ').map(kv=>kv.split('=')).map(([k,v])=>[k,Number(v)]))}},result:text(newId,counts)});
test('#2887 the re-check request states the id form of a new finding and of a previous one',()=>{
 const asked=verdictSection('remediation');
 assert(asked.includes(`where <newId> is ${FINDING_ID_FORM}`),'the new finding id form is stated');
 assert.match(FINDING_ID_FORM,/H<n> for a High, M<n> for a Medium and L<n> for a Low/);
 assert.match(asked,/numbered on after the highest number of that letter/);
 assert.match(asked,/"- <its id>: unresolved \(<file:line>, <why>\)"/,'a previous finding is led by its id, which the reader needs');
 assert.match(asked,/"newFinding":"<newId>" \(each the id of a High or Medium, in the form above\)/);
});
test('#2887 the first-review request states the same id form for the catalogue and the finding lines',()=>{
 const asked=verdictSection('initial');
 assert(asked.includes(`Give each finding an id in one form, ${FINDING_ID_FORM}`));
 assert.match(asked,/both in the "id" field and at the start of the finding's line/);
});
test('#2887 a new Medium in the asked form is read by merge-check and by the design escalation',()=>{
 // Each example id is taken from the form the request states, so a change of the form changes what is read.
 const [high,medium]=FINDING_ID_FORM.match(/\b[HML]\d\b/g);
 assert.deepEqual([high,medium],['H1','M2']);
 assert.deepEqual(openFindingsDetail(recheck('M2')),{ids:['M2'],why:null},'merge-check identifies the open finding');
 assert.equal(designEscalationOf(review,text('M2'),prior).kind,'escalate','the design escalation accepts the new Medium');
 assert.equal(new RegExp(`^${OPEN_FINDING_ID}$`).test('M2')&&FINDING_FULL_ID.test(`f-${source}-M2`),true,'a decision can name it');
});
test('#2887 an id of another form stays unreadable (fail closed)',()=>{
 for(const id of ['N5','F1','NM1','m2','M12345']){
  const read=openFindingsDetail(recheck(id));
  assert.equal(read.ids,null,`${id}: merge-check does not identify it`);
  assert.match(read.why,/has no High or Medium id|the open lines name 0/,`${id}: the reason says so`);
  assert.equal(designEscalationOf(review,text(id),prior).kind,'invalid',`${id}: the escalation refuses it`);
  assert.equal(FINDING_FULL_ID.test(`f-${source}-${id}`),false,`${id}: no decision names it`);
 }
});
test('#2887 a Low led by its id is not an open High or Medium without an id; the count still binds',()=>{
 const low=`${FINDINGS_HEADING}\n- M1 [source ${source}]: resolved\n- M2: new finding\n- L1: the Medium message wording\nASC-REVIEW high=0 medium=1 low=1`;
 assert.deepEqual(openFindingsDetail({status:{review:{kind:'remediation',verdict:{high:0,medium:1,low:1}}},result:low}),{ids:['M2'],why:null});
 const miscounted=low.replace('- M2: new finding\n','');
 assert.equal(openFindingsDetail({status:{review:{kind:'remediation',verdict:{high:0,medium:1,low:1}}},result:miscounted}).ids,null,'a Medium written under a Low id is not counted as identified');
 const unmarked=`${FINDINGS_HEADING}\n- N1: a Medium finding\nASC-REVIEW high=0 medium=1 low=0`;
 assert.match(openFindingsDetail({status:{review:{kind:'remediation',verdict:{high:0,medium:1,low:0}}},result:unmarked}).why,/"N1: a Medium finding" has no High or Medium id/);
});
test('#2887 the catalogue and the over-permission mark read the same form',()=>{
 const catalogue=ids=>`${FINDINGS_HEADING}\n- x\n\`\`\`asc-findings\n${JSON.stringify(ids.map(([id,severity])=>({id,severity})))}\n\`\`\`\nASC-REVIEW high=1 medium=1 low=0`;
 const first=result=>({status:{review:{kind:'initial',verdict:{high:1,medium:1,low:0}}},result});
 assert.deepEqual(openFindingsDetail(first(catalogue([['H1','High'],['M1','Medium']]))).ids,['H1','M1']);
 assert.equal(openFindingsDetail(first(catalogue([['N1','High'],['M1','Medium']]))).ids,null);
 assert.equal(findingsCatalogue(catalogue([['H1','High']])).length,1);
 const marked={status:{review:{kind:'remediation',verdict:{high:0,medium:1,low:0}}},result:`${FINDINGS_HEADING}\n- M2: new finding [over-permission]\nASC-REVIEW high=0 medium=1 low=0`};
 assert.deepEqual([...overPermissionIds(marked)],['M2']);
});
