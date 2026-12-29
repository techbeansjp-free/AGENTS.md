/**
 * #2721: the text a refusal or confirmation gives says each sentence once, and keeps every way to write (how). A reason
 * joined from several parts (the asks of one Bash command, the commands that unread code or a wrapper runs) gave the
 * same confirmation sentence after each part; a reason restated its how in other words before the how itself.
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {toolDecision} from '../src/edit-context.mjs';
import {guided,howOf,askGuidance,WRITE_GUIDANCE} from '../src/write-guidance.mjs';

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

test('guided keeps every how and each blank line, and drops only a repeated sentence',()=>{
 const d=guided('ask','external.ask',`A は変える。${CONFIRM}\nB：C は変える。${CONFIRM}\n\n別の節。`);
 assert.equal(d.reason,`A は変える。${CONFIRM}\nB：C は変える。\n\n別の節。`);
 for(const k of Object.keys(WRITE_GUIDANCE)){
  const r=guided('deny',k,`理由。${howOf(k)}\n${howOf(k)}`).reason;
  assert(r.includes(howOf(k)),k);
 }
 // a short sentence (a label, a lone 。) is kept even when repeated
 assert.equal(guided('deny','delete.rewrite',`対象：x。対象：x。\n${howOf('delete.rewrite')}`).reason.startsWith('対象：x。対象：x。'),true);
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
 const d=decide('gh api graphql --input q.json');
 assert.equal(d?.decision,'deny');
 assert(d.reason.includes(howOf('merge.queue.unreadable')),d.reason);
 assert.doesNotMatch(d.reason,/時だけ中身で読む/,d.reason);
});
