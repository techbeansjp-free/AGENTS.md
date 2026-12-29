import {tempDir,withOwnTmp} from './helpers/temp-dir.mjs';
/**
 * The 「コードグラフの差」 section when the project's extractor imports a package from node_modules. The base is checked
 * out clean (no node_modules): with the same dependency declarations as the work tree, the base's extractor uses the
 * work tree's installed packages; with different declarations, or with no packages installed, the base side is 未確認,
 * never "no difference". The fixture is a project outside this repository with its own hand-written package.
 */
import {test} from 'node:test';import assert from 'node:assert/strict';
import fs from 'node:fs';import path from 'node:path';import {spawnSync} from 'node:child_process';
import {codeGraphDiffSection,codeGraphUnconfirmed,isDependencyDeclaration,failureLine,CODE_GRAPH_HEADING} from '../src/code-graph-diff.mjs';
import {runReviewRun} from '../src/review-run.mjs';
import {setup,INITIAL,git as fixtureGit} from './helpers/review-run-fixtures.mjs';

const GIT=['-c','user.name=t','-c','user.email=t@example.invalid','-c','commit.gpgsign=false','-c','core.hooksPath=/dev/null'];
const git=(repo,...args)=>{const p=spawnSync('git',[...GIT,...args],{cwd:repo,encoding:'utf8'});assert.equal(p.status,0,p.stderr);return p.stdout.trim();};
const allow=()=>null;
// The extractor needs the package: without it, it cannot even start (ERR_MODULE_NOT_FOUND).
const EXTRACTOR=`import fs from 'node:fs';import path from 'node:path';import {graphOf} from 'fixture-graph-reader';
fs.readFileSync(0,'utf8');
process.stdout.write(JSON.stringify(graphOf(fs.readFileSync(path.join(process.argv[2],'graph.json'),'utf8'))));
`;
const PACKAGE={name:'fixture-graph-reader',version:'1.0.0',type:'module',exports:'./index.js'};
const N=(id,kind,line)=>({id,kind,file:'src/app.js',line,props:{method:'POST',contract:false,routed:true}});
const graph=ids=>({nodes:ids.map((id,i)=>N(id,'operation',i+1)),edges:[],unread:[],coverage:[]});
const lock=version=>JSON.stringify({name:'fixture',lockfileVersion:3,packages:{'':{dependencies:{'fixture-graph-reader':version}},'node_modules/fixture-graph-reader':{version}}},null,1);

function project(t,{installed=true}={}){
 const root=tempDir('asc-code-graph-deps-');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const repo=path.join(root,'repo');
 const write=(name,body)=>{fs.mkdirSync(path.dirname(path.join(repo,name)),{recursive:true});fs.writeFileSync(path.join(repo,name),body);};
 write('.agent-skill-chain/code-graph.json',JSON.stringify({schema:'code-graph-config/v1',
  extractors:[{name:'sample',command:[process.execPath,'scripts/extract.mjs'],covers:['graph.json','scripts/**','src/**']}],
  ignored:[{files:'.agent-skill-chain/**',reason:'ASC の設定'},{files:'package*.json',reason:'依存の宣言'}]}));
 write('.gitignore','node_modules/\n');
 write('package.json',JSON.stringify({name:'fixture',private:true,type:'module',dependencies:{'fixture-graph-reader':'1.0.0'}},null,1));
 write('package-lock.json',lock('1.0.0'));
 write('scripts/extract.mjs',EXTRACTOR);write('graph.json',JSON.stringify(graph(['operation:send'])));write('src/app.js','// app\n');
 git(repo,'init','-q','-b','main');git(repo,'add','-A');git(repo,'commit','-qm','base');git(repo,'checkout','-qb','feature/1');
 // Installed in the work tree only (ignored by Git), as `npm ci` would leave it: never fetched.
 const pkg=path.join(repo,'node_modules','fixture-graph-reader');
 if(installed){
  fs.mkdirSync(pkg,{recursive:true});fs.writeFileSync(path.join(pkg,'package.json'),JSON.stringify(PACKAGE));
  fs.writeFileSync(path.join(pkg,'index.js'),'export const graphOf=text=>JSON.parse(text);\n');
 }
 return {root,repo,pkg,base:git(repo,'rev-parse','HEAD'),write,
  commit:()=>{git(repo,'add','-A');git(repo,'commit','-qm','change');return git(repo,'rev-parse','HEAD');}};
}

test('the base extractor imports a package the work tree installed when both declare the same dependencies',async t=>{
 const s=project(t);
 s.write('graph.json',JSON.stringify(graph(['operation:send','operation:refund'])));const head=s.commit();
 // In a temporary directory of its own: only this run's checkout of the base counts, not another test's in use. A
 // non-empty checkout of another run, in the machine's temporary directory meanwhile, does not count.
 const other=tempDir('asc-code-graph-base-');t.after(()=>fs.rmSync(other,{recursive:true,force:true}));
 fs.mkdirSync(path.join(other,'checkout'));fs.writeFileSync(path.join(other,'checkout','in-use'),'x');
 const {lines,left}=await withOwnTmp(async tmp=>{
  const made=await codeGraphDiffSection({worktree:s.repo,base:s.base,head,decide:allow});
  return {lines:made,left:fs.readdirSync(tmp).filter(n=>n.startsWith('asc-code-graph-base-'))};
 });
 const text=lines.join('\n');
 assert.equal(lines[0],CODE_GRAPH_HEADING);
 assert.equal(codeGraphUnconfirmed(lines),false,text);
 assert.match(text,/- HEAD: 点 2・線 0・読めない所 0。base: 点 1・線 0・読めない所 0/);
 assert.match(text,/増えた点 operation:refund（src\/app\.js:2）/);
 // No change in the graph: "no difference" is said only when both sides were made; the link adds no file to the base.
 s.write('src/app.js','// app v2\n');const same=s.commit();
 const unchanged=(await codeGraphDiffSection({worktree:s.repo,base:same,head:same,decide:allow})).join('\n');
 assert.match(unchanged,/- 比べた範囲に差は無い/);assert.doesNotMatch(unchanged,/未確認/);
 // The work tree's packages are only read, and the checkout with its link is gone.
 assert.ok(fs.existsSync(path.join(s.pkg,'index.js')));
 assert.deepEqual(left,[],'the checkout of the base is removed');
 assert.equal(git(s.repo,'status','--porcelain'),'');
});

// A package that is the project's own code, linked from node_modules (npm/Yarn workspaces: node_modules/@x/lib ->
// ../../packages/lib). The base's extractor would read HEAD's copy through the work tree's node_modules.
const LIB_EXTRACTOR=from=>`import fs from 'node:fs';import path from 'node:path';import {graphOf} from 'fixture-graph-reader';import {extra} from '${from}';
fs.readFileSync(0,'utf8');
const g=graphOf(fs.readFileSync(path.join(process.argv[2],'graph.json'),'utf8'));
g.nodes.push(...extra.map((id,i)=>({id,kind:'operation',file:'src/app.js',line:50+i,props:{method:'POST',contract:false,routed:true}})));
process.stdout.write(JSON.stringify(g));
`;
const lib=ids=>`export const extra=${JSON.stringify(ids)};\n`;
const dirLink=(target,link)=>{fs.mkdirSync(path.dirname(link),{recursive:true});fs.symlinkSync(target,link,process.platform==='win32'?'junction':'dir');};
function workspace(t,{through=false}={}){
 const s=project(t);
 s.write('packages/lib/package.json',JSON.stringify({name:'@x/lib',version:'1.0.0',type:'module',exports:'./index.js'}));
 s.write('packages/lib/index.js',lib(['operation:lib']));
 dirLink(path.join('..','..','packages','lib'),path.join(s.repo,'node_modules','@x','lib'));
 if(through){
  // A registry package (a real directory) that imports the workspace package: Node finds it from the work tree.
  const foo=path.join(s.repo,'node_modules','fixture-foo');fs.mkdirSync(foo,{recursive:true});
  fs.writeFileSync(path.join(foo,'package.json'),JSON.stringify({name:'fixture-foo',version:'1.0.0',type:'module',exports:'./index.js'}));
  fs.writeFileSync(path.join(foo,'index.js'),"export {extra} from '@x/lib';\n");
 }
 s.write('scripts/extract.mjs',LIB_EXTRACTOR(through?'fixture-foo':'@x/lib'));
 return {...s,base:s.commit()};
}

test('a package linked to the project\'s own files the change touched leaves the base side 未確認, however it is reached',async t=>{
 for(const through of [false,true]){
  const s=workspace(t,{through});
  s.write('packages/lib/index.js',lib(['operation:lib','operation:lib2']));const head=s.commit();
  const lines=await codeGraphDiffSection({worktree:s.repo,base:s.base,head,decide:allow});
  const text=lines.join('\n');
  assert.ok(codeGraphUnconfirmed(lines),text);
  assert.match(text,/- 未確認：base 側の差（依存の package が、この変更で変えた file を指す: node_modules\/@x\/lib -> packages\/lib）/,text);
  assert.doesNotMatch(text,/差は無い|増えた点|消えた点|^- 差:/m);
  assert.equal(fs.readlinkSync(path.join(s.repo,'node_modules','@x','lib')),path.join('..','..','packages','lib'),'the work tree is not changed');
 }
});

test('a package linked to the project\'s own files the change did not touch reads what the base holds',async t=>{
 const s=workspace(t,{through:true});
 s.write('graph.json',JSON.stringify(graph(['operation:send','operation:refund'])));const head=s.commit();
 const text=(await codeGraphDiffSection({worktree:s.repo,base:s.base,head,decide:allow})).join('\n');
 assert.match(text,/- HEAD: 点 3・線 0・読めない所 0。base: 点 2・線 0・読めない所 0/,text);
 assert.match(text,/増えた点 operation:refund/);assert.doesNotMatch(text,/未確認/);
});

test('a package linked to the project itself makes any change leave the base side 未確認',async t=>{
 const s=project(t);
 dirLink('..',path.join(s.repo,'node_modules','fixture-self'));
 s.write('src/app.js','// app v2\n');const head=s.commit();
 const text=(await codeGraphDiffSection({worktree:s.repo,base:s.base,head,decide:allow})).join('\n');
 assert.match(text,/- 未確認：base 側の差（依存の package が、この変更で変えた file を指す: node_modules\/fixture-self -> \.）/,text);
});

test('review-run says in its output that the difference is 未確認, and not when it was compared',async t=>{
 const f=setup(t,{testCommand:true});fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 fs.writeFileSync(path.join(f.repo,'lib/calc.mjs'),'export const add=(a,b)=>a+b+0;\n');fixtureGit(f.repo,'add','-A');fixtureGit(f.repo,'commit','-qm','change');
 const unknown=await runReviewRun([f.repo,'--base','main','--request-file',f.requestFile],{...f.deps,codeGraphDiff:async()=>[CODE_GRAPH_HEADING,failureLine('抽出器が失敗した')]});
 assert.equal(unknown.exitCode,0,unknown.stdout);
 assert.match(unknown.stdout,/ASC review-run: コードグラフの差は未確認（差が無いのではなく、分からない/);
 assert.match(f.launches()[0].input,/- 未確認：コードグラフの差を出せない（抽出器が失敗した）/);
 const g=setup(t,{testCommand:true});fs.writeFileSync(g.requestFile,'原文');g.review(INITIAL);
 fs.writeFileSync(path.join(g.repo,'lib/calc.mjs'),'export const add=(a,b)=>a+b+0;\n');fixtureGit(g.repo,'add','-A');fixtureGit(g.repo,'commit','-qm','change');
 const compared=await runReviewRun([g.repo,'--base','main','--request-file',g.requestFile],{...g.deps,codeGraphDiff:async()=>[CODE_GRAPH_HEADING,'- 比べた範囲に差は無い']});
 assert.equal(compared.exitCode,0,compared.stdout);
 assert.doesNotMatch(compared.stdout,/コードグラフの差は未確認/);
});

test('different dependency declarations leave the base side 未確認, never a difference or none',async t=>{
 const s=project(t);
 s.write('package-lock.json',lock('1.0.1'));s.write('graph.json',JSON.stringify(graph(['operation:send','operation:refund'])));const head=s.commit();
 const lines=await codeGraphDiffSection({worktree:s.repo,base:s.base,head,decide:allow});
 const text=lines.join('\n');
 assert.ok(codeGraphUnconfirmed(lines),text);
 assert.match(text,/- 未確認：base 側の差（依存の宣言が違う: package-lock\.json）/);
 assert.match(text,/- HEAD: 点 2・線 0・読めない所 0。base: 未確認/);
 assert.doesNotMatch(text,/差は無い|増えた点|消えた点|^- 差:/m);
 // A declaration changed but not committed counts too: node_modules was installed for the work tree's files.
 const t2=project(t);t2.write('package.json',JSON.stringify({name:'fixture',private:true,type:'module',dependencies:{'fixture-graph-reader':'2.0.0'}}));
 const dirty=(await codeGraphDiffSection({worktree:t2.repo,base:t2.base,head:t2.base,decide:allow})).join('\n');
 assert.match(dirty,/未確認：base 側の差（依存の宣言が違う: package\.json）/);
});

test('with no packages installed in the work tree the base side is 未確認 and says so, not "no difference"',async t=>{
 const s=project(t,{installed:false});
 const lines=await codeGraphDiffSection({worktree:s.repo,base:s.base,head:s.base,decide:allow});
 const text=lines.join('\n');
 assert.ok(codeGraphUnconfirmed(lines),text);
 // HEAD (the work tree) is made first and fails the same way: the reason is said, never "no difference".
 assert.match(text,/- 未確認：コードグラフの差を出せない（HEAD のコードグラフを作れない: .*抽出器 sample が失敗した/);
 assert.doesNotMatch(text,/差は無い/);
 // HEAD no longer needs the package but the base's extractor does: the base side names the missing node_modules.
 s.write('scripts/extract.mjs',EXTRACTOR.replace(/import \{graphOf\} from 'fixture-graph-reader';/,'const graphOf=text=>JSON.parse(text);'));const head=s.commit();
 const base=await codeGraphDiffSection({worktree:s.repo,base:s.base,head,decide:allow});
 assert.ok(codeGraphUnconfirmed(base),base.join('\n'));
 assert.match(base.join('\n'),/- 未確認：コードグラフの差を出せない（base（[a-f0-9]{40}）のコードグラフを作れない: .*作業 tree に node_modules が無いので/);
});

test('the dependency declarations are package.json and the lockfiles, outside node_modules',()=>{
 for(const file of ['package.json','package-lock.json','npm-shrinkwrap.json','yarn.lock','pnpm-lock.yaml','pnpm-workspace.yaml','bun.lock','bun.lockb','packages/a/package.json'])
  assert.ok(isDependencyDeclaration(file),file);
 for(const file of ['node_modules/x/package.json','src/package.mjs','package.json.bak','docs/yarn.lock.md'])assert.equal(isDependencyDeclaration(file),false,file);
});
