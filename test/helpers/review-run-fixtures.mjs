// Shared fixtures for the independently executed review-run test files.
import {tempDir} from './temp-dir.mjs';
import {writeNodeExecutable} from './node-executable.mjs';
import {directGit} from './direct-git.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {shellArg} from '../../src/guidance-section.mjs';
import {runHostSession} from '../../src/host-session.mjs';
import {ghIssue} from '../../src/review-run.mjs';
import {runReviewRun,reviewStateDir,sessionEntries} from '../../src/review-run.mjs';
import {mergeCheck} from '../../src/merge-check.mjs';
import {loadReviewStatus as loadStatus} from '../../src/review-evidence.mjs';


// #2421: git without the macOS xcrun shim (direct-git.mjs) for every test file that uses these fixtures.
directGit();
const CLI=fileURLToPath(new URL('../../bin/asc-v05.mjs',import.meta.url));
const HELP=['-n, --name <name>','--no-session-persistence','--tools <tools>','--permission-mode <mode>','--strict-mcp-config','--settings <file-or-json>','--session-id <uuid>','--append-system-prompt <prompt>','--restricted'].map(l=>'  '+l).join('\n');
const git=(cwd,...args)=>{const r=spawnSync('git',['-C',cwd,...args],{encoding:'utf8'});assert.equal(r.status,0,r.stderr);return r.stdout.trim();};

const commitIn=(repo,f,content,message='change')=>{fs.mkdirSync(path.dirname(path.join(repo,f)),{recursive:true});fs.writeFileSync(path.join(repo,f),content);git(repo,'add','.');git(repo,'commit','-qm',message);return git(repo,'rev-parse','HEAD');};
const SPLIT_FILES=['a','b','c','d','e'];
/** The base of every fixture repository: `main` with README.md (and `more` files), before its first commit. */
function initRepo(repo,more=()=>{}){
 git(repo,'init','-q','-b','main');git(repo,'config','user.email','t@example.com');git(repo,'config','user.name','t');git(repo,'config','commit.gpgsign','false');
 fs.writeFileSync(path.join(repo,'README.md'),'# r\n');more();
 git(repo,'add','.');git(repo,'commit','-qm','base');
 git(repo,'checkout','-qb','feature');
}
// #2429: a fixture repository whose contents do not depend on its test (no light-path.json naming the test's own
// scripts) is built once per process (about 11 Git children, 26 with the split files) and copied for each test. Every
// test still gets its own repository, Git directory and paths; only the commit times (so the object ids) are shared.
const templates=new Map();let templateRoot=null;
function templateRepo(key,build){
 if(!templates.has(key)){
  if(!templateRoot){templateRoot=tempDir('asc-review-run-template-');const dir=templateRoot;process.on('exit',()=>fs.rmSync(dir,{recursive:true,force:true}));}
  const repo=path.join(templateRoot,String(templates.size));fs.mkdirSync(repo);build(repo);templates.set(key,repo);
 }
 return templates.get(key);
}
/** A repository with a base `main` and a feature commit, a fake Claude Code whose answer is `review.txt`, and the deps.
 * `split` adds the five files of splitSetup as five more commits. */
function setup(t,{file='lib/calc.mjs',text='export const add=(a,b)=>a+b;\n',testCommand,conventions,light,split=false}={}){
 const root=tempDir('asc-review-run-');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const repo=path.join(root,'repo');
 const splitCommits=r=>{if(split)for(const name of SPLIT_FILES)commitIn(r,`lib/${name}.mjs`,SPLIT_LINES(name,60),`add ${name}`);};
 // A test outside the repository that counts its runs and fails while `fail` exists (the project's declared test).
 const counter=path.join(root,'test-runs'),testScript=path.join(root,'project-test.mjs');
 fs.writeFileSync(testScript,`import fs from 'node:fs';fs.appendFileSync(${JSON.stringify(counter)},'x');const fail=fs.existsSync(${JSON.stringify(path.join(root,'fail'))});console.log(fail?'✖ add keeps strings (1ms)':'✔ add keeps strings (1ms)');console.log('ℹ tests 1');console.log('ℹ pass '+(fail?0:1));console.log('ℹ fail '+(fail?1:0));process.exit(fail?1:0);\n`);
 // #2413 (conventions): the declared test of a rule every test file follows (no mkdtemp under test/), counting its runs.
 const conventionCounter=path.join(root,'convention-runs'),conventionScript=path.join(root,'convention-test.mjs');
 fs.writeFileSync(conventionScript,`import fs from 'node:fs';import path from 'node:path';fs.appendFileSync(${JSON.stringify(conventionCounter)},'x');const walk=d=>fs.existsSync(d)?fs.readdirSync(d,{withFileTypes:true}).flatMap(e=>e.isDirectory()?walk(path.join(d,e.name)):[path.join(d,e.name)]):[];const bad=walk('test').filter(f=>/mkdtemp/.test(fs.readFileSync(f,'utf8')));console.log(bad.length?'✖ tests create temporary directories only through tempDir':'✔ tests create temporary directories only through tempDir');console.log('ℹ tests 1');process.exit(bad.length?1:0);\n`);
 if(testCommand||conventions||light){
  fs.mkdirSync(repo);
  initRepo(repo,()=>{fs.mkdirSync(path.join(repo,'.agent-skill-chain'));fs.writeFileSync(path.join(repo,'.agent-skill-chain','light-path.json'),conventions==='unreadable'?'{"testConventionCommand": ["node"],}':JSON.stringify({...light,...(testCommand?{testCommand:[process.execPath,testScript]}:{}),...(conventions?{testConventionCommand:conventions===true?[process.execPath,conventionScript]:conventions}:{})}));});
  commitIn(repo,file,text);splitCommits(repo);
 }else fs.cpSync(templateRepo(JSON.stringify([file,text,split]),r=>{initRepo(r);commitIn(r,file,text);splitCommits(r);}),repo,{recursive:true});
 const commit=(f,content,message)=>commitIn(repo,f,content,message);
 const calls=path.join(root,'calls.jsonl'),review=path.join(root,'review.txt'),executable=path.join(root,'claude');
 writeNodeExecutable(executable,`import fs from 'node:fs';
const args=process.argv.slice(2);
if(args.includes('--help')){console.log(${JSON.stringify(HELP)});process.exit(0);}
if(args[0]==='auth'){console.log(JSON.stringify({loggedIn:true,authMethod:'claude.ai',apiProvider:'firstParty'}));process.exit(0);}
const value=k=>args[args.indexOf(k)+1];
let input='';process.stdin.on('data',d=>{input+=d;});process.stdin.on('end',()=>{
 if(args.includes('--resume')){console.log(JSON.stringify({type:'result',is_error:false,num_turns:0,local_command:'rename',result:'Session renamed'}));process.exit(0);}
 fs.appendFileSync(${JSON.stringify(calls)},JSON.stringify({args,input})+'\\n');
 console.log(JSON.stringify({type:'result',session_id:value('--session-id'),is_error:false,result:fs.readFileSync(${JSON.stringify(review)},'utf8'),subtype:'success',stop_reason:'end_turn',terminal_reason:'completed',modelUsage:{}}));
});`,0o700);
 // #2429: host-session asks the Host `--help` and `auth status` before every launch and renames the session after it (148 times each in the former 04_ledger). A Node
 // start costs about 120 ms each (load 8), so on POSIX a /bin/sh front answers those two and the rename (--resume, after
 // reading stdin) with the same text as the module above and hands every other call to it unchanged (exec keeps the pid, stdin, exit status and signals).
 if(process.platform!=='win32')fs.writeFileSync(executable,`#!/bin/sh\nfor a do if [ "$a" = --help ]; then printf '%s\\n' ${shellArg(HELP)}; exit 0; fi; done\nif [ "$1" = auth ]; then printf '%s\\n' ${shellArg(JSON.stringify({loggedIn:true,authMethod:'claude.ai',apiProvider:'firstParty'}))}; exit 0; fi\nfor a do if [ "$a" = --resume ]; then cat >/dev/null; printf '%s\\n' ${shellArg(JSON.stringify({type:'result',is_error:false,num_turns:0,local_command:'rename',result:'Session renamed'}))}; exit 0; fi; done\nexec ${shellArg(process.execPath)} ${shellArg(`${executable}.mjs`)} "$@"\n`,{mode:0o700});
 const launches=()=>fs.existsSync(calls)?fs.readFileSync(calls,'utf8').trim().split('\n').map(l=>JSON.parse(l)):[];
 const requestFile=path.join(root,'request.txt');
 // The session record is replaced: these tests run inside Claude Code sessions whose own record must not be read.
 // #2812 (#2791 L1): worktreeMaker reads a Claude config directory; an empty one keeps the host's own records out of the tests.
 const configDirectory=path.join(root,'claude-config');fs.mkdirSync(configDirectory);
 const deps={host:'claude',runHostSession:options=>runHostSession({...options,executable}),cli:'/pkg/bin/asc-v05.mjs',ghIssue:()=>{throw Error('gh is not expected here');},sessionTexts:()=>({texts:null,reason:'test'}),configDirectory};
 // Without a declared testCommand a first review needs --test-command (or --no-test); the shared test is given here.
 const given=`${JSON.stringify(process.execPath)} ${JSON.stringify(testScript)}`;
 const run=(args,extra={})=>runReviewRun([repo,'--base','main',...args,...(testCommand||args.some(a=>a==='--test-command'||a==='--no-test')?[]:['--test-command',given])],{...deps,...extra});
 const testRuns=()=>fs.existsSync(counter)?fs.readFileSync(counter,'utf8').length:0,failTests=on=>on?fs.writeFileSync(path.join(root,'fail'),''):fs.rmSync(path.join(root,'fail'),{force:true});
 const conventionRuns=()=>fs.existsSync(conventionCounter)?fs.readFileSync(conventionCounter,'utf8').length:0;
 return {root,repo,commit,review:text=>fs.writeFileSync(review,text),launches,requestFile,deps,run,testRuns,failTests,given,conventionRuns};
}
const catalogue=items=>'```asc-findings\n'+JSON.stringify(items)+'\n```';
const INITIAL=['Checked the calculation path. SENTINEL-REVIEWER-PROSE explains what was confirmed.','','## ASC findings','- M1 add ignores strings','- L1 naming',catalogue([
 {id:'M1',severity:'Medium',basis:'requirement',where:'lib/calc.mjs:1',counterexample:"add('1',2) -> 3",expressible:'test',sameKind:[{where:'lib/calc.mjs:1',counterexample:"add(1,'2') -> 3"}]},
 {id:'L1',severity:'Low',basis:'reviewer-judgment',where:'lib/calc.mjs:1',counterexample:'name add -> sum',expressible:'ai-only',sameKind:[]}]),'ASC-REVIEW high=0 medium=1 low=1',''].join('\n');
const CLEAN='## ASC findings\nNone.\nASC-REVIEW high=0 medium=0 low=0\n';
const stdoutFindings=out=>out.split('\n').filter(l=>l.startsWith('- '));

// #2179 (x2179all, N=5): every parent added --issue, gh was not there, and the stop told it to write a file by hand, which
// then failed the check against the record (2 lost turns, about 65k tokens). The request was in the record all along.
const NO_GH={ghIssue:(cwd,n)=>{throw Error(`gh issue view ${n} failed (spawnSync gh ENOENT)`);}};

/** (CodeRabbit 3rd on 970122229) The words after --review-status on each line that has it, read as a shell reads the
 * single quotes shellArg writes (an apostrophe in a path is '\\''). */
const reviewStatusLists=text=>text.split('\n').filter(line=>line.includes('--review-status ')).map(line=>{
 const words=[...line.matchAll(/'((?:[^']|'\\'')*)'|(\S+)/g)].map(m=>m[1]!==undefined?m[1].replaceAll("'\\''","'"):m[2]);
 return words.slice(words.indexOf('--review-status')+1);
});
/** The words of a printed command after `review-run` (single quotes as shellArg writes them). */
const shellWords=text=>{const words=[];let rest=text;while((rest=rest.trimStart())){const m=/^'((?:[^']|'\\'')*)'|^(\S+)/.exec(rest);words.push(m[1]!==undefined?m[1].replaceAll("'\\''","'"):m[2]);rest=rest.slice(m[0].length);}return words;};
/** (CodeRabbit on 3fc827db8) The parts of a printed chain: split at ` && ` outside single quotes (a quoted path may hold
 * one; shellArg writes an apostrophe as '\\''). */
const splitChain=text=>{const parts=[];let cur='',quoted=false;for(let i=0;i<text.length;i++){const c=text[i];
 if(!quoted&&c==='\\'){cur+=c+(text[i+1]??'');i++;continue;}
 if(c==="'"){quoted=!quoted;cur+=c;continue;}
 if(!quoted&&text.startsWith(' && ',i)){parts.push(cur);cur='';i+=3;continue;}
 cur+=c;}parts.push(cur);return parts;};
/** #2179 (x2179i): the chain of commitChain as printed (from its first `node`, or the `cd` of another Host's form), its parts in order. */
const chainOf=line=>{const at=Math.max(line.lastIndexOf(': cd '),line.indexOf(': node '));assert(at>=0,line);return splitChain(line.slice(at+2));};
/**
 * Runs a printed chain as a shell would (each part only after the one before exited 0): review-run with the shell's
 * directory (deps.cwd), and git (the message file placeholder filled with a file outside the worktree holding `msg`).
 * Returns {exitCode, stdout, parts run}.
 */
// #2326: the chain names the worktree in each git (`git -C <wt>`), so it runs from any directory: by default one that is
// in no Git repository (a git add or commit without -C fails there instead of committing another checkout).
const MESSAGE_PLACEHOLDER='<commit messageのfile（worktreeの外）>';
// The chain review-run prints after an edit (#2179 x2179i). (CodeRabbit 5th on cddaf73c3) The paths quoted as the product quotes them (TMPDIR=/tmp/asc space).
const chainFor=(f,{args='',after=args}={})=>`: node /pkg/bin/asc-v05.mjs review-run ${shellArg(f.repo)}${args} --pre-commit && git -C ${shellArg(f.repo)} add -A && git -C ${shellArg(f.repo)} commit -F '${MESSAGE_PLACEHOLDER}' && node /pkg/bin/asc-v05.mjs review-run ${shellArg(f.repo)}${after}`;
async function runChain(line,deps,{msg='fix: as printed',cwd=null}={}){
 const out=[],ran=[];
 const away=tempDir('asc-chain-cwd-'),message=path.join(away,'msg.txt');fs.writeFileSync(message,`${msg}\n`);
 cwd??=away;
 try{
  for(const part of chainOf(line)){
   const words=shellWords(part);ran.push(words[0]==='node'?`review-run${words.includes('--pre-commit')?' --pre-commit':''}`:words[0]==='cd'?'cd':words[0]==='git'&&words[1]==='-C'?`git ${words[3]}`:words.slice(0,2).join(' '));
   if(words[0]==='cd'){cwd=words[1];continue;}
   if(words[0]==='git'){const r=spawnSync('git',words.slice(1).map(w=>w===MESSAGE_PLACEHOLDER?message:w==='<msg>'?msg:w),{cwd,encoding:'utf8'});out.push(`${r.stdout}${r.stderr}`.trim());if(r.status!==0)return {exitCode:r.status,stdout:out.join('\n'),ran};continue;}
   assert.equal(words[0],'node',part);
   const r=await runReviewRun(words.slice(words.indexOf('review-run')+1),{...deps,cwd});out.push(r.stdout);
   if(r.exitCode!==0)return {exitCode:r.exitCode,stdout:out.join('\n'),ran};
  }
  return {exitCode:0,stdout:out.join('\n'),ran};
 }finally{fs.rmSync(away,{recursive:true,force:true});}
}
function commandWords(line){
 const at=Math.max(line.lastIndexOf(' && node '),line.lastIndexOf(': node '));assert(at>=0,line);
 const words=[];let rest=line.slice(line.indexOf('node ',at));
 while((rest=rest.trimStart())){const m=/^'((?:[^']|'\\'')*)'|^(\S+)/.exec(rest);words.push(m[1]!==undefined?m[1].replaceAll("'\\''","'"):m[2]);rest=rest.slice(m[0].length);}
 return words.slice(words.indexOf('review-run')+1);
}

// --- #2179 (astra H7, H6): the request is taken from the session's record, from the prompt that started the work ---
// A synthetic record: an unrelated long prompt, this work's short prompt, worktree-create (the origin), then an addition.
const OTHER='別の件の長い依頼。帳票の出力をCSVからPDFへ変える。余白は上下20mmにし、頁番号を右下に入れ、表の見出しは頁ごとに繰り返す。印刷のpreviewも直す。';
const START='足し算で文字列の数も足せるようにする。',ADDED='空文字列はエラーにしてください。';
function recorded(t,{sid='0123abcd-session',extra=[]}={}){
 const config=tempDir('asc-review-run-config-');t.after(()=>fs.rmSync(config,{recursive:true,force:true}));
 const project=path.join(config,'projects','-repo');fs.mkdirSync(path.join(project,sid,'subagents'),{recursive:true});
 const at=ms=>new Date(ms).toISOString();
 const records=[{type:'user',uuid:'u1',timestamp:at(1000),origin:{kind:'human'},message:{content:OTHER}},
  {type:'user',uuid:'u2',timestamp:at(2000),origin:{kind:'human'},message:{content:[{type:'text',text:'<ide_opened_file>x</ide_opened_file>'},{type:'text',text:START}]}},
  {type:'user',uuid:'r1',timestamp:at(2600),message:{content:[{type:'tool_result',content:'tool output that is long enough to count'}]},toolUseResult:{}},
  {type:'user',uuid:'m1',timestamp:at(2700),isMeta:true,message:{content:'meta text that is long enough to count'}},
  {type:'user',uuid:'n1',timestamp:at(2800),origin:{kind:'task-notification'},message:{content:'a notification that is long enough to count'}},
  {type:'user',uuid:'c1',timestamp:at(2900),isCompactSummary:true,isVisibleInTranscriptOnly:true,message:{content:'Summary: 文字列も足せるようにする。'}},
  {type:'user',uuid:'u3',timestamp:at(3000),origin:{kind:'human'},message:{content:ADDED}},...extra];
 fs.writeFileSync(path.join(project,`${sid}.jsonl`),records.map(r=>JSON.stringify(r)).join('\n')+'\n');
 fs.writeFileSync(path.join(project,sid,'subagents','agent-a1.jsonl'),JSON.stringify({type:'user',isSidechain:true,timestamp:at(2100),message:{content:'サブエージェントへの依頼の本文。親が書いた要約なので原文ではない。'}})+'\n');
 const session=()=>sessionEntries({sessionId:sid,configDirectory:config});
 return {sid,config,session,origin:{schema:'asc-review-origin/v1',sessionId:sid,createdAt:2500,base:'main',issue:null}};
}

// --- #2179: the counterexamples of the pre-integration check (astra H3-H6, H9, M1-M3) ---
const RESOLVED_ALL='## ASC findings\n- M1 add ignores strings: resolved\n- L1 naming: resolved\nASC-REVIEW high=0 medium=0 low=0\n';
const stateOf=f=>reviewStateDir(f.repo),statusFile=(f,n='001')=>path.join(stateOf(f),n,'review','status.json');

// ---- #2179 (one shape for a split review): a diff over the limit of one request is split by host-session in the run's
// output directory (<NNN>/review: split.json and part-NN), and review-run, openChain, merge-check, the Stop hook and the
// bench read that one shape. review-run prints no --diff-path route any more. ----
const SPLIT_LINES=(seed,n)=>Array.from({length:n},(_,i)=>`export const ${seed}${i}='${'x'.repeat(40)}';`).join('\n')+'\n';
/** setup whose host-session splits at 12000 bytes, with a change of five files over it (three parts). */
function splitSetup(t,options){
 const f=setup(t,{...options,split:true});const launch=f.deps.runHostSession;f.deps.runHostSession=o=>launch({...o,diffMaxBytes:12000});
 return f;
}

// ---- #2324: what a review of the branch left open is carried by a new first review also from another worktree, from
// an output directory outside the worktree's review-run record, and as a split review; merge-check refuses evidence that
// neither continues nor carried it. Another branch's findings are not mixed in, and a lost record is not "resolved". ----
const CARRY_SECTION=/## ASC open findings of an earlier review of this work[\s\S]*M1 add ignores strings/;
const hostReview=async(f,target,out,name='repo 初回',extra=[],overrides={})=>{const {sessionOptions}=await import('../../src/host-session.mjs');return f.deps.runHostSession({...sessionOptions(['claude',target,'--name',name,'--prompt-file',f.requestFile,'--diff-base','main','--output-dir',out,...extra]),...overrides});};

// The Issue is read from the worktree's own repository (origin), whatever repository the caller's gh would choose
// (GH_REPO, the current directory, gh's default): gh is a fake on PATH that answers for --repo, else GH_REPO, else its
// own default, and with MOCK_IGNORE_REPO answers for that repository whatever it is given (a gh that resolves the
// repository on its own). Nothing reaches the network.
function fakeGh(t,{origin='https://github.com/own/proj.git',ghRepo='evil/other',ignoreRepo=false}={}){
 const dir=tempDir('asc-review-run-gh-');t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const calls=path.join(dir,'calls.jsonl');
 writeNodeExecutable(path.join(dir,'gh'),`import fs from 'node:fs';
const args=process.argv.slice(2);fs.appendFileSync(${JSON.stringify(calls)},JSON.stringify(args)+'\\n');
const at=args.indexOf('--repo'),parts=at<0?[]:args[at+1].split('/'),given=at<0?null:parts.slice(-2).join('/'),host=parts.length===3?parts[0]:'github.com';
const repo=process.env.MOCK_IGNORE_REPO||given||process.env.GH_REPO||'default-owner/default';
const n=args[2];
console.log(JSON.stringify({title:'t',url:'https://'+host+'/'+repo+'/issues/'+n,body:repo+' の Issue '+n+' の受入条件：空欄はエラー。'}));
`);
 // ssh -G: the alias github-work stands for github.com; any other host is itself. Reads nothing, connects nowhere.
 writeNodeExecutable(path.join(dir,'ssh'),`import fs from 'node:fs';
const args=process.argv.slice(2);fs.appendFileSync(${JSON.stringify(path.join(dir,'ssh.jsonl'))},JSON.stringify(args)+'\\n');
const host=args.at(-1);console.log('user git');console.log('hostname '+(host==='github-work'?'github.com':host));
`);
 const saved={PATH:process.env.PATH,GH_REPO:process.env.GH_REPO,MOCK_IGNORE_REPO:process.env.MOCK_IGNORE_REPO};
 t.after(()=>{for(const [k,v] of Object.entries(saved))if(v===undefined)delete process.env[k];else process.env[k]=v;});
 process.env.PATH=`${dir}${path.delimiter}${process.env.PATH}`;process.env.GH_REPO=ghRepo;
 if(ignoreRepo)process.env.MOCK_IGNORE_REPO='evil/other';else delete process.env.MOCK_IGNORE_REPO;
 const f=setup(t);if(origin)git(f.repo,'config','remote.origin.url',origin);
 const lines=file=>fs.existsSync(file)?fs.readFileSync(file,'utf8').trim().split('\n').map(l=>JSON.parse(l)):[];
 return {f,calls:()=>lines(calls),sshCalls:()=>lines(path.join(dir,'ssh.jsonl'))};
}

// The repository a reference in the start names is the worktree's, or the Issue is not read: a URL or owner/repo#N of
// another repository (or one that cannot be read, or a worktree whose repository is unknown) stops before gh is asked.
const startOnly=(text,extra={})=>{const e=(t2,at,uuid)=>({text:t2,at,uuid});return {session:()=>({sessionId:'s',entries:[e(text,2000,'u1')]}),origin:()=>({schema:'asc-review-origin/v1',sessionId:'s',createdAt:2500,base:'main',issue:42}),ghIssue,...extra};};

// A file mode cannot hide a file from Windows or from root.
const unreadableSkip=process.platform==='win32'||process.getuid?.()===0;

/**
 * merge-check's reviewEvidence for a PR of o/r at HEAD from main whose merge base is `start`, with a fake gh: `files` are
 * the --review-status list (default: the last run's status.json alone). An `origin` remote naming o/r is added if none.
 */
function mergeCheckEvidence(f,{start,files=null,headRefName='app'}){
 if(!git(f.repo,'remote'))git(f.repo,'remote','add','origin','https://github.com/o/r.git');
 const runs=fs.readdirSync(stateOf(f)).filter(n=>/^\d+$/.test(n)&&fs.existsSync(path.join(stateOf(f),n,'review','status.json'))).sort();
 const list=files??[path.join(stateOf(f),runs.at(-1),'review','status.json')],head=git(f.repo,'rev-parse','HEAD');
 const pr={number:7,state:'OPEN',isDraft:false,merged:false,headRefOid:head,headRefName,headRepository:{nameWithOwner:'o/r'},baseRefName:'main',baseRefOid:start,mergeStateStatus:'CLEAN',isMergeQueueEnabled:false,isInMergeQueue:false,body:'Relates to #1',closingIssuesReferences:{totalCount:0,nodes:[]}};
 const ok=data=>({status:0,stdout:JSON.stringify(data),stderr:''});
 const runner=asked=>{const args=asked[0]==='api'&&asked[1]==='--hostname'?[asked[0],...asked.slice(3)]:asked;
  if(args[1]==='graphql'&&/pullRequest\(/.test(args[3]??'')&&!/commits\(first|reviews\(first/.test(args[3]))return ok({data:{repository:{pullRequest:{...pr,reviewThreads:{totalCount:0,pageInfo:{hasNextPage:false,endCursor:null},nodes:[]}}}}});
  if(/^repos\/o\/r\/compare\/main\.\.\./.test(args[1]??''))return ok({status:'ahead',ahead_by:1,behind_by:0,files:[],merge_base_commit:{sha:start}});
  // A chain of several reviews: each re-check's HEAD is compared with the review before it, answered from the local Git.
  const heads=/^repos\/o\/r\/compare\/([0-9a-f]{40})\.\.\.([0-9a-f]{40})$/.exec(args[1]??'');
  if(heads){const mb=git(f.repo,'merge-base',heads[1],heads[2]);return ok({status:heads[1]===heads[2]?'identical':mb===heads[1]?'ahead':'diverged',files:[],merge_base_commit:{sha:mb}});}
  return {status:1,stdout:'',stderr:'HTTP 404'};};
 return mergeCheck({repo:'o/r',pr:7,head,base:'main',reviewStatus:loadStatus(list)},{runner,sleep:()=>{}}).items.find(i=>i.name==='reviewEvidence');
}
export {mergeCheckEvidence,CLI,HELP,git,setup,catalogue,INITIAL,CLEAN,stdoutFindings,NO_GH,reviewStatusLists,shellWords,splitChain,chainOf,MESSAGE_PLACEHOLDER,chainFor,runChain,commandWords,OTHER,START,ADDED,recorded,RESOLVED_ALL,stateOf,statusFile,SPLIT_LINES,splitSetup,CARRY_SECTION,hostReview,fakeGh,startOnly,unreadableSkip};
