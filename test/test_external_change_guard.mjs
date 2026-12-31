import {tempDir} from './helpers/temp-dir.mjs';
/**
 * The external-change guard (src/external-change-guard.mjs) as the shared reader of a Bash command. #2829: it asks for
 * nothing (no list of operations; the hook never asks). Its own decision is the refusal external.operation: an operation
 * of gh or git that the input, a substitution or the lexer's reading of a word chooses only at run time (#2640 step 2).
 * Else it reads the command for the other guards (options.scripts, options.positional: test/test_wrapper_positional.mjs,
 * test/test_external_unread_gate.mjs). These tests keep the refusal, the lexer's record of the expansions, and the time
 * bounds of the reader (linear in the words, bounded on cut-offs). The bounded-time tests of long commands end with a
 * refused command (P), so a bound that cuts the reading short shows in the decision, not only in the time. The linear
 * tests of the directory readings end with a script run by a relative path (M); the denies that depend on where it is
 * read (cd, env -C, npm's kept call) are in test/test_external_exec_paths.mjs.
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {lex,expansionsOf,dialectIn} from '../src/bash-writes.mjs';
import {externalChangeDecision,readingStop} from '../src/external-change-guard.mjs';
import {howOf} from '../src/write-guidance.mjs';
import {assertLinear} from './helpers/linear-time.mjs';
import {CHILD_BOUND_MS} from './helpers/load-bounds.mjs';

const CWD='/r/repo';
// A later command that is refused (external.operation): the reading of a long command before it must still find it.
const P='; git $(echo push) -f';
// A script run by a relative path: read where the reader follows the shell's directory (cd, env -C, npm's call), and
// handed to the other guards from there (options.scripts; its denies: test/test_external_exec_paths.mjs).
const M='bash ./m.sh';
// A command cut by its readings (CUT: nested npm exec readings past the bound) and code nested in a command whose word
// ends elsewhere in bash than in zsh (dialect): checkExternal stops reading at either, so only chosenOperationIn finds a
// chosen operation after them (CodeRabbit on PR #2679, architecture finding; #2829 review part-05 M1).
const CUT_PREFIX=['npm',...Array(300).fill('--o exec --o npm --o exec --o npm')].join(' ')+' eslint; ';
const DIALECT_PREFIX=`bash -c 'echo "\${X:-'"'"'}"'; `;
const decide=(command,cwd=CWD,env={})=>externalChangeDecision({tool_name:'Bash',cwd,tool_input:{command}},{env});
// A shell word of s (single quotes). #2295 (CodeRabbit, carried from #2186): a temporary path in a command is quoted with
// it, so a TMPDIR with a space in it gives the same words.
const sq=s=>`'${s.replace(/'/g,`'\\''`)}'`;

// The decision of each command in a child process: [decision or null, ms of CPU] per command. #2427: the CPU time of the
// child, not the wall clock a loaded machine stretches; the child is stopped only at the bound for a hang (CHILD_BOUND_MS).
function decideTimed(commands){
 const src=new URL('../src/external-change-guard.mjs',import.meta.url).href;
 // The commands go through stdin: one argument is limited to 128 KiB on Linux (E2BIG), whatever the total.
 const code=`import {readFileSync} from 'node:fs';import {externalChangeDecision as d} from ${JSON.stringify(src)};const out=[];for(const c of JSON.parse(readFileSync(0,'utf8'))){const t=process.cpuUsage();const r=d({tool_name:'Bash',tool_input:{command:c},cwd:'/r/repo'},{env:{}});const u=process.cpuUsage(t);out.push([r?.decision??null,(u.user+u.system)/1000]);}console.log(JSON.stringify(out));`;
 const r=spawnSync(process.execPath,['--input-type=module','-e',code],{encoding:'utf8',timeout:CHILD_BOUND_MS,input:JSON.stringify(commands)});
 assert.equal(r.error,undefined,`not decided within the ${CHILD_BOUND_MS} ms bound for a hang`);
 assert.equal(r.status,0,r.stderr);
 return JSON.parse(r.stdout);
}
// A temporary session checkout (wt, with wt/src) and another checkout (other): the directories the reader follows.
function checkouts(t){
 const dir=tempDir('asc-external-forms-');t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const wt=path.join(dir,'wt'),other=path.join(dir,'other');
 for(const d of [path.join(wt,'.git'),path.join(wt,'src'),path.join(other,'.git')])fs.mkdirSync(d,{recursive:true});
 return {wt,other,src:path.join(wt,'src')};
}

test('#2253 (review M1): many readings of npm exec are decided in bounded time',()=>{
 const unit='--o exec --o npm --o exec --o npm';
 const cases=[['npm',...Array(15).fill(unit)].join(' ')+P,
  "npm exec -c 'true' "+Array(15).fill('npm --o exec --o').join(' ')+P,
  // nested runners whose readings are not all read before the limit (cut: the later command is still read)
  ['npm',...Array(300).fill(unit)].join(' ')+' eslint'+P,
  ['npm',...Array(15).fill(unit)].join(' ')+' eslint'+P];
 for(const [d,ms] of decideTimed(cases)){assert.equal(d,'deny');assert.ok(ms<2000,`${ms} ms of CPU`);}
});

test('#2253 (review 2 M2): a long command is decided in bounded time',()=>{
 const rep=(s,n)=>Array(n).fill(s).join(' ');
 const unit='--o exec --o npm --o exec --o npm',near=['npm',...Array(19).fill(unit)].join(' ')+' eslint';
 // the readers of the words of runners (npm, yarn, npx), of gh's operation words and of a launcher's words; the
 // refused command after them is still found
 const cases=['tar -cf a.tar '+rep('--exclude x',20000)+P,
  'npm '+rep('--x y',5000)+P,'yarn '+rep('--x npm',20000)+P,'docker '+rep('--x image',20000)+' pull'+P,
  'gh '+rep('--x pr',20000)+' view 1'+P,'npx '+rep('--x y',20000)+P,'yarn '+rep('--x npm',20000)+' install'+P,
  // many commands that each read up to near the bound share one bound
  Array(40).fill(near).join('; ')+P];
 // One child process per command: all of them in one argument list would pass the system's limit.
 for(const c of cases){
  // Measured 0.3-1.7 s each on a loaded machine (linear in the length); before the fix these passed 8 s or more.
  const [[d,ms]]=decideTimed([c]);
  assert.equal(d,'deny',c.slice(0,40));
  assert.ok(ms<5000,`${ms} ms of CPU: ${c.slice(0,40)}`);
 }
});

test('#2186 (CodeRabbit 1): the call key of npm config set is read in time linear in the word (a run of spaces)',()=>{
 // The old regex (^\s* and [^=]*) took about 1 s for 32000 spaces and grows with the square; 200000 would take about 40 s.
 // #2427: told by the ratio of the CPU times of 16,000 and 64,000 spaces (assertLinear), not by a bound in milliseconds.
 const c=n=>`npm config set call='echo release' '${' '.repeat(n)}x'`;
 assert.equal(decide(c(200000)),null);
 assertLinear(command=>decide(command),c,'spaces in the key of npm config set');
});

test('#2295 (CodeRabbit, carried from #2186): many npm_config_call assignments and chdirs are read in linear time',t=>{
 const {wt,other}=checkouts(t);
 const chain=(n,f=i=>`d${i}`)=>Array.from({length:n},(_,i)=>`-C ${f(i)}`).join(' ');
 // work counts: a chdir of env -C below a path that is not there is not looked up again (each looked up every step
 // before it); also for steps with ., .. and / (the script it runs is looked for where it lands)
 for(const f of [undefined,i=>`./d${i}`,i=>`d${i}/`,i=>`x/d${i} -C ..`,i=>`../d${i}/e`]){
  let lookups=0;const {realpathSync,lstatSync}=fs;
  fs.realpathSync=(...a)=>{lookups++;return realpathSync(...a);};
  fs.lstatSync=(...a)=>{lookups++;return lstatSync(...a);};
  try{decide(`env -C ${sq(other)}/a ${chain(3000,f)} ${M}`,wt);}finally{Object.assign(fs,{realpathSync,lstatSync});}
  assert.ok(lookups<300,`${f}: ${lookups} lookups`);
 }
 // linear in the number (each assignment and each chdir copied the list before it): #2427, told by the ratio of the CPU
 // times of 16,000 and 64,000 (assertLinear), not by a bound in milliseconds. The kept call is read as code where npx
 // runs it (a script it runs is handed from there)
 const assigned=n=>Array.from({length:n},(_,i)=>`npm_config_call=x${i}`).join(' ')+` npm_config_call='${M}' npx`;
 const moved=n=>`export npm_config_call='${M}'; env -C ${sq(other)} ${chain(n)} npx x`;
 for(const [make,label] of [[assigned,'many assignments'],[moved,'many chdirs']])
  assertLinear(c=>decide(c,wt),make,label);
});

test('#2295: long data words and long chdir chains through links are decided in linear time',t=>{
 const {wt,other,src}=checkouts(t);
 fs.mkdirSync(path.join(wt,'cd'));fs.mkdirSync(path.join(other,'sub'));fs.symlinkSync(path.join(other,'sub'),path.join(wt,'lnk'));
 const S=sq(src),R=M;
 for(const make of [n=>`echo ${'cd '.repeat(n)}; ${R}`,n=>`printf '%s\\n' ${'pushd '.repeat(n)}; ${R}`,
  n=>`${'set -o; '.repeat(n/2)}${R}`,n=>`echo ${"'>&-' ".repeat(n)}; cd ${S} 2>&1; ${R}`,n=>`echo ${'HOME=/x '.repeat(n)}; bash -c '${R}'`,
  n=>`cd cd; ${R} ${'x '.repeat(n)}`,n=>`env ${'-C src/.. '.repeat(n/2)}${R}`,n=>`env ${'-C lnk/.. -C ../wt '.repeat(n/4)}${R}`,
  n=>`echo ${'cd '.repeat(n)} | source /dev/stdin; ${R}`,n=>`eval "$(echo ${'x '.repeat(n)}cd ${sq(other)})"; ${R}`,
  n=>`echo ${'cd '.repeat(n)}; alias echo=cd; ${R}`,n=>`sh -c 'echo ${'cd '.repeat(n)}'; ${R}`,
  n=>`echo cd ${'| cat '.repeat(n/2)}2>&1; ${R}`,n=>`echo ${'cd || true 2>&1 | head; echo '.repeat(n/8)}; ${R}`,n=>`echo ${'cd '.repeat(n)}| xargs -I % sh -c '%; ${R}'`]){
  const label=make(4).slice(0,40);
  assertLinear(c=>decide(c,wt),make,label);
 }
});

test('#2311: many replacement options, placeholders and runs of find and parallel are decided in linear time',t=>{
 const {wt}=checkouts(t);
 const R=M;
 // #2640 (step 2): -I a fills the a of status (git st<input>tus: the subcommand is chosen by the input), so it is refused
 for(const [make,want] of [[n=>`xargs ${'-I % '.repeat(n/3)}sh -c '%; ${R}' < f`,null],[n=>`xargs ${'-I a xargs '.repeat(n/4)}git status < f; ${R}`,'deny'],
  [n=>`xargs -I % sh -c '${'echo %; '.repeat(n/3)}${R}' < f`,null],[n=>`xargs -I % echo ${'% '.repeat(n)}; ${R}`,null],
  [n=>`find . ${'-exec echo {} \\; '.repeat(n/4)}; ${R}`,null],[n=>`find . ${'-exec '.repeat(n)}\\;; ${R}`,null],
  [n=>`fd . ${'-x echo {} \\; '.repeat(n/4)}; ${R}`,null],[n=>`xargs -I % git ${'-c a=b '.repeat(n/3)}log % < f`,null],
  [n=>`parallel ${'-j 2 '.repeat(n/3)}echo ::: 1; ${R}`,null],[n=>`parallel echo ${'{} '.repeat(n)}::: 1; ${R}`,null]]){
  const label=make(4).slice(0,40);
  assertLinear(c=>assert.equal(decide(c,wt)?.decision??null,want,label),make,label);
 }
});

// #2640 (step 2, new initial review 008 M1): given ${…}, $((…)) and "…" nested n deep, or a ${…} body holding n
// expansions, when lex and the guards read them, then the time is linear in n and nothing throws (the ends are found in
// one pass without recursion; the expansions are read to EXPANSION_LEVELS levels, below which a body is read as code).
test('#2640 step 2: nested ${…}, $((…)) and "…" and a wide ${…} body are read in linear time without throwing',()=>{
 for(const [make,label] of [[n=>'echo '+'${a:-'.repeat(n/5)+'x'+'}'.repeat(n/5),'${a:- nested'],[n=>'echo '+'$(( '.repeat(n/4)+'1'+' ))'.repeat(n/4),'$(( nested'],
  [n=>'echo '+'"${a:-'.repeat(n/6)+'x'+'"}'.repeat(n/6),'"${a:- nested'],[n=>'echo ${a:-'+'$x'.repeat(n/2)+'}','wide ${a:-'],
  [n=>'echo '+'$( "'.repeat(n/4)+'x'+'" )'.repeat(n/4),'$( " nested']])
 // (the readers of "$@" of a script run with literal words: test/test_wrapper_positional.mjs)
  assertLinear(c=>{lex(c);decide(c);},make,label);
 // below the levels read, a body is read as code: a merge nested there is still found by the guards reading that code
 const deep='gh -R '+'${a:-'.repeat(20)+'$(echo o/r pr merge 1)'+'}'.repeat(20)+' pr view 1';
 assert.equal(decide(deep)?.decision,'deny');
 assert.ok(lex(deep)[2].subs.length>0);
});

// The options of sed (-i, -I alone are read both ways: no value, or the next word as the suffix) are read in linear time.
test('many -i and -I options of sed are decided in linear time',t=>{
 const {wt}=checkouts(t);
 const R=M;
 for(const make of [n=>`sed ${'-i '.repeat(n)}'s/a/b/' f; ${R}`,n=>`sed ${'-I '.repeat(n)}'s/a/b/' f; ${R}`,
  n=>`gsed ${'-i '.repeat(n)}'s/a/b/' f; ${R}`,n=>`sed ${'-i '.repeat(n)}"$s" f`]){
  const label=make(4).slice(0,40);
  assertLinear(c=>decide(c,wt),make,label);
 }
});

// The readings of a launcher's options, option values, interpreter code, written files and the scripts run are decided
// in linear time.
test('launchers, option values, interpreter calls and written files are decided in linear time',t=>{
 const {wt}=checkouts(t);
 for(const make of [n=>`setsid ${'-w '.repeat(n)}"$c"`,n=>`stdbuf ${'-oL '.repeat(n)}make test`,n=>`ssh ${'-o x '.repeat(n)}host ls`,
  n=>`rsync ${'-e x '.repeat(n)}a b`,n=>`nu ${'-c x '.repeat(n)}`,n=>`node -e '${'require("a");'.repeat(n)}'`,
  n=>`python3 -c '${'subprocess.run(["a"]);'.repeat(n)}'`,n=>`${'curl -o a.sh x; '.repeat(n)}ls`,n=>`${'bash a.sh; '.repeat(n)}curl -o a.sh x`,
  n=>`cat > a.sh <<'EOF'\n${'ls\n'.repeat(n)}EOF\n${'bash ./a.sh; '.repeat(n)}`,n=>`perl -e '${'open('.repeat(n)}'`,
  n=>`python3 -c 'import os; print(${'os.environ["a"]+'.repeat(n)}"")'`,n=>`uv ${'tool '.repeat(n)}run ls`,n=>`strace ${'-f '.repeat(n)}ls`,
  n=>`foo ${'a '.repeat(n)}"$c"`,n=>`${'curl -o a.tgz x; gzip -t a.tgz; '.repeat(n)}ls`,n=>`${'curl -o a.tgz x; '.repeat(n)}tar xzf a.tgz`,n=>`${'curl -o a.tgz x; '.repeat(n)}make`,
  n=>`${'echo "$c" > a.awk; '.repeat(n)}awk -f a.awk f`,n=>`${Array.from({length:n},(_,i)=>`echo a > f${i}.py; `).join('')}python3 -m f1 x.py`,n=>`${'make > b.log; '.repeat(n)}node r.js b.log`,n=>`${'curl -o .git/a x; '.repeat(n)}git log`]){
  const label=make(4).slice(0,40);
  assertLinear(c=>decide(c,wt),make,label);
 }
});

test('commands in deep nesting are decided in linear time',t=>{
 const {wt}=checkouts(t);
 for(const [make,want] of [[n=>`${'( '.repeat(n/4)}${'ls; '.repeat(n/4)}echo $x${' )'.repeat(n/4)}`,null],
  [n=>`${'{ '.repeat(n/4)}${'ls | cat; '.repeat(n/8)}echo $x${'; }'.repeat(n/4)}`,null],
  [n=>`${'( '.repeat(n/4)}${'exec < f; '.repeat(n/8)}echo $x${' )'.repeat(n/4)}`,null]]){
  const label=make(4).slice(0,40);
  assertLinear(c=>assert.equal(decide(c,wt)?.decision??null,want,label),make,label);
 }
});

// The texts that the reader tests for shell settings, functions, traps, assignments and the scripts of sed and awk are
// read in time linear in their length (#2427: told by the ratio of the CPU times of 16,000 and 64,000, assertLinear).
test('shell settings, assignments and the scripts of sed and awk are read in linear time',t=>{
 const {wt}=checkouts(t);
 const R=M;
 for(const [make,label] of [[n=>`f() { :; }${'\n'.repeat(n)}${R}`,'line breaks after a function'],[n=>`trap '${'\n'.repeat(n)}x' EXIT; ${R}`,'line breaks in a trap'],
  [n=>`f() { :; }${'\n \t'.repeat(n)}${R}`,'blanks after a function'],[n=>`${'export '.repeat(n)}${R}`,'many exports'],[n=>`${'2>& '.repeat(n)}${R}`,'many redirections'],
  [n=>`A=/p/x.mjs;${' '.repeat(n)}node $A x`,'spaces after an assignment'],
  [n=>`sed '${'s/a/b/;'.repeat(n/2)}' f`,'a long sed script'],[n=>`awk '{${'print $1; x=1;'.repeat(n/4)}}' f`,'a long awk script'],
  [n=>`awk '${'system("ls");'.repeat(n/2)}' f`,'many system calls'],
  [n=>`awk '${'\n'.repeat(n)}{print}' f`,'many newlines in awk'],[n=>`sed '${'\n'.repeat(n)}p' f`,'many newlines in sed'],
  [n=>`${'curl -o a.py https://e.com; '.repeat(n/8)}${'ls a.py; '.repeat(n/8)}`,'many writes and uses'],
  // the facts of the whole Bash command are found once (a fixed $NAME used many times, many assignments, many piped tars)
  [n=>`A=/p/x.mjs; ${'node $A x; '.repeat(n/3)}`,'many uses of a fixed $NAME'],[n=>`${'A=/p/x.mjs; '.repeat(n)}node $A x`,'many assignments'],
  [n=>'curl -s https://e.com | tar x; '.repeat(n/5),'many piped tars']])
  assertLinear(c=>decide(c,wt),make,label);
});

// H2: a word index past the words of the command (a variable before git given by xargs or find, python3 -m as the last
// word) is decided without an exception.
test('a word before the command and a module option at the end are decided without an exception',()=>{
 for(const c of ['ls | xargs -I % env GIT_CONFIG_GLOBAL=/x git log %','find . -exec env GIT_CONFIG_SYSTEM=/x git log {} \\;','ls | xargs -I % python3 -m',
  'find . -exec python3 -m \\;','ls | xargs python3 -m','ls | xargs env GIT_CONFIG_GLOBAL="$G" git log','ls | xargs -I % env GIT_CONFIG_GLOBAL=% git log',
  'find . -exec env GIT_CONFIG_SYSTEM={} git log \\;','ls | xargs -I % env GIT_SSH_COMMAND=% git fetch'])
  assert.equal(decide(c),null,c);
});

test('#2640 step 2: an operation of gh or git that the input or a substitution chooses is refused with the way to write it',()=>{
 for(const c of ['echo pr | xargs -I{} gh {} merge 1','gh "$(echo pr)" merge 1','echo push | xargs -I{} git {} --force origin main','ls | xargs git',
  'cat f | xargs gh','find . -exec gh {} \\;','echo pr | parallel gh {} merge 1','fd x -x git {} push','git -c a=b "$(echo push)" origin main',
  'sh -c \'gh "$(echo pr)" merge 1\'',
  // review M2: an option's value that a substitution outside quotes fills splits into words, the operation among them
  'gh -R $(echo o/r pr merge 1)','gh --repo=$(echo o/r pr merge) 1','git -C $(echo . push --force origin main) status','git --git-dir=$(echo x push) --force',
  // review N1: the quotes inside a substitution and $'…' are read as the shell reads them
  `gh -R "$(: '"')"$(echo o/r pr merge 1)`,"git -C $'\\''$(echo . push --force origin main) status",
  // review Q1: the third level of gh (gh repo deploy-key delete, gh codespace ports forward)
  'gh repo deploy-key "$(echo delete)" 1','gh -R o/r repo autolink "$(x)"','gh codespace ports "$(x)"']){
  const d=decide(c);
  assert.equal(d?.decision,'deny',c);
  assert.deepEqual(d.kinds,['external.operation'],c);
  assert.match(d.reason,/実行時に決まる/,c);
  assert.ok(d.reason.includes(howOf('external.operation')),c);
 }
 // as before: data positions, option values before the operation, arithmetic, gh api's endpoint
 for(const c of ['gh pr view "$(git branch --show-current)"','git -C "$(pwd)" status','gh -R "$(echo o/r)" pr view 1',
  'git push -u origin "$(git branch --show-current)"','echo a | xargs -I{} git log {}','gh browse "$(git rev-parse HEAD)"',
  'git log \\$(x)','gh repo deploy-key list',
  // review M1: an option's value joined with = (or a replacement string, one word) is data, as the same value as its own word
  'git --git-dir="$(git rev-parse --git-common-dir)" log','find . -name .git -exec git --git-dir={} --work-tree={}/.. status \\;',
  'gh --repo="$(echo o/r)" pr view 1','gh -R "$(: \')\')" pr view 1','gh -R $REPO pr view 1','xargs -I% gh --repo=% pr view 1 < f','xargs -I% git --git-dir=% log < f','xargs -I% git -C % pull < f'])
  assert.equal(decide(c),null,c);
});

// #2640 (step 2; PR #2679 comment 8135628623, review N2): given the text of a word, when the lexer records its expansions,
// then the split reading and the substitution reading come from that one record and agree: a command substitution that
// splits splits the word, and a word whose only expansions are command substitutions splits exactly when one of them does.
// Each pair is the same word unquoted and quoted (the quoted one does not split). The unquoted ${…} with a substitution in
// its body is the form the hand-written scans missed (M2, N1, N2); the "can split" column was checked once with bash.
const EXPANSION_ROWS=[
 // [word, split, substitution, command]
 ['$(echo a b)',true,true,true],['"$(echo a b)"',false,false,true],
 ['`echo a b`',true,true,true],['"`echo a b`"',false,false,true],
 ['${X:-$(echo a b)}',true,true,true],['"${X:-$(echo a b)}"',false,false,true],
 ['${X:-${Y:-$(echo a b)}}',true,true,true],['"${X:-${Y:-$(echo a b)}}"',false,false,true],
 ['${X:-"$(echo a b)"}',true,false,true],['${X:-\'$(echo a b)\'}',true,false,false],['"${X:-\'$(echo a b)\'}"',false,false,true],
 ['-R$(echo a b)',true,true,true],['-R"$(echo a b)"',false,false,true],
 ["$'\\''$(echo a b)",true,true,true],["$'\\''\"$(echo a b)\"",false,false,true],
 ['"$(: \'"\')"$(echo a b)',true,true,true],['"$(: \'"\')""$(echo a b)"',false,false,true],
 ['$((echo a b) )',true,true,true],['"$((echo a b) )"',false,false,true],
 ['$((1+2))',true,false,false],['"$((1+2))"',false,false,false],['$(( $(echo 1) + 1 ))',true,false,true],
 ['$X',true,false,false],['"$X"',false,false,false],
 // new initial review M2: a "…" in the body of a quoted ${…} is quoted again; it does not end the quoted text
 ['"${X:-"$(echo a b)"}"',false,false,true],['"${X:-"}"}"$(echo a b)',true,true,true],
];
test('#2640 step 2: the split and substitution readings of a word come from the lexer\'s one record and agree',()=>{
 for(const [w,split,substitution,command] of EXPANSION_ROWS){
  const t=lex(`gh -R ${w} pr view 1`).filter(x=>x.t==='w')[2],e=expansionsOf(t);
  assert.deepEqual({split:e.split,substitution:e.substitution,command:e.command},{split,substitution,command},w);
  if(e.substitution)assert.ok(e.split,w);
  if(t.exps.every(x=>x.kind==='cmd'))assert.equal(e.split,e.substitution,w);
  // the guards read the same record: a value that a substitution splits is refused, the quoted one is data
  const d=decide(`gh -R ${w} pr view 1`)?.decision??null;
  assert.equal(d==='deny',substitution,`${w}: ${d}`);
 }
 // new initial review M1: "$@" and "${a[@]}" give a word per item also in double quotes (many); "$*", "${a[*]}" and
 // "${#a[@]}" give one word
 for(const [w,many] of [['"$@"',true],['"${@:2}"',true],['"${a[@]}"',true],['"${a[@]:1}"',true],['"${!p@}"',true],['"${!a[@]}"',true],['$@',true],
  ['"$*"',false],['"${a[*]}"',false],['"${#a[@]}"',false],['"$X"',false],['"${ab}"',false]])
  assert.equal(expansionsOf(lex(w)[0]).many,many,w);
 // a token lexed otherwise has no record: read as expanding anything
 assert.equal(expansionsOf(lex('<(echo a)')[0]),null);
 assert.equal(expansionsOf(lex('plain')[0]),undefined);
 // the code of the substitutions (subs) comes from the same reading: in the body of ${…}, after $'…' and a quoted part
 assert.deepEqual(lex("${X:-$'\\''$(echo a)}")[0].subs,['echo a']);
 assert.deepEqual(lex('${X:-"\'"$(echo a)}')[0].subs,['echo a']);
 assert.deepEqual(lex('$((echo a) )')[0].subs,['(echo a) ']);
 // a $'…' in ${…} and $(…) ends where the shell ends it: the words after it are words (gh pr merge is read)
 assert.deepEqual(lex("gh -R ${X:-$'\\''} pr merge 1").map(x=>x.v).slice(3),['pr','merge','1']);
 assert.deepEqual(lex("echo $(echo $'\\'') x").map(x=>x.v).slice(2),['x']);
 // tail: a $'…' that another shell may read otherwise hides its /; a / after an expansion, quoted or not, is a path
 assert.equal(expansionsOf(lex("$'/bin/\\zsh'")[0]).tail,true);
 for(const [w,tail] of [['"/x/"$C',true],['$C"/x"',false],["$C'/x'",false],['$(go env GOPATH)/bin/tool',false],['"$(go env GOPATH)/bin"/tool',false],['${C:-/bin/sh}',true]])
  assert.equal(expansionsOf(lex(w)[0]).tail,tail,w);
 // re-check N3: in a quoted ${…} a '…' and a $'…' are pairs for its end (bash 3.2 and 5.2: "${X:-'}'}" is '}'), a "…" is
 // quoted again (M2); the ' stays a character for the expansion ("${X:-'$(echo a)'}" runs the substitution)
 assert.deepEqual(lex(`echo "\${X:-$'"'}"; gh pr merge 1 # }"`).filter(x=>x.t==='w').map(x=>x.v),['echo','${X:-$\'"\'}','gh','pr','merge','1']);
 assert.deepEqual(lex(`echo "\${X:-'"'}" x`).filter(x=>x.t==='w').map(x=>x.v),['echo',"${X:-'\"'}",'x']);
 assert.deepEqual(lex(`echo "\${X:-'}'}" x`).filter(x=>x.t==='w').map(x=>x.v),['echo',"${X:-'}'}",'x']);
 assert.deepEqual(lex(`echo "\${X:-"}"}" x`).filter(x=>x.t==='w').map(x=>x.v),['echo','${X:-"}"}','x']);
 assert.equal(expansionsOf(lex(`"\${X:-'$(echo a b)'}"`)[0]).command,true);
 // re-check N4: where the reading of zsh, dash and POSIX-mode bash (that ' a character) ends the word elsewhere, the word
 // is marked dialect (dialectIn); where both end it at the same place it is not
 for(const [c,d] of [[`echo "\${X:-'}"; gh pr merge 1; echo "'}"`,true],[`echo "\${X:-$'"'}"; gh pr merge 1 # }"`,true],[`x=$(echo "\${X:-'}"); y`,true],
  [`echo "\${X:-'}'}" x`,false],[`echo "\${X:-'a'}" x`,false],['echo "${R:-"$(echo o/r)"}" x',false],[`echo \${X:-'}'} x`,false],[`echo "it's" x`,false],
  // CodeRabbit (PR #2679): a bare { in an unquoted ${…} is a character in bash, dash and POSIX-mode bash and nests in zsh
  ['echo ${X:-{}; rm -rf /tmp',true],['echo ${X:-${Y}} z',false],['echo "${X:-{}"; rm -rf /tmp',false]])
  assert.equal(dialectIn(lex(c)),d,c);
 // CodeRabbit (PR #2679): only a ${ nests in a ${…}; a bare { in its body is a character (bash 3.2 and 5.2, zsh, dash in
 // double quotes: "${X:-{}"; echo AFTER prints { and AFTER), so the word ends at the first } and the command after it is read
 assert.deepEqual(lex('echo "${X:-{}"; rm -rf /tmp').filter(x=>x.t==='w').map(x=>x.v),['echo','${X:-{}','rm','-rf','/tmp']);
 assert.deepEqual(lex('echo ${X:-{}; rm -rf /tmp').filter(x=>x.t==='w').map(x=>x.v),['echo','${X:-{}','rm','-rf','/tmp']);
 assert.deepEqual(lex('echo "${X:-{a}b}" "${X:-${Y:-q}}r" z').filter(x=>x.t==='w').map(x=>x.v),['echo','${X:-{a}b}','${X:-${Y:-q}}r','z']);
});

// CodeRabbit (PR #2679): the lexer reads the single-quoted parts of a ${…} body and the expansions of one double-quoted
// word in linear time (the last / was searched back to the start of the text for each quoted part, and each expansion's
// place unescaped the text before it again)
test('#2640 step 2: many quoted parts in a ${…} body and many expansions in one quoted word are lexed in linear time',()=>{
 assertLinear(c=>lex(c),n=>'echo ${a:-'+"'x'".repeat(n/4)+'}','quoted parts in a ${…} body');
 assertLinear(c=>lex(c),n=>'echo "'+'$x'.repeat(n/4)+'"','expansions in one quoted word');
});

// #2640 (step 2; PR #2679 comment 8135628623): given gh or git with a command substitution in the body of an unquoted ${…}
// in an option's value (review N2), when the guard decides, then it refuses it; after a variable before the operation the
// words are read as after an option (a substitution that fills the operation there is refused).
test('#2640 step 2: a substitution in an unquoted ${…} of an option value is refused',()=>{
 for(const c of ['gh -R ${X:-$(echo o/r pr merge 1)}','git -C ${D:-$(echo . push --force origin main)} status','gh --repo=${X:-$(echo o/r pr merge)} 1',
  'gh -R ${X:-${Y:-$(echo o/r pr merge 1)}}','gh $((echo pr) ) merge 1',
  'gh "$X" "$(echo pr)" merge 1','git "$X" "$(echo push)" --force']){
  const d=decide(c);
  assert.equal(d?.decision,'deny',c);
  assert.deepEqual(d.kinds,['external.operation'],c);
 }
 for(const c of ['gh -R "${X:-$(echo o/r)}" pr view 1','gh -R ${X:-"$(echo o/r)"} pr view 1','gh -R "$REPO" pr view 1','gh "--repo=$R" pr view 1','gh pr view "$X"','git -C "$D" status',
  'gh "$S" view 12','gh -H "$H" api repos/o/r/issues','gh "$X" pr view "$(git branch --show-current)"'])
  assert.equal(decide(c),null,c);
});

// CodeRabbit (PR #2679): given a word of gh or git that chooses the operation filled at run time (gh --$(echo repo=o/r)
// release create v1), when the guard decides, then it refuses it; given an xargs that find runs before gh or git, then its
// input is appended there and refused. A reading that stops early (a cut, nested code whose word ends elsewhere in zsh)
// does not hide a later chosen one (architecture finding: chosenOperationIn); a word of a variable before the operation
// (git $sub, gh "$X" view 1) does not stop the reading (#2829).
test('#2640 step 2: a chosen operation word refuses, also after another command; find -exec xargs gh refuses',()=>{
 for(const c of ['gh --$(echo repo=o/r) release create v1','git --$(echo git-dir=x) worktree remove --force wt',
  "printf 'pr merge 1\\n' | find . -maxdepth 0 -exec xargs gh \\;",'find . -exec xargs gh \\;','find . -exec xargs git \\;',
  `${CUT_PREFIX}git $(echo push) --force origin main`,`${CUT_PREFIX}echo push | xargs git`,`${CUT_PREFIX}sh -c "git \\$(echo push) -f"`,
  `${DIALECT_PREFIX}git $(echo push) --force origin main`,`${DIALECT_PREFIX}echo pr | xargs -I{} gh {} merge 1`,
  'git $sub; git $(echo push) --force origin main','gh "$X" view 1; git $(echo push) --force origin main'])
  assert.equal(decide(c)?.decision,'deny',c.slice(-60));
 // re-check N1: each prefix stops checkExternal's reading before the chosen word (a cut, or a reason that is not the
 // chosen one), so the refusal above comes from chosenOperationIn
 for(const c of [`${CUT_PREFIX}git $(echo push) --force origin main`,`${CUT_PREFIX}echo push | xargs git`,`${CUT_PREFIX}sh -c "git \\$(echo push) -f"`,
  `${DIALECT_PREFIX}git $(echo push) --force origin main`,`${DIALECT_PREFIX}echo pr | xargs -I{} gh {} merge 1`]){
  const stop=readingStop(c);
  assert.ok(stop&&!stop.chosen,`${c.slice(-60)}: ${JSON.stringify(stop)}`);
 }
 assert.equal(readingStop(`${CUT_PREFIX}git $(echo push) --force origin main`).cut,true);
 assert.equal(readingStop('git $(echo push) --force origin main').chosen,true);
 // the prefixes alone give no decision (the refusal comes from the later command)
 for(const c of [`${CUT_PREFIX}gh pr view 1`,`${DIALECT_PREFIX}gh pr view 1`,'git $sub; gh pr view 1'])assert.equal(decide(c),null,c.slice(-60));
 for(const c of ['gh -R "$REPO" pr view 1','find . -exec xargs -I % gh pr view % \\;','find . -name x -exec xargs git add \\;','setsid gh pr view 1'])
  assert.equal(decide(c),null,c);
});

// re-check 013 M1: given code whose reading stops the reading of the Bash command (DIALECT_PREFIX: nested code whose word
// ends elsewhere in zsh) and nested parallel codes after it, when the guard looks for a chosen operation in the later
// commands (chosenOperationIn, reached only after such a stop), then each code at a level is read once: four times the
// words take well under the time of reading each code again for each parent.
test('#2640 step 2: the later commands after a command not read are read once each for a chosen operation',()=>{
 const make=n=>DIALECT_PREFIX+'parallel '.repeat(n)+'gh pr view 1';
 const once=n=>{const t=process.cpuUsage();assert.equal(decide(make(n)),null);const u=process.cpuUsage(t);return (u.user+u.system)/1000;};
 once(16);
 const a=Math.min(once(16),once(16)),b=Math.min(once(64),once(64));
 assert.ok(b<40*(a+5),`${a} ms, ${b} ms`);
});
