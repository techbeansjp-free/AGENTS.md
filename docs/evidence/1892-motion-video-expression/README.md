# アニメーション・動画の表現品質（#1892 Phase 0）

開発時の検証資料であり、配布対象に含めない。通常のASC実行時に読み込ませない。記載のcommitに対する記録で、現行仕様の正本ではない。第三者の動画・音・画像・コード・本文は含めない（出典・版・license・要約だけを記録する）。

Issue：[#1892](https://github.com/techbeansjp-free/AGENTS.md/issues/1892)。ownerの進め方（2026-11-29のcomment）に従い、有料の実行をしないPhase 0だけを行った。**モデルによる生成・評価はしていない。描画もしていない。** 公開repositoryは読み取っただけで、取得したコード・script・Hookは実行していない。外部への送信も無い。取得物は作業者のscratchに置いた。

## 結論

- **現行ASCは、アニメーション・動画について、UIの動きのtoken化とreduced motionの下限しか持たない。** 物語・絵コンテ・時間設計・音と字幕の同期・frame単位の検査・形式と互換性・素材の利用権の記述は配布物に無い。ただし、どれも「記述が無い」ことを確かめただけで、現行ASCで作った動画を測った記録は無く、不足の根拠がある項目は無い（[inventory.md](inventory.md)）。
- **#1876との境界は「時間を決めるのが利用者の操作か、制作者のtimelineか」で引く。** 操作に応じる画面の動き・スライドの切替えは#1876（不採用で終了）、再生される成果物（動画file・自動再生の作品・書き出したスライドの動画）は#1892。UIモーションの評価はやり直さない（[inventory.md](inventory.md)の5節）。
- **知識を、物語→絵コンテ→時間設計→技法→制作の方式→検査→権利の順に整理した。** 12原則は、事実を伝える要素（数値・手順・UIの再現）では一部を使わない（潰しと伸ばし・予備動作・弧・二次動作・誇張）という媒体別の適用の表にした（[knowledge.md](knowledge.md)）。
- **新しい4候補（Remotion・HyperFrames・mg-styles-15・lottie-web）は、どれも導入しない。** Remotionは独自のsource-availableのlicenseで、従業員4人以上の営利組織にはCompany Licenseが要り、描画の自動化には描画ごとの課金がある。HyperFramesは既定で有効のtelemetryに加え、Skillの本文がagentに利用の記録の送信を指示する。mg-styles-15の品質の主張はAIの審査員の点数だけ。lottie-webは2024-11以降の更新が無く、expressionを`eval`で実行する。どれにも、人の盲検の比較による効果の証拠は見つからなかった（未判定であり、無いとは判定しない）（[candidates.md](candidates.md)）。
- **4候補に共通の制作の型（時刻の純関数で描く→browserでframeごとに撮る→ffmpegで符号化）は、制作基盤を使わずに再現できる。** 評価はこの型を自作の小さい道具で行い、外部の制作基盤・生成AI・外部の音楽を使わない（[EVAL_PLAN.md](EVAL_PLAN.md)）。
- **有料の評価の計画（B：現行ASC、K：知識のreferenceを足したASC）を下書きした。** 5ケース（正例2・害1・正本1・negative 1）×2条件×3試行。層3はownerの実再生の盲検比較で、LLMの順位を証拠にしない。**推奨の上限は60 USD（段0〜1で25 USD、段2で35 USD）、見込みは27.9〜55.6 USD（段1だけなら10.6〜20.8 USD）。** 検出力は低く（真の効果0.75で採用に至る確率は約0.17）、強い効果か害を見つける規模である。**有料の実行は2026-12-02 10:00（JST）より前に始めない。**
- **配布物は変えない。**

## 固定点

| 項目 | 値 |
| --- | --- |
| main | `8b4eaa38d756072b7be150fafbd732dabfb11c59`（作業branch `docs/1892-motion-video-expression`の起点） |
| Host | Claude Code 2.1.323、Node 20.12.2（作業の実行環境。評価の実行ではない） |
| 引用した記録 | #1889 [`docs/evidence/1889-expression-quality/`](../1889-expression-quality/)（共通の用語。`ab86624c`で固定して引用）、#1876 [`1876-motion-design/`](../1876-motion-design/)・[`1876-motion-eval/`](../1876-motion-eval/)、#1891の[candidates.md](https://github.com/techbeansjp-free/AGENTS.md/blob/c9299581aafa3c56eed9dda37c2308bb0bc50b5e/docs/evidence/1891-graphic-expression/candidates.md)・[techniques.md](https://github.com/techbeansjp-free/AGENTS.md/blob/c9299581aafa3c56eed9dda37c2308bb0bc50b5e/docs/evidence/1891-graphic-expression/techniques.md)・[EVAL_PLAN.md](https://github.com/techbeansjp-free/AGENTS.md/blob/c9299581aafa3c56eed9dda37c2308bb0bc50b5e/docs/evidence/1891-graphic-expression/EVAL_PLAN.md)（`c9299581`、PR #1917でmain未反映） |
| 新たに調べたrepository | mg-styles-15 `51703de5`、lottie-web `bede03d2`、hyperframes `8b44c9d2`、remotion `6a07b170`（[candidates.md](candidates.md)の固定点） |
| 評価用image（確かめただけ） | `asc-1807-tools:1`（`sha256:03213dc6…fcb8`）。Chromium・Node 22.12.0はあるが、PATHにffmpegが無く、Playwright同梱のffmpegの符号器はPNGとVP8だけ（H.264・音の符号器なし）。4 core・約12 GB |

## 成果物

| file | 内容 |
| --- | --- |
| [inventory.md](inventory.md) | 現行ASCの能力の所在（file:line）、不足、#1876との責務境界 |
| [knowledge.md](knowledge.md) | 物語・絵コンテ・場面とcut・camera・時間設計・視線誘導、12原則と媒体別の適用、技法の比較、制作の方式と再生の形式、音声・音楽・字幕、frame単位の検査、利用権、解像度・fps・互換性・再現性・編集可能性 |
| [candidates.md](candidates.md) | 新しい4候補の静的な調査と、#1891の共用の調査への動画の観点の差分 |
| [EVAL_PLAN.md](EVAL_PLAN.md) | 有料の比較評価の計画（未固定・未実行）、#1889の下書きからの差分、偶然の振る舞いの計算、費用の上限と停止の条件 |

### 完了の基準との対応

| 基準 | この段の状態 |
| --- | --- |
| 1 #1876との責務境界 | 済（[inventory.md](inventory.md)の5節） |
| 2 ストーリー・絵コンテ・シーン・カット・カメラ・時間設計・視線誘導・音声・字幕 | 済（整理。[knowledge.md](knowledge.md)の1〜3・7節） |
| 3 12原則と媒体ごとの適用条件 | 済（[knowledge.md](knowledge.md)の4節。適用の規則は評価で確かめていない） |
| 4 緩急・間・予備動作・追従・重なり・二次動作・一貫性 | 済（整理。同3節） |
| 5 表現技法の比較 | 済（時間の扱いだけ。静止の画風は#1891。同5節） |
| 6 コード生成・タイムライン編集・既存素材・生成AIの適用条件 | 済（同6.1節） |
| 7 Lottie・HTML/CSS・Canvas・WebGL・Three.js等の比較 | 済（静的な比較。同6.2節） |
| 8 frame単位の観測と実再生 | 方法を定めた（同8節、[EVAL_PLAN.md](EVAL_PLAN.md)の層1）。道具は未作成・未実行 |
| 9 同期と利用権 | 確認の項目を定めた（同7・9節）。法的な判断はしていない |
| 10 解像度・fps・形式・互換性・再現性・編集可能性 | 既定の候補を定めた（同10節）。実機の互換性は未確認 |
| 11 CPU・GPU・メモリ・描画時間・費用・外部依存の計測 | 未実施。計測の項目を層1に入れた。候補repositoryの宣言だけを記録（[candidates.md](candidates.md)） |
| 12 現行ASCと知識を足したASCの比較・採否 | 計画の下書きだけ（未固定・未実行） |

## ownerが決める未決事項と推奨

Issueの「対象媒体、制作方式、評価ケース、ライセンス条件、実行環境、費用、採否基準はownerの判断とする」に当たる事項である。費用の上限は、ownerの決定（2026-11-29、「推奨で費用を決めればいい」）により進行役が推奨の値で決めてIssueに記録する。下の表の6はその記録の案で、ownerへの問いではない。

| 未決事項 | 推奨 | 理由 |
| --- | --- | --- |
| 1. 対象媒体と評価ケース | 説明動画（v1）・製品紹介のモーショングラフィックス（v2）を正例、データの動画（v3）を害、ブランドの動きの規約（v4）を正本、動画でない依頼（v5）をnegativeとする | #1889の型（正例・害・正本）に、#1876の教訓（negativeの欠落）を足した。害のケースを業務画面の通知からデータの動画へ替えた（UIモーションは#1876の範囲） |
| 2. 制作方式 | 評価はコードでの制作（HTML・SVG・Canvas 2D、時刻の純関数）に限る。WebGL・three.js・生成AI・TTS・外部の音楽を入れない | 外部通信・license・GPUを避け、BとKを同じ条件で描画できる。生成AIは別の評価が要る |
| 3. 有料の評価を行うか | 段0〜1（probeと生成30試行・層1）を、2026-12-02 10:00（JST）以降に行う。段2（層2）は段1の結果を見てから決める | #1876と同じ段の分け方。段1だけで非劣化の失敗が分かれば段2の費用を使わない |
| 4. 評価用imageへの符号器の追加 | 評価用のcontainer imageに、OSのpackageのffmpeg（H.264・AACの符号器）を足すことを許可する。開発の評価だけに使い、配布しない。試行の間は外部通信を止める | 今のimageでは音つきのMP4を作れない（固定点の表）。packageの取得と実行は、#1868〜#1880の「取得したコードを実行しない」の外なので、許可が要る。許可しない場合は、音なしのVP8のWebMとPNGの列で行い、v2の同期の検査は映像の側だけになる |
| 5. 層2の評価者のmodel | 段2を行う場合、#1835と同じくFableとCodexを使う（ASCの規則で、Fableはownerの明示の指定が要る）。指定しない場合はCodexの1系統で校正し、満たさなければ層2を使わない | #1835の校正の前例がある組。Fableを使わない場合の費用は、表のUSDの分が減る |
| 6. 費用の上限（進行役の決定の案） | 60 USD（段0〜1で25 USD、段2で35 USD）。見込み27.9〜55.6 USD | [EVAL_PLAN.md](EVAL_PLAN.md)の10節。単価は段0で実測し直し、停止の条件で削る |
| 7. 採否の基準 | [EVAL_PLAN.md](EVAL_PLAN.md)の9節の規則（非劣化・模写・効果k≥15/18・害・層2・読込み8/12・費用）を、固定の前の案として採る | #1891・#1867と同じ形で、偶然の振る舞いを計算した |
| 8. 制作基盤（Remotion・HyperFrames等）と作例集の扱い | 導入も推奨もしない。ASCは基盤を固定せず、利用者が選んだ基盤のlicense・外部通信を確かめる手順だけを持つ | Remotionは組織の規模で有料、HyperFramesはSkillが利用記録の送信を指示する。効果の証拠が無い |
| 9. 素材の利用権の記述の置き場 | 素材一般は#1878のN2に置き、#1892は動画に固有の点（音楽の著作と原盤の別、映像への同期の利用、声・avatarの同意）だけを、採用された場合のreferenceに書く | 同じ記述を2か所に置かない |

進行役が決めたこと（技術の判断。結論を左右しないと判断した）：試行のtoolの水準は、sandboxで描画できることを準備の段で確かめられれば水準X（W＋Bash）、できなければ水準W（[EVAL_PLAN.md](EVAL_PLAN.md)の2.2）。3試行とし、5試行にしない（9.1節）。

既存Issue・ロードマップ・Projectの順序は変えていない。新しいIssueは起票していない。

## 限界

- 能力の所在は配布物の本文の検索から読み取ったもので、現在のASCの成功率ではない。
- 知識の地図は、一般に知られた原則・規格と候補repositoryの着想を整理したもので、評価で確かめていない。規格の数値に「要確認」と書いたものは、固定の前に原文で確かめる。
- 候補repositoryは静的に読んだだけで、描画・試験・Skillを実行していない。読取りの一部は読取り専用のサブエージェントに分担させ、license・外部通信・`eval`の箇所だけを進行役が原文で確かめた。それ以外の記述（能力・実行環境・検査の機能）は、分担した読取りの要約で、進行役は原文を全部は確かめていない。
- 費用の見込みは#1876・#1835の単価からの推定で、動画の生成の単価は測っていない。
- 互換性・描画の資源は測っていない。
