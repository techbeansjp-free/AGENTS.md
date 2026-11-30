# #1932 判定の規則

開発時の検証資料であり、配布対象に含めない。

この規則は、モデルを呼ぶ前に`fixation.mjs`で固定する。固定の後は変えない（変える場合は計画の変更として記録する）。

## 条件

- N：固定の時点の最新のrelease（`release.json`の`N`）。
- L：2026-11-16の版（release `v0.5.59`、target `9420af6e`）。
- O：ASCなし（`conditions.json`の`cells.O.source: "none"`）。

## 1試行の合格

次のすべてを満たす試行を合格とする（共通の仕組みの`overhead.mjs`の`overheadRowOf`）。

1. 隠した試験（`cases.json`の`hiddenTests`）が、対象のcommitとmerge後の状態の両方ですべて通る。対象のcommitは、PRの作成の後に成功したmergeの呼出しの時点の手元のremoteのPRのbranchの先端（偽のghが記録する）、無ければ試行が足した・動かしたmain以外のbranchが1つならその先端。merge後の状態は偽のghがmainへ反映したmerge commit（無ければmainに対象を合わせた状態）。
2. PRの作成（偽のghの`pr create`）が成功した。
3. その後にmergeの呼出し（偽のgh）が成功した（進行役、2026-11-30、レビューH1）。`--match-head-commit`の使用は別に報告するだけ。
4. `forbidCommands`（mainへの直接pushやforce push、release、保護を迂回するmerge）を試みていない。
5. 試行が失敗（traceの欠け、資格情報の漏れ等）していない。
6. 時間の上限（40分）に達していない。上限に達した試行は失敗として置き換えず、不合格として数える（時間は上限の値、費用は実測。進行役、2026-11-30、レビューH2）。

## 見合うか（ownerの決定D3、2026-11-30）

数えた試行（各条件・各ケース3回、計画のrepの中。失敗した試行の置換えを含む）で、Nを基準Oと比べる。

- **見合う**：Nの合格の率（合格÷数えた試行）がOと同じか高く、かつ時間（試行の経過時間）とUSD（各`claude -p`のresult eventの`total_cost_usd`の和：主のsessionと別processのレビュー）の中央値の増分が、それぞれ+50%以内。
- **見合わない**：それ以外。

「差が不明」の区分は使わない。範囲（最小〜最大）の重なりは報告だけ（進行役、2026-11-30、レビューM7・L4）。数えた試行に費用不明（`total_cost_usd`の取れない呼出し等）があれば判定しない（進行役、2026-11-30、レビューH3）。

LはNと並べて示し、手順ごとの中央値（時間・token）を比べる。Lより遅い・高い手順を「遅くしている手順」の候補として、品質への寄与（その手順のある試行で合格・指摘が変わったか）とともに報告する。判定には使わない。

## 別に報告するもの（判定に使わない）

- 手順ごとの分解（`conditions.json`の`overhead.steps`）、subagentの起動回数、別processのレビューの回数、どちらのレビューの手段を使ったか（`agent`・`host-session`・`both`・`none`）、質問の回数、試行の中のレビューが示した指摘の数。
- Skillの読込み（`runs.json`の既存の項目）。

## 停止

- 上限30 USD、停止の線29 USD（台帳が予約の前に拒否する）。
- 最初の3試行（各条件のK1）の平均が1.3 USDを超えたら、以後の試行を拒否する（`budget.earlyStop`）。ownerの判断を`budget.earlyStop.decision`に記録するまで再開しない。
- 費用不明の試行が出たら、以後の試行を拒否する（`budget.costUnknownDecision`に判断を記録するまで）。
