// #2661: review-run no longer stops for the authorization rules. A change that names authorization (a changed line, the
// committed file's text, or a code path whose name says so) is reviewed in one call: the rules are printed to the
// implementer before the test and the launch (in full once in a chain), and they go to the Reviewer in the request with
// where the diff names authorization (path, old − and new + lines, the word; the lines themselves are in the diff).
// Every check reads the request the Reviewer is given (f.launches()[n].input), not only risk-check's path.
import {Then,nodeTest} from '../../support/node-test.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {riskCheck} from '../../../src/risk-check.mjs';
import {authorizationHits,changesAuthorization,namesAuthorization} from '../../../src/authz-line.mjs';
import {authorizationLocations,numberedDiffFiles,diffFiles,reviewAuthorizationSection,AUTHZ_LOCATION_MAX} from '../../../src/authz-guidance.mjs';
import {git,setup,splitSetup,INITIAL,CLEAN,RESOLVED_ALL} from '../../helpers/review-run-fixtures.mjs';
import {runHostSession} from '../../../src/host-session.mjs';

const SECTION=/## ASC authorization review\n[\s\S]*?\n該当した場所（[^\n]*\n((?:- [^\n]*\n)+)/;
/** The location lines of the authorization section of a request, or null when the request has no section. */
const locations=input=>{const m=SECTION.exec(input);return m?m[1].trimEnd().split('\n'):null;};
const pathsOf=input=>JSON.parse(/## ASC authorization review\nThe diff changes lines [^[]*(\[[^\]]*\])/.exec(input)[1]);
/** A fixture whose `main` has `files` (path → text before) and whose feature branch then changes them (path → after). */
function changed(t,was,now,options={}){
 const f=setup(t,options);
 git(f.repo,'checkout','-q','main');
 for(const [p,text] of Object.entries(was)){fs.mkdirSync(`${f.repo}/${p.replace(/\/[^/]*$/,'')}`,{recursive:true});fs.writeFileSync(`${f.repo}/${p}`,text);}
 git(f.repo,'add','.');git(f.repo,'commit','-qm','base files');
 git(f.repo,'checkout','-q','feature');git(f.repo,'merge','-q','--no-edit','main');
 for(const [p,text] of Object.entries(now)){fs.mkdirSync(`${f.repo}/${p.replace(/\/[^/]*$/,'')}`,{recursive:true});fs.writeFileSync(`${f.repo}/${p}`,text);}
 git(f.repo,'add','.');git(f.repo,'commit','-qm','change');
 fs.writeFileSync(f.requestFile,'原文');f.review(CLEAN);
 return f;
}
/** One call: launched once, exit 0, no stop; the rules printed; the request's locations. */
async function oneCall(f,args=[]){
 const r=await f.run(['--request-file',f.requestFile,...args]);
 assert.equal(r.exitCode,0,r.stdout);assert.equal(f.launches().length,1,'one call launches the Reviewer');
 assert.doesNotMatch(r.stdout,/Reviewerを起動していない/);
 assert.match(r.stdout,/This change touches authorization/);assert.match(r.stdout,/止めずに進める（--authorization-readは不要）/);
 const input=f.launches()[0].input,where=locations(input);
 assert(where,'the request has the authorization section with its locations');
 assert(input.indexOf('## ASC authorization review')<input.indexOf('## ASC review diff'),'the section comes before the diff');
 return {r,input,where};
}
const OWNER_WAS='export function canAccess(user,doc){\n  return doc.ownerId===user.id;\n}\n';
const OWNER_NOW='export function canAccess(user,doc){\n  return true;\n}\n';

Then(...nodeTest('#2661: the #2116 shape (src/access.mjs, the owner comparison made "always allow") is reviewed in one call; the request has the rules and the location, not the line',undefined,async t=>{
 const f=changed(t,{'src/access.mjs':OWNER_WAS},{'src/access.mjs':OWNER_NOW});
 const {input,where}=await oneCall(f);
 assert.deepEqual(where,['- src/access.mjs −2 +2（語: ownerId）']);
 assert.deepEqual(pathsOf(input),['src/access.mjs']);
 const section=input.slice(input.indexOf('## ASC authorization review'),input.indexOf('## ASC review diff'));
 assert(!section.includes('doc.ownerId===user.id'),'the source line is not copied into the section (it is in the diff)');
 assert.match(section,/Medium以上・blocking/,'the rules of review.md follow the locations');
},{mayskip:false}));

Then(...nodeTest('#2661: the same change in src/doc.mjs (a name that says nothing) gives the same result',undefined,async t=>{
 const f=changed(t,{'src/doc.mjs':OWNER_WAS},{'src/doc.mjs':OWNER_NOW});
 const {input,where}=await oneCall(f);
 assert.deepEqual(where,['- src/doc.mjs −2 +2（語: ownerId）']);assert.deepEqual(pathsOf(input),['src/doc.mjs']);
},{mayskip:false}));

Then(...nodeTest('#2661: a canEdit condition, a role table and a condition removed to a bare return true each reach the Reviewer with their location',undefined,async t=>{
 const rows=[
  {file:'src/edit.mjs',was:'export const canEdit=(user,doc)=>doc.ownerId===user.id;\n',now:'export const canEdit=(user,doc)=>doc.editors.includes(user.id);\n',where:['- src/edit.mjs −1 +1（語: canEdit）']},
  {file:'src/table.mjs',was:"export const ROLES={\n  admin:['read','write'],\n  viewer:['read'],\n};\n",now:"export const ROLES={\n  admin:['read','write'],\n  viewer:['read','write'],\n};\n",where:['- src/table.mjs −3 +3（語: viewer）']},
  {file:'src/remove.mjs',was:'export function canDelete(user,doc){\n  if(doc.ownerId!==user.id)return false;\n  return true;\n}\n',now:'export function canDelete(user,doc){\n  return true;\n}\n',where:['- src/remove.mjs −2（語: ownerId）']},
 ];
 for(const row of rows){
  const f=changed(t,{[row.file]:row.was},{[row.file]:row.now});
  const {where}=await oneCall(f);assert.deepEqual(where,row.where,row.file);
 }
},{mayskip:false}));

Then(...nodeTest('#2661: return false made return true inside an unchanged canEdit reaches the Reviewer by the file\'s text',undefined,async t=>{
 const was='export function canEdit(user,doc){\n  if(doc.locked)\n    return false;\n  return doc.ownerId===user.id;\n}\n';
 const f=changed(t,{'src/doc.mjs':was},{'src/doc.mjs':was.replace('    return false;','    return true;')});
 const plain={path:'src/doc.mjs',addedLines:['    return true;'],removedLines:['    return false;']};
 assert.equal(changesAuthorization(plain),false,'the changed lines name nothing');
 const {input,where}=await oneCall(f);
 assert.deepEqual(where,['- src/doc.mjs: 変えた行には無く、fileの文字が「canEdit」を含む']);assert.deepEqual(pathsOf(input),['src/doc.mjs']);
},{mayskip:false}));

Then(...nodeTest('#2661: the shapes that hit without touching authorization do not stop; the request keeps the rules section (decided: not narrowed)',undefined,async t=>{
 // allowFail, ownerRange, git config user.email in a test, a file's role, and permissions: only in a workflow's text.
 const ci='name: ci\npermissions:\n  contents: read\njobs:\n  t:\n    timeout-minutes: 10\n';
 const f=changed(t,{'.github/workflows/ci.yml':ci},{
  'test/x.test.mjs':"git('config','user.email','t@example.com');\n",
  'lib/run.mjs':'export const run=(cwd,args)=>git(cwd,args,{allowFail:true});\n',
  'lib/range.mjs':'export function ownerRange(node){return [node.start,node.end];}\n',
  'lib/roles.mjs':'export const kindOf=(graph,file)=>graph.roleOf.get(file);\n',
  '.github/workflows/ci.yml':ci.replace('timeout-minutes: 10','timeout-minutes: 20'),
 });
 const {input,where}=await oneCall(f);
 assert.deepEqual(new Set(pathsOf(input)),new Set(['test/x.test.mjs','lib/run.mjs','lib/range.mjs','lib/roles.mjs','.github/workflows/ci.yml']),'every path is named');
 assert.deepEqual(where,[
  '- .github/workflows/ci.yml: 変えた行には無く、fileの文字が「permissions」を含む',
  '- lib/range.mjs +1（語: ownerRange）','- lib/roles.mjs +1（語: roleOf）','- lib/run.mjs +1（語: allowFail）',
  '- test/x.test.mjs +1（語: user）'],'files outside tests come first, the test last');
},{mayskip:false}));

Then(...nodeTest('#2661: a code path whose name says authorization adds a hit when neither its lines nor its text name it; the light path\'s gate does not read it',undefined,async t=>{
 const was='export function check(a,b){\n  if(a===b)return 1;\n  return 0;\n}\n';
 const f=changed(t,{'src/access.mjs':was},{'src/access.mjs':was.replace('if(a===b)','if(true)')});
 const file={path:'src/access.mjs',addedLines:['  if(true)return 1;'],removedLines:['  if(a===b)return 1;'],oldText:was,newText:was.replace('if(a===b)','if(true)')};
 assert.equal(changesAuthorization(file),false);assert.equal(namesAuthorization(file),false,'the light path\'s detection is unchanged');
 assert.deepEqual(riskCheck(f.repo,'main').authorization?.paths,['src/access.mjs'],'the rules come by the name');
 const {where}=await oneCall(f);
 assert.deepEqual(where,['- src/access.mjs: 変えた行・fileの文字には無く、pathの名前が認可を表す']);
 // A plain name never takes a file out (src/doc.mjs above), and a document is not code.
 const g=changed(t,{'docs/access.md':'# a\n'},{'docs/access.md':'# b\n'});
 assert.equal(riskCheck(g.repo,'main').authorization,undefined,'a document named access is not given the rules');
},{mayskip:false}));

Then(...nodeTest('#2661: the rules are printed through deps.emit before the launch, not held to the end, and not twice',undefined,async t=>{
 const f=changed(t,{'src/access.mjs':OWNER_WAS},{'src/access.mjs':OWNER_NOW});
 const order=[],emitted=[];const launch=f.deps.runHostSession;
 const r=await f.run(['--request-file',f.requestFile],{emit:async lines=>{order.push('emit');emitted.push(...lines);},runHostSession:o=>{order.push('launch');return launch(o);}});
 assert.equal(r.exitCode,0,r.stdout);assert.deepEqual(order,['emit','launch']);
 assert.match(emitted.join('\n'),/This change touches authorization/);
 assert.doesNotMatch(r.stdout,/This change touches authorization/,'what was emitted is not in the output again');
 // An emit that fails gives the lines in the output instead (never lost).
 const g=changed(t,{'src/access.mjs':OWNER_WAS},{'src/access.mjs':OWNER_NOW});
 const failed=await g.run(['--request-file',g.requestFile],{emit:async()=>{throw Error('EPIPE (test)');}});
 assert.equal(failed.exitCode,0,failed.stdout);assert.match(failed.stdout,/This change touches authorization/);
},{mayskip:false}));

Then(...nodeTest('#2661: the re-check of an authorization fix carries the rules and the location of the fix; the implementer gets one line',undefined,async t=>{
 const f=changed(t,{'src/access.mjs':OWNER_WAS},{'src/access.mjs':OWNER_NOW});
 f.review(INITIAL.replaceAll('lib/calc.mjs','src/access.mjs'));
 await oneCall(f);
 f.commit('src/access.mjs','export function canAccess(user,doc){\n  return Boolean(user?.id)&&doc?.ownerId===user.id;\n}\n','fix');f.review(RESOLVED_ALL);
 const recheck=await f.run([]);
 assert.equal(recheck.exitCode,0,recheck.stdout);assert.equal(f.launches().length,2);
 assert.doesNotMatch(recheck.stdout,/This change touches authorization/);
 assert.match(recheck.stdout,/^ASC review-run: 認可の規則（\["src\/access\.mjs"\]）は、このレビューの鎖の前の呼出しでReviewerへの依頼に入れ、全文も示した。再確認の依頼には、是正の差分が認可を名指すときに規則と該当した場所が入る。/m);
 assert.deepEqual(locations(f.launches()[1].input),['- src/access.mjs −2 +2（語: user）'],'the block of the fix (return true → the owner check)');
},{mayskip:false}));

Then(...nodeTest('#2661: a split review gives the section to the part with the authorization file only, with its location',undefined,async t=>{
 const f=splitSetup(t,{file:'src/access.mjs',text:'export const canEdit=(user,doc)=>doc.ownerId===user.id;\n'});
 fs.writeFileSync(f.requestFile,'原文');f.review(CLEAN);
 const r=await f.run(['--request-file',f.requestFile]);
 assert.equal(r.exitCode,0,r.stdout);assert(f.launches().length>1,'the review is split');
 const withSection=f.launches().map(l=>locations(l.input)).filter(Boolean);
 assert.deepEqual(withSection,[['- src/access.mjs +1（語: canEdit）']],'one part has the section');
},{mayskip:false}));

Then(...nodeTest('#2661: the locations are capped, the rest counted; every path is still named; tests come after the code',undefined,()=>{
 const hunk=(n)=>`@@ -${n} +${n} @@\n-const owner${n}=1;\n+const owner${n}=2;\n ok\n`;
 const big=`diff --git a/test/a.test.mjs b/test/a.test.mjs\n--- a/test/a.test.mjs\n+++ b/test/a.test.mjs\n${hunk(1)}diff --git a/src/a.mjs b/src/a.mjs\n--- a/src/a.mjs\n+++ b/src/a.mjs\n${Array.from({length:AUTHZ_LOCATION_MAX+4},(_,i)=>hunk(10*i+1)).join('')}`;
 const where=authorizationLocations(big);
 assert.equal(where.length,AUTHZ_LOCATION_MAX+1);
 assert.equal(where[0],'- src/a.mjs −1 +1（語: owner1）','code first');
 assert.equal(where.at(-1),'- ほか5か所を省いた（pathは上の一覧にすべてある）');
 assert(!where.some(l=>l.startsWith('- test/')),'the test file is past the cap');
 assert.match(reviewAuthorizationSection(big),/\["test\/a\.test\.mjs","src\/a\.mjs"\]/,'the paths are all named');
},{mayskip:false}));

Then(...nodeTest('#2661: the hits are the detection: changesAuthorization and namesAuthorization are read from authorizationHits; diff lines are numbered by the hunk header',undefined,()=>{
 const files=[
  {path:'a.mjs',addedLines:['x.canEdit()'],removedLines:[]},{path:'b.mjs',addedLines:['// owner'],removedLines:['user.id']},
  {path:'c.mjs',addedLines:['x'],removedLines:['y'],oldText:'const role=1',newText:'z'},{path:'d.md',addedLines:['owner'],removedLines:[]},
  {path:'e.mjs',addedLines:['x'],removedLines:[],oldText:'const user=1',newText:'const user=2'},{path:'f.mjs',addedLines:['if(x.can(a))'],removedLines:[]},
 ];
 for(const f of files){const h=authorizationHits(f);assert.equal(changesAuthorization(f),h.lines.length>0,f.path);assert.equal(namesAuthorization(f),h.lines.length>0||h.fileWord!==null,f.path);}
 assert.deepEqual(files.map(f=>authorizationHits(f)).map(h=>[h.lines.map(l=>l.word),h.fileWord]),[[['canEdit'],null],[['user'],null],[[],'role'],[[],null],[[],null],[['.can('],null]]);
 // Numbers: the old side counts context and removed lines, the new side context and added lines; a stripped empty
 // context line counts on both; a change block ends at a context line.
 const text='diff --git a/x.mjs b/x.mjs\n--- a/x.mjs\n+++ b/x.mjs\n@@ -10,5 +10,5 @@\n a\n-b\n+B\n\n c\n-d\n+D\n\\ No newline at end of file\n';
 const [f]=numberedDiffFiles(text);
 assert.deepEqual([f.removedAt,f.addedAt,f.removedBlock,f.addedBlock],[[11,14],[11,14],[0,1],[0,1]]);
 assert.deepEqual(diffFiles(text),[{path:'x.mjs',addedLines:['B','D'],removedLines:['b','d']}],'diffFiles keeps its shape');
},{mayskip:false}));

Then(...nodeTest('#2661 (review M1): a re-check whose fix names no authorization gets no section, and its line does not say it does',undefined,async t=>{
 const f=changed(t,{'src/access.mjs':OWNER_WAS},{'src/access.mjs':OWNER_NOW});
 f.review(INITIAL.replaceAll('lib/calc.mjs','src/access.mjs'));
 await oneCall(f);
 f.commit('test/calc.test.mjs','// add keeps numbers\n','test only');f.review(RESOLVED_ALL);
 const recheck=await f.run([]);
 assert.equal(recheck.exitCode,0,recheck.stdout);assert.equal(f.launches().length,2);
 assert.equal(locations(f.launches()[1].input),null,'the fix diff names nothing: no section in the re-check request');
 const line=recheck.stdout.split('\n').find(l=>l.includes('認可の規則'));
 assert(line&&!line.includes('依頼に入れる。')&&line.includes('是正の差分が認可を名指すときに'),line);
},{mayskip:false}));

Then(...nodeTest('#2661 (re-check 1 L1): rules first shown by a re-check are named as shown by an earlier call of the chain, not by its first review',undefined,async t=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 const first=await f.run(['--request-file',f.requestFile]);
 assert.equal(first.exitCode,0,first.stdout);assert.doesNotMatch(first.stdout,/認可の規則/,'the first review names no authorization');
 f.commit('src/access.mjs',OWNER_NOW,'add an access check');
 f.review('## ASC findings\n- M1 add ignores strings: unresolved (lib/calc.mjs:1, NaN for "x")\n- L1 naming: resolved\nASC-REVIEW high=0 medium=1 low=0\n');
 const one=await f.run([]);
 assert.equal(one.exitCode,0,one.stdout);assert.match(one.stdout,/This change touches authorization/,'re-check 1 shows the rules in full');
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n','fix');f.review(RESOLVED_ALL);
 const two=await f.run([]);
 assert.equal(two.exitCode,0,two.stdout);assert.equal(f.launches().length,3);
 const line=two.stdout.split('\n').find(l=>l.includes('認可の規則'));
 assert(line?.includes('このレビューの鎖の前の呼出しでReviewerへの依頼に入れ')&&!line.includes('初回'),line);
},{mayskip:false}));

Then(...nodeTest('#2661 (CodeRabbit): a change block of 128,001 lines gives its range without RangeError',undefined,()=>{
 const n=128001,text=`diff --git a/src/a.mjs b/src/a.mjs\n--- a/src/a.mjs\n+++ b/src/a.mjs\n@@ -1 +1,${n} @@\n-const owner=1;\n${'+\n'.repeat(n-1)}+const owner=2;\n`;
 assert.deepEqual(authorizationLocations(text),[`- src/a.mjs −1 +1–${n}（語: owner）`]);
},{mayskip:false}));

Then(...nodeTest('#2661 (CodeRabbit): the same path in a later diff section (committed, then uncommitted) gives the blocks of both',undefined,()=>{
 const part=(at,word)=>`diff --git a/src/access.mjs b/src/access.mjs\n--- a/src/access.mjs\n+++ b/src/access.mjs\n@@ -${at} +${at} @@\n-const ${word}=1;\n+const ${word}=2;\n`;
 assert.deepEqual(authorizationLocations(part(1,'owner')+part(30,'role')),['- src/access.mjs −1 +1（語: owner）','- src/access.mjs −30 +30（語: role）']);
 // (re-check L1) A section of the same path that names nothing adds no line for the path's name beside its blocks.
 const plain=`diff --git a/src/access.mjs b/src/access.mjs\n--- a/src/access.mjs\n+++ b/src/access.mjs\n@@ -1 +1 @@\n-const a=1;\n+const a=2;\n`;
 assert.deepEqual(authorizationLocations(plain+part(30,'owner')),['- src/access.mjs −30 +30（語: owner）']);
 assert.deepEqual(authorizationLocations(plain),['- src/access.mjs: 変えた行・fileの文字には無く、pathの名前が認可を表す'],'alone, the name still counts');
},{mayskip:false}));

Then(...nodeTest('#2661 (CodeRabbit): a path with a newline or a quote is written as JSON, so a location stays one line',undefined,()=>{
 const text='diff --git "a/src/a\\nb.mjs" "b/src/a\\nb.mjs"\n--- "a/src/a\\nb.mjs"\n+++ "b/src/a\\nb.mjs"\n@@ -1 +1 @@\n-const owner=1;\n+const owner=2;\n';
 const where=authorizationLocations(text);
 assert.deepEqual(where,['- "src/a\\nb.mjs" −1 +1（語: owner）']);assert(!where[0].includes('\n'));
 assert.deepEqual(authorizationLocations(text.replaceAll('a\\nb','plain')),['- src/plain.mjs −1 +1（語: owner）'],'a plain path is written as is');
},{mayskip:false}));

Then(...nodeTest('#2661 (CodeRabbit): rules first printed by a re-check whose launch failed are printed in full again on the retry',undefined,async t=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 assert.equal((await f.run(['--request-file',f.requestFile])).exitCode,0);
 f.commit('src/access.mjs',OWNER_NOW,'add an access check');
 f.review('## ASC findings\n- M1 add ignores strings: unresolved (lib/calc.mjs:1, NaN for "x")\n- L1 naming: resolved\nASC-REVIEW high=0 medium=1 low=0\n');
 const failed=await f.run([],{runHostSession:o=>runHostSession({...o,executable:`${f.root}/no-such-claude`})});
 assert.equal(failed.exitCode,2,failed.stdout);assert.match(failed.stdout,/This change touches authorization/);
 const retry=await f.run([]);
 assert.equal(retry.exitCode,0,retry.stdout);assert.match(retry.stdout,/This change touches authorization/,'the failed launch sent no request: the rules in full again');
 assert.doesNotMatch(retry.stdout,/前の呼出しでReviewerへの依頼に入れ/);
},{mayskip:false}));
