/**
 * #2348: the light static checks review-run --pre-commit gives as warnings (src/design-warnings.mjs): regular
 * expressions whose time can grow with the square of the input or faster, and cycles of relative imports.
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {scanScript,regexProblems,relativeImports,importCycle,designWarnings} from '../src/design-warnings.mjs';
import {tempDir} from './helpers/temp-dir.mjs';

const kinds=(pattern,flags)=>regexProblems(pattern,flags).map(p=>p.startsWith('入れ子')?'nested':'leading');

test('regular expressions: the leading quantifier an unanchored search reads again, and nested quantifiers without a separator',()=>{
 for(const [pattern,flags,want] of [
  // The kind of #2342: a run of non-space characters read again from every start position.
  ['[\\w.-]+\\/[\\w.-]+','g',['leading']],['\\s+$','',['leading']],['(?:[a-z]+|x)@','',['leading']],['([A-Z]+)([A-Z][a-z])','',['leading']],
  ['(\\w+\\s?)*$','',['nested','leading']],['^(a+)+$','',['nested']],['(?:.*,)+x','',['nested','leading']],
  // Anchored, sticky, behind a lookbehind, nothing after the run, or a separator in every repeat: no warning.
  ['^\\s+$','',[]],['\\s+$','y',[]],['(?<![\\w.-])[\\w.-]+\\/','',[]],['\\d+','g',[]],['\\d+x?','g',[]],
  ['^(?:\\/[^/]+)*$','',[]],['^(?:[^,]*,)+$','',[]],['^(?:(?:then|else)\\s+)*x','',[]],['^(?:[^()]|\\([^()]*\\))*$','',[]],['a{2,3}b','',[]],['[+*]+?','',[]],
 ])assert.deepEqual(kinds(pattern,flags),want,`/${pattern}/${flags}`);
 // The place is named: the quantified part, verbatim.
 assert.match(regexProblems('[\\w.-]+\\/x','g')[0],/^先頭の`\[\\w\.-\]\+`を開始位置ごとに読み直し、入力長の二乗の時間になり得る/);
 assert.match(regexProblems('^(\\w+\\s?)*$')[0],/^入れ子の量指定子`\(\\w\+\\s\?\)\*`/);
 // Unbalanced or odd patterns do not throw.
 for(const p of ['(','[','\\','a{','(?<n>a','x)*'])assert.doesNotThrow(()=>regexProblems(p),p);
});

test('scanScript: regex literals and RegExp strings with their lines; not division, strings or comments',()=>{
 const src=["const a = x / 2 / y;","// const b = /\\s+$/;","const c = '/\\s+$/';","const d = s.replace(/\\s+$/g, '');",
  "/* /(a+)+/ */ if (ok) return /[/]+x/.test(s);","const e = new RegExp('\\\\s+$');","const t = `a/${b}/c`;"].join('\n');
 const {regexes,code}=scanScript(src);
 assert.deepEqual(regexes.map(r=>[r.line,r.pattern,r.flags]),[[4,'\\s+$','g'],[5,'[/]+x',''],[6,'\\s+$','']]);
 assert(!code.includes('(a+)+')&&code.split('\n').length===7,'comments blanked, lines kept');
});

test('relative imports and the shortest cycle through a file, with the import lines',t=>{
 assert.deepEqual(relativeImports("import a from './a.mjs';\nexport {b} from \"../b.js\";\nimport './c.mjs';\nconst d = await import('./d.mjs');\nimport fs from 'node:fs';").map(x=>[x.spec,x.line]),
  [['./a.mjs',1],['../b.js',2],['./c.mjs',3],['./d.mjs',4]]);
 const root=tempDir('asc-design-');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const w=(f,s)=>{fs.mkdirSync(path.dirname(path.join(root,f)),{recursive:true});fs.writeFileSync(path.join(root,f),s);};
 w('src/a.mjs',"import {b} from './b.mjs';\n");w('src/b.mjs',"\n// import {a} from './a.mjs';\nimport {c} from './c';\n");w('src/c.mjs',"import {a} from './a.mjs';\n");w('src/d.mjs',"import {a} from './a.mjs';\n");
 const rel=c=>c&&c.map(x=>`${path.relative(root,x.file)}:${x.line}`);
 assert.deepEqual(rel(importCycle(root,path.join(root,'src/a.mjs'))),['src/a.mjs:1','src/b.mjs:3','src/c.mjs:1']);
 assert.equal(importCycle(root,path.join(root,'src/d.mjs')),null,'it reaches a cycle but is not on it');
 w('src/b.mjs',"export const b=1;\n");
 assert.equal(importCycle(root,path.join(root,'src/a.mjs')),null);
});

test('designWarnings: only added lines of changed code that is not a test; the question line with any changed code',t=>{
 const root=tempDir('asc-design-git-');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const g=(...a)=>spawnSync('git',['-C',root,...a],{encoding:'utf8'});
 const git=(cwd,args)=>{const r=spawnSync('git',['-C',cwd,...args],{encoding:'utf8'});return r.status===0?r.stdout.trim():null;};
 g('init','-q','-b','main');g('config','user.email','t@example.com');g('config','user.name','t');g('config','commit.gpgsign','false');
 fs.mkdirSync(path.join(root,'src'));fs.mkdirSync(path.join(root,'test'));
 fs.writeFileSync(path.join(root,'src/old.mjs'),"export const t=s=>s.replace(/\\s+$/,'');\n");g('add','.');g('commit','-qm','base');
 assert.deepEqual(designWarnings(root,'main',git),[],'no change');
 fs.writeFileSync(path.join(root,'src/old.mjs'),"export const t=s=>s.replace(/\\s+$/,'');\nexport const u=s=>/^(\\w+\\s?)*$/.test(s);\n");
 fs.writeFileSync(path.join(root,'test/a.test.mjs'),"const x=/\\s+$/;\n");
 const lines=designWarnings(root,'main',git);
 assert.equal(lines.length,3,lines.join('\n'));
 assert.match(lines[1],/^- src\/old\.mjs:2 正規表現 \/\^\(\\w\+\\s\?\)\*\$\/：入れ子の量指定子/,'the added line only; the old line 1 and the test are not named');
 assert.match(lines[2],/設計の確認/);
 fs.writeFileSync(path.join(root,'src/old.mjs'),"export const t=s=>s.replace(/\\s+$/,'');\nexport const u=1;\n");
 assert.deepEqual(designWarnings(root,'main',git).length,1,'changed code without a warning: the question only');
 // A failing git gives nothing rather than throwing.
 assert.deepEqual(designWarnings(root,'main',()=>{throw Error('x');}),[]);
});
