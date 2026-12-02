# #1963 段1：P・D・SのA基線（層1だけ）

開発時の評価資料であり、配布対象に含めない。通常のASC実行時に読み込ませない。記載のcommit・版に対する記録で、現行仕様の正本ではない。

Issue：[#1963](https://github.com/techbeansjp-free/AGENTS.md/issues/1963)。ownerの決定：[comment 7328562538](https://github.com/techbeansjp-free/AGENTS.md/issues/1963#issuecomment-7328562538)（2026-12-02）。Phase 0の棚卸しはPR #2010（`docs/evidence/1963-production-capability/README.md`）。

| 所在 | 内容 |
| --- | --- |
| [EVAL_PLAN.md](EVAL_PLAN.md) | 計画（許可の範囲、A基線の定義、fixtureとoracle、事前検証、順序、停止の条件、測定不能の扱い、限界） |
| [config/](config/) | 共通の測定の仕組みの設定と判定の規則（[decision-criteria.md](config/decision-criteria.md)） |
| [oracle/](oracle/) | 層1の道具（`layer1.mjs`・`check.mjs`・`render-d1.mjs`・`r3f-root.mjs`、Manimの検査の原文`check-manim.md`）と事前検証の見本（`samples.json`） |
| [image/](image/) | 評価用image `asc-1963-prod:1`の作り方と、導入した依存の一覧 |

## 状態

計画・設定・層1の道具を、モデルを呼ぶ前に固定した（計画のcommit `5a917971`、共通の仕組みの固定の記録は[config/results/fixation.json](config/results/fixation.json)、[config/README.md](config/README.md)）。層1の事前検証は18/18一致。dry runは合格。

測定（probeと24試行）は未実施。共通の仕組みのprobeの目印のfile（実HOMEとrepositoryに置く乱数のfile）は、`config/results/probe-approval.json`にownerの承認の記録を要る。ownerの決定（comment 7328562538）に目印のfileを名指しする文が無いので、担当は記録を書かずに止めた（進行役への報告）。
