import {tempDir} from './helpers/temp-dir.mjs';
/**
 * code-graph check, stage 3: called from the project's testCommand. In a sample repository whose base declares the
 * check, `review-run --pre-commit` (before a commit) and `local-check` (a clean checkout of the PR HEAD) stop on a
 * problem and pass without one. The commands run as the user runs them: the CLI in a child process, the sample's own
 * extractor, Git.
 */
import {test} from 'node:test';import assert from 'node:assert/strict';
import fs from 'node:fs';import path from 'node:path';import {spawnSync} from 'node:child_process';import {fileURLToPath} from 'node:url';
import {codeGraphCheck} from '../src/code-graph-check.mjs';
import {failedTests} from '../src/review-run.mjs';

const cli=fileURLToPath(new URL('../bin/asc-v05.mjs',import.meta.url));
const allow=()=>null;
const GIT=['-c','user.name=t','-c','user.email=t@example.invalid','-c','commit.gpgsign=false','-c','core.hooksPath=/dev/null'];
const git=(repo,...args)=>{const p=spawnSync('git',[...GIT,...args],{cwd:repo,encoding:'utf8'});assert.equal(p.status,0,p.stderr);return p.stdout.trim();};
// Only the variables a child needs: no Host session (CLAUDE_*), no Git directory of the caller.
// ASC_TEST_SLOTS 0: the CLI runs here take no machine-wide test slot (this environment drops the marker of the slot the
// test run is in, and they would wait on it).
const childEnv=()=>{const env={PATH:process.env.PATH,HOME:process.env.HOME,TMPDIR:process.env.TMPDIR,ASC_TEST_SLOTS:'0'};if(process.platform==='win32')env.SystemRoot=process.env.SystemRoot;return Object.fromEntries(Object.entries(env).filter(([,v])=>v!==undefined));};
const asc=(cwd,...args)=>spawnSync(process.execPath,[cli,...args],{cwd,encoding:'utf8',env:childEnv(),timeout:120000});

// The sample's "source" is graph.json; its extractor prints it. A small application: one guarded operation.
const N=(id,kind,line,props)=>({id,kind,file:'graph.json',line,...(props?{props}:{})});
const E=(kind,from,to,line)=>({kind,from,to,file:'graph.json',line});
const clean=()=>({
 nodes:[N('operation:listUsers','operation',2,{method:'GET',contract:false,routed:true}),N('permission:can_manage','permission',3,{read_only:false}),
  N('role:Admin','role',4),N('test:t','test',5),N('screen:/users','screen',6)],
 edges:[E('requires','operation:listUsers','permission:can_manage',2),E('granted_to','permission:can_manage','role:Admin',3),
  E('covers','test:t','permission:can_manage',5),E('refuses','test:t','operation:listUsers',5),E('may_call','screen:/users','operation:listUsers',6)],
 unread:[],coverage:[{what:'sample',total:1,projected:1}],
});
// An operation nothing guards and no screen calls: undecided-permission and uncalled-operation.
const broken=(n=1)=>{const g=clean();for(let i=0;i<n;i++)g.nodes.push(N(`operation:delete${i}`,'operation',7+i,{method:'DELETE',contract:false,routed:true}));return g;};
const EXTRACTOR=`import fs from 'node:fs';import path from 'node:path';
fs.readFileSync(0,'utf8');
process.stdout.write(fs.readFileSync(path.join(process.argv[2],'graph.json'),'utf8'));
`;
// The base (main) holds the configuration, the extractor and the declaration; work goes on a branch.
function sample(t,{testCommand,files={}}={}){
 const root=tempDir('asc-code-graph-stage3-');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const repo=path.join(root,'repo');fs.mkdirSync(path.join(repo,'.agent-skill-chain'),{recursive:true});fs.mkdirSync(path.join(repo,'scripts'));
 const write=(name,body)=>{fs.mkdirSync(path.dirname(path.join(repo,name)),{recursive:true});fs.writeFileSync(path.join(repo,name),body);};
 write('scripts/extract.mjs',EXTRACTOR);write('graph.json',JSON.stringify(clean(),null,1));
 write('.agent-skill-chain/code-graph.json',JSON.stringify({schema:'code-graph-config/v1',
  extractors:[{name:'sample',command:[process.execPath,'scripts/extract.mjs'],covers:['graph.json','scripts/**','test/**']}],
  ignored:[{files:'.agent-skill-chain/**',reason:'ASC の設定'}]}));
 write('.agent-skill-chain/light-path.json',JSON.stringify({enabled:false,testCommand:testCommand??[process.execPath,cli,'code-graph','check','.']}));
 for(const [name,body] of Object.entries(files))write(name,body);
 git(repo,'init','-q','-b','main');git(repo,'add','-A');git(repo,'commit','-qm','base');git(repo,'checkout','-qb','feature/1-sample');
 const base=git(repo,'rev-parse','HEAD');
 return {root,repo,base,
  graph:g=>fs.writeFileSync(path.join(repo,'graph.json'),JSON.stringify(g,null,1)),
  // --host claude: outside a Claude Code session review-run launches no Reviewer unless the user chose Claude Code; the
  // test before the commit launches none either way.
  preCommit:()=>asc(root,'review-run',repo,'--pre-commit','--base','main','--issue','1','--host','claude'),
  commit:message=>{git(repo,'add','-A');git(repo,'commit','-qm',message);return git(repo,'rev-parse','HEAD');},
  localCheck:head=>{const p=asc(root,'local-check',repo,'--head',head,'--base',base);const r=JSON.parse(p.stdout);t.after(()=>fs.rmSync(path.dirname(r.evidence),{recursive:true,force:true}));return {status:p.status,r,log:fs.readFileSync(r.log,'utf8')};},
 };
}

test('stage 3: in a sample whose base declares the check, review-run --pre-commit and local-check stop on a problem and pass without one',async t=>{
 const s=sample(t);
 // A problem: the test before the commit fails, nothing is committed, and the stop names the count and the problem.
 s.graph(broken());
 const pre=s.preCommit();
 assert.equal(pre.status,2,pre.stdout+pre.stderr);
 assert.match(pre.stdout,/^ASC review-run: test（.*）が失敗した（exit 2）。commitしていない。Reviewerを起動していない。/);
 assert.match(pre.stdout,/落ちたtest: ✖ 結果: problem 2、known 0、excluded 0、unsure 0。problem があるので失敗（終了コード 2） \/ ✖ uncalled-operation operation:delete0（graph\.json:7）[^/]* \/ ✖ undecided-permission operation:delete0（graph\.json:7）/);
 assert.equal(git(s.repo,'rev-parse','HEAD'),s.base,'no commit');assert.match(git(s.repo,'status','--porcelain'),/graph\.json/);
 // The same change committed: local-check runs the base's testCommand in a clean checkout of that HEAD and fails.
 const bad=s.localCheck(s.commit('problem'));
 assert.equal(bad.status,2);assert.equal(bad.r.passed,false);assert.equal(bad.r.exitCode,2);assert.equal(bad.r.unchanged,true);
 assert.deepEqual(bad.r.command,[process.execPath,cli,'code-graph','check','.']);
 assert.match(bad.log,/^✖ undecided-permission operation:delete0（graph\.json:7）/m);
 // Fixed: both pass; the results were written outside the repository, so the clean checkout stays unchanged.
 s.graph(clean());
 const ok=s.preCommit();
 assert.equal(ok.status,0,ok.stdout+ok.stderr);assert.match(ok.stdout,/commitの前のtest 成功（.*。件数の行なし。試験\d+分\d+秒）/);
 const good=s.localCheck(s.commit('fixed'));
 assert.equal(good.status,0,good.log);assert.equal(good.r.passed,true);assert.equal(good.r.unchanged,true);
 assert.doesNotMatch(good.log,/✖/);
});

// An entry such as `npm test` or `make verify` keeps testCommand fixed: what it runs is read from the PR's tree, so a
// check added inside it works in the PR that adds it, and the project's tests give the count line. The reporter is named:
// Node 22 uses TAP when the output is not a terminal (review-run writes it to a file), Node 23 and later spec.
const ENTRY=checks=>`import {spawnSync} from 'node:child_process';
const steps=[[process.execPath,['--test','--test-reporter=spec']]${checks?`,[process.execPath,[${JSON.stringify(cli)},'code-graph','check','.']]`:''}];
let failed=0;for(const [cmd,args] of steps){const p=spawnSync(cmd,args,{stdio:'inherit'});if(p.status!==0)failed=p.status??1;}
process.exitCode=failed;
`;
test('stage 3: a check added inside the project\'s test entry stops the PR that adds it, beside the tests\' count line',async t=>{
 const s=sample(t,{testCommand:[process.execPath,'scripts/verify.mjs'],files:{'scripts/verify.mjs':ENTRY(false),'test/a.test.mjs':"import {test} from 'node:test';test('ok',()=>{});\n"}});
 s.graph(broken());
 // Before the entry runs the check, the problem goes unseen: the check works only where it is called.
 const unseen=s.preCommit();
 assert.equal(unseen.status,0,unseen.stdout);assert.match(unseen.stdout,/commitの前のtest 成功（.*ℹ tests 1、ℹ pass 1、ℹ fail 0。試験\d+分\d+秒）/);
 fs.writeFileSync(path.join(s.repo,'scripts/verify.mjs'),ENTRY(true));
 const stopped=s.preCommit();
 assert.equal(stopped.status,2,stopped.stdout);assert.match(stopped.stdout,/落ちたtest: ✖ 結果: problem 2[^/]* \/ ✖ uncalled-operation operation:delete0/);
 s.graph(clean());
 const passed=s.preCommit();
 assert.equal(passed.status,0,passed.stdout);assert.match(passed.stdout,/commitの前のtest 成功（.*ℹ tests 1、ℹ pass 1、ℹ fail 0。試験\d+分\d+秒）/);
});

test('stage 3: a change that deletes the configuration fails the declared check instead of passing it',async t=>{
 const s=sample(t);
 fs.rmSync(path.join(s.repo,'.agent-skill-chain/code-graph.json'));
 const pre=s.preCommit();
 assert.equal(pre.status,2,pre.stdout);
 assert.match(pre.stdout,/が失敗した（exit 1）。commitしていない。[^\n]*落ちたtest: [^\n]*code-graph\.json が無い。code-graph check は設定の無い project を合格にしない/);
 assert.equal(git(s.repo,'rev-parse','HEAD'),s.base,'no commit');
});

test('a failing report names its problem count first, then each problem, in the lines a caller shows of a failed test',async t=>{
 const s=sample(t);s.graph(broken(4));
 const result=await codeGraphCheck(s.repo,{outputDir:path.join(s.root,'out'),decide:allow});
 assert.equal(result.exitCode,2);
 const shown=failedTests(result.report);
 // 4 operations give 8 problems; only 5 lines are shown, and the first says there are 8.
 assert.equal(shown.length,5);
 assert.match(shown[0],/^✖ 結果: problem 8、/);
 assert(shown.slice(1).every(l=>/^✖ (?:uncalled-operation|undecided-permission) operation:delete\d/.test(l)),shown.join('\n'));
 // Nothing else carries the mark: known, excluded and unsure rows and the passing result line stay as they were.
 assert.equal(result.report.split('\n').filter(l=>l.startsWith('✖')).length,9);
 s.graph(clean());
 const passing=await codeGraphCheck(s.repo,{outputDir:path.join(s.root,'out2'),decide:allow});
 assert.equal(passing.exitCode,0);assert.doesNotMatch(passing.report,/✖/);assert.match(passing.report,/^結果: problem 0、/m);
});
