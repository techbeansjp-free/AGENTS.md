// A new first review that takes over a chain (one over a failed re-check) is
// verified by one answer for "is it declared" and "what runs": the base's testCommand when it declares one, else the
// chain's recorded command. A testCommand that only the work branch (HEAD, or the tree before the commit) declares is
// not a declaration for a first review (as for every first review: the Reviewer reads it in the diff, and the re-checks
// after it run it), so it neither runs there nor lets another --test-command take the chain's place.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import * as reviewRun from '../src/review-run.mjs';
import {git,setup,CLEAN,stateOf} from './helpers/review-run-fixtures.mjs';
const {reviewRuns}=reviewRun;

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
const fixWithHeadDeclaration=(f,declared)=>{
 declareOnHead(f,declared.script);fs.writeFileSync(path.join(f.repo,'lib','calc.mjs'),'export const add=(a,b)=>Number(a)+Number(b)||NaN;\n');
 git(f.repo,'add','-A');git(f.repo,'commit','-qm','fix 3');f.review(CLEAN);
};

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


// (CodeRabbit on a8f03f9de) A takeover whose recorded command the guard of this ASC now stops: a declaration on the work
// branch no longer stands in for it, so the stop names the way that passes, a --test-command that takes its place (as a
// re-check takes it, #2609 A), and the Reviewer reads both commands and the reason. The new chain records the new command.
const STOP_REASON='ASCの外部変更の確認：このcommandは中身を読み切れないため実行しない（試験の再現）';
const stopping=stopped=>input=>input?.tool_input?.command===stopped?{decision:'deny',reason:STOP_REASON}:null;


// (independent review 003 M1) The same replacement through --pre-commit: the replacement runs before the commit (the
// stopped command does not), the call after the commit with the same --test-command takes that result, and its request
// says the replacement.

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

test('#2865: a new first review drops the verification section a pre-#2865 request holds, idempotently',()=>{
 const {restartRequestText,RESTART_VERIFIED_HEADING}=reviewRun;
 const old=`依頼の原文\n\n${RESTART_VERIFIED_HEADING}\n旧い検証の結果\n`;
 const once=restartRequestText(old);
 assert(!once.includes(RESTART_VERIFIED_HEADING)&&!once.includes('旧い検証の結果')&&once.startsWith('依頼の原文'),once);
 assert.equal(restartRequestText(once),once);
});
