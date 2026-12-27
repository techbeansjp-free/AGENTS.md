// Moved 1:1 from test/test_review_run_2518.mjs by scripts/bdd-codemod.mjs; the feature is test/features/integration/test_review_run_2518.feature.
const __origUrl=new URL('../../test_review_run_2518.mjs',import.meta.url).href;
// #2518: every review-run command review-run prints is accepted by review-run's own argument check, for every kind and
// every call it can be printed after. Before, the restart command kept the call's --in-scope-question and
// --unreached-question, which the check refuses beside --restart: the printed command did not run as printed.
import {Then,nodeTest} from '../../support/node-test.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {fileURLToPath} from 'node:url';
import {reviewRunArgs,reviewRunCommands,CHAIN_ONLY_OPTIONS,runReviewRun} from '../../../src/review-run.mjs';
import {headInBaseWay} from '../../../src/review-evidence.mjs';
import {reviewLaunch} from '../../../src/risk-check.mjs';
import {git,setup,shellWords,splitChain,commandWords} from '../../helpers/review-run-fixtures.mjs';

const CLI='/pkg/bin/asc-v05.mjs',WT="/tmp/asc it's here/wt";
// Placeholders the parent fills in that the check cannot take as written (an Issue number); others parse as printed.
const fill=word=>word==='<N>'?'42':word;
/** Each review-run part of a printed line (a chain is split at ` && ` outside quotes), as the words after `review-run`. */
const reviewRunParts=line=>splitChain(line).map(part=>shellWords(part.trim())).filter(words=>words[0]==='node'&&words[2]==='review-run').map(words=>words.slice(3).map(fill));
const accepted=(line,why)=>{
 const parts=reviewRunParts(line);assert(parts.length>0,`no review-run command in ${line} (${why})`);
 for(const words of parts){try{reviewRunArgs(words);}catch(error){assert.fail(`${why}: printed ${line}\nrefused: ${error.message}`);}}
 return parts;
};
// The arguments a call can have, each alone and in combinations: every option of the parser, two question ids, a value
// with a quote. Only the calls the check accepts are calls review-run prints after.
const OPTIONS=[[],['--unreached-question','r0-Q1'],['--in-scope-question','r0-Q1'],['--in-scope-question','r0-Q1','--unreached-question','r1-Q2'],
 ['--in-scope-question','r0-Q1','--in-scope-question','r1-Q2'],['--restart'],['--pre-commit'],['--host','claude'],['--issue','7'],['--request-file','req.md'],
 ['--base','main'],['--authorization-read'],['--uncertain',"M1: 成立しない。根拠: it's tested"],['--uncertain','a','--uncertain','b'],['--test-command','npm test'],
 ['--no-test','none'],['--name','x y'],['--timeout-ms','100']];
const calls=[];
for(const a of OPTIONS)for(const b of OPTIONS)for(const c of [[],['--pre-commit'],['--restart'],['--host','claude']]){
 const args=[WT,...a,...b,...c];try{reviewRunArgs(args);}catch{continue;}calls.push(args);
}

Then(...nodeTest('#2518: every kind of printed review-run command is accepted by reviewRunArgs, after every call the check accepts',undefined,()=>{
 assert(calls.length>100,`${calls.length} calls`);
 const kinds=reviewRunCommands({cli:CLI,worktree:WT,args:[WT]}).kinds;
 // The kinds come from the table itself; every kind the source prints through cmd(kind) is one of them.
 const source=fs.readFileSync(fileURLToPath(new URL('../src/review-run.mjs',__origUrl)),'utf8');
 const printed=new Set([...source.matchAll(/\bcmd\('([a-z]+)'\)|\)\('([a-z]+)'\)|\(kind\)/g)].map(m=>m[1]??m[2]).filter(Boolean));
 for(const kind of printed)assert(kinds.includes(kind),`${kind} is a kind of reviewRunCommands`);
 for(const kind of ['next','fix','dispute','retry','authorization','restart','commit','authorized','host','unbased','bare','issue','file'])assert(kinds.includes(kind),kind);
 for(const args of calls)for(const kind of kinds)accepted(reviewRunCommands({cli:CLI,worktree:WT,args})(kind),`${kind} after ${JSON.stringify(args.slice(1))}`);
},{mayskip:false}));

Then(...nodeTest('#2518: the restart command drops the arguments that continue a chain, with their values, and keeps the rest',undefined,()=>{
 assert.deepEqual(CHAIN_ONLY_OPTIONS,['--in-scope-question','--unreached-question']);
 for(const flag of CHAIN_ONLY_OPTIONS)assert.throws(()=>reviewRunArgs([WT,flag,'r0-Q1','--restart']),new RegExp(`${flag} continues an existing review and cannot be used with --restart`));
 const [words]=accepted(reviewRunCommands({cli:CLI,worktree:WT,args:[WT,'--issue','7','--unreached-question','r0-Q1','--in-scope-question','r1-Q2','--host','claude','--uncertain','u']})('restart'),'restart');
 assert.deepEqual(words,[WT,'--issue','7','--host','claude','--uncertain','u','--restart']);
 // The table of the issue: none, --unreached-question, --in-scope-question.
 for(const extra of [[],['--unreached-question','r0-Q1'],['--in-scope-question','r0-Q1']])assert.equal(reviewRunCommands({cli:CLI,worktree:'/tmp/example',args:['/tmp/example',...extra]})('restart'),`node ${CLI} review-run /tmp/example --restart`);
},{mayskip:false}));

Then(...nodeTest('#2518: the commands review-run prints with arguments added (the question choices, a test command, an Issue) are accepted too',undefined,()=>{
 // cmdWith (the question choices) adds ids the call does not name, to a call of a chain (never one with --restart).
 const source=fs.readFileSync(fileURLToPath(new URL('../src/review-run.mjs',__origUrl)),'utf8');
 assert.equal([...source.matchAll(/\$\{cmd\('[a-z]+'\)\} --/g)].length,2,'the sites that append to a printed command: next with --test-command, bare with --issue');
 for(const args of calls){
  const cmd=reviewRunCommands({cli:CLI,worktree:WT,args});
  accepted(`${cmd('next')} --test-command '<testの命令>'`,`next + --test-command after ${JSON.stringify(args.slice(1))}`);
  if(!args.includes('--issue'))accepted(`${cmd('bare')} --issue 7`,`bare + --issue after ${JSON.stringify(args.slice(1))}`);
  if(args.includes('--restart'))continue;
  const named=[...args.entries()].filter(([i])=>CHAIN_ONLY_OPTIONS.includes(args[i-1])).map(([,id])=>id);
  for(const flag of CHAIN_ONLY_OPTIONS){
   const with_=reviewRunCommands({cli:CLI,worktree:WT,args:[...args,flag,named.includes('r9-Q9')?'r9-Q8':'r9-Q9']});
   for(const kind of with_.kinds)accepted(with_(kind),`${kind} + ${flag} after ${JSON.stringify(args.slice(1))}`);
  }
 }
},{mayskip:false}));

Then(...nodeTest('#2518: the prose ways to a new first review say the question arguments are dropped with --restart',undefined,()=>{
 const way=headInBaseWay('main');
 assert.match(way,/run review-run with the same arguments without --in-scope-question and --unreached-question, and with --restart/);
 assert.doesNotMatch(way,/same arguments and --restart/);
 // The launch risk-check names is a plain first review: accepted as printed.
 const launch=reviewLaunch(WT,'main',{platform:'linux'}),line=/`(node \S+ review-run [^`]+)`/.exec(launch)[1];
 accepted(line,'reviewLaunch');
},{mayskip:false}));

Then(...nodeTest('#2518 (review L1): the prose of review-run that names a new first review says the question arguments are dropped',undefined,()=>{
 const source=fs.readFileSync(fileURLToPath(new URL('../src/review-run.mjs',__origUrl)),'utf8');
 // A way to a new first review in prose is written with RESTART_FLAG: never a bare --restart followed by と・で・を付ける.
 assert.deepEqual(source.match(/--restart(と|で|を付ける|）。)/g),null);
 // #2611 (4): one more, the way on after the re-check limit (SELF_RESTART_WAY: the same command with --restart).
 assert.equal([...source.matchAll(/\$\{RESTART_FLAG\}/g)].length,6,'the prose sites');
},{mayskip:false}));

Then(...nodeTest('#2518: after a re-check call with --unreached-question, the printed --restart command runs as printed (a clean base merge)',undefined,async t=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');
 f.review('## ASC questions\nQ1 Does a caller pass a string?\nASC-REVIEW high=0 medium=0 low=0 question=1\n');
 const first=await f.run(['--request-file',f.requestFile]);assert.equal(first.exitCode,0,first.stdout);
 git(f.repo,'checkout','-q','main');f.commit('docs/other.md','other\n','base advances');
 git(f.repo,'checkout','-q','feature');git(f.repo,'merge','-q','--no-ff','-m','Merge main','main');
 const merged=await f.run(['--unreached-question','r0-Q1']);
 const line=merged.stdout.split('\n').find(l=>/同じ引数.*--restart.*: node /.test(l));assert(line,merged.stdout);
 const words=commandWords(line);assert(!words.some(w=>CHAIN_ONLY_OPTIONS.includes(w)),line);
 f.review('## ASC findings\nASC-REVIEW high=0 medium=0 low=0\n');
 // As printed, it passes the check and asks for the request (the fixture has no conversation record to take it from);
 // with the request given, it is the new first review.
 const asPrinted=await runReviewRun(words,f.deps);
 assert.doesNotMatch(asPrinted.stdout,/cannot be used with --restart/);assert.match(asPrinted.stdout,/元要求の原文を会話の記録から特定できない/);
 const launches=f.launches().length,restarted=await runReviewRun([...words,'--request-file',f.requestFile],f.deps);
 assert.equal(restarted.exitCode,0,restarted.stdout);assert.equal(f.launches().length,launches+1,'a new first review');
},{mayskip:false}));
