# 現行ASCと既存計画の棚卸し（#1878）

[README](README.md)の固定点（main `853aa8ea`、v0.5.139）で現物を読んだ結果である。この表は能力の所在の記録で、品質の証明ではない。

## 観測の区別

デザインの能力について、次の5つを別々の観測として扱う。上の段が成り立っても、下の段は成り立たない。

| 観測 | 確かめ方 | 既存の記録 |
| --- | --- | --- |
| 1. Skill・referenceが存在する | repositoryのfile | 本表 |
| 2. Hostに登録されている | init eventのSkill一覧、`.claude/skills/`の入口 | #1807（候補は毎回一覧に載った） |
| 3. 実際に読まれた | 試行のRead・Skill tool呼出しの記録 | #1807（ASC本文0/69）、#1815段階1（本文2/18・reference 0/18）、段階3（本文18/18、候補の文のreferenceはui03・ui04で3/3、ui07で1/3） |
| 4. 手順が適用された | 成果物・操作記録に手順の跡がある | #1804（見本の閲覧・2案比較は0件）、#1807 AP（依頼文で指示すると9/9で動いた） |
| 5. 成果物の品質が上がった | 3層評価（#1835） | #1804・#1807・#1815で差なし |

## 分類の定義

- **実装・実証済み**：ASCの配布物にあり、評価記録で効果か下限の達成が示された。
- **実装済みだが未実証**：配布物にあるが、デザインの品質への効果を測った記録が無い。
- **既存計画で対応**：openのIssueが所有する。本Issueは結果を待ち、重複して測らない。
- **不足の根拠あり**：生成例・評価結果に、要求との不一致が記録されている。
- **未確認**：不足とも十分とも言える根拠が無い。
- **非適用**：ASCの責務の外、または検証環境の外。

## 能力の所在

| 能力領域 | 分類（6分類のどれか1つ） | 根拠（file・Issue・評価記録）と補足 |
| --- | --- | --- |
| User Research | 既存計画で対応 | #1867（ペルソナ工程の候補`design-creation`。branch `feature/1867-design-persona` `4b0f50e6`で生成24試行が完了し、層2・層3は未報告） |
| Product Design | 非適用（既存の判断Skillで扱う） | 製品価値・機能構成の採否は`decision-ownership`（判断者）と`engineering-judgment`（設計案の比較）。デザインSkillが代わりに決めない |
| Information Architecture | 未確認 | 専用の記述なし。補足：#1874の`shape`候補が実装前の情報設計を扱う。初期表示の欠けは下のResponsive |
| UX Design | 実装済みだが未実証 | `skills/asc/references/implementation.md`3〜5行（目的・権限・状態・失敗回復から実装）、`skills/user-journey-acceptance/SKILL.md`（loading/empty・validation・denied・失敗・回復の実操作）。#1671はuser-journey-acceptanceに本番相当のbuildでの測定と資格情報についての2文を足した記録で、デザインとは無関係。デザインの品質は測っていない |
| UI Design | 実装済みだが未実証 | 状態の確認はuser-journey-acceptance。部品の再利用境界は`skills/project-foundation/references/contracts-and-ui.md`36行。#1874の`harden`候補が境界条件・異常状態を扱う |
| Art Direction | 不足の根拠あり | #1804 ui02で12/12試行が水面と舟の図、11/12が暗色の見出し帯と明朝体。盲検の「独自性」平均は全条件で1.0〜1.17。外部Skill（B・D・E）も依頼文での指示（#1807 AP、費用約2.26倍）も、固定した規則では審美の差を出さなかった。ただし#1807のUI-03（業務dashboard）では、APの平均順位が2モデル×2回のすべてでAより上だった（組の規則では1回目は差なし、2回目は改善で分類が安定しない）。不足はあるが、既知の取込み方式では改善を示せていない |
| Brand Design | 未確認 | 既存ブランドを持つケースの評価が無い。ui08は既存デザインシステムに沿うケースで、ブランドの表現の評価ではない |
| Layout Design | 既存計画で対応 | #1874の`layout`候補。補足：#1835の層2で、Pは層1を通った既知の劣化のうち強い劣化を両評価者10/10、弱い劣化をFable 10/12・Codex 11/12で識別した。これは評価者の校正の結果で、現行ASCの水準ではない |
| Typography | 未確認 | 専用の記述なし。#1804 ui02では明朝体見出しが11/12に収束（Art Directionの根拠）。日本語組版は本Issueで静的に走査したが、性質の有無は品質を示さず判定できなかった（[typography-static-scan.json](typography-static-scan.json)） |
| Color Design | 実装済みだが未実証 | コントラストは`contracts-and-ui.md`40行・`foundation-decisions.md`44行。補足：#1804では、現行（A）がui02・ui03の5/6試行で`contracts-and-ui.md`を読んだ。一方で、それを読まなかったB・D・E（0/18）もほぼ同じ下限を満たした（Bのserious（文字のコントラスト）1件を除く）。このため、下限の達成をASCの寄与とは言えない。配色の意味・階層は#1874の`colorize`候補 |
| Motion Design | 既存計画で対応 | #1876（中身：語彙・時間・緩急）、#1880（Motion Tokenの形式）。reduced motionは`contracts-and-ui.md`40行にあり、#1804で全条件ほぼ全試行で満たした |
| Interaction Design | 実装済みだが未実証 | keyboard/focus/dialogは`contracts-and-ui.md`40行。補足：#1880がReact Aria Componentsで操作・状態とアクセシビリティの責務分離を検証する |
| Graphic Design | 未確認 | 画像・アイコン・図の選び方、素材が無い場合を扱う記述は配布Skillに無い（`skills/`の走査）。依存物のlicenseと配布条件は`skills/project-foundation/references/foundation-decisions.md`16行にあり、fontやiconのpackageはそこで扱える。第三者の画像・図版の素材の権利の記述は無い。#1804は外部通信なしで自作の図を描いた。品質の不足の記録は無い |
| Data Visualization | 未確認 | ASCに記述なし。#1804 ui03（監視ダッシュボード）で測ったのは白黒での異常の読取り等で、値と表示の一致や欠けの表示は測っていない。#1815で`dataviz` Skillが2試行で呼ばれた（ASCの外。#1815はClaude Code自身が提供するSkillと推定している。Hostの能力と重なる可能性がある） |
| Content Design | 実装済みだが未実証 | 異常時の文言は`skills/engineering-judgment/references/conditions-and-counterexamples.md`40行（engineering-judgmentの評価で配布。デザインの品質としては測っていない）。見出し・マイクロコピー・多言語の記述は無い（未確認） |
| Responsive Design | 未確認 | 長文/overflow/responsiveは`contracts-and-ui.md`40行。#1815の「答えが見える幅」（各段階36幅）の欠けは、段階1で2幅（UI-03 S-r2・UI-07 B-r2の狭幅。ASCの本文は2/18で読まれた）、段階2で5幅（ui07で見えた幅がB 3/6・S 4/6、欠けは3＋2。本文18/18）、段階3で0幅（本文18/18）。#1815自身が段階1の差を偶然の範囲としている。欠けはあるが、ASCの有無・段階と結び付かず、不足とも十分とも言えない。層1（`first-view.mjs`）で継続して測れる |
| Inclusive Design | 実装済みだが未実証 | `foundation-decisions.md`44行（自動検査だけで全適合としない）。補足：#1804では、現行（A）がui02・ui03の5/6試行で`contracts-and-ui.md`を読んだ。一方で、それを読まなかったB・D・E（0/18）もほぼ同じ下限を満たした（axe違反0・focus表示・reduced motion。Bのserious 1件を除く。reduced motionの採点は記述の有無で、#1804が弱点を記録している）。#1815段階1では現行のrelease（B）のUI-03 B-r3でaxeの違反8件、段階3では候補（S）のui03 S-r1で重大・深刻9件があった。下限の達成はASCのreferenceの読込みと結び付かず、ASCの寄与とは言えない。WCAGの版・レベルはproject契約で決める |
| Design System | 実装済みだが未実証 | token・部品の正本と検査は`foundation-decisions.md`42行・`contracts-and-ui.md`38行・`skills/contract-enforcement/references/counterexamples.md`10行。補足：#1804 ui08（既存デザインシステム）で現行は上限近く、外部Skillの誤発火は0（ASCの読込みは記録が無く未確認）。tokenの形式は#1880 |

## 既存Issueの状態（2026-11-29）

| Issue | 状態 | 本Issueが使う結論 |
| --- | --- | --- |
| #1804 | closed | 4候補・Motion Atlasは不採用。network・ブラウザーが無く中心の工程が動かなかった点は未判定と読むべき |
| #1807 | closed | 外部Skillはそのまま採用しない（owner）。ASCの本文は69試行で読まれず、基準（A）はASCが働いた状態ではなかった |
| #1814 | closed | `project-assets`の`CLAUDE.md`案内文（条件I）で読込みの水準を満たした |
| #1815 | closed | 取込み候補は効果なし（段階3：読まれたが差なし） |
| #1835 | closed | 3層評価。Pは層1を通った強い劣化を両評価者10/10、弱い劣化をFable 10/12・Codex 11/12で識別。FLRは不採用、この形のSSRは不採用 |
| #1852 | closed | 良い案どうしの優劣にPを使わない（owner） |
| #1867 | open（別session） | 生成まで完了。結果待ち。本Issueは触らない |
| #1874 | open | Impeccable由来の知識と決定論的検査。本Issueは重複して測らない |
| #1876 | open | モーションの中身と効果。Motion Tokenの中身の正本 |
| #1880 | open | フロントエンド構成とtokenの形式。Motion Tokenの形式の正本 |

18領域のどれも「実装・実証済み」に当たらない。アクセシビリティの下限は、ASCのreferenceを読んだ条件と読まなかった条件で同じように満たしており（#1804 ui02・ui03）、ASCの寄与を示さない。既存デザインシステムの再利用（ui08）は、ASCの読込みが記録されておらず、寄与を判定できない。実証されたのは評価の方式（#1835の層2の校正）で、デザインの能力ではない。不足の根拠があるのはArt Directionだけである。

旧版（v0.4以前）の資料・`docs/evidence`の過去のharnessの写しは、現行v0.5の契約として扱っていない。
