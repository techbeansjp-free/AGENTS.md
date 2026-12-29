/**
 * #2721: the text a refusal or confirmation gives says each sentence once, and keeps every way to write (how). A reason
 * joined from several parts (the asks of one Bash command, the commands that unread code or a wrapper runs) gave the
 * same confirmation sentence after each part; a reason restated its how in other words before the how itself.
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {toolDecision} from '../src/edit-context.mjs';
import {guided,howOf,askGuidance,withoutRepeats,writeGuidanceIndex,WRITE_GUIDANCE} from '../src/write-guidance.mjs';
import {tempDir} from './helpers/temp-dir.mjs';

const decide=c=>toolDecision({session_id:'s',cwd:'/r/repo',tool_name:'Bash',tool_input:{command:c}},{env:{HOME:'/home/user'}});
const CONFIRM='実行してよいか利用者が確かめる（確かめられない実行では行わない。Agentは計画（plan・diff・--dry-run等）の結果を示して利用者に委ねる）。';
const count=(s,x)=>s.split(x).length-1;

test('a reason joined from several parts says the same sentence once',()=>{
 for(const c of ['bash -c "$X" _ npm publish','bash "$S" npm publish','echo $(cat f) > g; bash g npm publish']){
  const d=decide(c);
  assert.equal(d?.decision,'ask',c);
  assert.equal(count(d.reason,CONFIRM),1,d.reason);
  // what each part asks about stays (the operation named)
  assert.match(d.reason,/npm publish は、外部/,c);
 }
});

test('the join keeps every how and each blank line, and drops only a repeated sentence',()=>{
 assert.equal(withoutRepeats(`A は変える。${CONFIRM}\nB：C は変える。${CONFIRM}\n\n別の節。`),`A は変える。${CONFIRM}\nB：C は変える。\n\n別の節。`);
 for(const k of Object.keys(WRITE_GUIDANCE))assert(withoutRepeats(`理由。${howOf(k)}\n${howOf(k)}`).includes(howOf(k)),k);
 // a short sentence (a label, a lone 。) is kept even when repeated
 assert(withoutRepeats('対象：x。対象：x。').startsWith('対象：x。対象：x。'));
 // guided itself cuts nothing: a rule paragraph shown whole is found again by its whole text (review r0-Q1)
 const twice='規則の文はここにある。規則の文はここにある。';
 assert(guided('deny','gate.model-selection',twice).reason.startsWith(twice));
});

test('a deletion confirmation gives its how once, not also in other words',()=>{
 const d=decide('rm -rf /home/user/x');
 assert.equal(d?.decision,'ask');
 assert(d.reason.includes(howOf('delete.ask')),d.reason);
 assert.doesNotMatch(d.reason,/明示の絶対pathへ書き直すか、利用者に委ねる/,d.reason);
 assert.match(d.reason,/再帰削除してよいか利用者が確かめる（確かめられない実行では行わない）/);
});

test('the context an ask gives the model is the how with a short head',()=>{
 const d=decide('npm publish');
 assert.equal(askGuidance(d),`ASCの書き方（利用者の確認が要る操作。Agentの進め方）：${howOf('external.ask')}`);
});

test('a merge HEAD from a variable beside a remote read says the variable rule once',()=>{
 const d=decide('H=$(gh pr view 12 --json headRefOid -q .headRefOid) && gh pr merge 12 --match-head-commit "${H:?}"');
 assert.equal(d?.decision,'deny');
 assert.doesNotMatch(d.reason,/変数や置換を使えない/,d.reason);
 assert.match(d.reason,/変数（\$\{HEAD:\?\}の形を含む）では照合できず拒否する/);
 assert.match(d.reason,/同じ命令にremoteを読む呼出し/);
});

test('an enqueue whose query cannot be read gives the file rule once, as the how says it',()=>{
 for(const c of ['gh api graphql --input q.json','gh api graphql -F query=@/abs/q.graphql -f id=1 && ls /abs']){
  const d=decide(c);
  assert.equal(d?.decision,'deny',c);
  assert(d.reason.includes(howOf('merge.queue.unreadable')),d.reason);
  assert.doesNotMatch(d.reason,/時だけ中身で読む/,d.reason);
  // review M1: the conditions of a query file stay stated (an ordinary file, written before, nothing else touches it)
  assert.match(d.reason,/前のBashの命令で普通のfileとして書き/,c);
  assert.match(d.reason,/同じ命令の他の語でそのfileと置き場所のdirectoryに触れない/,c);
 }
});

// #2721 criterion 5 (review M2): the text the Agent reads for each kind changed here is at most 2 lines; a reason joined
// from several parts is counted per part (review r0-Q2: the filer's reading of the criterion, written to the Issue)
test('the reasons of the kinds changed here are at most 2 lines for the Agent, per part',()=>{
 const agentText=d=>d.decision==='ask'?askGuidance(d):d.reason;
 for(const c of ['npm publish','rm -rf /home/user/x','H=$(gh pr view 12 --json headRefOid -q .headRefOid) && gh pr merge 12 --match-head-commit "${H:?}"','gh api graphql --input q.json']){
  const d=decide(c);assert(d,c);
  const lines=agentText(d).split('\n').filter(Boolean);
  assert(lines.length<=2,`${c}: ${lines.length} lines`);
 }
 // a joined reason: each line is one part
 for(const line of decide('bash -c "$X" _ npm publish').reason.split('\n').filter(Boolean))assert(line.split('ASCの外部変更の確認：').length-1<=1,line);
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
