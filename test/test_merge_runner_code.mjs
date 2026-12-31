/**
 * #2709: the code that a program running a string runs (flock -c, script -c, su -c, runuser -c, watch, trap) is read by
 * every gh guard of the merge guard (gh pr merge: mergeCalls; gh api writes: writeCalls; the merge queue: queueCalls)
 * with the one reading the commit guard takes (runnerCode of src/external-change-guard.mjs), as sh -c code is. A shell
 * such a program starts on its input reads a here-document or here-string as sh does; code whose command is named at
 * run time ("$C") and an input not written in the command are not read, and are refused where the command may hold the
 * call (as readings that are cut).
 *
 * Before this change (main at 26e933e3b), every row of the runner tables gave no call (passed). No GitHub is called: the
 * hook reads the command text only.
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {spawnSync} from 'node:child_process';
import {performance} from 'node:perf_hooks';
import {toolDecision} from '../src/edit-context.mjs';
import {mergeCalls,writeCalls,queueCalls} from '../src/merge-guard.mjs';
import {kindsOf} from '../src/write-guidance.mjs';
import {tempDir} from './helpers/temp-dir.mjs';

const H='0123456789abcdef0123456789abcdef01234567',ID='PR_kwDOtest7';
const T0=Date.parse('2026-12-29T00:00:00Z');
function repo(t){
 const root=tempDir('asc-merge-runner-');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const git=(...args)=>{const p=spawnSync('git',args,{cwd:root,encoding:'utf8'});assert.equal(p.status,0,p.stderr);};
 git('init','-q','--template=');git('-c','user.name=t','-c','user.email=t@e','commit','-q','--allow-empty','-m','init');
 return root;
}
const decide=(cwd,command,env={})=>toolDecision({session_id:'s',cwd,tool_name:'Bash',tool_input:{command}},{env,now:T0+1000});
const sq=s=>`'${s.replace(/'/g,`'\\''`)}'`;
const GQL_MERGE=`gh api graphql -f query=${sq('mutation{mergePullRequest(input:{pullRequestId:"x"}){clientMutationId}}')}`;
const ENQUEUE=`gh api graphql -f query=${sq('mutation($id:ID!,$h:GitObjectID!){enqueuePullRequest(input:{pullRequestId:$id,expectedHeadOid:$h}){clientMutationId}}')} -f id=${ID} -f h=${H}`;
const UNBOUND=`gh api graphql -f query=${sq(`mutation{enqueuePullRequest(input:{pullRequestId:"${ID}"}){clientMutationId}}`)}`;

// The programs that run a string as code, each with the ways of giving it (its options as util-linux, procps and bash
// read them), and the same programs behind a launcher or a wrapper.
const RUNNERS=[
 c=>`flock /tmp/l -c ${sq(c)}`,c=>`flock -w 5 /tmp/l -c ${sq(c)}`,c=>`flock /tmp/l --command ${sq(c)}`,
 c=>`flock -x 9 -c ${sq(c)}`,
 c=>`script -q -c ${sq(c)} /dev/null`,c=>`script -qc ${sq(c)} /dev/null`,c=>`script --command ${sq(c)} /dev/null`,
 // review M2: util-linux -t and --timing take no next word (-tfile, --timing=file)
 c=>`script -t -c ${sq(c)} /dev/null`,c=>`script --timing -c ${sq(c)} /dev/null`,c=>`script -qt -c ${sq(c)} /dev/null`,c=>`script --timing=t.log -c ${sq(c)} /dev/null`,
 c=>`su -c ${sq(c)} root`,c=>`su - u -c ${sq(c)}`,c=>`su -l u --command=${sq(c)}`,c=>`su -s /bin/sh u -c ${sq(c)}`,
 c=>`runuser -u u -c ${sq(c)}`,c=>`runuser -l u -c ${sq(c)}`,
 // review Q1: runuser -u user command runs the command itself (as flock file command)
 c=>`runuser -u u ${c}`,c=>`runuser -u u -- ${c}`,c=>`runuser --user=u ${c}`,c=>`runuser --user u -g g ${c}`,
 // re-check N1: a group of one-letter options is read as getopt reads it (a value in the same word)
 c=>`runuser -upostgres ${c}`,c=>`runuser -ujack ${c}`,c=>`runuser -uwww ${c}`,c=>`runuser -u u -gdocker ${c}`,c=>`runuser -lgadmins u -c ${sq(c)}`,
 c=>`su -gstaff -c ${sq(c)}`,c=>`su -s/bin/sh -c ${sq(c)}`,c=>`su -lc ${sq(c)} u`,c=>`su -c${sq(c)}`,
 c=>`flock -w5 /tmp/l -c ${sq(c)}`,c=>`flock -nw 5 /tmp/l -c ${sq(c)}`,c=>`flock -E3 /tmp/l -c ${sq(c)}`,c=>`flock --wait 5 /tmp/l -c ${sq(c)}`,
 // re-check 2 N2: a long option by a prefix that names one option only (getopt_long)
 c=>`script --c ${sq(c)} /dev/null`,c=>`script --comm=${sq(c)} /dev/null`,c=>`script --tim -c ${sq(c)} /dev/null`,c=>`flock --w 5 /tmp/l -c ${sq(c)}`,
 c=>`flock --nb /tmp/l -c ${sq(c)}`,c=>`su --c ${sq(c)} u`,c=>`su --sh /bin/sh --comm ${sq(c)}`,c=>`runuser --us u ${c}`,c=>`watch --int 2 ${sq(c)}`,
 c=>`watch -d=permanent ${sq(c)}`,
 // review 004 N3: the last code option given is the one that runs
 c=>`script -c true -c ${sq(c)} /dev/null`,c=>`su -c true -c ${sq(c)} u`,c=>`su -c true --session-command ${sq(c)} u`,c=>`runuser -l u -c true -c ${sq(c)}`,
 c=>`script --command=true -c ${sq(c)} /dev/null`,
 c=>`script -Iinc.log -c ${sq(c)} /dev/null`,c=>`script -qB ioc.log -c ${sq(c)} /dev/null`,c=>`script -tt.log -c ${sq(c)} /dev/null`,
 c=>`watch ${sq(c)}`,c=>`watch -n 1 ${sq(c)}`,c=>`watch -n1 -t ${sq(c)}`,c=>`watch -- ${sq(c)}`,
 c=>`trap ${sq(c)} EXIT`,
 c=>`nice flock /tmp/l -c ${sq(c)}`,c=>`sudo su -c ${sq(c)}`,c=>`sudo -u u runuser -l u -c ${sq(c)}`,c=>`setsid flock /tmp/l -c ${sq(c)}`,
 c=>`mise exec -- script -qc ${sq(c)} /dev/null`,c=>`stdbuf -oL watch -n 2 ${sq(c)}`,c=>`env A=1 su -c ${sq(c)}`,
 c=>`timeout 60 flock /tmp/l -c ${sq(c)}`,c=>`nohup su -c ${sq(c)}`,
 // in nested code and in the commands that find runs
 c=>`sh -c ${sq(`flock /tmp/l -c ${sq(c)}`)}`,c=>`flock /tmp/l -c ${sq(`su -c ${sq(c)}`)}`,c=>`find . -maxdepth 0 -exec flock /tmp/l -c ${sq(c)} \\;`,
];

test('the gh calls in the code of a program that runs a string are read as written directly (新しく止まる)',t=>{
 const root=repo(t);
 for(const r of RUNNERS){
  const m=mergeCalls(r(`gh pr merge 12 --merge --match-head-commit ${H}`));
  assert.deepEqual(m.map(c=>c.head),['ok'],`${r('…')}: gh pr merge`);
  assert.deepEqual(mergeCalls(r('gh pr merge 12')).map(c=>c.head),['missing'],`${r('…')}: gh pr merge without the HEAD`);
  // (find -exec … gh is also refused as written, row unread, as with sh -c: the rows other than it)
  const rows=c=>writeCalls(r(c)).filter(w=>!/^find /.test(w.what)).map(w=>w.row);
  assert.deepEqual(rows('gh api -X PUT repos/o/r/pulls/1/merge'),['merge'],`${r('…')}: REST merge`);
  assert.deepEqual(rows('gh api -X DELETE repos/o/r'),['repoDelete'],`${r('…')}: repository delete`);
  assert.deepEqual(rows(GQL_MERGE),['merge'],`${r('…')}: GraphQL mergePullRequest`);
  assert.deepEqual(queueCalls(r(ENQUEUE)),[{id:ID,sha:H}],`${r('…')}: enqueue (bound, compared with the evidence)`);
  assert.deepEqual(queueCalls(r(UNBOUND)),[{problem:'unbound'}],`${r('…')}: unbound enqueue`);
 }
 // The hook refuses each, with the reason it gives when the call is written directly.
 for(const r of RUNNERS.filter(r=>/^(?:flock \/tmp\/l -c|script -t -c|su -c|runuser -u u -c|runuser -u u gh|watch -n 1|trap|sudo su)/.test(r('gh')))){
  const direct=c=>kindsOf(decide(root,c));
  for(const c of ['gh pr merge 12','gh api -X PUT repos/o/r/pulls/1/merge','gh api -X DELETE repos/o/r',GQL_MERGE,ENQUEUE,UNBOUND]){
   const want=direct(c);
   assert.ok(want.length,`direct ${c}: refused`);
   assert.deepEqual(kindsOf(decide(root,r(c))),want,`${r(c)}: the same refusal as ${c}`);
  }
 }
});

test('watch with the command as its words is read as the shell code it joins them into (新しく止まる)',()=>{
 assert.deepEqual(mergeCalls('watch gh pr merge 12').map(c=>c.head),['missing']);
 // watch -x (--exec, main #2718) runs its words as a command and its arguments: read as the command, as flock file
 // command is (review 019 Q1)
 assert.deepEqual(mergeCalls('watch -x gh pr merge 1').map(c=>c.head),['missing']);
 assert.deepEqual(mergeCalls('watch -n 5 -x gh pr merge 12 --merge --match-head-commit 0123456789abcdef0123456789abcdef01234567').map(c=>c.head),['ok']);
 assert.deepEqual(writeCalls('watch --exec gh api -X PUT repos/o/r/pulls/1/merge').map(w=>w.row),['merge']);
 assert.deepEqual(mergeCalls('watch -x gh pr view 1'),[]);
 assert.deepEqual(mergeCalls('watch -n 5 gh pr merge 12').map(c=>c.head),['missing']);
 assert.deepEqual(writeCalls('watch -n 5 gh api -X PUT repos/o/r/pulls/1/merge').map(w=>w.row),['merge']);
 assert.deepEqual(writeCalls('watch gh api -X DELETE repos/o/r').map(w=>w.row),['repoDelete']);
 // the words are joined: what the shell then reads (the quotes the command had are gone) is judged
 assert.ok(writeCalls(`watch ${GQL_MERGE}`).length,'GraphQL merge behind watch is refused');
});

test('a shell that the program starts on its input reads a here-document or here-string, as sh does (新しく止まる)',t=>{
 const root=repo(t);
 for(const c of ['su u <<EOF\ngh pr merge 12\nEOF','runuser -l u <<EOF\ngh pr merge 12\nEOF','su - u <<< "gh pr merge 12"','script -q <<EOF\ngh pr merge 12\nEOF',
  'su u <<\'EOF\'\ngh pr merge 12\nEOF'])
  assert.deepEqual(mergeCalls(c).map(x=>x.head),['missing'],c);
 assert.deepEqual(writeCalls('su u <<EOF\ngh api -X DELETE repos/o/r\nEOF').map(w=>w.row),['repoDelete']);
 assert.deepEqual(kindsOf(decide(root,'su u <<EOF\ngh api -X DELETE repos/o/r\nEOF')),kindsOf(decide(root,'gh api -X DELETE repos/o/r')));
 // the same as sh: the control
 assert.deepEqual(mergeCalls('sh <<EOF\ngh pr merge 12\nEOF').map(x=>x.head),['missing']);
});

test('code that is not read from the command text is found where the command may hold the call (#2826: a merge not read is not refused for that)',t=>{
 const root=repo(t);
 const refused=['C="gh pr merge 12"; flock /tmp/l -c "$C"',"C='gh pr merge 12'; flock /tmp/l -c '$C'",'C="gh pr merge 12"; su -c "$C"',
  'C="gh pr merge 12"; watch "$C"','flock /tmp/l -c "$(cat c.sh)" # gh pr merge','echo "gh pr merge 12" | su u','printf "gh pr merge 12" | script -q',
  'C="gh pr merge 12"; runuser -u u -c "X=1 $C"',
  // review M1: the command named at run time behind a wrapper or a launcher, and in a here-document or here-string
  "C='gh pr merge 12'; flock /tmp/l -c 'nice $C'","C='gh pr merge 12'; su -c 'sudo $C'","C='gh pr merge 12'; su -c 'setsid $C'",
  // re-check 2 N2: an option that the table does not take exactly (unknown, a prefix of several, a value where none is
  // taken, a value missing, flock's -c after the file not written whole)
  "flock /tmp/l --command='gh pr merge 12'","flock /tmp/l --comm 'gh pr merge 12'","flock /tmp/l -nc 'gh pr merge 12'","su --s /bin/sh -c 'gh pr merge 12'",
  "script --log x.log -c 'gh pr merge 12' /dev/null","watch -Z 'gh pr merge 12'","su --login=x -c 'gh pr merge 12'","runuser -u u -Z gh pr merge 12",
  "flock -Z /tmp/l -c 'gh pr merge 12'",
  // CodeRabbit (PR #2711): code that the outer shell or xargs changes, and a pipe behind a here-string on another fd
  "C='x; gh pr merge 12'; su -c \"echo $C\" u","C='x; gh pr merge 12'; flock /tmp/l -c \"echo $C\"","C='x; gh pr merge 12'; watch echo $C",
  "printf 'gh pr merge 12' | xargs -I@ flock /tmp/l -c @","echo 'gh pr merge 12' | su u 3<<< true",
  'C="x; gh pr merge 12"; su u <<< "echo $C"','C="x; gh pr merge 12"; su u <<EOF\necho $C\nEOF',
  'C="gh pr merge 12"; su u <<EOF\n$C\nEOF',"C=\"gh pr merge 12\"; su u <<'EOF'\n$C\nEOF",'C="gh pr merge 12"; su u <<< "$C"','C="gh pr merge 12"; script -q <<EOF\nnice $C\nEOF',
  // review 008 M1: a code word that the outer shell changes by brace expansion, a glob or its first character
  'su u -c {"gh pr merge 12",}','flock /tmp/l -c {"gh pr merge 12",}','runuser -u u -c {"gh pr merge 12",}',
  "script -q -c {'gh pr merge 12',} /dev/null","trap {'gh pr merge 12',} EXIT",
  // review 008 M2: the last redirection of fd 0 is the input (a file or a dup after a here-string or here-document)
  "echo 'gh pr merge 12' >/tmp/m; su u <<<true </tmp/m","echo 'gh pr merge 12' | su u 3<&0 <<<true 0<&3",
  "echo 'gh pr merge 12' >/tmp/m; script -q <<<true </tmp/m","echo 'gh pr merge 12' >/tmp/m; su u <<EOF </tmp/m\ntrue\nEOF",
  // re-check 009 N1 (the union of bash and zsh's MULTIOS): every fd 0 here-string is read, and a file before one is input
  "echo 'gh pr merge 12' >/tmp/m; su u </tmp/m <<<true","echo 'gh pr merge 12' >/tmp/m; script -q </tmp/m <<<true",
  // zsh's MULTIOS joins the pipe with a here-string (echo x | cat <<<y prints x and y)
  "echo 'gh pr merge 12' | su u <<<true","echo 'gh pr merge 12' |& su u <<<true","echo 'gh pr merge 12' | script -q /dev/null <<<true"];
 for(const c of refused){
  // cut: code not read (#2826 simplified: not refused by the merge guard for that); missing: a value the text fixes
  // (#2719) makes the code read, as gh pr merge without its HEAD (C="gh pr merge 12"; flock /tmp/l -c "$C"): refused
  const heads=mergeCalls(c).map(x=>x.head);
  assert.ok(heads.length===1&&['cut','missing'].includes(heads[0]),`${c}: ${heads}`);
  // (a cut one may still be refused: words given to the code are judged as the command written directly, #2681)
  if(heads[0]==='missing')assert.ok(kindsOf(decide(root,c)).length,`${c}: hook refuses`);
 }
 for(const c of ['C="gh api -X DELETE repos/o/r"; flock /tmp/l -c "$C"','echo "gh api -X DELETE repos/o/r" | su u',
  'su u -c {"gh api -X PUT repos/o/r/pulls/1/merge",}','flock /tmp/l -c {"gh api -X PUT repos/o/r/pulls/1/merge",}','watch {gh,} api -X PUT repos/o/r/pulls/1/merge',
  "echo 'gh api -X DELETE repos/o/r' >/tmp/m; su u <<<true </tmp/m"]){
  // unread (deep, chosen), or, where a value the text fixes makes the code read (#2719), the write itself
  const w=writeCalls(c).map(x=>x.row==='unread'?x.what:x.row);
  assert.ok(w.length&&w.every(x=>['deep','chosen','repoDelete','merge'].includes(x)),`${c}: ${w}`);
  assert.ok(kindsOf(decide(root,c)).includes('ghapi.deep')||kindsOf(decide(root,c)).length,`${c}: hook refuses`);
 }
 assert.deepEqual(queueCalls('flock /tmp/l -c "$C" # gh api graphql'),[{problem:'deep'}]);
 // re-check 009 N1: every here-document and here-string of fd 0 is read (bash reads the last, zsh all): the merge in an
 // earlier one is read, without its HEAD
 for(const c of ["su u <<<'gh pr merge 12' <<<true","su u <<'EOF' <<<true\ngh pr merge 12\nEOF"]){
  assert.deepEqual(mergeCalls(c).map(x=>x.head),['missing'],c);
  assert.ok(kindsOf(decide(root,c)).length,`${c}: hook refuses`);
 }
 // review 008 M1: a glob in the code word is unread too (the merge read in it, HEAD missing, besides: refused for that)
 assert.deepEqual(mergeCalls('watch gh pr merge 1?').map(x=>x.head),['cut','missing']);
 // and a brace in the program name of the code: unread code (cut), and the program may be gh (chosen): not refused
 assert.deepEqual(mergeCalls('watch {gh,} pr merge 12').map(x=>x.head),['cut','chosen']);
 assert.deepEqual(mergeCalls('watch =gh pr merge 12').map(x=>x.head),['cut','chosen']);
 assert.equal(decide(root,'watch {gh,} pr merge 12'),null);
 assert.deepEqual(kindsOf(decide(root,'watch gh pr merge 1?')),['merge.head']);
});

test('gh whose command or subcommand the shell changes by a glob or a brace expansion is a call not read (#2826: no merge refusal for that)',t=>{
 const root=repo(t);
 // the coordinator's decision on PR #2711: the same class as the code of a runner (the outer shell changes the word)
 for(const c of ['gh pr merg[e] 12','gh pr merg{e,} 12','gh p? merge 12','gh {pr,} merge 12','gh -R o/r pr mer* 12','flock /tmp/l gh pr merg[e] 12',
  "su -c 'gh pr merg[e] 12' u",'gh repo deploy-key delet[e] 1']){
  assert.deepEqual(mergeCalls(c).map(x=>x.head),['chosen'],c);
  assert.ok(!kindsOf(decide(root,c)).some(k=>k.startsWith('merge.')),`${c}: no merge refusal`);
 }
 // gh api whose command is globbed was refused before too (its table reads it as a call not read); it stays refused
 for(const c of ['gh ap[i] -X DELETE repos/o/r','gh {api,} -X PUT repos/o/r/pulls/1/merge','gh ap? graphql -f query=x',
  // new: a globbed command of the write table other than api
  'gh repo delet[e] o/r --yes']){
  assert.ok(writeCalls(c).length,c);
  assert.ok(kindsOf(decide(root,c)).length,`${c}: hook refuses`);
 }
 // the program name the shell changes (a glob, a brace, an expansion or zsh's =) may be gh: found with the word merge
 // in the same command (the coordinator's decision on PR #2711; #2826: not refused by the merge guard for that), and
 // refused with api or repo for the writes
 for(const c of ['{gh,} pr merge 12','g[h] pr merge 12','g? pr merge 12','$G pr merge 12','"$G" pr merge 12','`which gh` pr merge 12','=gh pr merge 12',
  'flock /tmp/l g[h] pr merge 12','sudo {gh,} pr merge 12']){
  assert.deepEqual(mergeCalls(c).map(x=>x.head),['chosen'],c);
  assert.ok(!kindsOf(decide(root,c)).some(k=>k.startsWith('merge.')),`${c}: no merge refusal`);
 }
 for(const c of ['{gh,} api -X DELETE repos/o/r','g[h] api -X PUT repos/o/r/pulls/1/merge',`$G api graphql -f query='mutation{deleteRef(input:{refId:"R"}){clientMutationId}}'`]){
  assert.ok(writeCalls(c).some(w=>w.what==='chosen'),c);
  assert.ok(kindsOf(decide(root,c)).length,`${c}: hook refuses`);
 }
 // gh repo delete is not a call of the write table: the program the shell changes gets what gh itself gets
 assert.deepEqual(kindsOf(decide(root,'{gh,} repo delete o/r --yes')),kindsOf(decide(root,'gh repo delete o/r --yes')));
 // the queue reading names the program name the shell changes (not the depth of nesting); #2826: the merge guard
 // refuses it no longer, the write guard does
 assert.deepEqual(queueCalls('g[h] api graphql --input q.json'),[{problem:'chosen'}]);
 assert.deepEqual(kindsOf(decide(root,'$G api graphql --input q.json')),['ghapi.unread']);
 assert.doesNotMatch(JSON.stringify(decide(root,'$G api graphql --input q.json')),/入れ子/);
 assert.doesNotMatch(JSON.stringify(decide(root,'{gh,} api -X DELETE repos/o/r')),/入れ子/);
 // a reading that starts with gh later in the command reads only its own words: the words before it, of the program
 // that may be gh, stay unread (the coordinator's decision on PR #2711, option 1)
 for(const c of ['$G pr merge 12 --body gh','{gh,} pr merge 12 --body gh','g[h] pr merge 12 -t gh']){
  assert.ok(mergeCalls(c).some(x=>x.head==='chosen'),c);
  assert.ok(!kindsOf(decide(root,c)).some(k=>k.startsWith('merge.')),`${c}: no merge refusal`);
 }
 assert.ok(writeCalls('$G api -X DELETE repos/o/r --jq gh').some(w=>w.what==='chosen'));
 assert.ok(kindsOf(decide(root,'$G api -X DELETE repos/o/r --jq gh')).length);
 assert.deepEqual(queueCalls('$G api graphql --input q.json --jq gh'),[{problem:'chosen'}]);
 // a write of gh api whose method, endpoint or body is not read (review 012 N3)
 for(const c of ['$G api -X DELETE "$EP"','$G api -X DELETE repos/o/$R','$G api -X PUT "$U"','$G api -X PATCH repos/o/r/git/refs/heads/main -F force=$F',
  // and of gh repo sync (review 013 N3)
  '$G repo sync $B','$G -R o/r repo sync $X','$G repo sync "$REPO" $FLAGS',
  // with options between repo and sync (review 014 N3)
  '$G repo -b main sync $B','$G repo --branch main sync $B','$G repo -s o/up sync $B','$G repo --source o/up sync $X','$G repo --branch=main sync $B',
  // with the value of an option written by a variable (review 015 N3)
  '$G repo -b "$BR" sync $B','$G -R "$REPO" repo sync $B','$G -R "$REPO" api -X DELETE "$EP"','$G repo --source "$UP" sync $X','$G --hostname "$H" api -X PUT "$U"'])assert.ok(kindsOf(decide(root,c)).length,`${c}: hook refuses`);
 for(const c of ['$G ap[i] -X DELETE repos/o/r','$G {api,} -X DELETE repos/o/r','$G -R o/r api -X DELETE repos/o/r','$G ap? graphql --input q.json'])assert.ok(kindsOf(decide(root,c)).length,`${c}: hook refuses`);
 // #2826: a merge under a program name the shell changes is not refused for that
 for(const c of ['$G pr merg[e] 12','$G p? merge 12'])assert.equal(decide(root,c),null,c);
 // a launcher named by a variable in front of gh keeps the judgment of gh's own words
 assert.deepEqual(mergeCalls('$RUN gh pr merge 12').map(x=>x.head),['missing']);
 assert.deepEqual(kindsOf(decide(root,'"$(which env)" gh api -X DELETE repos/o/r')),['ghapi.repo']);
 // a program whose literal last segment or glob cannot be gh, and an expansion without the words, pass
 for(const c of ['./bin/merge-*.sh','"$HOME/bin/tool" merge','$HOME/bin/tool merge x','"$PYTHON" scripts/merge.py','$EDITOR merge.txt','m[e]rge.sh x',
  'cd $D && git merge --ff-only origin/main','ls *.txt | grep merge','"$G" pr view 1',
  // the words read as gh's are no call of the guards (the owner's condition: no needless confirmation)
  '"$GIT" merge origin/main','$GIT merge --ff-only origin/main','"$GIT" -C "$W" merge origin/main','"$GIT" repo x','$TOOL api repos/o/r','$G api graphql -f query=x',
  // words whose operation gh could not read either are not judged as gh's: gh's refusal of them is for gh
  '"$CMD" "$@"','"$PY" -m $MOD','"$CMD" -X DELETE x',
  // the test builtin, and a glob that can be no word of the calls (the corpus: an ffmpeg by a variable over *.mp4)
  'until pgrep -f merge-seq.sh >/dev/null; [ $? -ne 0 ]; do sleep 20; done','$F -i *.mp4 2>&1 | grep -E "a|b"','$EDITOR *'])
  assert.equal(decide(root,c),null,`${c}: hook passes`);
 // the words after the operation, gh api's endpoint and quoted words are read as before
 for(const c of ["gh pr list --json number --jq '.[0]'",'gh pr view 1 --jq .x[0]','gh api repos/o/r/issues?state=open','gh api repos/{owner}/{repo}/pulls',
  "gh pr 'merg[e]' 12 --help",'ls *.md && gh pr view 1','gh pr checks 12 --watch -i 5 | grep -E "fail|pass"','gh issue list --label "bug,ui"'])
  assert.equal(decide(root,c),null,`${c}: hook passes`);
});

test('ordinary commands in such a program pass (no new denials)',t=>{
 const root=repo(t);
 const pass=['flock /tmp/l gh pr view 1',"script -c 'gh pr list'","script -q -c 'gh pr list' /dev/null","watch 'gh pr list'",'watch -n 5 gh pr checks 12',
  "su -c 'gh pr view 1'","runuser -u u -c 'gh api repos/o/r/pulls/1'","flock /tmp/l -c 'npm test'",'flock /tmp/l -c \'gh pr view "$N"\'',
  "flock /tmp/l -c 'gh api repos/o/r/pulls/1'","flock /tmp/l -c 'gh api -X POST repos/o/r/issues -f title=x'",'flock /tmp/l -c "$C"','su -c "$C"','watch "$C"',
  "trap 'rm -f /tmp/x.lock' EXIT","trap - EXIT",'su u','script -q /dev/null','echo hi | su u',"flock /tmp/l -c 'git push origin feat/x'",
  'C="gh pr view 1"; flock /tmp/l -c "$C"',"watch 'gh pr merge --help'","su -c 'echo gh pr merge'",
  // review M1: the same forms without gh and merge in the text, and literal here-documents
  'su u <<EOF\n$C\nEOF','su u <<< "$C"',"flock /tmp/l -c 'nice $C'",'su u <<EOF\ngh pr view 1\nEOF','su u <<EOF\ncd $D && npm test\nEOF',
  // review Q1: runuser -u user command is read as that command
  'runuser -u u gh pr view 12','runuser -u u -- npm test',
  // review M2: BSD script -t time file command
  'script -t 0 out.log gh pr view 1',
  // re-check 2 N2: options not read exactly, without gh and merge in the text
  "su --s /bin/sh -c 'npm test'","su -s /bin/bash -c '[[ -n yes ]] && gh api repos/o/r'","su -c '(( 1 )) && gh pr view 1' u",
  "C='x; gh pr merge 12'; su -c 'echo $C' u","su u <<'EOF'\necho $C gh pr view 1\nEOF","su -c 'gh pr merge 12' -c true u","script -c 'gh pr merge 12' -c true /dev/null","watch -Z 'gh pr list'","flock /tmp/l --comm 'npm test'",
  // review 008: the same forms without gh and merge in the text, and a here-document that is the last input
  "su u </tmp/m <<'EOF'\nnpm test\nEOF","su u </tmp/m <<'EOF'\ngh pr view 1\nEOF",'su u <<<true </tmp/m','flock /tmp/l -c {"npm test",}','watch ls *.log',
  "su u 2>/dev/null <<'EOF'\ngh pr view 1\nEOF",'echo hi | su u <<<true'];
 for(const c of pass){
  assert.deepEqual(mergeCalls(c).filter(x=>x.head!=='ok'),[],`${c}: mergeCalls`);
  assert.deepEqual(writeCalls(c),[],`${c}: writeCalls`);
  assert.deepEqual(queueCalls(c),[],`${c}: queueCalls`);
  assert.equal(decide(root,c),null,`${c}: hook passes`);
 }
});

test('runuser -u user command reads the command as its own (review Q1: a bound merge is not refused as unread)',()=>{
 assert.deepEqual(mergeCalls(`runuser -u u gh pr merge 12 --merge --match-head-commit ${H}`).map(c=>c.head),['ok']);
 assert.deepEqual(mergeCalls(`runuser -u u -- gh pr merge 12 --merge --match-head-commit ${H}`).map(c=>c.head),['ok']);
 assert.deepEqual(mergeCalls('runuser -u u gh pr merge 12').map(c=>c.head),['missing']);
 // re-check N1: the user in the same word as -u
 assert.deepEqual(mergeCalls(`runuser -upostgres gh pr merge 12 --merge --match-head-commit ${H}`).map(c=>c.head),['ok']);
 assert.deepEqual(mergeCalls(`runuser -ujack gh pr merge 12 --merge --match-head-commit ${H}`).map(c=>c.head),['ok']);
 // runuser without -u is su: a shell on the input (here-document read; nothing else written is not read)
 assert.deepEqual(mergeCalls('runuser u <<EOF\ngh pr merge 12\nEOF').map(c=>c.head),['missing']);
});

test('the forms that were refused before stay refused (setsid sh -c, mise exec -- sh -c, flock f gh …)',()=>{
 for(const l of ['setsid sh -c','mise exec -- sh -c','nice bash -c']){
  assert.deepEqual(mergeCalls(`${l} ${sq('gh pr merge 12')}`).map(c=>c.head),['missing'],l);
  assert.deepEqual(writeCalls(`${l} ${sq('gh api -X DELETE repos/o/r')}`).map(w=>w.row),['repoDelete'],l);
 }
 assert.deepEqual(mergeCalls('flock /tmp/l gh pr merge 12').map(c=>c.head),['missing']);
 assert.deepEqual(writeCalls('flock /tmp/l gh api -X PUT repos/o/r/pulls/1/merge').map(w=>w.row),['merge']);
 assert.deepEqual(writeCalls(`script /dev/null ${GQL_MERGE}`).map(w=>w.row),['merge']);
});

test('irreversible deletes are still denied, also inside such a program',t=>{
 const root=repo(t);
 for(const c of ['rm -rf /','rm -rf ~'])assert.equal(decide(root,c)?.decision,'deny',c);
 assert.equal(decide(root,"flock /tmp/l -c 'gh api -X DELETE repos/o/r'")?.decision,'deny');
});

// CodeRabbit (PR #2711): the readings of a program that may be gh stay bounded, each word put is read again, and a
// local script whose program is named at run time is not newly refused for the merge queue.
test('a program name the shell changes: bounded readings, words read after one is put, scripts not newly refused',t=>{
 for(const c of ['$G pr'+'{,}'.repeat(18)+' merge 12','$G '+'*'.repeat(40)+'Z merge 12','$G '+'*a'.repeat(40)+'Z merge 12']){
  const s=performance.now();mergeCalls(c);writeCalls(c);queueCalls(c);
  // the work is not counted by #2738's count (it counts the code read and the gh calls judged, not the readings of one
  // word), so the time is the bound: 1 s, well above the few ms these take and below the 2 s and more they took before
  assert.ok(performance.now()-s<1000,`${c.slice(0,24)}: ${Math.round(performance.now()-s)} ms`);
 }
 assert.deepEqual(mergeCalls('$G pr'+'{,}'.repeat(18)+' merge 12').map(c=>c.head),['chosen']);
 assert.deepEqual(mergeCalls('$G p? merg[e] 12').map(c=>c.head),['chosen']);
 assert.deepEqual(mergeCalls('$G {pr,x} m* 12').map(c=>c.head),['chosen']);
 assert.deepEqual(mergeCalls('$F -i *.mp4 out.mp4'),[]);
 assert.deepEqual(mergeCalls('$G '+'*'.repeat(40)+'Z merge 12'),[]);
 const root=repo(t);
 fs.writeFileSync(`${root}/f.sh`,'G=echo; "$G" api graphql --input q.json\n');
 assert.equal(decide(root,'bash f.sh'),null);
 // the same command written in the Bash command stays refused (#2826: by the write guard)
 assert.deepEqual(kindsOf(decide(root,'"$G" api graphql --input q.json')),['ghapi.unread']);
});
