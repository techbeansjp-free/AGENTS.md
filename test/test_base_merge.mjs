import test from 'node:test';
import assert from 'node:assert/strict';
import {baseMergeVerdict} from '../src/base-merge.mjs';
import {directGit} from './helpers/direct-git.mjs';
// #2901: git without the macOS xcrun shim (direct-git.mjs, #2421), before the tests start any git.
directGit();

// #2306: the one judgement of a base merge that host-session (launch) and merge-check (submission) share. The rows
// are the partitions of "what each side did to a path since the merge base" and "what the merge holds there".
const f=(filename,sha,status='modified',mode)=>({filename,sha,status,...(mode?{mode}:{})});
const rows=[
 // name, PR side, base side, applied (merge against its base parent), expected: null (clean) or the reason
 ['each side changed another path, and the merge brings the PR side as it is',[f('a','1')],[f('b','2')],[f('a','1')],null],
 ['both sides changed one path to the same content, which the merge keeps',[f('a','1')],[f('a','1')],[],null],
 ['both sides removed one path',[f('a','9','removed')],[f('a','8','removed')],[],null],
 ['both sides changed one path to different content',[f('a','1')],[f('a','2')],[f('a','1')],/^both sides changed a$/],
 ['one side changed a path that the other removed',[f('a','1')],[f('a','0','removed')],[f('a','1','added')],/^both sides changed a$/],
 ['both sides changed one path alike, and the merge holds something else',[f('a','1')],[f('a','1')],[f('a','3')],/the merge differs from the PR side's changes at a$/],
 ['the merge edited the PR change',[f('a','1')],[f('b','2')],[f('a','3')],/differs from the PR side's changes at a$/],
 ['the merge dropped the PR change',[f('a','1')],[f('b','2')],[],/differs from the PR side's changes at a$/],
 ['the merge dropped the base change',[f('a','1')],[f('b','2')],[f('a','1'),f('b','0')],/differs from the PR side's changes at b$/],
 ['the merge added a change of its own',[f('a','1')],[f('b','2')],[f('a','1'),f('c','5','added')],/differs from the PR side's changes at c$/],
 ['the merge kept a path the PR side removed',[f('a','1','removed')],[f('b','2')],[],/differs from the PR side's changes at a$/],
 ['a rename paired on one list only is the same change',[{filename:'n',previous_filename:'o',sha:'1',status:'renamed'}],[f('b','2')],[f('o','7','removed'),f('n','1','added')],null],
 ['a content hash that cannot be read is never equal',[f('a',undefined)],[f('a',undefined)],[],/^both sides changed a$/],
 ['with modes in the lists: the same content under two modes is two changes',[f('a','1','modified','100755')],[f('a','1','modified','100644')],[],/^both sides changed a$/],
 ['with modes in the lists: the merge changed the mode of a PR change',[f('a','1','modified','100644')],[],[f('a','1','modified','100755')],/differs from the PR side's changes at a$/],
];
for(const [name,prSide,baseSide,applied,expected] of rows)test(`base merge: ${name}`,()=>{
 const verdict=baseMergeVerdict({prSide,baseSide,applied});
 if(expected===null){assert.equal(verdict.clean,true,verdict.reason);assert.deepEqual(verdict.paths,[]);}
 else{assert.equal(verdict.clean,false);assert.match(verdict.reason,expected);assert(verdict.paths.length>0,'A merge that is not clean always names a path to check');}
});

test('base merge: lists without modes ask for the trees, and a path both sides changed alike needs one mode on all three',()=>{
 const asked=[],modes=table=>role=>{asked.push(role);return new Map(Object.entries(table[role]));};
 const lists={prSide:[f('a','1'),f('c','4')],baseSide:[f('a','1')],applied:[f('c','4')]};
 const one={a:'100644',c:'100644'};
 assert.equal(baseMergeVerdict({...lists,modes:modes({merge:one,pr:one,base:one})}).clean,true);
 assert.deepEqual(asked,['merge','pr','base']);
 assert.match(baseMergeVerdict({...lists,modes:modes({merge:one,pr:one,base:{a:'100755'}})}).reason,/the merge changed the file mode of a$/);
 assert.match(baseMergeVerdict({...lists,modes:modes({merge:{a:'100644',c:'100755'},pr:one,base:one})}).reason,/the merge changed the file mode of c$/);
 // Nothing both sides changed: the base tree is not read. Something else found first: no tree is read.
 asked.length=0;baseMergeVerdict({prSide:[f('c','4')],baseSide:[],applied:[f('c','4')],modes:modes({merge:one,pr:one})});assert.deepEqual(asked,['merge','pr']);
 asked.length=0;baseMergeVerdict({prSide:[f('c','4')],baseSide:[f('c','5')],applied:[],modes:modes({})});assert.deepEqual(asked,[]);
});

// #2387: the rule read from Git itself (reproducedMerge). Real repositories: the merge is reproduced with merge-tree and
// the attributes of the base parent, and the PR side's change must survive as reviewed.
import fs from 'node:fs';import path from 'node:path';import {spawnSync} from 'node:child_process';
import {tempDir} from './helpers/temp-dir.mjs';
import {reproducedMerge,carried,patchParts} from '../src/base-merge.mjs';
import {checkReviewed,quickReviewed} from '../src/merge-check.mjs';
import {remediationScope} from '../src/host-session.mjs';

const ENV={...Object.fromEntries(Object.entries(process.env).filter(([k])=>!k.startsWith('GIT_'))),GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:'/dev/null',GIT_AUTHOR_NAME:'t',GIT_AUTHOR_EMAIL:'t@example.com',GIT_COMMITTER_NAME:'t',GIT_COMMITTER_EMAIL:'t@example.com'};
const repoOf=()=>{
 const dir=tempDir('asc-union-');
 const git=(...args)=>{const r=spawnSync('git',['-C',dir,...args],{encoding:'utf8',env:ENV});return {status:r.status,out:r.stdout.trim(),err:r.stderr};};
 const ok=(...args)=>{const r=git(...args);assert.equal(r.status,0,`git ${args.join(' ')}: ${r.err}`);return r.out;};
 const write=(file,text)=>{fs.mkdirSync(path.dirname(path.join(dir,file)),{recursive:true});fs.writeFileSync(path.join(dir,file),text);};
 const append=(file,text)=>fs.appendFileSync(path.join(dir,file),text);
 const commit=message=>{ok('add','-A');ok('commit','-q','--no-verify','-m',message);return ok('rev-parse','HEAD');};
 ok('init','-q','-b','main');
 return {dir,git,ok,write,append,commit,sha:rev=>ok('rev-parse',rev)};
};
const TABLE='# History\n\n| id |\n|---|\n';
// The Issue's setup: history.md merge=union on main, three branches from one point that each add one row.
const unionRepo=({attributes='history.md merge=union\n'}={})=>{
 const r=repoOf();
 if(attributes!==null)r.write('.gitattributes',attributes);
 r.write('history.md',TABLE);r.write('other.md','x\n');r.commit('init');
 for(const b of ['A','B','C'])r.ok('branch',b);
 for(const b of ['A','B','C']){r.ok('checkout','-q',b);r.append('history.md',`| ${b} |\n`);r.commit(b);}
 r.ok('checkout','-q','main');r.ok('merge','-q','--no-ff','--no-verify','A','-m','merge A');
 return r;
};
const mergeMain=(r,branch,{allowConflict=false}={})=>{
 r.ok('checkout','-q',branch);
 const merged=r.git('merge','-q','--no-verify','main','-m',`merge main into ${branch}`);
 if(!allowConflict)assert.equal(merged.status,0,merged.err);
 return merged.status;
};
const sides=(r,merge='HEAD')=>({merge:r.sha(merge),pr:r.sha(`${merge}^1`),base:r.sha(`${merge}^2`)});
// Whether this Git has --attr-source (and so can reproduce a merge with the base's attributes).
const supported=spawnSync('git',['--attr-source=HEAD','version'],{encoding:'utf8'}).status===0;
const expectClean=(verdict,message)=>{
 // A Git without --attr-source cannot answer: the merge is then not accepted (fail closed), never accepted on a guess.
 if(!supported){assert.notEqual(verdict.clean,true,message);return;}
 assert.equal(verdict.clean,true,`${message}: ${verdict.reason}`);
};

// A GitHub API stand-in that answers from the local clone, so merge-check's reviewedHead reads the real merges.
const ghFrom=r=>args=>{
 const url=args[1];let m;
 const raw=(from,to)=>r.ok('diff','--raw','--no-renames','--no-abbrev','-z',from,to).split('\0').filter(Boolean).reduce((list,part,i,all)=>{if(i%2===0){const [,,,sha,status]=part.slice(1).split(' ');list.push({filename:all[i+1],sha,status:status==='D'?'removed':status==='A'?'added':'modified'});}return list;},[]);
 if((m=/^repos\/[^/]+\/[^/]+\/commits\/([^/]+)$/.exec(url))){const sha=r.sha(m[1]);return {sha,parents:r.ok('rev-list','--parents','-n','1',sha).split(' ').slice(1).map(p=>({sha:p})),commit:{tree:{sha:r.sha(`${sha}^{tree}`)}}};}
 if((m=/^repos\/[^/]+\/[^/]+\/compare\/([^.]+)\.\.\.(.+)$/.exec(url))){
  const a=r.sha(m[1]),b=r.sha(decodeURIComponent(m[2])),base=r.ok('merge-base',a,b);
  return {status:a===b?'identical':base===a?'ahead':base===b?'behind':'diverged',merge_base_commit:{sha:base},files:raw(base,b)};
 }
 if((m=/^repos\/[^/]+\/[^/]+\/git\/trees\/([0-9a-f]+)/.exec(url)))return {truncated:false,tree:r.ok('ls-tree','-r','-z',m[1]).split('\0').filter(Boolean).map(line=>({mode:line.split(' ')[0],path:line.split('\t')[1]}))};
 throw Error(`unexpected ${url}`);
};

test('union merge (the reported case): A, B and C each add a row; each base merge is Git\'s own and is accepted',()=>{
 const r=unionRepo();
 const reviewedB=r.sha('B');mergeMain(r,'B');
 const b=sides(r);
 // Before: the path rule (GitHub lists) refuses it, since both sides changed history.md.
 const lists=(from,to)=>r.ok('diff','--raw','--no-renames','--no-abbrev','-z',from,to).split('\0').filter(Boolean).reduce((l,p,i,all)=>{if(i%2===0){const [,mode,,sha,s]=p.slice(1).split(' ');l.push({filename:all[i+1],sha,mode,status:s==='D'?'removed':'modified'});}return l;},[]);
 const mb=r.ok('merge-base',b.pr,b.base);
 assert.match(baseMergeVerdict({prSide:lists(mb,b.pr),baseSide:lists(mb,b.base),applied:lists(b.base,b.merge)}).reason,/^both sides changed history\.md$/);
 expectClean(reproducedMerge(r.dir,b),'B after A');
 // merge-check: without a local clone the reviewed HEAD fails as before; with the clone Git reproduces the merge.
 const gh=ghFrom(r);
 assert.equal(checkReviewed(gh,'o/r',b.merge,reviewedB,'main').status,'fail');
 const withGit=checkReviewed(gh,'o/r',b.merge,reviewedB,'main',r.dir);
 if(supported)assert.equal(withGit.status,'pass',withGit.detail);else assert.equal(withGit.status,'fail');
 // host-session has nothing to show for it either.
 if(supported)assert.throws(()=>remediationScope({targetDirectory:r.dir,targetHead:b.merge,previousHead:reviewedB,base:'main',onlyBaseMerges:true}),e=>e.code==='ASC_NOTHING_TO_RECHECK');
 r.ok('checkout','-q','main');r.ok('merge','-q','--no-ff','--no-verify','B','-m','merge B');
 const reviewedC=r.sha('C');mergeMain(r,'C');
 expectClean(reproducedMerge(r.dir,sides(r)),'C after A and B');
 assert.equal(fs.readFileSync(path.join(r.dir,'history.md'),'utf8').split('\n').filter(line=>/^\| [ABC] \|$/.test(line)).length,3);
 if(supported)assert.equal(checkReviewed(gh,'o/r',r.sha('HEAD'),reviewedC,'main',r.dir).status,'pass');
});

// (CodeRabbit on 682f6ccc2) The small-code tier's walk (quickReviewed) takes a base merge the path lists refuse when Git
// reproduces it in the local clone, as checkReviewed does, also with a fix commit after the merge.
test('small-code: a base merge Git reproduces, followed by a fix commit, is taken with the local clone only',()=>{
 const r=unionRepo();
 const reviewedB=r.sha('B');mergeMain(r,'B');r.write('fix.txt','fix\n');const head=r.commit('fix');
 const gh=ghFrom(r),tier=()=>({tier:'small-code',detail:'small-code at the PR HEAD'});
 const without=quickReviewed(gh,'o/r',head,reviewedB,tier,1,'main');
 assert.equal(without.pass,false);assert.match(without.detail,/is not a clean merge of main: both sides changed history\.md/);
 const withGit=quickReviewed(gh,'o/r',head,reviewedB,tier,1,'main',r.dir);
 if(supported)assert.equal(withGit.pass,true,withGit.detail);else assert.equal(withGit.pass,false);
 // A merged parent not on the base is refused before Git is asked.
 r.ok('checkout','-q','-b','side',reviewedB);r.write('side.txt','s\n');r.commit('side');
 r.ok('checkout','-q','B');r.ok('merge','-q','--no-ff','--no-verify','side','-m','merge side');
 const off=quickReviewed(gh,'o/r',r.sha('HEAD'),reviewedB,tier,1,'main',r.dir);
 assert.equal(off.pass,false);assert.match(off.detail,/is not on main; it needs its re-check/);
});

test('control: the base changed another path, accepted by the path rule and by Git alike',()=>{
 const r=repoOf();r.write('history.md',TABLE);r.write('other.md','x\n');r.commit('init');r.ok('branch','C');
 r.append('other.md','y\n');r.commit('base other');
 r.ok('checkout','-q','C');r.append('history.md','| C |\n');r.commit('C');
 const reviewed=r.sha('C');mergeMain(r,'C');
 const s=sides(r);
 expectClean(reproducedMerge(r.dir,s),'another path');
 assert.equal(checkReviewed(ghFrom(r),'o/r',s.merge,reviewed,'main').status,'pass');
});

test('an ordinary text merge of two hunks of one file is accepted; both sides making the same change too',()=>{
 const r=repoOf();
 r.write('f.txt',Array.from({length:20},(_,i)=>`line ${i}`).join('\n')+'\n');r.write('same.txt','a\n');r.commit('init');r.ok('branch','pr');
 r.write('f.txt',fs.readFileSync(path.join(r.dir,'f.txt'),'utf8').replace('line 2\n','line two\n'));r.write('same.txt','b\n');r.commit('base');
 r.ok('checkout','-q','pr');r.write('f.txt',fs.readFileSync(path.join(r.dir,'f.txt'),'utf8').replace('line 17\n','line seventeen\n'));r.write('same.txt','b\n');r.commit('pr');
 mergeMain(r,'pr');
 expectClean(reproducedMerge(r.dir,sides(r)),'two hunks');
});

test('refused: a change by hand in the merge, a conflict resolved by hand, a lost PR change, a missing object',()=>{
 const edited=unionRepo();mergeMain(edited,'B');
 edited.append('history.md','| by hand |\n');edited.ok('commit','-q','--amend','--no-edit','-a','--no-verify');
 const e=reproducedMerge(edited.dir,sides(edited));
 if(supported)assert.match(e.reason,/differs from Git's automatic merge .* at history\.md$/);assert.notEqual(e.clean,true);

 const conflict=unionRepo({attributes:null});
 assert.equal(mergeMain(conflict,'B',{allowConflict:true}),1);
 conflict.write('history.md',TABLE+'| A |\n| B |\n');conflict.commit('resolved by hand');
 const c=reproducedMerge(conflict.dir,sides(conflict));
 if(supported){assert.equal(c.clean,false);assert.match(c.reason,/conflicts at history\.md$/);}else assert.notEqual(c.clean,true);

 // Git's union merge passes (1) here, yet the PR's removal of a row the base changed is lost: rule (2) refuses it.
 const lost=repoOf();lost.write('.gitattributes','history.md merge=union\n');lost.write('history.md',TABLE+'| old |\n| keep |\n');lost.commit('init');lost.ok('branch','pr');
 lost.write('history.md',TABLE+'| old (base) |\n| keep |\n');lost.commit('base edits the row');
 lost.ok('checkout','-q','pr');lost.write('history.md',TABLE+'| keep |\n');lost.commit('pr removes the row');
 mergeMain(lost,'pr');
 assert.match(fs.readFileSync(path.join(lost.dir,'history.md'),'utf8'),/old \(base\)/,'union kept the base row the PR removed');
 const l=reproducedMerge(lost.dir,sides(lost));
 if(supported){assert.equal(l.clean,false);assert.match(l.reason,/does not carry the PR side's own change as it was .* at history\.md$/);}else assert.notEqual(l.clean,true);

 const missing=unionRepo();
 const m=reproducedMerge(missing.dir,{merge:'1'.repeat(40),pr:missing.sha('B'),base:missing.sha('main')});
 assert.equal(m.clean,null);assert.match(m.reason,/is not in .*fetch the PR HEAD there/);
 assert.equal(reproducedMerge(tempDir('asc-not-git-'),sides(edited)).clean,null);
});

test('refused: a merge driver declared only by the PR side, in info/attributes, or other than Git\'s own',()=>{
 // The base declares nothing; the PR side adds the union declaration and merges with it: not the trusted side's.
 const head=unionRepo({attributes:null});
 head.ok('checkout','-q','B');head.write('.gitattributes','history.md merge=union\n');head.commit('declare union on the PR side');
 mergeMain(head,'B');
 assert.notEqual(reproducedMerge(head.dir,sides(head)).clean,true);
 // The clone's own $GIT_DIR/info/attributes is not the base either.
 const info=unionRepo({attributes:null});
 fs.writeFileSync(path.join(info.dir,'.git','info','attributes'),'history.md merge=union\n');
 mergeMain(info,'B');
 assert.notEqual(reproducedMerge(info.dir,sides(info)).clean,true);
 // A driver command from the configuration (here: keep the PR side only) is not run, so its result is not Git's merge.
 const custom=unionRepo({attributes:'history.md merge=mine\n'});
 custom.ok('config','merge.mine.driver','true');
 mergeMain(custom,'B');
 const d=reproducedMerge(custom.dir,sides(custom));
 assert.notEqual(d.clean,true,'a configured driver is not reproduced');
});

test('union: both sides add a blank line and a section; Git keeps one blank line, which counts as carried',()=>{
 const r=repoOf();r.write('.gitattributes','history.md merge=union\n');r.write('history.md','# H\n- x\n');r.commit('init');r.ok('branch','pr');
 r.append('history.md','\n## A\n- a\n');r.commit('A');
 r.ok('checkout','-q','pr');r.append('history.md','\n## B\n- b\n');r.commit('B');
 mergeMain(r,'pr');
 assert.equal(fs.readFileSync(path.join(r.dir,'history.md'),'utf8').split('\n').filter(line=>line==='').length,2,'Git took the blank line once');
 expectClean(reproducedMerge(r.dir,sides(r)),'the shared blank line');
 // The same merge with a line of the PR side's own edited out by hand is refused.
 r.write('history.md',fs.readFileSync(path.join(r.dir,'history.md'),'utf8').replace('- b\n',''));r.ok('commit','-q','--amend','--no-edit','-a','--no-verify');
 assert.notEqual(reproducedMerge(r.dir,sides(r)).clean,true);
});

test('carried: a reviewed added line may be missing only when the base side added it too, in order and counted',()=>{
 assert.equal(carried(['','## B','- b'],['## B','- b'],['','## A','- a']),true,'the blank line Git took once from the base');
 assert.equal(carried(['','## B','- b'],['## B'],['']),false,'a reviewed line the base did not add is lost');
 assert.equal(carried(['','','x'],['x'],['']),false,'two reviewed blank lines, one on the base: one is lost');
 assert.equal(carried(['a','b'],['b','a'],[]),false,'another order is not the reviewed change');
 assert.equal(carried(['a'],['a','extra'],['extra']),false,'a line the merge adds beyond the reviewed ones');
 assert.equal(carried([],[],[]),true);
 const parts=patchParts('diff --git a/f b/f\nindex 1..2 100644\n--- a/f\n+++ b/f\n@@ -1,0 +2,2 @@ ctx\n+x\n-y\n');
 assert.deepEqual(parts.changed,{'+':['x'],'-':['y']});
 assert.equal(parts.header,'diff --git a/f b/f\n--- a/f\n+++ b/f');
});

test('(CodeRabbit) a reviewed line without its final newline is not carried by a merge that has it',()=>{
 const r=repoOf();r.write('.gitattributes','f.txt merge=union\n');r.write('f.txt','a\n');r.commit('init');r.ok('branch','pr');
 r.write('f.txt','a\nX\n');r.commit('base adds X');
 r.ok('checkout','-q','pr');r.write('f.txt','a\nX');r.commit('pr adds X without a newline');
 mergeMain(r,'pr');
 assert.notEqual(reproducedMerge(r.dir,sides(r)).clean,true);
 assert.notDeepEqual(patchParts('@@ -1,0 +2 @@\n+X\n\\ No newline at end of file\n').changed['+'],patchParts('@@ -1,0 +2 @@\n+X\n').changed['+']);
});

test('(CodeRabbit) a path that is not UTF-8 is not answered',t=>{
 // union on the path too, so Git merges it without a conflict (keeping the base row the PR removed): without the
 // check its patches, read under the mangled name, would be empty and the merge accepted.
 const r=unionRepo({attributes:'history.md merge=union\n*.txt merge=union\n'});
 const name=Buffer.concat([Buffer.from(r.dir+'/f'),Buffer.from([0xff]),Buffer.from('.txt')]);
 try{fs.writeFileSync(name,'old\nkeep\n');}catch{t.skip('this file system accepts only UTF-8 names');return;}
 r.ok('add','-A');r.ok('commit','-q','--no-verify','-m','add');r.ok('branch','-f','pr');
 fs.writeFileSync(name,'old (base)\nkeep\n');r.ok('commit','-q','--no-verify','-am','base edits');
 r.ok('checkout','-q','pr');fs.writeFileSync(name,'keep\n');r.ok('commit','-q','--no-verify','-am','pr removes');
 mergeMain(r,'pr');
 const verdict=reproducedMerge(r.dir,sides(r));
 if(supported){assert.equal(verdict.clean,null,verdict.reason);assert.match(verdict.reason,/changes of the two sides/);}else assert.notEqual(verdict.clean,true);
});

test('(CodeRabbit) GitHub lists that cannot be read are asked of Git; when Git cannot accept, the error stands',()=>{
 const r=unionRepo();const reviewed=r.sha('B');mergeMain(r,'B');const head=r.sha('HEAD');
 const base=ghFrom(r),gh=args=>{if(/\/compare\/[0-9a-f]{40}\.\.\.[0-9a-f]{40}$/.test(args[1]))throw Error('compare reached the 300-file limit');return base(args);};
 assert.throws(()=>checkReviewed(gh,'o/r',head,reviewed,'main'),/300-file limit/);
 if(supported)assert.equal(checkReviewed(gh,'o/r',head,reviewed,'main',r.dir).status,'pass');
 r.append('history.md','| by hand |\n');r.ok('commit','-q','--amend','--no-edit','-a','--no-verify');
 assert.throws(()=>checkReviewed(gh,'o/r',r.sha('HEAD'),reviewed,'main',r.dir),/300-file limit.*Git/);
});

test('(CodeRabbit) every reviewed added line already on the base: the merge changes nothing and carries the PR side',()=>{
 const r=repoOf();r.write('.gitattributes','f.txt merge=union\n');r.write('f.txt','a\n');r.commit('init');r.ok('branch','pr');
 r.write('f.txt','a\nX\nY\n');r.commit('base adds X and Y');
 r.ok('checkout','-q','pr');r.write('f.txt','a\nX\n');r.commit('pr adds X');
 mergeMain(r,'pr');
 assert.equal(fs.readFileSync(path.join(r.dir,'f.txt'),'utf8'),'a\nX\nY\n');
 expectClean(reproducedMerge(r.dir,sides(r)),'the reviewed line is on the base already');
});
