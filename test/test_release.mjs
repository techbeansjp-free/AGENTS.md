import {test} from 'node:test';
import assert from 'node:assert/strict';
import {checks,verify,publish,nextVersion,releaseVersion,pullScanPages} from '../scripts/release.mjs';
const sha='a'.repeat(40),head='b'.repeat(40),repo='example/repo';
const content=value=>({content:Buffer.from(value).toString('base64')});
function verification(overrides={}){
 return async route=>{
  if(Object.hasOwn(overrides,route))return overrides[route];
  if(route.endsWith('/commits/main'))return {sha,commit:{tree:{sha:'tree'}}};
  if(route.includes('/contents/package.json'))return content('{"version":"0.5.0"}');
  if(route.includes('/contents/.github/workflows/'))return content(('\n      - uses: actions/checkout@v4\n        with:\n          ref: ${{ github.event.pull_request.head.sha }}\n      - uses: actions/setup-node@v4').repeat(route.includes('/ci.yml')?3:1));
  if(route.includes('/pulls?'))return [{number:12,merged_at:'date',merge_commit_sha:sha,base:{ref:'main'},head:{sha:head,repo:{full_name:repo}}}];
  if(route.endsWith(`/commits/${head}`))return {commit:{tree:{sha:'tree'}}};
  if(route.includes('/actions/runs/')){const i=Number(route.split('/').at(-1));const name=checks[i];const file=name.startsWith('worktree (')?'worktree-execution.yml':name==='macos'?'native-verification.yml':name.startsWith('base validator')?'trusted-quality.yml':'ci.yml';return {path:`.github/workflows/${file}`,head_sha:head,event:file==='trusted-quality.yml'?'pull_request_target':'pull_request',status:'completed',conclusion:'success'};}
  if(route.includes('/actions/runs?event=merge_group'))return {workflow_runs:[]};
  if(route.includes('/check-runs?'))return {check_runs:checks.map((name,id)=>({id,name,details_url:`https://github.com/${repo}/actions/runs/${id}/job/1`,app:{slug:'github-actions'},head_sha:head,status:'completed',conclusion:'success'}))};
  throw Error(`Unexpected route ${route}`);
 };
}
// #2795: the push runs of native-verification.yml on main; the newest decided macos job says whether macos on main passes.
const mainMacosList=`/repos/${repo}/actions/workflows/native-verification.yml/runs?branch=main&event=push&status=completed&per_page=10`;
function mainMacos(...conclusions){
 const routes={[mainMacosList]:{workflow_runs:conclusions.map((_,i)=>({id:900+i,event:'push',head_branch:'main',path:'.github/workflows/native-verification.yml',conclusion:'failure'}))}};
 // 'not-acquired': cancelled before any step (no runner); 'cancelled': cancelled after its steps started (a timeout).
 conclusions.forEach((conclusion,i)=>{const job=conclusion==='not-acquired'?{conclusion:'cancelled',steps:[]}:{conclusion,steps:[{name:'Set up job',status:'completed'}]};
  routes[`/repos/${repo}/actions/runs/${900+i}/jobs?filter=latest&per_page=100`]={jobs:[{name:'macos',status:'completed',...job}]};});
 return routes;
}
test('release reuses only matching merged tree and completed checks',async()=>{
 assert.equal((await verify({api:verification(),repo,sha,version:'0.5.1'})).testedHead,head);
 for(const overrides of [
  {[`/repos/${repo}/commits/main`]:{sha:'c'.repeat(40)}},
  {[`/repos/${repo}/commits/${head}`]:{commit:{tree:{sha:'different'}}}},
  {[`/repos/${repo}/commits/${sha}/pulls?per_page=100`]:[],[`/repos/${repo}/pulls?state=closed&base=main&sort=updated&direction=desc&per_page=100&page=1`]:[]},
  {[`/repos/${repo}/commits/${head}/check-runs?filter=latest&per_page=100&page=1`]:{check_runs:[]}},
  {[`/repos/${repo}/contents/.github/workflows/ci.yml?ref=${sha}`]:content('implicit merge checkout')}
 ])await assert.rejects(verify({api:verification(overrides),repo,sha,version:'0.5.1',wait:{timeoutMs:0,sleep:async()=>{}}}));
});
test('release identifies the merged PR when the commit association is empty (#1684)',async()=>{
 const associated=`/repos/${repo}/commits/${sha}/pulls?per_page=100`,closed=page=>`/repos/${repo}/pulls?state=closed&base=main&sort=updated&direction=desc&per_page=100&page=${page}`;
 const merged={number:12,merged_at:'date',merge_commit_sha:sha,base:{ref:'main'},head:{sha:head,repo:{full_name:repo}}};
 const other={...merged,number:13,merge_commit_sha:'d'.repeat(40)},fork={...merged,number:14,head:{sha:head,repo:{full_name:'fork/repo'}}},branch={...merged,number:15,base:{ref:'develop'}},unmerged={...merged,number:16,merged_at:null},noRepo={...merged,number:17,head:{sha:head,repo:null}};
 const filler=Array.from({length:100},(_,i)=>({...other,number:1000+i}));
 const run=(pages,association=[])=>{const routes=[];const base=verification();const api=async route=>{routes.push(route);if(route===associated)return association;const page=/\/pulls\?state=closed.*&page=(\d+)$/.exec(route)?.[1];return page?pages[Number(page)-1]??[]:base(route);};return {api,routes};};
 for(const pages of [[[other,merged]],[filler,[merged]]]){
  const lookup=run(pages);const result=await verify({api:lookup.api,repo,sha,version:'0.5.1'});
  assert.equal(result.pr,12);assert.equal(result.testedHead,head);
  assert.deepEqual(lookup.routes.filter(r=>r.includes('/pulls?state=closed')),pages.map((_,i)=>closed(i+1)));
 }
 assert.equal((await verify({api:run([[merged]],[other]).api,repo,sha,version:'0.5.1'})).pr,12,'non-matching association falls back to the scan');
 const preferred=run([[merged]],[merged]);assert.equal((await verify({api:preferred.api,repo,sha,version:'0.5.1'})).pr,12);
 assert(!preferred.routes.some(r=>r.includes('/pulls?state=closed')),'association hit must not scan closed PRs');
 for(const candidates of [[other],[fork],[branch],[unmerged],[noRepo],[other,fork,branch,unmerged,noRepo]]){
  await assert.rejects(verify({api:run([candidates],candidates).api,repo,sha,version:'0.5.1'}),/No merged same-repository PR for source/);
 }
 const beyond=run([...Array.from({length:pullScanPages},()=>filler),[merged]]);
 await assert.rejects(verify({api:beyond.api,repo,sha,version:'0.5.1'}),new RegExp(`No merged same-repository PR for source .*scanned ${pullScanPages} of at most ${pullScanPages} pages`));
 assert.equal(beyond.routes.filter(r=>r.includes('/pulls?state=closed')).length,pullScanPages);
 await assert.rejects(verify({api:run([[merged,{...merged,number:18}]]).api,repo,sha,version:'0.5.1'}),/Ambiguous merged PR/);
 await assert.rejects(verify({api:run([],[merged,{...merged,number:18}]).api,repo,sha,version:'0.5.1'}),/Ambiguous merged PR/);
 const tree=run([[merged]]),treeApi=async route=>route.endsWith(`/commits/${head}`)?{commit:{tree:{sha:'different'}}}:tree.api(route);
 await assert.rejects(verify({api:treeApi,repo,sha,version:'0.5.1'}),/Merged tree differs from tested PR head/);
});
test('release waits for re-running required checks and keeps failing closed',async()=>{
 const checkRoute=`/repos/${repo}/commits/${head}/check-runs?filter=latest&per_page=100&page=1`;
 const base=verification(),states=status=>({check_runs:checks.map((name,id)=>({id,name,details_url:`https://github.com/${repo}/actions/runs/${id}/job/1`,app:{slug:'github-actions'},head_sha:head,...(name.startsWith('base validator')?status:{status:'completed',conclusion:'success'})}))});
 const sequence=(...steps)=>{let calls=0;const api=async route=>route===checkRoute?states(steps[Math.min(calls++,steps.length-1)]):base(route);return {api,calls:()=>calls};};
 let clock=0;const wait={timeoutMs:60_000,intervalMs:15_000,sleep:async ms=>{clock+=ms;},now:()=>clock};
 const settles=sequence({status:'in_progress',conclusion:null},{status:'queued',conclusion:null},{status:'completed',conclusion:'success'});
 assert.equal((await verify({api:settles.api,repo,sha,version:'0.5.1',wait})).testedHead,head);
 assert.equal(settles.calls(),3);
 clock=0;const fails=sequence({status:'in_progress',conclusion:null},{status:'completed',conclusion:'failure'});
 await assert.rejects(verify({api:fails.api,repo,sha,version:'0.5.1',wait}),/Required check not successful: base validator/);
 assert.equal(fails.calls(),2);
 clock=0;const stalls=sequence({status:'in_progress',conclusion:null});
 await assert.rejects(verify({api:stalls.api,repo,sha,version:'0.5.1',wait}),/Required check not successful: base validator/);
 assert.equal(stalls.calls(),5);
 clock=0;const failedFirst=sequence({status:'completed',conclusion:'failure'});
 await assert.rejects(verify({api:failedFirst.api,repo,sha,version:'0.5.1',wait}),/Required check not successful/);
 assert.equal(failedFirst.calls(),1);
});
test('release waits for a missing check and an unfinished workflow run, and names the failed check',async()=>{
 const checkRoute=`/repos/${repo}/commits/${head}/check-runs?filter=latest&per_page=100&page=1`,base=verification();
 const all=(transform=x=>x)=>({check_runs:checks.map((name,id)=>transform({id,name,details_url:`https://github.com/${repo}/actions/runs/${id}/job/1`,app:{slug:'github-actions'},head_sha:head,status:'completed',conclusion:'success'})).filter(Boolean)});
 let clock=0;const wait={timeoutMs:60_000,intervalMs:15_000,sleep:async ms=>{clock+=ms;},now:()=>clock};
 let calls=0;const missing=async route=>{if(route!==checkRoute)return base(route);const first=calls++===0;return all(r=>first&&r.name.startsWith('base validator')?null:r);};
 assert.equal((await verify({api:missing,repo,sha,version:'0.5.1',wait})).testedHead,head);
 assert.equal(calls,2);
 const validator=checks.findIndex(n=>n.startsWith('base validator'));let runCalls=0;clock=0;
 const runPending=async route=>{const r=await base(route);if(route.endsWith(`/actions/runs/${validator}`)&&runCalls++===0)return {...r,status:'in_progress',conclusion:null};return r;};
 assert.equal((await verify({api:runPending,repo,sha,version:'0.5.1',wait})).testedHead,head);
 assert.equal(runCalls,2);
 clock=0;const mixed=async route=>route===checkRoute?all(r=>r.name==='linux'?{...r,status:'in_progress',conclusion:null}:r.name.startsWith('base validator')?{...r,conclusion:'failure'}:r):base(route);
 await assert.rejects(verify({api:mixed,repo,sha,version:'0.5.1',wait}),/base validator.*completed\/failure/);
 clock=0;let mainCalls=0;const moved=async route=>route.endsWith('/commits/main')&&mainCalls++>0?{sha:'c'.repeat(40)}:route===checkRoute&&clock===0?all(r=>r.name==='linux'?{...r,status:'queued',conclusion:null}:r):base(route);
 await assert.rejects(verify({api:moved,repo,sha,version:'0.5.1',wait}),/Source must be current main/);
});
test('automatic version increments stable patches and reuses the same source tag',async()=>{
 const refs=[{ref:'refs/tags/v0.5.0',object:{type:'commit',sha:'old'}},{ref:'refs/tags/v0.5.1-alpha.0',object:{type:'commit',sha:'preview'}}];
 assert.equal(await nextVersion({api:async route=>route.includes('/contents/package.json')?content('{"version":"0.5.0"}'):refs,repo,sha}),'0.5.1');
 refs.push({ref:'refs/tags/v0.5.1',object:{type:'commit',sha}});
 assert.equal(await nextVersion({api:async route=>route.includes('/contents/package.json')?content('{"version":"0.5.0"}'):refs,repo,sha}),'0.5.1');
 assert.equal(releaseVersion('0.5.1-rc.0').prerelease,true);
 for(const bad of ['0.5.01','0.6.0','0.5.1/attack'])assert.throws(()=>releaseVersion(bad));
});
function server({published=false,draft=false,wrongTag=false,wrongAsset=false,latest='v0.5.0'}={}){
 const calls=[],assets=[],files={'package.tgz':Buffer.from('package')};let release=published||draft?{id:1,draft:!published,prerelease:false}:null;
 if(published)assets.push({id:2,name:'package.tgz'});
 const api=async(route,options={})=>{
  calls.push({route,...options});
  if(route.endsWith('/releases/latest'))return {tag_name:latest};
  if(route.includes('/git/ref/tags/'))return published||wrongTag?{object:{type:'commit',sha:wrongTag?'wrong':sha}}:null;
  if(route.includes('/releases?per_page'))return release?[{...release,tag_name:'v0.5.1'}]:[];
  if(route.endsWith('/git/refs'))return {};
  if(route.endsWith('/releases')&&options.method==='POST'){release={id:1,...options.body};return release;}
  if(route.includes('/assets?per_page'))return assets;
  if(route.endsWith('/releases/assets/2'))return Buffer.from(wrongAsset?'changed':'package');
  if(route.includes('/assets?name=')){assets.push({id:2,name:'package.tgz'});return {id:2};}
  if(route.endsWith('/releases/1')&&options.method==='PATCH')return {};
  throw Error(route);
 };
 return {api,calls,files};
}
test('publish creates draft, uploads then publishes; identical rerun performs no writes',async()=>{
 for(const published of [false,true]){
  const s=server({published});await publish({...s,repo,sha,version:'0.5.1',notes:'notes'});
  const writes=s.calls.filter(c=>c.method);
  if(published)assert.equal(writes.length,0);
  else{assert.equal(writes[1].body.draft,true);assert.equal(writes.at(-1).body.make_latest,'true');assert.equal(writes.at(-1).body.draft,false);}
 }
});
test('conflicting tags, assets and Latest downgrade never overwrite published data',async()=>{
 for(const options of [{wrongTag:true},{published:true,wrongAsset:true},{latest:'v0.5.2'}]){
  const s=server(options);await assert.rejects(publish({...s,repo,sha,version:'0.5.1',notes:'notes'}));assert.equal(s.calls.filter(c=>c.method).length,0);
 }
});

test('interrupted draft resumes and uploaded-byte mismatch prevents publication',async()=>{
 const recovered=server({draft:true});await publish({...recovered,repo,sha,version:'0.5.1',notes:'notes'});
 assert(!recovered.calls.some(c=>c.route.endsWith('/releases')&&c.method==='POST'));
 assert.equal(recovered.calls.at(-1).body.draft,false);
 const broken=server({wrongAsset:true});await assert.rejects(publish({...broken,repo,sha,version:'0.5.1',notes:'notes'}),/Uploaded asset differs/);
 assert(!broken.calls.some(c=>c.method==='PATCH'));
});
test('lookalike check names from wrong workflows cannot authorize release',async()=>{
 const api=verification({[`/repos/${repo}/actions/runs/0`]:{path:'.github/workflows/other.yml',head_sha:head,event:'pull_request',status:'completed',conclusion:'success'}});
 await assert.rejects(verify({api,repo,sha,version:'0.5.1'}),/Workflow run binding/);
});

test('automatic numbering respects the source floor without replacing an existing source tag',async()=>{
 const refs=[{ref:'refs/tags/v0.5.1',object:{type:'commit',sha:'old'}}];
 const api=async route=>route.includes('/contents/package.json')?content('{"version":"0.5.5"}'):refs;
 assert.equal(await nextVersion({api,repo,sha}),'0.5.5');
 refs.length=0;assert.equal(await nextVersion({api,repo,sha}),'0.5.5');
 refs.push({ref:'refs/tags/v0.5.5',object:{type:'commit',sha}});
 assert.equal(await nextVersion({api,repo,sha}),'0.5.5');
});
test('release requires every ci.yml linux check, including the engines lower bound (#2029)',async()=>{
 const {readFile}=await import('node:fs/promises');
 const ci=await readFile(new URL('../.github/workflows/ci.yml',import.meta.url),'utf8');
 const linux=[...ci.matchAll(/^\s+- check: (.+)$/gm)].map(m=>m[1].trim());
 assert.deepEqual(linux,['linux','linux (engines floor)']);
 // Without this, matrix check runs are named like "linux (linux, 24, false)" and no longer match.
 assert.match(ci,/^ {2}linux:\n(?: {4}#.*\n)* {4}name: \$\{\{ matrix\.check \}\}$/m);
 for(const name of linux)assert.ok(checks.includes(name),`release.mjs does not require ${name}`);
});
test('every required check is a job of the workflow release binds it to, and macOS takes one runner',async()=>{
 const fs=await import('node:fs');const {workflowFor}=await import('../scripts/release.mjs');
 const text=file=>fs.readFileSync(new URL(`../.github/workflows/${file}`,import.meta.url),'utf8');
 for(const name of checks){
  const workflow=text(workflowFor(name)),matrix=/^(.*) \((.+)\)$/.exec(name);
  // A matrix leg is named by its os (Host protocol, worktree) or by its check field (linux).
  const named=workflow.includes(`name: ${name}\n`)||workflow.includes(`- check: ${name}\n`)||Boolean(matrix&&workflow.includes(`name: ${matrix[1]} (\${{ matrix.os }})`)&&new RegExp(`os: \\[[^\\]]*\\b${matrix[2]}\\b`).test(workflow))||Boolean(matrix&&matrix[1]==='worktree'&&/^ {2}worktree:\n/m.test(workflow)&&new RegExp(`os: \\[[^\\]]*\\b${matrix[2]}\\b`).test(workflow));
  assert.ok(named,`${name} is not a job of ${workflowFor(name)}`);
 }
 for(const file of ['ci.yml','worktree-execution.yml','native-verification.yml'])assert.equal((text(file).match(/macos-latest/g)??[]).length,file==='native-verification.yml'?1:0,file);
});

// #2547: the release above waits for the push run of macos after a queue; the workflow must skip it in the queue (by a
// job-level if, so the required check reports skipped) and run it on the push to main.
test('native-verification.yml skips macos in the merge queue and runs it on pull requests and the push to main',async()=>{
 const fs=await import('node:fs');
 const text=fs.readFileSync(new URL('../.github/workflows/native-verification.yml',import.meta.url),'utf8');
 const on=/^on:\n((?: .*\n|\s*\n)+?)(?=\S)/m.exec(text)?.[1]??'';
 assert.match(on,/^ {2}pull_request:$/m);assert.match(on,/^ {2}merge_group:\n {4}types: \[checks_requested\]$/m);
 assert.match(on,/^ {2}push:\n {4}branches: \[main\]$/m);
 // #2859 (quality contract 52): on the push, macos needs reuse and leaves macOS only when the PR run tested the same tree;
 // !cancelled() keeps it running when reuse is skipped (pull_request) or failed.
 assert.match(text,/^ {2}macos:\n {4}name: macos\n(?: {4}#.*\n)* {4}needs: reuse\n(?: {4}#.*\n)* {4}if: \$\{\{ !cancelled\(\) && github\.event_name != 'merge_group' \}\}\n {4}runs-on: \$\{\{ needs\.reuse\.outputs\.reuse == 'true' && 'ubuntu-24\.04' \|\| 'macos-latest' \}\}$/m);
 // A step-level skip would leave the job, and its runner, in the queue.
 assert.equal((text.match(/merge_group'/g)??[]).length,1);
});

// #2547: the queue skips the macos job, so the source carries a skipped macos check from merge_group; macOS runs again
// on the push to main, and after a queue the release waits for that push run instead.
test('after a merge queue the release binds macos to the push run on the source and ignores the skipped queue check',async()=>{
 const macos=checks.indexOf('macos'),skippedId=100,onSource=`/repos/${repo}/commits/${sha}/check-runs?filter=latest&per_page=100&page=1`;
 const run=(id,name,conclusion='success',status='completed')=>({id,name,details_url:`https://github.com/${repo}/actions/runs/${id}/job/1`,app:{slug:'github-actions'},head_sha:sha,status,conclusion});
 const others=checks.map((name,id)=>run(id,name)).filter(r=>r.id!==macos),skipped=run(skippedId,'macos','skipped');
 const groups=`/repos/${repo}/actions/runs?event=merge_group&head_sha=${sha}&per_page=100`;
 // macOS failed on main last (#2795), so macos stays bound to the push run on the source.
 const red=mainMacos('failure');
 const api=(checkRuns,runs={})=>{const base=verification({[onSource]:{check_runs:checkRuns},[groups]:{workflow_runs:[{event:'merge_group',head_sha:sha}]},[`/repos/${repo}/commits/${head}`]:{commit:{tree:{sha:'pr-head-tree'}}},...red,...runs});
  return async route=>{const r=await base(route);if(!route.includes('/actions/runs/')||Object.hasOwn(runs,route)||Object.hasOwn(red,route)||r.path.endsWith('/trusted-quality.yml'))return r;return {...r,head_sha:sha,event:r.path.endsWith('/native-verification.yml')?'push':'merge_group'};};};
 const noWait={timeoutMs:0,pushTimeoutMs:0,sleep:async()=>{}};
 // The skipped queue check is newer than nothing else; the push run passes the release.
 assert.equal((await verify({api:api([...others,run(macos,'macos'),skipped]),repo,sha,version:'0.5.1'})).mergeQueue,true);
 // Only the skipped queue check: macos is pending (the push run has not reported), and fails only at the timeout.
 await assert.rejects(verify({api:api([...others,skipped]),repo,sha,version:'0.5.1',wait:noWait}),/Required check not successful: macos \(missing\/none\)/);
 // The wait goes on while the push run is missing, then accepts it once it reports.
 let calls=0;const late=api([...others,skipped]);
 const waiting=async route=>route===onSource&&++calls>1?{check_runs:[...others,run(macos,'macos'),skipped]}:late(route);
 assert.equal((await verify({api:waiting,repo,sha,version:'0.5.1',wait:{timeoutMs:60_000,intervalMs:0,sleep:async()=>{},now:()=>0}})).mergeQueue,true);
 assert.ok(calls>1);
 // A failed push run fails the release; a macos run that is not the push (a merge_group run that ran it) does not bind.
 await assert.rejects(verify({api:api([...others,run(macos,'macos','failure'),skipped]),repo,sha,version:'0.5.1',wait:noWait}),/Required check not successful: macos/);
 await assert.rejects(verify({api:api([...others,run(macos,'macos')],{[`/repos/${repo}/actions/runs/${macos}`]:{path:'.github/workflows/native-verification.yml',head_sha:sha,event:'merge_group',status:'completed',conclusion:'success'}}),repo,sha,version:'0.5.1'}),/Workflow run binding mismatch/);
 // A push run not acquired by a runner is held as pending past timeoutMs, up to pushTimeoutMs, so that its automatic
 // rerun (a newer check run) can still pass the release; other pending checks still end at timeoutMs.
 const stepsOf=(steps,...lists)=>{let n=0;const base=api([],{[`/repos/${repo}/actions/runs/${macos+200}`]:{path:'.github/workflows/native-verification.yml',head_sha:sha,event:'push',status:'completed',conclusion:'success'},[`/repos/${repo}/actions/jobs/1`]:{steps}});return async route=>route===onSource?{check_runs:lists[Math.min(n++,lists.length-1)]}:base(route);};
 const sequence=(...lists)=>stepsOf([],...lists);
 const clocked=(slept=[])=>{let clock=0;return {timeoutMs:20*60_000,pushTimeoutMs:120*60_000,intervalMs:15*60_000,pushIntervalMs:30*60_000,sleep:async ms=>{slept.push(ms);clock+=ms;},now:()=>clock};};
 const cancelled=run(macos,'macos','cancelled'),rerun=run(macos+200,'macos');
 assert.equal((await verify({api:sequence([...others,cancelled,skipped],[...others,cancelled,skipped],[...others,rerun,cancelled,skipped]),repo,sha,version:'0.5.1',wait:clocked()})).mergeQueue,true);
 await assert.rejects(verify({api:sequence([...others,cancelled,skipped]),repo,sha,version:'0.5.1',wait:clocked()}),/Required check not successful: macos \(completed\/cancelled\)/);
 // While only macos is held, the wait polls at pushIntervalMs, so that 120 minutes stays within the API rate limit.
 const slept=[];await assert.rejects(verify({api:sequence([...others,cancelled,skipped]),repo,sha,version:'0.5.1',wait:clocked(slept)}),/macos/);
 assert.deepEqual(slept,[30*60_000,30*60_000,30*60_000,30*60_000]);
 // A push job cancelled after its steps started (by hand, or at its timeout) is not rerun either, so it fails the
 // release at once; so does a cancelled check whose job cannot be told apart (no job in its details URL).
 let startedReads=0;const started=stepsOf([{name:'Set up job',status:'completed'}],[...others,cancelled,skipped]);
 await assert.rejects(verify({api:async route=>{if(route===onSource)startedReads++;return started(route);},repo,sha,version:'0.5.1',wait:clocked()}),/Required check not successful: macos \(completed\/cancelled\)/);
 assert.equal(startedReads,1);
 let unboundReads=0;const unbound=sequence([...others,{...cancelled,details_url:`https://github.com/${repo}/actions/runs/${macos}`},skipped]);
 await assert.rejects(verify({api:async route=>{if(route===onSource)unboundReads++;return unbound(route);},repo,sha,version:'0.5.1',wait:clocked()}),/Required check not successful: macos \(completed\/cancelled\)/);
 assert.equal(unboundReads,1);
 // A push run that failed in its steps is not rerun, so it fails the release at once.
 let failedReads=0;const failing=sequence([...others,run(macos,'macos','failure'),skipped]);
 await assert.rejects(verify({api:async route=>{if(route===onSource)failedReads++;return failing(route);},repo,sha,version:'0.5.1',wait:clocked()}),/Required check not successful: macos \(completed\/failure\)/);
 assert.equal(failedReads,1);
 const linuxPending=others.map(r=>r.name==='linux'?{...r,status:'in_progress',conclusion:null}:r);
 let reads=0;const counting=sequence([...linuxPending,cancelled,skipped]);
 await assert.rejects(verify({api:async route=>{if(route===onSource)reads++;return counting(route);},repo,sha,version:'0.5.1',wait:clocked()}),/Required check not successful: macos/);
 assert.equal(reads,3,'a pending check other than macos ends the wait at timeoutMs');
 // A newer main ends the wait at once, instead of holding the release for pushTimeoutMs.
 let mains=0;const moving=sequence([...others,cancelled,skipped]);
 await assert.rejects(verify({api:async route=>route===`/repos/${repo}/commits/main`&&++mains>1?{sha:'c'.repeat(40)}:moving(route),repo,sha,version:'0.5.1',wait:clocked()}),/Source must be current main/);
 // Without a queue a skipped macos check on the PR HEAD is still not a success.
 const onHead=`/repos/${repo}/commits/${head}/check-runs?filter=latest&per_page=100&page=1`;
 const headRuns=checks.map((name,id)=>({...run(id,name,id===macos?'skipped':'success'),head_sha:head}));
 await assert.rejects(verify({api:verification({[onHead]:{check_runs:headRuns}}),repo,sha,version:'0.5.1',wait:noWait}),/Required check not successful: macos \(completed\/skipped\)/);
});

// #2488: a merge queue moves main to the merge group commit it tested, whose tree may differ from the PR HEAD's. The
// required checks then ran on the source itself as merge_group runs, and those are what the release reuses.
// The base validator alone stays bound to its pull_request_target run on the PR HEAD (the base's workflow, M2).
test('after a merge queue the release reuses the merge_group checks on the source, not the PR HEAD tree',async()=>{
 const onSource=`/repos/${repo}/commits/${sha}/check-runs?filter=latest&per_page=100&page=1`;
 const runsOnSource={check_runs:checks.map((name,id)=>({id,name,details_url:`https://github.com/${repo}/actions/runs/${id}/job/1`,app:{slug:'github-actions'},head_sha:sha,status:'completed',conclusion:'success'}))};
 const groups=`/repos/${repo}/actions/runs?event=merge_group&head_sha=${sha}&per_page=100`,groupList={workflow_runs:[{event:'merge_group',head_sha:sha}]};
 const red=mainMacos('failure');
 const queue=(event='merge_group',overrides={})=>{const base=verification({[onSource]:runsOnSource,[groups]:groupList,[`/repos/${repo}/commits/${head}`]:{commit:{tree:{sha:'pr-head-tree'}}},...red,...overrides});
  // The queue skips macos; while macOS on main is not known to pass, its run on the source is the push to main (#2547, #2795).
  return async route=>{const r=await base(route);return route.includes('/actions/runs/')&&!Object.hasOwn(overrides,route)&&!Object.hasOwn(red,route)&&!r.path.endsWith('/trusted-quality.yml')?{...r,head_sha:sha,event:event==='merge_group'&&r.path.endsWith('/native-verification.yml')?'push':event}:r;};};
 const validator=checks.findIndex(name=>name.startsWith('base validator')),validatorRun=`/repos/${repo}/actions/runs/${validator}`;
 const result=await verify({api:queue(),repo,sha,version:'0.5.1'});
 assert.equal(result.testedHead,sha);assert.equal(result.mergeQueue,true);assert.equal(result.prHead,head);assert.equal(result.pr,12);
 // Runs of another event on the source (not the queue's) do not authorize it.
 await assert.rejects(verify({api:queue('pull_request'),repo,sha,version:'0.5.1'}),/Workflow run binding mismatch/);
 // A base validator run from the merged result's workflow (merge_group on the source, which the PR can define) does not
 // authorize it, nor does one missing on the PR HEAD; a failed one on the PR HEAD fails it.
 await assert.rejects(verify({api:queue('merge_group',{[validatorRun]:{path:'.github/workflows/trusted-quality.yml',head_sha:sha,event:'merge_group',status:'completed',conclusion:'success'}}),repo,sha,version:'0.5.1'}),/Workflow run binding mismatch/);
 const onHead=`/repos/${repo}/commits/${head}/check-runs?filter=latest&per_page=100&page=1`,headRuns=verification()(onHead);
 await assert.rejects(verify({api:queue('merge_group',{[onHead]:{check_runs:(await headRuns).check_runs.filter(r=>r.id!==validator)}}),repo,sha,version:'0.5.1',wait:{timeoutMs:0,sleep:async()=>{}}}),/Required check not successful: base validator/);
 await assert.rejects(verify({api:queue('merge_group',{[onHead]:{check_runs:(await headRuns).check_runs.map(r=>r.id===validator?{...r,conclusion:'failure'}:r)}}),repo,sha,version:'0.5.1',wait:{timeoutMs:0,sleep:async()=>{}}}),/Required check not successful: base validator/);
 // A failed merge_group check fails the release.
 const failed={check_runs:runsOnSource.check_runs.map(r=>r.name==='linux'?{...r,conclusion:'failure'}:r)};
 await assert.rejects(verify({api:queue('merge_group',{[onSource]:failed}),repo,sha,version:'0.5.1',wait:{timeoutMs:0,sleep:async()=>{}}}),/Required check not successful: linux/);
 // pull_request checks on the source without merge_group runs (a PR into another branch whose HEAD is this commit): the
 // direct path, which reuses the PR HEAD's checks when the tree is the same, and refuses when it differs.
 const prRunsOnSource={[onSource]:runsOnSource};
 assert.equal((await verify({api:verification(prRunsOnSource),repo,sha,version:'0.5.1'})).testedHead,head);
 await assert.rejects(verify({api:verification({...prRunsOnSource,[`/repos/${repo}/commits/${head}`]:{commit:{tree:{sha:'pr-head-tree'}}}}),repo,sha,version:'0.5.1'}),/Merged tree differs from tested PR head/);
 await assert.rejects(verify({api:verification({[groups]:{}}),repo,sha,version:'0.5.1'}),/Unreadable merge_group runs/);
 // Without checks on the source (a direct merge) the PR HEAD's tree must still equal main's.
 await assert.rejects(verify({api:verification({[onSource]:{check_runs:[]},[`/repos/${repo}/commits/${head}`]:{commit:{tree:{sha:'pr-head-tree'}}}}),repo,sha,version:'0.5.1'}),/Merged tree differs from tested PR head/);
 assert.equal((await verify({api:verification({[onSource]:{check_runs:[]}}),repo,sha,version:'0.5.1'})).testedHead,head);
});

// #2795: a merge that lands on main while a release runs supersedes it. The push run of the newer main releases that
// main, so the superseded push run ends without a failure and writes nothing; anything else still fails.
test('a release superseded by a newer main ends without a failure and without a write; other moves still fail',async()=>{
 const {Superseded,endSuperseded}=await import('../scripts/release.mjs');
 const newer='c'.repeat(40),compare=`/repos/${repo}/compare/${sha}...${newer}`,checkRoute=`/repos/${repo}/commits/${head}/check-runs?filter=latest&per_page=100&page=1`;
 const base=verification(),calls=[];
 // mainAt(n): main moves after the n-th read of it; status: what the compare API says of the newer main.
 const moving=({mainAt=0,status='ahead',pending=false}={})=>{let mains=0;return async(route,options={})=>{
  calls.push({route,...options});
  if(route.endsWith('/commits/main'))return mains++>=mainAt?{sha:newer,commit:{tree:{sha:'tree'}}}:base(route);
  if(route===compare){if(status instanceof Error)throw status;return {status};}
  if(route===checkRoute&&pending&&mains<2)return {check_runs:(await base(route)).check_runs.map(r=>r.name==='linux'?{...r,status:'in_progress',conclusion:null}:r)};
  return base(route);
 };};
 const wait={timeoutMs:60_000,intervalMs:1,sleep:async()=>{},now:()=>0};
 // At the start, while waiting for a check, and after the wait: each ends as Superseded, with only reads.
 for(const scenario of [{mainAt:0},{mainAt:1,pending:true},{mainAt:2,pending:true}]){
  calls.length=0;
  const error=await verify({api:moving(scenario),repo,sha,version:'0.5.1',wait}).then(()=>null,e=>e);
  assert.ok(error instanceof Superseded,`${JSON.stringify(scenario)}: ${error}`);assert.equal(error.main,newer);
  assert.match(error.message,/Source must be current main/);
  assert.deepEqual(calls.filter(c=>c.method&&c.method!=='GET'),[]);
 }
 // A main that is not strictly ahead of the source (rewound, diverged), or a compare that cannot be read, still fails.
 for(const status of ['behind','diverged','identical',null,Error('GitHub API GET compare failed (404)')]){
  const error=await verify({api:moving({status}),repo,sha,version:'0.5.1',wait}).then(()=>null,e=>e);
  assert.ok(error&&!(error instanceof Superseded),String(status));assert.equal(error.message,'Source must be current main');
 }
 // Only a push run ends quietly; a manual dispatch and any other error still fail.
 const logged=[],summary=[];const superseded=new Superseded(newer);
 endSuperseded(superseded,{event:'push',sha,summary:t=>summary.push(t),log:t=>logged.push(t)});
 assert.match(logged[0],/^::notice title=Release superseded::/);assert.match(summary[0],/No release was published/);
 assert.throws(()=>endSuperseded(superseded,{event:'workflow_dispatch',sha,log:()=>{}}),Superseded);
 assert.throws(()=>endSuperseded(Error('Required check not successful: linux'),{event:'push',sha,log:()=>{}}),/linux/);
});
test('the release script ends a superseded push run with exit 0 in plan and publish, writing nothing; a dispatch fails',async()=>{
 const fs=await import('node:fs'),path=await import('node:path'),{spawnSync}=await import('node:child_process'),{tempDir}=await import('./helpers/temp-dir.mjs');
 const dir=tempDir('release-superseded-'),newer='c'.repeat(40);
 try{
  const preload=path.join(dir,'fetch.mjs'),writes=path.join(dir,'writes.txt');
  fs.writeFileSync(preload,`import fs from 'node:fs';globalThis.fetch=async(url,{method='GET'}={})=>{
   if(method!=='GET')fs.appendFileSync(${JSON.stringify(writes)},method+' '+url+'\\n');
   const body=url.endsWith('/commits/main')?{sha:${JSON.stringify(newer)}}:url.includes('/compare/')?{status:'ahead'}:null;
   return {ok:Boolean(body),status:body?200:404,json:async()=>body};};\n`);
  const run=(mode,event)=>{const output=path.join(dir,`${mode}-${event}.out`),summary=path.join(dir,`${mode}-${event}.md`);
   const result=spawnSync(process.execPath,['--import',preload,new URL('../scripts/release.mjs',import.meta.url).pathname,mode,path.join(dir,'missing')],{encoding:'utf8',env:{...process.env,GITHUB_REPOSITORY:repo,EXPECTED_SHA:sha,GITHUB_SHA:sha,GITHUB_REF:'refs/heads/main',GITHUB_EVENT_NAME:event,REQUESTED_VERSION:'0.5.1',RELEASE_VERSION:'0.5.1',GITHUB_OUTPUT:output,GITHUB_STEP_SUMMARY:summary}});
   return {...result,output:fs.existsSync(output)?fs.readFileSync(output,'utf8'):'',summary:fs.existsSync(summary)?fs.readFileSync(summary,'utf8'):''};};
  const plan=run('plan','push');
  assert.equal(plan.status,0,plan.stderr);assert.equal(plan.output,'version=0.5.1\nsuperseded=true\n');
  assert.match(plan.stdout,/::notice title=Release superseded::/);assert.match(plan.summary,/No release was published/);
  const published=run('publish','push');
  assert.equal(published.status,0,published.stderr);assert.match(published.stdout,/"superseded":true/);
  const dispatched=run('plan','workflow_dispatch');
  assert.notEqual(dispatched.status,0);assert.match(dispatched.stderr,/Source must be current main/);
  assert.equal(fs.existsSync(writes),false,'no write to GitHub');
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});

// #2795: after a queue the release does not hold for the source's macOS push run (up to pushTimeoutMs) while the newest
// decided macos job on main passed; macos is then the PR HEAD's pull_request run, the required check to enter the queue.
test('after a merge queue macos binds to the PR HEAD run without waiting while macOS on main passes, else to the push run',async()=>{
 const {macosOnMainPasses}=await import('../scripts/release.mjs');
 const macos=checks.indexOf('macos'),onSource=`/repos/${repo}/commits/${sha}/check-runs?filter=latest&per_page=100&page=1`,onHead=`/repos/${repo}/commits/${head}/check-runs?filter=latest&per_page=100&page=1`;
 const groups=`/repos/${repo}/actions/runs?event=merge_group&head_sha=${sha}&per_page=100`;
 const run=(id,name,commit,conclusion='success')=>({id,name,details_url:`https://github.com/${repo}/actions/runs/${id}/job/1`,app:{slug:'github-actions'},head_sha:commit,status:'completed',conclusion});
 // On the source: the queue's checks and the skipped macos; the push run has not reported. On the PR HEAD: every check.
 const sourceRuns=checks.map((name,id)=>run(id,name,sha,id===macos?'skipped':'success'));
 const api=(main,overrides={})=>{const routes={[onSource]:{check_runs:sourceRuns},[groups]:{workflow_runs:[{event:'merge_group',head_sha:sha}]},[`/repos/${repo}/commits/${head}`]:{commit:{tree:{sha:'pr-head-tree'}}},...main,...overrides};const base=verification(routes);
  return async route=>{const r=await base(route);if(!/\/actions\/runs\/\d+$/.test(route)||Object.hasOwn(routes,route))return r;
   const id=Number(route.split('/').at(-1));return id===macos?{...r,head_sha:head,event:'pull_request'}:r.path.endsWith('/trusted-quality.yml')?r:{...r,head_sha:sha,event:'merge_group'};};};
 let slept=0;const wait={timeoutMs:20*60_000,pushTimeoutMs:120*60_000,intervalMs:60_000,pushIntervalMs:60_000,sleep:async ms=>{slept+=ms;},now:()=>slept};
 // The newest decided job passed (a cancelled, runner-less job before it decides nothing): no wait, the PR HEAD run.
 const passed=await verify({api:api(mainMacos('not-acquired','success','failure')),repo,sha,version:'0.5.1',wait});
 assert.equal(passed.macos,'pr-head');assert.equal(passed.mergeQueue,true);assert.equal(slept,0);
 // A failed or skipped macos on the PR HEAD, or a run of another event, does not pass it.
 const headRuns=(await verification()(onHead)).check_runs;
 for(const conclusion of ['failure','skipped'])await assert.rejects(verify({api:api(mainMacos('success'),{[onHead]:{check_runs:headRuns.map(r=>r.id===macos?{...r,conclusion}:r)}}),repo,sha,version:'0.5.1',wait:{timeoutMs:0,sleep:async()=>{}}}),new RegExp(`Required check not successful: macos \\(completed/${conclusion}\\)`));
 await assert.rejects(verify({api:api(mainMacos('success'),{[`/repos/${repo}/actions/runs/${macos}`]:{path:'.github/workflows/native-verification.yml',head_sha:head,event:'push',status:'completed',conclusion:'success'}}),repo,sha,version:'0.5.1'}),/Workflow run binding mismatch/);
 // macOS failed on main last, or nothing decided, or the list is unreadable: the release holds for the push run as before.
 // A job cancelled after its steps started (its timeout) or skipped is a fail, not undecided (#2795 001 M1).
 for(const main of [mainMacos('failure','success'),mainMacos('cancelled','success'),mainMacos('skipped','success'),mainMacos('not-acquired','not-acquired'),mainMacos()]){
  slept=0;await assert.rejects(verify({api:api(main),repo,sha,version:'0.5.1',wait}),/Required check not successful: macos \(missing\/none\)/);
  assert.equal(slept,120*60_000);
 }
 await assert.rejects(verify({api:api({[mainMacosList]:{}}),repo,sha,version:'0.5.1'}),/Unreadable macOS push runs on main/);
 // Runs of another workflow, event or branch decide nothing.
 const foreign=mainMacos('success');foreign[mainMacosList].workflow_runs[0].head_branch='feature';
 assert.equal(await macosOnMainPasses({api:verification(foreign),repo}),false);
 // Without a queue nothing changes: every check, macos included, is the PR HEAD's, and main's macOS is not read.
 const reads=[];const direct=verification();
 assert.equal((await verify({api:async route=>{reads.push(route);return direct(route);},repo,sha,version:'0.5.1'})).testedHead,head);
 assert.ok(!reads.includes(mainMacosList));
});
