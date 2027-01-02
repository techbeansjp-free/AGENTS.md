import {tempDir} from './helpers/temp-dir.mjs';
import {publishSource,spawnPeer,waitForFile} from './helpers/peer-file.mjs';
import childProcess from 'node:child_process';import {syncBuiltinESMExports} from 'node:module';
import {Controller} from '../src/controller.mjs';
import {createdView} from '../src/worktree-execution.mjs';
import {shellArg} from '../src/guidance-section.mjs';
import {issueFromBranch} from '../src/resume-context.mjs';
import {test} from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import {execFileSync} from 'node:child_process';import {prepareMigration,rollbackMigration,createWorktree,unsupportedWorktreeEntryMessage,assertCreatedLinksStayInside,gitMetadataNotWritableMessage,gitWorktreesNotWritableMessage,WORKTREES_EXCLUDE_LINE} from '../src/migration.mjs';
import {directGit} from './helpers/direct-git.mjs';
// #2901: git without the macOS xcrun shim (direct-git.mjs, #2421), before the tests start any git.
directGit();
function fixture(t,format='sha1'){
 const root=tempDir('asc-transition-');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const source=path.join(root,'legacy');fs.mkdirSync(path.join(source,'.agent-skill-chain'),{recursive:true});
 const git=(...args)=>execFileSync('git',args,{cwd:source,encoding:'utf8',stdio:'pipe'}).trim();
 git('init','-q',`--object-format=${format}`);git('config','user.name','Fixture');git('config','user.email','fixture@example.invalid');
 fs.writeFileSync(path.join(source,'.agent-skill-chain/project-policy.json'),JSON.stringify({schemaVersion:'agent-skill-chain/project-policy/v0.3.1'}));
 fs.writeFileSync(path.join(source,'AGENTS.md'),'Owner instructions');git('add','.');git('commit','-qm','legacy');
 return {root,source,git,destination:path.join(root,'transition')};
}
test('independent transition preserves Git history, owner files and candidate edits on rollback',t=>{
 const {source,git,destination}=fixture(t);const before=git('rev-parse','HEAD');
 const result=prepareMigration(source,destination);assert.equal(result.state,'prepared');assert.equal(result.legacyEvidenceImported,false);
 assert.equal(git('status','--porcelain'),'');assert.equal(git('rev-parse','HEAD'),before);
 assert.equal(execFileSync('git',['rev-parse','HEAD'],{cwd:result.candidate,encoding:'utf8'}).trim(),before);
 assert.equal(execFileSync('git',['remote'],{cwd:result.candidate,encoding:'utf8'}).trim(),'');
 fs.writeFileSync(path.join(result.candidate,'AGENTS.md'),'Preserve v05 user edits');
 assert.equal(prepareMigration(source,destination).idempotent,true);
 const back=rollbackMigration(destination);assert.equal(back.selection,'legacy');assert.equal(back.authorityRestored,false);
 assert.equal(fs.readFileSync(path.join(result.candidate,'AGENTS.md'),'utf8'),'Preserve v05 user edits');
 assert.equal(fs.readFileSync(path.join(source,'AGENTS.md'),'utf8'),'Owner instructions');
 assert.equal(rollbackMigration(destination).selection,'legacy');
});
test('dirty source and unfinished transitions stop without overwriting files',t=>{
 const f=fixture(t);fs.writeFileSync(path.join(f.source,'AGENTS.md'),'local edit');
 assert.throws(()=>prepareMigration(f.source,f.destination));assert.equal(fs.existsSync(f.destination),false);
 fs.mkdirSync(f.destination);fs.writeFileSync(path.join(f.destination,'transition.json'),JSON.stringify({schema:'asc-v05-transition/v1',state:'preparing',source:f.source,sourceHead:f.git('rev-parse','HEAD')}));
 fs.writeFileSync(path.join(f.destination,'keep'),'partial data');assert.throws(()=>prepareMigration(f.source,f.destination));
 assert.throws(()=>rollbackMigration(f.destination));assert.equal(fs.readFileSync(path.join(f.destination,'keep'),'utf8'),'partial data');
});
test('upload-pack hook cannot execute during migration clone',{skip:process.platform==='win32'},t=>{
 const f=fixture(t),marker=path.join(f.root,'hook-ran');f.git('config','uploadpack.packObjectsHook',`touch '${marker}'; git pack-objects`);
 prepareMigration(f.source,f.destination);assert.equal(fs.existsSync(marker),false);
});
test('prepared legacy clone runs new workflow and rollback keeps both histories',{skip:process.platform!=='linux'||process.env.ASC_TEST_ISOLATION==='0'},async t=>{
 const {runWorkflow}=await import('../src/workflow.mjs');const f=fixture(t);
 fs.writeFileSync(path.join(f.source,'code.txt'),'before');fs.mkdirSync(path.join(f.source,'.agents/skills'),{recursive:true});
 fs.writeFileSync(path.join(f.source,'.agents/skills/old.md'),'Old workflow');f.git('add','.');f.git('commit','-qm','legacy fixture');
 const base=f.git('rev-parse','HEAD'),prepared=prepareMigration(f.source,f.destination);
 const contract={intent:'Write after',criteria:['exact after'],allowedPaths:['code.txt'],testArgv:['/bin/sh','-c','test "$(cat code.txt)" = after'],riskTestArgv:[],requiredChecks:['test'],policyRevision:'new-host-policy',risks:[],unresolved:[],requiresDesign:false,design:''};
 const provider={intent:()=>contract.intent,createDraft:()=>1,observe:()=>({head:execFileSync('git',['rev-parse','HEAD'],{cwd:prepared.candidate,encoding:'utf8'}).trim(),draft:true,merged:false,boundToPr:true,checks:{test:'success'}})};
 const agent=async({workspace,writable})=>{assert.equal(fs.existsSync(path.join(workspace,'.agents')),false);if(writable)fs.writeFileSync(path.join(workspace,'code.txt'),'after');return {context:writable?'worker':'reviewer',usage:[],seconds:0,answer:JSON.stringify({verdict:'pass',findings:[]})};};
 const r=await runWorkflow({repo:prepared.candidate,base,contract,codexExecutable:process.execPath,model:'test-double'},{agent,provider});t.after(()=>fs.rmSync(r.root,{recursive:true,force:true}));
 assert.equal(r.status,'draft-ci-passed');assert.equal(f.git('rev-parse','HEAD'),base);assert.equal(fs.readFileSync(path.join(f.source,'code.txt'),'utf8'),'before');
 const back=rollbackMigration(f.destination);assert.equal(back.authorityRestored,false);assert.equal(back.selection,'legacy');
 assert.equal(fs.readFileSync(path.join(prepared.candidate,'code.txt'),'utf8'),'after');assert.equal(fs.readFileSync(path.join(prepared.candidate,'.agents/skills/old.md'),'utf8'),'Old workflow');
});


test('prepare retry detects source edits even when source HEAD is unchanged',t=>{
 const f=fixture(t),prepared=prepareMigration(f.source,f.destination),before=f.git('rev-parse','HEAD');
 fs.writeFileSync(path.join(prepared.candidate,'AGENTS.md'),'candidate edits to preserve');
 fs.writeFileSync(path.join(f.source,'AGENTS.md'),'new legacy user edit');
 assert.equal(f.git('rev-parse','HEAD'),before);
 assert.throws(()=>prepareMigration(f.source,f.destination),/Legacy source changed/);
 assert.equal(fs.readFileSync(path.join(f.source,'AGENTS.md'),'utf8'),'new legacy user edit');
 assert.equal(fs.readFileSync(path.join(prepared.candidate,'AGENTS.md'),'utf8'),'candidate edits to preserve');
});

test('owner configuration cutover stages exact decisions and rollback preserves both projects',async t=>{
 const {stageMigration}=await import('../src/migration.mjs');const {inspectMigration}=await import('../migration_inspect.mjs');
 const f=fixture(t),before=f.git('rev-parse','HEAD');
 const plan={schema:'asc-v05-cutover/v1',sourceHead:before,files:inspectMigration(f.source).configurationInventory.map(e=>({path:e.path,beforeSha256:e.sha256,action:e.path==='AGENTS.md'?'replace':'retain',...(e.path==='AGENTS.md'?{content:'Use Goal and owner contract; no legacy approval import'}:{})}))};
 const r=stageMigration(f.source,f.destination,plan);
 assert.equal(r.selection,'v05-configuration-candidate');assert.equal(r.needsIndependentReview,true);
 assert.equal(f.git('status','--porcelain'),'');assert.equal(f.git('rev-parse','HEAD'),before);
 assert.equal(fs.readFileSync(path.join(f.source,'AGENTS.md'),'utf8'),'Owner instructions');
 assert.equal(fs.readFileSync(path.join(r.candidate,'AGENTS.md'),'utf8'),plan.files.find(e=>e.path==='AGENTS.md').content);
 fs.writeFileSync(path.join(r.candidate,'new-user-work'),'preserve');
 assert.throws(()=>stageMigration(f.source,f.destination,plan),/new location/);
 assert.equal(rollbackMigration(f.destination).selection,'legacy');
 assert.equal(fs.readFileSync(path.join(r.candidate,'new-user-work'),'utf8'),'preserve');
});

test('cutover rejects stale, omitted, duplicate or source-file decisions before creating destination',async t=>{
 const {stageMigration}=await import('../src/migration.mjs');const {inspectMigration}=await import('../migration_inspect.mjs');const f=fixture(t);
 const plan={schema:'asc-v05-cutover/v1',sourceHead:f.git('rev-parse','HEAD'),files:inspectMigration(f.source).configurationInventory.map(e=>({path:e.path,beforeSha256:e.sha256,action:'retain'}))};
 const cases=[{...plan,sourceHead:'0'.repeat(40)},{...plan,files:plan.files.slice(1)},
 {...plan,files:[...plan.files,plan.files[0]]}, {...plan,files:plan.files.map((e,i)=>i?e:{...e,beforeSha256:'0'.repeat(64)})},
 {...plan,files:[...plan.files,{path:'src/app.js',beforeSha256:'0'.repeat(64),action:'replace',content:'evil'}]}];
 for(const bad of cases){assert.throws(()=>stageMigration(f.source,f.destination,bad));assert.equal(fs.existsSync(f.destination),false);}
});


test('manifest cutover needs explicit decisions and never executes replacement settings',async t=>{
 const {stageMigration}=await import('../src/migration.mjs');const {inspectMigration}=await import('../migration_inspect.mjs');const f=fixture(t);
 const policy=path.join(f.source,'.agent-skill-chain/project-policy.json');
 fs.writeFileSync(policy,JSON.stringify({schemaVersion:'agent-skill-chain/project-policy-manifest/v1',choiceFiles:[],ruleFiles:[],conformanceFiles:[]}));
 fs.writeFileSync(path.join(f.source,'package.json'),JSON.stringify({scripts:{test:'exit 19'}}));f.git('add','.');f.git('commit','-qm','manifest and CLI config');
 const inspection=inspectMigration(f.source);
 assert.throws(()=>prepareMigration(f.source,f.destination),/blockers/);
 const plan={schema:'asc-v05-cutover/v1',sourceHead:inspection.head,files:inspection.configurationInventory.map(e=>({path:e.path,beforeSha256:e.sha256,action:'retain'}))};
 const pkg=plan.files.find(e=>e.path==='package.json');pkg.action='replace';pkg.content=JSON.stringify({scripts:{test:'exit 29'}});
 const result=stageMigration(f.source,f.destination,plan);
 assert.equal(result.needsFreshVerification,true);
 assert.equal(JSON.parse(fs.readFileSync(path.join(result.candidate,'package.json'))).scripts.test,'exit 29');
 assert.equal(JSON.parse(fs.readFileSync(path.join(f.source,'package.json'))).scripts.test,'exit 19');
 assert.equal(f.git('status','--porcelain'),'');
});

test('cutover failed after clone creation preserves partial data and refuses rollback success',async t=>{
 const {stageMigration}=await import('../src/migration.mjs');const {inspectMigration}=await import('../migration_inspect.mjs');const f=fixture(t);
 const {Controller}=await import('../src/controller.mjs');const original=Controller.prototype.blobs;Controller.prototype.blobs=function(){throw Error('Injected observation failure');};t.after(()=>{Controller.prototype.blobs=original;});
 const inspection=inspectMigration(f.source),plan={schema:'asc-v05-cutover/v1',sourceHead:inspection.head,files:inspection.configurationInventory.map(e=>({path:e.path,beforeSha256:e.sha256,action:'retain'}))};
 assert.throws(()=>stageMigration(f.source,f.destination,plan),/Injected observation failure/);
 assert.equal(JSON.parse(fs.readFileSync(path.join(f.destination,'transition.json'))).state,'preparing');
 assert.equal(fs.existsSync(path.join(f.destination,'project','.git')),true);
 assert.throws(()=>rollbackMigration(f.destination),/incomplete/);
 assert.throws(()=>stageMigration(f.source,f.destination,plan),/new location/);
 assert.equal(f.git('status','--porcelain'),'');
});

test('normal work entry requires a linked worktree; independent clone is explicit',async t=>{
 const {assertWorkLocation}=await import('../src/migration.mjs');const f=fixture(t);
 assert.throws(()=>assertWorkLocation(f.source),/dedicated Git worktree/);
 assert.equal(assertWorkLocation(f.source,'isolated-clone').mode,'isolated-clone');
 if(process.platform==='win32')assert.equal(assertWorkLocation(f.source.toUpperCase(),'isolated-clone').mode,'isolated-clone');
 assert.throws(()=>assertWorkLocation(f.source,'automatic'),/Unknown/);
 const work=path.join(f.root,'work');f.git('worktree','add','-b','task',work);
 assert.equal(assertWorkLocation(work).mode,'worktree');
 assert.throws(()=>assertWorkLocation(work,'isolated-clone'),/Independent clone/);
 const sub=path.join(work,'sub');fs.mkdirSync(sub);assert.throws(()=>assertWorkLocation(sub),/root required/);
 assert.equal(f.git('status','--porcelain'),'');
});


test('standard worktree creation preserves source edits and never repurposes branches',t=>{
 const f=fixture(t),head=f.git('rev-parse','HEAD');fs.writeFileSync(path.join(f.source,'AGENTS.md'),'owner edit');
 const created=JSON.parse(execFileSync(process.execPath,[path.resolve('bin/asc-v05.mjs'),'worktree-create',f.source,'42','fix','account-api',head],{encoding:'utf8'})); assert.equal(created.indexStat,undefined,'refreshed as expected: not printed (#2179)');assert.equal(created.worktreesExclude,'added');
 assert.equal(created.branch,'fix/42-account-api');assert.match(path.basename(created.repo),/^\d{8}_\d{6}-42-account-api$/);assert.equal(fs.readFileSync(path.join(f.source,'AGENTS.md'),'utf8'),'owner edit');assert.equal(fs.readFileSync(path.join(created.repo,'AGENTS.md'),'utf8'),'Owner instructions');
 assert.throws(()=>createWorktree(f.source,{issue:42,type:'fix',slug:'account-api',base:head}),/already exists/);
 assert.throws(()=>createWorktree(f.source,{issue:42,slug:'..',base:head}),/slug/);
 const second=createWorktree(f.source,{issue:42,type:'fix',slug:'account-ui',base:head});assert.notEqual(second.repo,created.repo);assert.equal(f.git('rev-parse','HEAD'),head);
});

test('worktree-create returns the start of the new worktree, with --path (#2116: one call)',t=>{
 const f=fixture(t),head=f.git('rev-parse','HEAD'),cli=path.resolve('bin/asc-v05.mjs');
 const created=JSON.parse(execFileSync(process.execPath,[cli,'worktree-create',f.source,'43','fix','one-call',head,'--path','src/a.mjs'],{encoding:'utf8'}));
 assert.equal(created.base,f.git('rev-parse','HEAD'));assert.deepEqual(created.start.context.paths,['src/a.mjs']);
 // #2179: one JSON line of what the model acts on; start's own echo and package fields are left out (start prints them).
 const raw=execFileSync(process.execPath,[cli,'worktree-create',f.source,'45','fix','one-line',head],{encoding:'utf8'});
 assert.equal(raw.trimEnd().split('\n').length,1);const one=JSON.parse(raw);
 for(const k of ['issue','slug','indexStat','repositoryRoot','gitCommonDir'])assert.equal(one[k],undefined,k);
 for(const k of ['schema','repo','head','execution','snapshot','providerLaunch','skill','obligations','verified'])assert.equal(one.start[k],undefined,`start.${k}`);
 const c=one.start.context;assert.equal('paths' in c,false,'no empty paths');assert(c.references.length>0&&/does not grant permissions/.test(c.authority),'the authority line with the selected rules');
 assert.equal('authority' in createdView({repo:'/r',branch:'b',base:'x'},{context:{references:[],digest:'d',notices:[]}},null).start.context,false,'no authority without a selected rule');
 const failed=createdView({repo:'/r',branch:'b',base:'x'},{error:'boom'},null);assert.deepEqual(failed.start,{error:'boom'});assert.match(failed.notice,/startは失敗した/);assert.doesNotMatch(failed.notice,/startは実行済み/);assert.equal('next' in failed,false);
 // #2254: under a parent Codex sandbox (CODEX_SANDBOX) the output says how the user lets the Agent commit in the worktree.
 const made={repo:'/r/.worktrees/w',branch:'b',base:'x',repositoryRoot:'/r',gitCommonDir:'/r/.git'},begun={context:{references:[],digest:'d',notices:[]}};
 const inCodex=createdView(made,begun,null,{CODEX_SANDBOX:'seatbelt'},'darwin');
 assert.match(inCodex.codexSandbox,/codex -C \/r --sandbox workspace-write -c 'sandbox_workspace_write\.writable_roots=\["\/r\/\.git"\]'/);
 assert.match(inCodex.codexSandbox,/worktreeの中で起動したCodexはcommitできない/);assert.match(inCodex.codexSandbox,/加えるかは利用者が決め、Agentは自分のsandboxを広げない/);
 assert.match(inCodex.codexSandbox,/実行ごとに利用者の承認を得てsandboxの外で実行する/);assert.match(inCodex.codexSandbox,/references\/workspace\.md/);
 for(const k of ['repositoryRoot','gitCommonDir'])assert.equal(k in inCodex,false,k);
 assert.equal('codexSandbox' in createdView(made,begun,null,{}),false,'nothing is added outside a Codex sandbox');
 // An apostrophe in the path stays inside one shell argument; Windows gets the config.toml line (TOML escapes kept).
 const quoted=createdView({...made,gitCommonDir:"/o'b/.git"},begun,null,{CODEX_SANDBOX:'1'},'darwin').codexSandbox;
 assert(quoted.includes(`-c 'sandbox_workspace_write.writable_roots=["/o'\\''b/.git"]'`),quoted);
 const windows=createdView({...made,repositoryRoot:'C:\\r',gitCommonDir:'C:\\r\\.git'},begun,null,{CODEX_SANDBOX:'1'},'win32').codexSandbox;
 assert(windows.includes('[sandbox_workspace_write]にwritable_roots = ["C:\\\\r\\\\.git"]を書き、codex -C "C:\\r" --sandbox workspace-writeで起動する'),windows);
 assert.doesNotMatch(windows,/ -c /,'no single-quoted -c argument for cmd or PowerShell');
 assert.equal('codexSandbox' in createdView({...made,repositoryRoot:null},begun,null,{CODEX_SANDBOX:'1'}),false,'a bare main worktree gives no launch line');
 // #2179: in Claude Code (the hook gives the sections) only a fallback string; elsewhere the path and headings to read.
 // The fixture registers no edit-time hook, so also inside Claude Code (CLAUDECODE=1) the path and headings to read.
 assert.match(one.start.guidance.path,/implementation\.md$/);assert.equal('ifNotDelivered' in one.start.guidance,false);
 const inClaude=JSON.parse(execFileSync(process.execPath,[cli,'worktree-create',f.source,'46','fix','in-claude',head],{encoding:'utf8',env:{...process.env,CLAUDECODE:'1'}}));
 assert.match(inClaude.start.guidance.path,/implementation\.md$/);assert.match(inClaude.notice,/変更の前に、guidanceにあるguidance\.path/);
 assert.match(one.next,/risk-check/);assert.match(one.notice,/isolation:"worktree"/);
 { const file=path.resolve('skills/asc/references/implementation.md'),g={path:file,sections:['変更前の確認','実装と検証の実行']};
  const hooked=createdView(made,{guidance:{delivery:'d',...g,writing:{path:path.resolve('skills/work-coordination/SKILL.md'),sections:['人に読ませる文章を書く']}},context:{references:[],digest:'d',notices:[]}},null,{});
  // #2179: the absolute path, as in a project's install (its reference is outside the CLI's package).
  assert.deepEqual(hooked.start.guidance,{ifNotDelivered:`${file}#変更前の確認、#実装と検証の実行 / ${path.resolve('skills/work-coordination/SKILL.md')}#人に読ませる文章を書く`});
  assert.doesNotMatch(hooked.notice,/package|binの親/);
  assert.match(hooked.notice,/先に読まない/);assert.match(hooked.notice,/届かなかった場合だけ/);
  const plain=createdView(made,{guidance:{...g,bytes:1},context:{references:[],digest:'d',notices:[]}},null,{});
  assert.deepEqual(plain.start.guidance,{...g,bytes:1});assert.match(plain.notice,/変更の前に、guidanceにあるguidance\.pathとguidance\.writing\.pathの節を読む/);assert.doesNotMatch(plain.notice,/hook/);
  // Review L2 on #2179: every place of the output that holds a path to read is named by the notice, for each shape (code,
  // code and document, document only; with and without the hook).
  const writing={path:path.resolve('skills/work-coordination/SKILL.md'),sections:['人に読ませる文章を書く'],bytes:1};
  const at=(o,key)=>key.split('.').reduce((v,k)=>v?.[k],o);
  for(const [label,guidance] of [['code',{...g,bytes:1}],['code and document',{...g,bytes:1,writing}],['document only',{writing}],
   ['hook, document only',{delivery:'d',writing}],['hook, code and document',{delivery:'d',...g,writing}]]){
   const view=createdView(made,{guidance,context:{references:[],digest:'d',notices:[]}},null,{});
   const named=[...view.notice.matchAll(/guidance\.([A-Za-z]+(?:\.[A-Za-z]+)?)/g)].map(m=>m[1]);
   const held=['path','writing.path','ifNotDelivered'].filter(k=>typeof at(view.start.guidance,k)==='string');
   assert(held.length,label);
   for(const k of held)assert(named.includes(k),`${label}: the notice does not name guidance.${k}`);
   assert(named.some(k=>held.includes(k)),`${label}: the notice names ${named}, the output holds ${held}`);
  } }
 assert.throws(()=>execFileSync(process.execPath,[cli,'worktree-create',f.source,'44','fix','bad-flag',head,'--other','x'],{encoding:'utf8',stdio:'pipe'}));
 assert.equal(fs.existsSync(path.join(f.source,'.worktrees'))?fs.readdirSync(path.join(f.source,'.worktrees')).filter(n=>/-44-bad-flag/.test(n)).length:0,0);
 assert.equal(f.git('branch','--list','fix/44-bad-flag').trim(),'');
});



test('worktree creation stops before any side effect when Git metadata is not writable (#1730)',{skip:process.platform==='win32'||process.getuid?.()===0},t=>{
 const f=fixture(t),common=path.join(f.source,'.git'),mode=fs.statSync(common).mode&0o777;
 const run=()=>execFileSync(process.execPath,[path.resolve('bin/asc-v05.mjs'),'worktree-create',f.source,'1730','fix','read-only-git','HEAD'],{encoding:'utf8',stdio:'pipe'});
 fs.chmodSync(common,0o555);
 try{
  assert.throws(run,error=>{
   assert.equal(error.status,1);const message=String(error.stderr);
   assert.match(message,/Git metadata is not writable: .*\.git \(EACCES\)/);
   assert.match(message,/sandbox_workspace_write\.writable_roots = \[/);assert.match(message,/every worktree and branch of this clone/);
   assert.match(message,/must not widen its own sandbox/);return true;});
 }finally{fs.chmodSync(common,mode);}
 assert(!fs.existsSync(path.join(f.source,'.worktrees')),'no .worktrees directory is left behind');
 assert.equal(f.git('branch','--list','fix/1730-read-only-git'),'');
 assert.deepEqual(fs.readdirSync(common).filter(name=>name.startsWith('asc-write-probe-')),[]);
 const created=createWorktree(f.source,{issue:1730,type:'fix',slug:'read-only-git'});
 assert.equal(created.branch,'fix/1730-read-only-git');
 assert.deepEqual(fs.readdirSync(common).filter(name=>name.startsWith('asc-write-probe-')),[],'the probe file is removed after success');
});

test('the read-only Git metadata message keeps Windows and quoted paths parseable (#1730)',()=>{
 for(const common of ['C:\\Users\\alice\\repo\\.git','/srv/it\'s "repo"/.git']){
  const message=gitMetadataNotWritableMessage(common,'EPERM'),value=message.match(/writable_roots = (\[.*?\]) \(passed/)[1];
  assert.deepEqual(JSON.parse(value),[common]);assert(!/\\[^\\"]/.test(value.replaceAll('\\\\','')),'only TOML-valid escapes');
 }
});

test('a write probe that cannot be removed is reported with its path and stops creation (#1730)',t=>{
 const f=fixture(t),original=fs.unlinkSync,originalClose=fs.closeSync;let closed=0;
 fs.closeSync=fd=>{closed++;originalClose(fd);throw Object.assign(Error('close failed'),{code:'EIO'});};
 fs.unlinkSync=file=>{if(path.basename(String(file)).startsWith('asc-write-probe-'))throw Object.assign(Error('denied'),{code:'EACCES'});return original(file);};
 try{assert.throws(()=>createWorktree(f.source,{issue:1731,slug:'probe-left'}),/Remove the Git metadata write probe left at .*asc-write-probe-.* \(EACCES\)/);}
 finally{fs.unlinkSync=original;fs.closeSync=originalClose;}
 assert.equal(closed,1);assert(!fs.existsSync(path.join(f.source,'.worktrees')));
 fs.closeSync=fd=>{originalClose(fd);throw Object.assign(Error('close failed'),{code:'EIO'});};
 try{assert.throws(()=>createWorktree(f.source,{issue:1731,slug:'probe-close'}),/close failed/);}finally{fs.closeSync=originalClose;}
 assert.deepEqual(fs.readdirSync(path.join(f.source,'.git')).filter(name=>name.startsWith('asc-write-probe-')).length,1,'only the probe whose removal failed remains');
});

test('worktree creation stops before the branch when .git/worktrees is read-only (#1861)',{skip:process.platform==='win32'||process.getuid?.()===0},t=>{
 const f=fixture(t),records=path.join(f.source,'.git','worktrees');
 f.git('worktree','add','-q','-b','existing',path.join(f.root,'existing'));const mode=fs.statSync(records).mode&0o777;
 const run=()=>execFileSync(process.execPath,[path.resolve('bin/asc-v05.mjs'),'worktree-create',f.source,'1861','fix','records','HEAD'],{encoding:'utf8',stdio:'pipe'});
 fs.chmodSync(records,0o555);
 try{
  assert.throws(run,error=>{
   assert.equal(error.status,1);const message=String(error.stderr);
   assert.match(message,/Git worktree records are not writable: .*\.git[\\/]worktrees \(EACCES\)/);
   assert.match(message,/in their own terminal, outside the sandbox/);assert.match(message,/must not widen its own sandbox/);
   assert.doesNotMatch(message,/fatal:|could not create/,'no Git stderr (#1734)');
   assert.doesNotMatch(message,/Migration Git operation failed/,'stopped before Git ran');return true;});
 }finally{fs.chmodSync(records,mode);}
 assert(!fs.existsSync(path.join(f.source,'.worktrees')),'no .worktrees directory is left behind');
 assert.equal(f.git('branch','--list','fix/1861-records'),'','no branch is left behind');
 assert.deepEqual(fs.readdirSync(records).filter(name=>name.startsWith('asc-write-probe-')),[]);
 const created=createWorktree(f.source,{issue:1861,type:'fix',slug:'records'});
 assert.equal(created.branch,'fix/1861-records');
 assert.deepEqual(fs.readdirSync(records).filter(name=>name.startsWith('asc-write-probe-')),[],'the probe directory is removed after success');
});

test('a denied .git/worktrees that does not exist yet stops creation, and a created one is removed again (#1861)',t=>{
 const f=fixture(t),records=path.join(f.source,'.git','worktrees'),original=fs.mkdirSync;
 assert(!fs.existsSync(records));
 fs.mkdirSync=(dir,...rest)=>{if(path.resolve(String(dir))===records)throw Object.assign(Error('denied'),{code:'EPERM'});return original(dir,...rest);};
 try{assert.throws(()=>createWorktree(f.source,{issue:1861,slug:'missing-records'}),error=>error.code==='ASC_GIT_WORKTREES_NOT_WRITABLE'&&/\(EPERM\)/.test(error.message));}
 finally{fs.mkdirSync=original;}
 assert(!fs.existsSync(path.join(f.source,'.worktrees')));assert.equal(f.git('branch','--list','feature/1861-missing-records'),'');
 fs.mkdirSync=(dir,...rest)=>{if(path.basename(String(dir)).startsWith('asc-write-probe-'))throw Object.assign(Error('denied'),{code:'EACCES'});return original(dir,...rest);};
 try{assert.throws(()=>createWorktree(f.source,{issue:1861,slug:'probe-denied'}),/Git worktree records are not writable/);}finally{fs.mkdirSync=original;}
 assert(!fs.existsSync(records),'the records directory made for the probe is removed');
 assert.equal(createWorktree(f.source,{issue:1861,slug:'missing-records'}).branch,'feature/1861-missing-records');
});

test('a refused removal of the records directory made by the check keeps the explanation (#1861)',t=>{
 const f=fixture(t),records=path.join(f.source,'.git','worktrees'),originalMkdir=fs.mkdirSync,originalRmdir=fs.rmdirSync;
 fs.mkdirSync=(dir,...rest)=>{if(path.basename(String(dir)).startsWith('asc-write-probe-'))throw Object.assign(Error('denied'),{code:'EPERM'});return originalMkdir(dir,...rest);};
 fs.rmdirSync=(dir,...rest)=>{if(path.resolve(String(dir))===records)throw Object.assign(Error('denied'),{code:'EACCES'});return originalRmdir(dir,...rest);};
 try{assert.throws(()=>createWorktree(f.source,{issue:1861,slug:'records-kept'}),error=>{
  assert.equal(error.code,'ASC_GIT_WORKTREES_NOT_WRITABLE');
  assert.match(error.message,/^Git worktree records are not writable: .*\(EPERM\)\./);
  assert.match(error.message,/The empty .*worktrees made by this check could not be removed \(EACCES\); Git ignores it\.$/);return true;});}
 finally{fs.mkdirSync=originalMkdir;fs.rmdirSync=originalRmdir;}
 assert.deepEqual(fs.readdirSync(records),[],'the empty directory is left');
 assert(!fs.existsSync(path.join(f.source,'.worktrees')));assert.equal(f.git('branch','--list','feature/1861-records-kept'),'');
});

test('an empty .git/worktrees is kept after the check, and one made by the check stays once it passes (#1861)',t=>{
 const f=fixture(t),records=path.join(f.source,'.git','worktrees');
 f.git('branch','feature/1861-taken');
 const stop=()=>assert.throws(()=>createWorktree(f.source,{issue:1861,slug:'taken'}),/Work branch already exists/);
 stop();assert.deepEqual(fs.readdirSync(records),[],'made by the check, kept for git worktree add');
 stop();assert.deepEqual(fs.readdirSync(records),[],'an existing empty directory is kept');
 assert(!fs.existsSync(path.join(f.source,'.worktrees')));
});

test('a .git/worktrees that is a file or a broken link stops creation without Git output or side effects (#1861)',{skip:process.platform==='win32'},t=>{
 const f=fixture(t),records=path.join(f.source,'.git','worktrees');
 for(const [kind,make,code] of [['file',()=>fs.writeFileSync(records,''),/ENOTDIR/],['link',()=>fs.symlinkSync(path.join(f.root,'missing-records'),records),/ENOENT/]]){
  make();
  assert.throws(()=>createWorktree(f.source,{issue:1861,slug:`records-${kind}`}),error=>{
   assert.match(error.message,code);assert.doesNotMatch(error.message,/fatal:|Migration Git operation failed/);return true;});
  assert(!fs.existsSync(path.join(f.source,'.worktrees')),kind);assert.equal(f.git('branch','--list',`feature/1861-records-${kind}`),'',kind);
  assert(!fs.existsSync(path.join(f.root,'missing-records')),'a broken link is not followed into a new directory');
  fs.rmSync(records);
 }
});

test('a records directory removed by another check before the probe is made once more (#1861)',t=>{
 const f=fixture(t),records=path.join(f.source,'.git','worktrees'),original=fs.mkdirSync;let raced=0;
 fs.mkdirSync=(dir,...rest)=>{if(!raced&&path.basename(String(dir)).startsWith('asc-write-probe-')){raced=1;fs.rmdirSync(records);throw Object.assign(Error('gone'),{code:'ENOENT'});}return original(dir,...rest);};
 try{assert.equal(createWorktree(f.source,{issue:1861,slug:'raced'}).branch,'feature/1861-raced');}finally{fs.mkdirSync=original;}
 assert.equal(raced,1);assert.deepEqual(fs.readdirSync(records).filter(name=>name.startsWith('asc-write-probe-')),[]);
});

test('a probe that cannot be removed is explained, and nothing is created (#1861)',t=>{
 const f=fixture(t),records=path.join(f.source,'.git','worktrees'),original=fs.rmdirSync;
 fs.rmdirSync=(dir,...rest)=>{if(path.basename(String(dir)).startsWith('asc-write-probe-'))throw Object.assign(Error('busy'),{code:'EBUSY'});return original(dir,...rest);};
 try{assert.throws(()=>createWorktree(f.source,{issue:1861,slug:'probe-busy'}),/write probe left at .*asc-write-probe-.* \(EBUSY\)\. .*git worktree prune/);}
 finally{fs.rmdirSync=original;}
 assert.equal(fs.readdirSync(records).filter(name=>name.startsWith('asc-write-probe-')).length,1);
 assert(!fs.existsSync(path.join(f.source,'.worktrees')));assert.equal(f.git('branch','--list','feature/1861-probe-busy'),'');
});

test('the read-only worktree records message names the path and leaves Git stderr out (#1861)',()=>{
 const message=gitWorktreesNotWritableMessage('/srv/repo/.git/worktrees','EPERM');
 assert.match(message,/^Git worktree records are not writable: \/srv\/repo\/\.git\/worktrees \(EPERM\)\./);
 assert.match(message,/allowWrite does not lift it/);assert.match(message,/See v05\/USAGE\.md\.$/);
});

test('worktree creation keeps a trailing space in a separate Git directory path (#1731)',{skip:process.platform==='win32'},t=>{
 const f=fixture(t),separate=path.join(f.root,'meta ');
 execFileSync('git',['init','-q',`--separate-git-dir=${separate}`],{cwd:f.source,stdio:'pipe'});
 const created=createWorktree(f.source,{issue:1731,slug:'separate-space'});
 assert.equal(created.branch,'feature/1731-separate-space');
 assert.deepEqual(fs.readdirSync(separate).filter(name=>name.startsWith('asc-write-probe-')),[]);
});

test('worktree batch materialization preserves binary bytes, empty files and executable modes',t=>{
 const f=fixture(t),expected=new Map();
 for(let i=0;i<100;i++){const name=`nested/file-${i}.bin`,bytes=Buffer.from([0,10,13,255,i]);expected.set(name,bytes);fs.mkdirSync(path.join(f.source,'nested'),{recursive:true});fs.writeFileSync(path.join(f.source,name),bytes);}
 expected.set('empty',Buffer.alloc(0));expected.set('run.sh',Buffer.from('#!/bin/sh\nexit 0\n'));
 expected.set('large.bin',Buffer.alloc(12_000_001,193));
 for(const [name,bytes] of expected)fs.writeFileSync(path.join(f.source,name),bytes);
 f.git('add','.');f.git('update-index','--chmod=+x','run.sh');f.git('commit','-qm','mixed materialization');
 const original=Controller.prototype.gitInput,requests=[];
 Controller.prototype.gitInput=function(input,...args){if(args[0]==='cat-file')requests.push(args);return original.call(this,input,...args);};
 let created;try{created=createWorktree(f.source,{issue:9009,type:'test',slug:'mixed-blobs'});}finally{Controller.prototype.gitInput=original;}
 for(const [name,bytes] of expected)assert.deepEqual(fs.readFileSync(path.join(created.repo,name)),bytes,name);
 if(process.platform!=='win32')assert(fs.statSync(path.join(created.repo,'run.sh')).mode&0o111);
 assert(requests.length>0&&requests.length<10,'small-file Git reads must not grow one process per file');
 assert.equal(execFileSync('git',['-C',created.repo,'diff','--name-only','HEAD'],{encoding:'utf8'}),'');
});

test('worktree creation does not execute source filters or accept an aliased parent',{skip:process.platform==='win32'},t=>{
 const f=fixture(t),marker=path.join(f.root,'executed');
 fs.writeFileSync(path.join(f.source,'.gitattributes'),'AGENTS.md filter=trap\n');f.git('add','.gitattributes');f.git('commit','-qm','filter declaration');
 f.git('config','filter.trap.smudge',`touch '${marker}'; cat`);f.git('config','filter.trap.required','true');
 const created=createWorktree(f.source,{issue:43,slug:'no-filter'});assert(!fs.existsSync(marker));assert.equal(fs.readFileSync(path.join(created.repo,'AGENTS.md'),'utf8'),'Owner instructions');
 const other=fixture(t);fs.symlinkSync(f.root,path.join(other.source,'.worktrees'));
 assert.throws(()=>createWorktree(other.source,{issue:44,slug:'no-alias'}),/real directory/);assert.equal(other.git('branch','--list','feature/44-no-alias'),'');
});


test('migration preserves a project above the old 500-file prototype limit',t=>{
 const f=fixture(t);for(let i=0;i<600;i++)fs.writeFileSync(path.join(f.source,`module-${i}.txt`),`module ${i}\n`);
 f.git('add','.');f.git('commit','-qm','many small modules');const head=f.git('rev-parse','HEAD');
 const observed=new Controller({repo:f.source,base:head,contract:{},implementer:'large-source-test'}).blobs(head);assert.equal(observed.size,602);assert.equal(observed.get('module-599.txt').bytes.toString(),'module 599\n');
 const prepared=prepareMigration(f.source,f.destination);
 assert.equal(prepared.sourceHead,head);assert.equal(fs.readFileSync(path.join(prepared.candidate,'module-599.txt'),'utf8'),'module 599\n');
 assert.equal(f.git('status','--porcelain'),'');assert.equal(rollbackMigration(f.destination).selection,'legacy');
 assert.equal(fs.readFileSync(path.join(prepared.candidate,'module-0.txt'),'utf8'),'module 0\n');
});

test('migration of a clean linked worktree preserves another Issue with dirty files and runtime',t=>{
 const f=fixture(t),selected=path.join(f.root,'selected-issue'),sibling=path.join(f.root,'active-issue');
 f.git('worktree','add','-b','fix/42-selected',selected,'HEAD');
 f.git('worktree','add','-b','feature/43-active',sibling,'HEAD');
 const selectedGit=(...a)=>execFileSync('git',a,{cwd:selected,encoding:'utf8',stdio:'pipe'}).trim();
 const siblingGit=(...a)=>execFileSync('git',a,{cwd:sibling,encoding:'utf8',stdio:'pipe'}).trim();
 fs.writeFileSync(path.join(selected,'selected.txt'),'selected issue committed work');selectedGit('add','.');selectedGit('commit','-qm','selected issue');
 fs.writeFileSync(path.join(sibling,'AGENTS.md'),'other issue work in progress');
 fs.mkdirSync(path.join(sibling,'.agent-skill-chain/runtime'),{recursive:true});
 fs.writeFileSync(path.join(sibling,'.agent-skill-chain/runtime/progress.json'),'{"issue":43,"unfinished":true}\n');
 fs.writeFileSync(path.join(sibling,'untracked-work.txt'),'preserve this unpublished work');
 const before={selected:selectedGit('rev-parse','HEAD'),sibling:siblingGit('rev-parse','HEAD'),status:siblingGit('status','--porcelain'),worktrees:f.git('worktree','list','--porcelain'),main:f.git('rev-parse','HEAD')};
 const prepared=prepareMigration(selected,f.destination);
 assert.equal(prepared.sourceHead,before.selected);
 assert.equal(fs.readFileSync(path.join(prepared.candidate,'selected.txt'),'utf8'),'selected issue committed work');
 assert.equal(fs.existsSync(path.join(prepared.candidate,'untracked-work.txt')),false);
 assert.equal(fs.existsSync(path.join(prepared.candidate,'.agent-skill-chain/runtime')),false);
 fs.writeFileSync(path.join(prepared.candidate,'selected.txt'),'new architecture candidate edit');
 const back=rollbackMigration(f.destination);
 assert.equal(back.source,fs.realpathSync(selected));assert.equal(back.currentLegacyHead,before.selected);
 assert.equal(fs.readFileSync(path.join(prepared.candidate,'selected.txt'),'utf8'),'new architecture candidate edit');
 assert.equal(selectedGit('rev-parse','HEAD'),before.selected);assert.equal(selectedGit('status','--porcelain'),'');
 assert.equal(siblingGit('rev-parse','HEAD'),before.sibling);assert.equal(siblingGit('status','--porcelain'),before.status);
 assert.equal(fs.readFileSync(path.join(sibling,'AGENTS.md'),'utf8'),'other issue work in progress');
 assert.equal(fs.readFileSync(path.join(sibling,'untracked-work.txt'),'utf8'),'preserve this unpublished work');
 assert.equal(fs.readFileSync(path.join(sibling,'.agent-skill-chain/runtime/progress.json'),'utf8'),'{"issue":43,"unfinished":true}\n');
 assert.equal(f.git('worktree','list','--porcelain'),before.worktrees);assert.equal(f.git('rev-parse','HEAD'),before.main);
});

test('accepted large configuration cutover remains readable for repeated rollback',async t=>{
 const {stageMigration}=await import('../src/migration.mjs');const {inspectMigration}=await import('../migration_inspect.mjs');const f=fixture(t);
 for(let i=0;i<240;i++){const file=path.join(f.source,'.agent-skill-chain/skills',`component-${String(i).padStart(3,'0')}-configuration`,'SKILL.md');fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,'Owner-retained legacy instructions\n');}
 f.git('add','.');f.git('commit','-qm','many legacy configuration entries');const before=f.git('rev-parse','HEAD');const inspected=inspectMigration(f.source);
 const plan={schema:'asc-v05-cutover/v1',sourceHead:before,files:inspected.configurationInventory.map(e=>({path:e.path,beforeSha256:e.sha256,action:'retain'}))};assert(plan.files.length<=256);
 const result=stageMigration(f.source,f.destination,plan);assert(fs.statSync(path.join(f.destination,'transition.json')).size>65536);
 fs.writeFileSync(path.join(result.candidate,'owner-work.txt'),'preserve');
 assert.equal(rollbackMigration(f.destination).selection,'legacy');assert.equal(rollbackMigration(f.destination).selection,'legacy');
 assert.equal(fs.readFileSync(path.join(result.candidate,'owner-work.txt'),'utf8'),'preserve');assert.equal(f.git('rev-parse','HEAD'),before);assert.equal(f.git('status','--porcelain'),'');
});

test('oversized transition metadata is still rejected without changing candidate work',t=>{
 const f=fixture(t),prepared=prepareMigration(f.source,f.destination);fs.writeFileSync(path.join(prepared.candidate,'owner-work.txt'),'preserve');
 const file=path.join(f.destination,'transition.json');fs.appendFileSync(file,Buffer.alloc(16*1024*1024,32));const size=fs.statSync(file).size;
 assert.throws(()=>rollbackMigration(f.destination),/Unsafe transition metadata/);assert.equal(fs.statSync(file).size,size);assert.equal(fs.readFileSync(path.join(prepared.candidate,'owner-work.txt'),'utf8'),'preserve');assert.equal(f.git('status','--porcelain'),'');
});

test('killed migration before final metadata commit preserves source and requires a fresh destination',
 {skip:process.platform!=='linux'},async t=>{
 const {once}=await import('node:events');
 const {inspectMigration}=await import('../migration_inspect.mjs');const {stageMigration}=await import('../src/migration.mjs');
 for(const mode of ['prepare','stage'])for(const signal of ['SIGTERM','SIGKILL']){
  const f=fixture(t),before={head:f.git('rev-parse','HEAD'),status:f.git('status','--porcelain'),owner:fs.readFileSync(path.join(f.source,'AGENTS.md'),'utf8')};
  const inspection=inspectMigration(f.source),plan={schema:'asc-v05-cutover/v1',sourceHead:before.head,files:inspection.configurationInventory.map(e=>({path:e.path,beforeSha256:e.sha256,action:e.path==='AGENTS.md'?'replace':'retain',...(e.path==='AGENTS.md'?{content:'Owner-approved new instructions'}:{})}))};
  const marker=path.join(f.root,'boundary'),driver=path.join(f.root,'driver.mjs');
  // Test-only fault injection pauses at the real atomic metadata commit, after
  // actual clone/export/replacements. No product test hooks or fake Git operations.
  fs.writeFileSync(driver,`import fs from 'node:fs';import {prepareMigration,stageMigration} from ${JSON.stringify(new URL('../src/migration.mjs',import.meta.url).href)};
const rename=fs.renameSync;fs.renameSync=(from,to)=>{if(to===${JSON.stringify(path.join(f.destination,'transition.json'))}&&JSON.parse(fs.readFileSync(from)).state==='prepared'){${publishSource(JSON.stringify(marker),"'before-final-commit'",{rename:'rename'})};Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0);}return rename(from,to);};
${mode==='stage'?'stageMigration':'prepareMigration'}(${JSON.stringify(f.source)},${JSON.stringify(f.destination)},${JSON.stringify(plan)});`);
  const {child,output}=spawnPeer(process.execPath,[driver],{},path.join(f.root,'driver.err'));
  // #2427: a wait for a state with the bound for a stuck run (WAIT_BOUND_MS), not a fixed few seconds a loaded machine can
  // pass; #2449: a driver that ends first fails the wait at once with its exit and stderr
  try{await waitForFile(marker,{what:'real metadata boundary not reached',peer:child,output});const exited=once(child,'exit');assert(child.kill(signal));await exited;}finally{child.kill('SIGKILL');}
  const manifest=path.join(f.destination,'transition.json'),candidate=path.join(f.destination,'project'),retained=fs.readFileSync(path.join(candidate,'AGENTS.md'),'utf8');
  assert.equal(JSON.parse(fs.readFileSync(manifest)).state,'preparing');assert.equal(retained,mode==='stage'?'Owner-approved new instructions':before.owner);
  const manifestBefore=fs.readFileSync(manifest);assert.throws(()=>rollbackMigration(f.destination),/incomplete/);
  assert.throws(()=>mode==='stage'?stageMigration(f.source,f.destination,plan):prepareMigration(f.source,f.destination),/new location|Incomplete/);
  assert(fs.readFileSync(manifest).equals(manifestBefore));assert.equal(fs.readFileSync(path.join(candidate,'AGENTS.md'),'utf8'),retained);
  const fresh=path.join(f.root,'fresh-transition'),result=mode==='stage'?stageMigration(f.source,fresh,plan):prepareMigration(f.source,fresh);
  assert.equal(result.state,'prepared');assert.equal(rollbackMigration(fresh).authorityRestored,false);
  assert.equal(f.git('rev-parse','HEAD'),before.head);assert.equal(f.git('status','--porcelain'),before.status);assert.equal(fs.readFileSync(path.join(f.source,'AGENTS.md'),'utf8'),before.owner);
 }
});

test('linked worktree migration cannot write into shared Git administration',async t=>{
 const {stageMigration,cloneSource}=await import('../src/migration.mjs');
 const {inspectMigration}=await import('../migration_inspect.mjs');
 const f=fixture(t),linked=path.join(f.root,'linked');f.git('worktree','add','-b','linked',linked);
 const common=path.join(f.source,'.git');
 const metadata=execFileSync('git',['rev-parse','--absolute-git-dir'],{cwd:linked,encoding:'utf8'}).trim();
 const alias=path.join(f.root,'metadata-alias');fs.symlinkSync(common,alias,'dir');
 const inspection=inspectMigration(linked),plan={schema:'asc-v05-cutover/v1',sourceHead:inspection.head,files:inspection.configurationInventory.map(e=>({path:e.path,beforeSha256:e.sha256,action:'retain'}))};
 const before=f.git('worktree','list','--porcelain');
 for(const [label,invoke] of [['prepare',d=>prepareMigration(linked,d)],['stage',d=>stageMigration(linked,d,plan)],['clone',d=>cloneSource(linked,d,inspection.head)]]){
  for(const parent of [common,metadata,alias]){
   const destination=path.join(parent,`forbidden-${label}`);
   assert.throws(()=>invoke(destination),/Git metadata/,`${label}: ${parent}`);
   assert.equal(fs.existsSync(destination),false,'reject before creating any destination');
  }
 }
 assert.equal(f.git('worktree','list','--porcelain'),before);
 assert.equal(f.git('status','--porcelain'),'');
});

test('worktree creation streams tracked assets above the former aggregate source quota',t=>{
 const f=fixture(t),data=Buffer.alloc(10_000_000,7);
 for(let i=0;i<7;i++)fs.writeFileSync(path.join(f.source,`asset-${i}.bin`),data);
 f.git('add','.');f.git('commit','-qm','synthetic assets');
 const created=createWorktree(f.source,{issue:1584,slug:'large-assets'});
 for(let i=0;i<7;i++)assert.equal(fs.statSync(path.join(created.repo,`asset-${i}.bin`)).size,data.length);
 assert.equal(f.git('rev-parse','HEAD'),created.base);
});

test('SHA-256 transition metadata permits retry and rollback without accepting malformed heads',t=>{
 const f=fixture(t,'sha256'),prepared=prepareMigration(f.source,f.destination);
 assert.equal(prepared.sourceHead.length,64);
 assert.equal(prepareMigration(f.source,f.destination).idempotent,true);
 assert.equal(rollbackMigration(f.destination).selection,'legacy');
 const file=path.join(f.destination,'transition.json'),valid=JSON.parse(fs.readFileSync(file));
 for(const head of ['a'.repeat(39),'a'.repeat(41),'a'.repeat(63),'a'.repeat(65),'g'.repeat(64)]){
  fs.writeFileSync(file,JSON.stringify({...valid,sourceHead:head}));
  assert.throws(()=>rollbackMigration(f.destination),/Invalid transition metadata/);
 }
 fs.writeFileSync(file,JSON.stringify(valid));assert.equal(rollbackMigration(f.destination).selection,'legacy');
});

test('migration inventory batches tracked blobs and preserves unsupported path reporting',async t=>{
 const {inspectMigration}=await import('../migration_inspect.mjs');const f=fixture(t);
 for(let i=0;i<80;i++)fs.writeFileSync(path.join(f.source,`file-${i}`),'fixture');
 fs.writeFileSync(path.join(f.source,'bad:name'),'unsupported');f.git('add','.');f.git('commit','-qm','inventory');
 const original=Controller.prototype.gitOutput,commands=[];
 Controller.prototype.gitOutput=function(input,args,...rest){commands.push(args);return original.call(this,input,args,...rest);};
 try{
  const result=inspectMigration(f.source);assert(result.unsupported.includes('bad:name'));assert.deepEqual(result.dirty,[]);
  assert.equal(commands.filter(a=>a[0]==='cat-file'&&a[1]==='--batch').length,1);
  assert.equal(commands.filter(a=>a[0]==='cat-file'&&['-s','blob'].includes(a[1])).length,0);
 }finally{Controller.prototype.gitOutput=original;}
});

// #2013: the index carries stat data, so the first git status after creation does not hash every file again.
// Entries whose index stat data does not match their file. Git's own diff-files cannot tell: it reads the content of
// an entry written in the same second as the index (racily clean), so it is read from ls-files --debug instead.
const unstatted=repo=>{
 const entries=[];
 for(const line of execFileSync('git',['-c','core.quotePath=false','ls-files','--debug'],{cwd:repo,encoding:'utf8'}).split('\n').filter(Boolean)){
  if(!/^\s/.test(line)){entries.push({name:line});continue;}
  const [label,value]=line.trim().split(/:\s+/);if(label==='mtime')entries.at(-1).mtime=value.split(':')[0];
  if(label==='size')entries.at(-1).size=Number(value.split(/\s/)[0]);
 }
 return entries.filter(({name,mtime,size})=>{const stat=fs.lstatSync(path.join(repo,name));
  return mtime!==String(Math.floor(stat.mtimeMs/1000))||size!==stat.size;}).map(entry=>entry.name).sort();
};
test('worktree creation records index stat data for every written file (#2013)',t=>{
 const f=fixture(t);fs.mkdirSync(path.join(f.source,'nested'));
 fs.writeFileSync(path.join(f.source,'nested/data.bin'),Buffer.from([0,13,10,255]));fs.writeFileSync(path.join(f.source,'empty'),'');
 fs.writeFileSync(path.join(f.source,'large.bin'),Buffer.alloc(12_000_001,5));fs.writeFileSync(path.join(f.source,'run.sh'),'#!/bin/sh\n');
 f.git('add','.');f.git('update-index','--chmod=+x','run.sh');f.git('commit','-qm','stat data');
 const created=createWorktree(f.source,{issue:2013,type:'fix',slug:'index-stat'});
 assert.deepEqual(unstatted(created.repo),[],'every entry carries the stat data of its file');assert.equal(created.indexStat,'refreshed');assert.equal(created.indexStatReason,undefined);
 assert.equal(execFileSync('git',['status','--porcelain'],{cwd:created.repo,encoding:'utf8'}),'');
 assert.equal(execFileSync('git',['rev-parse','HEAD'],{cwd:created.repo,encoding:'utf8'}).trim(),created.base);
});
test('recording index stat data runs no filter driver or hook and keeps the blob bytes (#2013)',{skip:process.platform==='win32'},t=>{
 const f=fixture(t),marker=name=>path.join(f.root,`ran-${name}`);
 fs.writeFileSync(path.join(f.source,'.gitattributes'),'* filter=trap\nodd.txt filter=a=b.c\n');fs.writeFileSync(path.join(f.source,'odd.txt'),'odd\r\n');
 f.git('add','.');f.git('commit','-qm','filter declarations');
 for(const kind of ['clean','smudge','process'])f.git('config',`filter.trap.${kind}`,`touch '${marker(kind)}'; cat`);
 f.git('config','filter.trap.required','true');f.git('config','filter.a=b.c.clean',`touch '${marker('odd')}'; cat`);f.git('config','filter.a=b.c.required','true');
 const hook=path.join(f.source,'.git/hooks/post-index-change');fs.writeFileSync(hook,`#!/bin/sh\ntouch '${marker('hook')}'\n`,{mode:0o755});
 const created=createWorktree(f.source,{issue:2013,type:'fix',slug:'no-filter-stat'});assert.equal(created.indexStat,'refreshed');
 assert.deepEqual(fs.readdirSync(f.root).filter(name=>name.startsWith('ran-')),[],'no filter command or hook ran during creation');
 assert.deepEqual(unstatted(created.repo),[]);
 for(const name of ['AGENTS.md','odd.txt','.gitattributes'])assert.deepEqual(fs.readFileSync(path.join(created.repo,name)),execFileSync('git',['cat-file','blob',`HEAD:${name}`],{cwd:f.source}),name);
});
test('a failed index stat refresh leaves a correct worktree instead of failing the creation (#2013)',t=>{
 const f=fixture(t),original=childProcess.spawnSync;let refused=0;
 childProcess.spawnSync=(command,args,...rest)=>{if(command==='git'&&args.includes('update-index')){refused++;return {pid:0,output:[],stdout:Buffer.alloc(0),stderr:Buffer.alloc(0),status:null,signal:'SIGTERM',error:Object.assign(Error('timeout'),{code:'ETIMEDOUT'})};}return original(command,args,...rest);};
 syncBuiltinESMExports();
 let created;try{created=createWorktree(f.source,{issue:2013,type:'fix',slug:'refresh-failed'});}finally{childProcess.spawnSync=original;syncBuiltinESMExports();}
 assert.equal(refused,1);assert.equal(created.branch,'fix/2013-refresh-failed');assert.equal(created.indexStat,'skipped');
 assert.equal(created.indexStatReason,'git update-index: Migration Git operation failed (timed out after 120000 ms); the first git status reads every file once');
 assert.deepEqual(unstatted(created.repo),['.agent-skill-chain/project-policy.json','AGENTS.md'],'without the refresh the index is as read-tree wrote it');
 assert.equal(execFileSync('git',['status','--porcelain'],{cwd:created.repo,encoding:'utf8'}),'');
});

// #1972: symlinks and submodules (gitlinks) are materialized as git checkout would; links that leave the worktree are refused.
const withEntry=(f,mode,name,content)=>{const oid=mode==='160000'?content:execFileSync('git',['hash-object','-w','--stdin'],{cwd:f.source,input:content,encoding:'utf8'}).trim();f.git('update-index','--add','--cacheinfo',`${mode},${oid},${name}`);};
const refusedBeforeCreation=(f,slug,pattern)=>{
 assert.throws(()=>createWorktree(f.source,{issue:1972,type:'fix',slug}),pattern);
 assert.equal(f.git('branch','--list',`fix/1972-${slug}`),'','a refused link leaves no branch');
 assert(!fs.existsSync(path.join(f.source,'.worktrees'))||fs.readdirSync(path.join(f.source,'.worktrees')).length===0,'a refused link leaves no worktree');
};
const excludeOf=f=>path.join(f.source,'.git/info/exclude'),porcelain=cwd=>execFileSync('git',['status','--porcelain','--untracked-files=all'],{cwd,encoding:'utf8'});
test('worktree creation keeps .worktrees out of git status through info/exclude, once (#2196)',t=>{
 const f=fixture(t);fs.rmSync(path.join(f.source,'.git/info'),{recursive:true,force:true});
 const first=createWorktree(f.source,{issue:2196,type:'fix',slug:'first'});
 assert.equal(first.worktreesExclude,'added');assert.equal(first.worktreesExcludeFile,fs.realpathSync(excludeOf(f)));
 assert.equal(fs.readFileSync(excludeOf(f),'utf8'),`${WORKTREES_EXCLUDE_LINE}\n`,'the missing info directory is created');
 assert.equal(porcelain(f.source),'','no tracked file changed and .worktrees is not listed');
 const second=createWorktree(f.source,{issue:2196,type:'fix',slug:'second'});
 assert.equal(second.worktreesExclude,'already-ignored');assert.equal(second.worktreesExcludeFile,undefined);
 assert.equal(fs.readFileSync(excludeOf(f),'utf8'),`${WORKTREES_EXCLUDE_LINE}\n`,'a second run adds no duplicate');
});
test('worktree creation adds nothing when the project already ignores .worktrees (#2196)',t=>{
 const f=fixture(t);fs.writeFileSync(path.join(f.source,'.gitignore'),'.worktrees/\n');f.git('add','.gitignore');f.git('commit','-qm','ignore');
 fs.appendFileSync(excludeOf(f),'# own note');const before=fs.readFileSync(excludeOf(f),'utf8');
 assert.equal(createWorktree(f.source,{issue:2196,slug:'ignored'}).worktreesExclude,'already-ignored');
 assert.equal(fs.readFileSync(excludeOf(f),'utf8'),before);assert.equal(fs.readFileSync(path.join(f.source,'.gitignore'),'utf8'),'.worktrees/\n');
 assert.equal(porcelain(f.source),'');
});
test('a ! rule of the project keeps .worktrees visible: nothing is added, then or later (#2196)',t=>{
 const f=fixture(t);fs.writeFileSync(path.join(f.source,'.gitignore'),'!/.worktrees/\n');f.git('add','.gitignore');f.git('commit','-qm','keep');
 fs.appendFileSync(excludeOf(f),'# no final newline');const before=fs.readFileSync(excludeOf(f),'utf8');
 for(const slug of ['kept-one','kept-two']){const created=createWorktree(f.source,{issue:2196,slug});
  assert.equal(created.worktreesExclude,'overridden');assert.match(created.worktreesExcludeReason,/A ! rule of the project .* is not added/);}
 assert.equal(fs.readFileSync(excludeOf(f),'utf8'),before,'the exclude stays as the user left it');
 fs.rmSync(path.join(f.source,'.gitignore'));
 assert.equal(createWorktree(f.source,{issue:2196,slug:'kept-three'}).worktreesExclude,'added');
 assert.equal(fs.readFileSync(excludeOf(f),'utf8'),`${before}\n${WORKTREES_EXCLUDE_LINE}\n`,'a missing final newline is completed first');
});
test('a failing ignore check still creates the worktree (#2196)',t=>{
 const f=fixture(t),original=childProcess.spawnSync,before=fs.readFileSync(excludeOf(f),'utf8');
 childProcess.spawnSync=(command,args,...rest)=>command==='git'&&args.includes('check-ignore')?{pid:0,output:[],stdout:Buffer.alloc(0),stderr:Buffer.from('fatal: broken'),status:128,signal:null}:original(command,args,...rest);
 syncBuiltinESMExports();
 let created;try{created=createWorktree(f.source,{issue:2196,type:'fix',slug:'check-failed'});}finally{childProcess.spawnSync=original;syncBuiltinESMExports();}
 assert.equal(created.branch,'fix/2196-check-failed');assert.equal(created.worktreesExclude,'skipped');
 assert.match(created.worktreesExcludeReason,/git check-ignore failed.*The worktree is created/s);assert.equal(fs.readFileSync(excludeOf(f),'utf8'),before);
});
test('worktree creation from a linked worktree writes the exclude of the common Git directory (#2196)',t=>{
 const f=fixture(t),linked=path.join(f.root,'linked');f.git('worktree','add','-q','-b','fix/2196-linked',linked);
 const created=createWorktree(linked,{issue:2196,slug:'from-linked'});
 assert.equal(created.worktreesExclude,'added');assert.equal(created.worktreesExcludeFile,fs.realpathSync(excludeOf(f)));
 assert(fs.readFileSync(excludeOf(f),'utf8').split('\n').includes(WORKTREES_EXCLUDE_LINE));
 assert.equal(fs.existsSync(path.join(f.source,'.git/worktrees/linked/info/exclude')),false);
 assert.equal(porcelain(fs.realpathSync(linked)),'');
});
test('worktree-create from a linked worktree in a Codex sandbox names the main worktree to launch from (#2254)',t=>{
 const f=fixture(t),linked=path.join(f.root,'linked');f.git('worktree','add','-q','-b','fix/2254-linked',linked);
 const raw=execFileSync(process.execPath,[path.resolve('bin/asc-v05.mjs'),'worktree-create',linked,'2254','fix','from-linked','HEAD'],{encoding:'utf8',env:{...process.env,CODEX_SANDBOX:'seatbelt'}});
 const out=JSON.parse(raw),root=fs.realpathSync(f.source),common=fs.realpathSync(path.join(f.source,'.git'));
 const launch=process.platform==='win32'?`codex -C ${shellArg(root)} --sandbox workspace-write`:`codex -C ${shellArg(root)} --sandbox workspace-write -c ${shellArg(`sandbox_workspace_write.writable_roots=${JSON.stringify([common])}`)}`;
 assert(out.codexSandbox.includes(launch)&&out.codexSandbox.includes(`writable_roots = ${JSON.stringify([common])}`),out.codexSandbox);
 assert(!out.codexSandbox.includes(fs.realpathSync(linked)+' '),'not the linked worktree it was run from');
 for(const k of ['repositoryRoot','gitCommonDir'])assert.equal(k in out,false,k);
 const plain=JSON.parse(execFileSync(process.execPath,[path.resolve('bin/asc-v05.mjs'),'worktree-create',f.source,'2254','fix','no-sandbox','HEAD'],{encoding:'utf8',env:{...process.env,CODEX_SANDBOX:''}}));
 assert.equal('codexSandbox' in plain,false,'nothing outside a Codex sandbox');
});
test('worktree-create from a linked worktree of a bare repository gives no launch line in a Codex sandbox (#2254)',t=>{
 // The first entry of git worktree list is the bare repository itself, which cannot be the place to start Codex from.
 const f=fixture(t),bare=path.join(f.root,'bare.git'),linked=path.join(f.root,'bare-linked');
 execFileSync('git',['clone','-q','--bare',f.source,bare],{stdio:'pipe'});
 execFileSync('git',['-C',bare,'worktree','add','-q','-b','fix/2254-bare',linked],{stdio:'pipe'});
 const out=JSON.parse(execFileSync(process.execPath,[path.resolve('bin/asc-v05.mjs'),'worktree-create',linked,'2254','fix','from-bare','HEAD'],{encoding:'utf8',env:{...process.env,CODEX_SANDBOX:'seatbelt'}}));
 assert.equal(typeof out.branch,'string',JSON.stringify(out));
 assert.equal('codexSandbox' in out,false,'a bare main worktree gives no launch line');
 for(const k of ['repositoryRoot','gitCommonDir'])assert.equal(k in out,false,k);
});
test('a refused exclude write still creates the worktree and says what to add (#2196)',t=>{
 const f=fixture(t),original=fs.appendFileSync,before=fs.readFileSync(excludeOf(f),'utf8');
 fs.appendFileSync=(file,...rest)=>{if(String(file).endsWith(path.join('info','exclude')))throw Object.assign(Error('EACCES: permission denied'),{code:'EACCES'});return original(file,...rest);};
 let created;try{created=createWorktree(f.source,{issue:2196,type:'fix',slug:'exclude-refused'});}finally{fs.appendFileSync=original;}
 assert.equal(created.branch,'fix/2196-exclude-refused');assert(fs.existsSync(path.join(created.repo,'AGENTS.md')));
 assert.equal(created.worktreesExclude,'skipped');assert.match(created.worktreesExcludeReason,/EACCES.*The worktree is created; .*\/\.worktrees\/ is added to .*info.exclude/s);
 assert.equal(fs.readFileSync(excludeOf(f),'utf8'),before);
});
test('worktree creation materializes in-tree symlinks and submodules and keeps regular files (#1972)',{skip:process.platform==='win32'},t=>{
 const f=fixture(t),submodule=f.git('rev-parse','HEAD');
 fs.mkdirSync(path.join(f.source,'docs/evidence/1932/config'),{recursive:true});fs.mkdirSync(path.join(f.source,'docs/evidence/1965/config'),{recursive:true});
 fs.writeFileSync(path.join(f.source,'docs/evidence/1932/config/hidden'),'hidden');fs.writeFileSync(path.join(f.source,'run.sh'),'#!/bin/sh\n',{mode:0o755});
 fs.symlinkSync('../../1932/config/hidden',path.join(f.source,'docs/evidence/1965/config/hidden'));
 fs.symlinkSync('docs/evidence',path.join(f.source,'evidence'));fs.symlinkSync('evidence/1965/config/hidden',path.join(f.source,'chain'));
 fs.symlinkSync('missing/target',path.join(f.source,'dangling'));fs.symlinkSync('.',path.join(f.source,'self'));
 f.git('add','.');withEntry(f,'160000','vendor/lib',submodule);f.git('commit','-qm','links');
 const created=JSON.parse(execFileSync(process.execPath,[path.resolve('bin/asc-v05.mjs'),'worktree-create',f.source,'1972','fix','links','HEAD'],{encoding:'utf8'}));
 const at=name=>path.join(created.repo,name);
 assert.equal(fs.readlinkSync(at('docs/evidence/1965/config/hidden')),'../../1932/config/hidden');assert.equal(fs.readFileSync(at('chain'),'utf8'),'hidden');
 assert.equal(fs.readlinkSync(at('dangling')),'missing/target');assert(fs.lstatSync(at('self')).isSymbolicLink());
 assert(fs.lstatSync(at('vendor/lib')).isDirectory());assert.deepEqual(fs.readdirSync(at('vendor/lib')),[]);
 assert.equal(fs.statSync(at('run.sh')).mode&0o777,0o755);assert.equal(fs.readFileSync(at('AGENTS.md'),'utf8'),'Owner instructions');
 assert.equal(execFileSync('git',['status','--porcelain'],{cwd:created.repo,encoding:'utf8'}),'');
 assert.equal(execFileSync('git',['ls-files','-s','vendor/lib'],{cwd:created.repo,encoding:'utf8'}).split(' ')[0],'160000');
});
test('worktree creation refuses symlinks that leave the worktree before creating anything (#1972)',{skip:process.platform==='win32'},t=>{
 const cases=[
  ['outside',[['120000','docs/up','../../outside']],/Symlink "docs\/up" -> "\.\.\/\.\.\/outside" is refused: it resolves outside the worktree/],
  ['absolute',[['120000','abs','/etc/passwd']],/Symlink "abs" -> "\/etc\/passwd" is refused: the target is an absolute path/],
  ['via-link',[['120000','d/c','..'],['120000','a','d/c/..']],/Symlink "a" -> "d\/c\/\.\." is refused: it resolves outside the worktree/],
  ['git-metadata',[['120000','hooks','.git/hooks']],/Symlink "hooks" -> "\.git\/hooks" is refused: it reaches Git metadata/],
  ['loop',[['120000','x','y'],['120000','y','x']],/does not resolve within 32 links/],
  ['long-s',[['120000','a/b/s','../..'],['120000','x','a/b/\u017f/../../..']],/Symlink "x" -> .* is refused: it names "a\/b\/s" with another spelling/],
  ['final-sigma',[['120000','d/\u03c3','..'],['120000','x','d/\u03c2/..']],/it names "d\/\u03c3" with another spelling/],
  ['capital-sharp-s',[['120000','a/b/\u00df','../..'],['120000','x','a/b/\u1e9e/../../..']],/it names "a\/b\/\u00df" with another spelling/],
  ['link-pair',[['120000','s','a'],['120000','\u017f','b']],/Symlinks "s" and "\u017f" have names that a file system may treat as one/],
  ['nfd-prefix',[['120000','caf\u00e9','sub'],['100644','cafe\u0301/x','data']],/lies under symlink "caf\u00e9"/],
  ['backslash',[['120000','w','..\\..\\outside']],/the target component "\.\.\\\\\.\.\\\\outside" is not portable/],
  ['git-dot',[['120000','w','.git./hooks']],/the target component "\.git\." is not portable/],
  ['short-name',[['120000','w','GIT~1/hooks']],/the target component "GIT~1" is not portable/],
  ['too-long',[['120000','w','a/'.repeat(512)]],/Symlink "w" is refused: its target must be 1 to 1023 bytes/],
  ['case-alias',[['120000','L','sub'],['100644','l/x','data']],/Source path "l\/x" lies under symlink "L"/],
 ];
 for(const [slug,entries,pattern] of cases){const f=fixture(t);f.git('config','core.precomposeunicode','false');for(const [mode,name,content] of entries)withEntry(f,mode,name,content);f.git('commit','-qm',slug);
  refusedBeforeCreation(f,slug,pattern);
  assert.throws(()=>createWorktree(f.source,{issue:1972,type:'fix',slug}),/Nothing was created/);}
});
test('refused entries name their path and the action to take (#1972)',t=>{
 assert.match(unsupportedWorktreeEntryMessage('a b/c','100664','blob'),/^Unsupported source type at "a b\/c" \(mode 100664, blob\)\. .*symlinks \(120000\) and submodules \(160000, as an empty directory\)/);
 const f=fixture(t);withEntry(f,'120000','link','AGENTS.md');f.git('commit','-qm','link');
 assert.throws(()=>new Controller({repo:f.source,base:'HEAD',contract:{},implementer:'snapshot-test'}).blobs(f.git('rev-parse','HEAD')),/Unsupported source type at "link" \(mode 120000, blob\)\. Agent snapshots carry only regular files/);
});
test('a symlink that fails to be created removes the links made before it (#1972)',{skip:process.platform==='win32'},t=>{
 const f=fixture(t);withEntry(f,'120000','first','AGENTS.md');withEntry(f,'120000','second','AGENTS.md');f.git('commit','-qm','links');
 const original=fs.symlinkSync;let calls=0;
 t.mock.method(fs,'symlinkSync',(...args)=>{if(++calls===2)throw Object.assign(Error('injected'),{code:'EIO'});return original(...args);});
 assert.throws(()=>createWorktree(f.source,{issue:1972,type:'fix',slug:'partial-links'}),/Create symlink "second" .*\(EIO\)\. The symlinks were removed again\. The partly created worktree .* are kept for inspection/);
 const [kept]=fs.readdirSync(path.join(f.source,'.worktrees'));assert(kept,'the partly created worktree is kept');
 assert.throws(()=>fs.lstatSync(path.join(f.source,'.worktrees',kept,'first')),/ENOENT/);assert.equal(fs.readFileSync(path.join(f.source,'.worktrees',kept,'AGENTS.md'),'utf8'),'Owner instructions');
});
test('cleanup after a refused creation removes only symlinks and reports what it could not remove (#1972)',{skip:process.platform==='win32'},t=>{
 const f=fixture(t);withEntry(f,'120000','first','second');withEntry(f,'120000','second','AGENTS.md');f.git('commit','-qm','links');
 const original=fs.symlinkSync;let calls=0;
 // The second link name now denotes a directory, as under name folding; cleanup must keep it.
 t.mock.method(fs,'symlinkSync',(target,file)=>{if(++calls===2){fs.mkdirSync(file);throw Object.assign(Error('exists'),{code:'EEXIST'});}return original(target,file);});
 assert.throws(()=>createWorktree(f.source,{issue:1972,type:'fix',slug:'folded-directory'}),/The symlinks were removed again/);
 const kept=path.join(f.source,'.worktrees',fs.readdirSync(path.join(f.source,'.worktrees'))[0]);
 assert(fs.lstatSync(path.join(kept,'second')).isDirectory());assert.throws(()=>fs.lstatSync(path.join(kept,'first')),/ENOENT/);
 t.mock.restoreAll();
 // The check after creation refuses a link that the file system resolves outside, and the link is removed.
 const readlink=fs.readlinkSync;t.mock.method(fs,'readlinkSync',(file,...rest)=>path.basename(String(file))==='second'?'../..':readlink(file,...rest));
 assert.throws(()=>createWorktree(f.source,{issue:1972,type:'fix',slug:'escapes-after'}),/resolves outside the worktree on this file system\. .*The symlinks were removed again/s);
 const after=fs.readdirSync(path.join(f.source,'.worktrees')).map(name=>path.join(f.source,'.worktrees',name)).find(dir=>dir.endsWith('-escapes-after'));
 assert.throws(()=>fs.lstatSync(path.join(after,'first')),/ENOENT/);assert.throws(()=>fs.lstatSync(path.join(after,'second')),/ENOENT/);
 t.mock.restoreAll();
 // A link that cannot be removed is named instead of claiming removal.
 const unlink=fs.unlinkSync;t.mock.method(fs,'readlinkSync',(file,...rest)=>path.basename(String(file))==='second'?'../..':readlink(file,...rest));
 t.mock.method(fs,'unlinkSync',file=>{if(path.basename(String(file))==='first')throw Object.assign(Error('denied'),{code:'EPERM'});return unlink(file);});
 assert.throws(()=>createWorktree(f.source,{issue:1972,type:'fix',slug:'cannot-remove'}),error=>{assert.match(error.message,/These symlinks could not be removed; delete them before using the worktree: "first" \(EPERM\)/);assert.doesNotMatch(error.message,/removed again/);return true;});
});
test('the check after creation also resolves the directory of each link (#1972)',{skip:process.platform==='win32'},t=>{
 const root=tempDir('asc-created-parent-');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const work=path.join(root,'work');fs.mkdirSync(work);fs.writeFileSync(path.join(work,'.git'),'gitdir: elsewhere\n');
 fs.symlinkSync('.',path.join(work,'d'));fs.symlinkSync('../x',path.join(work,'l2'));
 assert.throws(()=>assertCreatedLinksStayInside(work,[{name:'d',target:'.'},{name:'d/l2',target:'../x'}]),/Symlink "d\/l2" .*resolves outside the worktree on this file system/);
});
test('the check after creation resolves links with the file system itself (#1972)',{skip:process.platform==='win32'},t=>{
 const root=tempDir('asc-created-links-');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const work=path.join(root,'work');fs.mkdirSync(path.join(work,'dir'),{recursive:true});fs.writeFileSync(path.join(work,'.git'),'gitdir: elsewhere\n');fs.writeFileSync(path.join(root,'outside'),'keep');
 const check=(links,pattern)=>{for(const [name,target] of links)fs.symlinkSync(target,path.join(work,name));
  const run=()=>assertCreatedLinksStayInside(work,links.map(([name,target])=>({name,target})));
  try{if(pattern)assert.throws(run,pattern);else run();}
  finally{for(const [name] of links)fs.unlinkSync(path.join(work,name));}};
 check([['up','dir/../dir/../..']],/resolves outside the worktree on this file system/);
 check([['gone','missing/../..']],/resolves outside the worktree on this file system/);
 check([['r','.'],['g','r/.git']],/reaches Git metadata \(\.git\) on this file system/);
 check([['p','q'],['q','p']],/does not resolve within 32 links/);
 check([['self','.'],['in','dir/../self/dir'],['dangling','missing/x']],undefined);
 assert.equal(fs.readFileSync(path.join(root,'outside'),'utf8'),'keep');
});

test('a work without an Issue whose branch is taken gets the worktree time in its branch instead of stopping; a numbered Issue still stops (#2728)',t=>{
 const f=fixture(t);
 assert.equal(createWorktree(f.source,{issue:null,slug:'free',type:'docs'}).branch,'docs/free');
 f.git('branch','docs/notes');
 const made=createWorktree(f.source,{issue:null,slug:'notes',type:'docs'});
 const stamp=path.basename(made.repo).slice(0,-'-notes'.length);
 assert.match(stamp,/^\d{8}_\d{6}$/);
 assert.equal(made.branch,`docs/${stamp}-notes`,'the same time as the worktree name');
 assert.equal(f.git('branch','--list',made.branch).replace(/^[*+ ]+/,''),made.branch);
 assert.equal(issueFromBranch(made.branch),undefined,'the time is not read as an Issue number');
 assert.throws(()=>createWorktree(f.source,{issue:null,slug:'404-page',type:'docs'}),/must not start with digits and a hyphen/);
 assert.equal(f.git('branch','--list','docs/404-page'),'');
 assert.equal(createWorktree(f.source,{issue:2728,slug:'404-page'}).branch,'feature/2728-404-page','an Issue number keeps such a slug');
 f.git('branch','feature/2728-taken');
 assert.throws(()=>createWorktree(f.source,{issue:2728,slug:'taken'}),/Work branch already exists; choose a distinct slug/);
});
