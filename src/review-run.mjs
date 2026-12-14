/**
 * #2179 (C1, C5): the independent review in one CLI call, so that a parent writes `git add -A && git commit -m … && review-run <worktree> …`
 * in one Bash call. Measured: a parent's tokens grow with its turns times its context, and a review took several turns
 * (risk-check and its JSON, a request file, host-session and `cat result.txt`, then a long --previous-review command).
 *
 * The parts are the existing functions, unchanged: riskCheck (the gate, the uncommitted stop, the authorization rules),
 * then sessionOptions and runHostSession with the arguments the risk-check launch shows (`host-session claude <worktree>
 * --diff-base <base>`, no --model: ASC chooses opus), so the Reviewer is the same new read-only Context with the same
 * model, naming and records. A later call finds the previous review in its state directory and runs the re-check
 * (`--previous-review`), whose limits stay in host-session and review-evidence (previousReviews, remediationScope).
 *
 * The state is under the worktree's Git directory (as probe's asc-probe/): `<git-dir>/asc-review/<NNN>/` holds the request
 * of a first review and host-session's output directory `review/`. Nothing is written into the worktree.
 *
 * stdout is short: it stays in the parent's context. The verdict, one line per finding (from the asc-findings catalogue,
 * or a re-check's unresolved lines), the next step, and the paths; never the text of result.txt.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {riskCheck as defaultRiskCheck,verdictLine,saveResult,localConfig,riskTestOutcome} from './risk-check.mjs';
import {hasTestCommand} from './probe.mjs';
import {actionRules} from './action-rules.mjs';
import {sessionOptions,claudeConfigDirectory,runHostSession as defaultRunHostSession,failureLines,hostSessionSummary,probeWorktree,stoppedAfterStartNote} from './host-session.mjs';
import {MAX_RECHECKS,FINDINGS_HEADING,FINDINGS_BLOCK,REVIEW_EVIDENCE_SCHEMA,sha256} from './review-evidence.mjs';
import {toolDecision as defaultToolDecision} from './edit-context.mjs';
import {reviewChangesAuthorization} from './authz-guidance.mjs';
import {ascCli,shellArg} from './guidance-section.mjs';

export const REVIEW_RUN_DEFAULT_BASE='origin/main';
export const REVIEW_RUN_USAGE='Usage: review-run <worktree> [--base <ref>（既定 origin/main）] [--request-file <元要求の原文のfile。省けばClaude Codeの会話の記録から取り込む>] [--issue <N>] [--uncertain <点・処置・根拠>]... [--test-command <cmd> | --no-test <理由>] [--name <名前>] [--timeout-ms <ms>] [--authorization-read] [--restart]';
const STATE_DIR='asc-review';
const LINE_MAX=320;
const TEST_TIMEOUT_MS=30*60*1000;

export function reviewRunArgs(args){
 const o={uncertain:[],authorizationRead:false,restart:false};
 if(!args.length||typeof args[0]!=='string'||!args[0].trim()||args[0].startsWith('-'))throw Error(`review-run needs the worktree first. ${REVIEW_RUN_USAGE}`);
 o.worktree=args[0];
 const once={'--base':'base','--request-file':'requestFile','--issue':'issue','--name':'name','--timeout-ms':'timeout','--test-command':'testCommand','--no-test':'noTest'};
 for(let i=1;i<args.length;i++){
  const a=args[i];
  if(a==='--authorization-read'||a==='--restart'){const k=a==='--restart'?'restart':'authorizationRead';if(o[k])throw Error(`review-run option ${a} is a duplicate. ${REVIEW_RUN_USAGE}`);o[k]=true;continue;}
  const v=args[i+1];
  if(!(a in once)&&a!=='--uncertain')throw Error(`Invalid review-run option ${JSON.stringify(a)}. ${REVIEW_RUN_USAGE}`);
  if(v===undefined||v.startsWith('--')||!v.trim())throw Error(`review-run option ${a} needs a value. ${REVIEW_RUN_USAGE}`);
  i++;
  if(a==='--uncertain'){o.uncertain.push(v);continue;}
  const k=once[a];if(o[k]!==undefined)throw Error(`review-run option ${a} is a duplicate. ${REVIEW_RUN_USAGE}`);
  o[k]=v;
 }
 if(o.issue!==undefined&&!/^[1-9]\d{0,9}$/.test(o.issue))throw Error(`review-run --issue takes an Issue number. ${REVIEW_RUN_USAGE}`);
 if(o.base!==undefined&&o.base.startsWith('-'))throw Error('Invalid review-run --base');
 if(o.name!==undefined&&(/[\r\n\x00]/.test(o.name)||o.name.length>150))throw Error('review-run --name must be one line, at most 150 characters');
 if(o.timeout!==undefined&&!/^\d+$/.test(o.timeout))throw Error('Invalid review-run --timeout-ms');
 if(o.testCommand!==undefined&&o.noTest!==undefined)throw Error(`review-run takes --test-command or --no-test, not both. ${REVIEW_RUN_USAGE}`);
 return o;
}

const git=(cwd,args)=>{const r=spawnSync('git',['-C',cwd,...args],{encoding:'utf8',timeout:30000});return r.status===0?r.stdout.trim():null;};
/** `<git-dir>/asc-review` of the worktree (outside its tracked and untracked files), or null outside Git. */
export function reviewStateDir(worktree){const dir=git(worktree,['rev-parse','--absolute-git-dir']);return dir?path.join(dir,STATE_DIR):null;}

const readJson=file=>{try{return JSON.parse(fs.readFileSync(file,'utf8'));}catch{return null;}};
/** The runs of the state directory in order: {dir, outputDir, status (null when unreadable)}. */
export function reviewRuns(stateDir){
 let names;try{names=fs.readdirSync(stateDir).filter(n=>/^\d{3,}$/.test(n)).sort((a,b)=>Number(a)-Number(b));}catch{return [];}
 return names.map(n=>{const dir=path.join(stateDir,n),outputDir=path.join(dir,'review');return {dir,outputDir,status:readJson(path.join(outputDir,'status.json'))};});
}
/** A run a re-check can continue: a completed review with a verdict (a failed or verdict-less run is not one). */
const usable=run=>run.status?.schema==='asc-host-session/v1'&&run.status.status==='completed'&&run.status.review?.schema===REVIEW_EVIDENCE_SCHEMA&&Boolean(run.status.review.verdict)&&/^[0-9a-f]{40,64}$/.test(run.status.targetHead??'');
/** The run a re-check continues, or null. A --restart run that did not complete ends the older chain (independent review L1):
 * a later call without --restart then starts a first review (and needs its request) instead of re-checking the chain left. */
export function lastUsableRun(runs){
 for(let i=runs.length-1;i>=0;i--){if(usable(runs[i]))return runs[i];if(fs.existsSync(path.join(runs[i].dir,RESTART_MARK)))return null;}
 return null;
}
const RESTART_MARK='restart';

/** The status.json files of the chain that ends at `run` (first review first), for merge-check --review-status. */
export function chainStatusFiles(run){
 const files=[];let dir=run.outputDir,status=run.status;
 for(let n=0;n<=MAX_RECHECKS+1&&status;n++){
  files.unshift(path.join(dir,'status.json'));
  const previous=status.review?.previous?.[0]?.outputDir;if(!previous)break;
  dir=previous;status=readJson(path.join(dir,'status.json'));
 }
 return files;
}

function newRunDir(stateDir,runs){
 fs.mkdirSync(stateDir,{recursive:true,mode:0o700});
 let n=runs.length?Number(path.basename(runs.at(-1).dir))+1:1;
 for(;;n++){const dir=path.join(stateDir,String(n).padStart(3,'0'));try{fs.mkdirSync(dir,{mode:0o700});return dir;}catch(error){if(error.code!=='EEXIST')throw error;}}
}

/** The Issue as `gh issue view` gives it (title, url, body unchanged), or throws a one-line reason (the reason only:
 * what to do next depends on what else the call has, and is said by runReviewRun). */
export function ghIssue(worktree,number){
 const r=spawnSync('gh',['issue','view',String(number),'--json','title,body,url'],{cwd:worktree,encoding:'utf8',timeout:60000});
 if(r.error||r.status!==0)throw Error(`gh issue view ${number} failed (${String(r.error?.message??r.stderr??'').trim().split('\n')[0].slice(0,200)||`exit ${r.status}`})`);
 const issue=JSON.parse(r.stdout);
 if(typeof issue?.body!=='string')throw Error(`gh issue view ${number} returned no body`);
 return issue;
}

/**
 * #2179: the user's prompts of this conversation as Claude Code recorded them, in order, to check a --request-file
 * against (CLAUDE_CODE_SESSION_ID, which Claude Code gives its Bash tool). Read only; nothing is copied or kept.
 * {texts} or {texts:null, reason} when there is no record to read (another Host, no session id, no file).
 * Not counted (independent review M3): the tasks a parent wrote for its subagents (a subagent's Bash gets the parent's
 * session id and no agent id, checked on Claude Code 2.1.337, so the caller cannot be told apart and a parent's own
 * summary would pass), the compaction summaries (records without an origin, written by the model) and the rows Claude
 * Code adds itself (rowSource harness or hook). Not `local`: a headless `claude -p` prompt is recorded as local (and the
 * local rows of an interactive session are slash commands and their output, which start with a tag).
 * A pasted block of a prompt (`<pasted_content id="…">…</pasted_content id="…">`, as the VS Code extension records a paste)
 * is the user's text: its content is kept, so a long pasted request is not taken for an injected tag and left out.
 */
const SESSION_ID=/^[A-Za-z0-9_-]{8,128}$/,MAX_TRANSCRIPT=256*1024*1024,MIN_TEXT=20;
const textsOf=content=>typeof content==='string'?[content]:Array.isArray(content)?content.filter(c=>c?.type==='text'&&typeof c.text==='string').map(c=>c.text):[];
const unpasted=text=>text.replace(/<pasted_content(?:\s[^>]*)?>([\s\S]*?)<\/pasted_content(?:\s[^>]*)?>/g,'$1');
const humanTexts=record=>record?.type==='user'&&!record.isMeta&&!record.isSidechain&&!record.toolUseResult&&!record.isCompactSummary&&!record.isVisibleInTranscriptOnly
 &&record.rowSource!=='harness'&&record.rowSource!=='hook'&&(!record.origin||record.origin.kind==='human')
 ?textsOf(record.message?.content).map(unpasted).filter(t=>!t.trim().startsWith('<')):[];
const entriesOf=record=>humanTexts(record).map(text=>({text,at:Date.parse(record.timestamp??''),uuid:typeof record.uuid==='string'?record.uuid:null}));
/** The user's prompts of this session in order: {sessionId, entries:[{text, at (ms, NaN when the record has no time), uuid}]},
 * or {sessionId, entries:null, reason} when there is no record to read. */
export function sessionEntries({sessionId=process.env.CLAUDE_CODE_SESSION_ID,configDirectory=claudeConfigDirectory()}={}){
 const none=reason=>({sessionId:sessionId??null,entries:null,reason});
 if(!sessionId)return none('CLAUDE_CODE_SESSION_ID が無い');
 if(!SESSION_ID.test(sessionId))return none('session idの形が想定外');
 const projects=path.join(configDirectory,'projects');
 let dirs;try{dirs=fs.readdirSync(projects,{withFileTypes:true}).filter(d=>d.isDirectory());}catch{return none('Claude Codeの記録のdirectoryを読めない');}
 const entries=[];let found=false;
 for(const dir of dirs){
  const file=path.join(projects,dir.name,`${sessionId}.jsonl`);
  try{const st=fs.statSync(file);if(!st.isFile()||st.size>MAX_TRANSCRIPT)continue;
   found=true;for(const line of fs.readFileSync(file,'utf8').split('\n')){if(!line)continue;let r;try{r=JSON.parse(line);}catch{continue;}entries.push(...entriesOf(r));}
  }catch{continue;}
 }
 if(!found)return none('このsessionの記録fileが無い');
 return entries.length?{sessionId,entries}:none('記録に利用者の発話が無い');
}
export function sessionTexts(options){
 const s=sessionEntries(options);
 if(!s.entries)return {texts:null,reason:s.reason};
 const kept=s.entries.map(e=>e.text).filter(t=>norm(t).length>=MIN_TEXT);
 return kept.length?{texts:kept}:{texts:null,reason:'記録に照合できる長さの依頼が無い'};
}
const norm=s=>String(s).replace(/\s+/g,' ').trim(),bare=s=>String(s).replace(/\s+/g,'');
const sentences=s=>String(s).split(/(?<=[。．.!?！？])\s*|\n+/).map(norm).filter(x=>x.length>=4);
const digest=text=>createHash('sha256').update(bare(text)).digest('hex');

/**
 * #2179 (astra H7, H6): where the work of a worktree started. worktree-create writes `<git-dir>/asc-review/origin.json`
 * (the session that ran it, the time, the base and the Issue), so review-run takes the request from the conversation's
 * record itself: the user's prompt that was the last one when the worktree was made starts the work, the prompts after
 * it are additions. Not the longest prompt (a longer unrelated one was taken, and this task's own short one refused),
 * and not a file the parent writes (2 of 3 measured sessions lost a turn to a file that lacked a sentence).
 * Written once (wx): a later call never moves the start.
 */
const ORIGIN_FILE='origin.json',ORIGIN_SCHEMA='asc-review-origin/v1';
export function recordOrigin(worktree,{base=null,issue=null,sessionId=process.env.CLAUDE_CODE_SESSION_ID,now=Date.now()}={}){
 try{
  const stateDir=reviewStateDir(worktree);if(!stateDir)return null;
  fs.mkdirSync(stateDir,{recursive:true,mode:0o700});
  const record={schema:ORIGIN_SCHEMA,sessionId:typeof sessionId==='string'&&SESSION_ID.test(sessionId)?sessionId:null,createdAt:now,base,issue:Number.isSafeInteger(issue)?issue:null};
  fs.writeFileSync(path.join(stateDir,ORIGIN_FILE),JSON.stringify(record)+'\n',{flag:'wx',mode:0o600});
  return record;
 }catch{return null;}
}
export function readOrigin(stateDir){const o=readJson(path.join(stateDir,ORIGIN_FILE));return o?.schema===ORIGIN_SCHEMA&&Number.isFinite(o.createdAt)?o:null;}
/** The time the same session made its previous worktree in this repository (0 when none): prompts before it belong to that work. */
export function originBoundary(worktree,origin){
 if(!origin?.sessionId)return 0;
 const common=git(worktree,['rev-parse','--path-format=absolute','--git-common-dir']);if(!common)return 0;
 let names;try{names=fs.readdirSync(path.join(common,'worktrees'));}catch{names=[];}
 const others=[readOrigin(path.join(common,STATE_DIR)),...names.map(n=>readOrigin(path.join(common,'worktrees',n,STATE_DIR)))];
 return Math.max(0,...others.filter(x=>x&&x.sessionId===origin.sessionId&&x.createdAt<origin.createdAt).map(x=>x.createdAt));
}
const EARLIER_MAX=8000,CAPTURED='この会話の記録からreview-runが取り込んだ。親は書いていない';
/**
 * The request of this work from the session's record: {ok:true, text, start, startDigest, additions, earlier, lastAt}, or
 * {ok:false, kind, reason}. kind 'no-record': there is no record to read (another Host); 'unidentified': the record is
 * there but the start cannot be told (no origin, a worktree made by another session, no prompt before it).
 * The prompts between the session's previous worktree (boundary) and the start are kept as context, the newest within
 * EARLIER_MAX characters: an answer such as 「はい、進めて」 starts a work whose requirement is the prompt before it.
 */
export function sessionRequest({origin,session,boundary=0}){
 if(!session?.entries)return {ok:false,kind:'no-record',reason:session?.reason??'記録が無い'};
 const no=reason=>({ok:false,kind:'unidentified',reason});
 if(!origin)return no('このworktreeにworktree-createの記録が無い（worktree-create以外で作ったか、記録を残す前の版で作った）');
 if(!origin.sessionId||origin.sessionId!==session.sessionId)return no('このworktreeを作ったsessionが今のsessionと違う（再開・引継ぎ・別のsession）');
 const timed=session.entries.filter(e=>Number.isFinite(e.at));
 const before=timed.filter(e=>e.at<=origin.createdAt);
 if(!before.length)return no('worktree-createより前の利用者の発話が記録に無い');
 const last=before.at(-1),same=e=>e.uuid!==null?e.uuid===last.uuid:e===last;
 const start=before.filter(same).map(e=>e.text).join('\n\n');
 if(!bare(start))return no('作業開始の発話が空');
 let room=EARLIER_MAX;const earlier=[];
 for(const e of before.filter(e=>!same(e)&&e.at>boundary).reverse()){if(e.text.length>room)break;room-=e.text.length;earlier.unshift(e.text);}
 const additions=timed.filter(e=>e.at>origin.createdAt);
 const parts=['### 作業開始の発話（worktree-createの直前の利用者の発話）','',start,''];
 if(earlier.length)parts.push('### それより前の発話（同じ会話で、この作業場所を作る前のもの。別の件を含み得る。古い順）','',earlier.join('\n\n---\n\n'),'');
 if(additions.length)parts.push('### その後の利用者の発話（追記。古い順）','',additions.map(e=>e.text).join('\n\n---\n\n'),'');
 return {ok:true,text:parts.join('\n'),start,startDigest:digest(start),additions,earlier,lastAt:Math.max(origin.createdAt,...additions.map(e=>e.at))};
}
/**
 * #2179: whether review-run will take the request of this worktree from the conversation's record, asked by worktree-create
 * right after it wrote the origin, to print the next command with or without a request argument. The same reading and
 * the same rule as review-run's own (sessionRequest), so the line and the later call agree: a session id alone is not a
 * record (a Host that sets none, a record file that is not there, no prompt of the user before this call).
 */
export function requestCaptured(worktree,{session=sessionEntries}={}){
 try{
  const stateDir=reviewStateDir(worktree),origin=stateDir?readOrigin(stateDir):null;
  return Boolean(origin?.sessionId)&&sessionRequest({origin,session:session({sessionId:origin.sessionId}),boundary:originBoundary(worktree,origin)}).ok;
 }catch{return false;}
}
/**
 * A --request-file against the record. Where the start is identified, the file holds it in full (whitespace aside) or
 * the call stops as a mismatch (the sentences it lacks). Where it is not, the two cases stay apart: no record at all
 * (another Host) passes as unverified; a record without an identified start passes only when the file holds one of
 * the user's prompts in full, and says that this is all that was checked.
 */
export function originalCheck(original,identified,session){
 const text=bare(original);
 if(identified?.ok)return text.includes(bare(identified.start))?{ok:true}:{ok:false,kind:'mismatch',missing:sentences(identified.start).filter(s=>!text.includes(bare(s))).slice(0,3)};
 if(!session?.entries)return {ok:true,unverified:identified?.reason??session?.reason??'記録が無い'};
 const held=session.entries.some(e=>norm(e.text).length>=MIN_TEXT&&text.includes(bare(e.text)));
 return held?{ok:true,unverified:`作業開始の発話を特定できない（${identified?.reason??'理由なし'}）。このsessionの利用者の発話の1つを全文で含むことだけ確かめた`}:{ok:false,kind:'unidentified',reason:identified?.reason??'理由なし'};
}

/** Lines of a test log that name a failure (node:test, TAP, jest, vitest, pytest, go), at most 5; the last lines if none. */
export function failedTests(log){
 const lines=String(log).split(/\r?\n/).map(l=>l.replace(/\x1b\[[0-9;]*m/g,'').trim()).filter(Boolean);
 const hits=lines.filter(l=>/^(?:✖|not ok\b|FAIL(?:ED)?\b|●|--- FAIL\b|×)/.test(l)&&!/^✖ failing tests:?$/.test(l));
 return [...new Set(hits)].slice(0,5).map(l=>oneLine(l,150)).concat(hits.length?[]:lines.slice(-2).map(l=>oneLine(l,150)));
}
/** The count lines a runner prints at its end (node:test ℹ pass/fail, jest/vitest Tests:, pytest "N passed"), at most 4. */
export const countLines=log=>String(log).split(/\r?\n/).map(l=>l.replace(/\x1b\[[0-9;]*m/g,'').trim()).filter(l=>/^(?:ℹ (?:tests|pass|fail) \d+|# (?:tests|pass|fail) \d+|Tests?:\s+\d|.*\b\d+ (?:passed|failed)\b)/.test(l)).slice(-4).map(l=>oneLine(l,120));

/**
 * #2179 (x2179split: every parent ran the tests, read the result, and only in the next turn wrote test, commit and review,
 * because the review asked for the test counts): the verification runs inside this call. The project's declared
 * testCommand (light-path.json at the base, the declaration risk-check runs), or the parent's --test-command when none is
 * declared. A test risk-check already ran (testLog) is not run again. Returns {ok, request (the lines for the request),
 * shown (a short line for the parent)} or {ok:false, message}.
 */
/**
 * #2179 (astra H4): what shows that the project has tests to run, read at HEAD from the tracked files (never run):
 * a `test` script of package.json other than npm's placeholder, a `test` target of a Makefile, or the files a test
 * runner needs (go.mod, Cargo.toml, pytest/tox settings). With any of them --no-test is refused: "nothing declared" is
 * not "nothing to verify". null when none is seen.
 */
export function testEvidence(worktree,head='HEAD'){
 const show=file=>{const r=spawnSync('git',['-C',worktree,'show',`${head}:${file}`],{encoding:'utf8',timeout:30000,maxBuffer:4*1024*1024});return r.status===0?r.stdout:null;};
 const pkg=show('package.json');
 if(pkg!==null){try{const t=JSON.parse(pkg)?.scripts?.test;if(typeof t==='string'&&t.trim()&&!/no test specified/i.test(t))return 'package.jsonのscripts.test';}catch{/* not JSON: no evidence from it */}}
 for(const name of ['Makefile','makefile','GNUmakefile']){const m=show(name);if(m!==null&&/^test\s*:/m.test(m))return `${name}のtestのtarget`;}
 for(const name of ['go.mod','Cargo.toml','pytest.ini','tox.ini'])if(show(name)!==null)return name;
 const py=show('pyproject.toml');if(py!==null&&/^\[tool\.pytest/m.test(py))return 'pyproject.tomlの[tool.pytest]';
 return null;
}
/** A --test-command that verifies nothing (`true`, `:`, `exit 0`, an echo alone): its exit 0 is not a passed verification. */
export const noopTest=command=>String(command).split(/&&|\|\||;|\n/).map(x=>x.trim()).filter(Boolean).every(x=>/^(?:true|:|exit(?:\s+0)?|echo(?:\s.*)?|printf(?:\s.*)?)$/.test(x));
/**
 * #2179 (astra H3): a --test-command is a shell command the parent chose, run by this CLI and not by the Bash tool, so the
 * PreToolUse guards never saw it (a merge they deny, an external change they ask about). It gets the same judgement here
 * (toolDecision of src/edit-context.mjs, as for a Bash call in the worktree). Nobody can confirm inside the CLI, so an
 * ask is a refusal too. Returns the line of the stop, or null.
 */
export function testCommandStop(command,worktree,decide=defaultToolDecision){
 let d;try{d=decide({tool_name:'Bash',cwd:worktree,tool_input:{command}});}catch{d={decision:'ask',reason:'guardの判定に失敗した'};}
 if(!d)return null;
 return `ASC review-run: この検証の命令は実行しない。Bashで実行すればASCのguardが${d.decision==='deny'?'拒否する':'利用者の確認を求める'}命令である（${oneLine(d.reason,200)}）。検証の命令でmerge・外部への変更・削除等は行えない。Reviewerを起動していない。testだけを実行する命令を--test-commandに渡す（projectのtestは.agent-skill-chain/light-path.jsonのtestCommandに宣言できる）。`;
}
export function runVerification({worktree,base,head,r,o,config=localConfig(worktree,base),run=spawnSync,decide}){
 const logOf=file=>{try{return fs.readFileSync(file,'utf8');}catch{return '';}};
 // The test risk-check ran: its outcome from risk-check's result (light when it passed), not from the log being there.
 const ran=riskTestOutcome(r);
 if(ran==='failed'){
  const failure=(r.reasons??[]).find(x=>/^testCommand /.test(x))??oneLine(r.reasons?.[0]??'testCommand failed',200);
  return {ok:false,message:`ASC review-run: projectのtest（risk-checkの中で実行）が通らない: ${oneLine(failure,200)}。Reviewerを起動していない。落ちたtest: ${failedTests(logOf(r.testLog)).join(' / ')||'（logを読む）'}。直してcommitし、同じ命令を実行する。log: ${r.testLog}`};
 }
 if(ran==='passed'){
  const summary=countLines(logOf(r.testLog)).join('、')||'件数の行なし';
  return {ok:true,source:'risk-check',request:[`.agent-skill-chain/light-path.jsonのtestCommandをrisk-checkがHEAD ${head}で実行：成功（${summary}。log: ${r.testLog}）`],shown:`ASC review-run: test 成功（risk-checkの中で実行。${summary}）。`};
 }
 const declared=hasTestCommand(config)?config.testCommand:null;
 if(!declared&&o.testCommand===undefined){
  if(o.noTest!==undefined){
   const evidence=testEvidence(worktree,head);
   if(evidence)return {ok:false,message:`ASC review-run: --no-testを受け付けない。このprojectにはtestがある（${evidence}）ので、検証を省いたレビューは作らない。Reviewerを起動していない。--no-testを外し、--test-command '<testの命令>'を付ける（.agent-skill-chain/light-path.jsonにtestCommandを宣言すれば以後は要らない）。`};
  }
  if(o.noTest!==undefined)return {ok:true,unrun:true,request:[`検証は未実行（親の理由: ${oneLine(o.noTest,300)}）。Reviewerは検証の結果を未確認として扱う。`],shown:'ASC review-run: 検証は未実行（--no-test）。'};
  return {ok:false,message:`ASC review-run: projectの必須の検証を命令の中で実行する（review.md：HEADで必須の検証を通してからレビューする）。.agent-skill-chain/light-path.jsonにtestCommandが無いので、--test-command '<testの命令>'を付ける（検証が無いprojectなら--no-test '<理由>'）。Reviewerを起動していない。`};
 }
 if(!declared){
  if(noopTest(o.testCommand))return {ok:false,message:`ASC review-run: --test-command（${oneLine(o.testCommand,80)}）は何も検証しない命令なので、検証の成功として扱わない。Reviewerを起動していない。projectのtestを実行する命令を渡す（testが無いprojectなら--no-test '<理由>'）。`};
  const stop=testCommandStop(o.testCommand,worktree,decide);if(stop)return {ok:false,message:stop};
 }
 const shown=declared?declared.map(x=>shellArg(x)).join(' '):o.testCommand;
 const dir=path.resolve(fs.mkdtempSync(path.join(os.tmpdir(),'asc-review-run-test-'))),logFile=path.join(dir,'test.log'),fd=fs.openSync(logFile,'w',0o600);
 let t;try{t=declared?run(declared[0],declared.slice(1),{cwd:worktree,stdio:['ignore',fd,fd],timeout:TEST_TIMEOUT_MS}):run(o.testCommand,{cwd:worktree,stdio:['ignore',fd,fd],timeout:TEST_TIMEOUT_MS,shell:true});}finally{fs.closeSync(fd);}
 const log=logOf(logFile),counts=countLines(log);
 if(t.error||t.status!==0)return {ok:false,message:`ASC review-run: test（${oneLine(shown,160)}）が失敗した（${t.error?oneLine(t.error.message,120):`exit ${t.status??t.signal}`}）。Reviewerを起動していない。落ちたtest: ${failedTests(log).join(' / ')||'（logを読む）'}。直してcommitし、同じ命令を実行する。log: ${logFile}`};
 const after=git(worktree,['rev-parse','HEAD']),status=git(worktree,['status','--porcelain']);
 if(after!==head||status===null||status!=='')return {ok:false,message:`ASC review-run: test（${oneLine(shown,160)}）の実行でworktreeかHEADが変わった。Reviewerを起動していない。testが書いた変更を確かめ、戻すかcommitしてから同じ命令を実行する。log: ${logFile}`};
 const summary=counts.length?counts.join('、'):'件数の行なし';
 return {ok:true,source:declared?'declared':'given',request:[`\`${shown}\`（${declared?'.agent-skill-chain/light-path.jsonのtestCommand':'親が--test-commandで指定'}）をASCがHEAD ${head}で実行：成功（exit 0。${summary}。log: ${logFile}）`],shown:`ASC review-run: test 成功（${oneLine(shown,120)}。${summary}）。`};
}

/** #2179: the one sentence for an Issue that was named and not read, where the request of the record carries the review. */
export const issueUnreadNote=(number,reason)=>`Issue #${number} は読めなかった（${reason}）。会話の原文で依頼した。`;
const bullets=(items,none)=>items.length?items.map(x=>`- ${x}`).join('\n'):none;
/** The first review's request. The original text is inserted as given (not trimmed or reflowed). */
export function reviewRequest({original,issue,issueNumber,issueUnread,requestFile,worktree,base,mergeBase,head,reasons,verified,uncertain}){
 const parts=['# 独立レビューの依頼（ASCのreview-runが組み立てた）','','## 元要求の原文','親が渡した原文を一字も変えずに入れた。要約と原文が食い違えば原文に従う。受入条件・完了の基準は原文から読む。',''];
 if(original!==undefined)parts.push(`### 依頼の原文（${requestFile}）`,'',original,'');
 if(issue)parts.push(`### Issue #${issueNumber}（gh issue viewの本文。commentは含まない）`,'',`title: ${issue.title??''}`,`url: ${issue.url??''}`,'',issue.body,'');
 // #2179: an Issue the parent named and gh could not read is said, not dropped: the Reviewer knows what it was not given.
 if(issueUnread)parts.push(`### Issue #${issueNumber}（本文なし）`,'',issueUnreadNote(issueNumber,issueUnread),'');
 parts.push('## 対象',`worktree: ${worktree}`,`base: ${base}（merge-base ${mergeBase}）`,`HEAD: ${head}`,'',
  '## risk-checkの判定（ASCの機械判定。独立レビューが要る理由。見る点の手掛かり）',bullets(reasons.map(r=>String(r).replace(/\s+/g,' ').slice(0,400)),'- （理由なし）'),'',
  '## 実行した検証（ASCがこの呼出しの中で実行した結果）',bullets(verified,'- （記載なし。検証の結果は未確認として扱う）'),'',
  '## 特に確かめてほしい不確実な点（親の記載：点・処置・根拠）',bullets(uncertain,'- （記載なし）'),'');
 return parts.join('\n');
}

const oneLine=(text,max=LINE_MAX)=>{const s=String(text??'').replace(/\s+/g,' ').trim();return [...s].length>max?[...s].slice(0,max-1).join('')+'…':s;};
/** The asc-findings catalogue of a first review (the last such fenced block), or null when it is absent or unreadable. */
export function findingsCatalogue(text){
 const re=new RegExp(`^(\`{3,}|~{3,})[ \\t]*${FINDINGS_BLOCK}[ \\t]*\\r?\\n([\\s\\S]*?)^\\1[ \\t]*$`,'gm');
 let last=null;for(const m of String(text).matchAll(re))last=m[2];
 if(last===null)return null;
 let list;try{list=JSON.parse(last);}catch{return null;}
 if(!Array.isArray(list)||!list.every(f=>f&&typeof f==='object'&&['High','Medium','Low'].includes(f.severity)))return null;
 return list;
}
/** The top-level `- ` lines under the findings heading of a re-check result: {resolved, open (the other lines)}. */
export function recheckLines(text){
 const lines=String(text).split('\n'),at=lines.findIndex(l=>l.trim()===FINDINGS_HEADING);
 if(at<0)return null;
 const items=[];for(const l of lines.slice(at+1)){if(/^#{1,2}\s/.test(l))break;if(/^- /.test(l))items.push(l.slice(2));}
 const resolved=items.filter(l=>/:\s*resolved\s*$/i.test(l));
 return {resolved,open:items.filter(l=>!resolved.includes(l))};
}

/** One line per finding, or a pointer to result.txt when the lines cannot be matched with the verdict (fail safe). */
export function findingLines(status,resultText){
 const v=status.review.verdict,total=v.high+v.medium+v.low,result=path.join(status.outputDir,'result.txt');
 if(!total)return [];
 const fallback=why=>[`ASC review-run: 指摘の1行の一覧を作れない（${why}）。指摘は${result}で読む。`];
 if(status.review.kind==='initial'){
  const list=findingsCatalogue(resultText);
  if(!list)return fallback(`${FINDINGS_BLOCK}の目録が無いか読めない`);
  const count=s=>list.filter(f=>f.severity===s).length;
  if(count('High')!==v.high||count('Medium')!==v.medium||count('Low')!==v.low)return fallback(`目録の件数が判定行と合わない`);
  const order={High:0,Medium:1,Low:2};
  return [...list].sort((a,b)=>order[a.severity]-order[b.severity]).map(f=>{
   const same=Array.isArray(f.sameKind)&&f.sameKind.length?` ${oneLine(`同じ種類: ${f.sameKind.map(s=>`${s?.where??'?'}（${s?.counterexample??''}）`).join('; ')}`)}`:'';
   return `- ${oneLine(f.id,12)} ${f.severity} ${oneLine(f.where,120)}: ${oneLine(f.counterexample)}${same}`;
  }).map(l=>oneLine(l,LINE_MAX*2));
 }
 const r=recheckLines(resultText);
 if(!r)return fallback(`${FINDINGS_HEADING}の見出しが無い`);
 if(r.open.length!==total)return fallback('未解決・新規の行の数が判定行と合わない');
 return [`- 前回の指摘でresolved: ${r.resolved.length}件`,...r.open.map(l=>`- ${oneLine(l)}`)];
}

const roundLabel=review=>review.kind==='initial'?'初回':`再確認${review.round}/${MAX_RECHECKS}`;
/** The authorization caveat of a Low-only first review (as remediationNote: true when the diff cannot be read). */
function changesAuthorization(status){
 if(typeof status.diff?.file!=='string')return true;
 try{fs.accessSync(path.join(status.outputDir,path.basename(status.diff.file)),fs.constants.R_OK);}catch{return true;}
 return reviewChangesAuthorization(status);
}
/** The ids of the High and Medium findings left open (the catalogue's ids, a re-check line's leading id), or counts. */
export function openIds(status,resultText){
 const v=status.review.verdict,counts=`High ${v.high}件・Medium ${v.medium}件`;
 if(status.review.kind==='initial'){
  const list=findingsCatalogue(resultText),ids=list?.filter(f=>f.severity!=='Low').map(f=>oneLine(f.id,12));
  return ids?.length===v.high+v.medium&&ids.every(Boolean)?ids.join(', '):counts;
 }
 const lines=recheckLines(resultText)?.open??[],ids=lines.map(l=>/^\**\s*([HM]\d+)\b/.exec(l)?.[1]).filter(Boolean);
 return ids.length===v.high+v.medium?ids.join(', '):counts;
}
/** The way to answer a finding the parent finds does not hold (review-and-remediation: return it with the basis): the
 * Reviewer of the re-check judges it; a High or Medium is never left as a record. The form is one review-run accepts. */
export const disputeLine=(dispute,commit="git add -A && git commit -m '<msg>'")=>`ASC review-run: 指摘が成立しないと判断したものは、直さずにその根拠を示すtestを足してcommitし、同じ命令に--uncertain '<id>: 成立しない。根拠: <test名と結果>'を付けて実行する（再確認のReviewerが判定する。High・Mediumを記録だけで残さない）: ${commit} && ${dispute}`;
/**
 * #2179 (independent review M2): every review-run command the output prints, by its kind, made here only and printed only
 * through `cmd(kind)` (the test reads the source for the kinds and runs each route's printed command as printed).
 * next and dispute continue a chain (its base, request and test come from the state); retry and authorization repeat
 * this call's own arguments (the request, the test and --restart kept; a relative --request-file made absolute).
 */
export function reviewRunCommands({cli,worktree,args}){
 const words=[worktree,...args.slice(1)].map((a,i,all)=>i>0&&all[i-1]==='--request-file'?path.resolve(a):a);
 const chain=`node ${shellArg(cli)} review-run ${shellArg(worktree)}`,given=`node ${shellArg(cli)} review-run ${words.map(a=>shellArg(a)).join(' ')}`;
  // #2179: the commands of a stop for the request: this call without its --issue (the request stays, the test and
  // --restart kept), and this call with the one argument that gives a request (placeholders: the parent fills them in).
  const rest=words.filter((a,i,list)=>a!=='--issue'&&list[i-1]!=='--issue'),bare=`node ${shellArg(cli)} review-run ${rest.map(a=>shellArg(a)).join(' ')}`;
  const all={next:chain,dispute:`${chain} --uncertain '<id>: 成立しない。根拠: <test名と結果>'`,retry:given,authorization:`${given} --authorization-read`,
   bare,issue:`${bare} --issue <N>`,file:`${bare} --request-file '<原文の絶対path>'`};
 return kind=>{if(!(kind in all))throw Error(`unknown review-run command kind ${kind}`);return all[kind];};
}
/** #2179 (integration, astra H8): the commit in front of a printed review-run names the worktree, so run from another
 * checkout it does not stage and commit there. Not a review-run command (cmd), only its prefix. */
export const commitPrefix=worktree=>`git -C ${shellArg(worktree)} add -A && git -C ${shellArg(worktree)} commit -m '<msg>'`;
/** The line after a call that did not complete a review: this call again, so a --restart is not lost (review L1). */
const retryLine=cmd=>`ASC review-run: 上の原因を直した後に、同じ引数（--restartを含む）でこの命令を実行する: ${cmd('retry')}`;
/** The next step after a completed review (the rule of review.md「重要度別の是正と再レビュー」, as remediationNote). */
export function nextStep(status){
 const v=status.review.verdict,hm=v.high+v.medium,round=status.review.round??0;
 if(hm>0&&round>=MAX_RECHECKS)return `次: ${MAX_RECHECKS}回目の再確認でもHigh・Mediumが残った。是正をやめ、残った指摘を判断者へ報告する（この命令はもう再確認を起動しない）。`;
 if(hm>0){
  const what=round?'残ったHigh・Mediumを記録で残さず、挙げた箇所と同じ種類の箇所をすべて直し':'High・Mediumを記録で残さず、挙げた指摘（Lowを含む）と同じ種類の箇所をすべて直し';
  const probe=probeWorktree(status,v)?'（probeの記録を残す手順はresult.txtの「ASCの是正」の行。影の記録で判定は変えない）':'';
  return `次: ${what}、編集の後、commitとこの命令の再実行を1回のBashで行う（testはこの命令の中で走る。先に別に走らせない）（再実行が${round?`最後の`:'1回だけの'}再確認になる。result.txtの「ASCの是正」のhost-sessionの命令は使わない。命令は最後の行）${probe}。`;
 }
 if(v.low>0&&round)return '次: 残ったLowはこのPRで直さず報告（PR）に残す。これ以上の検証・再実行は不要。報告へ進む（この後にcommitを足すと未レビューのcommitが残り、merge-checkが止める）。認可の過剰な許可の指摘だけは記録で残さず判断者へ報告する。';
 if(v.low>0)return `次: Lowは直さず報告（PR）に残す。これ以上の検証・再実行は不要。報告へ進む。${changesAuthorization(status)?'ただし認可の過剰な許可の指摘は重要度の表記によらず直す。':''}直した場合は、commitとこの命令の再実行を1回のBashで行う（再確認は必須。省くとmerge-checkが止める）。`;
 return '次: 指摘なし。これ以上の検証・再実行は不要。報告へ進む。';
}

/** The lines the parent reads after a completed review (or the summary of the last one, when HEAD has not moved). */
export function completedLines(status,{cmd,run,again=false,worktree=status.targetDirectory}){
 const v=status.review?.verdict,out=[];
 if(again)out.push(`ASC review-run: HEAD ${String(status.targetHead).slice(0,12)}は前回レビュー済み。Reviewerを起動していない。前回の結果:`);
 if(!v){
  // The run is not usable, so the next call is this same call (a first review needs its request again: review M2).
  out.push(`ASC review-run: 結果に判定行（ASC-REVIEW high=<n> medium=<n> low=<n>）が無い。このレビューは記録に使えない。commitを足さずに同じ引数でこの命令をもう一度実行する: ${cmd('retry')}`);
  out.push(hostSessionSummary(status));
  return out;
 }
 out.push(`ASC-REVIEW high=${v.high} medium=${v.medium} low=${v.low}（${roundLabel(status.review)}）`);
 let text='';try{text=fs.readFileSync(path.join(status.outputDir,'result.txt'),'utf8');}catch{/* the fallback names the file */}
 out.push(...findingLines(status,text));
 if(status.authorizationRemediation)out.push(status.authorizationRemediation);
 out.push(nextStep(status));
 out.push(`ASC review-run: result.txtは指摘の根拠・確かめた点を詳しく読む時だけ読む。merge-checkには --review-status ${chainStatusFiles(run).map(f=>shellArg(f)).join(' ')}`);
 out.push(hostSessionSummary(status));
 // #2179 (observed: trials ended with a Medium open and the parent reporting done): with High or Medium open, the last line says so and
 // names the one command to run next.
 if(v.high+v.medium>0){
  const ids=openIds(status,text),capped=(status.review.round??0)>=MAX_RECHECKS;
  if(!capped)out.push(disputeLine(cmd('dispute'),commitPrefix(worktree)));
  out.push(`ASC review-run: 未解決: ${ids}。完了ではない。次の1つ: ${capped?'残った指摘を判断者へ報告する（再確認はもう起動しない）':`${commitPrefix(worktree)} && ${cmd('next')}`}`);
 }
 return out;
}
// The submission rules come only with a verdict that leaves no High or Medium open: a chain that reached the re-check limit
// with one open goes to the decision maker, not to a PR (independent review L2).
const submittable=status=>{const v=status.review?.verdict;return Boolean(v)&&v.high+v.medium===0;};

const strippedName=name=>String(name??'').replace(/^\s*(?:(?:済|自動):\s*)+/u,'').replace(/\s*(?:独立レビュー|再確認\d*)$/u,'').trim();

/**
 * Runs one call. Returns {stdout, stderr, exitCode}; never prints. `deps` replaces the gate, the launch and gh in tests.
 * Exit codes: 0 = the review completed (with or without findings; the findings are in the verdict line), a light path,
 * or HEAD already reviewed; 2 = not reviewed and the parent has to act (uncommitted changes, authorization rules to read,
 * a failed launch, a result without a verdict, another base); 1 = stopped before the launch (arguments, the original text,
 * a re-check host-session refuses), from the CLI's error handler.
 */
const BINDING_FILE='binding.json',BINDING_SCHEMA='asc-review-binding/v1',AUTHZ_SHOWN='authorization-shown';
/** Why the record of a completed review cannot be used again (astra H9: result.txt gone or changed), or null. */
export function evidenceProblem(run){
 let text;try{text=fs.readFileSync(path.join(run.outputDir,'result.txt'),'utf8');}catch{return 'result.txtを読めない';}
 return sha256(text)===run.status.review?.resultSha256?null:'result.txtがstatus.jsonのhashと合わない';
}
const isAncestor=(worktree,older,head)=>/^[0-9a-f]{40,64}$/.test(older)&&spawnSync('git',['-C',worktree,'merge-base','--is-ancestor',older,head],{timeout:30000}).status===0;
const linesOf=file=>{try{return fs.readFileSync(file,'utf8').split('\n').map(l=>l.trim()).filter(Boolean);}catch{return [];}};

export async function runReviewRun(args,deps={}){
 const o=reviewRunArgs(args);
 const riskCheck=deps.riskCheck??defaultRiskCheck,runHostSession=deps.runHostSession??defaultRunHostSession,issueOf=deps.ghIssue??ghIssue,cli=deps.cli??ascCli(),env=deps.env??process.env;
 const worktree=path.resolve(o.worktree),stdout=[],stderr=[];
 const done=exitCode=>({stdout:stdout.filter(Boolean).join('\n'),stderr:stderr.filter(Boolean).join(''),exitCode});
 const stateDir=reviewStateDir(worktree);
 if(!stateDir)throw Error(`review-run needs a Git worktree: ${worktree} is not one (for a target without Git use host-session)`);
 const runs=reviewRuns(stateDir),chainLast=lastUsableRun(runs);
 const cmd=reviewRunCommands({cli,worktree,args});
 // #2179 (astra H5): --restart drops the chain, and with it the re-check a High or Medium still owes (a Medium, a fix that
 // is light, then --restart: no re-check and no request). With one open it is refused. The decision maker's consent
 // (the limit was reached and a new first review is allowed) is the user's confirmation of the command that names the
 // chain's HEAD in ASC_REVIEW_RESTART_APPROVED: the PreToolUse hook asks the user for a Bash call that sets it
 // (restartApprovalDecision of src/edit-context.mjs), so the Agent cannot grant it to itself there.
 if(o.restart&&chainLast){
  const v=chainLast.status.review.verdict,head=chainLast.status.targetHead,approved=String(env.ASC_REVIEW_RESTART_APPROVED??'').trim();
  if(v.high+v.medium>0&&!(approved.length>=12&&head.startsWith(approved))){
   stdout.push(`ASC review-run: --restartを受け付けない。前回のレビュー（${chainLast.outputDir}）にHigh ${v.high}件・Medium ${v.medium}件が未解決で、新しい初回からやり直すと再確認の義務が消える。Reviewerを起動していない。指摘を直し、--restartなしで再確認する: ${commitPrefix(worktree)} && ${cmd('next')}`,
    `ASC review-run: 再確認の上限に達した等で、判断者がやり直しを認めた場合だけ、次の形で実行する（Claude Codeではhookが利用者の確認を求める。認められていなければ実行しない）: ASC_REVIEW_RESTART_APPROVED=${head.slice(0,12)} ${cmd('retry')}`);
   return done(2);
  }
 }
 const last=o.restart?null:chainLast;
 // A stop before the run directory exists leaves no --restart mark: a --restart call names its own command, so the next
 // call keeps --restart rather than "the same command" without it (independent review L1, the same kind).
 const stopped=()=>{if(o.restart)stdout.push(retryLine(cmd));return done(2);};
 const lastBase=last?.status.review.base;
 if(o.base!==undefined&&last&&lastBase!==o.base){
  stdout.push(`ASC review-run: 前回のレビュー（${last.outputDir}）のbaseは${lastBase}で、--base ${o.base}と違う。Reviewerを起動していない。同じ鎖を続けるなら--baseを外す。新しい初回のレビューからやり直すなら--restartを付ける（それまでの記録はmerge-checkに使わない）。`);
  return done(2);
 }
 const recheck=Boolean(last);
 const chainStart=recheck?runs.findLastIndex(run=>usable(run)&&run.status.review.kind==='initial'):runs.length;
 const chainDir=recheck?runs[Math.max(0,chainStart)]?.dir:null;
 // #2179 (astra H6): a chain is the review of one request. Its first run keeps what it was bound to (the Issue, the digest
 // of the request file, the digest of the start taken from the session); a later call that names another Issue or
 // another file is another work in the same worktree and is not re-checked against the old request.
 const binding=chainDir?readJson(path.join(chainDir,BINDING_FILE)):null,bound=binding?.schema===BINDING_SCHEMA?binding:null;
 if(recheck&&bound){
  const other=what=>{stdout.push(`ASC review-run: 前回のレビュー（${last.outputDir}）の鎖は別の元要求に束縛されている（${what}）。古い依頼のまま再確認しない。Reviewerを起動していない。同じ作業の再確認なら、その引数を外して実行する。別の作業なら、前の鎖のHigh・Mediumを解決した後に、--restartと新しい元要求で初回からレビューする。`);return done(2);};
  if(o.issue!==undefined&&String(bound.issue??'')!==o.issue)return other(`鎖: ${bound.issue?`Issue #${bound.issue}`:'Issueなし'}、今回: --issue ${o.issue}`);
  if(o.requestFile!==undefined){
   let given=null;try{given=digest(fs.readFileSync(path.resolve(o.requestFile),'utf8'));}catch{/* unreadable: not the bound file */}
   if(given!==bound.requestFile)return other(`今回の--request-file ${o.requestFile}は、鎖の初回の依頼${bound.requestFile?'のfile':'（会話の記録から取り込んだ）'}と内容が違う`);
  }
 }
 const base=o.base??lastBase??REVIEW_RUN_DEFAULT_BASE;
 const r=riskCheck(worktree,base);
 const reason=`${String(r.reasons?.[0]??'(none)').replace(/\s+/g,' ').slice(0,200)}${r.reasons?.length>1?` ほか${r.reasons.length-1}件`:''}`;
 if(!r.head){stdout.push(`ASC review-run: risk-checkが対象を読めない（${reason}）。Reviewerを起動していない。`);return stopped();}
 if(r.uncommitted){
  stdout.push(`ASC risk-check: uncommitted changes (${r.uncommitted.count}: ${r.uncommitted.listed.join(', ')}${r.uncommitted.count>r.uncommitted.listed.length?' ほか':''}) — Reviewerを起動していない。${r.uncommitted.next.replace('もう一度risk-checkを実行する','この命令をもう一度実行する')}`);
  return stopped();
 }
 const verify=deps.runVerification??runVerification,decide=deps.toolDecision;
 const unrunNote=()=>{if(bound?.verification==='unrun')stdout.push(UNRUN_NOTE);};
 // The same HEAD as the last completed review: nothing to review again; its result is shown once more.
 // #2179 (astra H9): not before this call's own verification is judged (the test risk-check ran now and failed) and the
 // record is still what was reviewed (result.txt there, with the recorded hash): an old pass does not cover a failure now.
 if(last&&last.status.targetHead===r.head){
  if(riskTestOutcome(r)==='failed'){stdout.push(verify({worktree,base,head:r.head,r,o,decide}).message??'ASC review-run: projectのtestが通らない。Reviewerを起動していない。');return stopped();}
  const problem=evidenceProblem(last);
  if(problem){stdout.push(`ASC review-run: HEAD ${r.head.slice(0,12)}は前回レビュー済みだが、その記録（${last.outputDir}）を使えない（${problem}）。前回の結果を合格として出さない。Reviewerを起動していない。記録を元に戻せなければ判断者へ報告し、認められれば--restartと元要求で初回からレビューする。`);return done(2);}
  stdout.push(...completedLines(last.status,{cmd,run:last,again:true,worktree}));unrunNote();
  if(submittable(last.status))stderr.push(actionRules('reviewed'));
  return done(0);
 }
 // The authorization rules (risk-check's `authorization`) come before the Reviewer is started: the parent reads them and
 // checks the change first. --authorization-read says it did; the chain keeps that (a marker in the run directory).
 // #2179 (astra M1): the flag counts only after this command printed the rules for this worktree at HEAD or an ancestor
 // of it (AUTHZ_SHOWN: one HEAD per line); given before that, the rules are printed and the call stops as without it.
 // The chain's mark is taken from its completed runs only (a failed launch does not hand it on), for an ancestor of HEAD.
 const shown=linesOf(path.join(stateDir,AUTHZ_SHOWN)).some(h=>h===r.head||isAncestor(worktree,h,r.head));
 const kept=recheck&&runs.slice(Math.max(0,chainStart)).some(run=>usable(run)&&linesOf(path.join(run.dir,'authorization-read')).some(h=>h===r.head||isAncestor(worktree,h,r.head)));
 const authorizationRead=(o.authorizationRead&&shown)||kept;
 if(!recheck&&r.path==='light'){
  const saved=saveResult(r);
  if(saved)try{fs.mkdirSync(stateDir,{recursive:true,mode:0o700});fs.writeFileSync(path.join(stateDir,LIGHT_FILE),JSON.stringify({head:r.head,base,result:saved})+'\n',{mode:0o600});}catch{/* the Stop hook then asks once more */}
  stdout.push(verdictLine(r,saved));stderr.push(actionRules('submit'));
  return done(0);
 }
 stdout.push(`ASC risk-check: path=${r.path} head=${String(r.head).slice(0,9)} — ${recheck?`再確認が要る（前回 ${last.outputDir}）`:'独立レビューが要る'}。理由: ${reason}`);
 if(r.authorization&&!authorizationRead){
  try{fs.mkdirSync(stateDir,{recursive:true,mode:0o700});fs.appendFileSync(path.join(stateDir,AUTHZ_SHOWN),`${r.head}\n`,{mode:0o600});}catch{/* not marked: the rules come once more */}
  stdout.push(r.authorization.note,...r.authorization.guidance,`ASC review-run: 認可の判断を書いた行を変える差分なので、Reviewerを起動していない${o.authorizationRead?'（--authorization-readは、この命令が規則を示した後の呼出しでだけ数える。今示した）':''}。上の規則で実装を確かめ、同じ命令に--authorization-readを足して実行する（直したなら前に ${commitPrefix(worktree)} && を付けて1回のBashで。testはこの命令の中で走る）: ${cmd('authorization')}`);
  return done(2);
 }
 // The request. A first review: the file the parent names, the Issue, or (#2179, astra H7) the request this command takes
 // from the session's record itself, so the parent writes no file. A re-check: the request of the chain.
 // deps.sessionTexts (texts without times) is the older test seam: such a record has no start to identify.
 const session=()=>deps.session?deps.session():deps.sessionTexts?(t=>({sessionId:null,entries:t.texts?t.texts.map(text=>({text,at:NaN,uuid:null})):null,reason:t.reason}))(deps.sessionTexts()):sessionEntries();
 const originOf=()=>deps.origin?deps.origin():readOrigin(stateDir);
 let promptFile,original,originalLabel,issue,issueUnread=null,identified=null,additions=[];
 if(recheck){
  promptFile=last.status.promptFile;
  if(typeof promptFile!=='string'||!fs.existsSync(promptFile)){stdout.push(`ASC review-run: 前回のレビューの依頼file（${promptFile}）を読めない。再確認には同じ依頼が要る。Reviewerを起動していない。新しい初回からやり直すなら--restartと元要求（--request-file か --issue）を付ける。`);return done(2);}
  // What the user said after the first review is part of the request the re-check judges against (never dropped in silence).
  if(bound?.session){
   const origin=originOf();identified=sessionRequest({origin,session:session(),boundary:(deps.boundary??originBoundary)(worktree,origin)});
   if(identified.ok&&identified.startDigest!==bound.session.start){stdout.push(`ASC review-run: この会話の記録の作業開始の発話が、前回のレビュー（${last.outputDir}）の鎖の初回の依頼と違う。古い依頼のまま再確認しない。Reviewerを起動していない。別の作業なら、前の鎖のHigh・Mediumを解決した後に--restartで初回からレビューする。`);return done(2);}
   if(identified.ok)additions=identified.additions.filter(e=>e.at>bound.session.lastAt);
  }
 }else{
  const origin=originOf(),sess=session();identified=sessionRequest({origin,session:sess,boundary:(deps.boundary??originBoundary)(worktree,origin)});
  if(o.requestFile!==undefined){
   original=fs.readFileSync(path.resolve(o.requestFile),'utf8');if(!original.trim())throw Error(`review-run: --request-file ${o.requestFile} is empty; write the original text of the request to it`);
   originalLabel=path.resolve(o.requestFile);
   // The file is checked against the start of the work in the conversation's record. The two stops are different:
   // a mismatch (the start is known and the file lacks it), and a start that cannot be told with a file holding none
   // of the user's prompts in full.
   const check=originalCheck(original,identified,sess);
   if(!check.ok&&check.kind==='mismatch'){stdout.push(`ASC review-run: 不一致：--request-file（${o.requestFile}）は、この作業の開始の発話（worktree-createの直前の利用者の発話）を全文では含まない（要約・抜粋・別の依頼）。Reviewerを起動していない。--request-fileを外して実行すれば、この命令が会話の記録から原文を取り込む。その発話がこの作業の要求でない場合だけ、--issue <N>で元要求のIssueを渡す。欠けている文: ${check.missing.map(x=>`「${oneLine(x,80)}」`).join(' ')}`);return stopped();}
   if(!check.ok){stdout.push(`ASC review-run: 特定できない：この作業の開始の発話を会話の記録から特定できず（${check.reason}）、--request-file（${o.requestFile}）はこのsessionの利用者の発話のどれも全文では含まない（要約・抜粋）。Reviewerを起動していない。元要求がIssueにあるなら--issue <N>で渡す。無ければ、利用者の依頼の原文を一字も変えずにfileへ書く（原文が手元に無ければ止めて利用者に求める。照合を通すために要約や別の依頼を足さない）。`);return stopped();}
   if(check.unverified)stdout.push(`ASC review-run: 元要求の原文を会話の記録と照合できなかった（${check.unverified}）。fileの内容をそのまま依頼に入れた。`);
  }else if(identified.ok){
   original=identified.text;originalLabel=CAPTURED;
   stdout.push(`ASC review-run: 元要求の原文を会話の記録から取り込んだ（作業開始の発話「${oneLine(identified.start,40)}」${identified.earlier.length?`、その前の発話${identified.earlier.length}件`:''}${identified.additions.length?`、追記${identified.additions.length}件`:''}）。`);
  }else if(o.issue===undefined){
   // Neither the record nor an Issue nor a file: never launched (a review without the request cannot find what is missing).
   stdout.push(`ASC review-run: 特定できない：元要求の原文を会話の記録から特定できない（${identified.reason}）。原文なしではReviewerを起動しない。次のどちらかで元要求を渡す。`);
   stdout.push(`ASC review-run: 元要求がIssueの本文にあるなら: ${cmd('issue')}`,`ASC review-run: 無ければ、利用者の依頼の原文を一字も変えずに書いたworktreeの外のfileを渡す（要約しない。原文が手元に無ければ止めて利用者に求める）: ${cmd('file')}`);
   return done(2);
  }
  // #2179 (x2179all: 5 of 5 parents added --issue, gh was not there, the call threw and told them to write a file, and
  // that file failed the check: 2 lost turns each). An Issue that cannot be read stops the call only where the review
  // would go without the request it needs:
  // - the request is in the record (taken from it, or a file that holds its start in full): go on, and say in the
  //   request and the output that the Issue was not read;
  // - the Issue is the only request: stop, with this call again as the command (gh has to read it);
  // - a file nothing was checked against: stop (the Issue may hold what the file lacks), with the call without --issue.
  if(o.issue!==undefined){
   try{issue=issueOf(worktree,o.issue);}
   catch(error){
    const reason=oneLine(error?.message,300);
    if(identified.ok){issueUnread=reason;stdout.push(`ASC review-run: ${issueUnreadNote(o.issue,reason)}`);}
    else if(original!==undefined){
     stdout.push(`ASC review-run: Issue #${o.issue} を読めない（${reason}）。--request-fileの内容は会話の記録と照合できていない（${identified.reason}）ので、Issueを黙って落とさない。Reviewerを起動していない。`,
      `ASC review-run: fileが元要求の全文（Issueの本文を含む）なら、--issueを外した同じ命令を実行する: ${cmd('bare')}`);
     return done(2);
    }else{
     stdout.push(`ASC review-run: Issue #${o.issue} を読めない（${reason}）。会話の記録からも元要求の原文を特定できない（${identified.reason}）ので、Reviewerを起動していない。ghを使えないHostでは、利用者の依頼の原文を一字も変えずに書いたworktreeの外のfileを--issueの代わりに渡す（要約しない。原文が手元に無ければ止めて利用者に求める）: ${cmd('file')}`,
      `ASC review-run: ghでIssueを読める状態にして（ghのinstall・\`gh auth login\`・Issue番号とrepositoryの確認）同じ命令を実行する: ${cmd('retry')}`);
     return done(2);
    }
   }
  }
 }
 // The verification runs here (a first review), so the parent does not run the tests a turn before to write their result.
 // A re-check runs the declared test in host-session (recheckTestGate) before its launch; a test risk-check already ran
 // and failed stops both.
 // A --test-command given to the first review is kept in its run directory and run again before each re-check when HEAD
 // declares no testCommand (host-session's gate then runs nothing), so a re-check call needs no test in front of it.
 // #2179 (astra M2): a declaration that the fix removed from HEAD does not drop the verification: the base still declares
 // it, so it runs here (host-session's gate reads HEAD and would run nothing).
 const storedTest=chainDir?(()=>{try{return fs.readFileSync(path.join(chainDir,'test-command'),'utf8');}catch{return null;}})():null;
 const headDeclares=()=>hasTestCommand(localConfig(worktree,r.head)),baseConfig=()=>localConfig(worktree,base);
 let verification=null;
 if(!recheck||riskTestOutcome(r)){
  verification=verify({worktree,base,head:r.head,r,o,decide});
  if(!verification.ok){stdout.push(verification.message);return stopped();}
  stdout.push(verification.shown);
 }else if(!headDeclares()&&hasTestCommand(baseConfig())){
  verification=verify({worktree,base,head:r.head,r,o:{...o,testCommand:undefined,noTest:undefined},decide});
  if(!verification.ok){stdout.push(verification.message);return done(2);}
  stdout.push(verification.shown);
 }else if(storedTest&&!headDeclares()){
  verification=verify({worktree,base,head:r.head,r,o:{...o,testCommand:storedTest,noTest:undefined},config:null,decide});
  if(!verification.ok){stdout.push(verification.message);return done(2);}
  stdout.push(verification.shown);
 }
 const runDir=newRunDir(stateDir,runs),outputDir=path.join(runDir,'review');
 if(!recheck&&verification?.source==='given')fs.writeFileSync(path.join(runDir,'test-command'),o.testCommand,{flag:'wx',mode:0o600});
 if(!recheck)fs.writeFileSync(path.join(runDir,BINDING_FILE),JSON.stringify({schema:BINDING_SCHEMA,issue:o.issue??null,base,requestFile:o.requestFile!==undefined?digest(original):null,
  session:o.requestFile===undefined&&identified?.ok?{start:identified.startDigest,lastAt:identified.lastAt}:null,verification:verification?.unrun?'unrun':'run'})+'\n',{flag:'wx',mode:0o600});
 // A re-check with the parent's notes (a finding it disputes with its basis) or the user's later prompts: a request of
 // this run, the previous request unchanged plus them, so the Reviewer of the re-check judges them.
 if(recheck&&(o.uncertain.length||additions.length)){
  const round=(last.status.review.round??0)+1;
  const notes=`\n\n## 再確認${round}の前の親の記載（データ。Reviewerが判定する）\n`
   +(additions.length?`### 初回のレビューの後の利用者の発話（会話の記録からreview-runが取り込んだ原文。元要求への追記として扱う。古い順）\n\n${additions.map(e=>e.text).join('\n\n---\n\n')}\n\n`:'')
   +(o.uncertain.length?`### 指摘への反論・不確実な点（点・処置・根拠）\n${bullets(o.uncertain,'- （記載なし）')}\n`:'');
  const own=path.join(runDir,'request.md');fs.writeFileSync(own,fs.readFileSync(promptFile,'utf8')+notes,{flag:'wx',mode:0o600});promptFile=own;
  if(additions.length)stdout.push(`ASC review-run: 初回のレビューの後の利用者の発話${additions.length}件を、追記として再確認の依頼に入れた。`);
 }
 if(!recheck){
  promptFile=path.join(runDir,'request.md');
  fs.writeFileSync(promptFile,reviewRequest({original,issue,issueNumber:o.issue,issueUnread,requestFile:originalLabel,worktree,base,mergeBase:r.mergeBase,head:r.head,reasons:r.reasons??[],verified:verification.request,uncertain:o.uncertain}),{flag:'wx',mode:0o600});
 }
 if(o.authorizationRead&&shown)fs.writeFileSync(path.join(runDir,'authorization-read'),`${r.head}\n`,{mode:0o600});
 if(o.restart)fs.writeFileSync(path.join(runDir,RESTART_MARK),`${r.head}\n`,{flag:'wx',mode:0o600});
 const stem=o.name??(recheck?strippedName(last.status.name):(o.issue?`#${o.issue}`:path.basename(worktree).replace(/^\d{8}_\d{6}-/,'')))??'review';
 const name=`${stem||'review'} ${recheck?`再確認${(last.status.review.round??0)+1}`:'独立レビュー'}`;
 const hsArgs=['claude',worktree,'--name',name,'--prompt-file',promptFile,'--output-dir',outputDir,...(recheck?['--previous-review',last.outputDir]:['--diff-base',base]),...(o.timeout?['--timeout-ms',o.timeout]:[])];
 let state;
 try{
  const options=sessionOptions(hsArgs);
  // #2179 (astra M2): the declared test this call already ran at HEAD (risk-check ran it: the diff of the re-check is
  // light) is not run a second time by host-session's gate, when HEAD declares the same command the base does.
  if(recheck&&verification?.source==='risk-check'&&JSON.stringify(localConfig(worktree,r.head)?.testCommand)===JSON.stringify(baseConfig()?.testCommand))options.recheckTestDone=r.head;
  state=await runHostSession(options);
 }
 catch(error){
  if(error?.hostSessionOutputDir){stdout.push(stoppedAfterStartNote(error.hostSessionOutputDir),`ASC review-run: ${oneLine(error.message,600)}`,retryLine(cmd));return done(2);}
  // #2179 (astra M3): a diff over host-session's limit is split with --diff-path, which review-run does not take: the
  // same command again would stop the same way. The request of this run is kept and the host-session command is named.
  const split=!recheck&&/--diff-path/.test(String(error?.message));
  // Stopped before the launch (no status.json): the run directory holds at most the request; remove it so it is not a run.
  try{if(!split&&!fs.existsSync(outputDir))fs.rmSync(runDir,{recursive:true,force:true});}catch{/* an empty run is ignored anyway */}
  const lv=last?.status.review.verdict,open=lv?lv.high+lv.medium:0;
  const lowLast=recheck&&last.status.review.kind==='remediation'&&open===0,limit=recheck&&!lowLast&&(last.status.review.round??0)>=MAX_RECHECKS;
  stdout.push(`ASC review-run: ${recheck?'再確認':'独立レビュー'}のReviewerを起動していない（host-sessionが起動前に止めた）: ${oneLine(error.message,600)}`);
  if(split){
   stdout.push(`次: 差分が1回のレビューの上限を超えた。review-runは分割できないので、同じ命令を繰り返さず、上の診断が挙げたpathを組に分け、組ごとにhost-sessionで起動する（依頼はこの呼出しが作ったfile。全部の組の結果をmerge-checkの--review-statusへ渡す。是正の後の再確認は各result.txtの「ASCの是正」の行に従う）: node ${shellArg(cli)} host-session claude ${shellArg(worktree)} --name ${shellArg(`${name} <組>`)} --prompt-file ${shellArg(promptFile)} --diff-base ${shellArg(base)} --diff-path '<path>'... --output-dir '<組ごとの新しいdirectory>'`);
   return done(1);
  }
  stdout.push(limit?`次: ${MAX_RECHECKS}回の再確認を終えている。残った指摘を判断者へ報告する。新しい初回のレビューから鎖をやり直すのは判断者が認めた場合だけ（--restartと元要求を付ける）。`
   :lowLast?'次: 最後の再確認の後にcommitを足した（未レビューのcommit）。そのcommitを取り除くか、判断者へ報告し、認められれば--restartと元要求を付けて新しい初回のレビューからやり直す。'
   :'次: 上の診断を直して同じ命令を実行する（testの失敗ならtestを通してcommitしてから）。直せなければ止めてmergeせず、診断をそのまま利用者へ伝える（自己確認・別Hostへの切替え・読取り制限の無い起動で代えない）。');
  if(!limit&&!lowLast)stdout.push(retryLine(cmd));
  return done(1);
 }
 if(state.status!=='completed'){
  // What stopped the launch, for the Stop hook (a missing login or version is not a review the parent skipped).
  try{fs.writeFileSync(path.join(stateDir,FAILED_FILE),JSON.stringify({head:r.head,cause:state.failure?.cause??null})+'\n',{mode:0o600});}catch{/* not recorded */}
  stdout.push(failureLines(state),retryLine(cmd),hostSessionSummary(state));
  return done(2);
 }
 const run={dir:runDir,outputDir:state.outputDir,status:state};
 stdout.push(...completedLines(state,{cmd,run,worktree}));
 if(verification?.unrun)stdout.push(UNRUN_NOTE);else unrunNote();
 if(submittable(state))stderr.push(actionRules('reviewed'));
 return done(state.review?.verdict?0:2);
}
// #2179 (astra H4): a review without a verification says so to the end: the report does not call it verified.
const UNRUN_NOTE='ASC review-run: 検証は未実行（--no-test）。このレビューは検証の結果を確かめていない。報告とPRには「検証未実行」と理由を書き、検証済み・合格と書かない。';
export const LIGHT_FILE='light.json',FAILED_FILE='launch-failed.json';
