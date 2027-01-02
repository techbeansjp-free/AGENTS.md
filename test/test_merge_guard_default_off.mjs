/**
 * The merge refusals of the hook are off by default and on only with ASC_MERGE_GUARD=1 (or on, true, yes): the HEAD
 * binding of `gh pr merge` and the queue calls (mergeDecision), the check of a passed merge-check record
 * (mergeEvidenceDecision), the merge row of `gh api` (ghWriteDecision) and merge.unread (unreadMergeDecision). By default a
 * merge is left to --match-head-commit, the branch protection with its required CI and the merge-check of the procedure.
 * The other refusals (a force or default-branch ref write, a repository delete) keep their decision whatever the switch.
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mergeDecision,mergeGuidance,ghWriteDecision,mergeGuardOn} from '../src/merge-guard.mjs';
import {mergeEvidenceDecision} from '../src/merge-evidence.mjs';
import {toolDecision,unreadMergeDecision,startedCommandDecision,startedEnv} from '../src/edit-context.mjs';
import {tempDir} from './helpers/temp-dir.mjs';

const H='0123456789abcdef0123456789abcdef01234567';
const call=command=>({session_id:'s',cwd:'/r/repo',tool_name:'Bash',tool_input:{command}});
// an empty evidence directory: no passed merge-check for any HEAD
const NONE=tempDir('asc-merge-default-off-');
const ENQUEUE=`gh api graphql -f query='mutation { enqueuePullRequest(input: {pullRequestId: "PR_x", expectedHeadOid: "${H}"}) { clientMutationId } }'`;
const UNBOUND_QUEUE=`gh api graphql -f query='mutation { enqueuePullRequest(input: {pullRequestId: "PR_x"}) { clientMutationId } }'`;
const MERGES=[
 [`gh pr merge 12 --merge --match-head-commit ${H}`,'a bound merge without a passed merge-check'],
 ['gh pr merge 12 --merge','a merge without an expected HEAD'],
 ['gh pr merge 12 --merge --match-head-commit "${HEAD:?}"','a variable HEAD'],
 [ENQUEUE,'an enqueue without a passed merge-check'],
 [UNBOUND_QUEUE,'an enqueue not bound to a HEAD'],
 ['gh api -X PUT repos/o/r/pulls/12/merge','the REST merge route'],
];
const decide=(command,env)=>toolDecision(call(command),{env,evidenceDir:NONE});

test('mergeGuardOn: only 1, on, true, yes (case and spaces ignored) turn the merge refusals on',()=>{
 for(const v of ['1','on','TRUE','yes',' 1 '])assert.equal(mergeGuardOn({ASC_MERGE_GUARD:v}),true,v);
 for(const v of [undefined,'','0','off','false','no','2','enable'])assert.equal(mergeGuardOn({ASC_MERGE_GUARD:v}),false,String(v));
});

test('by default the merge refusals give no decision (the call runs); with ASC_MERGE_GUARD=1 each is refused as before',()=>{
 for(const [command,what] of MERGES){
  assert.equal(decide(command,{}),null,`default: ${what}`);
  assert.equal(decide(command,{ASC_MERGE_GUARD:'0'}),null,`0: ${what}`);
  assert.equal(decide(command,{ASC_MERGE_GUARD:'1'})?.decision,'deny',`1: ${what}`);
 }
 // each decision on its own
 const bound=call(`gh pr merge 12 --merge --match-head-commit ${H}`);
 assert.equal(mergeDecision(call('gh pr merge 12'),{env:{}}),null);
 assert.equal(mergeDecision(call('gh pr merge 12'),{env:{ASC_MERGE_GUARD:'1'}})?.decision,'deny');
 assert.equal(mergeEvidenceDecision(bound,{env:{},evidenceDir:NONE}),null);
 assert.equal(mergeEvidenceDecision(bound,{env:{ASC_MERGE_GUARD:'1'},evidenceDir:NONE})?.decision,'deny');
 assert.equal(ghWriteDecision(call('gh api -X PUT repos/o/r/pulls/12/merge'),{env:{}}),null);
 assert.equal(ghWriteDecision(call('gh api -X PUT repos/o/r/pulls/12/merge'),{env:{ASC_MERGE_GUARD:'1'}})?.decision,'deny');
});

test('ASC_MERGE_EVIDENCE=0 with the guard on drops the record check only: the HEAD binding stays',()=>{
 const env={ASC_MERGE_GUARD:'1',ASC_MERGE_EVIDENCE:'0'};
 assert.equal(decide(`gh pr merge 12 --merge --match-head-commit ${H}`,env),null);
 assert.equal(decide('gh pr merge 12 --merge',env)?.decision,'deny');
});

test('merge.unread (a Bash call not read whose text holds the words of a merge) is refused only with ASC_MERGE_GUARD=1',()=>{
 assert.equal(unreadMergeDecision('gh pr merge 1',{}),null);
 assert.equal(unreadMergeDecision('gh pr merge 1',{ASC_MERGE_GUARD:'0'}),null);
 assert.equal(unreadMergeDecision('gh pr merge 1',{ASC_MERGE_GUARD:'1'})?.decision,'deny');
 // a shape the hook cannot read
 const bad={session_id:'s',tool_name:'Bash',cwd:'/tmp',tool_input:{command:'gh pr merge 1 --merge'},agent_id:'bad id!'};
 assert.equal(toolDecision(bad,{env:{}}),null);
});

// #2681: the gh api writes are refused only with ASC_GH_WRITE_GUARD=1, on their own switch, whatever the merge switch is.
test('the gh api write refusals follow ASC_GH_WRITE_GUARD (off by default), also in a command that merges too',()=>{
 for(const command of [
  'gh api -X PATCH repos/o/r/git/refs/heads/main -F force=true',
  'gh api -X DELETE repos/o/r',
  `gh pr merge 12 --merge --match-head-commit ${H} && gh api -X DELETE repos/o/r`,
  `gh api -X PUT repos/o/r/pulls/12/merge && gh api -X PATCH repos/o/r/git/refs/heads/main -F force=true`,
 ]){
  assert.equal(decide(command,{}),null,command);
  assert.equal(decide(command,{ASC_GH_WRITE_GUARD:'1'})?.decision,'deny',command);
  assert.equal(decide(command,{ASC_MERGE_GUARD:'1',ASC_GH_WRITE_GUARD:'1'})?.decision,'deny',command);
 }
});

test('the merge guidance of gh pr merge stays by default; ASC_MERGE_GUARD=0 turns it off',()=>{
 const merge=call(`gh pr merge 12 --merge --match-head-commit ${H}`);
 assert.notEqual(mergeGuidance(merge,{env:{}}),'');
 assert.notEqual(mergeGuidance(merge,{env:{ASC_MERGE_GUARD:'1'}}),'');
 assert.equal(mergeGuidance(merge,{env:{ASC_MERGE_GUARD:'0'}}),'');
});

test('a command ASC starts itself (a test command) keeps the merge refusals by default: no Host permission sees it',()=>{
 for(const env of [{},{ASC_MERGE_GUARD:'1'},{ASC_MERGE_GUARD:''},{ASC_MERGE_GUARD:'2'}])assert.equal(startedEnv(env).ASC_MERGE_GUARD,'1',JSON.stringify(env));
 for(const v of ['0','off','false','no'])assert.equal(startedEnv({ASC_MERGE_GUARD:v}).ASC_MERGE_GUARD,v,v);
 const kept=process.env.ASC_MERGE_GUARD;
 try{
  delete process.env.ASC_MERGE_GUARD;
  assert.equal(startedCommandDecision('gh pr merge 12 --merge','/r/repo')?.decision,'deny');
  assert.equal(startedCommandDecision(['gh','api','-X','PUT','repos/o/r/pulls/12/merge'],'/r/repo')?.decision,'deny');
  assert.equal(startedCommandDecision('node --test','/r/repo'),null);
  process.env.ASC_MERGE_GUARD='0';
  assert.equal(startedCommandDecision('gh pr merge 12 --merge','/r/repo'),null);
 }finally{if(kept===undefined)delete process.env.ASC_MERGE_GUARD;else process.env.ASC_MERGE_GUARD=kept;}
});

// CodeRabbit (#2869): a mutation that merges and also forces a ref keeps the merge refusal with the merge guard alone, and
// the force refusal with the gh api write guard alone
test('a gh api graphql document that merges and forces a ref is refused by either guard on its own',()=>{
 const both=`gh api graphql -f query='mutation { mergePullRequest(input: {pullRequestId: "PR_x"}) { clientMutationId } updateRef(input: {refId: "R", oid: "${H}", force: true}) { clientMutationId } }'`;
 assert.equal(decide(both,{})?.decision,undefined);
 assert.equal(decide(both,{ASC_MERGE_GUARD:'1'})?.decision,'deny');
 assert.equal(decide(both,{ASC_GH_WRITE_GUARD:'1'})?.decision,'deny');
});
