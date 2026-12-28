import {tempDir} from './helpers/temp-dir.mjs';
/**
 * #2678: a project exempts operations it judged safe (a check-only gh workflow run, git worktree remove --force under its
 * worktree directory) from the external-change ask, in .agent-skill-chain/external-change.json read at the merge target
 * (refs/remotes/origin/HEAD), never in the working tree or the branch in progress. The match is structural and exact;
 * any other form, an unreadable command and a malformed file keep the ask, and production changes and other deletions
 * cannot be named at all.
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {parseAllowConfig,exemptShape,matchEntry,strictlyInside,ALLOW_FILE,ALLOW_SCHEMA} from '../src/external-change-allow.mjs';
import {externalExemption} from '../src/external-change-allow-read.mjs';
import {toolDecision,startedCommandDecision,preToolUse} from '../src/edit-context.mjs';
import {externalChangeDecision} from '../src/external-change-guard.mjs';

const git=(cwd,...args)=>{const r=spawnSync('git',['-c','user.name=t','-c','user.email=t@e','-c','commit.gpgsign=false',...args],{cwd,encoding:'utf8'});assert.equal(r.status,0,r.stderr);return r.stdout.trim();};
const CHECK={operation:'gh workflow run',workflow:'check.yml',reason:'検査だけを流す'};
const REMOVE={operation:'git worktree remove --force',under:'.worktrees',irreversible:true,reason:'ASCのworktreeを片付ける'};
const file=allow=>JSON.stringify({schemaVersion:ALLOW_SCHEMA,allow},null,1);
// A repository whose merge target (origin/HEAD → origin/main) holds `target` as the file (undefined: no file), and whose
// working tree and branch HEAD may hold another (`branch`, committed after the merge target; `tree`, not committed).
const BARE=new Map();
function repo({target,branch,tree,remotes=['origin'],originHead=true}={}){
 const dir=tempDir('asc-2678-');
 git(dir,'init','-q','-b','main');
 fs.mkdirSync(path.join(dir,'.agent-skill-chain'),{recursive:true});
 fs.writeFileSync(path.join(dir,'README.md'),'x\n');
 if(target!==undefined)fs.writeFileSync(path.join(dir,ALLOW_FILE),target);
 git(dir,'add','-A');git(dir,'commit','-q','-m','base');
 // origin is a local bare repository whose default branch is main; another remote is never reached
 const bare=tempDir('asc-2678-origin-');git(bare,'init','-q','--bare','-b','main');
 for(const r of remotes)git(dir,'remote','add',r,r==='origin'?bare:`https://example.invalid/${r}/repo.git`);
 git(dir,'push','-q','origin','main');git(dir,'fetch','-q','origin');
 // a recent fetch may create origin/HEAD itself (remote.origin.followRemoteHEAD)
 git(dir,'remote','set-head','origin',originHead?'main':'-d');
 git(dir,'switch','-q','-c','feature/x');
 if(branch!==undefined){fs.writeFileSync(path.join(dir,ALLOW_FILE),branch);git(dir,'add','-A');git(dir,'commit','-q','-m','branch');}
 if(tree!==undefined)fs.writeFileSync(path.join(dir,ALLOW_FILE),tree);
 fs.mkdirSync(path.join(dir,'.worktrees','a'),{recursive:true});
 BARE.set(dir,bare);
 return dir;
}
const ENV={HOME:'/nonexistent-home'};
// What the hook decides (the same reader as preToolUse), and the decision of the external-change guard alone
const hook=(cwd,command,env=ENV,tool_name='Bash')=>toolDecision({tool_name,cwd,tool_input:{command}},{env,exemptions:externalExemption});
const asked=d=>d?.decision==='ask'&&/外部変更の確認/.test(d.reason);
const guardOnly=(cwd,command,env=ENV)=>externalChangeDecision({tool_name:'Bash',cwd,tool_input:{command}},{env,exempt:externalExemption});

test('#2678 without the file, gh workflow run and git worktree remove --force still ask', () => {
 const dir=repo();
 assert.ok(asked(hook(dir,'gh workflow run check.yml')));
 assert.ok(asked(hook(dir,'git worktree remove --force .worktrees/a')));
});

test('#2678 an entry at the merge target exempts exactly that workflow file, without --ref', () => {
 const dir=repo({target:file([CHECK])});
 assert.equal(guardOnly(dir,'gh workflow run check.yml'),null);
 assert.equal(guardOnly(dir,'  gh   workflow run check.yml '),null);
 for(const c of ['gh workflow run other.yml','gh workflow run check.yaml','gh workflow run Check','gh workflow run .github/workflows/check.yml',
  'gh workflow run check.yml --ref main','gh workflow run check.yml -r main','gh workflow run check.yml --ref=main'])
  assert.ok(asked(guardOnly(dir,c)),c);
});

test('#2678 ref: "any" allows any --ref; a list allows only those refs', () => {
 const any=repo({target:file([{...CHECK,ref:'any'}])});
 for(const c of ['gh workflow run check.yml --ref feature/x','gh workflow run -r main check.yml','gh workflow run check.yml --ref=v1.2'])assert.equal(guardOnly(any,c),null,c);
 assert.ok(asked(guardOnly(any,'gh workflow run check.yml --ref a --ref b')));
 const list=repo({target:file([{...CHECK,ref:['main']}])});
 assert.equal(guardOnly(list,'gh workflow run check.yml --ref main'),null);
 assert.ok(asked(guardOnly(list,'gh workflow run check.yml --ref feature/x')));
});

test('#2678 words that change the target or the run keep the ask', () => {
 const dir=repo({target:file([{...CHECK,ref:'any'}])});
 for(const c of ['gh workflow run check.yml -R other/repo','gh workflow run check.yml --repo other/repo','gh workflow run check.yml --repo=o/r',
  'gh -R other/repo workflow run check.yml','gh workflow run check.yml -f environment=production','gh workflow run check.yml -F a=b',
  'gh workflow run check.yml --raw-field a=b','gh workflow run check.yml --field a=b','gh workflow run check.yml --json','gh workflow run check.yml check.yml',
  'gh workflow run'])
  assert.ok(asked(guardOnly(dir,c)),c);
});

test('#2678 only one plain simple command is matched: lists, wrappers, quotes, variables and assignments keep the ask', () => {
 const dir=repo({target:file([CHECK])});
 for(const c of ['gh workflow run check.yml && terraform apply','gh workflow run check.yml; gh workflow run deploy.yml','cd /tmp && gh workflow run check.yml',
  "gh workflow run 'check.yml'",'gh workflow run "check.yml"','gh workflow run check\\.yml','gh workflow run $W','gh workflow run check.yml $(echo -R o/r)',
  'GH_REPO=o/r gh workflow run check.yml','env gh workflow run check.yml','sudo gh workflow run check.yml','echo check.yml | xargs gh workflow run',
  'bash -c "gh workflow run check.yml"','/usr/bin/gh workflow run check.yml','gh workflow run check.yml > out.txt','gh workflow run check.yml &',
  'gh workflow run check.yml\ngh release delete v1','gh workflow run check.yml # c','gh workflow run ch*.yml','gh workflow run {check,deploy}.yml'])
  assert.ok(asked(hook(dir,c))||hook(dir,c)?.decision==='deny',c);
});

test('#2678 another form of an exempted operation keeps the ask and says how it is exempted', () => {
 const dir=repo({target:file([CHECK,REMOVE])});
 for(const c of ['cd /tmp && gh workflow run check.yml','git -C . worktree remove --force .worktrees/a']){const d=hook(dir,c);assert.ok(asked(d),c);assert.match(d.reason,/1つの命令として書いた場合だけ/,c);}
 // the hint reaches the Agent too (the reason of an ask reaches only the person)
 const out=JSON.parse(preToolUse({tool_name:'Bash',cwd:dir,tool_input:{command:'cd /tmp && gh workflow run check.yml'}},{decision:{env:ENV},stateDir:tempDir('asc-2678-state-')})).hookSpecificOutput;
 assert.equal(out.permissionDecision,'ask');assert.match(out.additionalContext,/1つの命令として書いた場合だけ/);
 // without an entry of that kind nothing is added
 assert.doesNotMatch(hook(repo({target:file([REMOVE])}),'cd /tmp && gh workflow run check.yml').reason,/確認から外す設定/);
});

test('#2678 the Monitor tool, a wrapper script\'s "$@" and commands ASC starts itself are not exempted', () => {
 const dir=repo({target:file([CHECK])});
 assert.ok(asked(hook(dir,'gh workflow run check.yml',ENV,'Monitor')));
 assert.ok(asked(startedCommandDecision('gh workflow run check.yml',dir)));
 fs.writeFileSync(path.join(dir,'w.sh'),'"$@"\n');
 const d=hook(dir,'bash w.sh gh workflow run check.yml');
 assert.ok(d&&/外部変更の確認/.test(d.reason),JSON.stringify(d));
 // the guard alone without the reader (exec shim, replay) asks
 assert.ok(asked(externalChangeDecision({tool_name:'Bash',cwd:dir,tool_input:{command:'gh workflow run check.yml'}},{env:ENV})));
});

test('#2678 the file in the working tree or on the branch in progress does not exempt', () => {
 const tree=repo({tree:file([CHECK])});
 assert.ok(asked(hook(tree,'gh workflow run check.yml')));
 const branch=repo({branch:file([CHECK])});
 assert.ok(asked(hook(branch,'gh workflow run check.yml')));
 // the merge target's file decides even when the branch removes or widens it
 const narrowed=repo({target:file([CHECK]),branch:file([{...CHECK,ref:'any'}])});
 assert.ok(asked(hook(narrowed,'gh workflow run check.yml --ref feature/x')));
 assert.equal(guardOnly(narrowed,'gh workflow run check.yml'),null);
});

test('#2678 a merge target set by the session itself does not exempt: the remote\'s default branch and commit are confirmed', () => {
 // the branch in progress, pushed, made the local merge target by set-head
 const head=repo({branch:file([CHECK,REMOVE])});
 git(head,'push','-q','origin','feature/x');git(head,'fetch','-q','origin');git(head,'remote','set-head','origin','feature/x');
 for(const c of ['gh workflow run check.yml','git worktree remove --force .worktrees/a']){const d=hook(head,c);assert.ok(asked(d),c);assert.match(d.reason,/remoteの既定branch（main）でない/,c);}
 // the local ref of main moved to the branch's commit (not pushed)
 const forged=repo({branch:file([CHECK])});
 git(forged,'update-ref','refs/remotes/origin/main',git(forged,'rev-parse','HEAD'));
 assert.match(hook(forged,'gh workflow run check.yml').reason,/今のcommitと違う/);
 // a remote that cannot be reached keeps the ask
 const lost=repo({target:file([CHECK])});
 fs.rmSync(BARE.get(lost),{recursive:true,force:true});
 assert.match(hook(lost,'gh workflow run check.yml').reason,/remoteの既定branchを確かめられない/);
 // a merge target removed on the remote after the fetch: the stale local commit does not exempt
 const stale=repo({target:file([CHECK])});
 const other=tempDir('asc-2678-other-');git(other,'clone','-q',BARE.get(stale),'c');
 const c=path.join(other,'c');fs.rmSync(path.join(c,ALLOW_FILE));git(c,'commit','-q','-am','drop');git(c,'push','-q','origin','main');
 assert.match(hook(stale,'gh workflow run check.yml').reason,/今のcommitと違う/);
});

test('#2678 the hook (preToolUse) reads the merge target by default', () => {
 const dir=repo({target:file([CHECK])});
 const out=preToolUse({tool_name:'Bash',cwd:dir,tool_input:{command:'gh workflow run check.yml'}},{decision:{env:ENV},stateDir:tempDir('asc-2678-state-')});
 assert.doesNotMatch(out,/"permissionDecision"\s*:\s*"ask"/);
 const other=preToolUse({tool_name:'Bash',cwd:dir,tool_input:{command:'gh workflow run deploy.yml'}},{decision:{env:ENV},stateDir:tempDir('asc-2678-state-')});
 assert.match(other,/"permissionDecision"\s*:\s*"ask"/);
});

test('#2678 fails closed and says why: no merge target, a GIT_* place, GH_REPO/GH_HOST, another remote, a malformed file', () => {
 const noHead=repo({target:file([CHECK]),originHead:false});
 const d=hook(noHead,'gh workflow run check.yml');
 assert.ok(asked(d));assert.match(d.reason,/確認から外す設定は使わなかった：マージ先/);
 const dir=repo({target:file([CHECK])});
 for(const k of ['GH_REPO','GH_HOST','GIT_DIR','GIT_WORK_TREE']){const e=hook(dir,'gh workflow run check.yml',{...ENV,[k]:'x'});assert.ok(asked(e),k);assert.match(e.reason,new RegExp(k));}
 const two=repo({target:file([CHECK]),remotes:['origin','upstream']});
 assert.match(hook(two,'gh workflow run check.yml').reason,/remoteがoriginだけではなく/);
 const fork=repo({target:file([CHECK])});git(fork,'config','remote.origin.gh-resolved','parent/repo');
 assert.match(hook(fork,'gh workflow run check.yml').reason,/gh repo set-default/);
 git(fork,'config','remote.origin.gh-resolved','base');assert.equal(guardOnly(fork,'gh workflow run check.yml'),null);
 for(const [text,why] of [['{',/JSONとして読めない/],[JSON.stringify({schemaVersion:ALLOW_SCHEMA,allow:[CHECK],extra:1}),/知らない項目/],
  [JSON.stringify({schemaVersion:'v0',allow:[CHECK]}),/schemaVersion/],[file([{...CHECK,reason:''}]),/reason/],[file([{...CHECK,workflow:'check'}]),/workflow/],
  [file([{...CHECK,ref:'main'}]),/ref/],[file([{...CHECK,inputs:'any'}]),/使えない項目/],[file([CHECK,{operation:'terraform apply',reason:'x'}]),/確認から外せない操作/]]){
  const bad=repo({target:text});const e=hook(bad,'gh workflow run check.yml');
  assert.ok(asked(e),text);assert.match(e.reason,why,text);
 }
});

test('#2678 git worktree remove --force: only with irreversible: true and a real path inside under', () => {
 const dir=repo({target:file([REMOVE])});
 for(const c of ['git worktree remove --force .worktrees/a','git worktree remove -f .worktrees/a','git worktree remove .worktrees/a --force'])assert.equal(guardOnly(dir,c),null,c);
 assert.equal(guardOnly(dir,`git worktree remove --force ${dir}/.worktrees/a`),null);
 for(const c of ['git worktree remove --force --force .worktrees/a','git worktree remove -ff .worktrees/a','git worktree remove --force .worktrees',
  'git worktree remove --force .worktrees/missing','git worktree remove --force .worktrees/a/../../x','git -C . worktree remove --force .worktrees/a',
  'git worktree remove --force .worktrees/a .worktrees/b','git worktree remove --force /tmp'])
  assert.ok(asked(guardOnly(dir,c)),c);
 fs.mkdirSync(path.join(dir,'outside'));fs.symlinkSync(path.join(dir,'outside'),path.join(dir,'.worktrees','link'));
 assert.ok(asked(guardOnly(dir,'git worktree remove --force .worktrees/link')));
 const unmarked=repo({target:file([{...REMOVE,irreversible:undefined}])});
 assert.match(hook(unmarked,'git worktree remove --force .worktrees/a').reason,/irreversible: true/);
 for(const under of ['..','/abs','.','a/../..',''])assert.match(parseAllowConfig(file([{...REMOVE,under}])).problem??'',/under/,under);
});

// The owner's condition: production changes and irreversible deletes stay asked by default and cannot be exempted.
const PROTECTED=['terraform apply','aws ecs update-service --cluster c --service s','aws s3 rm s3://bucket/key','gh repo delete o/r --yes','git push --delete origin x','gh release delete v1 --yes'];
const PROTECTED_OPS=['terraform apply','aws ecs update-service','aws s3 rm','gh repo delete','git push --delete','gh release delete'];

test('#2678 本番の変更・取り消せない削除：既定の判定は設定の有無で変わらない', () => {
 const none=repo(),configured=repo({target:file([CHECK,{...CHECK,workflow:'deploy.yml',ref:'any'},REMOVE])});
 for(const c of PROTECTED){
  const before=hook(none,c),after=hook(configured,c);
  assert.deepEqual(after,before,c);
  if(c!=='git push --delete origin x')assert.ok(asked(after),c);
 }
});

test('#2678 本番の変更・取り消せない削除：それを名指しする設定は読み捨てられ、確認は残る', () => {
 for(const operation of PROTECTED_OPS){
  for(const entry of [{operation,reason:'x'},{operation,reason:'x',irreversible:true},{operation,reason:'x',override:true}]){
   assert.match(parseAllowConfig(file([entry])).problem??'',/確認から外せない操作/,operation);
   // the file is not used at all: the valid entry beside it does not apply either
   const dir=repo({target:file([CHECK,entry])});
   const c=PROTECTED[PROTECTED_OPS.indexOf(operation)];
   assert.deepEqual(hook(dir,c)?.decision,hook(repo(),c)?.decision,c);
   assert.ok(asked(hook(dir,'gh workflow run check.yml')),operation);
  }
 }
 // the shapes of these commands are never exemptable, whatever the entries
 for(const c of PROTECTED)assert.equal(exemptShape(c),null,c);
});

test('#2678 the rules on values: shape, match and containment', () => {
 assert.deepEqual(parseAllowConfig(file([CHECK])),{entries:[CHECK]});
 assert.equal(matchEntry(exemptShape('gh workflow run check.yml'),[CHECK]).entry,CHECK);
 assert.equal(matchEntry(exemptShape('gh workflow run check.yml'),[]),null);
 assert.equal(strictlyInside('/r/.worktrees/a','/r/.worktrees'),true);
 for(const [t,d] of [['/r/.worktrees','/r/.worktrees'],['/r/.worktrees-x/a','/r/.worktrees'],['/a','/']])assert.equal(strictlyInside(t,d),false,t);
 assert.equal(parseAllowConfig(' '.repeat(70000)).problem.includes('byte'),true);
 assert.match(parseAllowConfig(file(Array(65).fill(CHECK))).problem,/64件/);
});
