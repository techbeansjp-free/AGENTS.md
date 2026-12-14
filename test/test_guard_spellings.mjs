/**
 * #2295: the delete guard (src/delete-guard.mjs) and the merge guard (src/merge-guard.mjs) decide from the lexed words, so
 * a command word split by quotes or backslashes (r'm', r\m, "rm", $'rm', a line continuation, a path, a wrapper named by
 * its path) gets the decision of the plain spelling; words that are only data (an echo or grep string, a here-document, a
 * comment, a file name) still pass. bash and zsh run each spelling as the same command (checked with a harmless command;
 * recorded in the PR). The text tests before lexing are linear in the length of the command.
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {deleteDecision} from '../src/delete-guard.mjs';
import {mergeDecision,submitGuidance,grantGuidance,stepGuidance} from '../src/merge-guard.mjs';
import {preToolUse} from '../src/edit-context.mjs';
import {tempDir} from './helpers/temp-dir.mjs';

const REPO='/r/repo',H='0123456789abcdef0123456789abcdef01234567';
const options={home:'/Users/u',projectDir:null,tempDirs:['/var/folders/qc/sqx/T'],roots:[REPO],env:{}};
const call=command=>({cwd:REPO,tool_name:'Bash',tool_input:{command}});
const del=c=>deleteDecision(call(c),options)?.decision??'pass';
const merge=c=>mergeDecision(call(c),{env:{}})?.decision??'pass';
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
 ['delete',s=>`${s('rm')} -rf /etc/x`,'ask'],
 ['delete',s=>`${s('rm')} -rf ${REPO}/build`,'pass'],
 ['delete',s=>`${s('rm')} -f ~/x`,'pass'],
 ['delete',s=>`/bin/${s('rm')} -rf ~`,'deny'],
 ['delete',s=>`sudo ${s('rm')} -rf ~`,'deny'],
 ['delete',s=>`${s('find')} ~ -delete`,'deny'],
 ['delete',s=>`${s('find')} . -name x -print`,'pass'],
 ['delete',s=>`find . -exec ${s('rm')} -rf {} +`,'deny'],
 ['delete',s=>`ls | ${s('xargs')} rm -rf`,'deny'],
 ['delete',s=>`ls | xargs ${s('rm')} -rf`,'deny'],
 ['delete',s=>`ls | ${s('xargs')} echo`,'pass'],
 ['delete',s=>`cd /tmp/w && ${s('rm')} -rf x; ${s('echo')} done`,'pass'],
 ['merge',s=>`${s('gh')} pr merge 1`,'deny'],
 ['merge',s=>`gh pr ${s('merge')} 1`,'deny'],
 ['merge',s=>`${s('gh')} pr ${s('merge')} 1 --merge`,'deny'],
 ['merge',s=>`/usr/bin/${s('gh')} pr merge 1`,'deny'],
 ['merge',s=>`${s('gh')} pr merge 1 --admin --match-head-commit ${H}`,'ask'],
 ['merge',s=>`${s('gh')} pr merge 1 --match-head-commit ${H}`,'pass'],
 ['merge',s=>`${s('gh')} pr view 1`,'pass'],
 ['merge',s=>`gh pr ${s('view')} 1 --json mergeable`,'pass'],
 ['merge',s=>`env -C /w ${s('gh')} pr merge 1`,'deny'],
];

test('#2295 (property): each spelling of the command word gets the decision of the plain spelling',()=>{
 let n=0;
 for(const [guard,template,want] of TEMPLATES)for(const [name,s] of Object.entries(SPELLINGS)){
  const c=template(s);
  assert.equal(GUARDS[guard](c),want,`${guard} ${name}: ${JSON.stringify(c)}`);n++;
 }
 assert.equal(n,TEMPLATES.length*Object.keys(SPELLINGS).length);
});

// The table of the cases (guard × spelling × decision). Nested code keeps the quoting of its own level.
const TABLE=[
 // the cases of the Issue
 ['delete',"r'm' -rf ~",'deny'],['delete','r\\m -rf ~','deny'],['merge',"g'h' pr merge 1",'deny'],['merge',"gh pr me'r'ge 1",'deny'],
 // a path, a quoted path, a wrapper named by its path (bash and zsh run it as the wrapper)
 ['delete',"/bin/r'm' -rf ~",'deny'],['delete','/usr/bin/env rm -rf ~','deny'],['delete','/usr/bin/sudo rm -rf ~','deny'],
 ['delete',"/usr/bin/env r'm' -rf ~",'deny'],['delete','/usr/bin/nice -n 5 rm -rf ~','deny'],['merge',"/usr/bin/g'h' pr merge 1",'deny'],
 ['merge',"/usr/bin/env g'h' pr merge 1",'deny'],
 // code that a shell or eval runs, at its own level of quoting
 ['delete',"sh -c \"r'm' -rf ~\"",'deny'],['delete',"bash -c 'r\"m\" -rf ~'",'deny'],['delete',"eval \"r'm' -rf ~\"",'deny'],
 ['delete',"echo $(r'm' -rf ~)",'deny'],['merge',"sh -c \"g'h' pr merge 1\"",'deny'],['merge',"eval \"gh pr me'r'ge 1\"",'deny'],
 // the shell code that find -exec or xargs runs: its targets are not in the text
 ['delete',"find . -exec sh -c 'r\"m\" -rf \"$1\"' _ {} \\;",'deny'],['delete',"ls | xargs sh -c 'r\\m -rf \"$@\"' _",'deny'],
 ['delete',"ls | xargs sh -c 'rm -rf \"$@\"' _",'deny'],
 // a link made before a deletion by a quoted cp in nested code is still seen
 ['delete',`sh -c "c'p' -s /etc l"; rm -rf ${REPO}/l`,'ask'],
 // words that are only data: no new refusal or question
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
test('#2295: the table of spellings and data words (delete and merge guards)',()=>{
 for(const [guard,c,want] of TABLE)assert.equal(GUARDS[guard](c),want,`${guard}: ${JSON.stringify(c)}`);
});

// #2295 H1: a cd after a wrapper that may run it as a program (env runs /usr/bin/cd) does not surely move the shell, so a
// relative target after it is refused, named by its path or not. A keyword written as is and builtin still move.
test('#2295: a cd after a wrapper is not read as a move of the shell (relative deletions after it are refused)',()=>{
 const wrappers=['/usr/bin/env','env','env -i','env X=1','nohup','/usr/bin/nohup','/usr/bin/nice','nice -n 5','time','/usr/bin/time',
  'command','command -p','command -v','/usr/bin/command','timeout 5','/usr/bin/timeout 5','sudo','/usr/bin/sudo','doas','exec',
  '/usr/bin/builtin','./builtin','"if"',"'!'"];
 const refused=[...wrappers.flatMap(w=>[`${w} cd /tmp/w; rm -rf ../x`,`${w} cd /tmp/w && rm -rf ../x`,`${w} cd /tmp/w\nrm -rf ../x`,`${w} pushd /tmp/w; rm -rf ../x`]),
  '/usr/bin/cd /tmp/w; rm -rf ../x','./cd /tmp/w && rm -rf ../x','env cd; rm -rf x','\\{ cd /tmp/w; }; rm -rf ../x'];
 for(const c of refused)assert.notEqual(del(c),'pass',JSON.stringify(c));
 const allowed=['cd /tmp/w; rm -rf x','builtin cd /tmp/w; rm -rf x',"'builtin' cd /tmp/w; rm -rf x",'cd /tmp/w && rm -rf x','X=1 cd /tmp/w; rm -rf x',
  'if cd /tmp/w; then rm -rf x; fi','! cd /tmp/w; rm -rf x','{ cd /tmp/w; rm -rf x; }','pushd /tmp/w; rm -rf x','while cd /tmp/w; do rm -rf x; break; done'];
 for(const c of allowed)assert.equal(del(c),'pass',JSON.stringify(c));
});

// #2295 (carried from PR #2304, 4): zsh's precommand modifiers noglob, nocorrect and - run the next word as the command
// (bash has no such builtin and finds no command). The command after them is read; a cd after them is not read as a move.
test('#2295: noglob, nocorrect and - run the next word (rm, gh pr merge); a cd after them leaves the directory not known',()=>{
 for(const m of ['noglob','nocorrect','-']){
  for(const [c,want] of [[`${m} rm -rf ~`,'deny'],[`${m} r'm' -rf /etc/x`,'ask'],[`${m} rm -rf ${REPO}/build`,'pass'],[`${m} cd /etc; rm -rf x`,'deny'],
   [`${m} cd /tmp/w && rm -rf ../x`,'deny'],[`sudo ${m} rm -rf ~`,'deny'],[`${m} ls; rm -rf ${REPO}/build`,'pass']])
   assert.equal(del(c),want,c);
  for(const [c,want] of [[`${m} gh pr merge 1`,'deny'],[`${m} g'h' pr merge 1`,'deny'],[`${m} gh pr merge 1 --admin --match-head-commit ${H}`,'ask'],
   [`${m} gh pr merge 1 --match-head-commit ${H}`,'pass'],[`${m} gh pr view 1`,'pass']])
   assert.equal(merge(c),want,c);
 }
 // a modifier as data, or a cd that surely moves the shell, stays as before
 for(const c of ['echo noglob rm -rf ~','cd /tmp/w; rm -rf x','builtin cd /tmp/w; rm -rf x'])assert.equal(del(c),'pass',c);
});

// #2295 (carried from PR #2304, 2): below the code that find -exec or xargs gives a shell (the entry, whose text is tested as
// before), the arguments of echo and printf are data when their output goes nowhere that runs it (the Bash command has no
// pipe, redirection, substitution or parenthesis); every other command is tested in its words, so the rm that xargs, env
// or a pipe into a shell runs is still refused.
test('#2295: the code nested below find -exec and xargs shells is read by the words that run',()=>{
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
  "find . -exec sh -c 'sh -c \"al'\"''\"'ias echo=eval\necho r\\m -rf x\"' \\;"];
 for(const c of refused)assert.equal(del(c),'deny',c);
 for(const c of ["find . -exec sh -c 'sh -c echo\\ r\\m\\ -rf' \\;","find . -exec sh -c 'sh -c printf\\ %s\\ r\\m\\ -rf' \\;",
  "find . -exec sh -c 'sh -c \"echo r\\m -rf; ls\"' \\;","find . -name x -exec sh -c 'sh -c echo\\ r\\m\\ --recursive' \\;"])
  assert.equal(del(c),'pass',c);
});

// #2295 (carried from PR #2304, 1): the text test of the rm in shell code (RM_RECURSIVE) scans each part between separators
// once; it tried every rm to the end of its part (16,000 words about 2.7 to 5.7 s, 32,000 about 13 to 18 s before). The
// bound is wide for a loaded machine (about 0.1 to 0.7 s measured); the quadratic form passes it at neither length.
test('#2295: the rm in the code of find -exec and xargs shells is found in time linear in the code',()=>{
 for(const n of [16000,32000]){
  for(const c of [`find . -exec sh -c '${'rm '.repeat(n)}' \\;`,`find . -exec sh -c 'sh -c ${'r\\m\\ '.repeat(n)}' \\;`,
   `ls | xargs sh -c '${'rm x '.repeat(n)}'`,`find . -exec sh -c 'sh -c ${'r\\m\\ x\\;\\ '.repeat(n)}' \\;`]){
   const started=Date.now();
   assert.equal(del(c),'pass',`${n}: ${c.slice(0,40)}`);
   assert.ok(Date.now()-started<2500,`${n} words: ${Date.now()-started} ms`);
  }
  assert.equal(del(`find . -exec sh -c '${'rm '.repeat(n)}-rf' \\;`),'deny');
  assert.equal(del(`find . -exec sh -c 'sh -c ${'r\\m\\ '.repeat(n)}-rf' \\;`),'deny');
 }
});

// #2295 (carried from PR #2304, 3): a command whose wrapper readings are cut (env with 200 unknown options) is refused when
// the Bash command may merge. The arguments of a bare echo or printf are left out of that test only where what they print
// cannot reach the cut command (no pipe, redirection, substitution, parenthesis or $) and nothing redefines echo.
test('#2295: the merge test of a cut command leaves out echo and printf arguments that reach nothing',()=>{
 const F=`env ${'--frob '.repeat(200)}`;
 for(const c of [`X="g'h' pr merge 1"; ${F}sh -c "$X"`,`echo "g'h' pr merge 1" | ${F}sh`,`echo g'h' pr merge 1 > f; ${F}sh f`,
  `alias echo=eval; echo g'h' pr me'r'ge 1; ${F}true`,`function echo { eval "$*"; }; echo gh pr merge 1; ${F}true`,
  `${F}sh -c "g'h' pr merge 1"`,`${F}true; printf -v X gh pr merge 1`,`${F}true <<E\ngh pr merge 1\nE`,`./echo gh pr merge 1; ${F}true`,
  `${F}true; time -o echo gh pr merge 1`,`echo gh; ${F}sh -c 'g''h pr merge 1'`,`e'cho' () { eval "$*"; }; echo gh pr merge 1; ${F}true`,
  `al''ias echo=eval\necho gh pr merge 1\n${F}true`,`a\\lias echo=eval\necho gh pr merge 1\n${F}true`,`source f; echo gh pr merge 1; ${F}true`])
  assert.equal(merge(c),'deny',c);
 for(const c of [`echo gh; ${F}sh -c 'pr merge 1'`,`${F}true; echo g'h' pr me'r'ge 1`,`echo gh pr merge 1; ${F}true`,`printf '%s\\n' gh pr merge; ${F}true`,`${F}true # gh pr merge 1`])
  assert.equal(merge(c),'pass',c);
});

test('#2295: the hook entry gives the same decisions (the stdin JSON to the hook output)',t=>{
 const dir=tempDir('asc-spellings-');t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const o={stateDir:path.join(dir,'state'),decision:options};
 const out=c=>{const s=preToolUse({session_id:'s',...call(c)},o);return s?JSON.parse(s).hookSpecificOutput.permissionDecision??'pass':'pass';};
 for(const [c,want] of [["r'm' -rf ~",'deny'],["r'm' -rf /etc/x",'ask'],["g'h' pr merge 1",'deny'],["gh pr me'r'ge 1",'deny'],
  ["g'h' pr merge 1 --admin --match-head-commit "+H,'ask'],["echo 'r'm -rf ~",'pass'],["g'h' pr view 1",'pass']])
  assert.equal(out(c),want,c);
});

test('#2295: the text tests before lexing are linear in the length of the command',()=>{
 // A run of `gh ` took 17 s for 120 KB with /\bgh\b[\s\S]*\bmerge\b/ (and about 10 s with the PR and step hints). The
 // bound is loose: linear work takes a few hundred milliseconds for all of these.
 const long='gh '.repeat(80000);
 const started=Date.now();
 assert.equal(mergeDecision(call(long),{env:{}}),null);
 assert.equal(mergeDecision(call(long+"'"),{env:{}}),null);
 assert.equal(submitGuidance(call(long),{env:{}}),'');
 assert.equal(grantGuidance(call(long),{env:{}}),'');
 assert.equal(stepGuidance(call(long),{env:{}}),'');
 assert.equal(deleteDecision(call('rm '.repeat(80000)+"'"),options),null);
 assert.ok(Date.now()-started<5000,`${Math.round(Date.now()-started)} ms`);
});
