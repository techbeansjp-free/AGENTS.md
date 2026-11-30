import {test} from 'node:test';import assert from 'node:assert/strict';
import fs from 'node:fs';import path from 'node:path';import {fileURLToPath} from 'node:url';
import {tempDir} from './helpers/temp-dir.mjs';
// #1940: every entry directly under docs/evidence/ (directory or file, except the index itself and dotfiles) must be
// the first-column link of a row in docs/evidence/README.md. Entries that are not evaluation records (shared-harness)
// get a row that says so, as the index already does; there is no exclusion list. Whether a row's conclusion is current
// is not checked here (#1925 G2).
const evidence=fileURLToPath(new URL('../docs/evidence/',import.meta.url));
function unlisted(dir){
 // Table rows only: lines inside fenced code blocks are not rows. `./name/` and `name/` name the same entry.
 let fenced=false;const rows=[];
 for(const line of fs.readFileSync(path.join(dir,'README.md'),'utf8').split('\n')){
  if(/^\s*(```|~~~)/.test(line)){fenced=!fenced;continue;}
  const target=fenced?undefined:/^\| \[[^\]]+\]\(([^)]+)\) \|/.exec(line)?.[1];if(target)rows.push(target);
 }
 const listed=new Set(rows.map(target=>target.replace(/^\.\//,'').replace(/\/$/,'')));
 return fs.readdirSync(dir).filter(name=>name!=='README.md'&&!name.startsWith('.')&&!listed.has(name)).sort();
}
test('every entry under docs/evidence/ has a row in the evaluation index',()=>{
 const missing=unlisted(evidence);assert.deepEqual(missing,[],`docs/evidence/README.md に行が無い項目: ${missing.join(', ')}`);
});
test('an entry without a row, or linked only outside the table or inside a code block, is reported by name',t=>{
 const dir=tempDir('asc-evidence-index-');t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 for(const name of ['1-listed','2-prose-only','4-fenced-only','5-dot-slash','shared-harness'])fs.mkdirSync(path.join(dir,name));
 fs.writeFileSync(path.join(dir,'3-file.md'),'x\n');
 fs.writeFileSync(path.join(dir,'README.md'),'本文の[2-prose-only](2-prose-only/)\n\n```md\n| [4-fenced-only](4-fenced-only/) | x |\n```\n\n| 記録 | 結論 |\n| --- | --- |\n| [1-listed](1-listed/) | x |\n| [3-file.md](3-file.md) | x |\n| [5-dot-slash](./5-dot-slash/) | x |\n');
 assert.deepEqual(unlisted(dir),['2-prose-only','4-fenced-only','shared-harness']);
});
