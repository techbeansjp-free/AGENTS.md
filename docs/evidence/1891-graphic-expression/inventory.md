# 現行ASCのグラフィック制作・素材選択の能力と不足（#1891）

対象は`main` `68d68df369577c49c92175304ac7505fc243557d`の配布物（`skills/`）と既存の評価記録である。行番号はこのcommitのものである。能力の「所在」は本文に書かれていることを示すだけで、成果物に効くこと（読込み・適用・品質）は示さない（[#1878のinventory](../1878-design-capability-map/inventory.md)の5つの観測の区別）。

## 走査の方法

`skills/`配下の全Markdownを、画像・イラスト・図版・アイコン・SVG・素材・画風・グラフィック・写真・license・権利・視覚・デザイン・描画・代替テキスト等の語で検索し、該当行を読んだ。CHANGELOGは除いた。

## 能力の所在

| 能力 | 状態 | 根拠（file:行） | 補足 |
| --- | --- | --- | --- |
| 技法・画風・素材の選択（手描き・水彩・版画・ベクター・3D等） | 無い | `skills/`に該当の記述なし | 選び方・適用条件・不適用条件のどれも無い |
| 構図・余白・色彩・線・陰影・遠近・質感の判断 | 無い | 同上 | 画面のtoken・部品の規約はあるが、図版の造形の判断は無い |
| 画像・図・アイコンの扱い（素材が無い場合の自作・代替） | 無い | 同上。[#1878 inventory.md:42](../1878-design-capability-map/inventory.md) | #1878が「未確認」とした状態から変わっていない |
| 依存物のlicenseと配布条件 | 有る（packageの範囲） | `skills/project-foundation/references/foundation-decisions.md:16` | runtime・packageのlicense・install scriptの許可を扱う。font・icon packageはここで扱える。第三者の画像・図版・3Dモデル・学習済みweightの権利は書かれていない |
| 技術の比較の軸（license・費用・対応OS/CPU・データ持出し） | 有る（一般） | `skills/research-to-implementation/references/decisions.md:5` | 画像処理のツール（背景除去・拡大・生成）を比べる軸として使える。GPU・VRAM・model weightのlicenseは明示されていない |
| 画面のアクセシビリティの下限（contrast・reduced motion・長文・responsive） | 有る（画面） | `skills/project-foundation/references/contracts-and-ui.md:40`（「UI部品とトークン」の節） | 図版の中の文字のcontrast・代替テキストは明示されていない |
| 画面の証跡としての画像の扱い（秘密を写さない） | 有る（証跡） | `skills/user-journey-acceptance/references/journeys.md:25`・`:27`・`:35` | 制作物ではなく検証の画像についての規則 |
| 保守範囲の確認項目（デザインとの一致・フォント） | 有る（契約） | `skills/warranty-scope/references/check-items.md:32` | 見積・保守範囲の確認で、制作の手順ではない |
| 外部への送信・計画外の費用の承認 | 有る（共通） | `skills/asc/SKILL.md:27` | 画像生成サービス・クラウドの背景除去へ画像を送る操作は、依頼に含まれなければ承認の対象になる。グラフィックに固有の記述ではない |

## 既存の評価記録に残る観測

| 観測 | 出典 | この Issueでの意味 |
| --- | --- | --- |
| 郷土資料館の企画展（ui02）で、12試行すべてが水面と舟の図を置いた | [#1804 README.md:27](../1804-design-judgment/README.md) | 図案の既定値への収束の唯一の記録。図版の題材選択に不足の根拠がある。技法（どう描くか）の収束は数えていない |
| #1804の成果物は外部通信なしで自作の図（CSS・SVG）を描いた | [#1878 inventory.md:42](../1878-design-capability-map/inventory.md) | コードでの制作は既定で起こる。権利の問題は生じなかったが、外部通信の無い環境だったため失敗し得なかった（#1878 plan.mdのN2の注記） |
| 盲検の独自性の平均は全条件で1.0〜1.17 | [#1804 README.md:28](../1804-design-judgment/README.md)（[#1889 inventory.md（ab86624c）](https://github.com/techbeansjp-free/AGENTS.md/blob/ab86624cb7cc5169f9b9ff853ccac92030575894/docs/evidence/1889-expression-quality/inventory.md)の30行も同じ値を引く） | 画面全体の評価で、図版だけを分けた評価ではない |
| イラスト・グラフィックの品質を測った記録 | 無い | 不足とも十分とも言えない（未判定） |

## 不足

| # | 不足 | 種類 | 所有 |
| --- | --- | --- | --- |
| G-a | 題材・意図から技法・画風を選ぶ知識と手順が無い | 能力の欠け（効果は未判定） | #1891 |
| G-b | 図案の既定値への収束（#1804 ui02）を抑える手順が無い | 不足の根拠あり（画面の中の図） | #1891（画面全体のArt Directionは#1878のN3） |
| G-c | 画像を生成・加工したときの破綻（文字の崩れ・境界の欠け・様式の混在）を検査する手順が無い | 能力の欠け | #1891 |
| G-d | 背景除去・拡大による情報の欠落・改変を記録する手順が無い | 能力の欠け | #1891 |
| G-e | 第三者の画像・図版・3Dモデル・model weightの権利の規則が無い | 契約の欠け | #1878のN2（素材と権利）。#1891はweightと生成物の分だけを足す候補にする |
| G-f | 画像処理のツールのGPU・VRAM・model weightのlicenseを比べる軸の明示が無い | 軸の欠け（一般の軸は有る） | #1888（一般の技術選定）。#1891は画像処理に固有の項目だけを[candidates.md](candidates.md)に記録 |

G-eとG-fは、#1878・#1888と重複させない。#1891の知識の候補（[techniques.md](techniques.md)）は、権利の規則本体を持たず、N2の置き場が決まったらそれを参照する。
