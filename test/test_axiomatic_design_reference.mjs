import {test} from 'node:test';import assert from 'node:assert/strict';
import fs from 'node:fs';import {fileURLToPath} from 'node:url';
// #1871: the distributed reference is a compressed copy of the #1869 contract, whose source is not distributed.
// Keep its label vocabulary equal to the contract's and keep the entry in review-and-remediation conditional.
const read=relative=>fs.readFileSync(fileURLToPath(new URL(`../${relative}`,import.meta.url)),'utf8');
const reference=read('skills/review-and-remediation/references/axiomatic-design.md');
const legend=JSON.parse(read('docs/evidence/1869-ad-contract/cases.json')).legend;

test('axiomatic-design reference uses exactly the #1869 structure and design labels',()=>{
 // Backticked lowercase words are labels, except names of distributed Skills that the reference delegates to.
 const skills=new Set(fs.readdirSync(fileURLToPath(new URL('../skills',import.meta.url))));
 const labels=new Set([...reference.matchAll(/`([a-z]+(?:-[a-z]+)*)`/g)].map(match=>match[1]).filter(word=>!skills.has(word)));
 const expected=new Set([...legend.structure,...Object.keys(legend.design)]);
 assert.deepEqual([...labels].sort(),[...expected].sort());
 for(const cell of Object.keys(legend.cells))assert(reference.includes(`| ${cell} |`),cell);
});

test('review-and-remediation reads the axiomatic-design reference only on a narrow trigger',()=>{
 const skill=read('skills/review-and-remediation/SKILL.md');
 const lines=skill.split('\n').filter(line=>line.includes('references/axiomatic-design.md'));
 assert.equal(lines.length,1);
 assert.match(lines[0],/明示的に依頼された場合と、機能間の変更影響の調査を依頼された場合だけ/);
 assert.match(lines[0],/それ以外のレビュー・是正では読まない/);
});
