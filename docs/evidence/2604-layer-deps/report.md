# 層と領域の依存（file-layers/v1）

違反 0・問題 0・例外で許した違反 16・候補 23・未確認 7（ほかに書き先を読めない書き込み 147）

未確認が 0 でない限り、違反 0 件は「読めた範囲に違反が無い」というだけで、安全の証拠ではない。

## 層（file の数）
- command: 20
- entry: 3
- hook: 8
- io: 23
- process: 35
- rule: 11
- vendor: 2

## 領域（file の数）
- cli: 3
- goal: 21
- graph: 7
- guard: 15
- guidance: 6
- host: 16
- merge: 6
- project: 8
- review: 14
- shared: 4
- vendor: 2

## 違反（言い切って落とす）: 0

## 問題: 0

## 例外で許した違反: 16
- src/codex-hook.mjs:154 → src/spec-check.mjs（hook → command）：Codex の hook が spec-check の hook 用の出力（specCheckHookOutput）を使う。spec-check は命令と hook の出力を 1 file に持つ。hook の出力を業務の処理の層（process）か規則の層（rule）の module へ移すまで。移すと並行する作業が触る src の file が変わるため、この変更では移さない
- src/delegation-stop.mjs:28 → src/review-run.mjs（hook → command）：Stop hook が、レビューが残した指摘（openChain・reviewQuestionsAtHead）と既定の base を読む。これらの読み取りを業務の処理の層（process）か規則の層（rule）の module へ移すまで。移すと並行する作業が触る src の file が変わるため、この変更では移さない
- src/delete-guard.mjs:9 node:fs：削除の対象の実体（symlink・directory・.git）を確かめるため、判定の中で file を読む。file の事実を読む部分を外部の操作の層へ分けるまで（分ける候補）
- src/delete-guard.mjs:10 node:os：options.home・options.tempDirs が渡されないときの既定として、OS の事実（os.homedir()・os.tmpdir()）を読む。呼び出し側が必ず渡すようにするまで
- src/delete-guard.mjs:82 process：入力の cwd・options.env・options.projectDir が渡されないときの既定として、process の事実（process.cwd()）と環境変数（CLAUDE_PROJECT_DIR 等）を読む。呼び出し側が必ず渡すようにするまで
- src/delete-guard.mjs:84 process：入力の cwd・options.env・options.projectDir が渡されないときの既定として、process の事実（process.cwd()）と環境変数（CLAUDE_PROJECT_DIR 等）を読む。呼び出し側が必ず渡すようにするまで
- src/delete-guard.mjs:85 process：入力の cwd・options.env・options.projectDir が渡されないときの既定として、process の事実（process.cwd()）と環境変数（CLAUDE_PROJECT_DIR 等）を読む。呼び出し側が必ず渡すようにするまで
- src/edit-context.mjs:30 → src/risk-check.mjs（hook → command）：light-path.json の読み取り（localConfig・hasTestCommand）が risk-check の中にある。この読み取りを業務の処理の層（process）か規則の層（rule）の module へ移すまで。移すと並行する作業が触る src の file が変わるため、この変更では移さない
- src/external-change-guard.mjs:21 node:fs：命令の対象の実体（realpath・.git・起動する script の中身）を確かめるため、判定の中で file を読む。file の事実を読む部分を外部の操作の層へ分けるまで（大きさでも分ける候補）
- src/external-change-guard.mjs:953 process：options.env が渡されないときの既定として、環境変数（HOME・GIT_* と、ASC_EXTERNAL_CHANGE_ASK 等の切り替え）を読む。ほかに、Git の根の持ち主を確かめるため process.getuid() を読む。呼び出し側が必ず渡すようにするまで
- src/external-change-guard.mjs:4016 process：options.env が渡されないときの既定として、環境変数（HOME・GIT_* と、ASC_EXTERNAL_CHANGE_ASK 等の切り替え）を読む。ほかに、Git の根の持ち主を確かめるため process.getuid() を読む。呼び出し側が必ず渡すようにするまで
- src/external-change-guard.mjs:4018 process：options.env が渡されないときの既定として、環境変数（HOME・GIT_* と、ASC_EXTERNAL_CHANGE_ASK 等の切り替え）を読む。ほかに、Git の根の持ち主を確かめるため process.getuid() を読む。呼び出し側が必ず渡すようにするまで
- src/external-change-guard.mjs:4143 process：options.env が渡されないときの既定として、環境変数（HOME・GIT_* と、ASC_EXTERNAL_CHANGE_ASK 等の切り替え）を読む。ほかに、Git の根の持ち主を確かめるため process.getuid() を読む。呼び出し側が必ず渡すようにするまで
- src/git-commit-guard.mjs:6 → src/post-merge-check.mjs（hook → command）：git worktree list の解析（parseWorktreeList、副作用の無い関数）が post-merge-check の中にある。この解析を業務の処理の層（process）か規則の層（rule）の module へ移すまで。移すと並行する作業が触る src の file が変わるため、この変更では移さない
- src/wait-loop.mjs:215 process：options.env が渡されないときの既定として、切り替え（ASC_WAIT_GUIDANCE）を読む。呼び出し側が必ず渡すようにするまで
- src/worktree-execution.mjs:12 → src/risk-check.mjs（process → command）：light-path.json の読み取り（localConfig・hasTestCommand）が risk-check の中にある。この読み取りを業務の処理の層（process）か規則の層（rule）の module へ移すまで。移すと並行する作業が触る src の file が変わるため、この変更では移さない

## 候補：複数の領域が書く状態の file: 1
- result.json（goal、review）: src/adaptive-run.mjs:99、src/goal-propose.mjs:85、src/goal-propose.mjs:86、src/goal-restart.mjs:90、src/goal-run.mjs:105、src/issue-run.mjs:40、src/test-process-group.mjs:95、src/workflow.mjs:81

## 候補：大きい・依存が多い file: 22

基準：fan-in 6・fan-out 8・行 750 を超える。2026-12-27 の main（source と entry のコード 96 file。vendor を除く）の分布の 90 百分位（fan-in 6・fan-out 8・行 751）を、行は 50 の倍数に丸めて使う。それぞれの基準で上位およそ 1 割になり、3 つのどれかを超える file はこの時点で 21 個（22%）。分布が大きく変わったら、docs/evidence に分布を残してから基準を直す
分布（中央値／90 百分位／最大）：fan-in 2／7／35、fan-out 2／8／42、行 124／751／4147

| file | 層 | 領域 | 行 | fan-in | fan-out | 超えた基準 |
|---|---|---|---:|---:|---:|---|
| src/edit-context.mjs | hook | guard | 1167 | 9 | 14 | fan-in、fan-out、lines |
| src/external-change-guard.mjs | rule | guard | 4147 | 9 | 1 | fan-in、lines |
| src/host-session.mjs | command | host | 2195 | 2 | 20 | fan-out、lines |
| src/review-evidence.mjs | process | review | 2171 | 12 | 3 | fan-in、lines |
| src/review-run.mjs | command | review | 2148 | 4 | 16 | fan-out、lines |
| src/merge-check.mjs | command | merge | 1204 | 1 | 11 | fan-out、lines |
| src/review-ledger.mjs | process | review | 1532 | 4 | 4 | lines |
| src/project-assets.mjs | process | project | 1039 | 5 | 6 | lines |
| src/merge-guard.mjs | process | merge | 827 | 2 | 7 | lines |
| src/delete-guard.mjs | rule | guard | 751 | 1 | 1 | lines |
| bin/asc-v05.mjs | entry | cli | 544 | 0 | 42 | fan-out |
| src/guidance-section.mjs | process | guidance | 417 | 16 | 1 | fan-in |
| src/risk-check.mjs | command | review | 397 | 8 | 5 | fan-in |
| src/delegation-check.mjs | process | guard | 363 | 7 | 3 | fan-in |
| src/controller.mjs | process | goal | 319 | 15 | 4 | fan-in |
| src/resume-context.mjs | process | guard | 295 | 7 | 4 | fan-in |
| src/workflow.mjs | process | goal | 271 | 5 | 12 | fan-out |
| src/source-limits.mjs | io | shared | 251 | 35 | 0 | fan-in |
| src/delegation-stop.mjs | hook | guard | 244 | 1 | 10 | fan-out |
| src/goal-run.mjs | command | goal | 207 | 4 | 14 | fan-out |
| src/goal-restart.mjs | command | goal | 109 | 1 | 10 | fan-out |
| src/execution-budget.mjs | rule | goal | 23 | 8 | 0 | fan-in |

## 未確認（たどれない依存）: 7

どこにでもつながり得る。違反 0 件に数えない。
- src/project-launcher.mjs:44 import()（MemberExpression）
- src/project-launcher.mjs:46 import()（MemberExpression）
- src/project-launcher.mjs:47 import()（MemberExpression）
- src/project-launcher.mjs:48 import()（MemberExpression）
- src/project-launcher.mjs:49 import()（MemberExpression）
- src/project-launcher.mjs:50 import()（MemberExpression）
- src/project-launcher.mjs:51 import()（MemberExpression）

## 未確認（書き先の file の名前を読めない書き込み）: 147

複数の領域が書く状態の file の候補から漏れ得る。file ごとの数：
- bin/asc-codex-host.mjs: 1
- bin/asc-v05.mjs: 4
- src/base-merge.mjs: 1
- src/candidate.mjs: 3
- src/clean-checkout.mjs: 1
- src/code-graph-diff.mjs: 1
- src/controller.mjs: 6
- src/design-warnings.mjs: 4
- src/edit-context.mjs: 8
- src/git-commit-guard.mjs: 2
- src/goal-restart.mjs: 1
- src/goal-run.mjs: 1
- src/host-session.mjs: 2
- src/local-check.mjs: 2
- src/merge-evidence.mjs: 15
- src/migration.mjs: 12
- src/native-probe.mjs: 4
- src/notice-delivery.mjs: 5
- src/probe.mjs: 3
- src/project-assets.mjs: 13
- src/restricted-agent.mjs: 5
- src/review-evidence.mjs: 2
- src/review-ledger.mjs: 8
- src/review-run.mjs: 17
- src/snapshot.mjs: 2
- src/source-limits.mjs: 2
- src/test-process-group.mjs: 1
- src/unit-candidate.mjs: 1
- src/verification-assets.mjs: 2
- src/verification-git.mjs: 4
- src/verification-output.mjs: 3
- src/verification-resources.mjs: 4
- src/workflow.mjs: 7

## この検査が答えない問い
- 責務の考え方の違い：名前も場所も表のとおりで、持つべきでない判断を持つ module は、機械では分からない。レビューで判断する
- 引数で渡す副作用：規則の層が、渡された関数や object を通して file や process を使うことは読まない（読むのは取り込む module と、禁じた大域の名前の参照だけ）
- 意図した迂回：この検査は sandbox ではない。禁じた名前を一度も書かずに大域へ届く書き方（値の constructor をたどって Function を得る等）は読まない。設計の書き忘れを落とすための検査で、わざと隠したコードはレビューで見る
- 名前の scope：規則の層で file のどこかが宣言した名前は、その file の名前とみなす（scope を区別しないので、ある関数の引数の名前が、別の所の同じ名前の大域の参照を隠し得る）。隠れると困る名前（process・globalThis・fetch 等）は deniedNames に置き、宣言しても参照を違反に数える。規則の file ではその名前を使わない
- 状態の file の名前：書き先の式に file の名前の文字列が残る書き込みだけを数え、別の directory の同じ名前も同じ file と数える。変数は file の中の同じ名前の宣言から読み、scope を区別しない。名前を組み立てる書き込みは「未確認」に出す
- bin・vendor の中：入口と外から取り込んだコードには層を付けるが、効果の検査は規則の層だけにかけ、vendor は大きさの候補に入れない
