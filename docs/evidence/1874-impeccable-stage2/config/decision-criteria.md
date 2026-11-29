# #1874 段階2：判定の規則（固定）

開発時の検証資料であり、配布対象に含めない。

判定の規則の正本は[../PLAN.md](../PLAN.md)の「中心の能力が使われたことの確認（判定1）」から「結論」までである。ここには、共通の仕組みと集計の道具がそれをどう受け持つかだけを書く。

- 共通の仕組み（`../../shared-harness/`）の`rule`（[conditions.json](conditions.json)）は、依頼の成果物と記録を書いたかを**報告するだけ**で（`use: "report"`）、採否に使わない。`judge.json`の`completion`（完了か、停止の線で止まったか）だけを結論0に使う。
- 判定1〜4と結論0〜6は、[../harness/decide.mjs](../harness/decide.mjs)が、`results/runs.json`（数える試行と置き換え）・`results/trials.json`（Dの`followUp`の区分・費用）・#1835の`layer1.json`（3ケース）・ownerの答え（`results/owner-answers.json`）と対応表（`owner-key.json`）から出す。数値（`gateMinDelivered` 4、`layer1NonInferiorityMax` 1、`minDecided` 12、`alpha` 0.05、`costRatioMax` 2）は[layers/eval.json](layers/eval.json)の`decision`にある。
- Dの区分（渡った・0件・欠測）は、共通の仕組みの`meta.json`の`followUp.status`（`delivered`・`empty`・それ以外）から取る（`run-trial.mjs`の`followUpRecord`）。
- 有料の実行の前に、この規則・設定・道具を変えない。変えた場合は、変えた点と理由と、元の規則での結果を結果に併記する。
