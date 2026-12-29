// #2778: the risk tiers of risk-check (docs, small, table, normal) and the literal-table reading behind `table`.
import {test} from 'node:test';import assert from 'node:assert/strict';
import {riskGate,smallTier,smallConfig,SMALL_DEFAULTS} from '../src/risk-check.mjs';
import {tableAdditionOnly} from '../src/literal-table.mjs';

const file=(p,o={})=>{const f={path:p,status:'modified',additions:2,deletions:1,binary:false,submodule:false,addedLines:[],removedLines:[],...o};return {oldText:f.oldText??'',newText:f.newText??f.addedLines.join('\n'),...f};};
const GUARD="import x from './y.mjs';\nconst WRAPPERS=new Set(['sudo','nice', // zsh\n 'timeout']);\nconst ALLOW=['ls'];\nexport function f(w){return WRAPPERS.has(w)&&!ALLOW.includes(w)&&1/2;}\n";
const TABLES={small:{tables:[{path:'src/delete-guard.mjs',name:'WRAPPERS',effect:'narrow'}]}};

test('a docs-only light change is tier docs; small code and tests are tier small, with no config at all (the distributed default)',()=>{
 assert.equal(riskGate([file('docs/a.md')],null).tier,'docs');
 const code=riskGate([file('src/util.mjs'),file('test/test_util.mjs',{additions:300})],null);
 assert.equal(code.path,'normal');assert.equal(code.tier,'small',code.tierReasons.join(';'));
 // A test may change or be added: the first review reads it.
 assert.equal(riskGate([file('src/util.mjs'),file('test/test_new.mjs',{status:'added',additions:40})],null).tier,'small');
});

test('the small tier keeps the limits and the stops of the light path that the review does not replace',()=>{
 const normal=(files,cfg,re)=>{const r=riskGate(files,cfg);assert.equal(r.tier,'normal');assert(r.tierReasons.some(x=>re.test(x)),r.tierReasons.join(';'));};
 normal(['a','b','c','d','e','f'].map(n=>file(`src/${n}.mjs`)),null,/6 non-test files changed \(small: max 5\)/);
 normal([file('src/a.mjs',{additions:100})],null,/101 non-test lines changed \(small: max 100\)/);
 normal([file('src/a.mjs',{additions:11})],{small:{maxLines:10}},/12 non-test lines/);
 for(const status of ['removed','renamed'])normal([file('src/a.mjs',{status})],null,/status/);
 normal([file('src/a.bin',{binary:true})],null,/binary/);
 normal([file('src/a.mjs',{modeChange:true})],null,/mode/);
 normal([file('test/a.test.mjs',{addedLines:["it.skip('a',()=>{})"]})],null,/skip/);
 normal([file('test/a.test.mjs',{removedLines:["test('a',()=>{})"],addedLines:[]})],null,/removes a test declaration/);
 for(const p of ['.github/workflows/ci.yml','package.json','src/auth/login.mjs','.claude/settings.json','.agent-skill-chain/light-path.json','src/merge-step.mjs','src/hooks/pre.mjs','src/delete-guard.mjs','src/permission.mjs'])normal([file(p)],null,/protected path/);
 normal([file('src/util.mjs')],{protectedPaths:['^src/util']},/protected path \(config\.protectedPaths\)/);
 // Review H1: a protected path is normal whatever its kind: a test-named workflow or hook, an agent instruction file,
 // a document under protectedPaths.
 for(const p of ['.github/workflows/ci_test.yml','.claude/hooks/test_x.sh','AGENTS.md','CLAUDE.md','skills/asc/SKILL.md'])normal([file(p)],null,/protected path/);
 normal([file('v05/USAGE.md')],{protectedPaths:['^v05/']},/protected path \(config\.protectedPaths\)/);
 assert.equal(riskGate([file('docs/notes.md'),file('src/util.mjs')],null).tier,'small');
 normal([file('src/util.mjs',{addedLines:["if(user.role==='admin')allow();"]})],null,/naming authorization/);
 // The switches of the light path turn the tier off too; reviewRequired keeps every change normal.
 normal([file('src/a.mjs')],{enabled:false},/disabled/);
 normal([file('src/a.mjs')],{small:false},/small:false/);
 normal([file('src/a.mjs')],{reviewRequired:true},/reviewRequired/);
 normal([file('src/a.mjs')],{invalid:true},/invalid/);
 for(const small of [[],'x',null,{tables:{}},{tables:[{path:'a',name:'B'}]},{tables:[{path:'a',name:'B',effect:'widen'}]}])normal([file('src/a.mjs')],{small},/invalid light-path\.json \(small/);
 // A deploy on merge does not make it normal: the change is still reviewed and tested.
 assert.equal(riskGate([file('src/a.mjs')],{deployOnMerge:true}).tier,'small');
 assert.deepEqual(smallConfig(null),{...SMALL_DEFAULTS,tables:[]});
});

test('a protected file that only gains literal entries in a declared narrowing table is tier table; anything else stays normal',()=>{
 const change=(newText,cfg=TABLES)=>smallTier([file('src/delete-guard.mjs',{oldText:GUARD,newText})],cfg);
 assert.deepEqual(change(GUARD.replace("'timeout'","'timeout','busybox','toybox'")),{tier:'table',reasons:[]});
 // Not declared (a table that widens what is allowed is never declared), or declared as another table.
 assert.equal(change(GUARD.replace("['ls']","['ls','rm']")).tier,'normal');
 assert.match(change(GUARD.replace("['ls']","['ls','rm']")).reasons[0],/changes outside its declared tables/);
 assert.equal(change(GUARD.replace("'timeout'","'timeout','busybox'"),null).tier,'normal');
 for(const newText of [GUARD.replace(" 'timeout'",''),GUARD.replace("'nice'","'renice'"),GUARD.replace("'timeout'","'timeout',x"),GUARD.replace('1/2','1/3'),GUARD.replace("'timeout'","'timeout',`${x}`")]){
  const r=change(newText);assert.equal(r.tier,'normal',newText);assert.match(r.reasons[0],/not only literal entries added to its declared tables/);
 }
 // A new file at a protected path is never a table change.
 assert.equal(smallTier([file('src/delete-guard.mjs',{status:'added',newText:GUARD})],TABLES).tier,'normal');
});

test('tableAdditionOnly reads strings, regular expressions, comments and nested literal arrays, and refuses what it cannot read',()=>{
 const base="export const T=[ 'a', /x[/]y/i, // c ]\n \"b\", ['p','q'], -1 ];\nconst U=Object.freeze(['u']);\n";
 assert.deepEqual(tableAdditionOnly(base,base.replace('-1 ]','-1, /z/g, [\'r\',\'s\'], `t` ]'),['T']),{ok:true,added:3});
 assert.deepEqual(tableAdditionOnly(base,base.replace("['u']","['u','v']"),['T','U']),{ok:true,added:1});
 assert.equal(tableAdditionOnly(base,base.replace("['u']","['u','v']"),['T']).ok,false);
 assert.equal(tableAdditionOnly(base,base.replace('-1 ]','-1, f() ]'),['T']).ok,false);
 assert.equal(tableAdditionOnly(base,base.replace('-1 ]','-1, {a:1} ]'),['T']).ok,false);
 assert.equal(tableAdditionOnly(base+'const T=[];\n',base+'const T=[];\n',['T']).ok,false);
 assert.equal(tableAdditionOnly(base,base,['Missing']).ok,false);
 assert.equal(tableAdditionOnly(base,base,[]).ok,false);
 assert.equal(tableAdditionOnly("const T=['a",'const T=[\'a\'];',['T']).ok,false);
 // Only comments and spacing changed inside: no entry added, still the same table.
 assert.deepEqual(tableAdditionOnly(base,base.replace('// c ]','// d'),['T']),{ok:true,added:0});
});
