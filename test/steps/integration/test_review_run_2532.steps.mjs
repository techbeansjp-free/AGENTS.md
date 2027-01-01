// Moved 1:1 from test/test_review_run_2532.mjs by scripts/bdd-codemod.mjs; the feature is test/features/integration/test_review_run_2532.feature.
// A quote that GitHub shows as no text is not the decision owner's words, and a re-check cut at the time limit names
// --test-command as the way on a chain that takes a replacement of its command (recheckTestCommand).
import {Then,nodeTest} from '../../support/node-test.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {quotedShownLines} from '../../../src/review-evidence.mjs';
import {settledQuestionDecisions} from '../../../src/question-decisions.mjs';
import {runVerification,runReviewRun,preCommitStep} from '../../../src/review-run.mjs';
import {setup,INITIAL} from '../../helpers/review-run-fixtures.mjs';

const at='2099-01-01T00:00:00Z';
const comment=(id,body)=>({id,body,author_association:'OWNER',user:{id:5,login:'owner'},created_at:at,updated_at:at});
const github=comments=>args=>{
 const route=args[1];
 if(route.startsWith('repos/o/r/pulls?'))return [{number:7,head:{ref:'feature',repo:{full_name:'o/r'}}}];
 if(route==='repos/o/r/issues/7')return {comments:comments.length};
 if(route.startsWith('repos/o/r/issues/7/comments?'))return comments;
 throw Error(`unexpected ${route}`);
};

Then(...nodeTest('a quote of a full reference link with empty text shows no words and settles nothing; its text, when there is one, does',undefined,()=>{
 const source='a'.repeat(64),id=`f-${'b'.repeat(64)}-M1`,q=`r0-${source}-Q1`;
 const questions=[{id:q,source,raisedAt:'2026-12-01T00:00:00Z'}],findings=[{id,raisedAt:'2026-12-01T00:00:00Z'}];
 const decide=comment(1,`asc-question-decision ${q} 対象外\nasc-question-source ${q} ${source}`);
 const settledBy=quote=>settledQuestionDecisions(github([decide,comment(2,`asc-question-finding ${id} ${q}\n\n${quote}`)]),'o/r','feature',questions,findings).findings.size;
 for(const quote of ['> [][x]\n\n[x]: https://example.com','> [][対象外でよい]\n\n[対象外でよい]: https://example.com','> ![対象外でよい][x]\n\n[x]: https://example.com/a.png'])
  assert.equal(settledBy(quote),0,JSON.stringify(quote));
 assert.deepEqual(quotedShownLines('> [][x]\n\n[x]: https://example.com'),[]);
 // The shown text of a full, a collapsed and a shortcut reference link, and an unresolved reference shown as written, are words.
 for(const quote of ['> [対象外でよい][x]\n\n[x]: https://example.com','> [対象外でよい][]\n\n[対象外でよい]: https://example.com','> [対象外でよい]\n\n[対象外でよい]: https://example.com','> [][x]'])
  assert.equal(settledBy(quote),1,JSON.stringify(quote));
},{mayskip:false}));

const CUT_LOG=['✔ fast a (1.3ms)','','Interrupted while running:','','⚠ test/test_slow.mjs (test/test_slow.mjs:1:1)','✖ test/test_slow.mjs (1800000.1ms)','ℹ tests 2','ℹ pass 1','ℹ cancelled 1',''].join('\n');
const cutRun=seen=>(command,args,options=args)=>{seen?.push(Array.isArray(args)?[command,...args]:command);fs.writeSync(options.stdio[1],CUT_LOG);return {error:Object.assign(Error('spawnSync ETIMEDOUT'),{code:'ETIMEDOUT'}),status:null,signal:'SIGTERM'};};
// #2866: the way of the plain first review (its command is the chain's, so it keeps the whole test).
const NARROW=/時間のかかる試験fileを速くして同じ命令を実行する。この命令は鎖の命令になり、testCommandの宣言も必須のCIも無いprojectではlocal-checkがmergeの前にこの命令を流すので、全体の試験を含む命令にする/;
// #2866: a chain whose given command becomes its own (no-evidence): the whole test is asked for.
const ADOPT=/全体の試験を含む速い命令を--test-commandに渡して同じ命令を実行する（この鎖では渡した命令が鎖の命令になり、local-checkがmergeの前に流すので、全体の試験を含める）/;
const REPLACE=/是正の届く試験だけを流す速い命令を--test-commandに渡して同じ命令を実行する（再確認はその命令で検証し、新旧の命令をReviewerへの依頼に書く）/;
// The rule #2866 removed (a re-check kept its recorded command and only added a given one): never said.
const UNCHANGED=/記録した命令を置き換えない/;

Then(...nodeTest('a re-check cut at the limit on a chain that takes a replacement names replacing the command by --test-command, not that it changes nothing',undefined,async t=>{
 // --pre-commit: #2866: every chain with a recorded command takes a --test-command in its place, so each names it; one
 // whose first verification showed no count line (and none since) adopts it as its own, so the whole test is asked for.
 const f=setup(t);
 fs.writeFileSync(path.join(f.repo,'lib','calc.mjs'),'export const add=(a,b)=>Number(a)+Number(b);\n');
 const step=bound=>preCommitStep({worktree:f.repo,base:'main',o:{},recheck:true,bound,last:null,run:cutRun(),cmd:()=>'review-run',warn:()=>[]});
 const open=await step({test:'npm test',verification:'no-evidence'});
 assert.equal(open.stop,true);assert.match(open.lines.at(-1),ADOPT,open.lines.at(-1));assert.doesNotMatch(open.lines.at(-1),UNCHANGED);assert.doesNotMatch(open.lines.at(-1),NARROW);
 // The command given in its place, cut at the limit too, gets the same way (a command keeping the same tests), not narrowing.
 const seen=[];
 const given=await preCommitStep({worktree:f.repo,base:'main',o:{testCommand:'node --test test/one.mjs'},recheck:true,bound:{test:'npm test',verification:'no-evidence'},last:null,run:cutRun(seen),cmd:()=>'review-run',warn:()=>[]});
 assert.equal(given.stop,true);assert.deepEqual(seen,['node --test test/one.mjs'],'the given command replaced the recorded one');
 assert.match(given.lines.at(-1),ADOPT,given.lines.at(-1));assert.doesNotMatch(given.lines.at(-1),NARROW);
 for(const bound of [{test:'npm test',verification:'no-evidence',proven:true},{test:'npm test',verification:'no-evidence',adopted:true},{test:'npm test',verification:'run'}]){
  const kept=await step(bound);
  assert.equal(kept.stop,true);assert.match(kept.lines.at(-1),REPLACE,JSON.stringify(bound));assert.doesNotMatch(kept.lines.at(-1),UNCHANGED);
 }
},{mayskip:false}));

Then(...nodeTest('the re-check after the commit of a chain whose first verification showed no count line names --test-command at a time-out',undefined,async t=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 const script=path.join(f.root,'quiet.mjs');fs.writeFileSync(script,"console.log('done');\n");
 const quiet=`${JSON.stringify(process.execPath)} ${JSON.stringify(script)}`;
 const first=await f.run(['--request-file',f.requestFile,'--test-command',quiet]);
 assert.equal(first.exitCode,0,first.stdout);assert.match(first.stdout,/件数の行が無い/);
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n','fix');
 const seen=[];
 const cut=await runReviewRun([f.repo,'--base','main'],{...f.deps,runVerification:a=>runVerification({...a,run:cutRun(seen)})});
 assert.equal(cut.exitCode,2,cut.stdout);assert.deepEqual(seen,[quiet],'the recorded command ran');assert.equal(f.launches().length,1);
 assert.match(cut.stdout,/が時間切れで打ち切られた/,cut.stdout);assert.match(cut.stdout,ADOPT,cut.stdout);assert.doesNotMatch(cut.stdout,UNCHANGED,cut.stdout);assert.doesNotMatch(cut.stdout,NARROW,cut.stdout);
 // The command given in its place is cut at the limit too: the way is still a command keeping the same tests.
 const replaced=await runReviewRun([f.repo,'--base','main','--test-command',f.given],{...f.deps,runVerification:a=>runVerification({...a,run:cutRun(seen)})});
 assert.equal(replaced.exitCode,2,replaced.stdout);assert.deepEqual(seen,[quiet,f.given],'the given command ran in its place');
 assert.match(replaced.stdout,ADOPT,replaced.stdout);assert.doesNotMatch(replaced.stdout,NARROW,replaced.stdout);
},{mayskip:false}));
