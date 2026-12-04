# 不足の候補一覧（#1991 現状整理）

**採否を決めない。** 以下は[mapping.md](mapping.md)で「partial」と分類した技法（および「present」の細目の一部）のうち、実ファイル対応が見つからなかった観点の一覧である。「missing」と分類した行は、独立レビューでの是正後は0件。採用候補・不採用・必要性の判断、優先度、実装先は#1987の判断確定後に、Issue本文の完了基準（効率・対照評価・採否ゲート）で行う。ここに載せることは、不足の証明でも採用の推奨でもない。

## 前提

- 根拠は静的な本文照合のみ。ASCに対応する記述が無いことと、ASCの利用で当該の品質が出ないことは別である（実行・実測は未実施）。
- 「意図的な非採用」の可能性を除いていない。既存の決裁（#1671/#1740、#1785、#1925 等）との照合は未実施で、#1987後に行う。
- 全件を並べる。件数・優先順は評価ではない。候補IDは並べた順の連番で、mappingの行番号とは対応しない（対応する外部Skillを表に示す）。
- 既存Issueに既に割り当てられている領域は「関連」として併記し、本Issueで重複させない（Issue本文の責務分離表に従う）。

## 候補

| 候補ID | 外部Skill | 実ファイル対応が見つからなかった観点 | 確かめ方（無料の静的確認で足りる範囲） | 関連する既存Issue・Evidence・ASC側file |
| --- | --- | --- | --- | --- |
| G01 | test-driven-development | バグの再現テストを先に書くProve-It、REDが期待した理由で失敗したことの確認（雛形`02_テスト標準.md`に「期待する失敗を先に確認する」の1行あり）、Mock偽陽性の確認手順 | `skills/asc/references/implementation.md`「テストを足すとき」と`skills/review-and-remediation/references/review-method.md`の記述の範囲で足りるかの照合 | 全変更へのTDD強制は禁止事項（#1991本文）。再発防止へ一律にチェックリストと自動テストを足すことへの反例が`skills/engineering-judgment/references/conditions-and-counterexamples.md`にあり、意図的な非採用の可能性がある。#1932/#1965（ASC費用）、#2003 |
| G02 | performance-optimization | 前後の同一条件baseline比較、ボトルネックの切り分け、N+1・cache・Core Web Vitals・遅延分布の手順（受入の負荷測定と要件雛形は対応あり） | `skills/user-journey-acceptance/references/journeys.md`の負荷の節との差分の列挙 | #1969（開発基盤・CI/CD）は別。製品性能とASC自身の開発効率（`verification-optimization`）は別 |
| G03 | observability-and-instrumentation | RED/USE、SLI/SLO・Error Budget、ラベル濃度、監視自体の障害（trace信号・alert・Runbook相当は雛形`12_運用保守/`にあり） | `skills/project-foundation/references/verification-and-security.md`「ログと異常検知」との差分の列挙 | `foundation-decisions.md`の「ログと監査」「異常検知と対応」 |
| G04 | shipping-and-launch | Feature Flag、Error Budget Gate、公開前チェックリスト（段階展開・ロールバック判断点は雛形`13_移行・廃止/00_移行計画.md`にあり） | `skills/migration-assurance/references/acceptance-and-cutover.md`・`v05/OWNER_APPROVAL.md`との差分 | 検証合格をmerge・release許可と扱わない原則は既に維持（`skills/engineering-judgment`）。release許可は`v05/OWNER_APPROVAL.md` |
| G05 | deprecation-and-migration | Expand-Contractの語と手順、強制/助言の廃止の区別、Zombie Codeの検出（互換期間・変更通知・廃止条件の項目は雛形にあり） | `skills/migration-assurance`の範囲との照合 | #1973、`skills/migration-assurance/SKILL.md`。参考コメントのcode-modernizationと重なる |
| G06 | constraint-driven-development | 品質基準を一方向にしか悪化させないRatchet、数値の既定値、数値基準を集めた正本 | `skills/contract-enforcement`・`.agent-skill-chain/project/rules/`との照合 | #1740で変更していない`contract-enforcement`の承認観点が悪化した記録（原因未特定、Issue本文） |
| G07 | interview-me | 一問ずつの質問、確信度による終了条件 | ASCの「質問は最小」原則（`skills/asc/SKILL.md`原則2）との方向の整合を確認 | `skills/decision-ownership/SKILL.md` |
| G08 | idea-refine | 発散→収束の手順、MVP範囲・Not Doingの出力形式 | `skills/engineering-judgment/SKILL.md`「案を作るとき」の範囲 | |
| G09 | spec-driven-development | 仕様が無いときに実装前に作る起動条件（小さな変更では作らない規則は`00_利用案内.md`にあり）、差分仕様の書式（仕様を変えたら書き換える規則・文書間の機械検査`spec-check`はあり） | `v05/templates/specs/`、`skills/asc/SKILL.md`「仕様書の書き方」の範囲 | #1832、#1843、#1973。ASCは毎回の要求・設計・ADR生成を行わない設計 |
| G10 | planning-and-task-breakdown | 1機能内のタスクサイズ目安、チェックポイント、計画文書雛形 | `skills/tracker-issue-writing`・`skills/work-coordination`の範囲 | #1768/#1781 |
| G11 | incremental-implementation | Risk-First順、Feature Flagでの段階投入、Increment毎の検証手順 | `skills/asc/references/implementation.md`の範囲 | G04と関連 |
| G12 | context-engineering | Context Budget管理、Confusion管理、ルールfile設計 | `skills/asc/references/implementation.md`・`coordination.md`の範囲 | #1767、#1801、#1823、#1956、#1957、#1987（全体構造は#1987が扱う） |
| G13 | browser-testing-with-devtools | DevTools相当のDOM・console・通信の確認手順、テスト計画の書き方 | `skills/user-journey-acceptance/references/journeys.md`の範囲 | #1671で対照評価済み。ASCは特定製品に依存しない設計 |
| G14 | debugging-and-error-recovery | 最小再現の作り方、二分探索、回帰テスト化、エラー出力を命令として扱わないAgent向け規範 | `skills/engineering-judgment/SKILL.md`の不具合の節と照合 | `skills/execution-recovery`はbuild・test・CIの失敗の切り分けと再開を扱い、コードの不具合の原因調査とは別 |
| G15 | code-simplification | Chesterton's Fence、振る舞い維持の簡略化の手順 | `review-method.md`の保守性観点との照合 | #1671で対照評価済み |
| G16 | accessibility-engineering | 自動検査（axe等）の実行手順、支援技術での確認手順（WCAG版・適合レベルは保証範囲・雛形で扱う） | `skills/project-foundation/references/contracts-and-ui.md`のa11y節の範囲 | 1671時点に無かった新Skill。#1963/#1964/#1976は専門制作・数理品質・依存選択 |
| G17 | git-workflow-and-versioning | commit粒度（Atomic）、commit message規約、Save Point（branchモデル・release/hotfixの決定項目は`foundation-decisions.md`にあり） | `skills/asc/references/workspace.md`・`post-merge.md`の範囲 | worktree・branch・PRの規定は具体的 |
| G18 | ci-cd-and-automation | 品質ゲート構成、段階配備（CI失敗のAgentによる診断と再開は`execution-recovery`に一部あり） | `skills/verification-optimization`・`skills/project-foundation/references/verification-and-security.md`の範囲 | #1969。CI最適化・費用・runnerの規定は量が多い |
| G19 | documentation-and-adrs | ADR専用雛形、リリースのChangelog、文書とコードのドリフトの自動検出 | `v05/ARCHITECTURE_DECISION_*.md`、`skills/research-to-implementation/references/decisions.md`の範囲 | #1973（正本・生成・同期）と重複させない |
| G20 | code-review-and-quality | 変更サイズ・PR説明・レビュー速度・依存追加の規律 | `review-method.md`・`skills/asc/references/review.md`の範囲 | #1980（再レビューの範囲・回数）を打ち消さない |
| G21 | security-and-hardening | Agentが脅威モデルから始める手順、外部の3段の境界との差（脅威・信頼境界の雛形は`details/10_セキュリティ/`にあり） | `skills/project-foundation/references/*`との差分 | #1774、#1773。専門監査が必要な時だけ |

## 現状整理で「ASC側に対応が見つかった」技法（参考）

候補G20・G21は、presentの行のうち外部の細目で、レビュー時点で明確に違いが見えたものだけを入れた。選定基準は網羅的ではなく、presentの他の行（例：#10の取得内容を命令として扱うAgent向け規範、#13の細目）にも未検出の細目がありうる。

using-agent-skills、source-driven-development、doubt-driven-development、frontend-ui-engineering、api-and-interface-design、code-review-and-quality、security-and-hardening は「present」。ただしpresentは細目の充足を意味しない（上のG20、G21は細目の候補）。

## 今回しないこと

採否、優先度、費用の見積り、評価計画、プロトタイプ、製品変更、有料評価、既存Issueの本文・状態・Project順序の変更（#1987の判断確定後）。
