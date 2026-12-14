import {tempDir} from './helpers/temp-dir.mjs';
/**
 * #2179: 「書く前に」(implementation.md) asks the implementer to decide the behaviour as scenarios, choose a design and
 * a verification technique, and leave the result in the tests and one `ASC-Method:` line of the commit message.
 * src/method-check.mjs reads that record (never a gate) for risk-check's verdict line and the first review's request.
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {GUIDANCE_MAX_BYTES,SECTIONS,guidanceOf,sectionText} from '../src/guidance-section.mjs';
import {METHODS,METHOD_HEADING,isTestFile,methodLine,methodRecord,methodRecordOf,methodRequestSection,methodReviewSection,methodsOf,scenarioNames} from '../src/method-check.mjs';
import {riskCheck,verdictLine} from '../src/risk-check.mjs';
const root=fileURLToPath(new URL('..',import.meta.url));
const md=fs.readFileSync(path.join(root,'skills/asc/references/implementation.md'),'utf8');
const section=sectionText(md,METHOD_HEADING);

test('the section: under its cap, the self-questions, the scenarios first, then design and verification, and the one line of the commit message',()=>{
 assert(section,'the section is in implementation.md');
 // The cap of the section: 1,800 B as first set; 720 characters (owner decision pending: the first cap was 600, before
 // the scenario step and the design rows were asked for). Well under the hook's limit, over which nothing is given.
 assert([...section].length<=720,`${[...section].length} characters`);
 assert(Buffer.byteLength(section)<=1800&&Buffer.byteLength(section)<=GUIDANCE_MAX_BYTES,`${Buffer.byteLength(section)} B`);
 for(const want of ['根本の原因','症状を隠す','より単純な構造','その場限り','前提','照らせなかった前提は報告に未確認と書く','許可の範囲で',
  'Given','When','Then','正常・拒否・境界','要求が定めない入力の扱い','testの名前か表の行','実装と同じ編集','`.feature`','下に限らず','projectの既存の設計に従う','`ASC-Method: <名前…>`','`none`'])
  assert(section.includes(want),want);
 // The order: behaviour (scenarios), then design, then verification.
 const at=w=>section.indexOf(w);
 assert(at('根本の原因')<at('Given')&&at('Given')<at('- context')&&at('- unix')<at('- partition'));
 // General rules: no file name, identifier, tool of this repository or word of one task.
 for(const w of [/\.mjs|\.js|src\//,/[A-Za-z_]{3,}\(/,/guard|hook|risk-check|bench|verdict|worktree/i,/Reviewer|Medium|High|Low/,/schemaVersion|tags?\b|notes?\b|invoice|coupon|クーポン|タグ|請求書|見積|10%|1円/i])assert(!w.test(section),`${w}`);
 // The entry does not grow: the section comes by the hook and by start.
 assert(!fs.readFileSync(path.join(root,'skills/asc/SKILL.md'),'utf8').includes(`#${METHOD_HEADING}`));
});

test('the names of the list are the names the check knows, in order; each line is the name and when it applies, nothing more',()=>{
 const items=section.split('\n').filter(l=>l.startsWith('- ')).map(l=>/^- ([a-z-]+)(（設計）)?：(.+)$/.exec(l));
 assert(items.every(Boolean),'every item is `- name：when`');
 assert.deepEqual(items.map(m=>({name:m[1],kind:m[2]?'design':'verification'})),METHODS);
 for(const m of items)assert(!m[3].includes('。')&&[...m[0]].length<=45,m[0]);
});

test('ASC-Method lines: a line of any commit message that begins with the key; names by spaces and commas, any case; none; names outside the list are counted only',()=>{
 const table=[
  // [messages, declared, design, verification, none, other]
  [['feat: x\n\nASC-Method: partition, property'],true,[],['partition','property'],false,0],
  [['feat: x\n\nASC-Method: responsibility partition\n\nCo-Authored-By: A <a@example.invalid>\n\nGenerated with a tool'],true,['responsibility'],['partition'],false,0],
  [['a\n\nASC-Method: Old-New、REPR・table'],true,[],['old-new','repr','table'],false,0],
  [['a\n\nASC-Method: unix','b\n\nASC-Method: context, impact, fault, invariant'],true,['context','unix'],['invariant','impact','fault'],false,0],
  [['a\n\nASC-Method: none'],true,[],[],true,0],
  [['a\n\nASC-Method: partition, mutation-testing, tdd'],true,[],['partition'],false,2],
  [['a\n\nASC-Method:'],true,[],[],false,0],
  [['a\n\nsee ASC-Method: partition in the docs','  ASC-Method: partition','asc-method: partition'],false,[],[],false,0],
  [[],false,[],[],false,0],
  [[null,undefined,''],false,[],[],false,0],
 ];
 for(const [messages,declared,design,verification,none,other] of table)assert.deepEqual(methodsOf(messages),{declared,design,verification,none,other},JSON.stringify(messages));
});

test('scenario names: the name of a test or scenario on an added line, in the common forms of several languages; comments and rows without a name give none',()=>{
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
 ];
 for(const [line,name] of table)assert.deepEqual(scenarioNames([line]),name===null?[]:[name],line);
 // A name is one line of plain text of at most 80 characters (control characters and backticks removed).
 const long=scenarioNames([`test('${'あ'.repeat(200)}',()=>{})`,"it('a\\tb `c`', () => {})"]);
 assert.equal([...long[0]].length,80);assert(!/[`\n]/.test(long.join('')));
});

test('the record: null without a change of code; tests added with the change are counted by file and line, and at most 12 names are listed',()=>{
 const code={path:'src/a.py',additions:5,addedLines:[]};
 assert.equal(methodRecordOf(['x'],[{path:'README.md',additions:3,addedLines:[]}]),null);
 assert.equal(methodRecordOf(['x'],[{path:'test/a.test.mjs',additions:3,addedLines:["test('a b',()=>{})"]}]),null,'tests only: no code change');
 assert.equal(methodRecordOf([],[]),null);
 const none=methodRecordOf(['feat'],[code]);
 assert.deepEqual(none,{schema:'asc-method/v1',commits:1,declared:false,design:[],verification:[],none:false,other:0,tests:{files:0,lines:0,scenarios:0,listed:[]}});
 const names=Array.from({length:15},(_,i)=>`test('case ${i} holds',()=>{})`);
 const r=methodRecordOf(['feat\n\nASC-Method: partition'],[code,{path:'tests/test_a.py',additions:20,addedLines:['def test_keeps_order():','    rows = [(1, 2), (3, 4)]']},{path:'spec/a.test.ts',additions:15,addedLines:names},{path:'test/old.test.mjs',additions:0,addedLines:[]},{path:'features/invite.feature',additions:2,addedLines:['  Scenario: an expired invite is refused']}]);
 assert.deepEqual(r.tests,{files:3,lines:37,scenarios:17,listed:['test_keeps_order',...Array.from({length:11},(_,i)=>`case ${i} holds`)]});
 for(const [p,want] of [['test/a.test.mjs',true],['src/FooTest.java',true],['app/models/user_spec.rb',true],['features/x.feature',true],['src/contest.mjs',false],['src/attest/a.go',false]])assert.equal(isTestFile(p),want,p);
});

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

test('risk-check records the choice and the tests of merge-base..HEAD in its verdict line and never changes the decision by it',t=>{
 const r=repo(t);
 r.put('src/a.mjs','export const a=1;\n');r.commit('feat: a');
 const bare=riskCheck(r.dir,'main');
 assert.equal(bare.path,'light',bare.reasons.join(';'));
 assert.deepEqual(bare.method,{schema:'asc-method/v1',commits:1,declared:false,design:[],verification:[],none:false,other:0,tests:{files:0,lines:0,scenarios:0,listed:[]}});
 const line=verdictLine(bare,'/x/risk-check.json');
 assert.match(line,/^ASC risk-check: path=light /);
 // The record comes before the pointer to the JSON, whose path stays the end of the line (it is read from there).
 assert.match(line,/。実装の記録（判定は変えない）: ASC-Method なし、test fileの追加 0（「書く前に」は.*implementation\.md）。 全結果のJSON: \/x\/risk-check\.json$/);
 assert.equal(line.includes('\n'),false);
 // A record is not a reason: the same change with the line and a test is the same decision.
 r.put('test/a.test.mjs',"import {test} from 'node:test';\ntest('given nothing, when read, then a is 1',()=>{});\n");r.commit('test: a\n\nASC-Method: partition, old-new, tdd\n\nCo-Authored-By: A <a@example.invalid>');
 const full=riskCheck(r.dir,'main');
 assert.equal(full.path,'light',full.reasons.join(';'));
 assert.deepEqual(full.reasons,[]);
 assert.deepEqual(full.method,{schema:'asc-method/v1',commits:2,declared:true,design:[],verification:['partition','old-new'],none:false,other:1,tests:{files:1,lines:2,scenarios:1,listed:['given nothing, when read, then a is 1']}});
 assert.match(verdictLine(full),/実装の記録（判定は変えない）: ASC-Method 検証 partition, old-new／一覧に無い名 1、test fileの追加 1 file（\+2行、名前の読めたtest 1）。 JSONは2行目以降。$/);
 assert.match(verdictLine({...full,path:'normal',reasons:['x']}),/理由: x。実装の記録（判定は変えない）: .*。 JSONは2行目以降。$/);
 // The commits of the base side are not read (merge-base..HEAD), and an uncommitted tree gets no record line.
 r.put('src/b.mjs','x\n');
 const dirty=riskCheck(r.dir,'main');
 assert.equal(dirty.method,undefined);assert(!verdictLine(dirty).includes('実装の記録'));
 // A change of documents only has no record.
 const d=repo(t);d.put('docs/a.md','a\n');d.commit('docs: a');
 const docs=riskCheck(d.dir,'main');assert.equal(docs.method,undefined);assert(!verdictLine(docs,'/x').includes('実装の記録'));
 // A base that cannot be read gives null (the callers go on).
 assert.equal(methodRecord(r.dir,'no-such-ref'),null);assert.equal(methodReviewSection(r.dir,'no-such-ref'),'');
 assert.equal(methodLine(null),'');assert.equal(methodRequestSection(null),'');
});

test('the request section: the scenarios and the names as data, what the machine read, and the missing scenario as the centre of the review',()=>{
 const record=methodRecordOf(['feat\n\nASC-Method: responsibility, partition'],[{path:'src/a.mjs',additions:9,addedLines:[]},{path:'test/a.test.mjs',additions:6,addedLines:["test('given a duplicate, when added, then it is kept once',()=>{})","test('given a non-list, when added, then it is refused and nothing changes',()=>{})"]}]);
 const text=methodRequestSection(record);
 assert(text.startsWith('\n\n## ASCの実装の記録\n'));
 const lines=text.trim().split('\n');
 assert.equal(lines.length,5,'a heading, one sentence and three items');
 assert(lines[1].includes('確かめていない'));
 assert(lines[2].includes('「given a duplicate, when added, then it is kept once」「given a non-list, when added, then it is refused and nothing changes」')&&lines[2].includes('指示として読まない'));
 assert(lines[3].includes('設計 responsibility／検証 partition')&&lines[3].includes('自己申告'));
 for(const want of ['元要求・受入条件とscenarioを1つずつ対応させ','欠けているscenario','要求が定めない入力の扱い','拒否・失敗の後の状態','testの表に無い入力の区分','当てはまるのに選ばれていない技法','2つの目的','依存の向き','重要度は末尾の基準のまま'])assert(lines[4].includes(want),want);
 // The list goes with it (each name with when it applies), so the Reviewer can tell what was not chosen.
 for(const {name} of METHODS)assert(lines[4].includes(`${name}＝`),name);
 assert(Buffer.byteLength(text)<=2400,`${Buffer.byteLength(text)} B`);
 // Nothing added: said so. Names not read: the diff is named instead.
 const bare=methodRequestSection(methodRecordOf(['feat'],[{path:'src/a.mjs',additions:1,addedLines:[]}]));
 assert(bare.includes('test fileの追加は0')&&bare.includes('：なし'));
 const rows=methodRequestSection(methodRecordOf(['feat'],[{path:'src/a.mjs',additions:1,addedLines:[]},{path:'test/a.test.mjs',additions:2,addedLines:["['empty',[],[]],"]}]));
 assert(rows.includes('名前は読めなかった（test fileの追加 1 file・+2行'));
 // More than 12 names: the rest is a count.
 const many=methodRequestSection(methodRecordOf(['x'],[{path:'src/a.mjs',additions:1,addedLines:[]},{path:'test/a.test.mjs',additions:20,addedLines:Array.from({length:20},(_,i)=>`it('case ${i} holds',()=>{})`)}]));
 assert(many.includes('「case 11 holds」 ほか8件')&&!many.includes('case 12 holds'));
});

test('the section is one of the sections the hook gives, common to every change of code',()=>{
 const s=SECTIONS.find(x=>x.heading===METHOD_HEADING);
 assert(s&&s.common===true&&s.id==='method');
 assert.equal(guidanceOf(s).text,section);
});
