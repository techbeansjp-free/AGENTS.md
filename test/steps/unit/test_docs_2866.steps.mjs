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
 assert.match(usage,/再確認（`--pre-commit`を含む）に`--test-command`を渡すと、鎖が記録した命令（`testCommand`の宣言があればその宣言）の代わりにその命令で検証する/);
 assert.match(usage,/全体の試験はHEADごとに1回/);
 assert.match(usage,/必須のcheck[^\n]*手元では全体を流さなくてよい/);
 assert.match(host,/記録した命令の代わりにその命令だけで検証し、新旧の命令をReviewerへの依頼に書く（鎖の命令は変えない/);
 assert.match(host,/全体の試験はmergeの前に1回、必須のCIか`local-check`で流す/);
 // CodeRabbit on #2873: the stale halves are gone from the help of review-run and host-session.md.
 const help=read('bin/asc-v05.mjs');
 assert.doesNotMatch(help,/初回が成功した鎖では初回の命令で検証する/);
 assert.doesNotMatch(help,/baseのlight-path.jsonのtestCommand、無ければ--test-commandのコマンド/);
 assert.match(help,/再確認に渡した--test-commandは、成功済みの鎖でもその回の検証として流し/);
 assert.doesNotMatch(host,/HEADの`testCommand`の宣言は再確認でも実行され/);
 // Review 010 M1: the order of the verification: a given --test-command runs, in place of testCommand (src/review-run.mjs).
 for(const doc of docs)assert.doesNotMatch(read(doc),/`testCommand`、無ければ`--test-command/,doc);
 assert.match(host,/`--test-command <cmd>`を渡せばその命令が`testCommand`の宣言の代わりに走り/);
 assert.match(usage,/検証（`--test-command`を渡せばその命令を`testCommand`の宣言の代わりに流し、無ければ`testCommand`。/);
 assert.doesNotMatch(host,/`testCommand`の宣言と違う`--test-command`、軽い道/);
 assert.match(host,/再確認が`--test-command`の命令でそのHEADを検証して通った場合は、HEADの`testCommand`の宣言を再確認の前に重ねて流さない/);
},{mayskip:false}));

// #2866 review 002 M4: when a narrowed command may be given is stated once, in USAGE's "全体の試験はHEADごとに1回"; any
// other sentence of a distributed doc that advises the tests the change reaches names that line.
const CANONICAL='全体の試験はHEADごとに1回';
const NARROWING=/届く試験だけ|選んだ命令|選んだ試験/;
function unqualifiedNarrowing(text){
 const found=[];
 for(const line of text.split('\n')){
  if(line.startsWith(`  - ${CANONICAL}`))continue;
  for(const sentence of line.split(/(?<=。)/))if(NARROWING.test(sentence)&&!sentence.includes(CANONICAL))found.push(sentence.trim());
 }
 return found;
}

Then(...nodeTest('#2866: only the line on the whole test once per HEAD says when a narrowed command may be given',undefined,()=>{
 for(const doc of docs)assert.deepEqual(unqualifiedNarrowing(read(doc)),[],doc);
 // The sentences review 002 M4 found (host-session.md:70 and USAGE.md:627 at 587f744) are caught.
 for(const old of ['`--test-command`には変更の届く試験だけを選んだ命令を渡してよく、再確認ではその命令が鎖の記録した命令の代わりに検証し、新旧の命令が依頼に入る（鎖の命令は変えない）。',
  '- x：時間切れを避けるには、変更が届く試験だけを選んだ命令を`--test-command`に渡してもよい（Reviewerは流した命令を読む。'])assert.equal(unqualifiedNarrowing(old).length,1,old);
 // The line states the condition: a command that becomes the chain's includes the whole test; a declared testCommand
 // lets a first review narrow too.
 const line=read('v05/USAGE.md').split('\n').find(l=>l.startsWith(`  - ${CANONICAL}`));
 assert.ok(line,'USAGE has the line');
 assert.match(line,/渡した命令が鎖の命令になる呼出し（baseに`testCommand`の宣言が無いprojectの初回の`review-run`とその`--pre-commit`/);
 assert.match(line,/全体の試験を含む命令を渡すか、`testCommand`を宣言する/);
 assert.match(line,/baseが`testCommand`を宣言するprojectでの初回を含むすべての呼出し/);
 assert.doesNotMatch(read('v05/USAGE.md'),/再確認が鎖の命令を変えられずに進めない/);
},{mayskip:false}));
