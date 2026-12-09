import {tempDir} from './helpers/temp-dir.mjs';
/**
 * #2179: the v2 read trigger imports the project copy of the ASC entry into CLAUDE.md, and is written only together
 * with the claudeMdExcludes patterns that keep a worktree's copy from being loaded a second time. An unedited v1 block
 * that ASC appended is replaced in place on --apply; an edited one is shown for adoption by hand; an install without
 * the v2 block gets the next step from `start`. Counterexamples: an edited v1 block is not rewritten, a declined
 * upgrade is not proposed again, settings ASC cannot extend stop the block (default) or the explicit adoption, the
 * bytes around the block stay.
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {projectAssets,uninstallProjectAssets,readTriggerText,CORE_IMPORT,CORE_EXCLUDES} from '../src/project-assets.mjs';
import {coreImportNotice,projectContext} from '../src/project-context.mjs';

const sha=b=>createHash('sha256').update(b).digest('hex');
function fixture(t){
 const root=tempDir('asc-core-import-');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const repo=path.join(root,'repo');fs.mkdirSync(repo);
 const git=(...args)=>execFileSync('git',args,{cwd:repo,encoding:'utf8',stdio:'pipe'});
 git('init','-q');git('config','user.name','Fixture');git('config','user.email','fixture@example.invalid');
 fs.writeFileSync(path.join(repo,'app.txt'),'base');git('add','.');git('commit','-qm','base');
 const work=path.join(root,'work');git('worktree','add','-qb','task',work);
 const pkg=path.join(root,'package');fs.mkdirSync(pkg);
 for(const name of ['v05','skills','src','bin','migration_inspect.mjs','README.md','package.json'])fs.cpSync(name,path.join(pkg,name),{recursive:true});
 return {root,work,pkg,claude:path.join(work,'CLAUDE.md'),settings:path.join(work,'.claude/settings.json'),record:path.join(work,'.agent-skill-chain/distribution.json')};
}
const opts=f=>({packageRoot:f.pkg,registerClaudeSkill:true});
const v2=()=>`<!-- asc:read-trigger v2 -->\n${readTriggerText()}\n<!-- /asc:read-trigger -->\n`;
// The v1 block as v0.5.366 appended it (its text from that release's v05/USAGE.md).
const V1_TEXT='このプロジェクトでASCを使う。実装・修正・画面やファイルの新規作成など変更を伴う依頼（依頼の中身がBRIEF.md等のfileにある場合を含む）と、開発の開始・再開・PR提出・許可されたmergeと後片付け・ASCの更新の依頼の手順は.agent-skill-chain/skills/asc/SKILL.mdにあり、その手順はfileを探す・読む前の作業場所の決定と`start`から始まる。変更のレビュー・指摘の是正の手順は.agent-skill-chain/skills/review-and-remediation/SKILL.md、調査・見積・検証の高速化などは.agent-skill-chain/skills/README.mdの目的別一覧にある。本文が無い場合は導入状態の確認が要る。対象・規約・版が変わった場合は、影響する箇所の読み直しが要る。通常の質問・翻訳等はASCの対象ではない。Skillの読取りは外部操作の許可ではない。';
const v1=`<!-- asc:read-trigger v1 -->\n${V1_TEXT}\n<!-- /asc:read-trigger -->\n`;
const readJson=file=>JSON.parse(fs.readFileSync(file,'utf8'));
// An install made by v0.5.366: the v1 block appended to CLAUDE.md and recorded as adopted.
function oldInstall(f,before='# Project\n\nOwner rules.\n',after=''){
 assert.equal(projectAssets(f.work,{...opts(f),apply:true,noReadTrigger:true}).applied,true);
 fs.writeFileSync(f.claude,`${before}\n${v1}${after}`);
 const rec=readJson(f.record);rec.readTrigger={adopted:[{id:'claude-md',path:'CLAUDE.md',blockSha256:sha(v1)}]};
 fs.writeFileSync(f.record,JSON.stringify(rec,null,2)+'\n');
}

test('the v2 block imports the project copy of the ASC entry, which the install writes',t=>{
 assert(readTriggerText().endsWith(`\n${CORE_IMPORT}`));
 const f=fixture(t);projectAssets(f.work,{...opts(f),apply:true});
 const target=path.join(f.work,CORE_IMPORT.slice(1));
 assert(fs.existsSync(target),'the imported file is a distributed asset');
 assert(fs.readFileSync(target,'utf8').includes('## 許可されたmerge'));
 // The excluded paths are the same file in a worktree under .worktrees/ or .claude/worktrees/.
 for(const p of CORE_EXCLUDES)assert(p.endsWith(`/${CORE_IMPORT.slice(1)}`)&&/^\*\*\/(?:\.worktrees|\.claude\/worktrees)\/\*\//.test(p),p);
});

test('a new install writes the v2 block and the claudeMdExcludes patterns together and records both',t=>{
 const f=fixture(t);fs.writeFileSync(f.claude,'# Project\n');
 const plan=projectAssets(f.work,opts(f));
 assert.equal(plan.readTrigger.onApply,'claude-md');
 assert.equal(plan.coreExclude.onApply,'claude-md-excludes');
 assert(plan.coreExclude.options[0].diff.includes('"claudeMdExcludes"'));
 const r=projectAssets(f.work,{...opts(f),apply:true});
 assert.equal(fs.readFileSync(f.claude,'utf8'),`# Project\n\n${v2()}`);
 assert.deepEqual(readJson(f.settings).claudeMdExcludes,CORE_EXCLUDES);
 // The hooks of the same apply are kept: the exclusion is planned on the bytes they leave.
 assert(readJson(f.settings).hooks.PreToolUse.length>0);
 assert.deepEqual(readJson(f.record).readTrigger,{adopted:[{id:'claude-md',path:'CLAUDE.md',blockSha256:sha(v2())}],excludes:true});
 assert(r.notices.some(n=>n.includes('claudeMdExcludes')));
 // Nothing more on the next update; start gives no notice.
 const again=projectAssets(f.work,opts(f));
 assert.deepEqual(again.readTrigger.options,[]);assert.equal(again.coreExclude.present,'.claude/settings.json');
 assert.equal(coreImportNotice(f.work),null);
 // Uninstall keeps both with the owner's files.
 const u=uninstallProjectAssets(f.work,{packageRoot:f.pkg});
 assert.deepEqual(u.retained.map(x=>x.kind).sort(),['claude-md-excludes','read-trigger']);
});

test('an old install (v1 block appended by ASC) gets the next step from start, and --apply replaces the block in place',t=>{
 const f=fixture(t);oldInstall(f,'# Project\n\nOwner rules.\n','\nOwner notes after the block.\n');
 const notice=coreImportNotice(f.work);
 assert.match(notice,/does not import the ASC entry/);assert.match(notice,/project-assets <project-directory> --apply/);
 assert(projectContext(f.work).notices.includes(notice),'start shows it in context.notices');
 const plan=projectAssets(f.work,opts(f)),o=plan.readTrigger.options[0];
 assert.deepEqual([o.action,o.replacesSha256,o.blockSha256,plan.readTrigger.onApply,plan.coreExclude.onApply],['upgrade',sha(v1),sha(v2()),'claude-md','claude-md-excludes']);
 assert.match(o.diff,/-<!-- asc:read-trigger v1 -->/);assert.match(o.diff,/\+<!-- asc:read-trigger v2 -->/);
 const r=projectAssets(f.work,{...opts(f),apply:true});
 assert.equal(fs.readFileSync(f.claude,'utf8'),`# Project\n\nOwner rules.\n\n${v2()}\nOwner notes after the block.\n`);
 assert.deepEqual(readJson(f.record).readTrigger,{adopted:[{id:'claude-md',path:'CLAUDE.md',blockSha256:sha(v2())}],excludes:true});
 assert.deepEqual(readJson(f.settings).claudeMdExcludes,CORE_EXCLUDES);
 assert(r.notices.some(n=>n.startsWith('Replaced the v1 ASC read trigger block')));
 assert.equal(coreImportNotice(f.work),null);
 assert.deepEqual(projectAssets(f.work,opts(f)).readTrigger.options,[]);
});

test('a CRLF CLAUDE.md keeps CRLF when the v1 block is replaced',t=>{
 const f=fixture(t);oldInstall(f);
 fs.writeFileSync(f.claude,`# P\r\n\r\n${v1.replaceAll('\n','\r\n')}`);
 projectAssets(f.work,{...opts(f),apply:true});
 assert.equal(fs.readFileSync(f.claude,'utf8'),`# P\r\n\r\n${v2().replaceAll('\n','\r\n')}`);
});

test('an edited v1 block is not rewritten: the plan shows the v2 block and the patterns, start keeps the notice',t=>{
 const f=fixture(t);oldInstall(f);
 const edited=fs.readFileSync(f.claude,'utf8').replace('通常の質問','普段の質問');fs.writeFileSync(f.claude,edited);
 const plan=projectAssets(f.work,opts(f));
 assert.deepEqual(plan.readTrigger.options,[]);
 assert.equal(plan.readTrigger.upgradeManual.text,v2());assert.deepEqual(plan.readTrigger.upgradeManual.excludes,CORE_EXCLUDES);
 projectAssets(f.work,{...opts(f),apply:true});
 assert.equal(fs.readFileSync(f.claude,'utf8'),edited);
 assert.match(coreImportNotice(f.work),/upgradeManual/);
});

test('--no-read-trigger declines the upgrade once and for all; start gives no notice then',t=>{
 const f=fixture(t);oldInstall(f);const before=fs.readFileSync(f.claude,'utf8');
 projectAssets(f.work,{...opts(f),apply:true,noReadTrigger:true});
 assert.equal(readJson(f.record).readTrigger.upgradeDeclined,true);
 const later=projectAssets(f.work,{...opts(f),apply:true});
 assert.deepEqual([later.readTrigger.options,later.readTrigger.upgradeDeclined],[[],true]);
 assert.equal(fs.readFileSync(f.claude,'utf8'),before);
 assert.equal(fs.existsSync(f.settings)&&'claudeMdExcludes' in readJson(f.settings),false);
 // --apply would do nothing: no next step is named.
 assert.equal(coreImportNotice(f.work),null);
});

test('settings ASC cannot extend: the default writes no block, an explicit adoption stops, nothing is written',t=>{
 const f=fixture(t);fs.writeFileSync(f.claude,'# Project\n');
 fs.mkdirSync(path.dirname(f.settings),{recursive:true});fs.writeFileSync(f.settings,'{"model": "sonnet"}\n');
 const plan=projectAssets(f.work,opts(f));
 assert.equal(plan.readTrigger.onApply,null);assert.match(plan.readTrigger.blocked,/claudeMdExcludes/);
 assert(plan.coreExclude.manual.text.includes('claudeMdExcludes'));
 const o=plan.readTrigger.options[0];
 assert.throws(()=>projectAssets(f.work,{...opts(f),apply:true,adoptReadTrigger:`${o.id}@${o.beforeSha256}:${o.blockSha256}`}),/claudeMdExcludes patterns cannot be added/);
 projectAssets(f.work,{...opts(f),apply:true});
 assert.equal(fs.readFileSync(f.claude,'utf8'),'# Project\n');
 assert.equal(fs.readFileSync(f.settings,'utf8'),'{"model": "sonnet"}\n');
 // Patterns the owner added by hand (here in settings.local.json) count: the block is written then.
 fs.writeFileSync(path.join(f.work,'.claude/settings.local.json'),JSON.stringify({claudeMdExcludes:CORE_EXCLUDES}));
 const p2=projectAssets(f.work,opts(f));
 assert.deepEqual([p2.readTrigger.onApply,p2.coreExclude.present],['claude-md','.claude/settings.local.json']);
});

test('no notice for a Codex-only install, a declined read trigger or a project without a distribution record',t=>{
 const f=fixture(t);assert.equal(coreImportNotice(f.work),null);
 projectAssets(f.work,{packageRoot:f.pkg,registerSkill:true,apply:true});assert.equal(coreImportNotice(f.work),null);
 const g=fixture(t);projectAssets(g.work,{...opts(g),apply:true,noReadTrigger:true});assert.equal(coreImportNotice(g.work),null);
});

test('an adopted or present block the owner removed is never added again, and start names no next step for it',t=>{
 const f=fixture(t);oldInstall(f);fs.writeFileSync(f.claude,'# Project\n');
 assert.deepEqual(projectAssets(f.work,opts(f)).readTrigger.options,[]);
 assert.equal(coreImportNotice(f.work),null);
 // A v1 block written by hand is recorded as present; while it is there the manual step is named, after removal nothing.
 const g=fixture(t);fs.writeFileSync(g.claude,'# P\n<!-- asc:read-trigger v1 -->\nown text\n<!-- /asc:read-trigger -->\n');
 projectAssets(g.work,{...opts(g),apply:true});assert.equal(readJson(g.record).readTrigger.present,true);
 assert.match(coreImportNotice(g.work),/upgradeManual/);
 fs.writeFileSync(g.claude,'# P\n');
 assert.equal(projectAssets(g.work,{...opts(g),apply:true}).readTrigger.onApply,null);
 assert.equal(coreImportNotice(g.work),null);
});

test('v1 block forms: at the end without a final newline it is replaced as is; without its closing line or twice it is left for the owner',t=>{
 const f=fixture(t);oldInstall(f);
 fs.writeFileSync(f.claude,`# P\n\n${v1.replace(/\n$/,'')}`);
 const rec=readJson(f.record);rec.readTrigger.adopted=[{id:'claude-md',path:'CLAUDE.md',blockSha256:sha(v1)}];fs.writeFileSync(f.record,JSON.stringify(rec,null,2)+'\n');
 assert.equal(projectAssets(f.work,opts(f)).readTrigger.options[0].action,'upgrade');
 projectAssets(f.work,{...opts(f),apply:true});
 assert.equal(fs.readFileSync(f.claude,'utf8'),`# P\n\n${v2().replace(/\n$/,'')}`);
 for(const body of [`# P\n\n${v1.replace('<!-- /asc:read-trigger -->\n','')}`,`# P\n\n${v1}\n${v1}`]){
  const g=fixture(t);oldInstall(g);fs.writeFileSync(g.claude,body);
  const plan=projectAssets(g.work,opts(g));
  assert.deepEqual(plan.readTrigger.options,[]);assert(plan.readTrigger.upgradeManual,'shown for the owner');
  projectAssets(g.work,{...opts(g),apply:true});assert.equal(fs.readFileSync(g.claude,'utf8'),body);
 }
});

test('an upgrade bound by --adopt-read-trigger stops when CLAUDE.md changed after the plan',t=>{
 const f=fixture(t);oldInstall(f);
 const o=projectAssets(f.work,opts(f)).readTrigger.options[0];
 fs.appendFileSync(f.claude,'edited after the plan\n');
 const before=fs.readFileSync(f.claude,'utf8');
 assert.throws(()=>projectAssets(f.work,{...opts(f),apply:true,adoptReadTrigger:`${o.id}@${o.beforeSha256}:${o.blockSha256}`}),/target changed after planning/);
 assert.equal(fs.readFileSync(f.claude,'utf8'),before);
});

test('the patterns go on top of the hooks an earlier install added, and uninstall --apply leaves a valid settings file with them',t=>{
 const f=fixture(t);oldInstall(f);
 const hooks=readJson(f.settings).hooks;assert(hooks.PreToolUse.length>0,'the old install added hooks');
 projectAssets(f.work,{...opts(f),apply:true});
 assert.deepEqual(readJson(f.settings),{hooks,claudeMdExcludes:CORE_EXCLUDES});
 assert.equal(uninstallProjectAssets(f.work,{packageRoot:f.pkg,apply:true}).applied,true);
 assert.deepEqual(readJson(f.settings),{claudeMdExcludes:CORE_EXCLUDES});
});

test('patterns the owner removed, or a declined read trigger with a v2 block written by hand, are not added again',t=>{
 const f=fixture(t);projectAssets(f.work,{...opts(f),apply:true});
 const s=readJson(f.settings);delete s.claudeMdExcludes;fs.writeFileSync(f.settings,JSON.stringify(s,null,2)+'\n');
 const plan=projectAssets(f.work,opts(f));assert.equal(plan.coreExclude.onApply,null);
 projectAssets(f.work,{...opts(f),apply:true});assert.equal('claudeMdExcludes' in readJson(f.settings),false);
 const g=fixture(t);fs.writeFileSync(g.claude,`# P\n${v2()}`);
 projectAssets(g.work,{...opts(g),apply:true,noReadTrigger:true});
 assert.equal(readJson(g.record).readTrigger.declined,true);
 assert.equal(projectAssets(g.work,opts(g)).coreExclude.onApply,null);
 projectAssets(g.work,{...opts(g),apply:true});assert.equal('claudeMdExcludes' in readJson(g.settings),false);
});
