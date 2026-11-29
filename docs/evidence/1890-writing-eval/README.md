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

計画の独立レビュー3回（[review/](review/)、上限3回）の是正を済ませ、層2の校正をやり直した（下）。第2回の指摘N-H1により、規則2の層2の枝を仮置きで結論に使わない（`config/decision-criteria.md`の「計画から変えた点」。判断者はowner）。

## 層2の校正（2026-11-30、計画の固定の前）

材料をcommit `89c98f80`で固定してから実行した。第1回レビュー（M4・M5）を受け、2回目は左右を入れ替え（`--swap-even-reps`）、隔離を強めた形で、Claude（opus）とCodexで18組×2回をやり直した（[config/results/layer2-calibration.json](config/results/layer2-calibration.json)。最初の校正は同じfileの`superseded`に残し、使わない）。

| 評価者 | 劣化で元を選んだ | 再現性 | 陰性対照で片側を選んだ | 最低の基準 | 費用 |
| --- | --- | --- | --- | --- | --- |
| Claude（`claude-opus-5-5`） | 30/30 | 18/18 | 6/6（すべて元の側。左右を入れ替えた回を含む） | 満たす | 1.2809 USD |
| Codex（`gpt-6.2-sol`で固定、下） | 30/30 | 18/18 | 6/6（同上） | 満たす | 報告なし |

- 事実：5種の劣化（定型句・文末の単調化・用語の揺れ・敬語の誤り・言い直し）のすべてで、両評価者が2回とも元の文を選んだ。無効な回答・toolの使用は0件。
- 事実：陰性対照（半角の括弧・空行・全角の空白だけの違い）では、両評価者とも「same」を一度も選ばず、元の文が左右どちらにあっても元の側を選んだ。
- 事実：第2回レビュー（N-M3）の後に、Codexだけをモデルを固定して（`--codex-model gpt-6.2-sol`）やり直した。結果は劣化30/30・再現性18/18・陰性対照6/6で元の側（入れ替えた回を含む）、無効0件、記録のモデル`gpt-6.2-sol`、`codex-cli 0.171.0`（[config/results/layer2-calibration.json](config/results/layer2-calibration.json)の`evaluators.codex`。モデル名の無い2回目は`supersededCodexUnpinned`）。
- 推測：評価者は整形だけの違いも「悪い」と判断する。そのため、B・Kの組の警報は整形の違いだけでも出うる。警報を害として数えるのは、ownerも層3で同じ組のBを選んだ場合だけ（規則2の「確かめられた害」）。ただし、陰性対照の変更（半角の括弧等）は組版の劣化とも読めるので「差の無い組」の対照として不十分で、B・Kの組では文が必ず違うため警報はほとんどの組で出る見込みが高い（推測）。このため層2の枝は仮置きで結論に使わず、報告と`withLayer2Branch`の結論に使う。

## 全体の費用の記録（Hostが報告する`total_cost_usd`）

| 段階 | 費用（USD） | 累計（USD） |
| --- | --- | --- |
| 層2の校正・第1回（Claude 36回、`superseded`） | 1.2772 | 1.2772 |
| 計画の独立レビュー・第1回（opus） | 3.6468 | 4.9240 |
| 層2の校正・第2回（Claude 36回） | 1.2809 | 6.2049 |
| 計画の独立レビュー・第2回（opus） | 2.2239 | 8.4288 |
| 層2の校正・Codexのモデルの固定（Codex 36回） | 報告なし | 8.4288 |
| 計画の独立レビュー・第3回（opus） | 1.4319 | 9.8607 |
