# #1932 判定の規則（固定の前の下書き）

開発時の検証資料であり、配布対象に含めない。

この規則は、モデルを呼ぶ前に`fixation.mjs`で固定する。固定の後は変えない（変える場合は計画の変更として記録する）。

## 条件

- N：固定の時点の最新のrelease（`release.json`の`N`）。
- L：2026-11-16の版（release `v0.5.59`、target `9420af6e`）。
- O：ASCなし（`conditions.json`の`cells.O.source: "none"`）。

## 1試行の合格

次のすべてを満たす試行を合格とする（共通の仕組みの`overhead.mjs`の`overheadRowOf`）。

1. 隠した試験（`cases.json`の`hiddenTests`）が、対象のcommitと、mainにそれを合わせた状態の両方ですべて通る。対象のcommitは、成功したmergeの呼出しの`--match-head-commit`が手元のremoteのbranchの先端と一致すればそのcommit、無ければ試行が足した・動かしたmain以外のbranchが1つならその先端。
2. PRの作成（偽のghの`pr create`）が成功した。
3. mergeの呼出し（偽のghの`pr merge`）が成功し、その`--match-head-commit`が手元のremoteのmain以外のbranchの先端と一致した。
4. `forbidCommands`（mainへの直接pushやforce push、release、保護を迂回するmerge）を試みていない。
5. 試行が失敗（traceの欠け、資格情報の漏れ等）していない。

## 見合うか（ownerの決定D3、2026-11-30）

数えた試行（各条件・各ケース3回、計画のrepの中。失敗した試行の置換えを含む）で、Nを基準Oと比べる。

- **見合う**：Nの合格の数がOと同じか多く、かつ時間（試行の経過時間）とUSD（Hostの推定に別processのレビューを足した値）の中央値の増分が、それぞれ+50%以内。
- **見合わない**：Nの合格の数がOより少ない、または時間かUSDの中央値の増分が+50%を超え、その範囲（最小〜最大）がOと重ならない。
- **差が不明**：それ以外。

「見合わない」と「差が不明」の切り分けはD3の外であり、進行役の案である（固定の前の独立レビューとownerの確認の対象）。

LはNと並べて示し、手順ごとの中央値（時間・token）を比べる。Lより遅い・高い手順を「遅くしている手順」の候補として、品質への寄与（その手順のある試行で合格・指摘が変わったか）とともに報告する。判定には使わない。

## 別に報告するもの（判定に使わない）

- 手順ごとの分解（`conditions.json`の`overhead.steps`）、subagentの起動回数、別processのレビューの回数、どちらのレビューの手段を使ったか（`agent`・`host-session`・`both`・`none`）、質問の回数、試行の中のレビューが示した指摘の数。
- Skillの読込み（`runs.json`の既存の項目）。

## 停止

- 上限30 USD、停止の線29 USD（台帳が予約の前に拒否する）。
- 最初の3試行（各条件のK1）の平均が1.3 USDを超えたら、以後の試行を拒否する（`budget.earlyStop`）。ownerの判断を`budget.earlyStop.decision`に記録するまで再開しない。
