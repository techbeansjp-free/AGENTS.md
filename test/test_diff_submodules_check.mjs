// #2864: every git diff argument list in src/ passes DIFF_SUBMODULES, or is on ALLOWED with a reason
// (scripts/check-diff-submodules.mjs). The first test runs the check on this repository; the others hold what it finds.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {tempDir} from './helpers/temp-dir.mjs';
import {checkDiffSubmodules,findMissing,ALLOWED} from '../scripts/check-diff-submodules.mjs';

const repository=fileURLToPath(new URL('../',import.meta.url));

test('#2864 every git diff in src/ passes DIFF_SUBMODULES or is allowed with a reason',()=>{
 const result=checkDiffSubmodules(repository);
 assert.deepEqual(result.errors,[]);assert.equal(result.valid,true);
 // A renamed or removed file would leave its entries unjudged: each entry names a file of this repository, with a reason.
 for(const entry of ALLOWED){assert.ok(fs.existsSync(path.join(repository,entry.file)),entry.file);assert.ok(entry.reason.length>10,entry.file);}
});

test('#2864 the check finds a list without the flag, and the one of two on a line that lacks it',()=>{
 assert.deepEqual(findMissing("git(['diff','--name-only',a,b]);").map(s=>s.line),[1]);
 assert.deepEqual(findMissing("git(['diff',DIFF_SUBMODULES,'--name-only',a,b]);"),[]);
 assert.deepEqual(findMissing("this.git('diff',DIFF_SUBMODULES,'--name-only',a,b);"),[],'a variadic call counts too');
 assert.deepEqual(findMissing("this.git('diff','--name-only',a,b);").length,1);
 const two=findMissing("const r=x?git(['diff',DIFF_SUBMODULES,'HEAD']):git(['diff-tree','-r',a]);");
 assert.deepEqual(two.map(s=>s.text),["'diff-tree','-r',a]"]);
 assert.deepEqual(findMissing("git(['diff',`:(literal)${f}`,'--',DIFF_SUBMODULES]);"),[],'a template literal does not end the list');
 assert.equal(findMissing("git(['diff','--name-only',[DIFF_SUBMODULES].join(),a]);").length,1,'the flag nested in another list does not count');
});

test('#2864 a spread passes only when every definition of the spread array carries the flag',()=>{
 assert.deepEqual(findMissing("const options=['--no-color',DIFF_SUBMODULES];run(['diff',...options,a]);"),[]);
 assert.equal(findMissing("const options=['--no-color'];run(['diff',...options,a]);").length,1);
 assert.equal(findMissing("run(['diff',...unknown,a]);").length,1,'a spread with no definition in the file fails');
 assert.equal(findMissing("let options=['--no-color',DIFF_SUBMODULES];options=['--no-color'];run(['diff',...options,a]);").length,1,'one definition without it fails');
 assert.deepEqual(findMissing("const BASE=[DIFF_SUBMODULES];const O=[...BASE,'-z'];run(['diff',...O,a]);"),[],'one level of spread inside the array');
});

test('#2864 a non-git literal fails until allowed; an allowed entry that matches nothing in an existing file is stale',t=>{
 const root=tempDir('asc-diff-submodules-check-');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 fs.mkdirSync(path.join(root,'src'));
 fs.writeFileSync(path.join(root,'src/a.mjs'),"const READERS=new Set(['cat','diff','grep']);\ngit(['diff','--no-index',x,y]);\n");
 const none=checkDiffSubmodules(root,[]);
 assert.equal(none.valid,false);assert.equal(none.errors.length,2);assert.match(none.errors[0],/^src\/a\.mjs:1: /);assert.match(none.errors[1],/^src\/a\.mjs:2: /);
 const allowed=[{file:'src/a.mjs',snippet:"'diff','grep']",reason:'not a git argument'},{file:'src/a.mjs',snippet:"'diff','--no-index'",reason:'--no-index'}];
 assert.deepEqual(checkDiffSubmodules(root,allowed),{valid:true,errors:[]});
 const stale=checkDiffSubmodules(root,[...allowed,{file:'src/a.mjs',snippet:"'diff','--raw'",reason:'fixed since'}]);
 assert.deepEqual(stale.errors,["src/a.mjs: ALLOWED の項目に当たる差分が無い（直したか消したなら項目も消す）: 'diff','--raw'"]);
 assert.deepEqual(checkDiffSubmodules(root,[...allowed,{file:'src/gone.mjs',snippet:'x',reason:'file elsewhere'}]).valid,true,'an entry of a file this root does not have is not judged');
 // #2864 review 003 L1: an entry allows the number of sites it was written for, so a later git diff with the same text is found.
 fs.appendFileSync(path.join(root,'src/a.mjs'),"git(['diff','--no-index',p,q]);\n");
 assert.deepEqual(checkDiffSubmodules(root,allowed).errors,["src/a.mjs: ALLOWED の項目が 1 件の差分のためのものなのに 2 件に当たる（新しい差分に DIFF_SUBMODULES を付けるか、その差分の項目を足す）: 'diff','--no-index'"]);
 assert.deepEqual(checkDiffSubmodules(root,[allowed[0],{...allowed[1],count:2}]),{valid:true,errors:[]});
 assert.equal(checkDiffSubmodules(root,[allowed[0],{...allowed[1],count:3}]).valid,false,'fewer sites than count fails too');
});
