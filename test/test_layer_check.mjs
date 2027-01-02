/**
 * The layers and domains of ASC's shipped code (.agent-skill-chain/file-layers.json) and the one table of the
 * dependencies the layers may have (scripts/layer-check.mjs).
 * - Every shipped code file gets one layer and one domain from its path: a file no glob matches and a file two globs
 *   match are problems, never settled by the order of the labels.
 * - Violations fail: an import the table does not allow, and, in the rule layer, a ban by module and by name: every
 *   module not on the allowed list (in every spelling and every way of taking it in), any banned or undeclared global
 *   name (by any form), and any import whose specifier cannot be read. The same code in a layer allowed to have effects
 *   passes, and text in a string is no effect.
 * - An exception covers only its file and what it names; an exception nothing needs is a problem.
 * - Candidates (state files written by two domains, fan-in, fan-out, size) and unread places are shown and do not fail;
 *   the summary shows the unread count beside the violations.
 * - The command exits 0, 2 and 1 in a Git repository, and this repository passes and fails on a new violation.
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {CheckError} from '../scripts/file-graph-check.mjs';
import {LAYER_FILE,builtinName,check,labelFiles,layerCheck,readLayerConfig,text,uses} from '../scripts/layer-check.mjs';
import {ISOLATED_GIT_ARGS,isolatedGitEnv} from '../src/source-limits.mjs';
import {tempDir} from './helpers/temp-dir.mjs';
import {directGit} from './helpers/direct-git.mjs';
// #2901: git without the macOS xcrun shim (direct-git.mjs, #2421), before the tests start any git.
directGit();

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const BASE={
 schema:'file-layers/v1',
 layers:{
  rule:{means:'判定',files:['src/rule-*.mjs']},
  io:{means:'外部の操作',files:['src/io-*.mjs']},
  command:{means:'命令',files:['src/cmd-*.mjs']},
 },
 allowed:{rule:['rule'],io:['rule','io'],command:['rule','io','command']},
 pure:['rule'],
 effects:{allowedModules:['path','crypto'],allowedGlobals:['Math','JSON','Map','Number','Object','Array','String','Set'],deniedNames:['process','globalThis','global','self','window','fetch','require','eval','Function']},
 domains:{review:{means:'レビュー',files:['src/*-review*.mjs']},merge:{means:'merge',files:['src/*-merge*.mjs']}},
 exceptions:[],
 candidates:{fanIn:1,fanOut:2,lines:100,basis:'試験の値'},
};
const configOf=(change={})=>readLayerConfig(JSON.stringify({...BASE,...change}));
const shipped=file=>file.startsWith('src/')?'source':file.startsWith('test/')?'test':'doc';
/** The check of files given as {path: text}. */
const run=(tree,change)=>check(Object.keys(tree).sort(),file=>tree[file],configOf(change),shipped);
const brief=list=>list.map(v=>`${v.file}:${v.line} ${v.uses}`);

test('each shipped code file gets one layer and one domain from its path; none or two is a problem without a label',()=>{
 const config=configOf({domains:{review:{means:'r',files:['src/*-review*.mjs']},merge:{means:'m',files:['src/*-merge*.mjs','src/rule-review-merge.mjs']}}});
 const labels=labelFiles(['src/rule-review.mjs','src/io-merge.mjs','src/other.mjs','src/rule-review-merge.mjs'],config);
 assert.equal(labels.problems.length,3);
 assert.deepEqual(labels.problems.find(p=>p.problem==='overlap-domain'),{problem:'overlap-domain',file:'src/rule-review-merge.mjs',labels:['merge','review']});
 assert.ok(labels.problems.some(p=>p.problem==='unlabeled-layer'&&p.file==='src/other.mjs'));
 assert.ok(labels.problems.some(p=>p.problem==='unlabeled-domain'&&p.file==='src/other.mjs'));
 // The order of the labels never decides an overlap, and a file outside the shipped roles gets no label at all.
 assert.equal(labels.domainOf.has('src/rule-review-merge.mjs'),false);
 assert.deepEqual([labels.layerOf.get('src/rule-review.mjs'),labels.domainOf.get('src/io-merge.mjs')],['rule','merge']);
 const result=run({'src/rule-review.mjs':'export const a=1;\n','test/test_x.mjs':"import fs from 'node:fs';\n"});
 assert.equal(result.scope,1);
 assert.deepEqual(result.problems,[]);
});

test('the configuration has one table with a row for every layer, and accepts only known keys and shapes',()=>{
 assert.throws(()=>readLayerConfig('{'),CheckError);
 assert.throws(()=>configOf({order:[]}),/定義の無い order/);
 assert.throws(()=>configOf({schema:'file-layers/v0'}),/schema/);
 assert.throws(()=>configOf({allowed:{rule:['rule'],io:['rule','io']}}),/allowed に層 command の行が無い/);
 assert.throws(()=>configOf({allowed:{...BASE.allowed,rule:['rule','db']}}),/allowed\.rule/);
 assert.throws(()=>configOf({allowed:{...BASE.allowed,db:[]}}),/定義の無い層 db/);
 assert.throws(()=>configOf({layers:{...BASE.layers,rule:{means:'判定',files:['../src/**']}}}),/layers\.rule/);
 assert.throws(()=>configOf({layers:{...BASE.layers,rule:{files:['src/**']}}}),/layers\.rule/);
 assert.throws(()=>configOf({pure:['db']}),/pure/);
 // The effects are what the rule layer may use and the names it may never use, not a list of forms or of modules banned.
 assert.throws(()=>configOf({effects:{modules:['fs'],env:true,fetch:true}}),/effects が/);
 assert.throws(()=>configOf({effects:{...BASE.effects,deniedNames:[]}}),/effects が/);
 assert.throws(()=>configOf({effects:{...BASE.effects,allowedGlobals:['process']}}),/deniedNames と allowedGlobals の両方に process/);
 assert.throws(()=>configOf({exceptions:[{kind:'layer',file:'src/a.mjs',uses:'src/b.mjs',count:1}]}),/exceptions\[0\]/);
 assert.throws(()=>configOf({exceptions:[{kind:'layer',file:'src/a.mjs',uses:'src/b.mjs',reason:'r'}]}),/exceptions\[0\]/);
 const x={kind:'effect',file:'src/a.mjs',uses:'node:fs',count:1,reason:'r'};
 assert.throws(()=>configOf({exceptions:[x,x]}),/同じ例外が 2 回/);
 assert.throws(()=>configOf({candidates:{fanIn:0,fanOut:1,lines:1,basis:'b'}}),/candidates/);
 assert.throws(()=>configOf({candidates:{fanIn:1,fanOut:1,lines:1}}),/candidates/);
});

test('an import against the table is a violation with its file and line; the allowed direction is not',()=>{
 const result=run({
  'src/rule-review.mjs':"import {x} from './io-review.mjs';\nexport const a=x;\n",
  'src/io-review.mjs':"import {a} from './rule-merge.mjs';\nexport const x=a;\n",
  'src/rule-merge.mjs':'export const a=1;\n',
  'src/cmd-review.mjs':"import {x} from './io-review.mjs';\nimport {a} from './rule-review.mjs';\nexport default [x,a];\n",
 });
 assert.deepEqual(result.violations.map(v=>[v.kind,v.file,v.line,v.uses,v.layer,v.toLayer]),[['layer','src/rule-review.mjs',1,'src/io-review.mjs','rule','io']]);
 assert.equal(result.count,1);
});

test('the rule layer may import only the modules it is allowed, in every spelling and every way of taking a module in',()=>{
 // One table: each banned spelling (with or without node:, a subpath, a package) by each of the ways of taking a module
 // in. The names imported never matter, so no form of reaching what a module gives has to be listed.
 const spellings=[
  ['node:process','node:process'],['process','node:process'],['node:fs','node:fs'],['fs','node:fs'],['node:fs/promises','node:fs'],['fs/promises','node:fs'],
  ['node:child_process','node:child_process'],['child_process','node:child_process'],['node:https','node:https'],['http','node:http'],['node:net','node:net'],
  ['node:module','node:module'],['node:vm','node:vm'],['node:os','node:os'],['node:worker_threads','node:worker_threads'],['some-package/sub','some-package'],['@scope/pkg/x','@scope/pkg'],
 ];
 const ways=[
  s=>`import x from '${s}';`,
  s=>`import {env as e} from '${s}';`,
  s=>`import {default as d} from '${s}';`,
  s=>`import * as n from '${s}';`,
  s=>`import '${s}';`,
  s=>`export * from '${s}';`,
  s=>`export {env as environment} from '${s}';`,
  s=>`export const a=()=>import('${s}').then(m=>m);`,
  s=>`export const a=()=>import(\`${s}\`);`,
  s=>`const r=require('${s}');`,
 ];
 for(const [spelling,uses] of spellings)for(const way of ways){
  const line=way(spelling)+'\n';
  const result=run({'src/rule-review.mjs':line,'src/io-review.mjs':line});
  // require is itself a banned name, so that way is also a violation of the name.
  const expected=line.includes('require')?[uses,'require'].sort():[uses];
  assert.deepEqual(brief(result.violations),expected.map(u=>`src/rule-review.mjs:1 ${u}`),line);
 }
 // An allowed module in any spelling is no violation, and neither is a relative import the table allows.
 const allowed=run({'src/rule-review.mjs':"import path from 'node:path';\nimport {join} from 'path';\nimport {createHash} from 'node:crypto';\nimport {a} from './rule-merge.mjs';\nexport const note='node:fs and process.env in a string';\n",'src/rule-merge.mjs':'export const a=1;\n'});
 assert.deepEqual(allowed.violations,[]);
 assert.equal(builtinName('node:fs/promises'),'fs');
});

test('the rule layer may not reference process, the global objects, fetch or code from strings, by any form',()=>{
 // Each line references a banned name; which property is read, or whether the name is copied, passed or destructured,
 // never matters. A global the language does not give (WebSocket, console) is banned too, unless the file declares it.
 const lines=[
  ['export const a=()=>process.env.HOME;','process'],
  ['export const a=()=>process.cwd();','process'],
  ["export const a=()=>process?.['env'];",'process'],
  ['export const a=()=>{const p=process;return p;};','process'],
  ['export const a=()=>({process});','process'],
  ['export const a=f=>f(process);','process'],
  ['const {env}=process;','process'],
  // A parameter named process is still the banned name: the parameter and its use are both counted.
  ['export const a=process=>process.env;',['process','process']],
  ['export const a=()=>globalThis.process;','globalThis'],
  ['export const a=()=>{const g=globalThis;return g;};','globalThis'],
  ['export const a=u=>fetch(u);','fetch'],
  ['export const a={get:fetch};','fetch'],
  ["export const a=()=>eval('1');",'eval'],
  ["export const a=()=>new Function('return 1');",'Function'],
  ["export const a=()=>require;",'require'],
  ['export const a=()=>self;','self'],
  ['export const a=()=>global;','global'],
  ['export const a=()=>window;','window'],
  ["export const a=()=>new WebSocket('wss://example.com');",'WebSocket'],
  ["export const a=()=>console.log('x');",'console'],
  ['export const a=()=>setTimeout(()=>1,1);','setTimeout'],
 ];
 for(const [line,uses] of lines){
  const result=run({'src/rule-review.mjs':line+'\n','src/io-review.mjs':line+'\n'});
  assert.deepEqual(brief(result.violations),[uses].flat().map(u=>`src/rule-review.mjs:1 ${u}`),line);
 }
 // The language's own objects, names the file declares, keys and properties named like a banned name, and text in a
 // string are no use.
 const harmless=[
  'const options={};',
  'export const a=(x,{env}=options)=>Math.max(JSON.stringify(x).length,new Map([[1,env]]).size,Number.parseInt("1",10));',
  'export const b={process:1,fetch:2}.process+options.process;',
  "export const c=()=>'process.env.HOME globalThis.fetch';",
  'class K{#self=1;get self(){return this.#self;}}',
  'export const d=new K().self;',
  'export const e=WebSocketLike=>WebSocketLike;',
 ].join('\n')+'\n';
 assert.deepEqual(run({'src/rule-review.mjs':harmless}).violations,[]);
});

test('the rule layer may import only files of the layers its row allows: a file with no layer, untracked or by path is a violation',()=>{
 const imports="import {gitFiles} from '../scripts/tool.mjs';\nimport {x} from './missing.mjs';\nimport {y} from '/abs/path.mjs';\nexport const a=()=>import('file:///abs/z.mjs');\nimport {h} from '../test/helper.mjs';\n";
 const tree={'src/rule-review.mjs':imports,'src/io-review.mjs':imports,'scripts/tool.mjs':'export const gitFiles=1;\n','test/helper.mjs':'export const h=1;\n'};
 const result=run(tree);
 assert.deepEqual(result.violations.map(v=>`${v.file}:${v.line} ${v.uses} ${v.toLayer??''}`),[
  'src/rule-review.mjs:1 scripts/tool.mjs （層なし）',
  'src/rule-review.mjs:2 src/missing.mjs （層なし）',
  'src/rule-review.mjs:3 /abs/path.mjs ',
  'src/rule-review.mjs:4 file:///abs/z.mjs ',
  'src/rule-review.mjs:5 test/helper.mjs （層なし）',
 ]);
});

test('an import whose specifier cannot be read is a violation in the rule layer and unread elsewhere',()=>{
 const dynamic="export const a=name=>import(name);\nexport const b=x=>import(`./${x}.mjs`);\nexport const c=name=>require(name);\n";
 const result=run({'src/rule-review.mjs':dynamic,'src/io-review.mjs':dynamic});
 assert.deepEqual(brief(result.violations),['src/rule-review.mjs:1 import()','src/rule-review.mjs:2 import()','src/rule-review.mjs:3 require','src/rule-review.mjs:3 require()']);
 assert.deepEqual(result.unread.map(u=>`${u.file}:${u.line} ${u.how}`),['src/io-review.mjs:1 import()','src/io-review.mjs:2 import()','src/io-review.mjs:3 require()']);
});

test('an fs write function or the fs module taken as a value writes where the check cannot see: unread',()=>{
 const writes=run({'src/io-review.mjs':"import fs from 'node:fs';\nconst w=fs.writeFileSync;\nexport const save=f=>w(f,'');\nexport const pass=helper=>helper(fs);\n"});
 assert.deepEqual(writes.unreadWrites.map(u=>`${u.line} ${u.how}`),['2 fs の書き込みの関数を値として使う','4 fs を値として使う']);
});

test('an exception covers only its file and what it names, with its reason; one nothing needs is a problem',()=>{
 const tree={
  'src/rule-review.mjs':"import fs from 'node:fs';\nexport const home=()=>process.env.HOME;\n",
  'src/rule-merge.mjs':"import fs from 'node:fs';\n",
 };
 const result=run(tree,{exceptions:[
  {kind:'effect',file:'src/rule-review.mjs',uses:'node:fs',count:1,reason:'実体を確かめる'},
  {kind:'layer',file:'src/rule-review.mjs',uses:'src/io-review.mjs',count:1,reason:'もう読み込まない'},
 ]});
 assert.deepEqual(brief(result.excepted),['src/rule-review.mjs:1 node:fs']);
 assert.equal(result.excepted[0].reason,'実体を確かめる');
 // Not the other effect of the same file, and not the same effect of another file.
 assert.deepEqual(brief(result.violations),['src/rule-merge.mjs:1 node:fs','src/rule-review.mjs:2 process']);
 assert.deepEqual(result.problems,[{problem:'stale-exception',file:'src/rule-review.mjs',kind:'layer',uses:'src/io-review.mjs'}]);
 assert.equal(result.count,3);
});

test('an exception covers the number of places it names: one more is a new violation, one fewer makes it wrong',()=>{
 const two="export const a=()=>process.env.A;\nexport const b=()=>process.env.B;\n";
 const exception=count=>({exceptions:[{kind:'effect',file:'src/rule-review.mjs',uses:'process',count,reason:'既定の環境'}]});
 const exact=run({'src/rule-review.mjs':two},exception(2));
 assert.deepEqual([exact.count,exact.excepted.length],[0,2]);
 // A third read of the environment in the same file is not hidden by the exception for the first two.
 const more=run({'src/rule-review.mjs':two+'export const c=()=>process.env.C;\n'},exception(2));
 assert.deepEqual(brief(more.violations),['src/rule-review.mjs:1 process','src/rule-review.mjs:2 process','src/rule-review.mjs:3 process']);
 assert.deepEqual(more.problems,[{problem:'exception-exceeded',file:'src/rule-review.mjs',kind:'effect',uses:'process',count:2,found:3}]);
 const fewer=run({'src/rule-review.mjs':'export const a=()=>process.env.A;\n'},exception(2));
 assert.deepEqual(fewer.violations,[]);
 assert.deepEqual(fewer.problems,[{problem:'exception-count-lower',file:'src/rule-review.mjs',kind:'effect',uses:'process',count:2,found:1}]);
});

test('an import that cannot be read outside the rule layer is unread and shown beside the violations, never counted as none',()=>{
 const result=run({
  'src/cmd-review.mjs':"export const load=name=>import(name);\nexport const also=()=>import('./rule-review.mjs');\n",
  'src/io-review.mjs':'export const pick=k=>import(k);\n',
  'src/rule-review.mjs':'export const a=1;\n',
 });
 assert.deepEqual(result.violations,[]);
 assert.deepEqual(result.unread.map(u=>`${u.file}:${u.line} ${u.how}`),['src/cmd-review.mjs:1 import()','src/io-review.mjs:1 import()']);
 assert.equal(result.count,0);
 assert.match(text(result),/違反 0・問題 0・例外で許した違反 0・候補 \d+・未確認 2/);
 assert.match(text(result),/違反 0 件は「読めた範囲に違反が無い」というだけで、安全の証拠ではない/);
});

test('a state file written by code of two domains is a candidate; a target with no file name is unread; neither fails',()=>{
 const result=run({
  'src/io-review.mjs':"import fs from 'node:fs';\nimport path from 'node:path';\nconst file=path.join(dir,'state.json');\nexport const save=v=>fs.writeFileSync(file,v);\nexport const any=(p,v)=>fs.writeFileSync(p,v);\n",
  'src/io-merge.mjs':"import fs from 'node:fs';\nexport const save=(dir,v)=>{fs.writeFileSync(`${dir}/state.json.tmp`,v);fs.renameSync(`${dir}/state.json.tmp`,`${dir}/state.json`);};\nexport const read=dir=>fs.openSync(`${dir}/other.json`,'r');\n",
 });
 assert.deepEqual(result.candidates.sharedState,[{name:'state.json',domains:['merge','review'],places:['src/io-merge.mjs:2','src/io-review.mjs:4']}]);
 assert.deepEqual(result.unreadWrites.map(u=>`${u.file}:${u.line}`),['src/io-review.mjs:5']);
 assert.equal(result.count,0);
 // An open for reading is no write.
 assert.equal(uses('src/x.mjs',"import fs from 'node:fs';\nfs.openSync('a.json','r');\n").writes.length,0);
});

test('a write through a bare fs name or a destructured one is a write; a computed fs call is unread',()=>{
 const result=run({
  'src/io-review.mjs':"import {writeFileSync as put} from 'node:fs';\nexport const save=(dir,v)=>put(dir+'/state.json',v);\n",
  'src/io-merge.mjs':"import fs from 'node:fs';\nconst {appendFileSync}=fs;\nexport const save=(dir,v)=>appendFileSync(`${dir}/state.json`,v);\nexport const any=(m,v)=>fs[m]('x.json',v);\n",
 });
 assert.deepEqual(result.candidates.sharedState,[{name:'state.json',domains:['merge','review'],places:['src/io-merge.mjs:3','src/io-review.mjs:2']}]);
 assert.deepEqual(result.unreadWrites.map(u=>`${u.file}:${u.line} ${u.how}`),['src/io-merge.mjs:4 fs の計算した名前の呼び出し']);
});

test('a file over a threshold of fan-in, fan-out or lines is a candidate with what it is over',()=>{
 const result=run({
  'src/rule-review.mjs':'export const a=1;\n'+Array.from({length:120},(_,i)=>`export const b${i}=${i};\n`).join(''),
  'src/io-review.mjs':"import {a} from './rule-review.mjs';\nexport const b=a;\n",
  'src/cmd-review.mjs':"import {a} from './rule-review.mjs';\nimport {b} from './io-review.mjs';\nimport {c} from './cmd-merge.mjs';\nexport default [a,b,c];\n",
  'src/cmd-merge.mjs':'export const c=1;\n',
 });
 assert.deepEqual(result.candidates.large.map(s=>[s.file,s.over]),[['src/rule-review.mjs',['fan-in','lines']],['src/cmd-review.mjs',['fan-out']]]);
 assert.equal(result.count,0);
});

test('the command exits 0, 2 on a new violation and 1 when it cannot check, in a Git repository',()=>{
 const dir=tempDir('asc-layer-check-');
 const write=(file,body)=>{fs.mkdirSync(path.dirname(path.join(dir,file)),{recursive:true});fs.writeFileSync(path.join(dir,file),body);};
 const git=(...args)=>{const r=spawnSync('git',[...ISOLATED_GIT_ARGS,...args],{cwd:dir,env:isolatedGitEnv(),encoding:'utf8'});assert.equal(r.status,0,r.stderr);};
 const cli=()=>spawnSync(process.execPath,[path.join(root,'scripts','layer-check.mjs'),'--root',dir],{encoding:'utf8'});
 try{
  write('.agent-skill-chain/file-roles.json',JSON.stringify({schema:'file-roles/v1',roles:{source:['src/**'],config:['.agent-skill-chain/*.json']}}));
  write(LAYER_FILE,JSON.stringify(BASE));
  write('src/rule-review.mjs','export const a=1;\n');write('src/io-review.mjs',"import fs from 'node:fs';\nexport const b=fs;\n");
  git('init','-q');git('add','-A');
  let r=cli();
  assert.equal(r.status,0,r.stdout+r.stderr);
  assert.match(r.stdout,/違反 0・問題 0/);
  // The counterexample: a rule file that starts a process.
  write('src/rule-merge.mjs',"import {spawnSync} from 'node:child_process';\nexport const run=()=>spawnSync('git');\n");git('add','-A');
  r=cli();
  assert.equal(r.status,2,r.stdout+r.stderr);
  assert.match(r.stdout,/src\/rule-merge\.mjs:1 規則の層が node:child_process を使う/);
  // A new file no layer matches fails too, before anyone writes an exception for it.
  fs.rmSync(path.join(dir,'src/rule-merge.mjs'));write('src/new-review.mjs','export const n=1;\n');git('add','-A');
  r=cli();
  assert.equal(r.status,2);
  assert.match(r.stdout,/unlabeled-layer","file":"src\/new-review\.mjs/);
  write(LAYER_FILE,JSON.stringify({...BASE,allowed:{rule:['rule']}}));
  r=cli();
  assert.equal(r.status,1);
  assert.match(r.stderr,/allowed に層 io の行が無い/);
  fs.rmSync(path.join(dir,LAYER_FILE));
  r=cli();
  assert.equal(r.status,1);
  assert.match(r.stderr,/file-layers\.json を読めない/);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});

test('this repository: every shipped code file has one layer and one domain, no violation is left, and a new one fails',()=>{
 const result=layerCheck(root);
 assert.deepEqual(result.problems,[]);
 assert.deepEqual(result.violations,[]);
 assert.ok(result.scope>0&&Object.keys(result.layers).length>=5);
 for(const file of fs.readdirSync(path.join(root,'src')).filter(f=>f.endsWith('.mjs')))
  assert.ok(result.files.some(f=>f.file===`src/${file}`&&f.layer&&f.domain),file);
 // The counterexample on the real table: a file at the path of a rule file that reads the environment fails at once,
 // and one that starts a process too; the exceptions of other files do not cover them.
 const config=readLayerConfig(fs.readFileSync(path.join(root,LAYER_FILE),'utf8'));
 const probe=check(['src/bash-writes.mjs'],()=>"import {spawnSync} from 'node:child_process';\nexport const home=()=>process.env.HOME;\n",config,()=>'source');
 assert.deepEqual(brief(probe.violations),['src/bash-writes.mjs:1 node:child_process','src/bash-writes.mjs:2 process']);
});
