/** Copied into shared project assets: resolve the runtime locally, never download it. */
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {createRequire} from 'node:module';
import {spawnSync} from 'node:child_process';
// The PreToolUse hook (#2039) runs on every Bash call: it runs in this process (no second Node, no CLI imports) and never
// fails the tool (no output and exit 0 on any error, also a missing or mismatched runtime).
const editHook=process.argv.length===4&&process.argv[2]==='edit-context'&&process.argv[3]==='--hook';
// The Notification/Stop hook (#2063) must not fail the session either: same in-process path, exit 0 on any error.
const notifyHook=process.argv.length===4&&process.argv[2]==='notify'&&process.argv[3]==='--hook';
// The UserPromptSubmit hook (#2073) blocks only on a detection; any error lets the prompt through.
const secretGuardHook=process.argv.length===4&&process.argv[2]==='secret-guard'&&process.argv[3]==='--hook';
// The PostToolUse spec check (#2097) never blocks an edit: same in-process path, exit 0 on any error.
const specCheckHook=process.argv.length===4&&process.argv[2]==='spec-check'&&process.argv[3]==='--hook';
// The Stop hook (#2125) blocks only once on an AUTHORIZED filing left to the user; any error lets the stop happen.
const delegationStopHook=process.argv.length===4&&process.argv[2]==='delegation-stop'&&process.argv[3]==='--hook';
// The UserPromptSubmit rule hook (#2179) only adds context; any error lets the prompt through.
const promptContextHook=process.argv.length===4&&process.argv[2]==='prompt-context'&&process.argv[3]==='--hook';
// The opt-in SessionStart hook of the exec-time shim never fails the session; on an error it starts without the shim.
const execShimHook=process.argv.length===4&&process.argv[2]==='exec-shim'&&process.argv[3]==='--hook';
// The trace of an in-process hook, ended as error when the hook fails (the catch below turns the exit code to 0).
let hookTrace;
try {
 const location=fileURLToPath(import.meta.url);
 const pin=JSON.parse(fs.readFileSync(new URL('../runtime.json',import.meta.url),'utf8'));
 if(pin.schema!=='asc-runtime/v1'||typeof pin.version!=='string')throw Error('Invalid ASC runtime pin');
 let manifest,cli;
 if(process.env.ASC_CLI){
  if(!path.isAbsolute(process.env.ASC_CLI))throw Error('ASC_CLI must be an absolute local CLI path');
  cli=fs.realpathSync(process.env.ASC_CLI);
  manifest=path.resolve(path.dirname(cli),'../package.json');
 }else{
  try{
   const bundled=fileURLToPath(new URL('../managed-runtime/package.json',import.meta.url));
   manifest=fs.existsSync(bundled)?bundled:createRequire(location).resolve('agent-skill-chain/package.json');
  }
  catch{throw Error(`Install agent-skill-chain ${pin.version} project assets from the trusted distribution (project-assets --apply), or explicitly set ASC_CLI to that installed version's bin/asc-v05.mjs. No automatic download or fallback.`);}
  cli=path.join(path.dirname(manifest),'bin/asc-v05.mjs');
 }
 const pkg=JSON.parse(fs.readFileSync(manifest,'utf8'));
 if(pkg.name!=='agent-skill-chain'||pkg.version!==pin.version)throw Error(`ASC runtime version mismatch: required ${pin.version}, found ${pkg.version}`);
 if(fs.realpathSync(cli)!==fs.realpathSync(path.join(path.dirname(manifest),'bin/asc-v05.mjs')))throw Error('ASC_CLI must identify the installed package CLI');
 // (#2380) ASC_HOOK_TRACE: the hooks run in this process are recorded here (the CLI records the rest); unset loads nothing.
 if(process.env.ASC_HOOK_TRACE&&(editHook||notifyHook||specCheckHook||delegationStopHook||promptContextHook||secretGuardHook)){
  try{const {traceHookProcess}=await import(pathToFileURL(path.join(path.dirname(manifest),'src/hook-trace.mjs')).href);hookTrace=traceHookProcess(process.argv[2]);}catch{/* fail open */}
 }
 // #2807: the modules of a hook run here are read from Node's compile cache (src/compile-cache.mjs); a failure leaves it off
 if(editHook||notifyHook||specCheckHook||delegationStopHook||promptContextHook||execShimHook||secretGuardHook){
  try{const {enableHookCompileCache}=await import(pathToFileURL(path.join(path.dirname(manifest),'src/compile-cache.mjs')).href);enableHookCompileCache();}catch{/* no cache */}
 }
 if(editHook){const {runEditContextHook}=await import(pathToFileURL(path.join(path.dirname(manifest),'src/edit-context.mjs')).href);await runEditContextHook(process.stdin);}
 else if(notifyHook){const {runNotifyHook}=await import(pathToFileURL(path.join(path.dirname(manifest),'src/notify.mjs')).href);await runNotifyHook(process.stdin);}
 else if(specCheckHook){const {runSpecCheckHook}=await import(pathToFileURL(path.join(path.dirname(manifest),'src/spec-check.mjs')).href);await runSpecCheckHook(process.stdin);}
 else if(delegationStopHook){const {runDelegationStopHook}=await import(pathToFileURL(path.join(path.dirname(manifest),'src/delegation-stop.mjs')).href);await runDelegationStopHook(process.stdin);}
 else if(promptContextHook){const {runPromptContextHook}=await import(pathToFileURL(path.join(path.dirname(manifest),'src/prompt-context.mjs')).href);await runPromptContextHook(process.stdin);}
 else if(execShimHook){const {runExecShimHook}=await import(pathToFileURL(path.join(path.dirname(manifest),'src/exec-shim-session.mjs')).href);await runExecShimHook(process.stdin);}
 else if(secretGuardHook){const {runSecretGuardHook}=await import(pathToFileURL(path.join(path.dirname(manifest),'src/secret-guard.mjs')).href);await runSecretGuardHook(process.stdin);}
 else{
 const result=spawnSync(process.execPath,[cli,...process.argv.slice(2)],{stdio:'inherit',env:process.env});
 if(result.error)throw result.error;
 process.exitCode=result.status ?? 1;
 }
}catch(error){if(editHook||notifyHook||execShimHook||secretGuardHook||specCheckHook||delegationStopHook||promptContextHook){try{hookTrace?.end('error');}catch{/* fail open */}process.exitCode=0;}else{console.error(error.message);process.exitCode=1;}}
