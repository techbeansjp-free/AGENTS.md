import {deliveredNotice} from './helpers/delivered-notice.mjs';
/**
 * #2246: the PreToolUse hook advises on a Bash wait loop that never ends (a pgrep -f whose pattern is in the command
 * itself, a loop condition that greps /dev/null, an until/while loop that sleeps without a bound) and never refuses it;
 * ordinary commands and bounded waits get nothing; a subagent's first background command gets the note to stop its
 * background shells before handing back. Off with ASC_WAIT_GUIDANCE=0, fail-open.
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {waitLoopFindings,waitLoopGuidance} from '../src/wait-loop.mjs';
import {preToolUse as rawPreToolUse} from '../src/edit-context.mjs';
import {deliveryOf,pendingContent} from '../src/notice-delivery.mjs';
import {tempDir} from './helpers/temp-dir.mjs';

// The commands observed in #2246 (background shells alive for 10 hours to 1 day 18 hours).
const preToolUse=deliveredNotice(rawPreToolUse);
const OBSERVED=[
 ['until ! pgrep -f "npm run quality" >/dev/null; do sleep 5; done; tail -50 /tmp/q.log',{self:['npm run quality'],unbounded:true}],
 ['while pgrep -f "npm run quality" >/dev/null; do sleep 10; done; echo done',{self:['npm run quality'],unbounded:true}],
 ['until grep -qE "^(> |ok )" /dev/null; do sleep 5; done; cat /tmp/r.md',{never:true,unbounded:true}],
 ['until grep -qE "^# fail" /tmp/out.log; do sleep 5; done; tail -5 /tmp/out.log',{unbounded:true}],
];
const ADVISED=[
 'while true; do sleep 30; done',
 'while :; do if curl -sf localhost:3000; then break; fi; sleep 2; done',
 "bash -c 'until curl -sf localhost:3000; do sleep 1; done'",
 'nohup sh -c "while pgrep -f vitest >/dev/null; do sleep 3; done" &',
 'while [ -n "$(pgrep -f vitest)" ]; do sleep 2; done',
 'until [ $? -eq 0 ]; do sleep 1; done',
 'while pgrep -f "[n]pm run quality" >/dev/null; do sleep 5; done',
 'pkill -f "npm run quality"',
 // Recheck L1: these wait for a process to appear; a PID that is gone never comes back.
 'until kill -0 "$PID"; do sleep 1; done','while ! kill -0 "$PID"; do sleep 1; done','until curl -sf localhost:3000 || kill -0 "$PID"; do sleep 1; done',
 // Recheck M1: the process ending does not end these (the condition is joined with || under while, && under until).
 'while ! curl -sf localhost:3000 || kill -0 "$PID"; do sleep 1; done','until curl -sf localhost:3000 && ! kill -0 "$PID"; do sleep 1; done',
 // Full-PR review M1: an option such as --retry is no decrement, and a comparison without a counter is no bound.
 'while [ "$(curl --retry 3 -so /dev/null -w %{http_code} localhost:3000)" -ne 200 ]; do sleep 1; done',
 // Full-PR review L2: a loop in a command or process substitution outside any loop.
 'out=$(until grep -q ok /tmp/r.log; do sleep 5; done; cat /tmp/r.log)','diff <(while true; do sleep 1; done) x',
 // Recheck r2 M1: a counter that is only shown, a comparison of something else, an option such as echo -ne, and the
 // clock only shown are no bound.
 'n=0; until [ "$(curl -so /dev/null -w %{http_code} localhost:3000)" -eq 200 ]; do n=$((n+1)); echo "attempt $n"; sleep 2; done',
 'start=$(date +%s); until curl -sf localhost:3000; do echo -ne "\\r$(( $(date +%s)-start ))s"; sleep 1; done',
 'while [ "$(pgrep -c vitest)" -gt 0 ]; do ((i++)); sleep 1; done',
 'while true; do echo $SECONDS; sleep 1; done',
 'i=0; until (( $(curl -so /dev/null -w %{http_code} localhost:3000) == 200 )); do ((i++)); sleep 1; done',
 // Full-PR review r4 M1 (criterion 6): a counter comparison bounds the loop only in its condition or guarding a
 // break/exit/return; one that only shows progress or picks a longer sleep does not.
 'i=0; until grep -q done /tmp/log; do i=$((i+1)); [ $((i % 12)) -eq 0 ] && echo "waited $((i*5))s"; sleep 5; done',
 'n=0; until curl -sf localhost:3000; do n=$((n+1)); if [ $n -gt 5 ]; then sleep 10; else sleep 1; fi; done',
 'i=0; until curl -sf localhost:3000; do ((i++)); (( i % 10 == 0 )) && echo "still waiting"; sleep 1; done',
 'n=0; until curl -sf localhost:3000; do ((n++)); if [ $n -gt 5 ]; then sleep 10; fi; curl -sf localhost:3000 && break; sleep 1; done',
 'i=0; while ! curl -sf localhost:3000 || [ $i -lt 30 ]; do ((i++)); sleep 1; done',
];
const QUIET=[
 'npm run quality','NODENV_VERSION=24.11.0 npm run quality > /tmp/q.log 2>&1','git status','git log --oneline -5',
 'wait 1234','kill -0 1234 && echo running','pgrep -fl vite','pgrep -x node','ps aux | grep node',
 'for i in $(seq 1 60); do curl -sf localhost:3000 && break; sleep 5; done',
 'for i in {1..30}; do pgrep -x node >/dev/null || break; sleep 2; done',
 'i=0; until curl -sf localhost:3000; do i=$((i+1)); [ $i -ge 30 ] && exit 1; sleep 1; done',
 'end=$(( $(date +%s) + 300 )); while [ $(date +%s) -lt $end ]; do sleep 5; done',
 'while [ $SECONDS -lt 300 ]; do sleep 5; done',
 "timeout 300 bash -c 'until curl -sf localhost:3000; do sleep 1; done'",
 'while read -r f; do echo "$f"; done < list.txt',
 'git commit -m "fix: until sleep; while pgrep -f x; do sleep 1; done"',
 "cat <<'EOF' > notes.txt\nwhile true; do sleep 1; done\nEOF",
 'grep -q foo /dev/null || echo none','echo "while true; do sleep 1; done"',
 // Review M1 (#2246): a loop that reads input ends at its end; one that waits on a PID ends with the process.
 "gh pr list --json number -q '.[].number' | while read n; do gh pr view \"$n\"; sleep 1; done",
 'while IFS= read -r id; do echo "$id"; sleep 1; done < ids.txt',
 'while kill -0 "$PID" 2>/dev/null; do sleep 1; done','until ! kill -0 "$PID" 2>/dev/null; do sleep 1; done',
 // Scoped review M1: the polarity of the kill command itself, also in a compound condition.
 'until curl -sf localhost:3000 || ! kill -0 "$PID"; do sleep 1; done','while ! curl -sf localhost:3000 && kill -0 "$PID"; do sleep 1; done',
 // Review L3: -x matches the whole command line (not the shell running a longer command).
 "for i in $(seq 1 5); do pgrep -fx 'node server.js' && break; sleep 1; done",
 // Full-PR review M1: a counter compared with -eq/-ne/==/!=, or counted down with -- or $[ ], is a bound.
 'i=0; until curl -sf localhost:3000; do i=$((i+1)); [ "$i" -eq 30 ] && exit 1; sleep 1; done',
 'i=0; until curl -sf localhost:3000; do i=$[i+1]; [ "$i" -ne 30 ] || exit 1; sleep 1; done',
 'n=30; while [ $n -gt 0 ]; do curl -sf localhost:3000 && break; ((n--)); sleep 1; done',
 'tries=30; while (( tries-- > 0 )); do curl -sf localhost:3000 && break; sleep 1; done',
 'i=0; until curl -sf localhost:3000; do ((i++)); (( i == 30 )) && exit 1; sleep 1; done',
 'n=30; until curl -sf localhost:3000; do (( --n != 0 )) || exit 1; sleep 1; done',
 // Recheck r2 M1: the counter or the clock compared by name, in every step and comparison spelling.
 'start=$(date +%s); until curl -sf localhost:3000; do (( $(date +%s) - start < 60 )) || exit 1; sleep 1; done',
 'start=$(date +%s); until curl -sf localhost:3000; do [ $(( $(date +%s) - start )) -gt 300 ] && exit 1; sleep 1; done',
 'start=$(date +%s); until curl -sf localhost:3000; do now=$(date +%s); [ $((now-start)) -gt 300 ] && exit 1; sleep 1; done',
 'i=0; until curl -sf localhost:3000; do i=$(expr $i + 1); test $i -ge 30 && exit 1; sleep 1; done',
 'i=0; until curl -sf localhost:3000; do let i++; [[ "$i" -ge 30 ]] && exit 1; sleep 1; done',
 'n=30; until curl -sf localhost:3000; do ((n=n-1)); [ "$n" -le 0 ] && exit 1; sleep 1; done',
 'i=0; until curl -sf localhost:3000; do i+=1; [ $i -ge 30 ] && exit 1; sleep 1; done',
 'until (( i++ >= 30 )); do curl -sf localhost:3000 && break; sleep 1; done',
 // Recheck r3 M1: SECONDS without $ in arithmetic, and expr or date +%s in backquotes.
 'start=$SECONDS; until curl -sf localhost:3000; do [ $((SECONDS-start)) -gt 300 ] && exit 1; sleep 1; done',
 'start=$SECONDS; until curl -sf localhost:3000; do (( SECONDS - start > 300 )) && exit 1; sleep 1; done',
 'deadline=$((SECONDS+300)); while (( SECONDS < deadline )); do curl -sf localhost:3000 && break; sleep 1; done',
 'i=0; while [ $i -lt 30 ]; do i=`expr $i + 1`; sleep 1; done',
 'start=`date +%s`; until curl -sf localhost:3000; do now=`date +%s`; [ $((now-start)) -gt 300 ] && exit 1; sleep 1; done',
 // Full-PR review r4 M1: the comparison guards the exit through a { } group or an if … fi (also in its else).
 'i=0; until curl -sf localhost:3000; do ((i++)); [[ "$i" -ge 30 ]] && { echo timeout; exit 1; }; sleep 1; done',
 'n=0; until curl -sf localhost:3000; do n=$((n+1)); if [ $n -gt 30 ]; then echo timeout; exit 1; fi; sleep 1; done',
 'n=0; until curl -sf localhost:3000; do n=$((n+1)); if [ $n -le 30 ]; then sleep 1; else break; fi; done',
 'i=0; while ! curl -sf localhost:3000 && [ $i -lt 30 ]; do ((i++)); sleep 1; done',
];
const advised=f=>f.self.length+f.kill.length>0||f.unbounded||f.never;

test('the observed wait loops are found, each for its reason',()=>{
 for(const [c,want] of OBSERVED){
  const f=waitLoopFindings(c);
  assert.deepEqual(f.self,want.self??[],c);assert.equal(f.unbounded,!!want.unbounded,c);assert.equal(f.never,!!want.never,c);
 }
});
test('other unbounded or self-matching waits are advised; ordinary commands and bounded waits are not',()=>{
 for(const c of ADVISED)assert.ok(advised(waitLoopFindings(c)),c);
 for(const c of QUIET)assert.ok(!advised(waitLoopFindings(c)),c);
 assert.deepEqual(waitLoopFindings('pkill -f "npm run quality"').kill,['npm run quality']);
 // A pattern that does not match the command text (the [n]pm form) is no self-match; the loop is still unbounded.
 assert.deepEqual(waitLoopFindings('while pgrep -f "[n]pm run quality" >/dev/null; do sleep 5; done').self,[]);
  // Review L2: a /dev/null condition is never true only where the loop waits for it to become true.
 for(const c of ['while grep -q x /dev/null; do sleep 1; done','until ! grep -q x /dev/null; do sleep 1; done'])assert.equal(waitLoopFindings(c).never,false,c);
 assert.equal(waitLoopFindings('while ! grep -q x /dev/null; do sleep 1; done').never,true);
 assert.equal(waitLoopFindings('while ! curl -s x && grep -q y /dev/null; do sleep 1; done').never,false);
 // Review L3: -d takes a value, so the pattern after -f is still read.
 assert.deepEqual(waitLoopFindings('while pgrep -d , -f "npm run quality"; do sleep 1; done').self,['npm run quality']);
 assert.deepEqual(waitLoopFindings("while pgrep -fx 'node server.js'; do sleep 1; done").self,[]);
 // Full-PR review L1: procps -c is --count (no value), so the -f after it is still read.
 assert.deepEqual(waitLoopFindings('while [ "$(pgrep -c -f vitest)" -gt 0 ]; do sleep 2; done').self,['vitest']);
 // Full-PR review L2: the findings of a loop in a substitution outside any loop are kept, each for its reason.
 const sub=waitLoopFindings('out=$(until grep -q ok /dev/null; do sleep 5; done; cat /tmp/r.log)');
 assert.equal(sub.unbounded,true);assert.equal(sub.never,true);
 assert.deepEqual(waitLoopFindings('cat <(until ! pgrep -f "npm run quality" >/dev/null; do sleep 5; done)').self,['npm run quality']);
 assert.equal(waitLoopFindings('echo "$(seq 1 3)" <(sort x)').unbounded,false);
 for(const c of [null,undefined,42,'',"until 'unterminated"])assert.doesNotThrow(()=>waitLoopFindings(c));
});

const call=(command,extra={})=>({session_id:'s',cwd:'/r/repo',tool_name:'Bash',tool_input:{command,...extra.input},...extra.top});
test('hook: advice only (never a permission decision), every time, off with ASC_WAIT_GUIDANCE=0',t=>{
 const dir=tempDir('asc-wait-loop-');t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const o={stateDir:path.join(dir,'state'),decision:{env:{}}};
 for(const [c] of OBSERVED)for(let i=0;i<2;i++){
  const out=JSON.parse(preToolUse(call(c,{input:{run_in_background:true}}),o)).hookSpecificOutput;
  assert.equal(out.permissionDecision,undefined,c);
  assert.match(out.additionalContext,/終わらない待機の恐れ。命令は止めていない/,c);
  assert.match(out.additionalContext,/run_in_background`で起動して完了の通知を待つ/);
 }
 assert.match(waitLoopGuidance(call(OBSERVED[0][0])),/`pgrep -f`の型（`npm run quality`）/);
 assert.match(waitLoopGuidance(call(OBSERVED[2][0])),/`\/dev\/null`を読む`grep`/);
 // A foreground call is advised on an unbounded loop too: Claude Code moves a foreground command that outlives its
 // timeout to the background ("was moved to the background"), where the loop keeps running.
 assert.match(waitLoopGuidance(call(OBSERVED[3][0]),{env:{}}),/回数・時間の上限が無い/);
 for(const c of QUIET)assert.equal(waitLoopGuidance(call(c),{env:{}}),'',c);
 assert.equal(waitLoopGuidance(call(OBSERVED[0][0]),{env:{ASC_WAIT_GUIDANCE:'0'}}),'');
 assert.equal(waitLoopGuidance({tool_name:'Edit',tool_input:{command:OBSERVED[0][0]}}),'');
 assert.equal(waitLoopGuidance({tool_name:'Bash'}),'');
});
test('hook: a subagent gets the note on stopping its background shells once, with its first background command',t=>{
 const dir=tempDir('asc-wait-loop-sub-');t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const o={stateDir:path.join(dir,'state'),decision:{env:{}}};
 const ctx=c=>{const r=preToolUse(c,o);return r?JSON.parse(r).hookSpecificOutput.additionalContext??'':'';};
 const sub={top:{agent_id:'a1'},input:{run_in_background:true}};
 assert.doesNotMatch(ctx(call('npm run quality',{input:{run_in_background:true}})),/報告を返す前に/,'not in the main session');
 assert.doesNotMatch(ctx(call('npm run quality',{top:{agent_id:'a1'}})),/報告を返す前に/,'not in the foreground');
 assert.match(ctx(call('npm run quality',sub)),/報告を返す前に、自分が背景で起動したshellが終わったかを確かめ/);
 assert.doesNotMatch(ctx(call('npm run quality',sub)),/報告を返す前に/,'once per subagent');
 assert.match(ctx(call('npm run quality',{top:{agent_id:'a2'},input:{run_in_background:true}})),/報告を返す前に/,'each subagent');
});

test('background shell once claim carries the actual advice for delivery verification',()=>{
 const input=call('npm run quality',{top:{agent_id:'a1',tool_use_id:'notice-call'},input:{run_in_background:true}});
 let claim;
 const text=waitLoopGuidance(input,{env:{},once:(id,body)=>{claim={id,body};return true;}});
 assert.equal(claim.id,'background-shell');
 assert.equal(claim.body,text);
 const marker=JSON.parse(pendingContent(input,claim.body));
 assert(marker.probe);
 const attachment=JSON.stringify({type:'attachment',attachment:{type:'hook_additional_context',toolUseID:marker.pending,content:[text]}});
 assert.equal(deliveryOf([attachment],{tool:marker.pending,at:marker.at,probe:marker.probe}),'delivered');
});
