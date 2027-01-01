// #2843: a mixed update through the review: review-run asks host-session for the distribution match, the Reviewer gets
// only the paths that do not match, and merge-check takes that review (it replays the match itself).
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';
import {tempDir} from './helpers/temp-dir.mjs';
import {writeNodeExecutable} from './helpers/node-executable.mjs';
import {git,makeProject,makeRelease,update,REPO_ROOT} from './helpers/distribution-fixture.mjs';
import {HELP} from './helpers/review-run-fixtures.mjs';
import {distributionMatch} from '../src/distribution-match.mjs';
import {runHostSession,sessionOptions} from '../src/host-session.mjs';
import {loadReviewStatus,expandReviewDirs} from '../src/review-evidence.mjs';
import {mergeCheck} from '../src/merge-check.mjs';
import {runReviewRun} from '../src/review-run.mjs';

const dir=tempDir('asc-dr-');
test.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
const usage=fs.readFileSync(path.join(REPO_ROOT,'v05/USAGE.md'),'utf8'),newer={extra:{'v05/USAGE.md':`${usage}\n<!-- 0.5.2 -->\n`}};
const project=makeProject('0.5.1',dir),release=makeRelease('0.5.2',dir,newer);
// Two project files of about 4 KiB each, so a small part limit splits the review by path.
const lines=name=>Array.from({length:120},(_,i)=>`export const ${name}${i}=${i}; // line ${i}`).join('\n')+'\n';
const head=update(project,'0.5.2',dir,{options:newer,change:wt=>{fs.writeFileSync(path.join(wt,'src.js'),lines('x'));fs.writeFileSync(path.join(wt,'lib.js'),lines('y'));}});
const match=options=>distributionMatch({...options,fetch:()=>release,version:'0.5.2'});
const MANAGED_USAGE='.agent-skill-chain/managed-runtime/v05/USAGE.md';
// A Claude Code that answers every review with no finding and keeps each request.
const calls=path.join(dir,'calls.jsonl'),executable=path.join(dir,'claude');
writeNodeExecutable(executable,`import fs from 'node:fs';
const args=process.argv.slice(2);
if(args.includes('--help')){console.log(${JSON.stringify(HELP)});process.exit(0);}
if(args[0]==='auth'){console.log(JSON.stringify({loggedIn:true,authMethod:'claude.ai',apiProvider:'firstParty'}));process.exit(0);}
const value=k=>args[args.indexOf(k)+1];
let input='';process.stdin.on('data',d=>{input+=d;});process.stdin.on('end',()=>{
 if(args.includes('--resume')){console.log(JSON.stringify({type:'result',is_error:false,num_turns:0,local_command:'rename',result:'Session renamed'}));process.exit(0);}
 fs.appendFileSync(${JSON.stringify(calls)},JSON.stringify({input})+'\\n');
 console.log(JSON.stringify({type:'result',session_id:value('--session-id'),is_error:false,result:'## ASC findings\\nNone.\\nASC-REVIEW high=0 medium=0 low=0\\n',subtype:'success',stop_reason:'end_turn',terminal_reason:'completed',modelUsage:{}}));
});`);
const requestFile=path.join(dir,'request.md');fs.writeFileSync(requestFile,'配布物の更新と利用先の変更をレビューする。\n');
const requests=()=>fs.existsSync(calls)?fs.readFileSync(calls,'utf8').trim().split('\n').map(l=>JSON.parse(l).input):[];
const reviewRunner=()=>{
 const pr={number:7,state:'OPEN',isDraft:false,merged:false,headRefOid:head,headRefName:'work',headRepository:{nameWithOwner:'o/r'},baseRefName:'main',baseRefOid:project.base,mergeStateStatus:'CLEAN',isMergeQueueEnabled:false,isInMergeQueue:false,body:'Relates to #1',closingIssuesReferences:{totalCount:0,nodes:[]}};
 const ok=data=>({status:0,stdout:JSON.stringify(data),stderr:''});
 return asked=>{const args=asked[0]==='api'&&asked[1]==='--hostname'?[asked[0],...asked.slice(3)]:asked;
  if(args[1]==='graphql'&&/pullRequest\(/.test(args[3]??'')&&!/commits\(first|reviews\(first/.test(args[3]))return ok({data:{repository:{pullRequest:{...pr,reviewThreads:{totalCount:0,pageInfo:{hasNextPage:false,endCursor:null},nodes:[]}}}}});
  if(/^repos\/o\/r\/compare\/main\.\.\./.test(args[1]??''))return ok({status:'ahead',ahead_by:1,behind_by:0,files:[],merge_base_commit:{sha:project.base}});
  return {status:1,stdout:'',stderr:'HTTP 404'};};
};
async function review(out,extra=[],options={}){
 return runHostSession({...sessionOptions(['claude',project.wt,'--name','dist 初回','--prompt-file',requestFile,'--diff-base','main','--distribution','--output-dir',out,...extra]),executable,matchDistribution:match,...options});
}
test('a mixed update: the Reviewer gets only the project\'s paths, and merge-check takes the review after matching again',async()=>{
 const out=path.join(dir,'review-one');
 await review(out);
 const request=requests().at(-1);
 assert.match(request,/diff --git a\/src\.js/);
 assert.doesNotMatch(request,/diff --git a\/\.agent-skill-chain\/managed-runtime\/v05\/USAGE\.md/);
 assert.ok(request.includes(JSON.stringify(MANAGED_USAGE)),'the matched paths are named');
 const entries=loadReviewStatus([path.join(out,'status.json')]);
 assert.equal(entries[0].status.diff.distribution.to,'0.5.2');
 const evidence=mergeCheck({repo:'o/r',pr:7,head,base:'main',reviewStatus:entries},{runner:reviewRunner(),sleep:()=>{},matchDistribution:match}).items.find(i=>i.name==='reviewEvidence');
 assert.equal(evidence.status,'pass',evidence.detail);
 // The same review is not taken when the release no longer matches (here: it cannot be fetched).
 const offline=mergeCheck({repo:'o/r',pr:7,head,base:'main',reviewStatus:entries},{runner:reviewRunner(),sleep:()=>{},matchDistribution:options=>distributionMatch({...options,fetch:()=>{throw Error('offline');},version:'0.5.2'})}).items.find(i=>i.name==='reviewEvidence');
 assert.equal(offline.status,'fail');assert.match(offline.detail,/not the ones the release matches/);
});
test('a split review keeps the exclusion in every part, and merge-check takes all the parts',async()=>{
 fs.rmSync(calls,{force:true});
 const out=path.join(dir,'review-split');
 await review(out,[],{diffMaxBytes:4096+4600});
 assert.ok(requests().length>1,'split into parts');
 for(const request of requests())assert.doesNotMatch(request,/diff --git a\/\.agent-skill-chain\/managed-runtime\/v05\/USAGE\.md/);
 const entries=loadReviewStatus(expandReviewDirs([out]).map(d=>path.join(d,'status.json')));
 assert.ok(entries.every(e=>e.status.diff.distribution?.to==='0.5.2'));
 const evidence=mergeCheck({repo:'o/r',pr:7,head,base:'main',reviewStatus:entries},{runner:reviewRunner(),sleep:()=>{},matchDistribution:match}).items.find(i=>i.name==='reviewEvidence');
 assert.equal(evidence.status,'pass',evidence.detail);
});
test('review-run asks host-session for the match on a first review of a mixed update',async()=>{
 const seen=[];
 await runReviewRun([project.wt,'--base','main','--no-test','fixture without tests','--request-file',requestFile],{host:'claude',cli:'/pkg/bin/asc-v05.mjs',ghIssue:()=>{throw Error('no gh');},sessionTexts:()=>({texts:null,reason:'test'}),configDirectory:tempDir('asc-dr-config-',dir),
  riskDistribution:(wt,mb,h)=>{const m=match({cwd:wt,mergeBase:mb,head:h});return {kind:m.kind,reason:m.reason,from:m.from,to:m.to,release:m.release,excluded:m.excluded.length,excludedSha256:m.excludedSha256,residual:m.residual,line:'line'};},
  runHostSession:options=>{seen.push(options);throw Error('stop after the launch options');}});
 assert.equal(seen.length,1,'host-session was launched');assert.equal(seen[0].distribution,true);
});
