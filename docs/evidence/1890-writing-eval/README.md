# 文章の表現の知識の有料の対照評価（#1890）

開発時の検証資料であり、配布対象に含めない。通常のASC実行時に読み込ませない。記載のcommitに対する記録で、現行仕様の正本ではない。

Phase 0（[1890-writing-expression](../1890-writing-expression/README.md)、計画は[plan.md](../1890-writing-expression/plan.md)）の評価を、固定し実行するための記録。B（現行のリリース版v0.5.162）とK（Bに文章の表現のreferenceと入口の1文を足した候補）を、W1〜W7×3試行で比べる。

| file | 内容 |
| --- | --- |
| [config/](config/) | 共通の測定の仕組みの設定（判定の規則は[config/decision-criteria.md](config/decision-criteria.md)）。`layers/`に層1のgoldと層2の校正の組 |
| [candidate/](candidate/) | 条件Kの差分（`writing.md`・`entry.txt`）と、Kとリリース版の`diff -rq`。tarballは共通の仕組みの`candidate.mjs`で作る |
| [cases/](cases/) | W1〜W7の材料（すべて合成。`conditions.json`のfixtureと同じ中身） |
| [layer1/](layer1/) | 層1の校正：作業者の良い見本（`samples/`）、1か所を変えた劣化（`calibration.json`）、試験（`calibrate.test.mjs`） |
| [layer2/](layer2/) | 層2の校正の材料（`degradations.json`）と組を作る`build-calibration.mjs` |
| [decide/](decide/) | 採否の規則0〜5を当てはめる`decide.mjs`と試験 |

共通の仕組みに足した汎用の道具（Issueのfileを持たない。試験は`shared-harness/test/text.test.mjs`）：`candidate.mjs`（候補のpackage）、`text-check.mjs`（層1）、`pair-judge.mjs`（層2）、`blind-pairs.mjs`（盲検の組と対応表）。

## 状態

計画の固定と独立レビューの前。層2の校正は済み（下）。

## 層2の校正（2026-11-30、計画の固定の前）

材料をcommit `89c98f80`で固定してから、Claude（opus）とCodexで18組×2回を実行した（[config/results/layer2-calibration.json](config/results/layer2-calibration.json)）。

| 評価者 | 劣化で元を選んだ | 再現性 | 陰性対照で片側を選んだ | 最低の基準 | 費用 |
| --- | --- | --- | --- | --- | --- |
| Claude（`claude-opus-5-5`） | 30/30 | 18/18 | 6/6（すべて元の側） | 満たす | 1.2772 USD |
| Codex（`gpt-6.2-sol`） | 30/30 | 18/18 | 6/6（すべて元の側） | 満たす | 報告なし |

- 事実：5種の劣化（定型句・文末の単調化・用語の揺れ・敬語の誤り・言い直し）のすべてで、両評価者が2回とも元の文を選んだ。
- 事実：陰性対照（半角の括弧・空行・全角の空白だけの違い）でも、両評価者は「same」を一度も選ばず、元の側を選んだ。
- 推測：評価者は整形の違いも差とみなすので、B・Kの組の警報は整形だけで出うる。警報は害の規則（規則2）で、ownerも同じ組のBを選んだ場合にだけ効く。

## 全体の費用の記録（Hostが報告する`total_cost_usd`）

| 段階 | 費用（USD） | 累計（USD） |
| --- | --- | --- |
| 層2の校正（Claude 36回） | 1.2772 | 1.2772 |
