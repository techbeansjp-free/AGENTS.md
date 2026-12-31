// A new first review that takes over a chain (the start after the re-check limit, or one over a failed re-check) is
// verified by one answer for "is it declared" and "what runs": the base's testCommand when it declares one, else the
// chain's recorded command. A testCommand that only the work branch (HEAD, or the tree before the commit) declares is
// not a declaration for a first review (as for every first review: the Reviewer reads it in the diff, and the re-checks
// after it run it), so it neither runs there nor lets another --test-command take the chain's place.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import * as reviewRun from '../src/review-run.mjs';
import {git,setup,INITIAL,CLEAN,stateOf} from './helpers/review-run-fixtures.mjs';
const {reviewRuns,runReviewRun}=reviewRun;

const OPEN='## ASC findings\n- M1 add ignores strings: unresolved (lib/calc.mjs:1, NaN for "x")\nASC-REVIEW high=0 medium=1 low=0\n';
const PASS=['✔ ok (1ms)','ℹ tests 1','ℹ pass 1','ℹ fail 0'];
function printer(f,name,lines=PASS){
 const counter=path.join(f.root,`${name}-runs`),script=path.join(f.root,`${name}.mjs`);
 fs.writeFileSync(script,`import fs from 'node:fs';fs.appendFileSync(${JSON.stringify(counter)},'x');for(const l of ${JSON.stringify(lines)})console.log(l);\n`);
 return {script,command:`${JSON.stringify(process.execPath)} ${JSON.stringify(script)}`,runs:()=>fs.existsSync(counter)?fs.readFileSync(counter,'utf8').length:0};
}
/** The work branch declares a testCommand of its own (the base declares none). */
const declareOnHead=(f,script)=>{
 fs.mkdirSync(path.join(f.repo,'.agent-skill-chain'),{recursive:true});
 fs.writeFileSync(path.join(f.repo,'.agent-skill-chain','light-path.json'),JSON.stringify({testCommand:[process.execPath,script]})+'\n');
};
/** The first review and two re-checks leave a Medium open (the limit), verified by the fixture's command (f.given). */
async function capped(t){
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 assert.equal((await f.run(['--request-file',f.requestFile])).exitCode,0);
 f.review(OPEN);
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n','fix 1');assert.equal((await f.run([])).exitCode,0);
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b)||0;\n','fix 2');
 const limit=await f.run([]);assert.equal(limit.exitCode,0,limit.stdout);assert.match(limit.stdout,/2回目の再確認でもHigh・Mediumが残った/);
 return f;
}
const fixWithHeadDeclaration=(f,declared)=>{
 declareOnHead(f,declared.script);fs.writeFileSync(path.join(f.repo,'lib','calc.mjs'),'export const add=(a,b)=>Number(a)+Number(b)||NaN;\n');
 git(f.repo,'add','-A');git(f.repo,'commit','-qm','fix 3');f.review(CLEAN);
};

test('given the re-check limit and a fix that declares testCommand only on HEAD, when --restart is given with another --test-command, then it is refused and neither command runs',async t=>{
 const f=await capped(t),declared=printer(f,'declared'),other=printer(f,'other');
 fixWithHeadDeclaration(f,declared);
 const launches=f.launches().length,tests=f.testRuns(),runs=reviewRuns(stateOf(f)).length;
 const r=await f.run(['--request-file',f.requestFile,'--restart','--test-command',other.command]);
 assert.equal(r.exitCode,2,r.stdout);
 assert.equal(f.launches().length,launches,`nothing launched: ${r.stdout}`);
 assert.equal(reviewRuns(stateOf(f)).length,runs,'no run directory');
 assert.equal(other.runs(),0,'the other command is not run');assert.equal(declared.runs(),0,'nor the work branch\'s declaration');assert.equal(f.testRuns(),tests);
 assert.match(r.stdout,/鎖の検証の命令.*と違う--test-command/);
});

test('given the re-check limit and a fix that declares testCommand only on HEAD, when --restart is given with the chain\'s command, then the chain\'s command runs (not the declaration) and the new chain records it',async t=>{
 const f=await capped(t),declared=printer(f,'declared');
 fixWithHeadDeclaration(f,declared);
 const launches=f.launches().length,tests=f.testRuns(),r=await f.run(['--request-file',f.requestFile,'--restart']);
 assert.equal(r.exitCode,0,r.stdout);assert.equal(f.launches().length,launches+1,r.stdout);
 assert.match(r.stdout,/新しい初回のレビューを自分で起動した/);
 assert.equal(f.testRuns(),tests+1,'the chain\'s command ran at the HEAD');assert.equal(declared.runs(),0,'the work branch\'s declaration did not');
 const run=reviewRuns(stateOf(f)).at(-1);
 const binding=JSON.parse(fs.readFileSync(path.join(run.dir,'binding.json'),'utf8'));
 assert.equal(binding.test,f.given,'local-check and merge-check run the same command later (chainTestOf)');
 const record=JSON.parse(fs.readFileSync(path.join(run.dir,reviewRun.SELF_RESTART_FILE),'utf8'));
 assert.match(record.conditions.find(c=>c.id==='test').detail,new RegExp(JSON.stringify(process.execPath).slice(1,-1).replace(/[.*+?^${}()|[\]\\/]/g,'\\$&')));
});

test('given the re-check limit and an uncommitted fix that declares testCommand only in the tree, when --restart --pre-commit is given with another --test-command, then it stops before any test and commit',async t=>{
 const f=await capped(t),declared=printer(f,'declared'),other=printer(f,'other');
 declareOnHead(f,declared.script);fs.writeFileSync(path.join(f.repo,'lib','calc.mjs'),'export const add=(a,b)=>Number(a)+Number(b)||NaN;\n');f.review(CLEAN);
 const head=git(f.repo,'rev-parse','HEAD'),tests=f.testRuns();
 const pre=await runReviewRun([f.repo,'--base','main','--request-file',f.requestFile,'--restart','--pre-commit','--test-command',other.command],{...f.deps,cwd:f.repo});
 assert.equal(pre.exitCode,2,pre.stdout);
 assert.equal(other.runs(),0);assert.equal(declared.runs(),0);assert.equal(f.testRuns(),tests);
 assert.equal(git(f.repo,'rev-parse','HEAD'),head);
 assert.match(pre.stdout,/引き継ぐ再確認の鎖は検証の命令|鎖の検証の命令.*と違う--test-command/);
 // The chain's own command (the fixture adds it) is the one run before the commit, not the declaration.
 const ok=await runReviewRun([f.repo,'--base','main','--request-file',f.requestFile,'--restart','--pre-commit','--test-command',f.given],{...f.deps,cwd:f.repo});
 assert.equal(ok.exitCode,0,ok.stdout);assert.equal(f.testRuns(),tests+1);assert.equal(declared.runs(),0);
});

test('given a re-check that failed on its question evidence and a fix that declares testCommand only on HEAD, when --restart is given with another --test-command, then the new first review is not started with it',async t=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');
 f.review('## ASC questions\nQ1 Check reach\nASC-REVIEW high=0 medium=0 low=0 question=1\n');
 assert.equal((await f.run(['--request-file',f.requestFile])).exitCode,0);
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n','fix');
 f.review('## ASC findings\n- r0-Q1: unresolved\n- M1 the reach is not handled\nASC-REVIEW high=0 medium=1 low=0 question=0\n');
 const failed=await f.run(['--in-scope-question','r0-Q1']);assert.equal(failed.exitCode,2,failed.stdout);
 const declared=printer(f,'declared'),other=printer(f,'other');
 fixWithHeadDeclaration(f,declared);
 const launches=f.launches().length,tests=f.testRuns();
 const r=await f.run(['--restart','--request-file',f.requestFile,'--test-command',other.command]);
 assert.equal(r.exitCode,2,r.stdout);assert.equal(f.launches().length,launches,r.stdout);
 assert.equal(other.runs(),0);assert.equal(declared.runs(),0);assert.equal(f.testRuns(),tests);
 assert.match(r.stdout,/引き継ぐ再確認の鎖は検証の命令/);
 // With the chain's command it starts, verified by that command.
 const ok=await f.run(['--restart','--request-file',f.requestFile]);
 assert.equal(ok.exitCode,0,ok.stdout);assert.equal(f.launches().length,launches+1,ok.stdout);
 assert.equal(f.testRuns(),tests+1);assert.equal(declared.runs(),0);
});

test('given the re-check limit and a base that declares testCommand, when --restart is given, then the base\'s declaration runs as before',async t=>{
 const f=setup(t,{testCommand:true});fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 assert.equal((await f.run(['--request-file',f.requestFile])).exitCode,0);
 f.review(OPEN);
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n','fix 1');assert.equal((await f.run([])).exitCode,0);
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b)||0;\n','fix 2');assert.equal((await f.run([])).exitCode,0);
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b)||NaN;\n','fix 3');f.review(CLEAN);
 const tests=f.testRuns(),launches=f.launches().length,r=await f.run(['--request-file',f.requestFile,'--restart']);
 assert.equal(r.exitCode,0,r.stdout);assert.equal(f.launches().length,launches+1,r.stdout);assert.equal(f.testRuns(),tests+1);
});

// (CodeRabbit on a8f03f9de) A takeover whose recorded command the guard of this ASC now stops: a declaration on the work
// branch no longer stands in for it, so the stop names the way that passes, a --test-command that takes its place (as a
// re-check takes it, #2609 A), and the Reviewer reads both commands and the reason. The new chain records the new command.
const STOP_REASON='ASCの外部変更の確認：このcommandは中身を読み切れないため実行しない（試験の再現）';
const stopping=stopped=>input=>input?.tool_input?.command===stopped?{decision:'deny',reason:STOP_REASON}:null;
test('given the re-check limit and a recorded command the guard now stops, when --restart is given without and with a --test-command, then it stops naming the --test-command, and with it starts and tells the Reviewer of the replacement',async t=>{
 const f=await capped(t),replacement=printer(f,'replacement');
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b)||NaN;\n','fix 3');f.review(CLEAN);
 const deps={toolDecision:stopping(f.given)},launches=f.launches().length,tests=f.testRuns();
 const stopped=await f.run(['--request-file',f.requestFile,'--restart'],deps);
 assert.equal(stopped.exitCode,2,stopped.stdout);assert.equal(f.launches().length,launches);assert.equal(f.testRuns(),tests);
 assert.match(stopped.stdout,/testだけを実行する命令を--test-commandに渡して同じ命令を実行する/);
 assert.doesNotMatch(stopped.stdout,/light-path.jsonにtestだけを実行するtestCommandを宣言する/);
 assert(stopped.stdout.includes(`止める命令なので実行しない（${STOP_REASON}）`),stopped.stdout);
 const r=await f.run(['--request-file',f.requestFile,'--restart','--test-command',replacement.command],deps);
 assert.equal(r.exitCode,0,r.stdout);assert.equal(f.launches().length,launches+1,r.stdout);
 assert.equal(replacement.runs(),1);assert.equal(f.testRuns(),tests,'the stopped command did not run');
 assert.match(r.stdout,/新しい初回のレビューを自分で起動した/);assert.match(r.stdout,/差し替えた事実と新旧の命令をこの初回のレビューの依頼に入れた/);
 const input=f.launches().at(-1).input;
 assert(input.includes(`旧: \`${f.given}\``)&&input.includes(`新: \`${replacement.command}\``),input);
 const run=reviewRuns(stateOf(f)).at(-1);
 assert.equal(JSON.parse(fs.readFileSync(path.join(run.dir,'binding.json'),'utf8')).test,replacement.command);
});

test('given the re-check limit and a takeover verified before the commit, when the call after the commit takes the same command, then the test is not run twice',async t=>{
 const f=await capped(t);
 fs.writeFileSync(path.join(f.repo,'lib','calc.mjs'),'export const add=(a,b)=>Number(a)+Number(b)||NaN;\n');f.review(CLEAN);
 const tests=f.testRuns();
 const pre=await runReviewRun([f.repo,'--base','main','--request-file',f.requestFile,'--restart','--pre-commit','--test-command',f.given],{...f.deps,cwd:f.repo});
 assert.equal(pre.exitCode,0,pre.stdout);assert.equal(f.testRuns(),tests+1);
 git(f.repo,'commit','-qam','fix 3');
 const r=await f.run(['--request-file',f.requestFile,'--restart']);
 assert.equal(r.exitCode,0,r.stdout);assert.match(r.stdout,/新しい初回のレビューを自分で起動した/);
 assert.equal(f.testRuns(),tests+1,'the test before the commit is the verification');
});

// (independent review 003 M1) The same replacement through --pre-commit: the replacement runs before the commit (the
// stopped command does not), the call after the commit with the same --test-command takes that result, and its request
// says the replacement.
test('given the re-check limit and a recorded command the guard now stops, when --restart --pre-commit --test-command X is followed by the commit and the same call, then X runs once, before the commit, and the Reviewer reads the replacement',async t=>{
 const f=await capped(t),replacement=printer(f,'replacement');
 fs.writeFileSync(path.join(f.repo,'lib','calc.mjs'),'export const add=(a,b)=>Number(a)+Number(b)||NaN;\n');f.review(CLEAN);
 const guard={toolDecision:stopping(f.given)},tests=f.testRuns(),launches=f.launches().length;
 const pre=await runReviewRun([f.repo,'--base','main','--request-file',f.requestFile,'--restart','--pre-commit','--test-command',replacement.command],{...f.deps,...guard,cwd:f.repo});
 assert.equal(pre.exitCode,0,pre.stdout);assert.equal(replacement.runs(),1);assert.equal(f.testRuns(),tests,'the stopped command did not run');
 git(f.repo,'commit','-qam','fix 3');
 const r=await f.run(['--request-file',f.requestFile,'--restart','--test-command',replacement.command],guard);
 assert.equal(r.exitCode,0,r.stdout);assert.equal(f.launches().length,launches+1,r.stdout);
 assert.equal(replacement.runs(),1,'the test before the commit is the verification');assert.equal(f.testRuns(),tests);
 const input=f.launches().at(-1).input;
 assert(input.includes(`旧: \`${f.given}\``)&&input.includes(`新: \`${replacement.command}\``),input);
 assert.equal(JSON.parse(fs.readFileSync(path.join(reviewRuns(stateOf(f)).at(-1).dir,'binding.json'),'utf8')).test,replacement.command);
});

// (independent review 003 Q1) A failed re-check replaced the chain's first command (no count line), and the guard now
// stops the replacement: the new first review says both replacements, so the Reviewer compares the last command with the
// first one.
test('given a failed re-check that replaced a command with no count line, when the guard stops its replacement and --restart gives another, then the request says both replacements in order',async t=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');
 f.review('## ASC questions\nQ1 Check reach\nASC-REVIEW high=0 medium=0 low=0 question=1\n');
 const quiet=printer(f,'quiet',['done']),last=printer(f,'last');
 assert.equal((await f.run(['--request-file',f.requestFile,'--test-command',quiet.command])).exitCode,0);
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n','fix');
 f.review('## ASC findings\n- r0-Q1: unresolved\n- M1 the reach is not handled\nASC-REVIEW high=0 medium=1 low=0 question=0\n');
 const failed=await f.run(['--in-scope-question','r0-Q1','--test-command',f.given]);
 assert.equal(failed.exitCode,2,failed.stdout);assert.match(failed.stdout,/検証の命令を差し替えた/);
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b)+0;\n','fix 2');f.review(CLEAN);
 const r=await f.run(['--restart','--request-file',f.requestFile,'--test-command',last.command],{toolDecision:stopping(f.given)});
 assert.equal(r.exitCode,0,r.stdout);assert.equal(last.runs(),1);
 const input=f.launches().at(-1).input,first=input.indexOf(`旧: \`${quiet.command}\`、新: \`${f.given}\``),second=input.indexOf(`旧: \`${f.given}\`、新: \`${last.command}\``);
 assert(first>=0&&second>first,input);
 assert.equal(JSON.parse(fs.readFileSync(path.join(reviewRuns(stateOf(f)).at(-1).dir,'binding.json'),'utf8')).test,last.command);
});
