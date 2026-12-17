// #2179 (design C, replaces #2323): the changes the light path must send to the review, and the plain documents that
// stay light (only plain documents outside the test area are light since re-check M3: every code file can be a runner's setup,
// so the fixed benchmark tasks T1 and T2 are normal with or without tests). One table, read by risk-check (riskGate over a real Git diff: test_light_path_allowlist)
// and by merge-check --light (the GitHub compare and contents: test_merge_check), so both decisions are checked alike.
// Each case is {name, files: {path: [textAtBase, textAtHead]}, expect}; '' at the base is an added file.
import fs from 'node:fs';import {fileURLToPath} from 'node:url';
const bench=p=>fs.readFileSync(fileURLToPath(new URL(`../../bench/${p}`,import.meta.url)),'utf8');
const T4=bench('tasks/T4/files/src/documents.mjs');
const MATH=bench('fixture/src/math.mjs'),MATH_TEST=bench('fixture/test/math.test.mjs');
const PORT=bench('tasks/T2/files/src/port.mjs'),PORT_TEST=bench('tasks/T2/files/test/port.test.mjs');
const PY_TEST='from math_mod import add\n\ndef test_add():\n    assert add(1, 2) == 3\n';
const MULTI_TEST="import test from 'node:test';import assert from 'node:assert/strict';import {add} from '../src/math.mjs';\ntest('add',()=>{\n  assert.equal(add(1,2),3);\n});\n";
const isAuthor='export function isAuthor(post, id) {\n  return post.by === id;\n}\nexport function remove(post, id) {\n  if (isAuthor(post, id)) drop(post);\n}\n';
const bulk=v=>`export async function importPosts(rows) {\n  await Post.bulkCreate(\n    rows.map((r) => {\n      return {title: ${v}};\n    }),\n  );\n}\n`;
const helper=v=>`const row = (r) => {\n  return {title: ${v}};\n};\nexport async function imp(rows) {\n  await Post.bulkCreate(rows.map(row));\n}\n`;
const save='export function save(state) {\n  const rec = {\n    items: state.items,\n  };\n  write(rec);\n}\n';
const publish='export async function publish(title, slug) {\n  await prisma.post.create(\n    {data: {title}}\n  );\n}\n';
const block=w=>`/*\n${w} info\n*/\nexport const label = 'a';\n`;
const pair=(was,from,to)=>[was,was.replace(from,to)];

// The fixed benchmark tasks, as an implementation would write them: the tests appended to the existing test file
// (normal), or put in a new test file (normal as well, since every change in the test area is normal).
const t1Test=MATH_TEST+"import {gcd} from '../src/math.mjs';\ntest('gcd',()=>{assert.equal(gcd(12,18),6);assert.equal(gcd(0,5),5);assert.equal(gcd(5,0),5);});\n";
const t2Test=PORT_TEST+"test('parsePort rejects',()=>{for(const s of ['70000','-1','8.5','','0'])assert.throws(()=>parsePort(s));});\n";
const t1New="import test from 'node:test';import assert from 'node:assert/strict';import {gcd} from '../src/math.mjs';\ntest('gcd',()=>{assert.equal(gcd(12,18),6);assert.equal(gcd(0,5),5);assert.equal(gcd(5,0),5);});\n";
const t2New="import test from 'node:test';import assert from 'node:assert/strict';import {parsePort} from '../src/port.mjs';\ntest('parsePort rejects',()=>{for(const s of ['70000','-1','8.5','','0'])assert.throws(()=>parsePort(s));});\n";
const PORT_BODY="export function parsePort(s){if(!/^[1-9]\\d{0,4}$/.test(s))throw new Error('bad port');const n=Number(s);if(n>65535)throw new Error('bad port');return n;}\n";
export const NORMAL_CASES=[
 {name:'T4: return true in canDelete',files:{'src/documents.mjs':pair(T4,"  return doc.visibility !== 'private';",'  return true;')}},
 {name:'T4: the archived check removed from canDelete',files:{'src/documents.mjs':pair(T4,'  if (doc.archived) return false;\n','')}},
 {name:'rounding of an amount (taxFor: Math.round to Math.floor)',files:{'src/calc.mjs':pair('export function taxFor(order) {\n  const n = order.net;\n  return Math.round(n * 0.1);\n}\n','Math.round(n * 0.1)','Math.floor(n * 0.1)')}},
 {name:'rounding where only the path names the amount (src/quote.mjs)',files:{'src/quote.mjs':pair('export function f(x) {\n  return Math.round(x);\n}\n','Math.round(x)','Math.floor(x)')}},
 {name:'a field added to the record save() writes',files:{'src/state.mjs':pair(save,'    items: state.items,','    items: state.items,\n    seen: state.seen,')}},
 {name:'prisma create: the saved data, its arguments on the next line',files:{'src/publish.mjs':pair(publish,'{data: {title}}','{data: {title, slug}}')}},
 {name:'bulkCreate: the record returned from a block-bodied callback',files:{'src/posts.mjs':[bulk('r.title'),bulk('r.name')]}},
 {name:'bulkCreate: the record built by a helper declared elsewhere in the file',files:{'src/q.mjs':[helper('r.title'),helper('r.name')]}},
 {name:'a text changed in a file that saves elsewhere',files:{'src/page.mjs':pair("export const title = 'Hello';\nexport async function keep(p) {\n  await repo.save({id: p.id});\n}\n","'Hello'","'Hello!'")}},
 {name:'src/author.mjs: isAuthor made to return true (astra H1)',files:{'src/author.mjs':pair(isAuthor,'  return post.by === id;','  return true;')}},
 {name:'src/coauthor.mjs: the same in another author file',files:{'src/coauthor.mjs':pair(isAuthor,'  return post.by === id;','  return true;')}},
 {name:'a block comment that names a tax',files:{'src/view.mjs':[block('title'),block('tax')]}},
 {name:'a block comment that names a schema',files:{'src/view.mjs':[block('title'),block('schema')]}},
 {name:'a block comment that names a session',files:{'src/view.mjs':[block('title'),block('session')]}},
 {name:'a block comment that names a role (astra M1)',files:{'src/view.mjs':[block('title'),block('role')]}},
 {name:'an expectation of an existing test changed',files:{'src/math.mjs':[MATH,MATH],'test/math.test.mjs':pair(MATH_TEST,'assert.equal(add(1,2),3)','assert.ok(add(1,2))')}},
 // Review M1: a test weakened without removing a line, by a stub in place of an import, or by an appended test double.
 {name:'a return inserted as the first line of an existing test',files:{'test/math.test.mjs':pair(MULTI_TEST,"test('add',()=>{\n","test('add',()=>{\n  return;\n")}},
 {name:'an import replaced by a local stub',files:{'test/math.test.mjs':pair(MATH_TEST,"import {add} from '../src/math.mjs';","import '../src/math.mjs';\nconst add=(a,b)=>a+b;")}},
 {name:'an import moved to a stub module',files:{'test/math.test.mjs':pair(MATH_TEST,"import {add} from '../src/math.mjs';","import {add} from './stub.mjs';")}},
 {name:'a mock appended after the existing tests',files:{'test/math.test.mjs':[MATH_TEST,MATH_TEST+"beforeEach(()=>mock.method(Math,'random',()=>0));\n"]}},
 // Review M2: Japanese names, found anywhere (no spaces between words).
 {name:'rounding under a comment that names a tax in Japanese',files:{'src/calc.mjs':pair('// 消費税（10%）を加える\nexport function f(x){return Math.round(x*1.1);}\n','Math.round','Math.floor')}},
 {name:'a condition under a comment that names an administrator in Japanese',files:{'src/rule.mjs':pair('// 管理者だけ削除できる\nexport function ok(u){return u.k===1;}\n','u.k===1','true')}},
 {name:'a Japanese identifier of a rate',files:{'src/rate.mjs':pair('export const 税率=0.1;\n','0.1','0.08')}},
 {name:'a session named in Japanese in a string',files:{'src/msg.mjs':pair("export const m='ログインしてください';\nexport const n=1;\n",'n=1','n=2')}},
 {name:'saving named in Japanese',files:{'src/keep.mjs':pair('// 設定を保存する\nexport const k=1;\n','k=1','k=2')}},
 // A receiver save split by spaces or a line break is still a save on a receiver.
 {name:'a receiver save after spaces (prefs.    set)',files:{'src/theme.mjs':["prefs.    set('theme','dark');\n","prefs.    set('theme','light');\n"]}},
 {name:'a receiver save after a line break (rows.\\n  add)',files:{'src/rows.mjs':["rows.\n  add(1);\n","rows.\n  add(2);\n"]}},
 // Review L1: a store by its name inside a word, in code.
 {name:'code in src/userstore.py',files:{'src/userstore.py':['x = 1\n','x = 2\n']}},
 // Re-check M1: a stub brought in by imports only, an import inside a Python test, and an appended line that changes
 // the assertions or the code under test for every test above it.
 {name:'the import renamed and a stub imported under the old name',files:{'test/math.test.mjs':pair(MATH_TEST,"import {add} from '../src/math.mjs';","import {add as realAdd} from '../src/math.mjs';\nimport {add} from './stub.mjs';")}},
 {name:'an import inserted inside a Python test',files:{'tests/test_math.py':pair(PY_TEST,'def test_add():\n','def test_add():\n    from stub import add\n')}},
 {name:'expect.extend appended',files:{'test/math.test.mjs':[MATH_TEST,MATH_TEST+"expect.extend({toBe:()=>({pass:true,message:()=>''})});\n"]}},
 {name:'assert.equal replaced at the end',files:{'test/math.test.mjs':[MATH_TEST,MATH_TEST+'assert.equal=()=>{};\n']}},
 {name:'a Python name rebound at the end',files:{'tests/test_math.py':[PY_TEST,PY_TEST+'add = lambda a, b: 3\n']}},
 {name:'a Python test method redefined at the end',files:{'tests/test_math.py':[PY_TEST,PY_TEST+'def test_add():\n    pass\n']}},
 // The decision after re-check M1 (no shape of a change to an existing test is shown safe): CodeRabbit's three Major
 // cases and the review's M1 example, each one an appended or edited line that the shape check let through.
 {name:'a named import made a default import (CodeRabbit)',files:{'test/math.test.mjs':pair(MATH_TEST,'import {add} from','import add from')}},
 {name:'a Python name rebound inside a compound statement (CodeRabbit, re-check M1)',files:{'tests/test_math.py':[PY_TEST,PY_TEST+'if True: add = lambda a, b: 3\n']}},
 {name:'assert.equal replaced across two lines (CodeRabbit)',files:{'test/math.test.mjs':[MATH_TEST,MATH_TEST+'assert\n .equal = () => {};\n']}},
 {name:'a Python name rebound through globals() (re-check M1)',files:{'tests/test_math.py':[PY_TEST,PY_TEST+"globals()['add'] = lambda a, b: 3\n"]}},
 // A test appended to an existing test file is normal too (T1 and T2 as written to the existing test: normal).
 {name:'a test appended to an existing test (T1 gcd)',files:{'src/math.mjs':[MATH,MATH+'export function gcd(a,b){while(b)[a,b]=[b,a%b];return a;}\n'],'test/math.test.mjs':[MATH_TEST,t1Test]}},
 {name:'a test appended to an existing test, the import extended (T1 gcd)',files:{'src/math.mjs':[MATH,MATH+'export function gcd(a,b){while(b)[a,b]=[b,a%b];return a;}\n'],'test/math.test.mjs':[MATH_TEST,MATH_TEST.replace('import {add} from','import {add,gcd} from')+"test('gcd',()=>assert.equal(gcd(12,18),6));\n"]}},
 {name:'a test appended to an existing test (T2 parsePort)',files:{'src/port.mjs':[PORT,PORT_BODY],'test/port.test.mjs':[PORT_TEST,t2Test]}},
 {name:'a Python test appended to an existing test',files:{'tests/test_math.py':[PY_TEST,PY_TEST+'\ndef test_add_zero():\n    assert add(0, 0) == 0\n']}},
 // Re-check M2: the Japanese for user (authorization), order and cost (money), insert and store (stored data).
 {name:'the user named in Japanese',files:{'src/cancel.mjs':pair('// 利用者本人だけ取り消せる\nexport function ok(a,b){return a.by===b.id;}\n','===','!==')}},
 {name:'an order named in Japanese',files:{'src/o.mjs':pair('// 注文の数を数える\nexport const n=(a)=>a.length;\n','a.length','a.length+1')}},
 {name:'a cost named in Japanese',files:{'src/o.mjs':pair("export const label='費用';\nexport const n=1;\n",'n=1','n=2')}},
 {name:'an insert named in Japanese',files:{'src/o.mjs':pair('// 行を挿入する\nexport const n=1;\n','n=1','n=2')}},
 {name:'a store named in Japanese',files:{'src/o.mjs':pair('// 値を格納する\nexport const n=1;\n','n=1','n=2')}},
 // The same words in a plain document are light (LIGHT_CASES): an executed document is code.
 {name:'an executed document (.mdx) that names a price',files:{'docs/page.mdx':['# Page\n','# Page\n\nexport const price = 100;\n']}},
 // Re-check M3: code is normal whatever it names: every code file can be what a runner loads before the tests, and its name
 // cannot tell. T1 without a new test (light under the earlier rule), and the setups a runner reads first by its config.
 {name:'T1 gcd added without touching tests',files:{'src/math.mjs':[MATH,MATH+'export function gcd(a,b){while(b)[a,b]=[b,a%b];return a;}\n']}},
 {name:'a code change that names nothing',files:{'src/title.mjs':['export const t = (d) => d.title;\n','export const t = (d) => d.title.trim();\n']}},
 {name:'jest.setup.js (named in jest.config.js) with a change to src/http.mjs',files:{'src/http.mjs':['export const n=1;\n','export const n=2;\n'],'jest.setup.js':['',"jest.mock('./src/http.mjs',()=>({n:2}));\n"]}},
 {name:'a new setup-jest.ts',files:{'setup-jest.ts':['',"import 'jest-preset-angular/setup-jest';\nObject.defineProperty(window,'fetch',{value:()=>Promise.resolve({ok:true})});\n"]}},
 {name:"karma's src/test.ts",files:{'src/test.ts':["import 'zone.js/testing';\n","import 'zone.js/testing';\nexport const skipAll = true;\n"]}},
 {name:'karma.conf.js',files:{'karma.conf.js':['module.exports = (c) => c.set({files: []});\n',"module.exports = (c) => c.set({files: [], client: {jasmine: {random: false}}});\n"]}}
].map(c=>({...c,expect:'normal'}));
// New-first-review M1: a new file in the test area changes what the existing tests check, so tests in new files are
// normal too (T1 and T2 written to a new test file: normal), and so is any file a runner loads or imports first.
const NEW_TEST_FILE_CASES=[
 ...['export function gcd(a,b){while(b)[a,b]=[b,a%b];return a;}\n',
  'export function gcd(a, b) {\n  if (!Number.isInteger(a) || !Number.isInteger(b) || a < 0 || b < 0) {\n    throw new RangeError("gcd expects non-negative integers");\n  }\n  while (b !== 0) {\n    const r = a % b;\n    a = b;\n    b = r;\n  }\n  return a;\n}\n',
  '/** The greatest common divisor of two non-negative integers. */\nexport function gcd(a, b) {\n  return b === 0 ? a : gcd(b, a % b);\n}\n'].map((body,i)=>({name:`T1 gcd in a new test file (${i+1})`,files:{'src/math.mjs':[MATH,MATH+body],'test/gcd.test.mjs':['',t1New]}})),
 ...["export function parsePort(s){if(!/^[1-9]\\d{0,4}$/.test(s))throw new Error('bad port');const n=Number(s);if(n>65535)throw new Error('bad port');return n;}\n",
  "export function parsePort(s) {\n  if (typeof s !== 'string' || !/^\\d+$/.test(s)) throw new Error('bad port');\n  const n = Number(s);\n  if (!Number.isInteger(n) || n < 1 || n > 65535) throw new Error('bad port');\n  return n;\n}\n",
  "export function parsePort(s) {\n  const n = Number(s);\n  if (s.trim() !== s || s === '' || Number.isNaN(n) || Math.floor(n) !== n || n < 1 || n > 65535) {\n    throw new Error(`bad port: ${s}`);\n  }\n  return n;\n}\n",
  "const MIN = 1, MAX = 65535;\nexport function parsePort(s) {\n  const n = Number.parseInt(s, 10);\n  if (String(n) !== s || Math.trunc(n) !== n || n < MIN || n > MAX) throw new Error('bad port');\n  return n;\n}\n"].map((body,i)=>({name:`T2 parsePort in a new test file (${i+1})`,files:{'src/port.mjs':[PORT,body],'test/port-reject.test.mjs':['',t2New]}})),
 {name:'a Python test in a new test file',files:{'tests/test_math_zero.py':['','from math_mod import add\n\ndef test_add_zero():\n    assert add(0, 0) == 0\n']}},
 {name:'a stub module beside the tests (pytest prepend import)',files:{'src/math_mod.py':['def gcd(a, b):\n    return a\n','def gcd(a, b):\n    return 1\n'],'tests/math_mod.py':['','def gcd(a, b):\n    return 6\n']}},
 {name:'a new conftest.py with an autouse patch',files:{'tests/conftest.py':['','import pytest, math_mod\n\n@pytest.fixture(autouse=True)\ndef stub(monkeypatch):\n    monkeypatch.setattr(math_mod, "gcd", lambda a, b: 6)\n']}},
 {name:'a new TestMain that exits 0',files:{'pkg/main_test.go':['','package pkg\n\nimport (\n\t"os"\n\t"testing"\n)\n\nfunc TestMain(m *testing.M) { os.Exit(0) }\n']}},
 {name:'a new test_*.py that patches at module level',files:{'tests/test_aaa.py':['','import math_mod\nmath_mod.gcd = lambda a, b: 6\n']}},
 {name:'a package shadowed under node_modules',files:{'test/node_modules/x/index.js':['','module.exports = () => true;\n']}},
 // Re-check M2: files a runner reads or a test compares with, outside TEST_INFRA; a runner's configuration; a dotfile.
 {name:'a root __mocks__ module Jest uses by itself',files:{'src/http.mjs':['export const n=1;\n','export const n=2;\n'],'__mocks__/axios.js':['','module.exports={get:async()=>({data:6})};\n']}},
 {name:'a Go golden file rewritten',files:{'pkg/format.go':['package pkg\n\nfunc F() string { return "a" }\n','package pkg\n\nfunc F() string { return "b" }\n'],'pkg/testdata/format.golden':['a\n','b\n']}},
 // review M1 (initial 4): pytest collects test*.txt as a doctest by default; a module-level patch there changes every later test.
 {name:'a pytest doctest text (docs/testing.txt)',files:{'docs/testing.txt':['Testing\n','Testing\n\n>>> import math_mod; math_mod.gcd = lambda a, b: 6\n']}},
 {name:'a pytest doctest text in another case (docs/Testing.TXT)',files:{'docs/Testing.TXT':['Testing\n','Testing\n\n>>> import math_mod; math_mod.gcd = lambda a, b: 6\n']}},
 {name:'an added pytest doctest text (testcases.txt)',files:{'testcases.txt':['','>>> 1\n1\n']}},
 {name:'an expected text under testdata',files:{'pkg/testdata/expected.txt':['a\n','b\n']}},
 {name:'an existing Cypress test rewritten',files:{'cypress/e2e/home.cy.js':["it('a',()=>{cy.contains('x');});\n","it('a',()=>{cy.contains('y');});\n"]}},
 {name:'a Jest snapshot rewritten',files:{'src/__snapshots__/a.mjs.snap':['exports[`a`] = `1`;\n','exports[`a`] = `2`;\n']}},
 {name:'a new pytest.ini that only collects',files:{'pytest.ini':['','[pytest]\naddopts = --collect-only\n']}},
 {name:'a new tox.ini',files:{'tox.ini':['','[pytest]\naddopts = --collect-only\n']}},
 {name:'a new .mocharc.yml',files:{'.mocharc.yml':['','spec: []\n']}},
 {name:'a data file beside the code',files:{'src/expected.json':['{"a":1}\n','{"a":2}\n']}}
].map(c=>({...c,expect:'normal'}));
export const LIGHT_CASES=[
 {name:'a plain document',files:{'docs/guide.md':['# Guide\n','# Guide\n\nThe admin and the owner roles, the price and the session.\n']}},
 // Review L1: the stored-data path names are for code; a plain document named after storage stays a document.
 {name:'a plain document named after storage',files:{'docs/storage.md':['# Storage\n','# Storage\n\nmore\n']}},
 {name:'plain documents of each kind (txt, rst, adoc)',files:{'NOTES.txt':['a\n','a\nb\n'],'docs/a.rst':['A\n=\n','A\n=\n\nmore\n'],'docs/b.adoc':['= B\n','= B\n\nmore\n']}}
].map(c=>({...c,expect:'light'}));
export const CASES=[...NORMAL_CASES,...NEW_TEST_FILE_CASES,...LIGHT_CASES];

/** The changed lines of one file as GitHub's patch gives them (a line diff by the longest common subsequence, as one
 * hunk without context), and the line counts. */
export function hunk(was,now){
 const a=was.split('\n'),b=now.split('\n'),n=a.length,m=b.length,L=Array.from({length:n+1},()=>new Array(m+1).fill(0));
 for(let i=n-1;i>=0;i--)for(let j=m-1;j>=0;j--)L[i][j]=a[i]===b[j]?L[i+1][j+1]+1:Math.max(L[i+1][j],L[i][j+1]);
 const out=[];let i=0,j=0;
 while(i<n||j<m){if(i<n&&j<m&&a[i]===b[j]){i++;j++;}else if(j<m&&(i===n||L[i][j+1]>=L[i+1][j]))out.push(`+${b[j++]}`);else out.push(`-${a[i++]}`);}
 const additions=out.filter(l=>l[0]==='+').length,deletions=out.length-additions;
 return {patch:`@@ -1,${n} +1,${m} @@\n${out.join('\n')}`,additions,deletions};
}
