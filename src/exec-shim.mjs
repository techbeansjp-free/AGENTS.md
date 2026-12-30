/**
 * The exec-time shim for gh and git (opt-in): the rules, without effects. A launcher named gh or git, first on PATH,
 * judges the words the program is really started with, so a wrapper the static hook cannot read (a shell function
 * that shifts its arguments in a loop, python, node, a subagent's shell) does not get past what the hook stops.
 *
 * The table it applies (decided with the owner; nothing stricter than the hook for what the hook can read, except
 * rows 2 to 5, which are stopped only here, at exec time):
 *  1 `gh pr merge` and the GraphQL `enqueuePullRequest` without a valid passed merge-check record: refused (the hook's
 *    own decision, src/merge-guard.mjs and src/merge-evidence.mjs)
 *  2 `gh pr merge --admin`: refused
 *  3 a force push (--force, -f in a cluster such as -fu, --force-with-lease, a +refspec, --mirror): refused
 *    (--force-if-includes alone is not one: git-push(1) makes it a no-op without --force-with-lease)
 *  4 a push to the default branch (main, HEAD:main, :main, --all, the matching refspec :): refused. A push without a
 *    refspec, or with HEAD, has its destination read as git reads it (remote.<name>.push, remote.<name>.mirror,
 *    push.default, the current branch and its upstream); so has a refspec without a colon (explicitPush: a refspec of
 *    remote.<name>.push that matches it, else the branch's upstream with push.default upstream, by the same rule).
 *    Rows 3 and 4 hold for every git command that writes the refs of another repository, not only push: send-pack and
 *    http-push are read by their own options; one whose refs are not in its words (receive-pack, remote-<helper>, a
 *    send-pack reading them from stdin) is refused, except the send-pack a remote helper starts for an https push (it
 *    talks only through its stdin and stdout, so it reaches no repository itself).
 *  5 `gh repo delete`: refused
 *  Rows 3 to 5 hold for the GitHub API too: a `gh api` call (REST or GraphQL) or `gh repo sync --force` that forces a
 *  ref, writes a default branch, deletes the repository, names a ref by an id, or cannot be read is refused by the one
 *  table the hook also uses (src/gh-api-write.mjs ghWriteShape, given the argv and the default branches read here).
 *  Its merge row is row 1: left to the hook's decision, which follows ASC_MERGE_GUARD.
 *  6 what the hook asks to confirm: run, and logged
 *  7 the rest: run
 * Any other refusal of the hook (its deny) is kept as it is. ruleGate (the review gate of the static hook) does not apply
 * here: that is intended.
 */

import {ghWriteShape,WRITE_ROWS,WRITE_KINDS} from './gh-api-write.mjs';
import {howOf,kindsOf} from './write-guidance.mjs';

// The exit code the judge gives the launcher for a refusal. 0 runs the program; any other code is a failed judgement.
export const REFUSED=77;
// The marker file of a shim directory: the launcher skips such a directory when it looks for the real program, so a
// second shim directory (a nested session) or a link to one never starts the launcher again.
export const MARKER='.asc-exec-shim';
export const LOG='log.jsonl';
export const PINNED='pinned.json';
// The file the launcher renews at every call: a session that runs gh or git keeps its directory from being taken as
// stale (src/exec-shim-session.mjs).
export const ALIVE='alive';
// How long the launcher waits for the judge before it treats the judgement as failed (seconds).
export const JUDGE_TIMEOUT_SECONDS=15;

const words=list=>list.map(String);

// --- git ---
// The global options of git (git --help) that take a value as the next word, and those without one.
// The launcher's failed-judgement test (asc_risky) is written from the same lists (GIT_FLAG_CASE).
const GIT_VALUE=new Set(['-C','-c','--git-dir','--work-tree','--namespace','--config-env','--super-prefix','--exec-path','--list-cmds','--attr-source']);
const GIT_FLAG_WORDS=['-p','--paginate','-P','--no-pager','--bare','--no-replace-objects','--no-lazy-fetch','--literal-pathspecs','--glob-pathspecs','--noglob-pathspecs','--icase-pathspecs','--no-optional-locks','--no-advice'];
// The value options also written with their value in the word (--git-dir=<path>).
const GIT_JOINED=['git-dir','work-tree','namespace','config-env','super-prefix','exec-path','list-cmds','attr-source'];
const GIT_FLAG=new RegExp(`^(?:${GIT_FLAG_WORDS.join('|')}|--(?:${GIT_JOINED.join('|')})=.*)$`);
const GIT_FLAG_CASE=[...GIT_FLAG_WORDS,...GIT_JOINED.map(k=>`--${k}=*`)].join('|');

/** The words of a git call split into its global options, the subcommand and the words after it. `config`: the
 * `-c name=value` pairs, `dirs`: the -C values in order. A word before the subcommand that git does not know as a global
 * option ends the reading: `sub` is null then (the judge treats such a call as unknown). */
export function gitCall(args){
 const a=words(args),config=[],dirs=[];
 let i=0;
 for(;i<a.length;i++){
  const w=a[i];
  if(GIT_VALUE.has(w)){
   if(i+1>=a.length)return {sub:null,rest:[],config,dirs,global:a.slice(0,i+1)};
   if(w==='-c')config.push(a[i+1]);
   if(w==='-C')dirs.push(a[i+1]);
   i++;continue;
  }
  if(GIT_FLAG.test(w))continue;
  if(w.startsWith('-'))return {sub:null,rest:a.slice(i),config,dirs,global:a.slice(0,i),option:w};
  break;
 }
 return {sub:i<a.length?a[i]:null,rest:a.slice(i+1),config,dirs,global:a.slice(0,i)};
}

// The options of git push, copied as one table from git v2.50.1 builtin/push.c (cmd_push, `struct option options[]`,
// in its order; OPT__VERBOSITY and OPT_IPVERSION as parse-options.h v2.50.1 expands them). A push is read only by this
// table and git's parse-options rules (parseOptions below): to follow another git version, copy its table again.
// type: bit (OPT_BIT: sets its bits, --no- clears them), bool (OPT_BOOL, OPT_SET_INT: --no- sets 0), string (OPT_STRING,
// OPT_STRING_LIST, OPT_CALLBACK with an argument: the value after = or the next word), optarg (PARSE_OPT_OPTARG: a
// value only after =), cas (--force-with-lease, an optarg read as remote.c parse_push_cas_option reads it: none is a
// lease for every ref, refname[:expect] one for that ref, --no- clears them), flag (a callback without an argument).
// noneg: PARSE_OPT_NONEG. alias: OPT_ALIAS.
// bits: TRANSPORT_PUSH_* by their names here (ALL, MIRROR, FORCE, DRY_RUN, ...). key: the variable a bool or a value sets.
export const PUSH_OPTIONS_GIT_VERSION='v2.50.1';
export const PUSH_OPTIONS=[
 {long:'verbose',short:'v',type:'flag'},
 {long:'quiet',short:'q',type:'flag'},
 {long:'repo',type:'string',key:'repo'},
 {long:'all',type:'bit',bits:['ALL']},
 {long:'branches',alias:'all'},
 {long:'mirror',type:'bit',bits:['MIRROR','FORCE']},
 {long:'delete',short:'d',type:'bool',key:'delete'},
 {long:'tags',type:'bool',key:'tags'},
 {long:'dry-run',short:'n',type:'bit',bits:['DRY_RUN']},
 {long:'porcelain',type:'bit',bits:['PORCELAIN']},
 {long:'force',short:'f',type:'bit',bits:['FORCE']},
 {long:'force-with-lease',type:'cas',key:'lease'},
 {long:'force-if-includes',type:'bit',bits:['FORCE_IF_INCLUDES']},
 {long:'recurse-submodules',type:'string',key:'recurseSubmodules'},
 {long:'thin',type:'bool',key:'thin'},
 {long:'receive-pack',type:'string',key:'receivePack'},
 {long:'exec',type:'string',key:'receivePack'},
 {long:'set-upstream',short:'u',type:'bit',bits:['SET_UPSTREAM']},
 {long:'progress',type:'bool',key:'progress'},
 {long:'prune',type:'bit',bits:['PRUNE']},
 {long:'no-verify',type:'bit',bits:['NO_HOOK']},
 {long:'follow-tags',type:'bit',bits:['FOLLOW_TAGS']},
 {long:'signed',type:'optarg',key:'signed'},
 {long:'atomic',type:'bit',bits:['ATOMIC']},
 {long:'push-option',short:'o',type:'string',key:'pushOption'},
 {long:'ipv4',short:'4',type:'bool',key:'family',noneg:true},
 {long:'ipv6',short:'6',type:'bool',key:'family',noneg:true},
];

/**
 * Reads the words of a git command after its subcommand by an option table (PUSH_OPTIONS) and git's parse-options
 * rules (parse-options.c v2.50.1 parse_long_opt, parse_short_opt, get_value): a long option by its exact name first
 * (--no-force is the negation of --force), else by its unique prefix (--set is --set-upstream; an alias counts as its
 * option); --no-<name> clears what <name> sets (every bit of an OPT_BIT, so --no-mirror also clears FORCE),
 * --no-no-<name> sets a negative option (--no-no-verify); a NONEG option has no --no- form; the last word wins. A
 * one-letter bundle (-fu, -ox) is read letter by letter, a letter with a value taking the rest of the word or the next
 * word; a bundle that spells a long option (-force) stops git (check_typos). Options may come after the positional
 * words; `--` and `--end-of-options` end them. Returns {bits:Set, values:{key:value}, positional,
 * error}: error is the first word git stops at (an ambiguous prefix, an unknown option, a value given to an option that
 * takes none, a missing value, --no- of a NONEG option, -h): git then exits 129 and does nothing, else null. The words
 * after it are still read, as if git went on (the shim judges what they would do).
 */
export function parseOptions(table,args){
 const a=words(args),bits=new Set(),values={},positional=[];
 // get_value: what an option does, unset (--no-) or not, with its value (after =, or undefined)
 const apply=(opt,unset,value,next)=>{
  const o=aliasTarget(table,opt);
  if(unset&&value!==undefined)return false;
  if(unset&&o.noneg)return false;
  if(o.type==='bit'){if(value!==undefined)return false;for(const b of o.bits){if(unset)bits.delete(b);else bits.add(b);}return true;}
  if(o.type==='bool'||o.type==='flag'){if(value!==undefined)return false;if(o.key)values[o.key]=!unset;return true;}
  if(o.type==='optarg'){values[o.key]=!unset;return true;}
  // parse_push_cas_option: --no- clears every lease; no value leases every ref (use_tracking_for_rest); a value adds an
  // entry for its refname (before :), which leases that ref only (an empty refname matches none)
  if(o.type==='cas'){
   const c=values[o.key]??={rest:false,refs:[]};
   if(unset){c.rest=false;c.refs=[];}
   else if(value===undefined)c.rest=true;
   else c.refs.push(value.split(':')[0]);
   return true;
  }
  if(o.type==='string'){
   if(unset){values[o.key]=null;return true;}
   if(value===undefined){value=next();if(value===undefined)return false;}
   values[o.key]=value;return true;
  }
  return false;
 };
 let error=null,end=false;
 // The first word git stops at is kept; the words after it are still read (the shim judges every word it sees).
 const stop=v=>{if(error===null)error=v;};
 for(let i=0;i<a.length;i++){
  const w=a[i],next=()=>i+1<a.length?a[++i]:undefined;
  if(end||!w.startsWith('-')||w==='-'){positional.push(w);continue;}
  // parse_options_step: -- and --end-of-options end the options; --help, --help-all, -h and a lone
  // --git-completion-helper show the usage (git does nothing else)
  if(w==='--'||w==='--end-of-options'){end=true;continue;}
  if(w==='--help'||w==='--help-all'||w.startsWith('--git-completion-helper')){stop(w);continue;}
  if(w.startsWith('--')){
   const arg=w.slice(2),found=longOption(table,arg);
   if(!found||!apply(found.opt,found.unset,found.value,next))stop(w);
   continue;
  }
  if(w==='-h'){stop(w);continue;}
  for(let k=1;k<w.length;k++){
   const opt=table.find(t=>t.short===w[k]);
   if(!opt){stop(w);break;}
   if(opt.type==='string'){
    const rest=w.slice(k+1);
    if(!apply(opt,false,rest===''?undefined:rest,next))stop(w);
    break;
   }
   if(!apply(opt,false,undefined,next)){stop(w);break;}
   // check_typos: a bundle of three letters or more that begins a long option's name (-force, -dry) or no- is a long
   // option written with one dash: git stops (exit 129)
   if(k===1&&w.length>2&&typo(table,w.slice(1))){stop(w);break;}
  }
 }
 return {bits,values,positional,error};
}
// parse_long_opt: the option a long word (without its --) names, {opt, unset, value}, or null where git stops.
function longOption(table,arg){
 const eq=arg.indexOf('='),name=eq<0?arg:arg.slice(0,eq),value=eq<0?undefined:arg.slice(eq+1);
 let start=name,unset=false,noNo=false;
 if(start.startsWith('no-')){start=start.slice(3);if(start.startsWith('no-')){start=start.slice(3);noNo=true;}else unset=true;}
 let abbrev=null,ambiguous=false;
 const sameOption=(x,y)=>x===y||x.alias===y.long||y.alias===x.long||(x.alias&&x.alias===y.alias);
 const register=(opt,u)=>{if(abbrev&&!(abbrev.unset===u&&sameOption(abbrev.opt,opt)))ambiguous=true;abbrev={opt,unset:u};};
 for(const opt of table){
  let long=opt.long,optUnset=false;
  if(long.startsWith('no-')){long=long.slice(3);optUnset=true;}
  else if(noNo)continue;
  const allow=!aliasTarget(table,opt).noneg;
  if((unset!==optUnset)&&!allow)continue;
  if(start===long)return {opt,unset:unset!==optUnset,value};
  if(long.startsWith(start))register(opt,unset!==optUnset);
  // "negated and abbreviated very much": --n, --no, --no- name the negation of every option that has one
  if(allow&&'no-'.startsWith(name))register(opt,!optUnset);
 }
 if(ambiguous||!abbrev)return null;
 return {...abbrev,value};
}
const typo=(table,arg)=>arg.length>=3&&(arg.startsWith('no-')||table.some(o=>o.long.startsWith(arg)));
// OPT_ALIAS: the option an alias stands for.
const aliasTarget=(table,o)=>o.alias?table.find(t=>t.long===o.alias):o;

/** Reads a git push's words after `push` (PUSH_OPTIONS, parseOptions). Returns {force, all, mirror, delete, dryRun,
 * setUpstream, invalid, repository, refspecs (with refs/tags/* for --tags)}. force: FORCE (-f, --force, --mirror), --force-with-lease, MIRROR (a
 * mirror push may delete and rewrite every ref) or a +refspec. invalid: git stops at a word before it pushes (an
 * ambiguous prefix such as --fo, an unknown option, ...): it pushes nothing. The repository is the first positional
 * word, or, without one, the value of --repo (git push: "equivalent to the <repository> argument; if both are
 * specified, the command-line argument takes precedence"; the last --repo wins). */
export function pushShape(rest){
 const {bits,values,positional,error}=parseOptions(PUSH_OPTIONS,rest);
 // --tags: builtin/push.c appends refs/tags/* to the refspecs, so a push with --tags and no refspec sends the tags only
 // (the configuration's refspecs and push.default are not read)
 const refspecs=[...positional.slice(1),...values.tags?['refs/tags/*']:[]];
 return {
  // a lease of every ref, or of a named one (read as forcing on the safe side: which destination it names is not read)
  force:bits.has('FORCE')||bits.has('MIRROR')||!!values.lease&&(values.lease.rest||values.lease.refs.some(r=>r!==''))||refspecs.some(s=>s.startsWith('+')),
  all:bits.has('ALL'),mirror:bits.has('MIRROR'),delete:!!values.delete,dryRun:bits.has('DRY_RUN'),setUpstream:bits.has('SET_UPSTREAM'),
  invalid:error!==null,
  // An empty --repo= names no repository: git then pushes to the remote it picks itself (pushRemote).
  repository:positional[0]??(values.repo||null),refspecs,
 };
}

// The long options of git send-pack (git send-pack -h). flag: what it turns on (--no-<name> turns it off again); value:
// the next word is its value (unless given with =); the others take a value only with =. git's option parser takes a
// unique prefix of a long option and reads options after the positionals too.
const SEND_PACK_LONG={verbose:{},quiet:{},'receive-pack':{value:true},exec:{value:true},remote:{value:true},all:{flag:'all'},
 'dry-run':{},mirror:{flag:'mirror'},force:{flag:'force'},signed:{},'push-option':{value:true},progress:{},thin:{},atomic:{},
 'stateless-rpc':{flag:'stateless'},stdin:{flag:'stdin'},'helper-status':{},'force-with-lease':{flag:'lease'},'force-if-includes':{}};
const SEND_PACK_SHORT={v:null,q:null,n:null,f:'force'};
/** Reads a git send-pack's words after `send-pack`: {force, all, stateless, stdin, unread, repository, refspecs}. An
 * option it does not know (or an ambiguous prefix) makes it unread. */
export function sendPackShape(rest){
 const on={all:false,mirror:false,force:false,stateless:false,stdin:false,lease:false},positional=[],r=words(rest);
 let unread=false;
 for(let i=0;i<r.length;i++){
  const w=r[i];
  if(w==='--'){positional.push(...r.slice(i+1));break;}
  if(!w.startsWith('-')||w==='-'){positional.push(w);continue;}
  if(w.startsWith('--')){
   const body=w.slice(2).split('=')[0],negated=body.startsWith('no-'),name=negated?body.slice(3):body;
   const names=Object.hasOwn(SEND_PACK_LONG,name)?[name]:name?Object.keys(SEND_PACK_LONG).filter(o=>o.startsWith(name)):[];
   if(names.length!==1){unread=true;continue;}
   const option=SEND_PACK_LONG[names[0]];
   if(option.flag)on[option.flag]=!negated;
   if(option.value&&!negated&&!w.includes('='))i++;
   continue;
  }
  for(const c of w.slice(1)){
   if(!Object.hasOwn(SEND_PACK_SHORT,c)){unread=true;break;}
   if(SEND_PACK_SHORT[c])on[SEND_PACK_SHORT[c]]=true;
  }
 }
 const refspecs=positional.slice(1);
 // Without a ref (and without --all, --mirror or --stdin), send-pack updates every ref both sides have (the default
 // branch among them).
 return {force:on.force||on.mirror||on.lease,all:on.all||on.mirror,stateless:on.stateless,stdin:on.stdin,unread,delete:false,
  matching:!refspecs.length&&!on.all&&!on.mirror&&!on.stdin,repository:positional[0]??null,refspecs};
}
/** Reads a git http-push's words after `http-push`, as http-push reads them: options (exact words) up to the first ref,
 * the first other word is the repository, every word from the next one on is a ref. */
export function httpPushShape(rest){
 const out={force:false,all:false,delete:false,unread:false,repository:null,refspecs:[]},r=words(rest);
 for(let i=0;i<r.length;i++){
  const w=r[i];
  if(w.startsWith('-')){
   if(w==='--all')out.all=true;
   else if(w==='--force')out.force=true;
   else if(w==='-d')out.delete=true;
   else if(w==='-D')out.delete=out.force=true;
   else if(!['--dry-run','--verbose','--helper-status'].includes(w))out.unread=true;
   continue;
  }
  if(out.repository===null){out.repository=w;continue;}
  out.refspecs=r.slice(i);break;
 }
 out.matching=!out.refspecs.length&&!out.all;
 if(out.refspecs.some(s=>s.startsWith('+')))out.force=true;
 return out;
}
// git svn and git p4 commands that write to the other repository.
const SVN_WRITE=new Set(['dcommit','set-tree','commit-diff','branch','tag']);
/**
 * The shape of a git call that writes the refs of another repository, or null for a subcommand that writes none. A
 * command whose refs are not in its words (receive-pack and the remote helpers read them from stdin) is unread.
 */
export function remoteWriteShape(sub,rest){
 if(sub==='push'){const shape=pushShape(rest);return {...shape,matching:shape.refspecs.some(s=>s.replace(/^\+/,'')===':')};}
 if(sub==='send-pack')return sendPackShape(rest);
 if(sub==='http-push')return httpPushShape(rest);
 const first=words(rest)[0];
 if(sub==='receive-pack'||/^remote-./.test(sub??'')||sub==='svn'&&SVN_WRITE.has(first)||sub==='p4'&&first==='submit')return {unread:true,refspecs:[]};
 return null;
}
// The words that may start a command remoteWriteShape reads, for the loose tests (mayBeStopped, the launcher's asc_risky).
const REMOTE_WRITE_WORD=w=>w.includes('push')||w==='send-pack'||w==='receive-pack'||/^remote-./.test(w)||w==='svn'||w==='p4';

// A git configuration key as git compares it: the section and the name in lower case, a subsection as written.
const configKey=key=>{const a=key.indexOf('.'),b=key.lastIndexOf('.');return a<0?key.toLowerCase():a===b?key.toLowerCase():`${key.slice(0,a).toLowerCase()}${key.slice(a,b)}${key.slice(b).toLowerCase()}`;};
/** A `name=value` (or `name`, which is true) as a [key, value] pair. */
export const configPair=text=>{const s=String(text),eq=s.indexOf('=');return eq<0?[configKey(s),undefined]:[configKey(s.slice(0,eq)),s.slice(eq+1)];};
const truthy=value=>value===undefined||!/^(?:false|no|off|0+|)$/i.test(value);
const lastValue=(config,key)=>{let found;for(const [k,v] of config)if(configKey(k)===key)found=v;return found;};
/** The remote a push goes to, as git picks it: the repository in its words, else branch.<current>.pushRemote,
 * remote.pushDefault, branch.<current>.remote, the only remote defined, origin. config: [key, value] pairs, a later one winning. */
export function pushRemote(config,{repository=null,current=null}={}){
 return repository??(current&&lastValue(config,`branch.${current}.pushremote`))??lastValue(config,'remote.pushdefault')??(current&&lastValue(config,`branch.${current}.remote`))??soleRemote(config)??'origin';
}
// remote.c remotes_remote_for_branch: without a remote of the branch, the only remote the configuration defines (a
// remote.<name>.<key> entry makes one), else origin.
function soleRemote(config){
 const names=new Set();
 for(const [k] of config){const a=k.indexOf('.'),b=k.lastIndexOf('.');if(a>0&&b>a&&k.slice(0,a).toLowerCase()==='remote')names.add(k.slice(a+1,b));}
 return names.size===1?[...names][0]:null;
}
/**
 * Whether a push to the remote named `remote` goes to the repository its fetch refs (and refs/remotes/<remote>/HEAD)
 * come from, from what git itself resolves (the judge asks `git remote get-url --all <remote>` and
 * `git remote get-url --push --all <remote>`): true only when both answered (an array; null for a failed call), each
 * holds exactly one url, the two are the same, and that url is not the remote's own name (git reads a name without a
 * url as a path: after an empty remote.<remote>.url resets the list, get-url prints the name). git applies every rule
 * that makes a push go elsewhere (pushurl, a second url, insteadOf and pushInsteadOf, the reset by an empty value, the
 * files of .git/remotes): the shim does not copy them. Otherwise the judge takes the HEAD of every remote as a default
 * branch, as for a URL or a path.
 */
export function pushesWhereFetched(remote,fetchUrls,pushUrls){
 if(!Array.isArray(fetchUrls)||!Array.isArray(pushUrls)||fetchUrls.length!==1||pushUrls.length!==1)return false;
 const [url]=fetchUrls;
 return typeof url==='string'&&url!==''&&url===pushUrls[0]&&url!==remote;
}
/**
 * What a push without a refspec sends, as git reads its configuration: {mirror, refspecs}. config: [key, value] pairs,
 * a later one winning (the order git config --list prints, the -c values last); current: the current branch, or null.
 * remote.<name>.push gives the refspecs; else push.default: matching is every branch both sides have (:), current the
 * current branch, upstream its upstream, simple (the default) the current branch: git refuses a push to the upstream's
 * remote whose upstream has another name, and pushes the current branch to any other remote, so a differently named
 * upstream (a branch made from origin/main) is never written.
 */
export function impliedPush(config,{repository=null,current=null}={}){
 const pairs=config.map(([k,v])=>[configKey(k),v]);
 const get=key=>{let found;for(const [k,v] of pairs)if(k===key)found=[v];return found;};
 const value=key=>get(key)?.[0];
 const remote=pushRemote(config,{repository,current});
 const mirror=get(`remote.${remote}.mirror`)!==undefined&&truthy(value(`remote.${remote}.mirror`));
 const configured=pairs.filter(([k,v])=>k===`remote.${remote}.push`&&v!==undefined).map(([,v])=>v);
 if(configured.length)return {mirror,refspecs:configured};
 const mode=(value('push.default')??'simple').toLowerCase();
 if(mode==='nothing')return {mirror,refspecs:[]};
 if(mode==='matching')return {mirror,refspecs:[':']};
 if(!current)return {mirror,refspecs:[]};
 const upstream=upstreamRefspec(pairs,current);
 if(mode==='current')return {mirror,refspecs:[current]};
 if(mode==='upstream'||mode==='tracking')return {mirror,refspecs:upstream?[upstream]:[]};
 return {mirror,refspecs:[current]};
}

/**
 * What the table needs to read a git call that writes the refs of another repository (shimShape's options): the default
 * branches of its destination (main, master and refs/remotes/<remote>/HEAD of the remote a push goes to, as git picks
 * it: its words (also --repo), else pushRemote's configuration; for a URL, a path, a remote whose HEAD is not known, or
 * one that git does not resolve to the same single url to fetch and to push (pushesWhereFetched), the HEAD of every
 * remote), and, for a push, the current branch and the configuration git reads (git config --list: the files, the
 * environment and -c). The one reading of the exec-time judge (src/exec-shim-judge.mjs) and of the hook's push
 * confirmation (src/external-change-guard.mjs), so both read the same destination. git(globals, args): runs the real git
 * with the call's global options (-C, -c …) and gives {status, stdout}, or null when it could not run. Throws when the
 * configuration of a push cannot be read (a failed judgement: the caller decides on the safe side).
 */
// git(globals, args): {status, stdout, error, signal} as spawnSync gives them, or null for a call that could not run.
export function gitContext(args,git){
 const g=gitCall(args),names=new Set(['main','master']);
 const shape=remoteWriteShape(g.sub,g.rest);
 if(!shape||shape.unread)return {defaultBranches:[...names]};
 const text=(more)=>{const r=git(g.global,more);return r&&r.status===0&&typeof r.stdout==='string'?r.stdout.trim():null;};
 const out={};
 let remote=null;
 if(g.sub==='push'){
  out.current=text(['symbolic-ref','--quiet','--short','HEAD']);
  const listed=git(g.global,['config','-z','--list']);
  // Unread configuration is a failed judgement (the launcher refuses the push; the hook reads the push by its words)
  // only for a push whose destination comes from it alone (no refspec: push.default, remote.<name>.push and the
  // upstream pick it). A push that names its refspecs is read from its words with the -c values (a work branch is not
  // refused for it; one that names a default branch or forces is refused by its words). Only git ending on its own
  // with an error (a broken config) is read that way: a call that did not end (timeout, signal, spawn error; null) is a
  // failed judgement, since the real git may read the configuration.
  const read=listed?configListRead(listed):'failed';
  if(read!=='read'){
   if(read==='failed'||!shape.refspecs.length&&!shape.all&&!shape.mirror)throw Error('git config --list failed');
   out.config=g.config.map(configPair);
  }
  else out.config=listed.stdout.split('\0').filter(Boolean).map(e=>{const n=e.indexOf('\n');return n<0?[e,undefined]:[e.slice(0,n),e.slice(n+1)];});
  remote=pushRemote(out.config,{repository:shape.repository,current:out.current});
 }
 // The urls as git resolves them, with the same global options as the push (a failed call is null: not the same).
 const urls=more=>{const t=text(['remote','get-url',...more,'--',remote]);return t===null?null:t.split('\n').filter(Boolean);};
 const named=remote&&/^[A-Za-z0-9._-]+$/.test(remote)&&pushesWhereFetched(remote,urls(['--all']),urls(['--push','--all']));
 const head=named?text(['symbolic-ref','--quiet','--short',`refs/remotes/${remote}/HEAD`]):null;
 if(head?.startsWith(`${remote}/`))names.add(head.slice(remote.length+1));
 else for(const name of (text(['for-each-ref','--format=%(symref:lstrip=3)','refs/remotes/*/HEAD'])??'').split('\n'))if(name)names.add(name);
 return {defaultBranches:[...names],...out};
}
/**
 * The hook's reading of a git push (the words after git, launchers and wrappers taken off): 'force' or 'default' by
 * shimShape's rows 3 and 4 (the same table as the exec-time shim, on the same context: gitContext), else null (a push to
 * a work branch, git push --delete of a work branch, every other git command). Only these forms are asked: a force
 * push, a push whose destination is a default branch (from its refspecs and from its configuration), and the deletion
 * of a default branch; a dry run (--dry-run, -n) writes nothing and a push with an ambiguous option prefix stops in git:
 * neither is asked. context: gitContext's answer, or null when it could not be read: then the push is read by its
 * words alone (its own -c values, main and master, no current branch), so what only the configuration decides (a push
 * without refspecs, HEAD) is not asked: the hook asks only for what it reads as one of the three forms (the owner's
 * condition: no confirmation that is not needed); the exec-time shim judges such a push with what git reads when it runs.
 */
export function hookPushShape(args,context){
 const a=words(args),g=gitCall(a);
 if(g.sub!=='push')return null;
 // A dry run (--dry-run, -n) writes nothing, and git stops at an ambiguous option prefix (--fo: --force-if-includes or
 // --follow-tags) before it pushes: neither is asked (the shim, which reads no such exception, judges it).
 const shape=pushShape(g.rest);
 if(shape.dryRun||shape.invalid)return null;
 const row=shimShape('git',a,context??{});
 return row==='force'||row==='default'?row:null;
}
// The refspec that sends the branch b (a short name, or refs/heads/<b>) to its upstream (branch.<b>.merge), or null.
// pairs: [key, value] with keys as configKey gives them, a later one winning.
function upstreamRefspec(pairs,b,spec=b){
 const name=b.startsWith('refs/heads/')?b.slice(11):b.startsWith('refs/')?null:b;
 let merge;for(const [k,v] of pairs)if(name!==null&&k===`branch.${name}.merge`)merge=v;
 return merge?`${spec}:${merge}`:null;
}
// The text that the * of a refspec side matched in a full ref name, or null (git expands one *, / included).
function globPart(pattern,ref){
 const star=pattern.indexOf('*');
 if(star<0)return pattern===ref?'':null;
 const head=pattern.slice(0,star),tail=pattern.slice(star+1);
 return ref.length>=head.length+tail.length&&ref.startsWith(head)&&ref.endsWith(tail)?ref.slice(head.length,ref.length-tail.length):null;
}
// How a git config --list call ended: 'read', 'broken' (git ended on its own with an error: a configuration it cannot
// read), 'failed' (it did not end: a timeout, a signal, a spawn error).
export function configListRead(listed){
 if(listed.error||listed.signal!=null||typeof listed.status!=='number')return 'failed';
 return listed.status===0?'read':'broken';
}
/**
 * The refspecs that a push given refspecs sends, as git maps a refspec without a colon (git push: ":<dst> can be
 * omitted ... such a push will update a ref that <src> normally updates without any <refspec> on the command line"):
 * by a refspec of remote.<remote>.push whose source matches it (its + forces this push too), else with push.default
 * upstream or tracking by the upstream of that branch (branch.<name>.merge), else to the same name. The same rule
 * gives the upstream of a push without refspecs (impliedPush, upstreamRefspec). HEAD, @, a negative refspec and one
 * with a colon are kept; so is every refspec of a --delete (git deletes the name as written).
 * Which ref a short source names is not read (git takes the first that exists of <name>, refs/<name>, refs/tags/<name>,
 * refs/heads/<name>, refs/remotes/<name>, refs/remotes/<name>/HEAD: heads/feature is refs/heads/feature, origin/main
 * refs/remotes/origin/main), so every one of them is read and their destinations are joined: the safe side. For each, a
 * matching refspec of remote.<remote>.push gives its destination; one that a negative refspec (^ref) of the remote also
 * matches gives the next rule's destination too (the safe side); a refspec of remote.<remote>.push whose source is a short
 * name is read as matching the name as written, besides the next rule (git matches the full name only: the safe side).
 * config: [key, value] pairs, a later one winning.
 */
export function explicitPush(refspecs,config,{repository=null,current=null,remove=false}={}){
 if(remove)return refspecs;
 const pairs=config.map(([k,v])=>[configKey(k),v]);
 const remote=pushRemote(config,{repository,current});
 let mode='simple';for(const [k,v] of pairs)if(k==='push.default'&&v!==undefined)mode=v.toLowerCase();
 const configured=pairs.filter(([k,v])=>k===`remote.${remote}.push`&&v!==undefined).map(([,v])=>v);
 const negative=configured.filter(c=>c.startsWith('^')).map(c=>c.slice(1));
 const upstreamMode=mode==='upstream'||mode==='tracking';
 return refspecs.flatMap(spec=>{
  const plus=spec.startsWith('+'),s=plus?spec.slice(1):spec;
  if(s.includes(':')||s===''||s==='HEAD'||s==='@'||s.startsWith('^'))return [spec];
  const fulls=s.startsWith('refs/')?[s]:[`refs/${s}`,`refs/tags/${s}`,`refs/heads/${s}`,`refs/remotes/${s}`,`refs/remotes/${s}/HEAD`];
  const out=new Set();
  const next=ref=>{const r=upstreamMode&&ref.startsWith('refs/heads/')?upstreamRefspec(pairs,ref,spec):null;out.add(r??spec);};
  for(const ref of fulls){
   let exact=false;
   for(const c of configured){
    const forced=c.startsWith('+'),cs=forced?c.slice(1):c,colon=cs.lastIndexOf(':');
    if(colon<0)continue;
    const src=cs.slice(0,colon),dst=cs.slice(colon+1),short=!src.startsWith('refs/');
    const m=globPart(src,short?s:ref);
    if(m===null)continue;
    out.add(`${plus||forced?'+':''}${s}:${dst.replace('*',m)}`);
    if(!short)exact=true;
   }
   if(!exact||negative.some(n=>globPart(n,ref)!==null))next(ref);
  }
  return [...out];
 });
}

/** The destinations a push names by its refspecs, as written (src:dst and :dst give dst; a name, also a glob, is its own
 * destination). A refspec of HEAD or @ alone goes to the branch of the same name as the current one (current; not read
 * without it). A negative refspec (^ref) only takes refs out, and names none. */
export function pushDestinations(shape,{current=null}={}){
 const out=[];
 for(const spec of shape.refspecs){
  // git splits a refspec at its last colon: a ref name holds none, a source revision may (:/msg, HEAD@{… 10:00}).
  const s=spec.replace(/^\+/,''),colon=s.lastIndexOf(':');
  if(colon>=0){out.push(s.slice(colon+1));continue;}
  if(s==='HEAD'||s==='@'){if(current)out.push(current);continue;}
  if(s===''||s.startsWith('^'))continue;
  out.push(s);
 }
 return out;
}
/**
 * Whether a push destination, as written, may write refs/heads/<b> for a branch b of `branches`. It is read as a full
 * ref name: git takes a destination under refs/ as written and a short one as refs/<x> or refs/heads/<x> (heads/main and
 * main are refs/heads/main); a name refs/<x> outside refs/heads/ is also read as refs/heads/<x>, on the safe side. A *
 * stands for any text, / included, on either side of the refspec, as git expands a glob refspec (refs/h*:refs/h* sends
 * refs/heads/main to refs/heads/main): a destination glob that matches the full name of a branch of `branches` writes
 * it. Matching the full name, not a name with refs/ taken off, is what reads refs/h* as reaching refs/heads/. Compared
 * without case, on the safe side, as src/gh-api-write.mjs compares a ref (a host on a file system without case may take
 * Main for main).
 */
export function writesBranch(destination,branches){
 const d=String(destination).replace(/^\+/,'');
 if(d==='')return false;
 const full=d.startsWith('refs/')?[d,`refs/heads/${d.slice(5)}`]:[`refs/${d}`,`refs/heads/${d}`];
 const pattern=text=>new RegExp(`^${text.split('*').map(x=>x.replace(/[.+?^${}()|[\]\\]/g,'\\$&')).join('.*')}$`,'i');
 return full.some(name=>{const p=pattern(name);return branches.some(b=>p.test(`refs/heads/${b}`));});
}

// Builtin subcommands of git (git --list-cmds=builtins): an alias of the same name is never used. Another subcommand is a
// program git-<name> (run before an alias of that name) or an alias: the judge reads which (it asks the real git for
// its whole builtin list), and a failed judgement treats it as possibly stopped.
export const GIT_BUILTIN=new Set(['add','am','apply','archive','bisect','blame','branch','bundle','checkout','cherry','cherry-pick','clean','clone','commit','config','diff','difftool','fetch','format-patch','fsck','gc','grep','help','init','log','ls-remote','maintenance','merge','mv','notes','pull','push','range-diff','rebase','reflog','remote','repack','replace','reset','restore','revert','rm','shortlog','show','sparse-checkout','stash','status','switch','tag','version','worktree','rev-parse','rev-list','cat-file','ls-files','ls-tree','merge-base','describe','for-each-ref','show-ref','symbolic-ref','update-ref','var','check-ignore','check-ref-format','name-rev','count-objects','hash-object','read-tree','write-tree','commit-tree','update-index','diff-tree','diff-index','diff-files','verify-commit','verify-tag','whatchanged']);

// One word quoted as git's sq_quote writes it, from i: [text, the index after it], or null.
function sqWord(text,i){
 if(text[i]!=='\'')return null;
 let out='';
 for(i++;;){
  const end=text.indexOf('\'',i);
  if(end<0)return null;
  out+=text.slice(i,end);i=end+1;
  if(text.startsWith("\\''",i)){out+="'";i+=3;continue;}
  return [out,i];
 }
}
// The configuration the call carries in its environment (GIT_CONFIG_PARAMETERS, then GIT_CONFIG_COUNT with
// GIT_CONFIG_KEY_<n> and GIT_CONFIG_VALUE_<n>, as git reads them), as -c words: the guards read it as written in the
// command. null when it cannot be read.
export function envConfigWords(env){
 const out=[];
 const params=env.GIT_CONFIG_PARAMETERS;
 if(params){
  // As git writes it: words separated by spaces, each 'key'='value', 'key' or 'key=value' (an older git), quoted by
  // sq_quote (a ' inside is '\''). Anything else is not read (git itself rejects it).
  for(let i=0;;){
   while(params[i]===' ')i++;
   if(i>=params.length)break;
   const key=sqWord(params,i);
   if(!key)return null;
   i=key[1];
   let pair=key[0];
   if(params[i]==='='){const value=sqWord(params,i+1);if(!value)return null;pair=`${key[0]}=${value[0]}`;i=value[1];}
   if(i<params.length&&params[i]!==' ')return null;
   out.push('-c',pair);
  }
 }
 if(env.GIT_CONFIG_COUNT!==undefined&&env.GIT_CONFIG_COUNT!==''){
  const count=Number(env.GIT_CONFIG_COUNT);
  if(!Number.isInteger(count)||count<0||count>1000)return null;
  for(let i=0;i<count;i++){
   const key=env[`GIT_CONFIG_KEY_${i}`],value=env[`GIT_CONFIG_VALUE_${i}`];
   if(!key||value===undefined)return null;
   out.push('-c',`${key}=${value}`);
  }
 }
 return out;
}

// --- gh ---
const GH_VALUE=new Set(['-R','--repo','--hostname']);
// The same options with their value in the word (-Ro/r, --repo=o/r, --hostname=h).
const GH_VALUE_JOINED=/^(?:-R.|--repo=|--hostname=)/;
// The top-level commands of gh without subcommands: the word after one is its argument (gh api <endpoint>).
const GH_LEAF=new Set(['api','browse','status','completion','licenses','version','help','accessibility']);
/**
 * The command and subcommand of a gh call (the first two words that are not flags or flag values). `option`: the first
 * flag before the subcommand that the table does not hold (GH_VALUE with its value, or -R<value>, --repo=…,
 * --hostname=…; after a command of GH_LEAF its flags are its own): see unknownLeadingOption.
 */
export function ghCall(args){
 const a=words(args),found=[];
 let option;
 for(let i=0;i<a.length&&found.length<2;i++){
  const w=a[i];
  if(GH_VALUE.has(w)){i++;continue;}
  // After a command without subcommands (gh api's flags and endpoint), the flags are that command's own.
  if(w.startsWith('-')){if(option===undefined&&!GH_LEAF.has(found[0])&&!GH_VALUE_JOINED.test(w))option=w;continue;}
  found.push(w);
 }
 return {cmd:found[0]??null,sub:found[1]??null,words:a,...(option!==undefined?{option}:{})};
}
// The words of a gh call that may make one of rows 1–5 (mayBeStopped).
const GH_STOP_WORD=w=>w==='merge'||w==='delete'||w==='api'||w==='sync'||w==='--admin';

/**
 * #2675 (owner-side decision A): the one rule for an option before the subcommand that the tables do not hold (gitCall,
 * ghCall). It may take the next word as its value, so which word is the subcommand (or an alias, or an external
 * command) cannot be told: such a call may be a stopped operation and is refused (row optionUnread). Returns that option,
 * or null when there is none or only options follow it (git --version: no subcommand is hidden). shimShape refuses by it,
 * the judge does not expand an alias of such a call, and the launcher's fast path sends every such form to the judge
 * (launcherFast holds the same tables; a test holds the three to the same answer).
 */
export function unknownLeadingOption(prog,args){
 const a=words(args),option=prog==='git'?gitCall(a).option:prog==='gh'?ghCall(a).option:undefined;
 if(option===undefined)return null;
 return a.slice(a.indexOf(option)+1).some(w=>!w.startsWith('-'))?option:null;
}
/** The refusal of optionUnread, naming the option and the ways to write the call without it. */
export const optionUnreadReason=(prog,option)=>`ASCのshim（起動時の確認）：subcommandの前の\`${option}\`は、shimの表に無いoptionで、次の語を値に取るかを読めない。どの語がsubcommand（別名・外部commandを含む）かが分からず、止める操作（merge・push・repositoryの削除・gh api）に当たり得るため止めた。\`${option}\`を外して書くか、subcommandのoptionならsubcommandの後に書く（例：\`${prog} <subcommand> ${option} …\`）。`;
// The top-level commands of gh (gh help): another first word is an alias or an extension.
export const GH_COMMANDS=new Set(['auth','browse','codespace','gist','issue','org','pr','project','release','repo','cache','run','workflow','agent-task','alias','api','attestation','completion','config','extension','gpg-key','label','licenses','preview','ruleset','search','secret','ssh-key','status','variable','copilot','help','version','accessibility']);

// --- the table ---
export const ROW_REASONS={
 admin:'ASCのshim（起動時の確認）：`gh pr merge --admin`は、branchの保護と必須のcheckを迂回してmergeするため止めた。`--admin`を外し、merge-checkに合格したHEADを`--match-head-commit <完全なSHA>`で渡してmergeする。迂回が本当に要るなら、利用者が判断して自分の端末で行う。',
 force:'ASCのshim（起動時の確認）：force push（`--force`・`-f`・`--force-with-lease`・`+`の付いたrefspec・`--mirror`）は、remoteの履歴を書き換えるため止めた。履歴を書き換えずに新しいcommitを足して通常のpushをする。書き換えが本当に要るなら、利用者が判断して自分の端末で行う。',
 default:'ASCのshim（起動時の確認）：既定のbranchへの直接のpush（refspecの行き先が既定のbranch、`--all`、両方にあるbranchをすべて送る形（refspecの`:`、refの無い`send-pack`・`http-push`、`push.default=matching`）、既定のbranchの削除、既定のbranchにいる時のrefspecの無いpush・`HEAD`のpush）は止めた。作業用のbranchへpushし、PRを作ってmergeの手順を通す。',
 remoteUnread:'ASCのshim（起動時の確認）：remoteのrefを書き換える命令のうち、書き換えるrefを引数から読めないもの（`receive-pack`、`remote-<helper>`、refを標準入力から読む`send-pack`、知らないoptionの付いた`send-pack`・`http-push`、`svn dcommit`等・`p4 submit`）は、force pushや既定のbranchへのpushに当たるかを読めないため止めた。`git push <remote> <作業用のbranch>`の形でpushする。',
 repoDelete:'ASCのshim（起動時の確認）：`gh repo delete`はrepositoryを取り消せない形で消すため止めた。消すなら、利用者が判断して自分の端末で行う。',
 optionUnread:'ASCのshim（起動時の確認）：subcommandの前に、shimの表に無いoptionがあり、次の語を値に取るかを読めない。どの語がsubcommand（別名・外部commandを含む）かが分からず、止める操作（merge・push・repositoryの削除・gh api）に当たり得るため止めた。そのoptionを外して書くか、subcommandのoptionならsubcommandの後に書く。',
 aliasUnread:'ASCのshim（起動時の確認）：別名の本文を読み切れないため止めた（変数・置換・関数・quoteの読めない本文、展開が20段を超える・輪になる別名、命令が2つ以上ある`!`の別名（`&&`・`;`・`|`でつないだもの）、外に`-C`・`--git-dir`・`--config-env`等の付いた`!`の別名、別名の読み取りの失敗）。gitは`!`の別名のshellのPATHの先頭に自分のdirectoryを置くので、中の`git`はshimを通らない。別名を使わずに命令を直接書く。',
 configUnread:'ASCのshim（起動時の確認）：環境変数で渡したgitの設定（`GIT_CONFIG_PARAMETERS`・`GIT_CONFIG_COUNT`）を読み切れないため止めた。設定は`-c <名前>=<値>`で命令に直接書く。',
 ...Object.fromEntries(Object.entries(WRITE_KINDS).filter(([row])=>row!=='merge').map(([row,kind])=>[kind,`ASCのshim（起動時の確認）：${WRITE_ROWS[row]}ため止めた。${howOf(kind)}`])),
 programUnread:'ASCのshim（起動時の確認）：gitが起動する別のprogram（`!`の別名の本文の`git`・`gh`以外の命令、PATHにある`git-<名前>`の外部command、`push`の語のあるgit付属の外部command）は中で`git`を起動し得るが、gitは自分のdirectoryをPATHの先頭に置くので、その`git`はshimを通らない。そのため止めた。そのprogramを別名を通さず直接起動するか、`git`の命令を直接書く。',
};
const failedReason=name=>`ASCのshim（起動時の確認）：判定に失敗した（判定の異常終了・時間切れ・Nodeが無い等）。この${name}の呼び出しは、止める操作（merge・push・repositoryの削除・gh api）に当たり得るため止めた。判定が動く状態に直してから再実行する（shimを切るには、新しいsessionでopt-inを外す）。`;

/**
 * The row 2–5 shape of a call, or null. `defaultBranches`: the names a push must not name as its destination; `config`:
 * the git configuration as [key, value] pairs (the judge passes what git config --list gives; without it, the -c values
 * of the call); `current`: the current branch (for HEAD and a push without a refspec); `query`: a reader of the query
 * files of gh api (#2671; the judge passes src/gh-query-file.mjs queryFileReader).
 */
export function shimShape(prog,args,{defaultBranches=['main','master'],config,current=null,query,ignoreForce=false}={}){
 if(prog==='gh'){
  const g=ghCall(args);
  if(g.cmd==='pr'&&g.sub==='merge'&&g.words.some(w=>w==='--admin'||w.startsWith('--admin=')))return 'admin';
  if(g.cmd==='repo'&&g.sub==='delete')return 'repoDelete';
  // gh api and gh repo sync --force: the hook's table, on the argv as gh gets it (no shell descriptor).
  // #2671: query: the judge's reader of query files (src/gh-query-file.mjs), without which -F query=@<path> is not read.
  const write=ghWriteShape(['gh',...g.words],{defaultBranches,query});
  if(write&&write.row!=='merge')return WRITE_KINDS[write.row];
  // #2675: an option before the subcommand that the table does not hold (unknownLeadingOption), after the rows above.
  return unknownLeadingOption('gh',g.words)?'optionUnread':null;
 }
 if(prog==='git'){
  const g=gitCall(args);
  // #2675: an option before the subcommand that the table does not hold (unknownLeadingOption).
  if(unknownLeadingOption('git',args))return 'optionUnread';
  const shape=remoteWriteShape(g.sub,g.rest);
  if(!shape)return null;
  if(shape.unread)return 'remoteUnread';
  // The send-pack a remote helper starts for an https push (send-pack --stateless-rpc --helper-status … --stdin <url>)
  // talks only through its stdin and stdout: the helper does the network, for a push already judged. Any other
  // stateless form is not that child.
  if(shape.stateless)return shape.force?'force':shape.stdin&&!shape.all&&!shape.refspecs.length?null:'remoteUnread';
  if(shape.stdin)return 'remoteUnread';
  let refspecs=shape.refspecs,mirror=false;
  const read=config??g.config.map(configPair);
  if(g.sub==='push'&&!refspecs.length&&!shape.all&&!shape.mirror)({mirror,refspecs}=impliedPush(read,{repository:shape.repository,current}));
  // A refspec without a colon goes where git maps it (explicitPush: remote.<name>.push, push.default upstream).
  else if(g.sub==='push')refspecs=explicitPush(refspecs,read,{repository:shape.repository,current,remove:shape.delete});
  // #2821: ignoreForce (the hook's reading with the values) reads only whether a destination is a default branch: a
  // mirror pushes every ref, a default branch too
  if(!ignoreForce&&(shape.force||mirror||refspecs.some(s=>s.startsWith('+'))))return 'force';
  if(ignoreForce&&(shape.mirror||mirror))return 'default';
  if(shape.all&&!shape.delete||shape.matching||refspecs.some(s=>s.replace(/^\+/,'')===':'))return 'default';
  // Every destination as a full ref name, a glob on either side included (writesBranch); --delete names destinations too.
  if(pushDestinations({refspecs},{current}).some(d=>writesBranch(d,defaultBranches)))return 'default';
 }
 return null;
}

/** Whether a call may be one of rows 1–5, read loosely (a superset): a failed judgement of such a call refuses it. An
 * option before the subcommand that the tables do not hold (gitCall, ghCall) makes it one (unknownLeadingOption). The
 * launcher holds the same test in shell (asc_risky in launcherText, written from the same tables) for the case where
 * the judge cannot even start; a test holds the two to the same answer. */
export function mayBeStopped(prog,args){
 const a=words(args);
 if(prog==='gh'){const g=ghCall(a);return a.some(GH_STOP_WORD)||!GH_COMMANDS.has(g.cmd??'help')||g.option!==undefined;}
 if(prog==='git'){const g=gitCall(a);return a.some(REMOTE_WRITE_WORD)||g.sub!==null&&!GIT_BUILTIN.has(g.sub)||g.option!==undefined;}
 return true;
}

/**
 * The shim's verdict on one call. decision: what the guards (toolDecision) answered for the call written as one Bash
 * command, or null. Returns {action:'refuse'|'log'|'pass', row, reason}.
 */
export function shimVerdict({prog,args,decision,defaultBranches,config,current,query}){
 const shape=shimShape(prog,args,{defaultBranches,config,current,query});
 if(shape)return {action:'refuse',row:shape,reason:shape==='optionUnread'?optionUnreadReason(prog,unknownLeadingOption(prog,args)):ROW_REASONS[shape]};
 if(decision!==null&&decision!==undefined&&(typeof decision!=='object'||decision.decision!=='ask')){
  // A deny, and any answer the guards do not give (a malformed decision): refused (fail-closed).
  if(decision?.decision==='deny'&&typeof decision.reason==='string'&&decision.reason)return {action:'refuse',row:'deny',reason:decision.reason};
  return {action:'refuse',row:decision?.decision==='deny'?'deny':'failed',reason:decision?.decision==='deny'?'ASCのshim（起動時の確認）：既定のhookがこの呼び出しを拒否した。':failedReason(prog)};
 }
 if(decision){
  if(kindsOf(decision).includes('check.failed')&&mayBeStopped(prog,args))return {action:'refuse',row:'failed',reason:failedReason(prog)};
  return {action:'log',row:'ask',reason:decision.reason};
 }
 return {action:'pass',row:null,reason:null};
}
export const failedJudgeReason=failedReason;

// --- the launcher ---
const sq=s=>`'${String(s).replace(/'/g,`'\\''`)}'`;
// The read-only forms the launcher runs without starting Node. Each is a form the guards answer null for (a test holds
// this over the fixtures); anything else, also an unknown form, goes to the judge.
// The -c keys the launcher passes on its fast path: display settings that start no program and do not change which
// configuration is read. Any other key (a command such as core.sshCommand or core.pager, one this list does not know,
// another spelling of a listed one), a -c without a value and --config-env go to the judge.
export const GIT_FAST_CONFIG=['core.quotepath','core.quotePath','core.abbrev','color.ui','color.diff','color.status','color.branch','log.decorate','log.date','status.short','status.branch'];
const GIT_FAST_CONFIG_CASE=GIT_FAST_CONFIG.map(k=>`${k}=*`).join('|');
const GIT_READ='status|log|diff|show|rev-parse|ls-files|ls-tree|cat-file|rev-list|merge-base|describe|for-each-ref|show-ref|blame|shortlog|grep|var|check-ignore|name-rev|count-objects|help|version|--version';
const GH_READ='"pr view"|"pr list"|"pr status"|"pr checks"|"pr diff"|"issue view"|"issue list"|"issue status"|"repo view"|"run view"|"run list"|"release view"|"release list"|"auth status"|"workflow list"|"workflow view"|"label list"|"search "*|"version "|"--version "|"help "*';
// The words that send any call to the judge, wherever they stand (git -C x -c k=v push has its subcommand late).
// The flags of a push (--force, --all, +refspec) matter only with the word push, which is on the list itself.
const DANGER='push|merge|commit|delete|--delete|--admin|api|reset|clean|graphql|*enqueuePullRequest*';

/**
 * The launcher script (POSIX sh) for gh or git. Every value is written into the script: nothing that changes what is
 * judged or how is read from the environment of the call. dir: the shim directory (holds the marker, pinned.json and the
 * log); node: the Node binary; judge: src/exec-shim-judge.mjs.
 */
export function launcherText({name,dir,node,judge,timeout=JUDGE_TIMEOUT_SECONDS}){
 if(name!=='gh'&&name!=='git')throw Error('launcherText: name must be gh or git');
 const fast=name==='git'?`asc_fast() {
 # Configuration carried in the environment (GIT_CONFIG_PARAMETERS, GIT_CONFIG_COUNT) is read by the judge.
 [ -z "\${GIT_CONFIG_PARAMETERS-}" ] && [ -z "\${GIT_CONFIG_COUNT-}" ] || return 1
 while [ $# -gt 0 ]; do
  case $1 in
   -c) [ $# -ge 2 ] || return 1; case $2 in ${GIT_FAST_CONFIG_CASE}) ;; *) return 1;; esac; shift 2;;
   -C|--git-dir|--work-tree|--namespace) [ $# -ge 2 ] || return 1; shift 2;;
   -P|--no-pager|--no-optional-locks|--literal-pathspecs|--no-advice|--git-dir=*|--work-tree=*|--namespace=*) shift;;
   -*) case $1 in --version|--help) [ $# -eq 1 ] && return 0;; esac; return 1;;
   *) break;;
  esac
 done
 [ $# -gt 0 ] || return 0
 asc_sub=$1; shift
 case $asc_sub in
  ${GIT_READ}) ;;
  worktree) [ "$*" = list ] || [ "$*" = "list --porcelain" ] || return 1;;
  branch) [ "$*" = --show-current ] || return 1;;
  remote) [ "$*" = -v ] || [ "$1" = get-url ] || return 1;;
  config) case $1 in --get|--get-all|--get-regexp|--list|-l) ;; *) return 1;; esac;;
  stash) [ "$*" = list ] || return 1;;
  *) return 1;;
 esac
 asc_scan "$@"
}`:`asc_fast() {
 case $# in 0) return 0;; esac
 case $1 in --version|--help) [ $# -eq 1 ] && return 0;; esac
 asc_cmd=; asc_sub=; asc_skip=
 # An option before the subcommand that the table does not hold goes to the judge (unknownLeadingOption).
 for w do
  if [ -n "$asc_skip" ]; then asc_skip=; continue; fi
  case $w in ${[...GH_VALUE].join('|')}) asc_skip=1; continue;; -R?*|--repo=*|--hostname=*) continue;; -*) return 1;; esac
  if [ -z "$asc_cmd" ]; then asc_cmd=$w; elif [ -z "$asc_sub" ]; then asc_sub=$w; break; fi
 done
 case "$asc_cmd $asc_sub" in
  ${GH_READ}) ;;
  *) return 1;;
 esac
 asc_scan "$@"
}`;
 const risky=name==='git'?`asc_risky() {
 for w do case $w in *push*|send-pack|receive-pack|remote-?*|svn|p4) return 0;; esac; done
 while [ $# -gt 0 ]; do
  case $1 in
   ${[...GIT_VALUE].join('|')}) shift; [ $# -gt 0 ] && shift;;
   ${GIT_FLAG_CASE}) shift;;
   # An option the tables do not hold (gitCall's option): it may take the next word, so the subcommand is not known.
   -*) return 0;;
   *) break;;
  esac
 done
 [ $# -gt 0 ] || return 1
 case " ${[...GIT_BUILTIN].join(' ')} " in *" $1 "*) return 1;; esac
 return 0
}`:`asc_risky() {
 for w do case $w in merge|delete|api|sync|--admin) return 0;; esac; done
 asc_skip=; asc_cmd=
 for w do
  if [ -n "$asc_skip" ]; then asc_skip=; continue; fi
  # Before the command, an option the table does not hold (ghCall's option) may take the next word: the command is
  # not known.
  case $w in ${[...GH_VALUE].join('|')}) asc_skip=1; continue;; -R?*|--repo=*|--hostname=*) continue;; -*) return 0;; esac
  if [ -z "$asc_cmd" ]; then
   case " ${[...GH_COMMANDS].join(' ')} " in *" $w "*) ;; *) return 0;; esac
   asc_cmd=$w
   # The flags after a command without subcommands are its own (GH_LEAF).
   case " ${[...GH_LEAF].join(' ')} " in *" $w "*) return 1;; esac
   continue
  fi
  return 1
 done
 return 1
}`;
 return `#!/bin/sh
# ASC exec-time shim for ${name} (generated by the ASC SessionStart hook; do not edit). See the ASC usage guide.
asc_dir=${sq(dir)}; asc_node=${sq(node)}; asc_judge=${sq(judge)}; asc_name=${name}
# The real ${name}: the first on PATH that is not in a shim directory (a directory holding the marker).
asc_real=
asc_ifs=$IFS; IFS=:; set -f
for d in $PATH; do
 [ -n "$d" ] || d=.
 [ -f "$d/${MARKER}" ] && continue
 if [ -f "$d/$asc_name" ] && [ -x "$d/$asc_name" ]; then asc_real=$d/$asc_name; break; fi
done
IFS=$asc_ifs; set +f
if [ -z "$asc_real" ]; then echo "ASCのshim：PATHに本物の$asc_nameが見つからない。" >&2; exit 127; fi
# Renew the directory's last use (a regular builtin: a failed redirection does not end the script).
true 2>&- >"$asc_dir/${ALIVE}"
asc_scan() {
 for w do case $w in ${DANGER}) return 1;; esac; done
 return 0
}
${fast}
${risky}
if asc_fast "$@"; then exec "$asc_real" "$@"; fi
# The judge: stdin closed (Node opens the null device for it), its output on stderr; the call's own stdin, stdout and stderr go to the real program untouched.
# NODE_OPTIONS and NODE_PATH of the call never reach the judge (a --require there could make it pass or fail).
( unset NODE_OPTIONS NODE_PATH; exec "$asc_node" "$asc_judge" "$asc_dir" "$asc_name" "$@" ) <&- >&2 &
asc_pid=$!
( sleep ${Number(timeout)} & asc_s=$!; trap 'kill $asc_s 2>/dev/null; exit 0' TERM; wait $asc_s; kill -TERM $asc_pid 2>/dev/null ) <&- >&- &
asc_watch=$!
wait $asc_pid; asc_rc=$?
kill -TERM $asc_watch 2>/dev/null; wait $asc_watch 2>/dev/null
case $asc_rc in
 0) exec "$asc_real" "$@";;
 ${REFUSED}) exit 1;;
esac
if asc_risky "$@"; then
 echo ${sq(failedReason(name))} >&2
 exit 1
fi
printf '{"action":"failed-pass","program":"%s","code":%s}\\n' "$asc_name" "$asc_rc" >> "$asc_dir/${LOG}" 2>/dev/null
exec "$asc_real" "$@"
`;
}
