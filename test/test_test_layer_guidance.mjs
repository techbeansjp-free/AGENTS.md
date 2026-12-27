/**
 * #2600: the guidance on overlapping tests. A test is cut only when it finds the same failures as one that stays; a test
 * that differs in caller, boundary, observed result or failure condition (a seam test) is not a duplicate, and the five
 * kinds of error that unit tests can all pass over are named where a test is added. project-foundation only refers.
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {guidanceOf,SECTIONS,GUIDANCE_MAX_BYTES} from '../src/guidance-section.mjs';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const read=file=>fs.readFileSync(path.join(root,file),'utf8');
const KINDS='つなぎ忘れ・権限の付け忘れ・順番や同時の操作・形の食い違い・設定の漏れ';

test('implementation.md「テストを足すとき」 judges overlap by the failure found and names the five kinds, still within its bound',()=>{
 const g=guidanceOf(SECTIONS.find(s=>s.id==='test'));
 assert(g,'the block is delivered (missing or over the bound gives null)');
 assert(Buffer.byteLength(g.text)<=GUIDANCE_MAX_BYTES);
 for(const words of ['同じ失敗を見つける既存のテスト','失敗の条件が違うテストは重複ではない',KINDS])assert(g.text.includes(words),words);
});

test('equivalence-and-reuse.md cuts only tests that find the same failure and keeps seam tests',()=>{
 const text=read('skills/verification-optimization/references/equivalence-and-reuse.md');
 for(const words of ['同じ失敗しか検出しないテスト）だけ','失敗の条件のどれかが違うテスト（つなぎ目を確かめるテスト等）は重複ではない',KINDS])assert(text.includes(words),words);
});

test('project-foundation refers to the criterion without restating it; docs/development.md holds it for ASC itself',()=>{
 const foundation=read('skills/project-foundation/references/verification-and-security.md');
 assert(foundation.includes('重なって見えるテストを減らすか残すかの基準は[同等性・並列化・結果再利用](../../verification-optimization/references/equivalence-and-reuse.md)'));
 assert(!foundation.includes(KINDS),'a reference only');
 const dev=read('docs/development.md');
 for(const words of ['同じ失敗を見つけるかで判断します',KINDS])assert(dev.includes(words),words);
});
