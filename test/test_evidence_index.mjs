import {test} from 'node:test';import assert from 'node:assert/strict';
import fs from 'node:fs';import path from 'node:path';import {spawnSync} from 'node:child_process';import {fileURLToPath} from 'node:url';
import {tempDir} from './helpers/temp-dir.mjs';
import {collect,problems,render} from '../scripts/evidence-index.mjs';
const script=fileURLToPath(new URL('../scripts/evidence-index.mjs',import.meta.url));
// #2003 E (replaces the #1940 row check): every record under docs/evidence/ and v05/evaluation/ carries its own one-line
// conclusion on the first line of its index file, so a new record changes no shared file. Entries that are not
// evaluation records (shared-harness) are not excluded: their line says so. Whether a conclusion is current is not
// checked here (#1925 G2).
test('every record under docs/evidence/ and v05/evaluation/ has a well-formed one-line conclusion',()=>{
 const sources=collect();const errors=problems(sources);
 assert.deepEqual(errors,[],`結論の1行が無い・書式違反の記録：\n${errors.join('\n')}`);
 // problems() fails an empty source (tested below); shared-harness must not be skipped.
 assert.ok(sources[0].records.some(r=>r.name==='shared-harness'&&r.summary),'shared-harness');
});
test('a missing, misplaced, empty or malformed conclusion is reported by name, and the index lists only valid ones',t=>{
 const root=tempDir('asc-evidence-index-');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const write=(rel,text)=>{fs.mkdirSync(path.dirname(path.join(root,rel)),{recursive:true});fs.writeFileSync(path.join(root,rel),text);};
 const ev='docs/evidence/';const marker=text=>`<!-- evidence-summary: ${text} -->\n`;
 write(ev+'README.md','# 一覧\n');write(ev+'.hidden','x');
 write(ev+'1-ok/README.md',marker('採用した（[2-ok-file.md](2-ok-file.md)、[外](https://example.com/a)、[節](#x)、`a\\|b`）')+'# 1\n');
 write(ev+'2-ok-file.md',marker('fileの記録')+'# 2\n');
 fs.mkdirSync(path.join(root,ev+'3-no-readme'));
 write(ev+'4-second-line/README.md','# 4\n'+marker('2行目'));
 write(ev+'5-empty/README.md',marker(' ').replace('  ',' '));
 write(ev+'6-pipe/README.md',marker('a | b'));
 write(ev+'7-link/README.md',marker('[無い](nowhere/)'));
 write(ev+'8-spaces/README.md','<!-- evidence-summary:  前に空白 -->\n');
 write(ev+'9-nested/README.md',marker('a --> b'));
 write(ev+'10-not-md.txt','x');
 write(ev+'11-titled-link/README.md',marker('[題](2-ok-file.md "t")'));
 write(ev+'12-angle-link/README.md',marker('[角](<2-ok-file.md>)'));
 write(ev+'13-reference-link/README.md',marker('[参][r]'));
 write(ev+'14-escaped-backslash/README.md',marker('a \\\\| b'));
 write(ev+'15-bad-escape/README.md',marker('[壊](%E3%)'));
 fs.mkdirSync(path.join(root,ev+'16-readme-dir/README.md'),{recursive:true});
 write(ev+'shared-harness/README.md','# 測定の仕組み\n');
 write('v05/evaluation/graph/README.md',marker('保留（[ADR](../../v05/ADR.md)）'));write('v05/ADR.md','x');
 write('v05/evaluation/A.md',marker('不要'));write('v05/evaluation/corpus.mjs','x');write('v05/evaluation/data.json','x');write('v05/evaluation/notes.txt','x');
 const sources=collect(root);
 const errors=Object.fromEntries(sources.flatMap(s=>s.records).filter(r=>r.error).map(r=>[r.path,r.error]));
 assert.equal(problems(sources).length,Object.keys(errors).length);
 assert.deepEqual(Object.keys(errors).sort(),[
  'docs/evidence/10-not-md.txt','docs/evidence/11-titled-link','docs/evidence/12-angle-link','docs/evidence/13-reference-link',
  'docs/evidence/14-escaped-backslash','docs/evidence/15-bad-escape','docs/evidence/16-readme-dir','docs/evidence/3-no-readme','docs/evidence/4-second-line','docs/evidence/5-empty','docs/evidence/6-pipe',
  'docs/evidence/7-link','docs/evidence/8-spaces','docs/evidence/9-nested','docs/evidence/shared-harness','v05/evaluation/notes.txt',
 ],JSON.stringify(errors,null,1));
 assert.match(errors['docs/evidence/7-link'],/nowhere\//);
 for(const name of ['11-titled-link','12-angle-link','13-reference-link'])assert.match(errors[`docs/evidence/${name}`],/形でないリンク/,name);
 assert.match(errors['docs/evidence/14-escaped-backslash'],/\|がある/);assert.match(errors['docs/evidence/15-bad-escape'],/辿れないリンク/);
 assert.match(errors['docs/evidence/16-readme-dir'],/fileでない/);assert.match(errors['v05/evaluation/notes.txt'],/\.mdでない/);
 assert.equal(render(sources),[
  '`docs/evidence/`の評価記録：','','| 記録 | 結論 |','| --- | --- |',
  '| [1-ok](1-ok/) | 採用した（[2-ok-file.md](2-ok-file.md)、[外](https://example.com/a)、[節](#x)、`a\\|b`） |',
  '| [2-ok-file.md](2-ok-file.md) | fileの記録 |','',
  '`v05/evaluation/`の評価記録：','','| 記録 | 結論 |','| --- | --- |',
  '| [A.md](../../v05/evaluation/A.md) | 不要 |','| [graph](../../v05/evaluation/graph/) | 保留（[ADR](../../v05/ADR.md)） |','',
 ].join('\n'));
});
test('an empty or missing source is a problem, not a pass',t=>{
 const root=tempDir('asc-evidence-empty-');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 fs.mkdirSync(path.join(root,'docs/evidence/1-ok'),{recursive:true});
 fs.writeFileSync(path.join(root,'docs/evidence/1-ok/README.md'),'<!-- evidence-summary: x -->\n');
 assert.deepEqual(problems(collect(root)),['v05/evaluation: directoryが無い']);
 fs.mkdirSync(path.join(root,'v05/evaluation'),{recursive:true});fs.writeFileSync(path.join(root,'v05/evaluation/corpus.mjs'),'x');
 assert.deepEqual(problems(collect(root)),['v05/evaluation: 記録が0件']);
 const cli=spawnSync(process.execPath,[script,root],{encoding:'utf8'});
 assert.equal(cli.status,1,cli.stderr);assert.match(cli.stderr,/v05\/evaluation: 記録が0件/);assert.match(cli.stdout,/\| \[1-ok\]\(1-ok\/\) \| x \|/);
 const ok=spawnSync(process.execPath,[script],{encoding:'utf8'});
 assert.equal(ok.status,0,ok.stderr);assert.match(ok.stdout,/^\| \[shared-harness\]\(shared-harness\/\) \| /m);
});
