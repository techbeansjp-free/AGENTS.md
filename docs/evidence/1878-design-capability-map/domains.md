# デザイン能力の領域定義（#1878）

起票時の18領域を出発点に、調査で次のとおり扱いを変えた。この表は網羅性を保証する標準分類ではない。新しい領域は行を足して拡張し、別の領域と同じ規則は書き写さず、規則の正本（下の「共通の規則の正本」）へのlinkにする。

- **Product Design**：デザインSkillの領域から外し、`decision-ownership`・`engineering-judgment`の判断として扱う（製品価値をデザインの工程が決めると、判断者を奪う）。
- **Inclusive Design**：Accessibilityを含む。適用基準は既存の`project-foundation`の契約が正本。
- **Presentation（資料・スライド）**：媒体として[applicability.md](applicability.md)で扱い、領域は増やさない（構図・文字・配色の各領域を媒体の条件で使う）。

## 共通の入力と成果物

どの領域も、入力は「要求・利用者と利用状況・媒体・既存のブランドとデザイン規約・扱うデータ」、成果物は「画面・素材」と「判断の記録（どの要求・利用者・規約から選んだか）」である。下の表は領域に固有のものだけを書く。

## 共通の規則の正本（複製しない）

| 規則 | 正本 |
| --- | --- |
| アクセシビリティ（semantic・label・focus・contrast・reduced motion・自動検査だけで全適合としない） | `skills/project-foundation/references/foundation-decisions.md`・`contracts-and-ui.md` |
| token・部品の正本と値の直書きの検査 | 同上、`skills/contract-enforcement/references/counterexamples.md`。形式は#1880 |
| 画面からの実操作・状態・失敗回復 | `skills/user-journey-acceptance/` |
| 業務操作単位の実装 | `skills/asc/references/implementation.md` |
| 評価の方式（3層・良い案どうしにPを使わない） | `docs/evidence/1835-design-eval-layers/`・`1852-p-good-pairs/` |

## 領域ごとの定義

列：目的と主な判断／固有の入力→成果物／適用・不適用／機械で測れる／人の判断が要る／例（正・反・境界）／出典の候補。関連領域と既存の責務は下の別表に示す。

「出典の候補」は[applicability.md](applicability.md)の「知識の出典」の番号で、目次・版を確認しただけの資料である。例の文はASCの解釈であり、出典の規定の引用ではない。本文を読めていない資料（S5・S9・S11）はこの列に挙げない。

| 領域 | 目的と主な判断 | 固有の入力→成果物 | 適用・不適用 | 機械で測れる | 人の判断が要る | 例（正／反／境界） | 出典の候補 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| User Research | 誰が何のためにどの状況で使うか。根拠と仮説を分ける | 依頼文・資料・公開情報→利用者像（出典か仮説か） | 新規LP・新規画面。不適用：利用者が規約で確定済み、UIなし | 各項目に出典か仮説の印があるか | 像の妥当さ | 正：業務画面で役割と頻度を調べる／反：根拠なく年齢・趣味を作る／境界：資料が無く全項目が仮説（仮説と書けば可） | #1867 |
| Information Architecture | 分類・順序・ナビゲーション・検索 | 扱う情報と作業→情報の順序と構造 | 新規画面・情報の増減。不適用：既存の構造に1項目足すだけ | 必須情報が初期表示にあるか（#1815 `first-view`） | 分類の分かりやすさ | 正：来館者が決める情報（会期・料金・アクセス）を先に置く／反：社内の部署順に並べる／境界：狭幅だけ必須項目が下に落ちる | S3,S6 |
| UX Design | 目標までの導線・認知負荷・失敗回復 | 利用者の目標・失敗の損失→導線と回復の手段 | UIを含む機能すべて。正本はimplementation.md・user-journey-acceptance | 操作の完了・回復の実操作 | 負荷の感じ方 | 正：保存失敗で入力を保持し再試行できる／反：toastだけで保存完了とする／境界：取消しの無い一括操作 | S6,S3 |
| UI Design | 画面・部品・状態・階層 | 状態の一覧→部品と各状態の表示 | 画面を作る・変える。不適用：UIなし | 状態ごとの描画、部品の再利用の検査 | 階層の見やすさ | 正：loading・empty・error・deniedを別に示す／反：空の一覧を白紙にする／境界：disabledの理由を出すか | S3,S4 |
| Art Direction | 表現の意図・題材・独自性 | 題材・ブランド・競合の表現→視覚方針 | 新規LP・刷新。不適用：既存デザインシステム内の変更、業務画面の通常変更 | 測れない（収束の観測は可：試行間の類似） | 意図への適合・独自性（owner盲検） | 正：題材の固有の要素から方針を決める／反：どの題材にも同じ暗色帯と明朝体（#1804 ui02）／境界：ブランド規約が表現を固定 | — |
| Brand Design | 印象・一貫性 | ブランド規約→規約に沿う表現 | ブランド規約がある場合。不適用：規約の新規策定（ownerの判断） | 規約の色・書体の使用 | 印象の一致 | 正：規約の色をsemantic tokenで使う／反：規約の色を独自に調整／境界：規約の色がコントラスト不足 | — |
| Layout Design | 構図・グリッド・余白・密度・視線 | 情報の優先度・幅→構図と密度 | 画面を作る・変える | 横scroll・重なり・はみ出し（層1）、既知の劣化（層2） | 密度の適切さ | 正：業務画面は密度高く、LPは余白で区切る／反：全画面に同じカードと余白／境界：一覧の列数を幅で減らす | S2 |
| Typography | 書体・文字階層・行間・字間・日本語組版 | 言語・環境の書体→文字の階層と組み | 文字を含む画面・資料。日本語は組版の要件を加える | 計算後の行の高さ・文字の大きさ・1行の文字数・コントラスト | 書体の印象 | 正：本文の行の高さを和文向けに広く取る／反：Web Fontを読めない環境で指定し代替に落ちる（#1804 `FONTS.md`の条件）／境界：見出しの狭幅での改行位置 | S7,S1 |
| Color Design | 意味・コントラスト・テーマ | 状態の意味・ブランド色→配色とtoken | 色を使う画面 | コントラスト（axe）、色だけで意味を伝えていないか | 配色の印象 | 正：異常を色と記号の両方で示す／反：コントラスト不足（#1804 B ui02）／境界：ブランド色を本文に使えない | S1,S2 |
| Motion Design | 動きの要否・時間・順序 | #1876が定義 | #1876が定義。tokenの形式は#1880 | reduced motionの尊重 | 動きの適切さ | #1876 | #1876 |
| Interaction Design | 入力への応答・入力方式・状態遷移 | 入力方式（pointer・keyboard・touch）→応答と遷移 | 操作を含む画面 | keyboardでの到達・focusの移動 | 応答の分かりやすさ | 正：dialogでfocusを閉じ込め、閉じたら戻す／反：hoverだけで出る操作／境界：連打・連続入力 | S8,S6 |
| Graphic Design | 画像・アイコン・図・形 | 素材の有無と権利→素材の選択・自作・代替 | 素材を使う画面。素材が無ければ自作か代替を示し、権利未確認の素材を使わない | 代替テキストの有無、外部取得の有無 | 素材の質と適合 | 正：素材が無いことを記録し自作の図を使う／反：検索で見つけた画像を無断で使う／境界：アイコンのlicenseが表記を求める | S4 |
| Data Visualization | データの意味・正確性・比較・異常 | データと決めたい判断→図と表 | グラフ・ダッシュボード | 値と表示の一致、欠け・失敗の表示、色以外の手掛かり | 図の選び方 | 正：取得失敗を0と描かない／反：軸を切って差を誇張／境界：白黒印刷での読取り（#1804 ui03） | S2 |
| Content Design | 見出し・文言・マイクロコピー・多言語 | 利用者の言葉→文言 | 文言を含む画面。異常時の文言の正本はengineering-judgment | 長文・翻訳後のはみ出し | 言葉の適切さ | 正：原因と次の行動を短く示す／反：内部エラー名を見出しにする／境界：英語で2倍の長さ | S3 |
| Responsive Design | 幅・端末・入力方式・拡大への適応 | 利用環境→幅ごとの構成 | 画面すべて | 両幅の描画・横scroll・初期表示（層1）、200%拡大 | 幅ごとの優先度 | 正：狭幅でも必須情報が初期表示にある／反：狭幅で必須項目が初期表示から落ちる（#1815で欠けた幅あり）／境界：表を横scrollで許す | S1 |
| Inclusive Design | 多様な利用者・アクセシビリティ | project契約のWCAGの版・レベル→適合と未確認 | 画面すべて。基準はproject契約 | axe・keyboard・reduced motion | 支援技術での実用性 | 正：自動検査と実操作を分けて報告／反：axe 0件で全適合とする／境界：AAAの項目をAAの必須と誤る | S1,S8 |
| Design System | token・共通部品・規約・更新 | 既存のtokenと部品→再利用と追加の手順 | 既存の規約がある、または新規基盤。正本はproject-foundation・#1880 | 直書き・未登録部品の検査 | 新しい部品を作る判断 | 正：既存tokenを使い新しい値を作らない（#1804 ui08）／反：同じtokenを2か所で定義／境界：規約に無い状態の部品 | S10,S2,S3 |

## 関連領域と既存の責務

| 領域 | 関連領域 | 既存の責務（正本） |
| --- | --- | --- |
| User Research | IA・Content・Art Direction | #1867（候補`design-creation`）。判断者の整理は`decision-ownership` |
| Information Architecture | User Research・Layout・Content | なし（#1874の`shape`候補） |
| UX Design | IA・Interaction・Content | `skills/asc/references/implementation.md`、`user-journey-acceptance` |
| UI Design | Layout・Interaction・Design System | `user-journey-acceptance`（状態）、`project-foundation`の`contracts-and-ui.md`（部品の境界） |
| Art Direction | Brand・Graphic・Typography・Color | なし |
| Brand Design | Art Direction・Color・Typography | 対象projectのブランド規約 |
| Layout Design | IA・Responsive・Typography | なし（#1874の`layout`候補） |
| Typography | Layout・Content・Inclusive | なし |
| Color Design | Brand・Inclusive・Data Visualization | `project-foundation`（contrast）、#1874の`colorize`候補 |
| Motion Design | Interaction・Inclusive | #1876（中身）・#1880（tokenの形式）、`project-foundation`（reduced motion） |
| Interaction Design | UX・UI・Inclusive | `project-foundation`（keyboard/focus/dialog）、#1880 |
| Graphic Design | Art Direction・Brand | `project-foundation`の`foundation-decisions.md`16行（依存物のlicense）。素材の権利はなし（N2） |
| Data Visualization | Color・IA | なし（Hostの`dataviz`と重なる可能性。#1815の推定） |
| Content Design | IA・UX | `engineering-judgment`（異常時の文言） |
| Responsive Design | Layout・IA | `project-foundation`の`contracts-and-ui.md`40行、評価の層1 |
| Inclusive Design | すべて | `project-foundation`（`foundation-decisions.md`44行） |
| Design System | UI・Color・Typography・Motion | `project-foundation`・`contract-enforcement`、#1880（形式） |

## ライフサイクルで要る能力

| 段階 | 要る能力 | 主な責務 |
| --- | --- | --- |
| 新規作成 | User Research・IA・Art Direction・Layout・Typography・Color・Graphic・Content | 作成の工程（#1867の候補） |
| 既存デザインの維持 | Design System・Brand | 既存規約。新しい判断をしない |
| 改善・刷新 | 新規作成と同じ＋既存の利用者の移行 | 作成の工程と`engineering-judgment` |
| レビュー | 全領域の「機械で測れる」「人の判断」 | `review-and-remediation`の独立レビュー、層2（明白な劣化だけ） |
| 実装 | UI・Interaction・Design System・Inclusive | `asc`、project-foundationの規約 |
| 検証 | Responsive・Inclusive・UX・Data Visualization | `user-journey-acceptance`、層1、project検査 |

## 領域どうしの衝突と優先の判断

優先の順は「1. 明示の要求とproject契約（適用するWCAGのレベルを含む）→ 2. 利用者の目的の達成（情報・操作に到達できる）→ 3. 既存ブランド・デザイン規約 → 4. 表現・独自性」とする。2と3が衝突する場合（ブランド色がコントラスト不足等）は、規約を黙って変えず、規約内の代替（同系の濃い色・太さ・下線）を示し、規約の変更はその所有者に返す。

| 衝突 | 判断の例 |
| --- | --- |
| 可読性と表現 | LPの装飾書体は見出しに限り、本文と操作の文字は可読性を優先する |
| 情報密度と余白 | 監視画面は一覧性を優先し、LPは読み進める余白を取る。同じ余白を両方に強制しない |
| ブランドとアクセシビリティ | 上の2と3の扱い |
| 演出と性能 | 動きは#1876の判断と性能の実測に委ね、初期表示の情報を遅らせない |
| 共通化と固有表現 | 既存部品で足りれば作らない。固有の表現は理由と範囲を記録し、共通部品へ入れるかはデザイン規約の所有者が決める |

## 用語を知っていても品質にならない例

- 「8ptグリッド」を知っていても、業務画面の密度の要求を読まなければ、余白の多い画面になる（Layoutの反例）。
- 「ペルソナ」を作っても、デザインの判断に結び付けなければ成果物は変わらない（#1867が工程の跡を数える理由）。
- 外部Skillの用語集を置いても、読まれず、手順が動かなければ効果は出ない（#1804・#1807・#1815）。
