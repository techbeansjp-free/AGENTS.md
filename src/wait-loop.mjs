/** Wait loops that never end (#2246). Agents waited for a background run with `until ! pgrep -f "npm run quality";
 * do sleep 5; done` and similar loops started with run_in_background; nothing bounded them, and Claude Code does not
 * stop a subagent's background shells when the subagent ends, so they ran for days. A Bash command run by Claude Code
 * keeps its text in the argv of the shell that runs it, so `pgrep -f <pattern>` with a pattern found in the command also
 * finds that shell (Linux) or the other shells waiting the same way and other sessions' commands (macOS pgrep leaves out
 * only its own ancestors): the loop never sees the process gone.
 * This reads the command statically (the lexer of src/bash-writes.mjs; nothing is run) and gives advice only: the call
 * is never refused or asked (edit-context's PreToolUse hook adds the text as additionalContext; it reaches the model
 * with the call's result, also of a run_in_background call, which returns at once). ASC_WAIT_GUIDANCE=0 turns it off.
 * Bounded (not advised), criterion 6 of #2246 only: for/select loops, a timeout wrapper around the shell that runs the
 * loop, and a comparison of the clock or of a counter the loop changes that is in the loop condition or guards a
 * break/exit/return. Anything else that sleeps in an until/while loop is advised: a wrong advice stops nothing, a missed
 * loop runs for days. A foreground call is advised too: Claude Code moves a foreground command that outlives its
 * timeout to the background, where it keeps running. */
import {lex} from './bash-writes.mjs';
import {switchedOff} from './external-change-guard.mjs';

const SEP=new Set(['&&','||',';;','|&','|',';','&','(',')','\n']);
const KEYWORDS=new Set(['then','else','elif','if','fi','!','{','}','time','esac']);
const WRAPPERS=new Set(['sudo','command','exec','nohup','time','nice','builtin','doas','env']);
const SHELL=/^(?:ba|z|da|k)?sh$/;
const HINT=/\b(?:until|while|pgrep|pkill)\b/;
const base=v=>v.split('/').at(-1);
// Options of pgrep/pkill that take a value (procps and BSD): the value is not the pattern. -c is not one (procps -c is
// --count, which takes no value).
const VALUE_OPTION=/^-[ugGPstUFJMd]$|^--(?:signal|euid|uid|group|parent|session|terminal|pidfile|ns|nslist|runstates|cgroup|delimiter)$/;

// The command words after variable assignments and wrappers; timeout/gtimeout are reported (they bound what they run).
function unwrap(words){
 let k=0,timeout=false;
 for(;;){
  while(k<words.length&&/^[A-Za-z_]\w*=/.test(words[k]))k++;
  const w=words[k];
  if(w===undefined)return {words:[],timeout};
  const n=base(w);
  if(n==='timeout'||n==='gtimeout'){
   k++;while(words[k]?.startsWith('-')){if(/^-[sk]$|^--(?:signal|kill-after)$/.test(words[k]))k++;k++;}
   if(/^\d/.test(words[k]??''))timeout=true;
   k++;continue;
  }
  if(!WRAPPERS.has(n))return {words:words.slice(k),timeout};
  k++;while(words[k]!==undefined&&(words[k].startsWith('-')&&words[k].length>1||n==='env'&&/^[A-Za-z_]\w*=/.test(words[k])))k++;
 }
}
// The pattern of `pgrep -f`/`pkill -f` (the first operand), or null without -f; with -x/--exact it is anchored (the
// whole command line must match, so the shell running a longer command is not matched).
function fullPattern(words){
 let full=false,exact=false;
 const out=p=>full&&p!==undefined?(exact?`^(?:${p})$`:p):null;
 for(let k=1;k<words.length;k++){
  const w=words[k];
  if(w==='--')return out(words[k+1]);
  if(w==='--full'){full=true;continue;}
  if(w==='--exact'){exact=true;continue;}
  if(VALUE_OPTION.test(w)){k++;continue;}
  if(/^-[A-Za-z]+$/.test(w)){if(w.includes('f'))full=true;if(w.includes('x'))exact=true;continue;}
  if(/^-\w+$/.test(w)||w.startsWith('--'))continue;
  return out(w);
 }
 return null;
}
// Whether the pattern (an extended regular expression) matches the text; an expression JavaScript cannot read is
// compared as plain text.
function matches(pattern,text){
 try{return new RegExp(pattern).test(text);}catch{return text.includes(pattern);}
}
// A counter or clock comparison (criterion 6 of #2246): a comparison in [ ], test, [[ ]] or (( )) one of whose
// operands is the clock (`date +%s`, SECONDS) or a counter the loop changes (x=$((…)), x=$[…], x=$(expr …),
// x=$(date +%s), x+=/x-=, x++/x--/++x/--x or x=… in arithmetic, let x…), linked by name. It bounds the loop only when
// it is connected to the loop's end: in the loop condition, or guarding a break/exit/return (guardsExit).
const CLOCK=/date\s+\+%s/;
const COMPARE=/^-(?:lt|le|gt|ge|eq|ne)$/;
const unquote=v=>v.replace(/["']/g,'');
// The arithmetic text of a word: the whole of (( … )), and each $(( … )) and $[ … ].
const arithmetic=v=>[...(v.startsWith('((')?[v.slice(2,-2)]:[]),...[...v.matchAll(/\$\(\(([\s\S]*?)\)\)|\$\[([^\]]*)\]/g)].map(m=>m[1]??m[2])];
const STEP_ARITH=/([A-Za-z_]\w*)\s*(?:\+\+|--|[-+*/]?=(?!=))|(?:\+\+|--)\s*([A-Za-z_]\w*)/g;
function counters(words,cmds){
 const names=new Set(['SECONDS']);
 for(const raw of words){
  const v=unquote(raw);
  const a=/^([A-Za-z_]\w*)(?:[-+]=|=(?:\$\(\(|\$\[|(?:\$\(|`)\s*(?:expr|date\s+\+%s)\b))/.exec(v);if(a)names.add(a[1]);
  for(const code of arithmetic(v))for(const m of code.matchAll(STEP_ARITH))names.add(m[1]??m[2]);
 }
 for(const w of cmds)if(base(w[0]??'')==='let')for(const arg of w.slice(1)){const m=/^([A-Za-z_]\w*)/.exec(arg);if(m)names.add(m[1]);}
 return names;
}
// Whether a command (its words) is a comparison of the clock or of one of the counters.
function countedComparison(w,names){
 const name=x=>new RegExp(`\\b${x}\\b`);
 const counted=o=>CLOCK.test(o)||[...names].some(x=>new RegExp(`\\$\\{?${x}\\b`).test(o)||arithmetic(o).some(c=>name(x).test(c)));
 const pair=w=>w.some((v,j)=>COMPARE.test(v)&&(counted(w[j-1]??'')||counted(w[j+1]??'')));
 const v=unquote(w[0]??'');
 if(/^(?:\[|test)$/.test(base(v)))return pair(w);
 if(v.startsWith('[['))return pair(v.slice(2).replace(/\]\]$/,'').trim().split(/\s+/));
 if(v.startsWith('((')){const c=v.slice(2,-2);return /[<>]|==|!=/.test(c)&&(CLOCK.test(c)||[...names].some(x=>name(x).test(c)));}
 return false;
}
// Whether the command at token `at` guards a break/exit/return (at token indexes in exits): the same && / || list
// (a { } or ( ) group in it counts as one command: `[ $i -ge 30 ] && { echo timeout; exit 1; }`), or the if … fi whose
// condition it is in (`if [ $i -ge 30 ]; then exit 1; fi`). A comparison that only shows progress or picks a longer
// sleep guards nothing.
const END=new Set([';','\n','&',';;']),CLOSE=/^(?:then|do|done|fi|else|elif|esac)$/;
function guardsExit(toks,at,exits){
 for(let k=at+1,d=0;k<toks.length;k++){
  const {t,v}=toks[k];
  if(exits.has(k))return true;
  if(t==='op'){if(v==='(')d++;else if(v===')'){if(!d)break;d--;}else if(!d&&END.has(v))break;continue;}
  if(t!=='w')continue;
  if(v==='{')d++;else if(v==='}'){if(!d)break;d--;}else if(!d&&CLOSE.test(v))break;
 }
 let k=at-1;
 while(k>=0&&!(toks[k].t==='w'&&/^(?:if|elif|then|do|done|fi|else|[{}])$/.test(toks[k].v)))k--;
 if(k<0||!/^(?:if|elif)$/.test(toks[k].v))return false;
 for(let j=k+1,d=0;j<toks.length;j++){
  const v=toks[j].t==='w'?toks[j].v:'';
  if(v==='if')d++;else if(v==='fi'){if(!d)return false;d--;}
  if(exits.has(j))return true;
 }
 return false;
}

/** The wait-loop findings of a Bash command: {self: [pattern of a pgrep -f in any loop (until, while, for or select)
 * that matches the command], kill: [the same for pkill -f, also outside a loop], unbounded: boolean, never: boolean (a loop condition greps /dev/null)}. whole is
 * the text of the outermost command (the argv of the shell that runs it); looped: the command runs inside a loop. */
export function waitLoopFindings(command,{depth=0,bounded=false,whole=command,looped=false}={}){
 const f={self:[],kill:[],unbounded:false,never:false};
 if(typeof command!=='string'||depth>3||!HINT.test(command))return f;
 let toks;try{toks=lex(command);}catch{return f;}
 const loops=[],stack=[],cmds=[];let atCmd=true,cur=null;
 for(let k=0;k<toks.length;k++){
  const t=toks[k];
  if(t.t==='op'){if(SEP.has(t.v)){atCmd=true;cur=null;}continue;}
  if(t.t==='redir'){
   if(t.v==='<<'||t.v==='<<-')cur?.redirs.push({op:t.v,heredoc:t.heredoc??''});
   else if(toks[k+1]?.t==='w'){cur?.redirs.push({op:t.v,target:toks[k+1].v});k++;}
   continue;
  }
  if(atCmd){
   if(t.v==='while'||t.v==='until'){stack.push({kind:t.v,start:k,doAt:-1});continue;}
   if(t.v==='for'||t.v==='select'){stack.push({kind:'for',start:k,doAt:-1});atCmd=false;continue;}
   if(t.v==='do'){const top=stack.at(-1);if(top&&top.doAt<0)top.doAt=k;continue;}
   if(t.v==='done'){const top=stack.pop();if(top){top.end=k;loops.push(top);}atCmd=false;continue;}
   if(KEYWORDS.has(t.v)||!cur&&/^[A-Za-z_]\w*=/.test(t.v))continue;
   // neg: the command is negated with `!` (the polarity of that command in a loop condition, not of the whole condition).
   cur={at:k,words:[t.v],redirs:[],neg:toks[k-1]?.v==='!'};cmds.push(cur);atCmd=false;continue;
  }
  cur?.words.push(t.v);
 }
 // A loop left open (no done) still waits: it ends at the end of the command.
 for(const l of stack){l.end=toks.length;loops.push(l);}
 const inLoop=(c,from=l=>l.start,to=l=>l.end)=>looped||loops.some(l=>c.at>from(l)&&c.at<to(l));
 // The code of a command or process substitution ($(…), `…`, <(…)) is read the same way. One in a loop
 // (`while [ -n "$(pgrep -f x)" ]`) runs in the loop too; one outside a loop can hold a loop of its own
 // (`out=$(until grep -q ok r.log; do sleep 5; done; cat r.log)`), whose findings are kept.
 for(let k=0;k<toks.length;k++)for(const code of toks[k].subs??[]){
  const inside=looped||loops.some(l=>k>l.start&&k<l.end);
  const g=waitLoopFindings(code,{depth:depth+1,bounded:inside||bounded,whole,looped:inside});f.self.push(...g.self);f.kill.push(...g.kill);
  if(!inside){f.unbounded||=g.unbounded;f.never||=g.never;}
 }
 for(const c of cmds){
  const {words,timeout}=unwrap(c.words);
  const n=words.length?base(words[0]):'';
  if(n==='pgrep'||n==='pkill'){
   const p=fullPattern(words);
   if(p!==null&&p!==''&&matches(p,whole)&&(n==='pkill'||inLoop(c)))f[n==='pkill'?'kill':'self'].push(p);
  }
  // Never true only where the loop waits for it: `until grep … /dev/null` and `while ! grep … /dev/null` (the `!` of
  // that grep, also in a compound condition).
  if(/^(?:e|f)?grep$|^rg$/.test(n)&&loops.some(l=>c.at>l.start&&c.at<(l.doAt<0?l.end:l.doAt)&&(l.kind==='until')!==c.neg)
   &&(words.slice(1).includes('/dev/null')||c.redirs.some(r=>r.op==='<'&&r.target==='/dev/null')))f.never=true;
  // The code a shell runs (sh -c, eval, a shell reading a here-document) is read the same way; a timeout around it bounds it.
  const inner=[];
  if(SHELL.test(n)){
   const i=words.findIndex((v,j)=>j>0&&/^-[a-z]*c[a-z]*$/.test(v));
   if(i>0&&words[i+1]!==undefined)inner.push(words[i+1]);
   else if(!words.slice(1).some(v=>!v.startsWith('-')))for(const r of c.redirs)if(r.heredoc!==undefined)inner.push(r.heredoc);
  }
  if(n==='eval')inner.push(words.slice(1).join(' '));
  for(const code of inner){
   const g=waitLoopFindings(code,{depth:depth+1,bounded:bounded||timeout,whole,looped});
   f.self.push(...g.self);f.kill.push(...g.kill);f.unbounded||=g.unbounded;f.never||=g.never;
  }
 }
 if(!bounded)for(const l of loops){
  if(l.kind==='for')continue;
  // A loop that reads input ends at its end (`… | while read n; do …; sleep 1; done`), and one that waits on a PID
  // (`while kill -0 "$PID"; do sleep 1; done`, or `until ! kill -0`) ends with that process: the fix this advice gives.
  // `until kill -0` waits for a process to appear, which a PID that is gone never does: it is still advised.
  // The polarity is that of the kill command itself (`until curl … || ! kill -0 "$PID"` also ends with the process).
  const cond=cmds.filter(c=>c.at>l.start&&c.at<(l.doAt<0?l.end:l.doAt)).map(c=>({w:unwrap(c.words).words,neg:c.neg}));
  // The process ending ends the loop only when the condition joins its commands with && (while) or || (until) alone:
  // `while ! curl … || kill -0 "$PID"` still waits for curl after the process is gone, and is advised.
  const at=l.doAt<0?l.end:l.doAt,ops=toks.slice(l.start+1,at).filter(t=>t.t==='op').map(t=>t.v);
  while(ops.length&&(ops.at(-1)===';'||ops.at(-1)==='\n'))ops.pop();
  const joined=ops.every(v=>v===(l.kind==='while'?'&&':'||'));
  if(cond.some(({w,neg})=>/^(?:read|getopts)$/.test(base(w[0]??''))||joined&&(l.kind==='while')!==neg&&base(w[0]??'')==='kill'&&w.includes('-0')))continue;
  const body=cmds.filter(c=>c.at>l.start&&c.at<l.end).map(c=>({at:c.at,w:unwrap(c.words).words}));
  if(!body.some(c=>base(c.w[0]??'')==='sleep'))continue;
  // Bounded only by a counter or clock comparison connected to the end of the loop: in the condition (joined as for
  // kill -0 above: `while ! curl … || [ $i -lt 30 ]` still waits for curl), or guarding a break/exit/return.
  const names=counters(toks.slice(l.start,l.end).filter(t=>t.t==='w').map(t=>t.v),body.map(c=>c.w));
  const exits=new Set(body.filter(c=>/^(?:break|exit|return)$/.test(c.w[0]??'')).map(c=>c.at));
  if(!body.some(c=>countedComparison(c.w,names)&&(c.at<at?joined:guardsExit(toks,c.at,exits))))f.unbounded=true;
 }
 return f;
}

const FIX='待つ対象そのもの（例：`npm run quality`）を`run_in_background`で起動して完了の通知を待つか、そのPIDを`while kill -0 <PID> 2>/dev/null; do sleep 5; done`で待つ（`wait <PID>`は同じ命令の中で起動した処理にだけ使える。Bashの呼出しごとにshellは別である）。ループには上限を付ける（例：`for i in $(seq 1 120); do <条件> && break; sleep 5; done`）。';
const STOP='背景で起動したshellは、Claude Codeではサブエージェントが終わっても止まらない。既に起動していて終わらないと分かったら、その場で止める（Claude CodeではTaskStop等。名前による一括停止はしない）。';
const SUBAGENT_NOTE='ASCの案内：サブエージェントが`run_in_background`で起動したshellは、サブエージェントが報告を返して終わっても止まらない。報告を返す前に、自分が背景で起動したshellが終わったかを確かめ、残っていれば止める（Claude CodeではTaskStop等）。このサブエージェントで1回だけ示す。';
/** The advice for one Bash call (edit-context's operation guidance), or ''. options.env (ASC_WAIT_GUIDANCE=0 turns it off),
 * options.once (once per session or subagent, for the subagent note). */
export function waitLoopGuidance(input,options={}){
 if(input?.tool_name!=='Bash')return '';
 if(switchedOff((options.env??process.env).ASC_WAIT_GUIDANCE))return '';
 const t=input.tool_input??{},command=t.command;
 if(typeof command!=='string')return '';
 const f=waitLoopFindings(command);
 const why=[
  ...[...new Set(f.self)].map(p=>`\`pgrep -f\`の型（\`${p}\`）が、この命令を実行するshell自身の命令行（Linux）や、同じように待つ別のshell・別のsessionの命令にも一致するので、ループが終わらない`),
  ...[...new Set(f.kill)].map(p=>`\`pkill -f\`の型（\`${p}\`）が、この命令を実行するshellや別のsessionの同じ命令にも一致し、それらも止める`),
  ...(f.never?['ループの条件が`/dev/null`を読む`grep`で、成立しない']:[]),
  ...(f.unbounded?['`until`/`while`のループが`sleep`で待ち、回数・時間の上限が無い（条件が成立しなければ止まらない）']:[]),
 ];
 const parts=[];
 if(why.length)parts.push(`ASCの案内（終わらない待機の恐れ。命令は止めていない）：${why.join('。')}。${FIX}${STOP}`);
 const sub=typeof input.agent_id==='string'&&input.agent_id&&t.run_in_background===true;
 if(sub&&(options.once?.('background-shell',SUBAGENT_NOTE)??true))parts.push(SUBAGENT_NOTE);
 return parts.join('\n');
}
