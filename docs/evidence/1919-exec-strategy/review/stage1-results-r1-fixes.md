# 段1の結果のレビューr1の指摘と是正

r1の対象は`ef9e2f82`（`host-session claude`、opus、`completed`）。判定は「条件付き」（Medium 6・Low 5）。Reviewerは`--restricted`のためBashを使えず、静的な確認だけ。

| 指摘 | 対応 |
| --- | --- |
| M-1：公開した`probe-R-1.json`が本文と合わない | 実行中に作業中の`probe-check.mjs`へ`Task`の扱いだけを加えた版で作ったことと、各版のsha256を`config/README.md`に書いた。最後の版で3回を照合し直した不合格の項目を`results/probes/recheck.json`に公開した |
| M-2：止めた理由に引いた計画の文が実際と違う | 根拠を(a) `order.mjs`でAのprobeの回が尽きた、(b) 確認の手順「不合格なら本番を始めない」に改め、停止の条件「同じ設定で2回」は文どおりには当たらないと書いた（`README.md`の「9.」、`config/README.md`、`docs/evidence/README.md`の行） |
| M-3：probeの回が尽きていることが無い | 「続けるのに要るもの」の1に書いた。問6の判定の変更は固定の前に独立レビューで確かめることを3に書いた |
| M-4：`probe-check.mjs`の変更の試験・記録 | `toolsMatch`を関数にして試験を足し、`stepMatches`の到達しない分岐を直した（Agentのstepは`Task`の呼出しにも合う）。`81bb83c5`での試験（172件合格）、レビューの前に固定したことを記録した。是正は`fixation.mjs refix`で固定の記録に加えた（試行の予約は無い） |
| M-5：分類器の扱いの記述が言い過ぎ | 計画の変更18の記述を`sandboxRefusal`のstepに限り、`shArgRepo`の原因（分類器が実行中に止めた）を限界として記録した |
| M-6：一覧に1919の行が2つ | 古い行を消した |
| L-1 | `EVAL_PLAN.md`の冒頭を直した |
| L-2 | tokenと時間の出典（非公開の`trace.jsonl`の`result`）と内訳の欄名を書いた |
| L-3 | 問6の答えの行（配布版のCLAUDE.mdの読む契機の文）と、目印の削除の確認は進行役の確認（未公開）と書いた |
| L-4 | A-probe-2の操作の繰返しと、4操作は別の呼出しでsandboxの拒否が出ていることを書いた |
| L-5 | 上限の計算式と、probeの予算ごとの必要な上限（1 USD：30で余裕約0.05、1.5：約31、2：約32）を書き、推奨を32 USDにした |
