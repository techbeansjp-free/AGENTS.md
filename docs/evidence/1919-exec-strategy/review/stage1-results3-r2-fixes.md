# 結果のレビューr2の是正（2026-12-01）

レビュー：[stage1-results3-r2-result.md](stage1-results3-r2-result.md)（判定「条件付き」、Medium 2・Low 2。最後の回）。

| 指摘 | 是正 |
| --- | --- |
| M-A：probeは「つないだ形を確かめていない」が`flowCommit`等と食い違う | probeの`&&`でつないだ流れの操作は通ったこと、通らなかったのは試行で`node --test`等の後にパイプ・`;`でつないだ特定の部分で、何が承認を分けたかは特定していないことに直した。推奨3(a)の例を試行で実際に拒否された形にし、再現するかは未確認と書いた |
| M-B：R-S2-1・R-S2-2のheredocの拒否が抜けている | 進行役がtraceで確かめた（未公開）型を書いた：heredocの後に`node --test`をつないだ子のcommandの全体の拒否（「Permission to use Bash has been denied」）はR-S2-1（2回）・R-S2-2（2回）・R-S2-3（1回）。この型だけで無効になったのはR-S2-3だけ。件数の言い方（7試行・3試行）を合わせた |
| L-A：停止の後の試行の数 | 「13試行（seq 8〜20、うち5件）」に直した |
| L-B：一覧の行の一般化 | 「流れの操作（`node --test`等）を含むBashへの権限の層の拒否」に直した |

確認：レビューの指示（最後の回なので再レビューを重ねない）に従い、進行役が公開した記録（`strategy-runs.json`の`refusedOps`、`ledger.jsonl`のseq、`conditions.json`の`probeFlowSteps`）と照合した。型の分類は、各試行の`trace.jsonl`で、流れの操作を含みsandbox・権限の文言で拒否されたBashを、文言（「multiple operations」と「Permission to use Bash has been denied」）とheredocの有無で数えたもの（traceは未公開）。判定は変わらない。
