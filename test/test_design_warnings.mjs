/**
 * #2348: the light static checks review-run --pre-commit gives as warnings (src/design-warnings.mjs): regular
 * expressions whose time can grow with the square of the input or faster, and cycles of relative imports.
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import * as dw from '../src/design-warnings.mjs';
import {tempDir} from './helpers/temp-dir.mjs';
import {assertLinear} from './helpers/linear-time.mjs';
import {hunkSpans} from '../src/review-context.mjs';
import {directGit} from './helpers/direct-git.mjs';
// #2901: git without the macOS xcrun shim (direct-git.mjs, #2421), before the tests start any git.
directGit();

const {scanScript,regexProblems,relativeImports,designWarnings}=dw;
const kinds=(pattern,flags)=>regexProblems(pattern,flags).map(p=>p.startsWith('入れ子')?'nested':'leading');

test('regular expressions: the leading quantifier an unanchored search reads again, and nested quantifiers without a separator',()=>{
 for(const [pattern,flags,want] of [
  // The kind of #2342: a run of non-space characters read again from every start position.
  ['[\\w.-]+\\/[\\w.-]+','g',['leading']],['\\s+$','',['leading']],['(?:[a-z]+|x)@','',['leading']],['([A-Z]+)([A-Z][a-z])','',['leading']],
  ['(\\w+\\s?)*$','',['nested','leading']],['^(a+)+$','',['nested']],['(?:.*,)+x','',['nested','leading']],
  // Review M3: items that can match empty (min 0, a lookahead, \B) before the first unbounded run do not anchor it,
  // also inside a group ((?:a?|b) can match empty).
  ['-?\\d+\\.','',['leading']],['x?\\s+$','',['leading']],['(?=\\s)\\s+$','',['leading']],['(?:a?|b)\\s+$','',['leading']],
  ['\\B\\s+$','',['leading']],['(?:-)?\\d+\\.','',['leading']],['(?:a+)?b','',['leading']],['x{0,3}\\s+$','',['leading']],
  // Review 3 (the second counterexample, so the direction turned): a start that cannot be told is warned of: ^ with m,
  // a lookbehind other than the negative one of the run's own class, \b before a run that is not \w, a run inside a
  // lookahead.
  ['^\\s*\\/\\/.*$','gm',['leading']],['^\\s*["\']?(?:push|release)\\s*:','m',['leading']],['(?<!x)\\s+$','',['leading']],
  ['(?<=:)-?\\d+\\.','',['leading']],['\\b.+x','',['leading']],['(?=.*\\d).{8,}','',['leading']],['(?!.*x)y','',['leading']],
  // Anchored (^ without m), sticky, \b before \w, behind (?<![c]) of the run's own class c, nothing after the run, or a
  // separator in every repeat: no warning.
  ['(?:^|\\/)[^/]*x','m',['leading']],['(?:^|a?)\\s+$','',['leading']],
  ['^\\s*x','',[]],['\\b\\w+@','',[]],['(?:^)\\s+$','',[]],['(?:^|\\/)[^/]*x','',[]],['(?:^|\\/)[^/]*(?:Test|Spec)\\.','',[]],
  ['^\\s+$','',[]],['\\s+$','y',[]],['(?<![\\w.-])[\\w.-]+\\/','',[]],['\\d+','g',[]],['\\d+x?','g',[]],
  ['^(?:\\/[^/]+)*$','',[]],['^(?:[^,]*,)+$','',[]],['^(?:(?:then|else)\\s+)*x','',[]],['^(?:[^()]|\\([^()]*\\))*$','',[]],['a{2,3}b','',[]],['[+*]+?','',[]],
  // The other side of M3: a fixed token, ^ (without m) or y before the run still fixes it.
  ['^-?\\d+\\.','',[]],['-?\\d+\\.','y',[]],['x\\s+$','',[]],['(?:a|b)\\s+$','',[]],['-?^\\d+\\.','',[]],
 ])assert.deepEqual(kinds(pattern,flags),want,`/${pattern}/${flags}`);
 // The place is named: the quantified part, verbatim.
 assert.match(regexProblems('[\\w.-]+\\/x','g')[0],/^先頭の`\[\\w\.-\]\+`を開始位置ごとに読み直し、入力長の二乗の時間になり得る/);
 assert.match(regexProblems('-?\\d+\\.')[0],/^先頭の`\\d\+`を/);
 assert.match(regexProblems('^(\\w+\\s?)*$')[0],/^入れ子の量指定子`\(\\w\+\\s\?\)\*`/);
 // Unbalanced or odd patterns do not throw.
 for(const p of ['(','[','\\','a{','(?<n>a','x)*','?','(?','*a+b'])assert.doesNotThrow(()=>regexProblems(p),p);
});

test('scanScript: regex literals and RegExp strings with their lines; not division, strings or comments',()=>{
 const src=["const a = x / 2 / y;","// const b = /\\s+$/;","const c = '/\\s+$/';","const d = s.replace(/\\s+$/g, '');",
  "/* /(a+)+/ */ if (ok) return /[/]+x/.test(s);","const e = new RegExp('\\\\s+$');","const t = `a/${b}/c`;"].join('\n');
 const {regexes,code}=scanScript(src);
 assert.deepEqual(regexes.map(r=>[r.line,r.pattern,r.flags]),[[4,'\\s+$','g'],[5,'[/]+x',''],[6,'\\s+$','']]);
 assert(!code.includes('(a+)+')&&code.split('\n').length===7,'comments blanked, lines kept');
});

test('#2348: established source grammar decodes string escapes and flags, including multiline constructs',()=>{
 const source=[
  String.raw`const a = new /* between */ RegExp(`,
  String.raw`  "\u005cs+",`,
  '  "gy");',
  'if (a) /x+/u.test("x");',
  'const b = RegExp("x" + "y");',
  'const c = obj.RegExp("x");',
  'const text = "new RegExp(\'x\')";',
  'const jsx = <span>{/b+/.test("b")}</span>;',
 ].join('\n');
 const scanned=scanScript(source,'example.jsx');
 assert.equal(scanned.complete,true);
 assert.deepEqual(scanned.regexes.map(({line,endLine,pattern,flags})=>[line,endLine,pattern,flags]),[
  [1,3,'\\s+','gy'],[4,4,'x+','u'],[8,8,'b+',''],
 ]);
 assert.equal(scanScript('const a = RegExp("x", flags);','example.js').complete,false);
 // #2640 (CodeRabbit): the imports are read apart from the regular expressions; an import of a name that is not a literal is not
 assert.equal(scanScript('const a = RegExp("x", flags);','example.js').importsComplete,true);
 assert.equal(scanScript('const m = "./a.js"; import(m);','example.mjs').importsComplete,false);
 assert.equal(scanScript('const a = /[;','example.js').importsComplete,false);
 assert.equal(scanScript('const a = /[;','example.js').complete,false);
 const ts=scanScript('import type {A} from "./a.js"; const value: A = {} as A;','example.ts');
 assert.equal(ts.complete,true);assert.deepEqual(ts.imports,[{spec:'./a.js',line:1}]);
 assert.deepEqual(scanScript(String.raw`import ".\u002fa.js";`,'example.mjs').imports,[{spec:'./a.js',line:1}]);
});

test('#2348: regex grammar validates flags and unsupported patterns without claiming complete observation',()=>{
 assert.match(regexProblems('(', '')[0],/構文を解析できない/);
 assert.match(regexProblems('a','gg')[0],/構文を解析できない/);
 assert.deepEqual(regexProblems('[a&&a]+','v'),[]);
});

test('#2348: nullable next items and overlapping start separators do not claim a fixed start',()=>{
 assert.deepEqual(kinds('\\b\\w*@'),['leading']);
 assert.deepEqual(kinds('(?<![ab])[ab]*@'),['leading']);
 assert.deepEqual(kinds('(?:^|\\n)\\s*#'),['leading']);
 assert.deepEqual(kinds('(?:^|\\n)\\d*#'),[]);
 assert.deepEqual(kinds('(?:^|/)[^/]*#'),[]);
 assert.deepEqual(kinds('\\b\\w+@'),[]);
 assert.deepEqual(kinds('(?<![ab])[ab]+@'),[]);
});

test('scanScript (review L1): a JSX closing tag is not a regular expression, and a template literal nested in ${} keeps the places after it',()=>{
 const pat=src=>scanScript(src).regexes.map(r=>[r.line,r.pattern]);
 assert.deepEqual(pat("const v = <><b>x</b>{s.replace(/\\s+$/,'')}</>;"),[[1,'\\s+$']]);
 assert.deepEqual(pat("const v = `a${`b`}c ${s.replace(/\\s+$/,'')}`;\nconst w = /x+y/;"),[[1,'\\s+$'],[2,'x+y']]);
 assert.deepEqual(pat("const v = `a${ {k:`/${1}/`}.k }b/c`;\nconst w = 1 / 2 / 3;\nconst x = /z+$/;"),[[3,'z+$']],'braces inside ${} and a template inside it');
 assert.deepEqual(pat("const v = `x\n${a}\ny`;\nconst w = /q+r/;"),[[4,'q+r']],'lines counted through a template');
 // The other side: a comparison before a regular expression with a space is still read; a/b is still division.
 assert.deepEqual(pat("if (a < /x+y/.exec(s).length) f(a/b/c);"),[[1,'x+y']]);
});

test('scanScript and relativeImports take time linear in valid and invalid source (review M2)',()=>{
 assertLinear(s=>scanScript(s),n=>'(/['.repeat(n),'scanScript of (/[ repeated',4000);
 assertLinear(s=>relativeImports(s),n=>"import './a.mjs';\n".repeat(n),'relativeImports of many imports',4000);
 // Invalid sources must not silently become complete empty observations.
 assert.equal(scanScript('(/[(/[\nx=/a+b/;').complete,false);
});

test('commented source retains bounded parser work as the file grows',()=>{
 assertLinear(s=>scanScript(s,'sample.mjs'),n=>'// explain the next operation\nvisit();\n'.repeat(n),'commented source',2000);
});

test('direct parser preserves warning observations, comment masks and UTF-16/Git line positions',()=>{
 const examples=[
  ['sample.mjs','#!/usr/bin/env node\r\n/* header */\r\nconst first = 1 /* trailing */;\r\n// line\u2028const second = /x+/;\n',
   ['/* header */','/* trailing */','// line'],[{line:4,endLine:4,pattern:'x+',flags:''}],[]],
  ['sample.mjs','/**\n * First note 🙂\r\n *//**\n * Second note\n */ const p = /x+/;\nconst text = "/* string */";\n',
   ['/**\n * First note 🙂\r\n */','/**\n * Second note\n */'],[{line:5,endLine:5,pattern:'x+',flags:''}],[]],
  ['sample.mjs','const marker = "\u{1f642}";\r/* note */\u2029const next = /a+/;\n',
   ['/* note */'],[{line:1,endLine:1,pattern:'a+',flags:''}],[]],
  ['sample.ts','import type {Value} from "./types.js"; /* note */\nconst value: Value = {} as Value /* end */;\nexport {value};\n',
   ['/* note */','/* end */'],[],[{spec:'./types.js',line:1}]],
 ];
 for(const [file,source,comments,regexes,imports] of examples){
  const code=comments.reduce((masked,comment)=>masked.replace(comment,comment.replace(/[^\n\r]/g,' ')),source);
  assert.deepEqual(scanScript(source,file),{code,regexes,imports,complete:true,importsComplete:true});
  assert.equal(code.length,source.length,'UTF-16 offsets are preserved');
 }
});

const annotationCases=JSON.parse(fs.readFileSync(new URL('./fixtures/design-warnings/annotation-cases.json',import.meta.url),'utf8'));

test('annotations and adjacent comments keep warning meanings in ordinary JavaScript and TypeScript',()=>{
 for(const file of ['sample.js','sample.ts']){
  const sources=[annotationCases.ordinary,annotationCases.annotated,annotationCases.satisfies,...annotationCases.equivalence];
  if(file.endsWith('.ts'))sources.push(annotationCases.typescript);
  for(const source of sources){
   const actual=scanScript(source,file);
   const imports=source.includes('import "./sample.mjs"')?[{spec:'./sample.mjs',line:2}]:[];
   assert.deepEqual({regexes:actual.regexes,imports:actual.imports,complete:actual.complete},{regexes:[],imports,complete:true},source);
   assert.equal(actual.code.length,source.length);
   const breaks=text=>[...text.matchAll(/[\n\r]/g)].map(match=>match.index);
   assert.deepEqual(breaks(actual.code),breaks(source),source);
  }
 }
});

test('explicit CommonJS and TypeScript module syntax retain the warning scanner observations',()=>{
 const common='with ({value:1}) { var n=010; delete n; }\nconst p=/a+b/; import("./dynamic.js");';
 const cjs=scanScript(common,'sample.cjs');
 assert.equal(cjs.complete,true);assert.deepEqual(cjs.regexes,[{line:2,endLine:2,pattern:'a+b',flags:''}]);assert.deepEqual(cjs.imports,[{spec:'./dynamic.js',line:2}]);
 assert.equal(scanScript(common,'sample.mjs').complete,false,'do not loosen module syntax');
 const cts='import {Value} from "./module.js";\ntype T=import("./type.js").T;\nconst p:RegExp=/a+b/; export {p};';
 assert.deepEqual(scanScript(cts,'sample.cts'),{code:cts,regexes:[{line:3,endLine:3,pattern:'a+b',flags:''}],imports:[{spec:'./module.js',line:1},{spec:'./type.js',line:2}],complete:true,importsComplete:true});
});

test('proposal syntax and recovered or rejected errors retain the warning scanner observations',()=>{
 for(const source of ['const y = x |> f;','const y = x |> %.length;','const y = %Intrinsic(1);']){
  const parsed=scanScript(source+' const p=/x+/;','sample.mjs');
  assert.equal(parsed.complete,true,source);assert.deepEqual(parsed.regexes,[{line:1,endLine:1,pattern:'x+',flags:''}],source);
 }
 for(const source of ['break;','continue;','export default 1; export default 2;','function f(...args, x) {}']){
  const parsed=scanScript(source+' const p=/x+/;','sample.mjs');
  assert.equal(parsed.complete,false,source);assert.deepEqual(parsed.regexes,[],source);
 }
 const recovered=scanScript('const x=1; const x=2; const p=/x+/;','sample.mjs');
 assert.equal(recovered.complete,false);assert.deepEqual(recovered.regexes,[{line:1,endLine:1,pattern:'x+',flags:''}]);
});

test('block comment line scanning does not search beyond comment ranges',async()=>{
 // Observe the character span sent to the new-line regex, rather than time on a loaded CI runner.
 const nativeTest=RegExp.prototype.test,source=/\r\n|[\r\n\u2028\u2029]/g.source;let work=0;
 try{
  RegExp.prototype.test=function(value){
   if(this.global&&this.source===source)work+=Math.max(0,String(value).length-this.lastIndex);
   return Reflect.apply(nativeTest,this,[value]);
  };
  const {scriptParsers}=await import(new URL('../vendor/design-parser.mjs?block-comment-work',import.meta.url));
  for(const name of ['babel','babel-ts']){
   const count=n=>{
    work=0;
    const parsed=scriptParsers[name].parse(Array.from({length:n},()=>'/* note */ visit();').join(' '),{});
    assert.equal(parsed.errors.length,0);assert.equal(parsed.program.body.length,n);
    return work;
   };
   const small=count(128),large=count(512);
   assert(large<=8*(small+1)+16,`${name}: block comment line scanning must be bounded`);
  }
 }finally{RegExp.prototype.test=nativeTest;}
});

test('annotation lookup does not rescan a growing list for each parenthesized expression',async()=>{
 // Import a separate copy after observing the native backward-search predicate.
 // Measuring comparisons keeps the specific regression deterministic on loaded runners.
 const findLast=Array.prototype.findLast;let comparisons=0,scriptParsers;
 try{
  Array.prototype.findLast=function(predicate,thisArg){
   return findLast.call(this,(...args)=>{comparisons++;return Reflect.apply(predicate,thisArg,args);});
  };
  ({scriptParsers}=await import(new URL('../vendor/design-parser.mjs?annotation-comparisons',import.meta.url)));
 }finally{Array.prototype.findLast=findLast;}
 for(const name of ['babel','babel-ts'])for(const kind of ['ordinary','annotated','satisfies']){
  const count=n=>{
   comparisons=0;
   const parsed=scriptParsers[name].parse(annotationCases[kind].repeat(n),{});
   assert.equal(parsed.errors.length,0);assert.equal(parsed.program.body.length,n);
   return comparisons;
  };
  const small=count(128),large=count(512);
  assert(large<=8*(small+1)+16,`${name} ${kind}: growing input must not cause repeated whole-list searches`);
 }
});

test('normalization bounds total source range and adjacent comment work',async()=>{
 // Count character work and array shifts, rather than timings on a loaded runner.
 // Import a fresh parser so its references to native methods are also measured.
 const methods=['trim','trimEnd','trimStart','split','matchAll'];
 const originals=new Map(methods.map(name=>[name,String.prototype[name]]));
 const slice=String.prototype.slice,splice=Array.prototype.splice;
 let work=0;
 try{
  for(const [name,original] of originals)String.prototype[name]=function(...args){
   work+=this.length;return Reflect.apply(original,this,args);
  };
  String.prototype.slice=function(...args){const result=slice.apply(this,args);work+=result.length;return result;};
  Array.prototype.splice=function(start,...args){work+=this.length-Math.min(this.length,Math.max(0,start<0?this.length+start:start));return splice.call(this,start,...args);};
  const {scriptParsers}=await import(new URL('../vendor/design-parser.mjs?source-range-work',import.meta.url));
  const families=[
   n=>annotationCases.annotated.repeat(n),
   n=>annotationCases.prefix+' '.repeat(64*n)+annotationCases.expression.repeat(n),
   n=>annotationCases.docComment.repeat(n)+annotationCases.ordinaryStatement.repeat(n),
   n=>annotationCases.ordinaryStatement.repeat(n),
  ];
  for(const name of ['babel','babel-ts'])for(const family of families){
   const count=n=>{
    const input=family(n);work=0;
    const ast=scriptParsers[name].parse(input,{}),observed=work;
    assert.equal(ast.errors.length,0);assert.equal(ast.program.body.length,n);
    return observed;
   };
   const small=count(64),large=count(256);
   assert(large<=8*(small+1)+64,`${name}: total source range work must scale with input`);
  }
 }finally{
  for(const [name,original] of originals)String.prototype[name]=original;
  String.prototype.slice=slice;Array.prototype.splice=splice;
 }
});

test('failed character-set expression parses release the shared parser state before the next pattern',async()=>{
 const {RegExpParser}=await import('../vendor/design-parser.mjs');
 const parse=RegExpParser.prototype.parsePattern,calls=[];
 try{
  RegExpParser.prototype.parsePattern=function(...args){
   calls.push({parser:this,retained:this._state._expressionBufferMap.size});
   return parse.apply(this,args);
  };
  assert.deepEqual(regexProblems('[a&&a]+','v'),[]);
  for(const [invalid,valid] of [['[a&&b&&]','[a&&a]+'],['[a--b--]','[a--b]+']]){
   assert.match(regexProblems(invalid,'v')[0],/構文を解析できない/);
   assert.deepEqual(regexProblems(valid,'v'),[]);
  }
  assert.deepEqual(regexProblems('[a&&a]+','v'),[]);
  assert(calls.every(call=>call.retained===0),'a failed AST must not remain in the next parse');
  assert.notEqual(calls[1].parser,calls[2].parser);
  assert.notEqual(calls[3].parser,calls[4].parser);
  assert.equal(calls[4].parser,calls[5].parser,'successful parses retain ordinary parser reuse');
 }finally{RegExpParser.prototype.parsePattern=parse;}
});

test('regexProblems takes time linear in a pattern of many groups that can match nothing; a pattern past PATTERN_MAX is not read (second review M1)',()=>{
 assertLinear(p=>regexProblems(p),n=>'(a?)'.repeat(n)+'x','regexProblems of (a?) repeated',200);
 assert.deepEqual(regexProblems('(a?)'.repeat(2000)+'x'),[`${dw.PATTERN_MAX}文字を超えるため検査していない`]);
});

test('relativeImports: literal examples never become edges; actual import and re-export declarations remain',()=>{
 const examples=[
  'const example = `import {value} from "./example.mjs"`;',
  'export const example = `import {value} from "./example.mjs"`;',
  'export const example = "import {value} from \'./example.mjs\'";',
  'export default `from "./example.mjs"`;',
  'export const note = /import from "example"/;',
  'export {example}; const note = `from "./example.mjs"`;',
  'const note = {import: 1}; obj.import("./example.mjs");',
  'const variable = "x"; const p = import("./example.mjs" + variable);',
 ];
 for(const example of examples)assert.deepEqual(relativeImports(example),[],example);
 const actual=[
  ['import a from "./a.mjs";', './a.mjs'],
  ['export {a} /* example */ from "./a.mjs";', './a.mjs'],
  ['export * as a from "./a.mjs";', './a.mjs'],
  ['import a, * as ns from "./a.mjs";', './a.mjs'],
  ['import type {A} from "./a.mjs";', './a.mjs'],
  ['import type, {A} from "./a.mjs";', './a.mjs'],
  ['export type {A} from "./a.mjs";', './a.mjs'],
  ['import 名 from "./a.mjs";', './a.mjs'],
  [String.raw`import \u540D from "./a.mjs";`, './a.mjs'],
  ['export const example = `note ${import("./a.mjs")} text`;', './a.mjs'],
 ];
 const longComment='/*'+ 'x'.repeat(2200) +'*/';
 actual.push([`import ${longComment} './a.mjs';`,'./a.mjs'],
  [`import(${longComment} './a.mjs');`,'./a.mjs'],
  [`export {a} ${longComment} from './a.mjs';`,'./a.mjs']);
 for(const [source,spec] of actual)assert.deepEqual(relativeImports(source),[{spec,line:1}],source);
});

test('TypeScript import types use literal relative specifiers at their physical lines',()=>{
 const cases=[
  ['type X = import("./b.ts").B;',[{spec:'./b.ts',line:1}]],
  ['type X = typeof\n  import("./b.ts");',[{spec:'./b.ts',line:2}]],
  ['type X = import("./b.ts");',[{spec:'./b.ts',line:1}]],
  ['type X = import("./b.ts", { with: { type: "json" } }).B;',[{spec:'./b.ts',line:1}]],
  ['type X = import("./b.ts").B<import("./c.ts").C>;',[{spec:'./b.ts',line:1},{spec:'./c.ts',line:1}]],
  [String.raw`type X = import(".\u002fb.ts").B;`,[{spec:'./b.ts',line:1}]],
  ['type X = import("external-package").B; const example = "import ./b.ts";',[]],
 ];
 for(const [source,imports] of cases){
  const parsed=scanScript(source,'sample.ts');assert.equal(parsed.complete,true);assert.deepEqual(parsed.imports,imports);
 }
 assert.equal(scanScript('type X = import(moduleName);','sample.ts').complete,false);
});

test('relative imports and one report per cycle of relative imports through changed files, with the import lines (review M2, L2)',t=>{
 assert.deepEqual(relativeImports("import a from './a.mjs';\nexport {b} from \"../b.js\";\nimport './c.mjs';\nconst d = await import('./d.mjs');\nimport fs from 'node:fs';").map(x=>[x.spec,x.line]),
  [['./a.mjs',1],['../b.js',2],['./c.mjs',3],['./d.mjs',4]]);
 const samples=["const example = \"import './example.mjs'\";","const template = `import './illustration.mjs'`;",
  "// import './comment.mjs';","import './actual.mjs';","const dynamic = import('./next.mjs');"];
 assert.deepEqual(relativeImports(samples.join('\n')),[{spec:'./actual.mjs',line:4},{spec:'./next.mjs',line:5}]);
 const root=tempDir('asc-design-');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const w=(f,s)=>{fs.mkdirSync(path.dirname(path.join(root,f)),{recursive:true});fs.writeFileSync(path.join(root,f),s);};
 w('src/a.mjs',"import {b} from './b.mjs';\n");w('src/b.mjs',"\n// import {a} from './a.mjs';\nimport {c} from './c';\n");w('src/c.mjs',"import {a} from './a.mjs';\n");w('src/d.mjs',"import {a} from './a.mjs';\n");
 const abs=f=>path.join(root,f),rel=c=>c.path.map(x=>`${path.relative(root,x.file)}:${x.line}`);
 const none=()=>false;
 let r=dw.importCycles(root,[abs('src/a.mjs')],{added:none});
 assert.deepEqual(r.cycles.map(rel),[['src/a.mjs:1','src/b.mjs:3','src/c.mjs:1']]);assert.equal(r.cycles[0].added,false);assert.equal(r.cut,null);
 assert.deepEqual(dw.importCycles(root,[abs('src/d.mjs')],{added:none}).cycles,[],'it reaches a cycle but is not on it');
 w('src/example.mjs','export const example = `import {value} from "./returns.mjs"`;');
 w('src/returns.mjs',"import './example.mjs';");
 assert.deepEqual(dw.importCycles(root,[abs('src/example.mjs')],{added:()=>true}).cycles,[],'literal examples do not form a cycle');
 // L2: three changed files on one cycle: one report; an added import line on the cycle marks it as made by the change.
 r=dw.importCycles(root,['src/a.mjs','src/b.mjs','src/c.mjs'].map(abs),{added:(f,line)=>f===abs('src/b.mjs')&&line===3});
 assert.equal(r.cycles.length,1);assert.equal(r.cycles[0].added,true);
 // A component can contain more than one cycle. If the first falls on unchanged imports, show the added import instead.
 w('src/e.mjs',"import './f.mjs';\n");
 w('src/f.mjs',"import './e.mjs';\nimport './g.mjs';\n");
 w('src/g.mjs',"import './f.mjs';\n");
 r=dw.importCycles(root,['src/e.mjs','src/g.mjs'].map(abs),{added:(f,line)=>f===abs('src/g.mjs')&&line===1});
 assert.equal(r.cycles.length,1);assert.equal(r.cycles[0].added,true);
 assert.deepEqual(rel(r.cycles[0]),['src/g.mjs:1','src/f.mjs:2']);
 // M2: each file is read once, however many changed files there are (one graph, its strongly connected components).
 const reads=new Map(),read=f=>{reads.set(f,(reads.get(f)??0)+1);try{return fs.readFileSync(f,'utf8');}catch{return null;}};
 for(let k=0;k<200;k++)w(`chain/m${k}.mjs`,`import './m${k+1}.mjs';\n`);w('chain/m200.mjs',"import './m0.mjs';\n");
 r=dw.importCycles(root,Array.from({length:201},(_,k)=>abs(`chain/m${k}.mjs`)),{added:none,read});
 assert.equal(r.cycles.length,1);assert.equal(r.cycles[0].path.length,201);
 assert(Math.max(...reads.values())===1&&reads.size===201,`each file read once: ${reads.size} files, at most ${Math.max(...reads.values())} reads`);
 // A bound on the files: the check stops and says so.
 r=dw.importCycles(root,[abs('chain/m0.mjs')],{added:none,limits:{files:50}});
 assert.match(r.cut,/file/);
 w('src/b.mjs',"export const b=1;\n");
 assert.deepEqual(dw.importCycles(root,[abs('src/a.mjs')],{added:none}).cycles,[]);
});

const repoOf=t=>{
 const root=tempDir('asc-design-git-');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const g=(...a)=>spawnSync('git',['-C',root,...a],{encoding:'utf8'});
 const git=(cwd,args)=>{const r=spawnSync('git',['-C',cwd,...args],{encoding:'utf8'});return r.status===0?r.stdout.trim():null;};
 g('init','-q','-b','main');g('config','user.email','t@example.com');g('config','user.name','t');g('config','commit.gpgsign','false');
 fs.mkdirSync(path.join(root,'src'));fs.mkdirSync(path.join(root,'test'));
 return {root,g,git,w:(f,s)=>fs.writeFileSync(path.join(root,f),s)};
};

test('#2348: multiline pattern changes and invalid source observations are reported conservatively',t=>{
 const {root,g,git,w}=repoOf(t);
 const source=(flags)=>`export const value = new RegExp(\n  "x+",\n  "${flags}");\n`;
 // A static pattern with valid flags is observed; invalid source cannot produce a disappeared-warning decision.
 w('src/example.mjs',source('g'));g('add','.');g('commit','-qm','base');
 w('src/example.mjs',source('gg'));
 const result=dw.designWarningScopes(root,'main',null,git).current;
 assert.equal(result.complete,false);
 assert.match(result.lines.join('\n'),/構文を解析できない/);
 w('src/example.mjs','export const value = /[;\n');
 const invalid=dw.designWarningScopes(root,'main',null,git).current;
 assert.equal(invalid.complete,false);
 assert.match(invalid.lines.join('\n'),/構文解析できないscript/);
});

test('#2348: Git physical lines preserve warning observations for all JavaScript line separators',t=>{
 const {root,g,git,w}=repoOf(t);
 g('config','core.autocrlf','false');
 const prefix='export const marker="\u{1f642}";';
 const source=separator=>prefix+separator+'export const value=/a+$/;'+separator+'import "./b.mjs";\n';
 w('src/a.mjs',prefix+'\n');w('src/b.mjs','import "./a.mjs";\n');
 g('add','.');g('commit','-qm','base');const base=git(root,['rev-parse','HEAD']);
 w('src/a.mjs',source('\n'));g('add','.');g('commit','-qm','reviewed');const reviewed=git(root,['rev-parse','HEAD']);
 const previous=dw.designWarningScopes(root,base,null,git).current;
 assert.equal(previous.complete,true);assert.equal(previous.items.length,2);
 for(const [label,separator,regexLine,importLine] of [
  ['LF','\n',2,3],['CRLF','\r\n',2,3],['CR','\r',1,1],['LS','\u2028',1,1],['PS','\u2029',1,1],
 ]){
  const text=source(separator);w('src/a.mjs',text);
  const parsed=scanScript(text,'a.mjs');
  assert.equal(parsed.regexes[0].line,regexLine,label);
  assert.equal(parsed.regexes[0].endLine,regexLine,label);
  assert.equal(parsed.imports[0].line,importLine,label);
  const current=dw.designWarningScopes(root,base,reviewed,git);
  assert.equal(current.current.complete,true,label);
  assert.equal(current.correction.complete,true,label);
  assert.equal(current.current.items.length,2,label);
  const lines=current.current.lines.join('\n');
  assert(lines.includes(`src/a.mjs:${regexLine} 正規表現`),label);
  assert(lines.includes('この変更で足したimportが載る'),label);
  assert(lines.includes(`src/a.mjs:${importLine} → src/b.mjs:1`),label);
  const compared=dw.compareDesignWarnings({...current,previous});
  assert(!compared.some(line=>line.includes('消失、解消の判断')),label);
 }
 // Constructor ranges use the same physical offset mapping, including a final flag on a later LF line.
 const constructor=scanScript('const x=1;\u2028new RegExp(\r\n  "x+", "g");','sample.mjs');
 assert.deepEqual(constructor.regexes.map(({line,endLine})=>[line,endLine]),[[1,2]]);
});

test('designWarnings: only added lines of changed code that is not a test; the question line with any changed code',t=>{
 const {root,g,git,w}=repoOf(t);
 w('src/old.mjs',"export const t=s=>s.replace(/\\s+$/,'');\n");g('add','.');g('commit','-qm','base');
 assert.deepEqual(designWarnings(root,'main',git),[],'no change');
 w('src/old.mjs',"export const t=s=>s.replace(/\\s+$/,'');\nexport const u=s=>/^(\\w+\\s?)*$/.test(s);\n");
 w('test/a.test.mjs',"const x=/\\s+$/;\n");
 const lines=designWarnings(root,'main',git);
 assert.equal(lines.length,3,lines.join('\n'));
 assert.match(lines[1],/^- src\/old\.mjs:2 正規表現 \/\^\(\\w\+\\s\?\)\*\$\/：入れ子の量指定子/,'the added line only; the old line 1 and the test are not named');
 assert.match(lines[2],/設計の確認/);
 w('src/old.mjs',"export const t=s=>s.replace(/\\s+$/,'');\nexport const u=1;\n");
 assert.deepEqual(designWarnings(root,'main',git).length,1,'changed code without a warning: the question only');
 // A git that fails or cannot give the diff: one line that says the check did not run, never a throw.
 assert.match(designWarnings(root,'main',()=>{throw Error('x');}).join('\n'),/設計の警告の検査をしていない/);
 assert.match(designWarnings(root,'main',(cwd,args)=>args.includes('diff')?null:git(cwd,args)).join('\n'),/設計の警告の検査をしていない/);
});

test('designWarnings (second review M2): a hunk that only removes lines adds no line, so the line before it is not named',t=>{
 const {root,g,git,w}=repoOf(t);
 w('src/a.mjs',"import {b} from './b.mjs';\nexport const t=s=>s.replace(/\\s+$/,'');\nexport const x=1;\nexport const y=2;\n");
 w('src/b.mjs',"import {t} from './a.mjs';\nexport const b=t;\n");g('add','.');g('commit','-qm','base');
 w('src/a.mjs',"import {b} from './b.mjs';\nexport const t=s=>s.replace(/\\s+$/,'');\n");
 const lines=designWarnings(root,'main',git);
 assert.doesNotMatch(lines.join('\n'),/src\/a\.mjs:2 正規表現/,'the regex of line 2 was not added');
 assert.match(lines.join('\n'),/import の既存の循環（この変更で足したimportは載らない）/);
 assert.deepEqual([...hunkSpans('+++ b/a.mjs\n@@ -3,2 +2,0 @@\n@@ -9 +8 @@\n',{addedOnly:true})],[['a.mjs',[[8,8]]]]);
 assert.deepEqual([...hunkSpans('+++ b/a.mjs\n@@ -3,2 +2,0 @@\n')],[['a.mjs',[[2,2]]]],'the other callers keep the line before a removal');
 assert.deepEqual([...hunkSpans('+++ b/a.mjs\n@@ -3,2 +2,0 @@\n',{addedOnly:true})],[['a.mjs',[]]],'a file of removals only is still changed');
});

test('designWarnings (review M1): a quoted non-ASCII path and the user\'s diff prefix settings read the same lines',t=>{
 const {root,g,git,w}=repoOf(t);
 w('src/a.mjs','export const a=1;\n');w('src/日本語.mjs','export const j=1;\n');g('add','.');g('commit','-qm','base');
 w('src/a.mjs','export const a=1;\nexport const b=2;\n');
 w('src/日本語.mjs',"export const j=1;\nexport const k=s=>s.replace(/\\s+$/,'');\n");
 w('src/新規.mjs',"export const n=s=>/x?\\s+$/.test(s);\n");
 const want=lines=>{
  const text=lines.join('\n');
  assert.match(text,/^- src\/日本語\.mjs:2 正規表現 \/\\s\+\$\//m,text);
  assert.match(text,/^- src\/新規\.mjs:1 正規表現 /m,text);
  assert(!/src\/a\.mjs:2/.test(text),text);
 };
 want(designWarnings(root,'main',git));
 for(const [k,v] of [['diff.mnemonicPrefix','true'],['diff.noprefix','true'],['core.quotePath','true']]){g('config',k,v);want(designWarnings(root,'main',git));}
});

test('designWarnings (review M2): a changed file that is not a regular file is not read; a bound on the time stops the check with one line',t=>{
 const {root,g,git,w}=repoOf(t);
 w('src/a.mjs','export const a=1;\n');g('add','.');g('commit','-qm','base');
 // A link to a regular file that would warn: not read, so no warning names it. Not a link to a device such as /dev/zero:
 // if the check ever read it, the test would take all the memory of the machine instead of failing.
 const outside=tempDir('asc-design-link-');t.after(()=>fs.rmSync(outside,{recursive:true,force:true}));
 fs.writeFileSync(path.join(outside,'u.mjs'),"export const u=s=>s.replace(/\\s+$/,'');\n");
 fs.symlinkSync(path.join(outside,'u.mjs'),path.join(root,'src/z.mjs'));
 w('src/a.mjs',"export const a=1;\nexport const t=s=>s.replace(/\\s+$/,'');\n");
 const lines=designWarnings(root,'main',git);
 assert.match(lines.join('\n'),/src\/a\.mjs:2/);
 assert.doesNotMatch(lines.join('\n'),/src\/z\.mjs/,'a link is not read');
 // A clock past the bound: the check stops, says so in one line, and the question line still comes.
 let t0=0;const late=designWarnings(root,'main',git,{now:()=>(t0+=60_000)});
 assert.match(late.join('\n'),/設計の警告の検査を.*打ち切った/);assert.match(late.at(-1),/設計の確認/);
});


test('designWarnings: byte and file bounds are shared over the changed files and imports',t=>{
 const {root,g,git,w}=repoOf(t);
 const a="import './b.mjs';\n// 日本語\n",b="import './a.mjs';\n";
 w('src/a.mjs',"import './b.mjs';\n");w('src/b.mjs',b);g('add','.');g('commit','-qm','base');
 w('src/a.mjs',a);
 const exact=Buffer.byteLength(a)+Buffer.byteLength(b);
 const hit=designWarnings(root,'main',git,{limits:{bytes:exact,files:2}}).join('\n');
 assert.match(hit,/import の既存の循環/);assert.doesNotMatch(hit,/打ち切った/);
 const low=designWarnings(root,'main',git,{limits:{bytes:exact-1}}).join('\n');
 assert.match(low,/上限（.*byte）/);assert.doesNotMatch(low,/import の既存の循環/);
 const one=designWarnings(root,'main',git,{limits:{files:1}}).join('\n');
 assert.match(one,/上限（file 1件）/);assert.doesNotMatch(one,/import の既存の循環/);
});

test('designWarnings: a rename without added lines starts import analysis at its destination',t=>{
 const {root,g,git,w}=repoOf(t);
 w('src/old.mjs',"import './b.mjs';\n");w('src/b.mjs',"import './新規.mjs';\n");g('add','.');g('commit','-qm','base');
 assert.equal(g('mv','src/old.mjs','src/新規.mjs').status,0);
 const lines=designWarnings(root,'main',git).join('\n');
 assert.match(lines,/src\/新規\.mjs:1 → src\/b\.mjs:1 → src\/新規\.mjs/);
 assert.doesNotMatch(lines,/この変更で足したimportが載る/);
});

test('importCycles: reads only regular files whose real location is inside the worktree',t=>{
 const root=tempDir('asc-design-root-'),outside=tempDir('asc-design-out-');
 t.after(()=>{fs.rmSync(root,{recursive:true,force:true});fs.rmSync(outside,{recursive:true,force:true});});
 const a=path.join(root,'a.mjs');
 fs.writeFileSync(a,"import './inside/b.mjs';\nimport './alias/c.mjs';\n");
 fs.mkdirSync(path.join(root,'inside'));fs.writeFileSync(path.join(root,'inside/b.mjs'),'export const value=1;\n');
 fs.writeFileSync(path.join(outside,'c.mjs'),'export const value=2;\n');
 fs.symlinkSync(outside,path.join(root,'alias'),'dir');
 const reads=[];
 const result=dw.importCycles(root,[a],{read:f=>{reads.push(f);return fs.readFileSync(f,'utf8');}});
 assert.equal(result.cut,null);assert.deepEqual(reads,[a,path.join(root,'inside/b.mjs')]);
});


test('#2348 warning scopes: a re-check reports correction warnings and disappeared prior observations, not header changes',t=>{
 const {root,g,git,w}=repoOf(t);
 w('src/a.mjs','export const n=1;\n');g('add','.');g('commit','-qm','base');const base=git(root,['rev-parse','HEAD']);
 g('checkout','-qb','feature');
 w('src/a.mjs',"export const n=1;\nexport const old=s=>s.replace(/a+$/,'');\nexport const keep=s=>s.replace(/b+$/,'');\n");
 g('add','.');g('commit','-qm','prior');const priorHead=git(root,['rev-parse','HEAD']);
 const prior=dw.designWarningScopes(root,base,null,git).current;
 assert.equal(prior.complete,true);assert.equal(prior.items.length,2);
 const corrected="export const n=1;\n// moved to another line\nexport const old=s=>s.replace(/^a+$/,'');\nexport const keep=s=>s.replace(/b+$/,'');\nexport const extra=s=>s.replace(/c+$/,'');\n";
 w('src/a.mjs',corrected);g('add','.');g('commit','-qm','correction');
 // Both scopes visit the same source only once; exactly one file's UTF-8 budget suffices for both inspections.
 const scopes=dw.designWarningScopes(root,base,priorHead,git,{limits:{files:1,bytes:Buffer.byteLength(corrected)}});
 assert.equal(scopes.current.complete,true);assert.equal(scopes.correction.complete,true);
 assert.equal(scopes.current.items.length,2);assert.equal(scopes.correction.items.length,1);
 assert(scopes.correction.items[0].line.includes('/c+$/'));
 assert.equal(scopes.current.items.find(item=>item.line.includes('/b+$/')).key,prior.items[1].key,'line shift is not disappearance');
 const lines=dw.compareDesignWarnings({...scopes,previous:prior});
 assert.equal(lines.filter(line=>line.includes('消失、解消の判断')).length,1);
 assert(lines.some(line=>line.includes('消失、解消の判断')&&line.includes('/a+$/')));
 assert(!lines.some(line=>line.includes('消失、解消の判断')&&line.includes('/b+$/')));
 assert(lines.some(line=>line.startsWith('ASC review-run: 設計の警告')),'the correction heading is displayed once');
 assert.equal(lines.filter(line=>line.startsWith('ASC review-run: 設計の警告')).length,1);
 for(const sample of [{...scopes,previous:null},{...scopes,previous:{...prior,complete:false}},{...scopes,previous:prior,current:{...scopes.current,complete:false}},{...scopes,previous:prior,correction:{...scopes.correction,complete:false}}]){
  const output=dw.compareDesignWarnings(sample).join('\n');assert.match(output,/比較は未確認/);assert.doesNotMatch(output,/消失、解消の判断/);
 }
 const truncated=dw.designWarningScopes(root,base,priorHead,git,{limits:{bytes:1}});
 assert.equal(truncated.current.complete,false);assert.equal(truncated.correction.complete,false);
 w('src/a.mjs',Array.from({length:dw.WARN_MAX+1},(_,n)=>`export const f${n}=s=>s.replace(/d+$/,'');`).join('\n')+'\n');
 const capped=dw.designWarningScopes(root,base,null,git).current;
 assert.equal(capped.complete,false);assert.equal(capped.items.length,dw.WARN_MAX);assert.match(capped.lines[0],/11件のうち10件/);
 w('src/a.mjs','// '+ 'a'.repeat(2_000_001)+'\n');
 assert.equal(dw.designWarningScopes(root,base,null,git).current.complete,false,'unreadable or over-size changed source is not an empty complete check');
});


test('decoded line breaks remain in warning identity but are escaped in the snapshot display',t=>{
 const {root,g,git,w}=repoOf(t);
 w('src/a.mjs','export const n=1;\n');g('add','.');g('commit','-qm','base');const base=git(root,['rev-parse','HEAD']);
 g('checkout','-qb','feature');
 const source=String.raw`const value = RegExp('(?:x\r\n)+y');`;
 const pattern=scanScript(source,'src/a.mjs').regexes[0].pattern;
 const [problem]=regexProblems(pattern);
 assert(/[\r\n]/.test(problem),'the analytical reason retains its original line breaks');
 w('src/a.mjs',source+'\n');g('add','.');g('commit','-qm','warning');
 const prior=dw.designWarningScopes(root,base,null,git).current;
 assert.equal(prior.complete,true);assert.equal(prior.items.length,1);
 assert.equal(prior.items[0].key,createHash('sha256').update(JSON.stringify(['regex','src/a.mjs',pattern,'',problem])).digest('hex'));
 assert(!/[\r\n]/.test(prior.items[0].line));
 assert(prior.items[0].line.includes('\\r\\n'));
 const shifted='// explanation\n'+source+'\n';
 w('src/a.mjs',shifted);g('add','.');g('commit','-qm','shifted');
 const current=dw.designWarningScopes(root,base,null,git).current;
 assert.equal(current.complete,true);assert.equal(current.items[0].key,prior.items[0].key);
 assert(!dw.compareDesignWarnings({correction:current,current,previous:prior}).some(line=>line.includes('消失、解消の判断')));
});

test('type import rewrites retain the same cycle and warning identity across review scopes',t=>{
 const {root,g,git,w}=repoOf(t);
 const a='export interface A { value: number }\n';
 w('src/a.ts',a);w('src/b.ts','import type {A} from "./a.ts";\nexport interface B { value: A }\n');
 g('add','.');g('commit','-qm','base');const base=git(root,['rev-parse','HEAD']);g('checkout','-qb','feature');
 const ordinary='import type {B} from "./b.ts";\nexport type X = B;\n';
 w('src/a.ts',ordinary+a);g('add','.');g('commit','-qm','ordinary import');
 let previousHead=git(root,['rev-parse','HEAD']);
 let previous=dw.designWarningScopes(root,base,null,git).current;
 assert.equal(previous.complete,true);assert.equal(previous.items.length,1);
 for(const rewritten of ['export type X = import("./b.ts").B;\n','// Type query\nexport type X = typeof import("./b.ts");\n']){
  w('src/a.ts',rewritten+a);g('add','.');g('commit','-qm','type import');
  const scopes=dw.designWarningScopes(root,base,previousHead,git);
  for(const scope of [scopes.current,scopes.correction]){
   assert.equal(scope.complete,true);assert.equal(scope.items.length,1);assert.equal(scope.items[0].key,previous.items[0].key);
   assert(scope.items[0].line.includes('この変更で足したimportが載る'));
  }
  assert(!dw.compareDesignWarnings({...scopes,previous}).some(line=>line.includes('消失、解消の判断')));
  previousHead=git(root,['rev-parse','HEAD']);previous=scopes.current;
 }
 w('src/a.ts','export type X = number;\n'+a);g('add','.');g('commit','-qm','remove import');
 const removed=dw.designWarningScopes(root,base,previousHead,git);
 assert.equal(removed.current.complete,true);assert.equal(removed.current.items.length,0);
 assert(dw.compareDesignWarnings({...removed,previous}).some(line=>line.includes('消失、解消の判断')));
});

test('#2348 warning comparison preserves multiplicity of identical warning keys across movement and partial disappearance',t=>{
 const {root,g,git,w}=repoOf(t);
 w('src/a.mjs','export const n=1;\n');g('add','.');g('commit','-qm','base');const base=git(root,['rev-parse','HEAD']);
 g('checkout','-qb','feature');
 const source=(first,second,comment='')=>`export const n=1;\n${comment}export const a=s=>s.replace(/${first}/,'');\nexport const b=s=>s.replace(/${second}/,'');\n`;
 w('src/a.mjs',source('a+$','a+$'));g('add','.');g('commit','-qm','prior');
 const priorHead=git(root,['rev-parse','HEAD']),previous=dw.designWarningScopes(root,base,null,git).current;
 assert.equal(previous.complete,true);assert.equal(previous.items.length,2);assert.equal(previous.items[0].key,previous.items[1].key);
 const compare=(first,second)=>{
  w('src/a.mjs',source(first,second,'// shifted locations\n'));
  const scopes=dw.designWarningScopes(root,base,priorHead,git);
  assert.equal(scopes.current.complete,true);assert.equal(scopes.correction.complete,true);
  return {...scopes,previous};
 };
 const moved=compare('a+$','a+$');assert.equal(moved.current.items.length,2);
 assert.notEqual(moved.current.items[0].line,previous.items[0].line);
 assert.doesNotMatch(dw.compareDesignWarnings(moved).join('\n'),/消失、解消の判断/,'two remaining occurrences, even on new lines');
 const one=compare('^a+$','a+$');assert.equal(one.current.items.length,1);
 const partial=dw.compareDesignWarnings(one).filter(line=>line.includes('消失、解消の判断'));
 assert.equal(partial.length,1);assert.match(partial[0],/消失1件.*前回2件→今回1件/);assert.match(partial[0],/位置の対応は未確定/);
 const zero=compare('^a+$','^a+$');assert.equal(zero.current.items.length,0);
 const entirely=dw.compareDesignWarnings(zero).filter(line=>line.includes('消失、解消の判断'));
 assert.equal(entirely.length,2);for(const item of previous.items)assert(entirely.some(line=>line.endsWith(item.line.slice(2))));
 for(const sample of [{...one,previous:null},{...one,previous:{...previous,complete:false}},{...one,current:{...one.current,complete:false}},{...one,correction:{...one.correction,complete:false}}]){
  const output=dw.compareDesignWarnings(sample).join('\n');assert.match(output,/比較は未確認/);assert.doesNotMatch(output,/消失、解消の判断/);
 }
});


test('#2348 warning comparison: a script whose Git diff has no line scope stays incomplete',t=>{
 const {root,g,git,w}=repoOf(t);
 w('src/a.mjs','export const n=1;\n');w('src/b.mjs','export const n=2;\n');g('add','.');g('commit','-qm','base');
 const base=git(root,['rev-parse','HEAD']);g('checkout','-qb','feature');
 w('src/a.mjs',"export const n=1;\nexport const trim=s=>s.replace(/a+$/,'');\n");g('add','.');g('commit','-qm','first review');
 const priorHead=git(root,['rev-parse','HEAD']),previous=dw.designWarningScopes(root,base,null,git).current;
 assert.equal(previous.complete,true);assert.equal(previous.items.length,1);
 w('.gitattributes','src/a.mjs -diff\n');g('add','.');g('commit','-qm','binary display attribute');
 const hidden=dw.designWarningScopes(root,base,priorHead,git);
 assert.equal(hidden.current.complete,false,'a binary display is not an empty complete observation');
 assert.equal(hidden.correction.complete,true);assert.equal(hidden.current.items.length,0);
 const output=dw.compareDesignWarnings({...hidden,previous}).join('\n');assert.match(output,/比較は未確認/);assert.doesNotMatch(output,/消失、解消の判断/);
 w('src/b.mjs',"export const n=2;\nexport const trim=s=>s.replace(/b+$/,'');\n");
 const mixed=dw.designWarningScopes(root,base,priorHead,git);
 assert.equal(mixed.current.complete,false);assert(mixed.current.items.some(item=>item.line.includes('src/b.mjs:2')),'visible textual warnings remain');
 assert.doesNotMatch(dw.compareDesignWarnings({...mixed,previous}).join('\n'),/消失、解消の判断/);
 w('.gitattributes','src/a.mjs diff\n');w('src/a.mjs',"export const n=1;\nexport const trim=s=>s.replace(/^a+$/,'');\n");
 const visible=dw.designWarningScopes(root,base,priorHead,git);
 assert.equal(visible.current.complete,true);assert.equal(visible.correction.complete,true);
 assert.match(dw.compareDesignWarnings({...visible,previous}).join('\n'),/消失、解消の判断.*\/a\+\$\//);
 const unreadable=dw.designWarningScopes(root,base,null,(cwd,args)=>args.includes('--name-status')?null:git(cwd,args));
 assert.equal(unreadable.current.complete,false,'an unreadable changed-file list is not a successful check');
});

test('#2348 warning comparison: a changed rename with no textual hunks is incomplete',t=>{
 const {root,g,git,w}=repoOf(t);
 const source=Array.from({length:40},(_,n)=>`export const value${n}=${n};`).join('\n')+'\n';
 w('src/old.mjs',source);g('add','.');g('commit','-qm','base');const base=git(root,['rev-parse','HEAD']);
 g('checkout','-qb','feature');g('mv','src/old.mjs','src/new name.mjs');
 w('src/new name.mjs',source.replace('value0=0','value0=1'));w('.gitattributes','*.mjs -diff\n');g('add','.');
 const status=git(root,['diff','--find-renames','--diff-filter=AMR','--name-status','-z',base,'--']);
 const rename=/R(\d{1,3})\0src\/old\.mjs\0src\/new name\.mjs\0/.exec(status);
 assert(rename&&Number(rename[1])<100,'a content-changing rename has a lower similarity score');
 const result=dw.designWarningScopes(root,base,null,git).current;
 assert.equal(result.complete,false);assert.match(result.lines.join('\n'),/行範囲を読めない/);
});
