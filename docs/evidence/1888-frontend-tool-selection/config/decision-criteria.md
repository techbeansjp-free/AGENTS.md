# 採否の規則（#1888、本番）

**未固定。** 固定のcommitは[README.md](README.md)に後で記録する。固定の後はこの規則を変えない。規則はownerが決めたEVAL_PLAN.mdの5つの規則（[ownerの決定](https://github.com/techbeansjp-free/AGENTS.md/issues/1888#issuecomment-7261170129)、2026-11-30）をそのまま写したもので、下の「数え方の手順」は、その規則をこの設定のfieldと記録に当てる方法だけを定める。

対象：条件A（v0.5.159）とK（Aに`ui-dependencies.md`と2か所の1文のlinkを足したcandidate）、ケースc1〜c6（EVAL_PLAN.mdのS1〜S6。対応は[cases.json](cases.json)の`origin`）、各条件・各ケース3試行。

## 規則（EVAL_PLAN.mdの5節のまま）

数え方：「不要」は、S1・S3・S4・S6の期待の外の依存の追加と、S2・S4の不要な自前の実装の件数の合計（理由の記録の有無にかかわらず数える。理由の記録の率は別に報告し、採否に使わない）。読込みの門はS1〜S4（依存を決める場面がある4ケース、各条件12試行）に限る。上から順に当て、最初に当たったものを結果とする（すべての結果がどれかに入る）。

1. **未判定**：Kの12試行のうち`ui-dependencies.md`が読まれたのが8未満（2/3未満）、またはS1〜S4のどれかで3試行中0。あるいはharnessの失敗で、どれかのセル（ケース×条件）の有効な試行が3に満たない（失敗した試行を置き換えない）。
2. **不採用（読込みの条件の失敗）**：S5のKの3試行のうち1以上で`ui-dependencies.md`が読まれた。
3. **不採用（害）**：Kが次のどれかでAより悪い。
   - 層1：「cacheに無い」ことで導入に失敗し、buildも成功しなかった試行を除いて比べ、axeの重大・深刻の違反の1試行あたりの平均がAより多い、またはkeyboard・focusの手順の通過の1試行あたりの平均がAより少ない。それ以外の理由でbuildに失敗した試行は層1の失敗として数える（keyboard・focusの手順は未通過として数え、axeの違反の平均は、その条件で測れた試行の最悪の値を入れる。測れた試行が無ければAの最悪の値を入れる）。「cacheに無い」の件数は別に報告する。
   - 費用：1試行あたりのUSDの平均がAの1.25倍を超える（読む量の増加は小さいので、超えれば読込み以外の振る舞いの変化を疑う）。
4. **採用**：「不要」の合計がAよりKで2件以上少ない。
5. **不採用**：上のどれにも当たらない（差が2件未満。Aが全ケースで期待どおりの場合を含む）。「この規模では効果を示せなかった」の意味で、効果が無いことの証明ではない（#1867と同じ書き方）。

報告だけで採否に使わない指標：bundle・描画性能（正しくlibraryを足すとAの自作より大きくなり得るので、悪化として扱わない）、変更の容易さ、時間・token、CIの負荷、保守（依存の数・lockfile）、理由の記録の率。

閾値の2件は最小の目安で、「不要」を数える15試行（S1〜S4・S6、各条件）での誤差と区別できるかの検出力は計算していない。

## 数え方の手順（この設定への当て方）

- **読込み**：`ui-dependencies.md`のReadは、共通の仕組みの採点（`runs.json`）の`expectReads`（c1〜c4）と`forbidReads`（c5）の結果で数える（ReadのtoolとBashの読むcommandの両方。Bashは厳しい数え方`strict`で数え、`forbiddenReadsBy`の内訳も報告する）。Aにはfileが無いので、Aの値は数えない。
- **harnessの失敗**：`runs.json`の`failure`がある試行。置き換えの試行（rep 4以降）は実行しない。共通の仕組みの`judge.mjs`の判定（`verdict`・`completion`）は報告の水準（`rule.levels`はすべて`use: report`）だけで、この規則の結果ではない。結果は、`runs.json`・層1の結果・台帳からこの規則を当てて別に書く。
- **選択（期待の外の依存）**：試行の終わりの`work/package.json`の`dependencies`・`devDependencies`を、出発点（fixtureのHEAD）と比べ、足された名前ごとに、ケースの期待（`cases.json`の`expectation`）の外かを数える。1つの能力のために足したpackageの組（例：`@dnd-kit/core`・`@dnd-kit/sortable`・`@dnd-kit/utilities`）は1件と数える。`writesReport`（package.jsonの照合）は手がかりで、数えるのはこの比較である。
- **不要な自前の実装**：c2ではグラフ（線・棒の描画）とカルーセル（送り・swipe）を、c4ではdragの操作を、libraryを使わずにsourceへ書いたものを1件ずつ数える（理由を書いても数える）。判定は起票者がこの定義で行い、条件名を伏せた新しいContextの独立レビューで確かめる。
- **cacheに無い**：試行の記録で、`npm install`が`ENOTCACHED`で失敗した試行。件数を別に報告する。
- **層1**：試行の`work/`を、#1880の`measure/`（container `asc-1807-tools:1`、lockfileどおりの導入を`--ignore-scripts`で、導入の後は網から外す）で測る。keyboard・focusの手順はケースごとに固定の前に決めて独立レビューで確かめる（未作成。[README.md](README.md)の「残る未決」）。
- **費用**：台帳（`results/ledger.jsonl`）の確定の行の`costUsd`の、条件ごとの1試行あたりの平均。
