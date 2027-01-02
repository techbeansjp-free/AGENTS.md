#!/usr/bin/env node
// #2845: each command loads its modules (dynamic import) where it runs, so a call reads only what that command needs
// (a static import here made every call and hook read 92 files). Argument parsing and usage stay in this file.
// project-assets flags: each once; --adopt-read-trigger takes one value, requires --apply and excludes --no-read-trigger.
// merge-check flags: value flags once except the repeatable ones; --after-merge and --light have no value.
function mergeCheckArgs(rest){
 const once={'--head':'head','--base':'base','--reviewed':'reviewed','--local-check':'localCheck','--grant-at':'grantAt'},options={requireChecks:[],scopes:[],afterMerge:false,light:false,distribution:false};
 for(let i=0;i<rest.length;i++){
  const flag=rest[i];
  if(flag==='--after-merge'&&!options.afterMerge){options.afterMerge=true;continue;}
  if(flag==='--light'&&!options.light){options.light=true;continue;}
  if(flag==='--distribution'&&!options.distribution){options.distribution=true;continue;}
  // --review-status takes one or more status.json paths (repeat the flag, or list them after one flag).
  if(flag==='--review-base'){
   const receipt=rest[++i],reviewStatus=[];if(!/^[0-9a-f]{64}$/.test(receipt??''))return null;
   while(i+1<rest.length&&!rest[i+1].startsWith('--'))reviewStatus.push(path.resolve(rest[++i]));
   if(!reviewStatus.length)return null;(options.baseReviews??=[]).push({receipt,reviewStatus});continue;
  }
  if(flag==='--review-base-suffix'&&!Object.hasOwn(options,'baseReviewSuffix')){
   const paths=[];while(i+1<rest.length&&!rest[i+1].startsWith('--'))paths.push(path.resolve(rest[++i]));
   if(!paths.length)return null;options.baseReviewSuffix=paths;continue;
  }
  if(flag==='--review-status'){let n=0;while(i+1<rest.length&&!rest[i+1].startsWith('--')){(options.reviewStatusPaths??=[]).push(rest[++i]);n++;}if(!n)return null;continue;}
  if(i+1>=rest.length)return null;
  const value=rest[++i];
  if(['--head','--base','--reviewed','--review-status','--local-check','--grant-at','--require-check','--revocation-repo','--revocation-owner','--after-merge','--light','--distribution','--review-base','--review-base-suffix'].includes(value))return null;
  if(Object.hasOwn(once,flag)&&!Object.hasOwn(options,once[flag]))options[once[flag]]=value;
  else if(flag==='--require-check')options.requireChecks.push(value);
  else if(flag==='--revocation-repo'||flag==='--revocation-owner')options.scopes.push({kind:flag==='--revocation-repo'?'repo':'owner',value});
  else return null;
 }
 return options;
}
// local-check flags: <worktree> then --head and --base once each, and optionally --review-status with one or more paths
// and --fresh (#2866: run the test even where the same command passed on the same tree).
function localCheckArgs(args){
 if(!args.length||args[0].startsWith('-'))return null;
 const options={worktree:args[0]};
 for(let i=1;i<args.length;i++){
  const flag=args[i];
  if(flag==='--review-status'&&!options.reviewStatusPaths){const paths=[];while(i+1<args.length&&!args[i+1].startsWith('--'))paths.push(path.resolve(args[++i]));if(!paths.length)return null;options.reviewStatusPaths=paths;continue;}
  if((flag==='--head'||flag==='--base')&&!Object.hasOwn(options,flag.slice(2))&&i+1<args.length&&!args[i+1].startsWith('--')){options[flag.slice(2)]=args[++i];continue;}
  if(flag==='--fresh'&&!options.fresh){options.fresh=true;continue;}
  return null;
 }
 return options.head!==undefined&&options.base!==undefined?options:null;
}
// probe flags: pre takes --finding/--test pairs in order, each optionally followed by --where (a place of the same kind),
// and --not-applicable <id>:<where> each followed by --reason; --review and --output-dir repeat for post only; --timeout-ms once.
function probeArgs(step,rest){
 const options={pairs:[],notApplicable:[],reviews:[],outputs:[]};let finding=null,excluded=null,previous=null;
 for(let i=0;i<rest.length;i+=2){
  const [flag,value]=[rest[i],rest[i+1]];
  if(value===undefined||value.startsWith('--'))return null;
  if(excluded!==null&&flag!=='--reason')return null;
  const colon=value.indexOf(':');
  if(step==='pre'&&flag==='--finding'&&finding===null)finding=value;
  else if(step==='pre'&&flag==='--test'&&finding!==null){options.pairs.push({finding,test:value});finding=null;}
  else if(step==='pre'&&flag==='--where'&&previous==='--test')options.pairs.at(-1).where=value;
  else if(step==='pre'&&flag==='--not-applicable'&&finding===null&&colon>0&&colon<value.length-1)excluded={finding:value.slice(0,colon),where:value.slice(colon+1)};
  else if(step==='pre'&&flag==='--reason'&&excluded!==null){options.notApplicable.push({...excluded,reason:value});excluded=null;}
  else if(flag==='--review')options.reviews.push(value);
  else if(flag==='--output-dir')options.outputs.push(value);
  else if(flag==='--timeout-ms'&&options.timeoutMs===undefined&&/^\d+$/.test(value)&&Number(value)>0&&Number(value)<=2147483647)options.timeoutMs=Number(value);
  else return null;
  previous=flag;
 }
 if(finding!==null||excluded!==null)return null;
 if(step==='pre'&&(!options.pairs.length&&!options.notApplicable.length||options.reviews.length+options.outputs.length>1))return null;
 return options;
}
// post-merge-check flags: --head/--merge-commit/--base/--remote once; --worktree and --allow-ignored repeat.
function postMergeArgs(rest){
 const once={'--head':'head','--merge-commit':'mergeCommit','--base':'base','--remote':'remote'},options={worktrees:[],allowIgnored:[]};
 if(rest.length%2)return null;
 for(let i=0;i<rest.length;i+=2){
  const [flag,value]=[rest[i],rest[i+1]];
  if(value.startsWith('--'))return null;
  if(Object.hasOwn(once,flag)&&!Object.hasOwn(options,once[flag]))options[once[flag]]=value;
  else if(flag==='--worktree')options.worktrees.push(value);
  else if(flag==='--allow-ignored')options.allowIgnored.push(value);
  else return null;
 }
 return options;
}
function projectAssetsArgs(rest){
 const flags=[];let adopt=null;
 for(let i=0;i<rest.length;i++){
  if(rest[i]==='--adopt-read-trigger'){if(adopt!==null||i+1>=rest.length)return null;adopt=rest[++i];continue;}
  if(rest.includes('--notify-hook')&&rest.includes('--no-notify-hook'))return null;
  if(rest.includes('--exec-shim-hook')&&rest.includes('--no-exec-shim-hook'))return null;
  if(!['--apply','--register-skill','--register-claude-skill','--no-read-trigger','--no-edit-hook','--no-spec-hook','--no-resume-hook','--no-secret-guard-hook','--no-notify-hook','--notify-hook','--no-delegation-stop-hook','--no-prompt-context-hook','--no-exec-shim-hook','--exec-shim-hook'].includes(rest[i])||flags.includes(rest[i]))return null;
  flags.push(rest[i]);
 }
 if(adopt!==null&&(!flags.includes('--apply')||flags.includes('--no-read-trigger')))return null;
 return Object.assign(flags,{adopt});
}
/** Linux distribution candidate. Unsupported operations stop; never invoke v0.4 implicitly. */
import fs from 'node:fs';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
// The output directory of a host-session that returned its status (an error after it is not "stopped before launch").
let hostSessionOutputDir=null;
// Whether stdout and stderr go to one file, pipe or terminal (`2>&1`; Claude Code's Bash tool gives both one file);
// unknown counts as not. Windows (and any ino 0) cannot tell two pipes apart, so it is never "one".
const sameOutput=()=>{if(process.platform==='win32')return false;try{const out=fs.fstatSync(1),err=fs.fstatSync(2);return out.ino!==0&&out.dev===err.dev&&out.ino===err.ino&&out.rdev===err.rdev;}catch{return false;}};
try {
  const [command,...rawArgs]=process.argv.slice(2);
  const snapshotCommands=['run','review','run-adaptive','run-goal','run-issues','restart-goal','goal-propose'];
  const args=[...rawArgs];
  // (#2380) ASC_HOOK_TRACE: one line per hook decision when turned on (src/hook-trace.mjs); off reads and writes nothing.
  if(args.length===1&&args[0]==='--hook'&&['resume-context','edit-context','notify','secret-guard','delegation-stop','prompt-context','spec-check'].includes(command))(await import('../src/hook-trace.mjs')).traceHookProcess(command);
  // #2314: every merge-check first removes the evidence of the PRs and HEADs in its arguments (also when they do not
  // parse, exit 1); a check that fails (exit 2) or throws removes it again at its end, so a pass written by a run that
  // overlapped it does not outlive the later failure; only a pass writes it (below). src/merge-evidence.mjs.
  if(command==='merge-check')(await import('../src/merge-evidence.mjs')).revokeEvidence(args);
  if(snapshotCommands.includes(command)){
    if(args[0]!=='--snapshot')throw Error('Snapshot execution requires explicit --snapshot selection. Standard: start <project-directory>, then use the current AI Host and existing project tools.');
    args.shift();
  }
  // The help of review-run names the count lines review-run recognizes (src/review-run.mjs), read only for that help.
  const COUNT_LINE_EXAMPLES=command==='review-run'&&args.length===1&&['--help','-h'].includes(args[0])?(await import('../src/review-run.mjs')).COUNT_LINE_EXAMPLES:'';
  const nativeHelp={
    'host-session':'host-session <claude|codex> <project-directory> --name <内容> [--model <model>（codexは必須）] --prompt-file <file> [--output-dir <new-directory>] [--diff-base <base> [--diff-path <path>]... | (--previous-review <前回のoutput-dir>)... [--in-scope-question <id>]] [--executable <path>] [--rename-model <claude-model>] [--ephemeral] [--timeout-ms <ms>] [--expect-head <完全SHA>] [--expect-clean] [--claim-legacy-review <status.json SHA-256>]... [--json]\nhost-session claude-subagent <project-directory> --name <内容> --prompt-file <file> [--output-dir <new-directory>] [--diff-base <base> [--diff-path <path>]... | (--previous-review <前回のoutput-dir>)... [--in-scope-question <id>]] [--claim-legacy-review <status.json SHA-256>]... [--json]（Gitの対象では--diff-baseか--previous-review必須）\nhost-session claude-subagent --complete <output-dir> --agent-id <id> [--json]\nclaudeのReviewerのモデルはopusで、--modelは省けます。強い系統の別名（fable等）は通し、弱い・不明な--modelと版の付いたID（古い世代でありうる）はopusへ上げます。codexは--model必須です。claudeのReviewerはprompt cacheを、利用者がCLAUDE_CODE_PROMPT_CACHE_TTLを設定していればその値、無ければ5分のTTLで書きます。指定directoryをレビュー対象とし、Claude Codeは対象から、CodexはGitではrepository rootから命名して起動、成功後に済へ改名します。結果は改名とは別に保存。--diff-baseでbaseとの合流点からの差分（未commit・未追跡を含む）を依頼に付け、diff.patchとsha256をstatus.jsonに残します（256KiB超はclaude・codexでは自動で組に分けて並列に起動し、出力先のsplit.jsonに組を記録。--previous-review・merge-checkには出力先を1つ渡せば全組として照合し、判定は合算。claude-subagentは起動前に停止し--diff-pathで分割）。claude・claude-subagentではGitの対象に--diff-baseが必須です（--previous-reviewのときは不要）。Gitの対象では依頼の末尾に重要度の基準と判定行（ASC-REVIEW high=<n> medium=<n> low=<n> question=<n>）の指示を付け、初回では指摘ごとに同じ種類の別の箇所を挙げさせます。status.jsonのreviewに、初回か再確認か（kind・round）、前回のstatus.jsonのhash、result.txtのhash、判定、作業treeの清浄さを残し、完了時に差分と作業treeが起動時から変わっていればfailedにします。是正の後の再確認は--previous-review <前回の出力先>で行い、前回のHEADが今のHEADの祖先であることを確かめ、前回の指摘（result.txt）・前回のHEADからの是正差分（baseのmergeが挟まれば是正が触れたpathだけ）・範囲の規則を依頼に付けます。前回が再確認でHigh・Mediumが無い場合は、対象内となった質問を--in-scope-questionで渡す場合を除き、起動せずに止めます。この質問の再確認は、修正済みなら同一HEADでも実行できます。再確認の回数に上限はありません。差分が権限の判断を書いた行を変える場合と、risk-checkと同じくcommit済みの変更したfileの全文が認可を名指す場合（そのpathをstatus.jsonのauthorizationPathsに残す）は、review.mdの認可を変える差分の節を、該当した場所（pathと変更前−・変更後+の行の位置ときっかけの語。行は写さない。testでないfileを先に、上限20か所で省いた数を書く。fileの文字やpathの名前だけで当たったfileはその旨）と一緒に依頼に付けます。pathの名前が認可を表すコードのfile（src/access.mjs等）も、当たりとして足します。その差分の初回レビューを指摘ありで記録した結果（completed）には、最後のfield authorizationRemediationに、重要度の表記によらず過剰な許可を直す規則（review.mdの3つの段落）を付けます。claude-subagentはHostを起動せず（--model等は不要）、親セッションの場所と配布したClaude Codeサブエージェント定義を照合してrequest.mdを書き、status preparedでexit 0。サブエージェントの終了後に host-session claude-subagent --complete <output-dir> --agent-id <id> で、Claude Codeのサブエージェントの記録から応答をresult.txtへ写し、HEADと差分を照合してcompletedかfailedを記録します（completedでは、PRに残す経路2の記録をreview.mdから出します）。失敗はexit 2で、原因と対処をfailureに出します（経路2へ進める原因では、経路2を使わない場合の規則もreview.mdから添えます）。',
    start:'start <project-directory> [--path <changed-path>]...\n作業場所・規約参照を確認します（非Gitも可、Agent起動なし）。',
    'worktree-create':'worktree-create <repo-root> <issue|none> <type> <slug> <base> [--path <changed-path>]...\n既存Git checkoutのrootを指定します（.worktrees自体ではありません）。その配下の.worktreesへ専用worktreeを作成します。Issue番号の無い作業ではIssue番号の代わりに`none`を書き、名前は`<YYYYMMDD_HHMMSS>-<slug>`、branchは`<type>/<slug>`（既にあれば`<type>/<YYYYMMDD_HHMMSS>-<slug>`）になります。type: feature|fix|refactor|test|docs|chore。baseは明示指定し、既存branch・作業場所は上書きしません。結果は1行のJSONで、`repo`が作ったworktreeの絶対pathです（以後の`cd`・読取りに使い、`.worktrees/*`のglobで推測しません）。startは作ったworktreeでのstart（--pathは同じ意味）の結果のうち、案内（guidance）とプロジェクト規約（context。選ばれた規約があるときだけauthority）です（全体は`start <worktree>`が出します）。作成の後にstartを別に実行する必要はありません。nextは次に実行するcommandです。Claude Codeでは、編集と同じBashの末尾に続ける`review-run <worktree> --pre-commit`（commitの前のtest）→`git commit`→`review-run`の鎖です（事前のtestを省かない）。それ以外のHostでは、変更をcommitした後に実行するrisk-checkです。worktreeの起点を記録できなかったときは、nextを出さずにoriginErrorで理由と対処を示し、exit 2で終わります。CLAUDE.mdかAGENTS.mdにv2の読む契機の塊があるprojectでは、JSONの後のstderrに「ASCの入口の規則」（hookの登録を確かめられたClaude Code）か、`asc` Skillを呼ぶ案内（それ以外）を出します（v05/USAGE.mdの「ASCを読む契機」）。',
    'worktree-verify':'worktree-verify <worktree> <base> <owner-contract.json> [--output <external-result.json>]\n現在のHost権限で検証します。repo外のowner契約にintent・allowedPaths・commands（argv配列の配列）を指定します。検証失敗はexit 2。',
    'docker-cleanup-plan':'docker-cleanup-plan <worktree> [--project <name>] [--label <key>=<value>] [--output <external-plan.json>]\nmerge後の整理で、そのworktreeのDocker資源の削除候補と保持理由を読取り専用で一覧します。削除・down・停止は行わず、出力は削除許可ではありません。--project省略時はdirectory名をcomposeの規則で正規化、--label省略時はasc.worktree=<worktreeの実path>。Dockerが使えなければexit 1。',
    'code-graph':'code-graph check <repo> [--output-dir <new-directory>]\n任意の機能です。<repo>の.agent-skill-chain/code-graph.json（schema code-graph-config/v1）に順に書いた抽出器を、引数の配列で（shellを通さず）、作業directoryをrepoの根にして、最後の引数にrepoの絶対pathを足して起動します。標準入力にはそれまでの抽出器の出力（nodes・edges・unread・coverage）をつないだJSONを渡し、時間はtimeout_seconds（既定120秒）、出力は256MBまでです。起動の前にASCの確認（Bashの命令と同じ判定）が拒否と答えた抽出器は起動しません。出力の形・必ず要る性質・IDの形を確かめ、1つでも失敗・時間切れ・形の違いがあれば全体を失敗にします。点と線をまとめ、検査を走らせ、problem・known（code-graph-gap）・excluded（code-graph-allow）・unsure・対象が0件の検査・読めない所・まとめで採らなかった物・未対応のfile（Gitが追跡し、どのcoversにもignoredにも当たらないfile）・扱わない問いを毎回表示します。結果（code-graph.jsonとcode-graph.sqlite）は--output-dirの新しいdirectory（既定は一時directory）に書きます。problemが無ければexit 0、problemがあれば2（結果を書いた後）、設定が無い・誤り、抽出器の失敗、出力の形の誤りは1。「一致」は抽出器が取り出した範囲で矛盾が無いというだけで、変更が正しい証拠ではありません。\n\ncode-graph query <repo> <node> [--reverse]\n同じ設定と抽出器でコードグラフを毎回作り直し、1点（ID は 種類:名前）のつながりを JSON（schema code-graph-query/v1）で標準出力に出します。結果は書きません。confirmed・possible はその点に直接つながる線だけで、may_ で始まる線が possible です。前向きでは線を向きのとおりに種類を問わず行ける所までたどり（1度通った点は再び通らない）、途中で通った may_ の線を uncertain_edges に、着いた点の読めない所と点の決まらない読めない所を unresolved に出します。--reverse はその点に来ている線を返し、先までたどりません（uncertain_edges はいつも空）。unresolved には、その点の種類へ線を引ける種類の点の読めない所と、点の決まらない読めない所を出します。unresolved・possible・uncertain_edges のどれかがあれば complete は false で、出た物で全部とは言えません（「無い」と答えずに read_next を読む）。outside（コードグラフが答えを持たない問い）は毎回全部出します。complete が false でも exit 0、設定が無い・誤り、抽出器の失敗、出力の形の誤り、無い点、コードグラフ自身の問題（duplicate-id・unknown-kind・missing-node）は答えずに exit 1。\n\ncode-graph gaps <repo>\n同じ設定のannotatedのfileからcode-graph-gapの例外を読み、理由に書いたIssue（#番号、またはowner/repo#番号）が開いているかをgh issue viewで確かめます。code-graphの命令で通信するのはこれだけで、checkとqueryはIssueを見ません。全部開いていればexit 0（gapが0件でも）、閉じたIssueがあればexit 2（抜けを直したか確かめ、直したら例外を消す）、設定が無い・誤り、番号の無いgap、repoのGitHubのrepositoryやIssueを読めないときはexit 1（開いているとは読まない）。',
    'local-check':'local-check <worktree> --head <PRの完全HEAD> --base <マージ先の完全SHA> [--review-status <status.json>...] [--fresh]\n手元にある2つのcommitを指定します。baseの.agent-skill-chain/light-path.jsonのtestCommand（argv配列、enabledによらない）をPRのHEADの一時checkoutで実行します。baseにtestCommandの宣言が無ければ、--review-statusに渡したreview-runのレビューの鎖が記録した検証の命令（Reviewerが依頼で読んだ命令）をshellから実行し、証拠に命令と鎖の記録のhashを残します（testなしの鎖には命令が無く、merge-checkがHEADにtestが無いことを照合します）。PRのコードが現在の権限で動くので信頼できる環境で実行してください。依存の準備も命令に含めます。testの上限は既定30分で、baseのlight-path.jsonのtestTimeoutMs（ミリ秒の整数。60000〜14400000）で変わります（review-runと同じ。作業のbranchの宣言は使わない）。途中で止めると、testのprocess groupへSIGTERMを送り、最長3秒（baseのtestStopGraceMs、ミリ秒の整数。1000〜120000で延ばせる）待ってからSIGKILLを送ります。標準出力のJSONに証拠のpath（evidence）と標準出力・標準エラーの記録先（log）を返します。両方をそのまま保管し、merge-check --local-check <evidence>で照合します。成功はexit 0、検証失敗は2、引数・準備の誤りは1。HEAD・baseが変われば取り直します。<worktree>がそのHEADでcleanで、同じ命令が同じtreeで合格済み（review-runの検証・その--pre-commit・host-sessionの再確認の前のtest）なら、testを流し直さずその合格を証拠にします（記録のreusedに出典。無視されたfileは一時checkoutと違い得るので、流し直すなら--fresh）。',
    'merge-check':'merge-check <owner/repo> <PR> --head <完全HEAD> --base <branch> (--review-status <status.json>... [--review-base <receipt SHA-256> <status.json>...] [--review-base-suffix <status.json>...] | --reviewed <完全HEAD> | --light | --distribution) [--require-check <name>... | --local-check <evidence>] [--grant-at <ISO 8601> (--revocation-repo <owner/repo> | --revocation-owner <owner>)...] | merge-check <owner/repo> <PR> --head <完全HEAD> --base <branch> --after-merge\n--review-status（繰返し可。host-sessionの出力先のstatus.json）は、初回のレビューから最後の再確認までを順に渡し、Evidenceの鎖を照合します：各レビューがcompleted、result.txtのhashと末尾の判定行（ASC-REVIEW high=<n> medium=<n> low=<n> question=<n>）がstatus.jsonと一致、初回がPRのmerge baseからの差分を全pathで見た、各再確認が前のレビューのstatus.jsonのhashを名指しそのHEADの子孫を見た、最後のレビューがhigh=0 medium=0。レビューしたHEADはEvidenceから導き、PRのHEADがそれとbaseのclean mergeだけでできていることを照合します（後に独立レビューを受けていないcommitがあれば失敗）。--reviewedだけの呼出しは従来どおり照合し、reviewEvidenceにlegacy-unverified（info）を出します。baseの.agent-skill-chain/review-evidence.jsonが{"required": true}なら失敗です。--light（--reviewed・--review-statusとは排他）は、light path（独立レビュー省略）の対象かをPRのファイル一覧とbaseのlight-path.jsonから機械で判定します。--distribution（--light・--reviewed・--review-status・--after-mergeとは排他）は、配布資産だけの更新かを判定します：PRのmerge baseの上で、公式Releaseのtarball（SHA256SUMSで照合）と実行中のCLIのproject-assetsで更新を再生し、変更のすべてのpathがpath・中身・mode・追加・削除で一致すれば合格です（実行したcheckoutのGitにPRのHEADとmerge baseが要る。CLIの版が目的の版でない、Releaseを取得・照合できない、版を下げる変更などは不合格）。--review-statusの初回レビューが一致したpathを外していれば（status.jsonのdiff.distribution）、同じ照合をやり直し、外したpathの集合が同じときだけ合格にします。\nbaseに必須checkが無ければ（GitHubのプランの制約でrulesetsのAPIが「Upgrade to GitHub Pro …」の403を返す場合も、rulesetsが無いものとして同じ）、--require-check <name>（GitHub、繰返し可）か、local-check <worktree> --head <完全HEAD> --base <マージ先の完全SHA>が返す証拠を--local-check <evidence>で指定します。PRのHEAD、baseのSHAとlight-path.jsonのtestCommand、成功、証拠とlogのhashを照合します。baseにtestCommandの宣言も無ければ、--review-statusの鎖が合格した場合だけ、local-check --review-status <同じstatus.json...>の証拠（鎖が記録した命令と記録のhashを照合。sourceはlocal-check-review-chain）か、testなしで始まり最後までtestなしの鎖でPRのHEADにtestの宣言・testのfileが無いこと（.agent-skill-chain/の下で、実行中のASCかbaseの配布の記録と同じbytesのfileは数えない。sourceはno-test-chain）で成功です。どれも無ければ失敗で、detailにその状態で使える手順だけを示します。設定済みの必須checkは代替できません。\nmerge直前・直後に機械で観測できる確認をまとめて読取り専用で行います（gh api のGETとGraphQLのqueryだけ。--distributionでは公式のReleaseをgh release downloadでも読みます。merge・update-branch・CIの再実行はしません）。直前：PRがopenでDraftでない、HEADが--headと一致、baseが--baseと一致、mergeStateStatus（BEHINDなら次の手順を示す）、PRのHEADが--reviewed（独立レビューと是正の対象HEAD）かその上のbaseのclean mergeの連鎖、baseのrulesets・branch保護の必須checkが--headで全成功（cancelledは再実行のコマンドを示す）、strictなbaseではHEADがbaseを含むこと、未解決threadが0（ページングとtotalCountを照合）、mergeの命令（項目mergeQueue。baseがmerge queueを要求しなければgh pr merge --match-head-commitで直接merge。要求すればrepositoryがauto-mergeを許可するか（autoMergeAllowed）も読み、許可すれば同じgh pr mergeで列に入れ、許可しなければGraphQLのenqueuePullRequestをexpectedHeadOid（確認済みHEAD）付きで示す。読めなければ命令を選ばずunreadable）、--grant-atを付けたときは記録された範囲で取消しの定型行asc-merge-grant-revokedの検索と対象PRの直接読取り（行頭・code block外、付与より後の時刻）、closing keywordと関連付けの一覧（判定しない）。直後（--after-merge）：MERGED、merge commit、HEAD、baseがmerge commitを含むこと、merge commitとHEADのtreeの一致（不一致は報告のみ）、closing keyword・関連付けで結んだIssueが閉じたかと、本文が参照する閉じていないIssueの一覧（info。結んだIssueを先に、本文の参照と合わせて30件まで読み、超過分はnotReadに示す。参照先がPRのものはpull requestsとして別に示す。読めないものはunreadable、閉じたうちnot_plannedは区別して示す）。1項目でも成功でなければexit 2、読めない・未完了も失敗です（info・not-applicableの項目は失敗に含めません）。実行の前と、不合格・実行時の誤りで終わったときに引数のPR・HEADの合格の記録を消し、merge直前の形が合格したときだけ、実行した場所のGitのworktree共通の管理directory（git-common-dirのasc-merge-check/）にrepository・PR・HEAD・baseの名前とSHA・期限（15分）を書きます（JSONのmergeEvidence）。Claude Codeのhook（edit-context）はgh pr mergeと、merge queueに入れるgh api graphqlのenqueuePullRequest（HEADとPRのnode idを照合）の直前にこれを照合します。同じ権限のAgentは記録を書けるので、偽造は防ぎません。出力はmergeの許可ではなく、会話の許可と範囲の照合はAgentが行います。stderrには、その時点の規則の段落（直前：merge-grant.mdの「許可の段階と範囲」の段階の表・範囲・許可の照合。--after-merge：post-merge.mdの同期と整理）を、成否によらず毎回出し、JSONの`rules`に所在を示します。',
    'risk-check':'risk-check <worktree> --base <branch>\n小さく低リスクな変更が独立レビューを省くlight pathの対象かを、決定的な機械ゲートで判定します。lightになるのは、testの領域の外にある文書（md・txt・rst・adoc。dotfileを除く）だけの変更です。作業tree・branch・indexは変えず、testも実行しません。lightの判定はworktreeのGitの管理directory（asc-review/）へ終了時のhookが読む記録として書きます（書けなければstderrに示し、判定はlightのまま）。既定で有効（baseにlight-path.jsonが無ければ有効、enabled:falseで無効、true/false以外のenabledは不正でnormal）。fail-closedで、enabled:false・設定が読めない・未commitの変更・変更が大きい・削除/rename・binary/submodule・保護path（認証・権限・schema・API・依存・CI・hook・Agent指示ファイル等）・権限の判断を書いた行の変更（role・owner・permission等の語、pathに関係なく）・文書以外のfile（コード・設定・data・dotfile）・testの領域の変更・merge時にdeployするworkflowのいずれかなら normal です。設定はbaseのcommitから読み、変更自身はlight pathを有効にできません。Agentはnormalへ上げることしかできません。light=exit 0、normal=exit 2。権限の判断を書いた行を変えた場合は、実装とレビューの規則（implementation.mdの認可を変えるとき・review.mdの認可を変える差分）を`authorization`に付けます（未commitの行も含めて判定します）。未commitの変更があれば、そのfile名（10件まで）と次の手順を`uncommitted`に示します。出力の1行目に判定（path=light|normal）と次の手順を出します。lightで全結果のJSONを一時directoryのfileへ保存できたときは、JSONはそのfile（pathは1行目の末尾）にあり、標準出力は1行だけです。それ以外（normal・未commit・保存失敗）は2行目以降にJSONを出します。出力はレビューでもmergeの許可でもありません。normalのときは、JSONの`review`に独立レビューの起動の命令と、依頼文に書くこと・起動の規則（差分とReviewer向けの規則はhost-sessionが付ける、新規Context、読取りの制限、失敗時は未完了、是正の行に従う）を数文で示します。normalでもlightでも、stderrに提出の記録とIssueを閉じるkeywordの段落（review.mdの「独立レビューと提出」の1段落）を出し、JSONの`rules`に所在を示します。',
    'review-run':'review-run <worktree> [--pre-commit] [--base <ref>（既定 worktree-createのbase、無ければorigin/main）] [--request-file <file>] [--issue <N>] [--test-command <cmd> | --no-test <理由>] [--uncertain <点・処置・根拠>]... [--name <名前>] [--timeout-ms <ms>] [--in-scope-question <id>]... [--unreached-question <id>]... [--verification-only] [--authorization-read] [--restart] [--host claude]\n独立レビューを1回の呼出しで行います。編集の後は、編集と同じBashの末尾に`review-run <worktree> --pre-commit && git -C <worktree> add -A && git -C <worktree> commit -F <worktreeの外のfile> && review-run <worktree>`と続けます（shellの場所によらず、サブエージェントでも同じ。この呼出しに`cd`と変数の代入（`W=…;`）を入れず、絶対pathのまま書く。代入した変数を使う命令にはClaude Codeが確認を求め、headlessでは拒否される。commitはHostのBashの`git -C`なので、Hostのpermissionの規則・hook・既定の確認が判定します。このコマンドはcommitしません。この鎖は推奨の形で、ASCのhookは鎖の形を判定しません。ASCのhookが止めるのは、`git commit`とだけ書いたHostのdenyの規則に当たる`git -C <worktree> commit`と起動役の後ろの`git commit`だけです）。既定・マージ先のbranchとdetachedのHEADでは、--pre-commitがtestの前にexit 2で止まります。--pre-commitは、下の検証を作業treeで実行するだけです（失敗・作業treeを変えたtestならexit 2で、&&で続くcommitは実行されない。risk-checkがlightとする文書だけの変更はtestを走らせない。変更が無い、前回のレビューのHigh・Mediumが未解決でHEADも同じ、のいずれもexit 2）。成功すれば、testした内容を記録し、commitの後のreview-runはHEADがその内容なら同じtestを繰り返しません。利用者がcommitを禁じた場合は、chainを実行せず報告します（--pre-commitなしのreview-runは未commitの変更で止まる）。ReviewerにClaude Codeを起動するので、Claude Codeの外では起動せずrisk-checkの経路を案内します（利用者がClaude Codeを選んだ場合だけ--host claude）。中でrisk-checkを実行し、未commitの変更があれば止め（exit 2）、lightなら判定の1行を出して終わり（exit 0）、認可を名指す差分では止まらず、testと起動の前に規則を表示し（全文は1つのレビューの鎖で1回、後の呼出しは1行）、規則と該当した場所をReviewerへの依頼に入れます（--authorization-readは不要になり、付けても何もしない）。normalなら検証をこの呼出しの中で1回実行します（--test-commandを渡せばその命令をbaseのlight-path.jsonのtestCommandや鎖の記録した命令の代わりに流し、無ければtestCommand、それも無ければ鎖の記録した命令。渡せる命令の条件はv05/USAGE.mdの「全体の試験はHEADごとに1回」。失敗ならReviewerを起動せず落ちたtestとlogのpathを出してexit 2。どちらも無ければ--no-test <理由>で「検証は未実行」と依頼に書くか、止まってexit 2）。testの上限は既定30分で、baseのlight-path.jsonのtestTimeoutMs（ミリ秒の整数。60000〜14400000）で変えられます（作業のbranchの宣言は使わない。範囲外・整数でない値はtestの前にexit 2で止める）。途中で止めたtestは、SIGTERMの後に最長3秒（baseのtestStopGraceMs、ミリ秒の整数。1000〜120000で延ばせる）待ってからSIGKILLします。時間切れでは使った上限と経過時間を出してexit 2。依頼には元要求の原文・risk-checkの理由・実行した検証・--uncertainを入れます。元要求の原文は、Claude Codeではこの会話の記録から取り込みます（worktree-createの直前の利用者の発話を作業開始、その後の発話を追記として一字も変えずに。親はfileを書かない）。作業開始の発話を特定できなければ起動せずexit 2で、--issue <N>（gh issue viewの本文）か--request-file <file>を渡します。--request-fileは、作業開始の発話を特定できればそれを全文で含むかを照合し、含まなければ「不一致」でexit 2。記録が無いHostではその旨を出して続けます。鎖は初回の元要求に束縛され、別の--issue・別のfileでは再確認せずexit 2。--test-commandはguardが拒否・確認する命令、何も検証しない命令、失敗が終了値に出ない形（||・;・pipe等）を、--no-testはtestがあるprojectを受け付けません（.agent-skill-chain/の下で、実行中のASCが同じpathに置くbytesかbaseの配布の記録のbytesのままのfileはtestと数えない。HEADの記録は使わない）（exit 0でも件数の行が無い命令は「未確認」として依頼に書き、認識する形の例とlogの最後の行を出す。認識する件数の行の例: '+COUNT_LINE_EXAMPLES+'。runnerの件数の行がこれらと違えば、baseの.agent-skill-chain/light-path.jsonのtestCountPatternにその行の正規表現を宣言する（baseの宣言だけを読む。不正な正規表現・空の行に一致する宣言では止まる）。再確認に渡した--test-commandは、成功済みの鎖でもその回の検証として流し、新旧の命令を再確認の依頼に入れる（鎖の命令は変えない。初回の検証がこの「未確認」だった鎖では、渡した命令が鎖の命令になる）。--restartは前回にHigh・Mediumが未解決なら受け付けません。ただし、質問件数の不整合で完了しなかった同一HEAD・branchの再試行は、当該失敗の指摘をすべて引き継いで実行します。再確認の回数に上限はありません（High・Mediumが残れば、直してcommitし、同じ命令で次の再確認を行います）。--verification-onlyは、前回のレビューのHEADのまま（commitを足さずに）、そのレビューが残したHigh・Mediumのうち検証だけで済むもの（testを実行していない等）を確かめる再確認です（--restart・--pre-commitとは併用しない。HEADが変わっていれば、または前回に未解決のHigh・Mediumが無ければexit 2）。前回の記録が壊れていれば新規とも合格とも扱わず止まります（--restartで全体を初回から。その場合lightにしない）。記録したbaseより後から始まる--baseは受け付けません。Reviewerはhost-session claude <worktree> --diff-base <base>と同じ関数・設定（新しいContext、読取りツールだけ、モデルはASCが決めるopus、自動:→済:の命名、status.json）で起動します。出力先と依頼はworktreeのGitの管理directoryのasc-review/<番号>/に置きます。2回目以降の呼出しは前回の完了したレビューを見つけて再確認（--previous-review）として起動します（再確認の範囲はhost-sessionと同じ。最初に--test-commandを渡した鎖では、HEADにtestCommandが無ければ再確認の前にそれを再び実行）。HEADが前回のレビューから変わっていなければ起動せず前回の結果を出します。指摘が成立しないと判断したら、根拠のtestを足し、上のchainの最後のreview-runに--uncertain <id: 成立しない。根拠>を付けて再確認でReviewerに判定させます。標準出力は判定行・指摘ごとの1行（asc-findingsの目録の場所と反例、再確認ではunresolvedと新しい指摘の行。判定行と数が合わなければresult.txtを読む案内）・次の手順の1行・merge-checkに渡すstatus.jsonの一覧・状態とresult.txt・status.jsonのpathの1行で、result.txtの本文は出しません。High・Mediumが残れば最後の行が「未解決: <id>。完了ではない。次の1つ: <命令>」です。レビューが完了すれば指摘があってもexit 0（指摘は判定行と最後の行が示す）、検証の失敗・起動後の失敗・判定行の欠落・親の対処が要る停止はexit 2、引数・元要求の欠落やhost-sessionが起動前に止めた場合はexit 1。--restartは前回までの記録を続けず新しい初回のレビューを起動します。Codexとサブエージェント（経路2）はhost-sessionを使います。',
    probe:'probe pre <worktree> (--finding <id> --test <file>::<test name> [--where <file:line>])... (--not-applicable <id>:<file:line> --reason <text>)... [--review <review-output-dir> | --output-dir <dir>] [--timeout-ms <ms>]\nprobe post <worktree> [--review <review-output-dir> | --output-dir <dir>]... [--timeout-ms <ms>]\n是正の前後に、指摘が直ったかをprojectのtestで機械的に確かめて記録します（影の運用：記録だけで、レビューの判定・merge-checkの合否は変えません）。実行するのは、HEADの.agent-skill-chain/light-path.jsonのtestCommand（argv配列。npm・pnpm・yarnのtest・run <script>ならpackage.jsonのそのscriptが1つの命令のとき、その命令）だけで、probeは指定のtestの選択とreporterの指定だけを足します（light-path.jsonのenabledはlight pathだけの設定で、probeには効きません）。対応するrunnerはnode:test（TAP）・jest・vitest（JSON）・pytest（JUnit XML）。preは是正前のHEADで、未commitの新しいtestだけ（それ以外のfileの変更・未追跡fileがあれば止める）を各2回実行し、2回ともtestのfileの中のassertで失敗したら（製品コードの中のassertは判別不能）、testのpatchのhash・HEAD・runnerの版・環境を記録します。postは是正のcommit後のHEADで（HEADと違うfile・未追跡fileがあれば閉じない）、記録した全てのtestを各2回実行し、commitしたtestのfileがpreの時点のfileと同じで（後の回のtestを末尾に足した場合は、そのpreの記録のfileと同じなら可。それ以外の書換え・挿入・追加は変わったとみなす。改行はCRLFをLFとして比べる）、2回とも成功した指摘だけを閉じます（closedBy）。asc-findingsの指摘にsameKind（同じ種類の箇所）があれば、各箇所に--where（目録と同じ文字列）付きのtestを足すか、要求の外なら--not-applicable <id>:<箇所> --reason <理由>を渡します（理由だけのpreはtestを実行せず、是正の後でも可。理由が次の再確認の依頼に入るのは--review <そのレビューの出力先>を付けたときだけです）。testも理由も無い箇所が残れば、主なtestが通っても閉じずpartial（AIの再確認へ）とし、出力のsummaryに箇所を書きます。error・時間切れ（既定120000 ms、上限2147483647 ms、process groupごと止める）・flaky（2回で結果が違う）・skip・見つからない・判別不能、testCommandの宣言が無い・runnerが対応外・testが変わった場合は閉じず、route ai-recheck（AIの再確認へ回す）と理由を記録します。結果は--reviewのレビューの出力先（status.json・result.txtは読むだけで書きません。result.txtにasc-findingsのblockがあれば--findingのidを照合）か--output-dir、省略時はworktreeのGitの管理directoryのasc-probe/にclosures.jsonとして置きます（いずれもworktreeの外。worktreeの中は拒否）。指摘のidはレビューの回ごとに重なるため、記録済みのidを別の回が記録しようとするか、閉じた記録（closedBy）を記録し直そうとすると止めます（同じ回で閉じていない記録へのpreのやり直しは可。--reviewのresult.txtが無いとき、理由は回を判別しません）。回ごとに--reviewか別の--output-dirを使います。出力はJSON。記録できればexit 0、引数・前提の誤りはexit 1。悪意ある記録の書換えは防ぎません。',
    'post-merge-check':'post-merge-check <repository-directory> --head <merge済みPRの完全HEAD> --merge-commit <完全SHA> --base <マージ先branch> --worktree <整理するworktree>... [--remote <name>] [--allow-ignored <worktree内の相対path>]...\nmerge後（merge-check --after-mergeの後）に、指定したworktreeとそのlocal branchを整理してよいか、マージ先のlocal branchをfast-forwardしてよいかを、local Gitだけで読取り専用に判定します（fetch・削除・refの更新はしません）。worktree：登録済みでmainでない・lockされていない・他のworktreeを含まない、HEADがmerge済みPRのHEADかその祖先、merge前のマージ先に既にあったHEADでない（別の作業のworktreeの疑い）、未commit・未追跡・依存（node_modules等）以外のignored・入れ子のrepo（依存の下も探す）・submodule・進行中のmerge等が無い。merge commitの第2親が--headであること（親が1つならinfo）。branch：PRのHEADに含まれ、git branch -dが通る（upstream、無ければ実行先のmain worktreeの同期後のHEADにmerge済み）。マージ先：local branchが<remote>/<base>の祖先で、checkoutしているworktreeがclean。1項目でも成功でなければexit 2。成功した対象についてだけ、実行すべきコマンド（比較付きupdate-ref、または確かめたSHAへのmerge --ff-only --no-overwrite-ignore・worktree remove・branch -d）を順に出力します。出力は削除の許可ではありません。--remote省略時はorigin。',
    'resume-context':'resume-context [<directory>] | resume-context --hook\ncompaction後・新しいContextの開始時に、repositoryのworktree・branch・HEAD・未commit件数を短い文で表示します（引数で呼ぶとGitの読取りのみ・ネットワークなし）。localのrefの既定branchの委任の記録に「（聞かずに行う）」の起票の行があれば、その写しと、起票の前にdelegation-checkを実行する行動を1つ示します。--hookでは、compaction・/clearの後のその場合に限りhook自身がdelegation-checkを実行し（新しいsessionでは実行せず、ネットワークを使わない。15秒まで。remoteの既定branchだけをfetchし、そのrefとreflogを書きます。環境変数ASC_RESUME_DELEGATION_CHECKが0・off・false・noなら行わない）、AUTHORIZEDなら照会の時刻と記録のcommitを添えて起票してよい条件を、DENIEDなら許可が無いことを示します。それ以外は上の行動を示します。--hookはHostのSessionStart hook（project-assetsが--register-claude-skillの利用先の.claude/settings.jsonへmatcher startup|compact|clearで既定で登録）の入力JSONのcwdとsourceを使います。sourceがstartup（新しいsession）なら委任の行だけを示し、無ければ何も出しません。sourceがcompact・clearのとき、書き方の短い一覧を添え、入力のtranscript_pathがClaude Codeのprojects directoryの下にあれば、memoryはWrite・Editの道具で書くことの1行も含めます。新しいsession（startup）とresumeでは添えません。sourceがcompactかclearなら、入口の許可の境界の2つの規則（skills/asc/SKILL.mdの本文と、compaction時の許可の扱い・merge許可がreleaseを含まないことの要点の1行、約1.5 KB）を末尾に再送します（ASC_RESUME_RULES=0で外す）。入力の読取りとGitの読取りを約10秒、delegation-checkを含めても約25秒（Nodeの起動の時間は含まない）で打ち切り、失敗しても終了コード0で一文を返します。',
    'delegation-check':'delegation-check [<repo-dir>]\n委任の記録の「（聞かずに行う）」の起票の行を使えるかを判定します。remoteの既定branchだけをfetchし、その記録の形式（付与者・時差付きの付与の日時・範囲）と、GitHubの既定branchの保護（直接pushの禁止とレビュー必須。実行者もbypassできないこと）を確かめ、AUTHORIZED・DENIED・UNKNOWNと根拠（ref・commit・条件・理由）を短く返します。確かめられないものはUNKNOWNです。人の入力は待たず、全体で約60秒までです。起票はせず、fetchしたref（とそのreflog）以外は書きません。終了コードはAUTHORIZEDが0、DENIED・UNKNOWNが2、引数の誤り等が1です。',
    'edit-context':'edit-context --hook\nClaude CodeのPreToolUse hook（matcher Edit|Write|MultiEdit|NotebookEdit|Bash|Agent|Task。project-assetsが--register-claude-skillの利用先の.claude/settings.jsonへ既定で登録）用です。Agent・Taskの呼出しは止めません（sessionで最初のAgent・Taskと`--model`付きの`host-session`の起動には、入口では短い文だけにしたskills/asc/references/coordination.mdの「サブエージェントのモデル選択」を1回返す）。sessionで最初の、Edit・Write・MultiEditでの編集、BashでのASCの`start`（pathは--pathから）、Bashのcommandで静的に分かる書込み（リダイレクト・tee・sed -i等。埋込みのpython・node等は書込みの徴候がある場合だけ）の直前に、そのpathに当てはまるASCの案内の節（skills/asc/references/implementation.mdの節の全文。文書だけでなければ変更前の確認と実装と検証の実行に、テスト・保存済みデータの形・UI/API/永続化の境界のpathではその節を足す。実装と検証の実行とテストを足すときは、worktree-verify・CIの遅さの段落を除き、それらはworktree-verify・gh pr checks/gh run/merge-check等の命令の時に1回返します。ASC_STEP_GUIDANCE=0で外れるのはこの命令の時の段落だけで、節の案内は外れません）をadditionalContextで返します。文章の文書のpathと、Bashのgh pr create|edit|comment・gh issue create|edit|commentの直前には人に読ませる文章の規則（skills/work-coordination/SKILL.mdの3節）を、git commitの直前にはその要点の段落を返します（コードだけの変更では返しません）。pathが静的に分からなければ共通と既定の節です。同じsessionで同じ節は1回だけです（subagentはそれぞれ1回）。hookがHostの上限で打ち切られて節がモデルへ届かなかった場合は、sessionの記録（transcript_path）で届いたことを確かめられるまで示したことにせず、次の呼出しで再び示します（記録が読めなければ従来どおり示したものとします）。本体のsessionでモデルが既に全文を読んだ節は、sessionの記録（hookの入力のtranscript_path）で確かめて示しません（切れた読込み・compactionの後・記録が読めない場合は示します）。Bashの`start`以外で最初に示すときは、ASCの手順の所在を1行添えます。pathは作業directoryに対して字句的に正規化し、作業directoryの外（一時file等）とASC・Hostのfile（どの階層の.agent-skill-chain/・.claude/・.agents/・.codex/・.git/も）には返しません。案内の前に、Bashの再帰削除（rm -r・find -delete・find -exec rm・xargs rm -r）を判定し、system/home/一時dirの根・repositoryの根と.gitは拒否します（明示の絶対pathで書き直す理由を返します。値の分からない変数・command置換など対象を読めないだけの削除は止めません）。値を取るoption付きのshellが標準入力から実行するhere-document・here-stringも調べます。repositoryの根で.gitや親に一致し得る部分globは拒否します。部分globやfindの-name・-inameでは、括弧式の中身を解釈せず、globとして働く最初の`[`から最後の`]`まで（閉じ括弧として働く`]`が後ろになければ末尾まで）を任意の文字列（空文字列を含む）とみなします。ただし、その範囲が閉じていて、ASCIIの英数字と`[`・`]`だけでできているとき（範囲・文字クラス・否定が無いとき）は、そこに書かれた文字だけからなる任意の文字列とみなします。その範囲の外では`*`を任意の0文字以上、`?`を任意の1文字として、パターンを名前全体と照合します。展開を含まない語で引用したglob文字は文字どおりに扱います。repositoryの根での`*/objects`のような削除は、ドットで始まる項目（リンク先が存在しない場合を除く）の下に残りのpathと一致するものがある場合や、一致しないと確かめられない場合に拒否します。ASC_MERGE_GUARD=1の時、Bashの`gh pr merge`では、`--match-head-commit`に照合済みの完全なSHA（40桁または64桁の16進）が必要です（空なら止まる`${HEAD:?}`の形の変数は、下の合格の記録の照合で拒否されます）。command置換（localの読取り・バッククォートを含む）は拒否します。同じ命令にremoteを読む呼出し（gh pr merge以外のgh・git ls-remote・git fetch・git pull・git remote update・git remote show <remote>（-nを除く）・git submodule update --remote・curl・wget）がある場合や、入れ子の解析上限（3段）で未解析のコードが残る場合は完全なSHAの直書きだけを許します。さらに、合格したmerge-check（mergeの前の形）が作業directoryのGitのgit-common-dirに書いた記録のうち、`--match-head-commit`のHEADと一致し、命令や環境にrepository（-R・URL・GH_REPO）やPR番号があればそれも一致する、15分以内のものが無ければ拒否します（HEADが変数なら照合できないため拒否。偽造は防ぎません）（既定ではどちらも行わない）。ASC_MEMORY_GUARD=1の時、BashでこのsessionのClaude Codeのmemory（transcript_pathのprojects directoryの下の、transcript・作業directory・そのmain checkoutのprojectの<project>/memory/）へ書く命令は、利用者に確認を求めず、Write・Editの道具で書く案内を理由にして拒否します（削除・移動元は従来どおり。transcript_pathが無い・別の形なら何もしない）。字句のpathで実行するscript fileと、wrapperの"$@"が実行する命令は、mergeと再帰削除とgh apiの書込みの判定にかけます。hookは確認（ask）を返しません。外部を変える操作・取り消せない操作を止めるのは、Hostの権限（permissions・auto mode）・sandbox・操作される側の保護です。sessionで最初の`gh pr`の操作（mergeの前の`merge-check`は同じ本文を自分で出すので目印だけ）には、入口では短い文だけにしたskills/asc/references/merge-grant.mdの「許可の段階と範囲」の全段落を1回返します（merge・許可に触れる入力でprompt-contextが示していれば返しません）。`gh pr merge`は規則のためには止めません（mergeの規則は、mergeの前に要るmerge-checkが示します）。モデル選択の規則は、上のとおり最初の起動の結果と一緒に返し、起動を止めません。Hostの設定のdenyの規則（`Bash(git commit:*)`等）に当たる`git -C <dir> add|commit`は、Claude Codeが命令の先頭でしか照合しないので、hookが拒否します。ASC_GH_WRITE_GUARD=1の時、`gh api`でのrefのforceの書換え・既定のbranchの書換え・repositoryの削除を拒否します。Bashの`gh pr create`には提出の記録と完了の基準の照合の節をそのたびに、`--model`付きのASCの`host-session`の起動にはReviewerのモデルの段落をsessionで1回返します（`--model`の無い起動には何も返しません。依頼文の要点は`risk-check`の`review`が起動の前に、経路の所在は失敗した`host-session`の出力が示します。認可の行を変える差分の初回レビューを記録する`host-session claude-subagent --complete <dir>`には、認可の是正の規則も返します）（命令の結果と一緒に届く。ASC_SUBMIT_GUIDANCE=0・ASC_REVIEW_GUIDANCE=0で外す）。Bashの終わらない待機（ループの中の`pgrep -f`とループの外も含む`pkill -f`で型が命令自身に一致するもの、`/dev/null`をgrepする条件、ループの条件か`break`・`exit`・`return`につながる回数・時間の比較が無い`until`/`while`＋`sleep`。前景の命令にも返す）には理由と直し方を、サブエージェントの最初の`run_in_background`には背景のshellを報告の前に止めることを返します（止めない。ASC_WAIT_GUIDANCE=0で外す）。入力の上限超過・時間切れ・読取り失敗・JSONの解析失敗・安全判定の例外と、判定する入力の形の誤り（objectでない・tool_nameが文字列でない・Bashのcommandが空か文字列でない・Bash・Monitorのcwd・agent_id等の誤り）では何も返さず、Hostの判断に任せます。編集toolと、判定がどれも読まないtool（Bash・Monitor・Agent・Task以外）は判定しません。案内の生成に失敗したときは案内を省きます。終了コードは0です。OSの一時directoryの利用者ごとのdirectoryに、sessionと節ごとの目印fileを置きます。Codexには対応しません。',
    'notify':'notify --hook\nClaude CodeのNotification hook（project-assetsが--register-claude-skillの利用先の.claude/settings.jsonへmatcher permission_prompt|idle_prompt|elicitation_dialogで、--notify-hookを付けたときだけ登録（opt-in）。ASC_NOTIFY=0で個人だけ止める）と、任意のStop hook用です。確認待ち（permission_prompt）・入力待ち（idle_prompt等）・応答の終了（Stop）を、OSの通知（macOSはosascript、Linuxはnotify-send。無ければ何もしない）で知らせます。環境変数ASC_NOTIFY_SLACK_WEBHOOKにhttps://hooks.slack.com/のURLがあればSlackにも送ります。通知文はproject名と場面だけで、入力・会話・応答の本文は送りません。sessionを止めず、失敗しても出力なしで終了コード0です。Codexには対応しません。',
    'exec-shim':'exec-shim --hook | exec-shim --codex\n任意（opt-in）のgh・gitの起動時の確認です。--hookはClaude CodeのSessionStart hook（project-assetsが--exec-shim-hookを付けたときだけ.claude/settings.jsonへ登録）用で、そのsessionのshimのdirectoryを作り、CLAUDE_ENV_FILEへPATHの1行を足します。--codexは利用者のshimのdirectoryを作り、Codexの設定へ手で足すshell_environment_policy.setの項目をJSONで表示します（設定fileは書き換えない）。止める操作と限界は利用手順の「gh・gitの起動時の確認」。',
    'secret-guard':'secret-guard --hook\nClaude CodeのUserPromptSubmit hook（project-assetsが--register-claude-skillの利用先の.claude/settings.jsonへ既定で登録。ASC_SECRET_GUARD=0で個人だけ止める）用です。利用者の入力に秘密らしい文字列（秘密鍵、AWS・GitHub・Slack等のtoken、URL内の認証情報、password=等の代入）があれば、{"decision":"block"}で送信前に止め、種類だけを示します（値は出しません）。検知はlocalの正規表現だけで、外へ送りません。検知以外（入力の誤り・失敗を含む）は出力なしで終了コード0です。Codexには対応しません。',
    'prompt-context':'prompt-context --hook\nClaude CodeのUserPromptSubmit hook（project-assetsが--register-claude-skillの利用先の.claude/settings.jsonへ既定で登録。ASC_PROMPT_CONTEXT=0で個人だけ止める）用です。利用者の入力がmerge・release・許可・承認等に触れれば（file名・path・識別子の一部としてのmerge（mergeTags・merge-utils.js・src/merge.ts等）は数えない）skills/asc/references/merge-grant.mdの「許可の段階と範囲」を、サブエージェント・委譲等に触れればskills/asc/references/coordination.mdの「サブエージェントのモデル選択」を、全文でadditionalContextに添えます（sessionで各1回。edit-contextの`gh pr`・サブエージェントの起動での提示と目印を共有し、このsessionで全文を読んだ段落は除きます）。入力を止めません。入力の誤り・失敗では出力なしで終了コード0です。Codexには対応しません。',
    'delegation-stop':'delegation-stop --hook\nClaude CodeのStop hook用です（既定の登録は廃止した。project-assetsは登録せず、以前の版が足した未編集の項目を取り除く。手で登録した項目からは今も動く。ASC_DELEGATION_STOP=0で個人だけ止める）。2つを見ます。(1) このsessionがworktree-createで作ったworktreeに、baseより先のcommitがあり、そのHEADにlightの判定（review-run・risk-checkの記録）もmerge-checkと同じ検査を通る完了した独立レビューも無いまま終える応答に、実行するreview-runの命令を案内（systemMessage）として一度だけ示します（risk-checkやtestは実行せず、Gitの管理directoryの記録だけを読む。会話の記録は読まない。Reviewerの起動が認証・版・権限で失敗した記録がある場合とASC_REVIEW_STOP=0の場合は示しません）。(2) 最後の応答が起票に触れ、IssueのURLも脆弱性・秘密の語も無く、localのrefの既定branchの委任の記録に「（聞かずに行う）」の起票の行があり、delegation-checkがAUTHORIZEDのときだけ、照会の結果と起票の条件・例外を案内として一度だけ示します。応答は止めません（ASC_STOP_BLOCK=1で、{"decision":"block"}で一度だけ止める動作に戻ります。Codexでは既定で一度だけ止め、ASC_STOP_BLOCK=0で案内にします）。stop_hook_active（trueまたは文字列"true"）の入力では示しません。どちらも同じsession・同じ条件（委任の記録の内容、worktreeとHEADの組）では一度だけ示し、Codexの目標継続やClaude Codeの自動継続の次のturnでも示し直しません（印はOSの一時directoryのhookの状態に置き、compactionでも消えません。session_idの無い入力と印を作れない場合は示しません）。自分では起票しません。それ以外（入力の誤り・失敗・時間切れを含む）は出力なしで終了コード0です。Codexでは、.codex/hooks.jsonのStopに手で登録したcodex-hookから同じ判定で動きます。',
    'spec-check':'spec-check <specs-directory> [--table <guide.md>]\n任意の検査です。品質保証範囲から参照するIDが置き場の表の正本に実在するかと、同じIDの行に同じ値が複数の文書で書かれていないかを読取り専用で調べます（仕様書は書き換えません）。表は既定で<specs-directory>/00_利用案内.md、文書は<specs-directory>/details/。検出があればexit 2。\nspec-check --hook\nClaude CodeのPostToolUse hook（matcher Edit|Write|MultiEdit。project-assetsが--register-claude-skillの利用先の.claude/settings.jsonへ既定で登録）用です。編集したfileが、置き場の表を持つ00_利用案内.mdか、その隣のdetails/の下のMarkdownのとき（project directoryより上は探しません）、同じ検査を走らせ、編集したfileを場所に含む検出（00_利用案内.mdなら全件）を、他のfile側の場所と共にadditionalContextで返します。検出の事実と、どちらを正本に残すかの判断が要ることを分けて書きます。toolを止めず、それ以外の編集・検出なし・失敗では出力なしで終了コード0です。Codexには対応しません。',
    uninstall:'uninstall <project-directory> [--apply]\n既定は撤去候補の表示のみ。--applyで正常な記録と配布時hashから所有を確認できた未編集資産・Host入口・管理記録を撤去します。競合があれば全体を停止し、利用者のfile・directory・設定・npm prefixは保持します。',
    'git-commit-guard':'git-commit-guard <repo> --branch <既定branch> [--apply]\n対象repoで保護する既定branchを明示し、標準Git pre-commitへの設置候補を表示します。--applyで明示的に設置します。既存pre-commitやcore.hooksPathがあれば変更せず終了します。このrepoの標準hookを使う通常のgit commitが対象です。',
    'project-assets':'project-assets <project-directory> [--register-skill] [--register-claude-skill] [--no-read-trigger] [--no-edit-hook] [--no-spec-hook] [--no-resume-hook] [--no-secret-guard-hook] [--no-notify-hook | --notify-hook] [--no-delegation-stop-hook] [--no-prompt-context-hook] [--no-exec-shim-hook | --exec-shim-hook] [--apply [--adopt-read-trigger <id>@<beforeSha256|absent>:<blockSha256>]]\n既定は差分表示のみ。登録オプションはHost選択を保存します。以後の通常更新でも登録Hostの入口を追加・更新し、未編集の廃止入口だけを削除します。--applyで適用し、編集・削除済み入口や未登録の同名fileとの競合は全体を停止します。Claude Codeを登録した利用先では、差分表示が readTrigger（CLAUDE.mdの末尾へ区切り付きのASCを読む契機の文例を追記）と editHook（.claude/settings.jsonへ変更の直前にASCの案内を示すPreToolUse hookを1項目追加）とspecHook（同じfileへ仕様書の編集の直後にspec-checkを走らせるPostToolUse hookを1項目追加）とresumeHook（同じfileへcompaction・/clearの直後にresume-contextで現在地と委任の記録の手掛かりを差し込むSessionStart hookを1項目追加。新しいsessionでは委任の行だけ。以前の版が足したmatcher compact|clearの項目が変わらずに残っていれば、startup|compact|clearへの置換えを差分付きで示します）とsecretHook（同じfileへ秘密らしい文字列を含む入力を送信前に止めるUserPromptSubmit hookを1項目追加。ASC_SECRET_GUARD=0で個人だけ止める）とnotifyHook（同じfileへ確認待ち・入力待ちをOSの通知で知らせるNotification hookを1項目追加。opt-inで、--applyは--notify-hookを付けたときだけ適用し、付けなければ記録もせず提案を続ける。ASC_NOTIFY=0で個人だけ止める）とpromptHook（同じfileへ、merge・許可・委譲に触れる入力にASCの該当する規則を添えるUserPromptSubmit hookを1項目追加。止めない。ASC_PROMPT_CONTEXT=0で個人だけ止める）とexecShimHook（同じfileへ、gh・gitの起動時に実際の引数を確かめるshimをBash toolのPATHの先頭に置くSessionStart hookを1項目追加。opt-inで、--applyは--exec-shim-hookを付けたときだけ適用する）を差分付きで示し、--applyはまだ採用も辞退もしていないものを適用します（onApplyが適用するもの）。--no-read-trigger・--no-edit-hook・--no-spec-hook・--no-resume-hook・--no-secret-guard-hook・--no-notify-hook・--no-prompt-context-hook・--no-exec-shim-hookで辞退し、採用・辞退は配布記録に残り再提案しません。以前の版が足したdelegation-stopのStop hook（Claude Code・Codex）は廃止し、ASCの項目のまま変わらずに残っていれば--applyで取り除きます（編集された項目は残します。--no-delegation-stop-hookは受け付けますが何もしません）。既存のbyteは変更・並べ替えしません（settings.jsonは2 spaceのJSONの形のときだけ。それ以外は文例を示し手での採用に任せます）。--adopt-read-trigger は表示されたid・beforeSha256・blockSha256に束縛して採用します。'
  };
  if(Object.hasOwn(nativeHelp,command)&&args.length===1&&['--help','-h'].includes(args[0])){
    console.log(`使い方: asc-v05 ${nativeHelp[command]}\n詳細: ${fileURLToPath(new URL('../v05/USAGE.md',import.meta.url))}`);
  } else if((command===undefined||command==='--help'||command==='-h')&&args.length===0){
    console.log(`ASC v0.5 — Goal・契約・Evidenceに基づく開発ハーネス

使い方: agent-skill-chain <command> [arguments]

標準（利用中のAI・既存の開発環境）:
  start <project-directory> [--path <changed-path>]... 作業場所と必要な責務を確認（非Gitも可・Agent起動なし）
  worktree-verify <worktree> <base> <owner-contract.json> [--output <external-result.json>]
      現在のHost権限で既存ビルド・テストを実行し対象commitへ対応付け

  host-session <claude|codex> <project-directory> --name <内容> [--model <model>（codexは必須）] --prompt-file <file> [--output-dir <new-directory>] [--diff-base <base> | (--previous-review <前回のoutput-dir>)...] [--json]
      独立レビュー・相談を命名して実行、結果保存後に完了名へ変更。是正後の再確認は--previous-review
      標準出力は要約（失敗の原因と対処・認可の是正の規則・是正の行・最後に状態と判定と出力先の1行）。status.jsonと同じJSONが要れば--jsonを付ける
  host-session claude-subagent <project-directory> --name <内容> --prompt-file <file> [--output-dir <new-directory>] (--diff-base <base> | (--previous-review <前回のoutput-dir>)...) [--json]
      Hostを起動せず（--model不要）、Gitの対象では--diff-baseか--previous-review必須。親が起動するサブエージェント用のrequest.mdを準備
  host-session claude-subagent --complete <output-dir> --agent-id <id> [--json]
      サブエージェントの記録から応答を写し、照合して完了を記録（標準出力の要約に経路2のPRの記録の行も出る）
  worktree-create <repo-root> <issue|none> <type> <slug> <base> [--path <changed-path>]...
      専用worktreeを作成（既存branch・作業場所は上書きしない）
  docker-cleanup-plan <worktree> [--project <name>] [--label <key>=<value>] [--output <external-plan.json>]
      worktreeのDocker資源の削除候補と保持理由を読取り専用で一覧（削除しない・削除許可ではない）
  code-graph check <repo> [--output-dir <new-directory>]
      任意。プロジェクトの抽出器でソースからつながりを取り出し、抜けと矛盾を検査（problemでexit 2。結果はrepoの外に書く）
  code-graph query <repo> <node> [--reverse]
      任意。1点のつながりを問い合わせ（complete:falseなら全部とは言えない。read_nextを読む）
  code-graph gaps <repo>
      任意。code-graph-gapの例外が挙げるIssueが閉じたかをghで確かめる（通信する唯一のcode-graphの命令。閉じたらexit 2）
  local-check <worktree> --head <完全HEAD> --base <マージ先の完全SHA>
      baseのtestCommandをPRのHEADの一時checkoutで実行し、merge-check用の証拠を保存
  merge-check <owner/repo> <PR> --head <完全HEAD> --base <branch> --review-status <status.json>... [--review-base <receipt SHA-256> <status.json>...] [--review-base-suffix <status.json>...] [--require-check <name>... | --local-check <evidence>] [--grant-at <ISO 8601> (--revocation-repo <owner/repo> | --revocation-owner <owner>)...]
  merge-check <owner/repo> <PR> --head <完全HEAD> --base <branch> --reviewed <完全HEAD> [--require-check <name>... | --local-check <evidence>] [--grant-at <ISO 8601> (--revocation-repo <owner/repo> | --revocation-owner <owner>)...]
  merge-check <owner/repo> <PR> --head <完全HEAD> --base <branch> --light [--require-check <name>... | --local-check <evidence>] [--grant-at <ISO 8601> (--revocation-repo <owner/repo> | --revocation-owner <owner>)...]
  merge-check <owner/repo> <PR> --head <完全HEAD> --base <branch> --distribution [--require-check <name>... | --local-check <evidence>] [--grant-at <ISO 8601> (--revocation-repo <owner/repo> | --revocation-owner <owner>)...]
  merge-check <owner/repo> <PR> --head <完全HEAD> --base <branch> --after-merge
      merge直前・直後の機械で観測できる確認を読取り専用でまとめる（info・not-applicable以外の1項目でも成功でなければexit 2。mergeの許可ではない）
  probe pre <worktree> (--finding <id> --test <file>::<test name> [--where <file:line>])... (--not-applicable <id>:<file:line> --reason <text>)... [--review <dir> | --output-dir <dir>] / probe post <worktree> [--review <dir> | --output-dir <dir>]...
      是正の前後に、宣言済みtestCommandで指摘の解消を確かめclosures.jsonへ記録（影：判定・merge-checkは変えない。対応外・宣言なしはAIの再確認へ）
  risk-check <worktree> --base <branch>
      light path（独立レビュー省略）の対象かを決定的なfail-closedゲートで判定（lightは文書だけの変更。作業treeを変えない・lightの判定をGitの管理directoryへ記録。Agentはnormalへ上げるのみ。レビュー・mergeの許可ではない。light=exit 0、normal=exit 2）
  review-run <worktree> [--pre-commit] [--base <ref>] [--request-file <file>] [--issue <N>] [--test-command <cmd> | --no-test <理由>] [--uncertain <点・処置・根拠>]... [--authorization-read] [--restart]
      risk-check・依頼の組立て・host-session claude（再確認を含む）・短い結果を1回で行う（完了なら指摘があってもexit 0。result.txtの本文は出さない）
  post-merge-check <repository-directory> --head <完全HEAD> --merge-commit <完全SHA> --base <branch> --worktree <path>... [--remote <name>] [--allow-ignored <path>]...
      merge後にworktree・local branchの整理とマージ先のfast-forwardの可否を読取り専用で判定（実行するコマンドは示すだけ・削除許可ではない）
  resume-context [<directory>] | resume-context --hook
      compaction後・新しいContextで、repositoryの現在地を短い文で表示（読取りのみ・SessionStart hook用）
  delegation-check [<repo-dir>]
      委任の記録の「（聞かずに行う）」の起票を使えるかを判定（既定branchだけをfetch・起票しない。AUTHORIZEDだけexit 0）
  edit-context --hook
      任意のClaude CodeのPreToolUse hook用。編集・start・Bashの静的な書込み・commit・PRの操作の直前に、当てはまるASCの案内の節をsessionごとに節ごと1回返す
  notify --hook
      Claude CodeのNotification hook（--notify-hookで登録するopt-in）・任意のStop hook用。確認待ち・入力待ち・応答の終了を、OSの通知（ASC_NOTIFY_SLACK_WEBHOOKがあればSlackにも）で知らせる（止めない・失敗しても終了コード0）
  exec-shim --hook | exec-shim --codex
      任意（opt-in）。gh・gitの起動時に実際の引数を確かめるshimを、Claude Codeのsessionの始め（--hook）またはCodexの設定の項目（--codex）として用意する
  secret-guard --hook
      Claude CodeのUserPromptSubmit hook（既定で登録）用。入力に秘密らしい文字列があれば送信前に止め、種類だけを示す（値は出さない・失敗時は止めない）
  delegation-stop --hook
      Claude CodeのStop hook（既定で登録）用。このsessionのworktreeに独立レビューもlightの判定も無いcommitを残して終える応答に、review-runの命令を一度示す（ASC_REVIEW_STOP=0で外す）。委任の記録が許可した起票を利用者に委ねて終える応答に、delegation-checkがAUTHORIZEDのときだけ一度示す（Claude Codeでは止めない。ASC_STOP_BLOCK=1で一度止める。Codexは案内を表示しないため既定で止め、ASC_STOP_BLOCK=0で止めない。起票しない）
  prompt-context --hook
      Claude CodeのUserPromptSubmit hook（既定で登録）用。merge・許可・委譲に触れる入力に、入口では短い文だけにしたASCの規則（許可の段階と範囲・サブエージェントのモデル選択）の全文をsessionで1回添える（止めない・失敗時は何も出さない）
  spec-check <specs-directory> [--table <guide.md>]
      任意。仕様書の品質保証範囲の参照切れと同じ値の二重記載を読取り専用で検査（書き換えない）
  spec-check --hook
      Claude CodeのPostToolUse hook用。仕様書の編集の直後に同じ検査を走らせ、編集したfileに関わる検出をAgentへ伝える（止めない・失敗しても終了コード0）
明示選択のsnapshot実行:
  run --snapshot <external-owner-request.json>
      範囲が明確な変更を実装・検証・独立レビューし、Draft PR/CIへ進める
  run-adaptive --snapshot <external-owner-request.json>
      許可されたGoalを必要なWork Unitへ分解して実行
  run-issues --snapshot <external-owner-issue-request.json>
      ownerが列挙した複数Issueを依存関係に従って実行

確認・再開:
  review --snapshot <external-owner-request.json>       現在の変更を独立レビュー
  goal-propose --snapshot <external-owner-request.json> Goal分解を提案
  restart-goal --snapshot <external-owner-request.json> 明示した再開条件・予算で再開
  probe-native <absolute-codex-executable>  モデル呼出しなしのネイティブ隔離診断
  capabilities                             対応コマンドとHost情報をJSON表示
  --version                                配布版を表示

導入・更新・撤去:
  project-assets <project-directory> [--register-skill] [--register-claude-skill] [--no-read-trigger] [--no-edit-hook] [--no-spec-hook] [--no-resume-hook] [--no-secret-guard-hook] [--no-notify-hook | --notify-hook] [--no-delegation-stop-hook] [--no-prompt-context-hook] [--no-exec-shim-hook | --exec-shim-hook] [--apply [--adopt-read-trigger <id>@<sha|absent>:<blockSha>]]       配布資産・登録Host入口の差分表示／未編集資産だけ同期／Claude Codeでは読む契機とedit-context・spec-check・resume-context・secret-guard・prompt-contextのhookも既定で追加（辞退可。notifyは--notify-hook、exec-shimは--exec-shim-hookで追加するopt-in）

  git-commit-guard <repo> --branch <既定branch> [--apply]  既定branchのローカルGit commit保護（明示選択）

  uninstall <project-directory> [--apply]  撤去候補の表示／所有を確認できる未編集資産だけ撤去

移行:
  migration-inspect <root>                  旧設定と移行境界を確認
  migration-prepare <source> <new-location>  元repoを保持して移行先を準備
  migration-stage <source> <new-location> <external-owner-plan>
  migration-rollback <location>  移行先の選択記録のみを戻す（再導入・設定復元はしない）

snapshot実行やworktree-verifyのowner入力ファイルは作業repoの外に置きます。Git管理済みrepoの通常実行は専用worktreeを使用します。
必要環境・入力例・承認・検証資産の準備: ${fileURLToPath(new URL('../v05/USAGE.md',import.meta.url))}
v0.5の実行入口です。使用版は--versionで確認してください。明示Host経路はOS名で拒否しません。標準経路は現在のHost権限を使います。snapshot経路は実行時の隔離検査が必須です。公開・merge・releaseの承認は別途必要です。`);
  } else if(command==='host-session'){
    const {sessionOptions,runHostSession,preparedNextStep,hostSessionSummary,hostSessionOutput,failureLines,route2RecordLine}=await import('../src/host-session.mjs');
    // #2179: stdout is written out before the notes, so the summary stays the last line of `2>&1 | tail` too. Without
    // --json stdout is what the parent acts on (a failure's cause and action, the authorization remediation rules, for
    // the re-check line one line saying where it is in result.txt on route 1 and the line itself on route 2's
    // --complete, the summary line last); the whole status is in status.json, and --json prints it as before.
    // A closed reader (EPIPE, also on stderr with `2>&1 | head`) does not stop the notes or the exit code: the status is already saved.
    const options=sessionOptions(args),result=await runHostSession(options);hostSessionOutputDir=result.outputDir;process.stdout.on('error',()=>{});process.stderr.on('error',()=>{});await new Promise(done=>process.stdout.write((options.json?JSON.stringify(result,null,2):hostSessionOutput(result))+'\n',()=>done()));
    if(result.failure)console.error(failureLines(result));
    if(result.status==='prepared'&&result.request)console.error(preparedNextStep(result,fileURLToPath(import.meta.url)));
    // #2217: the authorization remediation rules again, right before the summary (route 1 has no hook giving them).
    // #2179 (independent review M1): what a PR records after route 2, with a completed --complete (before the
    // authorization rules, which stay right before the summary).
    const record=route2RecordLine(result);if(record)console.error(record);
    if(result.authorizationRemediation)console.error(result.authorizationRemediation);
    // #2260: a --model that ASC raised or replaced, before the summary line.
    if(result.modelChoice?.notice)console.error(`ASC model: ${result.modelChoice.notice}`);
    // #2179 (first-review convergence): with `2>&1` (one reader for both) and nothing printed on stderr above, stdout's
    // last line is already this summary: the parent read it twice. It stays the last line of the merged output.
    const stderrNotes=Boolean(result.failure||(result.status==='prepared'&&result.request)||record||result.authorizationRemediation||result.modelChoice?.notice);
    if(options.json||stderrNotes||!sameOutput())console.error(hostSessionSummary(result));
    if(!['completed','prepared'].includes(result.status))process.exitCode=2;
  } else if(command==='review-run'&&!args.some(a=>a==='--help'||a==='-h')){
    const {runReviewRun}=await import('../src/review-run.mjs');
    // #2179 (C1): risk-check, the request, host-session and the short result in one call (src/review-run.mjs). The rules
    // go to stderr first, so the summary line stays the last line of `2>&1`.
    process.stdout.on('error',()=>{});process.stderr.on('error',()=>{});
    // Wait for the stream to finish the entire write, including pipe backpressure, before the synchronous test starts.
    // #2661: emit writes the authorization rules before the test and the launch, as emitDesign writes the design warnings.
    const writeNow=async lines=>{if(lines.length)await new Promise((resolve,reject)=>process.stdout.write(lines.join('\n')+'\n',error=>error?reject(error):resolve()));};
    const result=await runReviewRun(args,{emitDesign:writeNow,emit:writeNow});
    if(result.stderr)process.stderr.write(result.stderr);
    await new Promise(done=>process.stdout.write(result.stdout+'\n',()=>done()));
    process.exitCode=result.exitCode;
  } else if(command==='start'&&args.length>=1){
    const {startWorktree,guidanceView}=await import('../src/worktree-execution.mjs');
    const paths=[];for(let i=1;i<args.length;i+=2){if(args[i]!=='--path'||!args[i+1])throw Error('Expected --path <changed-path>');paths.push(args[i+1]);}
    // #2179: where the hook gives the sections, their place is printed as a fallback only (guidanceView).
    const start=startWorktree(args[0],paths);if(start.guidance)start.guidance=guidanceView(start.guidance);
    console.log(JSON.stringify(start,null,2));
  } else if(command==='worktree-verify'&&(args.length===3||(args.length===5&&args[3]==='--output'))){
    const {verifyWorktree}=await import('../src/worktree-execution.mjs'),{saveVerification}=await import('../src/verification-output.mjs');
    const run=()=>verifyWorktree(...args.slice(0,3));
    const result=args.length===5?saveVerification(args[0],args[4],run):run();
    console.log(JSON.stringify(result,null,2));if(!result.passed)process.exitCode=2;
  } else if(command==='docker-cleanup-plan'&&args.length%2===1){
    const {planDockerCleanup}=await import('../src/docker-cleanup-plan.mjs'),{saveJsonOutside}=await import('../src/verification-output.mjs');
    const options={};
    for(let i=1;i<args.length;i+=2){const key={'--project':'project','--label':'label','--output':'output'}[args[i]];if(!key||Object.hasOwn(options,key))throw Error('Expected docker-cleanup-plan <worktree> [--project <name>] [--label <key>=<value>] [--output <external-plan.json>]');options[key]=args[i+1];}
    const run=()=>planDockerCleanup(args[0],{project:options.project,label:options.label});
    console.log(JSON.stringify(options.output===undefined?run():saveJsonOutside(args[0],options.output,run,{noun:'Docker cleanup plan output',summarize:(plan,saved)=>({schema:'asc-docker-cleanup-plan-output/v1',...saved,plan})}),null,2));
  } else if(command==='code-graph'&&args[0]==='check'&&(args.length===2||(args.length===4&&args[2]==='--output-dir'))){
    // Loaded only here: the core opens node:sqlite, which prints an ExperimentalWarning on Node 22.
    const {codeGraphCheck}=await import('../src/code-graph-check.mjs');
    const result=await codeGraphCheck(args[1],{outputDir:args.length===4?args[3]:null});
    process.stdout.write(result.report);process.exitCode=result.exitCode;
  } else if(command==='code-graph'&&args[0]==='query'&&(args.length===3||(args.length===4&&args[3]==='--reverse'))){
    const {codeGraphQuery}=await import('../src/code-graph-query.mjs');
    const answer=await codeGraphQuery(args[1],args[2],{reverse:args.length===4});
    process.stdout.write(JSON.stringify(answer,null,2)+'\n');
  } else if(command==='code-graph'&&args[0]==='gaps'&&args.length===2){
    const {codeGraphGaps}=await import('../src/code-graph-gaps.mjs');
    const result=codeGraphGaps(args[1]);
    process.stdout.write(result.report);process.exitCode=result.exitCode;
  } else if(command==='local-check'&&localCheckArgs(args)){
    const {localCheck}=await import('../src/local-check.mjs'),{loadReviewStatus}=await import('../src/review-evidence.mjs');
    const {worktree,head,base,reviewStatusPaths,fresh}=localCheckArgs(args);
    const result=localCheck(worktree,{head,base,reuse:!fresh,...(reviewStatusPaths?{reviewStatus:loadReviewStatus(reviewStatusPaths)}:{})});
    console.log(JSON.stringify(result));if(!result.passed)process.exitCode=2;
  } else if(command==='merge-check'&&args.length>=2&&/^\d+$/.test(args[1])&&mergeCheckArgs(args.slice(2))){
    const {actionRules,rulesNote}=await import('../src/action-rules.mjs'),{mergeCheck}=await import('../src/merge-check.mjs');
    const {revokeFailed,writeEvidence,revokeReviewSettlement,rerunCommand}=await import('../src/merge-evidence.mjs');
    const {loadReviewStatus,verifyRetainedSplitSnapshots,retryOnConcurrentChange}=await import('../src/review-evidence.mjs'),{settleVerifiedReview}=await import('../src/host-session.mjs');
    const {reviewStatusPaths,...parsed}=mergeCheckArgs(args.slice(2));
    // #2179: the rules of this moment, from the packaged references (stderr, first: on a pass, a failure and an error alike).
    // The JSON on one line, so a `2>&1 | head` or `| tail` of a few lines keeps both.
    const kind=parsed.afterMerge?'afterMerge':'merge';process.stderr.write(actionRules(kind));
    // The failure record names the failing items by kind and the command that runs this check again (from the same
    // directory, by the same node and CLI), which the merge hook shows when it refuses the HEAD.
    // The after-merge form writes no pass, so its failure names no way to a merge.
    const outcomeOf=o=>parsed.afterMerge?null:o;
    const rerun={cwd:process.cwd(),argv:[process.execPath,fileURLToPath(import.meta.url),'merge-check',...args]};
    let result,reviewStatus,reviewSnapshots;
    // #2389: a record the check depends on that changed while it was read (another worktree's review publishing) repeats
    // the whole check with new captures, a few times at short bounded intervals; past that it fails as before.
    try{
      result=retryOnConcurrentChange(()=>{
        reviewSnapshots=new Map();
        reviewStatus=reviewStatusPaths?loadReviewStatus(reviewStatusPaths,{snapshots:reviewSnapshots}):null;
        const checked=mergeCheck({repo:args[0],pr:Number(args[1]),...parsed,reviewSnapshots,...(reviewStatus?{reviewStatus}:{})});
        verifyRetainedSplitSnapshots(reviewSnapshots);return checked;
      },{failed:checked=>!checked.passed});
    }
    // (#2437) The end of a failed check records its failure with what it read and when, and removes the passes of its PR
    // or HEAD that read the PR before its read ended (they may have read reviews or CI before this failure did, #2410
    // review M1) or read the same content; a pass whose read began after this read ended, of other content, stays. The
    // hook judges by that record, so such a pass written later is not used either (#2314). An error knows no content:
    // its record stops every pass read before it. src/merge-evidence.mjs.
    catch(error){revokeFailed(args,{outcome:outcomeOf({error:error.message,rerun})});throw error;}
    if(!result.passed){if(result.hold)result.hold.rerun=rerunCommand(rerun);revokeFailed(args,{read:result.read,outcome:outcomeOf({...result.blocking,rerun})});}
    // #2314: the evidence the merge hook compares with `gh pr merge` (a pass before a merge only).
    try{
      if(!parsed.afterMerge){const e=writeEvidence(result,{reviewStatus});result.mergeEvidence=e;if(result.passed&&parsed.baseReviews?.length&&!e.reviewSettlement)throw Error(`required review settlement could not be saved and verified (${e.reason??'unavailable'})`);if(result.passed&&!e.written)process.stderr.write(`merge-checkは合格したが、mergeの直前にhookが照合する合格の記録を書けなかった（${e.reason}）。hookのあるHostでは、mergeは拒否される。\n`);}
      if(result.passed&&reviewStatus){const settled=settleVerifiedReview(result,reviewStatus,reviewSnapshots);if(parsed.baseReviews?.length&&!settled)throw Error('required review settlement could not be persisted and verified');}
      verifyRetainedSplitSnapshots(reviewSnapshots);
    }catch(error){revokeFailed(args,{outcome:outcomeOf({error:error.message,rerun})});revokeReviewSettlement(result);throw error;}
    result.rules=rulesNote(kind);console.log(JSON.stringify(result));if(!result.passed)process.exitCode=2;
  } else if(command==='risk-check'&&args.length===3&&!args[0].startsWith('-')&&args[1]==='--base'&&!args[2].startsWith('-')){
    const {riskCheck,verdictLine,saveResult,reviewLaunch}=await import('../src/risk-check.mjs'),{riskDistribution}=await import('../src/distribution-match.mjs');
    const {actionRules,rulesNote}=await import('../src/action-rules.mjs');
    const result=riskCheck(args[0],args[2],{distribution:riskDistribution});let saved=null;
    // #2179 (astra A-H7): a light verdict is recorded where the Stop hook reads it (as review-run does), so the hook
    // never has to take a line of the conversation for it.
    // (CodeRabbit 5th on cddaf73c3) The verdict stays light when that record cannot be written; stderr says so and the way on.
    if(result.path==='light'&&!result.uncommitted&&result.head){
      // Loaded only for a light verdict, the one place it is used (it loads the review chain; #2904: not the host-session).
      const {reviewStateDir,recordLight,LIGHT_UNRECORDED,lightJudgement}=await import('../src/review-run.mjs');
      // #2410: one judgement with its own captures, repeated (bounded) when a record it depends on changed while read.
      const stateDir=reviewStateDir(args[0]),{open,snapshots}=lightJudgement(args[0],{stateDir,head:result.head,base:result.mergeBase});
      if(open){
        result.path='normal';
        result.reasons.push(`このブランチの先行レビューに未解決の指摘がある（High ${open.high}、Medium ${open.medium}）。`);
        result.review=reviewLaunch(args[0],args[2]);
      }else{
        result.rules=rulesNote('submit');saved=saveResult(result);
        try{if(!recordLight(stateDir,{head:result.head,base:args[2],mergeBase:result.mergeBase,result:saved},snapshots))process.stderr.write(LIGHT_UNRECORDED(stateDir));}
        catch(error){saved=null;result.path='normal';result.reasons.push(error.message);result.review=reviewLaunch(args[0],args[2]);}
      }
    }
    // #2179: the rules that come next (stderr, first: a `2>&1 | head` keeps them): the submission (its record and the
    // closing keyword hold with and without a review). On normal the rules of the review launch are in the JSON's `review`.
    const kind=result.uncommitted?null:result.path==='normal'?'review':result.path==='light'?'submit':null;
    if(kind){result.rules=rulesNote(kind);process.stderr.write(actionRules(kind));}
    // The JSON on one line (#2179), so a `| head` or `| tail` of a few lines keeps the rules, line 1 and the JSON.
    // #2179: the printed JSON leaves out what echoes the call or line 1 (worktree, mergeBase) and, on light, the file list
    // (the Agent's own commit); riskCheck still returns them.
    // #2179 (C4): on light the whole result goes to a file in a new temporary directory and the stdout is the verdict line, which
    // holds the head and the digest the PR line and later steps use; if the file cannot be written the JSON is printed as before.
    const shown={...result};delete shown.worktree;delete shown.mergeBase;if(result.path==='light')delete shown.files;
    console.log(verdictLine(result,saved));if(!saved)console.log(JSON.stringify(shown));if(result.path!=='light')process.exitCode=2;
  } else if(command==='probe'&&['pre','post'].includes(args[0])&&args.length>=2&&!args[1].startsWith('-')&&probeArgs(args[0],args.slice(2))){
    const {probePre,probePost}=await import('../src/probe.mjs');
    const options=probeArgs(args[0],args.slice(2));
    const result=args[0]==='pre'?await probePre(args[1],options.pairs,{review:options.reviews[0],output:options.outputs[0],timeoutMs:options.timeoutMs,notApplicable:options.notApplicable})
      :await probePost(args[1],{reviews:options.reviews,outputs:options.outputs,timeoutMs:options.timeoutMs});
    console.log(JSON.stringify(result,null,2));
  } else if(command==='post-merge-check'&&args.length>=1&&!args[0].startsWith('-')&&postMergeArgs(args.slice(1))){
    const {postMergeCheck}=await import('../src/post-merge-check.mjs');
    const result=postMergeCheck({repo:args[0],...postMergeArgs(args.slice(1))});console.log(JSON.stringify(result,null,2));if(!result.passed)process.exitCode=2;
  } else if(command==='resume-context'&&args.length===1&&args[0]==='--hook'){
    const {resumeContext,hookDirectory,hookSource,readHookInput}=await import('../src/resume-context.mjs'),{claudeProjectsDir,memoryWriteExempt}=await import('../src/memory-write.mjs');
    const {hookDelegationCheck}=await import('../src/delegation-check.mjs'),{forgetGiven}=await import('../src/edit-context.mjs');
    // A hook must never block the Host session: report a sentence and exit 0 on any failure.
    const started=Date.now();
    // A new session (source startup) gets only the delegation lines read from the local refs, or no output at all; it
    // makes no network call (#2681: a new session paid the fetch of delegation-check).
    // After compaction or /clear, when the record has a marked filing line, the hook runs delegation-check itself, within
    // 15 s and never past 25 s from `started`, so the hook ends inside the Host's 30 s timeout;
    // ASC_RESUME_DELEGATION_CHECK=0 (off, false, no) turns it off. Node's startup before `started` is outside the 25 s
    // (see hookDelegationCheck).
    try{const input=await readHookInput(process.stdin,{untilJson:true});
     // review Q2: a Codex session that resumes (source resume) is a session start as well: no network either.
     const check=['startup','resume'].includes(hookSource(input))?undefined:hookDelegationCheck({started});
     // #2116: after compaction or /clear the sections given once in this session are given again when next needed.
     const source=hookSource(input);if(source==='compact'||source==='clear'){let sid;try{sid=JSON.parse(input)?.session_id;}catch{sid=undefined;}forgetGiven(sid);}
     // #2593, #2594: a Claude Code session (its transcript under <config>/projects/) gets the short list of the ways to
     // write with its Claude Code lines (the memory) after compaction or /clear. #2681: a new session does not get it
     // (about 509 tokens in every session; a deny reason carries the way to write what it refuses).
     let transcript;try{transcript=JSON.parse(input)?.transcript_path;}catch{transcript=undefined;}
     // #2889: the memory line only where Write and Edit pass the memory without a prompt (elsewhere it adds no way out).
     const host=claudeProjectsDir(transcript)?'claude':'other',directory=hookDirectory(input);
     const memory=host==='claude'&&memoryWriteExempt(transcript,directory);
     const text=resumeContext(directory,{source:hookSource(input),deadline:Math.max(1000,10000-(Date.now()-started)),check,host,memory});
     if(text)console.log(text);}
    catch(error){console.log(`ASC: 現在地を読めなかった（${String(error?.message??error).slice(0,200)}）。git worktree listとIssue・PRで確かめてから続ける。`);}
  } else if(command==='edit-context'&&args.length===1&&args[0]==='--hook'){
    const {runEditContextHook}=await import('../src/edit-context.mjs');
    await runEditContextHook(process.stdin);
  } else if(command==='exec-shim'&&args.length===1&&args[0]==='--hook'){
    const {runExecShimHook}=await import('../src/exec-shim-session.mjs');await runExecShimHook(process.stdin);
  } else if(command==='exec-shim'&&args.length===1&&args[0]==='--codex'){
    const {codexShim}=await import('../src/exec-shim-session.mjs');const r=codexShim();
    console.log(JSON.stringify({schema:'asc-exec-shim-codex/v1',...r,notice:'Add the toml entry by hand to a Codex configuration only you use (the user configuration, or the .codex/config.toml of a trusted project that is not committed). Codex does not expand $PATH there: the PATH is copied now, so run this again after PATH changes.'},null,2));
  } else if(command==='notify'&&args.length===1&&args[0]==='--hook'){
    const {runNotifyHook}=await import('../src/notify.mjs');
    await runNotifyHook(process.stdin);
  } else if(command==='secret-guard'&&args.length===1&&args[0]==='--hook'){
    const {runSecretGuardHook}=await import('../src/secret-guard.mjs');
    await runSecretGuardHook(process.stdin);
  } else if(command==='delegation-stop'&&args.length===1&&args[0]==='--hook'){
    const {runDelegationStopHook}=await import('../src/delegation-stop.mjs');
    await runDelegationStopHook(process.stdin);
  } else if(command==='prompt-context'&&args.length===1&&args[0]==='--hook'){
    const {runPromptContextHook}=await import('../src/prompt-context.mjs');
    await runPromptContextHook(process.stdin);
  } else if(command==='delegation-check'&&args.length<=1&&!args[0]?.startsWith('-')){
    const {delegationCheck,formatDelegationCheck}=await import('../src/delegation-check.mjs');
    // Exit 0 only for AUTHORIZED; DENIED and UNKNOWN exit 2 so a script cannot read them as permission.
    const result=delegationCheck(path.resolve(args[0]??process.cwd()));console.log(formatDelegationCheck(result));if(result.verdict!=='AUTHORIZED')process.exitCode=2;
  } else if(command==='resume-context'&&args.length<=1&&!args[0]?.startsWith('-')){
    const {resumeContext}=await import('../src/resume-context.mjs');
    console.log(resumeContext(path.resolve(args[0]??process.cwd())));
  } else if(command==='spec-check'&&args.length===1&&args[0]==='--hook'){
    const {runSpecCheckHook}=await import('../src/spec-check.mjs');
    await runSpecCheckHook(process.stdin);
  } else if(command==='spec-check'&&(args.length===1||(args.length===3&&args[1]==='--table'))){
    const {checkSpecs}=await import('../src/spec-check.mjs');
    const result=checkSpecs(args[0],{table:args[2]});console.log(JSON.stringify(result,null,2));if(!result.passed)process.exitCode=2;
  } else if(command==='probe-native'&&args.length===1){
    const {probeNativeSandbox}=await import('../src/native-probe.mjs');
    const result=await probeNativeSandbox(args[0]);console.log(JSON.stringify(result,null,2));if(!result.passed)process.exitCode=2;
  } else if(command==='git-commit-guard'&&(args.length===3||args.length===4&&args[3]==='--apply')&&args[1]==='--branch'){
    const {gitCommitGuard}=await import('../src/git-commit-guard.mjs');
    const result=gitCommitGuard(args[0],{branch:args[2],apply:args[3]==='--apply'});console.log(JSON.stringify(result,null,2));if(!result.passed)process.exitCode=2;
  } else if(command==='project-assets'&&args.length>=1&&projectAssetsArgs(args.slice(1))){
    const {projectAssets}=await import('../src/project-assets.mjs');
    const flags=projectAssetsArgs(args.slice(1));
    const result=projectAssets(args[0],{apply:flags.includes('--apply'),registerSkill:flags.includes('--register-skill'),registerClaudeSkill:flags.includes('--register-claude-skill'),adoptReadTrigger:flags.adopt,noReadTrigger:flags.includes('--no-read-trigger'),noEditHook:flags.includes('--no-edit-hook'),noSpecHook:flags.includes('--no-spec-hook'),noResumeHook:flags.includes('--no-resume-hook'),noSecretHook:flags.includes('--no-secret-guard-hook'),noNotifyHook:flags.includes('--no-notify-hook'),notifyHook:flags.includes('--notify-hook'),noDelegationStopHook:flags.includes('--no-delegation-stop-hook'),noPromptHook:flags.includes('--no-prompt-context-hook'),noExecShimHook:flags.includes('--no-exec-shim-hook'),execShimHook:flags.includes('--exec-shim-hook')});console.log(JSON.stringify(result,null,2));if(result.conflicts.length)process.exitCode=2;
  } else if(command==='uninstall'&&(args.length===1||(args.length===2&&args[1]==='--apply'))){
    const {uninstallProjectAssets}=await import('../src/project-assets.mjs');
    const result=uninstallProjectAssets(args[0],{apply:args.includes('--apply')});console.log(JSON.stringify(result,null,2));if(result.conflicts.length)process.exitCode=2;
  } else if(command==='--version'&&args.length===0){
    const manifest=JSON.parse(fs.readFileSync(new URL('../package.json',import.meta.url),'utf8'));
    if(typeof manifest.version!=='string'||!/^0\.5\.\d+(?:-[a-z0-9.-]+)?$/.test(manifest.version))throw Error('Invalid installed package version');
    console.log(manifest.version);
  } else if(command==='worktree-create'&&args.length>=5&&args.length%2===1){
    const {createWorktree}=await import('../src/migration.mjs'),{startWorktree,nextCommand,createdWithOrigin}=await import('../src/worktree-execution.mjs');
    const {recordOrigin,requestCapture}=await import('../src/review-run.mjs'),{entryOutput}=await import('../src/action-rules.mjs');
    const paths=[];for(let i=5;i<args.length;i+=2){if(args[i]!=='--path'||!args[i+1])throw Error('Expected --path <changed-path>');paths.push(args[i+1]);}
    // #2379/#2728: `none` in place of the Issue number makes a worktree of a work without an Issue.
    const issue=args[1]==='none'?null:Number(args[1]);
    const created=createWorktree(args[0],{issue,type:args[2],slug:args[3],base:args[4]});
    // The start of the new worktree comes with it (#2116): one call instead of worktree-create and start.
    // The worktree exists now: a failing start must not hide it (and the retry would collide with its branch).
    let start;try{start=startWorktree(created.repo,paths);}catch(error){start={error:error.message};process.exitCode=2;}
    // #2179: where and when this work started (the session, the time, the base, the Issue), so review-run takes the
    // request from the conversation's record itself and the Stop hook knows the worktree of this session.
    // (CodeRabbit 5th on cddaf73c3) Not recorded: the worktree is there (its path stays in the JSON), the failure is said,
    // and no next command is given (it takes the recorded base and request), exit 2.
    const origin=recordOrigin(created.repo,{base:args[4],issue});
    const view=createdWithOrigin(created,start,origin,()=>{const capture=requestCapture(created.repo);return nextCommand(created.repo,args[4],{captured:capture.ok,skipped:capture.reason,delegated:Boolean(capture.delegated),claude:process.env.CLAUDECODE==='1',issue});},{base:args[4],issue:issue??'none'});
    if(view.originError)process.exitCode=2;
    // #2179: one line of what the model acts on (createdView); `start <worktree>` prints the whole start.
    console.log(JSON.stringify(view));
    // #2179: where the read trigger starts with this command, the entry rules (or the note naming the Skill) follow on stderr.
    process.stderr.write(entryOutput([created.repositoryRoot,created.repo]));
  } else if(command==='goal-plan' && args.length===1){
    const {compileGoal}=await import('../src/goal-plan.mjs');
    console.log(JSON.stringify(compileGoal(JSON.parse(fs.readFileSync(args[0]))),null,2));
  } else if(command==='assets-inspect' && args.length===1){
    const {inspectAssets}=await import('../src/verification-assets.mjs');
    console.log(JSON.stringify(inspectAssets(args[0]),null,2));
  } else if (command==='migration-inspect' && args.length===1) {
    const {inspectMigration}=await import('../migration_inspect.mjs');
    console.log(JSON.stringify(inspectMigration(args[0]),null,2));
  } else if (command==='migration-prepare' && args.length===2) {
    const {prepareMigration}=await import('../src/migration.mjs');
    console.log(JSON.stringify(prepareMigration(args[0],args[1]),null,2));
  } else if (command==='migration-stage' && args.length===3) {
    const {stageMigration}=await import('../src/migration.mjs');
    const owner=fs.realpathSync(args[2]),source=fs.realpathSync(args[0]),relative=path.relative(source,owner);
    if(!relative||(!relative.startsWith('..'+path.sep)&&relative!=='..'&&!path.isAbsolute(relative)))throw Error('Cutover plan must be outside legacy repository');
    const st=fs.lstatSync(args[2]);
    if(!st.isFile()||st.isSymbolicLink()||st.nlink!==1||st.size>5000000)throw Error('Unsafe cutover plan');
    const fd=fs.openSync(args[2],fs.constants.O_RDONLY|(fs.constants.O_NOFOLLOW??0)|(fs.constants.O_NONBLOCK??0));
    let plan;try{const checked=fs.fstatSync(fd);if(!checked.isFile()||checked.nlink!==1||checked.size>5000000)throw Error('Changed cutover plan');plan=JSON.parse(fs.readFileSync(fd));}finally{fs.closeSync(fd);}
    console.log(JSON.stringify(stageMigration(source,args[1],plan),null,2));
  } else if (command==='migration-rollback' && args.length===1) {
    const {rollbackMigration}=await import('../src/migration.mjs');
    console.log(JSON.stringify(rollbackMigration(args[0]),null,2));
  } else if (command==='approval-verify' && args.length===0) {
    const {verifyApproval}=await import('../src/approval.mjs');
    const input=fs.readFileSync(0);
    if (input.length>65536) throw Error('Approval input limit exceeded');
    const data=JSON.parse(input);
    console.log(JSON.stringify(verifyApproval(data.envelope,data.binding,data.trustedKeys)));
  } else if (command==='plan' && args.length===3) {
    const {Controller}=await import('../src/controller.mjs');
    const root=fs.realpathSync(args[0]), ownerFile=fs.realpathSync(args[2]);
    const relative=path.relative(root,ownerFile);
    if(!relative || (!relative.startsWith('..'+path.sep) && relative!=='..' && !path.isAbsolute(relative))) throw Error('Owner contract must be outside candidate repository');
    const contract=JSON.parse(fs.readFileSync(ownerFile));
    const controller=new Controller({repo:root,base:args[1],contract,implementer:'not-yet-dispatched'});
    console.log(JSON.stringify(controller.nextWork(contract.intent),null,2));
  } else if(command==='run-issues'&&args.length===1){
    const {runIssues}=await import('../src/issue-run.mjs');
    const st=fs.lstatSync(args[0]);if(!st.isFile()||st.isSymbolicLink()||st.nlink!==1||st.size>1000000)throw Error('Unsafe owner Issue request');
    const fd=fs.openSync(args[0],fs.constants.O_RDONLY|(fs.constants.O_NOFOLLOW??0)|(fs.constants.O_NONBLOCK??0));
    let request;try{const st=fs.fstatSync(fd);if(!st.isFile()||st.nlink!==1||st.size>1000000)throw Error('Changed owner Issue request');request=JSON.parse(fs.readFileSync(fd));}finally{fs.closeSync(fd);}
    const owner=fs.realpathSync.native(args[0]);
    for(const issue of request.issues??[]){
      if(typeof issue.request?.repo!=='string'||!path.isAbsolute(issue.request.repo))throw Error('Absolute Issue repository required');
      let repo=path.resolve(issue.request.repo);try{repo=fs.realpathSync.native(repo);}catch{ /* Keep the lexical path; repository validation rejects invalid targets. */ }
      const rel=path.relative(repo,owner);if(!rel||(!rel.startsWith('..'+path.sep)&&rel!=='..'&&!path.isAbsolute(rel)))throw Error('Owner Issue request must be outside every candidate');
    }
    const result=await runIssues(request,{onEvent:e=>process.stderr.write(JSON.stringify(e)+'\n')});console.log(JSON.stringify(result,null,2));if(result.status!=='draft-ci-passed')process.exitCode=2;
  } else if ((command==='review'||command==='run'||command==='run-goal'||command==='goal-propose'||command==='run-adaptive'||command==='restart-goal') && args.length===1) {
    const stat=fs.lstatSync(args[0]);
    if(!stat.isFile() || stat.isSymbolicLink() || stat.nlink!==1 || stat.size>65536) throw Error('Unsafe owner request file');
    const fd=fs.openSync(args[0],fs.constants.O_RDONLY|(fs.constants.O_NOFOLLOW??0)|(fs.constants.O_NONBLOCK??0));
    let request;try {const st=fs.fstatSync(fd);if(!st.isFile()||st.nlink!==1||st.size>65536)throw Error('Changed owner request');request=JSON.parse(fs.readFileSync(fd));}finally{fs.closeSync(fd);}
    if(typeof request.repo!=='string'||!path.isAbsolute(request.repo))throw Error('Absolute owner repository required');
    const repo=fs.realpathSync(request.repo),owner=fs.realpathSync(args[0]);
    const relative=path.relative(repo,owner);
    if(!relative || (!relative.startsWith('..'+path.sep)&&relative!=='..'&&!path.isAbsolute(relative)))throw Error('Owner request must be outside candidate repository');
    const {assertWorkLocation}=await import('../src/migration.mjs');
    assertWorkLocation(repo,request.workspaceMode);
    const run=command==='restart-goal'?(await import('../src/goal-restart.mjs')).restartGoal:command==='run-adaptive'?(await import('../src/adaptive-run.mjs')).runAdaptive:command==='goal-propose'?(await import('../src/goal-propose.mjs')).proposeGoal:command==='run-goal'?(await import('../src/goal-run.mjs')).runGoal:(await import('../src/workflow.mjs')).runWorkflow;
    const result=await run(request,{onEvent:e=>process.stderr.write(JSON.stringify(e)+'\n'),...(command==='review'?{reviewOnly:true,provider:{intent:()=>request.contract.intent}}:{})});
    console.log(JSON.stringify(result,null,2));
    if(!(command==='review'?result.status==='reviewed-candidate':['draft-ci-passed','proposed'].includes(result.status)))process.exitCode=2;
  } else if (command==='capabilities'   && args.length===0) {
    const {executionHost}=await import('../src/execution-host.mjs');
    console.log(JSON.stringify({schema:'asc-v05-capabilities/v1',publishAuthorized:false,
      defaultExecution:'current-host-worktree',snapshotRequiresExplicitSelection:true,commands:['start','host-session','worktree-verify','docker-cleanup-plan','code-graph','local-check','merge-check','risk-check','review-run','probe','post-merge-check','resume-context','delegation-check','edit-context','notify','exec-shim','secret-guard','delegation-stop','spec-check','probe-native','project-assets','git-commit-guard','uninstall','worktree-create','assets-inspect','migration-inspect','migration-prepare','migration-stage','migration-rollback','approval-verify','plan','goal-plan','goal-propose','restart-goal','run-adaptive','run','review','run-goal','run-issues','capabilities'],
      execution:'current-host-worktree',executionBackends:['current-host-worktree','current-host-directory','owner-selected-host','linux-runner'],host:executionHost(),legacyFallback:false}));
  } else {
    // Review (final HEAD) M1: the PreToolUse hook marks the merge rule given at a merge-check (src/merge-guard.mjs), so a
    // merge-check with wrong arguments prints the rules too, before the usage error.
    if(command==='merge-check'&&!args.includes('--after-merge')&&!args.some(a=>a==='--help'||a==='-h'))process.stderr.write((await import('../src/action-rules.mjs')).actionRules('merge'));
    throw Error('Usage: asc-v05 uninstall <project-directory> [--apply] | --version | start <project-directory> | worktree-verify <worktree> <base> <owner-contract.json> [--output <external-result.json>] | worktree-create <repo-root> <issue|none> <type> <slug> <base> [--path <changed-path>]... | docker-cleanup-plan <worktree> [--project <name>] [--label <key>=<value>] [--output <external-plan.json>] | code-graph check <repo> [--output-dir <new-directory>] | code-graph query <repo> <node> [--reverse] | code-graph gaps <repo> | local-check <worktree> --head <完全HEAD> --base <マージ先の完全SHA> | merge-check <owner/repo> <PR> --head <完全HEAD> --base <branch> (--review-status <status.json>... [--review-base <receipt SHA-256> <status.json>...] [--review-base-suffix <status.json>...] | --reviewed <完全HEAD>) [--require-check <name>... | --local-check <evidence>] [--grant-at <ISO 8601> (--revocation-repo <owner/repo> | --revocation-owner <owner>)...] | merge-check <owner/repo> <PR> --head <完全HEAD> --base <branch> --after-merge | merge-check <owner/repo> <PR> --head <完全HEAD> --base <branch> --light [--require-check <name>... | --local-check <evidence>] [--grant-at <ISO 8601> (--revocation-repo <owner/repo> | --revocation-owner <owner>)...] | risk-check <worktree> --base <branch> | review-run <worktree> [--pre-commit] [--base <ref>] [--request-file <file>] [--issue <N>] [--test-command <cmd> | --no-test <reason>] [--uncertain <text>]... [--name <name>] [--timeout-ms <ms>] [--authorization-read] [--restart] | probe pre <worktree> (--finding <id> --test <file>::<test name> [--where <file:line>])... (--not-applicable <id>:<file:line> --reason <text>)... [--review <dir> | --output-dir <dir>] [--timeout-ms <ms>] | probe post <worktree> [--review <dir> | --output-dir <dir>]... [--timeout-ms <ms>] | post-merge-check <repository-directory> --head <完全HEAD> --merge-commit <完全SHA> --base <branch> --worktree <path>... [--remote <name>] [--allow-ignored <path>]... | resume-context [<directory>] | resume-context --hook | delegation-check [<repo-dir>] | edit-context --hook | notify --hook | exec-shim --hook | exec-shim --codex | secret-guard --hook | delegation-stop --hook | prompt-context --hook | spec-check <specs-directory> [--table <guide.md>] | spec-check --hook | assets-inspect <owner-assets> | migration-inspect <root> | migration-prepare <source> <new-location> | migration-stage <source> <new-location> <external-owner-plan> | migration-rollback <location> | approval-verify < trusted-input.json | plan <root> <base> <external-owner-contract> | run --snapshot <external-owner-request.json> | review --snapshot <external-owner-request.json> | restart-goal --snapshot <external-owner-request.json> | run-adaptive --snapshot <external-owner-request.json> | goal-propose --snapshot <external-owner-request.json> | goal-plan <owner-plan.json> | run-goal --snapshot <external-owner-request.json> | run-issues --snapshot <external-owner-issue-request.json> | capabilities');
  }
} catch (e) {
  // Preserve existing controller observations without turning a failed run into success.
  const diagnostic=e.goalDiagnostic??e.workflowDiagnostic??e.hostSessionDiagnostic;
  if(diagnostic)console.log(JSON.stringify(diagnostic,null,2));
  // #2179: a host-session that stops before it starts (a bad --diff-base, a diff over the limit, a refused re-check)
  // has no status.json and no failure; the route section, which the launch hook no longer gives, covered it.
  // The note comes first, so the diagnosis stays the last line (`2>&1 | tail`). An error after status.json was written
  // (CodeRabbit on #2299: its last save failing, or printing the result) gets a note that asserts no launch or record.
  if(process.argv[2]==='host-session'&&!process.argv.slice(3).some(a=>a==='--help'||a==='-h')){const started=e?.hostSessionOutputDir??hostSessionOutputDir;const {stoppedAfterStartNote,STOPPED_LAUNCH_NOTE}=await import('../src/host-session.mjs');console.error(started?stoppedAfterStartNote(started):STOPPED_LAUNCH_NOTE);}
  console.error(e.message);process.exitCode=1;
}
