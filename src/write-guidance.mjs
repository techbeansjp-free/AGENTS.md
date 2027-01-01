/**
 * #2594: the one place that says how to write each operation the ASC hooks refuse (deny), so that the
 * Agent is told the way that passes before it writes, not only after it is stopped (owner: 「承認ではなくAIに正しい書き方を
 * 伝えるべきです」「全体的に正しい書き方を伝える手段がないのでは？」).
 *
 * - WRITE_GUIDANCE: one entry per kind of refusal, with the way to write it (how) and the line of the index that names it
 *   (group). The hooks build every deny through guided(), which keeps the kind on the decision and
 *   puts the same how into its reason (it is appended when the reason does not hold it already), so the text is written
 *   once and cited where it applies.
 * - writeGuidanceIndex(): the short list (at most 10 lines) a session gets after compaction or /clear (SessionStart:
 *   src/resume-context.mjs; #2681: not in a new session, where it cost about 509 tokens). The full how comes with each refusal.
 * - The hooks never ask: an operation that is dangerous outside ASC's own rules is left to the Host's permissions, its
 *   sandbox and the protection of what it changes. guided() refuses to build anything but a deny.
 * rules/asc-rule-graph.json lists the kinds with the code that decides them; scripts/rule-graph-check.mjs fails when a
 * kind is missing on either side, when a decision of the hook (DECISIONS) has none, and when a deny is written outside
 * guided(). This module imports nothing, so every guard can import it.
 */

// The lines of the index, in order. Each kind names one of them (group).
export const GUIDANCE_GROUPS=Object.freeze({
 delete:'再帰削除：自分が作ったものの明示の絶対pathだけ（system・home・一時dirの根、repositoryの根・.gitは消さない）',
 unread:'命令：読み切れないだけの命令は止めない。gh・gitのsubcommandは字句で直接書く（xargs・`$(…)`で埋めない）',
 external:'GitHubの書換え（`gh api`等）：refのforce・既定のbranchの書換え・repositoryの削除をせず、作業用のbranchへpushしてPRを作る',
 session:'別session・subagent：レビュー・協議は`host-session claude|codex …`で起動する。モデルを指定する起動は、モデル選択の規則に沿って選ぶ',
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
const INDEX_HEAD='ASCの書き方（hookが拒否する操作の通る書き方。詳しくは拒否の理由に出る。hookは確認を求めない。危険な操作の確認はHostの権限が行う。許可は広げない）:';

const entry=(group,how,extra={})=>Object.freeze({group,how,...extra});
/** The kinds and their ways. A kind's how is the text the Agent follows; the reasons of its decisions hold it. */
export const WRITE_GUIDANCE=Object.freeze({
 'delete.rewrite':entry('delete','自分が作ったものの明示の絶対pathで書き直して続ける（例：rm -rf /tmp/作業名。mktemp -dの値を同じcommandで変数に入れて使うのは可）。'),
 'delete.root':entry('delete','この対象そのものは消さない。消すのは自分が作った個別のdir（例：/tmp/作業名、worktreeの中のbuild）だけにし、明示の絶対pathで書き直す。それ以外が本当に必要なら利用者に委ねる。'),
 'merge.head':entry('merge','`merge-check`で照合した完全なSHAを直接書く'),
 'merge.chosen':entry('merge','`gh pr merge`などのsubcommandとその前のoptionは字句で直接書く（xargsの入力・`$(…)`で埋めない。変数は引用してoptionの値に置く：`gh -R "$REPO" pr view 1`）。mergeは確認済みの完全なSHAつきで1件ずつ書く'),
 'merge.deep':entry('merge','入れ子を浅くし、`gh pr merge`を確認済みの完全なSHAつきで直接書く'),
 'merge.dialect':entry('merge','二重引用符の中の`${…}`に`\'`・`$\'`を置かない（既定値は先に変数へ入れ、`"${X:-$D}"`と書く）。`gh pr merge`は確認済みの完全なSHAつきで直接書く'),
 'merge.unread':entry('merge','hookが読み切れる形（入力が1 MiB以内。長い本文はfileに書いて別のBashで渡す）で、`gh pr merge`を確認済みの完全なSHAつきで直接書く'),
 'merge.queue.unreadable':entry('merge','queryと値は`-f query=\'…\'`・`-f <名前>=<値>`で直接書くか、同じBashの命令の前で字句の値を入れた変数（`T=PRRT_x;`・`for t in PRRT_a PRRT_b;`）で書き、他のoptionの変数は`"$X"`と引用する。queryをfileで渡すなら、fileは前のBashの命令で普通のfileとして書き、`-F query=@<path>`のpathは字句で書く（同じ命令の他の語でそのfileと置き場所のdirectoryに触れない。相対pathは`cd`しない命令で）。'),
 'merge.queue.unbound':entry('merge','`next`の命令をそのまま実行する。'),
 'merge.queue.deep':entry('merge','入れ子を浅くして直接書く。'),
 'merge.queue.chosen':entry('merge','命令の名前は`gh`、subcommandとその前のoptionは字句で直接書く（変数・引用していないglob・中括弧の展開で書かない。変数は引用してoptionの値に置く）。'),
 'ghapi.merge':entry('merge','`gh api`でmergeせず、`merge-check`の合格の後に`gh pr merge <PR> --merge --match-head-commit <完全SHA>`（merge queueのあるマージ先でauto-mergeを許可しないrepositoryでは`next`の`enqueuePullRequest`の命令）をそのまま実行する。'),
 'ghapi.force':entry('external','履歴を書き換えず、新しいcommitを足して作業用のbranchへ通常の`git push`をする。書き換えが本当に要るなら利用者が判断して自分の端末で行う。'),
 'ghapi.default':entry('external','既定のbranchを直接書き換えず、作業用のbranchへpushしてPRを作り、mergeの手順を通す。作業用のbranchのrefの作成・forceなしの更新・削除は`gh api`でも止めない。'),
 'ghapi.repo':entry('external','repositoryは消さない。消すなら利用者が判断して自分の端末で行う。'),
 'ghapi.refs':entry('external','refの書換えは`git push <remote> <作業用のbranch>`で行う（RESTなら作業用のbranchの`git/refs/heads/<名前>`を字句で書く）。'),
 'ghapi.unread':entry('external','endpointとoptionの値の変数は引用すれば（`gh api "repos/o/r/actions/runs/$id/jobs"`・`-H "$H"`）そのまま通る（loopの中でも同じ）。同じBashの命令の前で字句の値を入れた変数（`P=12;`・`for id in 101 102;`）は、引用しなくても値として読む。`xargs`・`find -exec`・`env -S`等に`gh api`の語を足させず、loopで回して語を命令に直接書く。endpointの後に2つ目の位置引数を置かない。`xargs -I{}`は、query以外の`-f`・`-F`の値（`-f item={}`）にだけ入れる。そのほかは、method（`-X`）・本文の値・GraphQLのqueryを字句で書く（`--input`・`@file`・command置換を使わない。queryだけは、前のBashの命令で書いたfileを`-F query=@<path>`で渡せる）。変数を含むendpointへのDELETE・PATCH・PUTと、`ref`・`base`・`query`のある・本文を読めないPOSTは、endpointを字句で書く。'),
 'merge.evidence':entry('merge','このrepositoryのcheckout（worktreeでもよい）で`merge-check <owner/repo> <PR> --head <完全HEAD> --base <マージ先> --review-status <status.json>...`（軽い道は`--light`）を実行し、exit 0を確かめてから'),
 'gate.model-selection':entry('session','規則に沿うようにモデル・起動の仕方を見直して起動し直す'),
 'commit.chain':entry('commit','worktreeの絶対pathのまま書き直して続ける（変数・`cd`は使わない）'),
 'commit.operators':entry('commit','すべて`&&`でつないで続ける（pipeで残すなら、命令の先頭に`set -o pipefail; `を付ける）'),
 'commit.between':entry('commit','整形・修正などは確認の前の命令で行い、確認からcommitまでの間には何も入れずに続ける'),
 'commit.record':entry('commit','確認・commit・レビューを1回のBashで、すべて`&&`でつないで実行する'),
 'commit.rule':entry('commit','その規則のとおりに扱う（Agentは規則を変えず、denyならcommitしない）'),
 'check.failed':entry('unread','命令を短く単純にして（wrapper・入れ子を減らして）再実行する。Hostの確認が無い所（ASCが自分で起動する命令・shim）でだけ出る'),
 'external.operation':entry('unread','gh・gitのsubcommand（`pr merge`・`push`等）とその前のoptionは字句で直接書く。xargs・find -exec・parallelの入力や`$(…)`で埋めない。対象が複数なら、対象を先に読み、1つずつ字句の命令として書く'),
 'external.deep':entry('unread','wrapperを重ねず、実行する命令を直接書く'),
 'external.tails':entry('unread','読み切れないcodeに多くの語を渡さない。codeはWriteでfileに書いて字句のpathで実行し、多い語はfileに書いてそこから読む'),
 'memory.bash':entry('memory','Claude Codeのauto memoryのfileはWrite・Editの道具で書く。Bashで書くと利用者の承認が要るので、ASCはその命令を拒否する。'),
 'shell.dialect':entry('unread','二重引用符の中の`${…}`に`\'`・`$\'`を置かない（既定値は先に変数へ入れ、`"${X:-$D}"`と書く）'),
});

/** The way of a kind (the text its reasons hold); throws for a kind that is not listed. */
export function howOf(kind){
 const e=Object.hasOwn(WRITE_GUIDANCE,kind)?WRITE_GUIDANCE[kind]:null;
 if(!e)throw Error(`unknown write-guidance kind ${kind}`);
 return e.how;
}

/**
 * The only constructor of a hook's deny: {decision, reason} with the kinds kept on it (a non-enumerable `kinds`, so
 * the decision compares as before). The reason holds the how of each kind: the how of a kind that the reason does not
 * hold already is appended. extra: more non-enumerable properties.
 */
export function guided(decision,kinds,reason,extra={}){
 if(decision!=='deny')throw Error(`a guided decision is deny (the hooks never ask), not ${decision}`);
 const list=[...new Set([kinds].flat())];
 let text=String(reason);
 for(const k of list){const how=howOf(k);if(!text.includes(how))text+=text.endsWith('\n')||!text?how:`\n${how}`;}
 const d={decision,reason:text};
 Object.defineProperty(d,'kinds',{value:Object.freeze(list)});
 for(const [k,v] of Object.entries(extra))Object.defineProperty(d,k,{value:v});
 return d;
}
/** The kinds a decision carries (none for a decision not made by guided). */
export const kindsOf=d=>Array.isArray(d?.kinds)?d.kinds:[];

/** The short list a session gets after compaction or /clear: the head and one line per group (at most 10 lines). host:
 * 'claude' (default; the text of src/write-guidance-index.txt) or another Host, which does not get the Claude Code lines. */
export function writeGuidanceIndex({host='claude'}={}){
 const groups=Object.entries(GUIDANCE_GROUPS).filter(([g])=>host==='claude'||!CLAUDE_ONLY.has(g));
 return [INDEX_HEAD,...groups.map(([,line])=>`- ${line}`)].join('\n');
}
