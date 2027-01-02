import {tempDir} from './helpers/temp-dir.mjs';
import {test} from 'node:test';import assert from 'node:assert/strict';
import fs from 'node:fs';import path from 'node:path';import {spawnSync} from 'node:child_process';import {fileURLToPath} from 'node:url';
import {verdictLine,riskGate,riskCheck,docsOnlyLight,mergeTargetBranches,mergePushPaths,localConfig,localFiles,textDeltas,textFacts,PROTECTED,deployWorkflows,deployReasons,reviewLaunch,REVIEW_REQUEST_BRIEF} from '../src/risk-check.mjs';
import {ISOLATED_GIT_ARGS,isolatedGitEnv,oneGitInvocation} from '../src/source-limits.mjs';
import {recordReview,rememberQuestionHead} from '../src/review-ledger.mjs';
import {verdictSection} from '../src/review-evidence.mjs';
import {nextCommand} from '../src/worktree-execution.mjs';
import {ascCli,shellArg,skillFile} from '../src/guidance-section.mjs';
import {IDLE_FORMS,WORKFLOW_CASES} from './helpers/workflow-forms.mjs';
import {directGit} from './helpers/direct-git.mjs';
// #2897: git without the macOS xcrun shim (direct-git.mjs, #2421), as the review-run tests: the file makes about 3,900 git calls.
directGit();
const cli=fileURLToPath(new URL('../bin/asc-v05.mjs',import.meta.url));
// #2179 (design C): riskGate is given the whole text of a changed file at both sides (for the authorization rules); here the changed lines stand for it.
const file=(p,o={})=>{const f={path:p,status:'modified',additions:2,deletions:1,binary:false,submodule:false,addedLines:[],...o};return {oldText:(f.removedLines??[]).join('\n'),newText:f.addedLines.join('\n'),...f};};
const CFG={enabled:true,testCommand:['node','-e','0']};
const has=(r,re)=>r.reasons.some(x=>re.test(x));
// #2468: the review guidance without its paths (the CLI, the review.md link and the worktree, each as reviewLaunch writes it,
// replaced by a fixed short word), so its length bound is on the text and not on where the package or worktree sits.
// The CLI and review.md come first: in real use the worktree is the package root, and both start with it.
// The bound was 1400 with the review.md link counted: 89 characters in the main checkout, now '/review.md' (10), so
// 1400-89+10=1321 keeps the slack the main checkout had (about 60), and a text grown by 100 characters fails in any place.
const LAUNCH_LIMIT=1321;
const launchText=(text,worktree,packageRoot)=>{const wt=path.resolve(worktree);return text.replaceAll(shellArg(ascCli(packageRoot)),'/cli')
 .replaceAll(skillFile('skills/asc/references/review.md',packageRoot),'/review.md').replaceAll(shellArg(wt),'/w').replaceAll(wt,'/w');};

test('a small change to a plain document is light; code is normal (#2179 re-check M3)',()=>{
 const r=riskGate([file('docs/util.md')],CFG);
 assert.equal(r.path,'light',r.reasons.join(';'));assert.deepEqual(r.stats,{files:1,nonTestFiles:1,nonTestLines:3,docsOnly:true});
 // Code is normal by its kind, however small and whatever it names.
 const c=riskGate([file('src/util.mjs')],CFG);assert.equal(c.path,'normal');assert(has(c,/^src\/util\.mjs: not a plain document \(code/),c.reasons.join(';'));
 // #2179 (design C): a test file beside it, even a new one, makes it normal.
 const t=riskGate([file('docs/util.md'),file('test/util.test.mjs',{status:'added',additions:900})],CFG);
 assert.equal(t.path,'normal');assert(has(t,/test\/util\.test\.mjs: changes the test area/),t.reasons.join(';'));
});

test('docs only needs no testCommand',()=>{
 const r=riskGate([file('docs/guide.md')],{enabled:true});
 assert.equal(r.path,'light');assert.equal(r.stats.docsOnly,true);
 // Code is normal with or without a testCommand, by its kind (no testCommand reason: none is run for the light path).
 for(const cfg of [{enabled:true},{enabled:true,testCommand:[]},CFG,null]){const c=riskGate([file('src/a.mjs')],cfg);assert.equal(c.path,'normal');assert(has(c,/not a plain document/));assert(!has(c,/testCommand/));}
});

test('each condition makes the gate normal',()=>{
 const normal=(files,cfg,re)=>{const r=riskGate(files,cfg);assert.equal(r.path,'normal');assert(has(r,re),r.reasons.join(';'));};
 normal([file('src/a.mjs')],null,/src\/a\.mjs: not a plain document/);
 normal([file('docs/a.md')],{...CFG,enabled:false},/disabled/);
 for(const enabled of ['false','true',0,1,null])normal([file('docs/a.md')],{...CFG,enabled},/invalid light-path\.json/);
 normal([file('docs/a.md')],{invalid:true},/invalid light-path\.json/);
 normal([file('docs/a.md')],{...CFG,reviewRequired:true},/reviewRequired/);
 normal([file('docs/a.md')],{...CFG,deployOnMerge:true},/deployOnMerge/);
 normal([],CFG,/no change/);
 normal(['a','b','c','d'].map(n=>file(`docs/${n}.md`)),CFG,/4 non-test files changed \(max 3; test files are not counted\)/);
 normal(['a','b'].map(n=>file(`docs/${n}.md`)),{...CFG,maxFiles:1},/2 non-test files/);
 normal([file('docs/a.md',{additions:51})],CFG,/52 non-test lines/);
 normal([file('docs/a.md',{additions:11})],{...CFG,maxLines:10},/non-test lines/);
 for(const status of ['removed','renamed','copied','other'])normal([file('docs/a.md',{status})],CFG,/docs\/a\.md: status/);
 normal([file('src/a.bin',{binary:true})],CFG,/binary/);
 normal([file('vendor/x',{submodule:true})],CFG,/submodule/);
 normal([file('docs/a.md')],{...CFG,protectedPaths:['^docs/']},/protected path/);
 normal([file('docs/a.md')],{...CFG,protectedPaths:['(']},/invalid pattern/);
});

test('#2265: test files are not counted against maxFiles, the same isTest as the line limit',()=>{
 const tests=['test/a.test.mjs','test/b.test.mjs','src/c.spec.ts','pkg/test_d.py','pkg/e_test.go','__tests__/f.js'].map(p=>file(p,{status:'added'})); // #2179: a new test file (a changed one is normal)
 // Only test files added beside a small change: light, and the count names the non-test files.
 const r=riskGate([file('src/a.mjs'),file('src/b.mjs'),...tests],CFG);
 // #2179 (design C): the tests make it normal by themselves; the count still names the non-test files only.
 assert.equal(r.path,'normal');assert(!has(r,/non-test files changed/),r.reasons.join(';'));assert.deepEqual(r.stats,{files:8,nonTestFiles:2,nonTestLines:6,docsOnly:false});
 // At the limit (3 non-test files plus tests) no size reason; one more non-test file adds one.
 assert(!has(riskGate([...['a','b','c'].map(n=>file(`src/${n}.mjs`)),...tests],CFG),/non-test files changed/));
 const over=riskGate([...['a','b','c','d'].map(n=>file(`src/${n}.mjs`)),...tests],CFG);
 assert.equal(over.path,'normal');assert(has(over,/^4 non-test files changed \(max 3/),over.reasons.join(';'));
 // Documents are counted (not tests): 2 source files and 2 docs are over the limit.
 assert(has(riskGate([file('src/a.mjs'),file('src/b.mjs'),file('docs/a.md'),file('NOTES.md'),...tests],CFG),/4 non-test files/));
 // Also under a test or spec directory (where the lines are exempt): specs/…/spec.md and test/README.md are counted.
 const specs=riskGate([...['a','b','c'].map(n=>file(`src/${n}.mjs`)),...['spec.md','plan.md','tasks.md'].map(n=>file(`specs/001-x/${n}`)),...tests],CFG);
 assert.equal(specs.path,'normal');assert(has(specs,/^6 non-test files/),specs.reasons.join(';'));
 assert(has(riskGate(['src/a.mjs','src/b.mjs','test/README.md','spec/notes.txt'].map(p=>file(p)),CFG),/^4 non-test files/));
 assert.equal(riskGate(['src/a.mjs','src/b.mjs','test/README.md','specs/a_spec.rb'].map(p=>file(p)),CFG).stats.nonTestFiles,3);
 // Names only TEST_INFRA knows (FooTest.java, conftest.py, helpers) are not exempt: counted like their lines.
 assert(has(riskGate(['src/FooTest.java','pkg/conftest.py','src/spec_helper.rb','src/a.mjs'].map(p=>file(p)),CFG),/4 non-test files/));
 // A configured maxFiles counts the same way.
 assert(!has(riskGate([file('src/a.mjs'),...tests],{...CFG,maxFiles:1}),/non-test files changed/));
 assert(has(riskGate([file('src/a.mjs'),file('src/b.mjs'),...tests],{...CFG,maxFiles:1}),/2 non-test files changed \(max 1/));
 // Only tests: normal by the test area (#2179 design C), with or without a testCommand.
 assert(has(riskGate(tests,CFG),/changes the test area/));
 assert(has(riskGate(tests,{enabled:true}),/changes the test area/));
 const prot=riskGate([file('src/a.mjs'),file('test/auth.test.mjs'),...tests],CFG);
 assert.equal(prot.path,'normal');assert(has(prot,/test\/auth\.test\.mjs: protected path/),prot.reasons.join(';'));
 // Every test file is still checked one by one: a skip or a removed declaration in the 6th test file is normal.
 assert(has(riskGate([file('src/a.mjs'),...tests,file('test/g.test.mjs',{addedLines:["it.skip('x',()=>{})"]})],CFG),/g\.test\.mjs: adds a test skip/));
 assert(has(riskGate([file('src/a.mjs'),...tests,file('test/g.test.mjs',{status:'removed'})],CFG),/g\.test\.mjs: status removed/));
});

test('test skip markers in test files make it normal',()=>{
 for(const l of ["it.skip('x',()=>{})",'xdescribe("a")','@pytest.mark.skip','t.Skip("x")','@Disabled','#[ignore]','test.todo("a")'])
  assert.equal(riskGate([file('test/a.test.mjs',{addedLines:[l]})],CFG).path,'normal',l);
 assert(has(riskGate([file('test/a.test.mjs',{status:'added',addedLines:["it('x',()=>{})"]})],CFG),/changes the test area/));
 assert.equal(riskGate([file('src/a.mjs',{addedLines:['it.skip(1)']})],CFG).path,'normal');
});

test('test weakening: more deletions, a removed declaration, skips anywhere, wider test-file names',()=>{
 const t=(f,re)=>{const r=riskGate([f],CFG);assert.equal(r.path,'normal',JSON.stringify(f));assert(has(r,re),r.reasons.join(';'));};
 t(file('test/a.test.mjs',{additions:1,deletions:5}),/removes more test lines than it adds/);
 for(const l of ["it('a',()=>{})",'  test("a",()=>{})','describe("a",()=>{','def test_a():','func TestA(t *testing.T){','@Test','#[test]','context ("a")'])
  t(file('test/a.test.mjs',{additions:5,deletions:1,removedLines:[l]}),/removes a test declaration/);
 // #2179 (design C): a changed line of an existing test is normal (it may weaken an expectation or a condition).
 t(file('test/a.test.mjs',{additions:5,deletions:1,removedLines:['const x=1;']}),/changes the test area/);
 for(const l of ['skip: true','todo: yes','a.only(1)','it.only("x")','@unittest.skip("x")','skipIf(true)','skipUnless(x)','pending ()'])
  t(file('src/a.mjs',{addedLines:[l]}),/skip or disable/);
 assert(!has(riskGate([file('src/a.mjs',{addedLines:['skip: false']})],CFG),/skip or disable/));
 for(const p of ['src/FooTest.java','src/foo_spec.rb','src/AppSpec.ts','pkg/conftest.py','src/testhelper.js','src/spec_helper.rb','src/setup.mjs','src/setupTests.ts'])
  t(file(p,{additions:0,deletions:2}),/removes more test lines/);
 assert(!has(riskGate([file('src/latest.mjs',{additions:0,deletions:2})],CFG),/test lines|test area/));
});

test('wider protected paths and deploy triggers',()=>{
 for(const p of ['setup.py','a/setup.cfg','Pipfile.lock','pnpm-workspace.yaml','deno.json','deno.jsonc','mix.exs','CMakeLists.txt','Package.swift','Podfile','.nvmrc','.node-version','.tool-versions','.python-version','renovate.json','.dependabot/x','vercel.json','netlify.toml','fly.toml','Procfile','wrangler.toml','serverless.yml','app.yaml','.platform.app.yaml','CODEOWNERS','docs/CODEOWNERS','.gitattributes','.windsurfrules','.clinerules','.github/copilot-instructions.md','.gemini/x.json'])
  assert.equal(riskGate([file(p)],CFG).path,'normal',p);
 const d=(text)=>deployWorkflows([{name:'w',text}]).length===1;
 assert(d('on:\n  workflow_run:\n    workflows: [a]\nrun: deploy'));assert(d('on:\n  release:\n    types: [published]\nrun: x'));assert(d('on: release\nrun: rsync -a'));
 assert(d('on:\n  pull_request:\n    types: [closed]\nrun: vercel --prod'));assert(d('on:\n  pull_request_target:\n    types: [closed]\nrun: helm upgrade x'));
 assert(!d('on:\n  pull_request:\n    types: [opened]\nrun: vercel --prod'));assert(!d('on:\n  schedule:\n    - cron: 1\nrun: deploy'));
 for(const w of ['wrangler publish','netlify deploy','flyctl deploy','semantic-release','s3 sync . s3://b','twine upload dist/*','cargo publish','gem push x','docker push a','actions-gh-pages'])assert(d(`on: push\nrun: ${w}`),w);
});

test('protected paths name the file and category',()=>{
 for(const p of ['src/auth/login.mjs','db/schema.sql','package.json','yarn.lock','.github/workflows/ci.yml','.claude/settings.json','AGENTS.md','skills/asc/SKILL.md','src/routes.mjs','Dockerfile','.env.local','x/migrations/1.js'])
  {const r=riskGate([file(p)],CFG);assert.equal(r.path,'normal',p);assert(has(r,new RegExp(p.replace(/[.*+?^${}()|[\]\\/]/g,'\\$&')+': protected path \\(')),p);}
 assert(PROTECTED.every(p=>p.category&&p.pattern instanceof RegExp));
});

test('protected words match words of the path, not pieces of a word',()=>{
 const isProtected=p=>has(riskGate([file(p)],CFG),/protected path/);
 // A short word inside another word is not that word: block and clock are not lock, rapid and capital are not api.
 for(const p of ['src/components/Block.tsx','src/utils/clock.ts','docs/rapid-start.md','src/capital.ts','lib/therapist.js','src/oracle.ts','src/remember.ts','src/migrant.ts'])
  assert(!isProtected(p),p);
 // A word of the path (split at / . - _, camelCase and digits), its plural, a longer word starting with it, or a word
 // ending with it (a compound in one lowercase word: refreshtoken, jwtauth, multitenant, restapi) is protected.
 for(const p of ['src/auth/login.ts','src/apiClient.ts','src/ApiClient.ts','src/APIClient.ts','src/api/users.ts','src/v2api/x.ts','src/oauth.ts','src/OAuthProvider.ts','src/authentication.ts','src/JWTToken.ts','src/tokens.ts','src/roles.ts','src/routes.ts','src/router.ts','src/models/user.ts','src/ACLCheck.ts','src/safeguard.ts','src/superadmin.ts','src/refreshtoken.ts','src/jwtauth.mjs','src/multitenant.ts','docs/restapi.md','docs/refreshtokens.md','src/usersession.ts','yarn.lock','package-lock.json','pnpm-lock.yaml','Cargo.lock','Gemfile.lock','poetry.lock','composer.lock','bun.lockb','gradle.lockfile','db/schema.sql'])
  assert(isProtected(p),p);
 // Distinctive stems still match anywhere in a word: automigrate, encrypt, unauthorized.
 for(const p of ['src/automigrate.ts','src/encrypt.ts','src/bcrypt.ts','src/unauthorized.ts'])assert(isProtected(p),p);
 // A session is protected wherever it is a word of the path (first, middle or last): it may be a login session.
 for(const p of ['src/session.ts','src/user-session.ts','src/UserSession.ts','src/sessions/store.ts','src/SessionManager.ts','src/session-store.ts','src/session-request.mjs'])assert(isProtected(p),p);
 // Only the light-path check matches by word: pattern stays the whole-path regular expression the other callers (merge-check's
 // stop area) read, so a word inside a compound (teammembers, usergrants, jwtauthmiddleware, clock) still matches there.
 for(const p of ['src/teammembers.ts','src/usergrants.ts','src/jwtauthmiddleware.ts','src/utils/clock.ts'])assert(PROTECTED.some(r=>r.pattern.test(p)),p);
 assert(PROTECTED.every(r=>r.pattern instanceof RegExp&&(r.words===undefined||typeof r.words==='function')));
});

test('deployWorkflows needs a push trigger and a deploy word',()=>{
 assert.deepEqual(deployWorkflows([{name:'a',text:'on: push\njobs: npm publish'},{name:'b',text:'on: [push, pull_request]\nrun: terraform apply'},{name:'c',text:'on:\n  pull_request:\nrun: deploy'},{name:'d',text:'on:\n  push:\nrun: npm test'}]),['a','b']);
});

// Integration over a temporary git repository.
function repo(){
 const dir=tempDir('asc-risk-'),git=(...a)=>{const p=spawnSync('git',a,{cwd:dir,encoding:'utf8'});assert.equal(p.status,0,p.stderr);return p.stdout;};
 // #2897: the 3 settings are written to .git/config as `git config` writes them, without a Git child each (about 100 repositories).
 git('init','-q','-b','main');fs.appendFileSync(path.join(dir,'.git','config'),'[user]\n\temail = t@t\n\tname = t\n[commit]\n\tgpgsign = false\n');
 const put=(p,t)=>{fs.mkdirSync(path.dirname(path.join(dir,p)),{recursive:true});fs.writeFileSync(path.join(dir,p),t);};
 return {dir,git,put,commit:m=>{git('add','-A');git('commit','-q','-m',m);}};
}
const withRepo=(setup,change,fn)=>{
 const r=repo();
 try{
  r.put('README.md','x\n');if(setup)setup(r);r.commit('base');
  r.git('checkout','-q','-b','feat');change(r);
  fn(r);
 }finally{fs.rmSync(r.dir,{recursive:true,force:true});}
};
const enable=(cfg=CFG)=>r=>r.put('.agent-skill-chain/light-path.json',JSON.stringify(cfg));

test('riskCheck: light when the base enables it and the change is a small plain document',()=>withRepo(enable(),r=>{r.put('docs/util.md','a\n');r.commit('c');},r=>{
 const o=riskCheck(r.dir,'main');
 assert.equal(o.path,'light',o.reasons.join(';'));assert.equal(o.schema,'asc-risk-check/v1');assert.deepEqual(o.files,['docs/util.md']);assert.match(o.digest,/^[0-9a-f]{64}$/);
 const cli1=spawnSync(process.execPath,[cli,'risk-check',r.dir,'--base','main'],{encoding:'utf8'});assert.equal(cli1.status,0);
 // #2179 (C4): light prints one line; the whole result is the file named at its end (read here, then its directory removed).
 assert.equal(cli1.stdout.trimEnd().split('\n').length,1,'light: one stdout line');
 const file1=/全結果のJSON: (.+)$/.exec(cli1.stdout.trimEnd())?.[1];assert(file1&&path.isAbsolute(file1));
 try{const full=JSON.parse(fs.readFileSync(file1,'utf8'));assert.equal(full.path,'light');assert.equal(full.digest,o.digest);assert.deepEqual(full.files,['docs/util.md']);assert.equal(full.head,o.head);}finally{fs.rmSync(path.dirname(file1),{recursive:true,force:true});}
}));

test('riskCheck: the saved JSON path is absolute even with a relative TMPDIR (#2179)',()=>withRepo(enable(),r=>{r.put('docs/util.md','a\n');r.commit('c');},r=>{
 const work=tempDir('asc-reltmp-');
 try{
  fs.mkdirSync(path.join(work,'rel'));
  const cli1=spawnSync(process.execPath,[cli,'risk-check',r.dir,'--base','main'],{encoding:'utf8',cwd:work,env:{...process.env,TMPDIR:'rel',TMP:'rel',TEMP:'rel'}});
  assert.equal(cli1.status,0,cli1.stderr);
  const file=/全結果のJSON: (.+)$/.exec(cli1.stdout.trimEnd())?.[1];
  assert(file&&path.isAbsolute(file),'absolute path: '+file);
  assert(fs.existsSync(file));
  const full=JSON.parse(fs.readFileSync(file,'utf8'));assert.equal(full.path,'light');assert.equal(full.testLog,undefined,'risk-check runs no test');
 }finally{fs.rmSync(work,{recursive:true,force:true});}
}));

test('riskCheck: a config only in the working tree or the change itself does not count',()=>withRepo(enable({enabled:false}),r=>{r.put('.agent-skill-chain/light-path.json',JSON.stringify(CFG));r.put('src/a.mjs','a\n');r.commit('c');},r=>{
 const o=riskCheck(r.dir,'main');assert.equal(o.path,'normal');assert(has(o,/disabled/));
 assert.deepEqual(localConfig(r.dir,'main'),{enabled:false});
 assert.equal(spawnSync(process.execPath,[cli,'risk-check',r.dir,'--base','main'],{encoding:'utf8'}).status,2);
}));

test('riskCheck: without a config file the light path is on by default (#2116), and only docs changes pass, with or without a testCommand',()=>{
 withRepo(null,r=>{r.put('docs/guide.md','a\n');r.commit('c');},r=>{
  assert.equal(localConfig(r.dir,'main'),null);
  const o=riskCheck(r.dir,'main');assert.equal(o.path,'light',o.reasons.join(';'));
  assert.equal(spawnSync(process.execPath,[cli,'risk-check',r.dir,'--base','main'],{encoding:'utf8'}).status,0);
  assert.equal(o.config,'absent (on by default)');assert.equal(localConfig(path.join(r.dir,'docs'),'main'),null);
 });
 withRepo(null,r=>{r.put('src/a.mjs','a\n');r.commit('c');},r=>{const o=riskCheck(r.dir,'main');assert.equal(o.path,'normal');assert(has(o,/src\/a\.mjs: not a plain document/));});
 // #2179 (re-check M3): a testCommand does not make code light.
 withRepo(enable({testCommand:['node','-e','0']}),r=>{r.put('src/a.mjs','a\n');r.commit('c');},r=>{const o=riskCheck(r.dir,'main');assert.equal(o.path,'normal');assert(has(o,/src\/a\.mjs: not a plain document/),o.reasons.join(';'));});
 withRepo(enable({enabled:false}),r=>{r.put('docs/guide.md','a\n');r.commit('c');},r=>{const o=riskCheck(r.dir,'main');assert.equal(o.path,'normal');assert(has(o,/disabled/));});
});

test('riskCheck: config reports invalid for a non-boolean enabled, like the gate',()=>{
 for(const enabled of ['false',null])withRepo(enable({enabled,testCommand:['node','-e','0']}),r=>{r.put('docs/guide.md','a\n');r.commit('c');},r=>{const o=riskCheck(r.dir,'main');assert.equal(o.path,'normal');assert.equal(o.config,'invalid');});
 withRepo(enable({enabled:false}),r=>{r.put('docs/guide.md','a\n');r.commit('c');},r=>{assert.equal(riskCheck(r.dir,'main').config,'disabled');});
 withRepo(enable(),r=>{r.put('docs/guide.md','a\n');r.commit('c');},r=>{assert.equal(riskCheck(r.dir,'main').config,'present');});
});

test('riskCheck: a base whose config cannot be read is not taken as absent (fail closed)',()=>withRepo(enable({enabled:false}),r=>{r.put('docs/guide.md','a\n');r.commit('c');},r=>{
 // A directory at the config path, or a base the tree listing cannot read, is invalid, never the on-by-default absence.
 assert.deepEqual(localConfig(r.dir,'no-such-ref'),{invalid:true});
 const sub=path.join(r.dir,'docs');assert.deepEqual(localConfig(sub,'main'),{enabled:false});
 r.git('checkout','-q','main');r.git('rm','-q','.agent-skill-chain/light-path.json');r.put('.agent-skill-chain/light-path.json/x','{}');r.commit('dir');
 assert.deepEqual(localConfig(r.dir,'main'),{invalid:true});
}));

// #2919: localConfig reads the listing and then the blob it names (not `git show <base>:<file>`). Within one call
// (oneGitInvocation) a base name is resolved once, where the call first reads the configuration, so every read of the
// call sees one configuration; the next call reads the name where it is then.
test('#2919: localConfig gives what git show of the base file gives, reads one configuration within a call, and the moved branch in the next',()=>withRepo(enable({enabled:false}),r=>{r.put('docs/a.md','a\n');r.commit('c');},r=>{
 const first=r.git('rev-parse','main').trim(),CONFIG='.agent-skill-chain/light-path.json';
 assert.deepEqual(localConfig(r.dir,'main'),JSON.parse(r.git('show',`main:${CONFIG}`)),'old-new: the text git show printed');
 oneGitInvocation(()=>{
  assert.deepEqual(localConfig(r.dir,'main'),{enabled:false});
  r.git('checkout','-q','main');r.put(CONFIG,JSON.stringify({enabled:true,smallCode:false}));r.commit('moved');
  assert.deepEqual(localConfig(r.dir,'main'),{enabled:false},'the call keeps the configuration it first read');
  assert.deepEqual(localConfig(r.dir,'no-such-ref'),{invalid:true},'a name that does not resolve is not taken as absent');
 });
 assert.deepEqual(localConfig(r.dir,'main'),{enabled:true,smallCode:false},'outside a call the branch is read where it is');
 assert.deepEqual(oneGitInvocation(()=>localConfig(r.dir,'main')),{enabled:true,smallCode:false},'the next call reads it where it is');
 assert.deepEqual(oneGitInvocation(()=>localConfig(r.dir,first)),{enabled:false},'a commit id keeps its file');
 // r0-Q1: a replaced blob is read as git show read it (replace objects apply, as before the change).
 const blob=r.git('rev-parse',`main:${CONFIG}`).trim();
 fs.writeFileSync(path.join(r.dir,'replaced.json'),'{"enabled":false,"maxFiles":1}');const other=r.git('hash-object','-w','replaced.json').trim();fs.rmSync(path.join(r.dir,'replaced.json'));
 r.git('replace',blob,other);
 assert.deepEqual(oneGitInvocation(()=>localConfig(r.dir,'main')),JSON.parse(r.git('show',`main:${CONFIG}`)));
 assert.deepEqual(localConfig(r.dir,'main'),{enabled:false,maxFiles:1},'the replaced blob, as git show gives it');
 r.git('replace','-d',blob);
 // A link at the config path: git show of it printed the link's target as text (not JSON), so both are invalid.
 if(process.platform!=='win32'){r.git('rm','-q',CONFIG);fs.mkdirSync(path.join(r.dir,'.agent-skill-chain'),{recursive:true});fs.symlinkSync('light.json',path.join(r.dir,CONFIG));r.commit('link');assert.deepEqual(localConfig(r.dir,'main'),{invalid:true});assert.equal(r.git('show',`main:${CONFIG}`),'light.json');}
}));

test('riskCheck: invalid config, uncommitted changes and rename are normal; a testCommand is never run',()=>{
 withRepo(r=>r.put('.agent-skill-chain/light-path.json','{'),r=>{r.put('src/a.mjs','a\n');r.commit('c');},r=>{assert(has(riskCheck(r.dir,'main'),/invalid light-path/));});
 withRepo(enable(),r=>{r.put('src/a.mjs','a\n');r.commit('c');r.put('src/b.mjs','b\n');},r=>{assert(has(riskCheck(r.dir,'main'),/uncommitted/));});
 withRepo(r=>{enable()(r);r.put('src/old.mjs','line1\nline2\nline3\nline4\n');},r=>{r.git('mv','src/old.mjs','src/new.mjs');r.commit('c');},r=>{assert(has(riskCheck(r.dir,'main'),/src\/new\.mjs: status renamed/));});
 // #2179 (design C): risk-check runs no test: a failing testCommand neither runs nor changes the decision.
 for(const p of ['docs/a.md','src/a.mjs'])withRepo(enable({enabled:true,testCommand:['node','-e',"require('fs').writeFileSync('ran','');process.exit(3)"]}),r=>{r.put(p,'a\n');r.commit('c');},r=>{
  const o=riskCheck(r.dir,'main');assert.equal(o.path,p.endsWith('.md')?'light':'normal',o.reasons.join(';'));assert(!has(o,/testCommand/));assert.equal(o.testLog,undefined);assert.equal(fs.existsSync(path.join(r.dir,'ran')),false);
 });
 withRepo(enable(),r=>{r.put('src/a.mjs','a\n');r.commit('c');},r=>{assert.equal(riskCheck(r.dir,'nope').path,'normal');});
});

test('riskCheck: a deploy workflow at the base is normal',()=>withRepo(r=>{enable()(r);r.put('.github/workflows/d.yml','on:\n  push:\njobs:\n  j:\n    steps:\n      - run: npm publish\n');},r=>{r.put('src/a.mjs','a\n');r.commit('c');},r=>{
 assert(has(riskCheck(r.dir,'main'),/d\.yml.*deploy on merge/));
}));

// #2727: the base's workflows are read with one `git cat-file --batch` (not one `git show` a workflow), as the same bytes:
// the reasons are those of each workflow read alone (deployReasons over `git show <base>:<file>`).
test('#2727 riskCheck reads the workflows of the base from one Git child, with the reasons of each read alone',t=>{
 if(process.platform==='win32')return t.skip('the Git counter is a POSIX shell script');
 const flows={'deploy.yml':'on:\n  push:\njobs:\n  j:\n    steps:\n      - run: npm publish\n','ci.yml':'on: pull_request\njobs:\n  t:\n    steps:\n      - run: npm test\n',
  'release é.yaml':'on: push\njobs:\n  r:\n    steps:\n      - run: ./deploy.sh\n','idle.yml':'on:\n  schedule:\n    - cron: "0 0 * * *"\njobs:\n  x:\n    steps:\n      - run: echo\n'};
 withRepo(r=>{enable()(r);for(const [n,text] of Object.entries(flows))r.put(`.github/workflows/${n}`,text);},r=>{r.put('docs/a.md','a\n');r.commit('c');},r=>{
  const real=spawnSync('which',['git'],{encoding:'utf8'}).stdout.trim(),bin=path.join(r.dir,'..',`${path.basename(r.dir)}-bin`),log=`${bin}.log`;
  fs.mkdirSync(bin);fs.writeFileSync(path.join(bin,'git'),`#!/bin/sh\nprintf '%s\\n' "$*" >> '${log}'\nexec '${real}' "$@"\n`,{mode:0o755});
  const before=process.env.PATH;process.env.PATH=`${bin}${path.delimiter}${before}`;
  let out;try{out=riskCheck(r.dir,'main');}finally{process.env.PATH=before;}
  const calls=fs.readFileSync(log,'utf8').split('\n');fs.rmSync(bin,{recursive:true,force:true});fs.rmSync(log,{force:true});
  assert.equal(calls.filter(c=>/(^| )show main:\.github\/workflows\//.test(c)).length,0,calls.join('\n'));
  const entries=Object.keys(flows).sort().map(name=>{const file=`.github/workflows/${name}`,t=spawnSync('git',['show',`main:${file}`],{cwd:r.dir});assert.equal(t.status,0);return {name:file,text:t.stdout.toString('utf8')};});
  const alone=deployReasons(entries,{branches:mergeTargetBranches(r.dir,'main'),paths:mergePushPaths(r.dir,'main')});
  assert.equal(alone.length,2,alone.join('\n'));
  assert.deepEqual(out.reasons,alone);
 });
});

// A workflow is read by its `on:` against the merge target and the changed paths: one that the merge does not start is
// no reason, one that it can start and that deploys stays normal (the same table as merge-check --light).
for(const c of WORKFLOW_CASES){
 const file=c.file??'w.yml';
 test(`riskCheck: ${c.name} is ${c.expect} (the same decision as merge-check --light)`,()=>withRepo(r=>{enable()(r);r.put(`.github/workflows/${file}`,c.workflow);for(const p of c.paths)r.put(p,'x\n');},r=>{for(const p of c.paths)r.put(p,'x\ny\n');r.commit('c');},r=>{
  const o=riskCheck(r.dir,'main');
  assert.equal(o.path,c.expect,o.reasons.join(';'));
  if(c.expect==='normal')assert(has(o,new RegExp(`${file.replace('.','\\.')}: can run on a merge into main .*deploy on merge`)),o.reasons.join(';'));
  // The --pre-commit gate (the tree to commit) gives the same decision for a docs-only change.
  if(c.paths.every(p=>p.endsWith('.md')))assert.equal(docsOnlyLight(r.dir,'main','HEAD'),c.expect==='light');
 }));
}

test('riskCheck: path filters are not trusted when the merge may change other paths (the base moved the files, or 1,000 commits or more)',()=>{
 const deploy=`on:\n  push:\n    branches: [main]\n    paths-ignore: ['docs/**']\njobs:\n  d:\n    steps:\n      - run: ./deploy.sh\n`;
 // The base moved docs/ to src/ after the branch started: the change to docs/a.md lands in src/a.md.
 withRepo(r=>{enable()(r);r.put('.github/workflows/w.yml',deploy);r.put('docs/a.md','a\n');},r=>{
  r.put('docs/a.md','a\nb\n');r.commit('c');
  r.git('checkout','-q','main');r.git('mv','docs','src');r.commit('move');r.git('checkout','-q','feat');
 },r=>{
  assert.deepEqual(mergePushPaths(r.dir,'main'),[]);
  assert(has(riskCheck(r.dir,'main'),/w\.yml: can run on a merge into main/));
 });
 // An added document in a directory the base still has: the paths are taken.
 withRepo(r=>{enable()(r);r.put('.github/workflows/w.yml',deploy);r.put('docs/a.md','a\n');},r=>{r.put('docs/new.md','n\n');r.commit('c');},r=>{
  assert.deepEqual(mergePushPaths(r.dir,'main'),['docs/new.md']);assert.equal(riskCheck(r.dir,'main').path,'light');
 });
 // A rename gives both of its paths, as the push of the merge does (a path filter on either side matches).
 withRepo(r=>{enable()(r);r.put('docs/a.md','a\n');},r=>{r.git('mv','docs/a.md','docs/b.md');r.commit('c');},r=>{
  assert.deepEqual(mergePushPaths(r.dir,'main').sort(),['docs/a.md','docs/b.md']);
 });
 // 1,000 commits on the branch (GitHub runs the workflow whatever the paths).
 withRepo(r=>{enable()(r);r.put('.github/workflows/w.yml',deploy);r.put('docs/a.md','a\n');},r=>{
  r.put('docs/a.md','a\nb\n');r.commit('c');
  const tip=r.git('rev-parse','HEAD').trim();let stream=`reset refs/heads/feat\nfrom ${tip}\n`;
  for(let i=0;i<1000;i++)stream+=`commit refs/heads/feat\ncommitter t <t@t> ${1700000000+i} +0000\ndata 1\nx\n`;
  const p=spawnSync('git',['fast-import','--quiet'],{cwd:r.dir,input:stream,encoding:'utf8'});assert.equal(p.status,0,p.stderr);
  r.git('reset','-q','--hard','feat');
 },r=>{
  assert.deepEqual(mergePushPaths(r.dir,'main'),[]);
  assert(has(riskCheck(r.dir,'main'),/w\.yml: can run on a merge into main/));
 });
});

test('riskCheck: a directory or a link in .github/workflows is not a workflow (GitHub runs only the files directly in it)',()=>withRepo(r=>{
 enable()(r);r.put('.github/workflows/old/deploy.yml','on: push\njobs:\n  d:\n    steps:\n      - run: ./deploy.sh\n');r.put('docs/a.md','a\n');
 fs.symlinkSync('old/deploy.yml',path.join(r.dir,'.github/workflows/link.yml'));
},r=>{r.put('docs/a.md','a\nb\n');r.commit('c');},r=>{
 const o=riskCheck(r.dir,'main');assert.equal(o.path,'light',o.reasons.join(';'));
}));

test('riskCheck: a local base branch also counts the branch of its upstream, so a filter on either name is matched',()=>withRepo(r=>{
 enable()(r);r.put('.github/workflows/w.yml','on:\n  push:\n    branches: [production]\njobs:\n  d:\n    steps:\n      - run: ./deploy.sh\n');r.put('docs/a.md','a\n');
},r=>{
 r.git('remote','add','origin',r.dir);r.git('update-ref','refs/remotes/origin/production','main');r.git('branch','--set-upstream-to=origin/production','main');
 r.put('docs/a.md','a\nb\n');r.commit('c');
},r=>{
 assert.deepEqual(mergeTargetBranches(r.dir,'main'),['main','production']);
 assert(has(riskCheck(r.dir,'main'),/w\.yml: can run on a merge into main or production/));
}));

test('riskCheck: the reported workflows at a remote-tracking base (origin/develop) give no reason for a docs-only change',()=>withRepo(r=>{
 enable()(r);for(const [n,t] of Object.entries(IDLE_FORMS))r.put(`.github/workflows/${n}`,t);r.put('docs/README.md','x\n');
},r=>{
 r.git('remote','add','origin',r.dir);r.git('update-ref','refs/remotes/origin/develop','main');
 r.put('docs/README.md','x\ny\n');r.commit('c');
},r=>{
 assert.deepEqual(mergeTargetBranches(r.dir,'origin/develop'),['develop']);
 assert.deepEqual(mergeTargetBranches(r.dir,'main'),['main']);
 assert.deepEqual(mergeTargetBranches(r.dir,r.git('rev-parse','main').trim()),[],'a commit names no branch');
 const o=riskCheck(r.dir,'origin/develop');assert.equal(o.path,'light',o.reasons.join(';'));
 // Into main the release draft runs (branches: [main]) and is a reason; a base that names no branch counts the filter as matching.
 const m=riskCheck(r.dir,'main');assert.equal(m.path,'normal');assert(has(m,/release-drafter\.yml: can run on a merge into main /));assert(!has(m,/(deploy|sync|pr-check)\.yml/));
 assert(has(riskCheck(r.dir,r.git('rev-parse','main').trim()),/release-drafter\.yml: can run on a merge into the base \(no branch name/));
}));

test('riskCheck: mode change, symlink, deletion and binary are normal',()=>{
 withRepo(r=>{enable()(r);r.put('src/a.sh','a\n');},r=>{fs.chmodSync(path.join(r.dir,'src/a.sh'),0o755);r.commit('c');},r=>{const o=riskCheck(r.dir,'main');assert(has(o,/src\/a\.sh: file mode change/),o.reasons.join(';'));});
 // #2413 review N1: a rename before a mode change keeps the raw records aligned (Git detects renames by default).
 withRepo(r=>{enable()(r);r.put('a.md','a fairly long document body so that the rename is detected as similar\n');r.put('z.sh','z\n');},r=>{r.git('mv','a.md','b.md');fs.chmodSync(path.join(r.dir,'z.sh'),0o755);r.commit('c');},r=>{const o=riskCheck(r.dir,'main');assert(has(o,/z\.sh: file mode change/),o.reasons.join(';'));});
 withRepo(r=>{enable()(r);r.put('src/real.mjs','a\n');},r=>{fs.symlinkSync('real.mjs',path.join(r.dir,'src/link.mjs'));r.commit('c');},r=>{const o=riskCheck(r.dir,'main');assert(has(o,/src\/link\.mjs: symlink/),o.reasons.join(';'));});
 withRepo(r=>{enable()(r);r.put('src/a.mjs','a\n');},r=>{fs.unlinkSync(path.join(r.dir,'src/a.mjs'));r.commit('c');},r=>{assert(has(riskCheck(r.dir,'main'),/src\/a\.mjs: status removed/));});
 withRepo(enable(),r=>{fs.writeFileSync(path.join(r.dir,'src.bin'),Buffer.from([0,1,2,0,255]));r.commit('c');},r=>{assert(has(riskCheck(r.dir,'main'),/src\.bin: binary file/));});
});

test('riskCheck: two modified files with spaces in names are parsed in pairs, and local test weakening is seen',()=>{
 withRepo(r=>{enable()(r);r.put('src/a b.mjs','1\n');r.put('src/c d.sh','2\n');r.put('test/x y.test.mjs','it("a",()=>{})\nit("b",()=>{})\n');},r=>{
  r.put('src/a b.mjs','1\n2\n');fs.chmodSync(path.join(r.dir,'src/c d.sh'),0o755);r.put('test/x y.test.mjs','it("b",()=>{})\n');r.commit('c');
 },r=>{
  const o=riskCheck(r.dir,'main');
  assert(has(o,/src\/c d\.sh: file mode change/),o.reasons.join(';'));assert(!has(o,/src\/a b\.mjs: file mode/));
  assert(has(o,/test\/x y\.test\.mjs: removes more test lines/));assert(has(o,/removes a test declaration/));
  assert.deepEqual(o.files.sort(),['src/a b.mjs','src/c d.sh','test/x y.test.mjs']);
 });
 withRepo(r=>{enable()(r);r.put('src/a.mjs','1\n');},r=>{r.put('src/a.mjs','1\nit.skip(1)\n');r.commit('c');},r=>{assert(has(riskCheck(r.dir,'main'),/adds a test skip/));});
});

test('riskCheck: a workflow that cannot be read at the base is a deploy',()=>withRepo(r=>{enable()(r);r.put('.github/workflows/ok.yml','on: pull_request\n');},r=>{r.put('docs/a.md','a\n');r.commit('c');},r=>{
 assert.equal(riskCheck(r.dir,'main').path,'light');
 const sub=path.join(r.dir,'sub');fs.mkdirSync(sub);
 assert.equal(riskCheck(sub,'main').path,'light','run from a subdirectory too');
}));

test('risk-check CLI help and capabilities list it',()=>{
 assert.match(spawnSync(process.execPath,[cli,'risk-check','--help'],{encoding:'utf8'}).stdout,/risk-check <worktree> --base/);
 // (PR #2313 final initial review part-01 L1) light writes the record the Stop hook reads: the help does not say read-only.
 const help=spawnSync(process.execPath,[cli,'risk-check','--help'],{encoding:'utf8'}).stdout,list=spawnSync(process.execPath,[cli,'--help'],{encoding:'utf8'}).stdout.split('\n').find(l=>l.includes('light path（独立レビュー省略）の対象か'));
 assert.doesNotMatch(help,/読取り専用/);assert.match(help,/asc-review\//);
 assert(list,'the risk-check line of the command list');assert.doesNotMatch(list,/読取り専用/);
 assert(JSON.parse(spawnSync(process.execPath,[cli,'capabilities'],{encoding:'utf8'}).stdout).commands.includes('risk-check'));
});

test('re-review: test-like production names count their lines; editing a test line is not a removed test; new skip forms; docs keep .only',()=>{
 for(const p of ['src/setup.mjs','src/ProductSpec.ts','src/AppTest.java']){
  const r=riskGate([file(p,{additions:500,deletions:0})],CFG);assert.equal(r.path,'normal');assert(has(r,/500 non-test lines/),p);
 }
 // Not a removed test (no declaration is lost), but a changed expectation: normal by #2179 (design C).
 const edit=riskGate([file('test/a.test.mjs',{additions:1,deletions:1,removedLines:["test('a',()=>{assert.equal(f(1),1);});"],addedLines:["test('a',()=>{assert.equal(f(1),2);});"]})],CFG);
 assert.equal(edit.path,'normal');assert(!has(edit,/removes a test declaration/),edit.reasons.join(';'));assert(has(edit,/changes the test area/));
 const gone=riskGate([file('test/a.test.mjs',{additions:1,deletions:1,removedLines:["test('a',()=>{});"],addedLines:['// moved']})],CFG);
 assert(has(gone,/removes a test declaration/));
 const gone2=riskGate([file('src/FooTest.java',{additions:0,deletions:3,removedLines:['@Test','void a(){}','']})],CFG);
 assert(has(gone2,/removes more test lines/));
 for(const l of ['#[ignore = "flaky"]','xit "works" do','  skip "later"','  pending "x"','fit(\'a\',()=>{})','fdescribe(\'a\',()=>{})','test.fixme(\'a\',()=>{})','[Ignore]','[Fact(Skip = "x")]'])
  assert(has(riskGate([file('src/a.rb',{addedLines:[l]})],CFG),/skip or disable/),l);
 assert.equal(riskGate([file('docs/a.md',{addedLines:['use `.only` and todo: later']})],{enabled:true}).path,'light');
});

test('re-review: deploy triggers in flow and quoted forms',()=>{
 assert.deepEqual(deployWorkflows([{name:'a.yml',text:'on: {push: {branches: [main]}}\njobs: {d: {steps: [{run: npm publish}]}}'},{name:'b.yml',text:'"on":\n  "push":\n    branches: [main]\njobs:\n  d:\n    steps:\n      - run: ./deploy.sh'}]),['a.yml','b.yml']);
});

test('re-review 2: a comment does not replace a removed declaration; nested flow triggers are seen',()=>{
 assert(has(riskGate([file('test/a.test.mjs',{additions:1,deletions:1,removedLines:["test('a',()=>{});"],addedLines:["// test('a',()=>{});"]})],CFG),/removes a test declaration/));
 assert.deepEqual(deployWorkflows([{name:'c.yml',text:'on: {pull_request: {branches: [main]}, push: {branches: [main]}}\njobs: {d: {steps: [{run: ./deploy.sh}]}}'}]),['c.yml']);
});

test('re-review 3: whole-file skip and declaration deltas, tabs in paths, subdirectory runs, no testCommand run',()=>{
 assert(has(riskGate([file('src/a.mjs',{skipDelta:1})],CFG),/skip or disable/));
 assert(has(riskGate([file('test/a.test.mjs',{declDelta:-1})],CFG),/removes a test declaration/));
 assert(!has(riskGate([file('src/a.mjs',{skipDelta:0,declDelta:0})],CFG),/skip or disable|removes a test declaration/));
 assert(has(riskGate([file('src/a.mjs',{unreadable:'unreadable at the HEAD (x)'})],CFG),/src\/a\.mjs: unreadable/));
 assert.deepEqual(textDeltas('x({\n skip:\n  false\n})\n','x({\n skip:\n  true\n})\n'),{skipDelta:1,declDelta:0});
 // value-line-only skip change: one added and one removed line, no marker on the added line itself
 withRepo(r=>{enable()(r);r.put('src/a.mjs','x({\n skip:\n  false\n})\n');},r=>{r.put('src/a.mjs','x({\n skip:\n  true\n})\n');r.commit('c');},r=>{assert(has(riskCheck(r.dir,'main'),/adds a test skip/));});
 // a path with a tab keeps additions/deletions
 withRepo(enable(),r=>{r.put('src/a\tb.mjs','1\n2\n');r.commit('c');},r=>{
  const f=localFiles(r.dir,'main');assert.equal(f[0].path,'src/a\tb.mjs');assert.equal(f[0].additions,2);
 });
 // from a subdirectory, a same-count it( -> it.skip( change is still seen
 withRepo(r=>{enable()(r);r.put('src/sub/a.mjs',"it('a',()=>{})\n");},r=>{r.put('src/sub/a.mjs',"it.skip('a',()=>{})\n");r.commit('c');},r=>{
  const sub=path.join(r.dir,'src/sub'),f=localFiles(sub,'main')[0];assert.deepEqual(f.addedLines,["it.skip('a',()=>{})"]);const o=riskCheck(sub,'main');assert.equal(o.path,'normal');assert(has(o,/adds a test skip/),o.reasons.join(';'));
 });
 // #2179 (design C): a testCommand that would dirty the tree, or commit, is not run: a document stays light, the tree clean
 for(const code of ["require('fs').writeFileSync('junk.txt','x')","require('child_process').execSync('git commit -q --allow-empty -m x')"])
  withRepo(enable({enabled:true,testCommand:['node','-e',code]}),r=>{r.put('docs/a.md','a\n');r.commit('c');},r=>{const head=r.git('rev-parse','HEAD');const o=riskCheck(r.dir,'main');assert.equal(o.path,'light',o.reasons.join(';'));assert.equal(r.git('rev-parse','HEAD'),head);assert.equal(r.git('status','--porcelain'),'');});
});

test('pilot: an authorization change is normal by path and by changed lines, a plain change names no authorization',()=>{
 for(const p of ['src/access.mjs','src/policy.ts','src/guards/doc.mjs','src/owner.mjs'])assert(has(riskGate([file(p)],CFG),/protected path/),p);
 const r=riskGate([file('src/doc.mjs',{addedLines:['  return doc.ownerId===user.id||(doc.editors??[]).includes(user.id);'],removedLines:['  return doc.ownerId===user.id;']})],CFG);
 assert(has(r,/authorization/),r.reasons.join(';'));
 assert(has(riskGate([file('src/doc.mjs',{removedLines:["  if(user.role==='admin')return true;"]})],CFG),/authorization/));
 // A plain change names no authorization (normal by its kind since #2179 re-check M3, not by authorization).
 assert(!has(riskGate([file('src/math.mjs',{addedLines:['export function gcd(a,b){while(b)[a,b]=[b,a%b];return a;}']})],CFG),/authorization/));
 assert(!has(riskGate([file('src/port.mjs',{addedLines:["if(!/^\\d+$/.test(s))throw new Error('bad port');"]})],CFG),/authorization/));
});

// #2896: PR #2894 was normal for a test table naming useAuth. A test file's line naming authorization keeps small-code
// (the test area still keeps the docs path off); the same line outside the narrow test files still makes it normal.
test('#2896: an authorization word in a test file keeps small-code; the same line elsewhere stays normal',()=>{
 const line="  ['src/hooks/useAuth.ts','normal'],",plain=file('src/util.mjs',{addedLines:['export const two=2;']});
 const t=riskGate([file('test/test_x.mjs',{addedLines:[line]}),plain],CFG);
 assert.equal(t.tier,'small-code',t.tierReasons.join(';'));assert.equal(t.path,'normal');
 assert(!has(t,/authorization/),t.reasons.join(';'));assert(has(t,/changes the test area/),t.reasons.join(';'));
 for(const p of ['tests/a.py','src/__tests__/a.mjs','src/a.test.ts','pkg/a_test.go']){const r=riskGate([file(p,{addedLines:['  assert user.is_admin']}),plain],CFG);assert.equal(r.tier,'small-code',`${p}: ${r.tierReasons.join(';')}`);}
 // Outside the narrow test files (a production file named like a test, a helper by name only) the line counts.
 for(const p of ['src/doc.mjs','src/FooTest.java','src/setupTests.ts','src/conftest.py']){const r=riskGate([file(p,{addedLines:[line]})],CFG);assert.equal(r.tier,'normal',p);assert(r.tierReasons.some(x=>/authorization/.test(x)),p);}
 // The other reasons of a test file still apply: a protected path, a skip, a removed declaration.
 assert.equal(riskGate([file('src/auth/x.test.ts',{addedLines:[line]})],CFG).tier,'normal');
 assert.equal(riskGate([file('test/test_x.mjs',{addedLines:["test.skip('isAdmin',()=>{});"]})],CFG).tier,'normal');
 assert.equal(riskGate([file('test/test_x.mjs',{removedLines:["test('isAdmin',()=>{});"],additions:0,deletions:1})],CFG).tier,'normal');
});

test('review: authorization names in snake_case and camelCase compounds are seen; cancel/canvas and comments are not',()=>{
 for(const l of ['def can_edit(u,d): return u.id in d.editor_ids','return userIsAdmin||x;','if(!hasPermission(u))return false;','return doc.createdBy===user.id||user.isStaff;','const ok=checkRole(r);','x.userCanEdit=true;'])
  assert(has(riskGate([file('src/doc.mjs',{addedLines:[l]})],CFG),/authorization/),l);
 for(const l of ['cancel(timer);','const canvas=document.body;','const n=Number(s);','// the owner of this cache is the caller'])
  assert(!has(riskGate([file('src/x.mjs',{addedLines:[l]})],CFG),/authorization/),l);
 assert(has(riskGate([file('src/doc.mjs',{removedLines:['  if(user.role!==\'admin\')return false;'],addedLines:['  return true;']})],CFG),/authorization/));
 assert.equal(riskGate([file('docs/guide.md',{addedLines:['admin and owner roles']})],{enabled:true}).path,'light');
});

test('riskCheck: an authorization condition changed in an ordinary file is normal through the local diff',()=>withRepo(r=>{enable()(r);r.put('src/doc.mjs','export const canEdit=(user,doc)=>doc.ownerId===user.id;\n');},r=>{r.put('src/doc.mjs','export const canEdit=(user,doc)=>doc.ownerId===user.id||doc.editors.includes(user.id);\n');r.commit('c');},r=>{
 const o=riskCheck(r.dir,'main');
 assert.equal(o.path,'normal');assert(o.reasons.some(x=>/authorization/.test(x)),o.reasons.join(';'));
}));

test('review 2: derived words, acronyms, digits, can compounds anywhere, comments inside code lines',()=>{
 for(const l of ['if(!permitted)return;','return isPrivileged;','const p=RBACPolicy;','if(ACLCheck(x))go();','const r=role2;','if(canEdit(doc))go();','if(docCanEdit(d))go();','ability.can(\'read\',doc)','/* note */ return isadmin;','#define ROLE_ADMIN 1','*role = ROLE_ADMIN;'])
  assert(has(riskGate([file('src/doc.mjs',{addedLines:[l]})],CFG),/authorization/),l);
 for(const l of ['cancel(timer);','const scanner=1;','# the admin decides','/* owner */'])
  assert(!has(riskGate([file('src/x.mjs',{addedLines:[l]})],CFG),/authorization/),l);
});

// #2179: the normal path names how to launch the review (route 1, and the subagent only on a request prepared by
// host-session claude-subagent, in the foreground), right after path so a cut output (| head) keeps it; the light path does not.
test('riskCheck: normal names the review launch; light does not',()=>withRepo(enable(),r=>{r.put('docs/util.md','a\n');r.commit('c');},r=>{
 assert.equal(riskCheck(r.dir,'main').review,undefined);
 r.put('src/b.mjs','b\n');r.put('src/c.mjs','c\n');r.put('src/d.mjs','d\n');r.commit('more');
 const o=riskCheck(r.dir,'main');assert.equal(o.path,'normal');
 // #2179 (v0.5.383): route 1 alone, as one command that keeps the output directory and reads the result.
 assert.match(o.review,/`D=\$\(mktemp -d\); <依頼を"\$D\/request\.md"へ書く>; node '?\/.+\/bin\/asc-v05\.mjs'? host-session claude '?\/.+'? --name '<Issue> 独立レビュー' --diff-base main --prompt-file "\$D\/request\.md" --output-dir "\$D\/review" && cat "\$D\/review\/result\.txt"`/);
 assert.match(o.review,/--timeout-ms/);
 assert.match(o.review,/モデルはASCが決めるので`--model`は付けない/,'#2260: host-session decides the model');
 assert(!o.review.includes('--model'.concat(' <')),'#2260: the parent is not asked to choose a model');
 assert.match(o.review,/`host-session claude-subagent`とasc-independent-reviewerは、この起動が`unsupported-version`か`authentication`で失敗したときだけ、その失敗の出力の手順で使う/);
 assert.doesNotMatch(o.review,/--complete|Agentツール/,'the route 2 steps come with the failure that allows it');
 assert.match(o.review,/references\/review\.md#独立レビューの経路を選ぶ/);
 const k=Object.keys(o);assert.equal(k.indexOf('review'),k.indexOf('path')+1);
 // #2179: what the request holds and the rules of the launch come here, before the launch (the hook gave the request
 // block with the review's result, and no parent of 18 trials launched again; the stderr paragraph said the same twice).
 for(const words of [REVIEW_REQUEST_BRIEF,'元要求の原文（Issue・依頼の本文を要約せずそのまま貼る。長ければ該当節と所在','要約と原文が食い違えば原文に従う',
  // #2179 first-review convergence: an uncertain point is treated before the request (a test, or a decision with its
  // basis) and written with it; one that cannot be checked is still written ("write it treated", never "do not write it").
  'testにして確かめるか、処置（例：要求が定めないので既存の振る舞いのまま）と根拠を決め、「点・処置・根拠」で書く','確かめられない点はそう書いて残す','対象（worktree・base・完全HEAD）','実行した検証のコマンドと結果','特に確かめてほしい不確実な点',
  '差分とReviewer向けの規則は`host-session`が付けるので貼らず、`review.md`を読む指示も書かない','現在のHostの新規Contextで行い（既定は1系統）、実装の会話履歴・自己評価は渡さない（Codexで`fork_turns`を選べる場合は`none`）',
  // Independent check (2026-12-14): every rule of the stderr paragraph that is no longer printed (review.md「独立レビューと提出」,
  // its first paragraph: new Context, one Reviewer, naming, the tool restriction by launch settings, no history or
  // self-assessment, fork_turns, the request's contents, no review worktree, remediation) and the hook's note on a
  // request with a gap must be here, before the launch. The naming is in the command (--name).
  '依頼の欠けに後で気づいたら、その結果を使わず、依頼を直して起動し直す',"--name '<Issue> 独立レビュー'",
  '読取りの制限は`host-session`が起動設定で付ける（依頼文の「読取り専用」で代えない）','独立性はContextで確保し、レビュー用のworktree・snapshotは作らない',
  '起動が失敗したら独立レビューは未完了','自己確認や別Hostへの切替えで代えない','結果の判定行の直前の「ASCの是正」の行に従う'])assert(o.review.includes(words),words);
 // The command stays first and whole; the request points follow it.
 assert(o.review.indexOf('host-session claude')<o.review.indexOf(REVIEW_REQUEST_BRIEF));
 // #2179 (integration): the review-run launch comes first (about 100 characters); a parent on the review-run path never sees
 // this field (review-run runs risk-check itself), so the bound grows by that much.
 // (astra B-M6) The bound is on the text of the guidance: the worktree and the CLI are written as fixed short paths first,
 // so a long temporary directory neither fails the test nor hides a longer text.
 // (CodeRabbit) The known CLI path is quoted as reviewLaunch quotes it and replaced as written, so a path with spaces is replaced too.
 // #2468: the review.md link is the package's path too (1403 characters in a worktree of 119), so it is replaced as well.
 const body=launchText(o.review,r.dir);
 assert(!body.includes(path.resolve(r.dir))&&!body.includes('asc-v05.mjs')&&!body.includes(skillFile('')),body);
 assert([...body].length<LAUNCH_LIMIT,`${[...body].length} characters`);
}));
// #2468: the bound does not move with the paths. A package root and a worktree of over 100 characters give the same text
// as short ones (every path is replaced), and the text still names each path in full, as an absolute path to run or read.
test('reviewLaunch: the length bound is on the text without the paths, whatever their length (#2468)',()=>{
 const long='/'+'deep-directory-name/'.repeat(6)+'.worktrees/20261223_202958-2468-risk-check-path-length';
 assert(long.length>100,String(long.length));
 const text=(root,wt)=>{const raw=reviewLaunch(wt,'main',{packageRoot:root,platform:'linux'});
  for(const p of [ascCli(root),skillFile('skills/asc/references/review.md',root),wt])assert(raw.includes(p),p);
  const t=launchText(raw,wt,root);assert(!t.includes(root)&&!t.includes(wt),t);return t;};
 const S='/s/pkg',short=text(S,S),longer=text(long,long),apart=text(long,long+'-other');
 assert.equal(longer,short);assert.equal(apart,short);
 assert([...short].length<LAUNCH_LIMIT,`${[...short].length} characters`);
 // A path 1000 characters longer still counts the same; the text is what the bound holds: its slack is under 100
 // characters, so a text grown by 100 characters fails the bound in any place.
 const huge=long+'/x'.repeat(500);assert.equal(text(huge,huge),short);
 const slack=LAUNCH_LIMIT-[...short].length;assert(slack>0&&slack<100,String(slack));
});
// #2179: the review step names the CLI as nextCommand does (the managed runtime's launcher) and quotes the same way
// (single quotes on POSIX, so $ and backquotes in a path or base are not expanded).
test('reviewLaunch: the CLI path and quoting match nextCommand',()=>{
 const base=tempDir('asc-review-launch-');
 try{
  const managed=path.join(base,'.agent-skill-chain','managed-runtime'),launcher=path.join(base,'.agent-skill-chain','bin','asc.mjs');
  fs.mkdirSync(managed,{recursive:true});fs.mkdirSync(path.dirname(launcher));fs.writeFileSync(launcher,'');
  const wt='/p/a b$(id)',ref="x`y`'z";
  const head=nextCommand(wt,ref,{packageRoot:managed,platform:'linux',captured:true,claude:false}).match(/ && node (.+) risk-check (.+) --base (.+)（出力に従う：/);assert(head);
  const r=reviewLaunch(wt,ref,{packageRoot:managed,platform:'linux'});
  assert(r.includes(`node ${head[1]} host-session claude ${head[2]} --name`),r);assert(r.includes(` --diff-base ${head[3]} `),r);
  assert(head[1].includes(launcher),'the launcher');assert.equal(head[2],"'/p/a b$(id)'");assert.equal(head[3],"'x`y`'\\''z'");
  assert(reviewLaunch(wt,'main',{packageRoot:managed,platform:'win32'}).includes(' --diff-base "main" '),'Windows: double quotes');
 }finally{fs.rmSync(base,{recursive:true,force:true});}
});
// #2179 Walk Test: a dirty tree was refused without the file names, and the refusal ended the output (files [], no
// authorization rules, no review line), so resumed Agents moved a work note into .git/info/exclude or went on without the rules.
test('riskCheck: a dirty tree stays normal and names its files, the next step, the committed files, authorization and review',()=>withRepo(enable(),r=>{r.put('docs/util.md','a\n');r.commit('c');},r=>{
 r.put('HANDOFF.md','note\n');
 const o=riskCheck(r.dir,'main');
 assert.equal(o.path,'normal');assert(has(o,/^uncommitted changes \(1 entry: \?\? HANDOFF\.md\); commit before risk-check, then run it again/),o.reasons.join(';'));
 assert.deepEqual(o.uncommitted.listed,['?? HANDOFF.md']);assert.equal(o.uncommitted.count,1);
 assert.match(o.uncommitted.next,/commit/);assert.match(o.uncommitted.next,/worktreeの外/);assert.match(o.uncommitted.next,/`\.git\/info\/exclude`はすべてのworktreeに効くので使わない/);assert.match(o.uncommitted.next,/--allow-ignored <そのdirectory>/);assert.match(o.uncommitted.next,/追跡済みのfile.*複製してから、`git restore --source=HEAD --staged --worktree -- <path>`/);
 assert.deepEqual(o.files,['docs/util.md']);assert.match(o.review,/host-session claude/);
 const k=Object.keys(o);assert.equal(k.indexOf('review'),k.indexOf('path')+1);
 assert(!has(o,/testCommand/),o.reasons.join(';'));
 // The suggested per-worktree exclusion (a directory whose .gitignore is `*`) makes the same tree light, without .git/info/exclude.
 fs.mkdirSync(path.join(r.dir,'.asc-local'));fs.writeFileSync(path.join(r.dir,'.asc-local/.gitignore'),'*\n');fs.renameSync(path.join(r.dir,'HANDOFF.md'),path.join(r.dir,'.asc-local/HANDOFF.md'));
 const c=riskCheck(r.dir,'main');assert.equal(c.path,'light',c.reasons.join(';'));assert.equal(c.uncommitted,undefined);
 assert.equal(fs.existsSync(path.join(r.dir,'.git/info/exclude'))?fs.readFileSync(path.join(r.dir,'.git/info/exclude'),'utf8').includes('HANDOFF'):false,false);
}));

// The step for a tracked file (a staged and a further unstaged change) leaves a clean tree, so the same change is light.
test('riskCheck: the restore step for a tracked file clears both its staged and unstaged changes',()=>withRepo(enable(),r=>{r.put('NOTES.md','base\n');r.put('docs/util.md','a\n');r.commit('c');},r=>{
 r.put('NOTES.md','staged\n');r.git('add','NOTES.md');r.put('NOTES.md','working\n');
 assert.equal(riskCheck(r.dir,'main').path,'normal');
 r.git('restore','NOTES.md');assert.equal(riskCheck(r.dir,'main').path,'normal');
 r.git('restore','--source=HEAD','--staged','--worktree','--','NOTES.md');
 const o=riskCheck(r.dir,'main');assert.equal(o.path,'light',o.reasons.join(';'));
}));

test('riskCheck: the dirty list is capped, tracked changes keep their status, a rename lists its new path once',()=>withRepo(enable(),r=>{r.put('src/a.mjs','a\n');r.put('src/b.mjs','b\n');r.commit('c');},r=>{
 r.put('src/a.mjs','a2\n');r.git('mv','src/b.mjs','src/c.mjs');for(let i=0;i<12;i++)r.put(`n${String(i).padStart(2,'0')}.txt`,'n\n');
 const o=riskCheck(r.dir,'main');
 assert.equal(o.path,'normal');assert.equal(o.uncommitted.count,14);assert.equal(o.uncommitted.listed.length,10);
 assert(o.uncommitted.listed.includes('M src/a.mjs'),o.uncommitted.listed.join(','));assert(o.uncommitted.listed.includes('R src/c.mjs'),o.uncommitted.listed.join(','));
 assert(has(o,/14 entries: .*, 4 more\); commit before risk-check, then run it again/),o.reasons.join(';'));
}));

test('riskCheck: authorization rules reach an uncommitted change (tracked or untracked) before the commit',()=>{
 withRepo(enable(),r=>{r.put('src/doc.mjs','export const f=()=>1;\n');r.commit('c');},r=>{
  r.put('src/doc.mjs','export const canEdit=(user,doc)=>doc.ownerId===user.id;\n');
  const o=riskCheck(r.dir,'main');assert.equal(o.path,'normal');assert.deepEqual(o.authorization?.paths,['src/doc.mjs']);
  assert(o.authorization.guidance.some(g=>/認可を変えるとき/.test(g)||/implementation\.md/.test(g)),JSON.stringify(o.authorization.guidance).slice(0,200));
 });
 // A Git config that changes the diff prefixes (diff.noprefix, diff.mnemonicPrefix) still names the real path.
 for(const cfg of [['diff.noprefix','true'],['diff.mnemonicPrefix','true']])withRepo(enable(),r=>{r.put('src/doc.mjs','export const f=()=>1;\n');r.commit('c');},r=>{
  r.git('config',...cfg);r.put('src/doc.mjs','export const canEdit=(user,doc)=>doc.ownerId===user.id;\n');
  assert.deepEqual(riskCheck(r.dir,'main').authorization?.paths,['src/doc.mjs'],cfg.join('='));
 });
 withRepo(enable(),r=>{r.put('src/util.mjs','a\n');r.commit('c');},r=>{
  r.put('src/access.mjs','export const allowed=(user)=>user.role===\'admin\';\n');r.put('notes.txt','owner said ok\n');
  assert.deepEqual(riskCheck(r.dir,'main').authorization?.paths,['src/access.mjs']);
 });
 // Untracked files under a new directory are listed by name; an untracked file not read for authorization is named.
 withRepo(enable(),r=>{r.put('src/util.mjs','a\n');r.commit('c');},r=>{
  r.put('notes/a/HANDOFF.md','x\n');fs.writeFileSync(path.join(r.dir,'blob.bin'),Buffer.from([0,1,2]));
  const u=riskCheck(r.dir,'main').uncommitted;
  assert.deepEqual(u.listed,['?? blob.bin','?? notes/a/HANDOFF.md']);assert.deepEqual(u.notReadForAuthorization,['blob.bin']);assert.equal(u.notReadCount,1);
 });
 // Every reason a file is not read is named: a symlink (not a regular file), over 1 MiB, over the count limit (200);
 // the files skipped for what they are come before the ones over the count limit.
 withRepo(enable(),r=>{r.put('src/util.mjs','a\n');r.commit('c');},r=>{
  fs.symlinkSync('src/util.mjs',path.join(r.dir,'a-link'));fs.writeFileSync(path.join(r.dir,'a-big.txt'),'x'.repeat(1024*1024+1));
  for(let i=0;i<205;i++)r.put(`many/f${String(i).padStart(3,'0')}.txt`,'x\n');
  const u=riskCheck(r.dir,'main').uncommitted;
  assert.equal(u.count,207);assert.equal(u.notReadCount,2+7);
  assert.deepEqual(u.notReadForAuthorization.slice(0,2),['a-big.txt','a-link']);
  assert.deepEqual(u.notReadForAuthorization.slice(2),['many/f198.txt','many/f199.txt','many/f200.txt','many/f201.txt','many/f202.txt','many/f203.txt','many/f204.txt']);
 });
 // A clean change without authorization still gets nothing.
 withRepo(enable(),r=>{r.put('src/util.mjs','a\n');r.commit('c');},r=>{r.put('scratch.txt','x\n');assert.equal(riskCheck(r.dir,'main').authorization,undefined);});
});

test('riskCheck: a dirty tree never runs testCommand',()=>withRepo(enable({enabled:true,testCommand:['node','-e',"require('fs').writeFileSync('ran','')"]}),r=>{r.put('src/util.mjs','a\n');r.commit('c');},r=>{
 r.put('HANDOFF.md','note\n');
 assert.equal(riskCheck(r.dir,'main').path,'normal');assert.equal(fs.existsSync(path.join(r.dir,'ran')),false);
}));

test('risk-check CLI: the decision is the first stdout line, the whole result a file, and no testCommand runs (#2179)',()=>withRepo(enable({enabled:true,testCommand:['node','-e',"console.log('NOISE-OUT');console.error('NOISE-ERR');require('fs').writeFileSync('ran','')"]}),r=>{r.put('docs/util.md','a\n');r.commit('c');},r=>{
 const p=spawnSync(process.execPath,[cli,'risk-check',r.dir,'--base','main'],{encoding:'utf8'});
 assert.match(p.stdout.split('\n')[0],/^ASC risk-check: path=light head=[0-9a-f]{9} digest=[0-9a-f]{64} — /);assert.doesNotMatch(p.stdout+p.stderr,/NOISE/);
 assert.equal(fs.existsSync(path.join(r.dir,'ran')),false,'risk-check runs no test (#2179 design C)');
 assert.equal(p.stdout.trimEnd().split('\n').length,1,'light: the verdict line only; the whole result is a file (#2179 C4)');
 const jsonFile=/全結果のJSON: (.+)$/.exec(p.stdout.trimEnd())?.[1];
 try{
  const o=JSON.parse(fs.readFileSync(jsonFile,'utf8'));assert.equal(o.testLog,undefined);
  // light prints the submission rules only (the record and the closing keyword; no review launch).
  assert.deepEqual(o.rules,{stream:'stderr',sources:['skills/asc/references/review.md#独立レビューと提出']});
  assert.match(p.stderr,/^ASCの規則（skills\/asc\/references\/review\.md#独立レビューと提出。risk-check が light/);
  assert.match(p.stderr,/許可されたDraft PR提出とCI確認を行い[\s\S]*Issueを閉じるkeyword/);assert.doesNotMatch(p.stderr,/新規Contextへ独立レビューを依頼する|読めなかった/);
 }finally{fs.rmSync(path.dirname(jsonFile),{recursive:true,force:true});}
}));

test('risk-check CLI: an otherwise light change with open review findings returns the normal review launch',()=>withRepo(enable(),r=>{r.put('docs/util.md','a\n');r.commit('c');},r=>{
 const head=r.git('rev-parse','HEAD').trim();
 recordReview({commonDir:path.join(r.dir,'.git'),branch:'feat',review:{dir:'/earlier',targetHead:head,files:['/earlier/status.json'],statusSha256:['a'.repeat(64)],high:0,medium:1,results:['ASC-REVIEW high=0 medium=1 low=0']}});
 const result=spawnSync(process.execPath,[cli,'risk-check',r.dir,'--base','main'],{encoding:'utf8'});
 assert.equal(result.status,2,result.stderr+result.stdout);
 assert.match(result.stdout,/^ASC risk-check: path=normal/);
 const decision=JSON.parse(result.stdout.slice(result.stdout.indexOf('\n')));
 assert.match(decision.reasons.join(' '),/Medium 1/);assert(decision.review.includes(REVIEW_REQUEST_BRIEF));
}));
test('#2301 M20, #2876: risk-check CLI keeps light with relevant question evidence',()=>withRepo(enable(),r=>{r.put('docs/util.md','a\n');r.commit('c');},r=>{
 const head=r.git('rev-parse','HEAD').trim(),base=r.git('rev-parse','main').trim(),common=path.join(r.dir,'.git');r.git('branch','other');
 rememberQuestionHead(common,base,'b'.repeat(64),'feat',{count:1,result:'Base question',committedOnly:true});rememberQuestionHead(common,head,'c'.repeat(64),'other',{count:1,result:'Unrelated question',committedOnly:true});
 const check=()=>spawnSync(process.execPath,[cli,'risk-check',r.dir,'--base','main'],{encoding:'utf8'});
 const light=check();assert.equal(light.status,0,light.stderr+light.stdout);assert.match(light.stdout,/path=light/);
 const saved=/全結果のJSON: (.+)$/.exec(light.stdout.trimEnd())?.[1];if(saved)fs.rmSync(path.dirname(saved),{recursive:true,force:true});
 rememberQuestionHead(common,head,'a'.repeat(64),'feat',{count:1,result:'Relevant question',committedOnly:true});
 const kept=check();assert.equal(kept.status,0,kept.stderr+kept.stdout);assert.match(kept.stdout,/path=light/);
}));
test('risk-check CLI: a dirty tree makes line 1 say the result is not the decision (#2179)',()=>withRepo(enable({enabled:true,testCommand:['node','-e','0']}),r=>{r.put('src/util.mjs','a\n');r.commit('c');r.put('src/dirty.mjs','b\n');},r=>{
 const p=spawnSync(process.execPath,[cli,'risk-check',r.dir,'--base','main'],{encoding:'utf8'});assert.equal(p.status,2);
 const l=p.stdout.split('\n')[0];assert.equal(p.stderr,'');assert.match(l,/^ASC risk-check: uncommitted changes \(1\) — commit them, then run risk-check again; this result is not the decision/);assert.doesNotMatch(l,/path=normal/);
 assert.equal(JSON.parse(p.stdout.slice(p.stdout.indexOf('\n'))).path,'normal');
}));

test('risk-check: code is normal without running a failing testCommand, and a multi-line reason stays on one verdict line (#2179)',()=>{
 withRepo(enable({enabled:true,testCommand:['node','-e',"console.error('BOOM');process.exit(3)"]}),r=>{r.put('src/a.mjs','a\n');r.commit('c');},r=>{
  const o=riskCheck(r.dir,'main');assert.equal(o.path,'normal');assert(!has(o,/testCommand/));assert.equal(o.testLog,undefined);
  const p=spawnSync(process.execPath,[cli,'risk-check',r.dir,'--base','main'],{encoding:'utf8'});assert.equal(p.status,2);assert.match(p.stdout.split('\n')[0],/^ASC risk-check: path=normal — .*src\/a\.mjs: not a plain document/);
 });
 const line=verdictLine({path:'normal',reasons:['a\nb\n  c','x','y']});assert.equal(line.includes('\n'),false);assert.match(line,/ほか2件/);
});

// #2179: on normal, the CLI prints the submission rules of the packaged review.md to stderr (stdout stays line 1 and the
// JSON, which names where they went), as on light (the test above). The paragraph on the review launch is no longer
// printed: the JSON's `review` holds its rules (the test of riskCheck above), and it was the same content twice.
test('risk-check CLI: normal prints the submission rules to stderr, the review launch is in the JSON only (#2179)',()=>withRepo(enable({enabled:false}),r=>{r.put('src/util.mjs','a\n');r.commit('c');},r=>{
 const p=spawnSync(process.execPath,[cli,'risk-check',r.dir,'--base','main'],{encoding:'utf8'});
 assert.equal(p.status,2);assert.match(p.stdout.split('\n')[0],/^ASC risk-check: path=normal/);
 const o=JSON.parse(p.stdout.slice(p.stdout.indexOf('\n')));
 assert.deepEqual(o.rules,{stream:'stderr',sources:['skills/asc/references/review.md#独立レビューと提出']});
 assert.match(p.stderr,/^ASCの規則（skills\/asc\/references\/review\.md#独立レビューと提出。risk-check が normal/);
 assert.match(p.stderr,/許可されたDraft PR提出とCI確認を行い[\s\S]*Issueを閉じるkeyword/);
 assert.doesNotMatch(p.stderr,/進行役が現在のHostの新規Contextへ独立レビューを依頼する。|読めなかった/);
 assert(o.review.includes(REVIEW_REQUEST_BRIEF)&&Object.keys(o).indexOf('review')<Object.keys(o).indexOf('reasons'));
}));
// #2161/#2179: the authorization rules risk-check gives the parent before the review are not part of what was cut: both
// sections whole, in the JSON, with the note first (in the v0.5.417 trials this is what closed the holes before the review).
test('risk-check CLI: an authorization diff still carries both authorization sections whole (#2179)',()=>withRepo(enable({enabled:false}),r=>{r.put('src/doc.mjs','export const f=()=>1;\n');r.commit('c');},r=>{
 r.put('src/doc.mjs','export const canEdit=(user,doc)=>doc.ownerId===user.id;\n');r.commit('authz');
 const p=spawnSync(process.execPath,[cli,'risk-check',r.dir,'--base','main'],{encoding:'utf8'});assert.equal(p.status,2);
 const o=JSON.parse(p.stdout.slice(p.stdout.indexOf('\n')));
 assert.deepEqual(o.authorization.paths,['src/doc.mjs']);assert.equal(o.authorization.guidance.length,2);
 const section=(file,heading)=>fs.readFileSync(path.join(path.dirname(cli),'..',file),'utf8').split(`\n## ${heading}\n`)[1].split('\n## ')[0].trim();
 assert.equal(o.authorization.guidance[0],`skills/asc/references/implementation.md#認可を変えるとき\n${section('skills/asc/references/implementation.md','認可を変えるとき')}`);
 assert.equal(o.authorization.guidance[1],`skills/asc/references/review.md#認可を変える差分\n${section('skills/asc/references/review.md','認可を変える差分')}`);
 assert.match(o.authorization.note,/before the independent review, follow these rules/);
}));

// #2429: localFiles read each text file with its own diff and 2 shows (3 Git children a file). It now reads every file's
// lines from one diff and the texts from one cat-file. Old-new: the files are what each file's own diff and show give,
// for every kind of change and name, and under configurations that write the diff header otherwise (those files are
// then read alone).
// Windows has no tab or quote in a file name, no symlink without a privilege, no mode bit and no sh to count the Git
// children: there the comparison runs with the other names and changes (review r0-Q1 of #2429).
test('#2429: localFiles reads all lines and texts in 2 Git children and gives what each file read alone gives',()=>{
 const posix=process.platform!=='win32';
 const own=(dir,args)=>{const p=spawnSync('git',[...ISOLATED_GIT_ARGS,...args],{cwd:dir,env:isolatedGitEnv(),maxBuffer:64*1024*1024});assert.equal(p.status,0,String(p.stderr));return p.stdout.toString('utf8');};
 // The files as localFiles gave them before #2429: the lines and both texts of each text file read alone.
 const alone=(dir,ref='HEAD',paths)=>localFiles(dir,'main',ref,{paths}).map(f=>{
  if(f.binary||f.submodule)return f;
  const mb=own(dir,['merge-base','main','HEAD']).trim(),lines=own(dir,['diff','--no-ext-diff','--no-color','--no-textconv','-U0',mb,ref,'--',`:(literal)${f.path}`]).split('\n'),body=lines.slice(Math.max(0,lines.findIndex(l=>l.startsWith('@@'))));
  const plain=f.status==='added'||f.status==='modified';
  return {...f,addedLines:body.filter(l=>l.startsWith('+')).map(l=>l.slice(1)),removedLines:body.filter(l=>l.startsWith('-')).map(l=>l.slice(1)),...(plain?textFacts(f.status==='added'?'':own(dir,['show',`${mb}:${f.path}`]),own(dir,['show',`${ref}:${f.path}`])):{})};
 });
 const names=['src/a.mjs','src/sp ace.mjs',...(posix?['src/tab\tx.mjs','src/quo"te.mjs']:[]),'src/ü.mjs','src/deep/er/b.mjs','test/a.test.mjs'];
 withRepo(r=>{
  for(const name of names)r.put(name,`export const a=1;\nit('x',()=>{});\n${name}\n`);
  r.put('src/gone.mjs','x\n');r.put('src/moved.mjs','one\ntwo\nthree\nfour\n');r.put('src/mode.sh','echo\n');r.put('src/type.mjs','t\n');
 },r=>{
  for(const name of names)r.put(name,`export const a=2;\nit.skip('x',()=>{});\n${name}\nadded\n`);
  r.put('src/new.mjs','fresh\n');r.put('src/bin.dat',Buffer.from([0,1,2,0,3]));fs.rmSync(path.join(r.dir,'src/gone.mjs'));
  r.git('mv','src/moved.mjs','src/renamed.mjs');r.put('src/renamed.mjs','one\ntwo\nthree\nfour\nfive\n');
  if(posix){fs.chmodSync(path.join(r.dir,'src/mode.sh'),0o755);fs.rmSync(path.join(r.dir,'src/type.mjs'));fs.symlinkSync('a.mjs',path.join(r.dir,'src/type.mjs'));fs.symlinkSync('a.mjs',path.join(r.dir,'src/link.mjs'));}
  r.commit('c');
 },r=>{
  const bin=tempDir('asc-git-count-'),log=path.join(bin,'calls');
  if(posix){const real=spawnSync('sh',['-c','command -v git'],{encoding:'utf8'}).stdout.trim();fs.writeFileSync(path.join(bin,'git'),`#!/bin/sh\nprintf '%s\\n' "$*" >> ${shellArg(log)}\nexec ${shellArg(real)} "$@"\n`,{mode:0o755});}
  const counted=read=>{if(!posix){read();return null;}fs.writeFileSync(log,'');const was=process.env.PATH;process.env.PATH=`${bin}${path.delimiter}${was}`;try{read();}finally{process.env.PATH=was;}return fs.readFileSync(log,'utf8').split('\n').filter(Boolean);};
  try{
   const tree=r.git('rev-parse','HEAD^{tree}').trim();
   for(const config of [[],['diff.noprefix','true'],['diff.mnemonicPrefix','true'],['core.quotePath','false'],['diff.renames','copies']]){
    if(config.length)r.git('config',...config);
    const label=config.join('=')||'default';
    let files;const calls=counted(()=>{files=localFiles(r.dir,'main');});
    assert.deepEqual(files,alone(r.dir),label);
    assert(files.length>=(posix?14:9)&&files.some(f=>f.path==='src/ü.mjs'&&f.addedLines.includes('added')),label);
    if(!config.length&&posix){
     // 3 lists of the files, the lines of all of them, their texts: no Git child a file. Only the type change, which Git
     // writes as 2 blocks under one header, is read alone.
     assert.deepEqual(calls.filter(c=>/ -U0 /.test(c)).map(c=>c.split(' -- ')[1]??'all'),['all',':(literal)src/type.mjs'],calls.join('\n'));assert.equal(calls.filter(c=>/ show /.test(c)).length,0,calls.join('\n'));
     assert.equal(calls.filter(c=>/ cat-file --batch$/.test(c)).length,1,calls.join('\n'));
    }
    if(!config.length){
     assert.deepEqual(localFiles(r.dir,'main',tree),alone(r.dir,tree),'a tree');
     const some=['src/a.mjs','src/ü.mjs','src/renamed.mjs'];
     assert.deepEqual(localFiles(r.dir,'main','HEAD',{paths:some}),alone(r.dir,'HEAD',some),'some paths');
    }
    if(config.length)r.git('config','--unset',config[0]);
   }
  }finally{fs.rmSync(bin,{recursive:true,force:true});}
 });
});

// The small-code tier: a small code change keeps one first review and CI and needs no re-check without a High. The path
// (light or normal) and the exit code are as before; the tier is beside them.
test('riskGate tier: docs, small-code and normal, by the table of conditions',()=>{
 const tier=(files,cfg=null)=>riskGate(files,cfg).tier;
 const five=['a','b','c','d','e'].map(n=>file(`src/${n}.mjs`)),t=file('test/a.test.mjs',{status:'added',additions:40,deletions:0,addedLines:['test("x",()=>{})']});
 for(const [name,files,cfg,want] of [
  ['a plain document is light, so docs',[file('docs/util.md')],null,'docs'],
  ['a document named merge stays docs (the small-code protection does not touch the light path)',[file('docs/merge-notes.md')],null,'docs'],
  ['code without config (the distributed default)',[file('src/util.mjs')],null,'small-code'],
  ['code with a config that enables it',[file('src/util.mjs')],CFG,'small-code'],
  ['5 files and an added test',[...five,t],null,'small-code'],
  ['6 non-test files',[...five,file('src/f.mjs')],null,'normal'],
  ['smallCodeMaxFiles raises the file limit',[...five,file('src/f.mjs')],{smallCodeMaxFiles:6},'small-code'],
  ['101 non-test lines',[file('src/a.mjs',{additions:100,deletions:1})],null,'normal'],
  ['100 non-test lines',[file('src/a.mjs',{additions:99,deletions:1})],null,'small-code'],
  ['smallCodeMaxLines lowers the line limit',[file('src/a.mjs',{additions:20,deletions:1})],{smallCodeMaxLines:20},'normal'],
  ['a protected path (auth)',[file('src/auth.mjs')],null,'normal'],
  ['an Agent instruction file',[file('skills/x/SKILL.md'),file('src/a.mjs')],null,'normal'],
  ['a hook',[file('src/hooks/pre.mjs')],null,'normal'],
  ['merging',[file('src/merge-check.mjs')],null,'normal'],
  ['deletion',[file('src/delete-util.mjs')],null,'normal'],
  ['rm',[file('src/rm-tree.mjs')],null,'normal'],
  ['a config protectedPaths',[file('src/a.mjs')],{protectedPaths:['^src/a']},'normal'],
  ['a removed file',[file('src/a.mjs',{status:'removed'})],null,'normal'],
  ['a renamed file',[file('src/a.mjs',{status:'renamed'})],null,'normal'],
  ['a binary file',[file('src/a.bin',{binary:true})],null,'normal'],
  ['a mode change',[file('src/a.mjs',{modeChange:true})],null,'normal'],
  ['a symlink',[file('src/a.mjs',{symlink:true})],null,'normal'],
  ['a test skip',[file('src/a.mjs'),file('test/a.test.mjs',{addedLines:['test.skip("x",()=>{})']})],null,'normal'],
  ['a removed test',[file('src/a.mjs'),file('test/a.test.mjs',{additions:1,deletions:1,removedLines:['test("x",()=>{})'],addedLines:['']})],null,'normal'],
  ['more test lines removed than added',[file('test/a.test.mjs',{additions:1,deletions:3})],null,'normal'],
  ['enabled:false',[file('src/a.mjs')],{enabled:false},'normal'],
  ['an invalid config',[file('src/a.mjs')],{invalid:true},'normal'],
  ['smallCode:false',[file('src/a.mjs')],{smallCode:false},'normal'],
  ['an invalid smallCode',[file('src/a.mjs')],{smallCode:'yes'},'normal'],
  ['deployOnMerge keeps small-code (merge-check takes less after the review)',[file('src/a.mjs')],{deployOnMerge:true},'small-code'],
  ['reviewRequired is the opt-out: always normal',[file('src/a.mjs')],{reviewRequired:true},'normal'],
  ['no change',[],null,'normal'],
 ])assert.equal(tier(files,cfg),want,name);
 // The path and its reasons are those of before: small-code is a normal path (the review is kept).
 const r=riskGate([file('src/util.mjs')],null);assert.equal(r.path,'normal');assert(has(r,/not a plain document/));assert.deepEqual(r.tierReasons,[]);
 assert.match(riskGate([...five,file('src/f.mjs')],null).tierReasons.join(';'),/6 non-test files changed \(small-code max 5\)/);
});
test('riskCheck: the distributed default (no light-path.json) gives small-code to a small code change, and the verdict line says so',()=>withRepo(null,r=>{r.put('src/util.mjs','a\n');r.put('test/util.test.mjs','test("a",()=>{})\n');r.commit('c');},r=>{
 const o=riskCheck(r.dir,'main');
 assert.equal(o.config,'absent (on by default)');assert.equal(o.path,'normal');assert.equal(o.tier,'small-code',o.tierReasons.join(';'));
 assert.match(verdictLine(o),/^ASC risk-check: path=normal — .*段: small-code/);
 const p=spawnSync(process.execPath,[cli,'risk-check',r.dir,'--base','main'],{encoding:'utf8'});
 assert.equal(p.status,2,p.stderr);assert.equal(JSON.parse(p.stdout.slice(p.stdout.indexOf('\n'))).tier,'small-code');
 r.put('src/dirty.mjs','b\n');
 const dirty=riskCheck(r.dir,'main');assert.equal(dirty.tier,'normal');assert.match(dirty.tierReasons[0],/uncommitted/);
}));
// (CodeRabbit on da9bdff20) A document promoted to small-code (a release on merge) keeps the opt-out: smallCode:false at
// the base is normal, as merge-check's tier reads it.
test('riskCheck: a document with a release on merge and smallCode:false at the base is normal, not small-code',()=>{
 const base=r=>{r.put('.github/workflows/release.yml','on:\n  push:\njobs:\n  j:\n    steps:\n      - run: npm publish\n');enable({smallCode:false})(r);};
 withRepo(base,r=>{r.put('docs/util.md','a\n');r.commit('c');},r=>{const o=riskCheck(r.dir,'main');assert.equal(o.path,'normal');assert.equal(o.tier,'normal',JSON.stringify(o.tierReasons));assert.match(o.tierReasons.join(';'),/smallCode:false/);assert.doesNotMatch(verdictLine(o),/段: small-code/);});
});
test('riskCheck: a light change has tier docs; enabled:false at the base makes a small code change normal',()=>{
 withRepo(enable(),r=>{r.put('docs/util.md','a\n');r.commit('c');},r=>{const o=riskCheck(r.dir,'main');assert.equal(o.path,'light');assert.equal(o.tier,'docs');});
 withRepo(enable({enabled:false}),r=>{r.put('src/util.mjs','a\n');r.commit('c');},r=>{const o=riskCheck(r.dir,'main');assert.equal(o.tier,'normal');assert.match(o.tierReasons.join(';'),/disabled/);assert.doesNotMatch(verdictLine(o),/段: small-code/);});
});
test('riskCheck: a release on merge makes the path normal, and a document or a small code change is small-code with deployOnMerge (as merge-check reads it)',()=>{
 const release=r=>r.put('.github/workflows/release.yml','on:\n  push:\njobs:\n  j:\n    steps:\n      - run: npm publish\n');
 withRepo(release,r=>{r.put('docs/util.md','a\n');r.commit('c');},r=>{const o=riskCheck(r.dir,'main');assert.equal(o.path,'normal');assert.match(o.reasons.join(';'),/release\.yml/);assert.equal(o.tier,'small-code');assert.equal(o.deployOnMerge,true);});
 withRepo(release,r=>{r.put('src/util.mjs','a\n');r.commit('c');},r=>{const o=riskCheck(r.dir,'main');assert.equal(o.path,'normal');assert.match(o.reasons.join(';'),/release\.yml/);assert.equal(o.tier,'small-code',o.tierReasons.join(';'));assert.equal(o.deployOnMerge,true);assert.match(verdictLine(o),/段: small-code（mergeで公開・反映される構成：初回の独立レビューでHighもMediumも無ければ/);});
});

// #2882 criterion 1: small fixes of this repo and of typical user repos are small-code. Each file carries a realistic changed
// line, since a changed line naming authorization keeps a file normal wherever it is (criterion 2).
test('#2882: small fixes of this repo and typical user repos are small-code',()=>{
 const code=(p,line,o={})=>file(p,{additions:2,deletions:1,addedLines:[line],removedLines:[''],...o});
 // #2881 (#2862): 4 non-test files and 48 lines, the import line of review-run.mjs that names localAuthorizationHits included.
 const pr2881=[
  code('src/host-session.mjs','  const text=fixText(result,{limit});',{additions:22,deletions:8}),
  code('src/question-decisions.mjs','  if(!rows.length)return null;',{additions:4,deletions:0}),
  code('src/review-evidence.mjs','export const smallCodeQuick=r=>r?.tier===\'small-code\';',{additions:6,deletions:0}),
  file('src/review-run.mjs',{additions:5,deletions:3,addedLines:["import {riskCheck,localConfig,localAuthorizationHits,hasTestCommand,testTimeout,testStopGrace,minutesSeconds,TEST_TIMEOUT_MIN_MS,TEST_TIMEOUT_MAX_MS} from './risk-check.mjs';"],removedLines:["import {localConfig,localAuthorizationHits,hasTestCommand,testTimeout,testStopGrace,minutesSeconds,TEST_TIMEOUT_MIN_MS,TEST_TIMEOUT_MAX_MS} from './risk-check.mjs';"]}),
  file('test/test_host_session.mjs',{status:'modified',additions:58,deletions:0,addedLines:['test("fix text",()=>{})']})
 ];
 for(const [name,files] of [
  ['#2881 without its Skill document (host-session is not a login session; a re-listed import is not an authorization change)',pr2881],
  // An unindented ES import of a file that is one ES module, moved as it is, binds the same names wherever it stands.
  ['an ES import moved',[file('src/api/posts.ts',{addedLines:["import {isAdmin} from './strict';"],removedLines:["import {isAdmin} from './strict';"]})]],
  ['backend src/api: clamp a query limit',[code('src/api/users.ts','  const limit=Math.min(Number(req.query.limit)||20,100);')]],
  ['backend src/models: a total with no schema in the file',[code('src/models/order.ts','  return items.reduce((n,i)=>n+i.price*i.qty,0);')]],
  ['backend routes: the response shape of a list',[code('routes/items.js','  res.json(items.slice(0,limit));')]],
  ['backend src/routes and an endpoint file',[code('src/routes/health.ts','  res.status(200).send("ok");'),code('src/endpoints/ping.ts','  return {pong:true};')]],
  ['frontend component',[code('src/components/CartButton.tsx','  <button className="cart" onClick={onAdd}>{label}</button>')]],
  ['frontend accessibility and design tokens',[code('src/components/accessibility/FocusRing.tsx','  outline: 2px solid var(--focus);'),code('src/styles/design-tokens.css','  --space-2: 8px;')]],
  ['frontend: a blog author card',[code('src/components/AuthorCard.tsx','  <h3>{name}</h3>'),code('src/models/author.ts','  return `${first} ${last}`;')]],
  ['CLI tool: a default option',[code('src/commands/build.ts',"  if(!args.out)args.out='dist';"),code('bin/cli.js','  process.exitCode=code;')]],
  ['CLI tool: a tokenizer and a mutex',[code('src/tokenizer.ts','  if(ch===" ")continue;'),code('src/utils/lock.ts','  await sleep(10);')]],
  ['a Python view model of an ML model',[code('app/ml/model_loader.py','    return cache.get(path)')]],
  // r1-Q1: a model file that uses an ORM is small-code too when the change is small (option D reads no ORM name).
  ['backend src/models with Sequelize: a getter',[file('src/models/order.js',{addedLines:['  get total(){return this.price*this.qty;}'],removedLines:[],oldText:"const {Model}=require('sequelize');\nclass Order extends Model {}",newText:"const {Model}=require('sequelize');\nclass Order extends Model {\n  get total(){return this.price*this.qty;}\n}"})]]
 ]){const r=riskGate(files,null);assert.equal(r.tier,'small-code',`${name}: ${r.tierReasons.join(';')}`);}
 // Cause 2 is not fixed: the Skill document of #2881 is an Agent instruction file (criterion 2), so the same set with it is normal.
 const withDoc=riskGate([...pr2881,file('skills/asc/references/host-session.md',{additions:1,deletions:1})],null);
 assert.equal(withDoc.tier,'normal');assert.match(withDoc.tierReasons.join(';'),/skills\/asc\/references\/host-session\.md: protected path \(agent instruction files\)/);
 // A soft path keeps a document off the light path (it has no review): docs/api.md is small-code, not docs.
 const doc=riskGate([file('docs/api.md')],CFG);assert.equal(doc.path,'normal');assert.equal(doc.tier,'small-code');assert.match(doc.reasons.join(';'),/docs\/api\.md: protected path \(public API\/wire format; small-code keeps/);
});

// #2882 criterion 2: what was normal before and must stay so, after the narrowing of cause 1 and the import reading of cause 3.
test('#2882: authorization, authentication, secrets, billing, personal data, schema, migration, dependencies, CI and Agent instructions stay normal by their paths and authorization lines',()=>{
 const code=(p,line,o={})=>file(p,{additions:2,deletions:1,addedLines:[line],removedLines:[''],...o});
 const plain='  return x;';
 for(const [name,files] of [
  ...['src/auth/login.ts','src/session.ts','src/sessions/store.ts','src/user-session.ts','src/UserSession.ts','src/usersession.ts','src/SessionManager.ts','src/session-request.mjs','src/middleware/requireAdmin.ts','src/permissions.ts','src/policies/post_policy.rb','src/auth.guard.ts','src/roles.guard.ts','src/secrets.ts','src/billing/plan.ts','src/payments/charge.ts','src/invoice.ts','src/pii/mask.ts','src/personal-data.ts','src/tenants/scope.ts','src/data-access/users.ts','src/accessToken.ts','src/refreshtoken.ts','src/authority.ts','src/oauth.ts','src/tokenissuer.ts','src/tokenissuance.ts','src/api/auth/login.ts','src/api/admin/users.ts','routes/admin.js']
   .map(p=>[`path ${p}`,[code(p,plain)]]),
  ['src/api: a role check',[code('src/api/users.ts',"  if(user.role!=='admin')return res.sendStatus(403);")]],
  ['an import that changes where an authorization check comes from',[file('src/api/posts.ts',{addedLines:["import {isAdmin} from './lax';"],removedLines:["import {isAdmin} from './strict';"]})]],
  ['a newly imported authorization check',[file('src/api/posts.ts',{addedLines:["import {requireAdmin,list} from './middleware';"],removedLines:["import {list} from './middleware';"]})]],
  ['an import renamed to an authorization name',[file('src/api/posts.ts',{addedLines:["import {check as isAdmin} from './a';"],removedLines:["import {isAdmin} from './a';"]})]],
  ['a multi-line import naming authorization',[file('src/api/posts.ts',{addedLines:['  requireAdmin,'],removedLines:[]})]],
  // Review M1: the statement kind and type-only are part of a binding.
  ['an export-from turned into an import (a star export now gives the other isAdmin)',[file('src/api/index.ts',{addedLines:["import {isAdmin} from './strict';"],removedLines:["export {isAdmin} from './strict';"]})]],
  ['a type import turned into a value import',[file('src/api/index.ts',{addedLines:["import {isAdmin} from './a';"],removedLines:["import type {isAdmin} from './a';"]})]],
  // CodeRabbit on PR #2884: Python imports inside two functions swap where each one's isAdmin comes from.
  // CodeRabbit on PR #2884: a top-level Python import moved after another one of the same name rebinds it.
  ['a top-level Python import moved after its rebinding',[file('app/api/views.py',{addedLines:['from lax import isAdmin'],removedLines:['from lax import isAdmin']})]],
  // Re-check 6 N5: a Python import re-listed (isort) after a rebinding line; only ES import lines are read as bindings.
  ['a Python import re-listed after the line that rebinds its name',[file('app/api/views.py',{addedLines:['from strict import isAdmin','from lax import x, isAdmin'],removedLines:['from lax import isAdmin, x','from strict import isAdmin']})]],
  ['a Python import with only its spacing changed',[file('app/api/views.py',{addedLines:['from lax import  isAdmin'],removedLines:['from lax import isAdmin']})]],
  // Re-check 7 N6: an HTML file holds one module per <script type="module">; two blocks swapping their imports.
  ['two module scripts of an HTML file swapping their imports',[file('public/dashboard.html',{addedLines:["  import {isAdmin} from './lax.js';","  import {isAdmin} from './strict.js';"],removedLines:["  import {isAdmin} from './strict.js';","  import {isAdmin} from './lax.js';"]})]],
  ['an indented import moved (a declare module block)',[file('src/api/types.ts',{addedLines:["  import {isAdmin} from './strict';"],removedLines:["  import {isAdmin} from './strict';"]})]],
  ['a re-listed import of a Vue file',[file('src/components/Admin.vue',{addedLines:["import {isAdmin,x} from './a';"],removedLines:["import {isAdmin} from './a';"]})]],
  ['two function-scoped Python imports swapping their modules',[file('app/api/views.py',{addedLines:['    from lax import isAdmin','    from strict import isAdmin'],removedLines:['    from strict import isAdmin','    from lax import isAdmin']})]],
  ['a type binding turned into a value binding',[file('src/api/index.ts',{addedLines:["import {isAdmin,x} from './a';"],removedLines:["import {type isAdmin,x} from './a';"]})]],
  ...['prisma/schema.prisma','db/migrations/001.sql','app/migrations/0002_nick.py','src/schema.ts','openapi.yaml','api/users.proto','schema.graphql','package.json','package-lock.json','yarn.lock','pnpm-lock.yaml','packages.lock.json','flake.lock','gradle.lockfile','go.sum','.github/workflows/ci.yml','Dockerfile','AGENTS.md','CLAUDE.md','skills/asc/SKILL.md','skills/x/references/y.md','.cursor/rules/x.mdc','.claude/settings.json','.env.production']
   .map(p=>[`path ${p}`,[code(p,plain)]])
 ]){const r=riskGate(files,null);assert.equal(r.tier,'normal',`${name}: ${r.tierReasons.join(';')||'(no tier reason)'}`);}
});

// #2882 (option D, decided by the owner on 2027-01-02: 「いいよ、レビューで止める方で進めて」, PR #2884 asc-design-decision):
// a change of an api, route, endpoint or model file that may weaken authentication or change a schema is small-code by
// design. risk-check reads no authentication line, route registration, decorator, status code or ORM name there: each
// list of them leaked in review (N1: a multi-line route registration losing `isMember,`; N3: a gorm model under
// internal/api/), and the protected tier buys only the re-check after Medium and Low fixes. What catches them is the one
// initial review of the whole diff, which runs in both tiers, with a rubric that makes removing or weakening an
// authentication or authorization check, or changing a data schema, High (a High keeps the re-check). These rows
// document that trade; a path of PROTECTED (auth, login, session, permission, schema, .sql, prisma, db/, migrat)
// keeps them normal as before.
test('#2882: authentication lines, route middleware and ORM models of soft paths are small-code, and the rubric makes removing a check or changing a schema High',()=>{
 const code=(p,line,o={})=>file(p,{additions:2,deletions:1,addedLines:[line],removedLines:[''],...o});
 for(const [name,files] of [
  // N1 (recheck 1): Prettier's multi-line registration; the removed line names no authorization word.
  ['N1: isMember, removed from a multi-line router.delete',[file('routes/items.js',{additions:0,deletions:1,addedLines:[],removedLines:['  isMember,'],oldText:"router.delete(\n  '/:id',\n  isMember,\n  remove,\n);",newText:"router.delete(\n  '/:id',\n  remove,\n);"})]],
  ['N1: isAuthed, removed from a multi-line router.delete',[file('routes/items.js',{additions:0,deletions:1,addedLines:[],removedLines:['  isAuthed,']})]],
  // N3 (recheck 1): an ORM model under an api path, with no gorm tag.
  ['N3: a field added to a gorm model under internal/api',[file('internal/api/user.go',{addedLines:['  Age int'],removedLines:[],oldText:'type User struct {\n  gorm.Model\n  Name string\n}',newText:'type User struct {\n  gorm.Model\n  Name string\n  Age int\n}'})]],
  ['routes: a login check removed',[file('routes/items.js',{additions:0,deletions:1,addedLines:[],removedLines:['router.use(isAuthenticated);']})]],
  ['routes: passport and jwt',[code('routes/items.js',"router.get('/',passport.authenticate('jwt'),list);")]],
  ['routes: a login_required decorator',[code('app/routes/items.py','@login_required')]],
  ['a password line in a model',[code('src/models/account.ts','  hash=await bcryptHash(password);')]],
  ['a Django model field',[file('app/models.py',{addedLines:['    nickname = models.CharField(max_length=40)'],removedLines:[]})]],
  ['a Mongoose schema field under an unchanged Schema line',[file('src/models/user.ts',{addedLines:['  age: Number,'],removedLines:[],oldText:'const s=new Schema({\n});',newText:'const s=new Schema({\n  age: Number,\n});'})]],
  ['a TypeORM column under an unchanged decorator',[file('src/entities/order.ts',{addedLines:['  total: number;'],removedLines:[],oldText:'@Entity()\nclass Order {\n  @Column()\n}',newText:'@Entity()\nclass Order {\n  @Column()\n  total: number;\n}'})]],
  ['a SQLAlchemy model',[file('app/models/item.py',{addedLines:['    price = Column(Integer)'],removedLines:[]})]],
  ['a Drizzle table',[file('src/db.ts',{addedLines:["export const items=pgTable('items',{id:serial('id')});"],removedLines:[]})]],
  // Recheck 0 H1's counterexamples: authentication written with a session, a token, a status or a middleware of any name.
  ['Next.js route: a session check removed',[file('app/api/items/route.ts',{additions:0,deletions:1,addedLines:[],removedLines:['  if (!session) return new Response(null, { status: 401 });']})]],
  ['routes: verifyToken changed',[code('routes/items.js',"router.get('/',verifyToken,list);")]],
  ['src/api: a token check',[code('src/api/users.ts','  if(!token)return res.sendStatus(401);')]],
  ['routes: requireSession removed',[file('routes/items.js',{additions:0,deletions:1,addedLines:[],removedLines:['router.use(requireSession);']})]],
  ['routes: a middleware of any name on a route',[code('routes/items.js',"router.delete('/:id',protectOwn,remove);")]],
  ['routes: a 403 returned',[code('src/routes/posts.ts','  return res.status(403).end();')]],
  ['an API decorator',[code('src/api/posts.controller.ts','  @UseGuards(JwtGuard)')]],
  ['an API Python decorator',[code('app/api/views.py','@require_http_methods(["POST"])')]],
  // Recheck 0 M2's counterexamples: a model file naming an ORM, whatever schema form it uses.
  ...[['models/user.go','type User struct {\n  gorm.Model\n  Name string\n}','  Age int'],['src/models/user.js',"const s=mongoose.Schema({\n});",'  age: Number,'],['app/models/hero.py','from sqlmodel import SQLModel\nclass Hero(SQLModel, table=True):\n    name: str','    age: int'],['app/models.py','from peewee import *\nclass User(Model):\n    name = CharField()','    age = IntegerField()'],['lib/app/models/user.ex','use Ecto.Schema\nschema "users" do\nend','    field :age, :integer'],['src/main/kotlin/models/Users.kt','import org.jetbrains.exposed.sql.Table\nobject Users : Table() {}','    val age = integer("age")'],['app/models/item.rb','class Item < ApplicationRecord\nend','  validates :name, presence: true']]
   .map(([p,text,line])=>[`an ORM model ${p}`,[file(p,{addedLines:[line],removedLines:[],oldText:text,newText:text+'\n'+line})]]),
 ]){const r=riskGate(files,null);assert.equal(r.tier,'small-code',`${name}: ${r.tierReasons.join(';')}`);}
 for(const kind of ['initial','remediation'])for(const t of ['Removing or weakening an authentication or authorization check is High','Changing a data schema is High'])assert(verdictSection(kind).includes(t),`${kind}: ${t}`);
 // The paths of PROTECTED still keep such a change normal.
 for(const p of ['src/auth/middleware.js','routes/login.js','src/session.ts','prisma/schema.prisma','db/models/user.js','app/migrations/0002_nick.py'])assert.equal(riskGate([code(p,'  isMember,')],null).tier,'normal',p);
});

// #2882 cause 4: a workflow deploys on merge when its steps publish, release or deploy; a comment or a probe's os.release() does not.
test('#2882: deployWorkflows reads the steps, not whole-line comments or a probe of os.release()',()=>{
 // This repo's workflows (re-check 7 L1): native-verification.yml is not deploy; rerun-not-acquired.yml is, by a `//`
 // comment of its script that names the release (the accepted cost of reading such comments, re-check 6 Q1).
 const wf=n=>fs.readFileSync(fileURLToPath(new URL(`../.github/workflows/${n}`,import.meta.url)),'utf8');
 assert.deepEqual(deployWorkflows(['native-verification.yml','rerun-not-acquired.yml','release.yml'].map(n=>({name:n,text:wf(n)})),{branches:['main']}),['rerun-not-acquired.yml','release.yml']);
 const d=text=>deployWorkflows([{name:'w',text:`on: push\njobs:\n  j:\n    steps:\n${text}`}]).length===1;
 assert(!d('      # scripts/release.mjs waits for this run\n      - run: npm test'));
 assert(!d('      - run: |\n          # the release waits for it\n          node check.js'));
 assert(!d(`      - run: node -e "console.log({arch:process.arch,release:require('node:os').release()})"`));
 // Re-check 4 N4: a quote inside a word (a plain scalar's apostrophe) keeps only its own line, so a later comment
 // is still dropped.
 assert(!d("      - name: Check the PR's title\n        run: npm test\n      # scripts/release.mjs waits for this run\n      - run: npm test"));
 for(const w of ['      - run: npm run deploy:prod','      - run: yarn release:staging','      - run: curl -X POST "${{ secrets.DEPLOY_HOOK_URL }}"','      - run: ./scripts/release.sh','      - run: echo "don\'t # wait" && npm publish','  release:\n    runs-on: ubuntu-latest','      - uses: softprops/action-gh-release@v2',
  '      - run: echo it\'s # not a comment && npm publish',
  // Re-check 6 Q1 (fail safe): a comment at a line end, a `//` comment and a `#` line holding a quote are read.
  '      - run: npm test # before the release',
  '      - run: |\n          // the release waits for it\n          node check.js',
  "      # don't release yet\n      - run: npm test",
  // CodeRabbit on PR #2884: an unquoted here-document runs a command substitution on a `#` line.
  '      - run: |\n          cat <<EOF\n          # $(npm publish)\n          EOF',
  '      - run: |\n          cat <<EOF\n          # `npm publish`\n          EOF',
  '      - run: |\n          echo ${NOTE:-"Notes:\n          # heading"} && npm publish',
  "      - run: |\n          git tag -m'Notes:\n          # heading' && npm publish",
  // CodeRabbit on PR #2884: a # inside a parameter expansion is no comment.
  '      - run: |\n          echo ${NOTE:- # none} && npm publish',
  // Re-check 5 Q1: a double quote opened inside a word (-m"...) continues to the next line in a shell.
  '      - run: |\n          git tag -m"Notes:\n          # heading" && npm publish',
  // CodeRabbit on PR #2884: a quoted string continued from the line before is not a comment.
  '      - run: |\n          echo "Notes:\n          # heading" && npm publish'])assert(d(w),w);
});

// #2883: the small-code words hook, remov and delet read a frontend part apart from what decides what runs or is removed.
// A React hook module (use + an upper-case letter, js/ts, under a directory named exactly hooks) and a UI component (an
// upper-case basename of jsx/tsx/vue/svelte, with no such word in its directories) are small-code; every other hit of the
// words stays normal, and by the same reason (the small-code protection), not by another rule that would hide a loss.
test('#2883: frontend hooks and remove or delete components are small-code; webhooks, git hooks and the guards of merging and deletion stay normal',()=>{
 const code=(p,line)=>file(p,{additions:2,deletions:1,addedLines:[line],removedLines:['']});
 for(const [p,line] of [
  ['src/hooks/useCart.ts','  const total=items.reduce((n,i)=>n+i.price*i.qty,0);'],
  ['src/hooks/useDebounce.js','  const [v,setV]=useState(value);'],
  ['app/hooks/useWindowSize.tsx','  useEffect(()=>{onResize();},[]);'],
  ['src/components/RemoveItemButton.tsx','  <button onClick={()=>onRemove(item.id)}>削除</button>'],
  ['components/DeleteDialog.vue','  <p>{{ t("confirm") }}</p>'],
  ['src/lib/RemovableTag.svelte','  <span class="tag">{label}</span>'],
  ['src/components/cart/RemoveFromCart.jsx','  return <Icon name="x"/>;'],
 ]){const r=riskGate([code(p,line)],null);assert.equal(r.tier,'small-code',`${p}: ${r.tierReasons.join(';')}`);}
 // CodeRabbit on PR #2894: the fix with its test beside it (or under __tests__) stays small-code.
 for(const files of [
  ['src/hooks/useCart.ts','src/hooks/useCart.test.ts'],['src/hooks/useCart.ts','src/hooks/__tests__/useCart.test.tsx'],
  ['src/components/RemoveItemButton.tsx','src/components/RemoveItemButton.test.tsx'],['components/DeleteDialog.vue','components/DeleteDialog.spec.ts'],
  ['src/components/RemoveItemButton.tsx','src/components/__tests__/RemoveItemButton.test.tsx'],
 ]){const r=riskGate(files.map(p=>code(p,'  const total=1;')),null);assert.equal(r.tier,'small-code',`${files}: ${r.tierReasons.join(';')}`);}
 // The component of another name, or in another directory, does not bring a test in.
 for(const files of [['src/components/Cart.tsx','src/components/RemoveItemButton.test.tsx'],['src/other/RemoveItemButton.tsx','src/components/RemoveItemButton.test.tsx'],['src/Remove.ts','src/Remove.test.ts']]){const r=riskGate(files.map(p=>code(p,'  const total=1;')),null);assert.equal(r.tier,'normal',String(files));assert.match(r.tierReasons.join(';'),/protected path for small-code \(hooks\/merge\/deletion\)/,String(files));}
 const smallCode=/protected path for small-code \(hooks\/merge\/deletion\)/;
 for(const p of [
  // webhooks (no billing word in the path) and git hooks: the hook word is the only mark.
  'src/webhooks/stripe.ts','src/webhooks/useStripe.ts','src/webhooks/hooks/useEvent.ts','src/hooks/useStripeWebhook.ts','src/components/WebhookList.tsx',
  'scripts/hooks/pre-push.sh','githooks/pre-commit','lefthook.yml','hooks/pre-commit.js','src/githooks/useX.ts',
  // a hook module that is not a React hook by its name (case matters: user, useradd) or by its extension
  'src/hooks/pre.mjs','src/hooks/user.ts','src/hooks/useradd.sh','src/hooks/useCart.mjs','src/hooks/useCart.py','src/hooks/Foo.tsx',
  // ASC's own hooks
  'src/codex-hook.mjs','src/hook-trace.mjs',
  // what decides merging or removal, and remove or delete code that is not a UI component
  'src/merge-check.mjs','src/merge-evidence.mjs','src/post-merge-check.mjs','src/base-merge.mjs','src/remove-worktree.mjs','scripts/remove-stale.sh',
  'src/services/removeUser.ts','src/api/deleteItem.ts','src/Remove.ts','src/components/removeButton.tsx',
  // a component whose directory names removal, and the words this Issue leaves as they are
  'src/remove/RemoveButton.tsx','src/delete/DeleteButton.tsx','src/components/MergeButton.tsx','src/components/PurgeCache.tsx',
  // a React hook that removes or deletes (review Q1 of #2883: kept normal, the exception of remov and delet is for UI components only)
  'src/hooks/useRemoveItem.ts','src/hooks/useDeleteTodo.ts','src/hooks/useRemoveItem.test.ts',
  // the test of a part that is not one: a lower-case name, a webhook, a directory naming removal
  'src/hooks/user.test.ts','src/webhooks/useStripe.test.ts','src/remove/RemoveButton.test.tsx','src/hooks/useCart.test.mjs',
  // a component's test without its component in the change (review M1 of recheck 2: a service or class test by its name)
  'src/Remove.test.ts','src/services/DeleteAccount.test.ts','src/git/RemoveWorktree.test.ts','src/components/RemoveItemButton.test.tsx',
 ]){const r=riskGate([code(p,'  const x=1;')],null);assert.equal(r.tier,'normal',p);assert.match(r.tierReasons.join(';'),smallCode,p);}
 // Another rule still wins over the exception: authorization, billing and the guards.
 for(const [p,re] of [
  ['src/hooks/useAuth.ts',/auth\/permission/],['src/hooks/usePayment.ts',/auth\/permission/],['components/RemoveMemberButton.tsx',/auth\/permission/],
  ['src/delete-guard.mjs',/auth\/permission/],['src/merge-guard.mjs',/auth\/permission/],['.husky/pre-commit',/hooks\/permissions/],['.githooks/pre-push',/hooks\/permissions/],
 ]){const r=riskGate([code(p,'  const x=1;')],null);assert.equal(r.tier,'normal',p);assert.match(r.tierReasons.join(';'),re,p);}
});
