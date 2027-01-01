/**
 * #2721: the text a refusal gives says each sentence once, and keeps every way to write (how): a reason restated its how
 * in other words before the how itself.
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {toolDecision} from '../src/edit-context.mjs';
import {guided,howOf,writeGuidanceIndex} from '../src/write-guidance.mjs';
import {tempDir} from './helpers/temp-dir.mjs';

const decide=c=>toolDecision({session_id:'s',cwd:'/r/repo',tool_name:'Bash',tool_input:{command:c}},{env:{HOME:'/home/user'}});

test('guided itself cuts nothing: a rule paragraph shown whole is found again by its whole text (review r0-Q1)',()=>{
 const twice='規則の文はここにある。規則の文はここにある。';
 assert(guided('deny','gate.model-selection',twice).reason.startsWith(twice));
});

test('a merge HEAD from a variable beside a remote read is left to the evidence check (#2826), with no variable rule',()=>{
 const d=decide('H=$(gh pr view 12 --json headRefOid -q .headRefOid) && gh pr merge 12 --match-head-commit "${H:?}"');
 assert.equal(d?.decision,'deny');
 assert.deepEqual([...d.kinds],['merge.evidence']);
 assert.doesNotMatch(d.reason,/変数や置換を使えない|では照合できず拒否する|同じ命令にremoteを読む呼出し/,d.reason);
});

test('a graphql call whose query cannot be read gives the gh api rule once, with the query file conditions (#2826: no merge queue refusal)',()=>{
 for(const c of ['gh api graphql --input q.json','gh api graphql -F query=@/abs/q.graphql -f id=1 && ls /abs']){
  const d=decide(c);
  assert.equal(d?.decision,'deny',c);
  assert.deepEqual([...d.kinds],['ghapi.unread'],c);
  assert(d.reason.includes(howOf('ghapi.unread')),d.reason);
  assert.equal(d.reason.split(howOf('ghapi.unread')).length,2,d.reason);
  // CodeRabbit: the conditions of a query file stay stated (an ordinary file, written before, nothing else touches it)
  assert.match(d.reason,/前のBashの命令で普通のfileとして書いた/,c);
  assert.match(d.reason,/同じ命令の他の語でそのfileと置き場所のdirectoryに触れない/,c);
 }
});

// #2721 criterion 5 (review M2): the text the Agent reads for each kind changed here is at most 2 lines
test('the reasons of the kinds changed here are at most 2 lines for the Agent',()=>{
 for(const c of ['H=$(gh pr view 12 --json headRefOid -q .headRefOid) && gh pr merge 12 --match-head-commit "${H:?}"','gh api graphql --input q.json']){
  const d=decide(c);assert(d,c);
  const lines=d.reason.split('\n').filter(Boolean);
  assert(lines.length<=2,`${c}: ${lines.length} lines`);
 }
});

// review M2: the standard outputs say each sentence once
const sentences=text=>{const out=[];for(const line of text.split('\n')){let part='',depth=0;for(const ch of line){part+=ch;if('（(「'.includes(ch))depth++;else if('）)」'.includes(ch))depth=Math.max(0,depth-1);else if(ch==='。'&&depth===0){out.push(part.trim());part='';}}out.push(part.trim());}return out.filter(x=>x.length>8);};
const repeated=text=>{const seen=new Set(),dup=[];for(const x of sentences(text)){if(seen.has(x))dup.push(x);seen.add(x);}return dup;};
test('the session index and the worktree-create and start outputs repeat no sentence',t=>{
 assert.deepEqual(repeated(writeGuidanceIndex()),[]);
 assert.deepEqual(repeated(writeGuidanceIndex({host:'codex'})),[]);
 const root=tempDir('asc-guidance-once-');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const git=(...a)=>assert.equal(spawnSync('git',a,{cwd:root,encoding:'utf8'}).status,0);
 git('init','-q','-b','main','--template=');git('-c','user.name=t','-c','user.email=t@e','commit','-q','--allow-empty','-m','init');
 const cli=fileURLToPath(new URL('../bin/asc-v05.mjs',import.meta.url));
 const run=(...a)=>{const p=spawnSync(process.execPath,[cli,...a],{cwd:root,encoding:'utf8'});assert.equal(p.status,0,p.stderr);return p.stdout;};
 const created=JSON.parse(run('worktree-create',root,'7','fix','demo','main'));
 const texts=o=>typeof o==='string'?[o]:o&&typeof o==='object'?Object.values(o).flatMap(texts):[];
 assert.deepEqual(repeated(texts(created).join('\n')),[]);
 assert.deepEqual(repeated(texts(JSON.parse(run('start',created.repo))).join('\n')),[]);
});
