/**
 * #2594: the one place that says how to write each operation the ASC hooks refuse (deny) or ask about (ask), so that the
 * Agent is told the way that passes before it writes, not only after it is stopped (owner: 「承認ではなくAIに正しい書き方を
 * 伝えるべきです」「全体的に正しい書き方を伝える手段がないのでは？」).
 *
 * - WRITE_GUIDANCE: one entry per kind of refusal or confirmation, with the way to write it (how) and the line of the index
 *   that names it (group). The hooks build every deny and ask through guided(), which keeps the kind on the decision and
 *   puts the same how into its reason (it is appended when the reason does not hold it already), so the text is written
 *   once and cited where it applies.
 * - writeGuidanceIndex(): the short list (at most 10 lines) a new session gets before its first command (SessionStart:
 *   src/resume-context.mjs) and again after compaction or /clear. The full how comes with each refusal.
 * - An ask's reason goes to the person, not to the model (Claude Code shows permissionDecisionReason of an ask to the
 *   user only), so the hook gives the how of an ask's kinds to the model as context too (askGuidance; src/edit-context.mjs).
 * rules/asc-rule-graph.json lists the kinds with the code that decides them; scripts/rule-graph-check.mjs fails when a
 * kind is missing on either side, when a decision of the hook (DECISIONS, the external classes and ways) has none, and
 * when a deny or ask is written outside guided(). This module imports nothing, so every guard can import it.
 */

// The lines of the index, in order. Each kind names one of them (group).
export const GUIDANCE_GROUPS=Object.freeze({
 delete:'再帰削除：自分が作ったものの明示の絶対pathだけ（`find -L`・ln・cp・mvと同じcommandにしない）',
 unread:'命令：読み切れないだけの命令は止めない。外部の兆候（URL・取得・一覧の操作）と同じ命令にあると確認になるので、codeはWriteでfileに書き、字句のpathで実行する。長い内容はfileに書いて分ける',
 external:'外部の変更（push・deploy・公開・GitHub等）：plan・diff・`--dry-run`の結果を示して利用者に委ねる',
 session:"別session：`host-session claude|codex …`（直接なら`claude -p -n '自動: …'`・`codex exec --ephemeral`）。レビューのsubagentは`host-session claude-subagent`で用意し`run_in_background: false`",
 merge:'merge：`merge-check`の合格の後、`gh pr merge <PR> --merge --match-head-commit <完全SHA>`と字句で書く（`--admin`なし）',
 commit:'commit：`review-run <wt> --pre-commit && git -C <wt> add -A && git -C <wt> commit -F <worktreeの外のfile> && review-run <wt>`',
 memory:'Claude Codeのmemory：auto memoryのfileはWrite・Editの道具で書く（Bashで書くと利用者の承認が要るので、ASCは拒否する）',
});
/* The way out of a merge that merge-check refuses on a review item (REVIEW_ITEMS: the review evidence and its findings,
 * the open findings of the work, the questions, the unresolved review threads) that is not the Agent's: the owner, who
 * read the finding, may merge on GitHub; a finding in the files ASC distributes, which the project does not change, is
 * reported to the distributor. The hook (src/merge-evidence.mjs) and merge-check (blocking.ownerExit) give the same
 * text. No exception lets the Agent merge: a quote of the owner that the Agent writes into a PR cannot be told from the
 * owner's own word. */
export const REVIEW_ITEMS=Object.freeze(['reviewEvidence','openFindings','questions','threads']);
export const REVIEW_EXIT='レビューの指摘（記録・質問・未解決のthreadを含む）が残る間、Agentはこの確認を外してmergeしない。ownerは、指摘の内容を読んだうえで、GitHubで自分でmergeできる（hookが止めるのはAgentの操作だけである）。指摘がASCの配布物（利用先が直さないfile）の中にあれば、その指摘を配布元のIssueへ報告する';
// The lines that only a Claude Code session needs (Codex has no auto memory).
const CLAUDE_ONLY=new Set(['memory']);
const INDEX_HEAD='ASCの書き方（hookが拒否・確認する操作の通る書き方。詳しくは拒否の理由に出る。許可は広げない）:';

const HOST_SESSION_CLAUDE="独立レビュー・協議・確認は、ASCのCLIの`host-session claude <対象directory> --name '<Issue> <内容>' --rename-model haiku --prompt-file <依頼file> --diff-base <base>`で起動する（`--output-dir`は省けば新しいdirectoryを作り、最後の行に結果のpathを出す。命名・正常終了後の「済: 」への改名・結果の保存を行う。差分の無い協議は`--diff-base HEAD`。導入先のCLIは`node .agent-skill-chain/bin/asc.mjs`）。直接起動するなら`-n '自動: <Issue> <内容>' --session-id <生成したUUID>`を付け、正常終了後に`claude -p --resume <そのUUID> -n '済: 自動: <Issue> <内容>' --model haiku --max-turns 1 --tools ''`で改名する。記録を残さないなら`--no-session-persistence`を付ける。";
const HOST_SESSION_CODEX='独立レビュー・協議・確認は、ASCのCLIの`host-session codex <対象directory> --name \'<Issue> <内容>\' --model <model> --prompt-file <依頼file>`で起動する（`--output-dir`は省けば新しいdirectoryを作り、最後の行に結果のpathを出す。命名・正常終了後の「済: 」への改名・結果の保存を行う。導入先のCLIは`node .agent-skill-chain/bin/asc.mjs`）。直接起動するなら`codex exec --ephemeral …`とし、実行ID・結果・終了状態を親で残す。';
const HOST_SESSION_DEEP="入れ子を浅くして書き直して続ける。独立レビュー・協議・確認は、ASCのCLIの`host-session claude|codex <対象directory> --name '<Issue> <内容>' …`で起動する（導入先のCLIは`node .agent-skill-chain/bin/asc.mjs`）。直接起動するなら`claude -p -n '自動: <Issue> <内容>' …`か`codex exec --ephemeral …`と書く。";

const entry=(group,how,extra={})=>Object.freeze({group,how,...extra});
/** The kinds and their ways. A kind's how is the text the Agent follows; the reasons of its decisions hold it. */
export const WRITE_GUIDANCE=Object.freeze({
 'delete.rewrite':entry('delete','自分が作ったものの明示の絶対pathで書き直して続ける（例：rm -rf /tmp/作業名。mktemp -dの値を同じcommandで変数に入れて使うのは可）。'),
 'delete.root':entry('delete','この対象そのものは消さない。消すのは自分が作った個別のdir（例：/tmp/作業名、worktreeの中のbuild）だけにし、明示の絶対pathで書き直す。それ以外が本当に必要なら利用者に委ねる。'),
 'delete.ask':entry('delete','Agentは、symlinkを辿るoption（`find -L`・`-follow`）とリンクを作る・置く命令（ln・cp・mv）を同じcommandに入れず、作業場所の中の自分が作ったものを明示の絶対pathで消す形に書き直すか、利用者に委ねる。'),
 'session.claude':entry('session',HOST_SESSION_CLAUDE),
 'session.codex':entry('session',HOST_SESSION_CODEX),
 'session.deep':entry('session',HOST_SESSION_DEEP),
 'merge.head':entry('merge','`merge-check`で照合した完全なSHAを直接書く'),
 'merge.chosen':entry('merge','`gh pr merge`などのsubcommandとその前のoptionは字句で直接書く（xargsの入力・`$(…)`で埋めない。変数は引用してoptionの値に置く：`gh -R "$REPO" pr view 1`）。mergeは確認済みの完全なSHAつきで1件ずつ書く'),
 'merge.deep':entry('merge','入れ子を浅くし、`gh pr merge`を確認済みの完全なSHAつきで直接書く'),
 'merge.dialect':entry('merge','二重引用符の中の`${…}`に`\'`・`$\'`を置かない（既定値は先に変数へ入れ、`"${X:-$D}"`と書く）。`gh pr merge`は確認済みの完全なSHAつきで直接書く'),
 'merge.admin':entry('merge','Agentは`--admin`を付けず、必須checkの合格と`merge-check`の合格を待って`--match-head-commit <完全SHA>`でmergeする。'),
 'merge.queue.unreadable':entry('merge','queryと値は`-f query=\'…\'`・`-f <名前>=<値>`で直接書くか、同じBashの命令の前で字句の値を入れた変数（`T=PRRT_x;`・`for t in PRRT_a PRRT_b;`）で書き、他のoptionの変数は`"$X"`と引用する。queryをfileで渡すなら、fileは前のBashの命令で普通のfileとして書き、`-F query=@<path>`のpathは字句で書く（同じ命令の他の語でそのfileと置き場所のdirectoryに触れない。相対pathは`cd`しない命令で）。'),
 'merge.queue.unbound':entry('merge','`next`の命令をそのまま実行する。'),
 'merge.queue.deep':entry('merge','入れ子を浅くして直接書く。'),
 'ghapi.merge':entry('merge','`gh api`でmergeせず、`merge-check`の合格の後に`gh pr merge <PR> --merge --match-head-commit <完全SHA>`（merge queueのあるマージ先でauto-mergeを許可しないrepositoryでは`next`の`enqueuePullRequest`の命令）をそのまま実行する。'),
 'ghapi.force':entry('external','履歴を書き換えず、新しいcommitを足して作業用のbranchへ通常の`git push`をする。書き換えが本当に要るなら利用者が判断して自分の端末で行う。'),
 'ghapi.default':entry('external','既定のbranchを直接書き換えず、作業用のbranchへpushしてPRを作り、mergeの手順を通す。作業用のbranchのrefの作成・forceなしの更新・削除は`gh api`でも止めない。'),
 'ghapi.repo':entry('external','repositoryは消さない。消すなら利用者が判断して自分の端末で行う。'),
 'ghapi.refs':entry('external','refの書換えは`git push <remote> <作業用のbranch>`で行う（RESTなら作業用のbranchの`git/refs/heads/<名前>`を字句で書く）。'),
 'ghapi.unread':entry('external','endpointとoptionの値の変数は引用すれば（`gh api "repos/o/r/actions/runs/$id/jobs"`・`-H "$H"`）そのまま通る（loopの中でも同じ）。同じBashの命令の前で字句の値を入れた変数（`P=12;`・`for id in 101 102;`）は、引用しなくても値として読む。`xargs`・`find -exec`・`env -S`等に`gh api`の語を足させず、loopで回して語を命令に直接書く。endpointの後に2つ目の位置引数を置かない。`xargs -I{}`は、query以外の`-f`・`-F`の値（`-f item={}`）にだけ入れる。そのほかは、method（`-X`）・本文の値・GraphQLのqueryを字句で書く（`--input`・`@file`・command置換を使わない。queryだけは、前のBashの命令で書いたfileを`-F query=@<path>`で渡せる）。変数を含むendpointへのDELETE・PATCH・PUTと、`ref`・`base`・`query`のある・本文を読めないPOSTは、endpointを字句で書く。'),
 'merge.evidence':entry('merge','このrepositoryのcheckout（worktreeでもよい）で`merge-check <owner/repo> <PR> --head <完全HEAD> --base <マージ先> --review-status <status.json>...`（軽い道は`--light`）を実行し、exit 0を確かめてから'),
 'gate.merge-grant':entry('merge','許可がある場合だけ同じ`gh pr merge`を再実行する'),
 'gate.model-selection':entry('session','規則に沿うようにモデル・起動の仕方を見直して起動し直す'),
 'gate.unconfirmed':entry('unread','会話記録が読めるsessionで再試行する'),
 'commit.chain':entry('commit','worktreeの絶対pathのまま書き直して続ける（変数・`cd`は使わない）'),
 'commit.operators':entry('commit','すべて`&&`でつないで続ける（pipeで残すなら、命令の先頭に`set -o pipefail; `を付ける）'),
 'commit.between':entry('commit','整形・修正などは確認の前の命令で行い、確認からcommitまでの間には何も入れずに続ける'),
 'commit.record':entry('commit','確認・commit・レビューを1回のBashで、すべて`&&`でつないで実行する'),
 'commit.rule':entry('commit','その規則のとおりに扱う（Agentは規則を変えず、denyならcommitしない）'),
 'review.wait':entry('session','`run_in_background: false`を付けて起動し直す'),
 'review.prepare':entry('session','`host-session claude-subagent <対象directory> --name \'<Issue> <内容>\' --prompt-file <依頼file> --diff-base <base>`'),
 'external.ask':entry('external','Agentは計画（plan・diff・--dry-run等）の結果を示して利用者に委ねる',{classes:Object.freeze(['listed','runtime-code','unread-outside','unread-signed','cut-signed'])}),
 'external.operation':entry('unread','gh・gitのsubcommand（`pr merge`・`push`等）とその前のoptionは字句で直接書く。xargs・find -exec・parallelの入力や`$(…)`で埋めない。対象が複数なら、対象を先に読み、1つずつ字句の命令として書く',{classes:Object.freeze(['operation'])}),
 'external.deep':entry('unread','wrapperを重ねず、実行する命令を直接書く'),
 'external.tails':entry('unread','読み切れないcodeに多くの語を渡さない。codeはWriteでfileに書いて字句のpathで実行し、多い語はfileに書いてそこから読む'),
 'memory.bash':entry('memory','Claude Codeのauto memoryのfileはWrite・Editの道具で書く。Bashで書くと利用者の承認が要るので、ASCはその命令を拒否する。'),
 'check.failed':entry('unread','Agentは、命令を短く分けて字句で書き直して再試行する'),
 'shell.dialect':entry('unread','二重引用符の中の`${…}`に`\'`・`$\'`を置かない（既定値は先に変数へ入れ、`"${X:-$D}"`と書く）'),
 'check.oversized':entry('unread','長い内容はfileに書いてcommandを短くするか、分けて実行する'),
});

/** The way of a kind (the text its reasons hold); throws for a kind that is not listed. */
export function howOf(kind){
 const e=Object.hasOwn(WRITE_GUIDANCE,kind)?WRITE_GUIDANCE[kind]:null;
 if(!e)throw Error(`unknown write-guidance kind ${kind}`);
 return e.how;
}

/**
 * The only constructor of a hook's deny or ask: {decision, reason} with the kinds kept on it (a non-enumerable `kinds`, so
 * the decision compares as before). The reason holds the how of each kind: the how of a kind that the reason does not
 * hold already is appended. extra: more non-enumerable properties.
 */
export function guided(decision,kinds,reason,extra={}){
 if(decision!=='deny'&&decision!=='ask')throw Error(`a guided decision is deny or ask, not ${decision}`);
 const list=[...new Set([kinds].flat())];
 let text=String(reason);
 for(const k of list){const how=howOf(k);if(!text.includes(how))text+=text.endsWith('\n')||!text?how:`\n${how}`;}
 const d={decision,reason:text};
 Object.defineProperty(d,'kinds',{value:Object.freeze(list)});
 for(const [k,v] of Object.entries(extra))Object.defineProperty(d,k,{value:v});
 return d;
}
/* #2721: a reason joined from several (the asks of one Bash command, the commands a wrapper runs: toolDecision joins them
 * with this) repeated the same sentence once per part (実行してよいか利用者が確かめる（…）。 after each external change). A sentence is the text up to
 * a 。 outside brackets （…）, (…) and 「…」, or up to a line end; one that the text already holds earlier is dropped, with
 * a line left empty dropped. A sentence of a few characters is kept (a 。 alone, a short label), so only a repeated
 * instruction or explanation goes. Not applied in guided(): a rule's paragraph that a deny shows whole is found again in
 * the transcript by its whole text (src/rule-delivery.mjs), so a deny's paragraph is never cut (review r0-Q1). A joined
 * ask (gate.unconfirmed with another ask) may lose a repeated sentence of its rule text: an ask's reason goes to the
 * person and is not read back by that check. */
export function withoutRepeats(text){
 const seen=new Set(),lines=[];
 for(const line of text.split('\n')){
  let out='',part='',depth=0;
  const flush=()=>{const key=part.trim();if(key.length>8){if(seen.has(key)){part='';return;}seen.add(key);}out+=part;part='';};
  for(const ch of line){
   part+=ch;
   if('（(「'.includes(ch))depth++;else if('）)」'.includes(ch))depth=Math.max(0,depth-1);
   else if(ch==='。'&&depth===0)flush();
  }
  flush();
  // a line made only of repeated sentences goes; a blank line of the text stays
  if(out.trim()||!line.trim())lines.push(out);
 }
 return lines.join('\n');
}
/** The kinds a decision carries (none for a decision not made by guided). */
export const kindsOf=d=>Array.isArray(d?.kinds)?d.kinds:[];

/** For an ask: the ways of its kinds, as context for the model (the reason of an ask reaches only the person). */
export function askGuidance(d){
 if(d?.decision!=='ask')return '';
 const hows=[...new Set(kindsOf(d).map(howOf))];
 return hows.length?`ASCの書き方（利用者の確認が要る操作。Agentの進め方）：${hows.join('。')}`:'';
}

/** The short list a session gets before its first command: the head and one line per group (at most 10 lines). host:
 * 'claude' (default; the text of src/write-guidance-index.txt) or another Host, which does not get the Claude Code lines. */
export function writeGuidanceIndex({host='claude'}={}){
 const groups=Object.entries(GUIDANCE_GROUPS).filter(([g])=>host==='claude'||!CLAUDE_ONLY.has(g));
 return [INDEX_HEAD,...groups.map(([,line])=>`- ${line}`)].join('\n');
}
