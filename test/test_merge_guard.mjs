// The merge refusals these tests hold are on only with ASC_MERGE_GUARD=1, the other gh rows only with ASC_GH_WRITE_GUARD=1 (both off by default).
process.env.ASC_MERGE_GUARD='1';process.env.ASC_GH_WRITE_GUARD='1';
import {deliveredNotice} from './helpers/delivered-notice.mjs';
/**
 * #2116: at `gh pr merge` the PreToolUse hook refuses a merge without the expected HEAD (--match-head-commit with a
 * full commit ID) and gives the merge sections of skills/asc/references/merge-grant.md with every other merge (#2829:
 * --admin is not judged, as the Host's permissions and the branch protection decide it); read from the command text only, through chains, wrappers and shell code, off with ASC_MERGE_GUARD=0.
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {mergeCalls,mergeDecision,mergeGuidance,MERGE_SECTIONS,submitGuidance,reviewLaunchGuidance,stepGuidance,grantGuidance,modelGuidance,SUBMIT_SECTIONS,REVIEW_LAUNCH_SECTIONS,STEP_SECTIONS} from '../src/merge-guard.mjs';
import {externalChangeDecision} from '../src/external-change-guard.mjs';
import {DECISIONS,editContext as rawEditContext,preToolUse as rawPreToolUse,toolDecision} from '../src/edit-context.mjs';
import {guidanceOf,blockText,GUIDANCE_MAX_BYTES} from '../src/guidance-section.mjs';
import {ascArgs} from '../src/bash-writes.mjs';
import {tempDir} from './helpers/temp-dir.mjs';
import {passedEvidence} from './helpers/merge-evidence.mjs';
import {OPERATION_ROWS} from '../scripts/guard-matrix.mjs';
import {directGit} from './helpers/direct-git.mjs';
// #2901: git without the macOS xcrun shim (direct-git.mjs, #2421), before the tests start any git.
directGit();

const editContext=deliveredNotice(rawEditContext,{object:true});
const preToolUse=deliveredNotice(rawPreToolUse);
const H='0123456789abcdef0123456789abcdef01234567';
const call=(command,sid='s')=>({session_id:sid,cwd:'/r/repo',tool_name:'Bash',tool_input:{command}});
const decide=(command,env={ASC_MERGE_GUARD:'1',ASC_GH_WRITE_GUARD:'1'})=>mergeDecision(call(command),{env});
// #2314: a passed merge-check of PR 12 at H, so a bound merge also passes the evidence check of the hook.
const EVIDENCE=passedEvidence([[12,H]]);

// All refusal messages now limit their variable advice to commands without remote reads.
const VARIABLE_ADVICE=/完全なSHAを直接書く。hookは合格したmerge-checkの記録とHEADを照合するため、変数（\${HEAD:\?}の形を含む）では照合できず拒否する/;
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
 // The whole Bash command now requires literal IDs after a remote read, even after a reassignment.
 `H=$(gh pr view 1 --json headRefOid -q .headRefOid); H=${H}; gh pr merge 1 --match-head-commit "\${H:?}"`,
];
const PASS=[
 `gh pr merge 12 --merge --match-head-commit ${H}`,`gh pr merge 12 --merge --match-head-commit=${H}`,
 'gh pr merge 12 --merge --match-head-commit=${CHECKED_SHA:?}','gh pr merge 12 --merge --match-head-commit "${HEAD:?}"',
 // M2: --disable-auto only turns auto-merge off
 'gh pr merge 12 --disable-auto','gh pr merge --disable-auto -R o/r 12',
 `env A=1 gh --repo o/r pr merge 12 --merge --match-head-commit ${H.toUpperCase()}`,
];
const NOT_MERGE=['gh pr view 12','gh pr checks 12','gh pr list --search merge','git merge origin/main','echo "gh pr merge 12"','gh pr merge --help','gh pr create --title merge','gh pr merge 12 --disable-auto'];

test('denies a merge without a full --match-head-commit, through chains, wrappers and shell code',()=>{
 for(const c of DENY){const d=decide(c);assert.equal(d?.decision,'deny',c);assert.match(d.reason,/--match-head-commit <確認済みの完全HEAD>/,c);}
 for(const c of INVALID){const d=decide(c);assert.equal(d?.decision,'deny',c);assert.match(d.reason,/完全なcommit ID/,c);}
 for(const c of LIVE){
  const d=decide(c);assert.equal(d?.decision,'deny',c);assert.match(d.reason,/同じ命令にremoteを読む呼出し/,c);
  assert.match(d.reason,VARIABLE_ADVICE);
  assert.doesNotMatch(d.reason,/確認時に代入した変数を使う/);
 }
 // Every reason says that an empty variable binds nothing.
 for(const c of [DENY[0],INVALID[0],LIVE[0]])assert.match(decide(c).reason,/\$\{HEAD:\?\}/,c);
 // L2: the value of a value-taking option is not help (`-t -h` is a subject; gh merges).
 for(const c of ['gh pr merge 12 -t -h','gh pr merge 12 --subject --help --merge'])assert.equal(decide(c)?.decision,'deny',c);
});

test('#2271: a remote read anywhere requires literal IDs, regardless of how values travel',()=>{
 const read='gh pr view 1 --json headRefOid -q .headRefOid';
 for(const sep of [' ','=']){
  const prefix='gh pr merge 1 --merge --match-head-commit'+sep;
  const merge=prefix+'"${H:?}"';
  for(const c of [`for H in $(${read}); do ${merge}; done`,`read -r H < <(${read}); ${merge}`,
   `mapfile -t H < <(${read}); ${merge}`,`readarray H < <(curl url); ${merge}`,`${read} | while read H; do ${merge}; done`,
   `${read} > h; H=$(cat h); ${merge}`,`wget -O h url; ${merge}`,`git -C repo ls-remote origin; ${merge}`,
   `${merge}; gh pr checks 1`,`sh -c '${read}'; ${merge}`,`${read}; sh -c '${merge}'`,`echo $(curl url); ${merge}`]){
   assert.equal(decide(c)?.decision,'deny',c);
   assert.equal(mergeCalls(c)[0].head,'live',c);
  }
  for(const c of [`${read}; ${prefix}${H}`,`curl url; ${prefix}${'f'.repeat(64)}`,`${merge}; ${merge}`,
   `echo "${read}"; ${merge}`,`H=$(git rev-parse HEAD); ${merge}`,`git log -- ls-remote; ${merge}`,`gh pr merge 1 --disable-auto; ${merge}`])
   assert.equal(decide(c),null,c);
 }
});

test('#2271: reject an expected HEAD that may expand to an empty value',()=>{
 for(const arg of [' "$HEAD"',' $HEAD',' ${HEAD}','=$HEAD','="${HEAD}"',' ${HEAD:-}',' ${HEAD?}',' ${HEAD:?}suffix']){
  const d=decide('gh pr merge 1 --merge --match-head-commit'+arg);
  assert.equal(d?.decision,'deny',arg);
  assert.match(d.reason,VARIABLE_ADVICE);
 }
});

test('#2271: both option forms accept only a full ID (40 or 64 hex digits) or a required nonempty variable',()=>{
 for(const sep of [' ','=']){
  const merge='gh pr merge 1 --merge --match-head-commit'+sep;
  for(const arg of ['"$(echo $HEAD)"','"$(cat .head)"','"$(git rev-parse HEAD)"','`cat .head`','"`git rev-parse HEAD`"','a'.repeat(63),"'${HEAD:?}'",'"\\${HEAD:?}"','"$""{HEAD:?}"']){
   const d=decide(merge+arg);
   assert.equal(d?.decision,'deny',merge+arg);
   assert.match(d.reason,VARIABLE_ADVICE);
  }
  for(const arg of [H,H.toUpperCase(),'a'.repeat(64),'${HEAD:?}','"${CHECKED_SHA:?}"'])assert.equal(decide(merge+arg),null,merge+arg);
 }
});

test('a bound merge passes, --admin too; other gh commands and quoted text give nothing',()=>{
 for(const c of PASS)assert.equal(decide(c),null,c);
 for(const c of NOT_MERGE){assert.equal(decide(c),null,c);assert.deepEqual(mergeCalls(c),[],c);}
 // #2829: --admin is left to the Host's permissions and the branch protection; the HEAD binding and the evidence still apply
 for(const c of [`gh pr merge 12 --admin --merge --match-head-commit ${H}`,`gh pr merge 12 --admin=false --match-head-commit ${H}`]){
  assert.equal(decide(c),null,c);assert.equal(toolDecision(call(c),{env:{ASC_MERGE_GUARD:'1',ASC_GH_WRITE_GUARD:'1'},evidenceDir:EVIDENCE}),null,c);
 }
 assert.equal(decide('gh pr merge 12 --admin')?.decision,'deny');
 assert.equal(toolDecision(call(`gh pr merge 13 --admin --match-head-commit ${H}`),{env:{ASC_MERGE_GUARD:'1',ASC_GH_WRITE_GUARD:'1'},evidenceDir:EVIDENCE})?.decision,'deny','no passed merge-check of PR 13');
});

// #2640 (step 2): given gh whose command or subcommand the input of xargs or a command substitution fills (it may be
// gh pr merge), when the merge guard decides, then it refuses it with the way to write the subcommand directly; the same
// words read by both guards (operationChosen). git and gh calls whose operation is written are not merges here.
test('#2640 step 2: gh whose subcommand xargs or a substitution fills is refused as a merge not read; ASC_MERGE_GUARD=0 drops it',()=>{
 const wrong=[];
 for(const r of OPERATION_ROWS){const got=decide(r.command)?.decision??'pass';if(got!==r.merge)wrong.push(`${got}, expected ${r.merge}: ${r.command}`);}
 assert.deepEqual(wrong,[]);
 const d=decide('echo pr | xargs -I{} gh {} merge 1');
 assert.match(d.reason,/実行時に決まり、`gh pr merge`になり得る/);assert.match(d.reason,/subcommandとその前のoptionは字句で直接書く/);
 assert.deepEqual(mergeCalls('cat f | xargs gh'),[{head:'chosen'}]);
 assert.deepEqual(mergeCalls('git "$(echo push)" --force origin main'),[]);
 assert.equal(decide('gh "$(echo pr)" merge 1',{ASC_MERGE_GUARD:'0'}),null);
 // the merge guard refuses it; without the merge guard nothing does (#2681: the external-change guard no longer refuses)
 assert.equal(toolDecision(call('echo pr | xargs -I{} gh {} merge 1'),{env:{ASC_MERGE_GUARD:'1',ASC_GH_WRITE_GUARD:'1'}})?.decision,'deny');
 assert.equal(toolDecision(call('echo pr | xargs -I{} gh {} merge 1'),{env:{ASC_MERGE_GUARD:'0'}}),null);
});

// #2640 (step 2; PR #2679 comment 8135628623): given gh run by find -exec, fd -x, parallel or env -S, or gh with a variable
// before its operation or in its place, when the merge guard decides, then it reads the merge itself and refuses one that is
// not bound or not read.
test('#2640 step 2: the merge guard reads gh in find -exec, fd -x, parallel and env -S, and a variable before the operation, by itself',()=>{
 for(const c of ['find . -name x -exec gh pr merge 1 \\;','echo 1 | parallel gh pr merge {}',"parallel 'gh pr merge {}' ::: 1",'fd x -x gh pr merge',"env -S 'gh pr merge 1'",
  'find . -name x -exec sh -c "gh pr merge 1" \\;','echo pr | parallel gh {} merge 1','fd x -X gh','find . -exec gh {} \\;','gh "$X" pr merge 1','gh pr "$X" 1','gh $X pr merge 1','gh "$X" merge 1','gh "$X" "$Y" 1',
  // new initial review M1: "$@" and "${a[@]}" give a word per item (pr merge 1)
  'a=(pr merge 1); gh "${a[@]}"','set -- pr merge 1; gh "$@"','gh -R o/r "${a[@]}"','gh "${@:1}"',
  // re-check N3: a '…' or $'…' in a quoted ${…} is a pair (bash 3.2 and 5.2), so the word ends at the " after its } and
  // the gh pr merge after it is a command, not hidden in one word up to a } in the comment
  `echo "\${X:-$'"'}"; gh pr merge 1 # }"`,`echo "\${X:-'"'}"; gh pr merge 1 # }"`,`echo "\${X#'"'}"; gh pr merge 1 # }"`,
  // re-check N4: zsh, dash and POSIX-mode bash read that ' as a character; the two readings end the word elsewhere
  `echo "\${X:-'}"; gh pr merge 1; echo "'}"`,`echo "\${X:-$'}"; gh pr merge 1; echo "'}"`,
  // CodeRabbit (PR #2679): a launcher before gh, also in find -exec and fd -x (launchReadings); "$@" and "${a[@]}" as a
  // root option's value (a word per item); parallel past the bound of reading, gh among its words; an xargs that find
  // runs appends its input to gh; a bare { in a quoted ${…} is a character
  'setsid gh pr merge 1','stdbuf -o0 gh pr merge 1','mise exec -- gh pr merge 1','find . -exec setsid gh pr merge 1 \\;','fd x -x setsid gh pr merge 1',
  'set -- o/r pr merge 1; gh -R "$@"','a=(o/r pr merge 1); gh --repo="${a[@]}"',
  'parallel '+Array.from({length:16},(_,i)=>`--env V${i}`).join(' ')+' gh < tasks',
  "printf 'pr merge 1\\n' | find . -maxdepth 0 -exec xargs gh \\;",'find . -exec xargs gh pr \\;',
  'echo "${X:-{}"; gh pr merge 1 # }"']){
  assert.equal(decide(c)?.decision,'deny',c);
  assert.equal(toolDecision(call(c),{env:{ASC_MERGE_GUARD:'1',ASC_GH_WRITE_GUARD:'1'}})?.decision,'deny',c);
 }
 assert.match(decide('gh "$X" pr merge 1').reason,/変数で実行時に決まり/);
 // a literal merge there is bound as one written directly: read as gh pr merge (its HEAD and evidence)
 assert.deepEqual(mergeCalls('find . -name x -exec gh pr merge 1 \\;'),[{head:'missing'}]);
 for(const c of ['find . -name x -exec gh pr view {} \\;','fd x -x git push','gh -R "$REPO" pr view 1','git "$X" push --force origin main',
  // a quoted variable that no reading makes gh pr merge (S=pr gives gh pr view; an option or its value: no merge)
  'gh "$S" view 12','gh "$S" sync','gh -H "$H" api repos/o/r/issues','gh "$*" view 12','gh "${a[*]}" view 12',
  // new initial review M2: a "…" in a quoted ${…} is one word
  'gh -R "${R:-"$(echo o/r)"}" pr view 1',"gh -R \"${X:-'}'}\" pr view 1"])assert.equal(decide(c),null,c);
 // the two readings ending the word elsewhere is its own reason (merge.dialect), N3's form and N4's
 // new initial review 007 M1: also a gh that may be gh pr merge without the word merge (xargs gh, gh $S, gh pr "$M");
 // re-check 1 N5: every such word, once the entry check matched (coordinator's decision on PR #2679)
 for(const c of [`echo "\${X:-'}"; gh pr merge 1; echo "'}"`,`echo "\${X:-$'"'}"; gh pr merge 1 # }"`,`echo "\${X:-'}"; cat f | xargs gh; echo "'}"`,
  `echo "\${X:-'}"; gh $S 1; echo "'}"`,`echo "\${X:-'}"; gh pr "$M" 1; echo "'}"`,
  // re-check 1 N5: a gh that only the other reading makes (g\h, "g"h); and with no gh at all: nothing after it is read
  `echo "\${X:-'}"; g\\h pr merge 1; echo "'}"`,`echo "\${X:-'}"; "g"h pr merge 1; echo "'}"`,
  // #2700 review M1: after the form's own $', an ANSI-C gh (paired wrongly by one reading)
  `echo "\${X:-$'}"; g$'h' pr merge 1; echo "'}"`,`echo "\${X:-$'}"; $'\\147\\150' pr merge 1; echo "'}"`]){
  assert.deepEqual(decide(c)?.kinds,['merge.dialect'],c);
  assert.equal(toolDecision(call(c),{env:{ASC_MERGE_GUARD:'1',ASC_GH_WRITE_GUARD:'1'}})?.decision,'deny',c);
 }
 // #2700: with no gh in the text (quotes and backslashes removed) it holds no merge: the merge guard gives no merge's
 // refusal (nor its rules), and #2681: the hook does not refuse the form for that alone (shell.dialect is gone)
 for(const c of [`echo "\${X:-'}"; ls; echo "'}"`,`echo "\${X:-'}"`]){
  assert.equal(decide(c),null,c);assert.deepEqual(mergeCalls(c),[],c);
  assert.equal(toolDecision(call(c),{env:{ASC_MERGE_GUARD:'1',ASC_GH_WRITE_GUARD:'1'}}),null,c);
 }
});

test('ASC_MERGE_GUARD=0 turns it off; other tools and non-strings pass, exceptions give no decision',()=>{
 for(const v of ['0','off','false','no']){assert.equal(decide('gh pr merge 12',{ASC_MERGE_GUARD:v}),null,v);assert.equal(mergeGuidance(call('gh pr merge 12'),{env:{ASC_MERGE_GUARD:v}}),'',v);}
 assert.equal(decide('gh pr merge 12',{ASC_MERGE_GUARD:'1',ASC_GH_WRITE_GUARD:'1'})?.decision,'deny');
 assert.equal(mergeDecision({tool_name:'Edit',tool_input:{command:'gh pr merge 1'}},{env:{ASC_MERGE_GUARD:'1',ASC_GH_WRITE_GUARD:'1'}}),null);
 assert.equal(mergeDecision({tool_name:'Bash',tool_input:{command:42}},{env:{ASC_MERGE_GUARD:'1',ASC_GH_WRITE_GUARD:'1'}}),null);
 assert.equal(mergeDecision(null,{env:{ASC_MERGE_GUARD:'1',ASC_GH_WRITE_GUARD:'1'}}),null);
 const broken={tool_name:'Bash',session_id:'s',get tool_input(){throw Error('broken input');}};
 assert.equal(toolDecision(broken,{env:{ASC_MERGE_GUARD:'1',ASC_GH_WRITE_GUARD:'1'}}),null);
});

test('the merge sections are whole, under the cap, and given with every merge',()=>{
 for(const s of MERGE_SECTIONS)assert(guidanceOf(s),`${s.file}#${s.heading}`);
 const text=mergeGuidance(call(`gh pr merge 12 --match-head-commit ${H}`),{env:{ASC_MERGE_GUARD:'1',ASC_GH_WRITE_GUARD:'1'}});
 for(const s of MERGE_SECTIONS)assert(text.includes(`${s.file}#${s.heading}`),s.heading);
 assert.match(text,/--match-head-commit/);assert.match(text,/merge-check/);
 assert.equal(mergeGuidance(call('gh pr view 12'),{env:{ASC_MERGE_GUARD:'1',ASC_GH_WRITE_GUARD:'1'}}),'');
});

test('hook: a deny gives the decision alone; a passing merge, --admin too, carries the sections each time',t=>{
 assert.ok(DECISIONS.includes(mergeDecision));
 // #2681: the external-change guard only reads (no decision of its own)
 assert.ok(!DECISIONS.includes(externalChangeDecision));
 const dir=tempDir('asc-merge-guard-');t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const o={stateDir:path.join(dir,'state'),decision:{env:{ASC_MERGE_GUARD:'1',ASC_GH_WRITE_GUARD:'1'},evidenceDir:EVIDENCE}};
 const out=c=>JSON.parse(preToolUse(call(c),o)).hookSpecificOutput;
 const denied=out('gh pr merge 12 --merge');
 assert.deepEqual(Object.keys(denied),['hookEventName','permissionDecision','permissionDecisionReason']);assert.equal(denied.permissionDecision,'deny');
 for(const c of [`gh pr merge 12 --merge --match-head-commit ${H}`,`gh pr merge 12 --admin --match-head-commit ${H}`])for(let i=0;i<2;i++){
  const passed=out(c);
  assert.equal(passed.permissionDecision,undefined,c);assert.match(passed.additionalContext,/許可されたmergeの実行/,c);
 }
 // In a command that also writes code, the merge sections come first and the edit guidance is kept.
 const both=out(`echo x > src/a.mjs && gh pr merge 12 --match-head-commit ${H}`).additionalContext;
 assert(both.indexOf('許可されたmergeの直前')<both.indexOf('変更前の確認'),'merge sections first');
 // Off: exactly the guidance as before.
 const off={stateDir:path.join(dir,'off'),decision:{env:{ASC_MERGE_GUARD:'0'}}},ref={stateDir:path.join(dir,'ref')};
 const c=`gh pr merge 12 --merge && echo x > src/a.mjs`;
 // #2179: the merge-grant rule (its own once-per-session delivery, not this switch's) is used up first.
 preToolUse(call('gh pr view 12','o'),off);
 assert.equal(preToolUse(call(c,'o'),off),editContext(call(c,'o'),ref).output);
});

// The moments of a PR creation and of a host-session launch: sections only, never a decision.
const sources=text=>[...text.matchAll(/^ASCの案内（(.+?)。(?:PRの作成|`host-session`の起動)/gm)].map(m=>m[1]);
const id=s=>guidanceOf(s).source;
const [RECORD,CRITERIA]=SUBMIT_SECTIONS.map(id);
test('a PR creation gets the record and the criteria each time; ready, a dry run and other commands get none',()=>{
 const g=c=>sources(submitGuidance(call(c),{env:{ASC_MERGE_GUARD:'1',ASC_GH_WRITE_GUARD:'1'}}));
 for(const c of ['gh pr create --draft -t x -b y','gh -R o/r pr create -d --fill','env A=1 gh pr new --draft=true','bash -c "gh pr create --draft --fill"',
  'gh pr create -t x -b y','gh pr create --draft=0 --fill','git push -u origin HEAD && gh pr create --fill','gh pr create --title --help -b y',
  'gh pr create --recover --dry-run -b y','gh pr create --dry-run=false --fill'])assert.deepEqual(g(c),[RECORD,CRITERIA],c);
 // Not a creation: ready (the record came with create), a dry run, other gh commands, help, quoted text, a title.
 for(const c of ['gh pr ready 12','gh pr ready','gh pr view 12','gh pr edit 1 -t create','gh pr create --help','gh pr create --dry-run --fill',
  'echo "gh pr create"','gh issue create -t x','gh pr merge 1 -t create',`gh pr list --search create`])assert.deepEqual(g(c),[],c);
 for(const v of ['0','off','FALSE','no'])assert.equal(submitGuidance(call('gh pr create --fill'),{env:{ASC_SUBMIT_GUIDANCE:v}}),'',v);
 assert.equal(submitGuidance({tool_name:'Edit',tool_input:{command:'gh pr create'}},{env:{ASC_MERGE_GUARD:'1',ASC_GH_WRITE_GUARD:'1'}}),'');
 assert.equal(submitGuidance(null,{env:{ASC_MERGE_GUARD:'1',ASC_GH_WRITE_GUARD:'1'}}),'');
 assert.equal(mergeDecision(call('gh pr create --fill'),{env:{ASC_MERGE_GUARD:'1',ASC_GH_WRITE_GUARD:'1'}}),null,'never a decision');
 // The Draft rule is not given (it stays in the entry): only these two sections.
 assert.deepEqual(SUBMIT_SECTIONS.map(s=>s.id),['submit-record','submit-criteria']);
 // The criteria section is the first paragraph only: the observation outside the repository is its own section.
 assert.doesNotMatch(guidanceOf(SUBMIT_SECTIONS[1]).text,/repositoryの外で動くもの/);
});

// #2179 (v0.5.417, 18 trials): the launch sections (the request block, the routes, the model paragraph; about 3.4k tokens
// with the model-selection rule) reached the model with the review's result, and no parent launched again after them. The
// request points are in risk-check's `review` (before the launch), the routes come with a failed launch (the CLI's own
// output), and the model paragraph comes only with a launch that names a model.
const named=c=>c.replace(/host-session (claude|codex)/,'host-session $1 --model m');
test('a host-session launch that names a model gets the model paragraph once; a plain launch gets no section (#2179)',()=>{
 const g=(c,once)=>sources(reviewLaunchGuidance(call(c),{env:{ASC_MERGE_GUARD:'1',ASC_GH_WRITE_GUARD:'1'},once}));
 const want=REVIEW_LAUNCH_SECTIONS.map(id);
 assert.deepEqual(REVIEW_LAUNCH_SECTIONS.map(s=>s.id),['review-model']);
 for(const c of ["node .agent-skill-chain/bin/asc.mjs host-session claude /w --name '1 review' --prompt-file p --output-dir o --diff-base main",
  'node bin/asc-v05.mjs host-session codex /w','nohup node --no-warnings /p/bin/asc-v05.mjs host-session claude /w &','npx agent-skill-chain host-session claude /w',
  'pnpm exec asc-v05 host-session codex /w','npm exec agent-skill-chain host-session claude /w','npm exec --yes -- agent-skill-chain host-session claude /w',
  'node --import tsx bin/asc-v05.mjs host-session claude /w','node --import=tsx bin/asc-v05.mjs host-session claude /w',
  'npm exec --package agent-skill-chain -- asc-v05 host-session claude /w','npm exec --package=agent-skill-chain -- asc-v05 host-session claude /w',
  'npm x asc-v05 host-session codex /w','npm exec asc-v05 --yes -- host-session claude /w','npm exec agent-skill-chain -- host-session claude /w','npx -p agent-skill-chain asc-v05 host-session claude /w','cd /w && asc-v05 host-session claude .','bash -c "node bin/asc.mjs host-session claude ."']){assert.deepEqual(g(named(c)),want,c);assert.deepEqual(g(c),[],`no --model: ${c}`);}
 // The --model of another command, or after the subagent's --complete, is not a launch that names a model.
 for(const c of ['node bin/asc.mjs host-session claude /w && claude --model m -p x','node bin/asc.mjs host-session claude-subagent --complete /o --agent-id a'])assert.deepEqual(g(c),[],c);
 for(const c of ['node bin/asc-v05.mjs host-session --help','node bin/asc-v05.mjs host-session claude /w --model m --help','node bin/asc-v05.mjs start /w','echo host-session','grep host-session src/a.mjs','node scripts/host-session.mjs claude',
  'npm exec other-tool host-session','npm install agent-skill-chain host-session','claude -p -n "自動: x" hi',
  // After a `--` before the bin (and through npx, which adds one), npm passes a later `--` to the bin: the CLI's
  // command is then `--`, not host-session.
  'npm exec --yes -- agent-skill-chain -- host-session claude /w','npx agent-skill-chain -- host-session claude /w'])assert.deepEqual(g(c),[],c);
 // once(id) false: the paragraph was given already in this session.
 assert.deepEqual(g('node bin/asc.mjs host-session claude . --model m',()=>false),[]);
 assert.deepEqual(REVIEW_LAUNCH_SECTIONS.filter(s=>s.once).map(s=>s.id),['review-model']);
 // #2260: the model paragraph only: ASC decides the model (opus for Claude Code), Codex needs --model, and route 2 uses route 1's model.
 const model=guidanceOf(REVIEW_LAUNCH_SECTIONS.find(s=>s.id==='review-model')).text;
 assert.match(model,/^独立レビューのモデルはASCが決める。Claude Codeでは`--model`を付けず、ASCが`opus`を使う/);assert.match(model,/Codexの.*`--model`が要る/);assert.doesNotMatch(model,/review-model\.json/);assert.match(model,/経路2のAgentツールの`model`は経路1の`status\.json`の`model`にする/);assert.doesNotMatch(model,/配布パッケージ/);
 for(const v of ['0','off','false','No'])assert.equal(reviewLaunchGuidance(call('node bin/asc.mjs host-session claude . --model m'),{env:{ASC_REVIEW_GUIDANCE:v}}),'',v);
 assert.equal(reviewLaunchGuidance(call('node bin/asc.mjs host-session claude . --model m'),{env:{ASC_SUBMIT_GUIDANCE:'0',ASC_MERGE_GUARD:'0'}}).length>0,true,'switched separately');
 // The model-selection rule (once per session) comes with an Agent launch and with a host-session launch that names a
 // model; a plain host-session launch (ASC decides the model) gets none and leaves the rule for the next Agent launch.
 const stateDir=tempDir('asc-model-rule-');
 try{
  const full=(input,sid)=>{const out=preToolUse({session_id:sid,cwd:'/r/repo',...input},{stateDir,decision:{env:{ASC_MERGE_GUARD:'1',ASC_GH_WRITE_GUARD:'1'},evidenceDir:EVIDENCE}});return out?JSON.parse(out).hookSpecificOutput:{};};
  const hook=(input,sid)=>full(input,sid).additionalContext??'';
  const RULE='coordination.md#サブエージェントのモデル選択',bashCall=command=>({tool_name:'Bash',tool_input:{command}}),agent={tool_name:'Agent',tool_input:{subagent_type:'general-purpose',prompt:'x',model:'opus'}};
  assert.equal(hook(bashCall('node bin/asc.mjs host-session claude /w --name x --prompt-file p --diff-base main'),'m1'),'','a plain launch: no context at all');
  // #2681: the rule is not a refusal; it comes in the additionalContext of the first launch, once per session.
  const first=full(agent,'m1');
  assert.equal(first.permissionDecision,undefined);assert(first.additionalContext.includes(RULE),'the rule was not used up by the plain launch');
  const named=bashCall('node bin/asc.mjs host-session codex /w --name x --model m --prompt-file p');
  const withModel=full(named,'m2');
  assert.equal(withModel.permissionDecision,undefined);
  assert(withModel.additionalContext.includes(RULE)&&withModel.additionalContext.includes('独立レビューのモデルはASCが決める'),'a launch that names a model gets the rule and the model paragraph');
  assert(!hook(named,'m2').includes(RULE),'the rule once');
  assert(!hook(agent,'m2').includes(RULE)&&full(agent,'m2').permissionDecision===undefined,'once per session');
 }finally{fs.rmSync(stateDir,{recursive:true,force:true});}
});

// #2224: 1 of 20 v0.5.408 trials launched with the CLI path in a variable (`A=…/asc.mjs; node $A host-session …`) and got
// none of the launch sections. A path assigned as fixed text by an earlier command of the same Bash input is resolved; a
// substitution, a variable from outside, a prefix assignment of the same command and a quoted or escaped `$` are not.
test('#2224: a CLI path assigned earlier in the same command is read; what the shell would not give that path is not',t=>{
 const g=c=>sources(reviewLaunchGuidance(call(c),{env:{ASC_MERGE_GUARD:'1',ASC_GH_WRITE_GUARD:'1'}}));
 const want=REVIEW_LAUNCH_SECTIONS.map(id);
 for(const c of ['A=/p/.agent-skill-chain/bin/asc.mjs; node $A host-session claude /w --name x',
  'ASC=/p/.agent-skill-chain/bin/asc.mjs; node "$ASC" host-session claude /w',
  "A='/p/bin/asc-v05.mjs' && node ${A} host-session claude /w",'A="/p/bin/asc-v05.mjs"\nnode "${A}" host-session codex /w',
  'export A=/p/.agent-skill-chain/bin/asc.mjs; node $A host-session claude /w','A=/x/other.mjs; A=/p/bin/asc.mjs; node $A host-session claude /w',
  "A='/p/my dir/asc.mjs'; node \"$A\" host-session claude /w",
  // The risk-check template: the path is written out, the variable is only the output directory (read before too).
  'D=$(mktemp -d) && node /p/.agent-skill-chain/bin/asc.mjs host-session claude /w --prompt-file "$D/request.md" --output-dir "$D/review"'])assert.deepEqual(g(named(c)),want,c);
 for(const c of ['node $A host-session claude /w','A=$(command -v asc.mjs); node $A host-session claude /w',"A=\"$HOME/asc.mjs\"; node $A host-session claude /w",
  'A=/p/bin/asc.mjs node $A host-session claude /w',"A=/p/bin/asc.mjs; node '$A' host-session claude /w",'A=/p/bin/asc.mjs; node \\$A host-session claude /w',
  'A=/p/bin/asc.mjs; node "\\$A" host-session claude /w','A=/p/bin/asc.mjs; A=$(x); node $A host-session claude /w','A=/p/bin/asc.mjs; unset A; node $A host-session claude /w',
  '(A=/p/bin/asc.mjs); node $A host-session claude /w',"A='/p/my dir/asc.mjs'; node $A host-session claude /w",'A=/p/bin/other.mjs; node $A host-session claude /w',
  'A=/p/bin/asc.mjs; node $A host-session --help','A=/p/bin/asc.mjs; node $A start /w','A=/p/bin/asc.mjs; echo $A host-session'])assert.deepEqual(g(named(c)),[],c);
 // The same reading gives the model-selection rule and the step blocks of the ASC CLI's other calls.
 assert.notEqual(modelGuidance(call('A=/p/bin/asc.mjs; node $A host-session claude /w --model m'),{env:{ASC_MERGE_GUARD:'1',ASC_GH_WRITE_GUARD:'1'}}),'');
 assert.equal(modelGuidance(call('A=/p/bin/asc.mjs; node $A host-session claude /w'),{env:{ASC_MERGE_GUARD:'1',ASC_GH_WRITE_GUARD:'1'}}),'','#2179: ASC decides the model of a plain launch');
 const [VERIFY,CI]=STEP_SECTIONS.map(s=>guidanceOf(s));
 assert(stepGuidance(call('W=/p/bin/asc-v05.mjs; node $W worktree-verify /w main /o.json'),{env:{ASC_MERGE_GUARD:'1',ASC_GH_WRITE_GUARD:'1'}}).includes(VERIFY.text));
 assert(stepGuidance(call('M=/p/.agent-skill-chain/bin/asc.mjs\nnode "$M" merge-check /w 12 --head abc'),{env:{ASC_MERGE_GUARD:'1',ASC_GH_WRITE_GUARD:'1'}}).includes(CI.text));
 assert.notEqual(grantGuidance(call('M=/p/bin/asc.mjs; node $M merge-check /w 12 --head abc'),{env:{ASC_MERGE_GUARD:'1',ASC_GH_WRITE_GUARD:'1'}}),'');
 // Through the hook entry, with no decision.
 const dir=tempDir('asc-launch-var-');t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 // #2681: the first launch that names a model is not refused; it gets the model-selection rule with the sections.
 const hook=JSON.parse(preToolUse(call('A=/p/.agent-skill-chain/bin/asc.mjs; node $A host-session claude /w --model m','v'),{stateDir:dir,decision:{env:{ASC_MERGE_GUARD:'1',ASC_GH_WRITE_GUARD:'1'},evidenceDir:EVIDENCE}})).hookSpecificOutput;
 assert.equal(hook.permissionDecision,undefined);assert(hook.additionalContext.includes('独立レビューのモデルはASCが決める'));
 // Decisions are read as before: a merge in such a command is decided exactly as without the assignment.
 for(const c of ['gh pr merge 12 --merge',`gh pr merge 12 --admin --match-head-commit ${H}`,`gh pr merge 12 --match-head-commit ${H}`])
  assert.deepEqual(decide(`A=/p/bin/asc.mjs; node $A host-session claude /w && ${c}`),decide(`node /p/bin/asc.mjs host-session claude /w && ${c}`),c);
});

test('ascArgs gives the words the ASC CLI receives (npm 10.5 measured forms)',()=>{
 const got=c=>{const v=c.split(' '),a=ascArgs(v);return a&&a.map(i=>v[i]);};
 const cases=[
  ['npm exec asc-v05 --yes -- start .',['start','.']],
  ['npm exec asc-v05 --loglevel silent -- host-session claude /w',['host-session','claude','/w']],
  ['npm exec asc-v05 start . --path src/a.ts',['start','.','src/a.ts']],
  ['npm exec asc-v05 -- start . --path src/a.ts',['start','.','--path','src/a.ts']],
  ['npm exec -- asc-v05 start . --path src/a.ts',['start','.','--path','src/a.ts']],
  ['npm exec -- asc-v05 -- start .',['--','start','.']],
  ['npx asc-v05 start . --path src/a.ts',['start','.','--path','src/a.ts']],
  ['npx asc-v05 -- start .',['--','start','.']],
  ['node bin/asc-v05.mjs start . --path src/a.ts',['start','.','--path','src/a.ts']],
  ['npm exec other start .',null],
 ];
 for(const [c,want] of cases)assert.deepEqual(got(c),want,c);
});

test('the submission and review sections are whole blocks under the cap',()=>{
 for(const s of [...SUBMIT_SECTIONS,...REVIEW_LAUNCH_SECTIONS]){const g=guidanceOf(s);assert(g,s.id);assert(Buffer.byteLength(g.text)<=GUIDANCE_MAX_BYTES,s.id);}
 // The request block of review-request.md is still one block by its lead (the parent reads it there when it needs the
 // whole; its points come with risk-check's `review`, test_risk_check).
 const request=guidanceOf({file:'skills/asc/references/review-request.md',heading:'依頼文と提出',lead:'依頼文には次を含める。'}).text;
 for(const item of ['**手順**','**要求**','**対象**','**独立確認**'])assert(request.includes(`- ${item}`),item);
 assert.doesNotMatch(request,/独立性はContextで確保し/,'the next paragraph is not given');
 // blockText: one block by its lead, a paragraph with the list right after it, a list item alone; none or two give null.
 const md='a para\n\nlead one\n\n- x\n- y\n\nafter\n\nplain\n\n1. **item** text\n   - **sub** z\n2. twice\n\ntwice';
 assert.equal(blockText(md,'lead one'),'lead one\n- x\n- y');
 assert.equal(blockText(md,'**sub**'),'- **sub** z');
 assert.equal(blockText(md,'after'),'after');
 assert.equal(blockText(md,'missing'),null);assert.equal(blockText(md,'twice'),null);
 // A list item with what is indented below it; a code fence kept whole (its blank and list-like lines are code, never a
 // lead); an open fence gives null rather than a part.
 assert.equal(blockText(md,'**item**'),'1. **item** text\n   - **sub** z');
 const fenced='intro:\n\n```sh\n- not an item\n\nlead x\n```\n\nnext';
 assert.equal(blockText(fenced,'intro'),'intro:\n```sh\n- not an item\n\nlead x\n```');
 assert.equal(blockText(fenced,'lead x'),null);assert.equal(blockText(fenced,'next'),'next');
 assert.equal(blockText('a\n\n```\nopen','a'),null);
 // verbatim: the source lines as written (blank lines, indent, fences kept), always a part of the text.
 const vmd='intro\n\n- x\n\n  more\n- y\n\nlast\n\n```sh\na\n\nb\n```\nafter';
 for(const lead of ['intro','x','last','after'])assert(vmd.includes(blockText(vmd,lead,{verbatim:true})),lead);
 assert.equal(blockText(vmd,'intro',{verbatim:true}),'intro\n\n- x\n\n  more\n- y');
 assert.equal(blockText(vmd,'last',{verbatim:true}),'last\n\n```sh\na\n\nb\n```');
 assert.equal(blockText('a\n\n```\nopen','a',{verbatim:true}),null);
 // A fence closes only on a line of the same character, at least as long, with nothing after it.
 assert.equal(blockText('intro:\n\n````md\n```js\nx\n```\n````\n\nnext','intro'),'intro:\n````md\n```js\nx\n```\n````');
 assert.equal(blockText('intro:\n\n~~~\n```\n~~~~~\n\nnext','intro'),'intro:\n~~~\n```\n~~~~~');
 assert.equal(blockText('a\n\n````\n```\n``` x','a'),null);
 assert.equal(blockText('- top\n  - child\n\n    more\n- other','top'),'- top\n  - child\n\n    more');
});

test('hook: creation and launch sections join the edit guidance; the model paragraph once per session',t=>{
 const dir=tempDir('asc-submit-guidance-');t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const o={stateDir:path.join(dir,'state'),decision:{env:{ASC_MERGE_GUARD:'1',ASC_GH_WRITE_GUARD:'1'},evidenceDir:EVIDENCE}};
 // #2179 (owner decision 2026-12-15): these sessions were shown the merge and model rules already (a first merge or
 // launch is refused once with them: test/test_rule_gate.mjs); what is tested here is the guidance of the calls after.
 for(const sid of ['s','fresh','other']){
  preToolUse({...call('gh pr view 12'),session_id:sid},o);
  preToolUse({session_id:sid,cwd:'/w',tool_name:'Agent',tool_input:{subagent_type:'general-purpose',model:'m',prompt:'synthetic'}},o);
 }
 const out=c=>JSON.parse(preToolUse(call(c),o)).hookSpecificOutput;
 const context=text=>text?JSON.parse(text).hookSpecificOutput.additionalContext??'':'';
 for(let i=0;i<2;i++){const h=out('gh pr create --draft --fill');assert.equal(h.permissionDecision,undefined);assert(h.additionalContext.includes(RECORD));}
 const launch='node bin/asc.mjs host-session claude . --model m',MODEL='独立レビューのモデルはASCが決める';
 assert(out(launch).additionalContext.includes(MODEL));
 assert(!context(preToolUse(call(launch),o)).includes(MODEL),'the model paragraph once per session');
 // #2179: no section comes with every launch any more (the routes come with a failed launch, from the CLI).
 assert(!context(preToolUse(call(launch),o)).includes('独立レビューの経路を選ぶ')&&!context(preToolUse({...call(launch),session_id:'fresh'},o)).includes('依頼文には次を含める。'));
 // Another session gets the paragraph again.
 assert(JSON.parse(preToolUse({...call(launch),session_id:'other'},o)).hookSpecificOutput.additionalContext.includes(MODEL));
 // Off: exactly the guidance as before.
 const off={stateDir:path.join(dir,'off'),decision:{env:{ASC_SUBMIT_GUIDANCE:'0'}}},ref={stateDir:path.join(dir,'ref')};
 const c='gh pr create --draft -t x -b y';
 // #2179: the merge-grant rule (its own once-per-session delivery, not this switch's) is used up first.
 preToolUse(call('gh pr view 12','o'),off);
 assert.equal(preToolUse(call(c,'o'),off),editContext(call(c,'o'),ref).output);
 // An error in one guidance gives none of it and no failure.
 // #2179: the merge-grant rule that cannot be read names the section to read instead (src/rule-delivery.mjs ruleText).
 const broken=preToolUse(call('gh pr create --fill','e'),{stateDir:path.join(dir,'e'),packageRoot:path.join(dir,'missing'),decision:{env:{ASC_MERGE_GUARD:'1',ASC_GH_WRITE_GUARD:'1'},evidenceDir:EVIDENCE}});
 assert(!broken.includes(RECORD)&&!broken.includes('permissionDecision'));
 assert.equal(JSON.parse(broken).hookSpecificOutput.additionalContext.replace(/^ASCの規則（[^\n]*\n/,'').replace(/^ASC: 次の段落を読めなかった。fileで読む: [^\n]*$/,''),'');
});

// #2179: the blocks the edit guidance leaves out of 実装と検証の実行 and テストを足すとき come with their own command,
// once per session (or subagent), verbatim, and never as a decision. Docker stays with the first change (review M1).
test('worktree-verify and a look at CI get their blocks once; other commands, help and quoted text get none',t=>{
 const dir=tempDir('asc-step-');t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 assert.deepEqual(STEP_SECTIONS.map(s=>s.id),['step-verify','step-ci']);
 const [VERIFY,CI]=STEP_SECTIONS.map(s=>guidanceOf(s));
 for(const g of [VERIFY,CI])assert(g&&g.text.length>20);
 assert.match(VERIFY.text,/^任意の `worktree-verify/);assert.match(CI.text,/^CIの遅さや費用が/);
 const has=(c,g)=>stepGuidance(call(c),{env:{ASC_MERGE_GUARD:'1',ASC_GH_WRITE_GUARD:'1'}}).includes(g.text);
 for(const c of ['node .agent-skill-chain/bin/asc.mjs worktree-verify /w main /o.json','node /p/bin/asc-v05.mjs worktree-verify /w main /o.json'])assert(has(c,VERIFY),c);
 for(const c of ['gh pr checks 12','gh pr checks 12 --watch','gh run watch 5','gh -R o/r run view 5 --log-failed','gh run list',
  'gh pr view 12 --json statusCheckRollup,headRefOid','node .agent-skill-chain/bin/asc.mjs merge-check /w 12 --head abc'])assert(has(c,CI),c);
 for(const c of ['docker compose up -d','echo gh run list','gh pr view 12','gh run --help','npm test','node bin/asc-v05.mjs worktree-create /r 1 fix a main','gh pr create -t checks -b run','node bin/asc-v05.mjs merge-check --help'])
  assert.equal(stepGuidance(call(c),{env:{ASC_MERGE_GUARD:'1',ASC_GH_WRITE_GUARD:'1'}}),'',c);
 for(const v of ['0','off'])assert.equal(stepGuidance(call('gh pr checks 1'),{env:{ASC_STEP_GUIDANCE:v}}),'',v);
 // Through the hook: once per session, with no decision; another session gets it again.
 const opts={stateDir:path.join(dir,'s')};
 const first=JSON.parse(preToolUse({...call('gh pr checks 1','d1'),cwd:'/w'},opts)).hookSpecificOutput;
 assert.equal(first.permissionDecision,undefined);assert(first.additionalContext.includes(CI.text));
 assert.equal(preToolUse({...call('gh run watch 2','d1'),cwd:'/w'},opts),'','once per session');
 assert(JSON.parse(preToolUse({...call('gh pr checks 1','d2'),cwd:'/w'},opts)).hookSpecificOutput.additionalContext.includes(CI.text));
});

test('#2277: remote reads can supply even a local rev-parse, and unparsed code requires a literal ID',()=>{
 const prefix='gh pr merge 1 --match-head-commit ',variable=prefix+'"${H:?}"';
 for(const code of ['git fetch origin pull/1/head && H=$(git rev-parse FETCH_HEAD)',
  "bash -O extglob <<<'git fetch origin'",
  "bash -oe pipefail <<<'git fetch'","bash -Oe extglob <<<'git fetch'","bash -oO pipefail extglob <<<'git fetch'",
  "bash -c -e 'git fetch'","bash -co pipefail 'git fetch'","bash --unknown value 'git fetch'",
  'git remote update && H=$(git rev-parse origin/main)','git remote show origin','git -C repo remote -v show origin',
  'git submodule update --remote','git submodule -q update --init --remote',
  'git -C repo pull && H=$(git rev-parse HEAD)','git -c x.y=z fetch && H=$(git rev-parse origin/main)',
  'H=$(echo $(echo $(echo $(gh pr view 1))))','echo $(echo $(echo $(echo $(printf local))))',
  'echo $(echo $(echo $(read H < <(git fetch))))',"echo $(echo $(echo $(sh -c 'git pull')))"]){
  const c=code+' && '+variable;
  assert.equal(decide(c)?.decision,'deny',c);
  assert.equal(mergeCalls(c)[0].head,'live',c);
  assert.equal(decide(code+' && '+prefix+H),null,code);
 }
 for(const code of ['git log -- fetch pull','echo "git fetch"','H=$(git rev-parse FETCH_HEAD)',
  'git remote show','git remote show -n origin','git remote -v','git submodule update','git submodule update -- --remote',
  "bash -oe pipefail script.sh <<<'git fetch'",
  'echo $(echo $(echo $(printf local)))',"echo $(echo $(echo $(echo '$(git fetch)')))"])
  assert.equal(decide(code+' && '+variable),null,code);
});

test('#2186 (review L1): a wrapper named by its path (/usr/bin/env, /usr/bin/sudo) is read as that wrapper',()=>{
 for(const c of ['/usr/bin/env gh pr merge 12 --merge','/usr/bin/sudo -u me gh pr merge 12','/usr/bin/env GH_TOKEN=x gh pr merge 12 --merge']){
  const d=decide(c);assert.equal(d?.decision,'deny',c);assert.match(d.reason,/--match-head-commit <確認済みの完全HEAD>/,c);
 }
 assert.equal(decide(`/usr/bin/env gh pr merge 12 --merge --match-head-commit ${H}`),null);
 // #2186 (B): env --chdir, --unset and --split-string take the next word, so the command after it is read
 for(const c of ['env --chdir /w gh pr merge 12 --merge','env --unset GH_TOKEN gh pr merge 12','env -C /w gh pr merge 12'])
  assert.equal(decide(c)?.decision,'deny',c);
 // a remote read through a path-named wrapper makes the variable binding live, as without the path
 const variable='gh pr merge 1 --match-head-commit "${H:?}"';
 for(const code of ['/usr/bin/env git fetch','git fetch']){
  const c=code+' && '+variable;
  assert.equal(decide(c)?.decision,'deny',c);
  assert.equal(mergeCalls(c)[0].head,'live',c);
 }
 assert.equal(decide('/usr/bin/env git log && '+variable),null);
 // the launch guidance of host-session through a path-named wrapper, as without the path (#2179: only a launch that
 // names --model gets it, so both sides are checked through the wrapper)
 const want=REVIEW_LAUNCH_SECTIONS.map(id);
 for(const c of ['/usr/bin/env node .agent-skill-chain/bin/asc.mjs host-session claude /w','env node .agent-skill-chain/bin/asc.mjs host-session claude /w']){
  assert.deepEqual(sources(reviewLaunchGuidance(call(c+' --model opus'),{env:{ASC_MERGE_GUARD:'1',ASC_GH_WRITE_GUARD:'1'}})),want,c);
  assert.deepEqual(sources(reviewLaunchGuidance(call(c),{env:{ASC_MERGE_GUARD:'1',ASC_GH_WRITE_GUARD:'1'}})),[],c);
 }
 assert.deepEqual(sources(reviewLaunchGuidance(call('/usr/bin/env node .agent-skill-chain/bin/asc.mjs start /w'),{env:{ASC_MERGE_GUARD:'1',ASC_GH_WRITE_GUARD:'1'}})),[]);
});

test('#2186 (review M1, property): other spellings of a wrapper option give the same merge decision',()=>{
 const forms=['env -C /w','env -iC /w','env -i -C /w','env -C/w','env --chdir /w','env --chdir=/w','env --chd /w','env -iu V','env --uns V',
  'sudo -u me','sudo -iu me','sudo --user me','sudo --user=me','sudo --us me','sudo -D /w','sudo -nD /w','sudo --chd /w',
  // an option that is not known may take the next word or not
  'sudo --frob me','env -Z me','nice --frob 5','xargs -Z me'];
 let n=0;
 for(const f of forms){
  for(const [c,want] of [[`${f} gh pr merge 12 --merge`,'deny'],[`${f} gh pr merge 12 --merge --match-head-commit ${H}`,null],[`${f} gh pr view 12 --merge`,null]]){
   assert.equal(decide(c)?.decision??null,want,c);n++;
  }
  const heads=mergeCalls(`${f} gh pr merge 12 --admin --match-head-commit ${H}`).map(m=>m.head);assert(heads.length&&heads.every(h=>h==='ok'),`${f}: ${heads}`);n++;
 }
 assert.equal(n,21*4);
 // too many readings of the wrappers' options are not read: refused, not passed
 assert.equal(decide(`env ${'--frob '.repeat(200)}gh pr merge 12 --merge --match-head-commit ${H}`)?.decision,'deny');
});

// #2330: nested code past the depth the guard reads (INNER_DEPTH, 3 levels) passed as no merge (null): 4 levels of $(…),
// eval or sh -c around gh pr merge, even a bound one, which then also skipped the check of merge-check's evidence. Code
// left unread that may hold gh … merge (quotes, backslashes and the $ of $'…' and $"…" removed) is refused (fail-closed).
test('#2330: a gh pr merge nested past the depth read is refused, in any form of nesting and spelling',()=>{
 const q=s=>"'"+s.replace(/'/g,"'\\''")+"'";
 const nest=(wrap,n,code)=>{for(let i=0;i<n;i++)code=wrap(code);return code;};
 const bq=(n,code)=>{for(let i=0;i<n;i++)code='echo `'+code.replace(/[\\`$]/g,c=>'\\'+c)+'`';return code;};
 const forms={
  subst:c=>`echo $(${c})`,eval:c=>`eval ${c}`,sh:c=>`sh -c ${q(c)}`,bash:c=>`bash -c ${q(c)}`,
  wrapped:c=>`env A=1 sudo -u me sh -c ${q(c)}`,process:c=>`cat <(${c})`,heredoc:c=>`bash <<'E'\n${c}\nE`,
 };
 const merges=['gh pr merge 12 --merge',`gh pr merge 12 --merge --match-head-commit ${H}`,'g"h" pr m$"erge" 12','g\\h pr $\'merge\' 12','gh pr merge 12 --help'];
 let n=0;
 for(const depth of [4,5]){
  const cases=[...Object.entries(forms).flatMap(([k,f])=>merges.map(m=>[`${k}${depth}`,nest(f,depth,m)])),
   ...merges.map(m=>[`backquote${depth}`,bq(depth,m)]),
   // a mixed chain: eval, sh -c, $(…) and backquotes
   [`mixed${depth}`,nest(c=>`eval ${q(`sh -c ${q(`echo $(${c})`)}`)}`,depth-2,'gh pr merge 12')]];
  for(const [k,c] of cases){
   const d=decide(c);
   assert.equal(d?.decision,'deny',`${k}: ${c}`);
   assert.match(d.reason,/入れ子.*読む深さ（3段）を超えて/,k);
   assert.doesNotMatch(d.reason,/undefined/,k);
   assert.deepEqual(mergeCalls(c).map(m=>m.head),['deep'],k);
   n++;
  }
 }
 assert.equal(n,2*(7*5+5+1));
 // the other side: deep code without gh … merge passes, and the decisions to 3 levels do not change (old-new)
 for(const depth of [4,5])for(const f of Object.values(forms))for(const c of ['echo ok','gh pr view 12','git merge main'])
  assert.equal(decide(nest(f,depth,c)),null,nest(f,depth,c));
 for(const f of Object.values(forms)){
  assert.match(decide(nest(f,3,'gh pr merge 12 --merge'))?.reason??'',/--match-head-commit <確認済みの完全HEAD>/,f(''));
  assert.equal(decide(nest(f,3,`gh pr merge 12 --merge --match-head-commit ${H}`)),null,f(''));
 }
 assert.match(decide(bq(3,'gh pr merge 12'))?.reason??'',/--match-head-commit <確認済みの完全HEAD>/);
});

// CodeRabbit (PR #2679): given codes that parallel runs one inside another (parallel parallel … gh pr view 1), when the
// merge guard reads them, then each code at a level is read once: linear-ish in the length, not a high power of it.
test('#2640 step 2: nested parallel codes are each read once by the merge guard',()=>{
 const once=n=>{const t=process.cpuUsage();mergeCalls('parallel '.repeat(n)+'gh pr view 1');const u=process.cpuUsage(t);return (u.user+u.system)/1000;};
 once(16);
 const a=Math.min(once(16),once(16)),b=Math.min(once(64),once(64));
 // four times the words: well under the 120 times (4198 ms against 34 ms) of reading each code again for each parent
 assert.ok(b<40*(a+5),`${a} ms, ${b} ms`);
 assert.deepEqual(mergeCalls('parallel '.repeat(64)+'gh pr view 1'),[]);
 // the launchers and readings that pass: no merge among them
 for(const c of ['setsid gh pr view 1','find . -exec xargs -I % gh pr view % \\;','find . -exec xargs gh pr view \\;','gh -R "$REPO" pr view 1','find . -name x -exec xargs git add \\;'])
  assert.deepEqual(mergeCalls(c),[],c);
});
