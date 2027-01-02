// The merge refusals these tests hold are on only with ASC_MERGE_GUARD=1, the other gh rows only with ASC_GH_WRITE_GUARD=1 (both off by default).
process.env.ASC_MERGE_GUARD='1';process.env.ASC_GH_WRITE_GUARD='1';
/**
 * #2671: `gh api graphql -F query=@<file>` is judged by the text of the file (src/gh-query-file.mjs), not refused as a
 * query that cannot be read, when the hook can read the file as gh will: a regular file, not named elsewhere in the same
 * Bash command, at a path written literally (a relative one only where the directory is known). Every other form is
 * refused as before, and a file that holds enqueuePullRequest or a mutation of the write table (src/gh-api-write.mjs)
 * is judged as the same query written in the command: merge, merge queue, force, default branch and repository delete
 * stay refused. The xargs of the pipeline in #2640 report 2 (xargs -I{} filling a field value) is read too.
 *
 * Before this change (main at 3d1746ac4) every command of the "passes" tests below was refused (merge.queue.unreadable,
 * and ghapi.unread for xargs).
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {toolDecision} from '../src/edit-context.mjs';
import {queueCalls,writeCalls,mergeDecision,ghWriteDecision} from '../src/merge-guard.mjs';
import {xargsReplacement} from '../src/gh-api-write.mjs';
import {queryFileReader,QUERY_FILE_MAX} from '../src/gh-query-file.mjs';
import {shimShape} from '../src/exec-shim.mjs';
import {writeEvidence} from '../src/merge-evidence.mjs';
import {kindsOf} from '../src/write-guidance.mjs';
import {tempDir} from './helpers/temp-dir.mjs';
import {directGit} from './helpers/direct-git.mjs';
// #2901: git without the macOS xcrun shim (direct-git.mjs, #2421), before the tests start any git.
directGit();

const H='0123456789abcdef0123456789abcdef01234567',OTHER='f'.repeat(40),ID='PR_kwDOtest7';
const T0=Date.parse('2026-12-15T00:00:00Z');
const iso=ms=>new Date(ms).toISOString();
const passed=()=>{
 const r={schema:'asc-merge-check/v1',mode:'before-merge',repo:'o/r',pr:12,head:H,base:'main',baseSha:'c'.repeat(40),passed:true};
 return {...r,read:{startedAt:iso(T0-2000),finishedAt:iso(T0-1000),content:{repo:r.repo,pr:r.pr,head:r.head,base:r.base,baseSha:r.baseSha,checks:[{context:'linux',state:'pass'}],prNodeId:ID}}};
};
const DOCS={
 field:'mutation($item:ID!){updateProjectV2ItemFieldValue(input:{projectId:"PVT_1",itemId:$item,fieldId:"F_1",value:{date:"2027-01-10"}}){clientMutationId}}',
 read:'query{viewer{login}}',
 enqueue:'mutation($id:ID!,$h:GitObjectID!){enqueuePullRequest(input:{pullRequestId:$id,expectedHeadOid:$h}){mergeQueueEntry{state}}}',
 unbound:'mutation($id:ID!){enqueuePullRequest(input:{pullRequestId:$id}){clientMutationId}}',
 merge:'mutation{mergePullRequest(input:{pullRequestId:"PR_1"}){clientMutationId}}',
 autoMerge:'mutation{enablePullRequestAutoMerge(input:{pullRequestId:"PR_1"}){clientMutationId}}',
 repoDelete:'mutation{deleteRepository(input:{repositoryId:"R_1"}){clientMutationId}}',
 force:'mutation{updateRef(input:{refId:"REF_1",oid:"abc",force:true}){clientMutationId}}',
 refs:'mutation{deleteRef(input:{refId:"REF_1"}){clientMutationId}}',
 createMain:'mutation{createRef(input:{repositoryId:"R_1",name:"refs/heads/main",oid:"abc"}){clientMutationId}}',
};
// A git repository (the merge evidence lives under its git-common-dir) holding one query file per document.
function repo(t){
 const root=tempDir('asc-gh-query-file-');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const git=(...args)=>{const p=spawnSync('git',args,{cwd:root,encoding:'utf8'});assert.equal(p.status,0,p.stderr);};
 git('init','-q','--template=');git('-c','user.name=t','-c','user.email=t@e','commit','-q','--allow-empty','-m','init');
 fs.mkdirSync(path.join(root,'q'));
 for(const [name,doc] of Object.entries(DOCS))fs.writeFileSync(path.join(root,'q',`${name}.graphql`),doc);
 return root;
}
const input=(cwd,command)=>({session_id:'s',cwd,tool_name:'Bash',tool_input:{command}});
const decide=(cwd,command,{env={ASC_MERGE_GUARD:'1',ASC_GH_WRITE_GUARD:'1'}}={})=>toolDecision(input(cwd,command),{env,now:T0+1000});
const file=(root,name)=>path.join(root,'q',`${name}.graphql`);
const REPORT2=f=>`gh project item-add 1 --owner o --url https://github.com/o/r/issues/1 --format json --jq .id | xargs -I{} gh api graphql -F query=@${f} -f item={}`;

test('a query file without enqueuePullRequest or a mutation of the table is read and not refused',t=>{
 const root=repo(t),f=file(root,'field');
 for(const command of [
  `gh api graphql -F query=@${f} -f item=PVTI_1`,
  `gh api graphql --silent -F query=@${f} -f item=PVTI_1`,
  `gh api graphql --field query=@${f} -f item=PVTI_1`,`gh api graphql --field=query=@${f} -f item=PVTI_1`,`gh api graphql -Fquery=@${f} -f item=PVTI_1`,
  `gh api graphql -F 'query=@${f}' -f item=PVTI_1`,
  `gh api graphql -F query=@${file(root,'read')} --jq .data.viewer.login`,
  // Relative to the hook's cwd when nothing in the command moves the directory.
  'gh api graphql -F query=@q/field.graphql -f item=PVTI_1','gh api graphql -F query=@./q/read.graphql',
  `sh -c 'gh api graphql -F query=@${f} -f item=PVTI_1'`,
  // Options before api (gh -R x api …) are read as the guards read them.
  `gh -R o/r api graphql -F query=@${f} -f item=PVTI_1 --jq .`,
  // gh's own words may expand, and those of gh api are not paths it writes; another command naming other paths.
  `gh api graphql -F query=@${f} -f item="$ITEM" --jq .`,`for id in PVTI_1 PVTI_2; do gh api graphql -F query=@${f} -f item="$id"; done`,
  `gh api graphql -F query=@${f} -f item=PVTI_1 > /tmp/2671-out.json 2>/dev/null`,
  // #2640 report 2: the xargs fills the value of a field other than the query.
  REPORT2(f),
  `printf 'PVTI_1\\n' | xargs -I ITEM gh api graphql -F query=@${f} -f item=ITEM`,
  `printf 'PVTI_1\\n' | xargs -0 -r -P 2 -I{} gh api graphql -F query=@${f} --raw-field item={}`,
  `printf 'PVTI_1\\n' | xargs --replace={} gh api graphql -F query=@${f} -f item={}`,
  `printf 'PVTI_1\\n' | xargs -i{} gh api graphql -F query=@${f} --field item={}`,
 ]){
  assert.deepEqual(queueCalls(command,0,{cwd:root}),[],command);
  assert.deepEqual(writeCalls(command,0,{cwd:root}),[],command);
  assert.equal(mergeDecision(input(root,command),{env:{ASC_MERGE_GUARD:'1',ASC_GH_WRITE_GUARD:'1'}}),null,command);
  assert.equal(ghWriteDecision(input(root,command),{env:{ASC_MERGE_GUARD:'1',ASC_GH_WRITE_GUARD:'1'}}),null,command);
  assert.notEqual(decide(root,command)?.decision,'deny',command);
 }
});

test('a query file is judged as the same query written in the command',t=>{
 const root=repo(t);
 const kind=command=>{const d=decide(root,command);assert.equal(d?.decision,'deny',command);return kindsOf(d);};
 // merge queue: an enqueue read from a file needs the passed merge-check of the same HEAD and PR node id.
 const enqueue=(head=H,id=ID)=>`gh api graphql -F query=@${file(root,'enqueue')} -f id=${id} -f h=${head}`;
 assert.deepEqual(queueCalls(enqueue(),0,{cwd:root}),[{id:ID,sha:H}]);
 assert.match(decide(root,enqueue())?.reason??'',/合格したmerge-checkの記録が無い/);
 assert.equal(decide(root,REPORT2(file(root,'enqueue')))?.decision,'deny');
 assert.deepEqual(kind(`gh api graphql -F query=@${file(root,'unbound')} -f id=${ID}`),['merge.queue.unbound']);
 assert.equal(writeEvidence(passed(),{cwd:root,now:T0}).written,true);
 assert.equal(decide(root,enqueue()),null);
 assert.match(decide(root,enqueue(OTHER))?.reason??'',/記録が無い/);
 assert.match(decide(root,enqueue(H,'PR_other'))?.reason??'',/確かめられない/);
 // The id filled by xargs is not read: refused even with the pass in place.
 assert.match(decide(root,`echo ${ID} | xargs -I{} gh api graphql -F query=@${file(root,'enqueue')} -f id={} -f h=${H}`)?.reason??'',/命令の文字から読めない/);
 // The rows of the write table, read from the file.
 for(const [name,k] of [['merge','ghapi.merge'],['autoMerge','ghapi.merge'],['repoDelete','ghapi.repo'],['force','ghapi.force'],['refs','ghapi.refs'],['createMain','ghapi.default']]){
  assert.deepEqual(kind(`gh api graphql -F query=@${file(root,name)}`),[k],name);
  assert.deepEqual(kind(REPORT2(file(root,name))),[k],name);
 }
 // gh pr merge, the REST merge route, deleting the repository and an irreversible local delete are refused as before.
 assert.match(decide(root,`gh pr merge 12 --merge --match-head-commit ${OTHER}`)?.reason??'',/記録が無い/);
 assert.equal(decide(root,'gh pr merge 12 --merge')?.decision,'deny');
 assert.deepEqual(kind('gh api -X PUT repos/o/r/pulls/12/merge'),['ghapi.merge']);
 assert.deepEqual(kind('gh api -X DELETE repos/o/r'),['ghapi.repo']);
 assert.equal(shimShape('gh',['repo','delete','o/r','--yes']),'repoDelete');
 assert.equal(decide(root,'rm -rf ~')?.decision,'deny');
});

test('a query file the hook cannot read as gh will is refused as before',t=>{
 const root=repo(t),f=file(root,'field');
 fs.mkdirSync(path.join(root,'q','dir.graphql'));
 fs.symlinkSync(f,path.join(root,'q','link.graphql'));
 fs.writeFileSync(path.join(root,'q','big.graphql'),'#'.repeat(QUERY_FILE_MAX+1));
 const fifo=path.join(root,'q','fifo.graphql');
 const made=spawnSync('mkfifo',[fifo]).status===0;
 const commands=[
  // Not there, not a regular file, too large.
  `gh api graphql -F query=@${path.join(root,'q','none.graphql')}`,`gh api graphql -F query=@${path.join(root,'q','dir.graphql')}`,
  `gh api graphql -F query=@${path.join(root,'q','link.graphql')}`,`gh api graphql -F query=@${path.join(root,'q','big.graphql')}`,
  ...made?[`gh api graphql -F query=@${fifo}`]:[],
  // The same command writes, moves, links or copies it (before or after the call).
  `cat > ${f} <<'EOF'\n${DOCS.merge}\nEOF\ngh api graphql -F query=@${f}`,
  `cp ${file(root,'merge')} ${f} && gh api graphql -F query=@${f}`,`mv /tmp/x.graphql ${f}; gh api graphql -F query=@${f}`,
  `ln -sf /tmp/x ${f} && gh api graphql -F query=@${f}`,`echo x | tee ${f} && gh api graphql -F query=@${f}`,
  `cp -r /tmp/src/. ${path.join(root,'q')} && gh api graphql -F query=@${f}`,`gh api graphql -F query=@${f}; printf x > ${f}`,
  'cp other.graphql q/field.graphql && gh api graphql -F query=@q/field.graphql',
  // A copy into the file's directory or one above it, in any spelling (review M1).
  'cp -r /tmp/gen/q . && gh api graphql -F query=@q/field.graphql',`cp -r /tmp/gen/. q && gh api graphql -F query=@${f}`,
  'rsync -a /tmp/gen/ ./ && gh api graphql -F query=@q/field.graphql',`cp -r /tmp/gen/q ${root} && gh api graphql -F query=@${f}`,
  `cp -r /tmp/gen/. ./q/ && gh api graphql -F query=@${f}`,`tar -x -C ${path.dirname(root)} -f /tmp/a.tar && gh api graphql -F query=@${f}`,
  `cp /tmp/gen/x ${path.join(root,'q','fie*')} && gh api graphql -F query=@${f}`,`cp /tmp/gen/x ${path.join(root,'?')} && gh api graphql -F query=@${f}`,
  // Another command's word the shell may change, code not read, a directory not known, gh that writes a file.
  `cp -r /tmp/gen/q "$DEST" && gh api graphql -F query=@${f}`,`cp -r /tmp/gen/q $(pwd) && gh api graphql -F query=@${f}`,
  `cp -r /tmp/gen/q ~ && gh api graphql -F query=@${f}`,`cd ${root} && gh api graphql -F query=@${f}`,
  `sh -c "cp -r /tmp/gen/q ." && gh api graphql -F query=@${f}`,`gh run download 1 -D . && gh api graphql -F query=@${f}`,
  // gh other than gh api writes files through its words, which the shell may change (re-check 1 M1).
  `gh release download v1 -D ~/q --clobber && gh api graphql -F query=@${f}`,`gh run download 1 -D "$OUT" && gh api graphql -F query=@${f}`,
  `gh release download v1 -D ${path.join(root,'{q,x}')} && gh api graphql -F query=@${f}`,
  // gh api is decided by the subcommand's position, not by a word api among the arguments (re-check 2 M2).
  `gh run download 123 -n api -D . && gh api graphql -F query=@${f}`,`gh release download api -D . --clobber && gh api graphql -F query=@${f}`,
  // Variables, substitutions, globs, braces, ~, stdin, --input.
  'gh api graphql -F query=@$Q','gh api graphql -F "query=@$Q"','gh api graphql -F query=@$(echo q/field.graphql)',
  'gh api graphql -F query=@q/fie*.graphql','gh api graphql -F query=@q/{field,merge}.graphql','gh api graphql -F query=@~/q.graphql',
  'gh api graphql -F query=@- < q/field.graphql','gh api graphql --input q/field.graphql',
  // A relative path where the directory the command runs in is not known.
  'cd q && gh api graphql -F query=@field.graphql','(cd /tmp; gh api graphql -F query=@q/field.graphql)','env -C /tmp gh api graphql -F query=@q/field.graphql',
  // xargs whose input may reach the query, the path, a key, the endpoint, an option, or is appended.
  `echo x | xargs -I{} gh api graphql -F query=@{}`,`echo x | xargs -I{} gh api graphql -F query={}`,
  `echo x | xargs -I{} gh api graphql -F query=@${f} -f {}=x`,`echo x | xargs -I{} gh api graphql -F query=@${f} -H {}`,
  `echo x | xargs -I{} gh api {} -F query=@${f}`,`echo x | xargs -I{} gh {} graphql -F query=@${f}`,
  `echo x | xargs -IFIELD gh api graphql -F query=@${path.join(root,'q','FIELD.graphql')}`,
  `echo x | xargs gh api graphql -F query=@${f}`,`echo x | xargs -n1 -I{} gh api graphql -F query=@${f} -f item={}`,
  `echo x | xargs -I{} gh api graphql -F query=@${f} -fitem={}`,`echo x | xargs -J{} gh api graphql -F query=@${f} -f item={}`,`echo x | xargs -I$R gh api graphql -F query=@${f} -f item=x`,
  `echo x | xargs xargs -I{} gh api graphql -F query=@${f} -f item={}`,`echo x | xargs -I{} env gh api graphql -F query=@${f} -f item={}`,
 ];
 for(const command of commands){
  const d=decide(root,command);
  assert.equal(d?.decision,'deny',command);
 }
 // With no cwd a relative path is not read; an absolute one is.
 assert.deepEqual(queueCalls('gh api graphql -F query=@q/field.graphql'),[{problem:'unreadable'}]);
 assert.deepEqual(queueCalls(`gh api graphql -F query=@${f}`),[]);
 // Without the cwd, a relative word of another command may name the file's directory (re-check 1 M1).
 assert.deepEqual(queueCalls(`cp -r /tmp/gen/q q && gh api graphql -F query=@${file(root,'enqueue')} -f id=${ID} -f h=${H}`),[{problem:'unreadable'}]);
 assert.deepEqual(writeCalls(`cp -r /tmp/gen/q q && gh api graphql -F query=@${file(root,'merge')}`),[{row:'unread',what:'gh api graphql'}]);
 // -f sends @<path> as written: not read as a file, refused on the safe side as before.
 assert.deepEqual(kindsOf(decide(root,`gh api graphql -f query=@${f}`)),['ghapi.unread']);
 if(process.getuid?.()!==0){
  const locked=path.join(root,'q','locked.graphql');fs.writeFileSync(locked,DOCS.read);fs.chmodSync(locked,0);
  assert.equal(decide(root,`gh api graphql -F query=@${locked}`)?.decision,'deny');
 }
});

test('the reader and the xargs reading',t=>{
 const root=repo(t);
 const read=queryFileReader('gh api graphql -F query=@q/read.graphql',root);
 assert.equal(read('q/read.graphql'),DOCS.read);
 assert.equal(read('-'),null);assert.equal(read(''),null);
 assert.equal(queryFileReader('gh api graphql -F query=@q/read.graphql',undefined)('q/read.graphql'),null);
 assert.equal(xargsReplacement(['xargs','-I{}']),'{}');assert.equal(xargsReplacement(['xargs','-I','R']),'R');
 assert.equal(xargsReplacement(['xargs','-0rI{}']),'{}');assert.equal(xargsReplacement(['xargs','--replace=X']),'X');
 assert.equal(xargsReplacement(['xargs','-i']),'{}');assert.equal(xargsReplacement(['xargs','-d','x','-I{}']),'{}');
 for(const lead of [['xargs'],['xargs','-n1','-I{}'],['xargs','-I{}','-L','1'],['xargs','-J{}'],['xargs','-I'],['xargs','--rep={}'],['xargs','-I{}','env'],['xargs','-I$R'],['xargs','-d'],['xargs','-I{a,b}']])
  assert.equal(xargsReplacement(lead),null,lead.join(' '));
 // The exec-time shim reads the file with the reader the judge passes, and refuses without one, as before.
 const f=file(root,'field'),merge=file(root,'merge');
 const reader=args=>queryFileReader(['gh',...args].join(' '),root);
 const args=['api','graphql','-F',`query=@${f}`,'-f','item=PVTI_1'];
 assert.equal(shimShape('gh',args,{query:reader(args)}),null);
 assert.equal(shimShape('gh',args),'ghapi.unread');
 const margs=['api','graphql','-F',`query=@${merge}`];
 assert.equal(shimShape('gh',margs,{query:reader(margs)}),null,'the merge row is the hook decision in the shim');
 const dargs=['api','graphql','-F',`query=@${file(root,'repoDelete')}`];
 assert.equal(shimShape('gh',dargs,{query:reader(dargs)}),'ghapi.repo');
});
