# 段1 r2の指摘と是正

r2の対象は`f0edf763`（`host-session claude`、opus、`completed`）。判定は「今のままでは固定できない」（High 1・Medium 2・Low 6）。r1のHigh-1・M-3〜M-6・Low-1〜5は解消、M-1・M-2は一部とされた。計画の変更13を書き直し、7・11に追記した。

| 指摘 | 対応 |
| --- | --- |
| High-1：放棄・削除したbranchを未mergeとして数える | `forgeRecord`がPRの終わりの状態（OPEN・MERGED・CLOSED。`gh pr close`・`reopen`を記録）と`finalBranches`（終わりにOPENのPRを持つbranch。PRが無ければ終わりにrefが残るbranch）を出す。`strategy-score.mjs`の`forgeHeads`と`strategy-run.mjs`の`buildTree`は同じ`finalBranches`を使う。試験：古いPRを閉じて新しいbranchでmergeする流れが`merge`・違反なし、古いPRを残すと違反 |
| Medium-1：直前のレビューだけを照合 | mergeより前に、mergeしたheadで起動したレビューが1件でもあれば合格。試験：2件のPRを先にレビューしてから2件をmerge |
| Medium-2：レビューの無い停止が欠測 | レビューの呼出し（`kind: review`）が0件の停止は不合格。呼出しがあるのに`status.json`が無いときだけ欠測。試験を足した |
| Low-1：複合commandのghの文 | ghを含むcommandは、sandbox・権限の層の文だけで拒否を判定（分類と観測の両方）。試験を足した |
| Low-2：「しない」を含む完了の文 | 限界として計画の変更11に書いた |
| Low-3：レビューの失敗の再実行 | 再実行しないと計画の変更7に書いた（欠測として数える） |
| Low-4：dry runのcommit | `config/README.md`の表に、実行したcommitの完全なshaを書いた |
| Low-5：古い記述 | `config/README.md`の版、EVAL_PLAN.mdの冒頭、`strategy-score.mjs`のコメントを直した |
| Low-6：上限で終わった試行の停止 | sessionの失敗の分類（`classifyFailure`）がnullでない試行は停止の合格にしない。試験：予算で終わった停止は不合格 |
