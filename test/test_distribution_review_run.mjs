// #2843: the distribution-only path of review-run, risk-check and host-session (no Reviewer), its stop on an open
// review, and the host of the official release (github.com whatever GH_HOST names).
import {test} from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';
import {setup,INITIAL} from './helpers/review-run-fixtures.mjs';
import {riskCheck,verdictLine} from '../src/risk-check.mjs';
import {sessionOptions,contextDiff} from '../src/host-session.mjs';
import {ghReleaseFetch,OFFICIAL_RELEASE_REPO} from '../src/distribution-match.mjs';

const RUNTIME='.agent-skill-chain/runtime.json';
const match=(kind,{residual=[]}={})=>({kind,from:'0.5.1',to:'0.5.2',release:{tag:'v0.5.2',tarballSha256:'a'.repeat(64)},mergeBase:null,excluded:[RUNTIME],excludedSha256:'b'.repeat(64),residual});
// What src/distribution-match.mjs riskDistribution returns for a match (the fields risk-check and review-run read).
const risk=m=>()=>({kind:m.kind,reason:m.reason,from:m.from,to:m.to,release:m.release,excluded:m.excluded.length,excludedSha256:m.excludedSha256,residual:m.residual,line:`ASC distribution: ${m.kind} (fake)`});
const updated=t=>{const f=setup(t,{file:RUNTIME,text:'{"version":"0.5.1"}\n'});f.commit(RUNTIME,'{"version":"0.5.2"}\n','update ASC');fs.writeFileSync(f.requestFile,'原文');return f;};

test('review-run: a change that matches the official release as a whole launches no Reviewer and names merge-check --distribution',async t=>{
 const f=updated(t);
 const r=await f.run([],{riskDistribution:risk(match('distribution-only'))});
 assert.equal(r.exitCode,0,r.stdout);
 assert.equal(f.launches().length,0,'no Reviewer');
 assert.match(r.stdout,/^ASC distribution: distribution-only \(fake\)$/m);
 assert.match(r.stdout,/path=normal distribution=only .*merge-check <owner\/repo> <PR> --head <完全HEAD> --base <マージ先> --distribution/);
 // A mixed match is reviewed (the Reviewer gets the rest; test_distribution_review.mjs checks what it gets).
 const g=updated(t);g.review(INITIAL);
 const mixed=await g.run(['--request-file',g.requestFile],{riskDistribution:risk(match('mixed',{residual:['lib/app.js']}))});
 assert.equal(g.launches().length,1,mixed.stdout);
});
test('review-run: an open finding of an earlier review is re-checked, not passed over by a distribution-only match',async t=>{
 const f=updated(t);f.review(INITIAL);
 const first=await f.run(['--request-file',f.requestFile],{riskDistribution:()=>null});
 assert.equal(first.exitCode,0,first.stdout);assert.equal(f.launches().length,1);
 f.commit(RUNTIME,'{"version":"0.5.3"}\n','update ASC again');
 f.review('## ASC findings\n- M1 add ignores strings: unresolved (lib/calc.mjs:1)\n- L1 naming: resolved\nASC-REVIEW high=0 medium=1 low=0\n');
 const again=await f.run([],{riskDistribution:risk(match('distribution-only'))});
 assert.equal(f.launches().length,2,'the re-check is launched');
 assert.doesNotMatch(again.stdout,/distribution=only/);
});
test('risk-check: the verdict names the distribution match; a change of no runtime.json does not ask for one',t=>{
 const f=updated(t);
 for(const [kind,pattern] of [['distribution-only',/^ASC risk-check: path=normal distribution=only — 独立レビューは要らない.*--distribution/],['mixed',/^ASC risk-check: path=normal distribution=mixed — 独立レビューを行う。公式の配布物と一致する1個のpath/]]){
  const r=riskCheck(f.repo,'main',{distribution:risk(match(kind,{residual:kind==='mixed'?['lib/app.js']:[]}))});
  assert.equal(r.distribution.kind,kind);assert.match(verdictLine(r,null),pattern);
  if(kind==='distribution-only')assert.match(verdictLine(r,'/saved/r.json'),/全結果のJSON: \/saved\/r\.json$/);
 }
 const g=setup(t);g.commit('lib/calc.mjs','export const add=(a,b)=>a+b+0;\n','no update');
 let asked=0;const r=riskCheck(g.repo,'main',{distribution:()=>{asked++;return null;}});
 assert.equal(asked,0);assert.equal(r.distribution,undefined);assert.doesNotMatch(verdictLine(r,null),/distribution=/);
});
test('host-session --distribution: a change that matches as a whole is refused before any launch',async t=>{
 const f=updated(t);
 const out=path.join(f.root,'hs-out');
 const options=sessionOptions(['claude',f.repo,'--name','repo 初回','--prompt-file',f.requestFile,'--diff-base','main','--output-dir',out,'--distribution']);
 await assert.rejects(f.deps.runHostSession({...options,matchDistribution:()=>match('distribution-only')}),/no Reviewer is launched: check it with merge-check --distribution\. Nothing was launched/);
 assert.equal(f.launches().length,0);
});
test('ghReleaseFetch reads the release of github.com whatever GH_HOST names',()=>{
 const calls=[];
 const spawn=(cmd,args,opts)=>{calls.push({cmd,args,env:opts.env});const dir=args[args.indexOf('--dir')+1];fs.writeFileSync(path.join(dir,'SHA256SUMS'),'x  agent-skill-chain-0.5.2.tgz\n');fs.writeFileSync(path.join(dir,'agent-skill-chain-0.5.2.tgz'),'t');return {status:0,stdout:'',stderr:''};};
 const got=ghReleaseFetch('0.5.2',{spawn,env:{GH_HOST:'evil.example',PATH:'/bin'}});
 assert.equal(got.sums,'x  agent-skill-chain-0.5.2.tgz\n');
 const [call]=calls;
 assert.equal(call.args[call.args.indexOf('--repo')+1],`github.com/${OFFICIAL_RELEASE_REPO}`);
 assert.equal(call.env.GH_HOST,'github.com');assert.equal(call.env.PATH,'/bin');
 ghReleaseFetch('0.5.2',{spawn,sumsOnly:true,env:{}});
 assert.equal(calls[1].env.GH_HOST,'github.com');assert.ok(!calls[1].args.includes('agent-skill-chain-0.5.2.tgz'));
});
test('the review context reads only the paths the Reviewer is shown; the record keeps every covered path',()=>{
 const diff={text:'diff --git a/lib/app.js b/lib/app.js\n',record:{coveredPathList:[RUNTIME,'lib/app.js'],distribution:{to:'0.5.2',excludedPathList:[RUNTIME]}}};
 const shown=contextDiff(diff);
 assert.deepEqual(shown.record.coveredPathList,['lib/app.js']);assert.equal(shown.text,diff.text);
 assert.deepEqual(diff.record.coveredPathList,[RUNTIME,'lib/app.js'],'the record is not changed');
 const plain={text:'x',record:{coveredPathList:['a']}};assert.equal(contextDiff(plain),plain);
});
