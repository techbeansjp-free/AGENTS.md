/**
 * The exec-time shim reads where a refspec without a colon goes as git does, by one rule for a push with and without
 * refspecs: a matching refspec of remote.<remote>.push (its + forces the push too), else, with push.default upstream
 * (or tracking), the upstream of that branch (branch.<name>.merge), else the same name. HEAD and @ are not mapped, nor
 * is a --delete. A push to a work branch with the default configuration gains no refusal.
 *
 * The git oracle test runs the real git with --dry-run --porcelain against a bare repository in a temporary directory
 * (no network, nothing written there) and holds the shim to the destination git itself prints.
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {shimShape} from '../src/exec-shim.mjs';
import {tempDir} from './helpers/temp-dir.mjs';
import {directGit} from './helpers/direct-git.mjs';
// #2901: git without the macOS xcrun shim (direct-git.mjs, #2421), before the tests start any git.
directGit();

const shape=(words,config,current='other')=>shimShape('git',words,{config,current});
const UP=[['push.default','upstream'],['branch.feature.merge','refs/heads/main'],['branch.feature.remote','origin']];

test('a refspec without a colon goes where git maps it: the upstream with push.default=upstream, remote.<name>.push',()=>{
 // the two reported forms
 assert.equal(shape(['push','origin','feature'],UP),'default');
 assert.equal(shape(['push','origin','feature'],[['remote.origin.push','+refs/heads/feature:refs/heads/main']]),'force');
 // the same rule, other spellings
 assert.equal(shape(['push','origin','feature'],[['push.default','tracking'],['branch.feature.merge','refs/heads/main']]),'default');
 assert.equal(shape(['push','origin','feature'],[['push.default','upstream'],['branch.feature.merge','main']]),'default');
 assert.equal(shape(['push','origin','refs/heads/feature'],UP),'default');
 assert.equal(shape(['push','-u','origin','feature'],UP,'feature'),'default');
 assert.equal(shape(['push','origin','x','feature'],UP),'default');
 assert.equal(shape(['push','origin','feature'],[['remote.origin.push','refs/heads/feature:refs/heads/main']]),'default');
 assert.equal(shape(['push','origin','feature'],[['remote.origin.push','refs/heads/*:refs/heads/main']]),'default');
 assert.equal(shape(['push','origin','feature'],[['remote.origin.push','+refs/heads/*:refs/heads/*']]),'force');
 assert.equal(shape(['push','origin','v1'],[['remote.origin.push','refs/tags/*:refs/heads/main']]),'default');
 // a refspec of remote.<name>.push that does not match leaves the upstream rule (git reads both, in this order)
 assert.equal(shape(['push','origin','feature'],[['remote.origin.push','refs/heads/zzz:refs/heads/q'],...UP]),'default');
 // a short source is read as each ref git may take it for (heads/feature, origin/main), and a negative refspec of the
 // remote that matches it leaves the next rule's destination too
 assert.equal(shape(['push','origin','heads/feature'],UP),'default');
 assert.equal(shape(['push','origin','origin/main'],[['remote.origin.push','refs/remotes/origin/*:refs/heads/*']]),'default');
 assert.equal(shape(['push','origin','feature'],[['remote.origin.push','^refs/heads/feature'],['remote.origin.push','refs/heads/*:refs/heads/x/*'],...UP]),'default');
 // the remote the push goes to: its own remote.<name>.push
 assert.equal(shape(['push','up','feature'],[['remote.up.push','refs/heads/feature:refs/heads/main']]),'default');
});

test('a push to a work branch gains no refusal',()=>{
 for(const [words,config,current] of [
  [['push','origin','feature'],[],'feature'],
  [['push','-u','origin','feature'],[],'feature'],
  [['push','origin','feature'],[['branch.feature.merge','refs/heads/main']],'feature'],
  [['push','origin','feature'],[['push.default','simple'],['branch.feature.merge','refs/heads/main']],'feature'],
  [['push','origin','feature'],[['push.default','current'],['branch.feature.merge','refs/heads/main']],'feature'],
  [['push','origin','feature'],[['push.default','upstream'],['branch.feature.merge','refs/heads/feature']],'feature'],
  [['push','origin','feature'],[['remote.origin.push','refs/heads/*:refs/heads/*']],'feature'],
  [['push','origin','feature'],[['remote.origin.push','refs/heads/*:refs/heads/x/*']],'feature'],
  [['push','origin','feature'],[['remote.origin.push','refs/heads/f*:refs/heads/ma*']],'feature'],
  [['push','origin','feature'],[['remote.up.push','+refs/heads/feature:refs/heads/main']],'feature'],
  [['push','origin','HEAD'],UP,'feature'],[['push','origin','@'],UP,'feature'],
  [['push','origin','--delete','feature'],UP,'other'],[['push','origin','feature:feature'],UP,'other'],
  [['push','origin','v1'],UP,'other'],
 ])assert.equal(shimShape('git',words,{config,current}),null,`${words.join(' ')} ${JSON.stringify(config)}`);
});

const REAL_GIT=spawnSync('sh',['-c','command -v git'],{encoding:'utf8'}).stdout.trim();
const ENV={...Object.fromEntries(Object.entries(process.env).filter(([k])=>!k.startsWith('GIT_'))),GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:'/dev/null',
 GIT_AUTHOR_NAME:'t',GIT_AUTHOR_EMAIL:'t@example.invalid',GIT_COMMITTER_NAME:'t',GIT_COMMITTER_EMAIL:'t@example.invalid'};

test('the shim stops exactly the pushes that the real git sends to main (git push --dry-run against a local bare repository)',t=>{
 const root=tempDir('asc-shim-push-map-');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const work=path.join(root,'work'),bare=path.join(root,'remote.git');
 const g=(cwd,...a)=>{const r=spawnSync(REAL_GIT,a,{cwd,env:ENV,encoding:'utf8'});return r;};
 fs.mkdirSync(work);
 g(work,'init','-q','-b','main');g(work,'-c','commit.gpgsign=false','commit','-q','--allow-empty','-m','init');
 g(root,'clone','-q','--bare',work,bare);g(work,'remote','add','origin',bare);g(work,'fetch','-q','origin');
 g(work,'checkout','-q','-b','feature');g(work,'-c','commit.gpgsign=false','commit','-q','--allow-empty','-m','f');
 g(work,'branch','-q','--set-upstream-to=origin/main','feature');g(work,'tag','v1');g(work,'checkout','-q','-b','other');
 const configs=[[['remote.origin.push','refs/remotes/origin/*:refs/heads/*']],[],[['push.default','upstream']],[['push.default','tracking']],[['push.default','simple']],[['push.default','current']],
  [['remote.origin.push','+refs/heads/feature:refs/heads/main']],[['remote.origin.push','refs/heads/feature:refs/heads/main']],
  [['remote.origin.push','refs/heads/*:refs/heads/x/*']],[['remote.origin.push','refs/heads/zzz:refs/heads/q'],['push.default','upstream']],
  [['remote.origin.push','refs/tags/*:refs/heads/*']]];
 for(const config of configs)for(const spec of ['feature','refs/heads/feature','heads/feature','HEAD','v1','origin/main']){
  const c=config.flatMap(([k,v])=>['-c',`${k}=${v}`]);
  const r=g(work,...c,'push','--dry-run','--porcelain','origin',spec);
  const line=r.stdout.split('\n').find(l=>/^[ *+!=-]\t/.test(l));
  assert.ok(line,`${spec} ${JSON.stringify(config)}: ${r.stderr}`);
  const [flag,refs]=line.split('\t'),dst=refs.slice(refs.lastIndexOf(':')+1);
  const listed=g(work,'config','-z','--list');
  const all=[...listed.stdout.split('\0').filter(Boolean).map(e=>{const n=e.indexOf('\n');return n<0?[e,undefined]:[e.slice(0,n),e.slice(n+1)];}),...config];
  const got=shimShape('git',['push','origin',spec],{config:all,current:'other'});
  const forced=flag==='+'||config.some(([k,v])=>k==='remote.origin.push'&&v.startsWith('+')&&dst==='refs/heads/main');
  const want=dst==='refs/heads/main'?forced?'force':'default':null;
  assert.equal(got,want,`${spec} ${JSON.stringify(config)}: git sent ${refs}`);
 }
});
