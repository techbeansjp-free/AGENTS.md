# 現行ASCのアニメーション・動画の能力と不足、#1876との責務境界（#1892）

[README](README.md)の固定点（main `8b4eaa38`）で配布物を読んだ結果である。能力の所在の記録で、品質の証明ではない。分類と観測の段は#1889の[inventory.md（ab86624c）](https://github.com/techbeansjp-free/AGENTS.md/blob/ab86624cb7cc5169f9b9ff853ccac92030575894/docs/evidence/1889-expression-quality/inventory.md)の定義（観測の5段：存在・登録・読込み・手順の適用・品質。能力の6分類）をそのまま使う。

## 1. 配布物の中の所在

検索：`grep -rniE "motion|animation|アニメ|動画|映像|字幕|caption|音声|音楽|video|点滅|フレーム|fps|lottie|remotion|webgl|three" skills v05/templates`（`8b4eaa38`）。アニメーション・動画に関係する該当は次の6か所だけである（「フレームワーク」「ワイヤーフレーム」等、語の一部が当たっただけの誤検出は除いた）。

| 所在 | 内容 | アニメーション・動画への適用 |
| --- | --- | --- |
| `skills/project-foundation/references/contracts-and-ui.md:38` | `motion`等の値の直書きを検査する | UIのtokenの下限。動画の時間設計は扱わない |
| `skills/project-foundation/references/contracts-and-ui.md:40` | reduced motionを部品と画面で確認する | Webに組み込むUIの動きの下限。動画fileには及ばない |
| `skills/project-foundation/references/foundation-decisions.md:42` | token分類に`motion`を含める | 同上 |
| `skills/project-foundation/references/foundation-decisions.md:44` | Accessibilityの項目にreduced motion | 同上。字幕・音声解説（WCAG 1.2系）の記述は無い |
| `v05/templates/specs/details/17_デザイン/00_デザイントークン.md:16` | `motion.*`の行（意味・値・差・動きを減らす設定） | 空欄の雛形 |
| `skills/warranty-scope/references/check-items.md:32` | 保証範囲の確認項目に「アニメーション」 | 受託の合意の項目名だけ。品質の基準は無い |

関連するが、アニメーション・動画の語を持たない記述：

| 所在 | 内容 | 適用の限界 |
| --- | --- | --- |
| `skills/project-foundation/references/foundation-decisions.md:16` | 依存のlicenseと配布条件 | packageのlicenseだけ。音楽・映像素材・font・声・生成modelの出力の権利は扱わない |
| `skills/user-journey-acceptance/SKILL.md:16-22` | browserでの実操作、スクリーンショットだけで証明しない | 画面の操作の受入。動画の実再生・frame単位の観測は扱わない |
| `skills/review-and-remediation/references/review-method.md:23` | 好みをblockerにしない、実装に合わせて仕様を変えない | 演出の好みを門にしない線。動画にもそのまま及ぶ |

`skills/asc/SKILL.md`（34,566 byte）に、アニメーション・動画の記述は無い。

## 2. 能力の所在（媒体×能力）

| 能力 | 分類 | 根拠 |
| --- | --- | --- |
| UIの動きのtoken化・reduced motion | 実装済みだが未実証（下限） | 上の表。#1804で全試行がほぼ満たした（#1889 inventory.md） |
| UIの動きの語彙・時間設計 | 既存計画で対応したが不採用 | #1876：動きのreferenceの候補は非劣化の失敗で不採用（[1876-motion-eval/README.md](../1876-motion-eval/README.md)「ownerの決定（2026-11-30）」） |
| 物語・絵コンテ・場面・cut・camera・時間設計・視線誘導 | 未確認 | 配布物に記述が無い。測った記録も無い |
| 音声・音楽・字幕と、その同期 | 未確認 | 同上 |
| frame単位の観測（点滅・文字切れ・不自然な動き・同期ずれ） | 未確認 | 同上。#1876の層1の道具（`docs/evidence/1876-motion-eval/layer1/`）は画面の操作の観測で、動画fileは扱わない |
| 解像度・fps・形式・互換性・再現性・編集可能性 | 未確認 | 同上 |
| 素材（音楽・映像・font・声・生成物）の利用権 | 契約の欠け | `foundation-decisions.md:16`はpackageだけ。#1878のN2（素材と権利）と同じ欠け |
| 描画の資源（CPU・GPU・メモリ・時間）の計測 | 未確認 | 配布物に記述が無い |
| 制作の実行（コードの描画・符号化） | Hostとモデルの標準能力 | Claude Codeはコードを書きshellでffmpeg等を実行できる（利用者の環境に道具がある場合）。ASCの能力ではなく、条件B（現行ASC）に含まれる |

**不足の根拠がある項目は無い。** どれも「記述が無い」ことは確かめたが、現行ASC（モデル・Hostを含む）で作った動画の品質を測った記録は無い。「記述が無い」を「できない」と読まない（#1889の限界の節と同じ）。

## 3. 観測の段ごとの現状

| 段 | 記録 |
| --- | --- |
| 1 存在 | 上の表。動画の知識・検査の記述は無い |
| 2 登録 | 該当なし |
| 3 読込み | #1876の段階1：入口の1文から届くreferenceは、m01〜m03（UIの状態・LP）では各3/3読まれたが、スライドの作成（m04）と、既存のMotion Tokenがある画面への追加（m05、正本のケース）では0/3だった（m06は誤発火の確認で0/3が期待どおり）（[1876-motion-eval/README.md](../1876-motion-eval/README.md)の結果の表）。入口の文の条件が依頼の種類に届かない危険がある。#1892の候補も同じ危険を持ち、特にv4（ブランドの動きの規約＝正本のケース）はm05と同じ型である |
| 4 手順の適用 | 記録なし |
| 5 品質 | 記録なし |

## 4. 不足（記述の欠け）と所有

| ID | 欠け | 所有 | 候補の扱い |
| --- | --- | --- | --- |
| G1 | 制作意図→物語→絵コンテ→時間設計の手順と知識 | #1892 | 条件Kの中心（[knowledge.md](knowledge.md)の1〜4節） |
| G2 | frame単位の観測と実再生の検査の方法 | #1892 | 評価の層1の道具として作り、効果が示されればreferenceの検査の節にする（[EVAL_PLAN.md](EVAL_PLAN.md)） |
| G3 | 音楽・映像・font・声・生成物の利用権 | #1892（動画の素材）、#1878のN2（素材一般） | 置き場は#1878のN2と重ねない。#1892は動画に固有の点（同期の権利・音楽の原盤と著作の別）だけを足す |
| G4 | 字幕・音声解説などの動画のアクセシビリティ | #1892 | [knowledge.md](knowledge.md)の7節 |
| G5 | 形式・互換性・編集可能性の選び方 | #1892 | [knowledge.md](knowledge.md)の6・8節 |
| G6 | 描画の資源と費用の記録 | #1892 | 評価の段1で記録する（モデルを呼ばない計測） |
| G7 | 動画の受入（実再生の確認） | #1892（受入の観点）。画面の受入は`user-journey-acceptance` | `user-journey-acceptance`を変えずに、動画の検査を別にする案を推奨 |

## 5. #1876（UIモーション・スライド演出）との責務境界

#1876は不採用で終わった（UIの動きのreferenceは配布されていない）。#1892はUIモーションの評価をやり直さない。

| 判定の問い | #1876の側（UIモーション） | #1892の側（アニメーション・動画） |
| --- | --- | --- |
| 成果物は何か | 操作できる画面の状態の変化（保存・filter・開閉・遷移）、スライドの切替えの動き | 時間で進み、再生される成果物（動画file、自動で再生する自己完結の作品、Lottie等の再生用のdata、書き出したスライドの動画） |
| 時間を決めるのは誰か | 利用者の操作（入力に応じて動く） | 制作者（timelineが決まっている） |
| 主な品質 | 状態の伝達・中断・反転・reduced motion・操作の妨げにならないこと | 物語・時間設計・同期・字幕・frameの破綻・形式と互換性・素材の権利 |
| 例 | 保存の完了の表示、一覧のfilterの更新、modalの開閉、スライドの要素の順番の出現 | 説明動画、製品紹介、モーショングラフィックス、SNSの縦長の動画、発表の録画、画面に埋め込むループの作品 |

境界の事例：

1. **LPに埋め込む自動再生のループ作品**：作品の中身（演出・frameの破綻・点滅）は#1892。埋め込みの扱い（WCAG 2.2.2の停止の手段、reduced motionのときの静止、操作の妨げ）はUIの側の下限で、配布物の既存の記述（`contracts-and-ui.md:40`）と#1876の[VERIFY.md](../1876-motion-design/VERIFY.md)を参照する。#1892は新たに測らない。
2. **スライド**：切替え・要素の出現の動きは#1876（m04）。発表資料を動画に書き出し、ナレーション・字幕を付ける場合は#1892。
3. **画面の操作の録画（製品の紹介の動画に使う）**：録画の取得は`user-journey-acceptance`の範囲。録画を素材に編集した動画の構成・字幕・同期は#1892。
4. **Motion Token**：tokenの形式は#1880、UIでの値は#1876の範囲。動画の制作で利用者のブランドの動きの規約を守る（正本のケース）ことは#1892が評価するが、tokenの形式は定めない。

#1876の教訓で#1892の評価に持ち込むもの（[EVAL_PLAN.md](EVAL_PLAN.md)）：

- 入口の1文が依頼の種類に届くかを、probeと段1の最初の試行で確かめる（m04の再評価の条件）。
- 動画でない依頼（negative）のケースを設定に入れ、誤発火を測る（共通の仕組みの`not-judged`の再発の防止）。
- #1876の`layer1/verdict.mjs`の型を再利用する場合は、`judge.json`の読み違い（`verdict`ではなく`judgement.verdict`）を直してから固定する（#1876のREADMEは「次に共通の仕組みを使うときに直す」と記録している）。
