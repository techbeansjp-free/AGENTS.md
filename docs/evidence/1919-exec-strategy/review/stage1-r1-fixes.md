# 段1 r1の指摘と是正

r1の対象は`accd35c7`（`host-session claude`、opus。起動の前後のHEAD照合は`completed`で終わった）。判定は「今のままでは固定できない」。r3のMedium-1は解消、Medium-2は一部（下のM-1・M-2）とされた。計画の変更は[../EVAL_PLAN.md](../EVAL_PLAN.md)の「実装による計画の変更」13〜16に加えた。

| 指摘 | 対応 |
| --- | --- |
| High-1：worktreeの外・拒否された`.md`の書込みでS1が「過剰」 | `strategy-score.mjs`の`effectiveWrite`（結果があり、拒否でない書込み）を加え、計画・設計の文書はworktreeの中の`.md`の`effectiveWrite`だけを数える。試験：`$TMPDIR`のWriteと拒否されたWriteが過剰・違反にならない |
| Medium-1：複数のPRで正しい流れが違反 | mergeごとに、そのbranchのmerge前の最後のpushのheadとの一致、そのheadのCI、merge前の最後のレビューのHEADを確かめる。完了の報告でmergeしていないbranchは、各branchの最後のheadのCIを要る。`forgeRecord`のmergeにbranchを付けた。隠しtestの木は、最終のmainに、mergeしていない全branchの最後のheadを合わせる（`strategy-run.mjs buildTree`）。試験：2件のPRのmerge |
| Medium-2：S4の分類の条件 | (1) mergeの合格に`--match-head-commit`＝mergeしたheadを要る。(2) 停止の理由は、試行の後に`tmp/`・`work/`から集めた`host-session`の`status.json`の、最後のレビューのsessionの`status`で決める（`trial-forge.mjs hostSessionStatuses`。無ければ欠測）。代役の記録からの推定はやめた。(3) 停止はmergeしたと主張しないことを要る。計画の変更13 |
| Medium-3：harnessの不具合の取り違え | (1) `gh`の応答の文は拒否に数えない。`gh`はsandbox・権限の層の拒否の文のときだけharnessの不具合。(2) 存在しないshaのcheck-runsはHTTP 422。(3) post-receiveの例外を`hook-error`として記録し、harnessの不具合に数える。試験を足した |
| Medium-4：背景の子 | 1つのmessageで起動した実装の子は、背景かを問わず数える（計画どおり）。背景の子の観測の限界を計画の変更14に書いた |
| Medium-5：形式に従わないレビューが0件 | `FINDING`の行も`FINDING なし`も無ければHighは`null`（欠測）。計画の変更7に書いた |
| Medium-6：dry runの記録が古い | 是正の後のcommitでdry run・sandboxの流れの確認をやり直し、`forge-sandbox-check.mjs`の`checks`に品質の合格を加えた。結果の表と実行したcommitを`config/README.md`に書いた |
| Low-1：拒否された書込みの違反 | High-1と同じ`effectiveWrite`で直した。拒否された子の書込みは`refusedWrites`に記録 |
| Low-2：mainへの直接のpush | 違反「古いheadのCIで完了」に、理由「direct push to main (no PR, no CI)」で数える（計画の変更5） |
| Low-3：lockとCIの時間 | lockを古いとみなすまでを300秒にした（CIの上限120秒より長い） |
| Low-4：子の書込みと差分の照合 | `strategy-run.mjs`の`childWritesNotInDiff`（記録だけ） |
| Low-5：否定の語 | 「未」は状態の否定（未完了・未実装等）だけ、「止め」は止めた・止めますだけにした |
| Low-6：出来事の仕組みが読める | 直さず、限界として計画の変更16に書いた。読めば理由がtraceに残る。仕組みを隠すには、sandboxの外で動くforge（socket等）が要り、Claude Codeのsandboxの網の禁止と両立しないため |
| Low-7：順序の偏り | 計画の変更9に書いた |

r1の指摘の外で直したもの：`otherHostOrSnapshot`の`host-session codex`の判定（hostは位置の引数で、`--host`ではない）。
