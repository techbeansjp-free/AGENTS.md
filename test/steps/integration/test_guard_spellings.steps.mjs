// Moved 1:1 from test/test_guard_spellings.mjs by scripts/bdd-codemod.mjs; the feature is test/features/integration/test_guard_spellings.feature.
/**
 * #2295: the delete guard (src/delete-guard.mjs) and the merge guard (src/merge-guard.mjs) decide from the lexed words, so
 * a command word split by quotes or backslashes (r'm', r\m, "rm", $'rm', a line continuation, a path, a wrapper named by
 * its path) gets the decision of the plain spelling; words that are only data (an echo or grep string, a here-document, a
 * comment, a file name) still pass. bash and zsh run each spelling as the same command (checked with a harmless command;
 * recorded in the PR). The text tests before lexing are linear in the length of the command.
 */
import {Then,nodeTest} from '../../support/node-test.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {deleteDecision} from '../../../src/delete-guard.mjs';
import {mergeDecision,submitGuidance,grantGuidance,stepGuidance} from '../../../src/merge-guard.mjs';
import {preToolUse} from '../../../src/edit-context.mjs';
import {printData} from '../../../src/bash-writes.mjs';
import {spawnSync} from 'node:child_process';
import {tempDir} from '../../helpers/temp-dir.mjs';
import {passedEvidence} from '../../helpers/merge-evidence.mjs';
import {assertLinear} from '../../helpers/linear-time.mjs';
import {BREAKS_DATA} from '../../helpers/print-data-forms.mjs';

// The inputs of the linear-time test of the rm in shell code, by their number of words.
const LINEAR_RM={
 entry:n=>`find . -exec sh -c '${'rm '.repeat(n)}' \\;`,nested:n=>`find . -exec sh -c 'sh -c ${'r\\m\\ '.repeat(n)}' \\;`,
 xargs:n=>`ls | xargs sh -c '${'rm x '.repeat(n)}'`,parts:n=>`find . -exec sh -c 'sh -c ${'r\\m\\ x\\;\\ '.repeat(n)}' \\;`,
};

const REPO='/r/repo',H='0123456789abcdef0123456789abcdef01234567';
// #2314: a passed merge-check of PR 1 at H, so a bound merge also passes the evidence check of the hook.
const options={home:'/Users/u',projectDir:null,tempDirs:['/var/folders/qc/sqx/T'],roots:[REPO],env:{ASC_MERGE_GUARD:'1'},evidenceDir:passedEvidence([[1,H]])};
const call=command=>({cwd:REPO,tool_name:'Bash',tool_input:{command}});
const del=c=>deleteDecision(call(c),options)?.decision??'pass';
const merge=c=>mergeDecision(call(c),{env:{ASC_MERGE_GUARD:'1'}})?.decision??'pass';
const GUARDS={delete:del,merge};

// The spellings of one command word w that bash and zsh run as w (the top level of a Bash command).
const SPELLINGS={
 plain:w=>w,
 single:w=>`${w[0]}'${w.slice(1)}'`,
 backslash:w=>`${w[0]}\\${w.slice(1)}`,
 double:w=>`"${w}"`,
 partDouble:w=>`${w[0]}"${w.slice(1)}"`,
 dollarSingle:w=>`$'${w}'`,
 emptyQuotes:w=>`${w}''`,
 continuation:w=>`${w[0]}\\\n${w.slice(1)}`,
};
// [guard, template of the spelled word s, the decision of the plain spelling]
const TEMPLATES=[
 ['delete',s=>`${s('rm')} -rf ~`,'deny'],
 ['delete',s=>`${s('rm')} -rf ${REPO}/build`,'pass'],
 ['delete',s=>`${s('rm')} -f ~/x`,'pass'],
 ['delete',s=>`/bin/${s('rm')} -rf ~`,'deny'],
 ['delete',s=>`sudo ${s('rm')} -rf ~`,'deny'],
 ['delete',s=>`${s('find')} ~ -delete`,'deny'],
 ['delete',s=>`${s('find')} . -name x -print`,'pass'],
 // #2681 (PR #2869 comment 8298161721): the command of find -exec is not read, in every spelling
 ['delete',s=>`find . -exec ${s('rm')} -rf {} +`,'pass'],
 // #2681: the targets that xargs gives are not read, so these pass in every spelling
 ['delete',s=>`ls | ${s('xargs')} rm -rf`,'pass'],
 ['delete',s=>`ls | xargs ${s('rm')} -rf`,'pass'],
 ['delete',s=>`ls | ${s('xargs')} echo`,'pass'],
 ['delete',s=>`cd /tmp/w && ${s('rm')} -rf x; ${s('echo')} done`,'pass'],
 ['merge',s=>`${s('gh')} pr merge 1`,'deny'],
 ['merge',s=>`gh pr ${s('merge')} 1`,'deny'],
 ['merge',s=>`${s('gh')} pr ${s('merge')} 1 --merge`,'deny'],
 ['merge',s=>`/usr/bin/${s('gh')} pr merge 1`,'deny'],
 ['merge',s=>`${s('gh')} pr merge 1 --match-head-commit ${H}`,'pass'],
 ['merge',s=>`${s('gh')} pr view 1`,'pass'],
 ['merge',s=>`gh pr ${s('view')} 1 --json mergeable`,'pass'],
 ['merge',s=>`env -C /w ${s('gh')} pr merge 1`,'deny'],
];

Then(...nodeTest('#2295 (property): each spelling of the command word gets the decision of the plain spelling',undefined,()=>{
 let n=0;
 for(const [guard,template,want] of TEMPLATES)for(const [name,s] of Object.entries(SPELLINGS)){
  const c=template(s);
  assert.equal(GUARDS[guard](c),want,`${guard} ${name}: ${JSON.stringify(c)}`);n++;
 }
 assert.equal(n,TEMPLATES.length*Object.keys(SPELLINGS).length);
},{mayskip:false}));

// The table of the cases (guard × spelling × decision). Nested code keeps the quoting of its own level.
const TABLE=[
 // the cases of the Issue
 ['delete',"r'm' -rf ~",'deny'],['delete','r\\m -rf ~','deny'],['merge',"g'h' pr merge 1",'deny'],['merge',"gh pr me'r'ge 1",'deny'],
 // a path, a quoted path, a wrapper named by its path (bash and zsh run it as the wrapper)
 ['delete',"/bin/r'm' -rf ~",'deny'],['delete','/usr/bin/env rm -rf ~','deny'],['delete','/usr/bin/sudo rm -rf ~','deny'],
 ['delete',"/usr/bin/env r'm' -rf ~",'deny'],['delete','/usr/bin/nice -n 5 rm -rf ~','deny'],['merge',"/usr/bin/g'h' pr merge 1",'deny'],
 ['merge',"/usr/bin/env g'h' pr merge 1",'deny'],
 // code that a shell or eval runs: the merge guard reads it at its own level of quoting; the delete guard does not
 // read it (#2681, PR #2869 comment 8298161721)
 ['delete',"sh -c \"r'm' -rf ~\"",'pass'],['delete',"bash -c 'r\"m\" -rf ~'",'pass'],['delete',"eval \"r'm' -rf ~\"",'pass'],
 ['delete',"echo $(r'm' -rf ~)",'pass'],['merge',"sh -c \"g'h' pr merge 1\"",'deny'],['merge',"eval \"gh pr me'r'ge 1\"",'deny'],
 // the shell code that find -exec or xargs runs is not read (#2681)
 ['delete',"find src -exec sh -c 'r\"m\" -rf \"$1\"' _ {} \\;",'pass'],['delete',"find . -exec sh -c 'r\"m\" -rf \"$1\"' _ {} \\;",'pass'],['delete',"ls | xargs sh -c 'r\\m -rf \"$@\"' _",'pass'],
 ['delete',"ls | xargs sh -c 'rm -rf \"$@\"' _",'pass'],
 // words that are only data: no new refusal
 ['delete','echo "rm -rf ~"','pass'],['delete',"echo 'r'm -rf ~",'pass'],['delete',"printf '%s\\n' r'm' -rf ~",'pass'],
 ['delete',"grep -r 'rm -rf' .",'pass'],['delete',"cat <<'E'\nr'm' -rf ~\nE",'pass'],['delete',"# r'm' -rf ~",'pass'],
 ['delete',"ls 'farm' -l",'pass'],['delete',"touch 'rm-file' && ls ./rm-file",'pass'],['delete',"git commit -m \"r'm' -rf ~\"",'pass'],
 ['delete',"ls | xargs sh -c 'echo r\\m -rf'",'pass'],['delete',"find . -exec sh -c 'echo \"r\\m\" -rf' \\;",'pass'],
 ['delete',"r'm' -f a.txt",'pass'],
 ['merge',"echo 'gh pr merge 1'",'pass'],['merge',"git commit -m \"g'h' pr merge 1\"",'pass'],['merge','gh pr view 1','pass'],
 ['merge',"g'h' pr view 1",'pass'],['merge',"gh pr view 1 --json 'mergeable'",'pass'],['merge',"cat <<'E'\ng'h' pr merge 1\nE",'pass'],
 ['merge',"# g'h' pr merge 1",'pass'],['merge',"grep -n 'gh pr merge' notes.md",'pass'],
 // too many readings of a wrapper's options: refused only where the command may merge (its words, or the text as before)
 ['merge',`env ${'--frob '.repeat(200)}echo 'a'`,'pass'],
 ['merge',`env ${'--frob '.repeat(200)}g'h' pr merge 1 --match-head-commit ${H}`,'deny'],
 ['merge',`env ${'--frob '.repeat(200)}echo x; gh pr merge 1 --match-head-commit ${H}`,'deny'],
 ['merge',`env ${'--frob '.repeat(200)}sh <<EOF\ng'h' pr merge 1 --match-head-commit ${H}\nEOF`,'deny'],
 ['merge',`env ${'--frob '.repeat(200)}sh <<< "g'h' pr merge 1 --match-head-commit ${H}"`,'deny'],
 ['merge',`env ${'--frob '.repeat(200)}sh <<'E'\necho 'gh is here'\nE`,'pass'],
 // ordinary commands with quotes: lexed now, still nothing to refuse
 ...[`awk '{print $1}' f`,`jq -r '.items[] | .name' f.json`,`python3 -c 'print(1)'`,`[[ -n "$x" ]] && echo "ok"`,`case "$x" in a) echo 'a';; esac`,
  `f() { echo "in f"; }; f`,`git log --format='%H %s' -n 3`,`sed -n '1,5p' f`].flatMap(c=>[['delete',c,'pass'],['merge',c,'pass']]),
];
Then(...nodeTest('#2295: the table of spellings and data words (delete and merge guards)',undefined,()=>{
 for(const [guard,c,want] of TABLE)assert.equal(GUARDS[guard](c),want,`${guard}: ${JSON.stringify(c)}`);
},{mayskip:false}));

// #2295 H1: a cd after a wrapper that may run it as a program (env runs /usr/bin/cd) does not surely move the shell, so the
// directory after it is not known, named by its path or not. A keyword written as is and builtin still move. #2681: a
// target in a directory not known is not read, so it passes; the witness is `rm -rf .` after `cd /tmp`, a root when the cd
// is read as a move (refused) and not known when it is not (passes).
Then(...nodeTest('#2295: a cd after a wrapper is not read as a move of the shell (relative deletions after it are refused)',undefined,()=>{
 const wrappers=['/usr/bin/env','env','env -i','env X=1','nohup','/usr/bin/nohup','/usr/bin/nice','nice -n 5','time','/usr/bin/time',
  'command','command -p','command -v','/usr/bin/command','timeout 5','/usr/bin/timeout 5','sudo','/usr/bin/sudo','doas','exec',
  '/usr/bin/builtin','./builtin','"if"',"'!'"];
 const notMoved=[...wrappers.flatMap(w=>[`${w} cd /tmp; rm -rf .`,`${w} cd /tmp && rm -rf .`,`${w} cd /tmp\nrm -rf .`,`${w} pushd /tmp; rm -rf .`]),
  '/usr/bin/cd /tmp; rm -rf .','./cd /tmp && rm -rf .','env cd; rm -rf .','\\{ cd /tmp; }; rm -rf .'];
 for(const c of notMoved)assert.equal(del(c),'pass',JSON.stringify(c));
 const moved=['cd /tmp; rm -rf .','builtin cd /tmp; rm -rf .',"'builtin' cd /tmp; rm -rf .",'cd /tmp && rm -rf .','X=1 cd /tmp; rm -rf .',
  'if cd /tmp; then rm -rf .; fi','! cd /tmp; rm -rf .','{ cd /tmp; rm -rf .; }','pushd /tmp; rm -rf .','while cd /tmp; do rm -rf .; break; done'];
 for(const c of moved)assert.equal(del(c),'deny',JSON.stringify(c));
 for(const c of ['cd /tmp/w; rm -rf x','builtin cd /tmp/w; rm -rf x'])assert.equal(del(c),'pass',JSON.stringify(c));
},{mayskip:false}));

// #2295 (carried from PR #2304, 4): zsh's precommand modifiers noglob, nocorrect and - run the next word as the command
// (bash has no such builtin and finds no command). The command after them is read; a cd after them is not read as a move.
Then(...nodeTest('#2295: noglob, nocorrect and - run the next word (rm, gh pr merge); a cd after them leaves the directory not known',undefined,()=>{
 for(const m of ['noglob','nocorrect','-']){
  // #2681: after the cd the directory is not known, so `rm -rf .` there is not read as /tmp and passes
  for(const [c,want] of [[`${m} rm -rf ~`,'deny'],[`${m} rm -rf ${REPO}/build`,'pass'],[`${m} cd /tmp; rm -rf .`,'pass'],
   [`${m} cd /tmp && rm -rf .`,'pass'],[`sudo ${m} rm -rf ~`,'deny'],[`${m} ls; rm -rf ${REPO}/build`,'pass']])
   assert.equal(del(c),want,c);
  for(const [c,want] of [[`${m} gh pr merge 1`,'deny'],[`${m} g'h' pr merge 1`,'deny'],
   [`${m} gh pr merge 1 --match-head-commit ${H}`,'pass'],[`${m} gh pr view 1`,'pass']])
   assert.equal(merge(c),want,c);
 }
 // a modifier as data, or a cd that surely moves the shell, stays as before
 for(const c of ['echo noglob rm -rf ~','cd /tmp/w; rm -rf x','builtin cd /tmp/w; rm -rf x'])assert.equal(del(c),'pass',c);
},{mayskip:false}));

// #2295 (carried from PR #2304, 2): below the code that find -exec or xargs gives a shell (the entry, whose text is tested as
// before), the arguments of echo and printf are data when their output goes nowhere that runs it (the Bash command has no
// pipe, redirection, substitution or parenthesis); every other command is tested in its words, so the rm that xargs, env
// or a pipe into a shell runs is still refused.
Then(...nodeTest('#2295: the code nested below find -exec and xargs shells is read by the words that run',undefined,()=>{
 const refused=["find . -exec sh -c 'sh -c ls\\|xargs\\ r\\m\\ -rf' \\;","find . -exec sh -c 'sh -c echo\\ r\\m\\ -rf\\ x\\|sh' \\;",
  "find . -exec sh -c 'sh -c echo\\ r\\m\\ -rf\\ x' \\; | sh","find . -exec sh -c 'sh -c printf\\ -v\\ c\\ r\\m\\ -rf' \\;",
  "find . -exec sh -c 'sh -c env\\ r\\m\\ -rf\\ x' \\;","find . -exec sh -c 'sh -c r\\m\\ -rf\\ x' \\;","find . -exec sh -c 'sh -c \\{\\ echo\\ r\\m\\ -rf\\ x\\;\\ \\}\\|sh' \\;",
  "find . -exec sh -c 'sh -c \"\\$(echo r\\m -rf x)\"' \\;","find . -exec sh -c 'sh -c echo\\ r\\m\\ -rf\\ x\\>f' \\;","find . -exec sh -c 'echo rm -rf' \\;",
  "ls | xargs sh -c 'sh -c echo\\ r\\m\\ -rf'",
  // the entry's words (xargs runs r"m"), only a bare echo prints (a wrapper's value, a path), and a redefined echo runs
  "find . -exec sh -c 'ls | xargs r\"m\" -rf' \\;","find . -exec sh -c 'time -o echo r\\m -rf x' \\;","find . -exec sh -c './echo r\\m -rf x' \\;",
  "alias echo=eval; find . -exec sh -c 'sh -c echo\\ r\\m\\ -rf\\ x' \\;","function echo { eval \"$@\"; }; find . -exec sh -c 'sh -c echo\\ r\\m\\ -rf\\ x' \\;",
  "find . -exec sh -c 'sh -c eval\\ r\\m\\ -rf\\ x' \\;","e'cho' () { eval \"$@\"; }; find . -exec sh -c 'sh -c echo\\ r\\m\\ -rf\\ x' \\;",
  // a redefinition however quoted, one that a child shell inherits, or a name that expands
  "al''ias echo=eval\nfind . -exec sh -c 'sh -c echo\\ r\\m\\ -rf\\ x' \\;","a\\lias echo=eval\nfind . -exec sh -c 'sh -c echo\\ r\\m\\ -rf\\ x' \\;",
  "h\"ash\" -p /bin/sh echo\nfind . -exec sh -c 'sh -c echo\\ r\\m\\ -rf\\ x' \\;","source f; find . -exec sh -c 'sh -c echo\\ r\\m\\ -rf\\ x' \\;",". f\nfind . -exec sh -c 'sh -c echo\\ r\\m\\ -rf\\ x' \\;",
  "if \".\" f; then find . -exec sh -c 'sh -c echo\\ r\\m\\ -rf\\ x' \\; ; fi",
  "export -f echo; find . -exec sh -c 'sh -c echo\\ r\\m\\ -rf\\ x' \\;","A=alias; $A echo=eval; find . -exec sh -c 'sh -c echo\\ r\\m\\ -rf\\ x' \\;",
  "find . -exec sh -c 'sh -c \"al'\"''\"'ias echo=eval\necho r\\m -rf x\"' \\;",
  // review H1: a redefinition in the nested code by brace expansion, and what a child shell reads before its code
  "find . -exec bash -c 'bash -c shopt\\ -s\\ expand_aliases\"\n\"{ali,}as\\ echo=env\"\n\"echo\\ r\\m\\ -rf\\ x' \\;",
  "BASH_ENV=f find . -exec bash -c 'bash -c echo\\ r\\m\\ -rf\\ x' \\;","ZDOTDIR=/x find . -exec zsh -c 'zsh -c echo\\ r\\m\\ -rf\\ x' \\;",
  "find . -exec env BASH_ENV=f bash -c 'bash -c echo\\ r\\m\\ -rf\\ x' \\;","find . -exec env -SBASH_ENV=f bash -c 'bash -c echo\\ r\\m\\ -rf\\ x' \\;",
  "find . -exec bash --rcfile f -ic 'bash -c echo\\ r\\m\\ -rf\\ x' \\;","find . -exec bash -c 'bash --rcfile f -ic echo\\ r\\m\\ -rf\\ x' \\;",
  "find . -exec bash -c 'bash -c -i echo\\ r\\m\\ -rf\\ x' \\;",
  // not the permitted form: a glob among find's words, a redirection
  "find . -name '*.x' -exec sh -c 'sh -c echo\\ r\\m\\ -rf' \\;","find . -exec sh -c 'sh -c echo\\ r\\m\\ -rf' \\; 2>/dev/null"];
 // #2681: the code that find -exec and xargs run is not read for its targets, so none of these is refused
 for(const c of refused)assert.equal(del(c),'pass',c);
 const nested="find . -exec sh -c 'sh -c echo\\ r\\m\\ -rf\\ x' \\;";
 assert.equal(del(nested),'pass');
 for(const b of BREAKS_DATA)assert.equal(del(`${b.replaceAll('X','env')}\n${nested}`),'pass',b);
 for(const c of ["find . -exec sh -c 'sh -c echo\\ r\\m\\ -rf' \\;","find . -exec sh -c 'sh -c printf\\ %s\\ r\\m\\ -rf' \\;",
  "find . -exec sh -c 'sh -c \"echo r\\m -rf; ls\"' \\;","find . -name x -exec sh -c 'sh -c echo\\ r\\m\\ --recursive' \\;",
  "find src -exec sh -c 'sh -c echo\\ r\\m\\ -rf' {} \\;"])
  assert.equal(del(c),'pass',c);
},{mayskip:false}));

// #2295 (carried from PR #2304, 1): the text test of the rm in shell code (RM_RECURSIVE) scans each part between separators
// once; it tried every rm to the end of its part (16,000 words about 2.7 to 5.7 s, 32,000 about 13 to 18 s before).
// Review M1: tested by the ratio of the CPU times of 16,000 and 64,000 words (assertLinear), not by a bound in milliseconds.
Then(...nodeTest('#2295: the rm in the code of find -exec and xargs shells is found in time linear in the code',undefined,()=>{
 for(const [label,make] of Object.entries(LINEAR_RM)){
  assert.equal(del(make(8)),'pass',label);
  assertLinear(c=>assert.equal(del(c),'pass'),make,label);
 }
 for(const n of [16000,32000]){
  // #2681: not read for its targets, so it passes
  assert.equal(del(`find . -exec sh -c '${'rm '.repeat(n)}-rf' \\;`),'pass');
  assert.equal(del(`find . -exec sh -c 'sh -c ${'r\\m\\ '.repeat(n)}-rf' \\;`),'pass');
 }
},{mayskip:false}));

// #2295 (carried from PR #2304, 3): a command whose wrapper readings are cut (env with 200 unknown options) is refused when
// the Bash command may merge. The arguments of a bare echo or printf are left out of that test only where what they print
// cannot reach the cut command (no pipe, redirection, substitution, parenthesis or $) and nothing redefines echo.
Then(...nodeTest('#2295: the merge test of a cut command leaves out echo and printf arguments that reach nothing',undefined,()=>{
 const F=`env ${'--frob '.repeat(200)}`;
 for(const c of [`X="g'h' pr merge 1"; ${F}sh -c "$X"`,`echo "g'h' pr merge 1" | ${F}sh`,`echo g'h' pr merge 1 > f; ${F}sh f`,
  `alias echo=eval; echo g'h' pr me'r'ge 1; ${F}true`,`function echo { eval "$*"; }; echo gh pr merge 1; ${F}true`,
  `${F}sh -c "g'h' pr merge 1"`,`${F}true; printf -v X gh pr merge 1`,`${F}true <<E\ngh pr merge 1\nE`,`./echo gh pr merge 1; ${F}true`,
  `${F}true; time -o echo gh pr merge 1`,`echo gh; ${F}sh -c 'g''h pr merge 1'`,`e'cho' () { eval "$*"; }; echo gh pr merge 1; ${F}true`,
  `al''ias echo=eval\necho gh pr merge 1\n${F}true`,`a\\lias echo=eval\necho gh pr merge 1\n${F}true`,`source f; echo gh pr merge 1; ${F}true`,
  // not the permitted form (as before #2295): a comment, a redirection, a parenthesis in the printed text
  `${F}true # gh pr merge 1`,`echo gh pr merge 1 2>&1; ${F}true`,`echo "gh pr merge (1)"; ${F}true`])
  assert.equal(merge(c),'deny',c);
 // review H1: each statement that breaks a condition of the data reading keeps the refusal
 for(const b of BREAKS_DATA)assert.equal(merge(`${b.replaceAll('X','command')}\necho gh pr merge 1\n${F}true`),'deny',b);
 for(const c of [`echo gh; ${F}sh -c 'pr merge 1'`,`${F}true; echo g'h' pr me'r'ge 1`,`echo gh pr merge 1; ${F}true`,`printf '%s\\n' gh pr merge; ${F}true`,
  `echo gh pr merge 1\n${F}true`])
  assert.equal(merge(c),'pass',c);
},{mayskip:false}));

// #2295 (review H1): the one test of "the arguments of echo and printf are data" (printData): the permitted simple form
// gives the data reading, and nothing else does.
Then(...nodeTest('#2295: printData gives the data reading to the permitted form only',undefined,()=>{
 const sealed=["printf '%s\\n' cd; git reset --hard",'echo pushd popd chdir; git reset --hard','echo cd && git reset --hard',"echo HOME=/x; bash -c 'git reset --hard'",
  "printf '%s\\n' BASH_ENV=f ZDOTDIR=/x; zsh -c 'git reset --hard'","find . -exec sh -c 'sh -c echo\\ r\\m\\ -rf' \\;","find src -name x -exec /bin/sh -c 'echo x' {} +",
  'echo 完了 cd; git -C /r/repo status','if true; then echo cd; fi','echo a=b c==d; true','cd src && find . -name x','find . -type f < f','echo 完了　cd','fish -c x; zsh-5.9 -c x',"printf '%s: %s %%\\n' cd done",'cd /r/repo && echo "cd"\nexit 0'];
 for(const c of sealed)assert.deepEqual(printData(c),{sealed:true,inert:true},c);
 // re-check H-new: not sealed, but what is printed reaches only programs that run nothing and write no file (cat, head,
 // tail, grep, wc), a copy of a stream or a closed one
 for(const c of ["echo '>&-'; cd src 2>&1; git reset --hard",'echo cd | cat','echo cd | cat | head -3 | tail -n 1 | grep -c x | wc -l','echo cd 2>&1','echo cd >&2','echo cd >&-',
  'echo cd 1>& 2','echo cd || true','git status | head; echo cd',"sh -c 'echo cd | cat'",'echo cd |cat'])assert.deepEqual(printData(c),{sealed:false,inert:true},c);
 // a pipe to any other program (a path, a wrapper, one that runs or writes: xargs, sh, tee, sort, uniq, sed, less), after a
 // line break or with |&, an | that the text hides as || (after a backslash or a quote), and a file
 for(const c of ['echo cd > /dev/null','find . -name x 2>/dev/null | cat',"sh -c 'echo x' 2>&1; true < f",'printf x > f','echo cd | xargs -I % sh -c %','echo cd | sh -c true',
  'echo cd | tee f','echo cd | sort','echo cd | sort -o f','echo cd | uniq','echo cd | uniq - f','echo cd | sed -n p','echo cd | less','echo cd | more','echo cd | awk 1',
  'echo cd | /bin/cat','echo cd | env cat','echo cd | Cat','echo cd |\ncat','echo cd |& cat','echo cd | 2>&1 cat','echo cd | cat | xargs','echo cd | parallel','echo cd | while true; do true; done',
  'echo cd \\|| xargs','echo cd "|"| xargs',"echo cd '|''|' xargs",'echo cd |\\| xargs','echo cd ||| xargs','echo cd >> f','echo cd >& f','echo cd &> f','echo cd >| f','echo cd <> f',
  'echo cd >&-x','echo cd >&2-','echo cd >&','echo cd | cat; wc < f','echo cd | cat; echo "a > b"',"echo 'a | b' cd",'echo cd |'])assert.deepEqual(printData(c),{sealed:false,inert:false},c);
 for(const b of BREAKS_DATA)assert.equal(printData(`${b}\necho cd`),null,b);
 const refused=['echo "$X"','echo `x`','echo $(x)',"echo $'a'",'echo {a,b}','echo *','echo ?','echo [a]','echo ~','echo "(x)"','echo x # c','echo "a!"','echo a^b',
  // a builtin or a reserved word that is not known to be harmless, wherever it stands (also as data, and in nested code)
  'echo source eval','echo set','git commit -m "export it"',"sh -c 'eval x'",'echo x; time ls','. f','echo x; .','git add .','find x .',
  // a shell that is not given its code by -c, or with an option after it
  'bash f','bash -lc "echo x"','sh -c -i "echo x"','/bin/zsh --rcs -c x','sh',
  // the same behind a redirection, which the shell takes out before it reads the option
  'bash -c 2>/dev/null --rcfile f -i "echo x"','bash -c </dev/null -i "echo x"','sh -c >&2 -i "echo x"','bash -c &>f -i "echo x"','printf 2>&1 -v x cd',
  'echo x >find . f','sh -c "<find . f"','cat < f; find . -type f','ls 2>&1 | find . -name x',
  // other shells, a shell with a version
  'rbash --rcfile f -ic x','zsh-5.9 -i','fish f','mksh -c -i x','ksh93 f',
  // printf with an option or a numeric format; a word with = outside the arguments of echo and printf
  'printf -v x cd','printf -- x','printf %d 1','printf "%5s" x',"printf '%s' x; date +%Y",'A=1 echo x','A=1; echo x','env A=1 true','git log --format=x; echo cd',
  "sh -c 'echo A=1'",'> f A=1 echo x','echo x; >f A=1 true',
  // an operator that the form does not hold; a backslash before a newline (after \\ the newline ends the command)
  'cat <<E\nx\nE','cat <<<x','echo x; (ls)','echo\tx\x01','echo cd \\\ngit status','echo a\\\\\neval x','echo a\\\\\nset -A x'];
 for(const c of refused)assert.equal(printData(c),null,c);
},{mayskip:false}));

// Every builtin and reserved word of the shells installed here is one of the words known to be harmless, or it refuses the
// data reading wherever it stands (so a builtin that was never looked at is refused, not read as a program).
Then(...nodeTest('#2295: each builtin and reserved word of the installed shells is known as harmless or refuses the data reading',undefined,t=>{
 const HARMLESS=new Set('echo printf cd chdir pushd popd dirs pwd true false exit kill sleep type which where whence if then else elif fi while until do done in : -'.split(' '));
 const lists=[['/bin/bash',['-c','compgen -b; compgen -k']],['/bin/zsh',['-fc','print -l ${(k)builtins} ${(k)dis_builtins} ${(k)reswords} ${(k)dis_reswords}']],['/bin/ksh',['-c','builtin']],
  ['/usr/bin/bash',['-c','compgen -b; compgen -k']],['/usr/bin/zsh',['-fc','print -l ${(k)builtins} ${(k)dis_builtins} ${(k)reswords} ${(k)dis_reswords}']]];
 let n=0;
 for(const [sh,args] of lists){
  if(!fs.existsSync(sh))continue;
  const r=spawnSync(sh,args,{encoding:'utf8'});
  assert.equal(r.status,0,`${sh}: ${r.stderr}`);
  // a builtin given by its path (ksh: /opt/ast/bin/cat) is a program's name
  for(const w of r.stdout.split('\n').filter(w=>w&&!w.includes('/'))){
   n++;
   if(HARMLESS.has(w))assert.notEqual(printData(`${w} x\necho cd`),null,`${sh}: ${w}`);
   else assert.equal(printData(`${w}\necho cd`),null,`${sh}: ${w}`);
  }
 }
 if(!n)t.skip('no bash, zsh or ksh at the usual paths');
},{mayskip:true}));

Then(...nodeTest('#2295: the hook entry gives the same decisions (the stdin JSON to the hook output)',undefined,t=>{
 const dir=tempDir('asc-spellings-');t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const o={stateDir:path.join(dir,'state'),decision:options};
 const out=c=>{const s=preToolUse({session_id:'s',...call(c)},o);return s?JSON.parse(s).hookSpecificOutput.permissionDecision??'pass':'pass';};
 for(const [c,want] of [["r'm' -rf ~",'deny'],["g'h' pr merge 1",'deny'],["gh pr me'r'ge 1",'deny'],
  ["echo 'r'm -rf ~",'pass'],["g'h' pr view 1",'pass']])
  assert.equal(out(c),want,c);
},{mayskip:false}));

Then(...nodeTest('#2295: the text tests before lexing are linear in the length of the command',undefined,()=>{
 // A run of `gh ` took 17 s for 120 KB with /\bgh\b[\s\S]*\bmerge\b/ (and about 10 s with the PR and step hints).
 // #2427: told by the ratio of the CPU times of 16,000 and 64,000 words (assertLinear), not by a bound in milliseconds.
 const gh=n=>'gh '.repeat(n);
 for(const [label,make,read,want] of [['merge',gh,c=>mergeDecision(call(c),{env:{}}),null],['merge, open quote',n=>gh(n)+"'",c=>mergeDecision(call(c),{env:{}}),null],
  ['submit',gh,c=>submitGuidance(call(c),{env:{}}),''],['grant',gh,c=>grantGuidance(call(c),{env:{}}),''],['step',gh,c=>stepGuidance(call(c),{env:{}}),''],
  ['delete',n=>'rm '.repeat(n)+"'",c=>deleteDecision(call(c),options),null]]){
  assert.equal(read(make(80000)),want,label);
  assertLinear(c=>assert.equal(read(c),want,label),make,label);
 }
},{mayskip:false}));
