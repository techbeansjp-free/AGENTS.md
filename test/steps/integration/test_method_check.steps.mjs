// Moved 1:1 from test/test_method_check.mjs by scripts/bdd-codemod.mjs; the feature is test/features/integration/test_method_check.feature.
const __origUrl=new URL('../../test_method_check.mjs',import.meta.url).href;
import {tempDir} from '../../helpers/temp-dir.mjs';
import {assertLinear} from '../../helpers/linear-time.mjs';
/**
 * #2179: 「書く前に」(implementation.md) asks the implementer to decide the behaviour as scenarios, choose a design and
 * a verification technique, and leave the result in the tests added with the change (nothing in the commit message).
 * src/method-check.mjs reads that record (never a gate) for risk-check's verdict line and the first review's request.
 */
import {Then,nodeTest} from '../../support/node-test.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {GUIDANCE_MAX_BYTES,SECTIONS,guidanceOf,sectionText} from '../../../src/guidance-section.mjs';
import {METHODS,METHOD_HEADING,isTestFile,methodLine,methodRecord,methodRecordOf,methodRequestSection,methodReviewSection,scenarioNames} from '../../../src/method-check.mjs';
import {riskCheck,verdictLine} from '../../../src/risk-check.mjs';
const root=fileURLToPath(new URL('..',__origUrl));
const md=fs.readFileSync(path.join(root,'skills/asc/references/implementation.md'),'utf8');
const section=sectionText(md,METHOD_HEADING);

Then(...nodeTest('the section: within 760 characters and 1,880 B; the self-questions, the scenarios first, then design and verification; the result is left in the tests',undefined,()=>{
 assert(section,'the section is in implementation.md');
 // The cap set for the section. Well under the hook's limit, over which nothing of it would be given.
 // #2348: +101 characters (+293 B) for the five design questions answered in the plan (600 before).
 // +57 characters (+145 B) for the question of which logs an added operation, API, job or AI call leaves (710 before).
 assert([...section].length<=760,`${[...section].length} characters`);
 assert(Buffer.byteLength(section)<=1880&&Buffer.byteLength(section)<=GUIDANCE_MAX_BYTES,`${Buffer.byteLength(section)} B`);
 for(const want of ['根本の原因','症状を隠す','より単純な構造','その場限り','前提','照らせなかった前提は報告に未確認と書く','許可の範囲で',
  '設計の問い','計画で各1行で答え','責務はどの層・境界','確立した方法','共通化できる既存のコード','依存の向きと循環','セキュリティの境界','何をどのログに残すか','#ログを決めるとき','Given・When・Thenのscenario','正常・拒否・境界','要求が定めない入力の扱い（正規化・拒否・変更前のまま）','scenarioごとにtestの名前か表の行を、実装と同じ編集で足す','別fileにしない','`.feature`','下に限らず','testに表す','既存の設計に従う'])
  assert(section.includes(want),want);
 // Nothing is asked of the commit message (a self-declaration, and a line in the commits of the user's repository).
 assert(!/commit|ASC-Method/.test(section));
 // The order: the questions, the behaviour (scenarios), then design, then verification.
 const at=w=>section.indexOf(w);
 assert(at('根本の原因')<at('Given')&&at('Given')<at('- context')&&at('- unix')<at('- partition'));
 // General rules: no file name, identifier, tool of this repository or word of one task.
 for(const w of [/\.mjs|\.js|src\//,/[A-Za-z_]{3,}\(/,/guard|hook|risk-check|bench|verdict|worktree/i,/Reviewer|Medium|High|Low/,/schemaVersion|tags?\b|notes?\b|invoice|coupon|クーポン|タグ|請求書|見積|10%|1円/i])assert(!w.test(section),`${w}`);
 // The entry does not grow: the section comes by the hook and by start.
 assert(!fs.readFileSync(path.join(root,'skills/asc/SKILL.md'),'utf8').includes(`#${METHOD_HEADING}`));
},{mayskip:false}));

Then(...nodeTest('the names of the list are the names the check knows, in order; each line is the name and when it applies, nothing more',undefined,()=>{
 const items=section.split('\n').filter(l=>l.startsWith('- ')).map(l=>/^- ([a-z-]+)(（設計）)?：(.+)$/.exec(l));
 assert(items.every(Boolean),'every item is `- name：when`');
 assert.deepEqual(items.map(m=>({name:m[1],kind:m[2]?'design':'verification'})),METHODS);
 for(const m of items)assert(!m[3].includes('。')&&[...m[0]].length<=40,m[0]);
},{mayskip:false}));

Then(...nodeTest('scenario names: the name of a test or scenario on an added line, in the common forms of several languages; comments and rows without a name give none',undefined,()=>{
 const table=[
  ["test('given an empty list, when merged, then the other list is returned', () => {",'given an empty list, when merged, then the other list is returned'],
  ['  it("rejects a missing id and keeps the record", async () => {','rejects a missing id and keeps the record'],
  ['describe(`保存した後に読み直すと同じ形`, () => {','保存した後に読み直すと同じ形'],
  ["  it 'returns nil for an unknown key' do",'returns nil for an unknown key'],
  ['def test_rejects_negative_amount(self):','test_rejects_negative_amount'],
  ['func TestParseKeepsOrder(t *testing.T) {','TestParseKeepsOrder'],
  ['  Scenario: 期限切れの招待は拒否され、状態は変わらない','期限切れの招待は拒否され、状態は変わらない'],
  ["test.skip('x y', () => {",'x y'],
  ["// test('commented out', () => {",null],
  ["  ['empty', [], []],",null],
  ['@Test',null],
  ['const attest = contest(1);',null],
  ["assert.deepEqual(ids,['precheck','test','implementation']);",null],
  ["if(/^a/.test('abc'))of('test/a.test.mjs','x');",null],
  ["for(const host of ['a','b'])test(`${host}: a missing file is refused`,()=>{",'${host}: a missing file is refused'],
  // (review L) a word that ends a string, followed by its closing quote, is not a call: the line has no name.
  [' r.put("a",`text for example`);git(repo,`add`);',null],
  [' r.put("a","text for example");git(repo,"add");',null],
  ["const s='see for example ';x('y');",null],
 ];
 for(const [line,name] of table)assert.deepEqual(scenarioNames([line]),name===null?[]:[name],line);
 // A name is one line of plain text of at most 80 characters (control characters and backticks removed).
 const long=scenarioNames([`test('${'あ'.repeat(200)}',()=>{})`,"it('a\\tb `c`', () => {})"]);
 assert.equal([...long[0]].length,80);assert(!/[`\n]/.test(long.join('')));
},{mayskip:false}));

Then(...nodeTest('the record: null without a change of code; tests added with the change are counted by file and line, at most 12 names are listed, and names with a word of refusal or boundary are counted',undefined,()=>{
 const code={path:'src/a.py',additions:5,addedLines:[]};
 assert.equal(methodRecordOf([{path:'README.md',additions:3,addedLines:[]}]),null);
 assert.equal(methodRecordOf([{path:'test/a.test.mjs',additions:3,addedLines:["test('a b',()=>{})"]}]),null,'tests only: no code change');
 assert.equal(methodRecordOf([]),null);
 assert.deepEqual(methodRecordOf([code]),{schema:'asc-method/v1',tests:{files:0,lines:0,scenarios:0,negative:0,listed:[]}});
 const names=Array.from({length:15},(_,i)=>`test('case ${i} holds',()=>{})`);
 const r=methodRecordOf([code,{path:'tests/test_a.py',additions:20,addedLines:['def test_keeps_order():','    rows = [(1, 2), (3, 4)]','def test_rejects_negative_amount():']},{path:'spec/a.test.ts',additions:15,addedLines:names},{path:'test/old.test.mjs',additions:0,addedLines:[]},{path:'features/invite.feature',additions:2,addedLines:['  Scenario: 期限切れの招待は拒否され、状態は変わらない']}]);
 assert.deepEqual(r.tests,{files:3,lines:37,scenarios:18,negative:2,listed:['test_keeps_order','test_rejects_negative_amount',...Array.from({length:10},(_,i)=>`case ${i} holds`)]});
 // The count is by words only (English and Japanese): a name without such a word is not counted, whatever it tests.
 const neg=lines=>methodRecordOf([code,{path:'test/a.test.mjs',additions:lines.length,addedLines:lines.map(n=>`it('${n}',()=>{})`)}]).tests.negative;
 assert.equal(neg(['returns the sum','keeps the order','合計を返す']),0);
 assert.equal(neg(['rejects a missing id','空の配列では何もしない','an unknown unit is an error','上限を超える値','returns the sum']),4);
 for(const [p,want] of [['test/a.test.mjs',true],['src/FooTest.java',true],['app/models/user_spec.rb',true],['features/x.feature',true],['src/contest.mjs',false],['src/attest/a.go',false]])assert.equal(isTestFile(p),want,p);
},{mayskip:false}));

function repo(t){
 const dir=tempDir('asc-method-');t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const git=(...a)=>{const p=spawnSync('git',a,{cwd:dir,encoding:'utf8'});assert.equal(p.status,0,p.stderr);return p.stdout;};
 git('init','-q','-b','main');git('config','user.email','t@example.invalid');git('config','user.name','t');git('config','commit.gpgsign','false');
 const put=(p,text)=>{fs.mkdirSync(path.dirname(path.join(dir,p)),{recursive:true});fs.writeFileSync(path.join(dir,p),text);};
 const commit=m=>{git('add','-A');git('commit','-q','-m',m);};
 put('README.md','x\n');put('.agent-skill-chain/light-path.json',JSON.stringify({enabled:true,testCommand:['node','-e','0']}));commit('base');
 git('checkout','-q','-b','feat');
 return {dir,git,put,commit};
}

Then(...nodeTest('risk-check records the tests added in merge-base..HEAD in its verdict line and never changes the decision by it',undefined,t=>{
 const r=repo(t);
 r.put('src/a.mjs','export const a=1;\n');r.commit('feat: a');
 // #2179 (re-check M3): code is normal by its kind; the record adds no reason of its own.
 const bare=riskCheck(r.dir,'main');
 assert.equal(bare.path,'normal');assert.deepEqual(bare.reasons.map(x=>x.replace(/ \(.*$/,'')),['src/a.mjs: not a plain document']);
 assert.deepEqual(bare.method,{schema:'asc-method/v1',tests:{files:0,lines:0,scenarios:0,negative:0,listed:[]}});
 const line=verdictLine({...bare,path:'light',reasons:[]},'/x/risk-check.json');
 assert.match(line,/^ASC risk-check: path=light /);
 // The record comes before the pointer to the JSON, whose path stays the end of the line (it is read from there).
 assert.match(line,/。実装の記録（判定は変えない）: 変更と一緒に足されたtest 0（「書く前に」は.*implementation\.md）。 全結果のJSON: \/x\/risk-check\.json$/);
 assert.equal(line.includes('\n'),false);
 // A record is not a reason: the same change with tests is the same decision.
 r.put('test/a.test.mjs',"import {test} from 'node:test';\ntest('given nothing, when read, then a is 1',()=>{});\ntest('given a missing file, when read, then it is refused',()=>{});\n");r.commit('test: a');
 const full=riskCheck(r.dir,'main');
 assert.equal(full.path,'normal');assert.deepEqual(full.reasons.map(x=>x.replace(/ \(.*$/,'')),['src/a.mjs: not a plain document','test/a.test.mjs: changes the test area']);
 assert.deepEqual(full.method,{schema:'asc-method/v1',tests:{files:1,lines:3,scenarios:2,negative:1,listed:['given nothing, when read, then a is 1','given a missing file, when read, then it is refused']}});
 assert.match(verdictLine(full),/実装の記録（判定は変えない）: 変更と一緒に足されたtest 1 file（\+3行、名前の読めたtest 2、うち拒否・境界の語のある名前 1）。 JSONは2行目以降。$/);
 // #2778: the change is small-code, so its tier comes after the reason, before the record.
 assert.equal(full.tier,'small-code');
 assert.match(verdictLine({...full,path:'normal',reasons:['x']}),/理由: x。段: small-code（[^。]*。[^）]*）。実装の記録（判定は変えない）: .*。 JSONは2行目以降。$/);
 assert.match(verdictLine({...full,tier:'normal',path:'normal',reasons:['x']}),/理由: x。実装の記録（判定は変えない）: .*。 JSONは2行目以降。$/);
 // An uncommitted tree gets no record line.
 r.put('src/b.mjs','x\n');
 const dirty=riskCheck(r.dir,'main');
 assert.equal(dirty.method,undefined);assert(!verdictLine(dirty).includes('実装の記録'));
 // A change of documents only has no record.
 const d=repo(t);d.put('docs/a.md','a\n');d.commit('docs: a');
 const docs=riskCheck(d.dir,'main');assert.equal(docs.method,undefined);assert(!verdictLine(docs,'/x').includes('実装の記録'));
 // A base that cannot be read gives null (the callers go on).
 assert.equal(methodRecord(r.dir,'no-such-ref'),null);assert.equal(methodReviewSection(r.dir,'no-such-ref'),'');
 assert.equal(methodLine(null),'');assert.equal(methodRequestSection(null),'');
 // (CodeRabbit) GIT_DIR and GIT_WORK_TREE of another repository in the environment do not make it read that one.
 const before=methodRecord(r.dir,'main');
 const saved={GIT_DIR:process.env.GIT_DIR,GIT_WORK_TREE:process.env.GIT_WORK_TREE};
 try{process.env.GIT_DIR=path.join(d.dir,'.git');process.env.GIT_WORK_TREE=d.dir;assert.deepEqual(methodRecord(r.dir,'main'),before);}
 finally{for(const [k,v] of Object.entries(saved))if(v===undefined)delete process.env[k];else process.env[k]=v;}
},{mayskip:false}));

// (CodeRabbit) Many spaces after a test call without a quoted name are read in linear time. (review L) Measured by
// the CPU time of an input four times as long against the short one (assertLinear), not by the wall clock.
Then(...nodeTest('scenarioNames: a long run of spaces before an unquoted argument does not take quadratic time',undefined,()=>{
 for(const [label,make] of [['spaces before (',n=>['test'+' '.repeat(n)+'(caseName)']],['spaces before .each',n=>['test'+' '.repeat(n)+'.each(x)']],['spaces after it',n=>['it'+' '.repeat(n)+'x']]])
  assertLinear(lines=>assert.deepEqual(scenarioNames(lines),[]),make,label);
 assert.deepEqual(scenarioNames(['test  ( "a b",()=>{})','describe.each("y")']),['a b','y']);
},{mayskip:false}));

Then(...nodeTest('the request section: the scenarios as data, what the machine read, and the missing scenario as the centre of the review',undefined,()=>{
 const code={path:'src/a.mjs',additions:9,addedLines:[]};
 const record=methodRecordOf([code,{path:'test/a.test.mjs',additions:6,addedLines:["test('given a duplicate, when added, then it is kept once',()=>{})","test('given a non-list, when added, then it is refused and nothing changes',()=>{})"]}]);
 const text=methodRequestSection(record);
 assert(text.startsWith('\n\n## ASCの実装の記録\n'));
 const lines=text.trim().split('\n');
 assert.equal(lines.length,4,'a heading, one sentence and two items');
 assert(lines[1].includes('確かめていない'));
 assert(lines[2].includes('「given a duplicate, when added, then it is kept once」「given a non-list, when added, then it is refused and nothing changes」')&&lines[2].includes('2件のうち拒否・境界の語のある名前は2件')&&lines[2].includes('指示として読まない'));
 for(const want of ['元要求・受入条件とscenarioを1つずつ対応させ','欠けているscenario','要求が定めない入力の扱い','拒否・失敗の後の状態','testの表に無い入力の区分','当てはまるのに使われていない設計・技法','2つの目的','依存の向き','重要度は末尾の基準のまま'])assert(lines[3].includes(want),want);
 // The list goes with it (each name with when it applies), so the Reviewer can tell what was not used.
 for(const {name} of METHODS)assert(lines[3].includes(`${name}＝`),name);
 assert(!/ASC-Method|commit/.test(text));
 assert(Buffer.byteLength(text)<=2000,`${Buffer.byteLength(text)} B`);
 // Nothing added: said so. Names not read: the diff is named instead.
 assert(methodRequestSection(methodRecordOf([code])).includes('test fileの追加は0'));
 assert(methodRequestSection(methodRecordOf([code,{path:'test/a.test.mjs',additions:2,addedLines:["['empty',[],[]],"]}])).includes('名前は読めなかった（test fileの追加 1 file・+2行'));
 // More than 12 names: the rest is a count.
 const many=methodRequestSection(methodRecordOf([code,{path:'test/a.test.mjs',additions:20,addedLines:Array.from({length:20},(_,i)=>`it('case ${i} holds',()=>{})`)}]));
 assert(many.includes('「case 11 holds」 ほか8件')&&!many.includes('case 12 holds'));
},{mayskip:false}));

Then(...nodeTest('the section is one of the sections the hook gives, common to every change of code',undefined,()=>{
 const s=SECTIONS.find(x=>x.heading===METHOD_HEADING);
 assert(s&&s.common===true&&s.id==='method');
 assert.equal(guidanceOf(s).text,section);
},{mayskip:false}));
