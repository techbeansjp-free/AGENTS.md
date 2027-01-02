<!-- evidence-summary: 利用者の 1 回の review-run で起動する git は、初回 128→112、再確認 146→119 になった。host-session の単独の 1 回は 75→75 で変わらない。減ったのは base の light-path.json の読取り（初回 18→2、再確認 28→3）と、commit id が commit を名指すかの問い（再確認 12→10）。test_merge_check.mjs は 12,234→12,232 回でほぼ変わらず、merge-check の remote の読取りが 62% を占める（#2919） -->
# review-run・host-session が 1 回に起動する git の数（#2919）

## 結論

利用者の 1 回の `review-run` で起動する git は、初回が 128 回から 112 回に、再確認が 146 回から 119 回になった。単独の `host-session` の 1 回は 75 回のままで、減っていない（付録 A の表 1）。

- 減ったのは、base の `.agent-skill-chain/light-path.json` の読取りです。1 回の呼出しの中で 9〜14 回、毎回 2 回の git で読んでいた。今は、呼出しの最初の 1 回の listing と、blob の 1 回だけを読む（初回 18→2、再確認 28→3）。
- 再確認では、host-session の差分が base の commit id を commit か問う読取りが、12 回から 10 回になった。
- 時間は、負荷 6〜8 の手元で 3 回ずつ測った。git の時間の中央値は、再確認が 1,867 ms から 1,565 ms になった。初回（1,587→1,597 ms）と host-session（1,168→995 ms）は、回ごとの揺れ（同じ tree で最大 1.8 倍）の中に収まり、差があるとは言えない。
- Issue が挙げた 3 scenario（005・010・039）では、git が 1,655 回から 1,444 回になり、`localConfig` の 232 回が 30 回になった（付録 A の表 2）。
- `test/test_merge_check.mjs` の git は 12,234 回から 12,232 回で、ほぼ変わらない。62%（7,553 回）は merge-check の PR の branch の対応付け（`review-ledger.mjs` の `readPrReviewBranchMapping` の `remote`・`config`・`for-each-ref`）で、この変更の対象の外です（付録 A の表 3）。

## 残した読み直し

同じ引数で 2 回以上起動している git のうち、残したものと理由です。どれも、呼出しの途中で変わり得る状態（HEAD・branch・作業 tree・ref・設定）を読み、並行の変更を検出するか、別の判定の入力になっている。

| 読取り | 1 回の review-run の回数（初回・再確認） | 残した理由 |
| --- | --- | --- |
| `symbolic-ref -q HEAD`（`currentBranch`） | 12・14 | host-session の `assertReviewBranch` は、起動の前・起動の後・名前の変更の後など、await を挟んだ 5 か所で branch が変わっていないかを確かめる。`readInventory` と `retainReviewInventory` の遅延の読み直しは、snapshot の一致を確かめる（#2389・#2421）。 |
| `rev-parse --verify HEAD`・`rev-parse HEAD`・`status` | 7・7 | test・Reviewer の起動の前後で HEAD と作業 tree が変わっていないかを確かめる（`readHead`、`runVerification` の後の確認、`cleanTree`）。 |
| `worktree list --porcelain -z` | 6・7 | `openChainOnce` の再試行（`retryOnConcurrentChange`）と、分割のレビューの snapshot の読み直し（`verifyRetainedSplitSnapshots`）。 |
| 差分の pass（`diff`・`ls-files --others`） | 3・4 | host-session の `reviewDiffWhole` は、準備と完了の確認で差分を読み直し、変わっていれば止める。commit どうしの差分も、設定（`diff.ignoreSubmodules`）で変わる（#2423 の CodeRabbit）。 |
| risk-check の `localFiles`（`merge-base`・`diff`・`cat-file --batch`） | 2・2 | review-run の risk-check と、host-session の認可の行の検査が、それぞれ HEAD と `targetHead` で読む。別の判定で、間に HEAD が動き得る。 |
| base の名前での `ls-tree`（`localConfig`） | 1・1 | 呼出しの最初の 1 回。次の呼出しは、その時の base を読む。 |

## 変えたこと

- `src/source-limits.mjs`：`oneGitInvocation` を足した。review-run・host-session・risk-check の 1 回の呼出しの中で、id で読む blob（`cat-file blob <id>`）を 1 回にする。`pinnedInCall` は、呼出しの中だけ値を保つ。`rev-parse --verify --quiet <id>^{commit}` を、tree の問いと同じく repository ごとに 1 回にした（replace objects を切った読取りだけ）。
- `src/risk-check.mjs`：`localConfig` は `ls-tree -z` の行が名指す blob を `cat-file blob` で読む。`git show <base>:<file>` と同じ bytes です。1 回の呼出しの中では、base の listing を最初の 1 回だけ読む。
- `src/review-run.mjs`・`src/host-session.mjs`：隣り合う limit・grace・件数の行の読取りは、base の設定を 1 回読んで使う。

## 付録 A 測定

条件：2027-01-03 03:23〜04:05 JST、macOS（8 CPU、負荷 6〜8）、Node v24.22.3、Git 2.50.1（xcrun の shim を通さない。fixture の `directGit()`）。前は base `28a4a75e7` の `git archive`、後はこの変更の tree の写しで、どちらも worktree の外に置いた。git の起動は、`child_process` の `spawnSync`・`execFileSync`・`spawn`・`execFile` を包む preload で、呼出し元（`src/` の stack frame）ごとに数えた。

表 1：1 回の review-run（初回・再確認）と単独の host-session。`test/helpers/review-run-fixtures.mjs` の `setup(t,{testCommand:true})`（偽の Claude Code、宣言した test）で、初回（normal の経路）、修正の commit、再確認、別の repository での `host-session` の順に流した。fixture の準備の git は除いた。時間は 3 回の中央値。

| 呼出し | git の数（前→後） | git の時間（前→後） | 呼出しの時間（前→後） |
| --- | --- | --- | --- |
| review-run 初回 | 128→112 | 1,587→1,597 ms | 2,743→2,825 ms |
| review-run 再確認 | 146→119 | 1,867→1,565 ms | 2,430→2,177 ms |
| host-session | 75→75 | 1,168→995 ms | 1,995→1,650 ms |

呼出し元ごとの差（数が変わった所と、6 回以上の所）：

| 呼出し元 | 初回 前→後 | 再確認 前→後 | host-session 前→後 |
| --- | --- | --- | --- |
| `localConfig`（risk-check） | 18→2 | 28→3 | 2→2 |
| `reviewDiffWhole`（host-session） | 9→9 | 12→10 | 7→7 |
| `currentBranch`（review-ledger） | 12→12 | 14→14 | 6→6 |
| `names`（host-session の差分の pass） | 9→9 | 12→12 | 6→6 |
| `localFiles`（risk-check） | 7→7 | 6→6 | 6→6 |
| `inspectScope`（design-warnings） | — | 8→8 | — |
| `cleanTree`（host-session） | — | 6→6 | — |

表 2：`test/features/e2e/test_review_run_02_recheck.feature` の scenario 005・010・039 を 1 つの cucumber の process で流した（3 件とも成功）。前 1,655 回・29.3 秒（負荷 15、1 回）、後 1,444 回・26.9 秒（負荷 7、1 回）。`localConfig` は 232→30 回。上位の `reviewDiffWhole` の pass（234→225）と `currentBranch`（171→171）は、上の表の理由で残した。

表 3：`node --test --test-concurrency=1 test/test_merge_check.mjs`（257 件）。前 257/257 成功、git 12,234 回、471 秒。後 257/257 成功、git 12,232 回、490 秒（負荷 6〜10。時間の差は負荷の揺れの中）。上位は `readPrReviewBranchMapping` の `remote` 3,777 回・`config` 2,518 回・`for-each-ref` 1,258 回。
