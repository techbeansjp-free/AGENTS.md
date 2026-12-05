/**
 * #2116: at `gh pr merge` the PreToolUse hook refuses a merge without the expected HEAD (--match-head-commit with a
 * full commit ID), asks for --admin, and gives the merge sections of skills/asc/references/review.md with every other
 * merge; read from the command text only, through chains, wrappers and shell code, off with ASC_MERGE_GUARD=0, and
 * fail-open.
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {mergeCalls,mergeDecision,mergeGuidance,MERGE_SECTIONS} from '../src/merge-guard.mjs';
import {externalChangeDecision,sessionNamingDecision} from '../src/external-change-guard.mjs';
import {DECISIONS,editContext,preToolUse,toolDecision} from '../src/edit-context.mjs';
import {guidanceOf} from '../src/guidance-section.mjs';
import {tempDir} from './helpers/temp-dir.mjs';

const H='0123456789abcdef0123456789abcdef01234567';
const call=(command,sid='s')=>({session_id:sid,cwd:'/r/repo',tool_name:'Bash',tool_input:{command}});
const decide=(command,env={})=>mergeDecision(call(command),{env});

const DENY=[
 'gh pr merge 12 --merge','gh pr merge --squash','gh pr merge 12 --merge --match-head-commit','gh pr merge 12 --match-head-commit=',
 'git fetch && gh pr merge 12 --merge','env GH_TOKEN=x gh pr merge 12 --merge','sudo -u me gh pr merge 12',
 'bash -c "gh pr merge 12 --merge"','eval gh pr merge 12','echo $(gh pr merge 12)','gh -R o/r pr merge 12 --merge',
 // one bound merge does not cover another in the same command
 `gh pr merge 1 --match-head-commit ${H} && gh pr merge 2 --merge`,
];
const INVALID=['gh pr merge 12 --match-head-commit abc123','gh pr merge 12 --match-head-commit=HEAD',`gh pr merge 12 --match-head-commit ${H.slice(0,39)}`];
// #2116 review M1: a value that reads the PR's HEAD at run time binds nothing (also through a variable of the same command).
const LIVE=[
 'gh pr merge 12 --merge --match-head-commit "$(gh pr view 12 --json headRefOid -q .headRefOid)"',
 'gh pr merge 12 --match-head-commit=`gh api repos/o/r/pulls/12 -q .head.sha`',
 'gh pr merge 12 --match-head-commit $(git ls-remote origin refs/pull/12/head | cut -f1)',
 'H=$(gh pr view 12 --json headRefOid -q .headRefOid) && gh pr merge 12 --match-head-commit "$H"',
 'export H="$(gh pr view 1 --json headRefOid -q .headRefOid)"; gh pr merge 1 --match-head-commit "${H:?}"',
];
const PASS=[
 `gh pr merge 12 --merge --match-head-commit ${H}`,`gh pr merge 12 --merge --match-head-commit=${H}`,
 'gh pr merge 12 --merge --match-head-commit "$HEAD"','gh pr merge 12 --merge --match-head-commit "${HEAD:?}"',
 // a variable reassigned from a checked value after a live lookup is the checked value
 `H=$(gh pr view 1 --json headRefOid -q .headRefOid); H=${H}; gh pr merge 1 --match-head-commit "$H"`,
 // M2: --disable-auto only turns auto-merge off
 'gh pr merge 12 --disable-auto','gh pr merge --disable-auto -R o/r 12','gh pr merge 12 --merge --match-head-commit "$(git rev-parse HEAD)"',
 `env A=1 gh --repo o/r pr merge 12 --merge --match-head-commit ${H.toUpperCase()}`,`gh pr merge 12 --match-head-commit ${'a'.repeat(64)}`,
];
const NOT_MERGE=['gh pr view 12','gh pr checks 12','gh pr list --search merge','git merge origin/main','echo "gh pr merge 12"','gh pr merge --help','gh pr create --title merge','gh pr merge 12 --disable-auto'];

test('denies a merge without a full --match-head-commit, through chains, wrappers and shell code',()=>{
 for(const c of DENY){const d=decide(c);assert.equal(d?.decision,'deny',c);assert.match(d.reason,/--match-head-commit <確認済みの完全HEAD>/,c);}
 for(const c of INVALID){const d=decide(c);assert.equal(d?.decision,'deny',c);assert.match(d.reason,/完全なcommit ID/,c);}
 for(const c of LIVE){const d=decide(c);assert.equal(d?.decision,'deny',c);assert.match(d.reason,/remoteから取り直/,c);}
 // Every reason says that an empty variable binds nothing.
 for(const c of [DENY[0],INVALID[0],LIVE[0]])assert.match(decide(c).reason,/\$\{HEAD:\?\}/,c);
 // L2: the value of a value-taking option is not help (`-t -h` is a subject; gh merges).
 for(const c of ['gh pr merge 12 -t -h','gh pr merge 12 --subject --help --merge'])assert.equal(decide(c)?.decision,'deny',c);
});

test('a bound merge passes; --admin asks; other gh commands and quoted text give nothing',()=>{
 for(const c of PASS)assert.equal(decide(c),null,c);
 for(const c of NOT_MERGE){assert.equal(decide(c),null,c);assert.deepEqual(mergeCalls(c),[],c);}
 const asked=decide(`gh pr merge 12 --admin --merge --match-head-commit ${H}`);
 assert.equal(asked?.decision,'ask');assert.match(asked.reason,/--admin/);
 assert.equal(decide(`gh pr merge 12 --admin=false --match-head-commit ${H}`),null);
 // L1: the asks of one call are combined (the merge ask does not hide the external-change ask).
 const two=toolDecision(call(`gh pr merge 12 --admin --match-head-commit ${H} && gh release create v1`),{env:{}});
 assert.equal(two?.decision,'ask');assert.match(two.reason,/--admin/);assert.match(two.reason,/release/);
 // A missing HEAD is refused before the --admin question: the corrected command is asked if it keeps --admin.
 assert.equal(decide('gh pr merge 12 --admin')?.decision,'deny');
});

test('ASC_MERGE_GUARD=0 turns it off; other tools and broken input give nothing',()=>{
 for(const v of ['0','off','false','no']){assert.equal(decide('gh pr merge 12',{ASC_MERGE_GUARD:v}),null,v);assert.equal(mergeGuidance(call('gh pr merge 12'),{env:{ASC_MERGE_GUARD:v}}),'',v);}
 assert.equal(decide('gh pr merge 12',{ASC_MERGE_GUARD:'1'})?.decision,'deny');
 assert.equal(mergeDecision({tool_name:'Edit',tool_input:{command:'gh pr merge 1'}},{env:{}}),null);
 assert.equal(mergeDecision({tool_name:'Bash',tool_input:{command:42}},{env:{}}),null);
 assert.equal(mergeDecision(null,{env:{}}),null);
 const broken={tool_name:'Bash',session_id:'s',get tool_input(){throw Error('broken input');}};
 assert.equal(toolDecision(broken,{env:{}}),null);
});

test('the merge sections are whole, under the cap, and given with every merge',()=>{
 for(const s of MERGE_SECTIONS)assert(guidanceOf(s),`${s.file}#${s.heading}`);
 const text=mergeGuidance(call(`gh pr merge 12 --match-head-commit ${H}`),{env:{}});
 for(const s of MERGE_SECTIONS)assert(text.includes(`${s.file}#${s.heading}`),s.heading);
 assert.match(text,/--match-head-commit/);assert.match(text,/merge-check/);
 assert.equal(mergeGuidance(call('gh pr view 12'),{env:{}}),'');
});

test('hook: a deny gives the decision alone; an ask and a passing merge carry the sections each time',t=>{
 assert.ok(DECISIONS.includes(mergeDecision));
 assert.ok(DECISIONS.indexOf(sessionNamingDecision)<DECISIONS.indexOf(mergeDecision));
 assert.ok(DECISIONS.indexOf(mergeDecision)<DECISIONS.indexOf(externalChangeDecision));
 const dir=tempDir('asc-merge-guard-');t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const o={stateDir:path.join(dir,'state'),decision:{env:{}}};
 const out=c=>JSON.parse(preToolUse(call(c),o)).hookSpecificOutput;
 const denied=out('gh pr merge 12 --merge');
 assert.deepEqual(Object.keys(denied),['hookEventName','permissionDecision','permissionDecisionReason']);assert.equal(denied.permissionDecision,'deny');
 const asked=out(`gh pr merge 12 --admin --match-head-commit ${H}`);
 assert.equal(asked.permissionDecision,'ask');assert.match(asked.additionalContext,/許可されたmergeの直前/);
 for(let i=0;i<2;i++){
  const passed=out(`gh pr merge 12 --merge --match-head-commit ${H}`);
  assert.equal(passed.permissionDecision,undefined);assert.match(passed.additionalContext,/許可されたmergeの実行/);
 }
 // In a command that also writes code, the merge sections come first and the edit guidance is kept.
 const both=out(`echo x > src/a.mjs && gh pr merge 12 --match-head-commit ${H}`).additionalContext;
 assert(both.indexOf('許可されたmergeの直前')<both.indexOf('変更前の確認'),'merge sections first');
 // Off: exactly the guidance as before.
 const off={stateDir:path.join(dir,'off'),decision:{env:{ASC_MERGE_GUARD:'0'}}},ref={stateDir:path.join(dir,'ref')};
 const c=`gh pr merge 12 --merge && echo x > src/a.mjs`;
 assert.equal(preToolUse(call(c,'o'),off),editContext(call(c,'o'),ref).output);
});
