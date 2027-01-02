// The merge refusals these tests hold are on only with ASC_MERGE_GUARD=1 (off by default).
process.env.ASC_MERGE_GUARD='1';
/**
 * #2730: the reading of a Bash command that the external-change guard cannot read whole. #2829: nothing asks; what stays
 * is what feeds the other guards: a variable that the text surely sets to fixed text is read as that text
 * (src/literal-vars.mjs, given to the guard by toolDecision), and the script it names, also after a service read, is
 * judged by the merge and delete guards as when it is written directly. Irreversible deletions and an unbound merge stay
 * denied.
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {toolDecision} from '../src/edit-context.mjs';
import {literalVariants} from '../src/literal-vars.mjs';
import fs from 'node:fs';
import path from 'node:path';
import {tempDir} from './helpers/temp-dir.mjs';

const CWD='/r/repo';
const ENV={HOME:'/home/user',ASC_MERGE_GUARD:'1'};
const tool=c=>toolDecision({session_id:'t2730',tool_name:'Bash',cwd:CWD,tool_input:{command:c}},{env:ENV,platform:'linux'})?.decision??'pass';

test('#2730 irreversible deletions still deny through toolDecision',()=>{
 for(const c of ['rm -rf /','rm -rf ~','git worktree remove .worktrees/a; rm -rf /'])assert.equal(tool(c),'deny',c);
 // the merge HEAD binding: a merge without --match-head-commit is refused
 assert.equal(tool('gh pr merge 1 --merge'),'deny');
 assert.equal(tool('git worktree list; gh pr merge 1 --merge'),'deny');
});

// gh api reads: no method, field or --input is a GET; a quoted variable or substitution in its path passes (as on main),
// an unquoted one may split into a method and stays refused (literal values: a separate Issue)
test('#2730 gh api reads with a quoted variable or substitution in the path pass; an unquoted one is still refused',()=>{
 for(const c of ['id=$(gh run list -L1 --json databaseId -q ".[0].databaseId"); gh api "repos/o/r/actions/runs/$id/jobs"','gh api "repos/o/r/pulls/$(echo 1)/comments"','gh api "repos/$R/pulls/1/comments" --jq ".[].body"'])
  assert.equal(tool(c),'pass',c);
 assert.equal(tool('id=$(gh run list -L1 --json databaseId -q ".[0].databaseId"); gh api repos/o/r/actions/runs/$id/jobs'),'deny');
 assert.equal(tool('gh api -X DELETE "repos/o/r/git/refs/heads/$B"'),'deny');
});

// #2730 (the coordinator's decision on H1): a variable that the text surely sets to fixed text is read as that text in
// the words and redirection targets of the commands that use it (src/literal-vars.mjs, given to the guard by
// toolDecision), so the script it names is judged by the merge guard where it is (#2681: a deletion in a script is not
// read). Any other place that may set it leaves
// the command as written (the script is not located).
test('#2730 a variable set to fixed text is read as its value: the script it names is read where it is',()=>{
 const D=tempDir('asc2730-');
 try{
  fs.writeFileSync(path.join(D,'ok.sh'),'echo hi\n');fs.writeFileSync(path.join(D,'r.sh'),'gh pr merge 1 --admin\n');
  const t=c=>tool(c.replaceAll('@D',D));
  for(const c of ['S=@D; bash "$S/r.sh"','S=@D; bash $S/r.sh','R=@D; cd "$R" && bash r.sh','B=@D; A=$B/r.sh; bash "$A"',
   'export R=@D && cd "$R" && bash r.sh','B=@D && A="$B/r.sh" && bash "$A"',
   // a value built only from such names (initial review 003 H1)
   'B=@D; A=$B; cd "$A" && bash r.sh',
   // a write to a redirection target named by such a variable is the write to that file
   'S=@D; echo "gh pr merge 1 --admin" > "$S/w.sh"; bash "$S/w.sh"',"S=@D; cat > $S/w.sh <<'EOF'\ngh pr merge 1 --admin\nEOF\nbash $S/w.sh"])
   assert.equal(t(c),'deny',c);
  for(const c of ['R=@D; cd "$R" && bash ok.sh',"S=@D; cat > $S/w.sh <<'EOF'\necho hi\nEOF\nbash $S/w.sh"])assert.equal(t(c),'pass',c);
  // a later write of the variable leaves it as written: the script is not located
  assert.equal(t('R=@D; read R; cd "$R" && bash r.sh'),'pass');
  // astra's counterexample: a later write of the variable (here printf -v after command --) leaves it as written
  // (#2739, the allowlist: printf -v is not a way listed, so the script bash runs by "$A" is judged with the whole text:
  // the merge guard refuses it, gh … api being in the text)
  assert.equal(t('A=@D/ok.sh; command -- printf -v A /dev/stdin; gh api /foo | bash "$A"'),'deny');
 }finally{fs.rmSync(D,{recursive:true,force:true});}
});

test('#2730 literalVariants reads the redirection targets of a command with the fixed values',()=>{
 const L=literalVariants('S=/tmp/d; cat > "$S/f" <<EOF\nx\nEOF\nbash "$S/f"',{targets:true});
 const [w]=L.variantsOf(1);
 assert.equal(w.redirs[0].target.v,'/tmp/d/f');
 assert.equal(w.redirs[0].target.expand,false);
 const [r]=L.variantsOf(2);
 assert.deepEqual(r.words.map(x=>x.v),['bash','/tmp/d/f']);
 // a later write of the name: nothing is replaced
 const N=literalVariants('S=/tmp/d; read S; cat > "$S/f" </dev/null',{targets:true});
 // without the options (the merge guards): the targets and a value built from another name stay as written
 assert.equal(literalVariants('S=/tmp/d; cat > "$S/f" </dev/null').variantsOf(1)[0].redirs[0].target.v,'$S/f');
 assert.deepEqual(literalVariants('B=/tmp/d; A=$B/x; bash "$A"').variantsOf(2)[0].words.map(x=>x.v),['bash','$A']);
 assert.deepEqual(literalVariants('B=/tmp/d; A=$B/x; bash "$A"',{chain:true}).variantsOf(2)[0].words.map(x=>x.v),['bash','/tmp/d/x']);
 assert.equal(N.variantsOf(2)[0].redirs[0].target.v,'$S/f');
});

test('#2730 (review 011 N1) a script read only with the values is still judged by the merge guard; a deletion in it is not read (#2681)',()=>{
 const D=tempDir('asc2730-n1-');
 try{
  fs.writeFileSync(path.join(D,'m.sh'),'gh pr merge 1 --admin\n');fs.writeFileSync(path.join(D,'r.sh'),'rm -rf /\n');
  fs.writeFileSync(path.join(D,'ok.sh'),'echo hi\n');
  const t=c=>tool(c.replaceAll('@D',D));
  // read with the values and written directly, the same script is refused; the deletion in r.sh is left to the Host
  for(const [s,want] of [['m.sh','deny'],['r.sh','pass']]){
   assert.equal(t(`R=@D; git -C "$R" worktree list; cd "$R" && bash ${s}`),want,s);
   assert.equal(t(`git -C @D worktree list; cd @D && bash ${s}`),want,s);
  }
  // a harmless script read with the values still passes
  assert.equal(t('R=@D; git -C "$R" worktree list; cd "$R" && bash ok.sh'),'pass');
 }finally{fs.rmSync(D,{recursive:true,force:true});}
});

// #2730 G: a service read before a script (kubectl get pods) is no fetch of the script: the script is judged by the merge
// guard as when it is written alone (#2681: a deletion in it is not read).
test('#2730 G a script run after a service read is judged by the merge guard',()=>{
 const D=tempDir('asc2730g-q1-');
 try{
  fs.writeFileSync(path.join(D,'m.sh'),'gh pr merge 1 --admin\n');fs.writeFileSync(path.join(D,'r.sh'),'rm -rf /\n');
  for(const [s,want] of [['m.sh','deny'],['r.sh','pass']])assert.equal(tool(`kubectl get pods; bash ${D}/${s}`),want,s);
 }finally{fs.rmSync(D,{recursive:true,force:true});}
});

test('#2730 G irreversible deletions and an unbound merge after a service read still deny',()=>{
 for(const c of ['aws s3 ls; rm -rf /','kubectl get pods && rm -rf ~'])assert.equal(tool(c),'deny',c);
 assert.equal(tool('kubectl get pods; gh pr merge 1 --merge'),'deny');
});

// #2730 G (Issue comment 8198012563): after #2756 (the values read again), a script run with cd "$R" after a service read
// is judged by the merge guard as when it is written directly: refused (#2681: a deletion in it is not read)
test('#2730 G a service read before cd "$R" && bash m.sh keeps the refusal of the merge script, and a harmless one passes',()=>{
 const D=tempDir('asc2730g-cd-');
 try{
  fs.writeFileSync(path.join(D,'r.sh'),'rm -rf /\n');fs.writeFileSync(path.join(D,'m.sh'),'gh pr merge 1 --admin\n');
  fs.writeFileSync(path.join(D,'ok.sh'),'echo hi\n');
  for(const pre of ['aws s3 ls','aws sts get-caller-identity','kubectl get pods','kubectl -n prod get pods -o yaml','oc get pods'])
   for(const sep of ['; ',' && ']){
    for(const [s,want] of [['r.sh','pass'],['m.sh','deny']])assert.equal(tool(`R=${D}; ${pre}${sep}cd "$R" && bash ${s}`),want,`${pre}${sep}${s}`);
    assert.equal(tool(`R=${D}; ${pre}${sep}cd "$R" && bash ok.sh`),'pass',`${pre}${sep}ok.sh`);
   }
 }finally{fs.rmSync(D,{recursive:true,force:true});}
});

test('#2756 (L2 of PR #2745) a command a wrapper\'s "$@" makes that only the reading with the values read is refused as written directly',()=>{
 const D=tempDir('asc2756-l2-');
 try{
  fs.writeFileSync(path.join(D,'g.sh'),'gh pr "$@"\n');fs.writeFileSync(path.join(D,'m.sh'),'gh pr merge 1 --admin\n');fs.writeFileSync(path.join(D,'v.sh'),'gh pr "$@"\n');
  const t=c=>tool(c.replaceAll('@D',D));
  // the words of the call (merge 1 --admin) are no merge alone; the wrapper read with the values makes gh pr merge 1 --admin
  for(const c of ['R=@D; git -C "$R" worktree list; cd "$R" && bash g.sh merge 1 --admin','R=@D; git -C "$R" worktree list; cd "$R" && bash m.sh',
   'git -C @D worktree list; cd @D && bash g.sh merge 1 --admin'])
   assert.equal(t(c),'deny',c);
  // a read made by the wrapper passes
  assert.equal(t('R=@D; git -C "$R" worktree list; cd "$R" && bash v.sh view 1'),'pass');
 }finally{fs.rmSync(D,{recursive:true,force:true});}
});
