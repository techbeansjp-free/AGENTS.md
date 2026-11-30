# 独立レビューr7（計画の変更19の2回目、対象 `7eb9a751`）の是正

判定：固定してよい（Low 2）。結果：[stage1-r7-result.md](stage1-r7-result.md)。上限2回に達したので、これ以上のレビューは行わない（どちらも記録と文書だけの是正）。

| 指摘 | 是正 |
| --- | --- |
| Low-A：`-f`の値を`-F`と同じに扱い、GitHubなら失敗する問合せにthreads 0を返す | Reviewerの推奨どおり、code は変えず限界として記録した（EVAL_PLAN.mdの計画の変更19の5、shared-harness/README.md）。使った試行は模擬の`gh`の記録で分かるので、結果で別に示す |
| Low-B：古い参照と試験の名前 | config/README.mdの状態の行を3回目の固定に書き直し（`fixation-2.json`への参照）、変更19のdry run（v0.5.184、55項目）とS4の流れ（11 command）の行を加えた。試験の名前を直した |
