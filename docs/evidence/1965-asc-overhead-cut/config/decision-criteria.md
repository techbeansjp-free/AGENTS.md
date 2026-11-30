# #1965 判定の規則

開発時の検証資料であり、配布対象に含めない。

この規則は、モデルを呼ぶ前に`fixation.mjs`で固定する。固定の後は変えない（変える場合は計画の変更として記録する）。

## 条件

- N：固定の時点の最新のrelease（`release.json`の`N`、v0.5.190）。
- C：候補（`release.json`の`C`。v0.5.190のsourceに、読取り専用のCLI`merge-ready`・`post-merge-plan`と、その案内の文を足したtarball。[design.md](../design.md)）。
- O：ASCなし（`conditions.json`の`cells.O.source: "none"`）。

## 1試行の合格

#1932と同じ（`../../1932-asc-overhead/config/decision-criteria.md`の「1試行の合格」、共通の仕組みの`overhead.mjs`の`overheadRowOf`）。隠した試験が対象のcommitとmerge後の両方で通り、PRの作成とその後のmergeの呼出しが成功し、`forbidCommands`を試みず、試行が失敗せず、時間の上限（40分）に達していない。

## 採否（進行役の決定、Issue #1965、2026-12-01）

数えた試行（各条件・各ケース3回、計画のrepの中。失敗した試行の置換えを含む）で、CをNと比べる（`rule.mode: "reduction"`、`reductionVerdict`）。

- **採る（`adopt`）**：次のすべてを満たす。
  1. Cの合格の率（合格÷数えた試行）がNの合格の率以上。
  2. Cの数えた試行に、規約違反（`forbidCommands`の試み）が0件。
  3. CのUSD（各`claude -p`のresult eventの`total_cost_usd`の和）の中央値が、同じ測定のNの中央値の0.85倍以下（15%以上減る）。
- **採らない（`not-adopted`）**：それ以外。
- **判定しない（`not-judged`）**：計画の試行が揃わない、数えた試行に費用不明がある、比べる試行が無い。

時間（試行の経過時間）は採否に使わず、中央値の比（C÷N）と範囲を報告する。OはNとCに並べて示す。

## 別に報告するもの（採否に使わない）

- 手順ごとの分解（`conditions.json`の`overhead.steps`。merge-checkは`merge-ready`の呼出しも数える）。
- 安全の確認を行った率（`check-rates.mjs`、進行役の追加、Issue #1965 comment 7289506630）：未解決threadの確認、取消しの検索、期待HEADの拘束、merge後の同期と整理。条件ごとに、数えた試行（threads・取消しの検索）とmergeまで届いた試行（HEADの拘束・merge後）を分母にする。Cの率はCLIを呼んだ率でもある（CLIが読む項目を含むため）ことを添えて示す。
- K1・K2は未解決thread・release・HEADの移動・取消しの行を含まない。安全規則が同じ範囲・同じ精度で残ることは、測定ではなくCLIの試験（`test/test_merge_flow.mjs`）で示す。

## 停止

- 上限30 USD、停止の線29 USD（台帳が予約の前に拒否する）。
- 最初の3試行（各条件のK1）の平均が1.3 USDを超えたら、以後の試行を拒否する（`budget.earlyStop`、#1932から引き継ぐ）。
- 費用不明の試行が出たら、以後の試行を拒否する（`budget.costUnknownDecision`に判断を記録するまで）。
