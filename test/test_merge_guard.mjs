import {tempDir} from './helpers/temp-dir.mjs';
import {test} from 'node:test';import assert from 'node:assert/strict';
import fs from 'node:fs';import path from 'node:path';import {spawnSync,execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {classifyCommand,splitCommands} from '../src/merge-guard.mjs';
const cli=fileURLToPath(new URL('../bin/asc-v05.mjs',import.meta.url));
const HEAD='a'.repeat(40),OTHER='b'.repeat(40);
const MERGE=`gh pr merge 7 --merge --match-head-commit ${HEAD}`;

// A fake gh on PATH: it answers from a scenario file and logs each call. It never reaches the network.
function fakeGh(t,scenario){
 const dir=fs.realpathSync(tempDir('asc-merge-guard-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const bin=path.join(dir,'bin');fs.mkdirSync(bin);
 fs.writeFileSync(path.join(dir,'scenario.json'),JSON.stringify(scenario));
 fs.writeFileSync(path.join(dir,'fake-gh.mjs'),`import fs from 'node:fs';
const dir=${JSON.stringify(dir)},args=process.argv.slice(2),s=JSON.parse(fs.readFileSync(dir+'/scenario.json','utf8'));
fs.appendFileSync(dir+'/calls.log',JSON.stringify(args)+'\\n');
if(s.sleep){const end=Date.now()+s.sleep;while(Date.now()<end);}
if(s.fail){process.stderr.write('error connecting to api.github.com token=ghp_${'x'.repeat(30)}\\n');process.exit(1);}
if(args[0]==='pr'&&args[1]==='view'){process.stdout.write(JSON.stringify({number:7,url:'https://github.com/o/r/pull/7',state:s.state??'OPEN',headRefOid:s.head??'${HEAD}',baseRefName:'main',headRefName:s.headRef??'feature/42-x',isCrossRepository:s.fork??false}));process.exit(0);}
if(args[0]==='api'&&args[1]==='graphql'){const q=args.find(a=>a.startsWith('query='));const after=/after:"([^"]+)"/.exec(q)?.[1];const page=s.pages[after??'first'];
 if(!page){process.stderr.write('no page');process.exit(1);}
 if(page==='null'){process.stdout.write(JSON.stringify({data:{repository:null}}));process.exit(0);}
 process.stdout.write(JSON.stringify({data:{repository:{pullRequest:{reviewThreads:page}}}}));process.exit(0);}
process.stderr.write('unexpected '+args.join(' '));process.exit(1);
`);
 fs.writeFileSync(path.join(bin,'gh'),`#!/bin/sh\nexec "${process.execPath}" "${dir}/fake-gh.mjs" "$@"\n`,{mode:0o755});
 return {dir,bin,calls:()=>fs.existsSync(path.join(dir,'calls.log'))?fs.readFileSync(path.join(dir,'calls.log'),'utf8').trim().split('\n').filter(Boolean).map(l=>JSON.parse(l)):[]};
}
const clean={first:{totalCount:1,pageInfo:{hasNextPage:false,endCursor:null},nodes:[{id:'T1',isResolved:true}]}};
function hook(f,input){
 const r=spawnSync(process.execPath,[cli,'merge-guard','--hook'],{encoding:'utf8',input:JSON.stringify(input),env:{...process.env,PATH:`${f.bin}${path.delimiter}${process.env.PATH}`}});
 assert.equal(r.status,0,r.stderr);return r.stdout.trim()?JSON.parse(r.stdout):null;
}
const pre=(command,cwd)=>({hook_event_name:'PreToolUse',tool_name:'Bash',tool_input:{command},cwd});
const denied=out=>{assert.equal(out?.hookSpecificOutput?.permissionDecision,'deny',JSON.stringify(out));return out.hookSpecificOutput.permissionDecisionReason;};

test('a clean merge is left to the Host: no output, never an explicit allow',t=>{
 const f=fakeGh(t,{pages:clean});
 assert.equal(hook(f,pre(MERGE,f.dir)),null);
 const calls=f.calls();assert.deepEqual(calls[0].slice(0,3),['pr','view','7']);
 assert.match(calls[1].at(-1),/^query=\{repository\(owner:"o",name:"r"\)\{pullRequest\(number:7\)\{reviewThreads\(first:100\)/);
});

test('a --match-head-commit that is not the PR head is denied before the thread query',t=>{
 const f=fakeGh(t,{head:OTHER,pages:clean});
 assert.match(denied(hook(f,pre(MERGE,f.dir))),/not the current HEAD of PR #7/);
 assert.equal(f.calls().length,1);
});

test('unresolved threads on any page deny the merge; every page is read',t=>{
 const f=fakeGh(t,{pages:{first:{totalCount:101,pageInfo:{hasNextPage:true,endCursor:'Y3Vyc29yOjE='},nodes:Array.from({length:100},(_,i)=>({id:`T${i}`,isResolved:true}))},'Y3Vyc29yOjE=':{totalCount:101,pageInfo:{hasNextPage:false,endCursor:null},nodes:[{id:'T100',isResolved:false}]}}});
 assert.match(denied(hook(f,pre(MERGE,f.dir))),/1 unresolved review thread/);
 assert.match(f.calls()[2].at(-1),/after:"Y3Vyc29yOjE="/);
});

test('threads that cannot all be read count as a failure, not as zero',t=>{
 const f=fakeGh(t,{pages:{first:{totalCount:3,pageInfo:{hasNextPage:false,endCursor:null},nodes:[{id:'T1',isResolved:true}]}}});
 assert.match(denied(hook(f,pre(MERGE,f.dir))),/only 1 of 3 review threads/);
});

test('a gh failure holds the merge with a reason and does not echo a token',t=>{
 const f=fakeGh(t,{fail:true});
 const reason=denied(hook(f,pre(MERGE,f.dir)));
 assert.match(reason,/could not finish/);assert.doesNotMatch(reason,/ghp_x/);assert.match(reason,/\[redacted\]/);
});

test('a missing gh holds the merge',()=>{
 const r=spawnSync(process.execPath,[cli,'merge-guard','--hook'],{encoding:'utf8',input:JSON.stringify(pre(MERGE,'/')),env:{...process.env,PATH:'/nonexistent'}});
 assert.match(denied(JSON.parse(r.stdout)),/could not finish/);
});

test('unreadable hook input holds the command',()=>{
 const r=spawnSync(process.execPath,[cli,'merge-guard','--hook'],{encoding:'utf8',input:'not json'});
 assert.equal(r.status,0);assert.match(denied(JSON.parse(r.stdout)),/could not be read/);
});

test('commands that are not a merge never call gh',t=>{
 const f=fakeGh(t,{fail:true});
 for(const command of ['git status','gh pr view 7 --json mergeable,mergedAt','grep -n "gh pr merge" skills/asc/SKILL.md',"rg 'pulls/7/merge' docs",'git merge --ff-only origin/main','gh pr merge 7 --disable-auto',"cat > body.md <<'EOF'\ngh pr merge 7 --admin\nEOF",'echo done # gh pr merge 7'])
  assert.equal(hook(f,pre(command,f.dir)),null,command);
 // Text about merging passed to gh as a body (the usual heredoc form) is data, not a merge.
 for(const command of ["gh pr create --title x --body \"$(cat <<'EOF'\nmerge後の同期を行う\ngh pr mergeの前に確かめる\nEOF\n)\"","gh pr comment 7 --body 'run gh pr merge later'","gh pr create --title t --body-file - <<'EOF'\n- `gh pr merge 7 --merge` first\nEOF","git commit -m 'docs: gh pr merge guard'"])
  assert.equal(hook(f,pre(command,f.dir)),null,command);
 assert.equal(f.calls().length,0);
 assert.equal(hook(f,{hook_event_name:'PreToolUse',tool_name:'Read',tool_input:{file_path:'/x'}}),null);
});

test('merge spellings whose target or flags cannot be checked are denied without calling gh',t=>{
 const f=fakeGh(t,{pages:clean});
 const cases={
  [`gh pr merge 7 --admin --merge --match-head-commit ${HEAD}`]:/--admin/,
  [`gh pr merge --match-head-commit ${HEAD} --auto 7`]:/Auto-merge/,
  'gh pr merge 7 --merge':/--match-head-commit/,
  'gh pr merge 7 --merge --match-head-commit abc123':/full 40-character/,
  [`gh pr merge --merge --match-head-commit ${HEAD}`]:/exactly one PR/,
  [`gh pr merge feature/42-x --merge --match-head-commit ${HEAD}`]:/number or URL/,
  [`gh pr merge 7 --merge --match-head-commit=${HEAD} --unknown`]:/Unknown flag/,
  [`gh pr checks 7 && ${MERGE}`]:/alone/,
  [`cd /tmp; ${MERGE}`]:/alone/,
  [`${MERGE} | tee log`]:/alone/,
  [`(cd /tmp && ${MERGE})`]:/alone/,
  [`for p in 7 8; do gh pr merge $p --merge --match-head-commit ${HEAD}; done`]:/alone/,
  [`GH_REPO=x/y ${MERGE}`]:/environment variables/,
  [`env GH_REPO=x/y ${MERGE}`]:/through `env`/,
  [`bash -c "${MERGE}"`]:/through `bash`/,
  [`eval "${MERGE}"`]:/through `eval`/,
  [`gh pr merge 7 --merge --match-head-commit $(git rev-parse HEAD)`]:/literal values/,
  [`gh pr merge "$PR" --merge --match-head-commit ${HEAD}`]:/literal values/,
  [`$GH pr merge 7 --match-head-commit ${HEAD}`]:/expansion/,
  [`echo $(${MERGE})`]:/command substitution/,
  [`echo \`${MERGE}\``]:/command substitution/,
  'gh api -X PUT repos/o/r/pulls/7/merge':/gh api/,
  'gh api graphql -f query=\'mutation{mergePullRequest(input:{pullRequestId:"x"}){clientMutationId}}\'':/gh api/,
  'gh api repos/o/r/merges -f base=main -f head=feature/42-x':/gh api/,
  'curl -X PUT -H "Authorization: token x" https://api.github.com/repos/o/r/pulls/7/merge':/GitHub API/,
  'gh alias set m "pr merge"':/alias/,
  'gh m 7':null,
  [`gh pr merge 7 --merge --disable-auto=false --match-head-commit ${HEAD}`]:/Unknown flag/,
  'gh pr merge 7 --merge --help=false':/Unknown flag/,
  [`gh pr merge 7 -d --merge --match-head-commit ${HEAD}`]:/delete-branch/,
  [`gh pr merge 7 --delete-branch --merge --match-head-commit ${HEAD}`]:/delete-branch/,
  [`! X=1 ${MERGE}`]:/environment variables/,
  'if GH_REPO=o/other gh pr merge 7 --merge; then :; fi':/environment variables|alone/,
  'coproc gh pr merge 7 --merge':/through `coproc`/,
  'noglob gh pr merge 7 --merge':/through `noglob`/,
  "trap 'gh pr merge 7 --merge' EXIT":/through `trap`/,
  'find . -maxdepth 0 -exec gh pr merge 7 --merge \\;':/through `find`/,
  "echo 'gh pr merge 7 --merge' | sh":/through `sh`/,
  "sh <<'EOF'\ngh pr merge 7 --merge\nEOF":/through `sh`/,
  'eval g\\h pr merge 7 --merge':/through `eval`/,
  "bash -c 'g\"\"h pr merge 7 --merge'":/through `bash`/,
  'M=merge; gh pr $M 7 --merge':/expansion/,
  'gh api graphql -f query=\'mutation{enqueuePullRequest(input:{pullRequestId:"PR_x"}){clientMutationId}}\'':/gh api/,
  'gh api graphql -F query=@m.graphql':/from a file/,
  'gh api graphql --input=m.json':/from a file/,
  'gh api graphql -Fquery=@m.graphql':/from a file/,
  'gh api graphql -f query="$(cat m.graphql)"':/from a file/,
  'OUT=$(gh pr merge 7 --merge --admin)':/command substitution/,
  'cat <<< "$(gh pr merge 7 --admin)"':/command substitution/,
  'echo ok > "$(gh pr merge 7 --admin)"':/command substitution/,
  ': < $(gh pr merge 7)':/command substitution/,
  'gh api -X POST graphql -F query=@m.graphql':/from a file/,
  "gh api -H 'A: b' graphql --input m.json":/from a file/,
  'X=`gh pr merge 7 --merge`':/command substitution/,
  'gh pr create --title t --body "$(cat <<EOF\n- `gh pr merge 7 --merge` first\nEOF\n)"':/command substitution/,
  'gh pr create --title t --body-file - <<EOF\n- `gh pr merge 7 --merge` first\nEOF':/unquoted heredoc/,
  'node -e "require(\'child_process\').execSync(\'gh pr merge 7\')"':/through `node`/,
 };
 for(const [command,expected] of Object.entries(cases)){
  const out=hook(f,pre(command,f.dir));
  if(expected===null)assert.equal(out,null,command);else{assert.ok(out,command);assert.match(denied(out),expected,command);}
 }
 assert.equal(f.calls().length,0);
});

test('flag order, --repo, URLs and combined short flags are read the same way',()=>{
 for(const command of [`gh pr merge --merge --match-head-commit ${HEAD} 7`,`gh pr merge -R o/r 7 -m --match-head-commit=${HEAD.toUpperCase()}`,`gh --repo o/r pr merge 7 --match-head-commit ${HEAD} --merge`,`/opt/homebrew/bin/gh pr merge https://github.com/o/r/pull/7 --match-head-commit ${HEAD} -m`,`gh pr merge 7 --merge --match-head-commit ${HEAD} --subject "x; gh pr merge 8" 2>&1`]){
  const c=classifyCommand(command);assert.equal(c.kind,'merge',`${command}: ${c.reason}`);assert.equal(c.sha,HEAD);
 }
 assert.deepEqual(splitCommands("a 'b c' \"d\\\"e\" f\\ g > out 2>&1; h").map(s=>s.words.map(w=>w.text)),[['a','b c','d"e','f g'],['h']]);
});

test('after a merge, the post-merge commands for this repository are added to the context and nothing is run',t=>{
 const root=fs.realpathSync(tempDir('asc-merge-guard-repo-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const main=path.join(root,'main'),git=(cwd,...a)=>execFileSync('git',['-C',cwd,...a],{encoding:'utf8',env:{...process.env,GIT_AUTHOR_NAME:'t',GIT_AUTHOR_EMAIL:'t@example.invalid',GIT_COMMITTER_NAME:'t',GIT_COMMITTER_EMAIL:'t@example.invalid'}});
 fs.mkdirSync(main);git(main,'init','-q','-b','main');git(main,'commit','-q','--allow-empty','-m','base');git(main,'remote','add','upstream','https://github.com/o/r.git');
 const work=path.join(main,'.worktrees','20261201_000000-42-x');git(main,'worktree','add','-q','-b','feature/42-x',work);
 const local=git(work,'rev-parse','HEAD').trim();
 const f=fakeGh(t,{state:'MERGED',head:local,pages:clean});
 const out=hook(f,{hook_event_name:'PostToolUse',tool_name:'Bash',tool_input:{command:MERGE},tool_response:{stdout:'merged'},cwd:work});
 const text=out.hookSpecificOutput.additionalContext;assert.equal(out.hookSpecificOutput.hookEventName,'PostToolUse');
 assert.match(text,/PR #7 \(feature\/42-x -> main\) is merged/);
 assert.ok(text.includes(`git -C ${main} fetch upstream main`)&&text.includes(`git -C ${main} merge --ff-only upstream/main`),text);
 assert.ok(text.includes(`git -C ${main} worktree remove ${work}`),text);
 assert.ok(text.includes(`branch -d feature/42-x`),text);
 assert.match(text,/inside that worktree/);assert.match(text,/does not run them/);
 assert.ok(fs.existsSync(work));assert.match(git(main,'branch','--list','feature/42-x'),/feature\/42-x/);
 assert.deepEqual(f.calls().map(c=>c.slice(0,2)),[['pr','view']]);
 // A local branch with commits outside the PR head, or a fork's branch of the same name, is kept.
 const ahead=fakeGh(t,{state:'MERGED',head:HEAD,pages:clean});
 const keep=hook(ahead,{hook_event_name:'PostToolUse',tool_name:'Bash',tool_input:{command:MERGE},cwd:work}).hookSpecificOutput.additionalContext;
 assert.match(keep,/Keep the worktree and branch/);assert.doesNotMatch(keep,/worktree remove|branch -d/);
 const fork=fakeGh(t,{state:'MERGED',head:local,fork:true,pages:clean});
 const other=hook(fork,{hook_event_name:'PostToolUse',tool_name:'Bash',tool_input:{command:MERGE},cwd:work}).hookSpecificOutput.additionalContext;
 assert.match(other,/from another repository/);assert.doesNotMatch(other,/worktree remove|branch -d/);
 // Not merged (the merge failed) or not a merge: nothing is added.
 const g=fakeGh(t,{state:'OPEN',pages:clean});
 assert.equal(hook(g,{hook_event_name:'PostToolUse',tool_name:'Bash',tool_input:{command:MERGE},cwd:work}),null);
 assert.equal(hook(g,{hook_event_name:'PostToolUse',tool_name:'Bash',tool_input:{command:'git status'},cwd:work}),null);
});

test('a null repository, a bad cursor and a slow gh hold the merge',t=>{
 const nul=fakeGh(t,{pages:{first:'null'}});
 assert.match(denied(hook(nul,pre(MERGE,nul.dir))),/review threads could not be read/);
 const cursor=fakeGh(t,{pages:{first:{totalCount:2,pageInfo:{hasNextPage:true,endCursor:'bad"cursor'},nodes:[{id:'T1',isResolved:true}]}}});
 assert.match(denied(hook(cursor,pre(MERGE,cursor.dir))),/next page/);
 const slow=fakeGh(t,{sleep:9000,pages:clean});
 assert.match(denied(hook(slow,pre(MERGE,slow.dir))),/timed out/);
});
