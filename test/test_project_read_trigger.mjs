import {tempDir} from './helpers/temp-dir.mjs';
/**
 * Read trigger (#1814, default since #2056): project-assets shows appending the v05/USAGE.md pointer to CLAUDE.md as a
 * diff; --apply appends it unless --no-read-trigger declines it, and --adopt-read-trigger <id>@<beforeSha256|absent>:
 * <blockSha256> binds an earlier plan. Counterexamples: no write by the plan or after declining, a stale preimage or changed text stops everything, existing bytes are kept byte for byte
 * (CRLF kept, non-UTF-8 left to the owner), no second proposal, AGENTS.md-only / symlinked / hardlinked / differently
 * cased CLAUDE.md gets manual text, Codex-only registration gets no proposal, conflicts write nothing, a failed apply
 * restores CLAUDE.md, a malformed record stops update and uninstall, uninstall keeps the owner's CLAUDE.md.
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {execFileSync,spawnSync} from 'node:child_process';
import {projectAssets,uninstallProjectAssets,readTriggerText} from '../src/project-assets.mjs';
import {GIT_NULL_DEVICE} from '../src/source-limits.mjs';
import {directGit} from './helpers/direct-git.mjs';
// #2901: git without the macOS xcrun shim (direct-git.mjs, #2421), before the tests start any git.
directGit();

const sha=(b)=>createHash('sha256').update(b).digest('hex');
function fixture(t){
 const root=tempDir('asc-read-trigger-');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const repo=path.join(root,'repo');fs.mkdirSync(repo);
 const git=(...args)=>execFileSync('git',args,{cwd:repo,encoding:'utf8',stdio:'pipe'});
 git('init','-q');git('config','user.name','Fixture');git('config','user.email','fixture@example.invalid');
 fs.writeFileSync(path.join(repo,'app.txt'),'base');git('add','.');git('commit','-qm','base');
 const work=path.join(root,'work');git('worktree','add','-qb','task',work);
 const pkg=path.join(root,'package');fs.mkdirSync(pkg);
 for(const name of ['v05','skills','src','bin','vendor','migration_inspect.mjs','README.md','package.json'])fs.cpSync(name,path.join(pkg,name),{recursive:true});
 return {root,work,pkg,claude:path.join(work,'CLAUDE.md')};
}
const text=()=>{const s=readTriggerText();assert.equal(typeof s,'string');assert(s.includes('.agent-skill-chain/skills/asc/SKILL.md'));return s;};
const block=()=>`<!-- asc:read-trigger v2 -->\n${text()}\n<!-- /asc:read-trigger -->\n`;
const approve=(o)=>`${o.id}@${o.beforeSha256}:${o.blockSha256}`;
const opts=(f)=>({packageRoot:f.pkg,registerClaudeSkill:true});

test('the shipped USAGE holds the read trigger text (a heading change is caught here, not by users)',()=>{
 assert(text().startsWith('このプロジェクトでASCを使う。'));
 // #1820: the trigger names change-bearing requests (incl. briefs held in a file) and the timing (before searching/reading files).
 assert(text().includes('変更を伴う依頼（依頼の中身がBRIEF.md等のfileにある場合を含む）'));
 // #2179: a change starts with worktree-create (the exact command), not with a `Skill(asc)` call: that call was one
 // request of its own in every measured session. The text says not to call the Skill then (without it, 2 of 3 real-host
 // runs still called it first), and names the Skill only for the output that asks for it and for the scenes the output
 // does not cover; the path only for a Host without the tool.
 assert(text().includes('は、最初のBashを`node .agent-skill-chain/bin/asc.mjs worktree-create . <Issue番号> <feature|fix|refactor|test|docs|chore> <slug> <base>`で始め（fileは出力の`repo`の絶対pathで読む）、出力の規則に従う（この時`asc` Skillは呼ばない）。'));
 assert(!text().includes('fileを探す・読む前に`asc` Skillを呼ぶ'));
 assert(text().includes('出力が示した時・失敗時と、Issue番号無し・独自の命名規約・作業の再開・複数Issue・PR後の対応・merge・ASCの更新の依頼だけ、先に`asc` Skillを呼ぶ（Skillツールが無ければ.agent-skill-chain/skills/asc/SKILL.md）。'));
 assert(text().includes('ASCの更新の依頼'));
 assert(text().includes('通常の質問・翻訳等はASCの対象ではない。'));
 // #2028 C2: fact-phrased (no imperative 読む/読め at the end of a sentence), no '@' (never read as a CLAUDE.md import),
 // and the always-on block stays within 1,000 bytes.
 assert(!/(?:読む|読め|せよ|すること)。/.test(text()));
 assert(!text().includes('@'));
 assert(Buffer.byteLength(block())<=1000);
 // #2056: the review request names its procedure (a truncated Skill listing sent it to the built-in review), and the
 // reference sentence is gone (start and the edit-time hook deliver the section). The block measured in #2028
 // criterion 4 (condition T) was 682526be…79dc; this text is the one the #2056 confirmation run measures. A changed
 // text needs a new measurement first.
 assert(text().includes('変更のレビュー・指摘の是正は`review-and-remediation` Skill'));assert(text().includes('.agent-skill-chain/skills/README.mdの目的別一覧'));
 // #2179 (C3, C6): the text is shorter and names the Skill tool; its hash is measured in the paid trials of #2179.
 // #2179 (entry without a Skill turn): the v2 block, the one the real-host runs of that change used.
 // The reading after worktree-create takes the work place from the output's `repo` (the same-call read guessed it with a
 // .worktrees glob); the runs of that change measured this text.
 assert.equal(sha(block()),'7ebc3dde051b7b915c2242c72e2bdd43f13b74127d5e75e9bf1bf8eae3bd05ec');
});

test('the plan shows the CLAUDE.md pointer with a diff and both hashes and writes nothing; --apply --no-read-trigger declines it',t=>{
 const f=fixture(t);fs.writeFileSync(f.claude,'# Project\n\nOwner rules.\n');
 const plan=projectAssets(f.work,opts(f));
 assert.equal(plan.readTrigger.default,'claude-md');
 const o=plan.readTrigger.options[0];
 assert.deepEqual([o.id,o.path,o.action,o.beforeSha256,o.blockSha256],['claude-md','CLAUDE.md','append',sha('# Project\n\nOwner rules.\n'),sha(block())]);
 assert.match(o.diff,/^--- a\/CLAUDE\.md\n\+\+\+ b\/CLAUDE\.md\n@@ -3,0 \+4,4 @@\n\+\n\+<!-- asc:read-trigger v2 -->\n\+/);
 assert(o.diff.includes(text()));
 assert.equal(plan.readTrigger.onApply,'claude-md');
 assert.equal(fs.readFileSync(f.claude,'utf8'),'# Project\n\nOwner rules.\n','the plan writes nothing');
 assert.equal(projectAssets(f.work,{...opts(f),noReadTrigger:true}).readTrigger.onApply,null);
 assert.equal(projectAssets(f.work,{...opts(f),apply:true,noReadTrigger:true}).applied,true);
 assert.equal(fs.readFileSync(f.claude,'utf8'),'# Project\n\nOwner rules.\n');
 assert.deepEqual(JSON.parse(fs.readFileSync(path.join(f.work,'.agent-skill-chain/distribution.json'),'utf8')).readTrigger,{adopted:[],declined:true});
 // Declined: never proposed or applied again by a later update, but an explicit adoption still works.
 const later=projectAssets(f.work,{...opts(f),apply:true});
 assert.deepEqual([later.readTrigger.declined,later.readTrigger.onApply],[true,null]);
 assert.equal(fs.readFileSync(f.claude,'utf8'),'# Project\n\nOwner rules.\n');
 assert.throws(()=>projectAssets(f.work,{...opts(f),apply:true,noReadTrigger:true,adoptReadTrigger:approve(o)}),/exclude each other/);
 projectAssets(f.work,{...opts(f),apply:true,adoptReadTrigger:approve(o)});
 assert(fs.readFileSync(f.claude,'utf8').endsWith(block()));
 assert.equal('declined' in JSON.parse(fs.readFileSync(path.join(f.work,'.agent-skill-chain/distribution.json'),'utf8')).readTrigger,false);
});

test('--apply without options appends the shown block by default (new install and update), once',t=>{
 const f=fixture(t);fs.writeFileSync(f.claude,'# Project\n');
 const o=projectAssets(f.work,opts(f)).readTrigger.options[0];
 const r=projectAssets(f.work,{...opts(f),apply:true});
 assert.equal(r.readTriggerAdopted.afterSha256,sha(fs.readFileSync(f.claude)));
 assert.equal(fs.readFileSync(f.claude,'utf8'),`# Project\n\n${block()}`);
 assert(r.notices.some(n=>n.includes('CLAUDE.md')));
 assert.deepEqual(JSON.parse(fs.readFileSync(path.join(f.work,'.agent-skill-chain/distribution.json'),'utf8')).readTrigger.adopted,[{id:'claude-md',path:'CLAUDE.md',blockSha256:o.blockSha256}]);
 // An existing Claude Code install without the block gets it on its next update.
 const g=fixture(t);projectAssets(g.work,{...opts(g),apply:true,noReadTrigger:true});
 const file=path.join(g.work,'.agent-skill-chain/distribution.json'),rec=JSON.parse(fs.readFileSync(file,'utf8'));delete rec.readTrigger;fs.writeFileSync(file,JSON.stringify(rec,null,2)+'\n');
 projectAssets(g.work,{...opts(g),apply:true});
 assert.equal(fs.readFileSync(g.claude,'utf8'),block());
});

test('approval appends the block byte-wise at the end, records it and is not proposed again',t=>{
 const f=fixture(t);const owner=Buffer.from('# Project\n\nOwner rules.\n');fs.writeFileSync(f.claude,owner);
 const o=projectAssets(f.work,opts(f)).readTrigger.options[0];
 const r=projectAssets(f.work,{...opts(f),apply:true,adoptReadTrigger:approve(o)});
 assert.equal(r.applied,true);assert.equal(r.conflicts.length,0);
 const after=fs.readFileSync(f.claude);
 assert(after.subarray(0,owner.length).equals(owner));
 assert.equal(after.toString(),`${owner}\n${block()}`);
 assert.equal(r.readTriggerAdopted.afterSha256,sha(after));
 const record=JSON.parse(fs.readFileSync(path.join(f.work,'.agent-skill-chain/distribution.json'),'utf8'));
 assert.deepEqual(record.readTrigger.adopted,[{id:'claude-md',path:'CLAUDE.md',blockSha256:sha(block())}]);
 const again=projectAssets(f.work,opts(f));assert.deepEqual(again.readTrigger.options,[]);assert.equal(again.readTrigger.adopted.length,1);
 fs.writeFileSync(f.claude,owner); // removed by the owner later: not proposed again, never re-added by an update
 assert.deepEqual(projectAssets(f.work,opts(f)).readTrigger.options,[]);
 assert.equal(projectAssets(f.work,{...opts(f),apply:true}).applied,true);assert(fs.readFileSync(f.claude).equals(owner));
});

test('absent file, missing final newline and CRLF: existing bytes are kept, CRLF stays CRLF',t=>{
 const a=fixture(t);const oa=projectAssets(a.work,opts(a)).readTrigger.options[0];
 assert.deepEqual([oa.action,oa.beforeSha256],['create','absent']);assert(oa.diff.startsWith(`--- ${GIT_NULL_DEVICE}\n`));
 projectAssets(a.work,{...opts(a),apply:true,adoptReadTrigger:approve(oa)});assert.equal(fs.readFileSync(a.claude,'utf8'),block());
 const b=fixture(t);const ob=Buffer.from('# P\nlast line');fs.writeFileSync(b.claude,ob);
 const pb=projectAssets(b.work,opts(b)).readTrigger.options[0];
 assert.match(pb.diff,/-last line\n\\ No newline at end of file\n\+last line\n\+\n\+<!-- asc:read-trigger v2 -->/);
 projectAssets(b.work,{...opts(b),apply:true,adoptReadTrigger:approve(pb)});
 const ab=fs.readFileSync(b.claude);assert(ab.subarray(0,ob.length).equals(ob));assert(ab.toString().startsWith('# P\nlast line\n\n<!-- asc:read-trigger v2 -->'));
 const c=fixture(t);const oc=Buffer.from('# P\r\nrule\r\n');fs.writeFileSync(c.claude,oc);
 const pc=projectAssets(c.work,opts(c)).readTrigger.options[0];assert.match(pc.diff,/CRLF/);assert.equal(pc.blockSha256,sha(block()));
 projectAssets(c.work,{...opts(c),apply:true,adoptReadTrigger:approve(pc)});
 const ac=fs.readFileSync(c.claude);assert(ac.subarray(0,oc.length).equals(oc));
 assert.equal(ac.toString(),`# P\r\nrule\r\n\r\n${block().replaceAll('\n','\r\n')}`);
});

test('non-UTF-8, UTF-16 or NUL-containing CLAUDE.md is never rewritten: manual text instead',t=>{
 for(const bytes of [Buffer.from([0x23,0x20,0x83,0x76,0x83,0x8d,0x0a]),Buffer.concat([Buffer.from([0xff,0xfe]),Buffer.from('# P\n','utf16le')]),Buffer.from('# P\n\0x\n')]){
  const f=fixture(t);fs.writeFileSync(f.claude,bytes);
  const p=projectAssets(f.work,opts(f));
  assert.deepEqual(p.readTrigger.options,[]);assert.match(p.readTrigger.manual.reason,/not UTF-8/);assert(p.readTrigger.manual.text.includes(text()));
  assert.throws(()=>projectAssets(f.work,{...opts(f),apply:true,adoptReadTrigger:`claude-md@${sha(bytes)}:${sha(block())}`}),/No such read trigger option/);
  assert(fs.readFileSync(f.claude).equals(bytes));
 }
});

test('mixed CRLF and LF line endings: manual text, the file is not written',t=>{
 const f=fixture(t);const bytes=Buffer.from('# P\r\nrule\nmore\r\n');fs.writeFileSync(f.claude,bytes);
 const p=projectAssets(f.work,opts(f));assert.deepEqual(p.readTrigger.options,[]);assert.match(p.readTrigger.manual.reason,/mixes CRLF and LF/);
 assert.throws(()=>projectAssets(f.work,{...opts(f),apply:true,adoptReadTrigger:`claude-md@${sha(bytes)}:${sha(block())}`}),/No such read trigger option/);
 assert(fs.readFileSync(f.claude).equals(bytes));
});

test('a changed preimage, changed text, wrong id or malformed value stops everything before any write',t=>{
 const f=fixture(t);fs.writeFileSync(f.claude,'# Project\n');
 const o=projectAssets(f.work,opts(f)).readTrigger.options[0];
 assert.throws(()=>projectAssets(f.work,{...opts(f),apply:true,adoptReadTrigger:`claude-md@${o.beforeSha256}:${'0'.repeat(64)}`}),/text changed after planning/);
 assert.throws(()=>projectAssets(f.work,{...opts(f),apply:true,adoptReadTrigger:`claude-md@${o.beforeSha256}`}),/Invalid --adopt-read-trigger/);
 assert.throws(()=>projectAssets(f.work,{...opts(f),apply:true,adoptReadTrigger:`claude-hook@absent:${o.blockSha256}`}),/No such read trigger option/);
 // A package whose shipped text differs from the one shown: the approval no longer matches.
 const usage=path.join(f.pkg,'v05/USAGE.md');fs.writeFileSync(usage,fs.readFileSync(usage,'utf8').replace('このプロジェクトでASCを使う','このプロジェクトではASCを使う'));
 assert.throws(()=>projectAssets(f.work,{...opts(f),apply:true,adoptReadTrigger:approve(o)}),/text changed after planning/);
 fs.appendFileSync(f.claude,'edited after the plan\n');
 assert.throws(()=>projectAssets(f.work,{...opts(f),apply:true,adoptReadTrigger:approve(o)}),/target changed after planning/);
 assert.equal(fs.readFileSync(f.claude,'utf8'),'# Project\nedited after the plan\n');
 assert.equal(fs.existsSync(path.join(f.work,'.agent-skill-chain/distribution.json')),false);
});

test('existing block, AGENTS.md-only, symlink, hardlink or differently cased file: no proposal',t=>{
 const a=fixture(t);fs.writeFileSync(a.claude,'# P\n<!-- asc:read-trigger v1 -->\nown text\n<!-- /asc:read-trigger -->\n');
 const pa=projectAssets(a.work,opts(a));assert.deepEqual(pa.readTrigger.options,[]);assert.equal(pa.readTrigger.present,true);
 const b=fixture(t);fs.writeFileSync(b.claude,'# Claude\n@AGENTS.md\n');
 const pb=projectAssets(b.work,opts(b));assert.deepEqual(pb.readTrigger.options,[]);assert.match(pb.readTrigger.manual.reason,/only refers to AGENTS\.md/);
 const c=fixture(t);fs.writeFileSync(path.join(c.work,'AGENTS.md'),'# Agents\n');fs.symlinkSync('AGENTS.md',c.claude);
 const pc=projectAssets(c.work,opts(c));assert.deepEqual(pc.readTrigger.options,[]);assert.match(pc.readTrigger.manual.reason,/symlink/);
 assert.equal(projectAssets(c.work,{...opts(c),apply:true}).applied,true);assert.equal(fs.readFileSync(path.join(c.work,'AGENTS.md'),'utf8'),'# Agents\n');
 const d=fixture(t);const other=path.join(d.root,'other.md');fs.writeFileSync(other,'# Shared\n');fs.linkSync(other,d.claude);
 const pd=projectAssets(d.work,opts(d));assert.deepEqual(pd.readTrigger.options,[]);assert.match(pd.readTrigger.manual.reason,/cannot be read safely/);
 assert.equal(fs.readFileSync(other,'utf8'),'# Shared\n');
 const e=fixture(t);fs.writeFileSync(path.join(e.work,'claude.md'),'# lower\n');
 if(!fs.existsSync(path.join(e.work,'CLAUDE.md'))||fs.readdirSync(e.work).includes('claude.md')){
  const pe=projectAssets(e.work,opts(e));assert.deepEqual(pe.readTrigger.options,[]);assert.match(pe.readTrigger.manual.reason,/claude\.md exists/);
 }
});

test('Codex-only registration gets no read trigger proposal (Codex stays manual)',t=>{
 const f=fixture(t);
 assert.equal('readTrigger' in projectAssets(f.work,{packageRoot:f.pkg,registerSkill:true}),false);
 assert.throws(()=>projectAssets(f.work,{packageRoot:f.pkg,registerSkill:true,apply:true,adoptReadTrigger:`claude-md@absent:${sha(block())}`}),/No such read trigger option/);
});

test('a conflicting asset stops everything: the adopted CLAUDE.md is not written',t=>{
 const f=fixture(t);fs.writeFileSync(f.claude,'# Project\n');
 fs.mkdirSync(path.join(f.work,'.claude/skills/asc'),{recursive:true});fs.writeFileSync(path.join(f.work,'.claude/skills/asc/SKILL.md'),'owner file with the same name');
 const plan=projectAssets(f.work,opts(f));assert(plan.conflicts.length>0);
 const r=projectAssets(f.work,{...opts(f),apply:true,adoptReadTrigger:approve(plan.readTrigger.options[0])});
 assert.equal(r.applied,false);assert.equal(fs.readFileSync(f.claude,'utf8'),'# Project\n');
});

test('a failed apply restores CLAUDE.md (appended and created)',t=>{
 for(const existing of [true,false]){
  const f=fixture(t);if(existing)fs.writeFileSync(f.claude,'# Project\n');
  const o=projectAssets(f.work,opts(f)).readTrigger.options[0];
  // CommonJS so the fake Git runs on every supported Node: it applies the patch, then fails, so rollback must run.
  const tools=path.join(f.root,'tools');fs.mkdirSync(tools);
  const realGit=execFileSync('which',['git'],{encoding:'utf8'}).trim(),originalPath=process.env.PATH;
  fs.writeFileSync(path.join(tools,'git'),`#!${process.execPath}\nconst {spawnSync}=require('node:child_process');const args=process.argv.slice(2);const r=spawnSync(${JSON.stringify(realGit)},args,{stdio:'inherit'});if(args.includes('apply'))process.exit(1);process.exit(r.status??1);\n`,{mode:0o755});
  try{process.env.PATH=tools+path.delimiter+originalPath;assert.throws(()=>projectAssets(f.work,{...opts(f),apply:true,adoptReadTrigger:approve(o)}),/Asset Git operation failed/);}finally{process.env.PATH=originalPath;}
  if(existing)assert.equal(fs.readFileSync(f.claude,'utf8'),'# Project\n');else assert.equal(fs.existsSync(f.claude),false);
  assert.equal(fs.existsSync(path.join(f.work,'.agent-skill-chain/distribution.json')),false);
 }
});

test('a malformed readTrigger record stops update and uninstall; a record without it (older version) still works',t=>{
 const f=fixture(t);assert.equal(projectAssets(f.work,{...opts(f),apply:true,noReadTrigger:true}).applied,true);
 const file=path.join(f.work,'.agent-skill-chain/distribution.json'),record=JSON.parse(fs.readFileSync(file,'utf8'));
 delete record.readTrigger;fs.writeFileSync(file,JSON.stringify(record,null,2)+'\n');
 assert.equal(projectAssets(f.work,opts(f)).readTrigger.options.length,1);
 for(const bad of [{adopted:'x'},{adopted:[],declined:'yes'},{adopted:[{id:'claude-hook',path:'CLAUDE.md',blockSha256:'0'.repeat(64)}]},{adopted:[{id:'claude-md',path:'../CLAUDE.md',blockSha256:'0'.repeat(64)}]}]){
  fs.writeFileSync(file,JSON.stringify({...record,readTrigger:bad}));
  assert.throws(()=>projectAssets(f.work,opts(f)),/Invalid read trigger record/);
  assert.throws(()=>uninstallProjectAssets(f.work,{packageRoot:f.pkg}),/Invalid read trigger record/);
 }
});

test('uninstall keeps the adopted CLAUDE.md and lists it as retained',t=>{
 const f=fixture(t);fs.writeFileSync(f.claude,'# Project\n');
 const o=projectAssets(f.work,opts(f)).readTrigger.options[0];
 projectAssets(f.work,{...opts(f),apply:true,adoptReadTrigger:approve(o)});
 const before=fs.readFileSync(f.claude);
 const plan=uninstallProjectAssets(f.work,{packageRoot:f.pkg});
 assert.deepEqual(plan.retained.map(r=>[r.path,r.kind]),[['CLAUDE.md','read-trigger']]);assert(!plan.changes.some(c=>c.path==='CLAUDE.md'));
 assert.equal(uninstallProjectAssets(f.work,{packageRoot:f.pkg,apply:true}).applied,true);assert.deepEqual(fs.readFileSync(f.claude),before);
});

test('CLI: --adopt-read-trigger needs --apply and one value',t=>{
 const f=fixture(t);
 const run=(...a)=>spawnSync(process.execPath,[path.resolve('bin/asc-v05.mjs'),'project-assets',f.work,...a],{encoding:'utf8'});
 assert.notEqual(run('--register-claude-skill','--adopt-read-trigger',`claude-md@absent:${sha(block())}`).status,0);
 assert.notEqual(run('--register-claude-skill','--apply','--adopt-read-trigger').status,0);
 const o=JSON.parse(run('--register-claude-skill').stdout).readTrigger.options[0];
 assert.equal(o.beforeSha256,'absent');
 assert.equal(run('--register-claude-skill','--apply','--adopt-read-trigger',approve(o)).status,0);
 assert.equal(fs.readFileSync(f.claude,'utf8'),block());
});

test('a block already written by hand is recorded as present (removing it later never brings the default back); --no-read-trigger on manual is recorded',t=>{
 const f=fixture(t);fs.writeFileSync(f.claude,'# P\n<!-- asc:read-trigger v1 -->\nown text\n<!-- /asc:read-trigger -->\n');
 projectAssets(f.work,{...opts(f),apply:true});
 assert.equal(JSON.parse(fs.readFileSync(path.join(f.work,'.agent-skill-chain/distribution.json'),'utf8')).readTrigger.present,true);
 fs.writeFileSync(f.claude,'# P\n');
 const later=projectAssets(f.work,{...opts(f),apply:true});
 assert.deepEqual([later.readTrigger.present,later.readTrigger.onApply],[true,null]);
 assert.equal(fs.readFileSync(f.claude,'utf8'),'# P\n');
 const g=fixture(t);fs.writeFileSync(g.claude,'# Claude\n@AGENTS.md\n');
 projectAssets(g.work,{...opts(g),apply:true,noReadTrigger:true});
 assert.equal(JSON.parse(fs.readFileSync(path.join(g.work,'.agent-skill-chain/distribution.json'),'utf8')).readTrigger.declined,true);
 fs.writeFileSync(g.claude,'# Claude\nOwn rules.\n');
 projectAssets(g.work,{...opts(g),apply:true});
 assert.equal(fs.readFileSync(g.claude,'utf8'),'# Claude\nOwn rules.\n');
});
