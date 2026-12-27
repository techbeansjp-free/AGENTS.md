/**
 * #2640 (step 1): the redaction of a real command for a replay report (scripts/guard-replay.mjs). Allowlist, fail-closed
 * (coordinator decision on PR #2651 N4): the output holds only tokens of ALLOWED, the one central list:
 * - the command names of COMMANDS, the flag names of FLAGS (a single letter after one dash, -x, is allowed: it holds
 *   no name), the variable names of VARIABLES (NAME= of an assignment);
 * - the shell operators and redirections (OPERATORS);
 * - the markers (MARKERS): <value> for every other word (a value glued onto a flag included: -pS3cret is -p<value>),
 *   <command> for a command name not listed, <var> for a variable name not listed, <here-document> for a body, and
 *   <hidden> for the rest of the text from a line that cannot be read (an unbalanced quote or $( ), a here-document
 *   whose delimiter is not a plain word such as <<\EOF or <<"$X", a backslash at the end).
 * Every token is checked against ALLOWED before it is written (allowed()); a token that is not in it is written as
 * <value>. One pass over the text (linear). Development only: not in the distributed package.
 */
export const COMMANDS=new Set(('ls cd cat echo printf grep egrep rg sed awk gawk git gh node npm npx pnpm yarn python python3 pip pip3 '+
 'bash sh zsh curl wget make docker jq yq head tail wc cut sort uniq find xargs tee cp mv rm mkdir rmdir chmod chown ln '+
 'tar unzip zip gzip gunzip ssh scp rsync kill pkill pgrep ps df du sleep test true false env export unset sudo mise '+
 'cargo rustc go pytest timeout time date which type command source . for while until do done if then elif else fi '+
 'case esac in function select return exit set shift read wait trap eval exec diff patch touch stat file basename '+
 'dirname realpath readlink tr column fold nl paste join comm od xxd hexdump base64 shasum sha256sum md5 openssl '+
 'brew apt dnf yum terraform kubectl helm aws gcloud az lsof uname whoami id hostname open pbcopy pbpaste tmux '+
 'claude codex ruby perl lua deno bun tsx esbuild eslint prettier tsc jest vitest cucumber-js').split(' '));
export const FLAGS=new Set(('--help --version --verbose --quiet --silent --force --dry-run --json --jq --template --format '+
 '--output --input --file --repo --owner --org --user --title --body --body-file --base --head --label --state --limit '+
 '--all --recursive --oneline --name-only --stat --porcelain --short --branch --remote --global --local --system '+
 '--no-verify --amend --message --match-head-commit --merge --squash --rebase --admin --delete --list --watch '+
 '--test --test-name-pattern --ignore-scripts --prefix --cwd --env --config --url --method --field --raw-field '+
 '--header --paginate --silent --fail --location --show-error --data --request --insecure --max-time --retry '+
 '--depth --single-branch --ff-only --hard --soft --cached --staged --continue --abort --since --until --author '+
 '--grep --pretty --graph --decorate --color --no-color --exclude --include --type --name --path --mode --pre-commit '+
 '--issue --uncertain --head-ref --grant-at --revocation-repo --review-status --after-merge --light').split(' '));
export const VARIABLES=new Set(('HOME PATH PWD CI LANG LC_ALL TERM SHELL USER TMPDIR NODE_OPTIONS NODE_ENV PYTHONPATH '+
 'PYTHONDONTWRITEBYTECODE BASH_ENV ENV GIT_CONFIG_GLOBAL GIT_CONFIG_SYSTEM GIT_DIR GIT_WORK_TREE GIT_PAGER PAGER '+
 'GH_TOKEN GITHUB_TOKEN GH_REPO GH_HOST EDITOR VISUAL DEBUG FORCE_COLOR NO_COLOR').split(' '));
export const OPERATORS=new Set(['&&','||',';;','|&','|','&',';','(',')','{','}','!','&>','&>>',
 ...['','1','2'].flatMap(f=>['>','>>','<','<<','<<<','>|','<&','>&','>&1','>&2'].map(o=>f+o))]);
export const MARKERS=new Set(['<value>','<command>','<var>','<here-document>','<hidden>','…']);
// #2640 (step 3): the words of a guard's trace (replayTrace: why a command passes), kept in the why and writer of a report
export const TRACE=new Set(['outside-write','no-outside-write','data-program','not-reached','shell-word']);
/** A trace text: each word of TRACE kept, every other word <value> (fail-closed as redact). */
export const redactTrace=s=>String(s).split(/\s+/).filter(Boolean).map(w=>TRACE.has(w)?w:'<value>').join(' ');
/** Whether a token may be written: a listed name, an operator, a marker, -x, a flag or variable glued to a marker. */
export function allowed(t){
 if(COMMANDS.has(t)||FLAGS.has(t)||OPERATORS.has(t)||MARKERS.has(t)||TRACE.has(t))return true;
 if(/^-[A-Za-z]$/.test(t))return true;
 let m=/^(-[A-Za-z]|--[a-z][a-z-]*)(=?)<value>$/.exec(t);
 if(m)return /^-[A-Za-z]$/.test(m[1])||FLAGS.has(m[1]);
 m=/^([A-Za-z_][A-Za-z0-9_]*|<var>)=<value>$/.exec(t);
 if(m)return m[1]==='<var>'||VARIABLES.has(m[1]);
 return false;
}
const BLANK=c=>c===' '||c==='\t';
const ENDS=new Set([' ','\t','\n',';','|','&','(',')','<','>']);
const OPS=['&&','||',';;','|&','|','&',';','(',')'];
const REDIR=/^(?:[12]?(?:>>|>&[12]?|<&|>\||<<<|<<-?|>|<)|&>>|&>)/;
const DELIM=/^(?:'([A-Za-z0-9_.-]+)'|"([A-Za-z0-9_.-]+)"|([A-Za-z0-9_.-]+))(?=$|[\s;|&<>()])/;
/** The redacted text of a command (see the module comment). */
export function redact(s,max=240){
 const src=String(s),out=[],emit=t=>out.push(allowed(t)?t:'<value>');
 let i=0,head=true;
 const pending=[];
 const hide=()=>{out.push('<hidden>');i=src.length;};
 while(i<src.length){
  const c=src[i];
  if(BLANK(c)){i++;continue;}
  if(c==='\n'){
   i++;
   for(const d of pending.splice(0)){
    // the body of each here-document started on the line, up to its delimiter line; none: the rest is hidden
    let e=i,found=false;
    while(e<src.length){const n=src.indexOf('\n',e),line=src.slice(e,n<0?src.length:n);e=n<0?src.length:n+1;if(line.replace(/^\t+/,'')===d){found=true;break;}}
    if(!found){out.push('<hidden>');i=src.length;break;}
    out.push('<here-document>');i=e;
   }
   out.push(';');head=true;continue;
  }
  if(c==='#'&&head){const n=src.indexOf('\n',i);i=n<0?src.length:n;continue;}
  const op=OPS.find(o=>src.startsWith(o,i));
  if(op&&!(op==='&'&&src[i+1]==='>')){out.push(op);i+=op.length;head=true;continue;}
  const r=REDIR.exec(src.slice(i,i+8));
  if(r){
   const t=r[0];i+=t.length;
   if(/^[12]?<<-?$/.test(t)){
    while(BLANK(src[i]))i++;
    const m=DELIM.exec(src.slice(i,i+80));
    if(!m){hide();break;}
    emit('<<');pending.push(m[1]??m[2]??m[3]);i+=m[0].length;continue;
   }
   emit(t.replace(/<<-$/,'<<'));continue;
  }
  // a word, up to a blank or an operator; its quotes and $( ) must close on the text, else the rest is hidden
  let j=i,depth=0,bad=false;
  while(j<src.length){
   const x=src[j];
   if(x==="'"||x==='"'){const k=src.indexOf(x,j+1);if(k<0){bad=true;break;}j=k+1;continue;}
   if(x==='\\'){if(j+1>=src.length){bad=true;break;}j+=2;continue;}
   if(src.startsWith('$(',j)){depth++;j+=2;continue;}
   if(x===')'&&depth>0){depth--;j++;continue;}
   if(depth===0&&ENDS.has(x))break;
   j++;
  }
  if(bad||depth>0){hide();break;}
  const w=src.slice(i,j);i=j;
  const assign=/^([A-Za-z_][A-Za-z0-9_]*)=/.exec(w);
  if(head&&assign){emit(`${VARIABLES.has(assign[1])?assign[1]:'<var>'}=<value>`);continue;}
  if(head){emit(COMMANDS.has(w)?w:'<command>');head=COMMANDS.has(w)&&/^(?:sudo|env|time|timeout|then|do|else|if|while|until|!|exec|command)$/.test(w);continue;}
  const flag=/^(-[A-Za-z]|--[a-z][a-z-]*)(.*)$/s.exec(w);
  if(flag){emit(flag[2]===''?flag[1]:`${flag[1]}${flag[2].startsWith('=')?'=':''}<value>`);continue;}
  emit('<value>');
 }
 // past max, whole tokens only, then …
 let t='';
 for(const x of out){if(t.length+x.length+1>max){t+=(t?' ':'')+'…';break;}t+=(t?' ':'')+x;}
 return t;
}
