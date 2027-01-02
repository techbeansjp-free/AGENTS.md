import {test} from 'node:test';import assert from 'node:assert/strict';
import crypto from 'node:crypto';import zlib from 'node:zlib';import {spawnSync} from 'node:child_process';import {fileURLToPath} from 'node:url';
import {tempDir} from './helpers/temp-dir.mjs';
import {baselinePin,defaultCommand,parseArgs,parseSums,render,repoOfUrl,tarEntry} from '../docs/evidence/shared-harness/baseline-pin.mjs';
import {directGit} from './helpers/direct-git.mjs';
// #2901: git without the macOS xcrun shim (direct-git.mjs, #2421), before the tests start any git.
directGit();
const script=fileURLToPath(new URL('../docs/evidence/shared-harness/baseline-pin.mjs',import.meta.url));
// #2003 K3: the baseline pin against a real Git repository and a fake gh (API and release download) and Host CLI.
// Each failing test changes one fact of a consistent world.
const REPO='o/r';
const sha=b=>crypto.createHash('sha256').update(b).digest('hex');

function tgz(files){
 const blocks=[];
 for(const [name,text] of Object.entries(files)){
  const body=Buffer.from(text),h=Buffer.alloc(512);
  h.write(name,0);h.write('0000644\0',100);h.write('0000000\0',108);h.write('0000000\0',116);
  h.write(body.length.toString(8).padStart(11,'0')+'\0',124);h.write('00000000000\0',136);h.write('0',156);h.write('ustar\0',257);h.write('00',263);
  h.fill(' ',148,156);let sum=0;for(const b of h)sum+=b;h.write(sum.toString(8).padStart(6,'0')+'\0 ',148);
  blocks.push(h,body,Buffer.alloc((512-body.length%512)%512));
 }
 return zlib.gzipSync(Buffer.concat([...blocks,Buffer.alloc(1024)]));
}

function repoFixture(){
 const root=tempDir('asc-baseline-');
 const git=(...a)=>{const p=spawnSync('git',['-C',root,...a],{encoding:'utf8'});assert.equal(p.status,0,p.stderr);return p.stdout.trim();};
 git('init','-q','-b','main');git('-c','user.name=t','-c','user.email=t@e','commit','-q','--allow-empty','-m','base');
 const base=git('rev-parse','HEAD');git('update-ref','refs/remotes/origin/main',base);git('remote','add','origin','https://github.com/o/r.git');
 return {root,base,git};
}

function world(base){
 const tarball=tgz({'package/package.json':JSON.stringify({name:'agent-skill-chain',version:'0.5.9'})});
 const assets={'agent-skill-chain-0.5.9.tgz':tarball,'source-commit.txt':Buffer.from(base+'\n')};
 assets.SHA256SUMS=Buffer.from(`${sha(tarball)}  agent-skill-chain-0.5.9.tgz\n`);
 return {base,remoteBase:base,tag:'v0.5.9',tagCommit:base,assets,digest:{},issues:{2003:{state:'open',title:'t'},5:{state:'closed',state_reason:'completed',closed_at:'2026-12-01T00:00:00Z',title:'d'},7:{state:'open',pull_request:{},title:'p'}},
  pulls:{7:{state:'closed',merged_at:'2026-12-01T00:00:00Z',merge_commit_sha:'b'.repeat(40),head:{sha:'a'.repeat(40)},draft:false,title:'p'}},hosts:{claude:'2.1.323 (Claude Code)'}};
}

function deps(w,log=[]){
 const ok=d=>({status:0,stdout:JSON.stringify(d),stderr:''}),missing={status:1,stdout:'',stderr:'gh: Not Found (HTTP 404)'};
 const runner=args=>{
  log.push(args);const route=args[1];
  if(w.fail?.(route))return w.fail(route);
  if(route===`repos/${REPO}/branches/main`)return ok({commit:{sha:w.remoteBase}});
  if(route===`repos/${REPO}/releases/latest`||route===`repos/${REPO}/releases/tags/${w.tag}`)return ok({tag_name:w.tag,published_at:'2026-12-01T00:00:00Z',draft:false,prerelease:false,
   assets:Object.entries(w.assets).map(([name,body])=>({name,size:body.length,digest:w.digest[name]??`sha256:${sha(body)}`}))});
  if(route===`repos/${REPO}/commits/refs/tags/${w.tag}`)return ok({sha:w.tagCommit});
  let m=/^repos\/o\/r\/issues\/(\d+)$/.exec(route);if(m)return w.issues[m[1]]?ok(w.issues[m[1]]):missing;
  m=/^repos\/o\/r\/pulls\/(\d+)$/.exec(route);if(m)return w.pulls[m[1]]?ok(w.pulls[m[1]]):missing;
  return missing;
 };
 const command=(cmd,args,options)=>{
  if(cmd==='git')return defaultCommand(cmd,args,options);
  if(cmd==='gh'){log.push(args);const name=args[args.indexOf('--pattern')+1],body=w.download?.(name)??w.assets[name];return body?{status:0,stdout:body,stderr:''}:{status:1,stdout:Buffer.alloc(0),stderr:'no asset'};}
  return w.hosts[cmd]?{status:0,stdout:w.hosts[cmd]+'\n',stderr:''}:{status:null,stdout:'',stderr:'',error:Error(`spawn ${cmd} ENOENT`)};
 };
 return {runner,command,now:()=>new Date('2026-12-02T00:00:00Z')};
}

const OPTIONS=root=>({repoRoot:root,repo:null,remote:'origin',base:'main',release:null,hosts:['claude'],issues:[2003,5],prs:[7]});
function run(change=()=>{},opt={}){
 const f=repoFixture(),w=world(f.base);change(w,f);const log=[];
 return {r:baselinePin({...OPTIONS(f.root),...opt},deps(w,log)),log,f};
}
const reasons=r=>r.failures.map(x=>`${x.item}: ${x.reason}`).join('\n');

test('a consistent world passes with every field filled and only read-only gh calls',()=>{
 const {r,log,f}=run();
 assert.equal(r.passed,true,reasons(r));
 assert.equal(r.repo,REPO);assert.equal(r.base.sha,f.base);assert.equal(r.base.headContainsBase,true);
 assert.equal(r.release.tag,'v0.5.9');assert.equal(r.release.version,'0.5.9');assert.equal(r.release.commit,f.base);
 assert.equal(r.release.tarball.sha256,sha(world(f.base).assets['agent-skill-chain-0.5.9.tgz']));
 assert.deepEqual(r.host.clis.map(c=>[c.name,c.version]),[['claude','2.1.323']]);assert.match(r.host.git,/^\d+\.\d+/);
 assert.deepEqual(r.issues.map(i=>[i.number,i.state,i.stateReason]),[[2003,'OPEN',null],[5,'CLOSED','completed']]);
 assert.deepEqual(r.prs.map(p=>[p.number,p.state,p.mergeCommit]),[[7,'MERGED','b'.repeat(40)]]);
 for(const a of log)assert.ok(a[0]==='api'&&a.length===2||a[0]==='release'&&a[1]==='download'&&a.includes('-'),JSON.stringify(a));
 const md=render(r);
 assert.match(md,new RegExp(`\\| main（完全SHA） \\| \`${f.base}\``));assert.match(md,/\| Issue \| #5 \| CLOSED \| completed/);assert.match(md,/すべての項目を読み、照合が一致した。/);
});

for(const [label,change,item,pattern] of [
 ['a tarball that differs from SHA256SUMS',w=>{w.assets.SHA256SUMS=Buffer.from(`${'0'.repeat(64)}  agent-skill-chain-0.5.9.tgz\n`);},'release',/differs from SHA256SUMS/],
 ['a download that differs from the digest GitHub reports (same size)',w=>{w.digest['agent-skill-chain-0.5.9.tgz']=`sha256:${'0'.repeat(64)}`;},'release',/differs from the digest GitHub reports/],
 ['a download whose size differs from the release',w=>{w.download=n=>n.endsWith('.tgz')?Buffer.concat([w.assets[n],Buffer.from('x')]):null;},'release',/bytes but the release lists/],
 ['a tag that could be read as an option',w=>{w.tag='--repo';},'release',/no usable tag/],
 ['an asset without a reported digest',w=>{w.digest['SHA256SUMS']='';},'release',/no sha256 digest for SHA256SUMS/],
 ['SHA256SUMS without the tarball line',w=>{w.assets.SHA256SUMS=Buffer.from(`${'1'.repeat(64)}  other.tgz\n`);},'release',/no line for agent-skill-chain/],
 ['a malformed SHA256SUMS',w=>{w.assets.SHA256SUMS=Buffer.from('not a sum\n');},'release',/malformed line/],
 ['source-commit.txt naming another commit',w=>{w.assets['source-commit.txt']=Buffer.from('c'.repeat(40));},'release',/source-commit.txt names/],
 ['a tarball whose package.json version differs from the tag',w=>{w.assets['agent-skill-chain-0.5.9.tgz']=tgz({'package/package.json':'{"version":"0.5.8"}'});w.assets.SHA256SUMS=Buffer.from(`${sha(w.assets['agent-skill-chain-0.5.9.tgz'])}  agent-skill-chain-0.5.9.tgz\n`);},'release',/carries version 0.5.8/],
 ['a release without SHA256SUMS',w=>{delete w.assets.SHA256SUMS;},'release',/0 assets matching SHA256SUMS/],
 ['an unreadable release response',w=>{w.fail=r=>r.endsWith('releases/latest')?{status:0,stdout:'<html>',stderr:''}:null;},'release',/returned no JSON/],
 ['a failing gh API',w=>{w.fail=r=>r.includes('/commits/')?{status:1,stdout:'',stderr:'HTTP 502\nretry later'}:null;},'release',/HTTP 502/],
 ['a local base behind GitHub',w=>{w.remoteBase='d'.repeat(40);},'base',/fetch origin and run again/],
 ['a missing Host CLI',w=>{delete w.hosts.claude;},'host claude',/ENOENT/],
 ['a Host CLI without a version',w=>{w.hosts.claude='unknown';},'host claude',/--version failed/],
]){
 test(`fails on ${label}`,()=>{
  const {r}=run(change);
  assert.equal(r.passed,false);
  const hit=r.failures.find(x=>x.item===item);assert.ok(hit,reasons(r));assert.match(hit.reason,pattern);
  assert.match(render(r),/失敗 \d+件（この基点は固定できていない）/);
 });
}

test('fails on an Issue that does not exist and on a pull request passed as an Issue, keeping the other rows',()=>{
 const {r}=run(()=>{},{issues:[2003,404,7],prs:[]});
 assert.equal(r.passed,false);
 assert.deepEqual(r.failures.map(x=>x.item),['issue #404','issue #7']);
 assert.match(r.failures[0].reason,/Not Found/);assert.match(r.failures[1].reason,/is a pull request/);
 assert.equal(r.issues[0].state,'OPEN');assert.equal(r.issues[1].error,true);
 assert.match(render(r),/\| Issue \| #404 \| （読めない） \|/);
});

test('fails on an Issue number passed as a PR, and a multi-line reason stays one list item',()=>{
 const {r}=run((w)=>{w.fail=x=>x.endsWith('pulls/2003')?{status:1,stdout:'',stderr:'gh: Not Found\n(HTTP 404)'}:null;},{issues:[],prs:[2003]});
 assert.equal(r.passed,false);assert.deepEqual(r.failures.map(x=>x.item),['pr #2003']);
 const md=render(r);assert.match(md,/- pr #2003：.*Not Found \(HTTP 404\)/);assert.doesNotMatch(md,/\n\(HTTP 404\)/);
});

test('fails on a missing remote-tracking base and on a remote that is not on GitHub',()=>{
 let {r}=run((w,f)=>f.git('update-ref','-d','refs/remotes/origin/main'));
 assert.equal(r.passed,false);assert.ok(r.failures.some(x=>x.item==='base'),reasons(r));assert.equal(r.base,null);
 ({r}=run((w,f)=>f.git('remote','set-url','origin','/srv/r.git')));
 assert.equal(r.passed,false);assert.match(r.failures[0].reason,/not a GitHub repository/);assert.equal(r.release,null);
});

test('a release named with --release is labelled as such, not as the latest',()=>{
 const {r}=run(()=>{},{release:'v0.5.9'});
 assert.equal(r.passed,true,reasons(r));assert.equal(r.release.latest,false);
 assert.match(render(r),/\| 指定したrelease \| `v0.5.9`/);assert.doesNotMatch(render(r),/最新release/);
 const {r:missing}=run((w)=>{w.fail=x=>x.includes('releases/tags/')?{status:1,stdout:'',stderr:'Not Found'}:null;},{release:'v0.5.9'});
 assert.equal(missing.passed,false);assert.match(render(missing),/\| 指定したrelease \| （読めない） \|/);
});

test('the remote host must be exactly github.com',()=>{
 for(const ok of ['https://github.com/o/r.git','https://github.com/o/r','https://x-access-token@github.com/o/r.git','git@github.com:o/r.git','ssh://git@github.com/o/r.git'])assert.equal(repoOfUrl(ok),'o/r',ok);
 for(const bad of ['https://notgithub.com/o/r.git','git@notgithub.com:o/r.git','https://github.com.evil.test/o/r','https://evil.test/github.com/o/r','/srv/github.com/o/r.git','https://github.com/o/r/x'])assert.equal(repoOfUrl(bad),null,bad);
});

test('helpers: SHA256SUMS lines, tar entries and arguments',()=>{
 assert.deepEqual([...parseSums(`${'a'.repeat(64)}  x.tgz\n${'b'.repeat(64)} *y\n`)],[['x.tgz','a'.repeat(64)],['y','b'.repeat(64)]]);
 assert.throws(()=>parseSums(''),/empty/);assert.throws(()=>parseSums(`${'a'.repeat(64)}  x\n${'a'.repeat(64)}  x\n`),/twice/);
 assert.equal(String(tarEntry(tgz({'package/a':'1','package/package.json':'{"v":2}'}),'package/package.json')),'{"v":2}');
 assert.equal(tarEntry(tgz({'package/a':'1'}),'package/package.json'),null);
 const o=parseArgs(['--issue','1,2','--issue','2','--pr','3','--host','codex','--markdown']);
 assert.deepEqual([o.issues,o.prs,o.hosts,o.markdown],[[1,2],[3],['codex'],true]);
 assert.deepEqual(parseArgs(['--pr','1']).hosts,['claude']);
 // An empty target: without --issue or --pr the baseline is not pinned (argument error, exit 1).
 assert.throws(()=>parseArgs([]),/--issue or --pr/);assert.throws(()=>parseArgs(['--host','claude']),/--issue or --pr/);
 const empty=spawnSync(process.execPath,[script],{encoding:'utf8'});assert.equal(empty.status,1);assert.match(empty.stderr,/--issue or --pr/);
 for(const bad of [['--issue','x'],['--issue','0'],['--repo','nope'],['--base','a..b'],['--host','a b'],['--zzz'],['--issue'],['--issue','1','--release','-x']])assert.throws(()=>parseArgs(bad),undefined,bad.join(' '));
 const p=spawnSync(process.execPath,[script,'--issue','abc'],{encoding:'utf8'});assert.equal(p.status,1);assert.match(p.stderr,/issue numbers/);
});
