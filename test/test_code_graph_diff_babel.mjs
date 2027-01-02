/**
 * The failure seen in review-run: the base is checked out clean into a temporary directory without node_modules, and an
 * extractor that imports @babel/parser (as scripts/fn-test-graph-extract.mjs does) stopped with ERR_MODULE_NOT_FOUND, so
 * the request had one failure line and no difference. The fixture is a project outside this repository whose extractor
 * imports the real @babel/parser, installed in the fixture's work tree only (a link to this repository's installed copy:
 * nothing is fetched). With the same dependency declarations, the base side is made and the difference is in the section.
 */
import {test} from 'node:test';import assert from 'node:assert/strict';
import fs from 'node:fs';import path from 'node:path';import {fileURLToPath} from 'node:url';import {spawnSync} from 'node:child_process';
import {codeGraphDiffSection,CODE_GRAPH_HEADING} from '../src/code-graph-diff.mjs';
import {tempDir} from './helpers/temp-dir.mjs';
import {directGit} from './helpers/direct-git.mjs';
// #2901: git without the macOS xcrun shim (direct-git.mjs, #2421), before the tests start any git.
directGit();

const GIT=['-c','user.name=t','-c','user.email=t@example.invalid','-c','commit.gpgsign=false','-c','core.hooksPath=/dev/null'];
const git=(repo,...args)=>{const p=spawnSync('git',[...GIT,...args],{cwd:repo,encoding:'utf8'});assert.equal(p.status,0,p.stderr);return p.stdout.trim();};
const INSTALLED=path.join(path.dirname(fileURLToPath(import.meta.url)),'..','node_modules','@babel','parser');
// One operation per exported function of src/app.js, found by parsing it with @babel/parser.
const EXTRACTOR=`import fs from 'node:fs';import path from 'node:path';import {parse} from '@babel/parser';
fs.readFileSync(0,'utf8');
const ast=parse(fs.readFileSync(path.join(process.argv[2],'src/app.js'),'utf8'),{sourceType:'module'});
const nodes=ast.program.body.filter(s=>s.type==='ExportNamedDeclaration'&&s.declaration?.type==='FunctionDeclaration')
 .map(s=>({id:'operation:'+s.declaration.id.name,kind:'operation',file:'src/app.js',line:s.loc.start.line,props:{method:'POST',contract:false,routed:true}}));
process.stdout.write(JSON.stringify({nodes,edges:[],unread:[],coverage:[]}));
`;

test('a base checked out without node_modules still runs an extractor that imports @babel/parser',async t=>{
 assert.ok(fs.existsSync(path.join(INSTALLED,'package.json')),'@babel/parser is installed in this repository (npm ci)');
 const root=tempDir('asc-code-graph-babel-');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const repo=path.join(root,'repo');
 const write=(name,body)=>{fs.mkdirSync(path.dirname(path.join(repo,name)),{recursive:true});fs.writeFileSync(path.join(repo,name),body);};
 write('.agent-skill-chain/code-graph.json',JSON.stringify({schema:'code-graph-config/v1',
  extractors:[{name:'babel',command:[process.execPath,'scripts/extract.mjs'],covers:['scripts/**','src/**']}],
  ignored:[{files:'.agent-skill-chain/**',reason:'ASC の設定'},{files:'package*.json',reason:'依存の宣言'}]}));
 write('.gitignore','node_modules/\n');
 write('package.json',JSON.stringify({name:'fixture',private:true,type:'module',dependencies:{'@babel/parser':'7.29.21'}},null,1));
 write('scripts/extract.mjs',EXTRACTOR);write('src/app.js','export function send(){}\n');
 git(repo,'init','-q','-b','main');git(repo,'add','-A');git(repo,'commit','-qm','base');const base=git(repo,'rev-parse','HEAD');
 git(repo,'checkout','-qb','feature/1');
 // Installed in the work tree only, ignored by Git, as `npm ci` would leave it.
 fs.mkdirSync(path.join(repo,'node_modules','@babel'),{recursive:true});
 fs.symlinkSync(INSTALLED,path.join(repo,'node_modules','@babel','parser'),process.platform==='win32'?'junction':'dir');
 write('src/app.js','export function send(){}\nexport function refund(){}\n');git(repo,'add','-A');git(repo,'commit','-qm','change');
 const head=git(repo,'rev-parse','HEAD');
 const lines=await codeGraphDiffSection({worktree:repo,base,head,decide:()=>null});
 const text=lines.join('\n');
 assert.equal(lines[0],CODE_GRAPH_HEADING);
 assert.doesNotMatch(text,/@babel\/parser|ERR_MODULE_NOT_FOUND|作れない/,text);
 assert.match(text,/- HEAD: 点 2・線 0・読めない所 0。base: 点 1・線 0・読めない所 0/,text);
 assert.match(text,/増えた点 operation:refund（src\/app\.js:2）/,text);
});
