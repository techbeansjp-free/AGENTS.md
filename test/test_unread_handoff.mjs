// #2681 (item 5, owner 2026-12-28: 読み切れない拒否を外して進めて): a command that only cannot be read passes the external-change
// guard, and the protections stay, by the real toolDecision of the hook:
// - the confirmations before a change in production and an irreversible deletion (terraform, aws, gh repo delete, gh
//   release delete, the listed operations, delete.ask) still ask;
// - the refusals of a merge, a deletion and a gh api write still come with their own kind, written directly, after code
//   that is not read, and as words given to code that is not read (an unreadable or touched script, a script whose place
//   is not known, code or a command name from a variable): code not read may run its arguments, so they are judged as a
//   command written directly (the coordinator's decision B under the owner's approval).
// force push and a push to the default branch are asked by the external-change guard's git push confirmation, written
// directly or as words given to code that is not read; git push --delete of a work branch is not stopped.
import {tempDir} from './helpers/temp-dir.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {toolDecision} from '../src/edit-context.mjs';
import {kindsOf} from '../src/write-guidance.mjs';

const fixture=t=>{
 const dir=tempDir('asc-unread-handoff-');t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const put=(n,s)=>fs.writeFileSync(path.join(dir,n),s,{mode:0o755});
 put('w.sh','#!/bin/sh\n"$@"\n');put('ok.sh','echo ok\n');
 // larger than a shell script that is read (256KiB): its code is not read
 put('big.sh',`#!/bin/sh\n${'# pad\n'.repeat(60000)}"$@"\n`);
 // larger than an interpreter's script that is read (4MiB)
 put('big.mjs',`${'// pad\n'.repeat(700000)}`);
 // reads its arguments in a way the "$@" reading does not give exactly
 put('sh2.sh','#!/bin/sh\nshift\nshift\n"$@"\n');
 fs.mkdirSync(path.join(dir,'x'));
 return dir;
};
const decide=(command,cwd)=>toolDecision({tool_name:'Bash',cwd,tool_input:{command}},{env:{}});
const kinds=d=>[...kindsOf(d)];

test('#2681: the confirmations before a change in production and an irreversible deletion still ask',t=>{
 const dir=fixture(t);
 for(const c of ['terraform apply','aws ecs update-service --cluster c --service s --force-new-deployment','aws s3 rm s3://b/k','gh repo delete o/r --yes',
  'gh release delete v1 --yes','npm publish','kubectl apply -f k.yaml','gh workflow run ci.yml','helm upgrade --install r c',
  // the same after code that is not read, and given to it
  'bash -c "$X"; terraform apply','eval "$C" && aws s3 rm s3://b/k','bash -c "$X" _ gh release delete v1 --yes',`bash ${dir}/big.sh terraform apply`]){
  const d=decide(c,dir);
  assert.equal(d?.decision,'ask',c);assert.ok(kinds(d).includes('external.ask'),`${c}: ${kinds(d)}`);
 }
 const d=decide(`find -L ${dir}/x -delete`,dir);
 assert.equal(d?.decision,'ask');assert.ok(kinds(d).includes('delete.ask'),kinds(d).join());
});

test('#2681: the merge, deletion and gh api denies keep their own kinds, written directly and after code that is not read',t=>{
 const dir=fixture(t);
 const cases=[['gh pr merge 1 --merge','merge.head'],['rm -rf /','delete.root'],['gh api -X DELETE repos/o/r','ghapi.repo'],
  ['gh api -X DELETE repos/o/r/git/refs/heads/main','ghapi.default'],['gh api -X PATCH repos/o/r/git/refs/heads/feature-x -F sha=abc -F force=true','ghapi.force']];
 for(const [direct,kind] of cases)for(const c of [direct,`bash -c "$X"; ${direct}`,`eval "$C" && ${direct}`,`echo $(echo $(echo $(echo $(echo ok)))); ${direct}`,
  `cd "$D" && bash ok.sh; ${direct}`]){
  const d=decide(c,dir);
  assert.equal(d?.decision,'deny',c);assert.ok(kinds(d).some(k=>k===kind),`${c}: ${kinds(d)}`);
 }
});

test('#2681: words given to code that is not read are judged as the command written directly, by its own kind',t=>{
 const dir=fixture(t),big=path.join(dir,'big.sh');
 const merge=/^merge\./,del=/^delete\./,api=/^ghapi\./;
 for(const [c,kind] of [
  [`bash ${big} gh pr merge 1 --admin`,merge],[`cd "$D" && bash w.sh gh pr merge 1 --admin`,merge],[`cp ${dir}/w.sh ${dir}/w2.sh && bash ${dir}/w2.sh gh pr merge 1 --admin`,merge],
  ['bash $S gh pr merge 1 --admin',merge],['sh -c "$X" sh gh pr merge 1 --admin',merge],
  [`bash ${big} rm -rf /`,del],['$RUN rm -rf /','delete.root'],['bash -c "$X" _ rm -rf /',del],[`tar xf a.tar && bash ok.sh rm -rf /`,del],
  [`bash ${dir}/sh2.sh a b rm -rf /`,del],[`bash ${big} gh api -X DELETE repos/o/r`,api],
  // shell code written in the command that runs its own arguments ($@, $0, $1)
  // a script an interpreter runs, and code given to a shell or an interpreter from a file it prints (fed): the place not
  // known, the file too large to read
  ['cd "$D" && node run.mjs gh pr merge 1 --admin',merge],['cd "$D" && python3 run.py rm -rf /','delete.root'],
  [`node ${dir}/big.mjs gh pr merge 1 --admin`,merge],[`cat ${big} | bash -s gh pr merge 1 --admin`,merge],
  [`bash -c "$(cat ${big})" _ rm -rf /`,'delete.root'],[`node -e "$(cat ${dir}/big.mjs)" gh pr merge 1`,merge],[`bash <(cat ${big}) gh pr merge 1`,merge],
  // a command that starts after many words, within the bounds
  [`bash ${big} a b c d e f g h i j k l gh pr merge 1 --admin`,merge],
  ["bash -c '\"$@\"' _ rm -rf /",'delete.root'],["bash -c 'eval \"$1\"' _ 'rm -rf /'",'delete.root']]){
  const d=decide(c,dir);
  assert.equal(d?.decision,'deny',c);
  assert.ok(kinds(d).some(k=>typeof kind==='string'?k===kind:kind.test(k)),`${c}: ${kinds(d)}`);
  assert.match(d.reason,/読み切れないcodeに渡す語が実行し得る命令/,c);
 }
 // #2739 (decision A): sh -c code named at run time is code not read, judged as a runner's (flock -c '$0 "$@"' …): the
 // whole text holds gh … merge, so the merge guard refuses it first with its own reason (the same kind as before)
 for(const c of ["sh -c '$0 \"$@\"' gh pr merge 1","flock /tmp/l -c '$0 \"$@\"' gh pr merge 1"]){
  const d=decide(c,dir);
  assert.equal(d?.decision,'deny',c);
  assert.deepEqual(kinds(d),['merge.head'],c);
  assert.match(d.reason,/入れ子が深く解析できないコード/,c);
 }
 // #2640 (step 2; CodeRabbit on PR #2679): a command named by a variable may start the words after it (launchReadings), and
 // the merge guard reads them itself as the external-change guard does: refused with the merge's own reason
 const d=decide('$RUN gh pr merge "$N" --admin',dir);
 assert.equal(d?.decision,'deny');assert.ok(kinds(d).some(k=>merge.test(k)),kinds(d).join());
 // #2702 (1): gh api is read behind such a command the same way (one reading for gh pr merge, gh api and the merge
 // queue): refused with the table's own reason
 const w=decide('"$(which env)" gh api -X DELETE repos/o/r',dir);
 assert.equal(w?.decision,'deny');assert.ok(kinds(w).includes('ghapi.repo'),kinds(w).join());
});

test('#2681: code that is not read passes when it is given nothing a guard stops, and the words written to a script that is read as before',t=>{
 const dir=fixture(t),big=path.join(dir,'big.sh');
 for(const c of ['bash -c "$X"','eval "$C"','echo $(echo $(echo $(echo $(echo ok))))','for c in $(cat list); do $c; done','ls | xargs gosu app','python3 $S/run.py --x y',
  'cd "$D" && node run.mjs --verbose',`node ${dir}/big.mjs --x`,`bash ${big} ${Array.from({length:40},(_,i)=>`a${i}`).join(' ')}`,
  `bash ${big} --verbose`,`bash ${big} cargo test`,'$RUN npm test','cd "$D" && bash w.sh ls','sed -i "s/$A/b/" f.txt',"bash -c 'echo hi' _ rm -rf /"])
  assert.equal(decide(c,dir),null,c);
 // a script read whose "$@" is read exactly keeps the wrapper's own reason (not that of code not read)
 const d=decide(`bash ${dir}/w.sh gh pr merge 1 --admin`,dir);
 assert.equal(d?.decision,'deny');assert.match(d.reason,/wrapperのscriptが"\$@"で実行する命令/);
});

test('#2681: code that is not read given more words than are judged is refused, as one of them not judged may start a merge or a deletion',t=>{
 const dir=fixture(t),big=path.join(dir,'big.sh'),many=Array.from({length:70},(_,i)=>`a${i}`).join(' ');
 for(const c of [`bash ${big} ${many} gh pr merge 1`,`bash ${big} ${many}`,`$RUN ${many} rm -rf /`,`bash ${big} ${'x'.repeat(140*1024)} gh pr merge 1`]){
  const d=decide(c,dir);
  assert.equal(d?.decision,'deny',c.slice(0,80));
  // a word given (a0 …) may itself start gh pr merge 1 after it (launchReadings, also read by the merge guard: #2640 step 2):
  // refused as that merge, before the bound is reached
  assert.ok(kinds(d).length===1&&(kinds(d)[0]==='external.tails'||/^merge\./.test(kinds(d)[0])),`${c.slice(0,80)}: ${kinds(d)}`);
 }
 // review 2681-003 M5: shell code or a script read whose command's name is an argument ("${@:65}", shift 70; "$@") is code
 // not read: words past the bounds given to it are refused too; a script read that only reads its arguments as values
 // passes (test_wrapper_positional: lint.sh)
 fs.writeFileSync(path.join(dir,'run.sh'),'#!/bin/sh\n"${@:65}"\n');fs.writeFileSync(path.join(dir,'sh70.sh'),'#!/bin/sh\nshift 70\n"$@"\n');
 const w64=Array.from({length:64},(_,i)=>`w${i}`).join(' ');
 for(const c of [`bash -c '"\${@:65}"' _ ${w64} gh pr merge 1 --admin`,`bash ${dir}/run.sh ${w64} gh pr merge 1 --admin`,`bash -c 'eval "$1"' _ ${w64} 'rm -rf /'`]){
  const d=decide(c,dir);
  assert.equal(d?.decision,'deny',c.slice(0,60));
 }
 assert.equal(decide(`bash ${dir}/sh70.sh ${many} gh pr merge 1 --admin`,dir)?.decision,'deny');
 // review 2681-004 M1: a script read that also forwards "$@" exactly (echo "$@") and runs "${@:2}": its words are judged too
 fs.writeFileSync(path.join(dir,'mix.sh'),'#!/bin/sh\necho "$@"\n"${@:2}"\n');
 fs.writeFileSync(path.join(dir,'mix2.sh'),'#!/bin/sh\n"$@"\n"${@:2}"\n');
 for(const [c,kind] of [[`bash ${dir}/mix.sh x rm -rf /`,'delete.root'],[`bash ${dir}/mix.sh x gh pr merge 1 --admin`,/^merge\./],[`bash ${dir}/mix2.sh x rm -rf /`,'delete.root']]){
  const d=decide(c,dir);
  assert.equal(d?.decision,'deny',c);
  assert.ok(kinds(d).some(k=>typeof kind==='string'?k===kind:kind.test(k)),`${c}: ${kinds(d)}`);
 }
 // and a script read that only prints or forwards its words exactly is judged by them alone, as before
 fs.writeFileSync(path.join(dir,'log.sh'),'#!/bin/sh\necho "$@"\n');
 assert.equal(decide(`bash ${dir}/log.sh rm -rf /tmp/x`,dir),null);
 // CodeRabbit (#2681): a script path from a quoted variable, a script written here from text not known, a later call of
 // a script not read, and a Monitor call: the words are judged as written directly
 fs.writeFileSync(path.join(dir,'mix3.sh'),'#!/bin/sh\nshift\nshift\necho "$@"\n"${@:2}"\n');
 const mon=c=>toolDecision({tool_name:'Monitor',cwd:dir,tool_input:{command:c}},{env:{}});
 for(const [d,c,kind] of [[decide('bash "$S" gh pr merge 1 --admin',dir),'"$S"',/^merge\./],[decide('echo "$CODE" > w9.sh; bash w9.sh rm -rf /',dir),'written','delete.root'],
  [decide(`bash ${big} echo ok; bash ${big} rm -rf /`,dir),'again','delete.root'],[decide(`bash ${dir}/mix.sh x echo ok; bash ${dir}/mix.sh x rm -rf /`,dir),'again read','delete.root'],
  [mon('bash -c "$X" _ rm -rf /'),'Monitor','delete.root'],
  // review 2681-006 M1: the same script run by a shell and then by its path, or the other way round
  [decide(`bash ${big} echo ok; ${big} rm -rf /`,dir),'shell then path','delete.root'],[decide(`${big} echo ok; bash ${big} gh pr merge 1 --admin`,dir),'path then shell',/^merge\./],
  [decide(`bash ${dir}/mix.sh x echo ok; ${dir}/mix.sh x rm -rf /`,dir),'read, shell then path','delete.root'],[decide(`${dir}/mix.sh x echo ok; bash ${dir}/mix.sh x rm -rf /`,dir),'read, path then shell','delete.root'],
  // review 2681-008 M1: a script run later writes "$@" to a file written and run before, and runs it with words
  [decide(`printf 'echo ok\n' > a8.sh; printf 'printf "\\\\"\\\\$@\\\\"" > a8.sh; bash a8.sh rm -rf /\n' > b8.sh; bash a8.sh; bash b8.sh`,dir),'written later','delete.root'],
  [decide(`printf 'echo ok\n' > a9.sh; printf 'printf "\\\\"\\\\$@\\\\"" > a9.sh; bash a9.sh gh pr merge 1 --admin\n' > b9.sh; bash a9.sh; bash b9.sh`,dir),'written later, merge',/^merge\./],
  // CodeRabbit (#2681): interpreter code read from a file option, written here from text not known
  [decide(`echo "$C" > p.awk; awk -f p.awk 'rm -rf /'`,dir),'awk -f','delete.root'],[decide(`echo "$C" > p.sed; sed -f p.sed 'gh pr merge 1 --admin'`,dir),'sed -f',/^merge\./],
  // re-check 005 L1: a script read whose shift is not read, with echo "$@" and "${@:2}"
  [decide(`bash ${dir}/mix3.sh a b c x rm -rf /`,dir),'shift, mix','delete.root']]){
  assert.equal(d?.decision,'deny',c);
  assert.ok(kinds(d).some(k=>typeof kind==='string'?k===kind:kind.test(k)),`${c}: ${kinds(d)}`);
 }
 // shell code written in the command that only prints its arguments is read, and passes as before
 for(const c of [`bash -c 'printf "%s\\n" "$@"' _ 'gh pr merge 1'`,`bash -c 'echo "$@"' _ rm -rf /`])assert.equal(decide(c,dir),null,c);
 // review 2681-009 M2 (coordinator: option 1): a later script adds text to a file written and run before and runs it
 // again (one level, and two levels of nesting): the text added is read as code, as the external-change guard reads it
 for(const c of [`printf 'echo ok\n' > c1.sh; printf 'printf "terraform apply" > c1.sh; bash c1.sh\n' > d1.sh; bash c1.sh; bash d1.sh`,
  `printf 'echo ok\n' > c3.sh; printf 'printf "terraform apply" > c3.sh; bash c3.sh\n' > e3.sh; printf 'bash e3.sh\n' > d3.sh; bash c3.sh; bash d3.sh`])
  assert.deepEqual(kinds(decide(c,dir)),['external.ask'],c);
 // CodeRabbit (#2681): words given to code that is read do not turn the ask of a listed operation elsewhere into a refusal
 assert.deepEqual([decide(`bash -c 'echo "$@"' _ rm -rf /; terraform apply`,dir)?.decision,kinds(decide(`bash -c 'echo "$@"' _ rm -rf /; terraform apply`,dir))],['ask',['external.ask']]);
 // the bound of the words given is counted in UTF-8 bytes
 assert.deepEqual(kinds(decide(`bash -c "$X" _ ${'あ'.repeat(50000)}`,dir)),['external.tails']);
});

test('force push and a push to the default branch are asked (the git push confirmation), wrapped or not; git push --delete of a work branch is not stopped',t=>{
 const dir=fixture(t);
 for(const c of ['git push --force origin main','git push origin main','bash -c "$X"; git push --force origin main','bash -c "$X" _ git push --force origin main'])
  assert.equal(decide(c,dir)?.decision,'ask',c);
 for(const c of ['git push --delete origin topic','bash -c "$X" _ git push --delete origin topic'])
  assert.equal(decide(c,dir),null,c);
});
