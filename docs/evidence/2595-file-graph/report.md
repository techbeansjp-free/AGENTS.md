# file の役割と試験のつながり（file-graph/v1）

## 役割
- config: 61
- doc: 6116
- entry: 3
- fixture: 125
- harness: 89
- script: 90
- source: 92
- test: 189
- test-helper: 19
- vendor: 4

## 問題
- 役割の無い file（unlabeled）: 0
- 2 つ以上の役割に当たる file（overlap）: 0
- 配布するコードが試験のコードを読み込む（reverse-dependency）: 0
- 読み込む先の file が無い（unresolved）: 0
- npm test が流すのに test の役割でない file（npm-test-not-test）: 0

## 読み切れない読み込み（どこにでもつながり得る）
- 26 か所、13 file
  - scripts/check-complex-accessors.mjs:10 import() の引数が CallExpression
  - scripts/check-complex-pagination.mjs:4 import() の引数が CallExpression
  - scripts/check-complex-pagination.mjs:5 import() の引数が CallExpression
  - scripts/check-reservation-accessors.mjs:8 import() の引数が CallExpression
  - scripts/finish-native-complex.mjs:19 import() の引数が CallExpression
  - scripts/finish-native-complex.mjs:20 import() の引数が CallExpression
  - scripts/native-delivery.mjs:43 import() の引数が CallExpression
  - scripts/native-delivery.mjs:44 import() の引数が CallExpression
  - scripts/run-claude-continuation.mjs:61 import() の引数が CallExpression
  - scripts/run-claude-delivery.mjs:133 import() の引数が CallExpression
  - scripts/run-claude-delivery.mjs:37 import() の引数が CallExpression
  - test/test_project_uninstall.mjs:31 import() の引数が CallExpression
  - scripts/run-claude-delivery.mjs:124 import() の引数が ConditionalExpression
  - bench/human-permission-child.mjs:12 import() の引数が MemberExpression
  - src/project-launcher.mjs:44 import() の引数が MemberExpression
  - src/project-launcher.mjs:46 import() の引数が MemberExpression
  - src/project-launcher.mjs:47 import() の引数が MemberExpression
  - src/project-launcher.mjs:48 import() の引数が MemberExpression
  - src/project-launcher.mjs:49 import() の引数が MemberExpression
  - src/project-launcher.mjs:50 import() の引数が MemberExpression
  - src/project-launcher.mjs:51 import() の引数が MemberExpression
  - test/test_host_masked_paths.mjs:5 import() の引数が MemberExpression
  - test/test_rule_ledger.mjs:282 import() の引数が MemberExpression
  - test/test_design_warnings.mjs:183 import() の引数が NewExpression
  - test/test_design_warnings.mjs:205 import() の引数が NewExpression
  - test/test_design_warnings.mjs:232 import() の引数が NewExpression
- ここにたどり着く試験（数え切れていない試験）: 129 / 189

## 試験のつながり
- 試験 189、source のコード 91、線 1434（imports 1215、may_run 219）
- source の 1 file にたどり着く試験の数（import だけ）: 中央値 12、最大 119、最小 0
- source の 1 file にたどり着く試験の数（試験の起動を含む）: 中央値 88、最大 129、最小 0
- source の 1 file にたどり着く試験の数（上限：source が名前を出す起動と、数え切れていない試験も含む）: 中央値 129、最大 143、最小 129
- 入口 bin/asc-codex-host.mjs: 読み込む source 17、起動し得る試験 2
- 入口 bin/asc-v05.mjs: 読み込む source 84、起動し得る試験 81
- 入口 bin/verify-approval.mjs: 読み込む source 1、起動し得る試験 0
- import の循環（2 file 以上）: 0

## 分ける候補（行数 × たどり着く試験の数、上位 15）

行×試験は「試験の起動を含む」で数える。これは読めた線だけの数で、「数えていない」の試験は読み切れない読み込みを通してたどり着き得る。

| file | 行 | 試験（import） | 試験（起動を含む） | 数えていない | 試験（上限） | 行×試験 | 記録秒の合計（分、起動を含む／上限） |
|---|---:|---:|---:|---:|---:|---:|---:|
| src/external-change-guard.mjs | 3958 | 79 | 98 | 31 | 129 | 387884 | 24.7／28.1 |
| src/review-evidence.mjs | 2169 | 79 | 104 | 25 | 129 | 225576 | 24.7／28.1 |
| src/host-session.mjs | 2195 | 43 | 87 | 42 | 129 | 190965 | 23.9／28.1 |
| src/review-run.mjs | 2127 | 39 | 86 | 43 | 129 | 182922 | 23.7／28.1 |
| src/review-ledger.mjs | 1527 | 71 | 97 | 32 | 129 | 148119 | 24.2／28.1 |
| src/edit-context.mjs | 1162 | 66 | 93 | 36 | 129 | 108066 | 24.1／28.1 |
| src/merge-check.mjs | 1202 | 7 | 85 | 44 | 129 | 102170 | 23.7／28.1 |
| src/project-assets.mjs | 1027 | 63 | 95 | 34 | 129 | 97565 | 24.7／28.1 |
| src/merge-guard.mjs | 827 | 73 | 98 | 31 | 129 | 81046 | 24.7／28.1 |
| src/delete-guard.mjs | 751 | 66 | 93 | 36 | 129 | 69843 | 24.1／28.1 |
| src/bash-writes.mjs | 704 | 79 | 98 | 31 | 129 | 68992 | 24.7／28.1 |
| src/review-record.mjs | 595 | 66 | 93 | 36 | 129 | 55335 | 24.1／28.1 |
| src/guidance-section.mjs | 417 | 119 | 128 | 1 | 129 | 53376 | 28.1／28.1 |
| src/migration.mjs | 500 | 70 | 102 | 34 | 136 | 51000 | 27.3／30.8 |
| src/probe.mjs | 562 | 44 | 87 | 42 | 129 | 48894 | 23.9／28.1 |

## source の file ごと

試験の記録秒は、たどり着く試験の、scripts/test-shard-weights.json にある試験 file ごとの所要秒の合計で、壁時計の時間ではない（並べて流せば短くなる）。全試験の合計は 31.8 分。記録の無い試験 13: test/native/host-assets.mjs、test/native/temp-isolation.mjs、test/test_code_graph.mjs、test/test_code_graph_stage3.mjs、test/test_file_graph.mjs、test/test_merge_queue_hook.mjs、test/test_no_ci_merge_path.mjs、test/test_review_run_2510.mjs、test/test_review_run_2518.mjs、test/test_review_run_2524_spec_docs.mjs、test/test_review_run_2532.mjs、test/test_review_run_count_lines.mjs、test/test_rule_graph.mjs

| file | 行 | 試験（import） | 試験（起動を含む） | 数えていない | 試験（上限） | 記録秒の合計（分、起動を含む／上限） | 記録の無い試験（起動を含む／上限） |
|---|---:|---:|---:|---:|---:|---:|---:|
| src/source-limits.mjs | 251 | 117 | 129 | 13 | 142 | 30.1／30.9 | 12／13 |
| src/authz-line.mjs | 66 | 119 | 128 | 1 | 129 | 28.1／28.1 | 13／13 |
| src/guidance-section.mjs | 417 | 119 | 128 | 1 | 129 | 28.1／28.1 | 13／13 |
| src/approval.mjs | 54 | 81 | 113 | 30 | 143 | 29.4／30.9 | 11／13 |
| src/controller.mjs | 319 | 80 | 112 | 30 | 142 | 29.4／30.9 | 11／13 |
| src/verification-git.mjs | 45 | 80 | 112 | 30 | 142 | 29.4／30.9 | 11／13 |
| src/verification-resources.mjs | 147 | 80 | 112 | 30 | 142 | 29.4／30.9 | 11／13 |
| src/action-rules.mjs | 279 | 86 | 104 | 25 | 129 | 24.9／28.1 | 11／13 |
| src/review-evidence.mjs | 2169 | 79 | 104 | 25 | 129 | 24.7／28.1 | 11／13 |
| src/authz-guidance.mjs | 124 | 79 | 102 | 27 | 129 | 24.9／28.1 | 11／13 |
| migration_inspect.mjs | 107 | 70 | 102 | 34 | 136 | 27.3／30.8 | 10／13 |
| src/migration.mjs | 500 | 70 | 102 | 34 | 136 | 27.3／30.8 | 10／13 |
| src/codex-runtime.mjs | 41 | 53 | 99 | 36 | 135 | 27.3／30.6 | 12／13 |
| src/bash-writes.mjs | 704 | 79 | 98 | 31 | 129 | 24.7／28.1 | 11／13 |
| src/external-change-guard.mjs | 3958 | 79 | 98 | 31 | 129 | 24.7／28.1 | 11／13 |
| src/merge-guard.mjs | 827 | 73 | 98 | 31 | 129 | 24.7／28.1 | 11／13 |
| src/notice-delivery.mjs | 247 | 73 | 98 | 31 | 129 | 24.7／28.1 | 11／13 |
| src/rule-delivery.mjs | 130 | 73 | 98 | 31 | 129 | 24.7／28.1 | 11／13 |
| src/hook-trace.mjs | 122 | 77 | 97 | 32 | 129 | 24.2／28.1 | 11／13 |
| src/resume-context.mjs | 295 | 77 | 97 | 32 | 129 | 24.2／28.1 | 11／13 |
| src/delegation-check.mjs | 363 | 73 | 97 | 32 | 129 | 24.2／28.1 | 11／13 |
| src/method-check.mjs | 105 | 73 | 97 | 32 | 129 | 24.3／28.1 | 11／13 |
| src/risk-check.mjs | 397 | 73 | 97 | 32 | 129 | 24.3／28.1 | 11／13 |
| src/merge-evidence.mjs | 361 | 72 | 97 | 32 | 129 | 24.2／28.1 | 11／13 |
| src/review-ledger.mjs | 1527 | 71 | 97 | 32 | 129 | 24.2／28.1 | 11／13 |
| src/snapshot.mjs | 61 | 16 | 96 | 44 | 140 | 28.1／30.9 | 10／13 |
| src/host-sandbox-guidance.mjs | 58 | 64 | 95 | 34 | 129 | 24.7／28.1 | 10／13 |
| src/project-assets.mjs | 1027 | 63 | 95 | 34 | 129 | 24.7／28.1 | 10／13 |
| src/project-location.mjs | 18 | 63 | 95 | 34 | 129 | 24.7／28.1 | 10／13 |
| src/provider-failure.mjs | 14 | 11 | 94 | 42 | 136 | 26.9／30.6 | 11／13 |
| src/delete-guard.mjs | 751 | 66 | 93 | 36 | 129 | 24.1／28.1 | 11／13 |
| src/edit-context.mjs | 1162 | 66 | 93 | 36 | 129 | 24.1／28.1 | 11／13 |
| src/review-record.mjs | 595 | 66 | 93 | 36 | 129 | 24.1／28.1 | 11／13 |
| src/session-location.mjs | 48 | 66 | 93 | 36 | 129 | 24.1／28.1 | 11／13 |
| src/session-request.mjs | 278 | 66 | 93 | 36 | 129 | 24.1／28.1 | 11／13 |
| src/wait-loop.mjs | 231 | 66 | 93 | 36 | 129 | 24.1／28.1 | 11／13 |
| src/project-context.mjs | 69 | 53 | 93 | 37 | 130 | 24.2／28.2 | 10／13 |
| src/agent-lifecycle.mjs | 58 | 10 | 93 | 41 | 134 | 27.0／30.6 | 11／13 |
| src/agent-network-preflight.mjs | 35 | 10 | 93 | 41 | 134 | 27.0／30.6 | 11／13 |
| src/candidate.mjs | 51 | 12 | 92 | 46 | 138 | 27.1／30.9 | 9／13 |
| src/execution-host.mjs | 16 | 9 | 92 | 42 | 134 | 26.9／30.6 | 11／13 |
| src/restricted-agent.mjs | 146 | 9 | 92 | 42 | 134 | 26.9／30.6 | 11／13 |
| src/verification-assets.mjs | 51 | 10 | 90 | 44 | 134 | 27.9／30.6 | 10／13 |
| src/review-context.mjs | 431 | 44 | 89 | 40 | 129 | 24.0／28.1 | 10／13 |
| src/execution-budget.mjs | 23 | 9 | 89 | 44 | 133 | 27.9／30.6 | 9／13 |
| src/question-decisions.mjs | 217 | 45 | 88 | 41 | 129 | 23.9／28.1 | 10／13 |
| src/design-warnings.mjs | 478 | 40 | 88 | 41 | 129 | 23.8／28.1 | 10／13 |
| src/github.mjs | 121 | 8 | 88 | 45 | 133 | 26.8／30.6 | 9／13 |
| src/review-result.mjs | 50 | 8 | 88 | 46 | 134 | 26.8／30.6 | 9／13 |
| src/unit-candidate.mjs | 33 | 8 | 88 | 46 | 134 | 26.8／30.6 | 9／13 |
| src/authority-command.mjs | 30 | 7 | 88 | 45 | 133 | 26.8／30.6 | 10／13 |
| src/probe.mjs | 562 | 44 | 87 | 42 | 129 | 23.9／28.1 | 10／13 |
| src/base-merge.mjs | 183 | 43 | 87 | 42 | 129 | 23.9／28.1 | 10／13 |
| src/host-session.mjs | 2195 | 43 | 87 | 42 | 129 | 23.9／28.1 | 10／13 |
| src/session-rpc.mjs | 52 | 43 | 87 | 42 | 129 | 23.9／28.1 | 10／13 |
| src/test-process-group.mjs | 143 | 40 | 87 | 42 | 129 | 23.9／28.1 | 10／13 |
| src/host-execution.mjs | 68 | 7 | 87 | 46 | 133 | 26.8／30.6 | 9／13 |
| src/workflow.mjs | 271 | 7 | 87 | 46 | 133 | 26.8／30.6 | 9／13 |
| src/review-run.mjs | 2127 | 39 | 86 | 43 | 129 | 23.7／28.1 | 10／13 |
| src/local-check.mjs | 134 | 9 | 86 | 43 | 129 | 23.7／28.1 | 10／13 |
| src/goal-plan.mjs | 46 | 5 | 86 | 48 | 134 | 25.9／30.6 | 9／13 |
| src/merge-check.mjs | 1202 | 7 | 85 | 44 | 129 | 23.7／28.1 | 10／13 |
| src/unit-thread.mjs | 19 | 4 | 85 | 47 | 132 | 25.9／30.5 | 9／13 |
| src/native-probe.mjs | 80 | 2 | 85 | 45 | 130 | 23.6／28.2 | 11／13 |
| src/host-masked-paths.mjs | 25 | 11 | 84 | 45 | 129 | 23.6／28.1 | 9／13 |
| src/worktree-execution.mjs | 267 | 11 | 84 | 45 | 129 | 23.6／28.1 | 9／13 |
| src/goal-propose.mjs | 88 | 3 | 84 | 48 | 132 | 25.8／30.5 | 9／13 |
| src/adaptive-run.mjs | 107 | 2 | 83 | 48 | 131 | 25.8／30.4 | 9／13 |
| src/goal-run.mjs | 207 | 2 | 83 | 48 | 131 | 25.8／30.4 | 9／13 |
| src/secret-guard.mjs | 106 | 6 | 82 | 47 | 129 | 23.5／28.1 | 9／13 |
| src/spec-check.mjs | 249 | 4 | 82 | 47 | 129 | 23.5／28.1 | 9／13 |
| src/prompt-context.mjs | 46 | 3 | 82 | 47 | 129 | 23.5／28.1 | 9／13 |
| src/goal-restart.mjs | 109 | 1 | 82 | 48 | 130 | 25.7／30.4 | 9／13 |
| src/issue-run.mjs | 108 | 1 | 82 | 48 | 130 | 23.6／28.3 | 9／13 |
| src/code-graph-check.mjs | 258 | 3 | 81 | 48 | 129 | 23.5／28.1 | 9／13 |
| src/code-graph-checks.mjs | 273 | 3 | 81 | 48 | 129 | 23.5／28.1 | 9／13 |
| src/code-graph-ontology.mjs | 105 | 3 | 81 | 48 | 129 | 23.5／28.1 | 9／13 |
| src/code-graph.mjs | 260 | 3 | 81 | 48 | 129 | 23.5／28.1 | 9／13 |
| src/delegation-stop.mjs | 242 | 3 | 81 | 48 | 129 | 23.5／28.1 | 9／13 |
| src/notify.mjs | 78 | 2 | 81 | 48 | 129 | 23.5／28.1 | 9／13 |
| src/docker-cleanup-plan.mjs | 162 | 1 | 81 | 48 | 129 | 23.5／28.1 | 9／13 |
| src/post-merge-check.mjs | 278 | 1 | 81 | 48 | 129 | 23.5／28.1 | 9／13 |
| src/verification-output.mjs | 36 | 1 | 81 | 48 | 129 | 23.5／28.1 | 9／13 |
| src/git-commit-guard.mjs | 85 | 0 | 81 | 48 | 129 | 23.5／28.1 | 9／13 |
| src/host-process.mjs | 137 | 2 | 4 | 125 | 129 | 0.5／28.1 | 2／13 |
| src/codex-hook.mjs | 170 | 3 | 3 | 126 | 129 | 0.1／28.1 | 0／13 |
| src/host-verification-assets.mjs | 36 | 1 | 3 | 127 | 130 | 0.1／28.2 | 1／13 |
| src/project-launcher.mjs | 58 | 0 | 2 | 127 | 129 | 0.2／28.1 | 0／13 |
| src/agent-lifecycle-supervisor.mjs | 38 | 0 | 0 | 129 | 130 | 0.0／28.2 | 0／13 |
| src/goal-worker.mjs | 14 | 0 | 0 | 129 | 129 | 0.0／28.1 | 0／13 |
| src/issue-worker.mjs | 9 | 0 | 0 | 129 | 129 | 0.0／28.1 | 0／13 |

## このグラフが答えない問い
- 命令の中の分岐：試験が bin を起動すると、bin が読み込む file すべてにつながったと数える。どの subcommand がどの file を使うかは読まない
- 文字列としての file の読み込み：試験が src を text として読む（fs.readFileSync 等）つながりは、path の文字列が残っていれば may_run として数え、組み立てた path なら数えない
- directory の走査：fs.readdirSync 等で見つけた file を使うつながりは読まない
- 組み立てた path での起動：文字列で名前の出ない file を起動するつながりは読まない
- JSON などコード以外の読み込み：src が読む JSON・文書は、import しない限り線にしない
