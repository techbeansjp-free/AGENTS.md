import {tempDir} from './helpers/temp-dir.mjs';
import {test} from 'node:test';import assert from 'node:assert/strict';
import fs from 'node:fs';import path from 'node:path';import {spawnSync} from 'node:child_process';import {fileURLToPath} from 'node:url';
import {riskGate,riskCheck,localConfig,PROTECTED,deployWorkflows} from '../src/risk-check.mjs';
const cli=fileURLToPath(new URL('../bin/asc-v05.mjs',import.meta.url));
const file=(p,o={})=>({path:p,status:'modified',additions:2,deletions:1,binary:false,submodule:false,addedLines:[],...o});
const CFG={enabled:true,testCommand:['node','-e','0']};
const has=(r,re)=>r.reasons.some(x=>re.test(x));

test('a small low-risk change is light',()=>{
 const r=riskGate([file('src/util.mjs'),file('test/util.test.mjs',{additions:900})],CFG);
 assert.equal(r.path,'light',r.reasons.join(';'));assert.deepEqual(r.stats,{files:2,nonTestLines:3,docsOnly:false});
});

test('docs only needs no testCommand',()=>{
 const r=riskGate([file('docs/guide.md')],{enabled:true});
 assert.equal(r.path,'light');assert.equal(r.stats.docsOnly,true);
 assert.equal(has(riskGate([file('src/a.mjs')],{enabled:true}),/testCommand/),true);
 assert.equal(has(riskGate([file('src/a.mjs')],{enabled:true,testCommand:[]}),/testCommand/),true);
});

test('each condition makes the gate normal',()=>{
 const normal=(files,cfg,re)=>{const r=riskGate(files,cfg);assert.equal(r.path,'normal');assert(has(r,re),r.reasons.join(';'));};
 normal([file('src/a.mjs')],null,/not enabled/);
 normal([file('src/a.mjs')],{...CFG,enabled:false},/not enabled/);
 normal([file('src/a.mjs')],{invalid:true},/invalid light-path\.json/);
 normal([file('src/a.mjs')],{...CFG,reviewRequired:true},/reviewRequired/);
 normal([file('src/a.mjs')],{...CFG,deployOnMerge:true},/deployOnMerge/);
 normal([],CFG,/no change/);
 normal(['a','b','c','d'].map(n=>file(`src/${n}.mjs`)),CFG,/4 files/);
 normal(['a','b'].map(n=>file(`src/${n}.mjs`)),{...CFG,maxFiles:1},/2 files/);
 normal([file('src/a.mjs',{additions:51})],CFG,/52 non-test lines/);
 normal([file('src/a.mjs',{additions:11})],{...CFG,maxLines:10},/non-test lines/);
 for(const status of ['removed','renamed','copied','other'])normal([file('src/a.mjs',{status})],CFG,/src\/a\.mjs: status/);
 normal([file('src/a.bin',{binary:true})],CFG,/binary/);
 normal([file('vendor/x',{submodule:true})],CFG,/submodule/);
 normal([file('src/a.mjs')],{...CFG,protectedPaths:['^src/']},/protected path/);
 normal([file('src/a.mjs')],{...CFG,protectedPaths:['(']},/invalid pattern/);
});

test('test skip markers in test files make it normal',()=>{
 for(const l of ["it.skip('x',()=>{})",'xdescribe("a")','@pytest.mark.skip','t.Skip("x")','@Disabled','#[ignore]','test.todo("a")'])
  assert.equal(riskGate([file('test/a.test.mjs',{addedLines:[l]})],CFG).path,'normal',l);
 assert.equal(riskGate([file('test/a.test.mjs',{addedLines:["it('x',()=>{})"]})],CFG).path,'light');
 assert.equal(riskGate([file('src/a.mjs',{addedLines:['it.skip(1)']})],CFG).path,'light');
});

test('protected paths name the file and category',()=>{
 for(const p of ['src/auth/login.mjs','db/schema.sql','package.json','yarn.lock','.github/workflows/ci.yml','.claude/settings.json','AGENTS.md','skills/asc/SKILL.md','src/routes.mjs','Dockerfile','.env.local','x/migrations/1.js'])
  {const r=riskGate([file(p)],CFG);assert.equal(r.path,'normal',p);assert(has(r,new RegExp(p.replace(/[.*+?^${}()|[\]\\/]/g,'\\$&')+': protected path \\(')),p);}
 assert(PROTECTED.every(p=>p.category&&p.pattern instanceof RegExp));
});

test('deployWorkflows needs a push trigger and a deploy word',()=>{
 assert.deepEqual(deployWorkflows([{name:'a',text:'on: push\njobs: npm publish'},{name:'b',text:'on: [push, pull_request]\nrun: terraform apply'},{name:'c',text:'on:\n  pull_request:\nrun: deploy'},{name:'d',text:'on:\n  push:\nrun: npm test'}]),['a','b']);
});

// Integration over a temporary git repository.
function repo(){
 const dir=tempDir('asc-risk-'),git=(...a)=>{const p=spawnSync('git',a,{cwd:dir,encoding:'utf8'});assert.equal(p.status,0,p.stderr);return p.stdout;};
 git('init','-q','-b','main');git('config','user.email','t@t');git('config','user.name','t');git('config','commit.gpgsign','false');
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

test('riskCheck: light when the base enables it, a test command passes and the change is small',()=>withRepo(enable(),r=>{r.put('src/util.mjs','a\n');r.commit('c');},r=>{
 const o=riskCheck(r.dir,'main');
 assert.equal(o.path,'light',o.reasons.join(';'));assert.equal(o.schema,'asc-risk-check/v1');assert.deepEqual(o.files,['src/util.mjs']);assert.match(o.digest,/^[0-9a-f]{64}$/);
 const cli1=spawnSync(process.execPath,[cli,'risk-check',r.dir,'--base','main'],{encoding:'utf8'});assert.equal(cli1.status,0);assert.equal(JSON.parse(cli1.stdout).path,'light');
}));

test('riskCheck: a config only in the working tree or the change itself is normal',()=>withRepo(null,r=>{r.put('.agent-skill-chain/light-path.json',JSON.stringify(CFG));r.put('src/a.mjs','a\n');r.commit('c');},r=>{
 const o=riskCheck(r.dir,'main');assert.equal(o.path,'normal');assert(has(o,/not enabled/));
 assert.equal(localConfig(r.dir,'main'),null);
 assert.equal(spawnSync(process.execPath,[cli,'risk-check',r.dir,'--base','main'],{encoding:'utf8'}).status,2);
}));

test('riskCheck: invalid config, uncommitted changes, rename and failing testCommand are normal',()=>{
 withRepo(r=>r.put('.agent-skill-chain/light-path.json','{'),r=>{r.put('src/a.mjs','a\n');r.commit('c');},r=>{assert(has(riskCheck(r.dir,'main'),/invalid light-path/));});
 withRepo(enable(),r=>{r.put('src/a.mjs','a\n');r.commit('c');r.put('src/b.mjs','b\n');},r=>{assert(has(riskCheck(r.dir,'main'),/uncommitted/));});
 withRepo(r=>{enable()(r);r.put('src/old.mjs','line1\nline2\nline3\nline4\n');},r=>{r.git('mv','src/old.mjs','src/new.mjs');r.commit('c');},r=>{assert(has(riskCheck(r.dir,'main'),/src\/new\.mjs: status renamed/));});
 withRepo(enable({enabled:true,testCommand:['node','-e','process.exit(3)']}),r=>{r.put('src/a.mjs','a\n');r.commit('c');},r=>{assert(has(riskCheck(r.dir,'main'),/testCommand failed \(exit 3\)/));});
 withRepo(enable(),r=>{r.put('src/a.mjs','a\n');r.commit('c');},r=>{assert.equal(riskCheck(r.dir,'nope').path,'normal');});
});

test('riskCheck: a deploy workflow at the base is normal',()=>withRepo(r=>{enable()(r);r.put('.github/workflows/d.yml','on:\n  push:\njobs:\n  j:\n    steps:\n      - run: npm publish\n');},r=>{r.put('src/a.mjs','a\n');r.commit('c');},r=>{
 assert(has(riskCheck(r.dir,'main'),/d\.yml.*deploy on merge/));
}));

test('risk-check CLI help and capabilities list it',()=>{
 assert.match(spawnSync(process.execPath,[cli,'risk-check','--help'],{encoding:'utf8'}).stdout,/risk-check <worktree> --base/);
 assert(JSON.parse(spawnSync(process.execPath,[cli,'capabilities'],{encoding:'utf8'}).stdout).commands.includes('risk-check'));
});
