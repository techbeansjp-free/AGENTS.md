import test from 'node:test';
import assert from 'node:assert/strict';
import {designEscalationOf,designEscalationGroup,DESIGN_ESCALATION_HEADING,FINDINGS_HEADING,verdictSection} from '../src/review-evidence.mjs';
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
