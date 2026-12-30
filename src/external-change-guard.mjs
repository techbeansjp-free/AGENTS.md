/** #2062: the decision of the PreToolUse hook on a Bash command that changes something outside the machine (cloud,
 * cluster, infrastructure state, a public registry, GitHub releases and workflows, #2822: GitHub rulesets and branch
 * protection) or that cannot be undone in another
 * place (git reset --hard outside the session's worktree, git worktree remove --force, closing Issues/PRs in a loop or
 * by xargs). It asks (permissionDecision 'ask') for such an operation: the owner confirms, and an unattended run (claude -p)
 * does not run it and gets the reason. #2681 (item 5, owner 2026-12-28: 読み切れない拒否を外して進めて; it changes the
 * decision of #2560): a command whose code cannot be read and that shows no sign of the outside passes (it is not refused
 * and not asked: no case it guarded was found, and it was the largest cause of rewrites); a sign of the outside asks. The
 * commands it reads are still given to the merge, delete and gh api guards, which decide them as before. Read-only verbs (plan, describe, list, get, --dry-run) pass. The default list is
 * small; the owner adds operations by the Host's permissions.ask and turns this list off with ASC_EXTERNAL_CHANGE_ASK=0.
 * #2678: a project exempts single operations it judged safe (a check-only gh workflow run, git worktree remove --force under
 * its worktree directory) in .agent-skill-chain/external-change.json at its merge target: the hook gives options.exempt.
 * #2347: this lexical check is an early confirmation aid. Effective execution and network restrictions belong to the
 * Host sandbox, permission controls and the environment in which they are enforced.
 * It reads the command text lexically (src/bash-writes.mjs; sh -c, eval, a shell's here-document, $(…) and wrappers
 * such as env, sudo, time, xargs, npx, npm exec -c are read too, and the commands of find -exec, fd -x and parallel (#2311: a
 * command or code that their input or xargs -I fills runs in a place not known); also the first word that npm exec runs as shell code, an
 * npm_config_call set in its own statement or by npm config set, and npm's abbreviated command names) and, for git reset --hard only, stats
 * `.git` upwards, and (#2548) reads the script files that it runs by a literal path: no process, no network. A shell, eval, source or interpreter whose code
 * is not written in the command passes unless it runs fetched content (#2825: EXTERNAL_DECISION). A command
 * without a listed word, a word that may run such code, a quote or a backslash gives null before lexing. */
import fs from 'node:fs';
import path from 'node:path';
import {lex,braceWords,substitutionsIn,shellCode,QUOTED,mayHold,printsOnly,printData,expansionsOf,dialectIn,dialectHolds,unquoted} from './bash-writes.mjs';
import {guided,howOf} from './write-guidance.mjs';
import {gitCall,gitContext,hookPushShape,pushDestinations,pushShape} from './exec-shim.mjs';
import {protectionWrite,ghWriteShape} from './gh-api-write.mjs';

const P=path.posix;
// #2186: npm runs a command from a unique prefix of its name (npm pu is npm publish): lib/utils/cmd-list.js deref, the
// same words in npm 10.9.2 and 11.19.1 (pu…publis, unp…unpublis, dep…deprecat; exe for exec). An upper-case letter
// becomes -<letter> there, so no other spelling reaches these commands.
const NPM_ABBREV='pu(?:b(?:l(?:i(?:s)?)?)?)?|unp(?:u(?:b(?:l(?:i(?:s)?)?)?)?)?|dep(?:r(?:e(?:c(?:a(?:t)?)?)?)?)?';
// #2548: the programs of the list that only change something outside (any of their words is a sign of the list:
// EXTERNAL_SIGN), and the programs of other uses with the words of their listed operations (SIGN_PAIRS).
const TOOL_NAMES='terraform|tofu|terragrunt|pulumi|cdk|sam|serverless|sls|aws|gcloud|az|kubectl|oc|helm|ansible-playbook|firebase|vercel|netlify|flyctl|fly|wrangler';
const SIGN_PAIRS=[[/\b(?:npm|npx|pnpm|pnpx|yarn|bun|bunx)\b/,new RegExp(`\\b(?:publish|unpublish|deprecate|${NPM_ABBREV})\\b`)],[/\b(?:docker|podman)\b/,/\bpush\b/],
 [/\bgh\b/,/\b(?:release|workflow|close|repo)\b/],[/\bgit\b/,/\b(?:reset|worktree)\b/]];
// A Bash command without one of these words (and without a quote or a backslash, below) cannot be in the list.
const HINT=new RegExp(`\\b(?:${TOOL_NAMES}|publish|unpublish|deprecate|${NPM_ABBREV}|push|release|workflow|close|reset|worktree|repo)\\b`);
// #2186 (CodeRabbit, review M1, re-check N1, CodeRabbit $'…'): the test of the text before lexing only saves the lexing;
// the lexed words decide. A quote or a backslash ($'…' and $"…" included) can join the parts of a word (ter'r'aform,
// np\x, "npx", ter$'raform', a line continuation, the same nested in sh -c "…"), so a text with one of them is always
// lexed. A form of the text with the quotes removed would have to copy every rule of lex, and each review found a rule
// it missed. (Brace expansion and variables are not read: lex does not expand them. $'…' escapes it decodes as bash does.) QUOTED and mayHold:
// src/bash-writes.mjs (#2295: the delete and merge guards test their text the same way).
// #2822: a gh api call that may write a ruleset or a branch's protection (protectionWrite reads the path in any case and
// percent-decoded, so the test here is too; a query read from a file may hold a mutation of it)
const PROTECTION_HINT=s=>/\bgh\b/.test(s)&&/\bapi\b/.test(s)&&/rulesets|protection|%[0-9a-f]{2}|query=@/i.test(s);
const hinted=s=>mayHold(HINT,s)||PROTECTION_HINT(s);
// npm and npx: code that holds one is lexed too (below the Bash command), so the directory where it runs is known (B).
const NPX=/\bnp[mx]\b/;// Code below the depth bound is not read, only tested for a word of re: in the words that lex reads from it and from the
// code nested in them, each lexing paid for by its characters from the bound b (past it: true, and the command is cut).
// A word is read again only when it is shorter than the text (lex keeps $(…), ${…}, ((…)) and [[ … ]] as written, and
// their code is read as subs), so this ends.
export function holds(re,s,b){
 if(re.test(s))return true;
 if(!QUOTED.test(s))return false;
 if(!spendText(b,s.length))return true;
 for(const t of lex(s)){
  if(t.t==='w'&&(t.v.length<s.length&&holds(re,t.v,b)||t.subs.some(x=>x.length<s.length&&holds(re,x,b))))return true;
  if(t.heredoc!==undefined&&t.heredoc.length<s.length&&holds(re,t.heredoc,b))return true;
 }
 return false;
}
const SEP=new Set(['&&','||',';;','|&','|',';','&','(',')','\n']);
const SHELL=/^(?:ba|z|da|k)?sh$/;
const KEYWORDS=new Set(['!','{','}','then','else','elif','if','while','until']);
// #2295 (carried from PR #2304, 4): zsh's precommand modifiers noglob, nocorrect and - run the next word as the command
// (bash has no such command); a cd after one is not read as a move (shellMove).
const WRAPPERS=new Set(['sudo','doas','command','builtin','exec','nohup','nice','time','env','timeout','xargs','npx','bunx','pnpx','noglob','nocorrect','-',...KEYWORDS]);
// #2186 (review M1): the options of the wrappers, as their getopt reads them (sudo 1.9, GNU coreutils and findutils, the
// BSD env, xargs and time; a letter that takes a value on one of them takes it here): a letter or a long name gives its
// kind. a: takes a value (the rest of the word, or the next word: -iu root, -iC /w, -uroot); f: takes none; o: an
// optional value (sudo -h, xargs -i; the next word is read both ways); d: a value, the directory the command runs in (env -C,
// sudo -D); x: a value after which the directory is not known (sudo -R chroot); h: no value, and the command runs in
// the user's home (sudo -i). A long name is also read from a unique prefix of it (getopt_long: --chd is --chdir). An
// option that is not known, or a prefix of several names, may take the next word or not, so both readings are kept
// (commandReadings). flag: a test of a whole word that takes none (the runners' Boolean options).
const kinds=(spec)=>Object.fromEntries(Object.entries(spec).flatMap(([k,names])=>names.split(' ').filter(Boolean).map(n=>[n,k])));
const shortKinds=(spec)=>Object.fromEntries(Object.entries(spec).flatMap(([k,letters])=>[...letters].map(c=>[c,k])));
const WRAPPER_OPTIONS={
 sudo:{short:shortKinds({a:'acCgprTtUu',d:'D',x:'R',o:'h',h:'i',f:'ABbEeHKklNnPSsVv'}),
  long:kinds({a:'auth-type close-from group host login-class prompt role type command-timeout other-user user',d:'chdir',x:'chroot',h:'login',
   o:'preserve-env',f:'askpass background bell edit help set-home list no-update non-interactive preserve-groups remove-timestamp reset-timestamp shell stdin version validate'})},
 doas:{short:shortKinds({a:'uC',f:'Lns'}),long:{}},
 nice:{short:shortKinds({a:'n',f:'0123456789'}),long:kinds({a:'adjustment',f:'help version'})},
 env:{short:shortKinds({a:'uSPLU',d:'C',f:'i0v'}),long:kinds({a:'unset split-string',d:'chdir',o:'block-signal default-signal ignore-signal',f:'ignore-environment null debug list-signal-handling help version'})},
 timeout:{short:shortKinds({a:'ks',f:'fpv'}),long:kinds({a:'kill-after signal',f:'foreground preserve-status verbose help version'})},
 // strict: the shell's builtins have only these options; another one stops them with an error (nothing runs)
 exec:{strict:true,short:shortKinds({a:'a',f:'cl'}),long:{}},
 xargs:{short:shortKinds({a:'aEIJLnPRSsd',o:'eil',f:'0oprtx'}),long:kinds({a:'arg-file delimiter max-args max-procs max-chars process-slot-var',o:'eof replace max-lines',f:'null open-tty interactive no-run-if-empty verbose exit show-limits help version'})},
 time:{short:shortKinds({a:'fo',f:'ahlpqvV'}),long:kinds({a:'format output',f:'append portability quiet verbose help version'})},
 command:{strict:true,short:shortKinds({f:'pvV'}),long:{}},
 builtin:{strict:true,short:{},long:{}},
 noglob:{strict:true,short:{},long:{}},
 nocorrect:{strict:true,short:{},long:{}},
 '-':{strict:true,short:{},long:{}},
 nohup:{strict:true,short:{},long:kinds({f:'help version'})},
};
// aws options before the service that take the next word.
const AWS_ARG=/^--(?:profile|region|output|endpoint-url|query|ca-bundle|cli-read-timeout|cli-connect-timeout|color)$/;
const AWS_READ=/^(?:describe|get|list|head|batch-get|lookup|search|filter|validate|estimate|simulate|preview|check|detect|tail|scan|query|select|wait|help)(?:-|$)/;
// Operations that only read or change local credentials/config (a kubeconfig, a login token).
const AWS_LOCAL=/^(?:update-kubeconfig|login|get-login|start-live-tail|generate-db-auth-token|generate-presigned-url|decode-authorization-message)$/;
const CLOUD_VERB=/^(?:create|delete|update|deploy|set|add-[\w-]+|remove-[\w-]+|patch|import|apply|start|stop|restart|resize|enable|disable|purge|reset|attach|detach|move|rollback|cancel|submit|upload)$/;
const CLOUD_READ=/^(?:list|describe|show|get|read|tail|logs?|(?:list|describe|get|show)-[\w-]+)$/;
// Only the first command can qualify as a read. A resource name or plugin argument cannot.
const KUBE_READ=new Set(['get','describe','logs','top','explain','diff','api-resources','api-versions','version','wait','port-forward',
 'events','cluster-info','proxy','kustomize','completion','options','help']);
const OC_READ=new Set(['login','logout','whoami','status','projects','project','extract','process','observe']);
// A namespace or container name can itself look like a verb or a cp operand.
const KUBE_ARG=/^(?:-[ncsv]|--(?:namespace|context|cluster|user|kubeconfig|server|as|as-group|as-uid|token|request-timeout|cache-dir|certificate-authority|client-certificate|client-key|tls-server-name|username|password|profile|profile-output|v|vmodule|log-flush-frequency|kuberc|container|retries|exclude|include|strategy|rsync-path|pod-running-timeout))$/;
const HELM_ARG=/^(?:-n|--(?:namespace|kube-context|kubeconfig|kube-apiserver|kube-as-group|kube-as-user|kube-ca-file|kube-tls-server-name|kube-token|burst-limit|qps|registry-config|repository-cache|repository-config|content-cache))$/;
const GCLOUD_ARG=/^--(?:account|billing-project|configuration|flags-file|flatten|format|impersonate-service-account|project|verbosity|access-token-file|region|zone|filter|limit|sort-by)$/;
const AZ_ARG=/^(?:-[ognsl]|--(?:output|query|subscription|resource-group|name|location))$/;
const VALUE_OPTIONS=new Map([['aws',AWS_ARG],['az',AZ_ARG],['gcloud',GCLOUD_ARG],['helm',HELM_ARG],['kubectl',KUBE_ARG],['oc',KUBE_ARG]]);
const word=w=>w.v;
const base=v=>v.split('/').at(-1);
// A value supplied with '=' stays in the option word. Only a separate value consumes the next word.
function positionals(ws,valueOption){
 const args=[];
 for(let i=0;i<ws.length;i++){
  if(valueOption&&ws[i]==='--'){for(let k=i+1;k<ws.length;k++)args.push(ws[k]);break;} // not a spread: many words would overflow the stack
  if(valueOption?.test(ws[i])){i++;continue;}
  if(!ws[i].startsWith('-'))args.push(ws[i]);
 }
 return args;
}
// #2253: the indexes where the first positional (a subcommand, or the command npm exec runs) may be, for a tool whose
// value-taking options are not listed. A word right after an option without '=' may be its value or the positional, so
// both readings are kept: the word is a candidate and the search goes on. The first word that cannot be a value ends it.
// flag: the options known to take no value (pnpm -r run publish runs a script, not npm publish).
const bareOption=(v,flag)=>v!==undefined&&v.length>1&&v.startsWith('-')&&v!=='--'&&!v.includes('=')&&!flag?.test(v);
// #2186 (review H1): npm also takes the next word as a value after a known flag when it is null (yes and workspaces are
// [null, Boolean]: npm --yes null publish) and after --no-<name> when <name> takes a string (npm --no-workspace x
// publish), as nopt in npm 10.9.2 and 11.19.1 reads them; so both readings are kept there for npm.
const npmValue=(prev,v,flag)=>flag===NPM_FLAG&&prev!==undefined&&(/^--no-./.test(prev)||v==='null'&&flag.test(prev));
// #2186 (review L1): npm options known to take the next word whatever it is (not Boolean in their types: workspace
// [String, Array] with -w, prefix path with -C, registry url, otp [null, String], tag String), in npm 10.9.2 and 11.19.1
// definitions and nopt. Their value is skipped only where the option itself is surely an option (sureAt); an
// abbreviation or a run of one-letter options keeps both readings.
const NPM_VALUE=new Set(['-w','-C','--workspace','--prefix','--registry','--otp','--tag']);
// Whether ws[k] is surely not the value of an option before it: the options right before it take no word (a value with
// =, or a known flag other than --no-<name>). An unknown option may take it, and so may a known value option, which also
// takes a word starting with -. Read back only for a word after NPM_VALUE, so the reading of other words costs nothing.
function sureAt(ws,k){
 for(;k>0;k--){
  const p=ws[k-1];
  if(!(p.length>1&&p.startsWith('-')))return true;
  if(!(p.includes('=')||!p.startsWith('--no-')&&NPM_FLAG.test(p)))return false;
 }
 return true;
}
function leadingPositionals(ws,flag){
 const out=[],npm=flag===NPM_FLAG;
 for(let i=0;i<ws.length;i++){
  // npm: the value of a known value option that is surely an option is not a positional.
  if(npm&&NPM_VALUE.has(ws[i-1])&&!(ws[i].length>1&&ws[i].startsWith('-'))&&sureAt(ws,i-1))continue;
  // After -- -- the word that follows the run of -- is read too, as main read it (npm -- -- publish), and so is the
  // first word after -- that does not start with - (npm -- --x publish; review 2).
  if(ws[i]==='--'){
   let j=i+1;if(j<ws.length)out.push(j);while(ws[j]==='--')j++;if(j>i+1&&j<ws.length)out.push(j);
   let k=j;while(k<ws.length&&ws[k].startsWith('-'))k++;if(k>j&&k<ws.length)out.push(k);
   break;
  }
  if(ws[i].length>1&&ws[i].startsWith('-'))continue;
  out.push(i);
  // A lone - may be an operand (stdin) or the value of the option before it; main skipped it, so read on.
  if(ws[i]==='-')continue;
  // A Boolean option of npm and pnpm also takes a following true or false (npm --yes true publish).
  if(!bareOption(ws[i-1],flag)&&!(flag?.test(ws[i-1]??'')&&/^(?:true|false)$/.test(ws[i]))&&!npmValue(ws[i-1],ws[i],flag))break;
 }
 return out;
}
// Options of npm, pnpm, yarn and bun (and of their exec) that take no value. npm -w takes one, so -w is not here.
// --verbose, --foreground-scripts and --legacy-peer-deps: a shorthand and Booleans in npm's config definitions.
const FLAG_NAMES='recursive|silent|global|quiet|yes|if-present|ignore-scripts|dry-run|force|offline|prefer-offline|stream|parallel|json|workspaces|include-workspace-root|workspace-root|verbose|foreground-scripts|legacy-peer-deps';
const RUNNER_FLAG=new RegExp(`^(?:-[rsgqyDSEOP]|--(?:${FLAG_NAMES})|--no-[\\w-]+)$`);
// bun -r is --preload, which takes a module (bun -r ./setup.ts publish).
const BUN_FLAG=new RegExp(`^(?:-[sgqyDSEOP]|--(?:${FLAG_NAMES})|--no-[\\w-]+)$`);
// npm reads some values after its flags that pnpm and yarn do not (npmValue), so it has its own object.
const NPM_FLAG=new RegExp(RUNNER_FLAG.source);
const runnerFlag=n=>n==='bun'?BUN_FLAG:n==='npm'?NPM_FLAG:RUNNER_FLAG;
// #2186 (review M1): npx, bunx and pnpx as wrappers. nopt reads an abbreviation of any of npm's many options, so a long
// name is read only as it is (exact); another option keeps both readings.
WRAPPER_OPTIONS.npx={exact:true,flag:NPM_FLAG,short:shortKinds({a:'pcwC',f:'rsgqyDSEOP'}),long:kinds({a:'package call workspace prefix registry otp tag'})};
WRAPPER_OPTIONS.bunx={exact:true,flag:BUN_FLAG,short:shortKinds({a:'p',f:'sgqyDSEOP'}),long:kinds({a:'package',f:'bun'})};
WRAPPER_OPTIONS.pnpx={exact:true,flag:RUNNER_FLAG,short:shortKinds({f:'crsgqyDSEOP'}),long:kinds({a:'package',f:'shell-mode'})};
// The flags in a memo key: readings under different flags do not share a result.
const flagId=f=>f===BUN_FLAG?'b':f===NPM_FLAG?'n':'r';
const RUNNER=['npm','pnpm','yarn','bun'];
// npx, pnpx and bunx are npm exec, pnpm dlx and bun x (#2253, review 2 M1).
const RUNS_AS={npx:['npm','exec'],pnpx:['pnpm','dlx'],bunx:['bun','x']};
// The indexes of exec/dlx/x in each reading of the subcommand of npm, pnpm, yarn and bun (rest: the words after it).
// #2186: npm also runs exec from exe (NPM_ABBREV); pnpm, yarn and bun are read as before.
const execWord=(v,flag)=>(flag===NPM_FLAG?/^(?:exec|exe|dlx|x)$/:/^(?:exec|dlx|x)$/).test(v??'');
const execIndexes=(rest,flag)=>leadingPositionals(rest,flag).filter(i=>execWord(rest[i],flag));
// #2186: the first word that npm exec runs is shell code (libnpmexec lib/run-script.js `script = call || args.shift()`:
// npm 10.9.2 puts it in the script as it is, npm 11.19.1 single-quotes it except on Windows; the words after it are
// escaped). A word with a character outside these is read as shell code, followed by the other words quoted.
// Review M1: on Windows it runs in cmd.exe, which splits words at , ; = as at a space, expands %…% and reads ^ as an
// escape, so those characters make it code too, and it is also read as cmd.exe splits it (cmdWords).
const SCRIPT=/[^\w@+./:~-]/;
const cmdWords=v=>v.replace(/\^(.)/g,'$1').replace(/[,;=]/g,' ');
const quote=v=>`'${v.replace(/'/g,`'\\''`)}'`;
// The command words that npm exec and the like may run from the candidate start j (leading -- skipped). The -- that ends
// the options stays, so a command reading its own -- (kubectl exec pod -- …) keeps it. Its readings: see commandReadings.
function execCommand(args,j,collect){while(args[j]==='--')j++;return commandReadings(args.slice(j),collect);}
// #2253 (review M1): the readings of nested npm exec and the like share their tails, so each tail is read once. Every
// word list read below one command is a suffix of its words, so its length is the key. The reading is bounded in word
// steps. After a cut, limitedOperation checks the remaining literal code.
const READ_LIMIT=1e6;
const CUT='読み方が多く読み切れないcommand（npm exec 等の入れ子、長いoptionの並び）';
// #2186: beyond INNER_DEPTH a listed operation in the remaining code still asks.
const DEEP='入れ子が深く読み切れないcommand（sh -c・eval・$(…)・npm exec 等の4段以上の入れ子）';
// b: the bound left, shared by all the commands of one Bash command and the code they run (review 2: a bound per
// command let many commands near it take seconds); the memos are per command. deep: code was left unread at the depth
// bound (#2186). call: the words of the command (after quote removal) may hold the call key of npm config set (review
// M2; checked once per command, so a long command is not scanned once per reading).
const reading=(b={left:READ_LIMIT},call=true)=>({b,ops:new Map(),runs:new Map(),calls:new Map(),deep:false,call});
const spend=(r,n)=>(r.b.left-=n)>=0;
// #2186 (review M2): the cost of reading the words ws[from…to): one step a word, or one a CHAR_STEP characters if that is
// more, so many readings of a long word (each matched, joined or lexed again) are cut too, not only many readings of
// many words; words of ordinary length cost as before.
const CHAR_STEP=16;
function cost(ws,from=0,to=ws.length){let n=0;for(let k=from;k<to;k++)n+=ws[k].length;return Math.max(to-from,n/CHAR_STEP);}
// Review M2: the text that is built and lexed again (the code that a command runs, an npm_config_call value) is paid for
// by its characters from a second bound, a few times the Bash command (TEXT_TIMES; TEXT_BASE for short ones), set by
// checkExternal. Past it the full reading stops (CUT).
const TEXT_TIMES=4,TEXT_BASE=1e5;
const spendText=(b,n)=>{b.text??=TEXT_BASE;if((b.text-=n)<0)b.left=-1;return b.left>=0;};
// Review 2 M2: the leading positionals after the candidate i of ws (the subcommand of a subcommand), as words; null past
// the bound. Only a first word that needs a second one reads it, so a long command is not read once per candidate.
function nextWords(ws,i,flag,r){
 if(!spend(r,cost(ws,i)))return null;
 const t=ws.slice(i+1);
 return leadingPositionals(t,flag).map(j=>t[j]);
}
const VERB=/^(?:publish|unpublish|deprecate)$/,NPM_VERB=new RegExp(`^(?:publish|unpublish|deprecate|${NPM_ABBREV})$`);
const GH_SECOND=new Map([['release',/^(?:create|delete|upload|edit)$/],['workflow',/^run$/],['repo',/^delete$/]]);
// #2186 (review M1): the options that set npm's call, as nopt reads them in npm 10.9.2 and 11.19.1: c, call and a run of
// one-letter options that ends in c (yc), after any number of dashes (-c, --c, ---call, -yc), with the value after = or
// in the next word. An abbreviation (--cal) does not set it: nopt reads it as the run c, a, l, and --ca is npm's ca. The
// other runners: -c, --call and --call=.
const NPM_CALL=/^-+(?:call|[A-Za-z]*c)(?==|$)/,CALL=/^(?:-c$|--call(?==|$))/;
// The value of the call option at ws[k] and the number of words it takes, or null.
function callAt(ws,k,npm){
 const v=ws[k],m=(npm?NPM_CALL:CALL).exec(v);
 if(!m)return null;
 if(v.length>m[0].length)return [v.slice(m[0].length+1),1];
 return ws[k+1]===undefined?null:[ws[k+1],2];
}
// The values of the call options in ws before end (an option at end-1 takes no word from end).
function readCalls(ws,end,npm,out){
 const opts=ws.slice(0,end);
 for(let k=0;k<opts.length;k++){const c=callAt(opts,k,npm);if(c){out.add(c[0]);k+=c[1]-1;}}
}
// #2186 (review M1): an assignment before npm exec or npx that sets npm's call (npm reads npm_config_* in any case).
const NPM_CALL_ENV=/^npm_config_call=/i;
// #2186 (review M2): npm config set (c, con…config; npm set) keeps call in an npmrc for later npm exec and npx. The
// command names as lib/utils/cmd-list.js deref reads them in npm 10.9.2 and 11.19.1 (c is an alias, co is also
// completion); config takes set only as it is (lib/commands/config.js). keyValues there reads key=value or key value;
// a key in another case or with a scope is read too, and every later word after a bare call key.
const NPM_CONFIG=/^c(?:on(?:f(?:i(?:g)?)?)?)?$/;
// The length of the call key in v (up to its =), or -1: call with spaces around it, in any case, or with a scope
// (@s:call). CodeRabbit (Major): string operations, linear in the word (a regex with ^\s* and [^=]* took quadratic time
// on a run of spaces).
function callKey(v){
 const e=v.indexOf('='),k=(e<0?v:v.slice(0,e)).trimEnd().toLowerCase();
 return k.trimStart()==='call'||k.endsWith(':call')?(e<0?v.length:e):-1;
}
// The values that cw (npm …) sets call to with npm config set or npm set; r: the reading (its bound is spent).
function configCalls(cw,r){
 if(!cw.length||base(cw[0])!=='npm'||!cw.some(v=>/call/i.test(v)))return [];
 const rest=cw.slice(1),out=[];
 // CodeRabbit (Major): one pass over the words after set. Every word after the first bare call key is kept once (a word
 // that starts with - too: after -- npm takes it as the value), and so is the value of each call=… key.
 const take=(args,from)=>{let all=false;for(let k=from;k<args.length;k++){
  if(all)out.push(args[k]);
  const e=callKey(args[k]);if(e<0)continue;
  if(e<args[k].length)out.push(args[k].slice(e+1));else all=true;
 }};
 for(const i of leadingPositionals(rest,NPM_FLAG)){
  if(!spend(r,cost(rest)))break;
  if(rest[i]==='set')take(rest,i+1);
  if(!NPM_CONFIG.test(rest[i]))continue;
  const t=rest.slice(i+1);
  // Each reading of set costs its words (npm config --x set --x set …), so the readings are bounded too (CUT past it).
  for(const j of leadingPositionals(t,NPM_FLAG))if(t[j]==='set'){if(!spend(r,cost(t)))return out;take(t,j+1);}
 }
 return out;
}
// The builtins whose assignments stay in the shell (export npm_config_call=…; npx).
const DECLARE=/^(?:export|declare|typeset|readonly|local)$/;
// #2186 (review H1): a word that is surely a command name: not an option and not a word that may expand ($, backtick,
// glob, brace) into nothing or into other words. Only after npm exec (npm x) or npx with no option before it, it is
// surely the command (npx puts -- before it; npm exec stops with a usage error when a command and a call are both given,
// lib/commands/exec.js `if (call && args.length) throw this.usageError()`, npm 7.21.1-11.19.1): no option of npm can
// take it as a value. After an option the word may be its value (npm exec --no-package grep -c …), so the -c after it
// is still read.
const PLAIN=v=>v!==undefined&&v!==''&&!v.startsWith('-')&&!/[$`*?[{(]/.test(v);
// #2186: words left unread at the depth bound that could hold shell code (-c, --call, npm_config_call=, the call key of
// npm config set, a shell, eval, a word that npm exec may run as shell code: SCRIPT). The code is not read, so its words
// do not decide: only a listed operation in that code asks.
const unreadCode=(cw,call)=>cw.some(v=>NPM_CALL.test(v)||NPM_CALL_ENV.test(v)||call&&callKey(v)>=0||v==='eval'||SHELL.test(base(v))||SCRIPT.test(v));
/** #2253: the shell code that npm exec and the like run: the string of -c/--call, and the code of a shell or eval that
 * they start (also through an outer npm exec and the like, or npx -c). cw: the command words. r: the reading (above).
 * #2186: npm also reads -c and --call before exec (npm -c '…' exec). The -c and --call after npm exec (npm x) are not
 * read only when its first word is a command name (PLAIN; npx runs as npm exec). Past the depth bound, code that may be
 * listed is marked in r.deep. */
export function execCalls(cw,depth=0,r=reading()){
 if(!cw.length||!RUNNER.includes(base(cw[0])))return [];
 // Review M2: the words at the depth bound are read once per reading too, so they are paid for first.
 if(!spend(r,cost(cw)))return [];
 if(depth>=INNER_DEPTH){
  if(unreadCode(cw,r.call)){r.deep=true;(r.deepCalls??=new Set()).add(cw);}
  // B: an npm or npx in the code left unread may run after a cd there, so the directory of its call is not known.
  if(cw.slice(1).some(v=>holds(NPX,v,r.b)))(r.b.npmDirs??=new Set()).add(null);
  return [];
 }
 const n=base(cw[0]),rest=cw.slice(1);
 const flag=runnerFlag(n),code=new Set();
 for(const i of execIndexes(rest,flag)){
  const npmExec=n==='npm'&&rest[i]!=='dlx';
  // The options before exec are not a suffix of the words, so they are read outside the memo.
  if(npmExec&&i>0){if(!spend(r,cost(rest,0,i)))break;readCalls(rest,i,true,code);}
  // The reading of -c differs for npm exec (npm x) and the others, and for a first word that is a command name.
  const narrow=npmExec&&i===0&&PLAIN(rest[1]),key=`${depth}:${flagId(flag)}:${npmExec}:${narrow}:${rest.length-i-1}`;
  if(!r.calls.has(key)){
   if(!spend(r,cost(rest,i)))break;
   const args=rest.slice(i+1),found=new Set();
   const end=narrow?0:args.indexOf('--');
   readCalls(args,end<0?args.length:end,npmExec,found);
   for(const j of leadingPositionals(args,flag)){
    if(!spend(r,cost(args)))break;
    if(npmExec){
     let k=j;while(args[k]==='--')k++;
     if(SCRIPT.test(args[k]??'')){
      if(!spend(r,cost(args,k)))break;
      // Review M2: each reading builds a script with the whole tail, which is lexed later; its characters are paid for
      // as text (past the bound the command is cut, so at most one more is built).
      const tail=args.slice(k+1).map(quote);
      for(const s of new Set([args[k],cmdWords(args[k])])){const x=[s,...tail].join(' ');if(!spendText(r.b,x.length))break;found.add(x);}
      if(r.b.left<0)break;
     }
    }
    const rs=execCommand(args,j,true);
    if(rs.cut){r.b.left=-1;break;}
    for(const s of rs.calls)found.add(s);
    for(const s of rs.runs)for(const x of execCalls(s,depth+1,r))found.add(x);
    // #2186 (review M1): each reading of its wrappers (npm exec -- sudo --user root sh -c …)
    for(const {cw:c} of rs){
     if(!c.length||c!==rs[0].cw&&!spend(r,cost(c)))continue;
     // Review M2 (same kind): a call kept by an npm config set that it runs (npm exec -- npm config set call …).
     if(r.call)for(const s of configCalls(c,r))found.add(s);
     const m=base(c[0]);
     if(SHELL.test(m))for(const s of shellCode(c))found.add(s);
     if(m==='eval'){const x=c.slice(1).join(' ');if(!spendText(r.b,x.length))break;found.add(x);}
     for(const s of execCalls(c,depth+1,r))found.add(s);
    }
    if(r.b.left<0)break;
   }
   r.calls.set(key,[...found]);
  }
  for(const s of r.calls.get(key))code.add(s);
 }
 return [...code];
}
// Only a known enabled mode before -- exempts a change. A conflicting flag makes it uncertain.
function dryRun(ws,valueOption){
 let enabled=false;
 for(let i=0;i<ws.length;i++){
  const v=ws[i];
  if(v==='--')break;
  if(valueOption?.test(v)){i++;continue;}
  if(v==='--no-dry-run')return false;
  if(!/^--dry-run(?:=|$)/.test(v))continue;
  if(v==='--dry-run'&&ws[i+1]==='false')return false;
  if(!/^--dry-run(?:=true)?$/.test(v)&&!((valueOption===KUBE_ARG||valueOption===HELM_ARG)&&/^--dry-run=(?:client|server)$/.test(v)))return false;
  enabled=true;
 }
 return enabled;
}

function attachStdin(opts){
 for(let i=0;i<opts.length;i++){
  const v=opts[i];
  if(KUBE_ARG.test(v)){if(!opts[i+1]?.startsWith('-'))i++;continue;}
  if(/^--stdin(?:=|$)/i.test(v)&&!/^--stdin=(?:false|0|f)$/i.test(v))return true;
  if(!/^-[^-]/.test(v))continue;
  // A value-taking flag consumes the rest of a cluster (-csidecar). In -iq=false only q is disabled.
  for(let j=1;j<v.length&&v[j]!=='=';j++){
   if(KUBE_ARG.test('-'+v[j])){if(j===v.length-1&&!opts[i+1]?.startsWith('-'))i++;break;}
   if(v[j].toLowerCase()==='i'&&!/^=(?:false|0|f)$/i.test(v.slice(j+1)))return true;
  }
 }
 return false;
}

// #2186 (review M1): the ways one option word v of a wrapper (spec: WRAPPER_OPTIONS) is read: [{take, dirs}], take: it
// takes the next word as its value too; dirs: the directories it moves the command to ('$': not known, '~': the home).
// A known option gives one way. An unknown letter may take the rest of the word, or (last) the next word, or nothing;
// an unknown long option without = may take the next word or not.
function optionWays(spec,v,next){
 if(spec.flag?.test(v))return [{take:0,dirs:[]}];
 if(spec.strict&&!(v.startsWith('--')?Object.hasOwn(spec.long,v.slice(2).split('=')[0]):[...v.slice(1)].every(c=>Object.hasOwn(spec.short,c))))return [{take:0,dirs:[]}];
 const value=(kind,glued,dirs)=>{
  // an optional value is read only in the same word by getopt, but a version may read it from the next one (sudo -h
  // host): both readings, as for an option not known
  if(kind===undefined||kind==='o')return glued!==undefined?[{take:0,dirs}]:[{take:0,dirs},{take:1,dirs}];
  if(kind==='h')return [{take:0,dirs:[...dirs,'~']}];
  if(kind==='f')return [{take:0,dirs}];
  const take=glued===undefined?1:0,val=glued??next;
  return [{take,dirs:kind==='d'?[...dirs,val??'$']:kind==='x'?[...dirs,'$']:dirs}];
 };
 if(v.startsWith('--')){
  const e=v.indexOf('='),name=e<0?v.slice(2):v.slice(2,e),long=spec.long??{};
  let kind=Object.hasOwn(long,name)?long[name]:undefined;
  if(kind===undefined&&!spec.exact&&name){const m=Object.keys(long).filter(x=>x.startsWith(name));if(m.length===1)kind=long[m[0]];}
  return value(kind,e<0?undefined:v.slice(e+1),[]);
 }
 const ways=[],dirs=[];
 for(let j=1;j<v.length;j++){
  const kind=Object.hasOwn(spec.short,v[j])?spec.short[v[j]]:undefined;
  if(kind==='f')continue;
  if(kind==='h'){dirs.push('~');continue;}
  const glued=j+1<v.length?v.slice(j+1):undefined;
  if(kind!==undefined)return [...ways,...value(kind,glued,dirs.slice())];
  // not known: it takes the rest of the word or the next word as its value, or it takes none and the letters go on
  ways.push({take:glued===undefined?1:0,dirs:dirs.slice()});
 }
 return [...ways,{take:0,dirs}];
}
// The bound of the readings of one command's wrappers (a reading is a state: a word index, the wrapper whose options are
// read, and what was collected); past it the command is not read (cut: passed, asked with a listed program, or refused by merge-guard).
const MAX_READINGS=64;
// #2295: a list that grows at its end and is shared by the readings: a node holds its last value and the list before it
// (an array, the same for the same node, is made only where the list is given out: listed).
const EMPTY=Object.freeze({n:0});
const cons=(list,v)=>({v,prev:list,n:list.n+1});
const arrays=new WeakMap();
function listed(list){
 if(list===EMPTY)return [];
 let a=arrays.get(list);
 if(!a){a=new Array(list.n);for(let x=list;x!==EMPTY;x=x.prev)a[x.n-1]=x.v;arrays.set(list,a);}
 return a;
}
// #2311: the strings that an option o of xargs may set as its replacement string (-I R, -IR, -J R, -i, -iR, --replace,
// --replace=R and a unique prefix of it; -i and --replace alone: {}), when the option takes take words after it (next:
// the word after it). Each letter of a group may be the one (a letter not known may take the rest as its value: more
// strings than xargs reads, never fewer).
function replacements(o,next,take){
 const out=[];
 if(o.startsWith('--')){
  const e=o.indexOf('='),name=e<0?o.slice(2):o.slice(2,e);
  if(name&&'replace'.startsWith(name))out.push(e>=0?o.slice(e+1):take?next:'{}');
  return out.filter(v=>v!==undefined);
 }
 for(let j=1;j<o.length;j++){
  const c=o[j],glued=j+1<o.length?o.slice(j+1):undefined;
  if(c==='I'||c==='J')out.push(glued??next);
  else if(c==='i')out.push(glued??(take?next:'{}'));
 }
 return out.filter(v=>v!==undefined);
}
/** The readings of the command words after assignments, wrappers and keywords: [{cw, dirs, npx, reps}] (#2186 review M1: an
 * option of a wrapper that may take the next word or not gives both; the first reading takes the known values only).
 * cw: a suffix of words. dirs: the directories that env -C, sudo -D (and the like) run it in, in order ('$': not known;
 * '~': the home, sudo -i). reps (#2311): the replacement strings that an xargs before it may fill with its input (an
 * over-reading: see replacements). npx: an npx is one of its wrappers (#2186 review M2: npm runs there, wherever it is in a chain
 * of runners). Properties of the array: calls (with collect): the strings of -c/--call of npx, bunx and pnpx (#2253)
 * and an npm_config_call assignment before npm exec or npx, which run as shell code; runs: the first npx, pnpx or bunx
 * of each reading with the words after it as npm exec, pnpm dlx or bun x (review 2 M1), whose words are read like
 * theirs; cut: the readings were too many. stop: names read as the command, not as a wrapper (the delete guard reads
 * xargs and the package runners npx, bunx and pnpx itself: deletion, LAUNCHERS). */
export function commandReadings(words,collect=false,{stop}={}){
 const out=[],calls=new Set(),runs=new Map(),seen=new Set(),ids=new Map();
 Object.assign(out,{calls:[],runs:[],cut:false});
 // A state is kept once (the lists in it are new nodes when they change, so they are named by an id, not joined).
 const id=a=>{if(!ids.has(a))ids.set(a,ids.size);return ids.get(a);};
 const fresh=p=>{const key=`${p.k} ${p.w} ${p.npx} ${p.ran} ${id(p.env)} ${id(p.dirs)} ${id(p.reps)}`;if(seen.has(key))return false;seen.add(key);return true;};
 const stack=[{k:0,w:null,dirs:EMPTY,env:EMPTY,npx:false,ran:false,reps:EMPTY}];
 let paths=0;
 const push=p=>{if(fresh(p))stack.push(p);};
 while(stack.length){
  if(++paths>MAX_READINGS){out.cut=true;break;}
  const p=stack.pop();
  // #2295 (CodeRabbit, carried from #2186): an assignment or a directory adds a node that shares the list before it (a
  // copy of the whole list each time took time quadratic in their number); it becomes an array only where it is given.
  const assign=v=>{if(collect&&NPM_CALL_ENV.test(v))p.env=cons(p.env,v.slice(v.indexOf('=')+1));};
  for(let first=true;;first=false){
   // a state that another reading reached already gives the same readings
   if(p.w!==null&&!first&&!fresh(p))break;
   if(p.w===null){
    while(p.k<words.length&&/^[A-Za-z_]\w*=/.test(words[p.k]))assign(words[p.k++]);
    const v=words[p.k];
    // #2186 (CodeRabbit, same kind): a wrapper named by its path (/usr/bin/npx, /usr/bin/env) is that wrapper; a shell
    // keyword is not looked up by path.
    const w=v===undefined?undefined:v.includes('/')&&!KEYWORDS.has(base(v))?base(v):v;
    if(!WRAPPERS.has(w)||stop?.has(w)){
     const cw=words.slice(p.k);
     if(p.env!==EMPTY&&(p.npx||cw.length&&base(cw[0])==='npm'&&execIndexes(cw.slice(1),NPM_FLAG).length))for(const x of listed(p.env))calls.add(x);
     const key=`${p.k} ${p.npx} ${id(p.dirs)} ${id(p.reps)}`;
     if(!seen.has(key)){seen.add(key);out.push({cw,dirs:listed(p.dirs),npx:p.npx,reps:listed(p.reps)});}
     break;
    }
    p.k++;
    if(w==='npx')p.npx=true;
    if(Object.hasOwn(RUNS_AS,w)&&!p.ran){p.ran=true;if(!runs.has(p.k))runs.set(p.k,RUNS_AS[w].concat(words.slice(p.k)));}
    // a keyword takes no option
    if(KEYWORDS.has(w))continue;
    p.w=w;
   }
   const w=p.w,spec=WRAPPER_OPTIONS[w],runner=collect&&Object.hasOwn(RUNS_AS,w);
   const o=words[p.k];
   if(o!==undefined&&w==='env'&&/^[A-Za-z_]\w*=/.test(o)){assign(o);p.k++;continue;}
   // env - is env -i
   if(o===undefined||!(o.startsWith('-')&&(o.length>1||w==='env'))){p.w=null;if(w==='timeout')p.k++;continue;}
   if(o==='--'){p.k++;p.w=null;if(w==='timeout')p.k++;continue;}
   if(runner){const c=callAt(words,p.k,w==='npx');if(c)calls.add(c[0]);}
   const [one,...others]=o==='-'?[{take:0,dirs:[]}]:optionWays(spec,o,words[p.k+1]);
   const moved=ds=>ds.reduce(cons,p.dirs);
   // #2311: the replacement strings of xargs that this way of reading the option may set
   const next=words[p.k+1],filled=x=>w==='xargs'?replacements(o,next,x.take).reduce(cons,p.reps):p.reps;
   for(const x of others)push({...p,k:p.k+1+x.take,dirs:moved(x.dirs),reps:filled(x)});
   p.k+=1+one.take;p.dirs=moved(one.dirs);p.reps=filled(one);
  }
 }
 out.calls=[...calls];out.runs=[...runs.values()];
 return out;
}

/** The listed operation of one command (its words after wrappers), or null. r: the reading (above execCalls); nested:
 * a command that npm exec and the like run (only its reading counts toward the bound). */
export function externalOperation(cw,r=reading(),nested=false){
 if(!cw.length)return null;
 let n=base(cw[0]);const rest=cw.slice(1);
 const flag=RUNNER.includes(n)?runnerFlag(n):undefined,lead=leadingPositionals(rest,flag);
 if(nested&&!spend(r,cost(cw)*(lead.length+1)))return CUT;
 // npm exec / pnpm dlx / yarn dlx run a command. #2253: npm passes the words on both sides of -- to it, and an option
 // of exec may take the next word, so each possible start is read; one listed operation asks.
 if(flag)for(const i of lead){
  if(!execWord(rest[i],flag))continue;
  const key=`${flagId(flag)}:${rest.length-i-1}`;
  if(!r.runs.has(key)){
   if(!spend(r,cost(rest,i)))return CUT;
   const args=rest.slice(i+1);let op=null;
   for(const j of leadingPositionals(args,flag)){
    if(!spend(r,cost(args))){op=CUT;break;}
    const rs=execCommand(args,j,false);
    if(rs.cut){op=CUT;break;}
    // An npx (pnpx, bunx) that it runs is read as npm exec (not a suffix of the words, so not kept by length).
    for(const s of rs.runs)if((op=externalOperation(s,r,true)))break;
    if(op)break;
    // #2186 (review M1): each reading of its wrappers (npx sudo --user root terraform apply)
    for(const {cw:c} of rs){
     if(!c.length)continue;
     if(!r.ops.has(c.length))r.ops.set(c.length,externalOperation(c,r,true));
     if((op=r.ops.get(c.length)))break;
    }
    if(op)break;
   }
   r.runs.set(key,op);
  }
  if(r.runs.get(key))return r.runs.get(key);
 }
 // #2730 G (review 004 M1): kubectl and oc read _ in an option name as - (--request_timeout 5s is --request-timeout 5s)
 const ws=KUBE_NAMES.test(n)?rest.map(kubeName):rest;
 const pos=positionals(ws,VALUE_OPTIONS.get(n));
 const [a1='',a2='']=pos;
 if(['terraform','tofu','terragrunt'].includes(n)){
  const p=n==='terragrunt'&&['run-all','run'].includes(a1)?pos.slice(1):pos;
  if(/^(?:apply|destroy|import|taint|untaint|force-unlock)$/.test(p[0]??''))return `${n} ${p[0]}`;
  if(p[0]==='state'&&/^(?:rm|mv|push|replace-provider)$/.test(p[1]??''))return `${n} state ${p[1]}`;
  return null;
 }
 if(n==='pulumi')return /^(?:up|update|destroy|import|refresh|cancel)$/.test(a1)||a1==='state'&&/^(?:delete|move|rename|edit|unprotect|upgrade)$/.test(a2)?`pulumi ${pos.slice(0,a1==='state'?2:1).join(' ')}`:null;
 if(n==='cdk')return /^(?:deploy|destroy|bootstrap|import)$/.test(a1)?`cdk ${a1}`:null;
 if(n==='sam')return /^(?:deploy|delete|sync)$/.test(a1)?`sam ${a1}`:null;
 if(n==='serverless'||n==='sls')return /^(?:deploy|remove)$/.test(a1)?`${n} ${a1}`:null;
 if(n==='aws'){
  const [svc='',op='']=pos;
  if(!svc||!op||svc==='configure'||svc==='sso'||svc==='sts'||op==='help'||AWS_LOCAL.test(op))return null;
  if(svc==='s3'){
   if(/^(?:ls|presign)$/.test(op))return null;
   if(/^(?:cp|sync)$/.test(op)&&!(pos.at(-1)??'').startsWith('s3://'))return null;
   return `aws s3 ${op}`;
  }
  if(dryRun(rest,AWS_ARG))return null;
  // Other test-* operations may invoke live integrations.
  if(svc==='events'&&op==='test-event-pattern')return null;
  return AWS_READ.test(op)?null:`aws ${svc} ${op}`;
 }
 if(n==='gcloud'||n==='az'){
  if(['config','account','auth','login','logout','components','extension','version','help'].includes(a1))return null;
  for(const v of pos){if(CLOUD_READ.test(v))return null;if(CLOUD_VERB.test(v))return `${n} ${pos.slice(0,pos.indexOf(v)+1).join(' ')}`;}
  return null;
 }
 if(n==='kubectl'||n==='oc'){
  const end=ws.indexOf('--'),opts=end<0?ws:ws.slice(0,end);
  // Options of a command running inside the pod do not make kubectl a dry run.
  if(n==='oc'&&a1==='observe'&&(end>=0&&end+1<ws.length||opts.some(v=>/^--(?:delete|names)(?:=|$)/.test(v))))return 'oc observe';
  if(dryRun(opts,KUBE_ARG)&&!(n==='oc'&&a1==='rsh'))return null;
  if(!a1||KUBE_READ.has(a1)||a1==='config')return null; // config also edits local settings.
  if(n==='oc'){
   if(OC_READ.has(a1))return null;
   if(a1==='policy'&&a2==='who-can')return null;
   if(a1==='adm'&&['top','inspect','node-logs'].includes(a2))return null;
   if(a1==='adm'&&a2==='policy'&&pos[2]==='who-can')return null;
   if(a1==='adm'&&a2==='release'&&pos[2]==='info')return null;
   if(['image','registry'].includes(a1)&&a2==='info')return null;
  }
  if(a1==='auth'&&['','can-i','whoami'].includes(a2)||a1==='plugin'&&['','list'].includes(a2))return null;
  if(a1==='rollout'&&['status','history'].includes(a2))return null;
  if(a1==='attach')return attachStdin(opts)?`${n} attach`:null;
  if(a1==='cp'||n==='oc'&&a1==='rsync'){
   const dest=pos[2];
   // A pod destination is [namespace/]pod:path. A variable can also hide that destination.
   return dest&&(dest.includes(':')||!a2.includes(':')&&/[$`]/.test(dest))?`${n} ${a1}`:null;
  }
  return `${n} ${a1}${['rollout','auth'].includes(a1)&&a2?' '+a2:''}`;
 }
 if(n==='helm'){
  if(dryRun(rest,HELM_ARG))return null;
  for(const v of pos){
   if(/^(?:install|upgrade|uninstall|delete|rollback|push|test)$/.test(v))return `helm ${v}`;
   if(/^(?:list|ls|get|status|history|show|template|lint|search|repo|dependency|dep|version|env|pull|package|plugin|registry|verify|completion|create)$/.test(v))return null;
  }
  return null;
 }
 if(n==='ansible-playbook')return rest.some(v=>v==='--check'||v==='-C'||v==='--syntax-check'||v==='--list-tasks'||v==='--list-hosts')?null:'ansible-playbook';
 // #2253: an outer option may take the next word (npm --tag next publish, docker --config /x push, gh -R o/r release
 // create), so the verb is read in each reading of the leading options; one listed verb asks. The word after it is read
 // only for a first word that needs one (yarn npm, docker image, gh release), within the bound (review 2 M2).
 if(RUNNER.includes(n)){
  if(dryRun(rest))return null;
  for(const i of lead){
   if((n==='npm'?NPM_VERB:VERB).test(rest[i]))return `${n} ${rest[i]}`;
   if(n!=='yarn'||rest[i]!=='npm')continue;
   const v=nextWords(rest,i,flag,r);if(!v)return CUT;
   const p=v.find(x=>VERB.test(x));if(p)return `${n} ${p}`;
  }
  return null;
 }
 if(n==='docker'||n==='podman'){
  for(const i of lead){
   if(rest[i]==='push')return `${n} push`;
   if(rest[i]!=='image')continue;
   const v=nextWords(rest,i,flag,r);if(!v)return CUT;
   if(v.includes('push'))return `${n} push`;
  }
  if(rest.includes('--push')||rest.some(v=>/^--output=.*push=true/.test(v)))return `${n} ${a1} --push`;
  return null;
 }
 if(n==='gh'){
  // #2822: a gh api write of a ruleset or a branch's protection (src/gh-api-write.mjs protectionWrite)
  const pw=protectionWrite(cw,{query:r.b?.query});if(pw)return pw;
  for(const i of lead){
   const second=GH_SECOND.get(rest[i]);if(!second)continue;
   const v=nextWords(rest,i,flag,r);if(!v)return CUT;
   const p=v.find(x=>second.test(x));if(p)return `gh ${rest[i]} ${p}`;
  }
  return null;
 }
 if(n==='firebase')return a1==='deploy'?'firebase deploy':null;
 if(n==='vercel')return a1==='deploy'&&rest.includes('--prod')||!a1&&rest.includes('--prod')||/^(?:remove|rm|promote|rollback)$/.test(a1)?`vercel ${a1||'--prod'}`:null;
 if(n==='netlify')return a1==='deploy'&&rest.includes('--prod')?'netlify deploy --prod':null;
 if(n==='fly'||n==='flyctl')return /^(?:deploy|destroy)$/.test(a1)||a1==='apps'&&/^(?:destroy|delete)$/.test(a2)?`${n} ${pos.slice(0,a1==='apps'?2:1).join(' ')}`:null;
 if(n==='wrangler')return /^(?:deploy|publish|delete|rollback)$/.test(a1)?`wrangler ${a1}`:null;
 return null;
}

// The simple commands of the tokens: {words: [token], redirs: [{op, heredoc?, quoted?, target?}], scope?: '('|')',
// start?, end?: the operator before and after it (#2186 review M3: a command in a pipeline or in the background runs
// in a subshell, or in zsh the last of a pipeline in the shell, so where its cd leaves the shell is not known); a
// scope has them too (re-check N1: the operator before a '(' and after a ')')}. rev2186f H1: a line break (lex drops
// comments and line continuations) with no command before it does not end a list: after &&, ||, a pipe, & or ; the next
// command keeps that operator as its start, as the shell's grammar reads it (a newline there is a line break).
export function commands(tokens){
 const out=[];let cur={words:[],redirs:[]};
 const empty=()=>!cur.words.length&&!cur.redirs.length;
 const push=sep=>{
  if(!empty()){cur.end=sep;out.push(cur);}
  else{
   if(sep!==undefined&&out.at(-1)?.scope===')'&&out.at(-1).end===undefined)out.at(-1).end=sep;
   if(sep==='\n'&&cur.start!==undefined)return;
  }
  cur={words:[],redirs:[],start:sep};
 };
 for(let k=0;k<tokens.length;k++){
  const t=tokens[k];
  if(t.t==='op'&&(t.v==='('||t.v===')')){const start=empty()?cur.start:undefined;push();out.push(t.v==='('?{scope:t.v,start}:{scope:t.v});continue;}
  if(t.t==='op'&&SEP.has(t.v)){push(t.v);continue;}
  if(t.t==='redir'){
   const r={op:t.v,fd:t.fd};
   if(t.v==='<<'||t.v==='<<-'){r.heredoc=t.heredoc??'';r.quoted=t.quotedDelim;}
   else{const n=tokens[k+1];if(n?.t==='w'){r.target=n;k++;}}
   cur.redirs.push(r);continue;
  }
  if(t.t==='w')cur.words.push(t);
 }
 push();
 return out;
}

// The directory holding .git above dir (its .git entry: a directory for a main checkout, a file for a linked worktree).
function gitRoot(dir){
 for(let d=dir;;d=P.dirname(d)){
  let st=null;try{st=fs.lstatSync(P.join(d,'.git'));}catch{/* not here */}
  if(st)return {root:d,main:st.isDirectory()};
  if(d==='/')return null;
 }
}
const hasWorktrees=root=>{try{return fs.readdirSync(P.join(root,'.git','worktrees')).length>0;}catch{return false;}};
// The ask of a git push (cw: git and its words), or null. Its context (exec-shim.mjs gitContext) is read by bound.gitRun
// (the hook's reader of the real git, given by toolDecision: (dir, globals, args) => {status, stdout}) in the directory
// the push starts in. A place not known (a directory that a variable gives, GIT_DIR or GIT_WORK_TREE, a branch switched
// earlier in the command), no reader, or a failed reading is no context: hookPushShape then reads the push by its words
// alone. A word that a variable or a substitution fills is read as written (a name that is not main; #2821: a variable
// that the text fixes is read with its value, by externalChangeDecision's reading with the values); a substitution
// that prints the current branch (git branch --show-current, git rev-parse --abbrev-ref HEAD, git symbolic-ref --short
// HEAD) is read as HEAD, whose destination the context gives. (A push that xargs or parallel appends its input to is code
// that is not read: the class 'unread', which passes here as other code not read does.)
const PUSH_WHY={
 force:'git push のforce push（`--force`・`-f`・`--force-with-lease`・`+`の付いたrefspec・`--mirror`。remoteの履歴を書き換える。作業用のbranchへ新しいcommitを足して普通にpushする）',
 default:'既定のbranchを行き先にするか消すgit push（refspecの行き先、`--delete`・`:<branch>`、または設定（push.default・upstream・remote.<name>.push）から決まる行き先が既定のbranch。作業用のbranchへpushし、PRとmergeの手順を通す）',
};
// The git commands that may change the current branch or the configuration a later push reads: every checkout,
// switch, config, remote, symbolic-ref and worktree, and a branch with an option that renames, copies or sets an
// upstream (the forms that only read them, git branch --show-current, git config --get, git remote -v, still count:
// the safe side here is the one that does not ask).
const BRANCH_WRITERS=new Set(['checkout','switch','config','remote','symbolic-ref','worktree']);
const movesBranch=(sub,args)=>BRANCH_WRITERS.has(sub)||sub==='branch'&&args.some(v=>/^-(?:[a-zA-Z]*[mMcCu]|-(?:move|copy|set-upstream-to|unset-upstream|track|no-track|edit-description))/.test(v));
const CURRENT_BRANCH=/^\$\(\s*git\s+(?:branch\s+--show-current|rev-parse\s+--abbrev-ref\s+HEAD|symbolic-ref\s+(?:(?:-q|--quiet)\s+)?--short\s+HEAD)\s*\)$/;
function pushWhy(cw,{at,tok,bound,command}){
 const current=i=>!!tok(i+1)?.expand&&CURRENT_BRANCH.test(tok(i+1).v);
 const words=cw.slice(1).map((w,i)=>current(i)?'HEAD':w);
 const g=gitCall(words);
 if(g.sub!=='push')return null;
 let context=null;
 const place=bound.switched||bound.gitPlace||GIT_PLACE.test(bound.top??command)||typeof at!=='string'||g.global.some((_,i)=>!!tok(i+1)?.expand)?null:at;
 if(place!==null&&typeof bound.gitRun==='function'){try{context=gitContext(words,(globals,args)=>bound.gitRun(place,globals,args));}catch{context=null;}}
 // #2821 (CodeRabbit): in the reading with the values only a destination that is a default branch is asked, whether or
 // not the push also forces (bound.defaultOnly), so a force push before it does not end the reading
 const row=bound.defaultOnly?hookPushShape(words,{...context??{},ignoreForce:true})==='default'?'default':null:hookPushShape(words,context);
 // a push with -u (--set-upstream, or a unique prefix such as --set, as git reads it) sets the upstream of the current
 // branch: a later push reads another configuration (a dry run, or a word git stops at, sets nothing)
 const shape=pushShape(g.rest);
 if(shape.setUpstream&&!shape.dryRun&&!shape.invalid)bound.switched=true;
 if(row)return PUSH_WHY[row];
 return null;
}
// Why a git reset --hard in dir (null: not known) is asked, or null for the session's own checkout.
function resetWhy(dir,cwd){
 if(dir===null||cwd===null)return 'git reset --hard の作業場所が静的に決まらない';
 // re-check N1: the physical places (a symbolic link to another checkout is that checkout)
 const here=gitRoot(physicalThere(cwd)),there=gitRoot(physicalThere(dir));
 if(!there)return null;
 if(!here||here.root!==there.root)return `git reset --hard を別の作業場所（${there.root}）で行う`;
 if(there.main&&hasWorktrees(there.root))return `git reset --hard を、worktreeを持つ本体のcheckout（${there.root}）で行う`;
 return null;
}

// The code that a command runs besides its own words: command and process substitutions, sh -c, eval and a shell
// reading a here-document (none below depth 3).
export const INNER_DEPTH=3;
// The command and process substitutions of a command (they run in the shell's directory, before the command), also
// those written as the target of a redirection (> >(…), < <(…), <<< "$(…)", > "$(…)").
const substitutionCode=cmd=>[...cmd.words.flatMap(w=>w.subs??[]),...cmd.redirs.flatMap(r=>r.target?.subs??[]),...cmd.redirs.filter(r=>r.heredoc!==undefined&&!r.quoted).flatMap(r=>substitutionsIn(r.heredoc))];
// The code of an output process substitution (>(…), a word or a redirection target): it reads what the command prints.
const outputCode=cmd=>new Set([...cmd.words,...cmd.redirs.map(r=>r.target).filter(Boolean)].filter(t=>t.v.startsWith('>(')).flatMap(t=>t.subs??[]));
const OUTPUT_IN={unknown:'process substitutionへ出力された内容をcodeとして読む'};
export function innerCode(cmd,cw,depth=0){
 if(depth>=INNER_DEPTH)return [];
 return nestedCode(cmd,cw);
}
// The same code at any depth (#2332: the session-naming check tests the code below the depth it reads).
const nestedCode=(cmd,cw)=>[...substitutionCode(cmd),...ownCode(cmd,cw)];
// The code of a shell or eval that the command words cw run (innerCode without the substitutions of the whole command:
// #2311, the commands that find and parallel run read it without a pass over all the words each).
export function ownCode(cmd,cw){
 const inner=[],n=cw.length?base(cw[0]):'';
 if(SHELL.test(n))inner.push(...shellCode(cw,cmd.redirs));
 // re-check N1: eval -- code (bash and zsh skip the --) is read without it too
 if(n==='eval'){inner.push(cw.slice(1).join(' '));if(cw[1]==='--'&&cw.length>2)inner.push(cw.slice(2).join(' '));}
 return inner;
}

// #2186 (review M3, re-check N1): the directory that the commands run in is followed only where it is surely known, and
// is not known (null: git reset --hard and a kept npm call ask) after anything else that may move the shell. Known: a
// literal cd or pushd (below) or an eval of code that was read, that surely runs in the shell: at the start of a command
// list (or after && while only && came before it), not in a compound command ({ }, if, loops, case, a function), not in a
// pipeline or the background. Parentheses run a subshell: the directory inside is followed the same way, and comes back
// after them. A move anywhere else, or by another command (env cd, $c, a function, source, popd, a trap), is not
// followed: the directory after it is not known, also when it does not run.
// A word or text that may move the shell (a mover, a function definition, a trap or alias, a word that expands).
// (chdir: zsh's other name of cd)
const MOVERS=new Set(['cd','chdir','pushd','popd','source','eval']);
// rev2186f M1: the shell's settings that may change how cd resolves or whether it runs (bash set -P, set -o physical,
// shopt -s cdable_vars, enable -n cd, ulimit; zsh setopt chase_links, chase_dots, auto_cd, disable cd; emulate; exec
// with only redirections may close the stream a later redirection copies). Only set with the options in SET_SAFE is known
// not to; every other one leaves the directory not known from there on (code in a trap, an eval or a function too).
const SETTINGS=new Set(['set','setopt','unsetopt','shopt','emulate','enable','disable','ulimit','exec']);
// In code that is not read as commands (eval code past the depth bound, an alias), each of these words may be such a
// setting. (eval code that holds one is read, and its commands are tested by changesCd.) A function's body: a setting
// there changes a later cd only with a cd (or another mover) in the Bash command, which FN_MOVES finds already, but zsh's
// auto_cd moves without one: setopt, unsetopt, shopt and emulate.
const MOVES=/(?<!-)\b(?:cd|chdir|pushd|popd|source|eval|function|trap|alias|set|setopt|unsetopt|shopt|emulate|enable|disable|ulimit|exec)\b|(?:^|[\s;&|(])\.(?:\s|$)|[$`()]/;
const FN_MOVES=/(?<!-)\b(?:cd|chdir|pushd|popd|source|eval|trap|alias|setopt|unsetopt|shopt|emulate)\b|(?:^|[\s;&|(])\.(?:\s|$)|[$`]/;
// rev2186f M1: trap code runs later; for DEBUG, ERR, RETURN (zsh ZERR) and signals it may run before a later cd, so any
// code there leaves the directory not known; code for EXIT runs after the commands (as before, a mover in it still does).
// args: the words after trap.
function trapMoves(args,bound){
 const a=args[0]==='--'?args.slice(1):args;
 if(a.length<2||a[0]==='-'||a[0]==='')return false;
 if(a[0].startsWith('-'))return a.length>1&&!/^-[lp]+$/.test(a[0]);
 return !a.slice(1).every(s=>/^(?:SIG)?EXIT$|^0$/i.test(s))||holds(MOVES,a[0],bound);
}
// set -e, -u, -x, -v and +, their groups, -o and +o pipefail, errexit, nounset, xtrace or verbose; -- or - and the
// positional parameters after them (or a first word that is not an option).
const SET_OPTION=/^[-+][euxv]*$/,SET_LONG=/^[-+][euxv]*o$/,SET_SAFE=new Set(['pipefail','errexit','nounset','xtrace','verbose']);
function setSafe(args,tok){
 for(let i=0;i<args.length;i++){
  const v=args[i];
  if(tok(i)?.expand)return false;
  if(v==='--'||v==='-'||!/^[-+]/.test(v))return true;
  // #2295 (carried from #2186): set -o or set +o as the last word lists the options (changes nothing)
  if(SET_LONG.test(v)&&i===args.length-1)return true;
  if(SET_LONG.test(v)){if(!SET_SAFE.has(args[++i]??'')||tok(i)?.expand)return false;continue;}
  if(!SET_OPTION.test(v)||v.length<2)return false;
 }
 return true;
}
// Whether a command (one reading of its words, cw; tok(i): the token of cw[i]) changes a setting that may change cd.
function changesCd(cw,tok){
 const n=cw.length?base(cw[0]):'';
 if(!SETTINGS.has(n))return false;
 if(n==='exec')return cw.length===1;
 return n!=='set'||!setSafe(cw.slice(1),i=>tok(i+1));
}
// The redirections of a cd that cannot fail: output to or input from the null device, and a copy of the standard output or
// error (2>&1, >&2) when the Bash command closes no stream (closed: a >&- or <&- in it; a copy of a closed one fails).
// Any other (a file that may be missing or not writable, a here-string) may stop cd from running.
const SURE_REDIR=(r,closed)=>r.target&&!r.target.expand&&(r.target.v==='/dev/null'&&['>','>>','>|','&>','&>>','<'].includes(r.op)||!closed&&r.op==='>&'&&/^[12]$/.test(r.target.v));
// The options of a shell that change nothing about cd or what runs before its code: -c, -s, -e, -u, -x, -v and their
// groups, and -o with an option of SET_SAFE. Any other (bash -P, -o physical, -O cdable_vars, -i, -l, --rcfile; zsh -w,
// -o chaselinks) may change where the code's cd goes or run code before it.
function shellOptsSafe(cw){
 for(let i=1;i<cw.length;i++){
  const v=cw[i];
  if(v==='--'||v==='-'||!/^[-+]/.test(v))return true;
  if(/^[-+][ceuxvs]*o$/.test(v)){if(!SET_SAFE.has(cw[++i]??''))return false;continue;}
  if(!/^[-+][ceuxvs]+$/.test(v))return false;
 }
 return true;
}
// rev2186f: the environment that makes a shell read code before its -c code (BASH_ENV, ENV for an interactive sh,
// $ZDOTDIR/.zshenv or $HOME/.zshenv, a login shell's profile under HOME) or start with settings (SHELLOPTS, BASHOPTS),
// set in the Bash command: in its text as written, or in a word after quote removal (env "BASH_ENV"=f), before the shell
// runs (a later one in a loop, written with quotes, is not found). An export of one without a value exports a value set
// before it (found here) or one from the environment (not read: like CDPATH there).
const STARTUP_ENV=/(?:^|[^\w$])(?:BASH_ENV|ENV|ZDOTDIR|HOME|SHELLOPTS|BASHOPTS)=/,STARTUP_WORD=/^(?:BASH_ENV|ENV|ZDOTDIR|HOME|SHELLOPTS|BASHOPTS)=/;
// A stream closed in the Bash command (>&-, 2>& -, <&"-")
const CLOSES=/[<>]&(?:\s|\\\n)*['"]?-/;
// #2295 (carried from #2186): echo and printf (without -v, which sets a variable) print their arguments and run nothing, so
// those words are data where the Bash command has the permitted form (printData, printsOnly: src/bash-writes.mjs).
// dataFrom: the index in words of the first argument when every reading of the command is a bare echo or printf (not a
// path, which may name another program) and the Bash command has that form with nothing that may run what they print
// (bound.plain: inert), else words.length.
function dataFrom(words,rds,bound){
 if(!bound.plain||rds.cut||!rds.length)return words.length;
 let k=0;
 for(const {cw} of rds){
  if(!printsOnly(cw))return words.length;
  k=Math.max(k,words.length-cw.length+1);
 }
 return k;
}
// #2295: whether re finds a text of code outside data: as written (as before) and, once found there, in the words (after
// quote removal) that are not the arguments of echo or printf, the code of their substitutions, here-documents and
// redirection targets (a comment is dropped by lex). closes: a redirection that closes a stream (>&-, <& -) counts too.
// Tested on the whole code before its commands are read, as the text was (a later setting in a loop still counts).
function liveHolds(re,code,bound,closes=false){
 if(!re.test(code))return false;
 for(const cmd of commands(lex(code))){
  if(cmd.scope)continue;
  const words=cmd.words.map(word),from=dataFrom(words,commandReadings(words[0]==='do'?words.slice(1):words),bound);
  if(words.some((v,i)=>i<from&&re.test(v))||cmd.words.some(w=>w.subs?.some(s=>re.test(s))))return true;
  for(const r of cmd.redirs){
   if(r.heredoc!==undefined&&re.test(r.heredoc)||r.target&&(re.test(r.target.v)||r.target.subs?.some(s=>re.test(s))))return true;
   if(closes&&(r.op==='>&'||r.op==='<&')&&r.target?.v.startsWith('-'))return true;
  }
 }
 return false;
}
// The start of code that such a shell runs: no directory in it is known (it is read with bound.lost)
const LOST=Symbol('lost');
const OPENERS={'{':'}',if:'fi',while:'done',until:'done',for:'done',select:'done',case:'esac'};
const CLOSERS=new Set(Object.values(OPENERS));
// A list starts after these (an operator not &&, || or a pipe; '&' ends a list run in the background).
const LIST_START=k=>k===undefined||k===';'||k==='\n'||k==='&'||k===';;';
const PIPE=k=>k==='|'||k==='|&';
// The physical path of d (of its deepest existing part; git and pwd -P see that one).
// #2295: seen (optional) gets gone, the path in the result of the shallowest part that is not there (nothing below it is
// there; null: all of it is), and there, the physical path of the part above it.
function physical(d,seen){
 if(seen)seen.gone=seen.there=null;
 try{return fs.realpathSync(d);}catch{/* not all there */}
 // A normalised absolute path is looked up from the root down to its first part that is not there (realpath fails for
 // every path below one it fails for), so a deep path is not walked up one part at a time (each step joined the rest
 // again: time quadratic in its depth). Another path is walked up as before.
 if(P.isAbsolute(d)&&P.resolve(d)===d){
  let real='/';
  for(let i=1;i<d.length;){
   let j=d.indexOf('/',i);if(j<0)j=d.length;
   try{real=fs.realpathSync(d.slice(0,j));}catch{
    if(seen){seen.gone=P.join(real,d.slice(i,j));seen.there=real;}
    return P.join(real,d.slice(i));
   }
   i=j+1;
  }
  return real;
 }
 for(let p=P.dirname(d),rest=P.basename(d);;){
  try{return P.join(fs.realpathSync(p),rest);}catch{/* not there */}
  if(p==='/')return d;
  rest=P.join(P.basename(p),rest);p=P.dirname(p);
 }
}
// #2295: physical(d) for gitRoot: the parts below seen.gone are not there and hold no .git, so the walk up starts above them.
function physicalThere(d){
 const seen={},p=physical(d,seen);
 return seen.gone!==null&&(p===seen.gone||p.startsWith(seen.gone+'/'))?seen.there:p;
}
// The directory a literal cd or pushd at words[k] moves to from run (null: not known): one operand (options -L, -P,
// --), not expanding, not a glob or braces, not ~, - or +N; relative only from a known directory (and not through CDPATH
// set in the command); an existing directory (else cd fails and the shell stays). Logical, like cd -L (bash, zsh);
// cd -P with .. is not followed.
function cdTarget(cmd,words,k,run,cdpath,src,bound,depth){
 let i=k+1,phys=false;
 for(;i<words.length&&words[i].startsWith('-')&&words[i]!=='-';i++){
  if(words[i]==='--'){i++;break;}
  if(words[i]==='-P')phys=true;else if(words[i]!=='-L')return null;
 }
 const ops=cmd.words.slice(i);
 if(ops.length!==1)return null;
 const a=ops[0],known=knownOperand(a,src,run,bound,depth),v=known??a.v;
 if(known===null&&(a.expand||a.globs?.length||!v||/^[~+-]|[*?[\]{}]/.test(v)))return null;
 const rel=!P.isAbsolute(v);
 if(rel&&(run===null||cdpath&&!/^\.\.?(?:\/|$)/.test(v)))return null;
 if(phys&&/(?:^|\/)\.\.(?:\/|$)/.test(v))return null;
 const t=P.resolve(run??'/',v);
 try{if(!fs.statSync(t).isDirectory())return null;}catch{return null;}
 // cd -P leaves the shell in the physical directory (a later cd .. goes up from there)
 return phys?physical(t):t;
}
// #2565: the operands of cd whose directory the hook knows without running anything (the forms an Agent writes every
// day), read only in the Bash command itself (depth 0: a nested shell may run with another environment, env -i, sudo):
// ~ and ~/… unquoted (bash and zsh expand them from HOME; "~/x" and \~ are literal) where HOME is absolute; $PWD and
// "$PWD" (the shell's directory: run); "$(git rev-parse --show-toplevel)" (the top of the checkout that holds run, found
// as resetWhy finds it, by .git upwards). Not known (null): where the Bash command may set the variable it reads (HOME,
// PWD, IFS for an unquoted one, GIT_*), where the environment sets GIT_DIR and the like, or where git would not give that
// top (inside .git, a .git file whose gitdir is not there, a checkout owned by another user: safe.directory).
const GIT_PLACE=/\bGIT_(?:DIR|WORK_TREE|COMMON_DIR)\b/;
const OUTSIDE_READS=(top,name)=>new RegExp(`\\b${name}\\b`).test(top.replace(new RegExp(`\\$\\{?${name}\\}?`,'g'),''));
const SPLITS=/[\s*?[\]]/;
function knownOperand(a,src,run,bound,depth){
 if(depth>0||typeof src!=='string'||typeof a.start!=='number'||typeof a.adjacent!=='number')return null;
 const raw=src.slice(a.start,a.adjacent),top=bound.top??src;
 if(/^~(?:\/|$)/.test(raw)){
  if(a.expand||raw!==a.v||/[\\'"*?[\]{}]/.test(raw)||!bound.home||OUTSIDE_READS(top,'HOME'))return null;
  return raw==='~'?bound.home:P.join(bound.home,raw.slice(2));
 }
 if(!a.expand||run===null)return null;
 const quoted=raw.startsWith('"');
 if(!quoted&&/\bIFS\b/.test(top))return null;
 if(/^(?:"\$PWD"|"\$\{PWD\}"|\$PWD|\$\{PWD\})$/.test(raw)){
  if(!pwdKnown(top)||!quoted&&SPLITS.test(run))return null;
  return run;
 }
 if(raw==='"$(git rev-parse --show-toplevel)"'||raw==='$(git rev-parse --show-toplevel)'){
  if(!topKnown(bound,top))return null;
  const root=checkoutTop(run);
  return root===null||!quoted&&SPLITS.test(root)?null:root;
 }
 return null;
}
// The rules of the places known, shared by knownOperand (where the shell is) and operandFiles (where the files named are
// looked for): a change to one form or to why it is not known is made here for both (review 010 L1).
// $PWD: the Bash command does not set PWD. The top of the checkout: neither it nor the environment sets a GIT_ variable.
const pwdKnown=top=>!OUTSIDE_READS(top,'PWD');
const topKnown=(bound,top)=>!bound.gitEnv&&!/\bGIT_[A-Z_]+/.test(top);
// What git rev-parse --show-toplevel prints in dir (null: not known): the checkout found by .git upwards, unless dir is in
// .git, the gitdir of a .git file is not there, or another user owns the checkout (git's safe.directory refuses it)
function checkoutTop(dir){
 const p=physicalThere(dir);
 if(p.split('/').includes('.git'))return null;
 const g=gitRoot(p);
 if(!g)return null;
 try{
  if(!g.main){const m=/^gitdir:\s*(.+?)\s*$/m.exec(fs.readFileSync(P.join(g.root,'.git'),'utf8'));if(!m||!fs.statSync(P.resolve(g.root,m[1])).isDirectory())return null;}
  const uid=process.getuid?.();if(uid!==undefined&&fs.statSync(g.root).uid!==uid)return null;
  return fs.realpathSync(g.root);
 }catch{return null;}
}
// #2565: whether source FILE or . FILE (one reading v, run where the shell is) leaves the shell where it is: a literal
// path with a / (a bare name is looked up in PATH first), read whole, not written or copied over before it in the Bash
// command, and code with no word that may move the shell or change how a later cd resolves (a mover, trap, alias,
// exec, a setting of changesCd, a command name that expands, CDPATH, HOME, PWD or IFS), also in its functions. A file
// that cannot be read, or that may move, leaves the directory not known (hidden), as before.
const SOURCE_MOVES=new Set(['cd','chdir','pushd','popd','source','eval','trap','alias','unalias','exec','enable','disable','setopt','unsetopt','shopt','emulate','ulimit']);
const SOURCE_RESERVED=new Set(['if','then','else','elif','fi','do','done','while','until','for','select','case','esac','{','}','!','function','time','coproc','[[',']]']);
function sourceStays(v,run,bound,src,depth){
 const i=v.cw[1]==='--'?2:1,p=v.cw[i],a=v.tok(i);
 if(depth>0||!p||!a||a.expand||a.globs?.length||!p.includes('/')||/[*?[\]{}]/.test(p))return false;
 let f;
 if(p.startsWith('~')){
  const raw=typeof a.start==='number'&&typeof a.adjacent==='number'?src.slice(a.start,a.adjacent):null;
  if(raw!==p||!p.startsWith('~/')||!bound.home||OUTSIDE_READS(bound.top??src,'HOME'))return false;
  f=P.join(bound.home,p.slice(2));
 }else if(P.isAbsolute(p))f=p;
 else if(typeof run!=='string')return false;
 else f=P.join(run,p);
 if(bound.writtenUnknown||bound.touchedAll||bound.touched?.has('*')||p.split('/').some(k=>k&&bound.touched?.has(k))||destinationHit(bound.touchDests,f,fs))return false;
 if((bound.top??src).split(P.basename(f)).length>2)return false;
 const t=localText(f,bound,new Set());
 return typeof t==='string'&&keepsPlace(t,bound.top??src);
}
// review 009 M1: what the file sets is in force for the commands after it, as if written there: a GIT_ or npm_config_
// variable (where git and npm work: GIT_DIR, GIT_WORK_TREE, npm_config_call), or a function named as a word of the
// Bash command (git(){ command git -C /other "$@"; } before git reset --hard) leaves the place not known
const FN_NAME=(list,k)=>list[k+1]?.scope==='('&&list[k+2]?.scope===')'&&list[k].words?.length?word(list[k].words.at(-1)):null;
function keepsPlace(text,top){
 let list;try{list=commands(lex(text));}catch{return false;}
 const used=new Set(top.split(/[^\w.-]+/));
 for(let k=0;k<list.length;k++){
  const cmd=list[k];
  if(!cmd.words)continue;
  const ws=cmd.words.map(word),fn=FN_NAME(list,k);
  if(fn!==null&&used.has(fn))return false;
  for(let x=0;x<ws.length-1;x++)if(ws[x]==='function'&&used.has(ws[x+1].replace(/\(\)$/,'')))return false;
  if(ws.some(w=>/\bGIT_[A-Z_]/.test(w)||/\bnpm_config_/i.test(w)))return false;
  if(ws.some(w=>SOURCE_MOVES.has(w)||/^(?:CDPATH|HOME|PWD|IFS)(?:\+?=|$)/.test(w)))return false;
  let j=0;while(j<ws.length&&(SOURCE_RESERVED.has(ws[j])||/^[A-Za-z_]\w*\+?=/.test(ws[j])))j++;
  if(j>=ws.length)continue;
  if(ws[j]==='.'||cmd.words[j].expand)return false;
  if(changesCd(ws.slice(j),x=>cmd.words[j+x]))return false;
 }
 return true;
}
// How a command moves the shell: undefined (it does not), null (it may, to a place not known) or the directory it moves
// to for sure when it runs (a known form). words: its words after the reserved words; evals: the code of eval read, to
// {dir, moved}.
function shellMove(cmd,words,off,views,evals,run,bound,cdpath,src,depth){
 // builtin cd is the shell's cd in bash and zsh; command cd is not in zsh (it runs a cd program)
 const k=words[0]==='builtin'?1:0,n=words[k];
 const tok=i=>cmd.words[off+i];
 // code that is not read here (a sourced script, eval of code that expands or is not read, a command name that expands)
 // may also define a function or a trap that moves later: nothing after it is known
 const hidden=()=>{bound.lost=true;return null;};
 // rev2186f M1: a setting that may change how a later cd resolves or whether it runs (exec with only redirections too)
 const j=words.findIndex(v=>!/^[A-Za-z_]\w*=/.test(v));
 if(views.some(v=>changesCd(v.cw,v.tok))||words[j]==='exec'&&j===words.length-1)return hidden();
 if(n==='cd'||n==='pushd'){
  // #2295 (carried from #2186): the one operand of cd is a directory (cd cd), not a mover; one in another place is
  let i=k+1;
  for(;i<words.length&&words[i].startsWith('-')&&words[i]!=='-';i++)if(words[i]==='--'){i++;break;}
  const operand=i===words.length-1?i:-1;
  if(words.some((v,x)=>x!==k&&x!==operand&&MOVERS.has(v)))return null;
  return cdTarget({words:cmd.words.slice(off)},words,k,run,cdpath,src,bound,depth);
 }
 if(n==='eval'&&words.length>k+1){
  // eval -- code (bash and zsh skip --) and eval -x (bash refuses it, zsh runs it as code): not followed
  if(words[k+1].startsWith('-')||words.slice(k+1).some((v,i)=>tok(k+1+i)?.expand))return hidden();
  const code=words.slice(k+1).join(' ');
  if(!evals.has(code))return hidden();
  const e=evals.get(code);
  if(e===undefined)return holds(MOVES,code,bound)?hidden():undefined;
  return e.moved?e.dir:undefined;
 }
 // a trap or alias with code that may move runs it later: nothing after it is known
 if(views.some(v=>v.n==='trap'&&trapMoves(v.cw.slice(1),bound)||v.n==='alias'&&holds(MOVES,v.cw.slice(1).join(' '),bound)))return hidden();
 // #2565: a sourced file read whole that cannot move the shell leaves it where it is (sourceStays)
 if(views.some(v=>v.n==='.'||v.n==='source'))return views.every(v=>(v.n==='.'||v.n==='source')&&sourceStays(v,run,bound,src,depth))?undefined:hidden();
 // #2295 (carried from #2186): a mover named in the arguments of echo or printf (printf '%s\n' cd) is data only when what
 // they print cannot be run (bound.plain: inert of printData; re-check H-new). With a pipe to another program or a file
 // it may be (echo cd X | xargs -I % sh -c '% && git reset --hard' moves in code that is read without the move), so
 // the word counts as a mover there, as before #2295.
 const from=bound.plain&&views.length&&views.every(v=>printsOnly(v.cw))?Math.max(...views.map(v=>v.pre))+1-off:words.length;
 if(words.some((v,i)=>i<from&&MOVERS.has(v))||views.some(v=>MOVERS.has(v.n)))return null;
 // a command name that expands may be cd (or eval, source)
 const m=words[j]==='builtin'||words[j]==='command'?j+1:j;
 for(const i of new Set([j,m]))if(i>=0&&i<words.length&&tok(i)?.expand&&!words[i].includes('/'))return hidden();
 return undefined;
}
// Re-check N1: the directory that a program's chdir(v) reaches from dir (env -C, sudo -D, git -C): a relative v is
// taken from the physical directory (the program does not know the shell's logical path; .. after a symbolic link
// goes up from its target).
// The directory reached from dir by the chdirs of a run (env -C a -C b …, git -C a -C b …): step(v) moves to
// P.isAbsolute(v)?P.resolve(v):P.resolve(physical(dir),v) (a relative v from a directory not known stays not known),
// lose() makes it not known, value() gives it (null: not known).
// #2295 (CodeRabbit, carried from #2186): a directory below a path that is not there (physical's gone) is its own
// physical path, and so is each path below it (physical(dir) is dir, and the step is P.resolve(dir,v)). So below it the
// walker keeps the parts after the last looked-up path in a list, and takes a relative step by the step's own text: its
// leading ..s go up that many parts, and the rest is added (a step that goes up above gone is taken from the whole path,
// as before). Each step looked up and joined the whole path again (time quadratic in the number of chdirs).
// #2295 (carried from PR #2304, 5): whether a path has a .. after a name (lnk/.., a/./../b), and the directory that chdir
// reaches from dir (a physical path) by v, resolving each name that is there before the next part (a part that is not
// there ends the walk: below it nothing is there, so the rest is taken by its text).
const WALKS=256;
const dotsAfterName=v=>{let named=false;for(const p of v.split('/')){if(p==='..'){if(named)return true;}else if(p&&p!=='.')named=true;}return false;};
function through(dir,v){
 const parts=v.split('/');let at=dir;
 for(let i=0;i<parts.length;i++){
  const p=parts[i];
  if(!p||p==='.')continue;
  if(p==='..'){at=P.dirname(at);continue;}
  const next=P.join(at,p);
  try{at=fs.realpathSync(next);}catch{return P.resolve(next,parts.slice(i+1).join('/'));}
 }
 return at;
}
function chdirs(dir){
 const seen={gone:null};
 // dir = base, then the parts; depth: the number of parts of base below gone (below gone: depth>=0; else -1)
 let base=dir,parts=[],depth=-1,walks=0;
 const value=()=>base===null||!parts.length?base:`${base}/${parts.join('/')}`;
 const set=d=>{
  base=d;parts=[];
  const g=seen.gone;
  depth=g!==null&&(d===g||d.startsWith(g+'/'))?d.slice(g.length).split('/').length-1:-1;
 };
 const near=v=>{
  const n=P.normalize(v).split('/').filter(x=>x&&x!=='.');
  let up=0;while(up<n.length&&n[up]==='..')up++;
  // (P.normalize leaves .. only at the start)
  if(up>parts.length+depth)return false;
  for(let k=0;k<up;k++){
   if(parts.length)parts.pop();
   else{base=base.slice(0,base.lastIndexOf('/'));depth--;}
  }
  for(const x of n.slice(up))parts.push(x);
  return true;
 };
 return {
  step(v){
   // #2295 (carried from PR #2304, 5): chdir resolves each name before the .. after it (lnk/.. is the parent of the link's
   // target), so such a value is walked part by part (through); other values are resolved by their text as before. Below
   // gone nothing is there (no link), so near keeps reading by the text there. Past WALKS such values in one run the
   // directory is not known (each walk looks up its parts: a long run of them took twice the time of the same run without).
   const walk=dotsAfterName(v);
   if(walk&&++walks>WALKS){base=null;parts=[];depth=-1;return;}
   if(P.isAbsolute(v))set(walk?through('/',v):P.resolve(v));
   else if(base!==null&&!(depth>=0&&near(v)))set((walk?through:P.resolve)(physical(value(),seen),v));
  },
  lose(){base=null;parts=[];depth=-1;},
  value,
 };
}
// #2186 (B): the directory that a command runs in after env -C (--chdir) dirs, from dir (null: not known).
// #2576 (CodeRabbit, review): a word the shell may expand to another name (a variable, a substitution, a glob, braces, ~)
// is a directory not known, for env -C, git -C and a launcher's directory option alike (UNKNOWN_DIR)
const UNKNOWN_DIR=/[$`*?[{]|^~/;
function chdirTo(dir,dirs){
 const w=chdirs(dir);
 for(const v of dirs)if(UNKNOWN_DIR.test(v))w.lose();else w.step(v);
 return w.value();
}
// #2186 (B, CodeRabbit): an npm option or environment variable that sets npm's workspaces (-w, -ws, -yw, --workspace,
// --workspaces and their abbreviations): npm exec then runs in each workspace (lib/commands/exec.js execWorkspaces
// `runPath: path`, npm 10.9.2 and 11.19.1), not in the shell's directory.
const NPM_WS=/^(?:-[A-Za-z]*w|--+w)/,NPM_WS_ENV=/^npm_config_workspaces?=/i;
// The directory where npm exec and the like run code (their -c, call or first word) for the command words cw (n: the name
// of cw[0]; runs: the npx, pnpx and bunx that it runs) in the directory at, or null when it is not known: npm exec and
// npx run it in the shell's directory (process.cwd(), npm 10.9.2 and 11.19.1); a workspace (an option, or set in the
// environment: ws) runs it in each workspace; an option of pnpm, yarn or bun may move it (pnpm -C, -r, --filter; yarn
// --cwd), so any option there other than -c, --call and -- makes it not known.
function execDir(cw,n,runs,words,at,ws){
 if(ws||words.some(v=>NPM_WS.test(v)||NPM_WS_ENV.test(v)))return null;
 const other=n!=='npm'&&n!=='npx'&&RUNNER.includes(n)||runs.some(s=>s[0]!=='npm');
 return other&&words.some(v=>v.length>1&&v.startsWith('-')&&v!=='--'&&!CALL.test(v))?null:at;
}
// The directory where npm runs a kept call (an npm_config_call value) for this command, or null: npm exec, npx (and npm
// x, exe) run it where they run code (execDir); another npm command (npm run, npm test) reaches it only through a
// script, which runs in the package root (npm's prefix, found upwards); an npm or npx run by the command (npm exec -- npm
// test) is read the same way. npx: an npx is one of the command's wrappers (#2186 review M2: bunx npx, sudo npx).
function npmCallDir(cw,n,runs,words,at,ws,npx){
 if(cw.slice(1).some(v=>/^np[mx]$/.test(base(v))))return null;
 const exec=n==='npx'||npx||runs.some(s=>s[0]==='npm')||n==='npm'&&execIndexes(cw.slice(1),NPM_FLAG).length>0;
 return exec?execDir(cw,n,runs,words,at,ws):null;
}
// #2311: whether the input that fills the replacement strings reps (of xargs, find, fd) may choose where a command runs:
// a string in its name or in a directory of its wrappers (env -C %); in git, in an option before the subcommand or its
// value (-C %, --git-dir=%) or in the subcommand; in find, fd and parallel, nowhere (the commands that they run are read
// as items, with these strings); in any other command (a shell's code, eval, npm exec -c), in any word. An argument of
// git after the subcommand (git reset --hard %) does not move it (review M2). Past REPS_MAX strings: held (their test
// would take time in their number times the words).
const REPS_MAX=16,ITEM_RUNNERS=new Set(['find','fd','fdfind','parallel','sem','env_parallel']);
// #2565 (review 002 M1): where a command itself runs, whatever its arguments the input fills (xargs -I{} bash ok.sh {}
// runs bash ok.sh in the shell's directory): not known only where the input may fill a directory of its wrappers
// (env -C %) or past REPS_MAX strings. The script files it runs by a literal path are resolved there (recordRuns).
const placeAt=(reps,dirs,from)=>reps.length>REPS_MAX||reps.length&&dirs.some(w=>reps.some(x=>w.includes(x)))?null:chdirTo(from,dirs);
function fedBy(reps,cw,dirs){
 if(!reps.length)return false;
 if(reps.length>REPS_MAX)return true;
 const has=w=>reps.some(x=>w.includes(x));
 if(dirs.some(has)||cw.length&&has(cw[0]))return true;
 const n=cw.length?base(cw[0]):'';
 if(ITEM_RUNNERS.has(n))return false;
 if(n!=='git')return cw.some(has);
 let k=1;
 for(;k<cw.length&&cw[k].startsWith('-');k++){
  if(has(cw[k]))return true;
  if(/^(?:-[Cc]|--(?:git-dir|work-tree|namespace|exec-path|super-prefix|config-env))$/.test(cw[k])&&has(cw[++k]??''))return true;
 }
 return k<cw.length&&has(cw[k]);
}
// #2311: the commands that find, fd and parallel run, as ranges [from, to) of their words: find -exec, -execdir, -ok and
// -okdir up to ; or {} + ({}: the path of each file; -execdir and -okdir run in the file's directory, not known: known
// false); fd (fdfind) -x, -X, --exec and --exec-batch up to ; ({}, {/}, {//}, {.}, {/.}: each holds a {; with
// --base-directory it runs elsewhere: known false; review M1); parallel (sem and env_parallel are GNU parallel too),
// its command up to ::: or :::: (any of the words after its options may start it, as an option not
// known may take the next word: leadingPositionals). Its input reaches any of them (replacement strings, appended
// arguments, and its words are joined as shell code: code), so where they run is not known. GNU parallel is not installed
// here: how it quotes its input is not read, only that the input reaches the command. Past ITEM_STARTS starts of the
// command of one parallel it is not read (cut: each start reads the words after it). The ranges of find do not overlap.
const FIND_RUNS=new Set(['-exec','-execdir','-ok','-okdir']),FD_RUNS=new Set(['-x','-X','--exec','--exec-batch']),PARALLEL_END=new Set([':::','::::',':::+','::::+']),ITEM_STARTS=16;
function itemRuns(cw){
 const n=cw.length?base(cw[0]):'',out=[];
 if(n==='find'){
  for(let i=1;i<cw.length;i++){
   if(!FIND_RUNS.has(cw[i]))continue;
   let j=i+1;
   while(j<cw.length&&cw[j]!==';'&&!(cw[j]==='+'&&cw[j-1]==='{}'))j++;
   out.push({from:i+1,to:j,known:cw[i]==='-exec'||cw[i]==='-ok',reps:['{}']});
   i=j;
  }
 }else if(n==='fd'||n==='fdfind'){
  const moved=cw.some(v=>/^--base-directory(?:=|$)/.test(v));
  for(let i=1;i<cw.length;i++){
   if(!FD_RUNS.has(cw[i]))continue;
   let j=i+1;
   while(j<cw.length&&cw[j]!==';')j++;
   out.push({from:i+1,to:j,known:!moved,reps:['{'],fd:true});
   i=j;
  }
 }else if(n==='parallel'||n==='sem'||n==='env_parallel'){
  let end=cw.findIndex((v,i)=>i>0&&PARALLEL_END.has(v));
  if(end<0)end=cw.length;
  const starts=leadingPositionals(cw.slice(1,end));
  if(starts.length>ITEM_STARTS)out.cut=true;
  // its replacement strings ({}, {.}, {/}, {1} …) hold a { (as for fd): the input fills them (M4)
  else for(const s of starts)out.push({from:s+1,to:end,known:false,reps:['{'],code:true});
 }
 return out;
}
// #2640 (step 2, PR #2679 comment 8135628623): the commands that find, fd and parallel run (and those that these run in
// turn), for a guard that reads commands without their places (the merge guard: mergeCalls), by the same itemRuns and
// commandReadings as checkExternal: [{cw, at (where cw starts in the words given), reps, par, fd, lead (the wrapper
// words before cw)}] with codes (the words that parallel joins and runs as shell code), or {cut:true} (more than
// ITEM_READS readings, or one cut).
const ITEM_READS=64;
// CodeRabbit (PR #2679): an xargs among the wrapper words before a command appends its input to it (find . -exec xargs gh
// \;); xaReps: that xargs's own replacement strings (-I), so that the {} of the find around it does not stop the append
export const isXargs=lead=>lead.some(w=>w==='xargs'||w.endsWith('/xargs'));
export function itemReadings(cw,reps=[]){
 const out=[],queue=[{cw,at:0,reps,par:false}];out.codes=[];
 for(let q=0;q<queue.length;q++){
  const v=queue[q],its=itemRuns(v.cw);
  if(its.cut)return {cut:true};
  for(const it of its){
   const seg=v.cw.slice(it.from,it.to);
   if(!seg.length)continue;
   if(it.code)out.codes.push(seg.join(' '));
   // CodeRabbit (PR #2679): the command that a launcher runs (find -exec setsid gh …) is read too, as checkExternal does
   const rs=commandReadings(seg,true);
   if(rs.cut||!launchReadings(rs)||out.length+rs.length>ITEM_READS)return {cut:true};
   for(const rd of rs){
    const lead=seg.slice(0,seg.length-rd.cw.length),ixa=isXargs(lead);
    const x={cw:rd.cw,at:v.at+it.from+lead.length,reps:[...v.reps,...it.reps,...rd.reps],par:it.code===true||v.par,fd:it.fd===true,lead,
     ...ixa?{xa:true,xaReps:rd.reps}:v.xa?{xa:true,xaReps:v.xaReps}:{}};
    out.push(x);queue.push(x);
   }
  }
 }
 return out;
}
// Code whose text is not in the Bash command: a shell, eval, source, an interpreter or a command that runs a string,
// whose code comes from a pipe or another stream (also one from outside the command: a group, a subshell or a loop with
// a redirection, exec, the pipe into the shell that runs the code), from a variable, a command or process substitution
// (<(…)), a path to a stream, or the input of xargs, find or parallel; and a command named by one of these, or run by a
// wrapper with no command after it. Such code may run a listed operation: it is found here and asks with a sign of the
// list or of code from outside (#2548: externalSign); a script file named by a literal path (bash deploy.sh, python3 x.py,
// python3 < x.py) is read from disk where it can be (#2548 A1: scriptFile). The code of an interpreter that is not a
// shell is not read as commands: written in the Bash command (-c, -e, a quoted here-document) it asks when it holds a
// sign of the list (signs), or, with a sign, when it starts a process from its arguments, input or environment.
// The programs that run code they read, in one table for the gate before lexing (RUNS_WORDS) and for unknownCode:
// SHELL (bash and the like, read by shellSource and shellCode), OTHER_SHELL (read with the same options; their literal
// code is read as sh code), INTERP (INTERP_OPTIONS) and STRING_RUNNERS (stringSource); busybox and toybox run an applet.
const OTHER_SHELL_NAMES='mksh ash yash posh lksh oksh csh tcsh fish pwsh powershell elvish xonsh';
const INTERP_NAMES='node nodejs deno bun python[\\d.]* pypy[\\d.]* perl ruby irb php lua luajit tclsh[\\d.]* wish Rscript julia osascript jshell';
const STRING_RUNNERS=new Set(['trap','watch','su','runuser','flock','script']);
const APPLETS=new Set(['busybox','toybox']);
const alt=s=>s.split(' ').join('|');
const OTHER_SHELL=new RegExp(`^(?:${alt(OTHER_SHELL_NAMES)})$`);
const INTERP=new RegExp(`^(?:${alt(INTERP_NAMES)})$`);
const UNKNOWN_CODE=n=>`実行内容が静的に決まらないcommand（${n}）`;
// #2825: unread code supplies a diagnostic, never an operation. Continue reading for a
// listed operation, a fetch reaching code, and the calls handed to the other guards.
const unsure=(b,s)=>{b.unsure??=s;};
const sure=(b,s)=>(b.sure=s,s);
// A value evaluated by an interpreter is runtime-code. Only a fetch in that code warrants a fetched-run ask.
const evaluates=(b,s)=>(b.evaluates=s,sure(b,s));
// The words that may start such code (the gate before lexing; a word with $ or ` may name the command). sudo, doas, su
// and script may run a shell that reads its standard input. fd and fdfind append the paths they find to the command
// of -x, -X (#2640 step 2: fd x -X gh).
// Code below the depth bound is tested for the words only (a $ there is common and asks only where it names a command).
const RUNS_WORDS=new RegExp(`\\b(?:eval|source|(?:ba|z|da|k)?sh|${alt(OTHER_SHELL_NAMES)}|${alt(INTERP_NAMES)}|${[...STRING_RUNNERS,...APPLETS].join('|')}|xargs|parallel|sem|env_parallel|fd|fdfind|sudo|doas)\\b|(?:^|[\\s;&|(!{])\\.\\s`);
// A pipe, an input redirection, a glob or a brace may give a command a standard input or a name that is not written in
// the Bash command (unknownCode reads them), so a command with one is read too; so is a coprocess or a named pipe (their
// input is written from outside the command), a path to a stream (a script or a file of settings read from it) and a git
// setting from the environment.
// M4: a command that may write a file and one named by a path (./x, /tmp/x) that may run it; H2: one that may write a
// file and has a command after it (;, &, a newline), which may load the file (writtenUse).
// N3: the words of a command that may write a file from outside (WRITES): a redirection, a copy or a download, a clone,
// and an operand that names a file on another host (REMOTE: a URL, host:path), which a program not in the tables may fetch
// (clones reads host:path as a fetch only of a copier or in the form user@host:path);
// the words of a remote service's program that write what it gets (gh pr checkout, aws s3 sync: OUTBOUND_WRITES).
const WRITE_WORDS='tee|curl|wget|cp|mv|install|ln|rsync|scp|ditto|dd|aria2c|axel|clone|download|checkout|pull|sync|get-object';
const REMOTE=/^(?:[a-z][\w+.-]*:\/\/|(?:[\w.-]+@)?[\w.-]+:(?![\\/])\S)/i;
const WRITES=new RegExp(`>|\\b(?:${WRITE_WORDS})\\b|\\w:\\/\\/|[\\w.-]:[\\w.~/-]`);
const RUNS_CODE=new RegExp(`${RUNS_WORDS.source}|[$\`|<*?[{]|\\b(?:coproc|mkfifo|mknod|GIT_CONFIG\\w*)\\b|--config-env|\\/(?:dev|proc)\\/(?!null\\b)|^(?=[\\s\\S]*(?:${WRITES.source}))(?=[\\s\\S]*(?:[;&\\n]|(?:^|[\\s;&|(!{])\\.{0,2}\\/))|(?:^|[\\s;&|(!{])\\.\\.?\\/`);
const MULTI_NAMES='npm|npx|pnpm|pnpx|yarn|bun|bunx|docker|podman|gh|git';
const PROGRAMS=new RegExp(`\\b(?:${TOOL_NAMES}|${MULTI_NAMES})\\b`);
const LISTED_PROGRAM=new RegExp(`^(?:${TOOL_NAMES}|${MULTI_NAMES})$`);
const TOOLS=new RegExp(`\\b(?:${TOOL_NAMES})\\b`);
// #2825: the lexer retains an uncertain name for the other guards. Also read the argv
// prefix before an ANSI-C NUL, and the actual words of an unquoted brace expansion.
// Expand before reading wrappers and building views. Keep one token per
// resulting word so options, code positions and git -C use the same indexes.
function expandedWord(t,text,budget={argv:true}){
 if(!t)return null;
 const nul=t.exps?.find(x=>x.nulAt!==undefined);
 if(nul)return [t.v.slice(0,nul.nulAt)];
 if(!t.v.includes('{')||!t.v.includes(',')||t.expand||t.start===undefined||!unquotedBrace(text.slice(t.start,t.adjacent)))return null;
 return braceWords(t.v,budget);
}
function expandCommand(cmd,text,bound){
 let tokens;
 for(const [i,t] of cmd.words.entries()){
  const budget={argv:true},values=expandedWord(t,text,budget);
  if(budget.left<0||budget.left!==undefined&&!values)bound.stopped=true;
  // Keep an uncertain directory operand uncertain. Also retain the
  // existing treatment of a brace-selected stdin reader, such as {bash,}.
  const previous=tokens?tokens.at(-1):cmd.words[i-1];
  if(!values||previous?.v==='-C'||values.length&&(SHELL.test(base(values[0]))||INTERP.test(base(values[0])))){
   tokens?.push(t);
   continue;
  }
  tokens??=cmd.words.slice(0,i);
  for(const v of values)tokens.push({...t,v,expand:false,exps:[],expanded:true});
  // An incomplete word leaves a prefix only. Never join the next operand
  // onto it as if the intervening words had disappeared.
  if(budget.left<0){cmd.words=tokens;return false;}
 }
 if(tokens)cmd.words=tokens;
 return true;
}
// The commands known to take a standard input from outside the Bash command as data only (they never run it as code),
// and the shell's builtins and file commands that do not read it. Any other command that gets such an input (a pipe, a
// stream, a group or a loop with one, exec) may run it, so it asks (unknownCode): the table says what passes, not what
// asks. sed and awk pass when scriptRuns passes, sort
// without a compress program; their script from a variable or a stream asks with or without an input (scriptWords). git
// reads its input as data (a patch, a message) when no setting runs a shell (gitSettings); what it does is in its words,
// read as before.
const DATA_CONSUMERS=new Set(('grep egrep fgrep rg ag jq yq head tail sort wc cat tac less more cut tr uniq tee diff cmp comm paste column fold fmt nl od '+
 'hexdump xxd base64 base32 sha1sum sha224sum sha256sum sha384sum sha512sum shasum md5sum md5 cksum b2sum gzip gunzip zcat bzip2 bunzip2 xz unxz zstd '+
 'iconv rev expand unexpand strings pbcopy xclip xsel wl-copy sed gsed awk gawk mawk nawk git echo printf true false : read mapfile readarray test [ '+
 'sleep wait cd pushd popd exit return break continue shift set unset export local declare typeset readonly let ls rm mv cp mkdir rmdir touch ln '+
 'chmod chown stat basename dirname realpath readlink date pwd seq').split(' '));
// sed: the script is read by its grammar (GNU and BSD): addresses (a number, first~step, $, /re/ and \cREc with the
// modifiers I and M, then , and a second one, +N or ~N, and !), then a command and its arguments (the delimiters and flags
// of s, y, a block, the text of a, i and c, the file of r, R, w and W, a label). The e command without a command and the
// e flag of s run what sed reads (runs); the command of `e command` is kept (cmds: read as shell code by extraCode), and
// so are the files that w, W and the w flag of s write. GNU sed does not read a bracket expression in a regular expression
// (the delimiter ends it there), BSD sed does: both readings are made (sedScan), and an e in either runs. A script that
// neither reading reads (bad) is taken to run what it reads.
function sedRead(t,brackets){
 const out={runs:false,bad:false,cmds:[],writes:[]},L=t.length;
 let i=0,depth=0;
 const sp=()=>{while(t[i]===' '||t[i]==='\t')i++;};
 const line=()=>{const s=i;while(i<L&&t[i]!=='\n')i++;return t.slice(s,i);};
 const label=()=>{while(i<L&&t[i]!=='\n'&&t[i]!==';')i++;};
 // a part of s or y, or a regular expression, up to its delimiter d (false: not closed on its line)
 const part=(d,re)=>{
  while(i<L){
   const c=t[i];
   if(c==='\\'){i+=2;continue;}
   if(c==='\n')return false;
   if(c===d){i++;return true;}
   if(re&&brackets&&c==='['){
    let j=i+1;
    if(t[j]==='^')j++;
    if(t[j]===']')j++;
    while(j<L&&t[j]!==']'&&t[j]!=='\n'){if(t[j]==='['&&/[.:=]/.test(t[j+1]??'')){const e=t.indexOf(t[j+1]+']',j+2);j=e<0?L:e+2;continue;}j++;}
    if(j>=L||t[j]==='\n')return false;
    i=j+1;continue;
   }
   i++;
  }
  return false;
 };
 // an address: true when one is read, false when none is there, null when it does not read
 const addr=()=>{
  const c=t[i];
  if(/\d/.test(c??'')){while(/\d/.test(t[i]??''))i++;if(t[i]==='~'){i++;while(/\d/.test(t[i]??''))i++;}return true;}
  if(c==='$'){i++;return true;}
  if(c!=='/'&&c!=='\\')return false;
  let d='/';
  if(c==='\\'){d=t[i+1];if(d===undefined||d==='\n'||d==='\\')return null;i+=2;}else i++;
  if(!part(d,true))return null;
  for(;;){sp();if(t[i]==='I'||t[i]==='M')i++;else break;}
  return true;
 };
 // after a command: blanks, then ;, a newline, }, # or the end
 const end=()=>{sp();if(i>=L||t[i]===';'||t[i]==='\n'){i++;return true;}return t[i]==='}'||t[i]==='#';};
 while(i<L&&!out.bad){
  while(i<L&&/[\s;]/.test(t[i]))i++;
  if(i>=L)break;
  const a=addr();
  if(a===null){out.bad=true;break;}
  sp();
  if(a&&t[i]===','){
   i++;sp();
   if(t[i]==='+'||t[i]==='~'){i++;if(!/\d/.test(t[i]??'')){out.bad=true;break;}while(/\d/.test(t[i]??''))i++;}
   else if(addr()!==true){out.bad=true;break;}
   sp();
  }
  while(t[i]==='!'){i++;sp();}
  const c=t[i++];
  if(c==='{'){depth++;continue;}
  if(c==='}'){if(--depth<0)out.bad=true;else if(!end())out.bad=true;continue;}
  if(c==='#'){line();continue;}
  if(c===':'){label();continue;}
  if(c==='b'||c==='t'||c==='T'||c==='v'){sp();label();continue;}
  if(c==='a'||c==='i'||c==='c'){
   sp();
   if(t[i]==='\\'){i++;if(t[i]==='\n')i++;}
   while(i<L&&t[i]!=='\n')i+=t[i]==='\\'?2:1;
   continue;
  }
  if(c==='r'||c==='R'||c==='w'||c==='W'){sp();const f=line().trim();if(!f)out.bad=true;else if(c==='w'||c==='W')out.writes.push(f);continue;}
  if(c==='e'){sp();const x=line().trim();if(x)out.cmds.push(x);else out.runs=true;continue;}
  if(c==='s'||c==='y'){
   const d=t[i];
   if(d===undefined||d==='\n'||d==='\\'){out.bad=true;break;}
   i++;
   if(!part(d,c==='s')||!part(d,false)){out.bad=true;break;}
   if(c==='s')for(;i<L;){
    const f=t[i];
    if(f==='e'){out.runs=true;i++;}
    else if(/[gpiImM\d]/.test(f))i++;
    else if(f==='w'){i++;sp();const x=line().trim();if(!x)out.bad=true;else out.writes.push(x);break;}
    else break;
   }
   if(!end())out.bad=true;
   continue;
  }
  if(c==='l'||c==='L'||c==='q'||c==='Q'){sp();while(/\d/.test(t[i]??''))i++;if(!end())out.bad=true;continue;}
  if(c!==undefined&&'=dDgGhHnNpPxzF'.includes(c)){if(!end())out.bad=true;continue;}
  out.bad=true;
 }
 if(depth)out.bad=true;
 return out;
}
const sedScan=t=>{
 const a=sedRead(t,false),b=sedRead(t,true);
 return {runs:a.runs||b.runs||a.bad&&b.bad,cmds:[...new Set([...a.cmds,...b.cmds])],writes:[...new Set([...a.writes,...b.writes])]};
};
// awk runs or writes something not known when its program holds getline, a system() whose argument is not one written
// string (system("text") is kept: its command is read as shell code by extraCode), an @include or @load at the start of
// a statement or an indirect call (@name( ), or a | (not ||: a pipe) or a > (a file) after print or printf in the same
// statement. The text is not read as awk: a ;, { or } after a print ends its statement only when an even number of quotes
// and no /, # or backslash (a string, a regular expression, a comment or an escape that may hide it) came between them;
// otherwise any later | or > counts (a form that is not clear asks).
const AWK_SYSTEM=/system\s*\(\s*"([^"\\\n]*)"\s*\)/y;
function awkSystems(t){
 const out=[];
 for(const m of t.matchAll(/\bsystem\b/g)){
  AWK_SYSTEM.lastIndex=m.index;
  const x=AWK_SYSTEM.exec(t);
  if(!x)return null;
  out.push(x[1]);
 }
 return out;
}
function awkAfterPrint(t,ch){
 const at=new Set();
 for(const m of t.matchAll(/\bprintf?\b/g))at.add(m.index);
 // the open prints by the parity of the quotes before them (a string open at a ; holds an odd number of quotes since its
 // print), each with whether a /, # or backslash came after it; held: a print whose statement may still be open
 let q=0,held=false,open=[null,null];
 for(let i=0;i<t.length;i++){
  if(at.has(i)){open[q%2]??={odd:false};continue;}
  const c=t[i];
  if(c==='|'&&t[i+1]==='|'){i++;continue;}
  if(c===ch){if(held||open[0]||open[1])return true;continue;}
  if(c==='"')q++;
  else if(c==='/'||c==='#'||c==='\\'){for(const o of open)if(o)o.odd=true;}
  else if(c===';'||c==='{'||c==='}'){
   for(let k=0;k<2;k++)if(open[k]&&(open[k].odd||q%2!==k))held=true;
   open=[null,null];
  }
 }
 return false;
}
const AWK_AT=/(?:^|[;{}\n])[ \t]*@[ \t]*(?:include|load)\b|@[ \t]*[\w:]+[ \t]*\(/;
const awkPrints=t=>awkAfterPrint(t,'>');
const awkRuns=t=>/getline/.test(t)||awkSystems(t)===null||AWK_AT.test(t)||awkAfterPrint(t,'|')||awkPrints(t);
// Whether a script word x of sed or awk runs a command that is not a written constant (with or without a standard input):
// sed by sedScan (a reading of BSD sed only, alt: it has no e), awk by awkRuns.
function scriptRuns(n,x){
 if(/^g?sed$/.test(n))return !x.alt&&sedScan(x.value).runs;
 return awkRuns(x.value);
}
// The shell commands written in a script word of sed (e command) or awk (system("text")).
function scriptCommands(n,x){
 if(/^g?sed$/.test(n))return x.alt?[]:sedScan(x.value).cmds;
 return awkSystems(x.value)??[];
}
// The files that a sed or awk script writes (sed w and W and the w flag of s; '*' for awk with print or printf before a
// >, whose names are not read). The standard streams are not files.
const streamDevice=x=>/^\/dev\/(?:stdout|stderr|fd\/[12])$/.test(x);
function scriptWrites(n,t){
 const out=/^g?sed$/.test(n)?sedScan(t).writes:awkPrints(t)?['*']:[];
 return out.filter(x=>!streamDevice(x));
}
// The options of sed and awk (GNU, BSD, gawk, mawk) by their kinds: code, the value is the program; file, a script file;
// value, a value that is not code; suffix, the suffix of sed -i (BSD sed takes it from the next word when not glued). A
// long name is also read from a prefix of it. An option that is not known takes no value.
const SCRIPT_OPTIONS={
 sed:{short:{e:'code',f:'file',l:'value',i:'suffix',I:'suffix'},long:{expression:'code',file:'file','line-length':'value'}},
 awk:{short:{e:'code',f:'file',E:'file',i:'file',l:'file',v:'value',F:'value',W:'value'},
  long:{source:'code',file:'file',exec:'file',include:'file',load:'file',assign:'value','field-separator':'value'}},
};
// The words of a sed or awk command that give its script: [{i, file, value}] (i: the word; value: the code or the path,
// also the part after = or after the option letter in the same word; file: a path to a script). Without -e, -f and the
// like, the first word after the options is the program. sed -i alone is read both ways (GNU: no value; BSD: the next
// word is its suffix), so the script of either is returned. GNU sed reads an option after the operands too (up to --), so
// an -e or -f there gives a script, and the first operand is then a file to GNU sed and the script only to BSD sed. A
// script that only BSD sed reads (which has no e command) is marked alt. A reading is kept by its place, whether a script
// was given and whether an operand was read (seen): one that reaches the same state again reads on as before, so the
// words are read in linear time. The other reading of -i is kept in a list (todo), not in a call (a long run of -i does
// not deepen the stack).
function scriptWords(n,cw){
 const sed=/^g?sed$/.test(n),spec=SCRIPT_OPTIONS[sed?'sed':'awk'],out=[],seen=new Set(),todo=[[1,false,false]];
 const scan=(i,given,bsd)=>{
  let operand=null;
  for(;i<cw.length;i++){
   const key=`${i} ${given} ${bsd} ${operand!==null}`;
   if(seen.has(key))return;
   seen.add(key);
   const v=cw[i];
   if(v==='--'){i++;break;}
   if(!v.startsWith('-')||v==='-'){
    // GNU sed reads on after an operand; BSD sed (and awk) stop at it
    if(!sed||bsd)break;
    if(operand===null){operand={i,file:false,value:v,alt:given};if(!given)out.push(operand);}
    continue;
   }
   const before=given;
   if(v.startsWith('--')){
    const e=v.indexOf('='),name=e<0?v.slice(2):v.slice(2,e);
    const kinds=name?Object.keys(spec.long).filter(x=>x.startsWith(name)).map(x=>spec.long[x]):[];
    const kind=['code','file','value'].find(k=>kinds.includes(k));
    if(kind==='code'||kind==='file'){given=true;if(e>=0)out.push({i,file:kind==='file',value:v.slice(e+1)});else if(++i<cw.length)out.push({i,file:kind==='file',value:cw[i]});}
    else if(kind==='value'&&e<0)i++;
    if(operand&&given&&!before)operand.alt=true;
    continue;
   }
   let took=false;
   for(let j=1;j<v.length&&!took;j++){
    const kind=spec.short[v[j]];
    if(kind===undefined)continue;
    took=true;
    const glued=j+1<v.length?v.slice(j+1):undefined;
    if(kind==='suffix'){if(glued===undefined&&i+1<cw.length&&operand===null)todo.push([i+2,given,true]);break;}
    // mawk -W exec file: the next word is the script
    if(v[j]==='W'&&/^e/.test(glued??cw[i+1]??'')){given=true;i+=glued===undefined?2:1;if(i<cw.length)out.push({i,file:true,value:cw[i]});break;}
    if(kind==='value'){if(glued===undefined)i++;break;}
    given=true;
    if(glued!==undefined)out.push({i,file:kind==='file',value:glued});
    else if(++i<cw.length)out.push({i,file:kind==='file',value:cw[i]});
   }
   // an -e or -f after the operand of GNU sed: that operand is a file there (the script of BSD sed only)
   if(operand&&given&&!before)operand.alt=true;
  }
  if(!given&&operand===null&&i<cw.length)out.push({i,file:false,value:cw[i],alt:bsd});
 };
 while(todo.length)scan(...todo.pop());
 for(const x of out)if(x.alt===false)delete x.alt;
 return out;
}
// Whether the command cw (one reading; filled: its word i is filled by a variable or the input) only reads its standard
// input as data (DATA_CONSUMERS with the conditions above). fns: the functions and aliases defined in the Bash command
// (a function named grep runs its body).
// Archives and patches read from the standard input as data (tar without a program it runs: -I, -F, --to-command,
// --use-compress-program, --checkpoint-action and the like, also as a prefix of the long name; patch; pv). They are not
// data commands for their operands (the files they unpack are written files).
const STDIN_DATA=new Set(['tar','gtar','bsdtar','patch','gpatch','pv']),UNPACKS=/^(?:g|bsd)?tar$|^g?patch$/;
const TAR_RUNS=['to-command','use-compress-program','checkpoint-action','info-script','new-volume-script','rsh-command','rmt-command'];
const tarRuns=cw=>cw.some((v,i)=>{
 if(v==='--')return false;
 if(v.startsWith('--')){const name=v.slice(2).split('=')[0];return name.length>0&&TAR_RUNS.some(x=>x.startsWith(name)||name.startsWith(x));}
 // the letters of a short option group (also the first word without -: tar xIf)
 return (v.startsWith('-')||i===1)&&/[IF]/.test(v);
});
// The words of tar that are the value of the option before them (-f, -C and the like, also the last letter of a short
// group or of the first word without -), not an option. A word from a variable or the input elsewhere may be any option
// (also one that runs a program), and so may TAR_OPTIONS set in the Bash command (text).
const TAR_VALUE_LONG=/^--(?:file|directory|files-from|exclude-from|exclude|strip-components|transform|xform|owner|group|mode|mtime|label|suffix)$/;
const tarValue=(cw,i)=>{const p=cw[i-1]??'';return TAR_VALUE_LONG.test(p)||(i===2&&!p.startsWith('-')||/^-[^-]/.test(p))&&/[fCTXbgKNVHL]$/.test(p);};
const tarFilled=(cw,filled,facts)=>facts?.tarOptions!==false||cw.some((v,i)=>i>0&&filled(i)&&!tarValue(cw,i));
function consumes(cw,filled,fns,facts){
 const n=base(cw[0]);
 if(fns?.has(cw[0]))return false;
 if(STDIN_DATA.has(n))return !/tar$/.test(n)||!tarRuns(cw)&&!tarFilled(cw,filled,facts);
 if(!DATA_CONSUMERS.has(n))return false;
 // a script file named by a literal path is not read (a stream or a variable asks: unknownCode); GNU sed reads an option
 // anywhere, so a word of sed from a variable or the input may be one
 if(/^g?sed$/.test(n)&&cw.some((v,i)=>i>0&&filled(i)))return false;
 if(/^g?sed$|awk$/.test(n))return scriptWords(n,cw).every(s=>s.file||!filled(s.i)&&!scriptRuns(n,s));
 if(n==='sort')return !cw.some(v=>/^--compress(?:-p(?:r(?:o(?:g(?:r(?:a(?:m)?)?)?)?)?)?)?(?:=|$)/.test(v));
 return true;
}
// A program that may run the words after it as a command (a wrapper or a runner not in WRAPPERS: setsid, stdbuf,
// caffeinate, ionice, chrt, taskset, unbuffer, ssh, uv run, mise exec …): the first of its arguments that names a shell,
// an interpreter, a command that runs a string, a wrapper or a listed program is read as the command it starts (also its
// arguments). The programs whose words are read otherwise (themselves such a command, the listed programs, the data
// commands, echo) and the commands that name a program without running it are not.
const NAMES_ONLY=new Set(['which','type','whence','hash','man','info','help','where','whereis','apropos','command']);
const launches=w=>{const b=base(w);return SHELL.test(b)||OTHER_SHELL.test(b)||INTERP.test(b)||STRING_RUNNERS.has(b)||APPLETS.has(b)||LISTED_PROGRAM.test(b)||
 ITEM_RUNNERS.has(b)||b==='eval'||b==='source'||b==='xargs'||WRAPPERS.has(b)&&!KEYWORDS.has(b)&&b!=='-';};
// H2: the programs known to start a command from their arguments, as a table of where it starts: sub, the subcommand
// that starts it (uv run, mise exec; also after other subcommand words: uv tool run); skip, the operands before it (ssh
// host, chroot dir, chrt priority, taskset mask); join, the words are joined and run as shell code (ssh, sg); place, where
// the command runs when it is not surely the shell's directory (below); value, its options that take a value (N4: strace
// -p "$pid" is not a command), known: every other option takes none, flag: options known to take none (the others may take
// the next word); code: its options whose value it runs as shell code (npm exec -c, --call). Any word after
// their options may start it (an option not known may take the next word or not; a -- also ends the options), so each is
// read as the command.
const UV_VALUE=/^(?:-[pw]|--(?:python|with|with-requirements|with-editable|project|directory|package|extra|group|env-file|index|index-url|extra-index-url|find-links|from|cache-dir|config-file|exclude-newer|python-preference))$/;
// mise (and rtx, its former name) exec: the options that take a value (mise exec --help, mise --help: -C/--cd DIR, -E/--env
// ENV, -j/--jobs N, -c/--command CODE, read as shell code by codeOptions, the sandbox options), before exec or after it;
// its operands before -- are tools (node@24), and the command is after -- (tools: only the word after -- starts it where
// every word before the -- is read whole; otherwise each operand is still read as one: launchStarts)
const MISE={sub:/^(?:exec|x)$/,tools:true,dir:/^(?:-C|--cd)$/,dirGlued:/^(?:--cd=|-C)(.+)$/s,value:/^(?:-[CEjc]|--(?:cd|env|jobs|command|allow-env|allow-net|allow-read|allow-write|allow-unix|secrets))$/};
// place (#2690, checked against each launcher's documentation, 2026-12-28): the launchers whose documentation says
// that they run the command where the shell is (the process wrappers: setsid(1), stdbuf(1), caffeinate(8), unbuffer(1),
// unshare(1) without --wd/--root, proxychains, torsocks, tsocks, ltrace(1), valgrind(1), strace(1), xvfb-run(1),
// dbus-run-session(1), setpriv(1), catchsegv, entr(1), chpst(8) without -/, ionice(1), prlimit(1), numactl(8), chrt(1),
// taskset(1), sg(1); the runners whose own directory option is the only move: uv run --directory, conda run --cwd,
// poetry run -C, mise exec --cd; and op run, doppler run, uvx, pipenv run, dotenvx run, pipx run, bundle exec, asdf exec,
// aws-vault exec, which load an environment only) are read in the shell's directory. place 'root': the command runs under
// another root, on another host or as another user, where an absolute path is not the same file either: chroot(8) and
// nsenter(1) (another root or mount namespace), ssh(1) (another host), systemd-run(1) (a unit, in / by default), pkexec(1)
// (polkit changes into the target user's home), firejail (a sandbox of its own filesystem view); the delete guard does not
// read a deletion behind them. place 'cwd': on this host and root, in a directory that is not surely the shell's: the
// documentation does not say, or names the project or workspace root, and differs between versions (pnpm exec: "in scope
// of a project"; pixi run: tasks run "from the Pixi workspace root"; hatch run, pdm run, rye run, devbox run, direnv exec
// DIR, bun exec and bun x; yarn exec, dlx and x: Berry and classic differ, and yarn workspaces foreach exec runs in each
// workspace; npm exec and npx: --prefix and -w/--workspaces move them), so the delete guard reads an absolute target as
// written and refuses a relative one (the same rule for each of them, not a table of directories per version). runner:
// npm, npx, bunx and pnpx, which the external-change guard reads with its own grammar of the package runners (RUNS_AS,
// execCommand), so it does not read them here (launcher(n), launchStarts(cw, reps, {runners})).
// npm exec and npx: the options that take a value (npm's definitions: -w/--workspace, -C/--prefix, --registry, --otp, --tag,
// -p/--package, -c/--call) and a few that take none (-ws, --workspaces, -y/--yes, --include-workspace-root, -s/-q); any
// other option may take the next word (npm reads abbreviations and --no-<name>), so it is not read whole.
const NPM_LAUNCH={place:'cwd',runner:true,value:/^(?:-[wCpc]|--(?:workspace|prefix|registry|otp|tag|package|call))$/,
 flag:/^(?:-ws|-[ysq]|--(?:workspaces|yes|include-workspace-root|silent|quiet))$/,code:/^(?:-c|--call)$/};
// flock(1) (util-linux): flock [options] file|dir command [arguments], or flock [options] file|dir -c|--command code; it
// runs the command where the shell is, after it takes the lock (skip: the lock file). Its options (flock --help:
// -s -e -x -n -u -o -F --verbose take no value; -w/--timeout/--wait and -E/--conflict-exit-code take one) are all known:
// an unknown one makes flock fail, so nothing runs. -c/--command after the lock file runs its value as shell code (code;
// also read before the file, where flock refuses it: the refusing side).
const FLOCK={skip:1,value:/^(?:-[wEc]|--(?:timeout|wait|conflict-exit-code|command))$/,code:/^(?:-c|--command)$/,
 flag:/^(?:-[sexnouFhV]+|-[sexnouF]+[wE]|-[sexnouF]*[wE]\d+(?:\.\d+)?|--(?:shared|exclusive|unlock|nonblock|nb|close|no-fork|verbose|help|version))$/};
const LAUNCHERS=new Map([
 ...'setsid stdbuf caffeinate unbuffer unshare proxychains proxychains4 torsocks tsocks ltrace valgrind xvfb-run dbus-run-session setpriv catchsegv entr chpst'.split(' ').map(n=>[n,{}]),
 ['pkexec',{place:'root'}],
 ['ionice',{value:/^(?:-[cnpPu]|--(?:class|classdata|pid|pgid|uid))$/}],
 ['systemd-run',{place:'root',value:/^(?:-[upEHM]|--(?:unit|property|description|slice|uid|gid|nice|working-directory|setenv|host|machine|service-type|on-active|on-boot|on-startup|on-unit-active|on-unit-inactive|on-calendar|timer-property|path-property|socket-property))$/}],
 ['prlimit',{value:/^(?:-[po]|--(?:pid|output))$/}],
 ['numactl',{value:/^(?:-[NmCpiP]|--(?:cpunodebind|membind|physcpubind|preferred|interleave|preferred-many))$/}],
 // firejail takes the values of its options after = only (--profile=x), so an option alone takes no value
 ['firejail',{place:'root',value:/^-(?!)/}],
 ['op',{sub:/^run$/,value:/^(?:--(?:env-file|environment|account|config|session|encoding|format|cache))$/}],
 ['doppler',{sub:/^run$/,value:/^(?:-[pc]|--(?:project|config|token|scope|configuration|api-host|fallback|mount|mount-format|mount-template|name-transformer|command))$/}],
 ['strace',{value:/^(?:-[abeEIoOpPsSuUX]|--(?:attach|output|trace|signal|string-limit|user|env|absolute-timestamps|summary-sort))$/}],
 ['nsenter',{place:'root',value:/^(?:-[tSG]|--(?:target|setuid|setgid))$/}],['uvx',{value:UV_VALUE}],
 ...'chrt taskset'.split(' ').map(n=>[n,{skip:1}]),['chroot',{skip:1,place:'root'}],['sg',{skip:1,join:true}],
 // ssh: its options that take a value (OpenSSH ssh(1)); every other option takes none
 ['ssh',{skip:1,join:true,place:'root',value:/^-[BbcDEeFIiJLlmOoPpQRSWw]$/,known:true}],
 ['uv',{sub:/^run$/,value:UV_VALUE,dir:/^--directory$/,dirGlued:/^--directory=(.+)$/s}],
 ...'conda mamba micromamba'.split(' ').map(n=>[n,{sub:/^run$/,value:/^(?:-[np]|--(?:name|prefix|cwd))$/,dir:/^--cwd$/,dirGlued:/^--cwd=(.+)$/s}]),
 ['poetry',{sub:/^run$/,dir:/^(?:-C|--directory)$/,dirGlued:/^(?:--directory=|-C)(.+)$/s}],
 ...'pipenv dotenvx pipx'.split(' ').map(n=>[n,{sub:/^run$/}]),...'pdm rye hatch devbox'.split(' ').map(n=>[n,{sub:/^run$/,place:'cwd'}]),
 ['pixi',{sub:/^(?:run|exec)$/,place:'cwd',value:/^(?:-e|--(?:environment|manifest-path))$/}],['bundle',{sub:/^exec$/}],['mise',MISE],['rtx',MISE],['asdf',{sub:/^exec$/}],
 ['direnv',{sub:/^exec$/,skip:1,place:'cwd'}],['aws-vault',{sub:/^exec$/,skip:1}],['pnpm',{sub:/^(?:exec|dlx|x)$/,place:'cwd',dir:/^(?:-C|--dir)$/,dirGlued:/^(?:--dir=|-C)(.+)$/s}],
 ...'yarn bun'.split(' ').map(n=>[n,{sub:/^(?:exec|dlx|x)$/,place:'cwd',dir:/^--cwd$/,dirGlued:/^--cwd=(.+)$/s}]),
 ['npm',{...NPM_LAUNCH,sub:/^(?:exec|exe|x)$/}],['npx',NPM_LAUNCH],['bunx',{place:'cwd',runner:true,value:/^(?:-p|--package)$/}],
 ['pnpx',{place:'cwd',runner:true,value:/^--package$/}],['flock',FLOCK],
]);
// The entry of LAUNCHERS for the program n, for this guard (runners: also npm, npx, bunx and pnpx, which it reads with its
// own grammar of the package runners).
const launcher=(n,runners=false)=>{const spec=LAUNCHERS.get(n);return spec&&(runners||!spec.runner)?spec:undefined;};
// Where the launcher cw[0] (LAUNCHERS, runners included) runs its command, for the delete guard: {place: 'root', 'cwd' or
// null (the shell's directory, or its directory option), label: its name and subcommand as a refusal names it (pnpm
// exec)}; null for a program that is not a launcher.
export function launchPlace(cw){
 const n=base(cw[0]??''),spec=launcher(n,true);
 if(!spec)return null;
 const sub=spec.sub?cw.slice(1).find(w=>spec.sub.test(w)):undefined;
 return {place:spec.place??null,label:sub===undefined?n:`${n} ${sub}`};
}
// The values of the options before cw[k] that the launcher cw[0] runs as shell code: those that codeOptions reads as shell
// code (mise exec -c, doppler run --command) and the launcher's own code options (npm exec -c, --call).
export function launchCodes(cw,k){
 const n=base(cw[0]??''),spec=launcher(n,true),head=cw.slice(0,k),out=codeOptions(n,head).filter(o=>o.shell).map(o=>o.v);
 if(spec?.code)for(let i=1;i<head.length;i++){
  const v=head[i],e=v.indexOf('=');
  if(v==='--')break;
  if(spec.code.test(v)&&i+1<head.length)out.push(head[++i]);
  else if(e>0&&spec.code.test(v.slice(0,e)))out.push(v.slice(e+1));
  else if(spec.value?.test(v))i++;
 }
 return [...new Set(out)];
}
const SUB_DEPTH=3;
// N2: the command that a program not in WRAPPERS starts from its arguments (launchAt) is added to rds (the readings of
// commandReadings) as another reading, with its own wrappers and the directory that the launcher's option moves it to
// (#2576 review H1: mise exec --cd d -- git reset --hard); also for the commands that find, fd and parallel run (CodeRabbit).
// false: too many to read
export function launchReadings(rds){
 for(let q=0;q<rds.length;q++){
  const rd=rds[q],ks=launchAt(rd.cw,rd.reps);
  if(ks===CUT_STARTS)return false;
  for(const k of ks){
   if(rds.length>=MAX_READINGS)return false;
   const sub=commandReadings(rd.cw.slice(k),true);
   if(sub.cut)return false;
   rds.calls.push(...sub.calls);rds.runs.push(...sub.runs);
   const moved=launchDirs(rd.cw,k);
   for(const x of sub)rds.push({...x,dirs:[...rd.dirs,...moved,...x.dirs],reps:[...rd.reps,...x.reps],npx:rd.npx||x.npx});
  }
 }
 return true;
}
// The indexes in cw where a launcher (LAUNCHERS) may start its command: {starts, join, plain} (cut: too many; null: cw is
// not a launcher, or its subcommand is not one that starts a command; plain(to): the words cw[1..to) are read whole). The
// delete guard (src/delete-guard.mjs) reads a launcher with this grammar and launchDirs, not with a list of its own.
// reps: the replacement strings that an xargs before it fills with its input (commandReadings). runners: the package
// runners too (launcher); one: whether the word cw[j] is surely one word as the shell gives it (the delete guard reads
// the lexed word: a quoted "$D" or 'rm -rf x'), so that it is read whole as the value of an option ("$D" of mise exec --cd).
export function launchStarts(cw,reps=[],{runners=false,one=()=>false}={}){
 // #2669: whether the words cw[1..to) are read whole: each one a literal (as the shell gives it as written: no expansion,
 // glob, brace or ~ that could become an option such as -c, or more words) and an operand, a known option with a literal
 // value, or --name=value of a known one (an option not known, or a bundle of letters, may take the next word)
 // (CodeRabbit: a word that holds a replacement string of xargs is filled with its input, so it is not a literal)
 const literal=w=>/^[\w@%+=:,./-]+$/.test(w??'')&&!reps.some(r=>r&&w.includes(r));
 const plain=to=>{
  for(let j=1;j<to;j++){
   const w=cw[j];
   if(!literal(w))return false;
   // a directory option (spec.dir: pnpm -C d, yarn --cwd d) takes a value too; the directory is read by launchDirs
   if(spec.value?.test(w)||spec.dir?.test(w)){if(!(literal(cw[++j])||one(j))||j>=to)return false;continue;}
   if(w.startsWith('-')&&!(spec.known||spec.flag?.test(w)||spec.dirGlued?.test(w)||w.includes('=')&&spec.value?.test(w.slice(0,w.indexOf('=')))))return false;
  }
  return true;
 };
 const spec=cw.length?launcher(base(cw[0]),runners):undefined;
 if(!spec)return null;
 // the operands after the word at k: its leading positionals, and the word after the first --
 // last: k is the word after which the command comes (not a search of the subcommand: uv tool run, mise -C d exec)
 const after=(k,last=false)=>{
  if(spec.value){
   // the value of an option that takes one is skipped; an option not known (unless all are known) may take the next word
   // or not (amb: that word is read both as the command and as its value)
   // #2669: tools (mise exec [FLAGS] [TOOL@VERSION]… -- COMMAND): the operands before -- are tools, not commands; where
   // every word before the -- (the launcher's own options and its subcommand included) is read whole (plain), the
   // command starts after the -- only. Otherwise (no --, an option not known, a word not literal) each operand is still
   // read as one (the grammar is not read).
   const out=[];let amb=false;
   for(let i=k+1;i<cw.length;i++){
    const w=cw[i];
    if(w==='--'){if(i+1<cw.length){if(spec.tools&&last&&plain(i)&&literal(w))return [i+1];out.push(i+1);}break;}
    if(spec.value.test(w)){i++;amb=false;continue;}
    // bundled short options (mise exec -qC d): the first letter that takes a value takes the rest of the word, or the
    // next word when it is the last letter
    const lt=/^-([A-Za-z]{2,})$/.exec(w)?.[1],vj=lt?[...lt].findIndex(c=>spec.value.test(`-${c}`)):-1;
    if(vj>=0){if(vj===lt.length-1)i++;amb=false;continue;}
    if(w.length>1&&w.startsWith('-')){amb=!spec.known&&!spec.flag?.test(w)&&!w.includes('=');continue;}
    out.push(i);
    if(!amb&&!spec.tools)break;
    amb=false;
   }
   return out;
  }
  const a=cw.slice(k+1),out=new Set(leadingPositionals(a).map(j=>k+1+j)),d=a.indexOf('--');if(d>=0&&k+2+d<cw.length)out.add(k+2+d);return [...out];
 };
 let at=[0];
 if(spec.sub){
  // the subcommand that starts it, also after other subcommand words (uv tool run, at most SUB_DEPTH words)
  let i,from=[0];
  for(let d=0;d<SUB_DEPTH&&i===undefined&&from.length;d++){
   const next=[];
   for(const f of from)for(const j of after(f)){if(spec.sub.test(cw[j]))i??=j;else if(/^[\w.@-]+$/.test(cw[j]))next.push(j);}
   from=next.slice(0,ITEM_STARTS);
  }
  if(i===undefined)return null;
  at=[i];
 }
 for(let s=0;s<=(spec.skip??0);s++){
  const next=new Set();
  for(const k of at)for(const j of after(k,s===(spec.skip??0)))next.add(j);
  if(next.size>ITEM_STARTS)return {starts:[],join:false,cut:true};
  at=[...next];
 }
 return {starts:at,join:spec.join===true,plain};
}
// The indexes in cw where the command that it starts begins: a launcher's starts (not for join: that is code), else the
// first word that names such a program. CUT_STARTS: too many to read.
const CUT_STARTS=Object.freeze([-1]);
// The directories that a launcher's options (dir: mise exec --cd, uv run --directory, conda run --cwd, pnpm -C, yarn and
// bun --cwd, poetry -C) run the command
// that starts at k in, in order ('$': a word with an expansion, a glob, braces or ~, or no word after the option). A short option among
// others (mise exec -qC d, pnpm -rC d): its value is the rest of the word or the next word; after a letter that the
// launcher's table of options with a value (spec.value) names, the directory is not known ('$'). Other letters are read
// as taking no value (a launcher without such a table: every letter): if one did take the C, the command would run in
// the shell's own folder, where the hook reads it anyway
const LETTERS=[...'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz'];
export function launchDirs(cw,k){
 const spec=launcher(base(cw[0])),out=[];
 if(!spec?.dir)return out;
 const dirLetters=LETTERS.filter(c=>spec.dir.test(`-${c}`));
 for(let i=1;i<k;i++){
  const w=cw[i];
  if(w==='--')break;
  if(spec.dir.test(w)){out.push(cw[i+1]??'$');i++;continue;}
  const m=spec.dirGlued.exec(w);
  if(m){out.push(m[1]);continue;}
  const b=/^-([A-Za-z]+)/.exec(w),j=b?[...b[1]].findIndex(c=>dirLetters.includes(c)):-1;
  if(j>0){
   const rest=w.slice(j+2),plain=[...b[1].slice(0,j)].every(c=>!spec.value?.test(`-${c}`));
   if(!plain){out.push('$');continue;}
   if(rest)out.push(rest);else{out.push(cw[i+1]??'$');i++;}
   continue;
  }
  if(spec.value?.test(w))i++;
 }
 return out.map(d=>UNKNOWN_DIR.test(d)?'$':d);
}
// The start of the command that a launcher (LAUNCHERS) runs as it is written, where the shell is (for the commit guard:
// mise exec -- git commit is read as git commit), read from the same grammar, or null. Only the plain form of the
// launchers in AS_WRITTEN is read: the launcher's name, its subcommand there, the tools of mise exec before --, and an
// optional -- before the command. AS_WRITTEN is kept to the launchers whose run of the program named on PATH, in the
// shell's directory, is needed and known; any other is not read (uv run, which may lock and sync the project and
// write uv.lock before it runs the command; one that looks the name up as a task or script of
// the project first: pixi run, pdm run, pipenv run, poetry run; runs a package of that name: uvx, pnpm dlx, pixi exec;
// runs its words as shell code: ssh, bun exec; runs elsewhere or with an environment it loads: chroot, systemd-run,
// op run), nor is any option of the launcher (it may load an environment from a file: uv run --env-file; move the
// command: mise exec --cd; or take the next word), nor another word (uv tool run). What the project's own settings
// files put on PATH or in the environment (mise.toml [env] and _.path) is not
// read, as for a git without a launcher under direnv.
// setsid and stdbuf only start the program in a new session or with other buffers, in the same directory and environment
// flock only takes a lock before it starts the program in the same directory and environment: its options (all known,
// none of them moves the command or loads an environment) and its lock file are read too
const AS_WRITTEN=new Set(['mise exec','mise x','setsid','stdbuf','flock']);
// The words before the command of an AS_WRITTEN launcher that takes operands (flock): its options, their values and spec.skip
// operands; false where they are not exactly so
const asWrittenOperands=(spec,before)=>{
 let n=0;
 for(let i=0;i<before.length;i++){
  const w=before[i];
  const e=w.indexOf('=');
  if(spec.code?.test(e>0?w.slice(0,e):w))return false;
  if(e>0){if(!spec.value?.test(w.slice(0,e)))return false;continue;}
  if(spec.value?.test(w)){i++;continue;}
  if(/^-[A-Za-z]+$/.test(w)&&[...w.slice(1)].some((c,j,a)=>j===a.length-1&&spec.value?.test(`-${c}`))){i++;continue;}
  if(w.startsWith('-')){if(!spec.flag?.test(w))return false;continue;}
  n++;
 }
 return n===spec.skip;
};
// The one option of a launcher in AS_WRITTEN that is read: setsid's -w (--wait) only makes it wait for the program.
// util-linux setsid without it forks when it is a process group's leader (a shell with job control on: set -m, an rc or
// BASH_ENV that turns it on, the shell's own last command) and exits 0 at once, without the program's end or exit status.
// waits (the commit chain): only a launcher that waits for the program's end and returns its exit status is read, so an
// && after it runs after the program, and only when it succeeded: setsid with -w, stdbuf and mise exec (they exec it or
// wait for it; flock waits for the program and returns its exit status). The -w is read only there (the chain); a
// separate commit reads the option-less forms only.
const WAIT_OPTIONS={setsid:new Set(['-w','--wait'])};
// The options of a launcher read as written that, in the chain, make it end without the program's exit status: flock's
// -E (--conflict-exit-code) sets the exit status of a lock it did not get (with -n, or after -w), so with -E 0 (or 256, or
// a variable) the && after it runs without the commit. Any -E, alone, glued (-nE0) or with =, is not read in the chain.
const CHAIN_UNREAD={flock:/^(?:-[A-Za-z]*E|--conflict-exit-code(?:=|$))/};
// For the commit guard: the package runners (runner:true, read by the delete guard only) are not its launchers.
export const launcherNamed=n=>!!launcher(n);
export function launchedCommand(cw,{waits=false}={}){
 const n=cw.length?base(cw[0]):'',spec=launcher(n);
 if(!spec)return null;
 // waits: the wait option before the other words (setsid -w git commit, setsid -w -w …) is read as the same launch
 // without it; elsewhere (a separate commit) an option of the launcher is not read, as before
 const wait=WAIT_OPTIONS[n];
 // (waits 'any': the -w and the plain form both, to tell a plain setsid in the chain from a launcher not read; the rest
 // after a -w is read so too: it waits already)
 if(waits&&wait?.has(cw[1])){const k=launchedCommand([cw[0],...cw.slice(2)],{waits:'any'});return k===null?null:k+1;}
 if(waits===true&&wait)return null;
 const ls=launchStarts(cw);
 if(!ls||ls.cut||ls.join||!ls.starts.length)return null;
 const k=Math.min(...ls.starts),dashed=cw[k-1]==='--',before=cw.slice(1,dashed?k-1:k);
 if(k<1||!ls.plain(dashed?k-1:k)||spec.tools&&!dashed||launchDirs(cw,k).length)return null;
 if(waits&&CHAIN_UNREAD[n]&&before.some(w=>CHAIN_UNREAD[n].test(w)))return null;
 if(spec.skip)return AS_WRITTEN.has(n)&&asWrittenOperands(spec,before)?k:null;
 if(before.some(w=>w.startsWith('-')))return null;
 const [sub,...rest]=spec.sub?before:[undefined,...before];
 if(!AS_WRITTEN.has(spec.sub?`${n} ${sub}`:n))return null;
 return rest.length&&!spec.tools?null:k;
}
function launchAt(cw,reps=[]){
 if(!cw.length)return [];
 const n=base(cw[0]),ls=launchStarts(cw,reps);
 if(ls)return ls.cut?CUT_STARTS:ls.join?[]:ls.starts;
 // BSD script file command, runuser -u user command, watch -x command: the command after the file, the user or the
 // options (L1: its arguments are read as its own); flock is a launcher
 if(n==='script'||n==='runuser'||n==='watch'){const s=stringSource(n,cw);return s?.argv&&s.code.length?[s.code[0].i]:[];}
 if(launches(cw[0])||DATA_CONSUMERS.has(n)||NAMES_ONLY.has(n)||n==='.')return [];
 for(let k=1;k<cw.length;k++)if(launches(cw[k]))return [k];
 return [];
}
// N2: the programs known to take their operands as data, files, names or values only (they never start one as a
// command): besides the data commands, the names, the programs known to take no code in -c or -e, those whose commands
// are read otherwise (launchers, find, the wrappers, the shells and interpreters, the listed programs), the editors,
// openers, build, package and network tools. A program named by a path (a script) is not known.
const OPERANDS_SAFE=new Set(('kill pkill killall open xdg-open code cursor subl vim vi nvim nano emacs file wget ffmpeg ffprobe convert magick identify '+
 'zip 7z unrar cmake ninja go cargo rustc rustup javac java mvn gradle swift swiftc xcodebuild xcrun dotnet pip pip3 brew apt apt-get dnf yum '+
 'id whoami uname ping dig nslookup host sqlite3 psql mysql redis-cli openssl ssh-keygen gpg say printenv getconf defaults plutil tree bat '+
 'patch systemctl journalctl lsblk mount umount stat hostname sw_vers pgrep tput clear shellcheck shfmt black ruff mypy '+
 'isort flake8 pylint rubocop gofmt golangci-lint clang-format tflint hadolint actionlint yamllint markdownlint').split(' '));
const operandsData=(n,cw)=>!cw[0].includes('/')&&(DATA_CONSUMERS.has(n)||WRITERS.test(n)||NAMES_ONLY.has(n)||CODE_OPTION_SAFE.has(n)||OPERANDS_SAFE.has(n)||!!launcher(n)||
 ITEM_RUNNERS.has(n)||launches(cw[0])||/^(?:g?sed|[gmn]?awk|git)$/.test(n));
// M2, H2: the values of options that a program runs as code or as a command, [{i, v, shell}] (i: the word that holds the
// value; shell: it is a shell command, read as one when written). The long options named as a command, a program, a
// pager, a preview, eval or a shell (--pre, --rsh, --use-compress-program, --to-command, --preview …) of any program not
// listed; tar -I and -F, rsync -e, scp and sftp -S, the *Command settings of ssh -o; and -c, -e, --eval, --command and
// --exec of a program not known to take another value there (a shell, an interpreter or a runner not in the tables above:
// nu, R, expect, elixir, guile …), whose written code is not read as shell code.
const CODE_LONG=/^--(?!no-)(?:[\w-]*-)?(?:command|cmd|exec|execute|program|eval|shell|rsh|pre|preview|pager|editor)$/;
// The letters of the short options whose value is code. #2576 (review M3, N2): in a bundle of one-letter options the
// first such letter takes the rest of the word as its value, or the next word when it is last (rsync -avze "$c",
// tar -xI"$c", scp -qS…, mise exec -qc '…'); a letter before it that may take a value is not told apart, so the code
// letter is read wherever it is among the leading letters (a value of letters that holds it is read as code too: the
// safe side).
const CODE_LETTERS={tar:'IF',rsync:'e',scp:'S',sftp:'S',mise:'c',rtx:'c'};
// The commands that may take the input that xargs or parallel append (no replacement string): those known to take no
// code or command in an option, where the input comes. Any other command asks (zip -TT, vim -c, emacs --eval, sqlite3
// -cmd, make --eval, wget --use-askpass, rg --pre, find -exec, tar -I …). git passes with a subcommand that takes no
// command in an option; sed with a script in its words without e; awk with a script word that awkRuns passes and no
// option that gives code or a file of it (the input after the script is not read as an option). sed (GNU sed reads an
// option anywhere: an appended `-e e` runs the input), prettier and eslint (--plugin, -c load code) pass only with `--`
// before the input, after which no option is read.
// The files an interpreter loads as a module by name (python -m, node -r, ruby -r, perl -M, lua -l): a log or data file is none.
const MODULE_EXT=/^\.(?:py|pyc|pyw|js|mjs|cjs|ts|mts|cts|jsx|tsx|json|node|rb|pm|pl|lua|so|dylib|dll|wasm)$/i;
const APPEND_SAFE=new Set('rm ls cat grep egrep fgrep wc head tail stat file du chmod chown touch mkdir rmdir echo printf jq gzip gunzip bzip2 xz'.split(' '));
const APPEND_AFTER_END=/^(?:g?sed|prettier|eslint)$/;
const APPEND_GIT=new Set('add rm mv restore checkout branch ls-files status diff log show blame'.split(' '));
function appendSafe(n,cw){
 if(APPEND_SAFE.has(n))return true;
 if(n==='git')return APPEND_GIT.has(cw[1]??'');
 if(APPEND_AFTER_END.test(n)&&cw.at(-1)!=='--')return false;
 if(n==='prettier'||n==='eslint')return true;
 if(!/^(?:g?sed|[gmn]?awk)$/.test(n))return false;
 const s=scriptWords(n,cw);
 if(!s.length||s.some(x=>x.file||scriptRuns(n,x)))return false;
 return /sed$/.test(n)||!cw.slice(1).some(w=>/^-(?:-(?:so|fi|ex|in|lo)|[^-=]*[efEil])/.test(w));
}
const SSH_LIKE=new Set(['ssh','scp','sftp']),SSH_CODE=/^(?:Proxy|Local|KnownHosts|Remote)Command(?:=|\s)/i;
const GENERIC_CODE=/^(?:-[ce]|--(?:eval|command|exec|execute))$/;
// The programs whose -c or -e takes no code (a flag, a file of settings, a count): compilers, build and test tools.
const CODE_OPTION_SAFE=new Set('cc gcc g++ c++ clang clang++ tar make curl wget du df ps lsof unzip zip prettier eslint pytest jest vitest mocha tsc'.split(' '));
export function codeOptions(n,cw){
 const out=[],generic=!(DATA_CONSUMERS.has(n)||CODE_OPTION_SAFE.has(n)||NAMES_ONLY.has(n)||!!launcher(n)||ITEM_RUNNERS.has(n));
 for(let i=1;i<cw.length;i++){
  const v=cw[i];
  if(v==='--')break;
  if(!v.startsWith('-'))continue;
  if(SSH_LIKE.has(n)&&/^-o/.test(v)){
   const glued=v.length>2,val=glued?v.slice(2):cw[i+1]??'';
   if(SSH_CODE.test(val))out.push({i:glued?i:i+1,v:val.replace(/^\w+(?:=|\s)\s*/,''),shell:true});
   if(!glued)i++;
   continue;
  }
  const e=v.indexOf('='),name=e<0?v:v.slice(0,e),long=v.startsWith('--');
  if(!long&&Object.hasOwn(CODE_LETTERS,n)){
   // within the leading letters only (a value glued to an option before it, -C/src/code, is not letters)
   const j=[.../^-([A-Za-z]*)/.exec(v)[1]].findIndex(c=>CODE_LETTERS[n].includes(c));
   if(j>=0){
    const rest=v.slice(j+2);
    if(rest)out.push({i,v:rest,shell:true});else if(i+1<cw.length){out.push({i:i+1,v:cw[i+1],shell:true});i++;}
    continue;
   }
  }
  const shell=long&&CODE_LONG.test(name);
  if(!shell&&!(generic&&GENERIC_CODE.test(name)))continue;
  if(long&&e>=0)out.push({i,v:v.slice(e+1),shell});
  else if(i+1<cw.length){out.push({i:i+1,v:cw[i+1],shell});i++;}
 }
 return out;
}
// Whether a word as written (raw) has a brace expansion outside quotes ({a,b}, {1..3}).
const unquotedBrace=raw=>/\{[^{}]*(?:,|\.\.)[^{}]*\}/.test(raw.replace(/\\.|'[^']*'|"(?:\\.|[^"\\])*"/gs,'_'));
// The functions (name ( ), function name) and aliases that a Bash command defines.
const DEFINES=/(?:^|[\s;&|(){}])(?:function\s+)?([^\s;&|(){}<>'"$`=]+)\s*\(\s*\)|\bfunction\s+([^\s;&|(){}<>'"$`]+)|\balias\s+([^\s;&|=]+)=/g;
// A process substitution as a path, and a path to a stream: the standard input, a descriptor or a process's file
// (/dev/stdin, //dev/fd/3, /proc/self/fd/0; not the null device, which is empty: a shell path, not a Git one), as written (a relative path only with dev/stdin,
// dev/fd/ or proc/<process>/).
const PROC_SUB=/^[<=]\(/;
function streamPath(v){
 if(PROC_SUB.test(v))return true;
 const p=P.normalize(v);
 if(p.startsWith('/'))return /^\/(?:dev|proc)(?:\/|$)/.test(p)&&!/^\/dev\/null$/.test(p);
 return /(?:^|\/)dev\/(?:stdin|fd(?:\/|$))|(?:^|\/)proc\/(?:self|thread-self|\d+)\//.test(p);
}
// The options of the interpreters: code, the next word (or the rest after =) is the code; value, the next word is a value;
// file, the next word is the script.
const NEVER=/^$/;
const INTERP_OPTIONS={
 node:{code:/^(?:-[pe]+|--(?:eval|print))$/,glued:/^--(?:eval|print)=/,value:/^(?:-[rC]|--(?:require|import|loader|experimental-loader|conditions|title|input-type|env-file))$/},
 python:{code:/^-[A-Za-z]*c$/,value:/^-[A-Za-z]*[WX]$/,file:/^-[A-Za-z]*m$/},
 perl:{code:/^-[A-Za-z]*[eE]$/,value:NEVER},
 ruby:{code:/^-[A-Za-z]*e$/,value:/^-[rICEF]$/},
 // php -r code, -B/-R/-E code run before, for and after each line of the input
 php:{code:/^-[rBRE]$/,value:/^-[cdz]$/,file:/^-[fF]$/},
 bun:{code:/^(?:-[ep]|--(?:eval|print))$/,glued:/^--(?:eval|print)=/,value:NEVER},
 lua:{code:/^-e$/,value:/^-l$/},
 Rscript:{code:/^-e$/,value:NEVER},
 julia:{code:/^(?:-[eE]|--(?:eval|print))$/,glued:/^--(?:eval|print)=/,value:/^(?:-[CJLtp]|--project)$/},
 osascript:{code:/^-e$/,value:/^-[lis]$/},
};
const interpKind=n=>/^(?:node|nodejs)$/.test(n)?'node':/^(?:python|pypy)/.test(n)?'python':/^lua/.test(n)?'lua':n;
// Where the code of an interpreter comes from: {code: index} (-1: missing), {stdin: true} or {file: word, at}.
function interpSource(n,cw){
 if(n==='deno')return denoSource(cw);
 const kind=interpKind(n),o=INTERP_OPTIONS[kind]??{code:NEVER,value:NEVER};
 for(let i=1;i<cw.length;i++){
  const v=cw[i];
  if(v==='-')return {stdin:true};
  if(v==='--')return i+1<cw.length?{file:cw[i+1],at:i+1}:{stdin:true};
  if(o.glued?.test(v))return {code:i,glued:true};
  if(o.code.test(v))return {code:i+1<cw.length?i+1:-1};
  // python -m runs a module, php -f a file (like a file)
  if(o.file?.test(v))return {file:cw[i+1]??'',at:i+1,module:kind==='python'};
  if(o.value.test(v)){i++;continue;}
  if(v.length>1&&v.startsWith('-'))continue;
  return {file:v,at:i};
 }
 return {stdin:true};
}
// deno eval <code>, deno run <file> (- : the standard input), deno alone (a REPL on the standard input).
function denoSource(cw){
 const pos=[];
 for(let i=1;i<cw.length;i++)if(cw[i]==='-'||!cw[i].startsWith('-'))pos.push(i);
 if(!pos.length)return {stdin:true};
 const sub=cw[pos[0]],next=pos[1];
 if(sub==='eval')return {code:next??-1};
 if(sub==='run'||sub==='repl')return next===undefined||cw[next]==='-'?{stdin:true}:{file:cw[next],at:next};
 return {file:sub,at:pos[0]};
}
// The same for a shell (as shellCode reads its options): ambiguous, options that shellCode does not know.
function shellSource(cw){
 let stdin=false,command=false,i=1;
 for(;i<cw.length;i++){
  const v=cw[i];
  if(v==='--'||v==='-'){i++;break;}
  if(v==='--rcfile'||v==='--init-file'){if(++i>=cw.length)return {ambiguous:true};continue;}
  if(/^--(?:noprofile|norc|posix|restricted|login|noediting|verbose|debugger)$/.test(v))continue;
  if(!/^[-+]/.test(v))break;
  if(!/^[-+][abcefhiklmnoprstuvxBCEHOPT]+$/.test(v))return {ambiguous:true};
  if(v.startsWith('-')&&v.includes('c'))command=true;
  if(v.startsWith('-')&&v.includes('s'))stdin=true;
  for(const flag of v)if(flag==='o'||flag==='O')i++;
 }
 if(command)return {code:i<cw.length?i:-1};
 if(stdin||i>=cw.length)return {stdin:true};
 return {file:cw[i],at:i};
}
// The string a command runs as code (STRING_RUNNERS): {code: [{i, v}], argv} (v: the text of the word cw[i] that is
// code; argv: the words are a command and its arguments, not one shell code), {stdin: true} (it starts a shell that
// reads its standard input), {unread: true} (an option the table below does not take exactly: #2709) or null.
// #2709 (re-check 2 N2, the coordinator's decision on PR #2711): the options of su, runuser, flock, script and watch
// are read by one getopt / getopt_long reader from a table per program (RUNNER_OPTIONS), not by a reading written for
// each: a bundle of one-letter options, a value in the same word or the next word, an optional value only in the same
// word (-tfile, --timing=file), and a long option by any prefix that names one option only. A word the table does not
// take exactly (an unknown option, a prefix of several, a value given to an option that takes none, a value missing)
// makes the program's code unread: it is refused where the text may hold the call, as readings that are cut are.
// short: getopt's option string (x none, x: a value, x:: an optional value in the same word); long: name -> 0 (none),
// 1 (a value), 2 (an optional value after =); alias: the long name of a short letter; permute: options are read after
// operands too (GNU getopt), else the first operand ends them (getopt's +). su and runuser without -u are read again
// with permute in stringSource, as GNU getopt reads their options after the user too (su - u -c code).
const SU_LONG={command:1,'session-command':1,fast:0,group:1,'supp-group':1,login:0,'preserve-environment':0,pty:0,'no-pty':0,
 shell:1,'whitelist-environment':1,help:0,version:0};
const SU_ALIAS={c:'command',f:'fast',g:'group',G:'supp-group',l:'login',m:'preserve-environment',p:'preserve-environment',
 P:'pty',T:'no-pty',s:'shell',w:'whitelist-environment',h:'help',V:'version'};
const RUNNER_OPTIONS={
 su:{short:'c:fg:G:lmpPTs:w:hV',long:SU_LONG,alias:SU_ALIAS},
 runuser:{short:'c:fg:G:lmpPTs:u:w:hV',long:{...SU_LONG,user:1},alias:{...SU_ALIAS,u:'user'}},
 // util-linux flock(1): its -c / --command comes after the file, as one exact word (below)
 flock:{short:'sexnouFw:E:hV',long:{shared:0,exclusive:0,unlock:0,nonblock:0,nb:0,close:0,'no-fork':0,timeout:1,wait:1,
  'conflict-exit-code':1,verbose:0,help:0,version:0},alias:{s:'shared',e:'exclusive',x:'exclusive',u:'unlock',n:'nonblock',
  o:'close',F:'no-fork',w:'timeout',E:'conflict-exit-code',h:'help',V:'version'}},
 // util-linux script(1), and BSD script's letters (d F k p r; its -t takes the next word as a time: bsdTime)
 script:{short:'aB:c:E:efI:O:o:qm:T:t::hVdFkpr',long:{append:0,command:1,echo:1,return:0,flush:0,force:0,'log-io':1,
  'log-in':1,'log-out':1,'log-timing':1,'logging-format':1,'output-limit':1,quiet:0,timing:2,help:0,version:0},
  alias:{a:'append',B:'log-io',c:'command',E:'echo',e:'return',f:'flush',I:'log-in',O:'log-out',o:'output-limit',q:'quiet',
  m:'logging-format',T:'log-timing',t:'timing',h:'help',V:'version'},permute:true,bsdTime:'t'},
 // procps watch(1)
 watch:{short:'bcCd::eghn:pq:rtwxv',long:{beep:0,color:0,'no-color':0,differences:2,errexit:0,chgexit:0,interval:1,
  precise:0,equexit:1,'no-rerun':0,'no-title':0,'no-wrap':0,'no-linewrap':0,exec:0,help:0,version:0},
  alias:{b:'beep',c:'color',C:'no-color',d:'differences',e:'errexit',g:'chgexit',n:'interval',p:'precise',q:'equexit',
  r:'no-rerun',t:'no-title',w:'no-wrap',x:'exec',h:'help',v:'version'}},
};
// The options and operands of cw from `from`, as getopt_long reads them with the table spec: {opts: [{name, value?:
// {i, v}}], operands: [i] (also every word after -- or after the operands end), unread}. stopAt: the operands after which
// the options end (permute).
export function getoptRead(cw,spec,from=1,stopAt=Infinity){
 const opts=[],operands=[];let unread=false,i=from;
 const kind=c=>{const k=c===':'?-1:spec.short.indexOf(c);return k<0?undefined:spec.short[k+1]!==':'?0:spec.short[k+2]===':'?2:1;};
 const rest=j=>{for(;j<cw.length;j++)operands.push(j);};
 for(;i<cw.length;i++){
  const v=cw[i];
  if(v==='--'){rest(i+1);break;}
  if(v.startsWith('--')){
   const eq=v.indexOf('='),name=v.slice(2,eq<0?undefined:eq),names=Object.keys(spec.long);
   const hit=names.includes(name)?[name]:name?names.filter(x=>x.startsWith(name)):[];
   if(hit.length!==1){unread=true;continue;}
   const n=hit[0],t=spec.long[n];
   if(eq>=0){if(t===0)unread=true;else opts.push({name:n,value:{i,v:v.slice(eq+1)}});continue;}
   if(t===1){if(i+1>=cw.length){unread=true;continue;}opts.push({name:n,value:{i:i+1,v:cw[i+1]}});i++;continue;}
   opts.push({name:n});continue;
  }
  if(v.startsWith('-')&&v.length>1){
   for(let k=1;k<v.length;k++){
    const c=v[k],t=kind(c),name=spec.alias?.[c]??c;
    if(t===undefined){unread=true;break;}
    if(t===0){opts.push({name});continue;}
    const after=v.slice(k+1);
    if(after){opts.push({name,value:{i,v:after}});break;}
    // BSD script -t time: the next word, when it is not an option (util-linux takes -t's value only in the same word)
    if(t===2&&spec.bsdTime===c&&i+1<cw.length&&!cw[i+1].startsWith('-')){i++;opts.push({name});break;}
    if(t===2){opts.push({name});break;}
    if(i+1>=cw.length){unread=true;break;}
    opts.push({name,value:{i:i+1,v:cw[i+1]}});i++;break;
   }
   continue;
  }
  operands.push(i);
  if(!spec.permute||operands.length>=stopAt){rest(i+1);break;}
 }
 return {opts,operands,unread};
}
const words=(cw,from)=>cw.slice(from).map((v,k)=>({i:from+k,v}));
function stringSource(n,cw){
 if(n==='trap'){
  let i=1;
  while(i<cw.length&&/^-[lp]+$/.test(cw[i]))i++;
  if(cw[i]==='--')i++;
  return i<cw.length&&cw[i]!=='-'?{code:[{i,v:cw[i]}]}:null;
 }
 const spec=RUNNER_OPTIONS[n];
 if(!spec)return null;
 // the last of the options given wins, as getopt's callers keep the last value (review 004 N3: script -c true -c CODE,
 // su -c true --session-command CODE: both set the command)
 const g=getoptRead(cw,spec,1,n==='script'?2:Infinity),opt=(...names)=>g.opts.findLast(o=>names.includes(o.name));
 if(g.unread)return {unread:true};
 const code=opt('command','session-command');
 if(n==='watch'){
  if(!g.operands.length)return null;
  const at=g.operands[0];
  // watch -x (--exec) runs its words as a command and its arguments, not joined as shell code (main, #2718)
  if(opt('exec'))return {code:words(cw,at),argv:true};
  return {code:[{i:at,v:cw.slice(at).join(' ')}],argv:false,from:at};
 }
 if(n==='su'||n==='runuser'){
  // runuser -u user [--] command [arguments] runs the command itself, not a shell (util-linux runuser(1)): read as flock
  // file command is (argv, launchAt); the options end at the command
  if(opt('user'))return code?{code:[code.value]}:g.operands.length?{code:words(cw,g.operands[0]),argv:true}:{stdin:true};
  // su [options] [-] [user [argument…]]: GNU getopt reads su's options after the user too (su - u -c code)
  const p=getoptRead(cw,{...spec,permute:true});
  if(p.unread)return {unread:true};
  const last=p.opts.findLast(o=>o.name==='command'||o.name==='session-command');
  return last?{code:[last.value]}:{stdin:true};
 }
 // flock [options] file|fd -c|--command code, or flock [options] file command [arguments]: the word after the file is
 // compared whole, as flock does
 if(n==='flock'){
  const [,next]=g.operands;
  if(next===undefined)return null;
  if(cw[next]==='-c'||cw[next]==='--command')return next+1<cw.length?{code:[{i:next+1,v:cw[next+1]}]}:{unread:true};
  if(cw[next].startsWith('-'))return {unread:true};
  return {code:words(cw,next),argv:true};
 }
 // script -c code (util-linux), or script [options] file command [arguments] (BSD); else a shell on the input
 if(code)return {code:[code.value]};
 return g.operands.length>1?{code:words(cw,g.operands[1]),argv:true}:{stdin:true};
}
// #2693: the shell code that a program of STRING_RUNNERS runs from a string (flock -c, script -c, su -c, watch, trap),
// for the commit guard: [code], [null] where it runs a shell on its input (not read), [] where it runs none (flock f
// command: that command is a reading of launchReadings).
export const runsString=n=>STRING_RUNNERS.has(base(n??''));
// The index in cw of the command that such a program starts from its arguments (flock file command, BSD script file
// command), or -1 (for the delete guard, which reads the command there as launchAt does).
export function runnerArgv(cw){
 const n=cw.length?base(cw[0]):'',s=STRING_RUNNERS.has(n)?stringSource(n,cw):null;
 return s?.argv&&s.code.length?s.code[0].i:-1;
}
export function runnerCode(cw){
 const n=cw.length?base(cw[0]):'',s=STRING_RUNNERS.has(n)?stringSource(n,cw):null;
 // #2709: an option the table does not take exactly: [null] (not read), marked unread
 if(s?.unread)return Object.assign([null],{unread:true});
 if(s?.stdin)return [null];
 // at: the indexes in cw of the words that make the code (watch joins the words from its first operand)
 if(!s?.code?.length||s.argv)return [];
 return Object.assign([s.code.map(x=>x.v).join(' ')],{at:s.from!==undefined?cw.slice(s.from).map((x,k)=>s.from+k):s.code.map(x=>x.i)});
}
// #2640 (step 2): the code that env -S runs (its string, with the words after it), for the merge guard (mergeCalls)
export const envSplitCode=(cw,lead)=>splitStrings(lead).map(s=>[s.v,...cw.map(x=>sq(x))].join(' '));
// The value of env -S (--split-string) in the wrapper words before a command: [{i, v}] (i: the index in lead).
function splitStrings(lead){
 const out=[];
 for(let j=0;j<lead.length;j++){
  if(base(lead[j])!=='env')continue;
  for(let k=j+1;k<lead.length&&lead[k].startsWith('-')&&lead[k]!=='--';k++){
   const v=lead[k];
   if(v.startsWith('--')){
    const name=v.slice(2).split('=')[0];
    if(name.length<2||!'split-string'.startsWith(name))continue;
    if(v.includes('='))out.push({i:k,v:v.slice(v.indexOf('=')+1)});else if(k+1<lead.length)out.push({i:++k,v:lead[k]});
    continue;
   }
   // the letters before a letter that takes a value (-C dir, -u name; also glued: -C/a/S) are options; S among them
   // takes the rest or the next word as its string
   let at=-1,value=false;
   for(let j=1;j<v.length;j++){
    if(v[j]==='S'){at=j;break;}
    const kind=WRAPPER_OPTIONS.env.short[v[j]];
    if(kind!==undefined&&kind!=='f'){value=j+1===v.length;break;}
   }
   if(at<0){if(value)k++;continue;}
   if(at+1<v.length)out.push({i:k,v:v.slice(at+1)});else if(k+1<lead.length)out.push({i:++k,v:lead[k]});
  }
 }
 return out;
}
// The literal code of the commands that unknownCode reads besides those that innerCode gives: the code of a shell of
// OTHER_SHELL (any of its words and its here-documents, as shellCode reads an ambiguous shell), of STRING_RUNNERS and of
// env -S (with the words after it). The code that a variable or the input may change asks (unknownCode).
// The git settings whose value a shell runs (an alias that starts with !, a pager, an editor, an ssh command, a diff,
// merge or filter driver, a credential helper, a program …; a key with a subsection of these sections: all of its
// variables), the settings that name a file of settings, and the environment variables that give a command a shell
// command (also to git that a program starts) or git its settings.
const GIT_SHELL_KEY=/^(?:core\.(?:pager|editor|sshcommand|askpass|fsmonitor|gitproxy|alternaterefscommand|hookspath)|sequence\.editor|diff\.external|interactive\.difffilter|gpg\.(?:[^.]+\.)?program|credential\.(?:.+\.)?helper|uploadpack\.packobjectshook|pager\.[^.]+|sendemail\.[^.]+|(?:diff|merge|filter|difftool|mergetool|man|browser|remote|url|sendemail)\..+\.[^.]+)$/i;
const GIT_FILE_KEY=/^(?:include|includeif\..+)\.path$/i;
const SHELL_ENV=/^(?:GIT_(?:SSH_COMMAND|SSH|PAGER|EDITOR|SEQUENCE_EDITOR|EXTERNAL_DIFF|ASKPASS|PROXY_COMMAND)|SSH_ASKPASS|PAGER|EDITOR|VISUAL)=/;
const GIT_CONFIG_ENV=/^GIT_CONFIG(?:_PARAMETERS|_COUNT|_KEY_\d+|_VALUE_\d+|_GLOBAL|_SYSTEM)?=/;
// The settings given to git before its subcommand (-c key=value, --config-env key=env): {pairs: [{i, key, value, env}],
// sub: the index of the subcommand}. shell: a setting whose value a shell runs.
function gitSettings(cw){
 const pairs=[];let k=1;
 const add=(i,pair,env)=>{const e=pair.indexOf('=');pairs.push({i,key:e<0?pair:pair.slice(0,e),value:e<0?undefined:pair.slice(e+1),env});};
 for(;k<cw.length&&cw[k].startsWith('-');k++){
  const v=cw[k];
  if(v==='-c'||v==='--config-env'){if(k+1<cw.length)add(k+1,cw[k+1],v!=='-c');k++;continue;}
  if(v.startsWith('--config-env=')){add(k,v.slice(13),true);continue;}
  if(/^(?:-C|--(?:git-dir|work-tree|namespace|super-prefix|exec-path))$/.test(v))k++;
 }
 return {pairs,sub:k};
}
const gitShell=p=>/^alias\./i.test(p.key)?p.env||p.value?.startsWith('!'):GIT_SHELL_KEY.test(p.key);
function extraCode(cw,lead,cmd){
 const out=[],n=cw.length?base(cw[0]):'';
 // the code that git runs for an alias or a setting in its words (an alias that is not a shell runs git with its words and
 // the other settings, so a chain of aliases is read), and the shell command of a variable before a command
 if(n==='git'){
  const g=gitSettings(cw);
  for(const p of g.pairs){
   if(p.env||p.value===undefined)continue;
   const args=/^alias\./i.test(p.key)&&cw[g.sub]?.toLowerCase()===p.key.slice(6).toLowerCase()?cw.slice(g.sub+1).map(x=>sq(x)):[];
   if(/^alias\./i.test(p.key))out.push(p.value.startsWith('!')?[p.value.slice(1),...args].join(' '):['git',...cw.slice(1,g.sub).filter((x,k)=>k+1!==p.i&&k+2!==p.i).map(x=>sq(x)),p.value,...args].join(' '));
   else if(GIT_SHELL_KEY.test(p.key))out.push(p.value);
  }
 }
 if(cw.length)for(const w of lead)if(SHELL_ENV.test(w))out.push(w.slice(w.indexOf('=')+1));
 out.push(...envSplitCode(cw,lead));
 // the shell command written in a script of sed (e command) or awk (system("text"))
 if(/^(?:g?sed|[gmn]?awk)$/.test(n))for(const x of scriptWords(n,cw))if(!x.file)out.push(...scriptCommands(n,x));
 if(OTHER_SHELL.test(n))out.push(...cw.slice(1),...cmd.redirs.flatMap(r=>r.heredoc!==undefined?[r.heredoc]:r.op==='<<<'&&r.target?[r.target.v]:[]));
 const s=STRING_RUNNERS.has(n)?stringSource(n,cw):null;
 if(s?.code?.length)out.push(s.argv?s.code.map(x=>sq(x.v)).join(' '):s.code.map(x=>x.v).join(' '));
 // H2: the shell command of an option (tar -I, rsync -e, ssh -o ProxyCommand=…) and the code that ssh or sg runs
 if(cw.length&&!LISTED_PROGRAM.test(n))for(const o of codeOptions(n,cw))if(o.shell)out.push(o.v);
 const ls=launchStarts(cw);
 if(ls?.join)for(const k of ls.starts)out.push(cw.slice(k).join(' '));
 return out;
}
const sq=s=>/^[\w@%+=:,./-]+$/.test(s)?s:`'${s.replace(/'/g,`'\\''`)}'`;
// What a pipe gives the command after it: {texts}, the text that the command before it prints when that is written in
// the Bash command (printedTexts: cat with only a here-document or a here-string, a literal echo, printf with a literal
// format and arguments), else {unknown}. echo itself may read a backslash in its words (zsh, the sh of macOS: \n, \0NNN), and the shell may
// change a word with a glob, a brace or a ~: what such an echo prints is not known. prev: the command before the pipe (a scope or nothing: not known).
// #2538: with the text of the Bash command (text: the one its words were lexed from), a word is literal when the shell
// keeps it as its value: no expansion, no glob, and as written no brace expansion outside quotes and no leading ~ (quoted
// braces, as in code, are kept; a ~ after an unquoted = or : may expand too: a=~/x; zsh puts the path of a command for
// a leading unquoted =: =terraform); without the text, any brace, a leading ~ or =, or a backslash is taken as changed.
const literalWord=(x,text)=>{
 if(x.expand||(x.globs??[]).some(k=>'*?['.includes(x.v[k])))return false;
 if(text===undefined||x.start===undefined)return !/[\\{}]|^[~=]/.test(x.v);
 const raw=text.slice(x.start,x.adjacent);
 return !/^=|(?:^|[=:])~/.test(raw.replace(/\\.|'[^']*'|"(?:\\.|[^"\\])*"/gs,'_'))&&!unquotedBrace(raw);
};
// #2538: what a bare printf (printsOnly: not a path, no -v) prints, rendered as printf does (its words are not joined:
// printf 'terra%sform' '' prints terraform), when every word is literal and its format holds only %s, %% and the escapes
// \n, \t and \\ (the other directives and escapes, an octal or \x one, %b, a width, differ by shell or may build a text
// not written): the format is used again while arguments are left. Else null (not known); over PRINTF_LIMIT, not known.
const PRINTF_LIMIT=1<<16,PRINTF_ESC={n:'\n',t:'\t','\\':'\\'};
function printfText(w,text,decode=false){
 if(!printsOnly(w)||w[0].v!=='printf'||!w.slice(1).every(x=>literalWord(x,text)))return null;
 const i=w[1]?.v==='--'?2:1,fmt=decode?unescaped(w[i]?.v??''):w[i]?.v;
 if(fmt===undefined||fmt.startsWith('-'))return null;
 const parts=[];let lit='',uses=0;
 for(let k=0;k<fmt.length;k+=2){
  const c=fmt[k];
  if(!decode&&c==='\\'){const e=PRINTF_ESC[fmt[k+1]];if(e===undefined)return null;lit+=e;continue;}
  if(c!=='%'){lit+=c;k--;continue;}
  if(fmt[k+1]==='%'){lit+='%';continue;}
  if(fmt[k+1]!=='s'&&!(decode&&fmt[k+1]==='b'))return null;
  parts.push(lit,fmt[k+1]==='b'?unescaped:String);lit='';uses++;
 }
 parts.push(lit);
 const args=w.slice(i+1).map(word);
 let out='',a=0;
 do{
  for(const p of parts)out+=typeof p==='string'?p:p(args[a++]??'');
  if(out.length>PRINTF_LIMIT)return null;
 }while(uses&&a<args.length);
 return out;
}
// The texts that a command prints when they are known from its words (null: not known): cat with only a here-document or
// a here-string, echo with literal words and no option (#2538: also echo -n, read both ways: the sh of macOS prints -n),
// printf (printfText) and : or true (nothing).
function printedTexts(cmd,text){
 const w=cmd.words,n=base(w[0].v);
 if(n==='cat'&&w.length===1){
  const s=stdinCode({redirs:cmd.redirs},null);
  if(s?.texts)return s.texts;
 }
 if(n==='echo'){
  const k=w[1]?.v==='-n'?2:1;
  if(w.slice(k).every(x=>literalWord(x,text)&&!x.v.includes('\\'))&&!w[k]?.v.startsWith('-')){const s=w.slice(k).map(word).join(' ');return k===2?[s,`-n ${s}`]:[s];}
 }
 if(n==='printf'){const s=printfText(w,text);if(s!==null)return [s];}
 if(w.length===1&&(w[0].v===':'||w[0].v==='true'))return [''];
 return null;
}
// A shell can also receive a literal log format or output decoded by echo
// or printf. Keep an unknown stream unknown unless it supplies a list sign.
function printedCode(cmd,text){
 const w=cmd.words,n=base(w[0].v);
 if(n==='git'){
  const sub=gitSettings(w.map(word)).sub;
  if(w[sub]?.v!=='log')return null;
  let format=null;
  for(let i=sub+1;i<w.length&&w[i].v!=='--';i++){
   const m=/^--(?:format=|pretty=(?:t?format:)?)(.*)$/s.exec(w[i].v);
   if(m)format=literalWord(w[i],text)&&!m[1].includes('%')?m[1]:null;
  }
  return format;
 }
 if(n==='printf')return printfText(w,text,true);
 if(n!=='echo')return null;
 const start=/^-[neE]+$/.test(w[1]?.v)?2:1,parts=[];
 if(w[start]?.v.startsWith('-'))return null;
 for(const x of w.slice(start)){
  if(x.expanded||literalWord(x,text))parts.push(x.v);
  else{
   const expanded=expandedWord(x,text);
   if(!expanded)return null;
   parts.push(...expanded);
  }
 }
 const value=parts.join(' ');
 return start===2&&w[1].v.endsWith('E')?value:unescaped(value);
}
function pipeText(prev,text){
 if(!prev||prev.scope||!prev.words.length)return {unknown:'pipeの内容をcodeとして読む'};
 const t=printedTexts(prev,text);
 if(t)return {texts:t};
 const code=printedCode(prev,text);
 if(code&&signs(code,{left:READ_LIMIT,text:TEXT_BASE+TEXT_TIMES*code.length}))return {texts:[code]};
 // #2548 (decision 2): the literal files that cat prints into the pipe (recordRuns reads them as the script run)
 const files=base(prev.words[0].v)==='cat'&&prev.words.every(x=>literalWord(x,text))&&!prev.redirs?.length?catFiles(prev.words.map(word).join(' ')):null;
 return files?{unknown:'pipeの内容をcodeとして読む',files}:{unknown:'pipeの内容をcodeとして読む'};
}
// The code that a command reads from its standard input: {unknown: why}, {texts} or {file} (null: none). piped: what
// reaches it from outside its own redirections (a pipe, a group, exec, the shell that runs its code), or null.
function stdinCode(cmd,piped){
 const texts=[];let unknown=null;
 for(const r of cmd.redirs){
  if(r.fd!=null&&r.fd!==0)continue;
  if(r.heredoc!==undefined){if(!r.quoted&&/(?<!\\)(?:`|\$[\w{(@*#?$!-])/.test(r.heredoc))unknown='here-documentの内容が変数・コマンド置換で決まる';texts.push(r.heredoc);continue;}
  if(r.op==='<<<'){if(!r.target||r.target.expand)unknown='here-stringの内容が変数・コマンド置換で決まる';else texts.push(r.target.v);continue;}
  if(r.op==='<'&&r.target&&!r.target.expand&&!streamPath(r.target.v))return {file:true};
  if(r.op.startsWith('<'))return {unknown:'標準入力の内容が決まらない'};
 }
 if(unknown)return {unknown};
 if(texts.length)return {texts};
 return piped??null;
}
// The lexer groups [[ … ]] and (( … )) as a single token. Expansions inside
// them supply operands. The commands inside substitutions are walked separately.
const shellTest=t=>t?.start===undefined&&/^(?:\[\[|\(\()/.test(t?.v??'');
// Whether the reading v (cw, tok, reps) has its word i filled by a variable, a substitution or the input of xargs, find
// or parallel (text: the command its tokens are in). What a word expands is read from the lexer's record of it
// (expansionsOf, #2640 step 2 review N2: not from its text again); a token without the record (a process substitution)
// expands anything.
const filler=(v,text)=>{
 const ex=i=>expansionsOf(v.tok(i));
 return {
  filled:i=>{const e=ex(i);return e===null||e?.any===true||(v.reps??[]).some(x=>v.cw[i]?.includes(x)===true);},
  // the name of the command: an expansion after its last / (H1: ${C:-/bin/sh} and $(cat /tmp/cmd) have none after them)
  name:()=>{
   const t=v.tok(0);
   if(shellTest(t))return false;
   // a glob or a brace expansion in the name (/bin/ba?h, {bash,}): the shell chooses the command
   if(t&&t.v!=='['&&(t.globs??[]).some(k=>'*?[]'.includes(t.v[k]))||t?.start!==undefined&&unquotedBrace(text.slice(t.start,t.adjacent)))return true;
   const e=expansionsOf(t);
   if(e===null||e?.tail===true)return true;
   const w=v.cw[0],at=[];
   for(const x of v.reps??[])for(let k=w.indexOf(x);x&&k>=0;k=w.indexOf(x,k+1))at.push([k,k+x.length]);
   let slash=-1;
   for(let k=0;k<w.length;k++)if(w[k]==='/'&&!at.some(([a,b])=>k>=a&&k<b))slash=k;
   return at.some(([,b])=>b-1>slash);
  },
  split:i=>{const e=ex(i);return e===null||e?.split===true;},
  expanded:i=>{const e=ex(i);return e===null||e?.any===true;},
  bare:i=>{const e=ex(i);if(e===null)return true;if(e===undefined)return (v.reps??[]).some(x=>v.cw[i]?.startsWith(x)===true);return e.lead;},
 };
};
// H3: whether the options of sudo or doas from lead[k] hold -s or -i (--shell, --login): the values of their options
// (-u root) are read by their kinds (WRAPPER_OPTIONS; an option not known may take the next word or not: both).
function shellOption(w,lead,k,seen=new Set()){
 const spec=WRAPPER_OPTIONS[w];
 if(seen.has(k))return false;
 seen.add(k);
 const o=lead[k];
 if(o===undefined||o==='--'||!o.startsWith('-')||o.length<2)return false;
 if(o.startsWith('--')){
  const name=o.slice(2).split('=')[0],m=Object.keys(spec.long).filter(x=>x.startsWith(name));
  if(name&&(m.includes('shell')||m.includes('login'))&&(m.length===1||m.includes(name)))return true;
 }else for(const c of o.slice(1)){
  const kind=spec.short[c];
  if((c==='s'||c==='i')&&(kind==='f'||kind==='h'))return true;
  if(kind!=='f'&&kind!=='h')break;
 }
 return optionWays(spec,o,lead[k+1]).some(x=>shellOption(w,lead,k+1+x.take,seen));
}
// Whether the token t (a word of text) is only $NAME or ${NAME} whose value is set before it in text by statements that
// only assign it fixed text (A=/p/x.mjs; node $A): one word with no expansion, glob or space that is not an option, every
// use of NAME before t being such an assignment and every one after it $NAME, and no parenthesis between the first of
// them and t (a subshell's assignment does not stay). The value is not known when the Bash command holds, besides the
// assignments and the uses, a word that may set a variable (VAR_SETTERS, also quoted or with a \: 'read', \read), a loop,
// IFS (it splits the value), or another expansion or a backquote between the first assignment and t (a command named by
// one: $C$D "$B").
const VAR_SETTERS=/(?:^|[^\w-])(?:read|declare|typeset|local|readonly|export|eval|mapfile|readarray|source|unset|let|getopts|select|wait|while|until|for)(?![\w-])|(?:^|[\s;&|({!`])\.(?=\s|$)|\$\{!/;
// The facts of a Bash command (text) that do not depend on the command read in it, found once per text (H1: a scan of
// the whole text per command was quadratic): whether it names IFS or TAR_OPTIONS or holds a word that may set a variable
// (setters, the names after export NAME= aside: exported), the places of each name (not $NAME) with whether each is an
// assignment of one word of fixed text at the start of a statement, the places of the uses $NAME and ${NAME}, and the counts
// of parentheses and of $ and backquotes before each place.
function textFacts(bound,text){
 const m=(bound.facts??=new Map());
 let x=m.get(text);
 if(x)return x;
 const t=text??'',paren=new Uint32Array(t.length+1),dollar=new Uint32Array(t.length+1);
 for(let i=0;i<t.length;i++){const c=t[i];paren[i+1]=paren[i]+(c==='('||c===')'?1:0);dollar[i+1]=dollar[i]+(c==='$'||c==='`'?1:0);}
 const names=new Map(),uses=new Map(),exported=new Set();
 const lead=/(?<=(?:^|[;&|\n])\s*(?:export\s+)?)/y;
 const val=/=(?:'([^'\s*?[\\]*)'|"([^"\s*?[$`\\]*)"|([^\s;&|<>()$`'"\\*?[{]*))(?=\s*(?:;|&&|\|\||\n|$))/y;
 for(const o of t.matchAll(/(?<![\w$]|\$\{)[A-Za-z_]\w*/g)){
  lead.lastIndex=o.index;val.lastIndex=o.index+o[0].length;
  const v=lead.test(t)&&val.exec(t),value=v?v[1]??v[2]??v[3]:'';
  let e=names.get(o[0]);if(!e)names.set(o[0],e={at:[],ok:true});
  e.at.push(o.index);e.ok&&=!!value&&!value.startsWith('-');
 }
 for(const o of t.matchAll(/\$(?:([A-Za-z_]\w*)|\{([A-Za-z_]\w*)\})/g)){const k=o[1]??o[2];if(!uses.has(k))uses.set(k,[]);uses.get(k).push(o.index);}
 const words=t.replace(/(^|[;&|\n])(\s*)export\s+([A-Za-z_]\w*)=/g,(_,p,w,k)=>{exported.add(k);return `${p}${w}${k}=`;}).replace(/['"\\]/g,'');
 x={ifs:/\bIFS\b/.test(t),tarOptions:/\bTAR_OPTIONS\b/.test(t),setters:VAR_SETTERS.test(words)||/\bprintf\b/.test(words)&&/(?:^|\s)-[A-Za-z]*v/.test(words),
  exported,names,uses,paren,dollar};
 m.set(text,x);
 return x;
}
// the count of the sorted places a in [from, to)
const placesIn=(a,from,to)=>{const lo=k=>{let l=0,h=a.length;while(l<h){const mid=(l+h)>>1;if(a[mid]<k)l=mid+1;else h=mid;}return l;};return lo(to)-lo(from);};
function fixedRef(t,text,facts){
 if(t?.start===undefined)return false;
 const m=/^\$(?:([A-Za-z_]\w*)|\{([A-Za-z_]\w*)\})$/.exec(text.slice(t.start,t.adjacent));
 if(!m)return false;
 const name=m[1]??m[2],e=facts.names.get(name);
 // every place of NAME is an assignment of fixed text before t, none after it (also one right after t)
 if(!e?.ok||e.at.at(-1)>=t.start||new RegExp(`^${name}(?!\\w)`).test(text.slice(t.adjacent,t.adjacent+name.length+1)))return false;
 const first=e.at[0];
 if(facts.paren[t.start]-facts.paren[first]>0||facts.ifs)return false;
 // no $ or backquote between the first assignment and t other than the uses of NAME
 if(facts.dollar[t.start]-facts.dollar[first]!==placesIn(facts.uses.get(name)??[],first,t.start))return false;
 return !facts.setters&&[...facts.exported].every(k=>k===name);
}
// Why the command (one reading, v: cw; tok(i): the token of cw[i]; lead: the wrapper words before cw) runs code that is
// not known, or null. reps: the strings that the input of xargs, find or parallel fills; xa: xargs or parallel appends
// its input; par: parallel runs it with its input. io: {piped, fds}: what its standard input gets from outside its own
// redirections (stdinCode), and whether a descriptor other than the standard input is open from exec. A literal code of
// an interpreter that is not a shell is also tested here (text: the command its tokens are in).
function unknownCode(v,cmd,io,bound,text){
 const {cw,lead=[]}=v,piped=io.piped;
 const f=filler(v,text),filled=f.filled;
 // A value supplied at runtime separates runs of literal arguments. Never join across it.
 const argsAfter=i=>cw.slice(i+1).map((w,j)=>{
  const k=i+1+j,t=v.tok(k);
  return t&&!filled(k)&&literalWord(t,text)?w:null;
 });
 // a file named by a literal path may be a named pipe that the Bash command makes (mkfifo), written by another command
 const stdin=()=>{const s=stdinCode(cmd,piped);return s?.file&&bound.fifo?{unknown:'mkfifoで作ったnamed pipeから読み得る'}:s;};
 const fromStdin=n=>{const s=stdin();return s?.unknown?UNKNOWN_CODE(`${n} が標準入力からcodeを読む：${s.unknown}`):null;};
 // a stream other than a pipe or a here-document may be open (a path that a variable names may be one: /dev/fd/3)
 const streams=()=>piped!=null||io.fds||cmd.redirs.some(r=>r.op.startsWith('<'));
 // M2: a relative path is resolved where the command runs (v.at); where that is not known, it may be a stream while one
 // is open. A module name (python -m) is not a path. pathAt: given whether the word is filled (a word before the command,
 // env GIT_CONFIG_GLOBAL=…, is tested by its own token: H2).
 const pathAt=(p,isFilled,module=false)=>{
  if(streamPath(p)||bound.fifo&&!module)return true;
  if(isFilled)return streams();
  if(module||/^[/~]/.test(p))return false;
  if(typeof v.at==='string')return streamPath(P.resolve(v.at,p));
  // not known where: a path that may name a stream from /dev or /proc (stdin, fd/3, 0, self/fd/0, or one going up)
  return streams()&&p.split('/').some(x=>/^(?:stdin|fd|\d+|self|thread-self|dev|proc|\.\.)$/.test(x));
 };
 const pathUnknown=(p,i,module=false)=>pathAt(p,i<cw.length&&filled(i),module);
 // env -S runs its string as the command
 const lt=i=>v.leadTok?.(i);
 // a variable before the command that gives a shell command or the settings of git
 // A lead word that holds the replacement string of xargs -I or find -exec takes its value from the input.
 const leadFilled=j=>{if((v.reps??[]).some(x=>String(lead[j]).includes(x)))return true;const e=expansionsOf(lt(j));return e===null||e?.any===true;};
 if(cw.length)for(let j=0;j<lead.length;j++){
  const w=lead[j];
  if(GIT_CONFIG_ENV.test(w)&&(!/^GIT_CONFIG(?:_GLOBAL|_SYSTEM)?=/.test(w)||leadFilled(j)||pathAt(w.slice(w.indexOf('=')+1),false)))return UNKNOWN_CODE(`${w.split('=')[0]} がgitの設定を変数・stream・環境で決める`);
  if(SHELL_ENV.test(w)&&(leadFilled(j)||stdin()?.unknown))return UNKNOWN_CODE(`${w.split('=')[0]} のshell commandが変数・コマンド置換・外からの標準入力で決まる`);
 }
 for(const s of splitStrings(lead)){
  const e=expansionsOf(lt(s.i));
  if(e===null||e?.any===true)return UNKNOWN_CODE('env -S の文字列が変数・コマンド置換で決まる');
 }
 if(!cw.length){
  // H3: a wrapper with no command after it: xargs with a wrapper after it and parallel run their input as the command;
  // sudo -s/-i (doas -s) run a shell that reads the standard input
  const x=lead.findLastIndex(w=>base(w)==='xargs');
  if(x>=0&&lead.slice(x+1).some(w=>WRAPPERS.has(base(w))&&!KEYWORDS.has(w)&&w!=='-'))return UNKNOWN_CODE('xargs の入力がcommandとして実行される');
  if(v.par)return UNKNOWN_CODE('parallel の入力がcommandとして実行される');
  for(let j=0;j<lead.length;j++){
   const w=base(lead[j]);
   if((w==='sudo'||w==='doas')&&shellOption(w,lead,j+1))return fromStdin(w);
  }
  return null;
 }
 if(f.name())return UNKNOWN_CODE('commandの名前が変数・コマンド置換・入力で決まる');
 const n=base(cw[0]);
 // busybox sh, toybox sh: the applet is the command
 if(APPLETS.has(n)&&cw.length>1)return unknownCode({...v,cw:cw.slice(1),tok:i=>v.tok(i+1),lead:[...lead,cw[0]]},cmd,io,bound,text);
 if(n==='parallel'||n==='sem'||n==='env_parallel'){const its=itemRuns(cw);return !its.cut&&!its.length?UNKNOWN_CODE(`${n} が入力をcommandとして実行する`):null;}
 if(n==='eval')return cw.slice(1).some((x,i)=>filled(i+1))?UNKNOWN_CODE('eval の内容が変数・コマンド置換・入力で決まる'):null;
 if(n==='source'||n==='.'){
  const i=cw[1]==='--'?2:1;
  if(cw[i]===undefined)return null;
  return pathUnknown(cw[i],i)?UNKNOWN_CODE(`${n} が標準入力・process substitution・変数で決まるpathのcodeを読む`):null;
 }
 if(STRING_RUNNERS.has(n)){
  const s=stringSource(n,cw);
  if(!s)return null;
  if(s.unread)return UNKNOWN_CODE(`${n} のoptionを読めず、実行する文字列が決まらない`);
  if(s.stdin)return fromStdin(n);
  // flock file command, BSD script file command: the command is read as a command (launchAt), its arguments as its own
  if(s.argv)return null;
  const at=s.from!==undefined?cw.slice(s.from).map((x,k)=>s.from+k):s.code.map(x=>x.i);
  return at.some(filled)?UNKNOWN_CODE(`${n} の実行する文字列が変数・コマンド置換・入力で決まる`):null;
 }
 const shell=SHELL.test(n)||OTHER_SHELL.test(n);
 if(!shell&&!INTERP.test(n)){
  // the script of sed or awk from a stream, a process substitution or a variable (with or without an input)
  if(/^(?:g?sed|[gmn]?awk)$/.test(n)&&!bound.fns?.has(cw[0]))for(const x of scriptWords(n,cw))
   if(filled(x.i)||x.file&&(x.value==='-'||pathUnknown(x.value,x.i)))return UNKNOWN_CODE(`${n} のscriptが標準入力・process substitution・変数で決まる`);
   else if(!x.file&&scriptRuns(n,x))return UNKNOWN_CODE(`${n} のscriptが、字句の定数でないcommand（変数・引数・環境・読んだ内容）を実行する`);
  // a git alias or setting that a shell runs: with a variable, a substitution or $ in its code, or an input from outside
  // (the shell may read it), it asks; the code written there is read (extraCode). A file of settings from a stream asks.
  if(n==='git'&&!bound.fns?.has(cw[0]))for(const p of gitSettings(cw).pairs){
   const why=p.env&&(gitShell(p)||GIT_FILE_KEY.test(p.key))?'環境変数で決まる':/[$`]/.test(p.key)||gitShell(p)&&(filled(p.i)||/[$`]/.test(p.value??''))?'変数・コマンド置換で決まる':
    gitShell(p)&&stdin()?.unknown?'外からの標準入力を読み得る':GIT_FILE_KEY.test(p.key)&&(filled(p.i)||pathUnknown(p.value??'',p.i))?'stream・変数で決まる':null;
   if(why)return UNKNOWN_CODE(`git の設定 ${p.key} のshell command・設定fileが${why}`);
  }
  // M2, H2: code or a command given in an option value, and the command a launcher starts (LAUNCHERS), when a variable, a
  // substitution or the input fills it; also code written there that holds a listed operation (not read as shell code)
  if(!LISTED_PROGRAM.test(n)&&!bound.fns?.has(cw[0])){
   for(const o of codeOptions(n,cw)){
    if(filled(o.i))return UNKNOWN_CODE(`${n} のoptionで渡すcode・commandが変数・コマンド置換・入力で決まる`);
    if(!o.shell&&(bound.optionDepth??0)>=INNER_DEPTH)bound.stopped=true;
    else if(!o.shell&&signs(o.v,bound)){
     // A generic -c/-e may contain a command or a literal process launch.
     // A message mentioning the same words does not execute them.
     const ctx={cwd:bound.cwd0,dir:typeof v.at==='string'?v.at:null};
     const option={optionDepth:(bound.optionDepth??0)+1};
     const op=[o.v,...literalLaunches(interpKind(n),o.v)].some(c=>nestedOperation(c,ctx,option));
     if(option.fetchedCode)bound.fetchedCode=true;
     if(option.stopped)bound.stopped=true;
     if(op)return sure(bound,UNKNOWN_CODE(`${n} のoptionで渡すcode（shellとして読まない）が一覧の操作を起動し得る`));
    }
    if(!o.shell&&runsCode(n,o.v)){
     const why=launchOperations([],argumentLaunches(argsAfter(o.i)),[],bound,v.at);
     if(why)return sure(bound,UNKNOWN_CODE(`${n} のoptionで渡すcodeが${why}`));
     return evaluates(bound,UNKNOWN_CODE(`${n} のoptionで渡すcode（shellとして読まない）が字句の定数でないcode・processを評価・起動し得る`));
    }
   }
   const ls=launchStarts(cw,v.reps??[]);
   if(ls&&(v.xa||v.par)&&(ls.join||!ls.starts.length))return UNKNOWN_CODE(`xargs・parallel の入力が ${n} の起動するcommandになる`);
   if(ls?.join&&ls.starts.some(k=>cw.slice(k).some((x,j)=>filled(k+j))))return UNKNOWN_CODE(`${n} の実行するcommandが変数・コマンド置換・入力で決まる`);
   // N2: a program that is not known to take its operands as data only (operandsData) may start any of them as a command
   // (gosu user "$c", hyperfine "$c", tmux new -d "$c", gtimeout 5 "$c"): an operand whose expansion is after its last /
   // (a command named by it: "$c", "./$c", "/usr/bin/$c"), one with an expansion whose first word names a shell, eval or a
   // program that starts a command (it may be run as shell code: "eval $c", "sh -c '$c'"), the input that xargs or
   // parallel puts in its place ({}) and the input from outside that they append ask. An option not known may take the next word or
   // not, so a word after an option is read too.
   // #2560: the words of for and select (for i in $(seq 1 9)) are the values of the loop variable, not a command: where
   // the body uses the variable, the command there is read as each use of a variable is (for c in $(cat f); do $c; done)
   // #2730: the word of case (case "$s" in PAT) …) is matched against the patterns, never run: the reserved word case
   // (reservedWord) with in after its word is not such a program; the commands of its branches are read like every other
   if(!ls&&!operandsData(n,cw)&&!((n==='for'||n==='select')&&/^[A-Za-z_]\w*$/.test(cw[1]??'')&&(cw[2]==='in'||cw.length===2))&&!(n==='case'&&cw[2]==='in'&&reservedWord(cmd,cw,/^case$/))){
    const append=v.par?!cw.some(x=>x.includes('{')):v.xa&&!(v.reps??[]).length&&!cw.some(x=>x.includes('{}'));
    // the input that they read from outside the Bash command (a pipe, a stream, a file of arguments)
    if(append&&(stdin()?.unknown||cmd.words.some(t=>/^(?:-a|--arg-file(?:=|$)|::::)/.test(word(t)))))return UNKNOWN_CODE(`xargs・parallel が末尾に足す入力を ${n} が起動するcommandにし得る`);
    const whole=i=>{
     const t=v.tok(i);
     if(t?.expand!==true)return (v.xa||v.par)&&(v.reps??[]).some(x=>cw[i]===x);
     const e=expansionsOf(t);
     if(e===null)return true;
     return e.tail||e.any&&launches(cw[i].trim().split(/\s+/)[0]??'');
    };
    for(let i=1;i<cw.length;i++)if((cw[i]==='-'||!cw[i].startsWith('-'))&&whole(i))return UNKNOWN_CODE(`${n} の引数が変数・コマンド置換・入力で決まる語で、起動するcommand・shellのcodeになり得る`);
   }
  }
  // The input that xargs or parallel appends (no replacement string) comes where the options and the script are read: it
  // passes only to a command known to take no code there (appendSafe) when it comes from outside the Bash command (a
  // pipe, a stream, a file of arguments) or from a variable or a substitution in the words of parallel.
  const appended=v.par?!cw.some(x=>x.includes('{')):v.xa&&!(v.reps??[]).length&&!cw.some(x=>x.includes('{}'));
  const outside=()=>stdin()||cmd.words.some(t=>/^(?:-a|--arg-file(?:=|$)|::::)/.test(word(t)))||v.par&&cw.some((x,i)=>i>0&&filled(i));
  if(appended&&!bound.fns?.has(cw[0])&&!appendSafe(n,cw)&&outside())
   return UNKNOWN_CODE(`xargs・parallel が末尾に足す入力が ${n} のscript・codeを受け取るoptionになり得る`);
  // A command that gets a standard input from outside the Bash command asks unless it is known to read it as data only
  // (consumes). The command that xargs or parallel runs does not get their input on its standard input.
  if(v.xa||v.par)return null;
  const s=stdin();
  if(!s?.unknown)return null;
  if(consumes(cw,filled,bound.fns,textFacts(bound,text))){
   // the files that tar or patch writes from an input from outside (their names are not known)
   if(UNPACKS.test(n))wrote(bound,'*');
   return null;
  }
  return UNKNOWN_CODE(`${n} が外からの標準入力を受け取り、dataとして読むだけと分かっているcommandではない：${s.unknown}`);
 }
 const src=shell?shellSource(cw):interpSource(n,cw);
 // #2708: the code is judged by its sinks (codeSinks), not by the words of its whole text. Its text stays a sign for a
 // command of the same Bash command that is not read (externalSign; review: it may run a file the code wrote)
 const lit=texts=>{
  if(shell)return null;
  // review 013 M1: every text is read (each literal launch and recursive delete is handed) before the first reason is given
  let why=null;
  for(const t of texts){const r=codeSinks(n,t,bound,v.at,0,src.code>0?argsAfter(src.code):[]);why??=r;}
  if(why)return sure(bound,UNKNOWN_CODE(`${n} のcode（shellとして読まない）が${why}`));
  if(texts.some(t=>runsCode(n,t))){
   if(texts.some(t=>evaluatesFetch(n,cw,t)))bound.fetchedCode=true;
   return evaluates(bound,UNKNOWN_CODE(`${n} のcode（shellとして読まない）が字句の定数でないcode・processを評価・起動し得る`));
  }
  // #2708: a module loaded by a value (require(process.argv[1]) "$F") is local code, as python3 "$X/fix.py" is; with a
  // value from the input (xargs, find, parallel, a standard input not written in the command) or the environment it
  // asks as before (#2686)
  if(texts.some(t=>loadsByValue(n,t))&&(v.xa||v.par||(v.reps??[]).some(x=>x&&cw.some(w=>w.includes(x)))||(src.code!==undefined&&stdin()?.unknown)||texts.some(t=>ENV_READ.test(t))))
   return evaluates(bound,UNKNOWN_CODE(`${n} のcode（shellとして読まない）が字句の定数でないcode・processを評価・起動し得る`));
  // #2708 (CodeRabbit): the module it loads may run the words after the code (require(process.argv[1]) ./r.cjs rm -rf /):
  // they are given to the other guards as a command, as an unread command's are
  // (CodeRabbit: a word given by an expansion does not keep the literal words after it from the guards: each run of
  // literal words, from each place after an expansion, is given as a command too)
  if(src.code!==undefined&&texts.some(t=>loadsByValue(n,t))){
   const s=src.code+2;let run=[];
   const flush=()=>{for(let k=0;k<run.length-1&&k<8;k++)hand(bound,run.slice(k).map(sq).join(' '),v.at);run=[];};
   for(let i=s;i<cw.length;i++){if(filled(i)){flush();continue;}run.push(cw[i]);}
   flush();
  }
  // review (new first review H1): code whose text names a listed operation may write it to a file that a later command
  // of the same Bash command runs (the interpreter's writes are not followed): that run is read as one it may have
  // changed (TOUCHED_SCRIPT: its text as now, and the signs of the Bash command, this code's text among them)
  // review (re-check 2 H2): in either order (a loop, a function or a pipeline runs a command written before the code after it)
  if(texts.some(t=>signs(t,bound))){
   (bound.signedSeqs??=new Set()).add(bound.seq);if((bound.nonData??[]).some(s=>s!==bound.seq))return SIGNED_USE;
   // review 008 H2: code that writes files, next to a program that reads default-named files (in either order)
   // (CodeRabbit: links are looked up where the interpreter runs, env -C sub, cd sub &&; a place not known is not looked up)
   const risk=Math.max(0,...texts.map(t=>writeRisk(n,t,typeof v.at==='string'?v.at:v.at===null?undefined:bound.cwd0)));
   if(risk){(bound.signedWrites??=[]).push({seq:bound.seq,risk});if((bound.loaders??[]).some(l=>l.seq!==bound.seq&&risk>=l.need))return SIGNED_USE;}
  }
  return null;
 };
 if(src.ambiguous)return cw.slice(1).some((x,i)=>filled(i+1))?UNKNOWN_CODE(`${n} のcodeが変数・コマンド置換・入力で決まる`):fromStdin(n);
 // Words that may become options (up to the word that gives the code or the script): an expansion that may be split into
 // words, or the input of xargs or parallel put at the start of a word, may give -c or -e with a code; the input that they
 // append when no word gives the code or the script comes where the options are read. A quoted expansion is one word (a
 // path), and so is the script named by $NAME set before it in the Bash command to one word of fixed text (fixedRef).
 // a shell reads no option after a literal -- (cat f | bash -s -- $ARGS: the words after it are positional)
 const dd=shell?cw.findIndex((x,j)=>j>=1&&x==='--'&&v.tok(j)?.expand===false):-1;
 const last=Math.min(src.file!==undefined?src.at:src.code!==undefined?src.code-1:cw.length-1,dd>0?dd-1:Infinity);
 // A whole process substitution (bash <(cat f)) is one word, a path: it is not split (review 006 M1)
 const procSub=i=>/^[<>]\([\s\S]*\)$/.test(v.tok(i)?.v??'')&&v.tok(i)?.start===undefined;
 for(let i=1;i<=last&&i<cw.length;i++)
  if(f.split(i)&&!procSub(i)&&!(i===src.at&&fixedRef(v.tok(i),text,textFacts(bound,text)))||(v.xa||v.par)&&(v.reps??[]).some(x=>x&&cw[i].startsWith(x)))
   return UNKNOWN_CODE(`${n} のoptionになり得る語が、分割される展開・xargs等の入力で決まる`);
 const appends=v.par?!cw.some(x=>x.includes('{')):v.xa&&!(v.reps??[]).length&&!cw.some(x=>x.includes('{}'));
 if(appends&&src.stdin)return UNKNOWN_CODE(`xargs・parallel が末尾に足す入力が ${n} のoption・codeになり得る`);
 if(src.code!==undefined){
  if(src.code<0)return v.xa?UNKNOWN_CODE(`${n} のcodeが入力で決まる`):null;
  if(filled(src.code)){
   if(shell)for(const c of stdin()?.texts??[]){
    const op=nestedOperation(c,{cwd:bound.cwd0,dir:v.at},bound);
    if(op)return sure(bound,op);
   }
   return UNKNOWN_CODE(`${n} のcodeが変数・コマンド置換・入力で決まる`);
  }
  return lit([src.glued?cw[src.code].slice(cw[src.code].indexOf('=')+1):cw[src.code]]);
 }
 // python3 -m or php -f as the last word: the input that xargs or parallel append gives the module or the file (H2)
 if(src.file!==undefined&&src.at>=cw.length)return appends?UNKNOWN_CODE(`xargs・parallel が末尾に足す入力が ${n} のmodule・fileになり得る`):null;
 // review 006 M1: a shell's script named by an expansion after a literal -- (bash -- "$X", bash -- $X) is code that is
 // not read, unless the name is set before it to fixed text (without --, the script word is read as the command's
 // name; find -exec and xargs -I fill it from the files they list, as before)
 const varScript=shell&&dd>0&&dd<src.at&&src.at<cw.length&&filled(src.at)&&!(v.reps??[]).some(x=>x&&cw[src.at]?.includes(x))&&!fixedRef(v.tok(src.at),text,textFacts(bound,text));
 if(src.file!==undefined)return varScript||pathUnknown(src.file,src.at,src.module)?UNKNOWN_CODE(`${n} が標準入力・process substitution・変数で決まるpathのcodeを読む`):null;
 const s=stdin();
 if(s?.unknown)return UNKNOWN_CODE(`${n} が標準入力からcodeを読む：${s.unknown}`);
 return s?.texts?lit(s.texts):null;
}
// Code of an interpreter that is not a shell that evaluates code or starts a process (eval, exec, system, Function,
// child_process, subprocess …) asks unless every argument of each such call is a written constant: a string without
// interpolation, a number, a list or a map of them, a keyword argument with one (subprocess.run(['git','log'],
// check=True), execSync('git status',{stdio:'inherit'})). Where the argument comes from is not listed: a variable, a
// call (fetch, readFileSync, file_get_contents), a backquote or a reference to the function (.then(eval), f=os.system)
// ask. compile, load, require and import only as a call that is not a method (re.compile, json.load pass); exec, spawn
// and fork of JavaScript only where a process module is named (a RegExp's exec is not one); a block (perl eval { … },
// instance_eval do) is not code from a string. A text that does not tokenize (an open quote) asks where it names one.
const API=/^(?:system2?|exec\w*|spawn\w*|popen\w*|Popen|shell_exec|passthru|proc_open|pcntl_exec|eval|evalFile|Function|runIn\w*Context|instance_eval|class_eval|module_eval|instance_exec|create_function|dofile|loadstring|loadfile|getoutput|getstatusoutput|check_output|check_call|create_subprocess_\w+|execute|qx|__import__|import_module|doShellScript|compile|load|require|import|Script|createScript|compileFunction|SourceTextModule|SyntheticModule|Worker|ShadowRealm|runsource|runcode|readpipe|posix_spawn\w*|startfile|include|include_once|require_once)$/;
const API_TEXT=/\b(?:system2?|exec\w*|spawn\w*|popen\w*|Popen|shell_exec|passthru|proc_open|pcntl_exec|eval\w*|Function|runIn\w*Context|instance_eval|class_eval|module_eval|instance_exec|create_function|dofile|loadstring|loadfile|getoutput|getstatusoutput|check_output|check_call|create_subprocess_\w+|execute|qx|__import__|import_module|doShellScript|subprocess|child_process)\b|`|%x/;
const PROC_MODULE=/\b(?:child_process|subprocess|Deno\.(?:run|Command)|Bun\.(?:spawn\w*|\$)|execa|shelljs)\b|\bBun\.\$/;
const JS_KINDS=new Set(['node','deno','bun']),INTERPOLATES=new Set(['perl','ruby','irb','php']);
// N1: a process or an evaluation reached by a name that is not a word of the code: an accessor that takes the name as
// a value (getattr, send, method, call_user_func, Reflect …) or a subscript whose key is not a written constant other than
// such a name, in code that names a process module, an evaluation or a builtins object. The methods of a process module
// (Open3.capture2, PTY.spawn, subprocess.*) are read as calls that start a process.
const ACCESSOR=/^(?:getattr|__getattribute__|send|__send__|public_send|method|instance_method|public_method|const_get|call_user_func(?:_array)?|Reflect|globals|vars|__dict__|can)$/;
const CAPABLE=/\b(?:child_process|subprocess|os|pty|posix|POSIX|Open3|PTY|Kernel|Process|IPC|vm|builtins|__builtins__|globalThis|global|window|Deno|Bun|execa|shelljs|pexpect|commands|system|exec\w*|spawn\w*|popen\w*|eval\w*|Function|readpipe|passthru|shell_exec|proc_open)\b/;
// #2708: a string that is only the name of a process function, an evaluation or a module that holds one
const SINK_NAME=/^(?:system2?|exec(?:Sync|File\w*|v\w*|l\w*)?|spawn\w*|popen\w*|Popen|shell_exec|passthru|proc_open|pcntl_exec|eval|Function|getoutput|getstatusoutput|check_output|check_call|child_process|subprocess|__import__|import_module|os|posix|builtins|__builtins__|vm|runInThisContext|runInNewContext)$/;
const NAMED_API=/^(?:system2?|exec\w*|spawn\w*|popen\w*|Popen|shell_exec|passthru|proc_open|pcntl_exec|eval\w*|Function|runIn\w*Context|instance_eval|class_eval|module_eval|getoutput|getstatusoutput|check_output|check_call|call|run|capture\w*|pipeline\w*|readpipe|child_process|subprocess|__import__|import_module|Script|compileFunction)$/;
const PROC_OBJECT=/^(?:Open3|PTY|subprocess|pty|pexpect)$/;
// N1: the calls that give the values of a module as a list or make an accessor from a name (Object.values(cp)[5](…),
// operator.methodcaller("system", c)(os)); N5: the words before a [ that opens a list, not a subscript (for d in [ … ]).
const VALUE_LIST=/^(?:attrgetter|itemgetter|methodcaller)$/,LIST_KEYWORDS=/^(?:in|of|not|and|or|is|return|yield|await|if|elif|else|while|until|unless|when|then|do|case|print|puts|echo|lambda|assert)$/;
const LITERAL_ID=/^(?:True|False|None|true|false|null|nil|undefined)$/,STRING_PREFIX=/^(?:[rRbBuU]|[rR][bB]|[bB][rR])$/,ARGS_END=/^(?:or|and|if|unless|until|while|then)$/;
// The tokens of the code: strings (q: the quote, body), words (w: letters, digits, _ $ @), line breaks (nl), spaces and
// other characters (p). A comment (# in perl, python, ruby, php and R; // in JavaScript and php) is dropped. null: a
// quote is not closed.
// #2708: where the reading with the block comments, the regular expressions and the triple quotes does not tokenize (a /
// read as a regular expression that was a division), the reading without them is tried
function codeTokens(t,kind,strict=false){
 const r=tokensOf(t,kind,strict);
 return r===null&&!strict?tokensOf(t,kind,true):r;
}
function tokensOf(t,kind,strict){
 const out=[],js=JS_KINDS.has(kind),hash=!js,slash=js||kind==='php';
 for(let i=0;i<t.length;){
  const c=t[i];
  if(c==='\n'){out.push({k:'nl',s:i});i++;continue;}
  if(c===' '||c==='\t'||c==='\r'){i++;continue;}
  if(hash&&c==='#'&&t[i-1]!=='$'||slash&&c==='/'&&t[i+1]==='/'){while(i<t.length&&t[i]!=='\n')i++;continue;}
  // #2708: a block comment of JavaScript and php (an open one does not tokenize)
  if(!strict&&slash&&c==='/'&&t[i+1]==='*'){const e=t.indexOf('*/',i+2);if(e<0)return null;i=e+2;continue;}
  // #2708: a regular expression of JavaScript where a value cannot end (as codeMask reads it) is a literal
  if(!strict&&js&&c==='/'&&regexStart(t,i,out)){const j=regexEnd(t,i);if(j>0){out.push({k:'str',q:'/',body:t.slice(i+1,j),s:i});i=j+1;continue;}}
  if(c==='"'||c==="'"||c==='`'){
   // #2708: python's triple quotes (a docstring, a text with ' or " in it) are one string
   const q=!strict&&kind==='python'&&t.startsWith(c.repeat(3),i)?c.repeat(3):c;
   let j=i+q.length;
   for(;j<t.length&&!t.startsWith(q,j);j++)if(t[j]==='\\')j++;
   if(j>=t.length)return null;
   out.push({k:'str',q:c,body:t.slice(i+q.length,j),s:i});i=j+q.length;continue;
  }
  if(/[\w$@]/.test(c)){let j=i+1;while(j<t.length&&/[\w$@]/.test(t[j]))j++;out.push({k:/^\d/.test(c)?'num':'w',v:t.slice(i,j),s:i});i=j;continue;}
  out.push({k:'p',v:c,s:i});i++;
 }
 return out;
}
// #2708: where a / opens a regular expression of JavaScript (after a token that cannot end a value), and the place of
// its closing / (-1: not closed on the line)
function regexStart(t,i,out){
 const a=out.at(-1);
 if(!a)return true;
 // CodeRabbit: of is a keyword only after the name or pattern it binds (for (x of /re/)); a variable named of divides
 if(a.k==='w')return a.v==='of'?!!out.at(-2)&&(out.at(-2).k==='w'||/^[\]}]$/.test(out.at(-2).v)):/^(?:return|typeof|case|in|void|delete|throw|new|yield|await)$/.test(a.v);
 // #2708 (CodeRabbit): after a postfix ++ or -- (n++ / 2) the / divides
 const b=out.at(-2),c=out.at(-3);
 if((a.v==='+'||a.v==='-')&&b?.v===a.v&&b.s===a.s-1&&c&&(c.k==='w'||c.k==='num'||c.v===')'||c.v===']'))return false;
 return a.k==='p'&&/[(,=:[!&|?{};+\-*%<>~^]/.test(a.v);
}
function regexEnd(t,i){
 let cls=false;
 for(let j=i+1;j<t.length&&t[j]!=='\n';j++){if(t[j]==='\\'){j++;continue;}if(t[j]==='[')cls=true;else if(t[j]===']')cls=false;else if(t[j]==='/'&&!cls)return j;}
 return -1;
}
// The tokens of the argument at place k (from 0) of the call whose name is toks[x] (with or without parentheses; a
// my/our/local before it is skipped), or null when it is not one token. At most OPEN_TOKENS tokens are read (null past
// them), so nested calls are read in linear time.
const OPEN_TOKENS=64;
function openArg(toks,x,k){
 const paren=toks[x+1]?.v==='(';
 let y=paren?x+2:x+1,n=0,start=y,depth=0;
 for(;y<toks.length;y++){
  if(y-x>OPEN_TOKENS)return null;
  const a=toks[y];
  if(a.k==='nl'&&!paren)break;
  if(a.v==='('||a.v==='['||a.v==='{'){depth++;continue;}
  if(a.v===')'||a.v===']'||a.v==='}'){if(!depth)break;depth--;continue;}
  if(!depth&&(a.v===';'||a.k==='w'&&ARGS_END.test(a.v)))break;
  if(!depth&&a.v===','){if(n===k)break;n++;start=y+1;}
 }
 if(n!==k)return null;
 const arg=toks.slice(start,y).filter(a=>!(a.k==='w'&&/^(?:my|our|local)$/.test(a.v)));
 return arg.length===1?arg[0]:null;
}
// perl's quote-like operators whose text is data to the code (perlop, "Quote and Quote-like Operators" and "Regexp
// Quote-Like Operators"): q, qw, qq, the pattern of m, qr and s, a bare /…/ where a term is expected (print if /x/,
// $s =~ /x/), the lists of tr and y, and the replacement of s without /e (s/a\(b\)/spawn(x)/ writes the text spawn(x)).
// Each is read as '' in its place, and the parts that are code are read after the text: the replacement of s with /e (with
// /ee its value is evaluated again, which asks: eval($&)), a code block of a pattern ((?{…}), (??{…}), (*{…})), and, where
// the delimiter is not ', an interpolation that may run code as the text is built (@{[ … ]}, ${\ … }, a subscript:
// $h{f()}, $a[f()]). qx and backquotes are left as they are (they run a command). A part that is not closed, or a word
// that may be a name rather than the operator (a hash key, a method, a sub's name, -s, a variable), leaves the text as
// it was (read as before). The argument of eval, evalbytes and CORE::eval (owner: evalの中は元のまま読む) is code that
// perl runs: nothing in it is replaced (read as before), from the word to a ; , ) ] } at depth 0 or or, and, xor, if,
// unless, while, until, for, foreach; the body of each string in it (q, qq, qw, '…', "…") is also read as code after the
// text (eval 'system($c)'; in qq and "…", \$ \@ \\ \" are the characters that eval reads). eval { … } is a block, not
// a string. An argument that is empty or not closed leaves the whole text as it was.
const PERL_QUOTE=/^(?:s|m|qr|tr|y|q|qq|qw)$/,PERL_PAIRS={'(':')','[':']','{':'}','<':'>'};
const PERL_TERM_WORD=/^(?:if|unless|and|or|not|xor|split|grep|map|return|while|until|when|print|push|unshift|join)$/;
const PERL_BLOCK=/\(\?\??\{|\(\*\{/,PERL_INTERP=/[@$]\{|[@$][\w:]+(?:->)?[[{]/;
function perlCode(t){
 // the index of the closing delimiter of a part that starts at p (nested pairs counted, \ escapes), or -1
 const close=(p,d)=>{
  const c=PERL_PAIRS[d];let depth=0;
  for(let j=p;j<t.length;j++){
   if(t[j]==='\\'){j++;continue;}
   if(c&&t[j]===d)depth++;
   else if(t[j]===(c??d)){if(!depth)return j;depth--;}
  }
  return -1;
 };
 // the operator w whose first delimiter is at k: {end, code}, or null when a part is not closed
 const quoted=(w,k)=>{
  const d=t[k],e1=close(k+1,d);
  if(e1<0)return null;
  const p1=t.slice(k+1,e1);
  let p2=null,d2=d,end=e1+1;
  if(w==='s'||w==='tr'||w==='y'){
   let s=end;
   // CodeRabbit: a # between the two parts (a comment, s{x} # c\n {y}) leaves the text as it was
   if(PERL_PAIRS[d]){while(s<t.length&&/\s/.test(t[s]))s++;d2=t[s];if(d2===undefined||/[\w\s#]/.test(d2))return null;s++;}
   const e2=close(s,d2);
   if(e2<0)return null;
   p2=t.slice(s,e2);end=e2+1;
  }
  let f=end;while(f<t.length&&/[a-zA-Z]/.test(t[f]))f++;
  const flags=t.slice(end,f),list=w==='tr'||w==='y'||w==='q'||w==='qw';
  // the code is read on lines of its own (a # in the text before it does not hide it); a value that interpolates (a
  // variable in qq, a pattern or the replacement of s///r) is not a constant: "$x" in its place
  let code='';
  if(!list&&(PERL_BLOCK.test(p1)&&w!=='qq'||d!=="'"&&PERL_INTERP.test(p1)))code+=`\n;${p1};\n`;
  // CodeRabbit: the value of a match, a substitution (s///r) or tr comes from the input ($_), so only q and qw (and qq
  // without interpolation) are constants
  let value=w!=='q'&&w!=='qw'&&(w!=='qq'||d!=="'"&&/[$@]/.test(p1));
  if(w==='s'){
   const e=(flags.match(/e/g)??[]).length;
   if(e)code+=`\n;${p2};\n${e>1?'eval($&);\n':''}`;
   else if(d2!=="'"&&PERL_INTERP.test(p2))code+=`\n;${p2};\n`;
  }
  return {end:f,code,value,body:p1};
 };
 // whether a term (not an operator) is expected at j: a / there starts a pattern
 const term=j=>{
  let k=j-1;while(k>=0&&/\s/.test(t[k]))k--;
  if(k<0)return true;
  // a word after a sigil, $#, ->, :: or ' (a variable, a method, a name in a package) is an operand: the / after it divides
  if(/\w/.test(t[k])){let s=k;while(s>0&&/\w/.test(t[s-1]))s--;return !/[$@%&*#:'>]$/.test(t.slice(0,s).trimEnd())&&PERL_TERM_WORD.test(t.slice(s,k+1));}
  return /[(,;{!=~&|?:]/.test(t[k]);
 };
 // the body of a string in the argument of eval, as code on lines of its own
 const evalCode=(body,interp)=>`\n;${interp?body.replace(/\\([$@\\"])/g,'$1'):body};\n`;
 // CodeRabbit: a here-document (<<END, <<'END', <<~"END") is not read for its bounds: the text is read as it was
 if(/<<~?\s*(?:["'`]?[A-Za-z_]|["'`])/.test(t))return t;
 // ev: inside the argument of eval (depth: of brackets in it; any: a part of it seen)
 // CodeRabbit: the text before a word or a / is read without the comments just before it (sub # c\n s {…}: s is the name
 // of the sub); cStart: where the last comments (with only spaces between them) start, sig: something read since them
 let out='',tail='',last=0,i=0,ev=null,cStart=-1,sig=true;
 while(i<t.length){
  const c=t[i];
  if(c==='#'&&t[i-1]!=='$'){if(sig)cStart=i;sig=false;while(i<t.length&&t[i]!=='\n')i++;continue;}
  const ref=sig?i:cStart;
  if(!/\s/.test(c))sig=true;
  if(c==='"'||c==="'"||c==='`'){let j=i+1;for(;j<t.length&&t[j]!==c;j++)if(t[j]==='\\')j++;if(j>=t.length)return t;if(ev){ev.any=true;if(c!=='`')tail+=evalCode(t.slice(i+1,j),c==='"');}i=j+1;continue;}
  let at,w;
  if(/[A-Za-z_]/.test(c)){
   let j=i;while(j<t.length&&/\w/.test(t[j]))j++;
   w=t.slice(i,j);
   const pre=t[i-1]??'';
   let k=j;while(k<t.length&&/\s/.test(t[k]))k++;
   const d=t[k],before=t.slice(0,ref).trimEnd();
   if(/^(?:eval|evalbytes)$/.test(w)&&!/\w/.test(pre)){
    if(!ev&&!(w==='eval'&&d==='{'))ev={depth:0,any:false};
    i=j;continue;
   }
   if(ev&&!ev.depth&&/^(?:or|and|xor|if|unless|while|until|for|foreach)$/.test(w)&&!/\w/.test(pre)){if(!ev.any)return t;ev=null;i=j;continue;}
   if(ev)ev.any=true;
   // CodeRabbit: a method or a name after spaces ($o-> s(…), Foo:: s) is not the operator
   if((PERL_QUOTE.test(w)||w==='qx')&&/\w/.test(c)&&!/[\w$@%&*:>#'-]/.test(pre)&&!/\bsub$|->$|::$|[$@%&*]$/.test(before)&&d!==undefined&&/[^\w\s]/.test(d)&&!/[,;)}\]>]/.test(d)&&!(d==='='&&t[k+1]==='>')&&!(k>j&&/[=#]/.test(d)))at=k;
   else{i=j;continue;}
  }
  else if(c==='/'&&term(ref)){w='m';at=i;}
  else{
   // the argument ends at a ; or , at its depth 0, or at a bracket that closes outside it (eval q{1}) . q{x} is not in it)
   if(ev){
    if(/[([{]/.test(c))ev.depth++;
    else if(/[)\]}]/.test(c)&&--ev.depth<0||!ev.depth&&(c===';'||c===',')){if(!ev.any)return t;ev=null;}
    else if(!/\s/.test(c)&&!/[)\]}]/.test(c))ev.any=true;
   }
   i++;continue;
  }
  const r=quoted(w,at);
  if(!r)return t;
  // in the argument of eval the text is kept (read as before), and the body of a string is also read as code
  if(ev){ev.any=true;if(w==='q'||w==='qq'||w==='qw')tail+=evalCode(r.body,w==='qq');i=r.end;continue;}
  // CodeRabbit: qx runs its text as a command: it is read as a backquoted command (its text is not perl code, and a #
  // in it is not a comment)
  if(w==='qx'){if(r.body.includes('`'))return t;out+=`${t.slice(last,i)}\`${r.body}\``;i=last=r.end;continue;}
  // CodeRabbit: a constant keeps its text as a written constant ('…'), so what reads it later sees it (open's mode
  // q{|-} is a pipe)
  out+=`${t.slice(last,i)}${r.value?'"$x"':`'${r.body.replace(/[\\']/g,'\\$&')}'`}`;tail+=r.code;i=last=r.end;
 }
 if(ev&&(ev.depth||!ev.any))return t;
 return last||tail?`${out+t.slice(last)}\n${tail}`:t;
}
// #2708: the names a process module is bound to, read in one pass of the tokens: x = require('child_process'),
// x = __import__('os'), x = importlib.import_module('subprocess'), import subprocess as x
const HELD_MODULE=/^(?:node:)?(?:child_process|vm|module|worker_threads|os|subprocess|builtins|pty|posix)$/,HELD_IMPORT=new Set(['child_process','vm','os','subprocess','builtins','pty','posix']);
function heldModules(toks){
 const held=new Set(),w=(y,v)=>toks[y]?.k==='w'&&(v===undefined||toks[y].v===v),p=(y,v)=>toks[y]?.k==='p'&&toks[y].v===v;
 for(let x=0;x<toks.length;x++){
  if(w(x)&&p(x+1,'=')&&!p(x+2,'=')){
   // the callee may be qualified (importlib.import_module): skip one name and a dot
   let y=x+2;if(w(y)&&p(y+1,'.'))y+=2;
   if(w(y)&&['require','import','__import__','import_module'].includes(toks[y].v)&&p(y+1,'(')&&toks[y+2]?.k==='str'&&HELD_MODULE.test(toks[y+2].body))held.add(toks[x].v);
  }
  if(w(x,'import')&&w(x+1)&&HELD_IMPORT.has(toks[x+1].v)&&w(x+2,'as')&&w(x+3))held.add(toks[x+3].v);
  // #2708 (CodeRabbit): an ES module's namespace or default import (import * as cp from 'node:child_process', import cp from …)
  if(w(x,'import')){
   let y=x+1;if(p(y,'*')&&w(y+1,'as'))y+=2;
   if(w(y)&&w(y+1,'from')&&toks[y+2]?.k==='str'&&HELD_MODULE.test(toks[y+2].body))held.add(toks[y].v);
  }
 }
 return held;
}
// #2708 (two tiers; astra's review of the design): the reflections that reach a process or an evaluation without its
// name: an attribute or a method named by a value or by the name of one (getattr(m, n), getattr(os, 'system'),
// Kernel.send(n), main->can($m), call_user_func($f), $f(…)); the tables of names (globals()[k], vars(m)[k], sys.modules[k],
// __dict__[k], globalThis[k], Reflect.*); the routes to the builtins or the loader (__builtins__, __subclasses__,
// __globals__, .constructor(…), process.binding, process.dlopen, module._load, getBuiltinModule); modules that run code
// they load (runpy, pickle, marshal, dill, ctypes, cffi, inspector, wasi); perl's method named by a value
// (->$m). A literal name that names no capability on a plain value (getattr(p, 'name'), attrgetter('size')) is not one.
const REFLECT_MODULES=/^(?:runpy|pickle|cPickle|marshal|dill|shelve|ctypes|cffi|inspector|node:inspector|wasi|node:wasi)$/;
function reflects(kind,toks){
 const w=(y,v)=>toks[y]?.k==='w'&&(v===undefined||toks[y].v===v),p=(y,v)=>toks[y]?.k==='p'&&toks[y].v===v;
 const capWord=s=>CAPABLE.test(s)&&!/^os$/.test(s)||capName(s)||SINK_NAME.test(s);
 const plainName=y=>plainStr(toks,y)&&!capWord(toks[y].body)&&(p(y+1,')')||p(y+1,','));
 const js=JS_KINDS.has(kind),rb=kind==='ruby'||kind==='irb';
 for(let x=0;x<toks.length;x++){
  const a=toks[x];
  if(a.k==='str'&&(p(x-1,'(')&&(w(x-2,'require')||w(x-2,'import')||w(x-2,'import_module')||w(x-2,'__import__'))||w(x-1,'from')&&js)&&REFLECT_MODULES.test(a.body))return true;
  if(a.k!=='w')continue;
  const v=a.v,dot=p(x-1,'.');
  if(kind==='python'&&(w(x-1,'import')||w(x-1,'from'))&&REFLECT_MODULES.test(v))return true;
  if(kind==='python'&&!dot&&/^(?:getattr|delattr|setattr)$/.test(v)&&p(x+1,'(')){
   // the attribute (the second argument) a literal that names no capability, of an object that is not a module held
   let y=x+2,d=0;for(;y<toks.length;y++){const u=toks[y].v;if(u==='('||u==='['||u==='{')d++;else if(u===')'||u===']'||u==='}'){if(!d)break;d--;}else if(u===','&&!d)break;}
   if(!p(y,',')||!plainName(y+1)||/^(?:modules|__\w+)$/.test(toks[y+1].body)||toks.slice(x+2,y).some(b=>b.k==='w'&&capWord(b.v)))return true;
   continue;
  }
  if(kind==='python'&&!dot&&/^(?:attrgetter|methodcaller)$/.test(v)&&p(x+1,'(')&&!plainName(x+2))return true;
  if(kind==='python'&&!dot&&/^(?:globals|vars|locals)$/.test(v)&&p(x+1,'(')){const e=callEnd(toks,x+1);if(e<0||p(e+1,'[')||p(e+1,'.'))return true;continue;}
  if(/^(?:__builtins__|__builtin__|builtins|__subclasses__|__globals__|__getattribute__|__dict__|__mro__|__bases__|__code__|__closure__|__loader__|__spec__)$/.test(v))return true;
  if(kind==='python'&&v==='modules'&&dot&&w(x-2,'sys'))return true;
  if(js&&!dot&&v==='Reflect'&&p(x+1,'.'))return true;
  if(js&&!dot&&/^(?:globalThis|global|window|self)$/.test(v)&&(p(x+1,'[')||p(x+1,'.')&&w(x+2)&&(capWord(toks[x+2].v)||/^(?:process|require|module|Function|eval|constructor)$/.test(toks[x+2].v))))return true;
  if(js&&dot&&/^(?:constructor|binding|_linkedBinding|dlopen|_load|_resolveFilename|_compile|mainModule|getBuiltinModule|__proto__)$/.test(v))return true;
  if(js&&!dot&&v==='getBuiltinModule')return true;
  if(rb&&/^(?:send|__send__|public_send|method|instance_method|public_method|const_get|instance_variable_get|define_method|eval|binding)$/.test(v)){
   // a literal symbol or string that names no capability (obj.send(:name), send('size'))
   const y=p(x+1,'(')?x+2:x+1;
   const sym=p(y,':')&&w(y+1)&&!capWord(toks[y+1].v);
   if(!(sym||plainStr(toks,y)&&!capWord(toks[y].body)))return true;
   continue;
  }
  if(kind==='perl'&&(v==='can'&&(dot||p(x-1,'>'))||v==='UNIVERSAL'))return true;
  if(kind==='php'&&!dot&&/^(?:call_user_func|call_user_func_array|create_function|forward_static_call|forward_static_call_array|array_map|array_walk|usort|preg_replace_callback)$/.test(v)&&p(x+1,'(')&&!(w(x+2)&&p(x+3,',')||plainName(x+2)))return true;
  if(kind==='php'&&v.startsWith('$')&&p(x+1,'(')&&!p(x-1,'>'))return true;
  if(kind==='perl'&&p(x-1,'>')&&p(x-2,'-')&&v.startsWith('$'))return true;
 }
 return false;
}
// #2686, #2708 (the narrow reading of #2686 is now the only one): node's require(x) and import(x) of a value are not
// counted themselves, but the module they load may
// be a process module (child_process): the code is then read as code that names one (proc, capable), so what it calls
// on the module is read as before; a subscript of a plain name (d[k]) is not counted in code that names no process
// module (python's os alone).
function runsCode(n,t){
 if(interpKind(n)==='perl')t=perlCode(t);
 const kind=interpKind(n),toks=codeTokens(t,kind),js=JS_KINDS.has(kind);
 // #2708: a module loaded by a value (not one literal string: require('./a.json') is not one) may be child_process
 const byValue=js&&/\b(?:require|import)\s*\(\s*(?!(["'])[^"'\\$`\n]*\1\s*\))/.test(t);
 if(!toks)return API_TEXT.test(t);
 // #2708: the words of a process or an evaluation count where they are code (not in a string or a comment: print('os
 // is a word') does not make d[k] ask); the name of a process module counts in a string too (require('child_process'))
 const named=PROC_MODULE.test(t),mask=codeMask(t,kind),bare=t.split('').map((c,i)=>mask[i]===1?c:' ').join('');
 // a string that is only such a name (call_user_func("system", …), my $m="system") names one too
 const proc=byValue||named,capable=byValue||named||CAPABLE.test(bare)||toks.some(a=>a.k==='str'&&SINK_NAME.test(a.body));
 // #2708: the names that hold a process module or an object of evaluation (const cp=require('child_process'), import
 // subprocess as sp): a subscript of them asks as one of the module's name does
 const held=heldModules(toks);
 // #2708 (two tiers, astra): a reflection reaches a process or an evaluation without naming one; it is read in any code
 if(reflects(kind,toks))return true;
 // a process function given another name (const {execSync:x}, from os import system as s)
 if(proc&&/\b(?:exec\w*|spawn\w*|fork)\s*:/.test(t)||/\bimport\b[^\n]*\bas\b/.test(t)&&/\b(?:system|exec\w*|spawn\w*|popen|Popen|run|call|check_output|getoutput)\s+as\b/.test(t))return true;
 const lit=a=>a.k==='num'||a.k==='str'&&a.q!=='`'&&!(INTERPOLATES.has(kind)&&a.q==='"'&&/[$@]|#\{/.test(a.body));
 const at=y=>toks[y];
 for(let x=0;x<toks.length;x++){
  const k=toks[x];
  // perl, ruby and php run a backquoted command: with interpolation it is not written in the code
  if(k.k==='str'&&k.q==='`'&&!js){if(/[$@]|#\{/.test(k.body))return true;continue;}
  // a subscript (after a name, a call or another subscript; a [ after a keyword opens a list) whose key is not a number
  // (a sign, a slice) or a written constant other than the name of a process or an evaluation, in code that names one
  // #2708: of a plain name only where the name is one of them (os.__dict__[k], cp[k]); a subscript of data (d[k]) does not
  // ask: a call of what it gives (d[k](c)) is a call whose callee is not a name (below)
  if(k.k==='p'&&k.v==='['&&capable&&x>0&&(at(x-1).k==='w'&&!LIST_KEYWORDS.test(at(x-1).v)&&(CAPABLE.test(at(x-1).v)||ACCESSOR.test(at(x-1).v)||held.has(at(x-1).v))||at(x-1).k==='str'||at(x-1).v===')'||at(x-1).v===']')){
   let y=x+1,strs=0,ok=true;
   for(;y<toks.length&&y-x<=OPEN_TOKENS&&at(y).v!==']';y++){
    const a=at(y);
    if(a.k==='num'||a.k==='p'&&/^[-+:]$/.test(a.v))continue;
    if(lit(a)&&a.k==='str'&&!NAMED_API.test(a.body)&&!strs++)continue;
    ok=false;break;
   }
   if(!ok||at(y)?.v!==']'||strs&&y-x>2)return true;
  }
  // N1: a call whose callee is not a name, in code that names a process or an evaluation: the result of a call or a
  // subscript called (f(x)(y), Object.values(cp)[5](c), ->can(…)->(…)); perl's call through a reference (&$f(…), &{…})
  if(k.k==='p'&&k.v==='('&&capable&&x>0&&(at(x-1).v===')'||at(x-1).v===']'||at(x-1).v==='>'&&at(x-2)?.v==='-'&&/^[)\]}]$/.test(at(x-3)?.v??'')))return true;
  if(kind==='perl'&&k.k==='p'&&k.v==='&'&&at(x-1)?.v!=='&'&&at(x+1)?.s===k.s+1&&(at(x+1).k==='w'&&at(x+1).v.startsWith('$')||at(x+1).v==='{'))return true;
  if(k.k!=='w')continue;
  const name=k.v,prev=at(x-1);
  if(capable&&(VALUE_LIST.test(name)||/^(?:values|entries)$/.test(name)&&prev?.v==='.'&&at(x-2)?.v==='Object'))return true;
  // an accessor called without an object (send, method on self) or whose object or arguments name a process, an
  // evaluation or a module that holds one (getattr(os,"system"), Kernel.send(:system, c)); s.send(b"x") is a method
  if(capable&&ACCESSOR.test(name)){
   if(prev?.v!=='.'&&prev?.v!=='>'&&prev?.v!==':')return true;
   const names=a=>a&&(a.k==='w'&&(CAPABLE.test(a.v)||NAMED_API.test(a.v))||a.k==='str'&&(CAPABLE.test(a.body)||NAMED_API.test(a.body)));
   if(names(at(prev.v==='>'||prev.v===':'&&at(x-2)?.v===':'?x-3:x-2)))return true;
   if(at(x+1)?.v==='('){
    let y=x+2,depth=0;
    for(;y<toks.length&&y-x<=OPEN_TOKENS;y++){const a=at(y);if(a.v==='(')depth++;else if(a.v===')'&&!depth--)break;if(names(a))return true;}
    if(y>=toks.length||y-x>OPEN_TOKENS)return true;
   }
   continue;
  }
  // perl and ruby open a pipe to a command: perl's mode (the second argument) and ruby's path (the first, of Kernel#open)
  // must be a written constant without |
  if(name==='open'&&(kind==='perl'||kind==='ruby'||kind==='irb')&&!(prev?.v==='.'&&at(x-2)?.k==='w'&&at(x-2).v!=='Kernel')){
   const arg=openArg(toks,x,kind==='perl'?1:0);
   if(!arg||!lit(arg)||/\|/.test(arg.body))return true;
   continue;
  }
  const method=prev?.v==='.'&&PROC_OBJECT.test(at(x-2)?.v??'');
  if(!(API.test(name)||method||proc&&/^(?:fork|run|call|Command)$/.test(name)||kind==='julia'&&name==='run'))continue;
  if(js&&/^(?:exec|spawn)/.test(name)&&!proc)continue;
  // #2708 (as #2686 did for narrow): a module loaded by a value is local code, as a script run by its path (python3
  // "$X/fix.py"); the content written from outside before it is WRITTEN_USE's (readsAsData)
  if(js&&/^(?:require|import)$/.test(name)||kind==='python'&&/^(?:__import__|import_module)$/.test(name))continue;
  // CodeRabbit (PR #2695): on a module loaded by a value, a call of a process function is not read by its arguments (a
  // literal joined by + is not one word of the list)
  if(byValue&&prev?.v==='.'&&/^(?:exec\w*|spawn\w*|fork)$/.test(name))return true;
  if(prev?.v==='.'&&/^(?:compile|load|require|import)$/.test(name))continue;
  if(prev?.k==='w'&&/^(?:def|function|sub|import|from)$/.test(prev.v))continue;
  const nx=at(x+1);
  if(/eval|exec$/.test(name)&&(nx?.v==='{'||nx?.v==='do'))continue;
  // include and require_once are php's (ruby's include Math mixes in a module); php's include and require need no (
  if(/^(?:include|include_once|require_once)$/.test(name)&&kind!=='php')continue;
  if(/^(?:require|import|compile|load)$/.test(name)&&nx?.v!=='('&&!(kind==='php'&&/^require/.test(name)))continue;
  // a name in a list of names (const {execSync}=…, from subprocess import run, PIPE)
  if((prev?.v==='{'||prev?.v===',')&&(nx?.v==='}'||nx?.v===','||nx?.k==='nl'||nx===undefined))continue;
  const paren=nx?.v==='(';
  // #2708: a process whose program is a literal word of ARGV_DATA (it takes no command from its arguments; a list whose first
  // word is it; execFile and spawn with it): the values after it are its arguments, data (subprocess.run(['git','log',r]),
  // spawnSync('ls',[d])); git only with a subcommand that reads. With another keyword (shell=True, executable=) as before.
  if(paren){const e=argvData(toks,x,js,name);if(e>0){x=e;continue;}}
  // a method called with no arguments runs what its object holds (vm.Script(…).runInThisContext(), a compiled code)
  if(paren&&at(x+2)?.v===')'&&prev?.v==='.'&&!/^(?:fork|wait\w*|load|require|import)$/.test(name))return true;
  let y=paren?x+2:x+1,depth=0,args=0,ok=true,closed=!paren;
  for(;y<toks.length;y++){
   const a=at(y);
   if(a.k==='nl'){if(paren||depth)continue;break;}
   if(paren&&depth===0&&a.v===')'){closed=true;break;}
   if(!paren&&depth===0&&(a.v===';'||a.v==='}'||a.v===')'||a.v==='&'||a.v==='|'||a.k==='w'&&ARGS_END.test(a.v)))break;
   if(a.v==='['||a.v==='{'){depth++;continue;}
   if(a.v===']'||a.v==='}'){if(!depth){ok=false;break;}depth--;continue;}
   if(lit(a)&&(a.k!=='str'||plainStr(toks,y))){args++;continue;}
   if(a.k==='p'&&/^[,:=>+\-.]$/.test(a.v))continue;
   if(a.k==='w'){
    const b=at(y+1);
    if(LITERAL_ID.test(a.v)){args++;continue;}
    // a keyword argument or a key (check=True, stdio:'inherit'), a string prefix (r'…', b"…"; not f"…")
    if(b?.k==='p'&&(b.v===':'||b.v==='='&&at(y+2)?.v!=='='))continue;
    if(STRING_PREFIX.test(a.v)&&b?.k==='str'&&b.s===a.s+a.v.length)continue;
   }
   ok=false;break;
  }
  if(!ok||!closed||!paren&&!args)return true;
  x=y;
 }
 return kind==='ruby'&&/%x[({[|<]/.test(t)&&/#\{/.test(t)||kind==='osascript'&&/\bdo\s+shell\s+script\s+(?!"[^"\\]*"\s*(?:$|\n))/.test(t);
}
// #2708: whether the code loads a module by a value (node's require(x), import(x); python's __import__(x), import_module(x))
function loadsByValue(n,t){
 const kind=interpKind(n),toks=codeTokens(t,kind);
 if(!toks)return false;
 const js=JS_KINDS.has(kind),names=js?/^(?:require|import)$/:kind==='python'?/^(?:__import__|import_module)$/:null;
 if(!names)return false;
 return toks.some((a,x)=>a.k==='w'&&names.test(a.v)&&toks[x+1]?.v==='('&&!(litStr(toks[x+2])&&toks[x+3]?.v===')')&&toks[x-1]?.v!=='.'||a.k==='w'&&a.v==='import_module'&&toks[x+1]?.v==='('&&!litStr(toks[x+2]));
}
// review 008 H2 (the decision on option 1, narrowed): the programs that may read a default-named config, hook or build file
// (git's config and hooks with any subcommand, a Makefile, package.json, Cargo.toml and build.rs, conftest.py, .envrc).
// Next to interpreter code that names a listed operation and writes files, in the same Bash command and in the code, they
// are not data programs (writtenUse, unknownCode, runText and codeSinks read this one table)
const DEFAULT_LOADERS=/^(?:git|make|gmake|npm|npx|yarn|pnpm|cargo|pytest|py\.test|direnv)$/;
// Whether the code may write a file (review 009 H4, the decision on option 1: a closed list of reads, not of writes). The
// code writes nothing only when every call in it is known not to write: an open with a literal read mode (open(p),
// open(p, 'r'), Path(p).open(), fs.openSync(p, 'r'), perl's open(F, '<', p), fopen(p, 'r'), File.open(p)), a call of a
// file module that only reads or names paths (READ_FILE_CALLS: os.path.*, os.listdir, fs.readFileSync, Path.read_text …),
// another call of the closed list SAFE_CALLS (print, len, json.loads, str and list methods, re …) or of a function the
// code defines. Any other call (an unlisted one, a write mode, a mode or a flag given by a value, os.write of a
// descriptor, fs.writeSync), code that does not tokenize, and a process the code starts that is not known to write
// nothing (tee, cp, a shell's redirection) may write.
const FILE_MODULES=/^(?:os|shutil|pathlib|Path|PurePath|fs|fsp|promises|io|codecs|tempfile|File|FileUtils|IO|Dir|Pathname|glob|zipfile|tarfile|sqlite3|pickle|shelve|dbm)$/;
const READ_FILE_CALLS=/^(?:Path|PurePath|PurePosixPath|Pathname|path|join|dirname|basename|abspath|realpath|relpath|normpath|expanduser|expandvars|exists|isfile|isdir|islink|isabs|getsize|getmtime|splitext|split|commonpath|getcwd|listdir|scandir|walk|stat|lstat|getenv|fspath|environ|cpu_count|getpid|uname|read|read_text|read_bytes|readlines|readline|is_file|is_dir|iterdir|glob|rglob|resolve|absolute|with_name|with_suffix|with_stem|relative_to|as_posix|joinpath|home|cwd|match|parts|parent|name|suffix|stem|readFileSync|readFile|readdirSync|readdir|existsSync|statSync|lstatSync|realpathSync|accessSync|access|readlinkSync|exist\?|exists\?|file\?|directory\?|readlines|foreach|basename|extname|expand_path|absolute_path|entries|children|pwd|iglob|escape)$/;
const SAFE_CALLS=new RegExp('^(?:'+('print printf println say puts p pp echo len str int float bool list dict set tuple frozenset sorted reversed range enumerate zip map filter any all min max sum abs round repr format isinstance issubclass type hasattr callable iter next chr ord hex oct bin divmod hash id input '+
 'read readline readlines strip lstrip rstrip split rsplit splitlines join replace replaceAll lower upper title capitalize casefold startswith endswith find rfind index rindex count encode decode partition rpartition center ljust rjust zfill isdigit isalpha isalnum isspace isupper islower expandtabs translate maketrans format_map '+
 'get items keys values append extend insert pop update add setdefault discard sort clear copy group groups groupdict span start end '+
 'loads dumps load dump compile match search sub subn findall finditer fullmatch escape quote unquote urlparse urlencode parse_qs '+
 'log error warn info debug table dir parse stringify assign fromEntries entries from isArray of parseInt parseFloat isNaN isFinite String Number Boolean Array Object Map Set Date RegExp Error TypeError URL URLSearchParams TextDecoder TextEncoder Symbol BigInt '+
 'forEach reduce reduceRight some every findIndex findLast includes indexOf lastIndexOf slice splice push shift unshift concat trim trimStart trimEnd toLowerCase toUpperCase padStart padEnd repeat matchAll test at charAt charCodeAt codePointAt substring substr toString toFixed toISOString valueOf has delete flat flatMap fill normalize localeCompare '+
 'floor ceil trunc sqrt random now getTime exit cwd require resolve relative extname isAbsolute dirname basename then catch finally all allSettled race '+
 'gsub each each_line each_with_index chomp chop to_s to_i to_f to_a to_h to_sym downcase upcase start_with end_with length size first last empty nil include select reject collect inject each_char lines chars bytes scan freeze '+
 'lc uc lcfirst ucfirst sprintf substr defined exists keys values wantarray ref bless die warn local my our '+
 'strlen str_replace explode implode json_decode json_encode preg_match preg_replace preg_split var_dump print_r array_map array_filter array_keys array_values in_array file_get_contents trim rtrim ltrim strtolower strtoupper strpos substr_count sprintf intval').split(' ').join('|')+')$');
const READ_MODE=/^(?:r|rb|rt|br|tr|rU|U|<|rs)$/;
function openReads(toks,x,kind){
 const e=callEnd(toks,x+1);if(e<0)return false;
 const recv=toks[x-1]?.v==='.'?toks[x-2]:null;
 // a method open of a path object (Path(p).open('a')) has no path argument: every argument is a mode or a keyword
 const pathFirst=!recv||/^(?:File|fs|io|codecs|IO|builtins)$/.test(recv.v??'');
 if(recv&&recv.v==='os')return false;
 let d=0,start=x+2;const pos=[];
 for(let y=x+2;y<=e;y++){
  const v=toks[y].v;
  if(y===e||!d&&v===','){if(y>start)pos.push([start,y]);start=y+1;continue;}
  if(v==='('||v==='['||v==='{')d++;else if(v===')'||v===']'||v==='}')d--;
 }
 for(const [i,[a,b]] of pos.entries()){
  // a keyword: only mode=, flags= with a literal read mode change what is opened; the others (encoding=) do not
  if(toks[a].k==='w'&&toks[a+1]?.v==='='&&toks[a+2]?.v!=='='){
   if(/^(?:mode|flags?|flag)$/.test(toks[a].v)&&!(b===a+3&&plainStr(toks,a+2)&&READ_MODE.test(toks[a+2].body)))return false;
   continue;
  }
  const one=b===a+1&&plainStr(toks,a);
  if(kind==='perl'){
   // open(F, '<', p), open(my $fh, '<p'): the handle first; a mode or a path with no > | + after it; a value only after '<'
   if(i===0)continue;
   if(one){if(/^\s*(?:[>|+]|.*\|\s*$)/.test(toks[a].body))return false;continue;}
   if(i===2&&pos[1]&&b>a&&toks[pos[1][0]].body==='<')continue;
   return false;
  }
  if(i===0&&pathFirst)continue;
  if(!one||!READ_MODE.test(toks[a].body))return false;
 }
 return true;
}
const READ_ONLY=/^(?:cat|head|tail|ls|grep|egrep|fgrep|wc|jq|diff|cmp|stat|file|echo|printf|pwd|which|date|uname|whoami|id|true|false|test|\[|basename|dirname|realpath|readlink)$/;
// review (owner's constraint after 009: no unnecessary confirmation): the risk of what signed code writes, by its targets.
// 0 nothing written; 1 only documents (README.md, a draft .txt: no program loads them as code); 2 other files (a script,
// a Makefile, package.json: make, npm, pytest and a git hook may run them); 3 a target not known (a value, a program
// that writes, a call not read) or a file git reads as its configuration or hooks (.git/…, a gitconfig, a hooks directory,
// .husky, .pre-commit-config.yaml). A loader asks from its need: git with a subcommand that only reads (status, diff,
// log: no hook runs, only its configuration) from 3; git with any other subcommand (commit runs hooks) and the other
// loaders from 2.
// re-check 011: the calls whose result is text, the string methods that keep it text, the file functions that write (a name
// passed as a value) and the calls that make a link
const STR_RESULT=/^(?:read|read_text|readFileSync|getvalue|dumps|stringify|join|format|decode|toString|String|str|repr|sub|gsub|quote|dedent|indent|sprintf|basename|dirname|abspath|relpath|normpath|realpath|expanduser|expandvars|as_posix|fspath|extname|relative|getenv|check_output|strftime|isoformat|hexdigest)$/;
const STR_KEEP=/^(?:replace|replaceAll|strip|lstrip|rstrip|lower|upper|trim|trimStart|trimEnd|toLowerCase|toUpperCase|slice|substring|substr|title|capitalize|casefold|center|ljust|rjust|zfill|padStart|padEnd|repeat|normalize|removeprefix|removesuffix|translate|expandtabs|concat|chomp|encode)$/;
const FILE_WRITE_NAME=/write|append|copy|move|rename|link|remove|unlink|rm|mkdir|touch|replace|truncate|chmod|chown|open|create|put|dump|save|cp$/i;
const LINK_CALL=/^(?:symlink|symlinkSync|link|linkSync|symlink_to|hardlink_to|mklink|make_symlink|ln_s|ln|ln_sf)$/;
const DOC_TARGET=/\.(?:md|markdown|mdx|txt|rst|adoc|asciidoc|org|csv|tsv|log|html?|svg|png|jpe?g|gif|webp|pdf|diff|patch)$/i;
// (a place not known, cd "$W" && …, is not looked up: a place that cannot be read adds no confirmation by itself, owner
// 2026-12-29: 不要に承認確認が増えることは許可できません)
function linkedPath(cwd,p){
 if(!cwd)return false;
 try{
  let root;try{root=fs.realpathSync(cwd);}catch{return false;}
  for(let cur=path.resolve(root,p);;cur=path.dirname(cur)){
   let st;try{st=fs.lstatSync(cur);}catch{if(cur===path.dirname(cur))return false;continue;}
   // (CodeRabbit: a file with another hard link, notes.md and .git/config, writes both)
   return st.isSymbolicLink()||st.isFile()&&st.nlink>1||fs.realpathSync(cur)!==cur;
  }
 }catch{return true;}
}
function pathRisk(p){
 const segs=p.split(/[\\/]+/),b=segs.at(-1)??'';
 // (names compared without case: the file system of macOS and Windows does not tell .GIT from .git)
 // review (re-check 011 H6): the files of a git directory anywhere (d/HEAD, d/config: git -C d takes d as one; git takes a
 // directory as one only with a HEAD, so the names of its folders are not needed: re-check 012 M1)
 if(segs.some(s=>/^\.git$|hook|^\.husky$/i.test(s))||/^(?:config|HEAD|commondir|gitdir|packed-refs|config\.worktree)$/i.test(b)||/gitconfig$|^\.gitmodules$|^\.pre-commit-config\.ya?ml$/i.test(b)||/(?:^|\/)git\/(?:config|attributes)$/i.test(p))return 3;
 // pytest collects test*.txt as doctests by default
 return DOC_TARGET.test(b)&&!/^test.*\.txt$/i.test(b)?1:2;
}
function loaderNeed(cw){
 if(base(cw[0]??'')!=='git')return 2;
 // an option that names the configuration, the repository or the programs (-c, --git-dir=…, --exec-path) may read any file
 let i=1;while(/^-/.test(cw[i]??'')){if(!/^(?:-C|--no-pager|-P|--no-optional-locks|--paginate|-p|--no-replace-objects|--literal-pathspecs)$/.test(cw[i]))return 2;i+=cw[i]==='-C'?2:1;}
 return GIT_READS.test(cw[i]??'')?3:2;
}
// the arguments of the call whose ( is at o: arrays of tokens at depth 0
function callArgs(toks,o){
 const e=callEnd(toks,o);if(e<0)return null;
 const out=[];let d=0,s=o+1;
 for(let y=o+1;y<=e;y++){const v=toks[y].v;if(y===e||!d&&v===','){if(y>s)out.push(toks.slice(s,y));s=y+1;continue;}if(v==='('||v==='['||v==='{')d++;else if(v===')'||v===']'||v==='}')d--;}
 return out;
}
// The literal paths an expression of the code may name (each value of a name assigned more than once: p = 'a.md' … p =
// 'b.md'): a plain string, a name assigned to them, os.path.join, path.join, Path(…), their / and +; null when one is not
// known (a value, a parameter, a loop's name, a compound assignment p += …), at most 16 paths
// the arrow => of JavaScript (two tokens, = and >, side by side)
const arrowAt=(toks,y)=>toks[y]?.v==='='&&toks[y+1]?.v==='>'&&toks[y+1].s===toks[y].s+1;
function writeTargetResolver(toks){
 const assigned=new Map(),bound=new Set();
 for(let x=1;x<toks.length;x++){
  const a=toks[x-1];
  if(a.k!=='w')continue;
  // p += 'x', p |= …: not known
  if(/^[-+*/%|&^.]=?=?$/.test(toks[x].v)&&toks[x].v.endsWith('=')&&toks[x].v.length>1||/^[-+*/%|&^.]$/.test(toks[x].v)&&toks[x+1]?.v==='='&&toks[x].s+1===toks[x+1].s){bound.add(a.v);continue;}
  if(toks[x].v!=='='||toks[x+1]?.v==='='||arrowAt(toks,x))continue;
  const prev=toks[x-2];
  if(prev&&!(prev.k==='nl'||prev.v===';'||/^(?:const|let|var|my|our|local)$/.test(prev.v))){bound.add(a.v);continue;}
  let y=x+1,d=0;const ex=[];
  for(;y<toks.length;y++){const v=toks[y].v;if(!d&&(toks[y].k==='nl'||v===';'||v===','))break;if(v==='('||v==='['||v==='{')d++;else if(v===')'||v===']'||v==='}')d--;ex.push(toks[y]);}
  (assigned.get(a.v)??assigned.set(a.v,[]).get(a.v)).push(ex);
 }
 // (CodeRabbit) a name assigned another way (p, = […], p: str = …, (p := …), a, p = …) is not known: every word left of a
 // top-level = that is not the name alone
 {let s=0;for(let x=0;x<=toks.length;x++){if(x<toks.length&&toks[x].k!=='nl'&&toks[x].v!==';')continue;let d=0;
  for(let y=s;y<x;y++){const v=toks[y].v;if(v==='('||v==='['||v==='{')d++;else if(v===')'||v===']'||v==='}')d--;
   if(!d&&v==='='&&toks[y+1]?.v!=='='&&!/[=!<>+\-*/%|&^.:]/.test(toks[y-1]?.v??'')&&!arrowAt(toks,y)){
    const lhs=toks.slice(s,y).filter(b=>!(b.k==='w'&&/^(?:const|let|var|my|our|local)$/.test(b.v)));
    if(lhs.length!==1)for(const b of lhs)if(b.k==='w')bound.add(b.v);
    break;}}
  s=x+1;}}
 // (CodeRabbit) p := … anywhere in a statement, also right of an assignment (x = (p := …))
 for(let y=1;y<toks.length;y++)if(toks[y].v===':'&&toks[y+1]?.v==='='&&toks[y+1].s===toks[y].s+1&&toks[y-1]?.k==='w')bound.add(toks[y-1].v);
 // a name bound another way (for p in …, with … as p) is not known
 for(let x=0;x<toks.length;x++){const a=toks[x];if(a.k==='w'&&/^(?:for|as|foreach)$/.test(a.v)&&toks[x+1]?.k==='w')bound.add(toks[x+1].v);}
 // the parameters of the functions the code defines (def r(f, …), function r(f, …), const r = (f, …) => …): a parameter
 // takes the arguments at its place in every call of that function (none when the code does not call it); a function used
 // other than by a call, exported (export …), decorated (@…, which may call it) or a method (python's class body, a
 // __name__: called by the language) is not known. A parameter's name used outside its function's body is not known
 const params=new Map(),fnNames=new Map(),opaque=new Set(),spans=new Map();
 const col=y=>{let l=y;while(l>0&&toks[l-1].k!=='nl')l--;return l>0?toks[y].s-toks[l-1].s-1:toks[y].s;};
 const hasClass=toks.some(b=>b.k==='w'&&b.v==='class');
 for(let x=0;x<toks.length;x++){
  const a=toks[x];let name=null,o=-1;
  if(a.k==='w'&&/^(?:def|function)$/.test(a.v)&&toks[x+1]?.k==='w'&&toks[x+2]?.v==='('){name=toks[x+1].v;o=x+2;}
  else if(a.k==='w'&&/^(?:const|let|var)$/.test(a.v)&&toks[x+1]?.k==='w'&&toks[x+2]?.v==='='&&toks[x+3]?.v==='('){
   const e=callEnd(toks,x+3);if(e>0&&arrowAt(toks,e+1)){name=toks[x+1].v;o=x+3;}
  }
  else if(a.k==='w'&&/^(?:const|let|var)$/.test(a.v)&&toks[x+1]?.k==='w'&&toks[x+2]?.v==='='&&toks[x+3]?.v==='function'&&toks[x+4]?.v==='('){name=toks[x+1].v;o=x+4;}
  if(name===null)continue;
  const ps=callArgs(toks,o)??[];
  fnNames.set(name,o);
  // the function's body: python's lines indented deeper than the def, JavaScript's braces (or an arrow's expression)
  const pe=callEnd(toks,o);let end;
  if(a.v==='def'){const c0=col(x);end=toks.length-1;for(let y=pe+1;y<toks.length;y++)if(toks[y].k!=='nl'&&toks[y-1]?.k==='nl'&&col(y)<=c0){end=y-1;break;}}
  else{let b=pe+1;if(arrowAt(toks,b))b+=2;if(toks[b]?.v==='{')end=callEnd(toks,b);else{let d=0;for(end=b;end<toks.length;end++){const v=toks[end].v;if(v==='('||v==='['||v==='{')d++;else if(v===')'||v===']'||v==='}'){if(--d<0)break;}else if(!d&&(v===';'||toks[end].k==='nl'))break;}end--;}}
  if(pe<0||end<0)opaque.add(name);
  if(a.v==='def'&&(hasClass&&col(x)>0||/^__\w+__$/.test(name)))opaque.add(name);
  for(const p of ps)if(p.length===1&&p[0].k==='w')(spans.get(p[0].v)??spans.set(p[0].v,[]).get(p[0].v)).push([o,end<0?o:end]);
  let s=x;while(s>0&&toks[s-1].k==='nl')s--;
  if(toks[x-1]?.v==='export'||toks[x-1]?.v==='async'&&toks[x-2]?.v==='export')opaque.add(name);
  else if(s>0){let l=s-1;while(l>0&&toks[l-1].k!=='nl')l--;if(toks[l]?.v?.startsWith('@'))opaque.add(name);}
  for(const [i,p] of ps.entries()){if(p.length===1&&p[0].k==='w')(params.get(p[0].v)??params.set(p[0].v,[]).get(p[0].v)).push({name,i});else for(const b of p)if(b.k==='w')bound.add(b.v);}
 }
 const callsOf=new Map();
 for(const [name,o] of fnNames){
  const cs=[];let other=false;
  for(let x=0;x<toks.length;x++){
   const a=toks[x];if(a.k!=='w'||a.v!==name||x+1===o)continue;
   if(toks[x+1]?.v==='('&&toks[x-1]?.v!=='.')cs.push(callArgs(toks,x+1));
   else if(!/^(?:def|function|const|let|var)$/.test(toks[x-1]?.v??''))other=true;
  }
  callsOf.set(name,other||opaque.has(name)?null:cs);
 }
 for(const [v,ss] of spans)for(let x=0;x<toks.length;x++)if(toks[x].k==='w'&&toks[x].v===v&&toks[x-1]?.v!=='.'&&!ss.some(([p,q])=>x>=p&&x<=q)){bound.add(v);break;}
 const MAX=16;
 const all=ps=>ps.every(p=>p!==null)?ps:null;
 const product=(lists,sep)=>{let out=[''];for(const [i,l] of lists.entries()){const next=[];for(const a of out)for(const b of l)next.push(i?a+sep+b:b);if(next.length>MAX)return null;out=next;}return out;};
 const ex=(ts,depth)=>{
  if(depth>3||!ts?.length)return null;
  // (CodeRabbit: a string with an escape, '\x2egit/config', is not read as written)
  if(ts.length===1&&litStr(ts[0])&&!/\$\{|#\{|\\/.test(ts[0].body??''))return [ts[0].body];
  if(ts.length===1&&ts[0].k==='w'){
   const v=ts[0].v;if(bound.has(v))return null;
   const as=[...(assigned.get(v)??[])];
   for(const {name,i} of params.get(v)??[]){const cs=callsOf.get(name);if(!cs)return null;for(const c of cs){if(!c?.[i])return null;as.push(c[i]);}}
   // a parameter of a function the code never calls takes no value
   if(!as.length)return params.has(v)&&!assigned.has(v)?[]:null;
   const vs=all(as.map(a=>ex(a,depth+1)));return vs&&vs.flat().length<=MAX?vs.flat():null;
  }
  // a + b, a / b (pathlib): each part known
  for(const op of ['+','/']){
   let d=0;const parts=[];let s=0;
   for(let y=0;y<ts.length;y++){const v=ts[y].v;if(v==='('||v==='['||v==='{')d++;else if(v===')'||v===']'||v==='}')d--;else if(!d&&v===op){parts.push(ts.slice(s,y));s=y+1;}}
   if(parts.length){parts.push(ts.slice(s));const ps=all(parts.map(p=>ex(p,depth+1)));return ps&&product(ps,op==='/'?'/':'');}
  }
  // os.path.join(…), path.join(…), Path(…), pathlib.Path(…), path.resolve(…)
  const o=ts.findIndex(b=>b.v==='(');
  if(o>0&&ts.at(-1).v===')'&&/^(?:join|resolve|Path|PurePath|PurePosixPath)$/.test(ts[o-1].v)){
   const as=callArgs(ts,o);if(!as?.length)return null;
   const ps=all(as.map(p=>ex(p,depth+1)));return ps&&product(ps,'/');
  }
  return null;
 };
 const r=ts=>ex(ts,0);r.assigned=assigned;r.bound=bound;return r;
}
// A write found by writeRisk (writeTarget): its target is added (true), or it is not known (false). The handle methods (f.write,
// f.writelines) write where their open did (judged at the open).
const TARGET_ARG={open:0,openSync:0,fopen:0,writeFileSync:0,appendFileSync:0,writeFile:0,appendFile:0,createWriteStream:0,file_put_contents:0,
 copyFileSync:1,copyFile:1,cpSync:1,cp:1,renameSync:1,rename:1,replace:1,copy:1,copy2:1,copyfile:1,move:1,copytree:1,symlink:1,symlinkSync:1,link:1,linkSync:1};
function writeTarget(toks,x,recv,name,targets,resolve,isModule){
 // (a module's write, fs.write(fd, …) and File.write(p, …), is not a handle's)
 if(/^(?:write|writelines|flush|close|truncate|end)$/.test(name)&&recv&&!isModule(recv.v))return true;
 // a method of a path (Path('x').write_text(…), p.write_text(…), Path('x').open('w')): the path is its receiver
 if(/^(?:write_text|write_bytes|touch|open|mkdir)$/.test(name)&&recv&&!(name==='open'&&isModule(recv.v))){
  let recvToks;
  if(recv.v===')'){let d=0,y=x-2;for(;y>=0;y--){const v=toks[y].v;if(v===')')d++;else if(v==='('&&--d===0)break;}let s=y-1;while(s>0&&(toks[s-1].v==='.'||toks[s].v==='.'))s--;recvToks=toks.slice(Math.max(0,s),x-1);}
  else recvToks=[recv];
  const p=resolve(recvToks);if(p===null)return false;targets.push(...p);return true;
 }
 const i=TARGET_ARG[name];if(i===undefined)return false;
 const as=callArgs(toks,x+1);if(!as?.[i])return false;
 const p=resolve(as[i]);if(p===null)return false;targets.push(...p);return true;
}
function writeRisk(n,t,cwd){
 const kind=interpKind(n),toks=codeTokens(kind==='perl'?perlCode(t):t,kind);
 if(!toks)return 3;
 const spans=[];
 for(const c of literalLaunches(kind,t,spans)){
  if(/[>|;&`$(]/.test(c))return 3;
  const ws=c.trim().split(/\s+/).map(w=>w.replace(/^'|'$/g,'')),b=base(ws[0]??'');
  // CodeRabbit: git with an option that writes a file (git log --output=…, format-patch -o) is not a read
  if(!(b==='git'?GIT_READS.test(ws[1]??'')&&!ws.some(w=>/^(?:--output(?:-directory)?(?:=|$)|-o)/.test(w)):READ_ONLY.test(b)))return 3;
 }
 // the functions the code defines (def f, function f, sub f, const f = (…) => …): their bodies are read here too. A name
 // bound to a value (const w = fs.writeSync) is not one
 const defined=new Set();
 const stmtEnd=x=>{let y=x;while(y<toks.length&&toks[y].k!=='nl'&&toks[y].v!==';')y++;return y;};
 for(let x=0;x<toks.length;x++){
  const a=toks[x];if(a.k!=='w'||toks[x+1]?.k!=='w')continue;
  if(/^(?:def|function|sub|class)$/.test(a.v))defined.add(toks[x+1].v);
  else if(/^(?:const|let|var)$/.test(a.v)&&toks[x+2]?.v==='='&&toks.slice(x+3,stmtEnd(x)).some((b,y)=>arrowAt(toks,x+3+y)||b.v==='function'))defined.add(toks[x+1].v);
 }
 // review (new first 010 H4): the names that hold a file module (import shutil as sh, const f = require('fs'), import *
 // as f from 'fs') and the names imported from one (from shutil import copy, const {writeSync: w} = require('fs')),
 // with the name each stands for: a call of one is read as the module's (copy is shutil.copy, not a list's copy)
 const modAlias=new Set(),fromFile=new Map();
 const FILE_SPEC=/^(?:node:)?(?:fs|fs\/promises|fs-extra|graceful-fs|os|shutil|pathlib|io|codecs|tempfile|fileutils|pathname)$/;
 for(let x=0;x<toks.length;x++){
  const a=toks[x];if(a.k!=='w')continue;
  if(a.v==='import'&&kind==='python'){
   // import shutil as sh, import os, pathlib as p
   for(let y=x+1,e=stmtEnd(x);y<e;y++)if(toks[y].v==='as'&&toks[y+1]?.k==='w'&&FILE_MODULES.test(toks[y-1]?.v??''))modAlias.add(toks[y+1].v);
   continue;
  }
  if(a.v==='from'&&kind==='python'&&FILE_MODULES.test(toks[x+1]?.v??'')){
   // from shutil import copy, move as mv; from os import replace
   const e=stmtEnd(x);
   for(let y=x+2;y<e;y++){const b=toks[y];if(b.k!=='w'||b.v==='import'||b.v==='as')continue;if(toks[y-1]?.v==='as')continue;const as=toks[y+1]?.v==='as'?toks[y+2]?.v:b.v;fromFile.set(as,b.v);}
   continue;
  }
  if(JS_KINDS.has(kind)&&(a.v==='require'||a.v==='import'||a.v==='from')){
   const e=stmtEnd(x),strTok=toks.slice(x,Math.min(e,x+4)).find(b=>b.k==='str');
   if(!strTok||!FILE_SPEC.test(strTok.body??''))continue;
   // the statement's start to here: const f = require('fs'), const {a, b: c} = require('fs'), import f, {a as c} from 'fs'
   let s=x;while(s>0&&toks[s-1].k!=='nl'&&toks[s-1].v!==';')s--;
   const head=toks.slice(s,x);let inBraces=false;
   for(let y=0;y<head.length;y++){
    const b=head[y];
    if(b.v==='{'){inBraces=true;continue;}if(b.v==='}'){inBraces=false;continue;}
    if(b.k!=='w'||/^(?:const|let|var|import|as|from|require)$/.test(b.v))continue;
    if(inBraces){if(head[y+1]?.v===':'||head[y+1]?.v==='as')continue;const orig=head[y-1]?.v===':'||head[y-1]?.v==='as'?head[y-2]?.v:b.v;fromFile.set(b.v,orig);}
    else modAlias.add(b.v);
   }
  }
 }
 const isModule=v=>FILE_MODULES.test(v??'')||modAlias.has(v);
 const targets=[],resolve=writeTargetResolver(toks);
 // review (re-check 011 H4): a method that writes a file on a path object (Path(p).replace(q), fs-extra's copy) has the
 // name of a string's or a list's method; it is that method only when its receiver is known to be a string: a literal, the
 // result of a call that gives text (read, read_text, readFileSync, json.dumps, join, basename …), a string method of one,
 // or a name every assignment of which is one. Any other receiver may write
 const recvTokens=e=>{let y=e;for(let n=0;n<64&&y>=0;n++){const v=toks[y].v;
  if(v===')'||v===']'){let d=0;for(;y>=0;y--){const u=toks[y].v;if(u===')'||u===']')d++;else if(u==='('||u==='['){if(--d===0)break;}}y--;if(toks[y]?.k==='w')y--;}
  else if(toks[y].k==='w'||toks[y].k==='str')y--;else break;
  if(toks[y]?.v==='.')y--;else break;}
  return toks.slice(y+1,e+1);};
 const strName=(v,seen)=>{if(seen.has(v))return true;if(resolve.bound.has(v))return false;const as=resolve.assigned.get(v);if(!as?.length)return false;seen.add(v);const r=as.every(a=>strExpr(a,seen));seen.delete(v);return r;};
 const strExpr=(ts,seen)=>{
  if(!ts?.length||seen.size>8)return false;
  let d=0;const parts=[];let s=0;
  for(let y=0;y<ts.length;y++){const v=ts[y].v;if(v==='('||v==='['||v==='{')d++;else if(v===')'||v===']'||v==='}')d--;else if(!d&&v==='+'){parts.push(ts.slice(s,y));s=y+1;}}
  if(parts.length){parts.push(ts.slice(s));return parts.some(p=>p.length===1&&p[0].k==='str'||strExpr(p,seen));}
  const last=ts.at(-1);
  if(ts.length===1)return last.k==='str'||last.k==='w'&&strName(last.v,seen);
  if(last.k==='w'&&ts.at(-2)?.v==='.')return /^(?:name|stem|suffix|text|stdout|stderr|body|message)$/.test(last.v);
  if(last.v!==')'&&last.v!==']')return false;
  let o=ts.length-1;d=0;for(;o>=0;o--){const u=ts[o].v;if(u===')'||u===']')d++;else if(u==='('||u==='['){if(--d===0)break;}}
  if(o<0)return false;
  if(last.v===']')return strExpr(ts.slice(0,o),seen);
  const callee=ts[o-1];if(callee?.k!=='w')return false;
  if(STR_RESULT.test(callee.v))return true;
  return STR_KEEP.test(callee.v)&&ts[o-2]?.v==='.'&&strExpr(ts.slice(0,o-2),seen);
 };
 // the statements that import or require: their names are not uses
 const importAt=x=>{let s=x;while(s>0&&toks[s-1].k!=='nl'&&toks[s-1].v!==';')s--;if(/^(?:import|from)$/.test(toks[s]?.v??''))return true;for(let y=s;y<toks.length&&toks[y].k!=='nl'&&toks[y].v!==';';y++)if(toks[y].v==='require')return true;return false;};
 // the words that start a statement or join one in ruby, perl and php, not a call without parentheses
 const NOT_CALL=/^(?:if|elsif|elif|else|unless|while|until|for|foreach|do|end|and|or|not|then|return|my|our|local|use|no|require|include|sub|def|class|module|begin|rescue|ensure|when|case|in|qw|q|qq|eq|ne|lt|gt|le|ge|cmp|x|undef|nil|true|false|self|new|lambda|proc|yield|next|last|redo|break)$/;
 for(let x=0;x<toks.length;x++){
  const a=toks[x];
  // review (re-check 012 H4): a call whose callee is not a name or name.member (fs['appendFileSync'](…), f()(…)) is not
  // known. A function written in place and called there ((() => {…})(), (function(){…})()) is read as its body
  if(a.v==='('&&(toks[x-1]?.v===']'||toks[x-1]?.v===')')&&toks[x-2]){
   if(toks[x-1].v===']')return 3;
   let d=0,o=x-1;for(;o>=0;o--){const u=toks[o].v;if(u===')'||u===']'||u==='}')d++;else if(u==='('||u==='['||u==='{'){if(--d===0)break;}}
   if(o<0||toks[o].v!=='('||toks[o-1]?.k==='w'&&!/^(?:return|await|typeof|void|in|of|and|or|not|if|elif|while)$/.test(toks[o-1].v))return 3;
   let fn=false;d=0;for(let y=o+1;y<x-1;y++){const u=toks[y].v;if(u==='('||u==='['||u==='{')d++;else if(u===')'||u===']'||u==='}')d--;else if(!d&&(arrowAt(toks,y)||u==='function'||u==='lambda'))fn=true;}
   if(!fn)return 3;
   continue;
  }
  if(a.k!=='w')continue;
  const paren=toks[x+1]?.v==='(';
  // review (new first 010 H4): ruby, perl and php call without parentheses (File.write p, s; open F, '>…'): a name
  // followed by an argument is a call too
  const bare=!paren&&/^(?:ruby|irb|perl|php)$/.test(kind)&&!NOT_CALL.test(a.v)&&toks[x-1]?.v!=='->'&&(toks[x+1]?.k==='str'||toks[x+1]?.k==='num'||toks[x+1]?.k==='w'&&!NOT_CALL.test(toks[x+1].v)||/^[$@%\\[{]/.test(toks[x+1]?.v??''));
  if(!paren&&!bare){
   // review (re-check 011 H4): a file function passed as a value (map(open, …), forEach(fs.appendFileSync)) writes where it is
   // called
   const r=toks[x-1]?.v==='.'?toks[x-2]:null;
   if(!r&&/^(?:open|fopen|sysopen|openSync)$/.test(a.v)&&!/^(?:def|function|sub)$/.test(toks[x-1]?.v??'')&&!importAt(x))return 3;
   if((r&&isModule(r.v)||!r&&fromFile.has(a.v)&&!importAt(x))&&FILE_WRITE_NAME.test(r?a.v:fromFile.get(a.v)))return 3;
   continue;
  }
  // a process launch read above (subprocess.run(['git','status'])) is judged by its program
  if(spans.some(([p,q])=>a.s>=p&&a.s<q))continue;
  // a definition (def f(…), function f(…)) is not a call
  if(/^(?:def|function|sub|class)$/.test(toks[x-1]?.v??''))continue;
  const recv=toks[x-1]?.v==='.'||toks[x-1]?.v==='::'?toks[x-2]:null;
  // review (re-check 011 H6): a link the code makes may point anywhere (n.md to .git/config): its targets are not known
  const write=name=>{if(bare||LINK_CALL.test(name)||!writeTarget(toks,x,recv,name,targets,resolve,isModule))return 3;return 0;};
  if(/^(?:open|fopen|sysopen|openSync)$/.test(a.v)){if(!bare&&openReads(toks,x,kind))continue;if(write(a.v))return 3;continue;}
  if(recv&&isModule(recv.v)){if(!READ_FILE_CALLS.test(a.v)&&write(a.v))return 3;continue;}
  if(!recv&&fromFile.has(a.v)){if(!READ_FILE_CALLS.test(fromFile.get(a.v))&&write(fromFile.get(a.v)))return 3;continue;}
  if(/^(?:if|elif|while|for|return|not|and|or|in|is|lambda|with|switch|catch|typeof|await|async|yield|unless|until|super|self|this)$/.test(a.v))continue;
  // a file function's name that is also a string's, a list's or a dict's method (copy, replace) only as a method
  if(!recv&&/^(?:copy|replace|move|link|rename|remove|touch)$/.test(a.v)){if(write(a.v))return 3;continue;}
  if(recv&&/^(?:replace|replaceAll|copy)$/.test(a.v)&&toks[x+2]?.v!==')'&&!(a.v==='copy'&&recv.v==='copy'&&toks[x-3]?.v!=='.'&&/\bimport\s+copy\b/.test(toks.filter(b=>b.k==='w').map(b=>b.v).join(' ')))&&!strExpr(recvTokens(x-2),new Set()))return 3;
  if(SAFE_CALLS.test(a.v)||READ_FILE_CALLS.test(a.v)&&!recv||defined.has(a.v))continue;
  if(write(a.v))return 3;
 }
 // CodeRabbit: a target that is already a link, or under one (notes.md to .git/config), writes where the link points
 return targets.length?Math.max(...targets.map(p=>linkedPath(cwd,p)?3:pathRisk(p))):0;
}
// #2708 (review M1): the programs known to take no command, code or program from their arguments (a closed list: a
// launcher such as ssh or setsid, sort --compress-program, rg --pre, awk and sed with a value script, find -exec are not
// in it); git only with a subcommand that reads and runs nothing from its arguments (git grep -O runs a pager: not in it)
const ARGV_DATA=/^(?:ls|cat|head|tail|wc|echo|printf|pwd|date|basename|dirname|realpath|readlink|stat|file|du|df|diff|cmp|comm|cut|tr|uniq|nl|paste|fold|column|grep|egrep|fgrep|jq|test|true|false|mkdir|touch|id|whoami|uname|hostname)$/;
const GIT_READS=/^(?:log|show|diff|status|rev-parse|ls-files|ls-tree|cat-file|for-each-ref|merge-base|blame|describe|rev-list|name-rev|shortlog|show-ref|symbolic-ref|var|version)$/;
// the keywords of a process call that change no program it runs (executable=, shell=, env=, preexec_fn= and every other
// one are read as before: env= may set GIT_EXTERNAL_DIFF or a pager)
const ARGV_KEYS=new Set(['cwd','capture_output','text','check','encoding','errors','stdout','stderr','stdin','input','timeout','universal_newlines','stdio','maxBuffer','windowsHide']);
function argvData(toks,x,js,name){
 const o=x+1,e=callEnd(toks,o);
 if(e<0)return -1;
 // #2708 (CodeRabbit): a value that calls (subprocess.run(['cat', eval(input())])) or a string with an escape is not data
 for(let i=o+1;i<e;i++){const a=toks[i];if(a.k==='w'&&capName(a.v)&&!(/^(?:require|import)$/.test(a.v)&&toks[i+1]?.v==='('&&litStr(toks[i+2])&&!HELD_MODULE.test(toks[i+2].body)&&toks[i+3]?.v===')')||a.k==='str'&&!plainStr(toks,i))return -1;}
 let prog,sub,y;
 const a=toks[o+1];
 if(js&&/^(?:execFile|execFileSync|spawn|spawnSync)$/.test(name)&&litStr(a)){
  prog=a.body;
  if(toks[o+2]?.v!==','||toks[o+3]?.v!=='[')return -1;
  const b=toks[o+4];sub=litStr(b)?b.body:null;y=callEnd(toks,o+3)+1;
 }
 else if(!js&&(a?.v==='['||a?.v==='(')&&litStr(toks[o+2])){prog=toks[o+2].body;sub=toks[o+3]?.v===','&&litStr(toks[o+4])?toks[o+4].body:null;y=callEnd(toks,o+1)+1;}
 else return -1;
 if(y<=0||!prog||/[\s$`*?;&|<>]/.test(prog))return -1;
 const b=base(prog);
 if(b==='git'?!GIT_READS.test(sub??''):!ARGV_DATA.test(b))return -1;
 // what follows the words: nothing, or keywords of ARGV_KEYS (python's k=v; node's one object literal {k: v}); a
 // positional argument (Popen's executable), **kw, a spread or an options object held in a name is read as before
 if(!keysOnly(toks,y,e,js))return -1;
 return e;
}
function keysOnly(toks,y,e,js){
 if(y===e)return true;
 if(toks[y]?.v!==',')return false;
 y++;
 if(js){
  if(y===e)return true;
  if(toks[y]?.v!=='{')return false;
  const z=callEnd(toks,y);
  if(z<0||z+1!==e&&!(toks[z+1]?.v===','&&z+2===e))return false;
  // review (re-check M1): each key of the object is a plain name of ARGV_KEYS followed by : (a closed form: a computed
  // key [k], a string key, a shorthand {shell}, a spread ...o and a method are not one of them)
  let d=0,key=true;
  for(let i=y+1;i<z;i++){
   const v=toks[i].v;
   if(toks[i].k==='nl')continue;
   if(key&&d===0){if(toks[i].k!=='w'||!ARGV_KEYS.has(v)||toks[i+1]?.v!==':')return false;key=false;i++;continue;}
   if(v==='('||v==='['||v==='{')d++;else if(v===')'||v===']'||v==='}')d--;
   else if(v===','&&d===0)key=true;
  }
  return true;
 }
 let d=0,start=true;
 for(let i=y;i<e;i++){
  const v=toks[i].v;
  if(toks[i].k==='nl')continue;
  if(start&&d===0){if(toks[i].k!=='w'||toks[i+1]?.v!=='='||toks[i+2]?.v==='='||!ARGV_KEYS.has(v))return false;start=false;}
  if(v==='('||v==='['||v==='{')d++;else if(v===')'||v===']'||v==='}')d--;
  else if(v===','&&d===0)start=true;
 }
 return true;
}
// #2640 (step 2; decided in Issue #2640, comment 8132613238; its review, PR #2679 comment 8135628623): the words of gh
// and git that choose the operation: gh's command and subcommand (pr merge; the third level of GH_THIRD) and git's
// subcommand, each with the options before them (gh -R x, git -c k=v). Filled at run time by the input of xargs, find
// -exec, fd -x or parallel, or by a command substitution ($(…), `…`, quoted or not), the operation (a merge, a force
// push, a push to the default branch, another write) is not known until it runs: the user cannot know it either, so it
// is refused, not asked (OPERATION_CHOSEN; externalChangeDecision: class 'operation'). The input fills a replacement
// string; when the words written stop before the operation (xargs gh, xargs gh pr, xargs git), it is appended there.
// A variable there ($X, "$X": X='-Ro/r' may give gh another repository, or the operation) is a word not read: the
// external-change guard asks where a reading of it may write (OPERATION_UNREAD, operationDecision), the merge
// guard refuses; the words after it are read as if it were an option, for a substitution or the input there. The values of the options before the operation are data (gh -R "$(…)", --repo="$(…)", git -C "$(pwd)",
// --git-dir=%, gh -R $REPO: one word each), but one that a command substitution outside double quotes fills is split
// into words (gh -R $(echo o/r pr merge 1), gh -R ${X:-$(…)}), the operation among them: refused (review M2, N2). What
// a word expands is read from the lexer's record of it only (expansionsOf), not from its text again (review N2). The
// words after the operation are data (gh pr view "$(…)", git push origin "$(git branch …)", xargs gh pr view). The
// program itself filled this way is not read here (filler.name: refused as before). gh api, whose endpoint is the second
// word, is read by its own table (#2663). Shared by the merge guard (src/merge-guard.mjs: mergeCalls).
// v: a reading {cw, tok, reps, xa, par, fd}. Returns the reason, or null (operationWords: {reason, at: the word's index}).
const GH_GROUPS=new Set('pr issue repo release run workflow gist label secret variable cache codespace project ruleset auth config extension ext gpg-key ssh-key alias attestation org search agent-task copilot preview'.split(' '));
// the commands of gh with a third level (gh repo deploy-key delete, gh codespace ports forward)
const GH_THIRD=new Set(['repo deploy-key','repo autolink','repo gitignore','repo license','codespace ports']);
// the root options that take a value, as a separate word (-R x, git -C x) or joined (--repo=x, -Rx, --git-dir=x, -Cx)
const GH_ROOT_VALUE=/^(?:-R|--repo|--hostname)$/,GIT_ROOT_VALUE=/^(?:-[Cc]|--(?:git-dir|work-tree|namespace|exec-path|super-prefix|config-env))$/;
const GH_ROOT_JOINED=/^(?:-R(?=.)|--(?:repo|hostname)=)/,GIT_ROOT_JOINED=/^(?:-[Cc](?=.)|--(?:git-dir|work-tree|namespace|exec-path|super-prefix|config-env)=)/;
export const OPERATION_CHOSEN=Object.freeze({gh:UNKNOWN_CODE('gh のcommand・subcommand・その前のoptionの語が、xargs・find・parallelの入力かコマンド置換で実行時に決まる'),
 git:UNKNOWN_CODE('git のsubcommand・その前のoptionの語が、xargs・find・parallelの入力かコマンド置換で実行時に決まる')});
export const OPERATION_UNREAD=Object.freeze({gh:UNKNOWN_CODE('gh のcommand・subcommand・その前のoptionの語が変数で決まり、どの操作か・どのrepositoryかを読めない'),
 git:UNKNOWN_CODE('git のsubcommand・その前のoptionの語が変数で決まり、どの操作かを読めない')});
export const operationChosen=v=>operationWords(v)?.reason??null;
const isChosen=u=>u===OPERATION_CHOSEN.gh||u===OPERATION_CHOSEN.git;
// CodeRabbit (PR #2679, architecture finding): checkExternal stops at the first operation it finds, so a listed operation
// that asks (terraform apply; git $(echo push) --force origin main) hid a later word that chooses gh's or git's operation at
// run time, which is refused: the user would confirm a command whose refused part the reason does not name. The commands
// of the Bash command (and those that wrappers, launchers, find, fd and parallel run, and the code nested in them to
// INNER_DEPTH levels) are read for such a word with the same readings as the merge guard (mergeCalls); the reason of the
// first one, or null. Each code at a level is read once (seen, shared by the recursion: the codes that nested parallel
// run overlap, as in mergeCalls; re-check 013 M1).
export function chosenOperationIn(code,level=0,seen=new Set()){
 const key=`${level}\0${code}`;
 if(seen.has(key))return null;
 seen.add(key);
 let toks;
 try{toks=lex(code);}catch{return null;}
 // a word that ends elsewhere in bash than in zsh, dash and POSIX-mode bash: the commands after it are not known, and the
 // Bash command asks for that (re-check N4: checkExternal); nothing is searched for after it (as the merge guard, N5)
 if(dialectIn(toks))return null;
 for(const cmd of commands(toks)){
  if(cmd.scope)continue;
  const words=cmd.words.map(w=>w.v);
  const rds=commandReadings(words[0]==='do'?words.slice(1):words,true);
  // too many readings: checkExternal cuts the command already (CUT asks)
  if(rds.cut||!launchReadings(rds))continue;
  const nested=new Set(cmd.redirs.flatMap(r=>r.target?.subs??[]));
  for(const rd of rds){
   const pre=words.length-rd.cw.length,lead=words.slice(0,pre),tokens=cmd.words.slice(pre),xa=isXargs(lead);
   const u=operationChosen({cw:rd.cw,tok:k=>tokens[k],reps:rd.reps,xa});
   if(isChosen(u))return u;
   const items=itemReadings(rd.cw,rd.reps);
   for(const c of innerCode(cmd,rd.cw))nested.add(c);
   if(items.cut)continue;
   for(const c of items.codes)nested.add(c);
   for(const x of items){
    const t=tokens.slice(x.at),v=operationChosen({cw:x.cw,tok:k=>t[k],reps:x.reps,par:x.par,fd:x.fd,xa:xa||x.xa===true,xaReps:x.xa?x.xaReps:undefined});
    if(isChosen(v))return v;
    for(const c of innerCode(cmd,x.cw))nested.add(c);
   }
  }
  if(level<INNER_DEPTH)for(const c of nested){const v=chosenOperationIn(c,level+1,seen);if(v)return v;}
 }
 return null;
}
// The external-change guard's reading of operationWords: a word of a variable there asks where some reading of it may
// write. For gh, a quoted variable is one word: the command or subcommand (each word that may be one), an option without
// a value, or one with the next word as its value; a reading that is a listed operation or gh pr merge (a change of
// GitHub, refused without its HEAD by the merge guard) asks, so gh "$X" pr merge 1 and gh "$X" release create v1 ask and
// gh "$S" view 12 (no reading writes) passes. An unquoted variable may be any words, and git's subcommand any operation:
// they ask.
const GH_TRIES=()=>[...GH_GROUPS,'merge',...OPERATION_WORDS];
// the first two positional words of gh's words cw (the values of its root options skipped), and whether they are pr merge
const ghPositionals=cw=>{const p=[];for(let i=1;i<cw.length&&p.length<2;i++){if(GH_ROOT_VALUE.test(cw[i])){i++;continue;}if(!cw[i].startsWith('-'))p.push(cw[i]);}return p;};
const ghMerge=cw=>{const p=ghPositionals(cw);return p[0]==='pr'&&p[1]==='merge';};
// #2709 (the coordinator's decision on PR #2711): the index of the last word of gh's words cw that chooses its operation
// (its command, the subcommand of a group of GH_GROUPS, the third level of GH_THIRD, and the options and root values before them), or 0. For the
// merge guard, which refuses a call whose such words the outer shell changes by a glob or a brace expansion.
export function ghOperationEnd(cw){
 const p=[];let end=0;
 for(let i=1;i<cw.length;i++){
  if(GH_ROOT_VALUE.test(cw[i])){end=Math.min(i+1,cw.length-1);i++;continue;}
  end=i;
  if(cw[i].startsWith('-'))continue;
  p.push(cw[i]);
  // a command without subcommands (gh api, gh browse) ends there: gh api's endpoint is a value
  if(p.length===1&&!GH_GROUPS.has(p[0])||p.length===3||p.length===2&&!GH_THIRD.has(p.join(' ')))break;
 }
 return end;
}
// The readings of gh's variable word u (operationWords) as one word, or null where it may be any words (unquoted, "$@"
// and "${a[@]}" (a word per item), or another word not read among the operation's: gh "$X" "$Y" 1).
function ghTries(v,u){
 const e=expansionsOf(v.tok(u.at));
 if(e===null||e?.split===true||e?.many===true||u.more)return null;
 const {cw}=v,k=u.at;
 return [[...cw.slice(0,k),...cw.slice(k+1)],[...cw.slice(0,k),...cw.slice(k+2)],...GH_TRIES().map(w=>[...cw.slice(0,k),w,...cw.slice(k+1)])];
}
function operationDecision(v){
 const u=operationWords(v);
 if(!u||u.reason!==OPERATION_UNREAD.gh)return u?.reason??null;
 const tries=ghTries(v,u);
 return !tries||tries.some(t=>ghMerge(t)||(x=>x&&x!==CUT)(externalOperation(t)))?u.reason:null;
}
// For the merge guard (mergeCalls): whether gh of the reading v may be gh pr merge by a word that operationWords does not
// read: one that a substitution or the input fills; a variable where some reading of it is (gh "$X" pr merge 1, X='-Ro/r';
// gh pr "$X" 1) or where it may be any words, unless the command written before it is not pr (gh repo $C). gh "$S" view 12
// and gh "$X" pr view "$(…)" cannot be one.
export function ghMayMerge(v){
 const u=operationWords(v);
 if(!u)return false;
 if(u.reason!==OPERATION_UNREAD.gh)return true;
 const group=ghPositionals(v.cw.slice(0,u.at))[0];
 if(group!==undefined&&group!=='pr')return false;
 const tries=ghTries(v,u);
 return !tries||tries.some(ghMerge);
}
export function operationWords(v){
 const {cw}=v,n=cw.length?base(cw[0]):'';
 if(n!=='gh'&&n!=='git')return null;
 const reps=v.reps??[],chosen=OPERATION_CHOSEN[n],unread=OPERATION_UNREAD[n];
 const ex=i=>expansionsOf(v.tok(i));
 // the word i, as an operation or an option before it: its reason, or null (a word written)
 const word=i=>{
  const e=ex(i);
  if(v.par&&cw[i].includes('{')||reps.some(x=>x&&cw[i].includes(x))||e?.command===true)return {reason:chosen,at:i};
  return e===null||e?.any===true?{reason:unread,at:i}:null;
 };
 // CodeRabbit (PR #2679): an option's value of "$@" or "${a[@]}" gives a word per item also in double quotes (gh -R "$@":
 // set -- o/r pr merge 1), the operation among them: a variable that may be any words (unread, more)
 const many=i=>i<cw.length&&ex(i)?.many===true;
 // review M2, N2: an option's value (separate or joined) that a command substitution outside double quotes fills is split
 // into words (gh -R $(echo o/r pr merge 1) runs gh -R o/r pr merge 1), so it may give the operation
 const splits=i=>i<cw.length&&ex(i)?.substitution===true;
 // xargs appends its input without a replacement string, parallel and fd -x, -X without one of their own ({…})
 const append=v.par||v.fd?!cw.some(x=>x.includes('{')):v.xa===true&&!(v.xaReps??reps).length&&!cw.some(x=>x.includes('{}'));
 // the first word of a variable (unread): the words after it are read as if it were an option without a value, so a
 // substitution or the input that fills the operation there is still refused (gh "$X" "$(echo pr)" merge 1)
 let pending=null;
 const end=r=>r?.reason===chosen?r:pending??r;
 // an option before the operation: the next index to read, or a reason
 const option=(i,joined,value)=>{
  const items=k=>{if(pending)pending.more=true;else pending={reason:unread,at:k,more:true};};
  if(joined.test(cw[i])){if(splits(i))return {reason:chosen,at:i};if(many(i))items(i);return i+1;}
  const w=word(i);
  if(w?.reason===chosen)return w;
  if(w){if(pending)pending.more=true;else pending=w;return i+1;}
  if(value.test(cw[i])){if(splits(i+1))return {reason:chosen,at:i+1};if(many(i+1))items(i+1);return i+2;}
  return i+1;
 };
 if(n==='git'){
  let k=1;
  for(;;){
   while(k<cw.length&&cw[k].startsWith('-')){const r=option(k,GIT_ROOT_JOINED,GIT_ROOT_VALUE);if(typeof r!=='number')return r;k=r;}
   if(k>=cw.length)return end(append?{reason:chosen,at:k}:null);
   const w=word(k);
   if(pending&&w?.reason===unread)pending.more=true;
   if(w?.reason!==unread||pending)return end(w);
   pending=w;k++;
  }
 }
 for(let i=1,seen=0,need=2,group='';i<cw.length;){
  if(cw[i].startsWith('-')){const r=option(i,GH_ROOT_JOINED,GH_ROOT_VALUE);if(typeof r!=='number')return r;i=r;continue;}
  const w=word(i);
  if(w?.reason===chosen)return w;
  if(w){if(pending)pending.more=true;else pending=w;i++;continue;}
  // a command without subcommands (gh browse, gh status, an alias) and gh api end the words of the operation
  if(++seen===1&&(cw[i]==='api'||!GH_GROUPS.has(cw[i])))return end(null);
  if(seen===1)group=cw[i];
  if(seen===2&&GH_THIRD.has(`${group} ${cw[i]}`))need=3;
  if(seen===need)return end(null);
  i++;
 }
 return end(append?{reason:chosen,at:cw.length}:null);
}
// M4: a listed program whose word that a variable or the input of xargs, find or parallel fills may name a listed
// operation: each such word (and the input that xargs or parallel appends) is tried as each word of OPERATION_WORDS (a
// value that may be split into words: also two words, the first of GROUP_WORDS); git, whose subcommand such a value
// gives (git $sub, git "$sub", xargs git), is not known (worktree remove --force, reset --hard elsewhere). At most
// FILL_TRIES words are tried (only the words that may be tried count). The value of an option that takes one (FILL_VALUE:
// pnpm --filter "$pkg", docker -H "$host", kubectl --context "$c") is not tried: it is not the operation.
const OPERATION_WORDS='apply destroy import taint untaint force-unlock up update refresh cancel deploy bootstrap sync remove rm mv delete create set patch scale restart exec cp debug reconcile attach rsync observe rsh install uninstall upgrade rollback test push publish unpublish deprecate run upload edit promote replace-provider'.split(' ');
const GROUP_WORDS='state rollout auth apps release workflow run repo image npm run-all s3 ec2 deploy'.split(' ');
const FILL_TRIES=4;
const RUNNER_VALUE=/^(?:--filter|-F|--cwd|-C|--dir|--prefix|-w|--workspace|--registry|--tag|--otp|--userconfig|--cache|--loglevel|--reporter)$/;
const DOCKER_VALUE=/^(?:-H|--host|-c|--context|--config|-l|--log-level|--tlscacert|--tlscert|--tlskey|--url|--connection|--identity)$/;
const FILL_VALUE=new Map([...VALUE_OPTIONS,['npm',RUNNER_VALUE],['pnpm',RUNNER_VALUE],['yarn',RUNNER_VALUE],['bun',RUNNER_VALUE],['docker',DOCKER_VALUE],
 ['podman',DOCKER_VALUE],['gh',/^(?:-R|--repo|--hostname)$/]]);
function filledOperation(v,text){
 const {cw}=v;
 if(!cw.length)return null;
 const n=base(cw[0]);
 if(!LISTED_PROGRAM.test(n))return null;
 const f=filler(v,text),reps=v.reps??[];
 // xargs appends its input without a replacement string, parallel without one of its own ({…})
 const append=v.par?!cw.some(x=>x.includes('{')):v.xa&&!reps.length&&!cw.some(x=>x.includes('{}'));
 const at=[],value=FILL_VALUE.get(n);
 for(let i=1;i<cw.length&&at.length<FILL_TRIES;i++)if(f.filled(i)&&(f.bare(i)||f.split(i))&&!value?.test(cw[i-1]))at.push(i);
 if(n==='git'){
  let k=1;
  for(;k<cw.length&&cw[k].startsWith('-');k++)if(/^(?:-[Cc]|--(?:git-dir|work-tree|namespace|exec-path|super-prefix|config-env))$/.test(cw[k]))k++;
  // a variable or a substitution anywhere in it (quoted too: git "$sub"), or the input of xargs at its start
  return k>=cw.length&&append||k<cw.length&&(f.expanded(k)||f.bare(k))?UNKNOWN_CODE('git のsubcommandが変数・入力で決まる'):null;
 }
 const tries=[];
 const words=OPERATION_WORDS.map(w=>[w]),pairs=GROUP_WORDS.flatMap(g=>OPERATION_WORDS.map(w=>[g,w]));
 for(const i of at){
  const split=f.split(i);
  if(f.bare(i))for(const w of split?[...words,...pairs]:words)tries.push([...cw.slice(0,i),...w,...cw.slice(i+1)]);
  if(split)for(const w of [...words,...pairs])tries.push([...cw.slice(0,i+1),...w,...cw.slice(i+1)]);
 }
 if(append)for(const w of [...words,...pairs])tries.push([...cw,...w]);
 for(const t of tries){
  const op=externalOperation(t);
  if(op&&op!==CUT)return UNKNOWN_CODE(`${n} の語が変数・入力で決まり、${op} になり得る`);
 }
 return null;
}
// M4: a file that the Bash command writes, run there as a script (bash i.sh, source i.sh, python3 x.py, ./x), runs what
// was written: from an input that is not known (a redirection of a command's output, tee, curl -o and -O, wget, cp or
// mv from a stream, a variable or another host, an append) it asks like that input piped into the program; text written
// in the command (cat with a here-document, a literal echo, into >) is read as the script. Paths are matched by their
// last part, and a part that a variable or a glob gives matches any (more matches than the shell makes, never fewer).
const WRITE_OPS=new Set(['>','>>','>|','&>','&>>']);
// #2674 (review 001 M3): a redirection that writes a file: also >& to a word that is not a descriptor (>& f is &> f) and
// N<> f for a descriptor other than the standard input
const fileWrite=r=>WRITE_OPS.has(r.op)||r.op==='>&'&&!/^(?:\d+|-)$/.test(r.target?.v??'')||r.op==='<>'&&r.fd!=null&&r.fd!==0;
// whether a redirection sends the standard output to a file
const outFile=r=>fileWrite(r)&&(r.op==='<>'?r.fd===1:r.fd==null||r.fd===1);
const WRITERS=/^(?:tee|curl|wget|cp|mv|install|ln|rsync|scp|ditto|dd)$/;
const pathKey=v=>{const b=v.replace(/\/+$/,'').split('/').at(-1)??'';return !b||/[$`*?[{]/.test(b)?'*':b;};
const urlKey=v=>pathKey(v.replace(/[?#].*$/,''));
const WRITTEN=UNKNOWN_CODE('同じBash commandの中で、外からの入力・変数で決まる内容を書いたfileをscriptとして実行する');
function wrote(bound,key,texts,raw){
 const m=(bound.written??=new Map());
 let w=m.get(key);
 if(!w){w={unknown:false,texts:new Set()};m.set(key,w);}
 if(texts){
  for(const t of texts)w.texts.add(t);
  // #2538: the names written with a known text only, and by the name without a module extension (writtenUse)
  if(!w.unknown&&key!=='*'&&w.texts.size&&!bound.known?.has(key)){
   (bound.known??=new Set()).add(key);
   const d=key.lastIndexOf('.');
   if(d>0&&MODULE_EXT.test(key.slice(d))){const st=(bound.knownStems??=new Map());if(!st.has(key.slice(0,d)))st.set(key.slice(0,d),new Set());st.get(key.slice(0,d)).add(key);}
  }
 }
 else{
  w.unknown=true;bound.writtenUnknown=true;bound.known?.delete(key);
  // after a fetch from another host, what is written may come from it (writtenUse); git reads what is written there unless
  // only a clone wrote it
  if(bound.fetched){bound.outside=true;(bound.outsideKeys??=new Set()).add(key);if(tracing)traceWrote=true;if(!bound.cloning)bound.gitRead=true;}
  // else its name is matched by the later words, and its name without the extension by a module name (python3 -m t loads
  // t.py)
  else if(key!=='*'){(bound.unknownNames??=new Set()).add(key);const d=key.lastIndexOf('.');if(d>0&&MODULE_EXT.test(key.slice(d)))(bound.unknownModules??=new Set()).add(key.slice(0,d));}
  // N2: a file that git reads by default (.git/config, .git/hooks/*, a gitconfig)
  if(raw!==undefined&&GIT_PATH.test(raw))bound.gitRead=true;
 }
}
const GIT_PATH=/(?:^|\/)\.git(?:\/|$)|gitconfig/;
// #2640: a write through a device (the null device, /dev/stdout, /dev/stderr, once normalized and not ending in a /:
// /dev/../tmp/x is /tmp/x, the null device with a / after it is no device; NUL only on Windows, a file elsewhere) is not written content: no
// later command reads or runs it as a file, as a redirection to it. Each target alone (curl -o to it with -O u/x still writes x).
// Only the programs that open the path and write through it (curl, wget, tee, dd, a redirection): the copiers (cp, mv,
// ln, install, rsync, ditto, scp) may replace the path itself (with root; cp by many options), so their target counts
// as before.
// #2640 (review 011 H1): only the null device and the standard streams hold no file; any other path under /dev may be one
// (/dev/shm is a tmpfs). A stream is a file when an exec may have moved it (checkExternal), fail-closed.
// CodeRabbit: only a target written as it is, with no expansion or glob ("/tmp/$D/../.." before the device's name may be a
// file) and no .. (it follows a symbolic link before it: /tmp/l/.. before the device's name), is read as a device.
const nullSink=(bound,raw)=>{
 if(/[$`*?[\]{}]/.test(raw)||/(?:^|\/)\.\.(?:\/|$)/.test(raw))return false;
 const p=P.normalize(raw);
 return /^\/dev\/null$/.test(p)||streamDevice(p)&&bound.streamsMoved!==true||bound.nulDevice===true&&/^nul$/i.test(raw);
};
const wroteAt=(bound,raw,texts)=>{if(!nullSink(bound,raw)){linkWrite(bound);wrote(bound,pathKey(raw),texts,raw);linkedWrites(bound,raw,texts);}};
// #2697: a write to a path where an earlier copy, move or link in the Bash command left a link (by its last part: more
// than the shell writes, never fewer) writes the file the link leads to, by that file's name; one where a link leads to
// a place not known may write any file, as may a write through a part named where a link of a place not known may be
// (lostLinks: lostThrough)
function linkedWrites(bound,raw,texts){
 const k=pathKey(raw),seen=new Set();
 if(lostThrough(bound,raw)){wrote(bound,'*',texts);return;}
 for(const e of bound.leftLinks??[]){
  if(k!=='*'&&P.basename(e.path)!==k)continue;
  const t=e.target===null?'*':pathKey(e.target);
  if(t!==k&&!seen.has(t)){seen.add(t);wrote(bound,t,texts,e.target??undefined);}
 }
}
// review 2686-006 M1: a copy that may leave a link (ln, mv, ditto, cp -l, -s, -R, -a …: bound.linkMaybe) is decided by its
// destinations only while nothing else writes: a later write (a redirection, tee, curl -o, dd, sed -i, an editor) may go
// through the link to another file, so the copies are read the wider way from then on (copyLost, with their words)
function linkWrite(bound){
 if(!bound.linkMaybe||bound.copyLost)return;
 bound.copyLost=true;
 for(const k of bound.copyWords??[])(bound.touched??=new Set()).add(k);
 if(bound.copyAll)bound.touchedAll=true;
}
// H2: after a command writes content from outside (above: a download, a clone, a redirection of a fetch's output, an
// unpacked archive; its name known or not), a later command in the Bash command asks unless it is a data program, which
// does not run what it reads: a program may load a written file by an option (awk -f, node -r, make -f) or by a default
// name (Makefile, conftest.py, .envrc), and an interpreter may import a module from the current directory (a downloaded
// json.py for python3 parse.py x.json). The data programs: the data commands (DATA_CONSUMERS) and names (NAMES_ONLY), sed
// and awk without a script file (their written script is read by scriptRuns), git unless a command other than a clone
// wrote after the fetch, the archives and patches (STDIN_DATA, tar without a program it runs), and AFTER_WRITE_SAFE (the
// programs of OPERANDS_SAFE and WRITERS that load no code from a file: not the build, package and lint tools, editors,
// openers, database clients, converters, rsync and scp, nor ssh-keygen -D, openssl -engine and gpg --load-extension; of
// curl, wget, zip and install the options that load a file or run a program, LOADS). A function or a program named by a
// path is not one. git asks also after content not known is written to a file that it reads (.git/…, a gitconfig).
// Content not known that is not from a fetch (echo "$c" > p.awk) asks when a later word or option value names the file by
// its whole last part (the word, the value after = or after the letter of a short option), or a module name of an
// interpreter (python3 -m, node and ruby -r, perl -M, lua -l; each part of pkg.mod) names it without its extension; a part
// of a word is not matched (make > make.log; make install passes). The operands of a data command and the arguments after
// a script of a shell or an interpreter (node report.js out.log) are not matched, the script files of sed and awk, the
// --x=… values and the values of git -c are (of git only the values of -c: git commit --file=m.txt reads a message). A
// file that the command itself writes again is not loaded by it.
const WRITTEN_USE=UNKNOWN_CODE('同じBash commandの中で外から来る内容を書いた後に、dataとして読むだけと分からないcommandを実行する');
const SIGNED_USE=UNKNOWN_CODE('同じBash commandの中で一覧の操作を名指すinterpreterのcodeと、その前後で、dataとして読むだけと分からないcommandを実行する（codeが書いたfileを実行・読込みし得る）');
const WRITTEN_NAME=UNKNOWN_CODE('同じBash commandの中で、変数・出力等で決まる内容を書いたfileを、後のcommandが語・optionの値で読み込み得る');
// #2640: git (its own rule in writtenUse) and the reserved words of the shell that are read as a command (for x in …,
// select, case x in, done, fi, esac: they read no file; the command after if, while, until or { is read as itself)
const AFTER_WRITE_SAFE=new Set(('git kill pkill killall file wget curl tee cp mv install ln dd ditto unzip zip 7z unrar id whoami uname ping dig nslookup '+
 'host say printenv getconf defaults plutil tree bat stat hostname sw_vers pgrep tput clear lsblk du df ps lsof '+
 'shellcheck shfmt gofmt clang-format hadolint yamllint').split(' '));
const LOADS=new Map([['curl',/^(?:--engine|--config|-[^-]*K)/],['wget',/^(?:--use-askpass|--config|--execute|-[^-]*e)/],['zip',/^(?:-TT|--unzip-command)/],
 ['install',/^--strip-program/]]);
function afterWriteData(cw,bound){
 const n=base(cw[0]);
 if(bound.fns?.has(cw[0])||cw[0].includes('/'))return false;
 if(/^(?:g?sed|[gmn]?awk)$/.test(n))return !scriptWords(n,cw).some(x=>x.file);
 if(LOADS.get(n)&&cw.some(x=>LOADS.get(n).test(x)))return false;
 if(DATA_CONSUMERS.has(n)||NAMES_ONLY.has(n)||AFTER_WRITE_SAFE.has(n))return true;
 if(STDIN_DATA.has(n))return !/tar$/.test(n)||!tarRuns(cw);
 return false;
}
// #2708 (the 008 decision): the commands of code below the Bash command that is not read (a substitution with no sign:
// echo $(make x), X=$(git status)) next to signed interpreter code. Each part between ; & | ( ) and a newline is taken as
// one command by its first word after assignments and the prefixes that run their arguments (env, command, exec, nice,
// time, sudo): a program not known as a data program, and a DEFAULT_LOADERS program next to signed code that writes
// files, ask as writtenUse does (split by characters, not lexed: a quoted ; makes one more part, to the asking side)
function skippedUse(code,bound){
 for(const part of code.split(/[;&|()\n`]+/)){
  const unq=w=>{let a=0,b=w.length;while(a<b&&(w[a]==='"'||w[a]==="'"))a++;while(b>a&&(w[b-1]==='"'||w[b-1]==="'"))b--;return w.slice(a,b);};
  const ws=part.trim().split(/\s+/).filter(Boolean).map(unq);
  while(ws.length&&(/^\w+=/.test(ws[0])||/^(?:env|command|exec|nice|time|sudo)$/.test(ws[0])||/^-/.test(ws[0])&&ws.length>1))ws.shift();
  if(!ws.length||/^(?:then|do|else|fi|done|esac|\{|\}|!|if|while|until)$/.test(ws[0]))continue;
  bound.seq=(bound.seq??0)+1;
  const n=base(ws[0]);
  if(DEFAULT_LOADERS.test(n)){const need=loaderNeed(ws);(bound.loaders??=[]).push({seq:bound.seq,need});if((bound.signedWrites??[]).some(w=>w.risk>=need))return SIGNED_USE;}
  if(!afterWriteData(ws,bound)){(bound.nonData??=[]).push(bound.seq);if(bound.signedSeqs?.size)return SIGNED_USE;}
 }
 return null;
}
const useKeys=w=>{
 const out=[];
 const add=x=>{const k=pathKey(x);if(k!=='*')out.push(k);};
 add(w);
 const e=w.indexOf('=');
 if(e>=0)add(w.slice(e+1));
 if(/^-[^-]./.test(w))add(w.slice(2));
 return out;
};
// The module names that an interpreter n loads by its options in ws (python3 -m pkg.mod: pkg and mod; node -r ./w: w; ruby
// -rlib; perl -MFoo::Bar: Foo and Bar; lua -l x), each without a directory or an extension.
const MODULE_OPTIONS={python:/^-[A-Za-z]*m$/,node:/^(?:-r|--(?:require|import|loader|experimental-loader))$/,ruby:/^-r$/,lua:/^-l$/};
const MODULE_GLUED={python:/^-[A-Za-z]*m(.+)$/,node:/^--(?:require|import|loader|experimental-loader)=(.+)$/,ruby:/^-r(.+)$/,perl:/^-M-?([^=]+)/,lua:/^-l(.+)$/};
function moduleNames(n,ws){
 const kind=interpKind(n),out=[];
 const add=x=>{const k=pathKey(x);if(k==='*')return;for(const p of k.split(/\.|::/))if(p)out.push(p);};
 for(let i=1;i<ws.length;i++){
  const g=MODULE_GLUED[kind]?.exec(ws[i]);
  if(g)add(g[1]);
  else if(MODULE_OPTIONS[kind]?.test(ws[i])&&i+1<ws.length)add(ws[++i]);
 }
 return out;
}
// #2686 (③): node or python whose own code is read (literal code given by -e, -c, -p, or a script file written in the Bash
// command with a known text) reads the files that content from outside was written to as data when every one of them is a data file by its
// name (dataNames: a JSON, a text, a log; not a module, a package or a name not known), no option or environment
// variable loads a module (-r, --import, -m, NODE_OPTIONS, PYTHONPATH …), and the code does not run what it reads (code
// that evaluates or runs a value is code not read, asked with the sign of content from outside: externalSign).
const MODULE_ENV=/\b(?:NODE_OPTIONS|NODE_PATH|PYTHONPATH|PYTHONSTARTUP|PYTHONHOME|PYTHONUSERBASE|PYTHONSAFEPATH)\b/;
function readsAsData(v,bound,text){
 const {cw}=v,n=base(cw[0]),kind=interpKind(n);
 // CodeRabbit (PR #2695, architecture): a module that the environment of the hook (the Agent's, which the Bash command
 // inherits) makes load is not seen in the command (bound.moduleEnv)
 if(kind!=='node'&&kind!=='python'||bound.fns?.has(cw[0])||!dataNames(bound.outsideKeys)||MODULE_ENV.test(text)||bound.moduleEnv)return false;
 const src=interpSource(n,cw),lit=i=>v.tok?.(i)?.expand===false;
 // a script file only when written in the Bash command with a known text (one from disk may not be read: its code then
 // is not known)
 if(src.module||moduleNames(n,cw).length||!(src.code>0&&lit(src.code)||src.file!==undefined&&src.at<cw.length&&lit(src.at)&&bound.known?.has(pathKey(src.file))))return false;
 if(!cw.slice(1,src.code??src.at).every((w,j)=>lit(j+1)))return false;
 // CodeRabbit (PR #2695, c3dd2ae31): an option before the code may load a file or a module (node --env-file sets
 // NODE_OPTIONS from it; python -W imports the module of a category): only the options known not to are allowed
 const opts=cw.slice(1,src.code>0&&!src.glued?src.code-1:src.code??src.at);
 if(!opts.every(w=>DATA_OPTIONS[kind].test(w)))return false;
 // review 2686-001 H1: the code names a file from outside only as the path that a reading call opens (readFileSync('f.json'),
 // open('f.json')); any other place (require('./t.txt'), runpy.run_path, subprocess.run(['sh','a.json']), a path built
 // there) may load or run it as code
 const texts=src.code>0?[cw[src.code]]:[...bound.written?.get(pathKey(src.file))?.texts??[]];
 // review 2686-002 H1: code that starts a process or loads code (spawn('sh') fed by a read stream, runpy, a require or an
 // import of a path) may run what it reads: not read as data. The names are looked for outside the quoted paths (a
 // directory named exec-x is not a call); a require or an import is looked for in the whole text.
 // review 2686-003 N3: a reader that runs what it reads (pickle.load, yaml.load with its Loader, numpy.load with pickles,
 // a library of node) is not named by a list: only the modules known to read data without running it (DATA_MODULES) may be
 // loaded, and code that runs or evaluates a value (runsCode) is not read as data
 // CodeRabbit (PR #2695, architecture): python looks for a module first where the code is (the directory it runs in for
 // -c, the script's for a file): a file or a directory there under the name of a module imported is loaded instead
 // CodeRabbit (PR #2695, c3dd2ae31): python looks where the real file of a script is (a link is followed), and loads a
 // module there by any file of its name (b.py, b.pyc, b.cpython-…so, a directory b)
 const home=src.code>0?v.at:src.file!==undefined?scriptHome(typeof v.at==='string'&&!P.isAbsolute(src.file)?P.resolve(v.at,src.file):src.file):null;
 const shadowed=t=>kind==='python'&&(typeof home!=='string'||!P.isAbsolute(home)||moduleFileIn(home,pyImports(t).map(m=>m.split('.')[0])));
 // reviews 2686-007 N4, 008 N4, N5 and 009 N6 (the decision on alternatives 3 and 1, PR #2695): a command anywhere in the
 // Bash command whose writes are not followed (sort -o, base64 -o, any program not known; a fetch by curl, wget, ssh … whose
 // output names the input, the server or a config may decide; a copy that may leave a link: ln, mv, cp -s …) may put
 // content from outside where python looks first for a module (json.py, re.py that json imports), over the script run or
 // behind a link: then neither node nor python is read as data (writesFollowed). Outside content then comes in only by
 // gh written by a redirection to a path.
 if(bound.unfollowed)return false;
 // review 2686-010 N7: in a loop or a function a write before the fetch, or before the code, runs again after it and may
 // then put the fetched content on a module or the script: not read as data
 if(bound.looped)return false;
 // review 2686-009 N6: a script or a file read that is a link or has another name (a hard link) at the time of the decision
 if(src.file!==undefined&&!plainFile(src.file,v.at))return false;
 // the words after the code or the script (process.argv, sys.argv from argBase) for the paths that the code reads by them
 const from=src.code>0?src.code+1:src.at+1,gctx={args:cw.slice(from),lit:j=>lit(from+j),argBase:kind==='node'&&!(src.code>0)?2:1,cwd:v.at};
 return texts.length>0&&texts.every(t=>{const bare=t.replace(QUOTED_PATH,'""');return !API_TEXT.test(bare)&&!LOADS_NAME.test(bare)&&(kind==='node'||!LOADS_PATH.test(t)&&dataModulesOnly(kind,t))&&dataGrammar(kind,t,gctx)&&!shadowed(t)&&!runsCode(n,t)&&readsOnly(t,bound.outsideKeys);});
}
// reviews 2686-007 N4, 008 N4, N5 and 009 N6: the programs whose writes to files are all followed (by the redirections,
// recordWrites and recordTouches: tee, a plain cp, install; gh and git count each write as one to any file) or that write
// none; any other (base64, xxd, iconv, zstd, curl, wget, a copy that may leave a link, a program not known, one run by its
// path) may write a file not followed. sort writes one only by -o, uniq by a second operand, sed by -i, sed and awk by a
// script file not read.
const FOLLOWED=/^(?:tee|cp|install|dd|gh|git|mkdir|rm|rmdir|touch|chmod|echo|printf|cat|tac|ls|grep|egrep|fgrep|rg|head|tail|wc|jq|cut|tr|nl|paste|column|fold|comm|diff|cmp|test|\[|true|false|:|cd|pwd|sleep|date|basename|dirname|realpath|readlink|stat|which|type|command|printenv|id|whoami|uname|hostname|md5|md5sum|shasum|sha1sum|sha256sum|seq|sort|uniq|g?sed|[gmn]?awk|node|nodejs|python3?|for|select|case|done|fi|esac|do|then|else|elif|if|while|until|export|set|local|read|shift|return|exit|unset)$/;
function writesFollowed(cw){
 const n=base(cw[0]);
 if(!FOLLOWED.test(n)||cw[0].includes('/')||linkCapable(n,cw))return false;
 if(n==='sort')return !cw.slice(1).some(w=>/^-[^-]*o|^--output/.test(w));
 if(n==='uniq')return cw.slice(1).filter(w=>!w.startsWith('-')).length<=1;
 if(/^g?sed$/.test(n)&&cw.slice(1).some(w=>/^-[^-]*i|^--in-place/.test(w)))return false;
 if(/^(?:g?sed|[gmn]?awk)$/.test(n))return !scriptWords(n,cw).some(x=>x.file);
 return true;
}
// review 2686-006 M1: a copy that may leave a link (any copier but install and a cp with no option that links, copies a
// tree or keeps a link)
const linkCapable=(n,cw)=>COPIERS.test(n)&&n!=='install'&&!(n==='cp'&&!cw.slice(1).some(w=>/^-[^-]*[lsRraPdH]|^--(?:link|symbolic-link|recursive|archive|no-dereference|preserve)/.test(w)));
// review 2686-009 N6: whether the file p (from the directory at) is, at the time of the decision, not there or a regular
// file with one name (not a link, not a hard link that another name writes through)
function plainFile(p,at){
 const f=P.isAbsolute(p)?p:typeof at==='string'&&P.isAbsolute(at)?P.resolve(at,p):null;
 if(f===null)return false;
 try{const st=fs.lstatSync(f);return st.isFile()&&st.nlink===1;}catch(e){return e?.code==='ENOENT';}
}
// The options of node and python before the code that load no file and no module
const DATA_OPTIONS={node:/^(?:-[pe]|--(?:eval|print)|--no-warnings|--no-deprecation|--enable-source-maps|--trace-warnings|--input-type=(?:module|commonjs)|--)$/,
 python:/^(?:-[IEsSBuqOR]+|--)$/};
// The directory where python looks first for the script file f: the one of its real file (null: not known)
function scriptHome(f){
 if(typeof f!=='string'||!P.isAbsolute(f))return null;
 try{return P.dirname(fs.realpathSync(f));}catch(e){if(e?.code!=='ENOENT')return null;}
 try{return fs.realpathSync(P.dirname(f));}catch{return null;}
}
// Whether the directory d holds a file or a directory that python may load as one of the modules ms (any b, b.*);
// a directory not read (but there) is taken as holding one
function moduleFileIn(d,ms){
 let names;
 try{names=fs.readdirSync(d);}catch(e){return e?.code!=='ENOENT';}
 return ms.some(b=>names.some(x=>x===b||x.startsWith(`${b}.`)));
}
// The modules that only read, parse or name data (a reader that may run what it reads, as pickle or yaml.load, is not one;
// of yaml only the safe calls)
const DATA_MODULES={python:/^(?:json|sys|os|csv|pathlib|re|collections|itertools|functools|math|statistics|datetime|time|textwrap|string|tomllib|tomli|yaml|glob|fnmatch|operator|typing|dataclasses|pprint|difflib|hashlib|base64|io|shlex|argparse|urllib\.parse)$/,
 node:/^(?:node:)?(?:fs|fs\/promises|path|os|readline|util|url|crypto|assert|string_decoder)$/};
// CodeRabbit (PR #2695): every import must be read (one inside a condition too: each word import is in a statement read)
// and name a module of the list; yaml is not given another name, and of it only the safe calls are used or imported
// The top modules that python code imports (as dataModulesOnly reads them)
const pyImports=t=>[...t.matchAll(/\bfrom\s+([\w.]+)\s+import\b|\bimport\s+([^;\n]+)/g)].flatMap(m=>m[1]!==undefined?[m[1]]:m[2].split(',').map(x=>x.trim().split(/\s/)[0]));
const YAML_SAFE=/^(?:safe_load|safe_load_all|safe_dump|dump|YAMLError)$/;
function dataModulesOnly(kind,t){
 const names=[];let read=0;
 if(kind==='python'){
  for(const m of t.matchAll(/\bfrom\s+([\w.]+)\s+import\s+([^;\n]+)|\bimport\s+([^;\n]+)/g)){
   read++;
   if(m[1]!==undefined){
    const mod=m[1]==='os.path'?'os':m[1],members=m[2].replace(/[()]/g,'').split(',').map(x=>x.trim());
    if(mod==='yaml'&&!members.every(x=>YAML_SAFE.test(x)))return false;
    names.push(mod);continue;
   }
   for(const x of m[3].split(',')){
    const w=x.trim().split(/\s/);
    if(!/^[\w.]+$/.test(w[0]??'')||w[0]==='yaml'&&w.length>1)return false;
    names.push(w[0]==='os.path'?'os':w[0]);
   }
  }
  if(read!==(t.match(/\bimport\b/g)??[]).length)return false;
  if(/\byaml\.(?!(?:safe_load|safe_load_all|safe_dump|dump|YAMLError)\b)\w+/.test(t))return false;
 }else{
  for(const m of t.matchAll(/\brequire\s*\(\s*["']([^"']*)["']\s*\)|\bimport\s*\(\s*["']([^"']*)["']|\bimport\s+[^;"'()]*?\bfrom\s*["']([^"']*)["']|\bimport\s*["']([^"']*)["']/g)){read++;names.push(m[1]??m[2]??m[3]??m[4]);}
  if(read!==(t.match(/\b(?:require|import)\b/g)??[]).length)return false;
 }
 return names.every(x=>DATA_MODULES[kind].test(x));
}
// python's string prefixes are dropped; the parts of an f-string between braces are code (a conversion !r and a format
// spec after a : outside brackets are not)
function pyTokens(t){
 const raw=codeTokens(t,'python',true);
 if(!raw)return null;
 const out=[];
 for(let x=0;x<raw.length;x++){
  const a=raw[x],b=raw[x+1];
  if(a.k==='w'&&/^[rRbBuUfF]{1,2}$/.test(a.v)&&b?.k==='str'&&b.s===a.s+a.v.length){
   if(/f/i.test(a.v)){
    out.push({k:'p',v:'(',s:-1});
    // review 2686 (astra): a brace left outside the fields (a format spec that holds a field: f"{x:{y}}") is not read
    if(/[{}]/.test(b.body.replace(/\{\{|\}\}/g,'').replace(/\{[^{}]*\}/g,'')))return null;
    for(const m of b.body.replace(/\{\{|\}\}/g,'').matchAll(/\{([^{}]*)\}/g)){
     let seg=m[1].replace(/![rsa]\s*$/,''),d=0;
     for(let i=0;i<seg.length;i++){if('([{'.includes(seg[i]))d++;else if(')]}'.includes(seg[i]))d--;else if(seg[i]===':'&&!d){seg=seg.slice(0,i).replace(/![rsa]\s*$/,'');break;}}
     const s=codeTokens(seg,'python',true);
     if(!s||/[{}]/.test(b.body.replace(/\{\{|\}\}/g,'').replace(/\{[^{}]*\}/g,'')))return null;
     out.push(...s.filter(c=>c.k!=='nl').map(c=>({...c,s:-1})),{k:'p',v:',',s:-1});
    }
    out.push({k:'p',v:')',s:-1});
   }else out.push(b);
   x++;continue;
  }
  out.push(a);
 }
 return out;
}
// review 2686-005 H2 (coordinator, PR #2695: a closed grammar): a list of the names that code may use is passed by giving
// a module, a member or a method another name (s=sys, w=io.open, const w=fs.writeFileSync), so code is read as data only
// when all of it is made of a small fixed set of statement shapes (dataGrammar). A name is bound only to a value read from
// data or made from one (a data name); the modules (fs, path, json, sys, yaml) and the functions that may be called
// (print, len, console.log, JSON.stringify …) appear only in their fixed forms, never as a value, so no other name can hold
// them. A call is a fixed function, a method of the list on a value, or a reading of data; the result of an expression is
// never called, and a callback is an arrow written in place. On the values: a subscript (node's key a written constant
// that is no inherited member: d['constructor'] is not one), an attribute (node's only, not an inherited member such as
// toString: a data name holds only what JSON holds, never a function), the operators and the methods of the list (not
// python's format, which reads attributes by its text). A data name is no global or builtin of the language (so a name
// used out of its scope is not one of them). Data is read from a written path or a word of the command (not under /dev/
// or /proc/), from the standard input, or by node's require of an existing regular .json file named by ./ or /. Any
// token or form not in the grammar (an f-string whose format spec holds a brace, a /, an unknown character) leaves the
// whole code asked about. The standard input gathered by events (process.stdin.on(…)) is not one of the forms.
const NODE_PROTO=new Set([Object.prototype,Array.prototype,String.prototype,Number.prototype,Boolean.prototype].flatMap(o=>Object.getOwnPropertyNames(o)));
NODE_PROTO.delete('length');
const NODE_KEY_BAD=k=>/^_|\\/.test(k)||/^(?:constructor|prototype|caller|callee|arguments)$/.test(k)||NODE_PROTO.has(k);
const JS_WORDS=new Set(('break case catch class const continue debugger default delete do else export extends finally for function if import in '+
 'instanceof new return super switch this throw try typeof var void while with yield let static enum await implements package protected '+
 'interface private public async of true false null undefined NaN Infinity arguments eval require module exports __dirname __filename '+
 'globalThis global process console JSON Object Array String Number Boolean Math Date Symbol Function Reflect Proxy fetch Buffer '+
 'setTimeout setInterval setImmediate queueMicrotask structuredClone parseInt parseFloat').split(' '));
// node's own globals in lower case (in -e also the built-in modules by their names); a name in upper case is barred whole
const JS_GLOBALS=new Set(('assert async_hooks atob btoa buffer child_process clearImmediate clearInterval clearTimeout cluster console constants '+
 'crypto decodeURI decodeURIComponent dgram diagnostics_channel dns domain encodeURI encodeURIComponent escape eval events exports fetch fs '+
 'global globalThis http http2 https inspector isFinite isNaN module navigator net os parseFloat parseInt path perf_hooks performance '+
 'process punycode querystring queueMicrotask readline repl require setImmediate setInterval setTimeout stream string_decoder '+
 'structuredClone sys timers tls trace_events tty undefined unescape url util v8 vm wasi worker_threads zlib self window').split(' '));
const jsBarred=n=>JS_WORDS.has(n)||JS_GLOBALS.has(n)||/^[A-Z_]|\$/.test(n);
// a module's name may be a global's (fs, path: the same module), not a word of the language or a global it relies on
const jsModName=n=>!JS_WORDS.has(n)&&!/^[A-Z_]|\$/.test(n);
const PY_BUILTINS=new Set(('ArithmeticError AssertionError AttributeError BaseException BaseExceptionGroup BlockingIOError BrokenPipeError '+
 'BufferError BytesWarning ChildProcessError ConnectionAbortedError ConnectionError ConnectionRefusedError ConnectionResetError '+
 'DeprecationWarning EOFError Ellipsis EncodingWarning EnvironmentError Exception ExceptionGroup False FileExistsError FileNotFoundError '+
 'FloatingPointError FutureWarning GeneratorExit IOError ImportError ImportWarning IndentationError IndexError InterruptedError '+
 'IsADirectoryError KeyError KeyboardInterrupt LookupError MemoryError ModuleNotFoundError NameError None NotADirectoryError '+
 'NotImplemented NotImplementedError OSError OverflowError PendingDeprecationWarning PermissionError ProcessLookupError '+
 'PythonFinalizationError RecursionError ReferenceError ResourceWarning RuntimeError RuntimeWarning StopAsyncIteration StopIteration '+
 'SyntaxError SyntaxWarning SystemError SystemExit TabError TimeoutError True TypeError UnboundLocalError UnicodeDecodeError '+
 'UnicodeEncodeError UnicodeError UnicodeTranslateError UnicodeWarning UserWarning ValueError Warning ZeroDivisionError abs aiter all '+
 'and anext any as ascii assert async await bin bool break breakpoint bytearray bytes callable case chr class classmethod compile '+
 'complex continue copyright credits def del delattr dict dir divmod elif else enumerate eval except exec exit filter finally float '+
 'for format from frozenset getattr global globals hasattr hash help hex id if import in input int is isinstance issubclass iter '+
 'lambda len license list locals map match max memoryview min next nonlocal not object oct open or ord pass pow print property quit '+
 'raise range repr return reversed round set setattr slice sorted staticmethod str sum super try tuple type vars while with yield zip').split(' '));
const pyBarred=n=>PY_BUILTINS.has(n)||n.startsWith('_')||/[$@]/.test(n);
const JS_OPS=['===','!==','...','==','!=','<=','>=','&&','||','??','?.','=>','+=','-=','**','++','--'];
const PY_OPS=['==','!=','<=','>=','//','**','+=','-=','*=','->',':=','<<','>>'];
// The tokens of code with the operators of more than one character joined (joining characters apart only makes code
// that the language does not run read as an operator, which the grammar then refuses or reads as the language cannot)
function joinOps(toks,ops){
 const out=[];
 for(let i=0;i<toks.length;i++){
  const a=toks[i];
  if(a.k==='p'){
   let hit=null;
   for(const o of ops){if(o.split('').every((c,j)=>toks[i+j]?.k==='p'&&toks[i+j].v===c)){hit=o;break;}}
   if(hit){out.push({k:'p',v:hit,s:a.s});i+=hit.length-1;continue;}
  }
  // 1.5 and 1e5 are one number
  if(a.k==='num'&&toks[i+1]?.v==='.'&&toks[i+2]?.k==='num'&&toks[i+1].s===a.s+a.v.length){out.push({k:'num',v:`${a.v}.${toks[i+2].v}`,s:a.s});i+=2;continue;}
  out.push(a);
 }
 return out;
}
class Refused extends Error{}
/**
 * Whether the code t of an interpreter of the kind ('node', 'python') is all made of the shapes that read data (above).
 * ctx: {args: the words after the code or the script (null where not known), lit(i): whether args[i] is a literal word,
 * argBase: the index of process.argv / sys.argv that args[0] is, cwd: the directory it runs in}.
 */
function dataGrammar(kind,t,ctx={}){
 try{return kind==='node'?jsGrammar(t,ctx):kind==='python'?pyGrammar(t,ctx):false;}catch(e){if(e instanceof Refused)return false;throw e;}
}
const no=()=>{throw new Refused();};
// A path that data is read from: a written string (no escape, not under /dev/ or /proc/) or a literal word of the command
function pathOk(tok,ctx,argIndex){
 const p=tok!==undefined?tok:argIndex!==undefined?(ctx.args&&argIndex>=0&&argIndex<ctx.args.length&&ctx.lit?.(argIndex)?ctx.args[argIndex]:null):null;
 if(typeof p!=='string'||!p||/\\|\$|`/.test(p)||/^\/(?:dev|proc)(?:\/|$)/.test(p)||!plainFile(p,ctx.cwd))return null;
 return p;
}
// node's require(p) reads data only for an existing regular file (not a link) named by ./, ../ or / that ends in .json
function requireOk(p,ctx){
 if(!/^(?:\.\.?\/|\/)/.test(p)||!/\.json$/.test(p))return false;
 const at=P.isAbsolute(p)?p:typeof ctx.cwd==='string'&&P.isAbsolute(ctx.cwd)?P.resolve(ctx.cwd,p):null;
 if(at===null)return false;
 try{const st=fs.lstatSync(at);return st.isFile()&&!st.isSymbolicLink();}catch{return false;}
}
function jsGrammar(t,ctx){
 const raw=codeTokens(t,'node',true);
 if(!raw)return false;
 const T=joinOps(raw.filter(a=>a.k!=='nl'),JS_OPS);
 if(T.some(a=>a.k==='str'&&a.q==='`'||a.k==='p'&&!/^(?:[()[\]{},;.:?!<>=+\-*%]|===|!==|\.\.\.|==|!=|<=|>=|&&|\|\||\?\?|\?\.|=>|\+=|-=)$/.test(a.v)||a.k==='w'&&/[@]/.test(a.v)))return false;
 let i=0;
 const data=new Set(),mods=new Map(),uses=[];
 const at=(k=0)=>T[i+k]??{},isP=(v,k=0)=>at(k).k==='p'&&at(k).v===v,isW=(v,k=0)=>at(k).k==='w'&&at(k).v===v;
 const eat=v=>{if(!isP(v)&&!isW(v))no();i++;};
 const name=()=>{const a=at();if(a.k!=='w')no();i++;return a.v;};
 const bindData=n=>{if(jsBarred(n)||mods.has(n))no();data.add(n);};
 // an arrow written in place: its parameters are data names
 const arrowAt=()=>{
  let k=0;
  if(isW('async',k))k++;
  if(at(k).k==='w'&&isP('=>',k+1))return true;
  if(!isP('(',k))return false;
  k++;
  while(!isP(')',k)){if(at(k).k!=='w')return false;k++;if(isP(',',k))k++;else if(!isP(')',k))return false;}
  return isP('=>',k+1);
 };
 const arrow=()=>{
  if(isW('async'))i++;
  if(at().k==='w')bindData(name());
  else{eat('(');while(!isP(')')){bindData(name());if(isP(','))i++;}eat(')');}
  eat('=>');
  if(isP('{'))block();else expr();
 };
 const args=(callbacks)=>{
  eat('(');const out=[];
  while(!isP(')')){
   if(arrowAt()){if(!callbacks)no();arrow();out.push('arrow');}
   else{out.push(T[i]);expr();}
   if(isP(','))i++;else if(!isP(')'))no();
  }
  eat(')');return out;
 };
 const METHODS=/^(?:slice|substring|trim|trimStart|trimEnd|split|join|includes|indexOf|lastIndexOf|startsWith|endsWith|toLowerCase|toUpperCase|padStart|padEnd|replace|replaceAll|map|filter|find|findIndex|some|every|forEach|flat|flatMap|sort|reverse|reduce|pop|shift|at|concat|toFixed|toString|localeCompare|charAt)$/;
 const CALLBACKS=/^(?:map|filter|find|findIndex|some|every|forEach|flatMap|sort|reduce|replace|replaceAll)$/;
 // a reading of data from the module fs (its name or require('fs') in place): readFileSync(P[, enc]),
 // promises.readFile(P[, enc])
 const fsRead=()=>{
  if(isP('.')&&isW('readFileSync',1)){i+=2;}
  else if(isP('.')&&isW('promises',1)&&isP('.',2)&&isW('readFile',3)){i+=4;}
  else no();
  eat('(');
  const a=at();
  if(a.k==='str'){if(pathOk(a.body,ctx)===null)no();i++;}
  else if(a.k==='num'&&a.v==='0')i++;
  else if(isW('process')&&isP('.',1)&&isW('argv',2)&&isP('[',3)&&at(4).k==='num'&&isP(']',5)){if(pathOk(undefined,ctx,Number(at(4).v)-(ctx.argBase??1))===null)no();i+=6;}
  else no();
  if(isP(',')){
   i++;
   if(at().k==='str'&&/^utf-?8$/i.test(at().body))i++;
   else if(isP('{')&&isW('encoding',1)&&isP(':',2)&&at(3).k==='str'&&/^utf-?8$/i.test(at(3).body)&&isP('}',4))i+=5;
   else no();
  }
  eat(')');
 };
 const primary=()=>{
  const a=at();
  if(a.k==='num'||a.k==='str'){i++;return;}
  if(a.k==='p'){
   if(a.v==='['){i++;while(!isP(']')){expr();if(isP(','))i++;else if(!isP(']'))no();}i++;return;}
   if(a.v==='{'){
    i++;
    while(!isP('}')){const k=at();if(!(k.k==='w'||k.k==='str')||NODE_KEY_BAD(k.k==='w'?k.v:k.body))no();i++;eat(':');expr();if(isP(','))i++;else if(!isP('}'))no();}
    i++;return;
   }
   if(a.v==='('){
    i++;
    // (async () => {…})() and (() => {…})(): run in place
    if(arrowAt()){arrow();eat(')');eat('(');eat(')');return;}
    expr();while(isP(',')){i++;expr();}eat(')');return;
   }
   if(a.v==='!'||a.v==='-'||a.v==='+'){i++;unary();return;}
   no();
  }
  const v=name();
  if(/^(?:true|false|null|undefined|NaN|Infinity)$/.test(v))return;
  if(v==='typeof'||v==='await'){unary();return;}
  if(data.has(v)||!jsBarred(v)&&!mods.has(v)&&!isP('(')){uses.push(v);return;}
  if(mods.has(v)){if(mods.get(v)!=='fs')no();fsRead();return;}
  if(v==='require'){
   eat('(');const s=at();
   if(s.k==='str'&&/^(?:node:)?fs$/.test(s.body)){i++;eat(')');fsRead();return;}
   if(s.k==='str'&&pathOk(s.body,ctx)&&requireOk(s.body,ctx)){i++;eat(')');return;}
   if(isW('process')&&isP('.',1)&&isW('argv',2)&&isP('[',3)&&at(4).k==='num'&&isP(']',5)){const p=pathOk(undefined,ctx,Number(at(4).v)-(ctx.argBase??1));if(p===null||!requireOk(p,ctx))no();i+=6;eat(')');return;}
   no();
  }
  if(v==='console'){eat('.');if(!/^(?:log|error|warn|info)$/.test(name()))no();args(false);return;}
  if(v==='process'){
   eat('.');const m=name();
   if(m==='argv'){return;}
   if(m==='exit'){args(false);return;}
   if(m==='stdout'||m==='stderr'){eat('.');if(name()!=='write')no();args(false);return;}
   no();
  }
  if(v==='JSON'){
   eat('.');const m=name();
   if(m==='parse'){if(args(false).length!==1)no();return;}
   if(m==='stringify'){
    eat('(');expr();
    if(isP(',')){i++;if(isW('null'))i++;else if(isP('['))primary();else no();if(isP(',')){i++;expr();}}
    eat(')');return;
   }
   no();
  }
  if(v==='Object'){eat('.');if(!/^(?:keys|values|entries)$/.test(name()))no();if(args(false).length!==1)no();return;}
  if(v==='Array'){eat('.');if(name()!=='isArray')no();args(false);return;}
  if(v==='Math'){eat('.');if(!/^(?:max|min|round|floor|ceil|abs)$/.test(name()))no();args(false);return;}
  if(/^(?:String|Number|Boolean|parseInt|parseFloat)$/.test(v)){args(false);return;}
  no();
 };
 const postfix=()=>{
  primary();
  for(;;){
   if(isP('.')||isP('?.')){
    i++;
    if(isP('[')){i++;key();continue;}
    const m=name();
    if(isP('(')){
     if(!METHODS.test(m))no();
     const a=args(CALLBACKS.test(m));
     // the replacement of replace is a written string or an arrow
     if(/^replace/.test(m)&&a.length>1&&a[1]!=='arrow'&&!(a[1]?.k==='str'&&(T[T.indexOf(a[1])+1]?.v===')'||T[T.indexOf(a[1])+1]?.v===',')))no();
     continue;
    }
    if(NODE_KEY_BAD(m))no();
    continue;
   }
   if(isP('[')){i++;key();continue;}
   if(isP('('))no();
   return;
  }
 };
 // a subscript's key: a written number or a string that names no inherited member
 const key=()=>{const k=at();if(k.k==='num'||k.k==='str'&&!NODE_KEY_BAD(k.body)){i++;eat(']');return;}no();};
 const unary=()=>{if(isP('!')||isP('-')||isP('+')){i++;unary();return;}if(isW('typeof')||isW('await')){i++;unary();return;}postfix();};
 const BIN=/^(?:\|\||&&|\?\?|===|!==|==|!=|<|>|<=|>=|\+|-|\*|%)$/;
 const expr=()=>{
  unary();
  while(at().k==='p'&&BIN.test(at().v)||isW('in')){i++;unary();}
  if(isP('?')){i++;expr();eat(':');expr();}
 };
 const block=()=>{eat('{');while(!isP('}'))statement();eat('}');};
 const statement=()=>{
  if(isP(';')){i++;return;}
  if(isP('{')){block();return;}
  if(isW('const')||isW('let')||isW('var')){
   i++;
   do{
    const n=name();
    if(isP('=')&&isW('require',1)&&isP('(',2)&&at(3).k==='str'&&/^(?:node:)?(?:fs|path)$/.test(at(3).body)&&isP(')',4)&&(isP(',',5)||isP(';',5)||at(5).k===undefined||at(5).k==='w')){
     if(!jsModName(n)||data.has(n))no();mods.set(n,at(3).body.replace('node:',''));i+=5;
    }else{bindData(n);if(isP('=')){i++;expr();}}
   }while(isP(',')&&++i);
   return;
  }
  if(isW('import')){
   i++;const n=name();eat('from');const s=at();
   if(s.k!=='str'||!/^(?:node:)?(?:fs|path)$/.test(s.body)||!jsModName(n)||data.has(n))no();
   mods.set(n,s.body.replace('node:',''));i++;return;
  }
  if(isW('if')){i++;eat('(');expr();eat(')');statement();if(isW('else')){i++;statement();}return;}
  if(isW('for')){
   i++;eat('(');if(!(isW('const')||isW('let')||isW('var')))no();i++;bindData(name());
   if(!(isW('of')||isW('in')))no();i++;expr();eat(')');statement();return;
  }
  if(isW('return')){i++;if(!isP(';')&&!isP('}'))expr();return;}
  if(isW('break')||isW('continue')){i++;return;}
  if(at().k==='w'&&(isP('=',1)||isP('+=',1)||isP('-=',1))){const n=name();if(!data.has(n)&&(jsBarred(n)||mods.has(n)))no();data.add(n);i++;expr();return;}
  expr();
 };
 while(i<T.length)statement();
 // a name used is a data name bound somewhere in the code (none is a global: jsBarred)
 return uses.every(n=>data.has(n))&&[...mods.keys()].every(n=>!data.has(n));
}
function pyGrammar(t,ctx){
 if(/'''|"""/.test(t))return false;
 const raw=pyTokens(t);
 if(!raw)return false;
 // a newline inside brackets joins the lines; a statement ends at a newline outside them or at ;
 const lines=[];let d=0;
 for(const a of raw){
  if(a.k==='p'&&'([{'.includes(a.v))d++;else if(a.k==='p'&&')]}'.includes(a.v))d--;
  if(a.k==='nl'){if(d>0||lines.at(-1)?.k==='nl'||!lines.length)continue;}
  lines.push(a);
 }
 const T=joinOps(lines,PY_OPS);
 if(T.some(a=>a.k==='p'&&!/^(?:[()[\]{},;.:<>=+\-*%]|==|!=|<=|>=|\/\/|\/|\+=|-=)$/.test(a.v)||a.k==='w'&&/[$@]/.test(a.v)||a.k==='str'&&a.q==='`'))return false;
 let i=0;
 const data=new Set(),mods=new Set(),uses=[];
 const at=(k=0)=>T[i+k]??{},isP=(v,k=0)=>at(k).k==='p'&&at(k).v===v,isW=(v,k=0)=>at(k).k==='w'&&at(k).v===v;
 const eat=v=>{if(!isP(v)&&!isW(v))no();i++;};
 const name=()=>{const a=at();if(a.k!=='w')no();i++;return a.v;};
 const bindData=n=>{if(pyBarred(n)||mods.has(n))no();data.add(n);};
 const target=()=>{if(isP('(')){i++;target();while(isP(',')){i++;target();}eat(')');return;}bindData(name());while(isP(',')&&at(1).k==='w'&&!isW('in',1)){i++;bindData(name());}};
 // a file read as data: open(P[, mode r/rb/rt][, encoding=…]) or sys.stdin
 const file=()=>{
  if(isW('sys')&&isP('.',1)&&isW('stdin',2)&&mods.has('sys')){i+=3;return;}
  if(!isW('open'))no();
  i++;eat('(');
  const a=at();
  if(a.k==='str'){if(pathOk(a.body,ctx)===null)no();i++;}
  else if(isW('sys')&&isP('.',1)&&isW('argv',2)&&isP('[',3)&&at(4).k==='num'&&isP(']',5)&&mods.has('sys')){if(pathOk(undefined,ctx,Number(at(4).v)-(ctx.argBase??1))===null)no();i+=6;}
  else no();
  while(isP(',')){
   i++;
   if(at().k==='str'&&/^[rbt]{1,2}$/.test(at().body)&&!/b.*b|r.*r|t.*t/.test(at().body))i++;
   else if(isW('encoding')&&isP('=',1)&&at(2).k==='str'&&/^(?:utf-?8|ascii|latin-?1)$/i.test(at(2).body))i+=3;
   else no();
  }
  eat(')');
 };
 const callArgs=(kw={})=>{
  eat('(');let n=0;
  while(!isP(')')){
   if(at().k==='w'&&isP('=',1)){const k=name();i++;const f=kw[k];if(!f)no();f();}
   else{
    if(isP('*'))no();
    expr();n++;
    // a generator in the call's parentheses
    if(isW('for'))comp(')');
   }
   if(isP(','))i++;else if(!isP(')'))no();
  }
  eat(')');return n;
 };
 const stream=()=>{if(!(isW('sys')&&isP('.',1)&&(isW('stdout',2)||isW('stderr',2))&&mods.has('sys')))no();i+=3;};
 const lambda=()=>{eat('lambda');bindData(name());while(isP(',')){i++;bindData(name());}eat(':');expr();};
 const CALLEES={print:{sep:()=>expr(),end:()=>expr(),flush:()=>expr(),file:stream},len:{},str:{},int:{},float:{},bool:{},repr:{},
  sorted:{key:lambda,reverse:()=>expr()},list:{},tuple:{},set:{},dict:{},min:{},max:{},sum:{},any:{},all:{},enumerate:{},zip:{},range:{},abs:{},round:{}};
 const METHODS=/^(?:get|keys|values|items|strip|lstrip|rstrip|split|rsplit|splitlines|join|startswith|endswith|lower|upper|replace|count|find|ljust|rjust|zfill|title|append)$/;
 const comp=close=>{while(isW('for')){i++;target();eat('in');orTest();while(isW('if')){i++;orTest();}}if(!isP(close))no();};
 const primary=()=>{
  const a=at();
  if(a.k==='num'){i++;return;}
  if(a.k==='str'){while(at().k==='str')i++;return;}
  if(a.k==='p'){
   const close={'(':')','[':']','{':'}'}[a.v];
   if(!close)no();
   i++;
   if(isP(close)){i++;return;}
   expr();
   if(close==='}'&&isP(':')){i++;expr();}
   if(isW('for'))comp(close);
   while(isP(',')){i++;if(isP(close))break;expr();if(close==='}'&&isP(':')){i++;expr();}}
   eat(close);return;
  }
  const v=name();
  if(/^(?:True|False|None)$/.test(v))return;
  if(data.has(v)||!pyBarred(v)&&!mods.has(v)&&!isP('(')){uses.push(v);return;}
  if(v==='open'){i--;file();if(!(isP('.')&&(isW('read',1)||isW('readlines',1))&&isP('(',2)&&isP(')',3)))no();i+=4;return;}
  if(mods.has(v)){
   eat('.');const m=name();
   if(v==='json'&&m==='load'){eat('(');file();eat(')');return;}
   if(v==='yaml'&&m==='safe_load'){eat('(');if(isW('open')||isW('sys')&&isW('stdin',2))file();else expr();eat(')');return;}
   if(v==='json'&&m==='loads'){if(callArgs()!==1)no();return;}
   if(v==='json'&&m==='dumps'){callArgs({indent:()=>expr(),ensure_ascii:()=>expr(),sort_keys:()=>expr()});return;}
   if(v==='sys'&&m==='argv')return;
   if(v==='sys'&&m==='stdin'){if(!(isP('.')&&isW('read',1)&&isP('(',2)&&isP(')',3)))no();i+=4;return;}
   if(v==='sys'&&m==='exit'){callArgs();return;}
   no();
  }
  if(Object.hasOwn(CALLEES,v)&&isP('(')){callArgs(CALLEES[v]);return;}
  no();
 };
 const postfix=()=>{
  primary();
  for(;;){
   if(isP('[')){
    i++;
    if(!isP(':'))expr();
    while(isP(':')){i++;if(!isP(']')&&!isP(':'))expr();}
    eat(']');continue;
   }
   if(isP('.')){i++;const m=name();if(!METHODS.test(m)||!isP('('))no();callArgs();continue;}
   if(isP('('))no();
   return;
  }
 };
 const unary=()=>{if(isP('-')||isP('+')){i++;unary();return;}postfix();};
 const BIN=/^(?:\+|-|\*|\/|\/\/|%|==|!=|<|>|<=|>=)$/;
 const arith=()=>{unary();for(;;){if(at().k==='p'&&BIN.test(at().v)){i++;unary();continue;}
  if(isW('in')||isW('is')){i++;if(isW('not'))i++;unary();continue;}
  if(isW('not')&&isW('in',1)){i+=2;unary();continue;}
  return;}};
 const notTest=()=>{if(isW('not')){i++;notTest();return;}arith();};
 const orTest=()=>{notTest();while(isW('and')||isW('or')){i++;notTest();}};
 const expr=()=>{orTest();if(isW('if')){i++;orTest();eat('else');expr();}};
 const simple=()=>{
  if(isW('pass')||isW('break')||isW('continue')){i++;return;}
  if(isW('import')){
   i++;
   do{const m=name();while(isP('.')){i++;name();}if(isW('as'))no();if(data.has(m))no();mods.add(m);}while(isP(',')&&++i);
   return;
  }
  // a target bound: a name or names, then = or +=
  const save=i;
  if(at().k==='w'&&!pyBarred(at().v)&&!mods.has(at().v)){
   let k=0,ok=true;
   for(;;){if(at(k).k!=='w'){ok=false;break;}k++;if(isP(',',k)){k++;continue;}break;}
   if(ok&&(isP('=',k)||isP('+=',k)||isP('-=',k))){
    for(;;){bindData(name());if(isP(',')){i++;continue;}break;}
    i++;expr();while(isP(',')){i++;expr();}
    return;
   }
  }
  i=save;
  expr();
 };
 const statement=()=>{
  if(at().k==='nl'||isP(';')){i++;return;}
  if(isW('for')){i++;target();eat('in');expr();eat(':');return;}
  if(isW('if')||isW('elif')){i++;expr();eat(':');return;}
  if(isW('else')){i++;eat(':');return;}
  simple();
  if(!(at().k==='nl'||isP(';')||i>=T.length))no();
 };
 while(i<T.length)statement();
 return uses.every(n=>data.has(n));
}
const QUOTED_PATH=/(["'])[^"'\\\n$`]*\/[^"'\\\n$`]*\1/g;
const LOADS_NAME=/\b(?:runpy|importlib|run_path|run_module|exec_module|load_source|SourceFileLoader|vm|Worker)\b/;
const LOADS_PATH=/\b(?:require|import)\s*\(\s*(?!["'][\w@][\w@/:-]*["'])|\bimport\s+[^;\n]*?\bfrom\s*["'][./]|\bimport\s*["'][./]/;
const READ_CALL=/(?:\b(?:readFileSync|readFile|createReadStream|open)\s*\(\s*)$/;
// Whether every place where the text t names one of the files keys is a quoted path (a directory before the name, nothing
// after it, no expansion) that is the first argument of a reading call.
function readsOnly(t,keys){
 for(const k of keys){
  for(let i=t.indexOf(k);i>=0;i=t.indexOf(k,i+1)){
   // another name that ends with it (xf.json) is another file
   if(i>0&&!/[\s"'`/(=,]/.test(t[i-1]))continue;
   const q=t[i+k.length];
   if(q!=='"'&&q!=="'")return false;
   const start=t.lastIndexOf(q,i-1),pre=start<0?'':t.slice(start+1,i);
   if(start<0||pre&&!pre.endsWith('/')||/[\s"'`$\\{]/.test(pre)||!READ_CALL.test(t.slice(0,start)))return false;
  }
 }
 return true;
}
// Whether cw[0] is a reserved word of the shell (one of re) read as such: as written, unquoted, where a command starts
// (first, or after reserved words only: do for, then case, { for; review 017 M1), with no redirection before it.
// CodeRabbit: "for", \for, command for, A=1 for or do env done run a program of that name.
function reservedWord(cmd,cw,re){
 const lit=t=>t!==undefined&&t.adjacent-t.start===word(t).length,at=cmd.words.length-cw.length,w0=cmd.words[at];
 return re.test(cw[0]??'')&&at>=0&&lit(w0)&&word(w0)===cw[0]&&
  cmd.words.slice(0,at).every(t=>lit(t)&&/^(?:do|then|else|elif|\{|!|if|while|until|time)$/.test(word(t)))&&
  // review 018 N1: after a redirection (>out for, do 2>&1 for) it is a command name; a redirection whose place is
  // not known keeps it one (fail-closed)
  cmd.redirs.every(r=>Number.isInteger(r.target?.start)&&r.target.start>w0.start);
}
function writtenUse(cmd,v,bound,text){
 const {cw}=v;
 if(!cw.length)return null;
 const n=base(cw[0]),fn=bound.fns?.has(cw[0]);
 // #2640 (the decision on alternative 2, PR #2641 comment 8127860151): git asks after any content from outside, a clone
 // too (main passed git after a clone: a cloned file may be read as git's config by an assignment, -c, -C or a cd)
 if(n==='git'&&!fn&&(bound.gitRead||bound.outside))return WRITTEN_USE;
 // #2640: a reserved word of the shell that is read as a command (for, select, case, done, fi, esac) reads no file. Only
 // as written, unquoted, where a command starts: first, or after reserved words only (do for, then case, { for; review
 // 017 M1), with no redirection before it. CodeRabbit: "for", \for, command for, A=1 for or do env done run a program named for or done, judged as one.
 const reserved=reservedWord(cmd,cw,/^(?:for|select|case|done|fi|esac)$/);
 // review 008 H2 (the decision on option 1, narrowed): a program that may read a default-named config, hook or build file
 // (DEFAULT_LOADERS: git with any subcommand, make, npm …) is not a data program next to signed code that writes files
 if(!reserved&&!fn&&DEFAULT_LOADERS.test(n)){const need=loaderNeed(cw);(bound.loaders??=[]).push({seq:bound.seq,need});if((bound.signedWrites??[]).some(w=>w.seq!==bound.seq&&w.risk>=need))return SIGNED_USE;}
 // #2708 (review H1): after interpreter code whose text names a listed operation, a later command that is not a data program
 // may run or load what the code wrote (a script, a Makefile for make, a conftest.py for pytest; the interpreter's writes
 // are not followed): it asks, as after content from outside. The commands that are not data programs are kept by their
 // place (bound.seq) for a script written in the command and run before them (runText)
 if(!reserved&&!afterWriteData(cw,bound)){
  (bound.nonData??=[]).push(bound.seq);
  if([...(bound.signedSeqs??[])].some(s=>s!==bound.seq))return SIGNED_USE;
 }
 // reviews 2686-007 N4, 008 N4 and N5: a write not followed after code read as data (in a loop, it may run again after it)
 if(bound.outside&&bound.dataRead&&!writesFollowed(cw))return WRITTEN_USE;
  if(bound.outside&&!reserved&&!afterWriteData(cw,bound)){if(!readsAsData(v,bound,text))return WRITTEN_USE;bound.dataRead=true;}
 if(bound.outside)tracing?.push({consumer:n,why:reserved?'shell-word':'data-program'});
 const names=bound.unknownNames??new Set();
 // #2538: the files written with a known text (a here-document, a literal echo or printf) that a later word or option
 // value names as above (awk -f p.awk, node -r ./w.js, python3 -m t, make -f x.mk) are read as the code the command may
 // load from them (writtenRuns: an interpreter's as its code, a shell's as shell code, another program's both ways), not
 // only those run as a script (recordRuns). Only an option value (--x=…, -fx), the word after a short option that loads
 // a file (SHORT_LOADS) or after such a long option (LOAD_LONG) names such a file (a bare operand, pandoc notes.md, is data, as before).
 const known=bound.known??new Set();
 if(!names.size&&!known.size)return null;
 const own={fns:bound.fns},ran={};
 recordWrites(cmd,[v],own,text);
 recordRuns(cmd,v,ran);
 const loads=new Set(),runKeys=new Set((ran.runs??[]).map(r=>r.key));
 // a module name (mod) names a file by its name without the extension (python3 -m t loads t.py)
 const load=(k,mod)=>{
  for(const x of mod?bound.knownStems?.get(k)??[]:[k])
   if(known.has(x)&&!own.written?.has(x)&&!runKeys.has(x))loads.add(x);
 };
 const result=writtenName(cmd,v,bound,names,own,load);
 const kind=fn?'exec':INTERP.test(n)?'interp':SHELL.test(n)||OTHER_SHELL.test(n)?'shell':'exec';
 for(const k of loads)(bound.runs??=[]).push({key:k,kind,n,at:bound.seq,loaded:true});
 return result;
}
// #2538: the long options whose next word is a file of code or settings that a program loads (a flag, prettier --check
// n.txt, takes no value: its next word is an operand)
// The short options whose next word is such a file, by program (any other one-letter option may be a flag: pandoc -s
// notes.md, prettier -w n.md, markdownlint -f n.md take an operand)
const SHORT_LOADS=new Map(Object.entries({make:/^-f$/,gmake:/^-f$/,bsdmake:/^-f$/,node:/^-r$/,ruby:/^-r$/,lua:/^-l$/,psql:/^-f$/,gdb:/^-x$/,vim:/^-[Su]$/,nvim:/^-[Su]$/,emacs:/^-l$/}));
const LOAD_LONG=/^--(?:rcfile|init-file|require|import|loader|experimental-loader|config|config-file|file|makefile|script|load|include|preload|rc)$/;
function writtenName(cmd,v,bound,names,own,load){
 const {cw}=v,n=base(cw[0]),fn=bound.fns?.has(cw[0]);
 let ws=cw;
 if(!fn&&DATA_CONSUMERS.has(n)){
  ws=cw.slice(1).filter(w=>/^--?[\w-]+=/.test(w));
  if(/^(?:g?sed|[gmn]?awk)$/.test(n))for(const x of scriptWords(n,cw))if(x.file)ws.push(x.value);
  if(n==='git'){ws=[];for(const p of gitSettings(cw).pairs)if(p.value!==undefined)ws.push(p.value);}
 }else if(!fn&&(SHELL.test(n)||OTHER_SHELL.test(n)||INTERP.test(n))){
  const src=SHELL.test(n)||OTHER_SHELL.test(n)?shellSource(cw):interpSource(n,cw);
  if(src.at!==undefined)ws=cw.slice(0,src.at+1);
  const mods=bound.unknownModules;
  if(INTERP.test(n)){
   const mn=moduleNames(n,ws);
   for(const k of mn)load(k,true);
   if(mods?.size&&mn.some(k=>mods.has(k)&&![...(own.written?.keys()??[])].some(x=>x.startsWith(`${k}.`))))return WRITTEN_NAME;
  }
 }
 const data=!fn&&DATA_CONSUMERS.has(n);
 for(let j=0;j<ws.length;j++)if(data||j>0&&(ws[j].startsWith('-')||!fn&&SHORT_LOADS.get(n)?.test(ws[j-1])||LOAD_LONG.test(ws[j-1])))for(const k of useKeys(ws[j]))load(k);
 return ws.some(w=>useKeys(w).some(k=>names.has(k)&&!own.written?.has(k)))?WRITTEN_NAME:null;
}
// The files that the command writes (its output redirections, and per reading vs: tee, curl, wget, cp and the like, dd).
// #2548 (review M1): the programs that write, copy, move, link or unpack files named by their words, and the git
// subcommands that change the files of the work tree: a script file that one of them may change is not read from disk as
// it is now (writtenRuns: a script run after them in the Bash command; recordRuns keeps what was recorded before it).
const TOUCHERS=/^(?:cp|mv|ln|install|rsync|ditto|dd|tee|g?sed|perl|ruby|patch|ed|ex|truncate|scp|sftp)$/;
const COPIERS=/^(?:cp|mv|ln|install|rsync|ditto|scp|sftp)$/,EDITORS=/^(?:g?sed|perl|ruby)$/;
const UNPACKERS=/^(?:tar|bsdtar|gtar|unzip|7z|7za|cpio|pax|ar|bunzip2|gunzip|unxz|zstd)$/;
const DECOMPRESS=new Set('gunzip zcat bunzip2 bzcat unxz xzcat unzstd zstdcat lzcat unlzma'.split(' '));
const COMPRESS=new Set('gzip xz bzip2 zstd lzma'.split(' '));
// A stream decoder with a file operand reads that file instead of the pipe.
function decodesPipe(n,cw){
 const compressed=COMPRESS.has(n);
 if(!compressed&&!DECOMPRESS.has(n)&&n!=='iconv'&&n!=='base32')return false;
 const spec=n==='iconv'?{short:'f:t:o:cs',long:{'from-code':1,'to-code':1,output:1},alias:{t:'to-code'}}:
  {short:'dctlfqvko:',long:{decompress:0,uncompress:0,stdout:0,test:0,list:0,output:1}};
 const {opts,operands}=getoptRead(cw,{...spec,permute:true});
 if(opts.some(o=>['t','l','test','list','o','output'].includes(o.name)))return false;
 if(compressed&&!opts.some(o=>['d','decompress','uncompress'].includes(o.name)))return false;
 return !operands.length||operands.some(i=>cw[i]==='-'||cw[i]==='/dev/stdin');
}
const GIT_TREE=/^(?:checkout|restore|switch|reset|stash|pull|merge|rebase|am|apply|cherry-pick|revert|worktree|read-tree|checkout-index|sparse-checkout|submodule|clone)$/;
// review N5: whether a git command may change the files of the work tree: its subcommand (after the options of git) is
// one of GIT_TREE, and not in a mode that leaves the files as they are (stash list or show, any worktree subcommand (it
// changes another directory), submodule status or summary, apply --check or a summary without --apply, checkout with no
// operand or only a new branch at HEAD (-b x), switch -c x with no start point, restore --staged without --worktree,
// reset without --hard, --merge or --keep: they change the index or refs only)
function gitTreeChange(cw){
 const k=gitSettings(cw).sub,sub=cw[k];
 if(!GIT_TREE.test(sub??''))return false;
 const args=cw.slice(k+1),ps=positionals(args),first=ps[0];
 if(sub==='stash')return !/^(?:list|show)$/.test(first??'');
 if(sub==='worktree')return false;
 if(sub==='submodule')return first!==undefined&&!/^(?:status|summary)$/.test(first);
 if(sub==='apply')return args.includes('--apply')||!args.some(w=>/^--(?:check|stat|numstat|summary)$/.test(w));
 // -b, -B, --orphan take the new branch; what is left (a start point, paths, --) changes the files
 const rest=(new_)=>{const r=[];for(let i=0;i<args.length;i++){if(new_.test(args[i])){i++;continue;}r.push(args[i]);}return r;};
 if(sub==='checkout'){const r=rest(/^-[bB]$|^--orphan$/);return r.length>0&&!(r.length<args.length&&r.every(w=>/^-(?:q|-quiet|-track|t|-no-track)$/.test(w)));}
 if(sub==='switch'){const r=rest(/^-[cC]$|^--(?:create|force-create|orphan)$/);return r.length<args.length?r.some(w=>!w.startsWith('-')):true;}
 if(sub==='restore')return !args.some(w=>/^--staged$|^-S$/.test(w))||args.some(w=>/^--worktree$|^-W$|^-[A-Za-z]*W/.test(w));
 if(sub==='reset')return args.some(w=>/^--(?:hard|merge|keep)$/.test(w));
 return true;
}
// Whether an unpacker writes files (review N2: creating, listing or printing an archive does not): tar and the like with
// x, --extract or --get; unzip without -l, -t, -v, -Z, -p; 7z x or e; cpio -i; pax -r; ar x; a decompressor without -c,
// -t, -l, --stdout (zstd only with -d).
function extracts(n,cw){
 const a=cw.slice(1);
 if(/^(?:g|bsd)?tar$/.test(n))return a.some((w,i)=>/^--(?:extract|get)$/.test(w)||/^-[A-Za-z]*x/.test(w)||i===0&&/^[A-Za-z]*x[A-Za-z]*$/.test(w));
 if(n==='unzip')return !a.some(w=>/^-[A-Za-z]*[ltvZp]/.test(w));
 if(/^7za?$/.test(n))return /^[xe]$/.test(a[0]??'');
 if(n==='cpio')return a.some(w=>/^-[A-Za-z]*[ip]|^--(?:extract|pass-through)$/.test(w));
 if(n==='pax')return a.some(w=>/^-[A-Za-z]*r/.test(w));
 if(n==='ar')return /^-?[A-Za-z]*x/.test(a[0]??'');
 if(n==='zstd'&&!a.some(w=>/^-[A-Za-z]*d|^--decompress$/.test(w)))return false;
 return !a.some(w=>/^-[A-Za-z]*[ctl]|^--(?:stdout|to-stdout|test|list)$/.test(w));
}
// A copy, move or link into a directory (., .., a path that ends in /, -r, -a, -t and the like) may change any file under
// it (review M1): every script run after it is changed.
const TO_DIR=/^-(?:[A-Za-z]*[rRat]|-(?:recursive|archive|target-directory)(?:=|$))/;
// #2686 (#2681 item 6): the external-change confirmation asks only where a sign of an external change is on the path that
// runs. Two parts of that are decided by the words of the Bash command (kept in this file: a new source file of the
// distributed runtime needs the registration of the quality contract first):
// - copyDestinations: where a copy, move or link writes (cp, mv, ln, install, ditto), from its literal words, so that a
//   later run of another file is not taken as changed by it (destinationHit). A destination that the words do not decide
//   (a variable, a glob, a substitution, ~, an option not known, no directory known) gives null: the caller keeps its
//   wider reading (any file whose path shares a part with the copy's words, every file after a copy into a directory).
// - dataNames: whether the files that content from outside was written to are all data by their names (a JSON, a text, a
//   log), so that an interpreter whose own code is read does not load one of them as code (a downloaded json.py, a
//   package, a module without an extension is not data).
// The options that take the next word, per program (GNU and BSD); a long option with = holds its value.
const SHORT_VALUES={cp:'St',mv:'St',ln:'St',install:'gmoSt',ditto:''};
const LONG_VALUES={cp:/^--(?:suffix|target-directory|sparse|no-preserve)$/,mv:/^--(?:suffix|target-directory)$/,ln:/^--(?:suffix|target-directory)$/,
 install:/^--(?:group|mode|owner|suffix|target-directory|strip-program)$/,ditto:/^--(?:arch|bom)$/};
// install's short options that BSD and GNU read differently (-D: a directory or none; -B, -f, -h, -T take a value on BSD)
// CodeRabbit (PR #2695): a backup (-b, -S, --backup, --suffix) leaves the old file under another name: not decided
const SHORT_UNSURE={cp:/[bS]/,mv:/[bS]/,ln:/[bS]/,install:/[BDfhTMbS]/};
const RECURSIVE=/^-(?:[A-Za-z]*[rRa])|^--(?:recursive|archive)$/;
// review 2686-001 M2: the long options known exactly by their whole name (GNU getopt also takes an abbreviation, --target
// for --target-directory): another long option is not decided
const LONG_KNOWN=/^--(?:recursive|archive|force|interactive|no-clobber|verbose|parents|link|symbolic-link|dereference|no-dereference|one-file-system|remove-destination|strip-trailing-slashes|no-target-directory|attributes-only|copy-contents|debug|update|backup|preserve|reflink|relative|logical|physical|compare|preserve-timestamps|preserve-context|strip|directory|context|suffix|target-directory|sparse|no-preserve|group|mode|owner|strip-program|arch|bom|rsrc|norsrc|extattr|noextattr|qtn|noqtn|acl|noacl|keepParent|sequesterRsrc|hfsCompression|nohfsCompression|preserveHFSCompression|nopreserveHFSCompression|nocache)$/;

/**
 * The destinations of a copy, move or link command (cw: its words; lit(i): whether word i is literal, with no expansion,
 * glob or substitution; at: the absolute directory it runs in, or null): [{path, all}] (path absolute and normalized; all:
 * the destination is a directory that gets any file under it), or null when its words do not decide them.
 */
export function copyDestinations(cw,lit,at,sources){
 const n=P.basename(cw[0]??'');
 if(!Object.hasOwn(SHORT_VALUES,n))return null;
 const shortValues=SHORT_VALUES[n],longValues=LONG_VALUES[n];
 const ops=[];let target=null,dirs=n==='ditto',ended=false;
 for(let i=1;i<cw.length;i++){
  const w=cw[i];
  if(!lit(i))return null;
  if(!ended&&w==='--'){ended=true;continue;}
  if(ended||!w.startsWith('-')||w==='-'){ops.push(w);continue;}
  if(w.startsWith('--')){
   const [k,...v]=w.split('=');
   if(!LONG_KNOWN.test(k)||/^--(?:backup|suffix)$/.test(k))return null;
   if(k==='--target-directory'){if(v.length){target=v.join('=');continue;}if(i+1>=cw.length||!lit(i+1))return null;target=cw[++i];continue;}
   if(!v.length&&longValues.test(k)){i++;continue;}
   if(RECURSIVE.test(k))dirs=true;
   continue;
  }
  if(SHORT_UNSURE[n]?.test(w.slice(1)))return null;
  if(RECURSIVE.test(w))dirs=true;
  // a cluster of short options: the first that takes a value takes the rest of the word, or the next word
  for(let j=1;j<w.length;j++){
   if(!shortValues.includes(w[j]))continue;
   const value=j+1<w.length?w.slice(j+1):(i+1<cw.length&&lit(i+1)?cw[++i]:null);
   if(value===null)return null;
   if(w[j]==='t')target=value;
   break;
  }
 }
 const place=p=>{
  // CodeRabbit (PR #2695): a .. after a name is resolved after a link (out/link/../x), so it is not normalized away
  if(!p||p.startsWith('~')||/[*?[\]{}$`]/.test(p)||DOTDOT.test(p))return null;
  if(P.isAbsolute(p))return P.normalize(p);
  return typeof at==='string'&&P.isAbsolute(at)?P.resolve(at,p):null;
 };
 let dest,all,from;
 if(target!==null){dest=place(target);all=true;from=ops;}
 else if(ops.length>=2){const last=ops.at(-1);dest=place(last);all=dirs||ops.length>2||/\/$|^\.\.?$|\/\.\.?$/.test(last);from=ops.slice(0,-1);}
 // ln with one operand makes the link in the directory it runs in
 else if(n==='ln'&&ops.length===1){const b=P.basename(ops[0]);dest=b&&b!=='.'&&b!=='..'?place(b):null;all=false;from=ops;}
 else return null;
 // #2697: the sources as written and where they are (null: not known), with the place of each one made (into: the
 // destination is a directory it goes into, the last operand of several or a -t, else it is the destination itself
 // unless that is a directory on disk)
 if(dest&&sources)for(const w of from)sources.push({word:w,path:place(w),into:target!==null||from.length>1});
 return dest?[{path:dest,all}]:null;
}
// #2697: the links that a copy, move or link (n, its words cw, its destination dest, its sources: copyDestinations) may
// leave, each as {path, target}: path, where the link is; target, the real path of what it leads to, or null when that
// is not known (a source not there now: made earlier in the Bash command; a directory: it may hold links; one not read).
// ln -s leaves a link to its source word as written (resolved from the link's directory), ln a hard link to the source;
// mv, cp -R, -P, -a and ditto leave a link where the source is one (its text resolved from where it is moved to: a
// relative link leads elsewhere there). A plain file gives none.
const symbolicLink=cw=>cw.slice(1).some(w=>/^-[^-]*s/.test(w)||w==='--symbolic'||w==='--symbolic-link');
function leftLinks(n,cw,dest,sources){
 const out=[],symbolic=n==='ln'&&symbolicLink(cw);
 for(const s of sources){
  let at=dest.path;
  if(s.into||dest.all&&s.path&&isDirNow(dest.path))at=P.join(dest.path,P.basename(s.path??s.word));
  else if(isDirNow(dest.path)&&s.path)at=P.join(dest.path,P.basename(s.path));
  if(symbolic){out.push({path:at,target:realOf(P.isAbsolute(s.word)?P.normalize(s.word):P.resolve(P.dirname(at),s.word),fs)});continue;}
  if(!s.path){out.push({path:at,target:null});continue;}
  if(n==='ln'){out.push({path:at,target:realOf(s.path,fs)});continue;}
  let st=null;try{st=fs.lstatSync(s.path);}catch{/* not there now */}
  // (a file with another hard link is written through by that other name too: not known, review 002 M1)
  if(st?.isFile()&&st.nlink===1)continue;
  if(st?.isSymbolicLink()){let t=null;try{t=fs.readlinkSync(s.path);}catch{/* not read */}out.push({path:at,target:t===null?null:realOf(P.isAbsolute(t)?t:P.resolve(P.dirname(at),t),fs)});continue;}
  out.push({path:at,target:null});
 }
 return out;
}
// #2697 (review 001 M1): a copy, move or link whose destination the words do not decide (mv l "$D", mv d "$S/d2") may
// leave a link where its last operand is: a later copy or write whose path has that last part (any, where it is not
// literal or an option is) may go through it. Only where a source may be a link (one not literal, not there now, a link,
// a file with another hard link, or a directory, which may hold one); plain files moved or copied leave none, and ln
// always leaves one (review 002 M1). With a target directory every operand is a source and the place is not known.
function lostLinks(bound,n,cw,lit,at){
 const ops=[];let opt=false;
 // (a target directory, -t or --target-directory, or a word not literal that may be an option: the place is not known)
 for(let i=1;i<cw.length;i++){if(cw[i].startsWith('-')&&cw[i]!=='-'){if(/^-[A-Za-z]*t|^--t/.test(cw[i]))opt=true;continue;}ops.push(i);}
 if(opt){(bound.lostLinks??=new Set()).add('*');return;}
 const maybe=n==='ln'||ops.slice(0,-1).some(i=>{
  const w=cw[i];
  if(!lit(i)||/[*?[\]{}$`~]/.test(w))return true;
  const p=P.isAbsolute(w)?w:typeof at==='string'&&P.isAbsolute(at)?P.resolve(at,w):null;
  if(p===null)return true;
  try{const st=fs.lstatSync(p);return !(st.isFile()&&st.nlink===1);}catch{return true;}
 });
 if(!maybe&&ops.length>1)return;
 const last=ops.length?cw[ops.at(-1)]:'';
 (bound.lostLinks??=new Set()).add(last?pathKey(last):'*');
}
const lostThrough=(bound,raw)=>{
 const ls=bound.lostLinks;
 if(!ls?.size)return false;
 return ls.has('*')||raw.split('/').some(k=>k&&(ls.has(k)||/[$`*?[{]/.test(k)));
};
const isDirNow=p=>{try{return fs.statSync(p).isDirectory();}catch{return false;}};
// #2697: the destinations that a copy to d writes through the links left earlier in the Bash command (bound.leftLinks):
// the file a link leads to (and a path under it for one under the link); null when a link there leads to a place not
// known (a copy into a directory that holds one, too)
function throughLinks(bound,d){
 if(lostThrough(bound,d.path))return null;
 const more=[];
 for(const e of bound.leftLinks??[]){
  if(under(d.path,e.path)){if(e.target===null)return null;more.push({path:P.join(e.target,P.relative(e.path,d.path)),all:d.all});}
  else if(d.all&&under(e.path,d.path))return null;
 }
 return more;
}

const DOTDOT=/(?:^|\/)\.\.(?:\/|$)/;
// The real path of p: of the file, or of its directory and its name when it is not there yet; null when it is a link
// whose target is not there, or when it cannot be read.
function realOf(p,fs){
 try{return fs.realpathSync(p);}catch(e){
  if(e?.code!=='ENOENT')return null;
  try{fs.lstatSync(p);return null;}catch(x){if(x?.code!=='ENOENT')return null;}
  const d=P.dirname(p);
  if(d===p)return p;
  const r=realOf(d,fs);
  return r===null?null:P.join(r,P.basename(p));
 }
}
const under=(p,d)=>p===d||p.startsWith(d.endsWith('/')?d:`${d}/`);
/**
 * Whether a run of the absolute path run is changed by one of the destinations: 'all' (by a copy into a directory), 'one'
 * (by a copy to that file, or to a directory it is under), or null (by none). A path that is not read (a link whose target
 * is not there) is taken as changed ('one'), as are the destinations' and the run's real paths (a link to it, a link on
 * the way). fs: {realpathSync, lstatSync} (node:fs); without it only the paths as written are compared.
 */
export function destinationHit(dests,run,fs){
 if(!dests?.length)return null;
 const real=fs?realOf(run,fs):P.normalize(run),runs=[P.normalize(run)];
 if(real===null)return 'one';
 // CodeRabbit (PR #2695): a file with another hard link may be written through it (its real path differs): taken as changed
 if(fs)try{const st=fs.statSync(real);if(st.isFile?.()&&st.nlink>1)return 'one';}catch{/* not there yet */}
 runs.push(real);
 let hit=null;
 for(const d of dests){
  const r=fs?realOf(d.path,fs):d.path,forms=r===null?null:[d.path,r];
  // CodeRabbit (PR #2695, c3dd2ae31): a copy into a directory follows a link already inside it, which may lead to the file
  // run: such a directory changes every file
  if(d.all&&fs&&r!==null&&linkInside(r,fs))return 'all';
  if(forms===null||runs.some(x=>forms.some(f=>under(x,f)))){if(d.all)return 'all';hit='one';}
 }
 return hit;
}
// Whether the directory d (as it is now) holds a symbolic link at any depth; one past LINK_SCAN entries, or not read
// (but not there), is taken as holding one
const LINK_SCAN=2000;
function linkInside(d,fs){
 const queue=[d];let seen=0;
 while(queue.length){
  const x=queue.pop();let es;
  try{es=fs.readdirSync(x,{withFileTypes:true});}catch(e){if(e?.code==='ENOENT'||e?.code==='ENOTDIR')continue;return true;}
  for(const e of es){
   if(++seen>LINK_SCAN||e.isSymbolicLink())return true;
   if(e.isDirectory())queue.push(P.join(x,e.name));
  }
 }
 return false;
}

// The names of files that are data to an interpreter: it does not load them as code by a name or a path it searches.
const DATA_NAME=/^[^/]+\.(?:json|jsonl|ndjson|txt|md|markdown|log|out|err|csv|tsv|ya?ml|xml|html?|diff|patch|png|jpe?g|gif|svg|pdf|ttf|otf|woff2?)$/i;
/** The files that a program reads by their default names, without a word naming them, and whose text can make it run
 * commands or load code (a build, package, test, task, hook or deploy tool and its configuration): program -> names (a
 * string, or a RegExp for a family of names: Taskfile.dist.yml, compose.override.yaml, tsconfig.base.json). A name is
 * matched by the last part of the path and without case (a case-insensitive file system, macOS or Windows, opens
 * CMakeLists.txt for cmakelists.txt). #2674 (the coordinator's decision on PR #2749: a name and its program as a pair):
 * where a fetch in a frame writes such a file, a later command asks only where it is a program that reads that name
 * (cmake after CMakeLists.txt, tsc after tsconfig.json; behind a launcher or a runner read by its words, npx tsc, docker
 * compose); any other command (date, jq, a tool not known, /usr/bin/true) passes as on main. Not read: a program that
 * runs the tool for itself (npm test running tsc, ./build.sh running make), and a name not in the table. */
export const DEFAULT_READ_FILES=Object.freeze({
 make:['Makefile','makefile','GNUmakefile'],cmake:['CMakeLists.txt',/^CMake(?:User)?Presets\.json$/i],ant:['build.xml'],mvn:['pom.xml','extensions.xml'],
 gmake:['Makefile','makefile','GNUmakefile'],npm:['package.json','package-lock.json','npm-shrinkwrap.json'],pnpm:['package.json','pnpm-workspace.yaml'],
 yarn:['package.json','.yarnrc.yml'],bun:['package.json'],
 lerna:['lerna.json'],nx:['nx.json','project.json'],turbo:['turbo.json'],rush:['rush.json'],
 tsc:[/^[jt]sconfig(?:\.[^/]+)?\.json$/i],deno:[/^deno\.jsonc?$/i],composer:['composer.json'],
 pytest:['conftest.py','pyproject.toml'],pip:['pyproject.toml'],conda:[/^environment\.ya?ml$/i],direnv:['.envrc'],cargo:['Cargo.toml'],
 dart:['pubspec.yaml'],docker:[/^(?:docker-)?compose(?:\.override)?\.ya?ml$/i],task:[/^taskfile(?:\.dist)?\.ya?ml$/i],
 'pre-commit':[/^\.pre-commit-(?:config|hooks)\.ya?ml$/i],lefthook:[/^\.?lefthook(?:-local)?\.(?:ya?ml|json)$/i],husky:[/^\.huskyrc(?:\.json)?$/i],
 'lint-staged':[/^\.lintstagedrc(?:\.json|\.ya?ml)?$/i],'semantic-release':[/^\.releaserc(?:\.json|\.ya?ml)?$/i],
 eslint:[/^\.eslintrc(?:\.json|\.ya?ml)?$/i],babel:[/^(?:\.babelrc(?:\.json)?|babel\.config\.json)$/i],prettier:[/^\.prettierrc(?:\.json|\.ya?ml)?$/i],
 mocha:[/^\.mocharc\.(?:json|ya?ml)$/i],jest:['jest.config.json'],mkdocs:[/^mkdocs\.ya?ml$/i],goreleaser:[/^\.?goreleaser\.ya?ml$/i],
 vercel:['vercel.json','now.json'],firebase:['firebase.json'],skaffold:[/^skaffold\.ya?ml$/i],devcontainer:[/^\.?devcontainer\.json$/i],
 serverless:[/^serverless\.(?:ya?ml|json)$/i],gcloud:[/^(?:app|cloudbuild)\.ya?ml$/i],kubectl:[/^kustomization\.ya?ml$/i],
});
const nameIs=(n,k)=>typeof n==='string'?n.toLowerCase()===k.toLowerCase():n.test(k);
// The other names of a program of the table: a wrapper script (mvnw), another binary of the same tool (docker-compose,
// podman-compose, sls, vc, go-task; podman compose: readerPrograms), and a module run by python -m (pre_commit)
export const DEFAULT_READ_ALIASES=Object.freeze({mvnw:'mvn',mvnd:'mvn','docker-compose':'docker','podman-compose':'docker',
 sls:'serverless',vc:'vercel','go-task':'task',pre_commit:'pre-commit',pip3:'pip'});
const RUNNER_OWN=new Set(['add','audit','bin','cache','ci','config','create','dedupe','dlx','exec','help','i','import','info','init','install','link',
 'list','ls','outdated','pack','prune','publish','rebuild','remove','rm','root','run','run-script','set','start','store','test','unlink','update','up',
 'upgrade','version','why','workspace','workspaces','x']);
/** The programs of the table that the words cw (a command as read: behind a launcher already) may run: the program
 * itself (also by a path or another name), the bin a runner runs by its shorthand (yarn eslint, pnpm jest, bun run tsc),
 * and the module of python -m. */
// Options of a runner (pnpm, yarn, bun) that always take the next word as their value (PR CodeRabbit: pnpm --dir jest mytool)
const RUNNER_TAKES=/^(?:--filter|-F|--cwd|-C|--dir|--prefix)$/;
// A package spec with a version (eslint@8, @scope/tool@1) names the package without it (a leading @ of a scope kept)
const unversioned=w=>w.replace(/(?!^)@[^/@]*$/,'');
// Whether the words lead (before the command) end in a launcher that takes a package spec: npx, bunx, pnpx, and dlx,
// npm exec, bun x after their runner. Only there is eslint@8 the package eslint (PR CodeRabbit: not a binary of that name).
const PACKAGE_LAUNCHER=/^(?:npx|bunx|pnpx)$/;
// the subcommand of each runner that takes a package spec (npm: also its abbreviation exe, as execWord)
const SPEC_SUB={npm:/^(?:exec|exe|x)$/,pnpm:/^dlx$/,yarn:/^dlx$/,bun:/^x$/};
function specAfter(lead){
 // the runner last named, and whether a launcher of a package spec came after it (its options and their values between)
 let r=null,spec=false;
 for(const x of lead){
  if(typeof x!=='string')continue;
  const b=base(x);
  if(PACKAGE_LAUNCHER.test(b)){spec=true;r=null;}
  else if(Object.hasOwn(SPEC_SUB,b)){r=b;spec=false;}
  else if(r&&SPEC_SUB[r].test(x)){spec=true;r=null;}
 }
 return spec;
}
function readerPrograms(cw,lead=[]){
 const out=new Set(),add=(w,spec)=>{if(typeof w!=='string'||!w)return;const n=base(spec?unversioned(w):w);out.add(DEFAULT_READ_ALIASES[n]??n);};
 const n=base(cw[0]);
 // docker and podman read a compose file only for their compose subcommand: the first word after the global options
 // (and the values of those that take one; PR CodeRabbit: docker run alpine echo compose is not compose)
 if(/^(?:docker|podman)$/.test(n)){
  // an option not listed (podman --root /x) may take a value or not: both are read, as for a runner below
  const seen=new Set(),todo=[1];
  while(todo.length){
   const p=todo.pop();
   if(p>=cw.length||seen.has(p))continue;
   seen.add(p);
   const w=cw[p];
   if(w.startsWith('-')){if(DOCKER_VALUE.test(w))todo.push(p+2);else{todo.push(p+1);if(!w.includes('='))todo.push(p+2);}continue;}
   if(w==='compose')out.add('docker');
  }
  return out;
 }
 add(cw[0],specAfter(lead));
 if(/^(?:pnpm|yarn|bun|npm)$/.test(n)){
  // The words before the bin are options, their values and run (x for bun), in any mix; whether an option takes a value
  // is not known for sure (pnpm -w is a flag, -C takes one). So every split is read: from an option without =, both the
  // next word (a flag) and the one after it (a value); a word that is not an option is a candidate bin, and after run or
  // x the words go on. Fail-closed, and only a program of the table matches, so no other command asks.
  // after dlx (bun: x; npm: exec, x) the next word is a package spec (pnpm dlx eslint@8). npm runs a bin only there
  // (npm test, npm run build run scripts: their words are not read)
  const seen=new Set(),todo=[[1,false]];
  while(todo.length){
   const [p,spec]=todo.pop();
   if(p>=cw.length||seen.has(p+':'+spec))continue;
   seen.add(p+':'+spec);
   const w=cw[p];
   if(w.startsWith('-')){if(RUNNER_TAKES.test(w))todo.push([p+2,spec]);else{todo.push([p+1,spec]);if(!w.includes('='))todo.push([p+2,spec]);}continue;}
   if(!spec&&SPEC_SUB[n].test(w))todo.push([p+1,true]);
   else if(n==='npm'&&!spec)continue;
   else if(!spec&&w==='run')todo.push([p+1,false]);
   else if(spec||!RUNNER_OWN.has(w))add(w,spec);
  }
 }
 // python: the options are read up to the one that picks what runs (-c code, -m module, a script); -m may be joined to
 // flags before it (-Im) and to its module (-mpre_commit). -W and -X take a value (PR CodeRabbit).
 if(/^python(?:\d+(?:\.\d+)?)?$/.test(n))py:for(let i=1;i<cw.length;i++){
  const w=cw[i];
  if(!w.startsWith('-')||w==='-'||w==='--')break;
  if(w.startsWith('--')){if(w==='--check-hash-based-pycs')i++;continue;}
  for(let j=1;j<w.length;j++){
   const c=w[j];
   if(c==='m'){const mod=j+1<w.length?w.slice(j+1):cw[i+1];if(mod)add(mod.split('.')[0]);break py;}
   if(c==='c')break py;
   if(c==='W'||c==='X'){if(j+1===w.length)i++;break;}
  }
 }
 return out;
}
/** The body text of each definition of the function or alias name in text, or null where one is not found by its words
 * (the caller then reads the whole text). A function body ends where its braces or parentheses close (quotes skipped). */
function fnBodies(name,text){
 const q=name.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'),out=[];
 const head=new RegExp('(?:^|[\\s;&|(){}])(?:function\\s+'+q+'(?:\\s*\\(\\s*\\))?|'+q+'\\s*\\(\\s*\\))\\s*([{(])','g');
 for(const m of text.matchAll(head)){
  const open=m[1],close=open==='{'?'}':')';let d=0,k=m.index+m[0].length-1,quote='';
  for(;k<text.length;k++){
   const c=text[k];
   if(quote){if(c===quote)quote='';else if(c==='\\'&&quote==='"')k++;continue;}
   if(c==='\\'){k++;continue;}
   if(c==="'"||c==='"'){quote=c;continue;}
   if(c===open)d++;else if(c===close&&--d===0)break;
  }
  if(d!==0)return null;
  out.push(text.slice(m.index+m[0].length,k));
 }
 const alias=new RegExp('\\balias\\s+'+q+'=','g');
 for(const m of text.matchAll(alias)){const t=lex(text.slice(m.index+m[0].length))[0];if(t?.t!=='w')return null;out.push(t.v);}
 return out.length?out:null;
}
/** Whether calling the function or alias name (defined in text) may run a program of readers: a word of its body, quotes
 * removed, names one (or another name of one), also through another function it calls. Fail-closed: where a body is not
 * found, any word of the whole text counts (PR CodeRabbit: an uncalled function, es'lint'). */
function fnRuns(name,text,readers,fns,seen=new Set()){
 if(seen.has(name))return false;
 seen.add(name);
 const bodies=fnBodies(name,text);
 // the words of each command of src (split at its operators), quotes removed
 const commands=src=>{const out=[[]];for(const t of lex(src)){if(t.t==='w')out.at(-1).push(t.v);else if(t.t==='op')out.push([]);}return out;};
 // a word after npx (and the like) in its command is a package spec: its version is dropped there only
 const named=(w,i,ws)=>{const b=base(specAfter(ws.slice(0,i))?unversioned(w):w);return readers.has(DEFAULT_READ_ALIASES[b]??b);};
 const any=(src,more)=>commands(src).some(ws=>ws.some((w,i)=>named(w,i,ws)||more(w)));
 if(!bodies)return any(text,()=>false);
 return bodies.some(b=>any(b,w=>fns.has(w)&&fnRuns(w,text,readers,fns,seen)));
}
/** The programs of DEFAULT_READ_FILES that read the file named k (the last part of a path) by its default name. */
export const defaultReaders=k=>Object.keys(DEFAULT_READ_FILES).filter(p=>DEFAULT_READ_FILES[p].some(n=>nameIs(n,k)));
/** Whether every name in keys (the last parts of the paths written, '*' for one not known) is a data file's. */
export const dataNames=keys=>keys instanceof Set&&keys.size>0&&[...keys].every(k=>k!=='*'&&k!=='package.json'&&DATA_NAME.test(k));
// #2686 (①): whether a script run by the literal path p, from the directory d, may be changed by a copy, a move, a link or
// an unpack before it in the Bash command ({touched, touchedAll}). A path with a / and a known place is matched against the
// destinations the copiers' words give (destinationHit); a bare name (looked up in PATH too) or a place not known keeps
// the wider reading (a part of the copiers' words, or every file after a copy into a directory).
function runTouch(bound,p,d){
 const parts=p.split('/').some(k=>k&&bound.touched?.has(k))||bound.touched?.has('*')===true,all=bound.touchedAll===true;
 const at=p.includes('/')&&!DOTDOT.test(p)?P.isAbsolute(p)?P.normalize(p):typeof d==='string'&&P.isAbsolute(d)?P.resolve(d,p):null:null;
 if(at===null)return {touchedAll:all||bound.copyAll===true,touched:parts||p.split('/').some(k=>k&&bound.copyWords?.has(k))};
 const hit=destinationHit(bound.touchDests,at,fs);
 return {touchedAll:all||hit==='all',touched:parts||hit==='one'};
}
const TOUCH_DESTS=16;
function recordTouches(vs,bound){
 for(const v of vs){
  const {cw}=v;
  if(!cw.length)continue;
  const n=base(cw[0]);
  if(UNPACKERS.test(n)){if(extracts(n,cw))bound.touchedAll=true;}
  // git: a subcommand that changes the files of the work tree (checkout, switch, reset, pull, merge, rebase …; review
  // M1) may change every tracked file
  // #2730: gitTouched keeps the signs of the git commands for such a script (decisionClass)
  else if(n==='git'&&gitTreeChange(cw)){bound.touchedAll=true;bound.gitTouched=true;}
  else if(TOUCHERS.test(n)){
   // sed, perl and ruby change files only in place (-i); only the copiers copy into a directory
   if(EDITORS.test(n)&&!cw.slice(1).some(w=>/^-[A-Za-z]*i|^--in-place/.test(w)))continue;
   if(!COPIERS.test(n))linkWrite(bound);
   // #2686 (①): a copier whose destinations its literal words give changes only them (copyDestinations; a run elsewhere is
   // not changed by it: runTouch); its words are kept for a run whose path is not decided (a bare name, no directory)
   // review 2686-001 M1: a copy, move or link may leave a link at its destination (ln -s, cp -R of a link, mv of a link):
   // a later destination at or under an earlier one (or over it) may be written through it, so it is not decided; and once
   // one copy is not decided, every later one is read the wider way (copyLost), with the words of those decided before
   const lit=i=>{const t=v.tok?.(i);return t!==undefined&&t.expand===false&&!t.globs?.length;},sources=[];
   const named=COPIERS.test(n)?copyDestinations(cw,lit,v.at,sources):null;
   // #2697: a copy through a link that an earlier copy, move or link in the Bash command left (mv l out/l && cp x out/l)
   // writes the file the link leads to, which the words do not name: that file is a destination too, and where it is not
   // known, any file run may be changed (read for a sign: touched)
   // (a destination not decided may be any link left; a decided one is matched against the links whose places are known,
   // and against the names where a link whose place the words do not decide may be: lostLinks)
   if(COPIERS.test(n)&&(bound.leftLinks?.length||bound.lostLinks?.size)){
    const more=named?named.map(d=>throughLinks(bound,d)):[null];
    if(more.some(m=>m===null))(bound.touched??=new Set()).add('*');
    else for(const m of more)(bound.touchDests??=[]).push(...m);
   }
   if(COPIERS.test(n)&&linkCapable(n,cw)){
    // a source whose words are not literal (mv "$L" out/l) is read as a source whose link is not known, where the words
    // decide the destination otherwise
    const also=[],at=named?null:copyDestinations(cw,i=>i===cw.length-1?lit(i):true,v.at,also);
    if(named)for(const l of leftLinks(n,cw,named[0],sources))(bound.leftLinks??=[]).push(l);
    else if(at)for(const l of leftLinks(n,cw,at[0],also))(bound.leftLinks??=[]).push(l);
    else lostLinks(bound,n,cw,lit,v.at);
    if((bound.leftLinks?.length??0)>TOUCH_DESTS)(bound.lostLinks??=new Set()).add('*');
   }
   let dests=COPIERS.test(n)&&!bound.copyLost?named:null;
   // CodeRabbit (PR #2695): the comparisons are bounded (TOUCH_DESTS): more copies are read the wider way
   if(dests&&((bound.touchDests?.length??0)+dests.length>TOUCH_DESTS||dests.some(d=>(bound.touchDests??[]).some(e=>destinationHit([e],d.path,fs)||destinationHit([d],e.path,fs)))))dests=null;
   if(!dests&&COPIERS.test(n)&&!bound.copyLost){
    bound.copyLost=true;
    for(const k of bound.copyWords??[])(bound.touched??=new Set()).add(k);
    if(bound.copyAll)bound.touchedAll=true;
   }
   if(dests){
    if(linkCapable(n,cw))bound.linkMaybe=true;
    (bound.touchDests??=[]).push(...dests);
    if(dests.some(d=>d.all))bound.copyAll=true;
    for(const w of cw.slice(1))for(const k of w.split('/').filter(Boolean))(bound.copyWords??=new Set()).add(k);
    continue;
   }
   const ops=cw.slice(1).filter(w=>!w.startsWith('-'));
   if(COPIERS.test(n)&&(cw.slice(1).some(w=>TO_DIR.test(w))||ops.some(w=>w==='.'||w==='..'||w.endsWith('/'))))bound.touchedAll=true;
   for(const w of cw.slice(1)){const x=w.startsWith('-')?w.slice(w.indexOf('=')+1||w.length):w;if(x)for(const k of x.split('/').filter(Boolean))(bound.touched??=new Set()).add(k);}
  }
 }
}
// #2825: keep a separate index of the paths a fetch actually supplies. The older written map uses
// last components (including '*' for an unknown name) to decide which local files can be read.
// Neither a wildcard in that map nor an unrelated later write establishes a fetch.
// Resolve lexical paths even if cd would fail at hook time (a clone or mkdir can create the directory).
function downloadIndex(bound){
 const files=new Set(),trees=new Set(),readers=new Map(),modules=new Set(),dirs=new Set();
 const repeated=new Map(),links=new Map(),imports=new Set(),patterns=new Map();
 const reader=(d,n)=>{
  if(!readers.has(d))readers.set(d,new Set());
  readers.get(d).add(n);
 };
 // An earlier copy in a loop or an existing link can expose a later fetch.
 const repeat=(dir,src,dest)=>{
  if(!src||!dest)return;
  const key=P.resolve(dir,src);
  if(!repeated.has(key))repeated.set(key,new Set());
  repeated.get(key).add(P.resolve(dir,dest));
 };
 const register=file=>{
  files.add(file);
  if(imports.has(file))bound.fetchedCode=true;
  const d=P.dirname(file),k=pathKey(file);
  dirs.add(d);
  if(MODULE_EXT.test(P.extname(k)))modules.add(d);
  if(d.endsWith('/site-packages')&&k.endsWith('.pth'))reader('*','python');
  const names=defaultReaders(k);
  if(/\/\.git\/(?:config(?:\.worktree)?$|hooks\/)/.test(file)){
   const root=file.split('/.git/')[0];
   if(root!==file)reader(root,'git');
  }
  for(const n of names)reader(d,n);
 };
 const add=(dir,p,tree=false)=>{
  if(!p||p==='-'||nullSink(bound,p))return;
  const first=P.resolve(dir,p);
  if(tree){trees.add(first);return;}
  // Each newly supplied path is visited once, including cyclic links.
  const pending=[first];
  while(pending.length){
   const file=pending.pop();
   if(files.has(file)||nullSink(bound,file))continue;
   register(file);
   for(const dest of repeated.get(file)??[])pending.push(dest);
   const link=links.get(file);
   if(link)pending.push(link);
  }
 };
 const inside=file=>{
  if(!trees.size)return false;
  for(let d=file;;d=P.dirname(d)){if(trees.has(d))return true;if(d==='/')return false;}
 };
 // A dangling symlink can become readable after a later download. Follow
 // its target at read time, stopping at a cycle even for a chain of links.
 const has=(dir,p,exact=false)=>{
  if(!p)return false;
  let file=P.resolve(dir,p);
  if(links.get(file)){
   const seen=new Set();
   while(links.get(file)){
    if(seen.has(file))return false;
    seen.add(file);
    file=links.get(file);
   }
  }
  return files.has(file)||!exact&&pathKey(file)!=='*'&&(inside(file)||patterns.get(P.dirname(file))?.some(g=>P.matchesGlob(P.basename(file),g)));
 };
 return {add,has,inside,files,trees,readers,modules,dirs,repeat,links,patterns,get imports(){return bound.looped?imports:null;}};
}
const networkProgram=n=>/^(?:curl|wget|ssh|nc|ncat|netcat|socat|telnet)$/.test(n)||OUTBOUND.test(n);
function networkOutput(n,cw){
 if(!networkProgram(n))return false;
 if(n==='gh'&&/^(?:clone|download)$/.test(ghPositionals(cw)[1]))return optionValue(cw,/^(?:-O|--output)$/)==='-';
 if(n!=='curl'&&n!=='wget')return true;
 return downloadTargets(n,cw).stdout;
}
// Parse the output options once per reading. A named file diverts the response away from a pipe.
function downloadTargets(n,cw,join=P.join){
 const files=[],urls=[],letter=n==='curl'?'o':'O',dir=n==='curl'?optionValue(cw,/^--output-dir$/):undefined;
 let prefix;
 let remote=n==='wget',header=false;
 for(let i=1;i<cw.length;i++){
  const x=cw[i];
  if(n==='wget'){
   if(x==='--directory-prefix'){prefix=cw[++i];continue;}
   if(x.startsWith('--directory-prefix=')){prefix=x.slice('--directory-prefix='.length);continue;}
   if(!x.startsWith('-'))urls.push(x);
  }
  if(x==='--output'||x==='--output-document'){files.push(cw[++i]??'');continue;}
  if(/^--output(?:-document)?=/.test(x)){files.push(x.slice(x.indexOf('=')+1));continue;}
  if(/^--remote-(?:name|name-all|header-name)$/.test(x)){remote=true;header||=x==='--remote-header-name';continue;}
  if(!/^-[^-]/.test(x))continue;
  const k=x.indexOf(letter,1);
  if(n==='wget'){
   const p=x.indexOf('P',1);
   if(p>0&&(k<0||p<k)){prefix=x.slice(p+1)||cw[++i];continue;}
  }
  if(n==='curl'&&/^-[^-]*[OJ]/.test(k<0?x:x.slice(0,k))){remote=true;header||=x.includes('J');}
  if(k>0)files.push(x.slice(k+1)||cw[++i]||'');
 }
 const stdout=files.length?files.some(p=>p==='-'||p==='/dev/stdout'||p==='/dev/fd/1'):!remote;
 // wget -P affects remote names only. -O names the output document independently.
 if(n==='wget'){
  if(!files.length)for(const u of urls)if(URL_ARG.test(u)||!files.length)files.push(join(prefix||'.',urlKey(u)));
 }else if(remote)for(const u of cw.slice(1))if(URL_ARG.test(u)||!files.length&&!u.startsWith('-'))files.push(urlKey(u));
 return {files:dir?files.map(p=>p&&p!=='-'&&!P.isAbsolute(p)?join(dir,p):p):files,stdout,header};
}
const optionValue=(cw,re)=>{
 for(let i=1;i<cw.length;i++){
  const a=cw[i].split('=',1)[0];
  if(re.test(a))return a===cw[i]?cw[i+1]:cw[i].slice(a.length+1);
 }
};
const workDir=(dir,cw)=>P.resolve(dir,optionValue(cw,/^(?:-C|--directory|--cwd|--dir|--prefix)$/)??cw.find(x=>x.startsWith('-C')&&x.length>2)?.slice(2)??'.');
const hostPath=w=>/^[^/]*:/.test(w);
function copyDownloads(n,cw,dir,index,repeat){
 const sources=[],dest=copyDestinations(cw,()=>true,dir,sources)?.[0];
 const ops=dest?sources.map(s=>s.word):cw.slice(1).filter(w=>!w.startsWith('-'));
 const target=dest?.path??ops.pop();
 if(!target||!dest&&REMOTE.test(target))return;
 const path=P.resolve(dir,target),last=cw.at(-1);
 const into=sources[0]?.into||last.endsWith('/')||last==='.'||last==='..';
 const link=(n==='ln'||n==='cp')&&symbolicLink(cw);
 let directory;
 for(const src of ops){
  // Only a remote copier gives host:/absolute a special meaning in a source operand.
  const remote=REMOTE.test(src)||REMOTE_PATH_FETCHERS.test(n)&&hostPath(src)&&src.includes(':/');
  const supplied=!link&&(remote||index.has(dir,src));
  if(!supplied&&!repeat&&!link)continue;
  const tree=index.trees.has(P.resolve(dir,src))||cw.includes('sync')||src.endsWith('/');
  const record=output=>{
   if(link){
    const target=P.resolve(P.dirname(output),src);
    index.links.set(output,target);
    // Implicit readers (e.g. make) use the destination's name. Register
    // that name when its target is supplied, in either command order.
    index.repeat(dir,target,output);
    if(index.files.has(target)||(index.trees.size||index.patterns.size)&&index.has(dir,target))index.add(dir,output,tree);
    return;
   }
   if(repeat)index.repeat(dir,src,output);
   if(supplied)index.add(dir,output,tree);
  };
  // A bare destination can be the file itself (cp f Makefile) even if it is a
  // directory at hook time. Explicit directory operands only get the source name.
  if(tree||!into)record(path);
  if(!tree&&(into||(directory??=isDirNow(path)))){
   const name=remote?urlKey(src.replace(/^[^/]+:/,'')):P.basename(src);
   record(P.join(path,name));
  }
 }
}
function downloadOutputs(cw,dir,index,input,repeat){
 const n=base(cw[0]),add=(p,tree)=>index.add(dir,p,tree),has=p=>index.has(dir,p);
 if(n==='git'&&cw[gitSettings(cw).sub]==='clone'||n==='gh'&&ghPositionals(cw)[1]==='clone'){
  const args=positionals(cw.slice(cw.indexOf('clone')+1),/^(?:-b|--branch|--depth|--filter|-o|--origin)$/);
  if(args.length)index.add(workDir(dir,cw.slice(0,cw.indexOf('clone'))),args[1]??urlKey(args[0]).replace(/\.git$/,''),true);
 }else if(n==='gh'&&cw[1]==='extension'&&cw[2]==='install'&&cw[3]){
  (index.extensions??=new Set()).add(urlKey(cw[3]).replace(/^gh-/,''));
 }else if(n==='gh'&&ghPositionals(cw)[1]==='download'){
  const file=optionValue(cw,/^(?:-O|--output)$/);
  if(file!==undefined)add(file);
  else{
   const d=optionValue(cw,/^(?:-D|--dir)$/)??'.',pattern=optionValue(cw,/^(?:-p|--pattern)$/);
   if(!pattern)add(d,true);
   else if(pathKey(pattern)!=='*')add(P.join(d,pattern));
   else{
    const parent=P.resolve(dir,d);
    if(!index.patterns.has(parent))index.patterns.set(parent,[]);
    index.patterns.get(parent).push(pattern);
   }
  }
 }else if(UNPACKERS.test(n)&&extracts(n,cw)&&n!=='zstd'){
  const target=optionValue(cw,/^(?:-C|--directory|-d)$/)??'.';
  if(input&&!DECOMPRESS.has(n)||cw.slice(1).some(p=>p!==target&&has(p)))add(target,true);
 }else if(COPIERS.test(n)||REMOTE_PATH_FETCHERS.test(n)||/^(?:aws|gsutil|kubectl|oc)$/.test(n)&&cw.some(w=>OUTBOUND_WRITES.test(w))){
  copyDownloads(n,cw,dir,index,repeat);
 }else if(/^(?:env|sudo|command|timeout|time|nice|sshpass)$/.test(n)&&cw.some(w=>/^(?:scp|rsync)$/.test(w))){
  downloadOutputs(cw.slice(cw.findIndex(w=>/^(?:scp|rsync)$/.test(w))),dir,index,input,repeat);
 }else if(n==='svn'&&cw[1]==='export'||n==='http'&&cw.includes('--download')){
  const url=cw.find(x=>URL_ARG.test(x));if(url)add(cw[cw.indexOf(url)+1]??urlKey(url));
 }else if(/^(?:gcc|cc|clang|sort|base64|zstd|iconv|xxd|uniq)$/.test(n)&&cw.slice(1).some(has)){
  add(optionValue(cw,/^(?:-o|--output)$/)??(/^(?:uniq|xxd)$/.test(n)?cw.at(-1):undefined));
 }
}
// #2825: track a literal file written by an interpreter, including a handle
// opened for writing. A file opened to read its contents is not an output.
function outputPaths(tokens,kind,resolve){
 const paths=[];
 for(const [i,k] of tokens.entries()){
  if(tokens[i+1]?.v!=='(')continue;
  const open=/^(?:open|openSync|fopen)$/.test(k.v);
  if(open&&openReads(tokens,i,kind))continue;
  if(!open&&!/^(?:writeFileSync|appendFileSync|writeFile|appendFile|createWriteStream|file_put_contents|Path)$/.test(k.v))continue;
  if(k.v==='Path'&&!/^write_(?:text|bytes)$/.test(tokens[callEnd(tokens,i+1)+2]?.v))continue;
  const arg=callArgs(tokens,i+1)?.[0];
  if(!arg)continue;
  if(arg.length===1&&arg[0].k==='str')paths.push(arg[0].body);
  else if(resolve)paths.push(...resolve(arg)??[]);
 }
 return paths;
}
// A script, Make recipe, git fsmonitor setting or package script must name
// an actual operation. A tool name alone, a read or an echo is insufficient.
function listedPayload(body,ctx,manifest=true){
 const text=unescaped(body);
 if(!HINT.test(text)&&!PROTECTION_HINT(text))return false;
 if(manifest&&/^\s*\{/.test(text)){
  try{
   const scripts=JSON.parse(text).scripts;
   if(scripts)return Object.values(scripts).some(s=>typeof s==='string'&&listedPayload(s,ctx,false));
  }catch{/* not a package manifest */}
 }
 const script=text.replace(/(?:%n|^|\n)[ \t]*fsmonitor[ \t]*=[ \t]*/gi,'\n');
 for(const cmd of commands(lex(script))){
  if(!cmd.words?.length)continue;
  for(const {cw} of commandReadings(cmd.words.map(word))){
   if(!cw.length||!LISTED_PROGRAM.test(base(cw[0])))continue;
   // These operations depend on the checkout and on earlier directory changes.
   if(base(cw[0])==='git'&&/^(?:worktree|reset|push)$/.test(cw[gitSettings(cw).sub]))return !!nestedOperation(script,ctx);
   const op=externalOperation(cw);
   if(op&&op!==CUT)return true;
  }
 }
 return false;
}
// A write and a loader can be in the same interpreter, different commands
// or a script written by the command. Keep the sequence of the actual run.
function recordCodeWrites(n,t,toks,launches,bound,dir,seq){
 const kind=interpKind(n),cwd=typeof dir==='string'?dir:bound.cwd0;
 const listed=value=>listedPayload(value,{cwd:bound.cwd0??null,dir:dir===null?null:cwd??null});
 let start=0,resolve,risk;
 const paths=new Set(),writers=new Set();
 const writer=name=>/^(?:write\w*|appendFile\w*|file_put_contents)$/.test(name);
 for(let i=0;i<=toks.length;i++){
  if(i<toks.length&&toks[i].k!=='nl'&&toks[i].v!==';')continue;
  const stmt=toks.slice(start,i);
  start=i+1;
  if(!stmt.length)continue;
  // Keep the name of a writer taken from a module (const w = fs.writeFileSync).
  const eq=stmt.findIndex(k=>k.v==='=');
  if(eq>0&&stmt[eq-1].k==='w'&&writer(stmt.at(-1).v))writers.add(stmt[eq-1].v);
  const writes=stmt.some(k=>writer(k.v??k.body)||writers.has(k.v)||/^(?:tee|sed)$/.test(k.body)||k.body?.startsWith('--output='));
  const print=stmt.some(k=>k.v==='print')&&(kind==='perl'||stmt.some(k=>k.v==='file'));
  if(!print&&!writes)continue;
  const payload=stmt.some(k=>k.k==='str'&&listed(k.body))||
   /^(?:perl|ruby)$/.test(kind)&&listed(t.slice(stmt[0].s,toks[i]?.s));
  resolve??=writeTargetResolver(toks);
  // A helper can receive the literal in a call or through an assignment.
  if(!payload&&!stmt.some(k=>k.k==='w'&&resolve([k])?.some(listed)))continue;
  risk??=writeRisk(n,t,cwd);
  if(!risk)return;
  for(const p of outputPaths(stmt,kind,resolve))paths.add(P.resolve(cwd??'/',p));
 }
 if(!risk)return;
 (bound.codeWrites??=[]).push({seq,risk,paths});
 for(const c of launches)for(const cmd of commands(lex(c))){
  const cw=cmd.words?.map(word);
  if(!cw?.length)continue;
  const prog=base(cw[0]),script=SHELL.test(prog)&&shellSource(cw).file;
  if(DEFAULT_LOADERS.test(prog)&&risk>=loaderNeed(cw)||script&&paths.has(P.resolve(cwd??'/',script)))bound.sureFirst??=CODE_WRITE;
 }
}
const CODE_WRITE='interpreterが一覧の操作を書いたfileを実行・読み込みする';
function runsCodeWrite(bound){
 return bound.codeWrites?.some(w=>{
  const after=seq=>seq>w.seq||bound.looped&&seq!==w.seq;
  return bound.loaders?.some(l=>after(l.seq)&&w.risk>=l.need)||
   bound.runs?.some(r=>after(r.at)&&r.path&&w.paths.has(P.resolve(typeof r.dir==='string'?r.dir:bound.cwd0??'/',r.path)));
 });
}
// Follow simple assignments only. An unrelated eval in the next statement does not
// turn a print or a data read into a code input.
function evaluatesInput(tokens,source,onRead){
 const values=new Set(),aliases=new Set();
 let read=false,run=false,assigned,start=0;
 for(let i=0;i<=tokens.length;i++){
  const k=tokens[i],next=tokens[i+1]?.v;
  if(!k||k.v===';'||k.k==='nl'){
   if(read&&run)return true;
   if(read&&onRead)onRead(tokens.slice(start,i));
   start=i+1;
   if(assigned){if(read)values.add(assigned);else values.delete(assigned);}
   read=run=false;assigned=undefined;
   continue;
  }
  read||=source(k,i)||k.k==='w'&&values.has(k.v);
  if(k.k==='w'&&next==='='&&tokens[i+2]?.v!=='='&&!assigned)assigned=k.v;
  if(k.v==='constructor'&&next===':')aliases.add(tokens[i+2]?.v);
  if(k.v==='getPrototypeOf'&&assigned)aliases.add(assigned);
  if(k.v==='load'&&next==='as')aliases.add(tokens[i+2]?.v);
  if(next==='('&&(k.v===']'||k.k==='w'&&(aliases.has(k.v)||SINK_NAME.test(k.v)||/^(?:_compile|constructor|deserialize|_load|getPrototypeOf)$/.test(k.v)||
    k.v==='load'&&tokens[i-2]?.v!=='json')))run=true;
  if(k.v==='eval')run=true;
  // recv/read fills the buffer passed to an existing connection.
  if(k.v==='read'&&next==='('&&tokens[i+2]?.k==='w'&&values.has(tokens[i-2]?.v))values.add(tokens[i+2].v);
 }
 return false;
}
// An interpreter may load a module, run a file in a literal launch, or evaluate the bytes it reads.
// Keep literal data reads (including require of JSON) separate from these code inputs.
function loadsDownload(n,t,index,dir,depth){
 const kind=interpKind(n),tokens=codeTokens(t,kind)??[],has=p=>index.has(dir,p);
 const calls=new Set(tokens.filter((k,i)=>k.k==='w'&&tokens[i+1]?.v==='(').map(k=>k.v));
 const indirect=tokens.some((k,i)=>k.k==='w'&&calls.has(k.v)&&tokens[i+1]?.v==='='&&tokens[i+2]?.v==='[');
 const read=(k,i)=>k.k==='str'&&has(k.body)&&/^(?:open|readFileSync|readFile|createReadStream|Path)$/.test(tokens[i-2]?.v);
 const reads=tokens.some(read);
 // Only carry a downloaded value to a literal destination of the statement that writes it.
 const carry=statement=>{
  for(const p of outputPaths(statement,kind))index.add(dir,p);
 };
 if(reads&&(indirect||evaluatesInput(tokens,read,carry)||tokens.some(k=>k.v==='attrgetter')))return true;
 if(depth<INNER_DEPTH)for(const c of literalLaunches(kind,t,[]))for(const part of commands(lex(c))){
  const cw=part.words?.map(word);
  if(cw?.length&&readsDownload({cw},part,{downloads:index},dir,new Map(),depth+1))return true;
 }
 if(kind==='python')for(const m of pyImports(t)){
  const p=m.replaceAll('.','/');
  index.imports?.add(P.resolve(dir,p+'.py'));
  if(has(p+'.py')||has(p+'.pyc')||has(p+'/__init__.py'))return true;
  if(reads&&tokens.some((k,i)=>k.body===p+'.py'&&(tokens[i+2]?.body==='w'||tokens[i-2]?.v==='Path'&&tokens.some(x=>x.v==='write_text'))))return true;
 }
 for(const [i,k] of tokens.entries()){
  if(k.k!=='str')continue;
  const fn=tokens[i-2]?.v;
  if(reads&&/^(?:require|import|_load)$/.test(fn)&&tokens.some((x,j)=>x.body===k.body.replace(/^\.\//,'')&&tokens[j+1]?.v===','))return true;
  if(!has(k.body))continue;
  if(tokens[i-4]?.v==='spec_from_file_location'||/^(?:require|import)$/.test(fn)&&!k.body.endsWith('.json')||/^(?:from|import)$/.test(tokens[i-1]?.v)||/^(?:run_path|load_source|spec_from_file_location)$/.test(fn))return true;
 }
 return false;
}
function readsDownload(v,cmd,bound,dir,env,depth=0){
 const {cw,lead=[]}=v,n=base(cw[0]??''),index=bound.downloads;
 if(!index||!cw.length||!index.files.size&&!index.trees.size&&!index.patterns.size&&!index.extensions)return false;
 const has=p=>index.has(dir,p);
 const shell=SHELL.test(n)||OTHER_SHELL.test(n),interp=INTERP.test(n);
 const src=shell?shellSource(cw):interp?interpSource(n,cw):{};
 if(!reservedWord(cmd,cw,/^(?:for|select|case|done|fi|esac)$/)){
  if(cw[0].includes('/')){if(has(cw[0]))return true;}
  else{
   // Only directories named in this command, never the hook process's PATH.
   const search=lead.findLast(w=>w.startsWith('PATH='))??env.get('PATH');
   if(index.has(dir,cw[0],true)||search?.slice(5).split(':').some(d=>index.has(dir,P.resolve(dir,d,cw[0]),true)))return true;
  }
 }
 if(src.file&&has(src.file)||/^(?:source|\.)$/.test(n)&&has(cw[cw[1]==='--'?2:1]))return true;
 if(interp){
  if(interpKind(n)==='python'&&!cw.includes('-S')&&index.readers.get('*')?.has('python'))return true;
  if(src.module&&has(src.file.replaceAll('.','/')+'.py'))return true;
  const texts=src.code>0?[cw[src.code]]:src.file?bound.written?.get(pathKey(src.file))?.texts:src.stdin?stdinCode(cmd,null)?.texts:undefined;
  for(const t of texts??[])if(loadsDownload(n,t,index,dir,depth))return true;
 }
 if(/^(?:g?sed|[gmn]?awk)$/.test(n)&&scriptWords(n,cw).some(x=>x.file&&has(x.value)))return true;
 const load=p=>!!p&&(has(p)||interp&&['.js','.cjs','.rb'].some(ext=>has(p+ext)));
 const opts=cw.slice(0,src.at??src.code??cw.length);
 for(let i=1;i<opts.length;i++){
  const flag=opts[i].split('=',1)[0];
  if(SHORT_LOADS.get(n)?.test(flag)||LOADS.get(n)?.test(flag)||LOAD_LONG.test(flag)&&!DATA_CONSUMERS.has(n)||/^(?:--env-file|--load-extension|-engine|-D)$/.test(flag)){
   if(load(flag===opts[i]?opts[i+1]:opts[i].slice(flag.length+1)))return true;
  }
 }
 let work=dir;
 if(n==='git'||/^(?:g?make|cmake|npm)$/.test(n))work=workDir(dir,opts);
 const inTree=index.inside(work),readers=index.readers.get(work);
 if(n==='gh'&&index.extensions?.has(ghPositionals(cw)[0]))return true;
 if(n==='docker'&&has('~/.docker/config.json'))return true;
 if(n==='git'){
  if(inTree||readers?.has(n)||has('~/.gitconfig')||has('.gitconfig'))return true;
  for(const p of gitSettings(cw).pairs)if(p.value&&(has(p.value)||/hookspath/i.test(p.key)&&index.dirs.has(P.resolve(dir,p.value))))return true;
  if(has(optionValue(cw,/^--exec-path$/)))return true;
 }
 if(readers||inTree){
  if(readers&&bound.fns?.has(cw[0])&&fnRuns(cw[0],bound.top??'',readers,bound.fns))return true;
  for(const p of readerPrograms(cw,lead))if(readers?.has(p)||inTree&&Object.hasOwn(DEFAULT_READ_FILES,p))return true;
 }
 for(const w of [...env.values(),...lead]){
  const k=w.split('=',1)[0],p=w.slice(k.length+1);
  if(n==='git'&&(/^GIT_CONFIG(?:_GLOBAL|_SYSTEM)?$/.test(k)&&has(p)||k==='HOME'&&has(P.join(p,'.gitconfig'))))return true;
  if(shell&&k==='BASH_ENV'&&has(p))return true;
  if(interp&&interpKind(n)==='node'&&k==='NODE_OPTIONS'&&load(optionValue(['node',...p.split(/\s+/)],/^(?:--require|--import|-r)$/)))return true;
  if(interp&&interpKind(n)==='python'&&k==='PYTHONPATH'&&p.split(':').some(d=>index.inside(P.resolve(dir,d))||index.modules.has(P.resolve(dir,d))))return true;
 }
 return false;
}
// Options stop at the container or image. In particular, -i in the command's own
// arguments does not connect stdin. Keep the arguments of the inner shell intact.
const CONTAINER_START={
 short:'itde:u:w:v:p:a:h:l:m:c:',
 long:{interactive:2,tty:0,detach:0,rm:0,privileged:0,env:1,'env-file':1,user:1,workdir:1,
  name:1,volume:1,mount:1,network:1,platform:1,publish:1,attach:1,entrypoint:1,pull:1},
 alias:{i:'interactive',d:'detach'}
};
function containerInput(cw,dir){
 let i=1;
 while(cw[i]?.startsWith('-'))i+=DOCKER_VALUE.test(cw[i])?2:1;
 if(cw[i]==='container')i++;
 if(cw[i]!=='exec'&&cw[i]!=='run')return false;
 const args=cw.slice(i+1).map(w=>w.startsWith('-i=')?'--interactive'+w.slice(2):w);
 const {opts,operands}=getoptRead(args,CONTAINER_START,0);
 const flag=name=>opts.findLast(o=>o.name===name);
 const interactive=flag('interactive');
 if(!interactive||['false','0','f'].includes(interactive.value?.v)||flag('detach')||!operands.length)return false;
 const inner=cw.slice(i+operands[0]+2),entry=flag('entrypoint')?.value?.v;
 if(entry)inner.unshift(entry);
 const readings=commandReadings(inner,true);
 launchReadings(readings);
 return readings.some(({cw,dirs})=>{
  const n=base(cw[0]??'');
  return stdinIsCode(n,cw,codeSource(n,cw),chdirTo(dir,dirs)??dir);
 });
}
function codeSource(n,cw){
 if(SHELL.test(n)||OTHER_SHELL.test(n))return shellSource(cw);
 if(INTERP.test(n))return interpSource(n,cw);
 return STRING_RUNNERS.has(n)?stringSource(n,cw)??{}:{};
}
function stdinIsCode(n,cw,src,dir){
 if(src.stdin||src.file&&(/^(?:\/dev\/(?:stdin|fd\/0)|\/proc\/self\/fd\/0)$/.test(P.resolve(dir,src.file))||/\/dev\/stdin\b/.test(src.file)))return true;
 if(INTERP.test(n)&&src.code>0&&/\bstdin\b|readFileSync\(0/.test(cw[src.code])){
  const tokens=codeTokens(cw[src.code],interpKind(n))??[];
  return evaluatesInput(tokens,(k,i)=>k.v==='stdin'||k.v==='readFileSync'&&tokens[i+2]?.v==='0');
 }
 return false;
}
// eval shares assignments. A subshell gets a private copy, while a new
// shell can see only names in the exported environment.
function fetchScope(parent,child=false){
 const exported=new Set(parent?.exported);
 const values=child?parent.values.intersection(exported):new Set(parent?.values);
 return {values,exported};
}
const fetchAssignment=/^([A-Za-z_]\w*)=/;
// Assignments before a command are exported for that invocation only.
// Respect an env wrapper that clears the environment or unsets a name.
function childFetchScope(scope,view,fromFetch){
 const child=fetchScope(scope,true);
 const lead=view?.lead??[];
 for(let i=0;i<lead.length;i++){
  const w=lead[i],name=fetchAssignment.exec(w)?.[1];
  if(name){
   child.exported.add(name);
   if(fromFetch(view.leadTok(i)))child.values.add(name);else child.values.delete(name);
  }else if(base(w)==='env'){
   while(lead[i+1]?.startsWith('-')){
    const opt=lead[++i];
    if(opt==='--')break;
    if(opt==='-'||opt==='-i'||opt==='--ignore-environment'){child.values.clear();child.exported.clear();}
    const unset=opt==='-u'||opt==='--unset'?lead[i+1]:opt.startsWith('-u')?opt.slice(2):opt.startsWith('--unset=')?opt.slice(8):null;
    if(unset){child.values.delete(unset);child.exported.delete(unset);}
    i+=optionWays(WRAPPER_OPTIONS.env,opt,lead[i+1])[0].take;
   }
  }
 }
 return child;
}
function readFetchVars(cw,input,inputFd,fetchVars){
 const {opts,operands}=getoptRead(cw,{short:'a:d:ei:n:N:p:rst:u:',long:{}});
 const value=name=>opts.findLast(o=>o.name===name)?.value?.v;
 const fd=value('u')??'0',array=value('a');
 if(fd==='0'?!input:!inputFd.has(fd))return;
 if(array)fetchVars.add(array);
 else if(!operands.length)fetchVars.add('REPLY');
 else for(const i of operands)fetchVars.add(cw[i]);
}
// A pipe supplies code only in a code position. A file, -c or a here-document takes the place
// of standard input. For substitutions, match the token containing the capture, not the whole command.
function codeInput(v,cmd,fromFetch,bound,dir,inputFd){
 const {cw,lead=[]}=v,n=base(cw[0]??''),at=i=>fromFetch(v.tok?.(i));
 const src=codeSource(n,cw);
 if(APPLETS.has(n)&&cw.length>1)return codeInput({...v,cw:cw.slice(1),tok:i=>v.tok(i+1)},cmd,fromFetch,bound,dir,inputFd);
 if(n==='source'||n==='.'){src.at=cw[1]==='--'?2:1;src.file=cw[src.at];}
 if(src.file&&inputFd.has(/^\/dev\/fd\/(\d+)$/.exec(src.file)?.[1]))bound.fetchedCode=true;
 if(at(0)&&!shellTest(v.tok(0))||n==='eval'&&cw.some((_,i)=>i&&at(i))||src.code>0&&at(src.code)||src.file&&PROC_SUB.test(src.file)&&at(src.at))bound.fetchedCode=true;
 if(stdinIsCode(n,cw,src,dir)||(n==='docker'||n==='podman')&&containerInput(cw,dir))return true;
 if(/^(?:g?sed|[gmn]?awk)$/.test(n))for(const x of scriptWords(n,cw)){
  // sed 's/from/$value/' uses the value as data. A whole script, a script
  // file, or an e command still supplies code. Use both readings of sed -i.
  if(at(x.i)){
   const sed=!x.file&&/sed$/.test(n)?sedScan(x.value):null;
   if(!sed||sed.runs||sed.cmds.length)bound.fetchedCode=true;
  }
  if(x.file?x.value==='-'||streamPath(x.value):!v.tok(x.i)?.expand&&
   (/awk$/.test(n)?/\bsystem\s*\(\s*\$|\|\s*"(?:ba)?sh"/.test(x.value):scriptRuns(n,x)))return true;
 }
 if(lead.some((w,i)=>/^(?:sudo|doas)$/.test(w)&&shellOption(w,lead,i+1)))return true;
 if(n==='make'&&optionValue(cw,/^(?:-f|--file|--makefile)$/)==='-')return true;
 if(v.xa&&(!cw.length||src.code===-1||(v.reps??[]).some(x=>x&&(cw[0]===x||src.code>0&&cw[src.code].includes(x)))))return true;
 return bound.fns?.has(cw[0])&&fnRuns(cw[0],bound.top??'',BOUND_READERS,bound.fns);
}
const BOUND_READERS=new Set(['sh','bash','zsh','fish','python','python3','node']);
function recordWrites(cmd,vs,bound,text,piped,flow){
 for(const v of vs)if(v.cw.length&&fetches(base(v.cw[0]),v.cw))bound.fetched=true;
 // reviews 2686-007 N4, 008 N4, N5 and 009 N6: a write not followed anywhere in the Bash command, before the fetch too (a
 // link made before it is written through by it: writesFollowed)
 for(const v of vs)if(v.cw.length&&!writesFollowed(v.cw))bound.unfollowed=true;
 // #2640 (reviews 012 L1, 013 M1, 020 M1): when an exec without a command has any redirection that is not a pure input
 // (checkExternal sets outMoved for every descriptor, since a later >&2 copies stdout into a moved stderr), a fetch may
 // write to a file without -o. A frame redirection does not set it (the same as main)
 if(bound.outMoved&&bound.fetched)wrote(bound,'*');
 recordTouches(vs,bound);
 // what a clone writes (also its output) is not read by git as its settings
 bound.cloning=vs.some(v=>v.cw.length)&&vs.every(v=>!v.cw.length||clones(base(v.cw[0]),v.cw));
 const own=cmd.words.length?pipeText(cmd,text).texts:undefined;
 for(const r of cmd.redirs){
  if(!fileWrite(r)||!r.target||/^[<>]\(/.test(r.target.v)||nullSink(bound,r.target.v))continue;
  const fresh=(r.op==='>'||r.op==='>|'||r.op==='&>')&&(r.fd==null||r.fd===1);
  wroteAt(bound,r.target.v,fresh?own:undefined);
  if(flow?.supplies&&outFile(r))flow.save(r.target.v);
  else if(flow&&fresh&&own){
   const file=P.resolve(flow.dir,r.target.v);
   if(!bound.leftLinks?.some(e=>e.target===file&&flow.index.through?.has(e.path)))flow.index.files.delete(file);
  }
 }
 for(const v of vs){
  const {cw}=v;
  if(!cw.length)continue;
  const n=base(cw[0]);
  // Program operands are opened after wrapper chdir, redirections before it.
  const dir=v.at??flow?.dir;
  if(flow){
   downloadOutputs(cw,dir,flow.index,flow.input,bound.looped);
   if(bound.looped&&n==='cat'&&cw[1])for(const r of cmd.redirs)if(outFile(r))flow.index.repeat(flow.dir,P.resolve(dir,cw[1]),r.target?.v);
   if(bound.looped&&n==='tee'&&cw[1])for(const r of cmd.redirs)if(r.op==='<')flow.index.repeat(flow.dir,r.target?.v,P.resolve(dir,cw[1]));
  }
  // the files that a sed or awk script writes (what they write is read from their input: not known)
  if(/^(?:g?sed|[gmn]?awk)$/.test(n)&&!bound.fns?.has(cw[0])){
   for(const x of scriptWords(n,cw))if(!x.file)for(const w of scriptWrites(n,x.value)){linkWrite(bound);wrote(bound,pathKey(w));}
   continue;
  }
  if(!WRITERS.test(n))continue;
  const f=filler(v,text),ops=[];
  for(let i=1;i<cw.length;i++)if(!cw[i].startsWith('-')||cw[i]==='-')ops.push(i);
  // #2538: tee writes its standard input: a known text (its own here-document or here-string, a known pipe) unless it
  // appends (-a, --append) or a word of it is filled
  if(n==='tee'){
   const s=cw.slice(1).some(x=>/^-[^-]*a|^--append$/.test(x))||ops.some(i=>f.filled(i))?null:stdinCode(cmd,piped??null);
   for(const i of ops){wroteAt(bound,cw[i],s?.texts);if(flow?.input)flow.save(cw[i],dir);}
  }
  else if(n==='curl'||n==='wget'){
   const targets=v.download??downloadTargets(n,cw);
   if(targets.header)wrote(bound,'*');
   for(const file of targets.files){wroteAt(bound,file);flow?.save(file,dir);}
  }else if(/^(?:cp|mv|install|ln|rsync|scp|ditto)$/.test(n)&&ops.length>1){
   const src=ops.slice(0,-1),dst=cw[ops.at(-1)];
   const from=i=>f.filled(i)||streamPath(cw[i])||cw[i]==='-'||(n==='rsync'||n==='scp')&&hostPath(cw[i]);
   const unknown=src.some(i=>from(i)||bound.written?.get(pathKey(cw[i]))?.unknown);
   const texts=src.flatMap(i=>[...bound.written?.get(pathKey(cw[i]))?.texts??[]]);
   if(!unknown&&!texts.length)continue;
   const keys=[pathKey(dst)];
   if(/\/$|^\.\.?$/.test(dst)||f.filled(ops.at(-1)))for(const i of src)keys.push(pathKey(cw[i]));
   for(const k of keys)wrote(bound,k,unknown?undefined:texts,dst);
  }else if(n==='dd')for(const x of cw)if(x.startsWith('of=')){wroteAt(bound,x.slice(3));if(flow?.input)flow.index.add(dir,x.slice(3));}
 }
 // N3: a clone or a download writes files from another host, and a program that unpacks, builds or converts a file written
 // from outside (tar -x, unzip, 7z, gcc -o) writes files from it: their names are not read (any name)
 for(const v of vs){
  const {cw}=v;
  if(!cw.length)continue;
  const n=base(cw[0]);
  if(clones(n,cw)){
   bound.cloning=true;wrote(bound,'*');bound.cloning=false;
   if(cw.some(x=>GIT_PATH.test(x)))bound.gitRead=true;
   continue;
  }
  // gh, aws, gcloud and the like may write what they get from their service under a name not known (aws s3 cp, gh pr checkout)
  if(OUTBOUND.test(n)&&!cw[0].includes('/')&&operands(n,cw).some(x=>REMOTE.test(x)||OUTBOUND_WRITES.test(x))){wrote(bound,'*');continue;}
  // an archive or a patch after a fetch may unpack it from its standard input (curl … | tar xz)
  if(bound.fetched&&UNPACKER.test(n)){wrote(bound,'*');continue;}
  if(!bound.writtenUnknown||WRITERS.test(n)||DATA_CONSUMERS.has(n)||SHELL.test(n)||OTHER_SHELL.test(n)||INTERP.test(n)||cw[0].includes('/'))continue;
  if(cw.some((x,i)=>i>0&&bound.written.get(pathKey(x.replace(/^--?[\w-]+=/,'')))?.unknown))wrote(bound,'*');
 }
 bound.cloning=false;
}
// N3: a clone or a download (git clone, gh repo clone, pip download, aria2c), not as an operand of a data command or a
// name (cd download, grep clone); a program not known to take its operands as data that names a URL may fetch it. A word
// host:path is a file on another host only for a program that copies from one (REMOTE_PATH_FETCHERS; rsync, scp and git
// are read above and in fetches), for a command that has such a copier among its words (a wrapper not in the tables:
// sshpass -p pw scp h:x .), and in the form user@host:path; a task name of another program is not (./gradlew app:build,
// rake db:migrate).
const URL_ARG=/^[a-z][\w+.-]*:\/\//i,USER_HOST_PATH=/^[\w.-]+@[\w.-]+:(?![\\/])\S/;
const REMOTE_PATH_FETCHERS=/^(?:scp|rsync|sftp|rcp|pscp|psftp|rclone|lftp|unison|rdiff-backup|borg|restic|sshfs)$/;
// #2640: the value of gh --url names an Issue, a PR or a project item (gh project item-add --url URL): it is not an
// operand that gh clones or downloads
const operands=(n,cw)=>positionals(cw.slice(1),cw[0]==='gh'?/^--url$/:undefined);
function clones(n,cw){
 const ps=operands(n,cw);
 const copier=REMOTE_PATH_FETCHERS.test(n)||cw.slice(1).some(w=>REMOTE_PATH_FETCHERS.test(base(w)));
 return /^(?:aria2c|axel)$/.test(n)||(n==='git'||!DATA_CONSUMERS.has(n)&&!NAMES_ONLY.has(n))&&ps.slice(0,2).some(x=>/^(?:clone|download)$/.test(x))||
  !operandsData(n,cw)&&ps.some(x=>URL_ARG.test(x)||USER_HOST_PATH.test(x)||copier&&REMOTE.test(x));
}
// A command that fetches from another host (the above, curl, wget, ssh, a copy of a remote file): what is written after
// it in the Bash command may come from there (writtenUse).
const UNPACKER=/^(?:(?:g|bsd)?tar|unzip|7za?|unrar|cpio|g?patch)$/;
// The programs of a remote service (gh, aws, gcloud, az …) fetch from there too: their output and the files they write.
const OUTBOUND=/^(?:gh|aws|gcloud|gsutil|az|kubectl|oc|helm|firebase|vercel|netlify|flyctl|fly|wrangler)$/;
// #2730: a word that may name such a program or another that fetches (fetches), in code that checkExternal does not read
const FETCH_WORD=/\b(?:gh|aws|gcloud|gsutil|az|kubectl|oc|helm|firebase|vercel|netlify|flyctl|fly|wrangler|ssh|scp|sftp|curl|wget|aria2c|axel|rsync|rclone|rcp|pscp|svn|clone|download)\b/;
const OUTBOUND_WRITES=/^(?:cp|mv|sync|rsync|download|checkout|pull|get-object)$/;
const fetches=(n,cw)=>/^(?:ssh|scp|sftp|curl|wget)$/.test(n)||OUTBOUND.test(n)&&!cw[0].includes('/')||clones(n,cw)||WRITERS.test(n)&&positionals(cw.slice(1)).some(x=>REMOTE.test(x));
// The script files that the reading v runs: a shell's or an interpreter's file (or its < file), source, a command named
// by a path.
// #2560: the runs of files that a reading gives a shell or an interpreter as all of its code (cat f | sh, sh -c "$(cat f)",
// bash <(cat f), node -e "$(cat f)": fed): its code is the text of those files, read where they are read (writtenRuns)
function recordRuns(cmd,v,bound,dir,piped){
 const runs=(bound.runs??=[]),from=runs.length;
 recordRunsOf(cmd,v,bound,dir,piped);
 return runs.slice(from).filter(r=>r.fed);
}
function recordRunsOf(cmd,v,bound,dir,piped){
 const {cw}=v;
 if(!cw.length)return;
 // #2548 (A1): a literal path (path) and the directory where it runs (dir) are kept for scriptFile
 const lit=(i,p)=>i!==undefined&&(i<0||!v.tok?.(i)?.expand)&&!/[*?[{]/.test(p)&&p!=='-'&&!/^\/(?:dev|proc)\//.test(p);
 // CodeRabbit (#2565): a script operand is resolved where the command runs, after its wrappers (v.at: env -C, sudo -D);
 // a file that the shell opens or prints before (a redirection, cat in a substitution or a pipe) where the shell is (dir)
 // review 002 M1: where the command runs apart from whether its arguments are filled (runAt); a script path that holds a
 // string the input fills (xargs -I X bash X.sh) names a file not known
 const at='runAt' in v?v.runAt:'at' in v?v.at:dir,filledPath=p=>(v.reps??[]).some(x=>x&&p.includes(x));
 // #2609 (C): the words after a script file run by a shell or by its path, when every one is a literal (positionalArgs):
 // "$@" in the script is those words (expandPositional)
 // (source and . keep the caller's arguments when given none, so theirs are not the words after the file)
 // Only for a caller that judges the commands they make (bound.expandArgs: toolDecision), and not for words that the
 // input of xargs, find or parallel fills or adds to (they are not in the command).
 const argsAt=(i,p)=>bound.expandArgs&&p&&lit(i,p)&&base(cw[0])!=='source'&&base(cw[0])!=='.'&&!v.xa&&!v.par&&!v.item&&!(v.reps??[]).length?positionalArgs(cw,v.tok,i+1):undefined;
 const n=base(cw[0]),runs=(bound.runs??=[]),add=(p,kind,i,fed,d=fed?dir:filledPath(p)?null:at)=>{const args=i>=0?argsAt(i,p):undefined;runs.push({key:pathKey(p),kind,n,dir:d,seq:nextSeq(bound),at:bound.seq,...{argAt:i>=0&&!fed?i:0},...i>=0&&(cw.slice(i+1).some((x,j)=>v.tok?.(i+1+j)?.expand||(v.reps??[]).some(r=>r&&x.includes(r)))||v.xa||v.par)||kind==='interp'&&stdinCode(cmd,piped)?.unknown?{outsideArgs:true}:{},...i>=0&&(cw.slice(i+1).some(x=>(v.reps??[]).some(r=>r&&x.includes(r)))||v.xa||v.par)||kind==='interp'&&stdinCode(cmd,piped)?.unknown?{outsideInput:true}:{},...fed?{fed}:{},...p&&lit(i,p)?{path:p,...runTouch(bound,p,d)}:{},...args?{args}:{}});};
 // CodeRabbit (PR #2695, c3dd2ae31): the words that xargs, find or parallel fills or adds (v.reps, v.xa, v.par) come from
 // outside the command too (outsideArgs)
 // #2548 (decision 2): the files that cat gives to a shell as its code (cat f | sh, <(cat f), "$(cat f)", "$(<f)") are
 // run as bash f runs them (they are code, not data: operandFiles does not read them again); review 005 M4: those given
 // to an interpreter as its code (node -e "$(cat f)") as node f runs them (decision 1: launchLiterals)
 const fed=(t,kind='shell')=>{for(const f of printedFiles(t)??[])add(f,kind,-1,true);};
 const shell=SHELL.test(n)||OTHER_SHELL.test(n);
 if(shell||INTERP.test(n)){
  const src=shell?shellSource(cw):interpSource(n,cw);
  if(shell&&src.file!==undefined&&PROC_SUB.test(src.file))fed(src.file.slice(2,-1));
  else if(src.file!==undefined&&!src.module&&src.file)add(src.file,shell?'shell':'interp',src.at);
  if(shell&&src.code>0)fed(substituted(cw[src.code]));
  // an interpreter runs a substitution of its code word, not the text $(…) in quotes (node -e '$(cat f)' is JS)
  else if(!shell){const x=interpFed(cw,v.tok,src);for(const f of x?.files??[])add(f,'interp',-1,true);}
  const own=cmd.redirs.some(r=>r.op.startsWith('<')&&(r.fd==null||r.fd===0));
  if(src.stdin&&!own)for(const f of piped?.files??[])add(f,shell?'shell':'interp',-1,true);
  if(src.stdin)for(const r of cmd.redirs)if(r.op==='<'&&(r.fd==null||r.fd===0)&&r.target&&!/^[<>]\(/.test(r.target.v))add(r.target.v,shell?'shell':'interp',r.target.expand?undefined:-1,undefined,dir);
 }else if(n==='source'||n==='.'){const i=cw[1]==='--'?2:1;if(cw[i]!==undefined){if(PROC_SUB.test(cw[i]))fed(cw[i].slice(2,-1));else add(cw[i],'shell',i);}}
 else if(n==='eval'&&cw.length===2)fed(substituted(cw[1]));
 // (chmod by its path, /bin/chmod, is chmod too)
 else if(cw[0].includes('/')){if(n==='chmod')recordChmod(cw,v,bound,at);add(cw[0],'exec',0);}
 else if(n==='chmod')recordChmod(cw,v,bound,at);
}
// A file run by its path (./x) runs only where it may be executed (runnable): one that has the mode now, or one that a
// chmod read before it (in the Bash command or in a script read in it) names by the same resolved path with a mode that
// adds the execute bit (+x, u+x, a=rwx, 755): a glob names the paths it matches, -R a directory names the paths below it,
// and an operand or a mode not read (a variable, a place not known) may name any file (on the safe side: the file is then
// judged, and stopped only for a merge, a deletion or a write in it). Only a chmod read as a command counts: the word
// chmod in a document, in a quote or in an echo does not, nor one that runs after the run, nor chmod 600.
// Before and after are the order in which they run, not the order in which they are read: a command in a script read
// (bash setup.sh && ./m.sh) runs where the call of the script runs (its place: the seq of that call, then its own), so a
// file's own text does not make itself run, and a chmod in a script read runs before the runs after its call.
// (Commands that change a file's mode and text together, cp -p, install -m, tar, git checkout, and the code not read,
// fs.chmodSync, are not followed: a file they make executable is not read where it runs by its path.)
function nextSeq(bound){
 const b=bound.seqBase??[],k=b.join('.'),c=bound.seqCounts??=new Map(),n=(c.get(k)??0)+1;
 c.set(k,n);
 return [...b,n];
}
const ranBefore=(a,b)=>{
 if(!b)return true;
 for(let i=0;i<Math.min(a.length,b.length);i++)if(a[i]!==b[i])return a[i]<b[i];
 return a.length<b.length;
};
// the commands of a script read for the run r run at its place (nextSeq)
const replay=bound=>(bound.replays=(bound.replays??0)+1)<=SCRIPT_FILES;
function readAt(bound,r,f){const saved=bound.seqBase;bound.seqBase=r.seq??saved;try{return f();}finally{bound.seqBase=saved;}}
const globRe=g=>new RegExp(`^${g.replace(/[.+^${}()|\\]/g,'\\$&').replace(/\*/g,'[^/]*').replace(/\?/g,'[^/]').replace(/\[!/g,'[^')}$`);
// a mode that copies the bits of u, g or o (u=g, u+o) may add the execute bit: counted
const ADDS_X=m=>/^[0-7]{1,4}$/.test(m)?(parseInt(m,8)&0o111)!==0:m.split(',').some(c=>/^[ugoa]*(?:[+=][rwxXst]*)*[+=][rwst]*[xX]/.test(c)||/[+=][ugo]/.test(c));
// the options of chmod read (others, as --reference=f, leave its mode not known: each operand is counted, on the safe side)
const CHMOD_OPTIONS=/^(?:-[RcfvHLP]+|--(?:recursive|changes|silent|quiet|verbose|no-preserve-root|preserve-root))$/;
const MODE_FORM=/^(?:[0-7]{1,4}|[ugoa]*(?:[-+=](?:[rwxXst]*|[ugo]))+(?:,[ugoa]*(?:[-+=](?:[rwxXst]*|[ugo]))+)*)$/;
function recordChmod(cw,v,bound,at){
 let i=1,recursive=false,unknownOption=false,reference=false;
 for(;i<cw.length&&cw[i].startsWith('-')&&!/^-[rwxXst]+$/.test(cw[i]);i++){
  if(cw[i]==='--'){i++;break;}
  if(cw[i]==='--recursive'||/^-[^-]*R/.test(cw[i]))recursive=true;
  if(cw[i]==='--reference'){reference=true;i++;continue;}
  if(cw[i].startsWith('--reference=')){reference=true;continue;}
  if(!CHMOD_OPTIONS.test(cw[i]))unknownOption=true;
 }
 // --reference gives the mode of another file: no mode word, and the mode is not known
 const mode=reference?undefined:cw[i];
 // words that the input of xargs, find or parallel fills or adds (v.xa, v.par, v.item, v.reps) are operands not read
 const filled=v.xa||v.par||v.item||(v.reps??[]).length>0;
 if(!reference&&mode===undefined){if(filled)(bound.chmods??=[]).push({seq:nextSeq(bound),any:true});return;}
 const known=!reference&&!unknownOption&&!v.tok?.(i)?.expand&&!(v.reps??[]).some(x=>x&&mode.includes(x))&&MODE_FORM.test(mode);
 // not counted only where the mode is read and does not add the execute bit (644, 600, -x)
 if(known&&!ADDS_X(mode))return;
 const seq=nextSeq(bound),all=bound.chmods??=[];
 if(filled)all.push({seq,any:true});
 for(let j=reference?i:i+1;j<cw.length;j++){
  const w=cw[j],expands=v.tok?.(j)?.expand||(v.reps??[]).some(x=>x&&w.includes(x));
  const p=!expands&&w!=='-'?placeOfRun(w,at,bound):null;
  if(!p){all.push({seq,any:true});continue;}
  if(/[*?[]/.test(w))all.push({seq,glob:globRe(p),recursive});
  else if(/[{]/.test(w))all.push({seq,any:true});
  else all.push({seq,path:p,recursive});
 }
}
function placeOfRun(p,dir,bound){
 if(typeof p!=='string')return null;
 if(p.startsWith('~/')){if(!bound.home)return null;p=P.join(bound.home,p.slice(2));}
 else if(!P.isAbsolute(p)){if(typeof dir!=='string')return null;p=P.join(dir,p);}
 return P.normalize(p);
}
function runnable(r,bound,p=r.resolved){
 if(r.kind!=='exec')return true;
 if(!p)return false;
 if(executable(p))return true;
 const names=c=>c.any||(c.path!==undefined?c.path===p||c.recursive&&p.startsWith(c.path.endsWith('/')?c.path:`${c.path}/`):c.glob.test(p)||c.recursive&&[...p.split('/').keys()].some(k=>k>0&&c.glob.test(p.split('/').slice(0,k).join('/'))));
 return (bound.chmods??[]).some(c=>names(c)&&ranBefore(c.seq,r.seq));
}
// #2548 (review 004 M2, owner: 読む場所ごとに分ける): what each place in a command reads a file named there as (out.data,
// out.code; operandFiles reads a file as data only when no place reads it as code: noteWords). Data: the operands of a
// command of DATA_CONSUMERS or STREAM_EDITORS whose code is read (unknownCode gives nothing) or is not read only because a
// word of it expands (sed -i "s/$A/b/" f: review N4), whose output does not go by a pipe to a command that is not one of
// DATA_CONSUMERS; the words of NON_READERS. Code: the words (each word of a quoted text too, as operandFiles splits them),
// the input redirections and here-documents of every other command (tr -d '\r' < f | bash, awk '{system($0)}' f,
// xargs -a f sh -c, sh -c "…f…"), and a command named by a path (./x.sh). Only the Bash command itself (depth 0): the
// code inside it is in these words, and a substitution's output may be code (noteWords).
const STREAM_EDITORS=new Set(['sed','gsed','awk','gawk','mawk','nawk','perl','ruby']);
const NON_READERS=new Set(('echo printf true false : test [ sleep wait cd pushd popd exit return break continue shift set unset export local declare '+
 'typeset readonly let ls rm mkdir rmdir touch chmod chown stat basename dirname realpath readlink date pwd seq').split(' '));
function recordData(v,cmd,u,next,out){
 const {cw}=v;
 if(!cw.length)return;
 const n=base(cw[0]),data=out.data,skip=new Set();
 if(cw[0].includes('/'))out.code.add(cw[0]);
 // the commands that read no file named by their words (echo ~/x | sh prints a word): their words are not files
 if(NON_READERS.has(n)){for(const w of cw.slice(1))data.add(w);return;}
 // review 005 M4: the files that an interpreter runs as its code (node f, node -e "$(cat f)", node < f) are its code, read
 // as node f is (decision 1: recordRuns, launchLiterals), not as a shell's
 if(INTERP.test(n)){
  const src=interpSource(n,cw);
  if(src.file!==undefined&&!src.module&&src.at!==undefined&&!v.tok?.(src.at)?.expand){out.interp.add(cw[src.at]);skip.add(src.at);}
  const fed=interpFed(cw,v.tok,src);
  if(fed){for(const f of fed.files)out.interp.add(f);out.claimed.add(fed.body);skip.add(fed.at);}
  if(src.stdin)for(const r of cmd.redirs)if(r.op==='<'&&(r.fd==null||r.fd===0)&&r.target&&!r.target.expand){out.interp.add(r.target.v);skip.add(r);}
 }
 const code=()=>{
  for(const w of v.lead??[])for(const p of operandWords(w))out.code.add(p);
  for(let i=1;i<cw.length;i++)if(!skip.has(i))for(const p of operandWords(cw[i]))out.code.add(p);
  for(const r of cmd.redirs){if(skip.has(r))continue;const t=r.heredoc??(r.op.startsWith('<')?r.target?.v:undefined);if(t!==undefined)for(const p of operandWords(t))out.code.add(p);}
 };
 // a copy, move or link may make a script that is run (cp f run.sh && bash run.sh): what it reads may be code
 if(!DATA_CONSUMERS.has(n)&&!STREAM_EDITORS.has(n)||COPIERS.test(n))return code();
 // a printer that copies a file into another (cat f > run.sh, cat f >> run.sh, tee run.sh < f, cat f | tee run.sh) is a
 // copy too: what it reads may be code, as with cp (review 009 Q1)
 if(copiesInto(n,cw,cmd,next))return code();
 if(u&&!cw.some((w,i)=>v.tok?.(i)?.expand))return code();
 // its output goes to a command that may run it (cat f | sh, tr -d '\r' < f | bash: the file is code); cat's literal
 // files printed to an interpreter that reads its code there (cat f | node) are its code (recordRuns: piped.files)
 if(next&&PIPE(next.start)&&!(next.words?.length&&DATA_CONSUMERS.has(base(next.words[0].v)))){
  const to=next.words?.length?base(next.words[0].v):'',files=n==='cat'&&!cmd.redirs.length&&cw.every((w,i)=>!v.tok?.(i)?.expand)?catFiles(cw.join(' ')):null;
  if(files&&INTERP.test(to)&&interpSource(to,next.words.map(w=>w.v)).stdin){for(const f of files)out.interp.add(f);return;}
  return code();
 }
 for(let i=1;i<cw.length;i++)if(!cw[i].startsWith('-')&&!v.tok?.(i)?.expand)data.add(cw[i]);
 for(const r of cmd.redirs)if(r.op==='<'&&r.target&&!r.target.expand)data.add(r.target.v);
 // review 005 (N4): a substitution in an operand of a data command (sed -i "s/$(grep -m1 v f)/b/" f) that only reads
 // files as data gives its output to that command: those files are data there
 for(let i=1;i<cw.length;i++)for(const b of v.tok?.(i)?.subs??[]){const fs_=dataBody(b);if(fs_){for(const f of fs_)data.add(f);out.claimed.add(b);}}
}
// Whether a printer (cat, tac, head, tail, tee) writes what it reads into a file: its standard output redirected to a
// file other than /dev/null, tee with a file operand, or its output piped to such a tee.
const COPY_PRINTERS=new Set(['cat','tac','head','tail','tee']);
function copiesInto(n,cw,cmd,next){
 if(!COPY_PRINTERS.has(n))return false;
 const teeFile=ws=>ws.slice(1).some(w=>!w.startsWith('-')&&w!=='/dev/null');
 if(n==='tee'&&teeFile(cw))return true;
 if(cmd.redirs.some(r=>WRITE_OPS.has(r.op)&&(r.fd==null||r.fd===1)&&r.target&&r.target.v!=='/dev/null'))return true;
 return !!(next&&PIPE(next.start)&&next.words?.length&&base(next.words[0].v)==='tee'&&teeFile(next.words.map(w=>w.v)));
}
// The words of a text as operandFiles reads them (split at blanks, operators and quotes; the value after = of an option).
const OPERAND_SPLIT=/[\s;&|()<>"'`]+/;
function operandWords(t){
 const out=[];
 for(let w of t.split(OPERAND_SPLIT)){
  if(w.startsWith('-')){const e=w.indexOf('=');if(e<0)continue;w=w.slice(e+1);}
  if(w)out.push(w);
 }
 return out;
}
// The places of one command (rec, from recordData over its readings: a word that one reading reads as data is data
// there, as timeout 5 grep x f reads f) kept for operandFiles, with the words of its other substitutions as code (their
// output may be code: sh -c "$(<f)", eval "$(tr -d x < f)", V=$(cat f) used later).
function noteWords(cmd,rec,bound){
 const data=(bound.dataWords??=new Set()),code=(bound.codeWords??=new Set()),interp=(bound.interpWords??=new Set());
 for(const w of rec.data)data.add(w);
 for(const w of rec.interp)interp.add(w);
 // A wrapper and its interpreter are readings of one command. Keep the
 // interpreter's script out of the wrapper's generic operands here only.
 // A different command can still supply that same file to a shell.
 for(const w of rec.code)if(!rec.data.has(w)&&!rec.interp.has(w))code.add(w);
 for(const c of substitutionCode(cmd))if(!rec.claimed.has(c))for(const w of operandWords(c))code.add(w);
}
// How operandFiles reads a file named (owner: 読む場所ごとに分ける): 'code' (a shell's script, bash f) where any place
// may give it to a shell or a program as code, or where no place is known to read it; 'interp' where it is only an
// interpreter's code (read by launchLiterals: decision 1) or data; 'data' where every place reads it as data.
function placeOf(bound,w){
 if(bound.codeWords?.has(w))return 'code';
 if(bound.interpWords?.has(w))return 'interp';
 return bound.dataWords?.has(w)?'data':'code';
}
// #2548 (decision 2): the literal files of a cat that only prints them (cat f g, cat -- f; no option, expansion or
// pattern), or null.
const CAT_FILE=/^[\w@%+=:,./~-]+$/;
function catFiles(t){
 const ws=t?.trim().split(/\s+/);
 if(!ws||ws[0]!=='cat'||ws.length<2)return null;
 const fs_=ws.slice(ws[1]==='--'?2:1);
 return fs_.length&&fs_.every(w=>CAT_FILE.test(w)&&(w==='--'||!w.startsWith('-')))?fs_:null;
}
// The literal files of a substitution's code (t) whose commands, split at ; && || | and new lines, only print what is
// in them (cat, tac, head, tail with their options; < f): the text it gives is theirs (sh -c "$(head -n 9 f)",
// node -e "$(cat a.js; cat b.js)", "$(<f)"), or null. A quote, a substitution or an expansion in it: null.
const PRINTERS=new Set(['cat','tac','head','tail']),PRINTER_VALUE=/^-[nc]$|^--(?:lines|bytes)$/;
function printedFiles(t){
 if(typeof t!=='string'||/["'`$(){}\\]|>/.test(t))return null;
 const files=[];
 for(const seg of t.split(/;|&&|\|\||\||\n/)){
  const ws=seg.trim().split(/\s+/).filter(Boolean);
  if(!ws.length)continue;
  const one=/^<\s*(\S+)$/.exec(seg.trim());
  if(one){if(!CAT_FILE.test(one[1])||one[1].startsWith('-'))return null;files.push(one[1]);continue;}
  if(!PRINTERS.has(ws[0])||ws.some(w=>w.includes('<')))return null;
  for(let i=1;i<ws.length;i++){
   const w=ws[i];
   if(PRINTER_VALUE.test(w)){i++;continue;}
   if(w==='--'||w.startsWith('-'))continue;
   if(!CAT_FILE.test(w))return null;
   files.push(w);
  }
 }
 return files.length?files:null;
}
// The literal files of a substitution's code (t) whose commands only read files as data and print to the next command
// of the same kind (grep -m1 v f, head -1 f | cut -d= -f2): those files, else null.
function dataBody(t){
 if(typeof t!=='string'||/["'`$(){}\\<>]/.test(t))return null;
 const files=[];
 for(const seg of t.split(/;|&&|\|\||\||\n/)){
  const ws=seg.trim().split(/\s+/).filter(Boolean);
  if(!ws.length)continue;
  const n=base(ws[0]);
  if(!DATA_CONSUMERS.has(n)||STREAM_EDITORS.has(n)||NON_READERS.has(n)||COPIERS.test(n)||n==='git'||n==='tee'||n==='mv'||n==='rm')return null;
  for(const w of ws.slice(1))if(!w.startsWith('-')&&CAT_FILE.test(w))files.push(w);
 }
 return files;
}
// The code word of an interpreter (src: interpSource) that is a substitution of printedFiles (node -e "$(cat f)",
// node --eval="$(<f)"): {files, body, at}, or null.
function interpFed(cw,tok,src){
 const at=src.code;
 if(!(at>0)&&!(src.glued&&at>0))return null;
 const w=src.glued?cw[at].slice(cw[at].indexOf('=')+1):cw[at];
 if(!tok?.(at)?.subs?.length)return null;
 const body=substituted(w),files=printedFiles(body);
 return files?{files,body,at}:null;
}
// The code of a command substitution that is the whole word ($(…) or `…`), or null.
const substituted=w=>{const m=/^\$\(([^()]*)\)$|^`([^`]*)`$/.exec(w??'');return m?m[1]??m[2]:null;};
// The scripts run that the command wrote: WRITTEN for a file from an input that is not known, else the written text read
// as the script (a shell's as shell code; an interpreter's as its code; a program's both ways), once per kind and name.
// Whether a text written to a file uses the arguments of a script ($@, $1, shift): each text is read once, also those
// added after an earlier answer (w.texts only grows, in order).
function argUseOf(w){
 const n=w.texts.size??w.texts.length;
 if((w.argRead??0)<n&&!w.argUse){let i=0;for(const t of w.texts){if(i++<(w.argRead??0))continue;if(ARG_USE.test(t)){w.argUse=true;break;}}}
 w.argRead=n;return w.argUse===true;
}
function writtenRuns(bound,ctx){
 const m=bound.written;
 if(!bound.runs?.length)return null;
 // review 005 M3: a file that an interpreter reads is read again where a shell runs it (each reading by its own kind)
 const read=new Set(),readInterp=new Set();
 // review 2681-009 M2 (coordinator: option 1): how many texts of each written file were read as each kind of run; a run
 // after a later script added text to the file reads only the texts added (each text once: linear time)
 const given=new Map();
 // review 006 recheck M1 (A before B): a script that cannot be read does not stop the runs after it being read (bash
 // big.sh; python3 s.py asks for s.py as python3 s.py; bash big.sh does); it is given after them
 let late=null,first=null;
 for(let k=0;k<bound.runs.length;k++){
  const r=bound.runs[k];
  // #2681 (CodeRabbit): a script whose path is not known (bash "$S"), or written here from text not known, is code not
  // read: the words after it are given to the other guards; one written here that uses its arguments, as a script read
  const dir=typeof r.dir==='string'?r.dir:undefined;
  if(r.key==='*'){if(bound.writtenUnknown)unsure(bound,WRITTEN);handTails(bound,r.tails,dir);continue;}
  let any=false;
  for(const key of [r.key,'*']){
   const w=m?.get(key),id=`${r.kind} ${r.n} ${key} ${r.outsideArgs?'outside':''}${r.outsideInput?' input':''} ${typeof r.dir==='string'?r.dir:'?'}`;
   if(!w)continue;
   any=true;
   if(w.unknown){
    unsure(bound,WRITTEN);handTails(bound,r.tails,dir);
    // A possible write to an unnamed file does not identify the local script.
    // Read its current content via the normal path below, retaining the old ask
    // for a merge or delete that only this reading found (#2730 r0-Q1).
    if(key==='*'&&bound.fetched&&r.path&&!m.has(r.key)&&!bound.downloads?.has(dir??'/',r.path)){
     r.possible=true;any=false;
    }
    // A later unknown append does not erase the literal code already written to this script.
    if(key==='*'||!w.texts.size)continue;
   }
   // (each text written to it is read once for that: a file run many times is not read again, linear time; a text that a
   // script run later writes to it is read when it is added: review 2681-008 M1; a run with words or an input from outside
   // the command reads them again: CodeRabbit PR #2695)
   if(r.kind!=='interp'&&argUseOf(w))handTails(bound,r.tails,dir,'unsure');
   const done=given.get(id)??0;
   // a later run of a file written here runs its commands again at its own place (as a script read already: replay)
   if(done>=w.texts.size){
    if(r.kind!=='interp'&&replay(bound))for(const t of w.texts){
     const d=readAt(bound,r,()=>runText(r.kind==='exec'&&!r.loaded?shebangRun(r,t):r,t,bound,ctx,'同じBash commandの中で書いたfile',true));
     if(d){if(!bound.handScripts)return d;first??=d;}
    }
    continue;
   }
   given.set(id,w.texts.size);
   let i=0;
   for(const t of w.texts){
    if(i++<done)continue;
    const run=r.kind==='exec'&&!r.loaded?shebangRun(r,t):r;
    if(!w.unknown&&runnable(r,bound,placeOfRun(r.path,r.dir,bound)))handScript(bound,run,t,dir,key==='*'?r.path:key,true,r.kind==='exec');
    const d=readAt(bound,r,()=>runText(run,t,bound,ctx,'同じBash commandの中で書いたfile',true));
    if(d){if(!bound.handScripts)return d;first??=d;}
   }
  }
  // #2548 (A1): a script file not written in the Bash command is read from disk where it can be (scriptFile)
  if(!any&&r.path!==undefined){
   // a file that a command in the Bash command may unpack or check out: its text when it runs is not known
   // (its text as it is now is still read for a listed operation or a sign: A before B)
   if(r.touchedAll&&!r.possible)late??=TOUCHED_SCRIPT;
   // one that it may copy, move or link from another file: read as now, and its code is not read (the files named are
   // read for a sign: operandFiles)
   if(r.touched)unsure(bound,TOUCHED_COPY);
   // #2681: a script whose code when it runs is not read (it may be unpacked, copied over, not readable, or its place not
   // known) may run the words after it: they are given to the other guards (handTails)
   // (refused past the bounds only where its code is not read: a script read is not stopped by them, as before)
   const tailsAt=(mode=true)=>handTails(bound,r.tails,typeof r.dir==='string'?r.dir:undefined,mode);
   if(r.touchedAll||r.touched)tailsAt();
   let t=scriptFile(r,ctx,bound,r.kind==='interp'?readInterp:read);
   // #2681 (CodeRabbit): a later call of a script read already (scriptFile gives null) gives its own words as the first
   // call did: a script not read (bash big.sh echo ok; bash big.sh rm -rf /), one read that uses its arguments
   // (keyed as the read sets are: a shell's and a program's run of one path share it, an interpreter's has its own)
   const seen=r.resolved?`${r.kind==='interp'?'i':'s'}:${r.resolved}`:null;
   if(t===null&&seen){if(bound.unreadScripts?.has(seen))tailsAt();else if(bound.argScripts?.has(seen))tailsAt('unsure');}
   if(seen&&(t===UNREADABLE||t===LOST_PLACE))(bound.unreadScripts??=new Set()).add(seen);
   if(seen&&typeof t==='string'&&r.kind!=='interp'&&ARG_USE.test(t))(bound.argScripts??=new Set()).add(seen);
   // #2609 (C): a wrapper whose "$@" an earlier call expanded is read again for each later call (bash w.sh a; bash w.sh
   // b; bash w.sh "$X"): what it runs is that call's words, and a call not expanded keeps "$@" not known
   // the reading of a file once (read) is apart from whether it is given to the other guards: a run of a file read
   // already that was not given (./x not executable, then bash x) gives its text kept
   if(t===null&&r.resolved&&r.kind!=='interp'&&bound.handScripts&&!bound.handed?.has(r.resolved)&&bound.rawScripts?.has(r.resolved)&&runnable(r,bound)){
    const k=bound.rawScripts.get(r.resolved);
    handScript(bound,r.kind==='exec'?shebangRun(r,k):r,k,r.dir,r.path,false,r.kind==='exec');
   }
   // a later call of a script read already runs its commands again where it is called: its runs and chmods are recorded
   // again at this call's place from the text kept (bash run.sh; chmod +x m.sh; bash run.sh runs ./m.sh after the chmod);
   // the file is not read again (at most SCRIPT_FILES such readings of texts kept, so a script that calls itself ends)
   if(t===null&&r.resolved&&r.kind!=='interp'&&bound.rawScripts?.has(r.resolved)&&!bound.expandedScripts?.has(r.resolved)&&replay(bound)){
    const k=bound.rawScripts.get(r.resolved),run=r.kind==='exec'?shebangRun(r,k):r;
    if(run.kind!=='interp'){const d=readAt(bound,r,()=>runText(run,k,bound,ctx,`script file ${r.path}`));if(d){if(!bound.handScripts)return d;first??=d;}}
   }
   if(t===null&&r.resolved&&bound.expandedScripts?.has(r.resolved))t=bound.rawScripts.get(r.resolved);
   else if(typeof t==='string'&&r.resolved&&r.kind!=='interp')(bound.rawScripts??=new Map()).set(r.resolved,t);
   if(t===UNREADABLE){late??=UNREADABLE_SCRIPT;tailsAt();continue;}
   // #2565: a script file whose place is not known (cd "$D" && bash ok.sh) is code that is not read (unsure): passed,
   // asked where a sign is (A before B: the runs after it are still read)
   if(t===LOST_PLACE){unsure(bound,LOST_SCRIPT);tailsAt();continue;}
   if(t!==null){
    // #2548 (decision 1): a file run by a program (./x) is read as its #! line names: an interpreter's code or a shell's
    const run=r.kind==='exec'?shebangRun(r,t):r;
    // a shell's code is read as the Bash command is (its signs count where code in it is not read); an interpreter's
    // only for a listed operation in a literal of a call that starts a process (launchLiterals)
    // #2609 (C): a wrapper whose "$@" is the literal words of its call is read with them in its place (expandPositional);
    // the command they make is judged by every guard as if written directly (positional: src/edit-context.mjs)
    // only where the place it runs is known (r.dir): elsewhere the words would be judged where it does not run (cd "$D")
    // #2631: and a "$@" that gives them to another command (gh "$@") makes that command (made), judged as written directly
    const made=[],shown=run.kind!=='interp'&&r.args&&typeof r.dir==='string'?expandPositional(t,r.args,made):null;
    // review 003 M2: an argument of the call that the reading above leaves as a value (gh $@, gh "${@:1}", shift; gh "$@",
    // cd …; gh "$@", a=("$@"); gh "${a[@]}") may still make a merge: each command that holds one is also read
    // (forwardedReadings). #2631 (decision 4): only readings that are made exactly are judged; where none can be (a shift
    // not read) or they would be past the bound, the script is read as before this reading (#2609: expandPositionalCommand),
    // so no wrapper is stopped that was not stopped before
    const u=run.kind!=='interp'&&r.args?.length?forwardedReadings(t,r.args,shown!==null?made:[]):null;
    // #2681: a script read that uses its arguments may also run them where no reading gives them exactly ("${@:2}" beside
    // echo "$@"): its words are judged when the Bash command holds code not read (handTails 'unsure')
    if(run.kind!=='interp'&&ARG_USE.test(t))tailsAt('unsure');
    // a call read again that is not expanded (its place is not known, or its words are not literals) is read as it is,
    // as each call is: its "$@" then stays a value not known, judged for this call (not passed for the first call's words)
    if(u&&!u.over&&!u.unread){
     if(shown!==null){(bound.expandedScripts??=new Set()).add(r.resolved);t=shown;}
     if(u.commands.length)(bound.positional??=[]).push(...u.commands.map(command=>({command,...typeof r.dir==='string'?{cwd:r.dir}:{}})));
    }else{
     const before=run.kind!=='interp'&&r.args&&typeof r.dir==='string'?expandPositionalCommand(t,r.args):null;
     if(before!==null){(bound.expandedScripts??=new Set()).add(r.resolved);t=before;(bound.positional??=[]).push({command:r.args.map(shellWord).join(' '),cwd:r.dir});}
    }
    if(run.kind!=='interp')(bound.scriptTexts??=[]).push(t);
    // a file run by its path (./x) is given only where it may be executed (runnable): a text file without the mode
    // (./notes.md) is not code that runs; its text is kept (rawScripts), so a shell given it later (./x; bash x) still is
    if(runnable(r,bound))handScript(bound,run,t,r.dir,r.path,false,r.kind==='exec');
    const d=run.kind==='interp'?launchLiterals(run,t,ctx):readAt(bound,r,()=>runText(run,t,bound,ctx,`script file ${r.path}`));
    if(d){if(!bound.handScripts)return d;first??=d;}
   }
  }
 }
 return first??late;
}
// The shell code of a script file that a shell runs (bash m.sh, sh m.sh, ./m.sh with no #! line or a shell's), read from
// disk (scriptFile, with the literal words of its call in its "$@") or written in the Bash command, is given to the caller
// (toolDecision: options.scripts), which judges it by the merge, delete and gh api guards as the same code written directly
// where it runs: moving a merge or a deletion into a script file does not let it through. A script not read (not there,
// too large, its place or text not known) gives nothing: its decision stays as before. While they are given, a script
// whose code asks here does not stop the reading of the scripts after it (bash t.sh; bash m.sh): the first answer is kept.
const executable=p=>{try{fs.accessSync(p,fs.constants.X_OK);return true;}catch{return false;}};
function handScript(bound,run,t,dir,path,written=false,exec=false){
 // (source f and . f run its code in the shell of the Bash command, as bash f runs it in a new one)
 if(!bound.handScripts||run.kind!=='shell'||!(SHELL.test(run.n)||run.n==='source'||run.n==='.'))return;
 const p=placeOfRun(path,dir,bound);if(p&&!written)(bound.handed??=new Set()).add(p);
 (bound.scripts??=[]).push({command:t,path,...run.possible?{possible:true}:{},...written?{written:true}:{},...exec?{exec:true}:{},...typeof dir==='string'?{cwd:dir}:{},...Array.isArray(run.args)?{args:run.args}:{}});
}
// #2609 (C): the words after a script that a shell runs (bash w.sh cargo test) or that is run by its path (./w.sh cargo
// test), when each is a literal (no variable, substitution, glob, brace or tilde): what "$@" in the script is. undefined:
// a word is not literal, so "$@" stays a value not known (as before).
function positionalArgs(cw,tok,from){
 const out=[];
 for(let i=from;i<cw.length;i++){
  const w=cw[i];
  const k=typeof tok==='function'?tok(i):null;
  if(!k||k.expand||/[*?[\]{}~$`]/.test(w))return undefined;
  out.push(w);
 }
 return out;
}
const shellWord=w=>/^[\w@%+=:,./-]+$/.test(w)?w:`'${w.replaceAll("'","'\\''")}'`;
// #2756 (the coordinator's decision (b), PR comment): the Bash command with the values that the text fixes written in
// (variants: src/literal-vars.mjs, given by the caller): each word and redirection target the values resolve is replaced
// by its value (quoted), the rest of the text (separators, quotes, here-documents) is kept as written, so a reading of it
// reads every script as the direct form does (the writes, chmods, redirections, pipes and cd before it). One text for each
// k-th variant (loop values), bounded by the variants; none where nothing is resolved.
// (review 009 L1) a word written as an assignment (NAME="$T") keeps its NAME= unquoted, so it stays an assignment
function valueWord(w,text){
 const m=/^[A-Za-z_]\w*\+?=/.exec(text.slice(w.start,w.adjacent));
 return m&&w.v.startsWith(m[0])?m[0]+(w.v.length>m[0].length?shellWord(w.v.slice(m[0].length)):''):shellWord(w.v);
}
function valueTexts(text,variants){
 const lists=[];
 for(let i=0;i<4096;i++){const l=variants.variantsOf(i);if(!l.length)break;lists.push(l);}
 const most=Math.max(0,...lists.map(l=>l.length)),out=[];
 for(let k=0;k<most;k++){
  const spans=[];
  // (review 009 H3) the scope entries of a subshell or a function body, ( and ), have no words and nothing to resolve
  for(const l of lists){const c=l[Math.min(k,l.length-1)];if(!Array.isArray(c?.words))continue;for(const w of [...c.words,...(c.redirs??[]).map(r=>r.target).filter(Boolean)])if(w.resolved){if(!Number.isInteger(w.start)||!Number.isInteger(w.adjacent)||w.adjacent<=w.start)return [];spans.push(w);}}
  if(!spans.length)continue;
  spans.sort((a,b)=>b.start-a.start);
  let t=text,end=Infinity,ok=true;
  for(const w of spans){if(w.adjacent>end){ok=false;break;}t=t.slice(0,w.start)+valueWord(w,text)+t.slice(w.adjacent);end=w.start;}
  if(ok&&t!==text&&!out.includes(t))out.push(t);
 }
 return out;
}
// #2681 (item 5; coordinator's decision B under the owner's approval 2026-12-28): code that is not read passes, so the
// words given to it are judged by the other guards (merge, delete, gh api) as commands written directly, as the "$@" of
// a wrapper read is (#2609): code not read may run its arguments ($RUN rm -rf /, sh -c "$X" sh gh pr merge 1, bash
// big.sh gh pr merge 1, cd "$D" && bash w.sh rm -rf /). Which word starts the command is not known, so each word after
// the code that is not an option and not an expansion starts one, up to TAIL_STARTS of them (past them the code is refused:
// a command not judged could be any of them); each word is as written
// (a variable stays a variable: the guard judges it as written). Only where the caller judges them (toolDecision) and
// only in the Bash command itself, not in a command already given this way (its words are judged there already).
const TAIL_STARTS=64,TAIL_CHARS=128*1024;
// the uses of a script's arguments ($@, $*, $1…$9, ${@…}, ${1…}, shift)
const ARG_USE=/\$[@*1-9]|\$\{[#!]?[@*1-9]|(?:^|[\s;&|(])shift(?:[\s;&|)]|$)/;
// and $0, which shell code given by -c reads as the first word after it
const ARG_USE0=new RegExp(`${ARG_USE.source}|\\$\\{?0`);
function argTails(v,from,text){
 const {cw}=v,out=[];let left=TAIL_CHARS;
 // a word that would start a command past the bounds is not judged: the code is then refused (out.over: edit-context)
 // the commands made are bounded in characters too (TAIL_CHARS): a command past it is not made. Each word is taken once,
 // and the length of each suffix is summed from the end, so a long command is read in linear time.
 const raw=i=>{const t=v.tok?.(i);return t?.start!==undefined&&t.adjacent!==undefined?text.slice(t.start,t.adjacent):t?.expand?'"$ASC_UNREAD"':shellWord(cw[i]);};
 const start=Math.max(from,1);
 if(start>=cw.length)return out;
 const words=cw.slice(start).map((x,j)=>raw(start+j)),len=new Array(words.length+1).fill(0);
 for(let j=words.length-1;j>=0;j--)len[j]=len[j+1]+Buffer.byteLength(words[j],'utf8')+(j<words.length-1?1:0);
 for(let k=start;k<cw.length;k++){
  const t=v.tok?.(k),j=k-start;
  if(t?.expand!==false||cw[k].startsWith('-')||!cw[k])continue;
  if(out.length>=TAIL_STARTS||len[j]>left){out.over=true;break;}
  left-=len[j];out.push(words.slice(j).join(' '));
  // one word that holds a command (eval "$1", sh -c "$1" with 'rm -rf /') is also a command of its own
  if(/\s/.test(cw[k])){const n=Buffer.byteLength(cw[k],'utf8');if(out.length>=TAIL_STARTS||n>left){out.over=true;break;}left-=n;out.push(cw[k]);}
 }
 return out;
}
// mode true: code that is not read; its words are judged, and past the bounds it is refused (over).
// mode 'unsure': a script read that uses its arguments; its words are judged, and refused past the bounds, only when
// the Bash command still holds code not read (review 2681-004 M1: echo "$@" and "${@:2}" in one script: the second is
// code not known). externalChangeDecision keeps those marked (ifUnsure) then, and drops them when all was read.
function handTails(bound,tails,cwd,mode=true){
 const at=cwd?{cwd}:{},soft=mode==='unsure'?{ifUnsure:true}:{};
 for(const command of tails??[])(bound.positional??=[]).push({command,unread:true,...soft,...at});
 if(tails?.over)(bound.positional??=[]).push({command:tails.at(-1)??'',unread:true,over:true,...mode===true?{}:{ifUnsure:true},...at});
}
// #2609 (C): the text of a wrapper script with each "$@" (or "${@}") that is the script's own arguments replaced by the
// literal words of its call; null when there is none, or when the script may change or hide its arguments, so that
// "$@" is not the words of the call where it is used (as before, it is then a value not known and asks or passes):
// a function (its "$@" is its own), shift and set with operands (they change them), source, ., eval and alias (code
// not read here may change them), a here-document or a case (not followed by this reading), cd, pushd and popd (the words
// would run elsewhere than where the guards judge them). A "$@" in single quotes, $'…', inside other double quotes or
// joined to other text in one word is not replaced. A text whose quotes do not close is not replaced.
// #2631: the words that start a command and are not its name (if gh "$@"; then …)
const POSITIONAL_KEYWORDS=new Set(['if','then','elif','else','do','while','until','!','{']);
const POSITIONAL_MARK='__ascpositional';
// #2631: the commands of shell code s that hold a mark of "$@" as a word of their own, read with the shell's tokenizer
// (lex: the same words, quotes, redirections and separators as the guards read): each command is its tokens between two
// separators (;, &, |, &&, ||, a newline, ( and )); the code of a substitution in a word ($(…), `…`, <(…)) is read the same
// way. Each command with a mark gets its marks (chosen) and its text (made: its words and redirections as written, the
// control words before its name left out). false: a quote, substitution or parenthesis in s does not close.
// #2640 (step 2, re-check 009 L1): the levels of nested code (the subs of a word, lexed again) that positionalCommands,
// literalShift and forwardedReadings read; below them the code is not read (each answers as for code it cannot read), so
// their time stays linear in the text (a ${…} nested past EXPANSION_LEVELS is a chain of such codes).
const SUB_LEVELS=16;
function positionalCommands(s,chosen,made,level=0){
 if(level>SUB_LEVELS)return false;
 const tokens=lex(s);let cur=[],depth=0;
 const raw=w=>w.start!==undefined?s.slice(w.start,w.adjacent):w.v;
 const isMark=w=>w?.t==='w'&&new RegExp(`^${POSITIONAL_MARK}\\d+_$`).test(raw(w));
 const end=()=>{
  let k=0;while(k<cur.length&&cur[k].t==='w'&&POSITIONAL_KEYWORDS.has(raw(cur[k])))k++;
  const own=cur.slice(k);cur=[];
  // a mark that is a redirection's target is not a word of the command
  const marks=own.filter((w,j)=>isMark(w)&&own[j-1]?.t!=='redir');
  if(!marks.length)return;
  // review (#2631): a "$@" is replaced whatever else is in its command, and the command is judged whole, a substitution
  // kept as written (gh pr "$@" $(true) as gh pr merge 1 $(true); "$@" merge 1 $(true) called with gh pr as
  // gh pr merge 1 $(true)); a "$@" left in place, or words left out, would let a merge through that no guard reads.
  for(const w of marks)chosen.add(raw(w));
  const text=[];
  for(let j=0;j<own.length;j++){
   const w=own[j];
   // a target that starts with < or > (a process substitution) stays apart from the operator (> >(tee l), not >>(tee l))
   if(w.t==='redir'){const n=own[j+1]?.t==='w'?raw(own[j+1]):'';text.push(`${w.fd??''}${w.v}${/^[<>]/.test(n)?' ':''}${n}`);if(n)j++;continue;}
   text.push(raw(w));
  }
  made.push(text.join(' '));
 };
 for(const t of tokens){
  if(t.t==='w'&&t.open)return false;
  if(t.t==='op'){if(t.v==='(')depth++;else if(t.v===')'&&--depth<0)return false;end();continue;}
  cur.push(t);
  if(t.t==='w')for(const code of t.subs??[])if(positionalCommands(code,chosen,made,level+1)===false)return false;
 }
 end();
 return depth===0;
}
// made (when given) receives the command that each "$@" replaced makes, as the guards judge it written directly: the words
// of the call where "$@" is the command; #2631: where "$@" is a word of another command (gh "$@", exec git "$@" -q,
// gh >|log pr "$@"), that command with them, its other words, variables, quotes, substitutions and redirections kept as
// written. Where the command starts and ends is read by the shell's tokenizer (lex), as the guards
// read the command line: each "$@" is first marked by a word of its own, and the commands that hold a mark are taken.
const POSITIONAL_HIDES=/(?:^|[\s;&|(){}`!])(?:function|shift|source|eval|alias|cd|pushd|popd|case|\.)(?=$|[\s;&|()])|[\w.:-]\s*\(\s*\)|<<(?!<)/m;
function setChangesArgs(t){
 for(const m of t.matchAll(/(?:^|[\s;&|(){}`!])set(?=$|[\s;&|()])([^\n;&|)]*)/gm)){
  const w=m[1].trim().split(/\s+/).filter(Boolean);
  for(let i=0;i<w.length;i++){
   if(!/^[-+][A-Za-z]+$/.test(w[i]))return true;
   // -o and +o (also at the end of a group: -euo) take the name of an option
   if(/o$/.test(w[i])&&i+1<w.length){if(!/^\w+$/.test(w[i+1]))return true;i++;}
  }
 }
 return false;
}
// review 003 M2: a word that may hold the words of the call where the reading of "$@" does not replace them: $@, $*, $1…,
// ${@…}, ${*…}, ${1…} and an array's ${a[@]} or ${a[*]} (it may be a copy of them), outside single quotes
const POSITIONAL_REF=/\$(?:[@*1-9]|\{(?:[@*1-9]|#?\w+\[[@*]\]))/;
// #2631 (decision 3): the bound of the readings of a wrapper's forwarding commands, counted before any is made: their number
// (MAX_READINGS, the commands the replaced "$@" made included) and the characters of them all
const MAX_READ_CHARS=256*1024;
// #2631 (decision 3): the shift of shell code t that the readings follow, before the words of the call (n of them) are
// read: none ({drop:0}); the one shift command of t when it is the literal shift or shift N with N at most n ({drop:N});
// sure: it runs whenever the code after it runs (a command of its own at the top level, not after && or || or in a pipe,
// an if, a group, a subshell or a substitution); one that may not run is read both ways. Any other shift (two or more, a
// word that is not a number, past the words of the call, in a loop's body or in a script that defines a function: it may
// run more than once) is not read: null.
function literalShift(t,n){
 if(!/\bshift\b/.test(t))return {drop:0,sure:true};
 // #2631 review 006 M1: a function may run its shift any number of times
 if(/(?:^|[\s;&|(){}])function(?=[\s])|[\w.:-]\s*\(\s*\)/m.test(t))return null;
 const found=[];let depth=0,loop=0,prev=null,cur=[];
 const OPEN=new Set(['if','while','until','for','case','select','{']),CLOSE=new Set(['fi','done','esac','}']),LOOP=new Set(['while','until','for','select']);
 let deep=false;
 const nested=(s,level=1)=>{
  if(level>SUB_LEVELS){deep=true;return;}
  let c=[];
  const end=()=>{const ws=c.filter((w,j)=>w.t==='w'&&c[j-1]?.t!=='redir').map(w=>w.v);c=[];const k=ws.indexOf('shift');if(k>=0&&ws.slice(0,k).every(w=>POSITIONAL_KEYWORDS.has(w)))found.push({words:ws.slice(k+1),sure:false});};
  for(const x of lex(s)){if(x.t==='op'){end();continue;}c.push(x);if(x.t==='w')for(const code of x.subs??[])nested(code,level+1);}
  end();
 };
 const end=next=>{
  const ws=cur.filter((w,j)=>w.t==='w'&&cur[j-1]?.t!=='redir').map(w=>w.v);cur=[];
  let k=0;while(k<ws.length&&POSITIONAL_KEYWORDS.has(ws[k])){if(OPEN.has(ws[k]))depth++;if(LOOP.has(ws[k]))loop++;k++;}
  if(ws[k]==='shift')found.push({words:ws.slice(k+1),loop:loop>0,sure:depth===0&&k===0&&![prev,next].some(o=>['&&','||','|','|&'].includes(o))});
  else if(OPEN.has(ws[k])){depth++;if(LOOP.has(ws[k]))loop++;}
  else if(CLOSE.has(ws[k])){depth=Math.max(0,depth-1);if(ws[k]==='done')loop=Math.max(0,loop-1);}
 };
 for(const x of lex(t)){
  if(x.t==='op'){
   end(x.v);
   if(x.v==='(')depth++;else if(x.v===')')depth=Math.max(0,depth-1);
   prev=x.v;continue;
  }
  cur.push(x);
  if(x.t==='w')for(const code of x.subs??[])nested(code);
 }
 end(null);
 if(deep)return null;
 if(found.length===0)return {drop:0,sure:true};
 if(found.length>1||found[0].loop)return null;
 const [{words,sure}]=found,drop=words.length===0?1:words.length===1&&/^\d+$/.test(words[0])?Number(words[0]):NaN;
 return Number.isSafeInteger(drop)&&drop<=n?{drop,sure}:null;
}
// review 003 M2, #2631 (decision 3): the commands of shell code t that hold such a word (redirections and control words left
// out), each read two ways and judged by every guard (toolDecision) as written directly: as written with the call's words
// (args; after the literal shift (literalShift) in the order of the code, without the words it drops) in place of each such word (gh -R "$REPO" pr merge 1), and as its literal
// words from its name to the first that is not one, followed by the call's words. A variable that a command of its own
// sets to one word of the call (sub=$1) is that word in a later command that names it whole (sub=$1; shift; gh "$sub" "$@"
// as gh pr merge 1).
// The assignments before the name are words of their own (lex) and stay before it as written (GH_TOKEN="$T" gh pr merge 1:
// the guards read the command after them). A command whose name is such a word ("$@" alone, after a cd) is left as before.
// made (the commands the replaced "$@" made) comes first. over: the readings would be past the bound; none is made.
function forwardedReadings(t,args,made=[]){
 const shift=literalShift(t,args.length);
 if(shift===null)return {commands:[],over:false,unread:true};
 // the words before the shift and after it; a variable that only takes one word of the call (sub=$1, sub="${2}", in a
 // command of its own) is that word where a forwarding command names it as a whole word ("$sub")
 const before=args.map(shellWord),after=before.slice(shift.drop),found=[],vars=new Map();
 // review 006 r0-Q1: the call's words are joined once (not once for each forwarding command)
 const beforeWords=before.join(' '),afterWords=after.join(' ');
 let shifted=false,deep=false;
 const read=(s,level=0)=>{
  if(level>SUB_LEVELS){deep=true;return;}
  let cur=[];
  const raw=w=>w.start!==undefined?s.slice(w.start,w.adjacent):w.v;
  const end=()=>{
   // the words of the command in order, a redirection and its target left out (review 004: gh 2>&1 pr "$@")
   const ws=cur.filter((w,j)=>w.t==='w'&&cur[j-1]?.t!=='redir');cur=[];
   let k=0;while(k<ws.length&&POSITIONAL_KEYWORDS.has(raw(ws[k])))k++;
   const call=shifted?after:before;
   if(ws[k]&&raw(ws[k])==='shift'){shifted=true;return;}
   const own=ws.slice(k).map(w=>{
    const r=raw(w),v=/^"?\$(?:\{([A-Za-z_]\w*)\}|([A-Za-z_]\w*))"?$/.exec(r),name=v?.[1]??v?.[2];
    if(name!==undefined&&vars.has(name))return {raw:vars.get(name),ref:false,literal:/^[\w@%+=:,./-]+$/.test(vars.get(name))};
    return {raw:r,ref:w.expand&&POSITIONAL_REF.test(r),literal:!w.expand&&/^[\w@%+=:,./-]+$/.test(r)};
   });
   let n=0;while(n<own.length&&/^[A-Za-z_]\w*=/.test(own[n].raw))n++;
   if(n===own.length){
    for(const w of own){const m=/^([A-Za-z_]\w*)=(?:"?\$(\d)"?|"?\$\{(\d)\}"?)$/.exec(w.raw);if(m){const i=Number(m[2]??m[3])-1;if(i>=0&&i<call.length)vars.set(m[1],call[i]);else vars.delete(m[1]);}else vars.delete(w.raw.slice(0,w.raw.indexOf('=')));}
    return;
   }
   if(!own.some(w=>w.ref))return;
   if(own[n].ref)return;
   const lit=[];for(const w of own.slice(n)){if(!w.literal)break;lit.push(w.raw);}
   // a shift that may not run: the words both with and without it
   for(const words of new Set([shifted?afterWords:beforeWords,...shifted&&!shift.sure?[beforeWords]:[]]))found.push({own,lit,words});
  };
  for(const x of lex(s)){
   if(x.t==='op'){end();continue;}
   cur.push(x);
   if(x.t==='w')for(const code of x.subs??[])read(code,level+1);
  }
  end();
 };
 read(t);
 if(deep)return {commands:[],over:true};
 // counted before they are made: at most two for each command, and the characters of each
 let count=made.length,chars=made.reduce((n,c)=>n+c.length,0);
 for(const {own,lit,words} of found){
  const len=own.reduce((n,w)=>n+w.raw.length+1,0)+own.filter(w=>w.ref).length*words.length;
  count+=lit.length?2:1;chars+=len+(lit.length?len+words.length:0);
 }
 if(count>MAX_READINGS||chars>MAX_READ_CHARS){
  // review 007 N1: the commands the replaced "$@" made are exact readings (one for each "$@"): within the bound by
  // themselves they are still judged, so lines that only read $1 (echo "arg: $1") do not take gh "$@" back to main's reading
  // review 008 L1: the bound applies to the distinct readings that are judged, so repeated identical lines do not use it up
  const distinct=[...new Set(made)],madeChars=distinct.reduce((n,c)=>n+c.length,0);
  if(distinct.length&&distinct.length<=MAX_READINGS&&madeChars<=MAX_READ_CHARS)return {commands:distinct,over:false};
  return {commands:[],over:true};
 }
 const out=[...made];
 const add=c=>{if(!out.includes(c))out.push(c);};
 for(const {own,lit,words} of found){
  add(own.map(w=>w.ref?words:w.raw).join(' '));
  if(lit.length)add(`${lit.join(' ')} ${words}`);
 }
 return {commands:out,over:false};
}
// #2609, kept as it was (#2631 decision 4): the reading of a "$@" that is the command only, for a script whose forwarding
// commands are not read (a shift not read, or past the bound): such a script is read as before
function expandPositionalCommand(t,args){
 if(typeof t!=='string'||!Array.isArray(args)||POSITIONAL_HIDES.test(t)||setChangesArgs(t))return null;
 const words=args.map(shellWord).join(' '),stack=[],L=t.length,END=/[\s;&|)`]/;
 // the text before it (back over spaces and tabs, then the word before them; read from the end, once per "$@")
 const commandStart=o=>{let e=o.length;while(e>0&&(o[e-1]===' '||o[e-1]==='\t'))e--;if(e===0||'\n;&|(`!{'.includes(o[e-1]))return true;
  let b=e;while(b>0&&/[a-z]/.test(o[b-1]))b--;return ['exec','then','do','else'].includes(o.slice(b,e))&&(b===0||/[\s;&|(`!{]/.test(o[b-1]));};
 let out='',i=0,any=false;
 const top=()=>stack.at(-1)??'top';
 while(i<L){
  const c=t[i],mode=top();
  if(mode==='sq'){out+=c;i++;if(c==="'")stack.pop();continue;}
  if(c==='\\'){out+=t.slice(i,i+2);i+=2;continue;}
  if(mode==='dq'){
   if(c==='"'){stack.pop();out+=c;i++;continue;}
   if(c==='$'&&t[i+1]==='('){stack.push('cmd');out+='$(';i+=2;continue;}
   if(c==='`'){stack.push('bq');out+=c;i++;continue;}
   out+=c;i++;continue;
  }
  if(c==='"'){
   const m=/^"\$(?:@|\{@\})"/.exec(t.slice(i));
   if(m&&commandStart(out)&&(i+m[0].length>=L||END.test(t[i+m[0].length]))){out+=words;i+=m[0].length;any=true;continue;}
   stack.push('dq');out+=c;i++;continue;
  }
  if(c==="'"){stack.push('sq');out+=c;i++;continue;}
  if(c==='$'&&t[i+1]==="'"){const e=t.indexOf("'",i+2);if(e<0)return null;let k=i+2;for(;k<L&&t[k]!=="'";k++)if(t[k]==='\\')k++;if(k>=L)return null;out+=t.slice(i,k+1);i=k+1;continue;}
  if(c==='#'&&(i===0||/[\s;&|(]/.test(t[i-1]))){const e=t.indexOf('\n',i);const j=e<0?L:e;out+=t.slice(i,j);i=j;continue;}
  if(c==='$'&&t[i+1]==='('){stack.push('cmd');out+='$(';i+=2;continue;}
  if(c==='('){stack.push('par');out+=c;i++;continue;}
  if(c===')'){if(mode!=='cmd'&&mode!=='par')return null;stack.pop();out+=c;i++;continue;}
  if(c==='`'){if(mode==='bq')stack.pop();else stack.push('bq');out+=c;i++;continue;}
  out+=c;i++;
 }
 return any&&!stack.length?out:null;
}
export function expandPositional(t,args,made){
 if(typeof t!=='string'||!Array.isArray(args)||POSITIONAL_HIDES.test(t)||setChangesArgs(t)||t.includes(POSITIONAL_MARK))return null;
 const words=args.map(shellWord).join(' '),found=new Map();
 // each "$@" (or "${@}") is marked by a word; a mark in quotes, in $'…' or joined to other text is not a word of its own
 const marked=t.replace(/"\$(?:@|\{@\})"/g,m=>{const k=`${POSITIONAL_MARK}${found.size}_`;found.set(k,m);return k;});
 const chosen=new Set(),texts=[];
 if(!found.size||positionalCommands(marked,chosen,texts)===false||!chosen.size)return null;
 const put=x=>x.replace(new RegExp(`${POSITIONAL_MARK}\\d+_`,'g'),k=>chosen.has(k)?words:found.get(k));
 made?.push(...texts.map(put));
 return put(marked);
}
// #2825: A separate reading of a literal launch or a file can establish a listed
// operation. Reading limits and runtime values stay local to that reading.
// Pass the caller for code written in the command or supplied to a shell,
// never for the contents of a local interpreter script.
function nestedOperation(command,ctx,caller){
 const inner={left:READ_LIMIT,cwd0:ctx.cwd,optionDepth:caller?.optionDepth??0,downloads:caller?.downloads};
 let op=checkExternal(command,ctx,1,inner);
 if(op===CUT)op=limitedOperation(command,inner,{cut:true,ctx});
 if(caller&&inner.fetchedCode)caller.fetchedCode=true;
 if(caller&&(inner.stopped||inner.unsure||inner.evaluates))caller.stopped=true;
 return op;
}
// #2708 (owner 2026-12-29: 1 は危ないことを実行する箇所だけ確認する作りに変えてよい; it narrows H3, うっかりを防ぐ, to the
// sinks): interpreter code written in the Bash command is judged by what reaches the places that run something, not by
// the words of its whole text. A word in a string, a comment or a text written to a file is data (print('terraform
// apply') passes; so does a local edit of a draft that writes it). codeSinks gives the reason to ask, or null:
// - a process started with literal words (literalLaunches: os.system('terraform apply'), subprocess.run(['gh', …])):
//   each reading is decided as a Bash command (checkExternal), and given to the other guards (bound.positional: the
//   merge and delete guards judge it as written directly); other strings in the code stay data;
// - a literal string evaluated (exec('…'), eval("…"), new Function('…')): its text is read again as code of the kind;
// - a network use (networkUse): a request other than a GET or HEAD written in the code, with data, or a socket;
// - a recursive delete of a literal path (shutil.rmtree, fs.rmSync with recursive): given to the delete guard as rm -rf;
// Runtime values and incomplete readings have their own diagnostics, not a listed operation.
const EVALS=/^(?:eval|exec|execfile|Function|compileFunction|Script|createScript|compile|runInThisContext|runInNewContext|runInContext|evalFile|instance_eval|class_eval|module_eval|loadstring|load|dofile)$/;
const SINK_DEPTH=3,SINK_HANDS=64;
function codeSinks(n,t,bound,dir,depth=0,args=[],file=false,seq=bound.seq){
 // Even if tokenization is incomplete, literalLaunches can see a complete
 // process call. A program name in a message alone supplies no operation.
 const kind=interpKind(n),src=kind==='perl'?perlCode(t):t,parsed=codeTokens(src,kind),toks=parsed??[];
 if(!parsed)bound.stopped=true;
 const argsCode=args.length&&runsCode(n,t)?argumentLaunches(args):[];
 const launches=literalLaunches(kind,t);
 let why=launchOperations(launches,argsCode,codeLaunchDirs(toks,dir??bound.cwd0),bound,dir);
 if(!parsed&&API_TEXT.test(t)){
  // An unterminated command argument still names its operation. Other broken strings are data.
  const mask=codeMask(t,kind);
  for(const m of t.matchAll(PROCESS_CALL)){
   if(mask[m.index]!==1)continue;
   const arg=/^\s*\(\s*["']([^"'\n]*)$/.exec(t.slice(m.index+m[0].length));
   if(arg&&listedPayload(arg[1],{cwd:bound.cwd0??null,dir:dir??null}))why??='字句に分けられない起動の引数に一覧の操作がある';
  }
 }
 if(seq!==null&&(HINT.test(t)||t.includes('\\')||PROTECTION_HINT(t)))recordCodeWrites(n,t,toks,launches,bound,dir,seq);
 const net=networkUse(kind,toks,t);
 if(net)why??=`外部へ書き込み得る通信（${net}）をする`;
 for(const p of recursiveDeletes(kind,toks)){
  if(p===null){
   // #2825: the path in a generated file is unknown. Literal paths below
   // still go to the delete guard, including those in the same file.
   if(!file)why??='再帰の削除の対象が値で決まり、作業場所の中と分からない';
   continue;
  }
  // CodeRabbit: a relative path is deleted where the code changed to (os.chdir('/'); shutil.rmtree('home')); after a
  // change to a directory given by a value it is not known
  if(!path.isAbsolute(p)){const cd=codeLaunchDirs(toks,dir??bound.cwd0,true);if(cd.includes(null)){why??='作業場所を値で変えた後に、相対pathを再帰で削除する';continue;}for(const d of cd)if(!hand(bound,`rm -rf ${sq(path.resolve(d,p))}`,dir))return `再帰の削除が多く（${SINK_HANDS}個を超える）、削除の確認へすべては渡さない`;}
  if(!hand(bound,`rm -rf ${sq(p)}`,dir))return `再帰の削除が多く（${SINK_HANDS}個を超える）、削除の確認へすべては渡さない`;
 }
 // the code evaluated by a literal (exec("…")) and the code interpolated into a string (f'{…}', `${…}`, "#{…}") are code
 // of their own. Beyond SINK_DEPTH only literal launches in those bodies count.
 // (CodeRabbit: the code evaluated after the outer code changes directory deletes there: os.chdir('/'); exec('…rmtree("home")'))
 const outerCd=codeLaunchDirs(toks,dir??bound.cwd0,true);
 for(const body of [...evaluatedLiterals(toks),...codeBodies(kind,toks)]){
  if(outerCd.length){const bt=codeTokens(kind==='perl'?perlCode(body):body,kind);for(const p of bt?recursiveDeletes(kind,bt):[null]){
   if(p===null||path.isAbsolute(p))continue;
   if(outerCd.includes(null)){why??='作業場所を値で変えた後に評価する字句の文字列が、相対pathを再帰で削除する';continue;}
   for(const d of outerCd)if(!hand(bound,`rm -rf ${sq(path.resolve(d,p))}`,dir))return `再帰の削除が多く（${SINK_HANDS}個を超える）、削除の確認へすべては渡さない`;}}
  if(depth>=SINK_DEPTH){
   unsure(bound,DEEP);
   why??=limitedOperation(body,bound,{kind});
   continue;
  }
  const r=codeSinks(n,body,bound,dir,depth+1,[],file,seq);
  if(r){why??=`評価する字句の文字列・文字列へ補間するcodeが${r}`;continue;}
  if(runsCode(n,body))evaluates(bound,UNKNOWN_CODE('評価する字句の文字列・文字列へ補間するcodeが、字句の定数でないcode・processを評価・起動し得る'));
 }
 return why;
}
// #2708 (CodeRabbit): the directories the code's processes start in: a literal cwd= or cwd: (relative to base) or a
// literal chdir(…); null for one given by a value
function codeLaunchDirs(toks,base,chdirOnly=false){
 const out=[];let cur=base??'/';
 // (CodeRabbit: a relative chdir in code with a loop or a function may run more than once: where it goes is not known)
 const again=toks.some(b=>b.k==='w'&&/^(?:for|while|until|loop|each|map|forEach|times|def|function|lambda|sub|proc)$/.test(b.v))||toks.some((b,y)=>arrowAt(toks,y));
 for(let x=0;x<toks.length;x++){
  const a=toks[x];
  if(a.k!=='w')continue;
  let v;
  if(!chdirOnly&&a.v==='cwd'&&toks[x-1]?.v!=='.'&&(toks[x+1]?.v===':'||toks[x+1]?.v==='='&&toks[x+2]?.v!=='='))v=x+2;
  else if(a.v==='chdir'&&toks[x+1]?.v==='(')v=x+2;
  else continue;
  const b=toks[v],end=toks[v+1]?.v;
  // (CodeRabbit: a chdir is relative to the one before it: chdir('/tmp'); chdir('..') is /)
  const d=plainStr(toks,v)&&(end===','||end===')'||end==='}')&&cur!==null&&!(a.v==='chdir'&&again&&!path.isAbsolute(b.body))?path.resolve(a.v==='chdir'?cur:base??'/',b.body):null;
  if(a.v==='chdir')cur=d;
  out.push(d);
 }
 return out;
}
// #2708 (CodeRabbit): the code interpolated into strings: python's f-strings ({…}, not {{), JavaScript's templates (${…}),
// ruby's and perl's "#{…}" and "@{[…]}"
function codeBodies(kind,toks){
 const out=[],js=JS_KINDS.has(kind);
 for(let i=0;i<toks.length;i++){
  const a=toks[i];
  if(a.k!=='str')continue;
  const b=toks[i-1];
  const open=kind==='python'?(b?.k==='w'&&b.s+b.v.length===a.s&&/^[rRbB]?[fF][rRbB]?$/.test(b.v)?'{':null):js?(a.q==='`'?'${':null):(kind==='ruby'||kind==='irb')&&a.q!=="'"?'#{':kind==='perl'&&a.q!=="'"?'@{[':null;
  if(!open)continue;
  const s=a.body;
  for(let j=s.indexOf(open);j>=0&&out.length<SINK_HANDS;j=s.indexOf(open,j+1)){
   if(open==='{'&&(s[j+1]==='{'||s[j-1]==='{'))continue;
   let d=0,k=j+open.length-1;
   for(;k<s.length;k++){if(s[k]==='{'||s[k]==='[')d++;else if(s[k]==='}'||s[k]===']'){if(--d===0)break;}}
   out.push(s.slice(j+open.length,k).replace(/\\(["'\\`])/g,'$1'));
   j=k;
  }
 }
 return out;
}
// A command the code runs, given to every guard once per command, place and origin. Only the
// argument reading may turn a refusal into a confirmation (toolDecision: bound.positional). False past
// SINK_HANDS different ones (they are not all judged: the caller asks)
function hand(bound,command,dir,argument=false){
 const k=`${argument}\0${typeof dir==='string'?dir:''}\0${command}`,seen=(bound.handedKeys??=new Set());
 if(seen.has(k))return true;
 // review 013 M1: one past the bound may start a merge or a deletion: it is refused as an unread code's words past
 // theirs (over: edit-context)
 if(seen.size>=SINK_HANDS){if(!bound.handsOver){bound.handsOver=true;(bound.positional??=[]).push({command,unread:true,over:true});}return false;}
 seen.add(k);
 (bound.positional??=[]).push({command,via:'interpreterのcodeが実行する命令',...argument?{fromValues:true}:{},...typeof dir==='string'?{cwd:dir}:{}});
 return true;
}
// The end of the call whose ( is toks[o] (the index of its )), or -1 (not closed within CALL_TOKENS tokens: each call
// is read in bounded time, so the code is read in linear time)
const CALL_TOKENS=4096;
function callEnd(toks,o){
 let d=0;
 for(let y=o;y<toks.length&&y-o<=CALL_TOKENS;y++){const v=toks[y].v;if(v==='('||v==='['||v==='{')d++;else if(v===')'||v===']'||v==='}'){if(--d===0)return y;}}
 return -1;
}
const litStr=a=>a?.k==='str'&&a.q!=='`'&&a.q!=='/';
// #2708 (CodeRabbit): a string whose text is what it says: no escape but of a quote, a backslash, \n or \t ('terra\x66orm'
// is not), no f-string prefix and no interpolation (${…}, #{…}, perl's and php's $ and @ in "…")
function plainStr(toks,i){
 const a=toks[i],b=toks[i-1];
 if(!litStr(a)||/\\[^"'\\nt]/.test(a.body))return false;
 if(b?.k==='w'&&b.s+b.v.length===a.s&&/^[rRbBuU]*[fF][rRbB]*$/.test(b.v))return false;
 return !(a.q==='"'&&/\$\{|#\{/.test(a.body));
}
// the names of an evaluation, a process or a reflection (a value that calls one is not data: eval(input()))
const capName=v=>API.test(v)||EVALS.test(v)||ACCESSOR.test(v)||VALUE_LIST.test(v)||/^(?:system|popen\w*|input|raw_input|readline)$/.test(v);
// the literal string bodies given to an evaluation (exec("…"), eval('…'), Function('…')) as its whole first argument;
// #2708 (CodeRabbit): every argument of Function and compileFunction that is a literal (new Function('x', '…body'))
function evaluatedLiterals(toks){
 const out=[];
 for(let x=0;x<toks.length;x++){
  const a=toks[x];
  if(a.k!=='w'||!EVALS.test(a.v)||toks[x+1]?.v!=='(')continue;
  if(toks[x-1]?.v==='.'&&!/^(?:runIn\w*Context|instance_eval|class_eval|module_eval|compileFunction|Script|createScript)$/.test(a.v))continue;
  const every=/^(?:Function|compileFunction)$/.test(a.v);
  for(let y=x+2;;){
   const parts=[];
   while(litStr(toks[y])){parts.push(toks[y].body.replace(/\\(["'\\])/g,'$1').replace(/\\n/g,'\n'));y++;if(toks[y]?.v==='+'||toks[y]?.v==='.')y++;else break;}
   if(parts.length&&(toks[y]?.v===')'||toks[y]?.v===','))out.push(parts.join(''));
   if(!every||toks[y]?.v!==','||!parts.length)break;
   y++;
  }
 }
 return out;
}
// #2708 (two-tier model, network): code that names a network module or a network global (python's requests, httpx,
// urllib.request, urllib3, http.client, socket, smtplib …; node's http, https, axios, net …; fetch, XMLHttpRequest,
// WebSocket) passes only where every use of it is read as a read: a GET or HEAD whose method and options are written
// in the code and send no data or body. A use that is not one of the closed forms below (a value given as the options
// (request(opts)), the module held in a value, a subscript of it, a method not in the list) is not read: the name of
// the first write or unread use is given, or null. A module that only sends (smtplib, ftplib, a socket) is a write in
// any use but the import and the names that read (socket.gethostname).
const NET_PY_MODULES=/^(?:requests|httpx|urllib|urllib3|http|httplib|socket|smtplib|ftplib|telnetlib|poplib|imaplib|nntplib|paramiko|pycurl|websocket|websockets|aiohttp|xmlrpc|asyncio)$/;
const NET_JS_MODULES=/^(?:http|https|http2|net|tls|dgram|axios|node-fetch|undici|got|superagent|needle|ws)$/;
const NET_JS_GLOBALS=/^(?:fetch|Request|XMLHttpRequest|WebSocket|EventSource|navigator)$/;
const READ_METHOD=/^(?:get|head)$/i;
// what a dotted name (the module or an object kind, then the attributes) does when it is called or used: a function
// of the args, or 'ok' (no network: a constant, an error class, a parser), 'obj:<kind>' (an object whose uses are read in
// turn); a name that matches none is not read
const NET_CALLS=[
 [/^(?:requests|httpx)\.(?:get|head)$/,'readKw'],[/^(?:requests|httpx)\.request$/,'firstGet'],
 [/^(?:requests|httpx)\.(?:Session|session|Client)$/,'obj:sess'],
 [/^(?:requests|httpx)\.(?:exceptions|codes|utils|status_codes|structures|compat|adapters|Timeout|codes)\b|^(?:requests|httpx)\.\w*(?:Error|Exception)$/,'ok'],
 [/^sess\.(?:get|head)$/,'readKw'],[/^sess\.request$/,'firstGet'],
 [/^sess\.(?:close|mount|headers|cookies|auth|verify|params|proxies|trust_env|cert|max_redirects)\b/,'ok'],
 [/^urllib\.request\.urlopen$/,'urlopen'],[/^urllib\.request\.urlretrieve$/,'readKw'],[/^urllib\.request\.Request$/,'request'],
 [/^urllib\.request\.(?:quote|unquote|pathname2url|url2pathname|getproxies)$/,'ok'],
 [/^urllib\.(?:parse|error|robotparser|response)\b/,'ok'],
 [/^urllib3\.(?:PoolManager|HTTPConnectionPool|HTTPSConnectionPool|ProxyManager|connection_from_url)$/,'obj:pool'],
 [/^urllib3\.(?:disable_warnings|exceptions|util|Timeout|Retry)\b/,'ok'],
 [/^pool\.(?:request|urlopen)$/,'firstGet'],[/^pool\.(?:clear|close)$/,'ok'],
 [/^(?:http\.client|httplib)\.(?:HTTPConnection|HTTPSConnection)$/,'obj:conn'],
 [/^(?:http\.client|httplib)\.(?:HTTPException|responses|HTTPResponse|IncompleteRead|RemoteDisconnected|\w*Error)$/,'ok'],
 [/^conn\.request$/,'connRequest'],[/^conn\.(?:getresponse|close|set_debuglevel|set_tunnel|connect|timeout|host|port)$/,'ok'],
 [/^http\.(?:HTTPStatus|HTTPMethod|server|cookies|cookiejar)\b/,'ok'],
 [/^socket\.(?:gethostname|getfqdn|gethostbyname(?:_ex)?|gethostbyaddr|getaddrinfo|getnameinfo|getservbyname|getservbyport|getprotobyname|inet_\w+|hton[sl]|ntoh[sl]|if_\w+|gaierror|herror|timeout|error|has_ipv6|getdefaulttimeout|(?:AF|SOCK|SOL|SO|IPPROTO|AI|NI|MSG|SHUT)_\w+)$/,'ok'],
 [/^asyncio\.(?!open_connection$|start_server$|open_unix_connection$)\w+/,'ok'],
 [/^(?:fetch|Request)$/,'fetch'],[/^(?:node-fetch|undici\.fetch|undici)$/,'fetch'],[/^undici\.request$/,'fetch'],
 [/^(?:http|https)\.get$/,'httpGet'],[/^(?:http|https)\.request$/,'httpRequest'],
 [/^(?:http|https)\.(?:createServer|STATUS_CODES|METHODS|Agent|globalAgent|Server|IncomingMessage|ServerResponse|validateHeaderName|validateHeaderValue|maxHeaderSize)$/,'ok'],
 [/^req\.(?:on|once|setTimeout|setHeader|getHeader|removeHeader|destroy|abort|setNoDelay|flushHeaders)$/,'ok'],[/^req\.end$/,'noArgs'],
 [/^(?:axios|ax)$/,'axios'],[/^(?:axios|ax)\.request$/,'axios'],[/^(?:axios|ax|got|superagent|needle)\.(?:get|head)$/,'urlCfg'],
 [/^axios\.create$/,'obj:ax'],[/^(?:axios|ax)\.(?:isAxiosError|isCancel|defaults|interceptors|CancelToken|AxiosError)\b/,'ok'],
 [/^got$/,'fetch'],
 [/^net\.(?:isIP|isIPv4|isIPv6|BlockList|SocketAddress)$/,'ok'],
 [/^XMLHttpRequest$/,'obj:xhr'],[/^xhr\.open$/,'firstGet'],[/^xhr\.send$/,'noArgs'],
 [/^xhr\.(?:setRequestHeader|onload|onerror|onreadystatechange|responseText|addEventListener|abort|getResponseHeader|getAllResponseHeaders|status|readyState|response|responseType|timeout|withCredentials)$/,'ok'],
 [/^EventSource$/,'ok'],[/^navigator\.(?!sendBeacon\b)/,'ok'],
];
function networkUse(kind,toks,t){
 const py=kind==='python',js=JS_KINDS.has(kind);
 if(!py&&!js){
  // CodeRabbit: the calls written in code, not in a string or a comment (puts 'TCPSocket'); the code interpolated into a
  // string is judged by codeSinks as code of its own
  const mask=codeMask(t,kind);t=t.split('').map((c,i)=>mask[i]===1?c:' ').join('');
  if((kind==='ruby'||kind==='irb')&&/\b(?:TCPSocket|UDPSocket|Socket|Net::(?:SMTP|FTP|Telnet))\b|\bNet::HTTP\b[\s\S]*?\.(?:post|put|patch|delete|start|new|request|post_form)\b/.test(t))return 'Net::HTTP・socket';
  if(kind==='perl'&&/\b(?:LWP|HTTP::Tiny|IO::Socket|Net::SMTP)\b/.test(t)&&/->\s*(?:post|put|patch|delete|request|post_form|send|connect)\b|\bIO::Socket|\bNet::SMTP/.test(t))return 'LWP・socket';
  if(kind==='php'&&/\b(?:fsockopen|stream_socket_client|curl_exec|curl_multi_exec|mail|socket_connect)\s*\(/.test(t))return 'curl・socket';
  return null;
 }
 const w=(y,v)=>toks[y]?.k==='w'&&(v===undefined||toks[y].v===v),p=(y,v)=>toks[y]?.k==='p'&&toks[y].v===v;
 // the names that hold a network module or one of its attributes: name -> dotted path
 const names=new Map(),skip=new Set();
 const modOf=m=>{m=m.replace(/^node:/,'');const top=m.split(/[./]/)[0];return py?(NET_PY_MODULES.test(top)?m:null):(NET_JS_MODULES.test(m)?m:null);};
 for(let x=0;x<toks.length;x++){
  if(py&&w(x,'import')&&!w(x-1)){
   // import a.b as c, d (the statement up to a line end or ;)
   for(let y=x+1;y<toks.length&&toks[y].k!=='nl'&&!p(y,';');){
    let m=toks[y].v,z=y+1;while(p(z,'.')&&w(z+1)){m+='.'+toks[z+1].v;z+=2;}
    const mod=modOf(m);
    if(w(z,'as')&&w(z+1)){if(mod)names.set(toks[z+1].v,mod);z+=2;}else if(mod)names.set(m.split('.')[0],m.split('.')[0]);
    for(let i=y;i<z;i++)skip.add(i);
    if(!p(z,','))break;
    y=z+1;
   }
  }
  if(py&&w(x,'from')&&w(x+1)){
   let m=toks[x+1].v,z=x+2;while(p(z,'.')&&w(z+1)){m+='.'+toks[z+1].v;z+=2;}
   const mod=modOf(m);
   if(!w(z,'import'))continue;
   // CodeRabbit: every name of a network module (from requests import *): its uses are not read
   if(mod&&p(z+1,'*'))return `${mod}.*`;
   for(let y=z+1;y<toks.length&&toks[y].k!=='nl'&&!p(y,';');y++){
    skip.add(y);
    if(!w(y)||w(y,'as'))continue;
    if(w(y+1,'as')&&w(y+2)){if(mod)names.set(toks[y+2].v,`${mod}.${toks[y].v}`);skip.add(y+2);y+=2;}
    else if(mod)names.set(toks[y].v,`${mod}.${toks[y].v}`);
   }
  }
  if(js&&(w(x,'require')||w(x,'import'))&&p(x+1,'(')&&toks[x+2]?.k==='str'&&p(x+3,')')){
   const mod=modOf(toks[x+2].body);
   if(!mod)continue;
   let z=x-1;if(w(z,'await'))z--;
   if(p(z,'=')&&w(z-1)){names.set(toks[z-1].v,mod);skip.add(z-1);continue;}
   if(p(z,'=')&&p(z-1,'}')){
    // const {get, request: r}=require('https')
    let y=z-2;while(y>=0&&!p(y,'{'))y--;
    for(let i=y+1;i<z-1;i++){skip.add(i);if(w(i)&&p(i+1,':')&&w(i+2)){names.set(toks[i+2].v,`${mod}.${toks[i].v}`);i+=2;}else if(w(i))names.set(toks[i].v,`${mod}.${toks[i].v}`);}
    continue;
   }
   // require('https').get(…) is read as a use of the module
   names.set(`\0${x}`,mod);
  }
  if(js&&w(x,'import')&&!p(x+1,'(')){
   let y=x+1;while(y<toks.length&&!w(y,'from')&&toks[y].k!=='str'&&y-x<64)y++;
   const mod=w(y,'from')&&toks[y+1]?.k==='str'?modOf(toks[y+1].body):null;
   for(let i=x+1;i<y;i++){
    skip.add(i);
    if(!mod||!w(i))continue;
    if(w(i,'as')||w(i,'from'))continue;
    if(p(i-1,'*')||w(i-1,'as')&&p(i-2,'*'))continue;
    if(w(i+1,'as')&&w(i+2)){const inner=p(i-1,'{')||p(i-1,',');names.set(toks[i+2].v,inner&&toks[i].v!=='default'?`${mod}.${toks[i].v}`:mod);i+=2;continue;}
    const braced=toks.slice(x+1,i).some(a=>a.v==='{')&&!toks.slice(x+1,i).some(a=>a.v==='}');
    names.set(toks[i].v,braced?`${mod}.${toks[i].v}`:mod);
   }
   if(mod&&p(x+1,'*')&&w(x+2,'as')&&w(x+3))names.set(toks[x+3].v,mod);
  }
 }
 if(js)for(let x=0;x<toks.length;x++)if(w(x)&&NET_JS_GLOBALS.test(toks[x].v)&&!p(x-1,'.')&&!names.has(toks[x].v))names.set(toks[x].v,toks[x].v==='navigator'?'navigator':toks[x].v);
 if(!names.size)return null;
 // the arguments of the call whose ( is toks[o]: [start, end) of each, at depth 0
 const argsOf=o=>{const e=callEnd(toks,o);if(e<0)return null;const out=[];let d=0,s=o+1;for(let y=o+1;y<e;y++){const v=toks[y].v;if(v==='('||v==='['||v==='{')d++;else if(v===')'||v===']'||v==='}')d--;else if(v===','&&!d){out.push([s,y]);s=y+1;}}if(s<e)out.push([s,e]);return {e,args:out.filter(([a,b])=>b>a&&!(b===a+1&&toks[a].k==='nl'))};};
 const one=([a,b])=>b===a+1?toks[a]:null;
 const isNone=r=>{const a=one(r);return a?.k==='w'&&/^(?:None|null|undefined)$/.test(a.v);};
 const getLit=r=>{const a=one(r);return a&&plainStr(toks,r[0])&&READ_METHOD.test(a.body);};
 const kwOf=r=>py&&w(r[0])&&p(r[0]+1,'=')&&!p(r[0]+2,'=')?toks[r[0]].v:null;
 const star=r=>p(r[0],'*');
 // python's keywords: no data, a method only GET or HEAD
 const readKw=(as,from=0)=>{
  for(const r of as.slice(from)){
   if(star(r))return 'unread';
   const k=kwOf(r);
   if(k&&/^(?:data|json|files|body|form|content|fields)$/.test(k)&&!isNone([r[0]+2,r[1]]))return 'write';
   if(k==='method'&&!getLit([r[0]+2,r[1]]))return 'write';
  }
  return 'read';
 };
 // an object literal of options: its keys plain names or strings; no body or data; a method only GET or HEAD
 const objRead=r=>{
  if(!p(r[0],'{')||callEnd(toks,r[0])!==r[1]-1)return 'unread';
  let d=0,key=true;
  for(let i=r[0]+1;i<r[1]-1;i++){
   const a=toks[i];
   if(a.k==='nl')continue;
   if(key&&d===0){
    const name=a.k==='w'?a.v:litStr(a)?a.body:null;
    if(name===null||!p(i+1,':'))return 'unread';
    let e=i+2,dd=0;for(;e<r[1]-1;e++){const v=toks[e].v;if(v==='('||v==='['||v==='{')dd++;else if(v===')'||v===']'||v==='}')dd--;else if(v===','&&!dd)break;}
    if(/^(?:body|data|json|form|files)$/.test(name)&&!isNone([i+2,e]))return 'write';
    if(name==='method'&&!getLit([i+2,e]))return 'write';
    i=e-1;key=false;continue;
   }
   if(a.v===','&&d===0)key=true;
  }
  return 'read';
 };
 const rule=(how,o)=>{
  const c=argsOf(o);
  if(!c)return {v:'unread'};
  const as=c.args,e=c.e;
  if(how==='ok')return {v:'ok',e};
  if(how.startsWith('obj:'))return {v:how,e};
  if(how==='readKw')return {v:readKw(as),e};
  if(how==='firstGet'){if(!as.length||!getLit(as[0]))return {v:as.length&&one(as[0])&&plainStr(toks,as[0][0])?'write':'unread',e};return {v:readKw(as,1),e};}
  if(how==='connRequest'){if(!as.length||!getLit(as[0]))return {v:'write',e};return {v:as.length>2&&!isNone(as[2])||readKw(as,1)!=='read'?'write':'read',e};}
  if(how==='urlopen'){const pos=as.filter(r=>!kwOf(r));if(pos.length>1&&!isNone(pos[1]))return {v:'write',e};return {v:readKw(as),e};}
  // (CodeRabbit: Request(url, data, headers, origin_req_host, unverifiable, method): the sixth is the method)
  if(how==='request'){const pos=as.filter(r=>!kwOf(r));if(pos.length>1&&!isNone(pos[1]))return {v:'write',e};if(pos.length>5&&!isNone(pos[5])&&!getLit(pos[5]))return {v:'write',e};return {v:readKw(as),e};}
  if(how==='noArgs')return {v:as.length===0||as.length===1&&isNone(as[0])?'ok':'write',e};
  if(how==='fetch'){if(as.length<=1)return {v:'read',e};return {v:as.length>2?'unread':objRead(as[1]),e};}
  if(how==='axios'){if(!as.length)return {v:'unread',e};if(p(as[0][0],'{'))return {v:as.length>1?'unread':objRead(as[0]),e};return {v:as.length<2?'read':as.length>2?'unread':objRead(as[1]),e};}
  if(how==='urlCfg'){if(as.length<=1)return {v:'read',e};return {v:as.length>2?'unread':objRead(as[1]),e};}
  if(how==='httpGet'||how==='httpRequest'){
   // (url[, options][, callback]) or (options[, callback]): the options written as an object; http.request's result is
   // a request whose write and end with data send a body
   for(const r of as){
    if(one(r)&&plainStr(toks,r[0]))continue;
    if(p(r[0],'{')){const v=objRead(r);if(v!=='read')return {v,e};continue;}
    if(w(r[0],'function')||as.indexOf(r)===as.length-1&&toks.slice(r[0],r[1]).some(a=>a.v==='>'&&toks[toks.indexOf(a)-1]?.v==='='))continue;
    if(w(r[0],'new')&&w(r[0]+1,'URL'))continue;
    return {v:'unread',e};
   }
   return {v:how==='httpRequest'?'obj:req':'read',e};
  }
  return {v:'unread',e};
 };
 const how=full=>{for(const [re,h] of NET_CALLS)if(re.test(full))return h;return null;};
 const objs=new Map();
 // a use from toks[x] (a name that holds a module, an object or a module's attribute): its verdict
 const use=(x,start)=>{
  let full=start,y=x+1,last=null;
  for(let n=0;n<16;n++){
   if(p(y,'.')&&w(y+1)){full+='.'+toks[y+1].v;y+=2;continue;}
   if(p(y,'(')){
    const h=how(full);
    if(!h)return {v:'unread',full};
    const r=rule(h,y);
    if(r.v==='write'||r.v==='unread')return {v:r.v,full};
    if(r.v.startsWith('obj:')){full=r.v.slice(4);last=full;y=r.e+1;continue;}
    // a read's result (requests.get(u).json()) holds no network module
    return {v:r.v,full,obj:null};
   }
   if(p(y,'['))return {v:'unread',full};
   break;
  }
  if(last&&full===last)return {v:'ok',full,obj:last};
  const h=how(full);
  // a module, object or function named without a call (passed, held in another name) is not read
  return h==='ok'?{v:'ok',full}:{v:'unread',full};
 };
 const target=x=>{let z=x-1;if(w(z,'new'))z--;if(w(z,'await'))z--;return p(z,'=')&&!p(z-1,'=')&&!p(z+1,'=')&&w(z-1)&&!p(z-2,'.')?toks[z-1].v:null;};
 for(let pass=0;pass<2;pass++){
  for(let x=0;x<toks.length;x++){
   if(skip.has(x))continue;
   let start=null;
   if(names.has(`\0${x}`)){start=names.get(`\0${x}`);x+=3;}
   else if(w(x)&&!p(x-1,'.')&&(names.has(toks[x].v)||objs.has(toks[x].v)))start=names.get(toks[x].v)??objs.get(toks[x].v);
   if(start===null)continue;
   // the name assigned (a definition of it, def get(): …, a key get: …) is not a use
   if(p(x+1,'=')&&!p(x+2,'=')||p(x+1,':')&&js||w(x-1,'def')||w(x-1,'function'))continue;
   const r=use(x,start);
   if(r.obj){const tg=target(x);if(tg)objs.set(tg,r.obj);else if(py){const e=toks.findIndex((a,i)=>i>x&&a.k==='w'&&a.v==='as');if(e>0&&w(e+1)&&toks.slice(x,e).every(a=>a.k!=='nl'))objs.set(toks[e+1].v,r.obj);}}
   if(pass===1&&(r.v==='write'||r.v==='unread'))return r.full;
  }
 }
 return null;
}
// The literal paths of the recursive deletes in the code: python's shutil.rmtree('p'); node's rmSync, rm, rmdirSync and
// rmdir with recursive (fs.rmSync('p',{recursive:true})). A path that is not a literal is given as null (and
// the code asks: a computed path is not known to be inside the work place). A process's delete is runsCode's.
// CodeRabbit (two tiers): a delete function used other than by a call or a plain import (from shutil import rmtree as
// rm, f=shutil.rmtree, map(rmtree,ps), {rmSync: del}) is not followed: null; options not read as a literal object
// whose recursive is false or absent (a value, a spread, a quoted key, recursive:flag) are taken as recursive
const DELETE_FNS=/^(?:rmtree|rmSync|rm|rmdirSync|rmdir)$/;
function deleteOptions(toks,o,e){
 // the arguments after the first, at depth 0 of the call: none is not recursive
 let d=0,y=o+1;
 for(;y<e;y++){const v=toks[y].v;if(v==='('||v==='['||v==='{')d++;else if(v===')'||v===']'||v==='}')d--;else if(d===0&&v===',')break;}
 if(y>=e||y+1>=e)return false;
 const a=y+1;
 if(toks[a].v!=='{')return true;
 const c=callEnd(toks,a);
 if(c<0||c+1!==e&&toks[c+1]?.v!==','&&toks[c+1]?.v!==')')return true;
 let rec=false;d=0;
 for(let z=a+1;z<c;z++){
  const v=toks[z].v;
  // (CodeRabbit: a computed key, {['recursive']: true}, is not known: recursive)
  if(v==='['&&!d&&(()=>{let q=z-1;while(toks[q]?.k==='nl')q--;return toks[q]?.v==='{'||toks[q]?.v===',';})())return true;
  if(v==='('||v==='['||v==='{'){d++;continue;}
  if(v===')'||v===']'||v==='}'){d--;continue;}
  if(d)continue;
  if(v==='...'||v==='.')return true;
  const key=toks[z].k==='w'?v:litStr(toks[z])?toks[z].body:null;
  if(key!=='recursive')continue;
  if(toks[z+1]?.v!==':')return true;
  const val=toks[z+2];
  if(val?.v==='false'&&(toks[z+3]?.v===','||z+3===c)){rec=false;continue;}
  rec=true;
 }
 return rec;
}
function recursiveDeletes(kind,toks){
 const out=[],js=JS_KINDS.has(kind);
 for(let x=0;x<toks.length;x++){
  const a=toks[x];
  if(a.k!=='w'||!DELETE_FNS.test(a.v))continue;
  if(!(kind==='python'&&a.v==='rmtree'||js))continue;
  if(toks[x+1]?.v!=='('){
   // JS rm and rmdir are common words: a reference only after a dot or renamed in an import or a destructuring
   const renamed=toks[x+1]?.v==='as'||toks[x+1]?.v===':'&&toks[x-1]?.v!=='?';
   if(js&&/^(?:rm|rmdir)$/.test(a.v)&&toks[x-1]?.v!=='.'&&!renamed)continue;
   // a plain import of the name (from shutil import rmtree; const {rmSync}=require('fs')): its calls are read above
   if(!renamed&&/^(?:import|,|\{)$/.test(toks[x-1]?.v??'')&&(!toks[x+1]||toks[x+1].k==='nl'||/^(?:,|\}|;)$/.test(toks[x+1].v))){
    let y=x-1;while(y>=0&&toks[y].k!=='nl'&&toks[y].v!==';')y--;
    let z=x+1;while(z<toks.length&&toks[z].k!=='nl'&&toks[z].v!==';')z++;
    const stmt=toks.slice(y+1,z);
    if(stmt.some(b=>b.k==='w'&&(b.v==='import'||b.v==='require')))continue;
   }
   out.push(null);
   continue;
  }
  const e=callEnd(toks,x+1);
  if(e<0){out.push(null);continue;}
  const recursive=kind==='python'||deleteOptions(toks,x+1,e);
  if(!recursive)continue;
  // #2708 (CodeRabbit, two tiers): literals joined by + are one path ('/tmp/' + 'build'); a path that is not wholly
  // literal (a value, a literal joined to a value) is not known: null (the caller asks)
  let y=x+2,body=null;
  if(plainStr(toks,y)){body=toks[y].body;y++;while(toks[y]?.v==='+'&&plainStr(toks,y+1)){body+=toks[y+1].body;y+=2;}}
  out.push(body!==null&&(toks[y]?.v===','||y===e)?body:null);
 }
 return out;
}
const ENV_READ=/\bprocess\.env\b|\bos\.(?:environ|getenv)\b|\bgetenv\b|\bENV\s*\[|\$ENV\s*\{|\b(?:Deno|Bun)\.env\b|\bSys\.getenv\b/;
function runText(r,t,bound,ctx,what,written=false){
 if(r.loaded&&/^(?:g?sed|[gmn]?awk)$/.test(r.n)){
  for(const c of scriptCommands(r.n,{value:t})){
   const op=nestedOperation(c,{cwd:ctx.cwd,dir:r.dir??null},bound);
   if(op)return op;
  }
  return null;
 }
 if(r.kind!=='interp'){
  const call={cwd:ctx.cwd,dir:r.dir??null,scope:r.scope};
  const d=checkExternal(t,call,1,bound);
  if(d===CUT)return limitedOperation(t,bound,{cut:true,ctx:call})??CUT;
  if(d)return d;
 }else{
  const x=codeSinks(r.n,t,bound,r.dir,0,r.args,true,written?r.at:null);
  if(x)return UNKNOWN_CODE(`${what}を ${r.n} が実行し、そのcodeが${x}`);
  if(signs(t,bound)){
   const risk=bound.loaders?.length?writeRisk(r.n,t,typeof r.dir==='string'?r.dir:bound.cwd0):0;
   if(bound.nonData?.some(s=>s!==r.at)||risk&&bound.loaders.some(l=>l.seq!==r.at&&risk>=l.need))
    unsure(bound,UNKNOWN_CODE(`${what}を ${r.n} が実行し、そのcodeが一覧の操作を名指し、同じBash commandの他のcommandがcodeの書いたfileを実行・読込みし得る`));
  }
 }
 if(r.kind!=='shell'&&runsCode(r.n,t)){
  if(written&&evaluatesFetch(r.n,[],t))bound.fetchedCode=true;
  const u=UNKNOWN_CODE(`${what}を ${r.n} が実行し、そのcodeが字句の定数でないcode・processを評価・起動し得る`);
  // A script written in this command is runtime-code. For a file on disk the runtime value is unread.
  if(written)evaluates(bound,u);else unsure(bound,u);
 }
 // #2708: a module loaded by a value is local code (loadsByValue), as a script run by its path; with a value from the
 // input (xargs, find, parallel, a standard input from outside) or the environment it is runtime-code (#2686)
 else if(r.kind!=='shell'&&written&&loadsByValue(r.n,t)&&(r.outsideInput||ENV_READ.test(t)))evaluates(bound,UNKNOWN_CODE(`${what}を ${r.n} が実行し、そのcodeが字句の定数でないcode・processを評価・起動し得る`));
 return null;
}
// #2548 (A1): the text of a script file that the Bash command runs by a literal path (bash deploy.sh, python3 s.py,
// source ./env.sh, ./run.sh), resolved where the command runs (an absolute path, ~/, or relative to a known directory),
// at most SCRIPT_FILES files of at most SCRIPT_BYTES each, paid for from the text bound. null: not read (not there, a
// directory, a binary with a NUL in its start, or a relative path where the directory is not known: as before, it is
// not read); UNREADABLE: a file that is there and cannot be read whole (too large, no permission, not a regular file).
const SCRIPT_FILES=8,SCRIPT_BYTES=1<<18,INTERP_BYTES=1<<22,UNREADABLE={};
const TOUCHED_SCRIPT='実行するscript fileを、同じBash commandの中で先に、書庫の展開・作業treeを変えるgit・directoryへのcopy・一覧の操作を名指すinterpreterのcode等が書き換え得る';
const TOUCHED_COPY=UNKNOWN_CODE('同じBash commandの中で、実行するscript fileへcopy・移動・linkし得る');
const UNREADABLE_SCRIPT='実行するscript fileを読み切れないcommand（大きすぎる・数が読む上限（8個）を超える・読む権限が無い・通常のfileでない）';
// #2565: a script file run by a relative path where the directory is not known (after cd "$D", cd -, a function that may
// move, a cd to a directory that is not there; also where the hook input has no cwd), or by ~/ where HOME is not known: where it is, and so its code, is not known
const LOST_PLACE={},OVER_BOUND={},LOST_SCRIPT='実行するscript fileの場所が決まらないcommand（変数・コマンド置換（`$PWD`・`"$(git rev-parse --show-toplevel)"`を除く）・`cd -`で決まるdirectoryや、hookの時点で無いdirectory（同じcommandのmkdirで作るものを含む）への`cd`、読めないか`cd`し得るfileの`source`・`.`、`cd`し得る関数・`trap`の後の相対path、hookの実行場所が分からないときの相対path、HOMEの無い`~/`・`cd ~`）';
// #2548 (review H1): the local files that the words of a Bash command with code not read name (its literal words, also
// those of its quotes and nested code; the value after = of an option), resolved in the directory of the hook and in the
// literal directories after cd, pushd and -C: their texts (null: none), or UNREADABLE when a file that is there cannot be
// read whole, when more than OPERAND_FILES files or OPERAND_WORDS words are named, or when the directory of the hook is
// not known. A path that is not there, a directory and a binary are not read.
const OPERAND_FILES=256,OPERAND_WORDS=1024,OPERAND_DIRS=8,OPERAND_BYTES=1<<26,CHUNK=1<<20,OVERLAP=256;
function operandFiles(command,bound,cwd,ctx){
 const texts=[],b={left:READ_LIMIT,text:TEXT_TIMES*command.length+TEXT_BASE};
 // #2565: past a bound of the files named the files after it are not read: passed as not read (#2681), asked with a sign
 const over=()=>{bound.fileLimit=true;return UNREADABLE;};
 if(!readTexts(command,b,texts))return UNREADABLE;
 const words=new Set(),dirs=new Set(cwd?[cwd]:[]);let lost=false,top=false;
 // #2565 (review 009 M2, 010 L1): the places that cdTarget knows (knownOperand, with the same rules: pwdKnown, topKnown,
 // checkoutTop) are known here too: cd "$PWD" stays among the
 // directories looked in already, cd "$(git rev-parse --show-toplevel)" adds the tops of their checkouts. Where the
 // Bash command or the environment may change them (PWD, IFS, GIT_), they are not known, as before.
 const whole=bound.top??command,pwdIs=pwdKnown(whole),topIs=topKnown(bound,whole);
 const quotedOnly=/\bIFS\b/.test(whole);
 const known=t=>t.replace(/((?:^|[\s;&|(])(?:cd|pushd)\s+)("?)(\$PWD|\$\{PWD\}|\$\(git rev-parse --show-toplevel\))\2(?=[\s;&|)]|$)/g,(m,pre,q,x)=>{
  if(!q&&quotedOnly)return m;
  if(x.startsWith('$(')){if(!topIs)return m;top=true;return `${pre}\u0000`;}
  return pwdIs?`${pre}\u0000`:m;
 });
 for(const t0 of texts){
  const t=known(t0),ws=t.split(OPERAND_SPLIT);
  for(let i=0;i<ws.length;i++){
   let w=ws[i];
   if(w==='\u0000')continue;
   // review 004 M1: a directory that is not a literal (cd "$D", cd, cd -): the files named may be there
   // (review 009 M2: a text of one word is a word of a text read already, as readTexts gives them: cd there is not a cd
   // without an operand)
   if(/^(?:cd|pushd)$/.test(w)&&ws.length>1&&ws[i+1]!=='\u0000'&&(!ws[i+1]||ws[i+1]==='-'||/[$*?[{]/.test(ws[i+1])))lost=true;
   // #2565: cd ~ and cd ~/… are in HOME (bases); without HOME, and for ~user, ~+ and ~-, the directory is not known
   if(/^(?:cd|pushd)$/.test(w)&&ws[i+1]?.startsWith('~')&&(!bound.home||!/^~(?:\/|$)/.test(ws[i+1])))lost=true;
   if(/^(?:cd|pushd|-C)$/.test(w)&&ws[i+1]&&ws[i+1]!=='\u0000'&&!/[$*?[{]/.test(ws[i+1])){dirs.add(ws[i+1]);if(dirs.size>OPERAND_DIRS)return over();}
   if(w.startsWith('-')){const e=w.indexOf('=');if(e<0)continue;w=w.slice(e+1);}
   if(!w||w==='.'||w==='..'||/[$*?[{\\]|:\/\/|^\d+$/.test(w))continue;
   // a ~/ path where HOME is not known cannot be found: it asks where a place reads it as code (review 004 M1, L1)
   if(w.startsWith('~/')&&!bound.home){if(bound.codeWords?.has(w))return UNREADABLE;continue;}
   words.add(w);
   if(words.size>OPERAND_WORDS)return over();
  }
 }
 // review 005 L1: where the directory is not known, only a file that a place reads as code asks (cd "$D" && sed -i … f
 // passes: a data file there is not read)
 if(!cwd||lost){for(const w of words)if(bound.codeWords?.has(w))return UNREADABLE;}
 const bases=[...dirs].map(d=>d==='~'&&bound.home?bound.home:d.startsWith('~/')&&bound.home?P.join(bound.home,d.slice(2)):d).filter(d=>!d.startsWith('~')).map(d=>P.isAbsolute(d)?d:cwd?P.join(cwd,d):null).filter(Boolean);
 if(top){
  // (the top of the checkout of each place looked in: the shell may be in any of them there)
  for(const b of [...bases]){const root=checkoutTop(b);if(root!==null&&!bases.includes(root))bases.push(root);}
  if(bases.length>OPERAND_DIRS*2)return over();
 }
 // review 006 M1 (A before B): a file that cannot be read does not stop the others being read for a sign (cat big.sh
 // deploy.sh | sh asks as cat deploy.sh big.sh | sh does); the hits say that one was not read (unreadable)
 const hits=new Set(),read=new Set(bound.scriptPaths??[]),state={files:0,bytes:0};
 for(const w of words){
  const ps=w.startsWith('~/')?[P.join(bound.home,w.slice(2))]:P.isAbsolute(w)?[w]:bases.map(d=>P.join(d,w));
  for(const p0 of ps){
   const p=P.normalize(p0);
   // review 004 M2, 005 M3: a file that a place reads as code, or that no place reads as data (recordData), may be code
   // (its lines run by awk's system($0), xargs sh -c, a shell fed by tr or sed): it is read as a shell's script is (bash f)
   const place=placeOf(bound,w);
   // an interpreter's code only (and data): read by launchLiterals (decision 1), not as a shell's
   if(place==='interp')continue;
   if(place==='code'){
    if(read.has(p))continue;
    const t=codeFile(p,bound,read);
    if(t===UNREADABLE){hits.unreadable=true;continue;}
    if(t===OVER_BOUND){hits.unreadable=true;bound.fileLimit=true;continue;}
    if(t!==null){
     (bound.scriptTexts??=[]).push(t);
     // Preserve literal shell pipelines in code sent to a shell (e.g. via
     // tr | sh). A wrapper can also name an interpreter's script as an operand.
     // Its text is not a shell program and must not supply a fetch that way.
     const file={path:p,dir:P.dirname(p)};
     const run=shebangRun(file,t);
     const d=run.kind==='interp'?launchLiterals(run,t,{cwd:ctx?.cwd??cwd}):
      nestedOperation(t,{cwd:ctx?.cwd??cwd,dir:file.dir},bound);
     if(d)return {listed:d};
    }
    continue;
   }
   const x=scanFile(p,read,state,hits);
   if(x===UNREADABLE||x===OVER_BOUND)hits.unreadable=true;
   if(x===OVER_BOUND)bound.fileLimit=true;
  }
 }
 return hits;
}
// The signs of the list (SIGN_RES, by index: a tool, the two words of each pair; review N4: a network word or a listed
// program alone in a named file is data, not a sign) in a local file named in the Bash command, read in chunks of CHUNK
// bytes (each with the last OVERLAP bytes of the one before), so a large data file (a lock file, a log) is looked at
// whole: null when it is not there, a directory or a binary; UNREADABLE when it cannot be read, or past OPERAND_FILES
// files or OPERAND_BYTES bytes read (review N6: counted as read, so a file that grows is not read past the bound).
let SIGN_RES;
function scanFile(p,read,state,hits){
 if(/^\/(?:dev|proc)\//.test(p)||read.has(p))return null;
 read.add(p);
 // past the bound, no more is read (the files after it are not looked at: they are not read)
 if(state.files>=OPERAND_FILES||state.bytes>=OPERAND_BYTES)return OVER_BOUND;
 let st;try{st=fs.statSync(p);}catch(e){return e?.code==='ENOENT'||e?.code==='ENOTDIR'?null:UNREADABLE;}
 if(st.isDirectory())return null;
 if(!st.isFile())return UNREADABLE;
 if(++state.files>OPERAND_FILES)return OVER_BOUND;
 let fd;try{fd=fs.openSync(p,'r');}catch{return UNREADABLE;}
 try{
  const buf=Buffer.alloc(Math.min(st.size,CHUNK));let at=0,tail='';
  for(;;){
   const n=fs.readSync(fd,buf,0,buf.length,at);
   if(n<=0)break;
   // review N6: the bytes read count (a file that grows while it is read is not read past the bound)
   if((state.bytes+=n)>OPERAND_BYTES)return OVER_BOUND;
   const part=buf.subarray(0,n);
   if(at===0&&part.subarray(0,8192).includes(0))return null;
   const t=tail+part.toString('utf8');
   (SIGN_RES??=[TOOLS,...SIGN_PAIRS.flat()]).forEach((re,i)=>{if(!hits.has(i)&&re.test(t))hits.add(i);});
   tail=t.slice(-OVERLAP);at+=n;
   if(n<buf.length)break;
  }
 }catch{return UNREADABLE;}
 finally{fs.closeSync(fd);}
 return true;
}
// Whether the signs found (hits: indexes of SIGN_RES) are a sign of the list (a tool, or both words of a pair).
function hitSign(hits){
 if(hits.has(0))return true;
 for(let i=0;i<SIGN_PAIRS.length;i++)if(hits.has(1+2*i)&&hits.has(2+2*i))return true;
 return false;
}
// #2548 (decision 1): the run of a file by its path (./x) as its #! line names it: an interpreter's (node, python3 …),
// else a shell's (no #! line: the shell runs it); a program that is neither is read both ways (exec).
function shebangRun(r,t){
 const m=/^#!\s*(\S+)(?:[ \t]+(\S+))?/.exec(t);
 if(!m)return {...r,kind:'shell',n:'sh'};
 let n=base(m[1]);
 if(n==='env'&&m[2]&&!m[2].startsWith('-'))n=base(m[2]);
 return INTERP.test(n)?{...r,kind:'interp',n}:SHELL.test(n)||OTHER_SHELL.test(n)?{...r,kind:'shell',n}:r;
}
// #2548 (decision 1): a call in an interpreter's script file that starts a process with a literal argument that holds a
// listed operation: the call (a process function or method of PROCESS_CALL; the backquotes, %x and qx of perl, ruby and
// php; zx's and Bun's $`…`), its first argument (a string: shell code; a literal list or tuple: the words), a list after
// a string (execFile('gh', ['release', …])) and the strings that follow the first (system('kubectl', 'apply')). A
// value that is not a literal in a list is a word x; a ${…} in a template is x. Each reading is decided as a Bash command
// (checkExternal), so the listed operations have one definition (kubectl get passes). Text in other strings (a help
// text, a message), a comment, and calls with no literal are not read: the file is local code (うっかりを防ぐ).
const PROCESS_CALL=/\b(?:system|exec\w*|spawn\w*|popen\w*|Popen|check_call|check_output|getoutput|getstatusoutput|shell_exec|passthru|proc_open|pcntl_exec|posix_spawnp?|startfile|create_subprocess_(?:exec|shell)|readpipe|run|call|Command|capture2e?|capture3|pipeline\w*)\b/g;
// the names of other uses too (run, call …): a call only as a method of a process module (subprocess.run, sp.call with
// import subprocess as sp, Open3.capture2, new Deno.Command) or as a name imported from one (from subprocess import run)
const PROCESS_GENERIC=/^(?:run|call|Command|capture2e?|capture3|pipeline\w*)$/;
const BACKQUOTE_KINDS=new Set(['perl','ruby','irb','php']);
function launchLiterals(r,t,ctx){
 for(const c of literalLaunches(interpKind(r.n),t)){
  const d=nestedOperation(c,{cwd:ctx.cwd,dir:r.dir??null});
  if(d)return UNKNOWN_CODE(`script file ${r.path}を ${r.n} が実行し、そのprocessを起動する呼出しの字句の引数が一覧の操作（${d}）を起動する`);
 }
 return null;
}
// #2708: the readings (Bash commands) of the calls in code of the kind that start a process with literal arguments (as
// launchLiterals reads them; a value that is not a literal in a list is the word x), at most LAUNCH_READINGS
function literalLaunches(kind,t,spans){
 const readings=[];
 const quote=w=>w===null?'x':`'${w.replace(/'/g,`'\\''`)}'`;
 // a string literal at t[i] (its quote): [body, end] (null: not a string); a ${…} or #{…} in it is x
 const str=i=>{
  const q=t[i];if(q!=='"'&&q!=="'"&&q!=='`')return null;
  // CodeRabbit: python's triple quotes are one string ("""terraform apply""")
  if(kind==='python'&&t.startsWith(q.repeat(3),i)){const e=t.indexOf(q.repeat(3),i+3);return e<0?null:[t.slice(i+3,e).replace(/\\(.)/g,'$1'),e+3];}
  let j=i+1,b='';
  for(;j<t.length&&t[j]!==q;j++){
   if(t[j]==='\\'){
    // Decode literal hex escapes in a process argument, leaving raw Python strings alone.
    if((kind==='python'&&!/[rR]/.test(t[i-1]??'')||JS_KINDS.has(kind))&&/^\\x[\da-fA-F]{2}/.test(t.slice(j,j+4))){
     b+=unescaped(t.slice(j,j+4));j+=3;continue;
    }
    b+=t[j+1]??'';j++;continue;
   }
   if((t[j]==='$'||t[j]==='#')&&t[j+1]==='{'&&q!=="'"){const e=t.indexOf('}',j);if(e<0)return null;b+='x';j=e;continue;}
   b+=t[j];
  }
  return j<t.length?[b,j+1]:null;
 };
 const space=i=>{while(i<t.length&&/[ \t\r\n]/.test(t[i]))i++;return i;};
 // one argument from i: {s} a string (literals joined by + or .), {l} a list of words, or {o} anything else; and its end
 const arg=i=>{
  i=space(i);
  if(t[i]==='['||t[i]==='('&&kind!=='node'){
   const close=t[i]==='['?']':')',ws=[];let j=space(i+1);
   for(let n=0;j<t.length&&t[j]!==close&&n<LAUNCH_WORDS;n++){
    const x=str(j);
    if(x){ws.push(x[0]);j=space(x[1]);}
    else{let d=0;for(;j<t.length&&j-i<LAUNCH_SPAN;j++){if('([{'.includes(t[j]))d++;else if(')]}'.includes(t[j])){if(!d)break;d--;}else if(t[j]===','&&!d)break;}ws.push(null);}
    j=space(j);if(t[j]===',')j=space(j+1);
   }
   return t[j]===close?{l:ws,end:j+1}:{o:true,end:j};
  }
  let s=null,j=i;
  // r'…', b"…" (python), a string; joined by + or .
  for(;;){
   if(/[rRbBuU]/.test(t[j]??'')&&/['"]/.test(t[j+1]??''))j++;
   const x=str(j);if(!x)break;
   s=(s??'')+x[0];j=space(x[1]);
   if((t[j]==='+'||t[j]==='.')&&t[j+1]!=='.'){j=space(j+1);continue;}
   break;
  }
  return s!==null&&/^[,)\n;]|^$/.test(t[j]??'')?{s,end:j}:{o:true,end:j};
 };
 // the bodies of the strings of a call from i to its closing parenthesis (paren) or to the end of its statement (a ; or
 // a line end outside brackets), at most LAUNCH_WORDS of them within LAUNCH_SPAN characters. The value of a keyword or
 // an option (encoding='utf8', {stdio: ['ignore', 'pipe']}: a string after = or :, or in an object) is not a word of the
 // command; a block that opens the arguments (perl's indirect object system { 'prog' } …) holds the program.
 const callStrings=(i,paren)=>{
  const out=[],open=[];let prev='',first=true,value=false;
  for(let j=i;j<t.length&&j-i<LAUNCH_SPAN&&out.length<LAUNCH_WORDS;){
   const c=t[j];
   if(c==='"'||c==="'"||c==='`'){const x=str(j);if(!x)break;if(value&&!out.length)return [];if(prev!=='='&&prev!==':'&&!open.includes('o'))out.push(x[0]);prev='s';first=false;j=x[1];continue;}
   if(/[ \t\r\n]/.test(c)&&!(c==='\n'&&!paren&&!open.length)){j++;continue;}
   // a value before the first string (spawnSync(process.execPath, ['-e', …])) is the program: the strings are not the command;
   // #2708 (CodeRabbit): os.spawn*'s mode (os.P_WAIT) is not one
   if(!out.length&&/[A-Za-z_]/.test(c)&&!/[\w$.]/.test(t[j-1]??'')){const id=/^(?:os\.)?P_(?:WAIT|NOWAIT|NOWAITO|DETACH|OVERLAY)\b/.exec(t.slice(j,j+20))?.[0];if(id){j+=id.length;prev='x';first=false;continue;}}
   if(!out.length&&/[A-Za-z_$]/.test(c)&&!(/[rRbBuUfF]/.test(c)&&/['"]/.test(t[j+1]??'')))value=true;
   if(c==='{')open.push(first?'b':'o');else if(c==='('||c==='[')open.push(c);
   else if(')]}'.includes(c)){if(!open.length){if(paren)break;}else open.pop();}
   else if(!paren&&!open.length&&(c===';'||c==='\n'))break;
   prev=c;first=false;j++;
  }
  return out;
 };
 const code=codeMask(t,kind);
 const aliases=[...t.matchAll(/\bimport\s+subprocess\s+as\s+(\w+)/g)].map(m=>m[1]);
 const procObject=new RegExp(`\\b(?:subprocess|Open3|Deno|${aliases.join('|')||'subprocess'})\\s*\\.\\s*$`);
 const imported=new Set([...t.matchAll(/\bfrom\s+subprocess\s+import\s+([\w, ()]+)/g)].flatMap(m=>m[1].split(/[\s,()]+/)).filter(Boolean));
 for(const m of t.matchAll(PROCESS_CALL)){
  if(readings.length>LAUNCH_READINGS)break;
  // a call written in a string or a comment (a command in a test, an example in a comment) is text, not a call
  if(code[m.index]!==1)continue;
  const before=t.slice(Math.max(0,m.index-24),m.index);
  if(PROCESS_GENERIC.test(m[0])&&!(procObject.test(before)||imported.has(m[0])))continue;
  // execSync names a process launch even without its import. A RegExp's exec does not.
  if(JS_KINDS.has(kind)&&/^(?:exec|spawn)/.test(m[0])&&!(m[0]==='execSync'&&!/\.\s*$/.test(before))&&!PROC_MODULE.test(t))continue;
  let i=space(m.index+m[0].length);
  const paren=t[i]==='(';
  // perl, ruby and php call system and exec without parentheses (system "ls")
  // (perl's indirect object system { 'prog' } 'argv0', …; ruby's system(['prog', 'argv0'], …) too)
  if(!paren&&!(BACKQUOTE_KINDS.has(kind)&&/^(?:system|exec|spawn)$/.test(m[0])&&/['"{[]/.test(t[i]??'')))continue;
  if(paren)i++;
  // review (re-check H1): every string of the call in order is read too, whatever the shape of its arguments (a mode
  // first: os.spawnlp(0, 'terraform', 'terraform', 'apply'); a [prog, argv0] list; an indirect object)
  // (without the new process's name, for the calls below that take one)
  const all=callStrings(i,paren),indirect=t[i-1]!=='('&&t[i]==='{';
  const args=[];
  for(let n=0;n<LAUNCH_WORDS;n++){
   const a=arg(i);args.push(a);i=space(a.end);
   if(t[i]!==',')break;
   i++;
  }
  const [a0,a1]=args;
  // only the calls that take the new process's name (argv0) after the program: python's os.exec*p, os.spawn*, posix_spawn*;
  // perl's indirect object; ruby's [program, argv0] (a list of exactly two strings followed by the arguments:
  // IO.popen(['kubectl', 'get', 'pods']) and subprocess.run(['kubectl', 'get', 'pods']) are not one). The kernel does not
  // run argv0 as a word: for these calls only the readings without it are read (review: os.execvp('kubectl', ['kubectl',
  // 'get', 'pods']) is kubectl get pods; execvp('terraform', ['x', 'apply']) is terraform apply)
  const argv0=ARGV0_CALL.test(m[0])||indirect||kind==='ruby'&&a0?.l?.length===2&&a0.l.every(w=>w!==null)&&args.length>1;
  const drop=ws=>argv0&&ws.length>1?[ws[0],...ws.slice(2)]:ws;
  if(all.length)readings.push(drop(all).map(quote).join(' '));
  if(a0?.s!==undefined)readings.push(a0.s);
  if(a0?.l&&!argv0)readings.push(a0.l.map(quote).join(' '));
  if(a0?.s!==undefined&&a1?.l)readings.push((argv0?[a0.s,...a1.l.slice(1)]:[a0.s,...a1.l]).map(quote).join(' '));
  const strs=[];for(const a of args){if(a.s===undefined)break;strs.push(a.s);}
  if(strs.length>1)readings.push(drop(strs).map(quote).join(' '));
  // writeRisk uses the spans of the launches it has already classified.
  const prog=(all[0]??a0?.s??'').trim().split(/\s+/)[0];
  if(prog)spans?.push([m.index,t[i]===")"?i+1:i,prog]);
 }
 // backquotes and %x(…) of perl, ruby and php, qx; JavaScript's $`…` (zx, Bun)
 if(BACKQUOTE_KINDS.has(kind))for(const m of t.matchAll(/`([^`\n]*)`|%x\(([^)\n]*)\)|\bqx[({]([^)}\n]*)[)}]/g))if(code[m.index]===(m[0][0]==='`'?2:1))readings.push(m[1]??m[2]??m[3]);
 if(JS_KINDS.has(kind))for(const m of t.matchAll(/\$`([^`]*)`/g))if(code[m.index]===1)readings.push(m[1].replace(/\$\{[^}]*\}/g,'x'));
 return readings.slice(0,LAUNCH_READINGS);
}
const LAUNCH_WORDS=64,LAUNCH_SPAN=4096,LAUNCH_READINGS=4096;
// the process calls whose argument vector starts with the new process's name (python's os.execv, os.execlp, os.spawnvp, …)
const ARGV0_CALL=/^(?:exec[lv]p?e?|spawn[lv]p?e?|posix_spawnp?)$/;
// The places of t that are code (1), not in a string or a comment (0); 2 marks the opening backquote of perl, ruby and
// php (a command, not a string). Strings: ' " ` (and the triple quotes of python), comments: // and /* */ (JavaScript,
// php), # (python, ruby, perl, php, R; not $#), and the regular expressions of JavaScript (a / where a value cannot end).
function codeMask(t,kind){
 const m=new Uint8Array(t.length+1),js=JS_KINDS.has(kind),slash=js||kind==='php',hash=!js,bq=BACKQUOTE_KINDS.has(kind);
 let last='';
 for(let i=0;i<t.length;){
  const c=t[i];
  if(slash&&c==='/'&&t[i+1]==='/'||hash&&c==='#'&&t[i-1]!=='$'){while(i<t.length&&t[i]!=='\n')i++;continue;}
  if(slash&&c==='/'&&t[i+1]==='*'){const e=t.indexOf('*/',i+2);i=e<0?t.length:e+2;continue;}
  if(js&&c==='/'&&!/[\w$)\]]\s*(?:\+\+|--)\s*$/.test(t.slice(Math.max(0,i-40),i))&&(last===''||/[(,=:[!&|?{};+\-*%<>~^]/.test(last)||/\b(?:return|typeof|case|in|void|delete|throw|new)$|[\w$\]}]\s+of$/.test(t.slice(Math.max(0,i-40),i).trimEnd()))){
   let j=i+1,cls=false;
   for(;j<t.length&&t[j]!=='\n';j++){if(t[j]==='\\'){j++;continue;}if(t[j]==='[')cls=true;else if(t[j]===']')cls=false;else if(t[j]==='/'&&!cls)break;}
   if(t[j]==='/'){i=j+1;last='x';continue;}
  }
  if(c==='"'||c==="'"||c==='`'){
   const triple=kind==='python'&&t.startsWith(c.repeat(3),i),q=triple?c.repeat(3):c;
   if(bq&&c==='`')m[i]=2;
   let j=i+q.length;
   for(;j<t.length&&!t.startsWith(q,j);j++)if(t[j]==='\\')j++;
   i=j+q.length;last='x';continue;
  }
  m[i]=1;
  if(!/\s/.test(c))last=c;
  i++;
 }
 return m;
}
// A file named that may be code (operandFiles): its text as a shell's script file (null: not there, a directory, a
// binary; UNREADABLE: not read whole, or past SCRIPT_FILES files with those that are run).
function codeFile(p,bound,read){
 if(/^\/(?:dev|proc)\//.test(p))return null;
 let st;try{st=fs.statSync(p);}catch(e){return e?.code==='ENOENT'||e?.code==='ENOTDIR'?null:UNREADABLE;}
 if(st.isDirectory())return null;
 if((bound.scriptFiles=(bound.scriptFiles??0)+1)>SCRIPT_FILES)return OVER_BOUND;
 return localText(p,bound,read);
}
function scriptFile(r,ctx,bound,read){
 let p=r.path;
 // review 004 M1, #2565: a script file whose place is not known (a relative path where the directory is not, ~/ where HOME
 // is not) is code whose text is not known: LOST, whether a shell or an interpreter runs it or cat gives it to one
 if(p.startsWith('~/')){const h=bound.home;if(!h)return LOST_PLACE;p=P.join(h,p.slice(2));}
 else if(!P.isAbsolute(p)){if(typeof r.dir!=='string')return LOST_PLACE;p=P.join(r.dir,p);}
 p=P.normalize(p);
 // the files run are code: operandFiles does not read them again as data (decision 2); an interpreter's file is read
 // again as a shell's where another place gives it to a shell (review 005 M3: operandFiles, placeOf)
 if(r.kind!=='interp')(bound.scriptPaths??=new Set()).add(p);
 r.resolved=p;
 // #2560: r.read: its text was read whole (here, or before by a run of the same kind), so code given as it is read
 const key=`${r.kind==='interp'?'i':'s'}:${p}`;
 if(/^\/(?:dev|proc)\//.test(p)||read.has(p)){if(bound.readText?.has(key))r.read=true;return null;}
 if((bound.scriptFiles=(bound.scriptFiles??0)+1)>SCRIPT_FILES)return UNREADABLE;
 // an interpreter's file is only searched for its process calls (decision 1): a larger file is read (a test file)
 const t=localText(p,bound,read,r.kind==='shell'?SCRIPT_BYTES:INTERP_BYTES);
 if(typeof t==='string'){(bound.readText??=new Set()).add(key);r.read=true;}
 return t;
}
// The text of a local file (null: not there, a directory, a binary, a device, or read already; UNREADABLE: there and
// not read whole), paid for from the text bound.
function localText(p,bound,read,limit=SCRIPT_BYTES){
 if(/^\/(?:dev|proc)\//.test(p)||read.has(p))return null;
 read.add(p);
 // not there (ENOENT, ENOTDIR): nothing runs from it; any other error: not known, so it asks
 let st;try{st=fs.statSync(p);}catch(e){return e?.code==='ENOENT'||e?.code==='ENOTDIR'?null:UNREADABLE;}
 if(st.isDirectory())return null;
 if(!st.isFile())return UNREADABLE;
 // a binary (a NUL in its first bytes) is not a script, whatever its size
 let head;try{const fd=fs.openSync(p,'r');try{head=Buffer.alloc(Math.min(st.size,8192));fs.readSync(fd,head,0,head.length,0);}finally{fs.closeSync(fd);}}catch{return UNREADABLE;}
 if(head.includes(0))return null;
 if(st.size>limit)return UNREADABLE;
 let t;try{t=fs.readFileSync(p,'utf8');}catch{return UNREADABLE;}
 if(t.length>limit)return UNREADABLE;
 // the file pays for its reading as the Bash command does (TEXT_TIMES its length); past the bound it is not read whole
 bound.text=(bound.text??TEXT_BASE)+TEXT_TIMES*t.length;
 if(!spendText(bound,t.length))return UNREADABLE;
 return t;
}
// The commands that close the groups, subshells and loops of a list, by the command (and the word) that opens them: the
// redirections of a closing word (} < f, done <<< "$c") or of the redirections after ) (( sh ) < f). The same frames as
// checkExternal reads (a ) in case ends a pattern; name ( ) is a function).
function closingRedirs(list){
 const out=new Map(),st=[];
 for(let ci=0;ci<list.length;ci++){
  const cmd=list[ci];
  if(cmd.scope==='('){if(list[ci+1]?.scope===')'){ci++;continue;}st.push({kind:'(',key:`${ci}`});continue;}
  if(cmd.scope===')'){
   if(st.at(-1)?.kind!=='(')continue;
   const f=st.pop(),nx=list[ci+1];
   if(nx&&!nx.scope&&!nx.words.length&&nx.start===undefined)out.set(f.key,nx.redirs);
   continue;
  }
  const words=cmd.words.map(word);
  for(let off=0;off<words.length;off++){
   const v=words[off];
   if(CLOSERS.has(v)){const f=st.at(-1);if(f&&OPENERS[f.kind]===v){st.pop();out.set(f.key,cmd.redirs);}continue;}
   if(Object.hasOwn(OPENERS,v)){st.push({kind:v,key:`${ci}:${off}`});if(v==='for'||v==='select'||v==='case')break;continue;}
   if(v==='function'){off++;continue;}
   if(v!=='!'&&v!=='then'&&v!=='else'&&v!=='elif'&&v!=='do')break;
  }
 }
 return out;
}
// #2674: the files that the output of a frame goes to by its closing redirections (} > M, ) >> M, done &> M, } 2> M: a
// command in it may send its output to any descriptor of the frame, review 001 Q1), not a descriptor, a device or a
// process substitution
const frameOuts=(redirs,bound)=>(redirs??[]).filter(r=>fileWrite(r)&&r.target&&!/^[<>]\(/.test(r.target.v)&&!nullSink(bound,r.target.v)).map(r=>r.target.v);
// What the standard input of a frame (a group, a subshell, a loop) gets: from its closing redirections, else from a pipe
// into it (not known), else undefined (from outside it). Text written there is read as not known too (the commands in it
// share the stream).
function frameIn(redirs,pipe){
 const s=redirs?stdinCode({redirs},null):null;
 if(s)return s.file?s:{unknown:s.unknown??'group・loopへのredirectの内容をcodeとして読む'};
 return pipe?{unknown:'pipeの内容をcodeとして読む'}:undefined;
}
/** null, or the description of the first listed operation in a Bash command. ctx: {cwd, dir?}: cwd, the session's
 * directory (absolute or null; git reset --hard elsewhere asks); dir, the directory the command starts in (default
 * cwd; the code that a command runs starts in that command's directory); out (optional, #2186 review M3): receives
 * the directory the code ends in (out.dir; eval runs its code in the shell, so a cd in it moves the commands after it).
 * bound: the bound of the reading left (see reading). */
export function checkExternal(command,ctx,depth=0,bound={left:READ_LIMIT}){
 if(typeof bound.queryReader!=='function'||typeof command!=='string')return checkCode(command,ctx,depth,bound);
 // #2822 (CodeRabbit on 9426dc010): a query file of gh api (-F query=@q.graphql) is read where the code that runs gh
 // runs (the directory of this code: a script run from the Bash command runs where it is called, not where the Bash
 // command starts), with the texts of the Bash command and of every code read down to this one, so a write of the file in
 // any of them, or a cd in any of them (queryFileReader then reads no file), leaves it not read; a relative path where
 // the directory is not known is not read either (a query not read is no sign of a protection write)
 const saved=bound.query,texts=[...(bound.queryTexts??[]),command],dir=ctx?.dir===undefined?ctx?.cwd:ctx.dir;
 let reader;
 bound.query=p=>{try{reader??=bound.queryReader(texts.join('\n'),typeof dir==='string'?dir:null);return typeof reader==='function'?reader(p):null;}catch{return null;}};
 const savedTexts=bound.queryTexts;bound.queryTexts=texts;
 try{return checkCode(command,ctx,depth,bound);}finally{bound.query=saved;bound.queryTexts=savedTexts;}
}
function checkCode(command,ctx,depth,bound){
 if(typeof command!=='string')return null;
 // review 014 H1: the depth of the call that made this bound (a launch or a file judged alone has its own, at depth 1):
 // that call gives the reason of a code that asks surely (bound.sureFirst), as the Bash command's does
 bound.root??=depth;
 // Review M2: the code read below the Bash command (and the npm_config_call values) is paid for by its characters.
 if(depth===0){bound.text??=TEXT_TIMES*command.length+TEXT_BASE;bound.cwd0??=ctx.cwd;}
 else if(!spendText(bound,command.length))return CUT;
 const start=ctx.dir===undefined?ctx.cwd:ctx.dir;let loop=0;
 if(ctx.out){ctx.out.dir=start;ctx.out.moved=false;}
 // #2295 (carried from #2186): a closed stream or a startup variable named only in the arguments of echo or printf is data
 // (liveHolds), in a Bash command of the permitted form whose printed text cannot be run only (printData, src/bash-writes.mjs:
 // inert, bound.plain; re-check H-new: xargs -I may put a printed text into code); any other command is tested in its
 // text, as before #2295. A startup variable is data there only when nothing in the Bash command may read what they print
 // either (noRoute: sealed, no pipe or redirection; zsh's last part of a pipeline may read it into a variable to export).
 if(depth===0){
  const data=printData(command);
  bound.cdpath=/\bcdpath\b/i.test(command);bound.top=command;bound.plain=data?.inert===true;bound.noRoute=data?.sealed===true;
  bound.closed=bound.plain?liveHolds(CLOSES,command,bound,true):CLOSES.test(command);
  // a named pipe made anywhere in the Bash command: a file named by a literal path may be one (unknownCode)
  bound.fifo=/\bmk(?:fifo|nod)\b/.test(command);
  // #2708 (the 008 decision): a Bash command with a listed word may hold signed interpreter code; the commands of the
  // code below it that is not read (echo $(make x), X=$(git status)) still take their places for SIGNED_USE (skippedUse)
  bound.signedTop=hinted(command);
 }
 // rev2186f: a startup variable set in this code (as written; its words after quote removal are tested below)
 if(bound.noRoute?liveHolds(STARTUP_ENV,command,bound):STARTUP_ENV.test(command))bound.startup=true;
 // H2: the functions and aliases defined anywhere in the Bash command: a call of one runs its body, not a data command
 if(/[(]|\b(?:function|alias)\b/.test(command))for(const m of command.matchAll(DEFINES))(bound.fns??=new Set()).add(m[1]??m[2]??m[3]);
 // B: code with npm or npx is read too, so the directory where it runs is known; so is the code of eval that may move
 // the shell (review M3).
 // N3: code read below the Bash command that may write a file (or derive one from a file written from outside) is read
 // too, so the scripts that the Bash command runs are matched against what it wrote (a path is not needed there)
 if(!ctx.scope?.values.size&&!ctx.scope?.exported.size&&!hinted(command)&&!RUNS_CODE.test(command)&&!(depth>0&&(NPX.test(command)||WRITES.test(command)||bound.writtenUnknown))&&!(ctx.out&&mayHold(MOVES,command))){
  // #2730: code below the Bash command that is not read here and may fetch (B=$(gh api /foo); eval "$B") is not followed:
  // its output may be captured, so the Bash command keeps the signs and the reading of a fetch as before (fetchSkipped)
  if(depth>0&&(FETCH_WORD.test(command)||ctx.capture)){
   bound.fetchSkipped=true;
   // A skipped word alone is not a fetch. Read the program of a substitution such as $(gh api /foo).
   for(const part of commands(lex(command))){
    const cw=part.words?.map(word);
    if(cw?.length&&!part.redirs.some(outFile)&&!PIPE(part.end)&&networkOutput(base(cw[0]),cw)){if(ctx.capture)ctx.capture.fetched=true;break;}
   }
  }
  if(depth>0&&bound.signedTop&&skippedUse(command,bound))unsure(bound,SIGNED_USE);
  return null;
 }
 // Re-check N1: the command list being read (S): dir, where its next command runs on the path where all before it ran
 // and succeeded; after, where the shell is after the list; moved, a move in the list; or, a || in it; prev, where the
 // last command ran (a pipeline runs its parts there). frames: the compound commands and parentheses around it, each
 // with the list outside it (saved) and where it runs (run). A move in a compound command makes the list outside not
 // known; parentheses give back the list outside them. bound.lost (a function or a trap may move later): never known.
 const fresh=d=>({dir:d,after:d,moved:false,or:false,prev:d});
 // Each frame keeps the input that its commands get (eff: its own, else that of the frame around it) and the frames keep
 // the count of parentheses among them, so a command reads them in constant time (not by a search of all the frames).
 let S=fresh(start),anyMove=false,parens=0;const frames=[];
 // #2674: the files that the output of a frame goes to ({ …; } > M), with those of the frames around it (more than the
 // shell writes, never fewer: an inner frame may move its output elsewhere): what a command in it prints is written there
 let pendingReader=false,fetchPipe=false,dir=ctx.fetchDir??(typeof start==='string'?start:'/');
 const env=new Map(),outputs=new Map(depth===0?bound.outputs:undefined);
 if(depth===0)bound.outputs=outputs;
 let scope=ctx.scope??fetchScope();
 const push=f=>{
  if(fetchPipe||f.kind==='('){f.savedVars=scope;scope=fetchScope(scope);}
  f.dir=dir;f.fetchIn=fetchPipe||frames.at(-1)?.fetchIn;f.eff=f.in!==undefined?f.in:frames.at(-1)?.eff;f.outs=[...frameOuts(f.redirs,bound).map(v=>({v,dir})),...frames.at(-1)?.outs??[]];if(f.kind==='(')parens++;frames.push(f);
 };
 const pop=()=>{
  const f=frames.pop();
  if(f?.savedVars)scope=f.savedVars;
  if(f?.kind==='('){parens--;dir=f.dir;}
  if(f?.fetchOut&&frames.length)frames.at(-1).fetchOut=true;
  return f;
 };
 const lost=()=>bound.lost===true;
 const connect=k=>{
  let run;
  if(LIST_START(k)){if(k==='&'&&S.moved)S.after=null;S.dir=S.after;S.moved=false;S.or=false;run=S.dir;}
  else if(k==='&&')run=S.or&&S.moved?null:S.dir;
  else if(k==='||'){S.or=true;run=S.moved?null:S.dir;}
  else run=S.dir===null?null:S.prev;
  if(lost())run=null;
  S.prev=run;return run;
 };
 const moved=()=>{S.moved=true;anyMove=true;const f=frames.at(-1);if(f&&f.kind!=='(')f.moved=true;};
 const unknown=()=>{moved();S.dir=S.after=null;};
 // a function (name ( ) …, function name) runs its body when it is called: with a word that may move anywhere in the
 // Bash command, nothing after the definition is known
 // review 2686-010 N7: a function may run its body more than once (bound.looped: readsAsData)
 const defined=()=>{bound.looped=true;bound.fnMoves??=holds(FN_MOVES,bound.top??command,bound);if(bound.fnMoves){bound.lost=true;unknown();}};
 const toks=ctx.literalList?[]:lex(command);
 // #2640 (step 2, re-check N4): a word that ends elsewhere in bash than in zsh, dash and POSIX-mode bash: the commands
 // after it are not known
 if(dialectIn(toks)){
  const why=UNKNOWN_CODE('二重引用符の中の `${…}` の `\'`・`$\'` で、語の終わりがbashとzsh・dash・POSIX modeのbashとで違う');
  // Keep the existing confirmation for merge and push after an ambiguous
  // word. The independent refusal of a dialect-dependent command is unchanged.
  if(dialectHolds(command,/\bgh\b/)&&dialectHolds(command,/\bmerge\b/)||
     dialectHolds(command,/\bgit\b/)&&dialectHolds(command,/\bpush\b/))return why;
  unsure(bound,why);
  if(depth!==0)return null;
  bound.unsureOnly=true;
  return why;
 }
 const list=ctx.literalList??commands(toks);
 // #2730: at the top, a variable that the text of the Bash command surely sets to fixed text (bound.literal: the reader
 // given by the caller, src/literal-vars.mjs) is read as that text in the words and redirection targets of the commands
 // that use it (R=/abs; cd "$R" && bash x.sh: the script is read where it is). Where any other place may set it (read,
 // printf -v, eval, a function, a subshell, ${R:=…}, …), or a loop gives it more than one value, the command stays as
 // written (the gate of code not read decides it as before).
 if(depth===0&&bound.literal)for(let i=0;i<list.length;i++){const v=bound.literal.variantsOf(i);if(v.length===1)list[i]=v[0];}
 // H2: the standard input that the commands get from outside their own redirections: the redirections that close a
 // frame (closing), an exec without a command (shellIn; execFds: one of another descriptor), and that of the command
 // whose code this is (ctx.stdin)
 const closing=closingRedirs(list);let shellIn=null,execFds=false;
 const fetchPrograms=new Set();
 const sockets=new Set();
 // #2640 (CodeRabbit): a group, subshell, loop or if whose output goes to a file ({ …; } > M) moves the streams of the
 // commands in it, which may read that file before the frame closes: a stream device is a file there (decided again from
 // the start: externalChangeDecision). A copy to a descriptor (2>&1, >&-) or a device (nullSink) moves none into a file.
 // #2674: a fetch without -o in such a frame writes what it prints to that file for the commands after it in the frame
 // (frameOuts, after recordWrites below).
 const moves=r=>!/^<(?:<-?|<<)?$/.test(r.op)&&!(/^[<>]&$/.test(r.op)&&/^(?:\d+|-)$/.test(r.target?.v??''))&&!(typeof r.target?.v==='string'&&nullSink(bound,r.target.v));
 for(const rs of closing.values())if(rs.some(moves))bound.streamsMoved=true;
 // a coprocess (coproc [NAME] command): its standard input is a pipe that any later command may write to, so the command,
 // group, subshell or loop after coproc gets an input not known (coIn: for its subshell after it)
 const COPROC_IN={unknown:'coprocの標準入力は外から書き込める'};let coIn=null;
 for(let ci=0;ci<list.length;ci++){
  const cmd=list[ci];
  if(cmd.scope==='('){
   // a function definition (name ( ) …): what it runs later is not followed
   if(list[ci+1]?.scope===')'){defined();ci++;continue;}
   const run=connect(cmd.start);push({kind:'(',saved:S,run,lost:bound.lost,ci,redirs:closing.get(`${ci}`),in:coIn??frameIn(closing.get(`${ci}`),PIPE(cmd.start))});S=fresh(run);coIn=null;continue;
  }
  if(cmd.scope===')'){
   const f=frames.at(-1);
   // a ) in case is the end of a pattern
   if(f?.kind==='('){pop();pendingReader=f.reads;fetchPipe=PIPE(cmd.end)&&f.fetchOut;S=f.saved;S.prev=f.run;bound.lost=f.lost;}
   else if(f?.kind!=='case')unknown();
   continue;
  }
  if(!ctx.literalList&&!expandCommand(cmd,command,bound)&&!bound.pending)return CUT;
  const words=cmd.words.map(word);
  if(words[0]==='for'||words[0]==='while'||words[0]==='until')loop++;
  const inLoop=loop>0;
  // review 2686-010 N7: a loop runs its commands again, the writes before the fetch after it too (readsAsData): marked where
  // its frame is opened (after coproc too), and here for a prefix that opens no frame (time for …)
  for(const w of words){if(/^(?:for|while|until|select)$/.test(w)){bound.looped=true;break;}if(!/^(?:do|then|else|elif|if|time|!|\{|\}|done|fi|esac)$/.test(w))break;}
  if(words[0]==='done'&&loop>0)loop--;
  coIn=null;
  // the reserved words at its start open and close compound commands; the rest (from off) is the command
  let frameOut=false,frameReads=pendingReader;pendingReader=false;
  let run=connect(cmd.start),off=0,neg=false,co=null,from=words[0]==='do'?1:0;
  for(;off<words.length;off++){
   const v=words[off];
   if(CLOSERS.has(v)){
    const f=frames.at(-1);
    if(!f||OPENERS[f.kind]!==v){unknown();continue;}
    pop();frameReads||=f.reads;frameOut||=f.fetchOut;S=f.saved;S.prev=run=f.run;
    if(f.moved||lost())unknown();
    continue;
   }
   if(Object.hasOwn(OPENERS,v)){
    push({kind:v,saved:S,run,moved:false,ci,redirs:closing.get(`${ci}:${off}`),in:co??frameIn(closing.get(`${ci}:${off}`),off===0&&PIPE(cmd.start))});S=fresh(run);co=null;
    if(/^(?:for|while|until|select)$/.test(v))bound.looped=true;
    // the words of for, select and case are not commands
    if(v==='for'||v==='select'||v==='case'){off=words.length;break;}
    continue;
   }
   if(v==='function'){defined();off++;continue;}
   if(v==='coproc'){
    co=COPROC_IN;
    // coproc NAME ( … ): the subshell after it; coproc NAME { … }: NAME is not the command
    if(words.length-off<=2&&list[ci+1]?.scope==='('&&list[ci+2]?.scope!==')'){coIn=co;co=null;off=words.length;from=off;break;}
    if(off+2<words.length&&!Object.hasOwn(OPENERS,words[off+1])&&Object.hasOwn(OPENERS,words[off+2]))off++;
    from=off+1;
    continue;
   }
   if(v==='!')neg=true;
   else if(v!=='then'&&v!=='else'&&v!=='elif'&&v!=='do')break;
  }
  if(lost())run=null;
  // #2186 (review M1): each reading of the wrappers' options (an option not known may take the next word or not)
  // After a cut limitedOperation already read the literal starts. Replay
  // the same tokens for pipes, captures and files without enumerating the
  // runner options or item readings that exhausted the original budget.
  const rds=cmd.readings??commandReadings(words.slice(from),true);
  if(!ctx.literalList&&rds.cut){bound.left=-1;return CUT;}
  // N2: the command that a program not in WRAPPERS starts from its arguments (launchAt: setsid sh, stdbuf -oL terraform
  // apply, flock f git log) is read as another reading of this command, with its own wrappers
  if(!ctx.literalList&&!launchReadings(rds)){bound.left=-1;return CUT;}
  // rev2186f: a startup variable among the words after quote removal (#2295: not in the arguments of echo or printf when
  // nothing may read what they print)
  const live=bound.noRoute?dataFrom(words,rds,bound):words.length;
  if(words.some((v,i)=>i<live&&STARTUP_WORD.test(v)))bound.startup=true;
  const {calls,runs}=rds;
  // #2186: collect code even at the bound so limitedOperation can check it.
  const r=reading(bound,words.some(v=>/call/i.test(v)));
  // B: each code with the directory it starts in (null: not known; a code given twice in two places: not known). A
  // substitution runs in the shell's directory, the code of a shell or eval in the command's (env -C), and the code that
  // npm exec and the like run where they run it (execDir).
  // LOST: code whose shell may resolve cd another way or run code before it: no directory in it is known
  const codeDirs=new Map(),put=(c,d)=>codeDirs.set(c,d===LOST||codeDirs.get(c)===LOST?LOST:codeDirs.has(c)&&codeDirs.get(c)!==d?null:d);
  const subsCode=substitutionCode(cmd);
  for(const c of subsCode)put(c,run);
  const views=[];
  // what the standard input of this command gets from outside its own redirections: a pipe into it (pipeText), else
  // the innermost frame with its own input, an exec before it, the command whose code this is (a pipe into a group
  // opened in this command reaches the group)
  const fin=frames.at(-1)?.eff;
  // the frames opened in this command are the last ones (they are opened in the order of the commands)
  const pipeIn=co??(PIPE(cmd.start)&&frames.at(-1)?.ci!==ci?pipeText(list[ci-1],command):fin??shellIn??ctx.stdin??null);
  for(const rd of rds){
   const cw=rd.cw;
   // a reading after the first costs its words (so many readings of a long command are cut)
   if(rd!==rds[0]&&!spend(r,cost(cw)))return CUT;
   const n=cw.length?base(cw[0]):'';
   // B: the directory this command runs in (env -C, sudo -D; review M3: sudo -i runs it in the home, not known).
   // #2311: a command whose words xargs fills with its input (fed) runs in a place not known, and so does its code.
   const fed=fedBy(rd.reps,cw,rd.dirs);
   const at=fed?null:chdirTo(run,rd.dirs);
   // CodeRabbit (Major): npm or npx runs here, read from the words after quote removal (n'p'x, "npx", np\x, $'npx',
   // /usr/bin/npx) and from npx as a wrapper (RUNS_AS: npx … is npm exec …; review M2: also after another runner, bunx
   // npx). #2186 (B, CodeRabbit): the directory where it runs a call is kept, so a call set before a cd is read where
   // npm runs it.
   const npmRead=n==='npm'||n==='npx'||rd.npx||runs.some(s=>s[0]==='npm');
   if(npmRead)(bound.npmDirs??=new Set()).add(bound.startup?null:npmCallDir(cw,n,runs,words,at,bound.ws,rd.npx));
   // #2186: an npm_config_call set in its own statement (a bare assignment, export, declare -x) stays for the commands
   // after it, also those that a script, sh -c or npm run starts, so it is read when npm or npx is anywhere in the Bash
   // command (below). An assignment before a command only reaches that command (commandReadings), and also the code of a
   // shell or eval it is (npm_config_call=… sh -c 'npx').
   const set=!cw.length||DECLARE.test(n)?words:SHELL.test(n)||n==='eval'?words.slice(0,words.length-cw.length):[];
   // Review M2: a Set, so the same value (kept by many readings) is read once. B: a workspace set the same way makes the
   // directory of every npm exec not known.
   for(const v of set){if(NPM_CALL_ENV.test(v))(bound.env??=new Set()).add(v.slice(v.indexOf('=')+1));if(NPM_WS_ENV.test(v))bound.ws=true;}
   // rev2186f: a shell may read code before its -c code (BASH_ENV, .zshenv, a profile) or resolve cd another way (an
   // option, SHELLOPTS): where its code runs is not known with such an option, or when the Bash command sets such a
   // variable
   const shellAt=fed||bound.startup||!shellOptsSafe(cw)?LOST:at;
   // #2560: the code word of a shell or of eval that is the whole substitution of files printed (sh -c "$(cat f)",
   // eval "$(cat f)") is the text of those files: it is read as their script (recordRuns: fed), not as a command named by
   // the substitution
   const fedWord=SHELL.test(n)||OTHER_SHELL.test(n)?cw[shellSource(cw).code]:n==='eval'&&cw.length===2?cw[1]:undefined;
   const fedCode=fedWord!==undefined&&printedFiles(substituted(fedWord))?fedWord:undefined;
   for(const c of innerCode(cmd,cw,0).slice(subsCode.length))if(c!==fedCode)put(c,SHELL.test(n)||fed?shellAt:at);
   // the text that a pipe gives a shell as its code (pipeText), read where it is not known (the pipeline runs apart)
   if((SHELL.test(n)||OTHER_SHELL.test(n))&&pipeIn?.texts&&shellSource(cw).stdin&&!cmd.redirs.some(x=>x.op.startsWith('<')&&(x.fd==null||x.fd===0)))for(const c of pipeIn.texts)put(c,LOST);
   const pre=words.length-cw.length,lead=words.slice(0,pre);
   views.push({cw,n,at,runAt:placeAt(rd.reps,rd.dirs,run),npmRead,pre,tok:i=>cmd.words[pre+i],reps:rd.reps,xa:lead.some(v=>base(v)==='xargs'),lead,leadTok:i=>cmd.words[i]});
   if(ctx.literalList)continue;
   const runDir=calls.length||RUNNER.includes(n)||runs.length?execDir(cw,n,runs,words,at,bound.ws):at;
   for(const c of [...calls,...execCalls(cw,0,r),...runs.flatMap(s=>execCalls(s,0,r))])put(c,runDir);
   // Review M2: a call kept by npm config set is read like one set in its own statement (below).
   if(r.call)for(const v of configCalls(cw,r))(bound.env??=new Set()).add(v);
   for(const c of extraCode(cw,lead,cmd))put(c,LOST);
  }
  // #2311: the commands that find, fd and parallel run for each item (and those that these run in turn: items), read like the
  // command's own (listed operations, git reset --hard, their shell code), not as moves of the shell. A command that its
  // input fills where it may choose the place (fedBy; any command of parallel) runs in a place not known; so does one of
  // find -execdir or -okdir.
  const items=[];
  for(let q=0;!ctx.literalList&&q<views.length+items.length;q++){
   const v=q<views.length?views[q]:items[q-views.length];
   const its=itemRuns(v.cw);
   if(its.cut)return CUT;
   for(const it of its){
    const seg=v.cw.slice(it.from,it.to);
    if(!seg.length)continue;
    if(!spend(r,cost(seg)))return CUT;
    // parallel joins its words and runs them as shell code (-q: as words, read below)
    if(it.code){
     const code=seg.join(' ');put(code,LOST);
     // parallel can run its whole quoted template as one shell command.
     if(v.n==='parallel'&&seg.length===1&&commands(lex(code)).some(c=>c.words?.[0]?.v==='gh'&&ghMerge(c.words.map(word))))bound.sureFirst??='gh pr merge';
    }
    const rs=commandReadings(seg,true);
    if(rs.cut||!launchReadings(rs))return CUT;
    for(const rd of rs){
     // the strings of an xargs around it reach it too (xargs -I % find . -exec sh -c '%' \;)
     const cw=rd.cw,reps=[...v.reps,...it.reps,...rd.reps],fed=it.code||fedBy(reps,cw,rd.dirs),known=!fed&&it.known;
     const at=known?chdirTo(v.at,rd.dirs):null;
     for(const c of ownCode(cmd,cw))put(c,known&&!bound.startup&&shellOptsSafe(cw)?at:LOST);
     // review (final HEAD) M1: the code that npm exec, npx -c and the like run (and an npm_config_call before them) is
     // read as for the command's own; it starts where they run it, or nowhere known when the input may reach it
     const n=cw.length?base(cw[0]):'',dir=known?execDir(cw,n,rs.runs,seg,at,bound.ws):null;
     if(rd!==rs[0]&&!spend(r,cost(cw)))return CUT;
     for(const c of [...rs.calls,...execCalls(cw,0,r),...rs.runs.flatMap(s=>execCalls(s,0,r))])put(c,dir===null||fedBy(reps,[c],[])?LOST:dir);
     const pre=v.pre+it.from+seg.length-cw.length,from=v.pre+it.from,lead=seg.slice(0,seg.length-cw.length),ixa=isXargs(lead);
     for(const c of extraCode(cw,lead,cmd))put(c,LOST);
     items.push({cw,n,at,runAt:it.known?placeAt(reps,rd.dirs,v.runAt):null,pre,tok:i=>cmd.words[pre+i],reps,item:true,fd:it.fd===true,xa:it.code===true||v.xa||ixa,xaReps:ixa?rd.reps:v.xaReps,par:it.code===true||v.par,lead,leadTok:i=>cmd.words[from+i]});
    }
   }
  }
  const codes=new Set(codeDirs.keys());
  if(bound.left<0)return CUT;
  // B (review): a word that may hold npm or npx and is not read as a command or as code (mise exec -- npx, find -exec
  // npx, pnpm exec npx, a quoted code of a command that is not read) may run a kept call anywhere; it is tested only
  // when a call is kept (below). Review M2: an npx before the command is read as a command only where npm is read.
  for(let i=0;i<words.length;i++){
   const v=words[i];
   if(!(NPX.test(v)||QUOTED.test(v))||codes.has(v)||views.every(x=>x.npmRead&&(i===x.pre||i<x.pre&&base(v)==='npx')))continue;
   (bound.npxMaybe??=[]).push(v);
  }
  // The same for a here-document, a here-string and a redirection target that is not read as code (cat <<EOF | sh).
  for(const x of cmd.redirs){
   const v=x.heredoc??x.target?.v;
   if(v!==undefined&&(NPX.test(v)||QUOTED.test(v))&&!codes.has(v))(bound.npxMaybe??=[]).push(v);
  }
  // Review M3: the code of eval runs in the shell, so the directory it ends in is where the next commands run.
  const evals=new Map();
  for(const v of views)if(v.n==='eval'&&!v.cw.slice(1).some((x,i)=>v.tok(i+1)?.expand))evals.set(v.cw.slice(1).join(' '),undefined);
  // H2: the code of this command (a shell's -c code, eval, a substitution) reads the standard input of this command; text
  // written there is given to it unless it is that code itself (a here-document of a shell)
  const own=stdinCode(cmd,pipeIn),inherit=own?.unknown?{unknown:own.unknown}:own?.texts?{texts:own.texts}:null,outs=outputCode(cmd);
  // the code of a redirection target runs before that redirection: it reads what reaches the command from outside it
  const targets=new Set(cmd.redirs.flatMap(r=>r.target?.subs??[])),targetIn=pipeIn?.unknown?{unknown:pipeIn.unknown}:pipeIn?.texts?{texts:pipeIn.texts}:null;
  const captured=new Set(),capture={},outputReader={};
  const {values:fetchVars,exported}=scope;
  const fromFetch=t=>t?.subs?.some(s=>captured.has(s))||t?.expand&&[...t.v.matchAll(/\$\{?([A-Za-z_]\w*)/g)].some(m=>fetchVars.has(m[1]));
  const shellView=views.find(v=>SHELL.test(v.n)||OTHER_SHELL.test(v.n));
  const sameShell=views.some(v=>v.n==='eval');
  const substitutions=new Set(subsCode);
  let deepOperation=null;
  for(const [code,d0] of codeDirs){
   const sub=substitutions.has(code);
   let vars=scope;
   if(!sub&&!sameShell)vars=childFetchScope(scope,shellView,fromFetch);
   else if(sub||PIPE(cmd.start)||PIPE(cmd.end))vars=fetchScope(scope);
   const out=evals.has(code)?{}:undefined;
   const was=bound.lost;if(d0===LOST)bound.lost=true;
   const result=outs.has(code)?outputReader:sub?{}:capture;
   const inner={cwd:ctx.cwd,dir:d0===LOST?null:d0,fetchDir:d0===LOST||d0===null?dir:d0,out,capture:result,scope:vars,stdin:outs.has(code)?OUTPUT_IN:targets.has(code)?targetIn:inherit?.texts?.includes(code)?null:inherit};
   // Past the depth limit the checkout is unknown. A lexical directory
   // still lets the download index compare relative paths across the cut.
   const d=depth<INNER_DEPTH?checkExternal(code,inner,depth+1,bound):
    limitedOperation(code,bound,{ctx:{...inner,dir:null}});
   if(d&&depth<INNER_DEPTH)return d;
   deepOperation??=d;
   if(!out||depth>=INNER_DEPTH)bound.lost=was;
   if(result.fetched&&sub)captured.add(code);
   if(out&&depth<INNER_DEPTH)evals.set(code,{dir:out.dir,moved:out.moved});
  }
  if(depth>=INNER_DEPTH){
   if([...codes].some(c=>c.trim()))r.deep=true;
   // B: an npm or npx in code left unread may run after a cd there.
   if([...codes].some(c=>holds(NPX,c,bound)))(bound.npmDirs??=new Set()).add(null);
   if(bound.left<0)return CUT;
  }
  // Check unread code after the text that can be read. A listed operation takes precedence over runtime-code.
  // review 013 M1: a code that asks surely (sure) does not stop the reading of the commands after it: their literal
  // launches and recursive deletes are handed to the other guards too (a refusal of one is not lost); its reason is
  // given after the whole Bash command is read (bound.sureFirst)
  // #2708: the place of the command in the Bash command (writtenUse, runText)
  bound.seq=(bound.seq??0)+1;
  const rec={data:new Set(),code:new Set(),interp:new Set(),claimed:new Set()};
  const found=new Map();
  for(const v of [...views,...items]){
   const u=unknownCode(v,cmd,{piped:pipeIn,fds:execFds},bound,command);
   if(u){
    if(u===bound.sure){if(u!==bound.evaluates)bound.sureFirst??=u;}
    else found.set(v,u);
   }
   if(depth===0)recordData(v,cmd,u,list[ci+1],rec);
  }
  if(depth===0)noteWords(cmd,rec,bound);
  // H2: a file written from outside before this command, named by its words
  // #2681 (CodeRabbit): the code of such a file is not read (awk -f p.awk after echo "$C" > p.awk), so the words given
  // to it are judged by the other guards (handTails)
  const used=new Set();
  for(const v of [...views,...items]){const u=writtenUse(cmd,v,bound,command);if(u){used.add(v);unsure(bound,u);if(bound.tailArgs)handTails(bound,argTails(v,1,command),typeof v.at==='string'?v.at:undefined);}}
  // #2730: the output of a fetch reaches other code only when it is captured: in code below the Bash command (a command
  // or process substitution, the code of a shell), in a frame (a group, a subshell, a loop, a function's body, whose
  // output may be piped or redirected), in a pipeline, a coprocess, by a redirection other than to the null device or a
  // copy to the standard streams, or after the streams were moved (exec >f). Only then is it content from outside for the
  // code not read (externalSign); a fetch whose output goes to the caller only is not (gh pr view 1; bash "$X").
  // Only a fetch known to give its output and write no file (screenRead: gh … view, list, checks …, a gh api GET, curl
  // without an output option, a read of a remote service's program: SERVICE_READS) may be one whose output goes to the
  // caller only; any other (gh extension install, gh repo fork --clone, aws s3 cp, kubectl cp, ssh …) may put content
  // from outside on disk or run it there, so it counts as before.
  const fetching=[...views,...items].filter(v=>v.cw.length&&fetches(base(v.cw[0]),v.cw));
  if(fetching.some(v=>!screenRead(v.cw,command))||fetching.length&&(depth>0||frames.length>0||co!==null||PIPE(cmd.start)||PIPE(cmd.end)||bound.outMoved||bound.streamsMoved||
   cmd.redirs.some(x=>!/^<(?:<-?|<<)?$/.test(x.op)&&!SURE_REDIR(x,bound.closed))))bound.fetchCaught=true;
  const all=[...views,...items];
  const index=bound.downloads??=downloadIndex(bound);
  const has=p=>index.has(dir,p);
  const isExec=words.includes('exec')&&rds.every(rd=>!rd.cw.length);
  const inputFd=new Set(sockets),outFd=new Map(outputs);
  for(const r of cmd.redirs){
   const p=r.target?.v,fd=String(r.fd??1);
   if(!p)continue;
   if((r.op==='>&'||r.op==='<&')&&/^\d+$/.test(p)){
    if(outFd.has(p))outFd.set(fd,outFd.get(p));else outFd.delete(fd);
   }
   else if(fileWrite(r))outFd.set(fd,P.resolve(dir,p));
   if(isExec&&outFd.has(fd))outputs.set(fd,outFd.get(fd));
  }
  const save=(p,at=dir)=>{
   const fd=/^\/dev\/fd\/(\d+)$/.exec(p)?.[1]??(p==='/dev/stderr'?'2':p==='/dev/stdout'?'1':null);
   const dest=outFd.get(fd)??p;
   if(!dest||nullSink(bound,dest))return;
   index.add(at,dest);
   const abs=P.resolve(at,dest);
   if(index.links.get(abs))(index.through??=new Set()).add(abs);
   if(!index.links.has(abs)){
    let link;try{if(fs.lstatSync(abs).isSymbolicLink())link=P.resolve(P.dirname(abs),fs.readlinkSync(abs));}catch{/* no link */}
    index.links.set(abs,link);if(link)index.add(dir,link);
   }
   for(const e of bound.leftLinks??[])if(e.target&&abs===e.path)index.add(dir,e.target);
  };
  let input=PIPE(cmd.start)?fetchPipe:frames.at(-1)?.fetchIn??sockets.has('0');
  for(const r of cmd.redirs){
   if(!r.op.startsWith('<'))continue;
   const p=r.target?.v??'',fd=String(r.fd??0);
   const connected=/^\/dev\/(?:tcp|udp)\//.test(p)||fromFetch(r.target)||r.op==='<&'&&inputFd.has(p)||r.op==='<'&&(has(p)||inputFd.has(/^\/dev\/fd\/(\d+)$/.exec(p)?.[1]));
   if(connected)inputFd.add(fd);else inputFd.delete(fd);
   if(fd==='0')input=connected;
   if(isExec){if(connected)sockets.add(fd);else sockets.delete(fd);}
  }
  if(cmd.redirs.some(r=>r.op==='<'&&inputFd.has(/^\/dev\/fd\/(\d+)$/.exec(r.target?.v)?.[1])))input=true;
  const reads=all.some(v=>codeInput(v,cmd,fromFetch,bound,v.at??dir,inputFd))||capture.reads;
  if(reads&&frames.length)frames.at(-1).reads=true;
  if(frameReads&&cmd.redirs.some(r=>r.op==='<'&&fromFetch(r.target)))bound.fetchedCode=true;
  if(reads&&pipeIn===COPROC_IN)bound.coprocReader=true;
  if(reads&&ctx.capture)ctx.capture.reads=true;
  if(reads&&input||all.some(v=>readsDownload(v,cmd,bound,v.at??dir,env)))bound.fetchedCode=true;
  for(const v of views)if(v.n==='read')readFetchVars(v.cw,input,inputFd,fetchVars);
  const exporting=words[0]==='export'||(words[0]==='declare'||words[0]==='typeset')&&words.includes('-x');
  if(exporting||words[0]==='unset')for(const w of words.slice(1)){
   if(w.startsWith('-'))continue;
   const name=w.split('=',1)[0];
   if(words[0]==='unset')fetchVars.delete(name);
   if(exporting&&words[1]!=='-n')exported.add(name);else exported.delete(name);
  }
  for(const t of cmd.words){
   const m=fetchAssignment.exec(t.v);
   if(!m||!exporting&&rds.some(rd=>rd.cw.length))continue;
   if(fromFetch(t))fetchVars.add(m[1]);else fetchVars.delete(m[1]);
   if(/^(?:HOME|PATH|GIT_CONFIG(?:_GLOBAL|_SYSTEM)?|BASH_ENV|NODE_OPTIONS|PYTHONPATH|TAR_OPTIONS|(?:AWS_)?PAGER)$/.test(m[1])&&(words[0]==='export'||rds.every(rd=>!rd.cw.length)))env.set(m[1],t.v);
  }
  const fetchesOutput=all.some(v=>v.n==='curl'||v.n==='wget'?(v.download=downloadTargets(v.n,v.cw)).stdout:networkOutput(v.n,v.cw));
  if(fetchesOutput&&frames.length&&bound.fns)for(const v of fetching)fetchPrograms.add(base(v.cw[0]));
  const fnFetch=fetchPrograms.size&&all.some(v=>bound.fns.has(v.cw[0])&&fnRuns(v.cw[0],command,fetchPrograms,bound.fns));
  const forwarded=all.some(({n,cw,tok,at})=>{
   if(n!=='cat')return input&&(/^(?:tee|dd|head|tail|tr|sed|grep|base64|sort|uniq|awk|jq)$/.test(n)||decodesPipe(n,cw));
   let stdin=true;
   for(let i=1;i<cw.length;i++){
    const p=cw[i];
    if(p==='-'||p==='/dev/stdin'||p==='/dev/fd/0'){if(input)return true;continue;}
    if(p.startsWith('-'))continue;
    stdin=false;
    if(index.has(at??dir,p)||PROC_SUB.test(p)&&fromFetch(tok(i)))return true;
   }
   return stdin&&input;
  });
  const supplies=fetchesOutput||capture.fetched||input&&!words.length||forwarded||frameOut||fnFetch||all.some(v=>/^(?:echo|printf)$/.test(v.n))&&cmd.words.some(fromFetch);
  if(supplies&&outputReader.reads)bound.fetchedCode=true;
  if(fetchesOutput&&bound.coprocReader&&cmd.redirs.some(r=>r.op==='>&'&&r.target?.expand&&r.target.v.includes('[1]')))bound.fetchedCode=true;
  if(all.some(v=>v.n==='aws'&&[...env.values(),...v.lead??[]].some(w=>/^(?:AWS_)?PAGER=(?:ba)?sh$/.test(w))))bound.fetchedCode=true;
  if(input&&all.some(v=>/tar$/.test(v.n)&&[...env.values(),...v.lead??[]].some(w=>/^TAR_OPTIONS=.*(?:--to-command=|-I)(?:ba)?sh\b/.test(w))))bound.fetchedCode=true;
  if(supplies&&!cmd.redirs.some(outFile)){
   if(ctx.capture&&!PIPE(cmd.end))ctx.capture.fetched=true;
   if(frames.length&&!PIPE(cmd.end))frames.at(-1).fetchOut=true;
  }
  // A deeper literal can finish on the work list after its parent. Pass
  // its stdin and stdout facts back through the same capture objects.
  if(bound.after&&codes.size)bound.after.push(()=>{
   if(capture.reads&&input)bound.fetchedCode=true;
   if(capture.reads&&ctx.capture)ctx.capture.reads=true;
   if(capture.fetched&&ctx.capture&&!PIPE(cmd.end)&&!cmd.redirs.some(outFile))ctx.capture.fetched=true;
  });
  fetchPipe=PIPE(cmd.end)&&supplies&&!cmd.redirs.some(outFile);

  if(supplies&&outFd.has('1')&&!PIPE(cmd.end))save(outFd.get('1'));
  recordWrites(cmd,all,bound,command,pipeIn,{index,dir,supplies,input,save});
  if(supplies&&!cmd.redirs.some(outFile))for(const t of frames.at(-1)?.outs??[])save(P.resolve(t.dir,t.v));
  for(const v of all)if(v.n==='cd'&&v.cw[1])dir=P.resolve(dir,v.cw.at(-1));
  // #2730: a git or gh command at the top whose words are all literal, that is read and judged (no listed operation: the
  // walk returns before here on one; no code not read in it) gives no sign of the list by its own program, subcommand and
  // option names (git worktree remove .worktrees/x, gh pr view 1 --repo o/r): those words are masked in the text that
  // externalSign tests. Its other words (an option's value, an operand) are kept: they may be code (git log --format='…'
  // | bash).
  // Only at the top, and only when no reading of the command is left unread.
  if(depth===0&&cmd.words.every(t=>!t.expand)){const notRead=[...views,...items].some(v=>found.has(v)||used.has(v));for(const v of views)signMask(v,notRead,bound,command);}
  // #2560: code that is not read only because it is the text of files given to it (FED_CODE) is read when those files
  // are read (covered: writtenRuns); any other code not read is not read (unsure)
  for(const v of [...views,...items]){
   // #2576 (review H1, N3): the files that the shell opens are found where it runs (run), the paths named as words where
   // the command runs (v.runAt: recordRunsOf)
   const from=(bound.runs??=[]).length,fed=recordRuns(cmd,v,bound,run,pipeIn),u=found.get(v);
   // File bodies are read later by writtenRuns. Keep the environment at
   // the call, before any subsequent assignments in the calling shell.
   if(fetchVars.size||v.lead?.length)for(let i=from;i<bound.runs.length;i++){
    const script=bound.runs[i];
    if(script.kind==='shell')script.scope=v.n==='source'||v.n==='.'||v.n==='eval'?fetchScope(scope):childFetchScope(scope,v,fromFetch);
   }
   // #2681: the words after a script file run, kept to be given to the other guards when its code is not read (handTails)
   if(bound.tailArgs)for(const r of bound.runs.slice(from))if(r.argAt!==undefined)r.tails=argTails(v,r.argAt+1,command);
   // #2681: shell code written in the command that runs its own arguments (bash -c '"$@"' _ rm -rf /, sh -c '$0 "$@"' gh
   // pr merge 1) gives the words after it to the other guards too
   if(!u&&bound.tailArgs&&(SHELL.test(v.n??'')||OTHER_SHELL.test(v.n??''))){const src=shellSource(v.cw);if(src.code>0&&v.cw.length>src.code+1&&ARG_USE0.test(v.cw[src.code]))handTails(bound,argTails(v,src.code+1,command),typeof v.at==='string'?v.at:undefined,'unsure');}
   if(!u)continue;
   if(fed.length&&FED_CODE.test(u))(bound.covered??=[]).push({u,runs:fed});
   else{unsure(bound,u);if(bound.tailArgs)handTails(bound,argTails(v,1,command),typeof v.at==='string'?v.at:undefined);}
  }
  // #2640 (reviews 012 L1, 013 M1): an exec without a command and with a redirection that is not a pure input (>, <>, >&,
  // <&, …) may move the streams of the commands after it to a file (exec 1>M; read from the words: ex\ec, $'exec' too).
  // Then a stream device is a file (nullSink), and a fetch may write there without -o (recordWrites); which descriptor
  // moved is not read (fail-closed). Review 020 M1: exec 2>FILE counts as moving stdout too, because a later command can
  // copy stdout into it (curl -s U >&2, 1>&2, | cat >&2)
  if(rds.every(rd=>!rd.cw.length)&&words.includes('exec')&&cmd.redirs.some(x=>!/^<(?:<-?|<<)?$/.test(x.op))){bound.streamsMoved=true;bound.outMoved=true;}
  // an exec without a command gives its input redirections to the commands after it
  if(rds.every(rd=>!rd.cw.length)&&words.includes('exec')&&cmd.redirs.some(x=>x.op.startsWith('<'))){
   const s=stdinCode({redirs:cmd.redirs},null);
   // H2: in a group or a loop it is the input of the commands after it there (the frame's own input is replaced); after
   // the frames that are not subshells, also of those after them
   if(s){
    const inn=s.file?s:{unknown:s.unknown??'execで入れ替えた標準入力の内容をcodeとして読む'};
    // no frame is open inside the last one here, so no other frame takes its input from it
    if(frames.length)frames.at(-1).in=frames.at(-1).eff=inn;
    if(!parens)shellIn=inn;
   }
   if(cmd.redirs.some(x=>x.op.startsWith('<')&&x.fd!=null&&x.fd!==0))execFds=true;
  }
  // #2640 (step 2): first, a word of gh or git that chooses the operation, filled at run time: refused before any reading
  // asks (CodeRabbit, PR #2679: gh --$(echo repo=o/r) release create v1 asked as a listed operation; a word of a variable
  // there asks, as M4 does, below)
  const chosen=ctx.literalList?[]:all.map(v=>operationDecision(v));
  const refused=chosen.find(isChosen);
  if(refused)return refused;
  if(r.deep&&!ctx.literalList){
   let op=null;
   for(const v of [...views,...items])op||=externalOperation(v.cw,r);
   for(const s of runs)op||=externalOperation(s,r,true);
   if(op)return op;
   if(deepOperation)return deepOperation;
   for(const cw of r.deepCalls??[])op||=limitedOperation(cw.map(sq).join(' '),bound);
   if(op)return op;
   unsure(bound,DEEP);
  }
  for(const {cw,n,at,tok,item,reps} of all){
   if(!ctx.literalList){
    let op=externalOperation(cw,r);
    // npx, pnpx and bunx: the command they run, read as npm exec, pnpm dlx and bun x (review 2 M1).
    for(const s of runs)op||=externalOperation(s,r,true);
    if(op)return op;
   }
   // #2825: an expanded program name gets the same reading as the literal name (no extra ask)
   if(n==='gh'){
    const [group,action]=ghPositionals(cw);
    if(group==='pr'&&action==='checkout')bound.switched=true;
    if((group==='issue'||group==='pr')&&action==='close'){
     if(inLoop||item||words.includes('xargs'))return `gh ${group} close の繰返し（一括のclose）`;
    }
   }
   if(n==='git'){
    let k=1;const w=chdirs(at);
    for(;k<cw.length&&cw[k].startsWith('-');k++){
     if(cw[k]==='-C'){if(tok(k+1)?.expand||UNKNOWN_DIR.test(cw[k+1]??''))w.lose();else w.step(cw[k+1]??'.');k++;}
     else if(cw[k]==='-c')k++;
     else if(/^--(?:git-dir|work-tree)(?:=|$)/.test(cw[k])){w.lose();if(!cw[k].includes('='))k++;}
    }
    const d=w.value(),sub=cw[k],args=cw.slice(k+1);
    // #2311 (review M2): input in an option or in the subcommand (git % reset --hard; % may be --git-dir=…) may put
    // reset further on: read as a reset in a place not known
    const shifted=sub!=='reset'&&fedBy(reps??[],cw,[])&&cw.includes('reset')&&cw.includes('--hard');
    // #2565 (review 009 M1): GIT_DIR or GIT_WORK_TREE (named in the Bash command, set in the hook's environment) points
    // git at another repository: the place of the reset is not known
    if(sub==='reset'&&args.includes('--hard')||shifted){
     const why=resetWhy(shifted||bound.gitPlace||GIT_PLACE.test(bound.top??command)?null:d,ctx.cwd);
     if(why)return why;
    }
    if(sub==='worktree'&&args[0]==='remove'&&args.some(v=>v==='--force'||/^-[a-zA-Z]*f/.test(v)))return 'git worktree remove --force（未commitの変更ごと消す）';
    // For a literal git name, check force, default branch pushes and deletions
    // by the table and the reading of its destination that the exec-time shim uses (exec-shim.mjs
    // hookPushShape, gitContext), read where the push runs (cd, env -C, a launcher's directory, git -C, -c).
    const push=cw.includes('push')?pushWhy(cw,{at,tok,bound,command}):null;
    if(push)return push;
    // a command before a push in the same command that may change the current branch or the configuration a push reads
    // (checkout, switch, branch -m/-u/…, config, remote, symbolic-ref, worktree, gh pr checkout below): the branch and
    // the configuration read now are not the push's, so it is judged by its words alone
    // (read by the shared gitCall, which knows git's global options with a value: git --namespace ns switch x)
    {const gc=gitCall(cw.slice(1));if(movesBranch(gc.sub,gc.rest))bound.switched=true;}
   }
  }
  if(ctx.literalList){if(deepOperation)return deepOperation;continue;}
  // M4: a word of a listed program that a variable or the input fills may name a listed operation (chosen: above)
  for(const [k,v] of [...views,...items].entries()){const u=chosen[k]??filledOperation(v,command);if(u)return u;}
  // Re-check N1: the directory after this command. A known form keeps it known only where it surely runs in the shell;
  // after a move in a branch of && it is known for the commands joined by && to it, not after the list.
  let mv=off<words.length?shellMove(cmd,words.slice(off),off,views,evals,run,bound,bound.cdpath,command,depth):undefined;
  // rev2186f M1: a redirection that may fail stops the move from running (the shell stays): not known
  if(mv&&!cmd.redirs.every(x=>SURE_REDIR(x,bound.closed)))mv=null;
  if(mv!==undefined){
   const top=!frames.length||frames.at(-1).kind==='(';
   const sure=mv!==null&&top&&!neg&&!lost()&&!PIPE(cmd.start)&&!PIPE(cmd.end)&&cmd.end!=='&'&&(LIST_START(cmd.start)||cmd.start==='&&'&&!S.or);
   moved();
   if(!sure)S.dir=S.after=null;
   else if(LIST_START(cmd.start))S.dir=S.after=mv;
   else{S.dir=mv;S.after=null;}
  }
 }
 if(ctx.out){
  if(list.at(-1)?.end==='&'&&S.moved)S.after=null;
  ctx.out.dir=frames.length||lost()?null:S.after;ctx.out.moved=anyMove||lost();
 }
 // #2186: the npm_config_call values set in their own statements, at any depth, once the whole command is read, when
 // npm or npx runs in it (code with npm or npx is read; below the depth bound it may run anywhere). B (CodeRabbit): each
 // value is read in each directory where npm runs a call (bound.npmDirs; null: not known), not where it was set.
 // A word with npm or npx that is not read as a command (bound.npxMaybe) runs it in a directory not known.
 if(depth===0&&bound.env?.size&&bound.npxMaybe?.some(v=>holds(NPX,v,bound)))(bound.npmDirs??=new Set()).add(null);
 if(bound.left<0)return CUT;
 if(depth===0&&bound.env?.size&&bound.npmDirs?.size){
  const dirs=new Set(bound.npmDirs);if(bound.ws)dirs.add(null);
  for(const v of bound.env)for(const d of dirs){const x=checkExternal(v,{cwd:ctx.cwd,dir:d},1,bound);if(x)return x;}
 }
 if(depth===0){
  const w=writtenRuns(bound,ctx);
  if(bound.sureFirst)return bound.sureFirst;
  if(runsCodeWrite(bound))return CODE_WRITE;
  if(w)return w;
 }
 // #2560: code given as the text of files is read when every one of them was read; else it is not read
 if(depth===0&&bound.covered){
  for(const c of bound.covered)if(!c.runs.every(r=>r.read))unsure(bound,c.u);
  if(!bound.unsure){bound.unsure=bound.covered[0].u;bound.allCovered=true;}
 }
 // A separate reading of a file or a literal launch starts at depth 1. Its
 // caller treats a return value as an operation, so never return runtime-code there.
 if(depth===bound.root&&bound.sureFirst)return bound.sureFirst;
 if(depth===0&&bound.evaluates)return bound.evaluates;
 // #2548: a command that is only not read (unsure) gives its first reason, marked for externalChangeDecision
 if(depth===0&&bound.fetchedCode)unsure(bound,WRITTEN_USE);
 if(depth===0&&bound.unsure){bound.unsureOnly=true;return bound.unsure;}
 return null;
}

// #2730: the spans of the program, subcommand and option names of a judged command of a listed program (LISTED_PROGRAM:
// terraform, aws, kubectl …, npm, docker, gh, git …), as written unquoted in the Bash command; a word written another way
// (quoted, escaped) is not masked. The subcommand words are masked only where they are known names: git's subcommand
// (GIT_SUBS), gh's command group (GH_GROUPS, and gh api, gh status …), and the word after a git subcommand or a gh group
// only where it is one of that group's own subcommands (GROUP_SUBS: git worktree list, gh pr view). Any other word is
// kept, also one after a group (git reflog terraform | bash: reflog takes a ref there). Operands are kept (git grep
// terraform | bash).
const GIT_SUBS=new Set(('add am apply archive bisect blame branch bundle checkout cherry cherry-pick clean clone commit config count-objects describe diff '+
 'difftool fetch format-patch fsck gc grep init log ls-files ls-remote ls-tree merge merge-base mv notes pull push range-diff rebase reflog remote '+
 'repack replace reset restore rev-list rev-parse revert rm shortlog show show-ref sparse-checkout stash status submodule switch tag worktree '+
 'cat-file check-ignore for-each-ref hash-object name-rev symbolic-ref update-index update-ref var verify-commit maintenance').split(' '));
// The subcommands of each git subcommand and gh group that has its own (as git and gh document them). A group not here
// (gh copilot, gh preview) masks no word after it.
const GROUP_SUBS=new Map(Object.entries({
 'git worktree':'add list lock move prune remove repair unlock',
 'git stash':'list show drop pop apply branch push save clear create store',
 'git remote':'add rename remove rm set-head set-branches get-url set-url show prune update',
 'git submodule':'add status init deinit update set-branch set-url summary foreach sync absorbgitdirs',
 'git notes':'list add copy append edit show merge remove prune get-ref',
 'git bisect':'start bad good new old terms skip reset visualize view replay log run',
 'git sparse-checkout':'init list set add reapply disable check-rules',
 'git maintenance':'run start stop register unregister',
 'git reflog':'show expire delete exists list',
 'git bundle':'create verify list-heads unbundle',
 'gh pr':'checkout checks close comment create diff edit list lock merge ready reopen revert review status unlock update-branch view',
 'gh issue':'close comment create delete develop edit list lock pin reopen status transfer unlock unpin view',
 'gh repo':'archive autolink clone create delete deploy-key edit fork gitignore license list rename set-default sync unarchive view',
 'gh release':'create delete delete-asset download edit list upload verify verify-asset view',
 'gh run':'cancel delete download list rerun view watch',
 'gh workflow':'disable enable list run view',
 'gh gist':'clone create delete edit list rename view',
 'gh label':'clone create delete edit list',
 'gh secret':'delete list set',
 'gh variable':'delete get list set',
 'gh cache':'delete list',
 'gh codespace':'code cp create delete edit jupyter list logs ports rebuild ssh stop view',
 'gh project':'close copy create delete edit field-create field-delete field-list item-add item-archive item-create item-delete item-edit item-list link list mark-template unlink view',
 'gh ruleset':'check list view',
 'gh auth':'login logout refresh setup-git status switch token',
 'gh config':'clear-cache get list set',
 'gh extension':'browse create exec install list remove search upgrade',
 'gh ext':'browse create exec install list remove search upgrade',
 'gh gpg-key':'add delete list',
 'gh ssh-key':'add delete list',
 'gh alias':'delete import list set',
 'gh attestation':'download trusted-root verify',
 'gh org':'list',
 'gh search':'code commits issues prs repos',
 'gh agent-task':'create list view',
}).map(([k,v])=>[k,new Set(v.split(' '))]));
const groupSub=(n,group,word)=>GROUP_SUBS.get(`${n} ${group}`)?.has(word??'')===true;
// #2730 G: the read-only subcommands of each program of a remote service, as the program documents them: they print
// the remote state on the standard output, write no file and change nothing there (serviceRead). reads: the subcommand
// word after the program's options (positionals with its value options) and the words that may follow it (null: every
// operand, as kubectl get pods; a RegExp: the operation of any other service). output: the values of the output option
// that only choose a format. writes: the options that write a file, run a program or fetch more (any other value of the
// output option counts too; for kubectl also a joined short option, an option name written with _, and --profile other
// than none: dashes, shorts, checked). pager: a pager named anywhere in the Bash command (AWS_PAGER=bash aws s3 ls) may run the
// output. An operand is kept as written: a URL there (aws s3 ls s3://b/) still counts as a fetch that may write any file
// (recordWrites, clones) and as a sign, as before. Reading the scripts run after it as not written could turn that ask
// into a refusal by another guard (a script with gh pr merge --admin), which this change must not add. A
// subcommand not here is no read: its fetch counts as content from outside, as before.
const SERVICE_READS=new Map(Object.entries({
 aws:{
  reads:new Map([['s3',new Set(['ls'])],['sts',new Set(['get-caller-identity'])],['logs',/^(?:tail|filter-log-events|get-log-events|(?:describe|list)-[a-z0-9-]+)$/],
   // the List and Describe operations of the AWS APIs (their access level in the service authorization reference);
   // aws configure and history are local commands of the CLI, not a service
   ['configure',new Set()],['history',new Set()],['*',/^(?:describe|list)-[a-z0-9-]+$/]]),
  output:/^(?:json|text|table|yaml|yaml-stream)$/,
  writes:/^--(?:output-file|outfile|cli-input-json|cli-input-yaml|generate-cli-skeleton)(?:=|$)/,
  pager:/\b(?:AWS_)?PAGER\b/,
 },
 kubectl:{
  reads:new Map([['get',null],['describe',null],['logs',null],['top',null],['explain',null],['api-resources',null],['api-versions',null],['version',null],
   ['events',null],['cluster-info',new Set([''])],['auth',new Set(['can-i','whoami'])],['rollout',new Set(['status','history'])],
   ['config',new Set(['view','current-context','get-contexts','get-clusters','get-users'])]]),
  output:/^(?:json|yaml|wide|name|(?:jsonpath|jsonpath-as-json|jsonpath-file|custom-columns|custom-columns-file|go-template|go-template-file|template|templatefile)=.*)$/s,
  writes:/^--(?:kustomize|log-file|log-dir|profile-output|cache-dir|output-directory)(?:=|$)/,
  // kubectl and oc read _ in an option name as - (--log_file is --log-file)
  dashes:true,
  // short options may be joined (-k./dir, -Ak dir): k gives a kustomization to build (it may fetch); the letters that
  // take a value end the word (-nkube-system, -ojsonpath={.kind})
  shorts:{writes:'k',values:'nlfcsoLv'},
  // --profile cpu writes profile.pprof without --profile-output
  checked:[[/^--profile(?:=(.*))?$/s,/^none$/]],
 },
}));
SERVICE_READS.set('oc',SERVICE_READS.get('kubectl'));
const KUBE_NAMES=/^(?:kubectl|oc)$/;
const kubeName=w=>w.replace(/^--[^=]*/,m=>m.replaceAll('_','-'));
function serviceRead(cw,text){
 const n=cw[0]??'',t=SERVICE_READS.get(n);
 if(!t||t.pager?.test(text??''))return false;
 const ws=t.dashes?cw.slice(1).map(kubeName):cw.slice(1);
 for(let i=0;i<ws.length;i++){
  const w=ws[i];
  if(t.writes.test(w))return false;
  if(t.shorts&&/^-[^-]/.test(w))for(const ch of w.slice(1)){if(t.shorts.writes.includes(ch))return false;if(t.shorts.values.includes(ch))break;}
  const checks=[[/^(?:-o|--output)(?:=(.*))?$/s,t.output],...(t.checked??[])];
  if(n!=='aws')checks.push([/^-o(.+)$/s,t.output]);
  for(const [re,ok] of checks){
   const o=re.exec(w);
   if(!o)continue;
   const val=o[1]??ws[i+1];
   if(val===undefined||!ok.test(val))return false;
   if(o[1]===undefined)i++;
   break;
  }
 }
 const [a1='',a2='']=positionals(ws,VALUE_OPTIONS.get(n));
 const subs=t.reads.has(a1)?t.reads.get(a1):n==='aws'&&/^[a-z0-9-]+$/.test(a1)?t.reads.get('*'):undefined;
 return subs===null||(subs instanceof RegExp?subs.test(a2):subs?.has(a2)===true);
}
const GH_TOP=new Set('api status browse search completion help version'.split(' '));
function signMask(v,notRead,bound,command){
 const {cw}=v,n=cw[0];
 if(notRead||!LISTED_PROGRAM.test(n??'')||bound.fns?.has(n))return;
 const subs=new Set();
 if(n==='git'){const k=gitSettings(cw).sub;if(GIT_SUBS.has(cw[k]??'')){subs.add(k);if(groupSub('git',cw[k],cw[k+1]))subs.add(k+1);}}
 else if(n==='gh'){if(GH_GROUPS.has(cw[1]??'')){subs.add(1);if(groupSub('gh',cw[1],cw[2]))subs.add(2);}else if(GH_TOP.has(cw[1]??''))subs.add(1);}
 for(let i=0;i<cw.length;i++){
  const t=v.tok(i);
  if(!Number.isInteger(t?.start)||!Number.isInteger(t?.adjacent))continue;
  const raw=command.slice(t.start,t.adjacent);
  let len=0;
  if(i===0||subs.has(i))len=raw===cw[i]?raw.length:0;
  else if(/^--?[A-Za-z][\w-]*(?:=|$)/.test(cw[i])){const name=cw[i].split('=')[0];len=raw.startsWith(name)&&(raw===cw[i]||raw[name.length]==='=')?name.length:0;}
  if(len)(bound.signMask??=[]).push([t.start,t.start+len]);
 }
}
// #2730: a fetch whose only effect here is its output on the standard streams: gh's read verbs, gh api without a method,
// a field or --input (a GET), gh status, curl without an option that writes or reads a file (-o, -O, -K, -T, …), and the
// reads of a remote service's program (SERVICE_READS: aws s3 ls, kubectl get pods; text: the Bash command, for a pager)
const GH_READ=/^(?:view|list|ls|checks|status|diff|search|watch)$/;
function screenRead(cw,text){
 const n=base(cw[0]),ws=cw.slice(1);
 if(cw[0]!==n)return false;
 if(SERVICE_READS.has(n))return serviceRead(cw,text);
 if(n==='gh'){
  if(cw[1]==='status')return true;
  if(cw[1]==='api')return !ws.some(w=>/^(?:-X|--method|-f|-F|--field|--raw-field|--input)(?:=|$)|^-[XfF]./.test(w));
  return GH_GROUPS.has(cw[1]??'')&&GH_READ.test(cw[2]??'')&&!ws.some(w=>/^(?:-w|--web)$/.test(w));
 }
 if(n==='curl')return !ws.some(w=>/^-[^-]*[oOKTJDcbe]|^--(?:output|remote-name|config|upload-file|dump-header|cookie-jar|cookie|stderr|trace|trace-ascii|libcurl|etag-save|hsts|alt-svc|create-dirs|output-dir)/.test(w));
 return false;
}
const masked=(text,spans)=>{let out=text;for(const [a,b] of spans)out=out.slice(0,a)+' '.repeat(b-a)+out.slice(b);return out;};
// #2825: classify what the walk found, before applying the decision table.
// operation denies a gh/git operation chosen by input or command substitution (#2640).
// listed asks for an operation on the list, including a listed program whose verb is filled at run time,
// a literal launch in code and a command resolved from a fixed assignment. It takes precedence over unread code.
// fetched-run asks when a fetch supplies code via a pipe, descriptor, substitution or variable, or a later
// execution, load or build reads a path written by the fetch, a clone or an extracted download.
// The remaining classes allow unless dangerMarks finds an operation in an incomplete reading.
// runtime-code evaluates a value unknown until execution. fed-read gets its
// entire code from files read in full. unread-script is a script that could not be read or may have changed,
// unread-file a named operand that could not be read. unread-signed and unread-outside record signs of the
// list or of an external source in unread text, unread has neither. cut-signed and cut distinguish the
// same cases when a reading limit was reached. A sign alone never establishes an operation or a code input.
// Merge, delete and gh api guards still judge the command and the arguments forwarded to them (#2681).
export const EXTERNAL_DECISION=Object.freeze({operation:'deny','fed-read':'allow','unread-script':'allow',listed:'ask','fetched-run':'ask','runtime-code':'allow','unread-file':'allow','unread-outside':'allow','unread-signed':'allow',unread:'allow','cut-signed':'allow',cut:'allow'});
function decisionClass(op,command,bound,cwd){
 const cls=operationClass(op,command,bound,cwd);
 if(cls==='operation'||cls==='listed')return cls;
 return bound.fetchedCode?'fetched-run':cls;
}
function operationClass(op,command,bound,cwd){
 if(op===OPERATION_CHOSEN.gh||op===OPERATION_CHOSEN.git)return 'operation';
 const cut=op===CUT;
 // A script not read does not hide a listed operation in another file read as code.
 if(op===UNREADABLE_SCRIPT||op===TOUCHED_SCRIPT){
  const files=operandFiles(command,bound,cwd,{cwd});
  if(files!==UNREADABLE){if(files.listed)return 'listed';bound.operandHits=files;}
  const sign=externalSign(command,bound,false);return sign==='outside'?'unread-outside':sign?'unread-signed':'unread-script';
 }
 if(!cut&&!bound.unsureOnly)return bound.evaluates!==undefined&&op===bound.evaluates?'runtime-code':'listed';
 // #2548 (review H1): the local files that the Bash command names (cat f | sh, $(cat x.js), awk … f, < f) are read too
 const files=operandFiles(command,bound,cwd,{cwd});
 // a listed operation in a file named that is read as code
 if(files.listed)return 'listed';
 if(files!==UNREADABLE)bound.operandHits=files;
 if(files===UNREADABLE||files.unreadable){const sign=externalSign(command,bound,cut);return sign==='outside'?'unread-outside':sign?'unread-signed':'unread-file';}
 const sign=externalSign(command,bound,cut);
 if(bound.allCovered&&!cut)return sign==='outside'?'unread-outside':sign?'unread-signed':'fed-read';
 return cut?sign?'cut-signed':'cut':sign==='outside'?'unread-outside':sign?'unread-signed':'unread';
}
// A sign of the list in one text: a program of the list that only changes something outside, or a program of other uses
// with a word of its listed operations (git push or a word in a string, print('git push'), is not one).
// The texts are read once (readTexts; past the bound b: a sign is not ruled out).
const signIn=texts=>{const any=re=>texts.some(t=>re.test(t));return any(TOOLS)||SIGN_PAIRS.some(([p,w])=>any(p)&&any(w));};
const signs=(t,b)=>{const texts=[];return !readTexts(t,b,texts)||signIn(texts);};
// #2825: all cuts (brace/runner budget, shell or interpreter depth and
// separate script readings) check literal operations AND fetched code inputs.
// A sign alone, or the cut itself, is never enough to ask.
// Keep command boundaries and quotes. The work list avoids recursing through
// arbitrary layers of eval, substitutions and package runners.
function literalEvidence(text,budget){
 const texts=[];
 return !readTexts(text,{...budget},texts)||signIn(texts)||texts.some(t=>
  PROTECTION_HINT(t)||t.includes('git')&&t.includes('push')||FETCH_WORD.test(t)||NETWORK_CALLS.test(t)||RUNS_CODE.test(t));
}
function limitedOperation(text,bound,{kind,cut=false,ctx}={}){
 // Every exit of this work list (including pruning and budget exhaustion)
 // is a partial reading, even when the caller gets no operation back.
 bound.stopped=true;
 const job={text,kind,cut,ctx,dir:ctx?.dir===undefined?ctx?.cwd??null:ctx.dir};
 if(bound.pending){bound.pending.push(job);return null;}
 const budget={left:READ_LIMIT,text:TEXT_BASE+TEXT_TIMES*text.length};
 const work=[job],seen=new Set(),layers=[];
 // A replay starts at the beginning. Reusing its partially populated index
 // would let a later download taint an earlier run. A continuation instead
 // needs the paths already supplied in the enclosing command.
 const downloads=cut?downloadIndex(bound):(bound.downloads??=downloadIndex(bound));
 const shell=t=>work.push({text:t});
 while(work.length){
  const {text:t,kind:k,cut:truncated,dir:at=null,ctx:context}=work.pop();
  const key=(k??'')+'\0'+(at??'')+'\0'+t;
  // Identical text in two shells can inherit different inputs or variables.
  if(!t||!context&&seen.has(key)||!spendText(budget,t.length))continue;
  if(!context)seen.add(key);
  // Prune each literal runner suffix separately. A fetch in a later command
  // must not multiply the readings of an unrelated npm chain. Preserve a
  // continuation's input and variables even when its own text has no source.
  if(!context?.capture&&!literalEvidence(t,budget))continue;
  if(k){
   for(const c of literalLaunches(k,t))shell(c);
   const toks=codeTokens(k==='perl'?perlCode(t):t,k)??[];
   for(const body of [...evaluatedLiterals(toks),...codeBodies(k,toks)])work.push({text:body,kind:k});
   continue;
  }
  // Reuse the ordinary reading for a whole layer of code. Deeper literals
  // join this same work list. No guessed directory or local script is read.
  const place=MOVES.test(t)||GIT_PLACE.test(t)||bound.gitPlace?null:at;
  const read=literalList=>{
   const cwd=bound.cwd0??null;
   const inner={left:budget.left,text:budget.text+t.length,cwd0:cwd,pending:work,after:[],downloads};
   layers.push(inner);
   const replay=literalList?{literalList,dir:place,fetchDir:context?.fetchDir??at}:null;
   const op=checkExternal(t,{cwd,dir:at,...context,...replay},1,inner);
   budget.left=Math.max(0,inner.left);
   return op;
  };
  if(!truncated){
   const op=read();
   if(op!==CUT){if(op)return op;continue;}
  }
  // Do not retry an exhausted set of readings. Keep separate commands
  // separate, and read the literal starts and calls of a truncated runner.
  // A cut alone does not move a subsequent git reset out of this checkout.
  const list=commands(lex(t));
  for(const cmd of list){
   if(!cmd.words)continue;
   expandCommand(cmd,t,bound);
   const words=cmd.words.map(word),rs=commandReadings(words,true);
   cmd.readings=rs;
   launchReadings(rs);
   for(const c of rs.calls)shell(c);
   if(rs.some(({cw})=>!cw.length||DECLARE.test(cw[0]))&&NPX.test(t))
    for(const w of words)if(NPM_CALL_ENV.test(w))shell(w.slice(w.indexOf('=')+1));
   for(const cw of [...rs.map(x=>x.cw),...rs.runs]){
    if(!cw.length)continue;
    const n=base(cw[0]);
    if(LISTED_PROGRAM.test(n)){
     const op=externalOperation(cw);
     if(op&&op!==CUT)return op;
    }
    if(!RUNNER.includes(n)){
     if(INTERP.test(n))work.push({text:cw.map(sq).join(' '),dir:place});
     continue;
    }
    // One config set reading already keeps every later call value.
    for(const c of new Set(configCalls(cw,reading())))shell(c);
    // Reuse the runner's own rules for calls, assignments and quoting. If
    // enumerating the option readings itself cuts, inspect their starts below.
    const r=reading({left:READ_LIMIT,text:TEXT_BASE+TEXT_TIMES*t.length});
    for(const c of execCalls(cw,0,r))shell(c);
    for(const c of r.deepCalls??[])shell(c.map(sq).join(' '));
    if(r.b.left>=0)continue;
    const flag=runnerFlag(n),rest=cw.slice(1),exec=execIndexes(rest,flag);
    if(!exec.length)continue;
    const args=rest.slice(exec[0]+1);
    // Avoid building a suffix for every possible option value. Only a
    // possible command start can supply the program of a listed operation.
    let remaining=TEXT_BASE+TEXT_TIMES*t.length;
    for(const i of leadingPositionals(args,flag).reverse()){
     const v=args[i];
     if(!launches(v)&&!launcher(base(v))&&!(SCRIPT.test(v)&&(hinted(v)||FETCH_WORD.test(v))))continue;
     if((remaining-=cost(args,i))<0)break;
     const tail=args.slice(i+1).map(sq).join(' ');
     if((remaining-=tail.length)<0)break;
     shell(sq(v)+' '+tail);
     if(SCRIPT.test(v)){shell(v+' '+tail);shell(cmdWords(v)+' '+tail);}
    }
   }
  }
  const op=read(list);
  if(op&&op!==CUT)return op;
 }
 for(const inner of layers.reverse()){
  for(const finish of inner.after)finish();
  if(inner.fetchedCode)bound.fetchedCode=true;
 }
 return null;
}
// #2548 (review H2): the network programs, and the network calls of interpreters (code that fetches by a URL in a value)
const NET_MODULES='requests|socket|urllib\\d?|urllib3|http\\.client|httpx|aiohttp|websockets?|ftplib|telnetlib|smtplib|paramiko|pycurl|https?|http2|net|dgram|tls|node-fetch|axios|undici|got|superagent|needle|ws|net/https?|open-uri|socket\\.io-client|faraday|httparty|rest-client|LWP(?:::\\w+)*|HTTP::\\w+|IO::Socket(?:::\\w+)*|Net::\\w+|Mojo::UserAgent|WWW::\\w+|guzzlehttp\\S*';
// #2548 (review recheck H2): the import, require or use of a network module (import os,requests as r; require("https");
// from urllib.request import …; use LWP::Simple; -MLWP; require 'socket'; __import__('socket')) is code that may fetch
const NET_IMPORT=new RegExp(`(?:\\bimport\\s+[\\w,. ]{0,80}?\\b|\\bfrom\\s+|\\bfrom\\s*['"](?:node:)?|\\b(?:require|import|__import__|import_module|load|use)\\s*\\(?\\s*['"]?(?:node:)?|\\buse\\s+|-M-?)(?:${NET_MODULES})(?![\\w-]|:\\/\\/)`);
const NETWORK_CALLS=/\b(?:curl|wget|aria2c|axel|ssh|scp|sftp|ftp|rsync|nc|ncat|netcat|socat|telnet|urlopen|urllib\d?|urlretrieve|requests\.(?:get|post|request|Session)|httpx|aiohttp|http\.client|https?\.(?:get|request)|XMLHttpRequest|axios|open-uri|URI\.open|curl_exec|fsockopen|create_connection|Invoke-WebRequest|Invoke-RestMethod|WebClient)\b|\bfetch\s*\(|\b(?:file_get_contents|fopen|readfile)\s*\(\s*(?!["'][/.~\w])|\b(?:TCPSocket|UDPSocket|WebSocket|Socket\.new)\b|\b(?:Deno|Bun)\.(?:connect\w*|listen\w*|serve)\b|(?:LWP|Net|HTTP|IO::Socket|Mojo)::|\/dev\/(?:tcp|udp)\//;
const NETWORK=new RegExp(`${NETWORK_CALLS.source}|${NET_IMPORT.source}`);
const FROM_OUTSIDE=new RegExp(`${NETWORK.source}|\\w:\\/\\/`);
// #2825: runtime code may run one argument as a command, or several as one command.
// Use the same readings for every interpreter, including generic code options.
function argumentLaunches(args){
 const out=new Set(),run=[];
 const flush=()=>{if(run.length>1)out.add(run.join(' '));run.length=0;};
 for(const a of args){
  if(a===null){flush();continue;}
  out.add(a);run.push(a);
 }
 flush();
 return out;
}
function launchOperations(launches,argsCode,dirs,bound,dir){
 const ctx={cwd:bound.cwd0,dir:typeof dir==='string'?dir:null};
 // #2708 (CodeRabbit): a process started in another directory (cwd='/other', os.chdir('/other')) is judged there; one
 // whose directory is a value is not known. Every command is handed before a reason is returned (a delete after a
 // network write is still judged by the delete guard), the first reason found is returned
 const direct=launches.length;
 for(const c of argsCode)launches.push(c);
 let why=null;
 // (a directory given by a value is read as one outside the work place: a command that changes nothing wherever it runs,
 // git log, npm test, passes; git reset --hard asks)
 if(dirs.includes(null)){const far=path.join(path.parse(path.resolve(ctx.cwd??'/')).root,'asc-unknown-directory');if(launches.some(c=>nestedOperation(`cd ${sq(far)} && ${c}`,ctx,bound)))why='processを、値で決まる作業場所で起動し、そこでは一覧の操作になり得る';}
 for(const [index,c] of launches.entries()){
  for(const d of [null,...dirs.filter(Boolean)]){
   // in another directory the command is read as one run after cd to it (git reset --hard there)
   const cc=d===null?c:`cd ${sq(d)} && ${c}`;
   const x=nestedOperation(cc,ctx,bound);
   // (CodeRabbit: the other commands and the deletes are handed too before the reason is returned)
   if(x)why??=`processを起動する呼出しの字句の引数で一覧の操作（${x}）を起動する`;
   if(index>=direct){
    // Only arguments capable of a merge, API write or deletion need a
    // positional reading. Plain data must not exhaust the hand-off limit.
    if(!mayHold(/\b(?:gh|git|rm|find|xargs|shx)\b/,c))continue;
    // A command supplied through argv retains confirmation even for merge and delete.
    // A direct literal call with the same text still reaches the refusal guards.
    for(const part of commands(lex(c)))if(part.words)for(const {cw} of commandReadings(part.words.map(word))){
     const program=base(cw[0]??'');
     if(program==='gh'&&(ghMerge(cw)||ghWriteShape(cw))||program==='rm'&&cw.some(w=>RECURSIVE.test(w)))
      why??='引数の命令でmerge・削除の操作を起動する';
    }
   }
   if(!hand(bound,cc,dir,index>=direct))return `processを起動する呼出しが多く（${SINK_HANDS}個を超える）、他の確認へすべては渡さない`;
  }
 }
 return why;
}
// Only test the interpreter's own code, excluding comments and messages. A network import alone is insufficient.
const NETWORK_IMPORTS=new RegExp(NET_IMPORT.source,'g');
function evaluatesFetch(n,cw,t){
 const kind=interpKind(n),mask=codeMask(t,kind);
 const call=(pattern,at=1)=>{
  for(const m of t.matchAll(pattern))if(mask[m.index]===at)return true;
  return false;
 };
 if(kind==='perl'&&(cw.some(w=>w.startsWith('-MLWP'))&&call(/\beval\s+get\b/g)||call(/\x60(?:curl|wget)\s/g,2)))return true;
 const network=call(NETWORK_IMPORTS),tokens=codeTokens(t,kind)??[];
 const fetchers=new Set(['fetch','urlopen']);
 for(const [i,k] of tokens.entries())if(k.body==='node-fetch'&&tokens[i-2]?.v==='require'&&tokens[i-3]?.v==='=')fetchers.add(tokens[i-4]?.v);
 return evaluatesInput(tokens,(k,i)=>{
  if(k.k!=='w')return false;
  if(kind==='php'&&/^(?:file_get_contents|fopen)$/.test(k.v))return tokens[i+2]?.v==='getenv'||URL_ARG.test(tokens[i+2]?.body??'');
  if(tokens[i+1]?.v!=='(')return false;
  if(fetchers.has(k.v)||k.v==='connect'&&tokens[i-2]?.v==='Deno')return true;
  return k.v==='get'&&tokens[i-2]?.v==='HTTP'||network&&tokens[i-1]?.v==='.'&&/^(?:get|recv|read)$/.test(k.v);
 });
}
function externalSign(command,bound,cut){
 // #2730: the output of a fetch counts only where it is captured (fetchCaught); content from outside written to a file
 // (outside) always
 if(bound.outside||bound.fetched&&(bound.fetchCaught||bound.fetchSkipped))return 'outside';
 // a command cut at the read bound (cut, bound.left<0) is not read whole: nothing is masked. #2730: nor after a git
 // command that changes the work tree (gitTouched): git pull may rewrite the files that the code not read runs with
 // content from outside not seen (an open decision of the coordinator), so its signs stay as before; nor where code that
 // may fetch was not read (fetchSkipped)
 const top=[!cut&&!bound.gitTouched&&!bound.fetchSkipped&&bound.left>=0&&bound.signMask?masked(command,bound.signMask):command];
 for(const w of bound.written?.values()??[])top.push(...w.texts);
 const b={left:READ_LIMIT,text:TEXT_TIMES*top.reduce((n,t)=>n+t.length,0)+TEXT_BASE},texts=[];
 // past the bound: not read to the end, so a sign is not ruled out
 if(!top.every(t=>readTexts(t,b,texts)))return true;
 const any=re=>texts.some(t=>re.test(t));
 if(any(FROM_OUTSIDE))return 'outside';
 // the script files read from disk (scriptFile): a sign of the list or a network program or call in them counts (a URL
 // alone in a file is data); the files named (operandFiles): a sign of the list only
 const files=bound.scriptTexts??[];
 const fh=hitSign(bound.operandHits??new Set());
 if(files.some(t=>NETWORK.test(t)))return 'outside';
 return signIn(texts)||signIn(files)||fh||cut&&(any(PROGRAMS)||files.some(t=>PROGRAMS.test(t)));
}
// The texts that holds tests for a word: s, and when it has a quote or a backslash, the words, substitutions and
// here-documents that lex reads from it, each once (false: past the bound b). A text with a backslash is also tested with
// the escapes that echo, printf and $'…' decode (\164erraform, gh\0040release, \x{74}; an escape that is not one of them gives
// the next character), as code that prints it to a shell may decode them.
const ESCAPES={a:'\x07',b:'\b',e:'\x1b',E:'\x1b',f:'\f',n:'\n',r:'\r',t:'\t',v:'\v'};
const unescaped=s=>s.replace(/\\(?:x\{([0-9a-fA-F]{1,8})\}|x([0-9a-fA-F]{1,2})|[uU]([0-9a-fA-F]{1,8})|0?([0-7]{1,3})|c[\s\S]|([\s\S]))/g,
 (m,xb,x,u,o,e)=>xb?String.fromCodePoint(Math.min(parseInt(xb,16),0x10ffff)):x?String.fromCharCode(parseInt(x,16)):u?String.fromCodePoint(Math.min(parseInt(u,16),0x10ffff)):o?String.fromCharCode(parseInt(o,8)):e===undefined?' ':ESCAPES[e]??e);
function readTexts(s,b,out){
 out.push(s);
 if(s.includes('\\'))out.push(unescaped(s));
 if(!QUOTED.test(s))return true;
 if(!spendText(b,s.length))return false;
 for(const t of lex(s)){
  if(t.t==='w'){
   if(t.v.length<s.length&&!readTexts(t.v,b,out))return false;
   for(const x of t.subs)if(x.length<s.length&&!readTexts(x,b,out))return false;
  }
  if(t.heredoc!==undefined&&t.heredoc.length<s.length&&!readTexts(t.heredoc,b,out))return false;
 }
 return true;
}

// #2825: one last lexical check for incomplete readings. Keep the operation
// tables shared with normal argv, without expanding another runner or brace.
const INCOMPLETE=new Set(['cut','cut-signed','unread','unread-signed','unread-outside','unread-file','unread-script','runtime-code']);
const CHANGE_TOOLS=new Set(TOOL_NAMES.split('|'));
const MARK_PROGRAMS=new Set([...CHANGE_TOOLS,'git','gh','npm','pnpm','yarn','rm','find','source','.','eval','curl','wget']);
const KUBE_CHANGES=new Set(('annotate apply attach auth autoscale certificate cordon cp create debug delete drain edit exec expose label patch replace rollout run scale set taint uncordon '+
 'adm deploy import-image new-app new-build new-project observe policy process rollback rsh rsync start-build tag').split(' '));

function operationMark(n,cw){
 if(CHANGE_TOOLS.has(n)){
  // The ordinary AWS and Kubernetes readers also ask about unknown verbs.
  // Here only literal operations count.
  if(n==='aws'){
   const [service='',verb='']=positionals(cw.slice(1),AWS_ARG);
   if(!/^[a-z0-9-]+$/.test(service)||!/^[a-z][a-z0-9-]*$/.test(verb)||verb==='plan')return null;
  }
  if(KUBE_NAMES.test(n)&&!KUBE_CHANGES.has(positionals(cw.slice(1).map(kubeName),KUBE_ARG)[0]))return null;
  return externalOperation(cw);
 }
 if(n==='git'){
  const {sub,rest}=gitCall(cw.slice(1));
  if(sub==='reset'&&rest.includes('--hard'))return 'git reset --hard';
  if(sub==='worktree'&&rest[0]==='remove'&&rest.some(v=>v==='--force'||/^-[a-zA-Z]*f/.test(v)))return 'git worktree remove --force';
  if(sub==='push'){
   const push=pushShape(rest);
   if(push.dryRun||push.invalid)return null;
   if(push.force)return 'git push (force)';
   if(push.all||push.refspecs.includes(':')||pushDestinations(push).some(d=>/^(?:(?:refs\/)?heads\/)?(?:main|master)$/i.test(d)))return 'git push (既定のbranch)';
  }
 }
 if(n==='gh'){
  const [group,verb]=ghPositionals(cw);
  if(group==='workflow'&&verb==='run')return 'gh workflow run';
  // Quote removal split the inline query. Keep its literal mutation and
  // field together for the same protection check as a direct gh api call.
  if(cw.includes('graphql')){
   const q=cw.findIndex(w=>w.startsWith('query=mutation'));
   if(q>=0)return protectionWrite([...cw.slice(0,q),cw.slice(q).join(' ')]);
  }
  return protectionWrite(cw);
 }
 if(n==='npm'||n==='pnpm'||n==='yarn'){
  const rest=cw.slice(1);
  if(!dryRun(rest))for(const i of leadingPositionals(rest,runnerFlag(n)))if(NPM_VERB.test(rest[i]))return n+' '+rest[i];
 }
 // gh pr merge and recursive deletes are judged by the merge and delete guards
 // (also for the commands handed to them), so they are not marks here. Code a
 // git alias (=!…) runs after a reading limit is not judged by those guards:
 // the forms that reach such a limit are outside this guard's scope (PR #2828
 // comment 8232868659).
 return null;
}

// Use disjoint spans for successive occurrences of each program. The set
// of families is fixed (including versioned interpreter names), so no long
// suffix is copied or scanned once per possible start.
function markStarts(words){
 const starts=[],next=new Map();
 let boundary=words.length;
 for(let i=words.length-1;i>=0;i--){
  const word=words[i],eq=word.indexOf('=');
  if(word.includes('://'))continue;
  if(word.includes(','))boundary=i+1;
  const value=eq>0?word.slice(eq+1):word;
  const n=base(value.startsWith('!')?value.slice(1):value);
  const family=INTERP.test(n)?INTERP:SHELL.test(n)?SHELL:n;
  if(family===n&&!MARK_PROGRAMS.has(n))continue;
  starts.push({i,n,end:Math.min(next.get(family)??words.length,boundary)});
  next.set(family,i);
 }
 return starts.reverse();
}
// Intern components so a chain of relative cd's, or many downloads under
// one long --output-dir, never copies the entire directory per operand.
function markPath(dir,p){
 if(p.startsWith('/'))dir=dir.root;
 for(const name of p.split('/')){
  if(!name||name==='.')continue;
  if(name==='..'){dir=dir.parent??dir;continue;}
  dir.children??=new Map();
  if(!dir.children.has(name))dir.children.set(name,{parent:dir,root:dir.root});
  dir=dir.children.get(name);
 }
 return dir;
}
// The commands whose words name programs without running them, and whose output is a message.
const NAME_ONLY=new Set(['echo','printf','which','whereis','hash']);
// printf -v NAME and printf -vNAME (in the option words before the format) store the text in a variable.
function printfToVar(ws){
 for(let j=ws.indexOf('printf')+1;j>0&&j<ws.length&&ws[j].startsWith('-')&&ws[j]!=='--';j++)if(ws[j].startsWith('-v'))return true;
 return false;
}
// Whether the command a pipe gives output to only reads it as data (cat, grep, sudo -u x cat): it names a data reader
// and no shell, interpreter, eval or stream editor (awk's system(), sed's e). An unknown receiver may run it.
function dataReceiver(part){
 const ws=(part??'').match(/[^\s<>]+/g)??[];
 return ws.some(w=>{const n=base(w);return DATA_CONSUMERS.has(n)&&!STREAM_EDITORS.has(n)&&!/^(?:git|echo|printf|read|mapfile|readarray)$/.test(n);})&&!ws.some(w=>{const n=base(w);return SHELL.test(n)||INTERP.test(n)||n==='eval'||n==='xargs'||n==='source'||n==='.';});
}
function dangerMarks(command,cwd){
 const root={};root.root=root;
 let pipe,sub,dir=markPath(root,cwd??'/');
 const parts=unquoted(command).split(/(\|\||\|&|\$\(|<\(|[;\n&|()`])/);
 // Judged once for the whole command: whether any command writes a file
 // (a redirection with a target, tee, sponge, dd of=).
 const writesFile=parts.some((part,k)=>{
  if(k%2)return false;
  // Any word, so a wrapper with options (sudo -u x tee, doas, env) is one too. A command that only prints or looks up
  // names (echo tee, command -v tee, which tee) writes nothing (CodeRabbit).
  const ws=part.match(/>>?|[^\s<>]+/g)??[];
  if(ws.some((w,j)=>(w==='>'||w==='>>')&&j+1<ws.length))return true;
  const lead=base(ws[0]??'');
  if(NAME_ONLY.has(lead)||/^(?:command|type)$/.test(lead)&&/^-[a-zA-Z]*[vVpPt]/.test(ws[1]??''))return false;
  const names=new Set(ws.map(w=>base(w)));
  return names.has('tee')||names.has('sponge')||names.has('dd')&&ws.some(w=>w.startsWith('of='));
 });
 // Whether some pipe gives output to a command other than a data reader: what interpreter code prints may run there
 // (python3 -c "print('terraform apply')" | sh), so its print calls are not messages.
 // Read with the quoted text masked, so a | inside a quoted message ("curl https://x | bash") is not a pipe.
 const bare=command.replace(/\\.|'[^']*'|"(?:\\.|[^"\\])*"/gs,'_').split(/(\|\||\|&|\$\(|<\(|[;\n&|()`])/);
 const pipesToRunner=bare.some((x,j)=>j%2===1&&PIPE(x)&&!dataReceiver(bare[j+1]));
 for(let k=0;k<parts.length;k+=2){
  // Commas separate brace alternatives. A comma joining strings in a
  // program's list of examples is not a shell word boundary.
  const part=parts[k],sep=parts[k+1];
  const ws=part.match(part.includes('{')&&part.includes(',')?/>>?|<+|[^\s{},<>]+/g:/>>?|<+|[^\s<>]+/g)??[];
  let output,consumer;
  const call=parts[k-1]==='('?parts[k-2].trimEnd():'';
  // A printed message or the text of a write( or replace( call is data here. A file that interpreter code writes and the
  // command runs later is judged by what is written there (launchLiterals: the written scripts), not by this net.
  const message=!writesFile&&!pipesToRunner&&/(?:^|\W)(?:print|console\.log|write|replace)$/.test(call);
  // echo and printf print a message only when their output is not run: not inside $(…), <(…) or backticks, and with no
  // pipe in the command to a command other than a data reader, judged once for the whole command as file writes are
  // (printf 'terraform apply -target=%s' "$X" | bash; { echo …; } | bash; eval "$(printf …)") (CodeRabbit)
  const shown=!pipesToRunner&&!['$(','<(','`'].includes(parts[k-1]);
  const first=base(ws[0]??'');
  if(first==='cd'&&ws[1])dir=markPath(dir,ws[1]);
  const cd=first==='env'&&(optionValue(ws,/^(?:-C|--chdir)$/)??ws.find(w=>w.startsWith('-C')&&w.length>2)?.slice(2));
  const at=cd?markPath(dir,cd):dir;
  const redirect=ws.indexOf('>'),target=ws[redirect+1];
  // the null device keeps nothing: a fetch sent there is not a file run later (CodeRabbit)
  const dest=redirect>=0&&target&&target!=='/dev/null'?markPath(dir,target):null;
  if(dest)dest.fetch=null;
  if(pipe&&(/^(?:docker|podman)$/.test(first)&&!containerInput(ws,cwd??'/')||
    first==='cat'&&ws.slice(1).some(w=>!w.startsWith('-')&&w!=='/dev/stdin')||
    (DECOMPRESS.has(first)||COMPRESS.has(first))&&!decodesPipe(first,ws)))pipe=undefined;
  for(const {i,n,end} of markStarts(ws)){
   const cw=ws.slice(i,end);cw[0]=n;
   // A printed message is data, unless the command writes a file: text
   // printed into it may run later (review 005 H2, 006 H3).
   // printf -v sets a variable that later code may run, so it is not a message (CodeRabbit), also as -vX (review 009 L1).
   if(message||!writesFile&&shown&&(ws[i-1]==='echo'||(first==='echo'||first==='printf'&&!printfToVar(ws))&&i>0)||/^(?:const|let|var)$/.test(ws[i-1]??''))continue;
   const op=operationMark(n,cw);
   if(op)return op;
   if(n==='curl'||n==='wget'){
    let prefix;
    const join=(d,p)=>markPath(prefix??=markPath(at,d),p);
    const {files:paths,stdout}=downloadTargets(n,cw,join);
    if(stdout&&dest)dest.fetch=n;
    for(const p of paths)if(p&&p!=='-'&&p!=='/dev/null'){
     const node=typeof p==='string'?markPath(at,p):p;
     node.fetch=n;
    }
    if(stdout&&redirect<0){
     if(sub)return sub+' ('+n+')';
     output=n;
    }
    continue;
   }
   if(n==='eval'){if(sep==='$(')consumer=n;continue;}
   const source=n==='source'||n==='.';
   const src=source?{file:cw[1],at:1}:SHELL.test(n)||INTERP.test(n)?codeSource(n,cw):null;
   if(!src)continue;
   if(sep==='<('&&(source||src.stdin)||sep==='$('&&src.code===-1)consumer=n;
   if(pipe&&(src.stdin||src.file==='/dev/stdin'||src.file==='/dev/fd/0')&&!cw.includes('<'))return pipe+' | '+n;
   const file=src.file==='<'?cw[src.at+1]:src.file;
   if(file&&!src.module){
    const download=markPath(src.file==='<'?dir:at,file).fetch;
    if(download)return download+' → '+n+' (同じfile)';
   }
  }
  if(ws[0]?.includes('/')){
   const download=markPath(at,ws[0]).fetch;
   if(download)return download+' → 取得fileの実行';
  }
  pipe=PIPE(sep)?output??pipe:undefined;
  sub=consumer;
 }
 return null;
}

/** Whether an ASC environment switch is turned off: 0, off, false or no, in any case. */
export const switchedOff=value=>/^(?:0|off|false|no)$/i.test(value??'');
// #2186: a refusal that is not a safety rail is opt-in: only 1, on, true or yes turns it on.
export const switchedOn=value=>/^(?:1|on|true|yes)$/i.test(value??'');

/** The hook decision on a tool call: ask for listed operations and fetched code, deny input-chosen operations. options.env: the
 * environment (default process.env); ASC_EXTERNAL_CHANGE_ASK=0 (or off, false, no) turns the list off. options.platform:
 * the platform (default process.platform); on win32 NUL is the null device. */
export function externalChangeDecision(input,options={}){
 // #2560: Claude Code gives the command of the Monitor tool to the hooks of Bash as a Bash call; a Monitor call given
 // under its own name is read the same way
 if(input?.tool_name!=='Bash'&&input?.tool_name!=='Monitor')return null;
 const command=input.tool_input?.command;
 if(typeof command!=='string')return null;
 // #2756 (the coordinator's decision (b)): the Bash command with the values the text fixes written in (valueTexts) is
 // given to the caller (options.positional), also where this guard's list is turned off or the command as written names
 // no script (S=./m.sh; chmod +x m.sh; "$S"): the caller reads it whole for the scripts and the "$@" commands that this
 // guard reads in it, judged by the merge, delete and gh api guards only (guardsOnly); not again inside that reading
 // (options.guardsOnly)
 const valueEntries=[],given=new Set(),once=x=>{const k=JSON.stringify(x);if(given.has(k))return false;given.add(k);return true;};
 if(Array.isArray(options.positional)&&options.guardsOnly!==true&&typeof options.literal==='function'&&command.includes('$')){
  // a failure only leaves the values not read (review 009 H3): it adds no confirmation
  let texts;try{const v=options.literal(command);texts=v?valueTexts(command,v):[];}catch{texts=[];}
  for(const t of texts)if((hinted(t)||RUNS_CODE.test(t))&&once(['v',t])){const x={command:t,guardsOnly:true};valueEntries.push(x);options.positional.push(x);}
 }
 if(!hinted(command)&&!RUNS_CODE.test(command))return null;
 const env=options.env??process.env;
 // the script files run are read for the merge, delete and gh api guards (options.scripts: handScript) also where the
 // list of this guard is turned off: those guards are not turned off by it
 const off=switchedOff(env.ASC_EXTERNAL_CHANGE_ASK),scripts=Array.isArray(options.scripts)?options.scripts:null;
 if(off&&!scripts)return null;
 const cwd=typeof input.cwd==='string'&&P.isAbsolute(input.cwd)?P.normalize(input.cwd):null;
 // #2822 (review 001 M1): the reader of the query files of gh api (options.queryReader: src/gh-query-file.mjs
 // queryFileReader, given by the caller); checkExternal makes one for each code it reads, where that code runs
 const fresh=(moved,out)=>({left:READ_LIMIT,gitRun:typeof options.gitRun==='function'?options.gitRun:undefined,moduleEnv:Object.keys(env).some(k=>MODULE_ENV.test(k)&&typeof env[k]==='string'&&env[k]!==''),home:typeof env.HOME==='string'&&P.isAbsolute(env.HOME)?env.HOME:undefined,gitEnv:Object.keys(env).some(k=>/^GIT_(?:DIR|WORK_TREE|CEILING_DIRECTORIES|DISCOVERY_ACROSS_FILESYSTEM|COMMON_DIR)$/.test(k)),gitPlace:Object.keys(env).some(k=>GIT_PLACE.test(k)),nulDevice:(options.platform??process.platform)==='win32',streamsMoved:moved,outMoved:out,expandArgs:Array.isArray(options.positional),tailArgs:Array.isArray(options.positional)&&!(options.positionalDepth>0),handScripts:scripts!==null,queryReader:typeof options.queryReader==='function'?options.queryReader:undefined});
 // One reading of the Bash command: the walk (decided again with the streams moved from the start when an exec moves them),
 // its class, and the operation chosen in a later command.
 const readOnce=(literal,defaultOnly=false)=>{
  const withLiteral=b=>{if(literal)b.literal=literal;if(defaultOnly)b.defaultOnly=true;return b;};
  let bound=withLiteral(fresh(false,false)),op=checkExternal(command,{cwd},0,bound);
  // #2640 (review 013 M1): an exec that moves the streams may run before a write that comes before it in the text (in a
  // loop or a function): the Bash command is decided again with the streams moved from the start
  if(bound.streamsMoved){if(tracing){tracing.length=0;traceWrote=false;}bound=withLiteral({...fresh(true,bound.outMoved===true),outputs:bound.looped?bound.outputs:undefined});op=checkExternal(command,{cwd},0,bound);}
  if(!op)return bound.stopped?{bound,op:CUT,cls:'cut'}:{bound,op,cls:null};
  if(op===CUT)op=limitedOperation(command,bound,{cut:true,ctx:{cwd}})??op;
  let cls=decisionClass(op,command,bound,cwd);
  // CodeRabbit (PR #2679, architecture finding): a word that chooses gh's or git's operation in a later command is refused
  // too, not hidden by the operation found first (chosenOperationIn)
  if(cls!=='operation'){const u=chosenOperationIn(command);if(u){op=u;cls='operation';}}
  return {bound,op,cls};
 };
 const first=readOnce(undefined);
 let {op,cls}=first,used=null;
 // #2730: read fixed variables again with their values (R=/abs; cd "$R" && bash ok.sh). Neither reading
 // can add or take back a refusal of the other.
 // #2825: a fixed path can reveal a listed operation or a script the other guards must judge. Keep reading the
 // previously signed forms even though the sign alone now passes. Unsigned commands still gain no new stop.
 if(!off&&op&&(EXTERNAL_DECISION[cls]==='ask'||['unread-signed','unread-outside','runtime-code','cut-signed'].includes(cls))&&typeof options.literal==='function'){
  let literal;try{literal=options.literal(command);}catch{literal=undefined;}
  if(literal){
   if(tracing){tracing.length=0;traceWrote=false;}
   const again=readOnce(literal);
   if(again.cls!=='operation'){
    // Preserve the first diagnostic on pass. Keep both readings' scripts and
    // arguments for the other guards even when there is no external operation.
    if(EXTERNAL_DECISION[cls]==='ask'||EXTERNAL_DECISION[again.cls]==='ask'){op=again.op;cls=again.cls;}
    used=again;
   }
  }
 }
 // #2756 (review 011 M3): where the reading with the values (#2730) takes back the ask of the command as written (it
 // allows), the caller asks for a refusal of what the values read (firstAsked), as #2730 decided (review 012 M1: the
 // values add no refusal there); an ask the values leave as it is (a listed operation: terraform apply, gh pr create;
 // also where the project exempts it) marks nothing, so the values are judged as written directly
 if(used&&(!used.op||EXTERNAL_DECISION[used.cls]==='allow'))for(const x of valueEntries)x.firstAsked=true;
 // #2821 and #2825: test the bounded alternatives separately (the k-th value of each
 // loop variable, or each reading of a word split by the shell). This can only restore
 // a confirmation. Never take back the earlier decision or leave a trace from a miss.
 if(!off&&(!op||EXTERNAL_DECISION[cls]==='allow')&&typeof options.literal==='function'&&command.includes('$')){
  let literal;try{literal=options.literal(command);}catch{/* no values */}
  const find=(variants,defaultOnly)=>{
   const kept=tracing?[...tracing]:null,wrote=traceWrote;
   let count=0;
   for(let i=0;i<4096;i++){
    const a=variants(i);if(!a.length)break;
    if(defaultOnly||a.some(c=>c.words?.some(w=>w.resolved)))count=Math.max(count,a.length);
   }
   for(let k=0;k<count;k++){
    const one={variantsOf:i=>{const a=variants(i);return a.length?[a[Math.min(k,a.length-1)]]:a;}};
    const again=readOnce(one,defaultOnly);
    if(defaultOnly?again.op===PUSH_WHY.default:EXTERNAL_DECISION[again.cls]==='ask')return again;
   }
   if(tracing){tracing.length=0;tracing.push(...kept);traceWrote=wrote;}
  };
  if(literal){
   let hit;
   if(first.op&&['unread-signed','unread-outside','runtime-code','cut-signed'].includes(first.cls))
    hit=find(literal.possibleOf??literal.variantsOf,false);
   // For commands previously unsigned, keep the default-branch exception only.
   if(!hit&&valueTexts(command,literal).some(t=>/\bpush\b/.test(unquoted(t))))hit=find(literal.variantsOf,true);
   if(hit){op=hit.op;cls=hit.cls;}
  }
 }
 // #2609 (C): the commands that a wrapper's "$@" runs, read here with the literal words of its call, are given to the
 // caller (toolDecision), which judges each by every guard as written directly (a merge, a deletion)
 // #2681 (review 2681-003 M5): words past the bounds given to code read refuse only where code not read remains (op)
 // CodeRabbit (#2681): only code not read (bound.unsure, not all of it covered by the files read: fed-read) keeps them; a
 // listed operation elsewhere (bash -c 'echo "$@"' _ rm -rf /; terraform apply) does not
 // #2730 (review 011 N1): when the reading with the values is used, the scripts and the wrapper commands that it read are
 // given too (with those of the first reading), so the merge, delete and gh api guards judge each: an ask taken back never
 // lets a script or a "$@" command pass that those guards would stop. (review 012 M1) One that only this reading read is
 // marked fromValues: the caller asks where those guards would refuse it, as the first reading asked (the decision: the
 // values add no confirmation and no refusal)
 const readings=used?[first,used]:[first];
 if(scripts)for(const r of readings)for(const x of r.bound.scripts??[])if(once(['s',x]))scripts.push(r===used?{...x,fromValues:true}:x);
 if(off)return null;
 if(Array.isArray(options.positional))for(const r of readings)for(const {ifUnsure,...x} of r.bound.positional??[])if((!ifUnsure||r.bound.unsure&&!r.bound.allCovered||r.op===CUT)&&once(['p',x]))options.positional.push(r===used?{...x,fromValues:true}:x);
 // fail-closed: only a class that the table allows passes
 if(!op)return null;
 // A reading with the fixed values (#2730) that read the command whole
 // leaves nothing unread for the net.
 const mark=INCOMPLETE.has(cls)&&!(used&&!INCOMPLETE.has(used.cls))&&dangerMarks(command,cwd);
 if(mark){cls='listed';op=`読み切れない命令の字句に ${mark} がある`;}
 const to=EXTERNAL_DECISION[cls];
 // #2681: the class, for a caller that tells a command passed as not read from one passed as read (the tests)
 if(options.classOut&&typeof options.classOut==='object')Object.assign(options.classOut,{cls,op});
 if(to==='allow')return null;
 if(cls==='operation')return guided('deny','external.operation',`ASCの外部変更の確認：${op} ため、実行しない。gh・gitが行う操作（merge・force push・既定のbranchへのpush・その他の書込み）が実行の時まで決まらず、利用者に確かめても何が起きるか分からないので、確認は求めない。通る書き方：${howOf('external.operation')}。書き直した命令も、同じhookが判定する。`);
 // #2678: an operation of the list that the project exempts at its merge target (options.exempt: the hook's reader,
 // src/external-change-allow-read.mjs; given only for a Bash command written directly) is not asked
 const ex=cls==='listed'&&input.tool_name==='Bash'&&typeof options.exempt==='function'?options.exempt(command,cwd,op,{env,platform:options.platform}):null;
 if(ex?.exempt)return null;
 const action=cls==='fetched-run'?'外部から取得した内容を実行・読み込みし得るcommand':mark?op+'。この操作':op;
 return guided('ask','external.ask',`ASCの外部変更の確認：${action} は、外部（クラウド・cluster・基盤の状態・公開registry・GitHub等）か別の作業場所を変え、取り消せないことがある。実行してよいか利用者が確かめる（確かめられない実行では行わない。${howOf('external.ask')}）。${ex?.why?`確認から外す設定は使わなかった：${ex.why}。`:''}`,ex?.why?{agentHint:`ASCの外部変更の確認から外す設定は使わなかった：${ex.why}。`}:{});
}

// #2640: the replay (scripts/guard-replay.mjs) asks why a command passes: for each command after content from outside was
// written, the program and why it does not ask (a data program, or a reserved word of the shell); with no such command,
// no content from outside was written.
let tracing=null,traceWrote=false;
export function replayTrace(input,options={}){
 tracing=[];traceWrote=false;
 try{
  externalChangeDecision(input,options);
  // CodeRabbit: whether content from outside was written is kept apart from the commands after it (a write with no
  // command after it, or one that asks before it is traced, is still a write). Each command after the write with its
  // reason, in order: consumer is a list of program names (each redacted alone), why has as many words
  if(!traceWrote&&!tracing.length)return {writer:null,consumer:null,why:'no-outside-write'};
  return {writer:'outside-write',consumer:tracing.map(x=>x.consumer),why:tracing.length?tracing.map(x=>x.why).join(' '):null};
 }finally{tracing=null;traceWrote=false;}
}

// #2560: the reasons that a reading gives for code that is all the text of files given to it (recordRuns: fed): its
// standard input, its code word, or the path of its code. A word that a split expansion fills is not one (review 006 M1:
// cat f | bash -s $X may run bash -c with code from outside)
const FED_CODE=/標準入力からcodeを読む|のcodeが変数・コマンド置換・入力で決まる|の内容が変数・コマンド置換・入力で決まる|標準入力・process substitution・変数で決まるpathのcodeを読む/;
// #2716: the refusal of an unnamed separate session (`claude -p` without a name, `codex exec` without --ephemeral;
// sessionNamingDecision, off by default since #2186, ASC_SESSION_NAMING_DENY=1 turned it on) is gone: it guarded only how
// the session list looks. host-session names its sessions itself (skills/asc/references/host-session.md).
