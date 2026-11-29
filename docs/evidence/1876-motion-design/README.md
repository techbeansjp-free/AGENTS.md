# モーション設計能力の現状確認とPhase 0の下書き（#1876）

開発時の検証資料であり、配布対象に含めない。通常のASC実行時に読み込ませない。記載のcommitに対する記録で、現行仕様の正本ではない。第三者の画像・動画・コードは含めない（出典URL・版・license・要約だけを記録する）。

**この段階では、モデルの評価（有料の実行）を行っていない。採否は未判定である。** ここにあるのは、現状の確認、語彙カタログの案、媒体別の整理、検証の基準、評価計画の下書き、自作の動作見本だけである。

| file | 内容 |
| --- | --- |
| [CATALOG.md](CATALOG.md) | 動きの語彙カタログ案（「動かさない」を含む）、名称だけでは指定不足になる条件、仕様の最小単位、Motion Tokenの中身の案、媒体別の整理 |
| [VERIFY.md](VERIFY.md) | アクセシビリティ（WCAG 2.2.2・2.3.1・2.3.3、`prefers-reduced-motion`）と性能・状態の検証基準 |
| [EVAL_PLAN.md](EVAL_PLAN.md) | 3層の評価計画の下書き（未固定・未実行） |
| [samples/motion-samples.html](samples/motion-samples.html) | 自作の動作見本（素のHTML/CSSと最小のインラインJS、外部の取得・依存なし）。フレームの計測は未実施 |

## 1. 固定した条件

- 対象：`main` `853aa8ea3e7b45f44e555df830e5fb64c419f1bf`（release `v0.5.139`の後）、package `agent-skill-chain` 0.5.0。
- Host：Claude Code 2.1.323（macOS、Node 20.12.2）。作業はworktree `docs/1876-motion-design`。モデルの呼出しによる評価はしていない。
- 権限：ownerの決定（2026-11-29、Issueのcomment）により、公開資料の読取りだけを行った。取得物は作業者のscratchに置き、取得したコード・scriptは実行していない。外部への送信は無い。
- 媒体：LP、業務画面（Web）、スライド。ネイティブアプリは語彙の媒体差だけを扱い、検証は対象外（実機が無い）。

## 2. 現行ASCのモーション能力の所在

| 所在 | 内容 | 範囲の限界 |
| --- | --- | --- |
| `skills/project-foundation/references/foundation-decisions.md`「トークンと部品」「Accessibility」 | token分類に`motion`を含める。reduced motionを確認項目に含める | 値・語彙・選び方は無い |
| `skills/project-foundation/references/contracts-and-ui.md` | `motion`等の値の直書きの検査、reduced motionを部品と画面で確認 | 同上。動きの要否・時間設計は扱わない |
| `v05/templates/specs/details/17_デザイン/00_デザイントークン.md` | `motion.*`の行（意味・値・差・「動きを減らす設定」） | 空欄の雛形。語彙・値の例は無い |
| `skills/asc/references/implementation.md` | 利用者操作・失敗回復 | モーション専用の記述は無い（本文の検索で`motion`・`animation`の該当なし） |
| 他の配布Skill | — | `skills/`配下で`motion`を含むのは上の2 fileだけ（`grep -ril motion skills/`） |

結論：ASCは「motionをtokenに入れる」「reduced motionを確認する」という下限だけを持ち、語彙・目的・時間設計・媒体差・動きの検証の方法は持たない。登録の有無と読まれるかは別の問題である。#1815の記録では、段階1でASCの本文が2/18、referenceが0/18しか読まれなかった。段階2（v0.5.113）では本文は18/18読まれたが、候補の文を置いたreferenceの読込みは各ケース1/3（`journeys.md`は0/18）にとどまった（[1815-design-judgment/README.md](../1815-design-judgment/README.md)）。ここでの所在の確認は、読まれることの証明ではない。referenceを足すだけの案は、読まれずに未判定になる危険が高い（EVAL_PLANの1・5）。

## 3. #1804のPhase LとMotion Atlasの評価で、行われたこと・行われなかったこと

出典：[1804-design-judgment/README.md](../1804-design-judgment/README.md)（最終更新 `751e672e`）、[EVAL_PLAN.md](../1804-design-judgment/EVAL_PLAN.md)、`harness/score.mjs`。

| 区分 | 内容 |
| --- | --- |
| 実行した | 生成48試行（Sonnet、ui02・ui03・ui08・ui10、4条件×3回）の描画で、`document.getAnimations()`の数と、`reducedMotion: 'reduce'`の文脈で走っているanimationの数を記録した。結果は「全試行で0か、reduced-motionで停止」 |
| Motion Atlasについて実行した | 静的評価だけ（commit `8cff7604`・MIT、73 file・2.3 MB、200作例がCanvas中心、開発依存`@napi-rs/canvas`、書込み・network・秘密の検出の件数）。分類は`reject`（標準配布） |
| Motion Atlasについて実行しなかった | 動的評価（生成への付与）。計画の段階で「代表ケースにモーションが必要なものを含めない」と決めていたため。つまり、効果が無いと測ったのではなく、**測る条件が無かった** |
| Phase Lで測らなかったもの | 動きの目的・中断・反転・連続入力・時間・easing・フレーム落ち・INP。フレーム列や動画の記録は無い |
| 採点器の既知の弱点 | `motionOk`は`prefers-reduced-motion`の記述があれば、動きが止まらなくても合格になる（README記載、未修正） |
| 混同してはいけないこと | Art Direction（D）で「見本の実見」「実画面2案の比較」が環境の都合で行われなかったのは、Dの未実行であり、Motion Atlas固有の未実行ではない |

見直しの条件は#1804に「状態変化の伝達にモーションが必要な受入条件を持つケースが出たとき」とある。本Issueの評価計画は、このケースを作ることから始める。

## 4. 他のIssueとの責務の境界

| Issue | 責務 | 本Issueの扱い |
| --- | --- | --- |
| #1867 | デザイン作成Skill（ペルソナ工程） | 評価を再開・変更しない。統合はその成果を見てから |
| #1874 | 設計知識・決定論的検査（Impeccable調査） | 動きの機械検査の候補（例：layoutを起こすpropertyのanimation）は、そちらの検査の仕組みに渡す候補として記録するだけ |
| #1878 | デザイン領域全体の能力マップ | 全体の責務設計はそちら。本Issueはモーション固有の深掘り |
| #1880 | Motion Tokenの形式（置き場・形式・参照の向き） | 本Issueは中身（語彙・時間・緩急）だけを持ち、#1880の形式に従う。#1880の形式は本時点で未確定（PR無し）なので、[CATALOG.md](CATALOG.md)の値は既存の雛形の`motion.*`の名前で仮に書き、形式の決定後に合わせる |
| #1835・#1852 | 3層評価、良い案同士のLLM比較の不採用 | 評価計画で再利用する |

## 5. 元の投稿の36種類

元の投稿（スライドの動き36種類）の画像・全項目・URLは、Issueの記載のとおり未取得である。本記録の語彙はその転載でも復元でもない。36種類との対応・網羅は確認していない。評価資料に使うかはownerの未決事項である（下の6）。

## 6. ownerの未決事項と推奨

| # | 未決事項 | 推奨 | 理由 |
| --- | --- | --- | --- |
| 1 | 代表媒体・ケース | 業務画面2（保存/エラーの通知、フィルタ更新）、LP 1（段階的開示）、スライド1（要素の登場、静的書出し）、誤発火の確認2（動き不要のフォーム、UI以外の変更） | #1804で欠けた「動きが必要なケース」と、過剰装飾の確認を両方持つ最小の組 |
| 2 | 比較条件 | A：現行ASC、M：Aに[CATALOG.md](CATALOG.md)と[VERIFY.md](VERIFY.md)の要点を、必要時に読むreference 1つとして付与。「動きなし」は条件にせず、層1の基準（動かさない判断が正しいか）で扱う | 動きなしは動きが必要なケースで要求を満たさず、公平な比較にならない |
| 3 | 試行数・採否規則 | 各3回。採否は層1（客観）の非劣化と改善で決め、層3はownerの盲検比較を補助に使う。LLMの順位で良い案同士を決めない | #1835・#1852の決定の維持 |
| 4 | 予算 | 上限40 USD、2段階（下の7）。段階1の結果で段階2に進むかをownerが決める | 再実行の費用が大きい部分を後ろに置く |
| 5 | 元の投稿を評価資料に使うか | 使わない（提供があれば語彙の照合にだけ使う） | 全項目が未取得で、権利も未確認 |
| 6 | 既存Skillの拡張か独立Skillか | 評価の後に決める。仮置きは「`project-foundation`のreferenceへの最小追加」（候補B） | 現行の所在がproject-foundationにあり、常時読込みを増やさない |
| 7 | 配布・品質ゲート | 評価の後。ゲートにはしない | 効果未確認 |
| 8 | Mのreferenceへの到達の手段 | `project-foundation/SKILL.md`の既存の「UI部品とトークン」の案内に、条件付きでreferenceを指す1文（約150 byte以内）を足す。`skills/asc/SKILL.md`の毎回読む部分には足さない | #1815で、referenceを置くだけでは多くの試行で読まれなかった。足すbyteと上限は`evaluation-record`の規則どおりPRに示す |
| 9 | 見本にインラインのJSを使ってよいか | 使ってよい（外部依存なし・自作に限る） | 状態の切替え（保存の成功・失敗、開閉）はJSなしでは示せない |

## 7. 有料の比較の費用の見込み

根拠（いずれもHostの計算値で、課金額ではない）：

- #1804の生成：Sonnetで、画面のケースは1試行0.15〜0.28 USD、ui10のCLIは0.06〜0.07 USD（[gen-runs.json](../1804-design-judgment/results/gen-runs.json)の`costUsd`）。
- #1835の層2の本番：Fableで184回・20.91 USD。1回あたりはP 0.207、F講評 0.158、F採点 0.047、否定の反例 0.029 USD（[1835のREADME](../1835-design-eval-layers/README.md)「費用・時間」）。本番で外した方式Dは、本番前の試行で1回0.832 USD（[1835のEVAL_PLAN](../1835-design-eval-layers/EVAL_PLAN.md)5節）。

| 段階 | 内容 | 呼出し | 見込み |
| --- | --- | --- | --- |
| 1 | 生成（6ケース×2条件×3回）と層1（描画・フレーム列・性能・reduced-motion。モデルを呼ばない） | 36 | 6〜13 USD。画面30試行×0.15〜0.28×1.2〜1.5（動きの実装で出力が増える分）＝5.4〜12.6、CLI 6試行×0.06〜0.07＝0.4 |
| 2 | 層2の校正（動きの劣化版で、評価者がフレーム列の画像から欠陥を識別できるか） | Fable 36（3ケース×（劣化5版＋陰性対照1）×2回）。Codexも同数 | 11〜23 USD（Fable分）。36回×Pの1回0.207 USD×1.5〜3（フレーム列は1件に複数の画像を渡すため）。Codexは費用の報告が無く、tokenと時間で別枠 |
| 3 | 層3（ownerの盲検比較） | 0 | owner 30〜60分 |
| 計 | | | 17〜36 USD。上限は40 USDを推奨 |

見込みは過去の実績からの推定で、動きを含む生成の実測は無い。段階1の最初の数試行の実測で見直す。

## 8. 検証の記録

- 実行した：上記の現物の読取り、`grep`による所在の確認、公開資料の読取り（[CATALOG.md](CATALOG.md)の出典）、`node bin/asc-v05.mjs start`。
- 実行しなかった：モデルの評価、ブラウザーでの描画・フレームの計測（見本を含む）、スライドの書出し。いずれも未検証で、合格としない。
- 取得できなかった：Apple HIG Motion・Material 3の解説ページ（scriptで描画される頁で、本文を取得できなかった）。Material 3の値は、公開repositoryのtoken定義の読取りで代えた。Apple HIGの内容は本記録の根拠に使っていない。
