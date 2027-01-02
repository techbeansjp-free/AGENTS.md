import {tempDir} from './helpers/temp-dir.mjs';
/**
 * #2075: the PreToolUse hook refuses a recursive deletion that is not an explicit path or is a root (deny, with how to
 * rewrite it), and passes every other deletion (also one outside the working areas, #2829) and every other command unchanged
 * (the edit-context output byte for byte). No process, no network.
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {spawnBounded} from './helpers/load-bounds.mjs';
import {fileURLToPath} from 'node:url';
import {deleteDecision,judgePath,repositoryRoots} from '../src/delete-guard.mjs';
import {DECISIONS,editContext,preToolUse} from '../src/edit-context.mjs';
import {lex,substitutionsIn} from '../src/bash-writes.mjs';

const root=fileURLToPath(new URL('..',import.meta.url));
const cli=path.join(root,'bin/asc-v05.mjs');
const REPO='/r/repo',HOME='/Users/u',SP='/private/tmp/claude-502/x/scratchpad';
const options={home:HOME,projectDir:null,tempDirs:['/var/folders/qc/sqx/T'],roots:[REPO]};
// env: {} keeps $TMPDIR and $HOME unset here (the inherited values are tested apart, #2186).
options.env={};
const decide=(command,cwd=REPO)=>deleteDecision({tool_name:'Bash',cwd,tool_input:{command}},options);

const DENY=[
 // (a) a variable not assigned in the command, a command substitution, targets that the text does not show
 'rm -rf "$TMPDIR"','rm -rf $TMPDIR/*','rm -rf "${TMPDIR}"','rm -rf "$HOME/Library/Caches"','rm -fr "$1"','cd /x && find "$TMPDIR" -delete',
 'rm -rf $(git worktree list)','X=$(pwd); rm -rf "$X"','ls | xargs rm -rf','find . -print0 | xargs -0 rm -r','cd "$X" && rm -rf build',
 'read d; rm -rf "$d"','for d in $(ls); do rm -rf "$d"; done','rm -rf "${OUT:-/tmp/x}"','rm -rf `cat list`',
 // (b) the roots of the system, home and temp directories, and all of their contents
 'rm -rf ~','rm -rf ~/','rm -rf /','rm -rf /tmp','rm -rf /tmp/*','rm -rf /private/var/folders/qc/sqx/T','rm -rf /var/folders/qc/sqx/T/*',
 'find /tmp -type f -delete','rm -r -f /var/tmp','for d in /tmp /var/tmp; do rm -rf "$d"; done','rm -rf /Users','rm -rf /var/folders/qc','sudo rm -rf /usr',
 'T=$(mktemp -d); rm -rf "$T/.."','rm -rf /tmp/.*',
 // a '…' or $'…' in a quoted ${…} is a pair (bash 3.2 and 5.2): the word ends at the " after its }, rm is a command
 `echo "\${X:-$'"'}"; rm -rf /tmp # }"`,`echo "\${X:-'"'}"; rm -rf ~ # }"`,
 // ... and a character in zsh, dash and POSIX-mode bash: where the two end the word differently, refused (re-check N4)
 `echo "\${X:-'}"; rm -rf ~; echo "'}"`,`echo "\${X:-$'}"; rm -rf /tmp; echo "'}"`,
 // CodeRabbit (PR #2679): a bare { in a ${…} is a character: the word ends at the first }, rm is a command (unquoted, zsh
 // nests it: the ends differ, refused as above)
 'echo "${X:-{}"; rm -rf /tmp','echo ${X:-{}; rm -rf /tmp',
 // (c) the repository root (also its parent and all of its contents) and .git
 `rm -rf ${REPO}`,`rm -rf ${REPO}/.git`,'rm -rf .git','rm -rf ..','rm -rf .','rm -rf ./*','find . -delete','find . -exec rm -rf {} +',
 // shell code run by sh -c, eval or a shell reading a here-document is read too; the first deny wins
 'bash -c "rm -rf \\$TMPDIR"','sh -c \'rm -rf "$HOME"\'','eval rm -rf \\$X','bash <<EOF\nrm -rf "$TMPDIR"\nEOF','rm -rf ~/x; rm -rf /',
 // a cd inside a subshell does not move what follows; an assignment before a command is not seen by its own words
 '(cd /tmp/w && rm -rf x); rm -rf .','X=/tmp/w rm -rf "$X"','cd "$D"; bash -c "rm -rf build"',
 // review: find whose name test selects everything, negations, .git by name; value-changing expansions; brace
 // expansion; wrappers with option arguments; a shell given by find -exec or xargs; another user's home; mktemp chains
 "find . -name '*' -delete","find . -name .git -exec rm -rf {} +","find /tmp -name '*' -delete",'find . ! -name keep -delete','find . -not -name keep -delete',
 "find . -name a -o -name '*' -delete",'find . -mtime +7 -delete','X=/tmp/a; rm -rf "${X%/*}"','X=/tmp/abc; rm -rf "${X:0:4}"','rm -rf {/tmp,/var/tmp}/*','rm -rf /tmp{,}',
 'sudo -u x rm -rf /','nice -n 10 rm -rf /','env -u V rm -rf /','timeout -s KILL 5 rm -rf /','find . -exec sh -c \'rm -rf "$1"\' _ {} \\;',
 'ls | xargs sh -c \'rm -rf "$@"\' _','rm -rf ~root','T=$(mktemp -d; echo /); rm -rf "$T"',
 // re-review: whole-path tests, .git by regex or a glob, the comma operator, -exec after a wrapper, substitutions
 "find . -path './*' -delete","find . -path '*/*' -exec rm -rf {} +","find . -regex '\\./.*' -delete","find . -regex '.+' -delete",
 "find . -regex '.*/\\.git' -exec rm -rf {} +","find . -name '.gi?' -exec rm -rf {} +",'find . -name x , -delete','find . -exec sudo rm -rf {} +',
 'out=$(rm -rf "$TMPDIR"/* 2>&1) || echo "$out"','echo `rm -rf /`','diff <(rm -rf ~) x',
 // third review: a quoted glob for .git, names inside .git from the main checkout's root, other paths of -exec rm
 "find . -name '\\.git' -exec rm -rf {} +",'find . -name logs -type d -exec rm -rf {} +',"find . -name '*.pack' -delete",'find . -name objects -exec rm -rf {} +',
 'find . -name x -exec rm -rf "$TMPDIR" \\;',
 // CodeRabbit: .git pack files by suffix, tests after the action, too many combinations, an unquoted here-document
 "find . -name '*.idx' -delete","find . -name 'pack-*.keep' -delete","find . -delete -name '*.pyc'",'find /tmp -delete -name x',
 `for d in ${Array.from({length:64},(_,i)=>`/tmp/a${i}`).join(' ')} /; do rm -rf "$d"; done`,'cat <<EOF\n$(rm -rf /)\nEOF',
 'rm -rf .[!.]*','rm -rf /tmp/.[!.]*','D="/tmp/a /var/tmp"; rm -rf $D','L="/tmp/a /"; for d in $L; do rm -rf "$d"; done',
 'echo ${X:-$(rm -rf ~)}','[[ -n "$(rm -rf "$TMPDIR"/*)" ]] && echo x','(( $(rm -rf ~; echo 1) ))',"find . -name 'pack-*' -delete",
];
// #2681 (the coordinator's decision, comment 8290078809): the entries of DENY whose target is not read (a variable not
// assigned, a substitution, a value-changing expansion, brace expansion, a split word, xargs or find -exec's shell, more
// values than are read, another user's home, a dialect that hides the command) refuse nothing now: only an explicit root
// is refused. (A brace, split or over-bound list that names a root is among them: the guard does not read it.)
// (review 013 M2: find . -exec sh -c 'rm -rf "$1"' _ {} \; stays refused: from the repository root, an action given what
// find finds that deletes deletes the root, as find . -exec rm -rf {} + does.)
const UNREAD_PASS=[
 "rm -rf \"$TMPDIR\"",
 "rm -rf $TMPDIR/*",
 "rm -rf \"${TMPDIR}\"",
 "rm -rf \"$HOME/Library/Caches\"",
 "rm -fr \"$1\"",
 "cd /x && find \"$TMPDIR\" -delete",
 "rm -rf $(git worktree list)",
 "X=$(pwd); rm -rf \"$X\"",
 "ls | xargs rm -rf",
 "find . -print0 | xargs -0 rm -r",
 "cd \"$X\" && rm -rf build",
 "read d; rm -rf \"$d\"",
 "for d in $(ls); do rm -rf \"$d\"; done",
 "rm -rf \"${OUT:-/tmp/x}\"",
 "rm -rf `cat list`",
 "echo \"${X:-'}\"; rm -rf ~; echo \"'}\"",
 "echo \"${X:-$'}\"; rm -rf /tmp; echo \"'}\"",
 "bash -c \"rm -rf \\$TMPDIR\"",
 "sh -c 'rm -rf \"$HOME\"'",
 "eval rm -rf \\$X",
 "bash <<EOF\nrm -rf \"$TMPDIR\"\nEOF",
 "X=/tmp/w rm -rf \"$X\"",
 "cd \"$D\"; bash -c \"rm -rf build\"",
 "X=/tmp/a; rm -rf \"${X%/*}\"",
 "X=/tmp/abc; rm -rf \"${X:0:4}\"",
 "ls | xargs sh -c 'rm -rf \"$@\"' _",
 "T=$(mktemp -d; echo /); rm -rf \"$T\"",
 "out=$(rm -rf \"$TMPDIR\"/* 2>&1) || echo \"$out\"",
 "find . -name x -exec rm -rf \"$TMPDIR\" \\;",
 `for d in ${Array.from({length:64},(_,i)=>`/tmp/a${i}`).join(' ')} /; do rm -rf "$d"; done`,
 "D=\"/tmp/a /var/tmp\"; rm -rf $D",
 "L=\"/tmp/a /\"; for d in $L; do rm -rf \"$d\"; done",
 "[[ -n \"$(rm -rf \"$TMPDIR\"/*)\" ]] && echo x"
];
const PASS=[
 // explicit paths inside the working areas (repository and worktrees, /tmp, /var/tmp, the user temp directory)
 `rm -rf ${SP}/work`,`rm -rf "${SP}/run 1"`,'rm -rf node_modules',`rm -rf ${REPO}/.worktrees/2026-x`,'rm -rf /var/tmp/r56','rm -rf /var/folders/qc/sqx/T/tmp.abc123',
 'rm -rf /tmp/asc-2075-*','rm -rf build/*','rm -rf /tmp/build.$$','cd /tmp/w && rm -rf out','cd sub; rm -rf dist','find dist -name "*.map" -delete','find . -name "*.pyc" -delete',
 // variables assigned in the same command: a literal path, mktemp -d, a loop over literal paths
 'T=$(mktemp -d); trap "rm -rf $T" EXIT; rm -rf "$T"','T=`mktemp -d`; rm -rf $T',`D=${SP}/a; rm -rf "$D"`,'export TMPDIR=/private/var/tmp/asc-2056/tmp; rm -rf "$TMPDIR"',
 `for d in ${SP}/a ${SP}/b; do rm -rf "$d"; done`,'B=/tmp/w; rm -rf "$B/out" "${B}/log"','cd "$D"; cd /tmp/w && rm -rf out','(cd /tmp/w && rm -rf out) && rm -rf dist',
 'find . -type d -empty -delete','git commit -m "fix: \\`rm -rf \\$TMPDIR\\` を拒否する"','git commit -m "x \\$(rm -rf /)"',"[[ $x == '$(rm -rf /)' ]]",'cat <<\'EOF\'\n$(rm -rf /)\nEOF',`for d in ${Array.from({length:64},(_,i)=>`/tmp/a${i}`).join(' ')}; do rm -rf "$d"; done`,"find build -name '*' -delete","find /tmp/w -name '.*' -delete",'find src -name logs -exec rm -rf {} +','find src -path "*/gen/*" -delete','echo "$(ls -la)"','find . -name "*.github-cache" -delete','find . -name "*.orig" -o -print','X=/tmp/a; rm -rf "${X:-/tmp/b}"','T=$(mktemp -d -t asc.XXXX); rm -rf "$T"','sudo -u x rm -rf /tmp/w',
 // not recursive, not a deletion, or the deletion is only data (quotes, here-documents, messages)
 'rm -f "$TMPDIR/foo"','rm foo.txt','ls | xargs rm -f','git worktree remove /r/repo/.worktrees/x','git rm -r src/old','find . -name "*.log" -print',
 'git commit -m "rm -rf $TMPDIR is bad"',"echo 'rm -rf /'",'gh issue comment 1 --body-file - <<EOF\nrm -rf "$TMPDIR"\nEOF','cat <<\'EOF\' > x.md\nrm -rf /\nEOF',
 'gh pr create --title "x" --body "find / -delete"','grep -rn "rm -rf" src','npm test','git status',
];

// #2829: every command that asked on main now passes (null), each in the fixture it asked in. A deny here would be a new stop.
const FORMER_ASK={
 plain:['rm -rf /Users/u/Library/Caches','rm -rf ~/other-project/build','rm -rf /opt/homebrew/var/x','sudo rm -rf /usr/local','echo hi && rm --recursive ~/x',
  `rm -rf ${REPO}/.git/rebase-merge`,'find ~ -name "*.log" -delete','rm -rf /var/folders/qc/sqx/C/cache','find /data -name "*.tmp" -exec rm {} \\;',
  'rm -rf .g*/objects','rm -rf .[g]it/index','find .gi?/objects -delete','rm -rf .g[x]*/objects'],
 quoted:['rm -rf build[1]/dist',"rm -rf 'a\\\\*'?/dist",'rm -rf build[0-9]/dist','rm -rf packages/*/build[1]/dist',
  "rm -rf packages/*/'build[1]'/dist","rm -rf packages/*/'build[1]'/dist/"],
 links:['rm -rf "DIR/link/project-data"','find -L "DIR/link" -delete','find link/sub -delete','find -H link -name "*.log" -delete',
  'rm -r link/../project-data','rm -rf link/*','cd link && rm -rf sub','find -L local -delete'],
 follow:['find -L build -name "*.log" -delete','find -L build -name "*.log" -exec rm {} +','find -L build -depth -exec rm -rf {} +',
  'find build -follow -delete','find build -follow -execdir rm {} +','find -P -L build -delete',"find build -name '-follow' -follow -delete",
  "find build -name '-name' -follow -delete","find build -printf '-name' -follow -delete",'find -L -P build -follow -delete',
  'find build -exec echo -fprintf \\; -follow -delete','find build -exec echo -name {} + -follow -delete','find build -ok echo -name \\; -follow -delete'],
 globs:['find -L apps/* -name "*.log" -delete','rm -rf link/*/x','rm -rf alias/*/x','find -L link/* -delete','rm -rf packages/*/cache/x','rm -rf packages/**/tmp'],
 copies:['ln -s ~ l && rm -rf l/project-data','mv old l; rm -rf l/data','cp -s src l && rm -rf l/data',
  'cp --symbolic-link src l; rm -rf l/a/b','ln -s ~ l && find -L l -delete','sudo /bin/ln -s ~ l; find -H l -delete',
  'ln -s ~ l && sh -c "rm -rf l/data"','ln -s ~ l && rm -rf l/*/data','sh -c "ln -s ~ l"; rm -rf l/data',
  'echo $(ln -s ~ l); rm -rf l/data','ln -s ~ existing/l && rm -rf existing/*/data',
  'ln -s ~ l && rm -rf l','ln -s ~ l && find l -delete','cp -as src dst; rm -rf other','cp -l src dst; rm -rf other',
  'rm -rf other; cp --link src dst','cp -a src dst; rm -rf dst','mv missing dst; rm -rf dst','mv alias dst; rm -rf dst',
  'mv build dst; rm -rf dst/h/data','cp -t dst src; rm -rf dst/x','mv --target-directory dst src; rm -rf dst/x',
  'cp --target-directory=dst src; rm -rf dst/x','cp -atdst src; rm -rf dst/x','cp src "$D"; rm -rf other',
  'mv src */dst; rm -rf other','cp src $(cat dest); rm -rf other','cp src existing/l; rm -rf existing/*/data',
  'cp src alias/l; rm -rf build/l/data','cp src dst; rm -rf ds[t]/data','cp src dst; rm -rf ds[!x]/data','cp -a src alias; rm -rf build/src/data','cd build; cp ../src l; cd ..; rm -rf build/l/x',
  'sh -c "cp src dst"; rm -rf dst/x','cp src dst; sh -c "rm -rf dst/x"'],
 loops:['while :; do rm -rf l/data; mv other l; break; done','for i in 1 2; do rm -rf l/data; mv other l; done',
  'f(){ rm -rf l/data; }; mv other l; f','function f { rm -rf l/data; }; mv other l; f','rm -rf l/data & mv other l','mv other l; rm -rf l/data'],
 replaced:['rm -rf l && ln -s ~ l && rm -rf l/project-data','ln -sfn ~ l && rm -rf l/data'],
 inherited:['rm -rf $HOME/.npm/_cacache','rm -rf "$HOME/Library/Caches"','rm -rf "${HOME}/.cache/x"','rm -rf "$HOME/r/repo/dist"',
  'TMPDIR=/; rm -rf "$TMPDIR/x"','H="$HOME"; rm -rf "$H/.npm/_cacache"'],
};
const formerAsksPass=(at,list,dir='')=>{for(const c of list){const r=at(c.replaceAll('DIR',dir));assert.equal(r,null,`${c} -> ${JSON.stringify(r)}`);}};

test('deny: roots and their contents, the repository root and .git; #2681: a target not read passes',()=>{
 for(const c of UNREAD_PASS){assert.ok(DENY.includes(c),c);assert.equal(decide(c),null,c);}
 for(const c of DENY.filter(c=>!UNREAD_PASS.includes(c))){const r=decide(c);assert.equal(r?.decision,'deny',`${c} -> ${JSON.stringify(r)}`);assert.match(r.reason,/^ASCの削除の拒否：.*明示の絶対pathで書き直/,c);}
});
test('pass: worktree cleanup, explicit paths in the working areas, mktemp -d, and deletion text that is only data',()=>{
 for(const c of PASS)assert.equal(decide(c),null,c);
 for(const tool of ['Edit','Write','Read'])assert.equal(deleteDecision({tool_name:tool,cwd:REPO,tool_input:{command:'rm -rf /',file_path:'/x'}},options),null);
 formerAsksPass(decide,FORMER_ASK.plain);
});
test('the reasons say what was refused and how to go on (an explicit absolute path; a root itself is not deleted)',()=>{
 assert.match(decide('rm -rf /tmp').reason,/\/tmpはsystem・home・一時dirの根である。この対象そのものは消さない/);
 assert.match(decide(`rm -rf ${REPO}`).reason,/repositoryの根である/);
});
test('paths: a whole-directory glob is its directory; a named glob is an entry; a selective find starts below its root',()=>{
 const ctx={cwd:REPO,home:HOME,temps:[],roots:[REPO]};
 assert.equal(judgePath('/tmp/*',ctx).level,'deny');
 assert.equal(judgePath('/tmp/.*',ctx).level,'deny');
 assert.equal(judgePath('/tmp/asc-*',ctx),null);
 assert.equal(judgePath(REPO,ctx,{selective:true}),null);
 assert.equal(judgePath('/tmp',ctx,{selective:true}),null);
 assert.equal(judgePath('/r',ctx).level,'deny','a parent of the repository');
});
test('repository roots: .git upwards from cwd, and the main repository of a linked worktree',t=>{
 const dir=tempDir('asc-delete-guard-');t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 fs.mkdirSync(path.join(dir,'main/.git/worktrees/w'),{recursive:true});fs.mkdirSync(path.join(dir,'main/.worktrees/w/src'),{recursive:true});
 fs.writeFileSync(path.join(dir,'main/.worktrees/w/.git'),`gitdir: ${dir}/main/.git/worktrees/w\n`);
 assert.deepEqual(repositoryRoots(`${dir}/main/.worktrees/w/src`),[`${dir}/main/.worktrees/w`,`${dir}/main`]);
 assert.deepEqual(repositoryRoots(`${dir}/main`),[`${dir}/main`]);
 // (CodeRabbit 2nd on #2313, the same cause as the Stop hook) Git writes a relative gitdir with worktree.useRelativePaths:
 // it is relative to the .git file's directory, and the main repository is found from it too.
 fs.mkdirSync(path.join(dir,'main/.git/worktrees/r'),{recursive:true});fs.mkdirSync(path.join(dir,'main/.worktrees/r'),{recursive:true});
 fs.writeFileSync(path.join(dir,'main/.worktrees/r/.git'),'gitdir: ../../.git/worktrees/r\n');
 assert.deepEqual(repositoryRoots(`${dir}/main/.worktrees/r`),[`${dir}/main/.worktrees/r`,`${dir}/main`]);
 const o={home:HOME,projectDir:null,tempDirs:[],env:{}};
 const at=(command,cwd)=>deleteDecision({tool_name:'Bash',cwd,tool_input:{command}},o);
 assert.equal(at(`rm -rf ${dir}/main/.worktrees/other`,`${dir}/main/.worktrees/w`),null,'another worktree of the same repository');
 assert.equal(at('rm -rf node_modules',`${dir}/main/.worktrees/w`),null);
 assert.equal(at(`rm -rf ${dir}/main`,`${dir}/main/.worktrees/w`).decision,'deny','the main repository root');
 assert.equal(at('rm -rf .git',`${dir}/main/.worktrees/w`).decision,'deny','the worktree .git file');
 // The Claude project directory is a working area also when cwd is elsewhere.
 assert.equal(deleteDecision({tool_name:'Bash',cwd:'/elsewhere',tool_input:{command:`rm -rf ${dir}/main/build`}},{...o,projectDir:`${dir}/main`}),null);
});

test('#2277: partial globs at the repository root can select .git or its contents',()=>{
 for(const c of ['rm -rf .gi?','rm -rf .g*','rm -rf *git','rm -rf ".g"*','find .g?t -delete',
  'rm -rf .G*','rm -rf .g[[:alpha:]]t',
  'rm -rf .gi*/*','rm -rf **/.gi?','cd src && rm -rf ../.g*'])assert.equal(decide(c)?.decision,'deny',c);
 for(const c of ['rm -rf ./build','rm -rf ./build*','rm -rf .gitignore*','rm -rf packages/*/node_modules',
  'rm -rf packages/.gi?','rm -rf .gi??','rm -rf .g*log'])assert.equal(decide(c),null,c);
});

test('#2277: the span from the first [ to the last ] matches any string, with * and ? matched exactly on either side',()=>{
 // 括弧式は読み解かず、最初の [ から最後の ] までを空文字列も含む任意の文字列とみなす。
 for(const pattern of ['.[g]it','.[[:g]it','.[[:digit:]it','.g[','.[!h]it','[.]git','*.[Gg][Ii][Tt]','.[g][i]t','.[]g]i[t]',
  '*.g[i]t','?g[i]t','.[g]*it','.[g]?t',
  '.[![:digit:]]it','.[^[:digit:]]it','.[[:alpha:][:digit:]]it','.[]g]it','.[![:upper:]]it',
  '.[[:unknown:]]it','.[![:alpha:]]it','.[^[:alpha:][:digit:]]it','.[]-h]it','.g[[:digit:]]t']){
  for(const c of ['rm -rf '+pattern,`find . -name '${pattern}' -delete`])
   assert.equal(decide(c)?.decision,'deny',c);
 }
 // 引用・エスケープした ] は閉じ括弧にならず、[ から末尾までが任意の文字列になる。
 for(const c of ["rm -rf .[g']'it",'rm -rf .[g\\]it',"find . -name '.[g\\]it' -delete"])
  assert.equal(decide(c)?.decision,'deny',c);
 // 閉じた範囲が英数字と [ ] だけなら、そこに書かれた文字だけからなる文字列とみなす。.git の文字が無ければ一致しない。
 for(const c of ['rm -rf .[h]it','rm -rf .[]h]it','rm -rf *.[Tt][Xx]t',"find . -name '*.[Tt][Xx]t' -delete","find . -iname '.[h]it' -delete",
  "find . -name '.[G]it' -delete",'rm -rf [Cc]ache[09]'])assert.equal(decide(c),null,c);
 assert.equal(decide("find . -iname '.[G]IT' -delete")?.decision,'deny');
 // 残る誤検出：範囲（-）等を含むと任意の文字列になる。2つの括弧式の間の ache も含めて名前全体を覆い、.git にも一致する。
 for(const c of ['rm -rf [Cc]ache[0-9]','rm -rf *.[a-z][0-9]t'])assert.equal(decide(c)?.decision,'deny',c);
 // 前後を合わせて名前全体と照合するので、.g[i]git の .g と git は同じ g を共有できない。
 for(const pattern of ['.g*other[','.g?other[','*.py[co]','*.sw[po]','*~[0-9]','.g[i]git',
  '[Bb]uild','[Bb]uild*','[Tt]mp-*','[Dd]ist-*','[Mm]akefile']){
  for(const c of ['rm -rf '+pattern,`find src -name '${pattern}' -delete`,`find . -name '${pattern}' -delete`])
   assert.equal(decide(c),null,c);
 }
 for(const c of ['rm -rf x[','rm -rf foo[','rm -rf a[b]c','rm -rf build*','rm -rf build*[','rm -rf [Dd]ebug*/obj',
  'rm -rf .g[x].',"find . -name 'o[x]efs' -delete","find src -name '[.]GIT' -delete",
  "find . -name '.[g]it\\*' -delete","find . -name '.[g]it\\?' -delete",
  "find . -name 'x[' -delete","find . -name 'foo[' -delete","find . -name '.G[' -delete",
  "rm -rf '.[![:digit:]]it'","rm -rf '.g['*",'rm -rf .g*\\[',"find . -name '.g\\[*' -delete"])
  assert.equal(decide(c),null,c);
 for(const c of ["find . -iname '.G[' -delete","find src -iname '[.]GIT' -delete","find . -name 'o[[:alpha:][:digit:]]jects' -delete",
  "find . -name 'obj[' -delete","find . -name 'x[.]idx' -delete","find . -name 'x*' -delete"])
  assert.equal(decide(c)?.decision,'deny',c);
});

test('#2277: quoting a loop variable does not undo glob expansion in the list',()=>{
 for(const pattern of ['.*','*','/tmp/*','~/*','.g*']){
  const c=`for d in ${pattern}; do rm -rf "$d"; done`;
  assert.equal(decide(c)?.decision,'deny',c);
 }
 assert.equal(decide('for d in .*; do rm -rf $d; done')?.decision,'deny');
 assert.equal(decide('select d in .g*; do rm -rf "$d"; done')?.decision,'deny');
 assert.equal(decide(`X='*'; rm -rf "$X"`)?.decision,'deny');
 assert.equal(decide(`X='.g*'; rm -rf $X`)?.decision,'deny');
 assert.equal(decide(`X='.g*'; rm -rf "$X"`),null);
 assert.equal(decide('for d in build dist; do rm -rf "$d"; done'),null);
});

test('#2277: quoted glob characters name literal paths, including real symlinks',t=>{
 const dir=tempDir('asc-delete-quoted-');t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const at=command=>deleteDecision({tool_name:'Bash',cwd:dir,tool_input:{command}},{...options,roots:[dir]});
 fs.symlinkSync('/usr/share',path.join(dir,'build1'));
 fs.symlinkSync('.',path.join(dir,'link[1]'));
 fs.mkdirSync(path.join(dir,'packages/a'),{recursive:true});
 fs.symlinkSync('/usr/share',path.join(dir,'packages/a/build1'));
 for(const c of ["rm -rf 'build[1]/dist'",'rm -rf "build[1]"/dist','rm -rf build\\[1\\]/dist',
  'rm -rf "build[1]"/*',"rm -rf '*'","rm -rf '.g*'","rm -rf '.gi?'","rm -rf '.[g]it'","rm -rf '.g*'/*",
  "rm -rf '.g*'?","rm -rf packages/*/'build[1]'/dist","rm -rf packages/*/'build[1]'/dist/",
  "rm -rf '.g*'/*/","rm -rf '.g*'//./*/","rm -rf packages//./*/'build[1]'//./dist/"])
  assert.equal(at(c),null,c);
 // A literal backslash in a quoted part stays a literal one in the pattern (two of them in the link's name).
 fs.symlinkSync('/usr/share',path.join(dir,'a\\\\*x'));
 assert.equal(at("rm -rf 'a\\\\*'/dist"),null);
 // A closed span of plain characters matches only those characters: build[2] cannot name the link build1.
 assert.equal(at('rm -rf build[2]/dist'),null);
 assert.equal(at('rm -rf other[2]/dist'),null);
 fs.symlinkSync('/usr/share',path.join(dir,'packages/a/build[1]'));
 for(const c of ["rm -rf 'link[1]/.git'","rm -rf 'link[1]'/.g*","rm -rf '.git'","find . -name '.g*' -delete"])
  assert.equal(at(c)?.decision,'deny',c);
 formerAsksPass(at,FORMER_ASK.quoted);
});

test('#2277: shells read code on stdin after option values, scripts and cat receive data',()=>{
 for(const shell of ['bash -O extglob','bash -o pipefail','bash -eo pipefail','bash --rcfile file','sh -s -- arg','zsh -o globdots',
  'bash -oe pipefail','bash -Oe extglob','bash -oO pipefail extglob','bash --unknown value']){
  for(const input of [" <<'EOF'\nrm -rf ~\nEOF"," <<<'rm -rf ~'"])
   assert.equal(decide(shell+input)?.decision,'deny',shell+input);
  assert.equal(decide(shell+" <<<'rm -rf ./build'"),null,shell);
 }
 for(const c of ['cat','bash script.sh','bash -O extglob script.sh','bash -oe pipefail script.sh','bash -o pipefail -c cat','bash -- script.sh'])
  assert.equal(decide(c+" <<<'rm -rf ~'"),null,c);
 for(const shell of ['bash -c -e','bash -co pipefail','bash -ocO pipefail extglob','bash -c --unknown value']){
  assert.equal(decide(shell+" 'rm -rf ~'")?.decision,'deny',shell);
  // #2681: the shell code of find -exec and xargs gets its targets at run time; not read, so it passes.
  for(const c of ["find build -exec "+shell+" 'rm -rf \"$1\"' sh {} +","xargs "+shell+" 'rm -rf \"$1\"'"])
   assert.equal(decide(c),null,c);
 }
 assert.equal(decide("bash -co pipefail 'echo ok' 'rm -rf ~'"),null);
 for(const c of ["bash script.sh -c 'rm -rf ~'","bash -- -e <<<'rm -rf ~'","bash -o -c 'rm -rf ~'"])
  assert.equal(decide(c)?.decision,'deny',c);
});

test('#2271: check existing symlinks before normalising a recursive deletion, even for a missing leaf',t=>{
 const dir=tempDir('asc-delete-link-');t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 // Only the hook reads these paths. No deletion command is executed.
 fs.symlinkSync('/usr/share',path.join(dir,'link'));
 fs.symlinkSync('missing',path.join(dir,'dangling'));
 fs.symlinkSync('loop',path.join(dir,'loop'));
 fs.mkdirSync(path.join(dir,'work'));fs.symlinkSync('work',path.join(dir,'local'));
 fs.symlinkSync('.',path.join(dir,'root'));
 const at=command=>deleteDecision({tool_name:'Bash',cwd:dir,tool_input:{command}},{...options,roots:[dir]});
 for(const c of ['rm -rf root/.git','find -L root -delete'])
  assert.equal(at(c)?.decision,'deny',c);
 // #2681: a dangling or looping link cannot be resolved; not read, so it passes.
 for(const c of ['rm -rf dangling/data','find -L dangling -delete','rm -rf loop/sub','rm -rf local/sub','find -H local -delete','rm -rf missing/sub','rm -rf link'])
  assert.equal(at(c),null,c);
 formerAsksPass(at,FORMER_ASK.links,dir);
});

test('#2271: find -L and -follow can traverse links below each starting point, deny still wins',t=>{
 const dir=tempDir('asc-find-follow-');t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const at=command=>deleteDecision({tool_name:'Bash',cwd:dir,tool_input:{command}},{...options,roots:[dir]});
 fs.mkdirSync(path.join(dir,'build'));
 fs.symlinkSync('/usr/share',path.join(dir,'build/h'));
 for(const c of ['find -L .git -delete','find / -follow -delete','find -L build -exec rm -rf .git {} +',
  'find build -follow -delete; rm -rf /'])assert.equal(at(c)?.decision,'deny',c);
 for(const c of ['find -H build -delete','find build -name "*.log" -delete','find -L build -print','rm -r build',
  "find build -name '-follow' -delete","find build -iname '-follow' -delete",'find -L -P build -delete',
  'find -L -H build -delete','find build -exec rm -rf out {} +','find build -exec echo -follow \\; -delete'])
  assert.equal(at(c),null,c);
 formerAsksPass(at,FORMER_ASK.follow);
});

test('#2271: a root glob that reaches a dot entry is denied regardless of shell settings',t=>{
 const dir=tempDir('asc-delete-dot-');t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const at=command=>deleteDecision({tool_name:'Bash',cwd:dir,tool_input:{command}},{...options,roots:[dir]});
 for(const d of ['.git/objects/pack','.git/refs','packages/a/node_modules','app/node_modules'])
  fs.mkdirSync(path.join(dir,d),{recursive:true});
 fs.writeFileSync(path.join(dir,'.git/HEAD'),'');
 for(const c of ['shopt -s dotglob; rm -rf */objects','shopt -s nullglob dotglob globstar; find */objects -delete',
  'GLOBIGNORE=x; rm -rf */refs','export GLOBIGNORE=x; rm -rf */refs','GLOBIGNORE=x rm -rf */refs',
  'setopt globdots; rm -rf */objects','setopt glob_dots; rm -rf */objects','setopt GLOB_DOTS; rm -rf */objects',
  'set -o Glob_Dots; rm -rf */objects','set -oGLOB_DOTS; rm -rf */objects',"bash -O dotglob -c 'rm -rf */objects'",
  "bash -O dotglob <<'EOF'\nrm -rf */objects\nEOF","eval 'shopt -s dotglob'; rm -rf */objects",
  'shopt -s "$opt"; rm -rf */objects','setopt $opt; rm -rf */objects',
  "zsh -o globdots -c 'rm -rf */objects'","env BASHOPTS=dotglob bash -c 'rm -rf */objects'",
  's=shopt; $s -s dotglob; rm -rf */objects','. ./opts.sh; rm -rf */objects','rm -rf */objects',
  'rm -rf */obj*','rm -rf */obj[e]cts','rm -rf */obj[a-z]','rm -rf */HEAD','rm -rf */H?AD','rm -rf */o*/pack','rm -rf **/pack']){
  const result=at(c);
  assert.equal(result?.decision,'deny',c);
  assert.match(result.reason,/中身全部/,c);
 }
 for(const c of ['rm -rf **/*.py[co]','rm -rf **/*.sw[po]','rm -rf **/*~[0-9]',
  'rm -rf packages/*/node_modules','rm -rf */node_modules','shopt -s nullglob; rm -rf */node_modules',
  'shopt -s dotglob; rm -rf */node_modules','rm -rf */objects/tmp*','rm -rf */obj[x]',
  'shopt -u dotglob; rm -rf */node_modules','setopt extendedglob; rm -rf */node_modules',
  'echo "shopt -s dotglob" GLOBIGNORE=x; rm -rf */node_modules','shopt -s dotglob; rm -rf packages/*/node_modules'])
  assert.equal(at(c),null,c);
 // Intentionally deny even ordinary cleanup when a shell could also select .cache/node_modules.
 fs.mkdirSync(path.join(dir,'.cache/node_modules'),{recursive:true});
 assert.equal(at('rm -rf */node_modules')?.decision,'deny');
 assert.equal(at('rm -rf packages/*/node_modules'),null);
});

test('#2271: check dot symlinks and deny when the root glob cannot be checked',t=>{
 const dir=tempDir('asc-delete-dot-link-');t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const at=command=>deleteDecision({tool_name:'Bash',cwd:dir,tool_input:{command}},{...options,roots:[dir]});
 fs.mkdirSync(path.join(dir,'cache/node_modules'),{recursive:true});
 fs.symlinkSync('cache',path.join(dir,'.alias'));
 assert.equal(at('rm -rf */node_modules')?.decision,'deny');
 assert.equal(at('rm -rf */dist'),null);
 fs.symlinkSync('../shared/.env',path.join(dir,'.env'));
 assert.equal(at('rm -rf */dist'),null,'a dangling dot link cannot lead to dist');
 assert.equal(at('rm -rf .env/dist'),null,'#2681: an explicit dangling parent is not read, so it passes');
 assert.equal(at('rm -rf */node_modules')?.decision,'deny','a different dot link still matches');
 fs.symlinkSync('.loop',path.join(dir,'.loop'));
 assert.equal(at('rm -rf */dist')?.decision,'deny');
});

test('#2271: a failed or over-budget scan of hidden entries denies the root glob',t=>{
 const dir=tempDir('asc-delete-dot-budget-');t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const hidden=path.join(dir,'.cache'),open=fs.opendirSync;
 fs.mkdirSync(hidden);
 const at=()=>deleteDecision({tool_name:'Bash',cwd:dir,tool_input:{command:'rm -rf */dist-*'}},{...options,roots:[dir]});
 let unreadable=true,reads=0,closed=false;
 t.mock.method(fs,'opendirSync',file=>{
  if(file!==hidden)return open(file);
  if(unreadable)throw Object.assign(Error('unreadable'),{code:'EACCES'});
  return {readSync:()=>++reads<=17000?{name:'other'}:null,closeSync:()=>{closed=true;}};
 });
 assert.equal(at()?.decision,'deny');
 unreadable=false;
 assert.equal(at()?.decision,'deny');
 assert.ok(reads>0&&reads<=16384);
 assert.ok(closed);
});

test('#2271: parent globs pass for ordinary directories; a root glob or .git is still denied',t=>{
 const dir=tempDir('asc-delete-glob-');t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const at=command=>deleteDecision({tool_name:'Bash',cwd:dir,tool_input:{command}},{...options,roots:[dir]});
 for(const d of ['packages/a/node_modules','apps/web/dist','link/normal'])fs.mkdirSync(path.join(dir,d),{recursive:true});
 for(const c of ['rm -rf packages/*/node_modules','find apps/*/dist -delete','rm -rf ./**/__pycache__','rm -rf ./build',
  'rm -rf missing/*/dist','rm -rf */tmp','find -H apps/* -name "*.log" -delete'])
  assert.equal(at(c),null,c);
 fs.symlinkSync('/usr/share',path.join(dir,'link/out'));
 fs.symlinkSync('link',path.join(dir,'alias'));
 fs.symlinkSync('/usr/share',path.join(dir,'packages/a/cache'));
 for(const c of ['rm -rf link/n*/x','rm -rf packages/*/node_modules','rm -rf link/*','find link/* -delete'])
  assert.equal(at(c),null,c);
 for(const c of ['rm -rf ./*','rm -rf ./**','rm -rf ./**/.git','rm -rf .git/*/tmp','rm -rf link/*/x; rm -rf /',
  'rm -rf .*/objects','rm -rf .*/build','rm -rf .?*/refs'])
  assert.equal(at(c)?.decision,'deny',c);
 formerAsksPass(at,FORMER_ASK.globs);
});

test('#2271: copies, moves and links before a deletion pass; a deny in the same command still wins',t=>{
 const dir=tempDir('asc-delete-missing-');t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const at=command=>deleteDecision({tool_name:'Bash',cwd:dir,tool_input:{command}},{...options,roots:[dir]});
 fs.mkdirSync(path.join(dir,'existing'));
 fs.mkdirSync(path.join(dir,'build'));
 fs.symlinkSync('build',path.join(dir,'alias'));
 fs.symlinkSync('missing',path.join(dir,'dangling'));
 fs.symlinkSync('/usr/share',path.join(dir,'build/h'));
 // The former mv src dst / cp src dst expectations stopped unrelated cleanups. Neither writes an ancestor.
 for(const c of ['mv src dst && rm -rf existing/tmp','cp src dst && rm -rf missing/data',
  'rm -rf dist && cp -r public dist','mv build build.old && rm -rf build.old','cp src dst; rm -rf dst2/tmp','cp src dst; rm -rf ds[x]/data',
  'cp -t other dst; rm -rf dst/x','cp -- -s dst; rm -rf other','cp --target-directory=elsewhere src; rm -rf src/tmp',
  'mv -T build dangling; rm -rf other',
  'mkdir -p out && rm -rf out/tmp','echo "ln -s ~ l" && rm -rf l/data','ln -s ~ l && rm -f l','rm -rf ./build'])
  assert.equal(at(c),null,c);
 assert.equal(at('ln -s ~ l && rm -rf ./build && rm -rf /')?.decision,'deny');
 formerAsksPass(at,FORMER_ASK.copies);
});

test('#2829: loops, functions, background jobs and a replaced directory or link that delete through a link pass',t=>{
 const dir=tempDir('asc-delete-order-');t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const at=command=>deleteDecision({tool_name:'Bash',cwd:dir,tool_input:{command}},{...options,roots:[dir]});
 fs.symlinkSync(HOME,path.join(dir,'other'));
 fs.mkdirSync(path.join(dir,'build'));
 formerAsksPass(at,FORMER_ASK.loops);
 const link=path.join(dir,'l');
 fs.mkdirSync(link);
 formerAsksPass(at,FORMER_ASK.replaced.slice(0,1));
 fs.renameSync(link,path.join(dir,'local'));
 fs.symlinkSync('local',link);
 formerAsksPass(at,FORMER_ASK.replaced.slice(1));
});

const state=t=>{const dir=tempDir('asc-delete-hook-');t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));return {stateDir:path.join(dir,'state'),decision:options};};
test('hook output: a deny alone; every other call is the edit-context output byte for byte',t=>{
 const o=state(t);
 const call=(command,sid)=>({session_id:sid,cwd:REPO,tool_name:'Bash',tool_input:{command}});
 const denied=JSON.parse(preToolUse(call('rm -rf /','s1'),o)).hookSpecificOutput;
 assert.deepEqual(Object.keys(denied),['hookEventName','permissionDecision','permissionDecisionReason']);
 assert.equal(denied.hookEventName,'PreToolUse');assert.equal(denied.permissionDecision,'deny');
 // A denied call does not use up the guidance: the rewritten command gets it.
 assert.match(JSON.parse(preToolUse(call('echo x > src/a.mjs','s1'),o)).hookSpecificOutput.additionalContext,/ASCの案内/);
 const o2=state(t),o3=state(t);
 for(const [c,sid] of [['npm test','a'],['echo x > src/a.mjs','b'],['rm -rf node_modules','c'],['git commit -m "rm -rf /"','d']]){
  assert.equal(preToolUse(call(c,sid),o2),editContext(call(c,sid),{stateDir:o3.stateDir}).output,c);
 }
 assert.equal(preToolUse(call('npm test','e'),o2),'','no write, no deletion: nothing');
});
test('#2271: a decision that throws is ignored without exposing the error (#2829: no ask)',t=>{
 const o=state(t),o2=state(t);
 const call={session_id:'f',cwd:REPO,tool_name:'Bash',tool_input:{command:'echo x > src/a.mjs'}};
 DECISIONS.push(()=>{throw new Error('boom');});
 try{
  const out=preToolUse(call,o);
  assert.equal(out,editContext(call,{stateDir:o2.stateDir}).output);
  assert.doesNotMatch(out,/boom|permissionDecision/);
 }finally{DECISIONS.pop();}
 assert.equal(deleteDecision({tool_name:'Bash',tool_input:{command:42}},options),null);
 assert.equal(deleteDecision(null,options),null);
});
test('CLI: the hook denies in its process, and a non-deletion gives exactly the output it gave before',t=>{
 const dir=tempDir('asc-delete-cli-');t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const run=input=>spawnSync(process.execPath,[cli,'edit-context','--hook'],{encoding:'utf8',input:JSON.stringify(input),env:{...process.env,TMPDIR:dir}});
 const r=run({session_id:'cli',cwd:dir,tool_name:'Bash',tool_input:{command:'rm -rf /'}});
 assert.equal(r.status,0);assert.equal(JSON.parse(r.stdout).hookSpecificOutput.permissionDecision,'deny');
 const plain=run({session_id:'cli',cwd:dir,tool_name:'Bash',tool_input:{command:'ls -la'}});
 assert.equal(plain.status,0);assert.equal(plain.stdout,'');assert.equal(plain.stderr,'');
});

test('#2186: outside any Git repository a non-POSIX cwd still ends (a child process, so a loop fails by timeout, not hang)',t=>{
 const dir=tempDir('asc-delete-roots-');t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const mod=new URL('../src/delete-guard.mjs',import.meta.url).href;
 const code=`import {repositoryRoots} from ${JSON.stringify(mod)};for(const c of ['C:\\\\Users\\\\me\\\\proj','C:/Users/me/proj','relative/dir','.'])process.stdout.write(JSON.stringify(repositoryRoots(c))+'\\n');`;
 const r=spawnBounded(process.execPath,['--input-type=module','-e',code],{cwd:dir,encoding:'utf8'});
 assert.equal(r.error,undefined);assert.equal(r.status,0,r.stderr);
 assert.deepEqual(r.stdout.trim().split('\n').map(l=>JSON.parse(l)),[[],[],[],[]]);
});
test('#2186: an inherited $TMPDIR or $HOME is the hook\'s own value when absolute and not the root; a value not known passes (#2681)',()=>{
 const T=options.tempDirs[0];
 const at=(command,env)=>deleteDecision({tool_name:'Bash',cwd:REPO,tool_input:{command}},{...options,env});
 const env={TMPDIR:`${T}/`,HOME};
 // Passes: an entry of the temp directory.
 for(const c of ['rm -rf "$TMPDIR/x"','rm -rf $TMPDIR/asc-work','rm -rf "${TMPDIR}x"','rm -rf "${TMPDIR}/y"','find "$TMPDIR/w" -delete','T2="$TMPDIR/a"; rm -rf "$T2"'])assert.equal(at(c,env),null,c);
 // Still refused: the roots, home itself and entries right under it, outside home, unknown or unset variables,
 // modifiers, command substitution, xargs, and a value that is not absolute, is the root or holds white space.
 const denied=['rm -rf "$TMPDIR"','rm -rf $TMPDIR/*','rm -rf "$TMPDIR/.."','rm -rf "$HOME"','rm -rf $HOME/','rm -rf $HOME/*','rm -rf "$HOME/Documents"',
  'rm -rf "$HOME/../x"'];
 for(const c of denied){const r=at(c,env);assert.equal(r?.decision,'deny',`${c} -> ${JSON.stringify(r)}`);}
 // #2681: a value the guard cannot know (modifiers, unknown or unset variables, substitution, xargs, the inherited value
 // inside sh -c, or an inherited value that is not a usable absolute path) is not read, so it passes.
 for(const c of ['rm -rf "${HOME%/*}/x"','rm -rf "$OTHER/x"','rm -rf "$TMP/x"','rm -rf "$(echo $TMPDIR)/x"','ls | xargs rm -rf',
  'sh -c \'rm -rf "$HOME"\'','bash -c "rm -rf \\$TMPDIR"'])assert.equal(at(c,env),null,c);
 for(const bad of [{},{TMPDIR:'',HOME:''},{TMPDIR:'/',HOME:'/'},{TMPDIR:'tmp',HOME:'home/u'},{TMPDIR:'/a b',HOME:'/home/a b'},{TMPDIR:'//',HOME:'/./'}]){
  for(const c of ['rm -rf "$TMPDIR/x"','rm -rf $HOME/.npm/_cacache'])assert.equal(at(c,bad),null,`${c} ${JSON.stringify(bad)}`);
 }
 assert.equal(at('HOME=/tmp/h; rm -rf "$HOME/x"',env),null);
 formerAsksPass(c=>at(c,env),FORMER_ASK.inherited);
});
test('#2186 review: an assignment, env, unset, eval, source or a function that may change $TMPDIR or $HOME keeps them unknown',()=>{
 const T=options.tempDirs[0];
 const at=(command,env={TMPDIR:`${T}/`,HOME})=>deleteDecision({tool_name:'Bash',cwd:REPO,tool_input:{command}},{...options,env});
 // the one form read as setting the root: the function body is read
 const READ_ROOT=new Set(['f(){ TMPDIR=/; }; f; rm -rf "$TMPDIR/etc"']);
 for(const c of ['TMPDIR=$HOME sh -c \'rm -rf "$TMPDIR/Documents"\'','env TMPDIR=/ bash -c \'rm -rf $TMPDIR/home/u/x\'','unset TMPDIR; rm -rf "$TMPDIR/etc"',
  'eval \'TMPDIR=/\'; rm -rf "$TMPDIR/etc"','export -n TMPDIR; sh -c \'rm -rf "$TMPDIR/etc"\'','source ./x.sh; rm -rf "$TMPDIR/a"','. ./x.sh; rm -rf "$TMPDIR/a"',
  'f(){ TMPDIR=/; }; f; rm -rf "$TMPDIR/etc"','function f { :; }; rm -rf "$TMPDIR/a"','read TMPDIR; rm -rf "$TMPDIR/a"','HOME=/ sh -c \'rm -rf "$HOME/.npm/x"\'',
  'declare -n R=TMPDIR; rm -rf "$TMPDIR/a"','printf -v HOME %s /; rm -rf "$HOME/.npm/x"']){
  // #2681: the value is unknown, so the target is not read and the command passes; a function that sets the root is still read.
  const r=at(c);assert.equal(r?.decision??'pass',READ_ROOT.has(c)?'deny':'pass',`${c} -> ${JSON.stringify(r)}`);
 }
 // A copy of $HOME keeps the home checks; a cd into it leaves the directory unknown.
 for(const c of ['H="$HOME"; rm -rf "$H/Documents"','D=$HOME/Documents; rm -rf "$D"']){
  const r=at(c);assert.equal(r?.decision,'deny',`${c} -> ${JSON.stringify(r)}`);
 }
 for(const c of ['for d in "$HOME/Documents"; do rm -rf "$d"; done','cd "$HOME" && rm -rf Documents','cd $HOME/.npm && rm -rf _cacache'])assert.equal(at(c),null,c);
 // Only a usual temp directory is used as $TMPDIR (the Bash tool may have another value from a shell rc file).
 for(const TMPDIR of ['/h/u','/h/u/tmp','/r/repo','/opt/t'])assert.equal(at('rm -rf "$TMPDIR/x"',{TMPDIR,HOME}),null,TMPDIR);
 for(const TMPDIR of ['/tmp','/tmp/claude-1/','/private'+T+'/','/var/tmp/u'])assert.equal(at('rm -rf "$TMPDIR/x"',{TMPDIR,HOME}),null,TMPDIR);
});
test('#2186 re-review: the inherited values are used only in a plain command (allowlisted names, no substitution or here-document)',()=>{
 const T=options.tempDirs[0];
 const at=command=>deleteDecision({tool_name:'Bash',cwd:REPO,tool_input:{command}},{...options,env:{TMPDIR:`${T}/`,HOME}});
 for(const c of ['unset TMP""DIR; rm -rf "$TMPDIR/etc"','printf -v TM\'\'PDIR %s /; rm -rf "$TMPDIR/etc"','a=TMP; b=DIR; printf -v "$a$b" %s /; rm -rf "$TMPDIR/etc"',
  'sh -c \'. ./x.sh; rm -rf "$TMPDIR/a"\'','bash -c ". ./x.sh && rm -rf \\"\\$TMPDIR/a\\""','BASH_ENV=./x.sh bash -c \'rm -rf "$TMPDIR/a"\'','sudo sh -c \'rm -rf "$TMPDIR/etc"\'',
  'sudo rm -rf "$TMPDIR/a"','getopts x TMPDIR; rm -rf "$TMPDIR/a"','let x=1; rm -rf "$TMPDIR/a"','set -a; rm -rf "$TMPDIR/a"','if true; then rm -rf "$TMPDIR/a"; fi',
  'cat <<EOF\nx\nEOF\nrm -rf "$TMPDIR/a"','echo $(true); rm -rf "$TMPDIR/a"','x=$(true); rm -rf "$TMPDIR/a"',
  'X=/rm unset TMPDIR; rm -rf "$TMPDIR/etc"','X=/rm printf -v TMPDIR %s /; rm -rf "$TMPDIR/etc"','BASH_ENV=./git bash -c \'rm -rf "$TMPDIR/a"\'',
  'cd() ( : ); cd /tmp/x; rm -rf "$TMPDIR/a"','rm() { :; }; rm -rf "$TMPDIR/a"','true {TMPDIR}>/dev/null; rm -rf "$TMPDIR/x"','IFS=/; rm -rf $TMPDIR/x','true; (( TMPDIR=5 )); rm -rf "$TMPDIR/x"',
  'echo $((TMPDIR=5)); rm -rf "$TMPDIR/x"','echo $[TMPDIR=0]; rm -rf "$TMPDIR/x"','echo ${PWD:TMPDIR=0}; rm -rf "$TMPDIR/x"']){
  // #2681: each leaves $TMPDIR unknown; the target is not read, so the command passes.
  const r=at(c);assert.equal(r,null,`${c} -> ${JSON.stringify(r)}`);
 }
 // Plain commands next to the deletion keep it passing.
 for(const c of ['git add . && rm -rf "$TMPDIR/x"','mkdir -p "$TMPDIR/x" && rm -rf "$TMPDIR/x"','cd "$TMPDIR" && rm -rf x','ls; rm -rf "$TMPDIR/x"','find . -name "*.log" -print; rm -rf "$TMPDIR/x"'])assert.equal(at(c),null,c);
 // cd without an argument goes to the $HOME the command assigned.
 assert.equal(at('HOME=/; cd; rm -rf etc')?.decision,'deny');
});
// #2186, #2681 (nesting depth): the guard reads 3 levels of sh -c, eval, $(…), `…`, <(…) and a here-document into a shell.
// Code nested deeper is not read; like any target not read, it passes (only a root read in the text is refused).
const sq=s=>`'${s.replaceAll("'","'\\''")}'`;
const nest=(k,inner,f)=>{let s=inner;for(let i=0;i<k;i++)s=f(s);return s;};
const SUB=s=>`echo $(${s})`,SH=s=>`sh -c ${sq(s)}`,BASH=s=>`bash -c ${sq(s)}`;
test('#2186, #2681: code nested past the depth bound is not read as code, but a root written in it is refused; a target not written passes',()=>{
 const deep=[];
 for(const k of [4,5])for(const f of [SUB,SH,BASH])deep.push(nest(k,'rm -rf ~',f),nest(k,'r"m" -rf ~',f),nest(k,'r\\m -rf ~',f),nest(k,"r$'m' -rf ~",f),nest(k,'r$"m" -rf ~',f));
 deep.push('eval eval eval eval rm -rf ~','eval eval eval eval eval rm -rf ~','eval eval eval eval r\\\\m -rf \\~',
  // $(…) and `…` mixed; process substitution; a here-document into bash; wrappers before sh -c
  'echo $(echo `echo $(echo \\`rm -rf ~\\`)`)','diff <(echo $(echo $(echo $(rm -rf ~)))) x',
  'bash <<EOF\necho $(echo $(echo $(echo $(rm -rf ~))))\nEOF',nest(4,'rm -rf ~',s=>`env X=1 sh -c ${sq(s)}`),nest(4,'rm -rf ~',s=>`sudo sh -c ${sq(s)}`),
  nest(4,'find / -delete',SUB),nest(4,'ls | xargs rm -rf',SH),
  // the shell code that find -exec and xargs run (codeDeletes), nested past the bound with rm spelled apart
  `find . -exec sh -c ${sq(nest(3,'r"m" -rf "$1"',SH))} _ {} \\;`,`ls | xargs sh -c ${sq(nest(3,'r\\m -rf "$@"',SH))} _`);
 // #2681 review: past the bound only the targets written in the text are read; these name no target (xargs, "$1", "$@")
 // (review 013 M2: the find from the repository root gives what it finds to the deleting code, so . is read and refused)
const NOT_WRITTEN=new Set([nest(4,'ls | xargs rm -rf',SH),`ls | xargs sh -c ${sq(nest(3,'r\\m -rf "$@"',SH))} _`]);
 for(const c of deep){const r=decide(c);assert.equal(r?.decision??'pass',NOT_WRITTEN.has(c)?'pass':'deny',`${c} -> ${JSON.stringify(r)}`);}
 // The same at 2 and 3 levels is read, and the root is refused.
 for(const c of [nest(3,'rm -rf ~',SUB),nest(3,'rm -rf ~',SH),'eval eval eval rm -rf ~','echo $(echo `echo \\`rm -rf ~\\``)'])assert.equal(decide(c)?.decision,'deny',c);
 assert.equal(decide(nest(4,'rm -rf ~',SUB))?.decision,'deny');
});
test('#2186, #2681: deep nesting passes, with or without a deletion',()=>{
 for(const c of [nest(4,'ls',SUB),nest(5,'echo hi',SH),nest(4,'git status',BASH),'eval eval eval eval echo ok',nest(4,'cp a b',SUB)])assert.equal(decide(c),null,c);
 // #2681: what the guard cannot read passes; it is no longer refused by its depth.
 for(const c of [nest(4,'rm -rf /tmp/w',SUB),nest(4,'rm -f x',SUB),nest(4,'grep -rn "rm -rf" src',SH)])assert.equal(decide(c),null,c);
});
test('#2186: a backquote escaped inside backquotes is a nested substitution, read with the escapes removed (it ended the outer one)',()=>{
 assert.deepEqual(lex('echo `echo \\`rm -rf ~\\``')[1].subs,['echo `rm -rf ~`']);
 assert.deepEqual(substitutionsIn('a `b \\`c\\` \\$X \\\\` d'),['b `c` $X \\']);
 assert.deepEqual(lex('x="`echo \\`id\\``"')[0].subs,['echo `id`']);
 // An unclosed backquote still reads to the end, as before.
 assert.deepEqual(lex('echo `ls')[1].subs,['ls']);
});
test('#2186, #2681: the shell code of find -exec or xargs refuses a root written in it; a target from find or the input passes',()=>{
 const WRITTEN=new Set(["find . -exec sh -c 'find / -delete' \\;","ls | xargs sh -c 'find / -delete'","find . -exec sh -c 'f\"ind\" / -delete' \\;",
  `find . -exec sh -c ${sq(nest(3,'find / -delete',SH))} _ {} \\;`]);
 for(const c of [...WRITTEN,"find . -exec sh -c 'find \"$1\" -exec rm {} +' _ {} \\;",
  "find . -exec sh -c 'ls | xargs rm -rf' \\;","ls | xargs sh -c 'find \"$@\" -exec sh -c \"rm -rf \\$1\" _ {} \\;' _",
  `ls | xargs sh -c ${sq(nest(3,'ls | xargs r"m" -rf',SH))} _`,`find . -exec sh -c ${sq(nest(3,"r$'m' -rf \"$1\"",SH))} _ {} \\;`]){
  // #2681: the targets that find or the input give are not read (pass); a root written in the code is refused.
  // Review 013 M2: a find from the repository root (.) that gives what it finds ({}) to the deleting code deletes the root.
  const r=decide(c),root=/^find \. .*\{\}/.test(c);assert.equal(r?.decision??'pass',WRITTEN.has(c)||root?'deny':'pass',`${c} -> ${JSON.stringify(r)}`);
  if(root&&!WRITTEN.has(c))assert.equal(decide(c.replace(/^find \./,'find src')),null,c);
 }
 // Shell code that only reads or lists still passes.
 for(const c of ["find . -exec sh -c 'ls \"$1\"' _ {} \\;","ls | xargs sh -c 'echo \"$@\"' _","find . -name '*.c' -exec sh -c 'find \"$1\" -name x -print' _ {} \\;"])assert.equal(decide(c),null,c);
});
test('#2186 (CodeRabbit): -delete as the value of a find test is a pattern, not the action; the action still deletes',()=>{
 const sh="find . -exec sh -c 'find /tmp -name -delete -print' \\;";
 for(const c of ['find /tmp -name -delete -print',sh,"ls | xargs sh -c 'find /tmp -path -delete -print'"])assert.equal(decide(c),null,c);
 assert.equal(decide('find / -name -delete -delete')?.decision,'deny');
 // a selective find in that code is judged as written directly (review 004 N2; as find / -name x -delete alone)
 assert.equal(decide("find . -exec sh -c 'find / -name x -delete' \\;")?.decision,decide('find / -name x -delete')?.decision);
});
test('#2186, #2681: a find run by find -exec or xargs is refused for a root written in it; $"…" is read as "…" at every depth and a root read is refused',()=>{
 const ROOT_READ=new Set(['find . -exec find / -delete \\;','find . -exec sudo find / -delete \\;','find . -execdir env find / -delete \\;','find . -ok find / -delete \\;',
  "ls | xargs sh -c 'find . -exec find / -delete \\;'",'r$"m" -rf ~',`sh -c 'r$"m" -rf ~'`,'echo $(echo $(echo $(r$"m" -rf ~)))',
  // find without a starting point starts at . (here the repository root); xargs may give it none
  'echo / | xargs find -delete','echo / | xargs -n 1 find -delete']);
 for(const c of ['find . -exec find / -delete \\;','find . -exec sudo find / -delete \\;','find . -execdir env find / -delete \\;','find . -ok find / -delete \\;',
  "ls | xargs sh -c 'find . -exec find / -delete \\;'",'echo / | xargs find -delete','echo / | xargs -n 1 find -delete',
  'r$"m" -rf ~',`sh -c 'r$"m" -rf ~'`,'echo $(echo $(echo $(r$"m" -rf ~)))',`find . -exec sh -c 'r$"m" -rf "$1"' _ {} \\;`]){
  // #2681: a root read in the text is refused; a target that find or the input gives ({} of find -exec) is not read
  // (review 013 M2: from the repository root, find . gives the root itself to the deleting code: refused; from src: passes).
  const r=decide(c),root=/^find \. .*\{\}/.test(c);assert.equal(r?.decision??'pass',ROOT_READ.has(c)||root?'deny':'pass',`${c} -> ${JSON.stringify(r)}`);
  if(root&&!ROOT_READ.has(c))assert.equal(decide(c.replace(/^find \./,'find src')),null,c);
 }
 for(const c of ['find . -exec find {} -name x -print \\;','find /tmp -name -delete -print','echo $"m"','ls | xargs find -name x -print'])assert.equal(decide(c),null,c);
});
