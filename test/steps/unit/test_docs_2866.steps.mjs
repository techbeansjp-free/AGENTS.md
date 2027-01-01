// The feature is test/features/unit/test_docs_2866.feature.
// #2866: the distributed docs say what review-run does: a re-check (and the commit before it) verifies with the command
// given to it, the tests the change reaches; the whole test runs once per HEAD before the merge (required CI, or
// local-check). The removed rules (run every test at each call, keep the recorded command and only add the given one,
// declare testCommand to change a re-check's command) are said nowhere.
import {Then,nodeTest} from '../../support/node-test.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../../..');
const read=p=>fs.readFileSync(path.join(root,p),'utf8');
const docs=['v05/USAGE.md',...fs.readdirSync(path.join(root,'skills/asc/references')).filter(n=>n.endsWith('.md')).map(n=>`skills/asc/references/${n}`),'skills/asc/SKILL.md'];

Then(...nodeTest('#2866: no distributed doc keeps the removed rules',undefined,()=>{
 const removed=[/全部の試験を流す命令を渡し/,/記録した命令を置き換えずに/,/再確認の命令を変えるには`testCommand`を宣言する/,/是正の後も初回と同じ命令で比べる/,/変更が届く試験だけを選んだ命令を`--test-command`に渡さない/,/再確認は初回が記録した命令で検証する。/];
 for(const doc of docs)for(const rule of removed)assert.doesNotMatch(read(doc),rule,`${doc}: ${rule}`);
},{mayskip:false}));

Then(...nodeTest('#2866: USAGE and host-session say the re-check runs the given command and the whole test runs once before the merge',undefined,()=>{
 const usage=read('v05/USAGE.md'),host=read('skills/asc/references/host-session.md');
 assert.match(usage,/再確認（`--pre-commit`を含む）に`--test-command`を渡すと、鎖が記録した命令の代わりにその命令で検証する/);
 assert.match(usage,/全体の試験はHEADごとに1回/);
 assert.match(usage,/必須のcheck[^\n]*手元では全体を流さなくてよい/);
 assert.match(host,/記録した命令の代わりにその命令だけで検証し、新旧の命令をReviewerへの依頼に書く（鎖の命令は変えない/);
 assert.match(host,/全体の試験はmergeの前に1回、必須のCIか`local-check`で流す/);
},{mayskip:false}));
