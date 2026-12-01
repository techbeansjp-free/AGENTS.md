/** Read-only, named Host sessions. Result artifacts are independent of display-name updates. */
import fs from 'node:fs';
import path from 'node:path';
import {randomUUID,randomBytes,createHash} from 'node:crypto';
import {spawn,spawnSync} from 'node:child_process';
import {setTimeout,clearTimeout} from 'node:timers';
import {sessionRpc} from './session-rpc.mjs';
import {GIT_NULL_DEVICE,gitPathOutput} from './source-limits.mjs';
import {codexRuntimeRoots,sandboxFilesystemBase,MACOS_MIN_CODEX_VERSION} from './codex-runtime.mjs';
import {REVIEW_AGENT_NAME,REVIEW_AGENT_PATH,reviewAgentBytes} from './project-assets.mjs';

/** `claude-subagent` launches nothing: it checks the distributed Claude Code subagent definition and writes the request. */
const HOSTS=['claude','codex','claude-subagent'];
export function sessionOptions(args){
 const options={ephemeral:false,timeout:900000,diffPaths:[]},seen=new Set();
 const names={'--name':'name','--model':'model','--rename-model':'renameModel','--executable':'executable','--prompt-file':'promptFile','--output-dir':'outputDir','--timeout-ms':'timeout','--diff-base':'diffBase'};
 [options.host,options.cwd]=args;
 for(let i=2;i<args.length;i++){
  if(args[i]==='--ephemeral'&&!options.ephemeral){options.ephemeral=true;continue;}
  if(args[i]==='--diff-path'&&args[i+1]!==undefined){options.diffPaths.push(args[++i]);continue;}
  const key=names[args[i]];
  if(!key||args[i+1]===undefined||seen.has(key))throw Error('Invalid or duplicate host-session option');
  seen.add(key);options[key]=args[++i];
 }
 if(!HOSTS.includes(options.host))throw Error('Host must be claude, codex or claude-subagent');
 const subagent=options.host==='claude-subagent';
 for(const key of ['cwd','name',...(subagent?[]:['model']),'promptFile','outputDir'])if(typeof options[key]!=='string'||!options[key].trim())throw Error(`Missing host-session ${key}`);
 if(/[\r\n\x00]/.test(options.name)||options.name.length>200)throw Error('Session name must be one line, at most 200 characters');
 options.timeout=Number(options.timeout);
 if(!Number.isSafeInteger(options.timeout)||options.timeout<100||options.timeout>86400000)throw Error('Invalid timeout-ms');
 if(options.renameModel!==undefined&&(options.host!=='claude'||!options.renameModel.trim()))throw Error('rename-model requires Claude and a model');
 // The subagent is started by the parent Claude Code session, so options of a launched Host do not apply.
 if(subagent&&(options.ephemeral||['executable','timeout','model'].some(key=>seen.has(key))))throw Error('claude-subagent takes no executable, model, timeout or ephemeral option; the parent session starts the subagent');
 if(options.diffBase!==undefined&&(!options.diffBase.trim()||options.diffBase.startsWith('-')))throw Error('Invalid diff-base');
 if(options.diffPaths.length&&options.diffBase===undefined)throw Error('diff-path requires diff-base');
 if(options.diffPaths.some(item=>!item.trim()||/[\r\n\x00]/.test(item)))throw Error('Invalid diff-path');
 if(!subagent)options.executable??=options.host;
 return options;
}

/** Git without inherited routing/config overrides, hooks or external diff programs. */
function git(cwd,args,{maxBuffer=1024*1024,codes=[0],timeout=10000}={}){
 const env=Object.fromEntries(Object.entries(process.env).filter(([key])=>!key.startsWith('GIT_')));
 Object.assign(env,{GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:GIT_NULL_DEVICE,GIT_TERMINAL_PROMPT:'0',GIT_NO_LAZY_FETCH:'1',GIT_NO_REPLACE_OBJECTS:'1'});
 const result=spawnSync('git',['-c','core.fsmonitor=false','-c',`core.hooksPath=${GIT_NULL_DEVICE}`,...args],{cwd,env,encoding:'utf8',timeout,maxBuffer});
 if(result.error?.code==='ENOBUFS')throw Object.assign(Error('Git output exceeds the buffer'),{tooLarge:true});
 if(result.error||!codes.includes(result.status))throw Error('Git command failed');
 return result.stdout;
}

/** Resolve the primary checkout (Codex listing directory) separately from the exact checkout being reviewed. */
function sessionLocation(directory){
 const target=fs.realpathSync(directory);if(!fs.statSync(target).isDirectory())throw Error('Expected project directory');
 let gitManaged=false;
 for(let current=target;;current=path.dirname(current)){
  try{fs.lstatSync(path.join(current,'.git'));gitManaged=true;break;}catch(error){if(error.code!=='ENOENT')throw error;}
  if(fs.existsSync(path.join(current,'HEAD'))&&fs.existsSync(path.join(current,'objects')))throw Error('Bare Git repository is not a session workspace');
  if(path.dirname(current)===current)break;
 }
 if(!gitManaged)return {cwd:target,targetDirectory:target,targetHead:null,gitCommonDir:null};
 const resolve=(cwd,args)=>{try{return git(cwd,args);}catch{throw Error('Cannot resolve session repository; check the target and primary checkout');}};
 const first=resolve(target,['worktree','list','--porcelain','-z']).split('\0\0')[0].split('\0');
 if(!first[0]?.startsWith('worktree ')||first.includes('bare'))throw Error('A primary working checkout is required for session listing');
 const cwd=fs.realpathSync(first[0].slice('worktree '.length));
 const common=dir=>fs.realpathSync(gitPathOutput(resolve(dir,['rev-parse','--path-format=absolute','--git-common-dir'])));
 const gitCommonDir=common(target);
 if(common(cwd)!==gitCommonDir)throw Error('Session root and target must belong to the same repository');
 const readHead=()=>resolve(target,['rev-parse','--verify','HEAD']).trim();
 const targetHead=readHead();
 if(!/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(targetHead))throw Error('Invalid target HEAD');
 return {cwd,targetDirectory:target,targetHead,readHead,gitCommonDir};
}

/**
 * The change under review, attached to the request because a Reviewer limited to Read/Glob/Grep cannot run git and,
 * under --restricted, cannot read the shared Git metadata. It holds the committed change since the merge base with
 * `base` (what a pull request shows), the uncommitted tracked change, and untracked files that are not ignored.
 * Over `maxBytes` nothing is attached and the run stops: a partial diff would let a review pass on what it never saw.
 */
export const REVIEW_DIFF_MAX_BYTES=256*1024;
export function reviewDiff({targetDirectory,targetHead,base,paths=[],maxBytes=REVIEW_DIFF_MAX_BYTES}){
 const tooLarge=size=>Error(`Review diff ${size} the ${maxBytes}-byte limit; review the change in parts with --diff-path <path> (repeatable)`);
 // Only diff output counts toward the limit; names and object IDs use a fixed buffer.
 const run=(args,options={})=>git(targetDirectory,args,{maxBuffer:16*1024*1024,timeout:60000,...options});
 const diffRun=(args,options={})=>{try{return run(args,{maxBuffer:maxBytes+1,...options});}catch(error){if(error.tooLarge)throw tooLarge('exceeds');throw error;}};
 let baseCommit,mergeBase;
 try{baseCommit=run(['rev-parse','--verify','--quiet',`${base}^{commit}`]).trim();}catch{throw Error(`Cannot resolve diff-base ${JSON.stringify(base)} in the target`);}
 try{mergeBase=run(['merge-base',baseCommit,targetHead]).trim();}catch{throw Error('diff-base and the target HEAD have no merge base');}
 const spec=['--',...paths],options=['--no-color','--no-ext-diff','--no-textconv'];
 const committed=diffRun(['diff',...options,mergeBase,targetHead,...spec]);
 const uncommitted=diffRun(['diff',...options,targetHead,...spec]);
 const untracked=run(['ls-files','--others','--exclude-standard','-z',...spec]).split('\0').filter(Boolean);
 const added=untracked.map(file=>diffRun(['diff',...options,'--no-index','--',GIT_NULL_DEVICE,file],{codes:[0,1]}));
 const text=`### committed: git diff ${mergeBase} ${targetHead}\n${committed}### uncommitted: git diff ${targetHead}\n${uncommitted}### untracked: ${untracked.length} files\n${added.join('')}`;
 const bytes=Buffer.byteLength(text);
 if(bytes>maxBytes)throw tooLarge(`is ${bytes} bytes, over`);
 return {text,record:{base,baseCommit,mergeBase,head:targetHead,paths,untrackedFiles:untracked.length,bytes,sha256:createHash('sha256').update(text).digest('hex'),file:'diff.patch'}};
}
/** The diff block appended to the request; the fence is longer than any backtick run in the diff. */
export function reviewDiffSection({text,record}){
 const fence='`'.repeat(Math.max(3,...(text.match(/`+/g)??[]).map(run=>run.length+1)));
 return `\n\n## ASC review diff\nGenerated by ASC in targetDirectory: committed changes since the merge base ${record.mergeBase} with ${JSON.stringify(record.base)}, then uncommitted and untracked changes${record.paths.length?`, limited to ${JSON.stringify(record.paths)}`:''}. sha256 ${record.sha256}, ${record.bytes} bytes. Review this change; the files in targetDirectory are its current state. Report the sha256 with your result.\n${fence}diff\n${text}${text.endsWith('\n')?'':'\n'}${fence}\n`;
}

/**
 * The Claude Code subagent route is used only with the definition this ASC version distributes (tools Read, Glob, Grep).
 * Claude Code reads project agents from the session's directory, so the copy in the primary checkout must exist and
 * match; a copy in the target (where a session may also start) must match too. A user-level or managed definition of
 * the same name cannot be seen from here.
 */
export function reviewAgentCheck(roots){
 const expected=createHash('sha256').update(reviewAgentBytes()).digest('hex'),checked=[];
 for(const [index,root] of [...new Set(roots)].entries()){
  const file=path.join(root,REVIEW_AGENT_PATH);let stat;
  try{stat=fs.lstatSync(file);}catch(error){if(error.code!=='ENOENT')throw error;if(index===0)throw Error(`Review agent definition is missing: ${file}`,{cause:error});continue;}
  if(!stat.isFile()||createHash('sha256').update(fs.readFileSync(file)).digest('hex')!==expected)throw Error(`Review agent definition differs from the one this ASC version distributes: ${file}`);
  checked.push(file);
 }
 return {name:REVIEW_AGENT_NAME,sha256:expected,checked};
}
/**
 * Claude review launch. Read scope is enforced by launch settings, not prompt text:
 * --restricted ignores user/project/local settings (their allow rules and additionalDirectories)
 * and confines the file tools to the working directory. The caller launches in the review target itself
 * (#1800, owner decision): no --add-dir, so the primary checkout and other worktrees stay outside.
 * The session is therefore stored under the target's project, and is resumed by its ID or name.
 * No --allowedTools: a bare Read/Glob/Grep allow rule is path-unrestricted and widens reads beyond them.
 */
export function claudeReviewArguments({model,sessionId,instruction,ephemeral,name}){
 const args=['-p','--model',model,'--output-format','json','--restricted','--permission-mode','dontAsk','--tools','Read,Glob,Grep','--strict-mcp-config','--settings','{"disableAllHooks":true}','--session-id',sessionId,'--append-system-prompt',instruction];
 if(ephemeral)args.push('--no-session-persistence');else args.push('-n',name);
 return args;
}

/**
 * Codex review permissions. `sandbox: read-only` limits writes only, so the app-server gets a named profile built on
 * the shared Codex sandbox base (`:root` denied, `:minimal` read, macOS shared temporaries denied under both spellings,
 * the Codex runtime and Node read). It adds read-only grants for the given paths (shared Git metadata, developer
 * tools) and the review target; nothing is writable and the network is disabled.
 * The session cwd stays at the primary checkout for listing, so the profile names the target explicitly.
 * Project instructions are not auto-loaded: Codex reads them from that cwd, which the profile cannot read
 * (thread start fails) and which holds another revision; the Reviewer reads the target's rules itself.
 * Keys are TOML basic strings (JSON escaping is valid TOML for these paths).
 * Codex merges a same-named `[permissions.<name>]` table from user or project configuration into the `-c` table
 * (measured: a user read entry survived), so each run uses a fresh, unguessable profile name.
 */
export const CODEX_REVIEW_PROFILE_PREFIX='asc_review_';
export function codexReviewProfileName(){return CODEX_REVIEW_PROFILE_PREFIX+randomBytes(12).toString('hex');}
export function codexReviewProfileArguments({profile,targetDirectory,providerRoots,node,readablePaths=[],platform=process.platform}){
 if(typeof profile!=='string'||!/^asc_review_[a-f0-9]{24}$/.test(profile))throw Error('Codex review profile name must be generated per run');
 for(const item of [targetDirectory,node,...providerRoots,...readablePaths])if(typeof item!=='string'||!path.isAbsolute(item))throw Error('Codex review paths must be absolute');
 if(!providerRoots.length)throw Error('Codex runtime roots are required');
 // Added directories use the scoped form {"."="read"}: Codex treats a bare key with glob characters such as [ ] as a
 // glob, which it allows only for deny (measured), while the scoped base path is literal.
 const scoped={'.':'read'};
 const filesystem={...sandboxFilesystemBase({providerRoots,node,platform}),...Object.fromEntries(readablePaths.map(item=>[item,scoped])),[targetDirectory]:scoped};
 const value=access=>typeof access==='string'?JSON.stringify(access):`{${Object.entries(access).map(([key,mode])=>`${JSON.stringify(key)}=${JSON.stringify(mode)}`).join(',')}}`;
 const table=`{${Object.entries(filesystem).map(([key,access])=>`${JSON.stringify(key)}=${value(access)}`).join(',')}}`;
 return ['-c','project_doc_max_bytes=0','-c',`default_permissions=${JSON.stringify(profile)}`,'-c',`permissions.${profile}.filesystem=${table}`,'-c',`permissions.${profile}.network.enabled=false`];
}

/**
 * Resolve the Host executable to its real file: the sandboxed helper re-executes Codex, so its runtime must be readable.
 * Windows names are tried with PATHEXT; command-shell wrappers are rejected because their target is unknown.
 */
export function resolveExecutable(executable,searchPath=process.env.PATH??'',platform=process.platform,pathExt=process.env.PATHEXT??'.EXE;.CMD;.BAT'){
 // Windows never runs an extensionless file (npm also writes a POSIX shell script without one).
 const extensions=platform==='win32'&&!path.extname(executable)?pathExt.split(';').filter(Boolean):[''];
 const bases=executable.includes('/')||(platform==='win32'&&executable.includes('\\'))?[path.resolve(executable)]:searchPath.split(path.delimiter).filter(Boolean).map(dir=>path.join(dir,executable));
 for(const base of bases)for(const extension of extensions){
  try{
   const candidate=base+extension;fs.accessSync(candidate,fs.constants.X_OK);const real=fs.realpathSync(candidate);
   if(fs.statSync(real).isFile()){if(/\.(cmd|bat)$/i.test(real))throw Error('Use the native Codex executable or the npm package bin/codex.js, not a command shell wrapper');return real;}
  }catch(error){if(/command shell wrapper/.test(error.message))throw error;/* try the next candidate */}
 }
 throw Error('Host executable not found');
}

/** Oldest Codex whose macOS sandbox denies the shared temporaries (see codex-runtime.mjs); older ones fail closed here. */
export function assertCodexVersion(versionText,platform=process.platform){
 if(platform!=='darwin')return;
 const match=/codex-cli (\d+)\.(\d+)\.(\d+)/.exec(versionText??'');
 const [major,minor,patch]=MACOS_MIN_CODEX_VERSION.split('.').map(Number);
 const version=match?match.slice(1).map(Number):null;
 const older=!version||version[0]<major||(version[0]===major&&(version[1]<minor||(version[1]===minor&&version[2]<patch)));
 if(older)throw Error(`Codex ${MACOS_MIN_CODEX_VERSION} or later is required on macOS for the review read scope`);
}

/**
 * Paths besides the target and the Codex runtime that the Reviewer needs: the shared Git metadata (history, refs,
 * config, other worktrees' index, staged objects and stash; not any checkout's working files) and, on macOS, the
 * active developer tools that /usr/bin/git runs.
 */
export function codexReviewReadablePaths({gitCommonDir}){
 const paths=gitCommonDir?[gitCommonDir]:[];
 if(process.platform==='darwin'){
  const result=spawnSync('xcode-select',['-p'],{encoding:'utf8',timeout:10000});
  const dir=result.status===0?result.stdout.trim():'';
  // Only an Xcode or Command Line Tools developer directory; never a broad path such as / or a home directory.
  if(path.isAbsolute(dir)&&fs.existsSync(dir)){const real=fs.realpathSync(dir);if(/^(?:Developer|CommandLineTools)$/.test(path.basename(real)))paths.push(real);}
 }
 return paths;
}

/** Claude completion rename: no tools at all, so it has no file access to confine. */
export function claudeRenameArguments({sessionId,name,model}){
 return ['-p','--resume',sessionId,'-n',`済: ${name}`,'--model',model,'--max-turns','1','--tools','','--allowedTools','','--permission-mode','dontAsk','--strict-mcp-config','--settings','{"disableAllHooks":true}'];
}

/** Strip inherited Git routing/config overrides without changing Host authentication or PATH. */
function hostEnvironment(){
 return Object.fromEntries(Object.entries(process.env).filter(([key])=>!/^GIT_/i.test(key)));
}

/** Run a restricted Host invocation and retain its exit status independently of its output. */
function command(executable,args,{cwd,input,timeout,out,err}){
 return new Promise(resolve=>{
  const child=spawn(executable,args,{cwd,env:hostEnvironment(),stdio:['pipe','pipe','pipe']});let error;
  const timer=setTimeout(()=>{error='Host command timeout';child.kill('SIGKILL');},timeout);
  child.stdout.on('data',out);child.stderr.on('data',err);
  child.on('error',e=>{error=e.message;});child.stdin.on('error',e=>{error??=e.message;});
  child.on('close',(code,signal)=>{clearTimeout(timer);resolve({code,signal,error});});child.stdin.end(input);
 });
}

/**
 * Options the review launch passes, checked with `--help` (which calls no model) before launching: an older Claude Code
 * without --restricted otherwise fails with only an exit code.
 */
export function claudeMissingOptions(helpText,ephemeral){
 const required=['--restricted','--tools','--permission-mode','--strict-mcp-config','--settings','--session-id','--append-system-prompt',ephemeral?'--no-session-persistence':'--name'];
 return required.filter(option=>!new RegExp(`(?:^|[\\s,])${option}(?![\\w-])`).test(helpText??''));
}

/**
 * The cause of a failed run, in a form the user can act on. Only fixed text and the one matching diagnostic line are
 * reported, with credential-like strings removed; the full Host output stays in the private result files.
 */
const failureCauses=[
 {cause:'host-not-found',pattern:/\bENOENT\b|Host executable not found/,action:'Hostの実行fileが見つからない。Hostを導入するか、--executableに実行fileの絶対pathを指定する。'},
 {cause:'unsupported-version',pattern:/unknown option|unrecognized (?:option|argument)|does not list .+ in --help|or later is required/i,action:'Hostの版が必要な起動optionに対応していない。利用者がHostを更新する（Claude Codeは--helpに--restrictedが表示される版）。更新できなければ、独立レビューの経路の選び方に従う。'},
 {cause:'authentication',pattern:/Not logged in|Please run \/login|Invalid API key|authentication_error|OAuth token|\b401\b/i,action:'Hostの認証が無い。--restrictedはuser・project・localの設定fileを読まないため、そこにあるapiKeyHelperやenvの認証は使われない。利用者がログイン（/login）か環境変数で認証してから再実行する。'},
 {cause:'review-agent-definition',pattern:/Review agent definition/,action:'レビュー用サブエージェントの定義が無いか、配布されたものと異なる。利用者がproject-assets --register-claude-skillで登録・復元するまで、この経路を使わない。'},
 {cause:'permission-profile',pattern:/permission profile/,action:'Codexが読取り範囲を限るprofileを適用しなかった。読取りを広げて続行しない。利用者がCodexの版・設定を確かめる。'},
 {cause:'target-changed',pattern:/Target HEAD changed/,action:'レビュー中に対象のHEADが変わった。結果を採用せず、確定したHEADでレビューをやり直す。'},
 {cause:'timeout',pattern:/timeout/i,action:'時間内に終わらなかった。--timeout-msを見直すか、差分を--diff-pathで分けて再実行する。'},
];
const redact=line=>line.replace(/\b(?:sk|key|token)-[\w-]{6,}|\bBearer\s+\S+|[A-Za-z0-9+/_=-]{32,}/gi,'[redacted]').slice(0,200);
function readTail(file,bytes=16384){
 try{const fd=fs.openSync(file,'r');try{const size=fs.fstatSync(fd).size,length=Math.min(size,bytes),buffer=Buffer.alloc(length);fs.readSync(fd,buffer,0,length,size-length);return buffer.toString('utf8');}finally{fs.closeSync(fd);}}catch{return '';}
}
/** Claude's JSON result carries errors such as "Not logged in" in its result text, not in stderr. */
function eventLines(text){
 try{const value=JSON.parse(text);if(value&&typeof value.result==='string')return [value.result];}catch{/* JSON lines or partial output */}
 return text.split('\n');
}
export function diagnoseFailure({error,outputDir}){
 const sources=[['error',[error??'']],['stderr.txt',readTail(path.join(outputDir,'stderr.txt')).split('\n')],['events.jsonl',eventLines(readTail(path.join(outputDir,'events.jsonl')))]];
 for(const [source,lines] of sources)for(const rule of failureCauses){
  const line=lines.find(item=>rule.pattern.test(item));
  if(line!==undefined)return {cause:rule.cause,action:rule.action,source,...(source==='error'?{}:{excerpt:redact(line.trim())})};
 }
 return {cause:'unknown',action:'原因を特定できなかった。出力先のstderr.txtとevents.jsonlを確かめる（秘密情報を含みうるので、共有する前に確認する）。',source:null};
}

export async function runHostSession(options){
 const {host,model,ephemeral,timeout,executable}=options,subagent=host==='claude-subagent';
 const location=sessionLocation(options.cwd),{targetDirectory,targetHead,readHead,gitCommonDir}=location;
 // Claude confines reads to its launch directory, so it starts (and is renamed) in the target; Codex limits reads by
 // its permission profile and keeps the primary checkout as the thread cwd for listing. A subagent runs in the
 // parent's session, whose directory is normally the primary checkout.
 const cwd=host==='claude'?targetDirectory:location.cwd;
 const rootNote=subagent?'This request is for the Claude Code subagent asc-independent-reviewer, started by the parent session. Its reads are not confined to targetDirectory: read only targetDirectory and the paths this request names.':cwd===targetDirectory?'The sessionRoot is the review target itself.':'The sessionRoot is only the launch/listing location.';
 const targetInstruction=`ASC session location: ${JSON.stringify({sessionRoot:cwd,targetDirectory,targetHead})}. ${rootNote} Review and read files in targetDirectory, never substitute the primary checkout or another worktree. Use absolute paths (or git -C targetDirectory). Read the target's applicable AGENTS.md/CLAUDE.md and nested project rules before work. Verify the target HEAD when Git is available; report a mismatch instead of reviewing another checkout. Do not modify files or use external write tools.`;
 const prompt=fs.readFileSync(options.promptFile,'utf8');if(!prompt.trim())throw Error('Empty session prompt');
 // A subagent cannot run git, so a Git target needs the diff. Diff errors stop before any output is written.
 if(subagent&&targetHead&&options.diffBase===undefined)throw Error('claude-subagent requires --diff-base for a Git target');
 if(options.diffBase!==undefined&&!targetHead)throw Error('diff-base requires a Git target');
 const diff=options.diffBase===undefined?null:reviewDiff({targetDirectory,targetHead,base:options.diffBase,paths:options.diffPaths??[]});
 const request=prompt+(diff?reviewDiffSection(diff):'');
 const outputDir=path.resolve(options.outputDir);
 // A new private directory prevents overwriting another run, symlinks, or review results.
 fs.mkdirSync(outputDir,{mode:0o700});
 const files={};for(const name of subagent?['request.md']:['events.jsonl','stderr.txt','result.txt','rename.stdout','rename.stderr'])files[name]=fs.openSync(path.join(outputDir,name),'wx',0o600);
 const write=(name,data)=>fs.writeSync(files[name],data);
 const state={schema:'asc-host-session/v1',host,cwd,targetDirectory,targetHead,model:model??null,ephemeral,name:`自動: ${options.name}`,sessionId:null,status:'running',naming:subagent?'parent-request-name':ephemeral?'not-persisted':'pending',outputDir,startedAt:new Date().toISOString()};
 if(diff){fs.writeFileSync(path.join(outputDir,diff.record.file),diff.text,{flag:'wx',mode:0o600});state.diff=diff.record;}
 const save=()=>fs.writeFileSync(path.join(outputDir,'status.json'),JSON.stringify(state,null,2)+'\n',{mode:0o600});
 save();let rpc;
 try{
  if(subagent){
   // Checked immediately before the parent starts the subagent: the definition must be the distributed one.
   state.agent=reviewAgentCheck([location.cwd,targetDirectory]);
   write('request.md',`${targetInstruction}\n\n${request}`);state.request=path.join(outputDir,'request.md');
   if(readHead&&readHead()!==targetHead)throw Error('Target HEAD changed during session');
  }else if(host==='claude'){
   const help=spawnSync(executable,['--help'],{cwd,encoding:'utf8',timeout:30000,env:hostEnvironment()});
   if(help.error)throw Error(`Cannot run the Host: ${help.error.message}`);
   const missing=claudeMissingOptions(`${help.stdout}\n${help.stderr}`,ephemeral);
   if(missing.length)throw Error(`Claude Code does not list ${missing.join(', ')} in --help; a version with --restricted is required`);
   state.sessionId=randomUUID();save();
   const args=claudeReviewArguments({model,sessionId:state.sessionId,instruction:targetInstruction,ephemeral,name:state.name});
   const result=await command(executable,args,{cwd,input:request,timeout,out:b=>write('events.jsonl',b),err:b=>write('stderr.txt',b)});
   state.process=result;
   if(result.error||result.code!==0)throw Error(result.error??`Claude exited ${result.code}`);
   const response=JSON.parse(fs.readFileSync(path.join(outputDir,'events.jsonl'),'utf8'));
   if(response.session_id!==state.sessionId||response.is_error||response.type!=='result'||typeof response.result!=='string'||!response.result.trim())throw Error('Claude did not return a successful session result');
   write('result.txt',response.result+'\n');
   if(readHead&&readHead()!==targetHead)throw Error('Target HEAD changed during session');
   state.naming=ephemeral?'not-persisted':'started';save();
   if(!ephemeral){
    const renamed=await command(executable,claudeRenameArguments({sessionId:state.sessionId,name:state.name,model:options.renameModel??model}),{cwd,input:'Reply OK only. Do not use tools.',timeout:Math.min(timeout,60000),out:b=>write('rename.stdout',b),err:b=>write('rename.stderr',b)});
    state.rename=renamed;state.naming=!renamed.error&&renamed.code===0?'completed':'failed';
   }
  }else{
   // The npm launcher (bin/codex.js) runs under this Node; its package and native runtime become readable.
   const codex=resolveExecutable(executable),node=fs.realpathSync(process.execPath),script=/\.m?js$/i.test(codex);
   const launch=script?node:codex,prefix=script?[codex]:[];
   if(process.platform==='darwin')assertCodexVersion(spawnSync(launch,[...prefix,'--version'],{encoding:'utf8',timeout:30000,env:hostEnvironment()}).stdout);
   const permissionProfile=codexReviewProfileName();
   const profile=codexReviewProfileArguments({profile:permissionProfile,targetDirectory,providerRoots:codexRuntimeRoots(codex),node,readablePaths:codexReviewReadablePaths({gitCommonDir})});
   state.permissionProfile=permissionProfile;
   rpc=sessionRpc(launch,cwd,{prefix,args:profile,env:hostEnvironment(),timeout,record:line=>{
    write('events.jsonl',line);
    const message=JSON.parse(line),item=message.params?.item;
    if(message.method==='item/completed'&&message.params?.threadId===state.sessionId&&item?.type==='agentMessage'&&typeof item.text==='string')write('result.txt',item.text+'\n');
   },stderr:b=>write('stderr.txt',b)});
   // experimentalApi exposes the named-profile fields; the thread must report that profile before any turn.
   await rpc.initialize({experimentalApi:true});
   const response=await rpc.call('thread/start',{cwd,model,ephemeral,approvalPolicy:'never',permissions:state.permissionProfile,developerInstructions:targetInstruction});
   state.sessionId=response.thread?.id;if(typeof state.sessionId!=='string'||!state.sessionId)throw Error('Missing Codex thread ID');save();
   // A same-named profile extended elsewhere could widen reads, so only the unextended profile is accepted.
   const active=response.activePermissionProfile;
   if(active?.id!==state.permissionProfile||active.extends!=null)throw Error('Codex did not apply the review permission profile');
   if(!ephemeral){await rpc.call('thread/name/set',{threadId:state.sessionId,name:state.name});state.naming='started';save();}
   const started=await rpc.call('turn/start',{threadId:state.sessionId,input:[{type:'text',text:request}],approvalPolicy:'never',permissions:state.permissionProfile});
   const completed=await rpc.wait(message=>message.method==='turn/completed'&&message.params?.threadId===state.sessionId&&message.params?.turn?.id===started.turn.id);
   if(completed.params.turn.status!=='completed')throw Error(`Codex turn ${completed.params.turn.status}`);
   if(!fs.readFileSync(path.join(outputDir,'result.txt'),'utf8').trim())throw Error('Codex returned no response');
   if(readHead&&readHead()!==targetHead)throw Error('Target HEAD changed during session');
   save();
   if(!ephemeral){try{await rpc.call('thread/name/set',{threadId:state.sessionId,name:`済: ${state.name}`});state.naming='completed';}catch(error){state.naming='failed';state.renameError=error.message;}}
  }
  if(readHead&&readHead()!==targetHead)throw Error('Target HEAD changed during session (final check after naming)');
  state.status=subagent?'prepared':'completed';
 }catch(error){state.status='failed';state.error=error.message;state.failure=diagnoseFailure({error:error.message,outputDir});}
 finally{await rpc?.close();state.finishedAt=new Date().toISOString();save();for(const fd of Object.values(files))fs.closeSync(fd);}
 return state;
}
