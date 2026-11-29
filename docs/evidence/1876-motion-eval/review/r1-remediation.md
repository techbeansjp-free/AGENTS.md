# 1回目の独立レビューの是正

対象は[r1.md](r1.md)（session `39c0e92e-87e7-44a6-b796-1450183465e4`、対象 `e98d293e`）。

| 指摘 | 是正 |
| --- | --- |
| H1 m05の`noLiteralMotionValues`がreduceの上書きを落とす | `judge.mjs`：`withoutReduceBlocks`で`@media (prefers-reduced-motion: reduce)`の中を除き、`hasLiteralMotion`で1フレーム（16ms）以下の時間と`var()`の中（代替値を含む）を数えない。見本`m05-reduceoverride`（合格） |
| M1 層1の道具が固定されない | `decision-criteria.md`の末尾に`layer1-fixed`の表（sha256）を置き（固定のときに書く）、`run.mjs`の`fixedProblems`が違えば拒否する。decision-criteria.mdは共通の仕組みの固定の対象 |
| M2 数える試行が決まっていない | `run.mjs`：`--runs-json`を必須にし、共通の仕組みの`runs.json`で数える行（`counted`が偽でなく失敗でない）だけを判定する。規則1に「判定した試行が3未満なら未判定」を足した |
| M3 非劣化の幅0と改善の幅2の釣合い | 結論を左右するのでownerに聞く（EVAL_PLAN.mdの「ownerに聞くこと」2）。推奨の幅1で仮置きし、固定は回答の後 |
| M4 動き無効の描画のpage error | `judge.mjs`：m01の`noPageErrors`はmotion・reduceの描画だけ。見本`m01-waapi`（`finished.then`を使う。合格） |
| M5 `reduceNoMotion`の誤判定 | `judge.mjs`：時間×回数が16msを超えるもの（無限を含む）だけを数え、遅延は数えない。`observe.mjs`：要素ごとにidを付け、`jsMotion`は同じ要素が1秒以内に3つ以上の違う値を取るときだけ数える。見本`m03-jsnone`（合格）、`m01-jsmove`（不合格） |
| M6 m06の生成コードの実行 | `run.mjs`：m06の試験は`/out`をmountせず標準出力だけを読み、512MB・2分・1試験20秒（`--test-timeout`） |
| M7 1つのpageの停止で全体が判定不能・古い結果 | `run.mjs`：試行ごとに1つのcontainer（10分で停止し、その試行だけ判定不能）、出力のdirectoryは新規でなければ拒否、dockerの失敗は判定不能、`layer1.json`は`wx`で書く |
| M8 校正の不足・再実行の未了 | 見本を12件足した（`m01-waapi`・`m01-jsmove`・`m02-error`・`m02-change`・`m03-pause`・`m03-external`・`m03-jsnone`・`m04-noback`・`m05-token`・`m05-animate`・`m05-reduceoverride`・`m06-read`）。`check.mjs --installed`で、dry runで導入した利用先の写しの上に見本を置いて37件を再実行した（`layer1/test/calibration.json`） |
| L1 判定不能の扱いの記述 | EVAL_PLAN.mdの0に、規則1に影響しうることと、進行役が決めた理由を正確に書いた |
| L2 file://の制約 | `observe.mjs`：`work/`を`http://trial.local/`として道具が配る（`work/`の外・symlinkは404）。再レビューL-cで`http://localhost/`に変えた |
| L3 `ownTests`が甘い | 2件以上の合格（元の1件＋再発の試験1件以上）と失敗0 |
| L4 `backWorks`が甘い | まとめが見えず論点3が見える状態を要る |
| L5 規則2の文言 | m05の過剰装飾はm05の合格数に含める形に書き直した |
| L6 手順の`--runs-json` | EVAL_PLAN.mdの6の5に書いた（`run.mjs`も必須にした） |
| L7 m05のinlineの動き | `noNewInlineMotion`：HTMLの`style`属性、JSの`.style.transition`・`.style.animation`への代入・`setProperty`を数える |
| L8 道具の失敗が不合格になる | `errorsFree`・`stillAll`：観測の失敗はnull（判定不能） |
| L9 referenceと層1の基準が同じ出典 | EVAL_PLAN.mdの4とdecision-criteria.mdの限界に書いた |
| L10 費用の見直しが1回だけ | EVAL_PLAN.mdの6の4に、各回の終わり（12試行ごと）にも出し直すことを書いた |
| 静止の判定の揺れ（是正中に見つけたもの） | 校正の2回目で`m01-blink`の`stillAfter5s`が合格になった（200msの周期と100ms間隔の画面が揃った）。`observe.mjs`：不等間隔の6枚と、見えている要素の無限のanimationの両方で判定する |
