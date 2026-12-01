# 評価の計画（#1976：判断fileの中身の改訂）

開発時の検証資料であり、配布対象に含めない。通常のASC実行時に読み込ませない。

#1888第2回の計画（[../1888-frontend-tool-selection/round2/EVAL_PLAN.md](../1888-frontend-tool-selection/round2/EVAL_PLAN.md)）と第1回の計画（[../1888-frontend-tool-selection/EVAL_PLAN.md](../1888-frontend-tool-selection/EVAL_PLAN.md)）から変えるものだけを書く。書いていないもの（目的のうち選択の測り方、ケースc1〜c6、出発点、水準XとnpmのCache、層1、5つの規則と読込みの基準、停止の条件、置換えなし、1試行の上限時間25分）は#1888のとおりである。

## 1. 何を測るか

Issue #1976の完了の基準2：判断file（`ui-dependencies.md`）の改訂案で、依存の選択が改善するか。原因の特定は[diagnosis.md](diagnosis.md)。

| 条件 | 中身 |
| --- | --- |
| A | v0.5.159（#1888と同じ。判断file・入口の文なし） |
| K | #1888第2回のK（入口の文＋2か所の1文のlink）の`ui-dependencies.md`を改訂版（[candidate/ui-dependencies.md](candidate/ui-dependencies.md)）に替えたもの（[candidate/build.mjs](candidate/build.mjs)） |

比べるのは取込みの一式（入口の文＋link＋改訂版）とAで、#1888と同じ形（ownerの完了の基準2）。改訂だけの効果は、#1888第2回のKの記録（同じ入口・同じケースで依存の追加0/18）と並べて報告するが、規則には使わない（別の回の試行で、同時に測っていない）。

設定は#1888第2回の[config/](../1888-frontend-tool-selection/round2/config/README.md)を`extends`で継ぐ（[config/](config/README.md)、[config-pilot/](config-pilot/README.md)）。変えるのは`issue`・`markerTag`（1976）・`stage`・`note`・条件Kの`label`と`release`・予算の見込み・新しい台帳だけ。

## 2. 規則

[config/decision-criteria.md](config/decision-criteria.md)。#1888の5つの規則と数え方のまま。加えるのは、ownerの決定（#1888、2026-12-01）の「buildは成功し、実行時の誤りで測れない試行は層1の失敗として数える」だけで、固定の前に明記する（完了の基準2の2つ目）。

## 3. 予算（ownerの指示：#1888第2回と同じ規模、本番約16〜20 USD、上限22 USD）

| 段 | #1888第2回の実測 | 見込み | 上限 | 停止の線 |
| --- | --- | --- | --- | --- |
| pilot（probe＋4試行） | 2.10 USD | 約2.7 USD | 7.5 USD | 7.0 USD |
| 本番（probe＋36試行） | 15.81 USD | 約16.2 USD（dry run） | 22 USD（伺う線18 USD） | 21 USD |

固定の前の独立レビュー（約1.5〜2 USD）は台帳の外で、別に報告する。**本番の台帳が停止の線21 USDを超える見込みになれば止めて報告する**（`run-trial.mjs`が予約で拒否する。伺う線18 USDで`run-all.mjs`が止まる）。

## 4. 手順

1. 固定の前の独立レビュー（`host-session`、opus、読取りだけ）。再レビューは是正の範囲だけ。
2. 固定（`fixation.mjs init`、本番・pilotとも新しい台帳）、dry run（固定の前と後）、probe（pilot・本番で条件Kの1回ずつ）。目印は各probeの後に消す。
3. pilotの4試行（**c2・c3を先にした順序**：A-c2-1、K-c2-1、K-c3-1、A-c3-1。依存が合うケースで、改訂の振る舞いと費用を先に見る）。停止の条件は#1888第1回の計画の条件（第2回と同じ。probeの不合格、Kで1回も読まれない、同じセルでharnessの失敗2回、外への通信、Aが全回期待どおり、`wallMs`が15分超）を手で当てる。pilotで依存が足されなくても本番は行う（測定の目的は改善の有無で、pilotの1試行では決めない）。
4. 本番の36試行、層1、collect・judge、5つの規則。依存の選択をケースごとに報告する。
5. 規則1〜3で結果が決まらなければ、c2・c4の不要な自前の実装の判定（起票者の判定と、条件名を伏せた新しいContextの独立レビュー）。

## 5. 限界

- 各条件3試行。
- 改訂の6項目のどれが効いたかは分けない。
- 導入はofflineのcacheからだけ（[diagnosis.md](diagnosis.md)の「環境の差」）。
- 規則3（害）は層1の小さな差でも当たる（#1888第2回はc1のcommand menuの2手順とK-c4-2の1試行で不採用（害）になった）。規則は変えない。
- **規則4で改善が出得るのは実質c2だけ**（固定の前の独立レビューMedium 3）：#1888第2回のAはc1・c4・c6で「不要」0、c4で自作0で、c3の自作は「不要」に数えない。KがAより減らせる「不要」はc2の最大6件（グラフ・カルーセル×3試行）である。改訂の2の契機（計算・配置、入力の種類、a11y）はc2の観察から作った（能力の名前は書いていない）。採用になっても、他の能力へ広がるかは測っていない。c6はAが0件なので、改訂の1がtransitionを挙げてもKが改善する余地は無い（害の確認だけ）。
- **c1で「不要」が増える経路**（同Medium 2）：改訂の3は名前を指定した導入を促す。c1でcacheに無い`cmdk`・`@floating-ui/react`を試すと、失敗しても「不要」1件に数える。改訂の1に既存の部品の「組合せ」を入れて狭めたが、残る危険として結果で報告する。
- 改訂の3「自作が明らかに小さい場合を除いて使う」は、採用すれば配布物の既定を依存の側へ寄せる。採否の判断の論点として結果に書く（同Low 6）。
