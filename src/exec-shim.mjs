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
 *  4 a push to the default branch written as a refspec or a flag (main, HEAD:main, :main, --all): refused. A push whose
 *    destination comes from the upstream or push.default (git push, git push origin, git push origin HEAD) is not judged.
 *  5 `gh repo delete`: refused
 *  6 what the hook asks to confirm: run, and logged
 *  7 the rest: run
 * Any other refusal of the hook (its deny) is kept as it is. ruleGate (the review gate of the static hook) does not apply
 * here: that is intended.
 */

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
const GIT_VALUE=new Set(['-C','-c','--git-dir','--work-tree','--namespace','--config-env','--super-prefix','--exec-path','--list-cmds','--attr-source']);
const GIT_FLAG=/^(?:-p|--paginate|-P|--no-pager|--bare|--no-replace-objects|--no-lazy-fetch|--literal-pathspecs|--glob-pathspecs|--noglob-pathspecs|--icase-pathspecs|--no-optional-locks|--no-advice|--(?:git-dir|work-tree|namespace|config-env|super-prefix|exec-path|list-cmds|attr-source)=.*)$/;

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

// The long options of git push (git push -h): value, whether the next word is its value; stop, what it makes the push.
// git takes any unique prefix of a long option (--force-w is --force-with-lease): a word is read as every option it is a
// prefix of, so an ambiguous prefix (which git itself rejects) is read on the safe side.
const PUSH_LONG={verbose:{},quiet:{},repo:{value:true},all:{stop:'all'},branches:{stop:'all'},mirror:{stop:'mirror'},
 delete:{stop:'delete'},tags:{},'dry-run':{},porcelain:{},force:{stop:'force'},'force-with-lease':{stop:'force'},
 'force-if-includes':{},'recurse-submodules':{value:true},thin:{},'receive-pack':{value:true},exec:{value:true},
 'set-upstream':{},progress:{},prune:{},'no-verify':{},verify:{},'follow-tags':{},signed:{},atomic:{},
 'push-option':{value:true},ipv4:{},ipv6:{}};
/** The git push long options a word names: [] for a negation (--no-force) or a word that names none. */
export function pushLongOptions(word){
 const name=word.slice(2).split('=')[0];
 if(Object.hasOwn(PUSH_LONG,name))return [name];
 if(name.startsWith('no-')||name==='')return [];
 return Object.keys(PUSH_LONG).filter(o=>o.startsWith(name));
}
// Short options of git push without a value that may share one word with f (-fu, -uf, -nfv).
const PUSH_SHORT=/^-[fudnqv46]+$/;

/** Reads a git push's words after `push`. Returns {force, all, mirror, delete, repository, refspecs}. */
export function pushShape(rest){
 const out={force:false,all:false,mirror:false,delete:false,repository:null,refspecs:[]},positional=[];
 const r=words(rest);
 let end=false;
 for(let i=0;i<r.length;i++){
  const w=r[i];
  if(!end&&w==='--'){end=true;continue;}
  if(end||!w.startsWith('-')||w==='-'){positional.push(w);continue;}
  if(w==='-o'){i++;continue;}
  if(w.startsWith('--')){
   const names=pushLongOptions(w);
   for(const name of names){
    const stop=PUSH_LONG[name].stop;
    if(stop==='force')out.force=true;
    else if(stop==='mirror')out.mirror=out.force=true;
    else if(stop==='all')out.all=true;
    else if(stop==='delete')out.delete=true;
   }
   // The value of a value option is the next word, unless given with =. An ambiguous prefix is not a value option
   // (git rejects it), so its next word is still read.
   if(names.length===1&&PUSH_LONG[names[0]].value&&!w.includes('='))i++;
   continue;
  }
  // A cluster: the letters up to an o (whose value is the rest of the word, or the next word) are flags.
  const o=w.indexOf('o',1),flags=o<0?w:w.slice(0,o);
  if(flags.includes('f'))out.force=true;
  if(flags.includes('d'))out.delete=true;
  if(o>=0&&o===w.length-1)i++;
  else if(o<0&&!PUSH_SHORT.test(w))continue;
 }
 out.repository=positional[0]??null;
 out.refspecs=positional.slice(1);
 if(out.refspecs.some(s=>s.startsWith('+')))out.force=true;
 return out;
}

const branchOf=ref=>ref.replace(/^\+/,'').replace(/^refs\/heads\//,'');
/** The destination branches a push names by its refspecs (src:dst, :dst, or a name that is its own destination). A
 * refspec of HEAD or @ alone names its destination by the upstream or push.default: it is not read (null). */
export function pushDestinations(shape){
 const out=[];
 for(const spec of shape.refspecs){
  const s=spec.replace(/^\+/,''),colon=s.lastIndexOf(':');
  if(colon>=0){out.push(branchOf(s.slice(colon+1)));continue;}
  if(s==='HEAD'||s==='@'||s==='')continue;
  out.push(branchOf(s));
 }
 return out;
}

// Builtin subcommands of git (git --list-cmds=builtins): an alias of the same name is never used. Another subcommand is a
// program git-<name> (run before an alias of that name) or an alias: the judge reads which (it asks the real git for
// its whole builtin list), and a failed judgement treats it as possibly stopped.
export const GIT_BUILTIN=new Set(['add','am','apply','archive','bisect','blame','branch','bundle','checkout','cherry','cherry-pick','clean','clone','commit','config','diff','difftool','fetch','format-patch','fsck','gc','grep','help','init','log','ls-remote','maintenance','merge','mv','notes','pull','push','range-diff','rebase','reflog','remote','repack','replace','reset','restore','revert','rm','shortlog','show','sparse-checkout','stash','status','switch','tag','version','worktree','rev-parse','rev-list','cat-file','ls-files','ls-tree','merge-base','describe','for-each-ref','show-ref','symbolic-ref','update-ref','var','check-ignore','check-ref-format','name-rev','count-objects','hash-object','read-tree','write-tree','commit-tree','update-index','diff-tree','diff-index','diff-files','verify-commit','verify-tag','whatchanged']);

// --- gh ---
const GH_VALUE=new Set(['-R','--repo','--hostname']);
/** The command and subcommand of a gh call (the first two words that are not flags or flag values). */
export function ghCall(args){
 const a=words(args),found=[];
 for(let i=0;i<a.length&&found.length<2;i++){
  const w=a[i];
  if(GH_VALUE.has(w)){i++;continue;}
  if(w.startsWith('-'))continue;
  found.push(w);
 }
 return {cmd:found[0]??null,sub:found[1]??null,words:a};
}
// The top-level commands of gh (gh help): another first word is an alias or an extension.
export const GH_COMMANDS=new Set(['auth','browse','codespace','gist','issue','org','pr','project','release','repo','cache','run','workflow','agent-task','alias','api','attestation','completion','config','extension','gpg-key','label','licenses','preview','ruleset','search','secret','ssh-key','status','variable','copilot','help','version','accessibility']);

// --- the table ---
export const ROW_REASONS={
 admin:'ASCのshim（起動時の確認）：`gh pr merge --admin`は、branchの保護と必須のcheckを迂回してmergeするため止めた。`--admin`を外し、merge-checkに合格したHEADを`--match-head-commit <完全なSHA>`で渡してmergeする。迂回が本当に要るなら、利用者が判断して自分の端末で行う。',
 force:'ASCのshim（起動時の確認）：force push（`--force`・`-f`・`--force-with-lease`・`+`の付いたrefspec・`--mirror`）は、remoteの履歴を書き換えるため止めた。履歴を書き換えずに新しいcommitを足して通常のpushをする。書き換えが本当に要るなら、利用者が判断して自分の端末で行う。',
 default:'ASCのshim（起動時の確認）：既定のbranchへの直接のpush（refspecの行き先が既定のbranch、`--all`、既定のbranchの削除）は止めた。作業用のbranchへpushし、PRを作ってmergeの手順を通す。',
 repoDelete:'ASCのshim（起動時の確認）：`gh repo delete`はrepositoryを取り消せない形で消すため止めた。消すなら、利用者が判断して自分の端末で行う。',
 aliasUnread:'ASCのshim（起動時の確認）：別名の本文を読み切れないため止めた（変数・置換・関数・quoteの読めない本文、展開が20段を超える・輪になる別名）。gitは`!`の別名のshellのPATHの先頭に自分のdirectoryを置くので、中の`git`はshimを通らない。別名を使わずに命令を直接書く。',
 programUnread:'ASCのshim（起動時の確認）：gitが起動する別のprogram（`!`の別名の本文の`git`・`gh`以外の命令、PATHにある`git-<名前>`の外部command、`push`の語のあるgit付属の外部command）は中で`git`を起動し得るが、gitは自分のdirectoryをPATHの先頭に置くので、その`git`はshimを通らない。そのため止めた。そのprogramを別名を通さず直接起動するか、`git`の命令を直接書く。',
};
const failedReason=name=>`ASCのshim（起動時の確認）：判定に失敗した（判定の異常終了・時間切れ・Nodeが無い等）。この${name}の呼び出しは、止める操作（merge・push・repositoryの削除・gh api）に当たり得るため止めた。判定が動く状態に直してから再実行する（shimを切るには、新しいsessionでopt-inを外す）。`;

/** The row 2–5 shape of a call, or null. `defaultBranches`: the names a push must not name as its destination. */
export function shimShape(prog,args,{defaultBranches=['main','master']}={}){
 if(prog==='gh'){
  const g=ghCall(args);
  if(g.cmd==='pr'&&g.sub==='merge'&&g.words.some(w=>w==='--admin'||w.startsWith('--admin=')))return 'admin';
  if(g.cmd==='repo'&&g.sub==='delete')return 'repoDelete';
  return null;
 }
 if(prog==='git'){
  const g=gitCall(args);
  if(g.sub!=='push')return null;
  const shape=pushShape(g.rest);
  if(shape.force)return 'force';
  if(shape.all&&!shape.delete)return 'default';
  // A destination with * (refs/heads/*:refs/heads/*) names every branch it matches.
 const names=b=>b.includes('*')?defaultBranches.some(d=>new RegExp(`^${b.split('*').map(x=>x.replace(/[.+?^${}()|[\]\\]/g,'\\$&')).join('.*')}$`).test(d)):defaultBranches.includes(b);
 if(pushDestinations(shape).some(names))return 'default';
  if(shape.delete&&shape.refspecs.some(s=>defaultBranches.includes(branchOf(s))))return 'default';
 }
 return null;
}

/** Whether a call may be one of rows 1–5, read loosely (a superset): a failed judgement of such a call refuses it. The
 * launcher holds the same test in shell (launcherText) for the case where the judge cannot even start. */
export function mayBeStopped(prog,args){
 const a=words(args);
 if(prog==='gh')return a.some(w=>w==='merge'||w==='delete'||w==='api'||w==='--admin')||!GH_COMMANDS.has(ghCall(a).cmd??'help');
 if(prog==='git'){const g=gitCall(a);return a.some(w=>w.includes('push'))||g.sub!==null&&!GIT_BUILTIN.has(g.sub)||g.option!==undefined;}
 return true;
}

const kindsOf=d=>Array.isArray(d?.kind)?d.kind:typeof d?.kind==='string'?[d.kind]:[];
/**
 * The shim's verdict on one call. decision: what the guards (toolDecision) answered for the call written as one Bash
 * command, or null. Returns {action:'refuse'|'log'|'pass', row, reason}.
 */
export function shimVerdict({prog,args,decision,defaultBranches}){
 const shape=shimShape(prog,args,{defaultBranches});
 if(shape)return {action:'refuse',row:shape,reason:ROW_REASONS[shape]};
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
 while [ $# -gt 0 ]; do
  case $1 in
   -C|-c|--git-dir|--work-tree|--namespace) [ $# -ge 2 ] || return 1; shift 2;;
   -P|--no-pager|--no-optional-locks|--literal-pathspecs|--no-advice|--git-dir=*|--work-tree=*|--namespace=*) shift;;
   -*) case $1 in --version|--help) return 0;; esac; return 1;;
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
 asc_cmd=; asc_sub=; asc_skip=
 for w do
  if [ -n "$asc_skip" ]; then asc_skip=; continue; fi
  case $w in -R|--repo|--hostname) asc_skip=1; continue;; -*) continue;; esac
  if [ -z "$asc_cmd" ]; then asc_cmd=$w; elif [ -z "$asc_sub" ]; then asc_sub=$w; break; fi
 done
 case $# in 0) return 0;; esac
 case $1 in --version|--help) [ $# -eq 1 ] && return 0;; esac
 case "$asc_cmd $asc_sub" in
  ${GH_READ}) ;;
  *) return 1;;
 esac
 asc_scan "$@"
}`;
 const risky=name==='git'?`asc_risky() {
 for w do case $w in *push*) return 0;; esac; done
 while [ $# -gt 0 ]; do
  case $1 in
   -C|-c|--git-dir|--work-tree|--namespace|--config-env|--super-prefix|--exec-path|--list-cmds|--attr-source) shift; [ $# -gt 0 ] && shift;;
   -*) shift;;
   *) break;;
  esac
 done
 [ $# -gt 0 ] || return 1
 case " ${[...GIT_BUILTIN].join(' ')} " in *" $1 "*) return 1;; esac
 return 0
}`:`asc_risky() {
 for w do case $w in merge|delete|api|--admin) return 0;; esac; done
 asc_skip=
 for w do
  if [ -n "$asc_skip" ]; then asc_skip=; continue; fi
  case $w in -R|--repo|--hostname) asc_skip=1; continue;; -*) continue;; esac
  case " ${[...GH_COMMANDS].join(' ')} " in *" $w "*) return 1;; esac
  return 0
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
