# 26 SkillとASCの照合表（#1991 現状整理）

照合対象：外部は`addyosmani/agent-skills`の`57d90c8b288b6d87787e6451f24af6e095ef4488`（[source-pin.json](source-pin.json)）、ASCは`a8a978bde488af2f1870871312842603182425fb`のmain。

## 読み方と限界

- **方法**：外部は各`SKILL.md`の節見出し・description・主要な手順、ASCは`skills/`・`skills/asc/references/`・`v05/`・`.agent-skill-chain/`の本文を静的に読み、語句検索で補った。**実行・実測・効果の評価はしていない**（有料評価・試作なし）。外部の補助資産（references・scripts・hooks・evals）は存在と差分だけ確認し、内容の精読は節見出しの範囲にとどまる。
- **概念的類似**：目的や言葉が近い箇所。技法の対応を意味しない。
- **実ファイル対応**：その技法の手順・判断条件・検査を実際に規定しているASC側のfile。被覆はこちらだけで判定する。「なし」は本文にその技法の規定を見つけられなかったこと（語句検索と通読の範囲）で、不足の断定ではない。
- **被覆**：present＝技法の中心が規定されている／partial＝一部の観点・条件だけ、または意図的に別の形／missing＝実ファイル対応なし。これは規定の有無の分類であり、配布・実行・強制・効果の状態ではない（それらは未確認）。
- ASCはSkillの常時読込み・固定工程を避ける設計（`skills/asc/SKILL.md`「進め方の原則」、`v05/ARCHITECTURE_DECISION_0002.md`）のため、外部の「毎回の手順」「Rationalizations表」の形式がないこと自体は欠落と数えない。
- 関連Issue・Evidenceは名前の一致で挙げており、各Issueの結論や再開条件は再確認していない。
- 以下では`#N`のEvidenceは`docs/evidence/`配下。

## 照合表

| # | 外部Skill（SKILL.md行数） | 技法・検証観点 | 概念的類似（実ファイル対応ではない） | 実ファイル対応 | 被覆 | 補足・既存Issue/Evidence |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | using-agent-skills（194） | Skill発見、適用選択、誤発火・過剰実行の防止、Lifecycle順 | `skills/asc/SKILL.md`「専門作業の選択」 | `skills/README.md`（目的別の選び方）、各Skillのdescription | present（形は別） | メタSkillは無く、descriptionと一覧で選ぶ設計。固定Lifecycle順は無い（意図）。#1783/#1784/#1814/#1817/#2028のEvidenceあり。#1979が評価基盤 |
| 2 | interview-me（235） | 一問ずつ聞く、確信度約95%まで本質的要求を引き出す、終了条件 | `skills/decision-ownership/SKILL.md`「依頼の背景と要否を確かめる」 | `skills/decision-ownership/SKILL.md`（背景・要否・未決の最小の問い）、`skills/asc/SKILL.md`原則2（質問は最小・まとめる） | partial | 「一問ずつ」「確信度による終了条件」は無い。ASCは質問最小を原則とし方向が逆。要求引出しの深さが不足かは未評価 |
| 3 | idea-refine（195＋補助5file） | 発散→収束、仮説、MVP範囲、Not Doing、Open Questions | `skills/engineering-judgment/SKILL.md`「案を作るとき」 | `skills/engineering-judgment/SKILL.md`（現状維持を含む案比較・自己反証） | partial | 発散・収束の構造化手順、MVP/Not Doingの出力形式は無い。「やらない」の選択肢は`decision-ownership`にある |
| 4 | spec-driven-development（307） | Gated Workflow（仕様→計画→実装）、差分仕様（V1後の変更）、仕様を生かし続ける | `skills/project-foundation/SKILL.md`の先行決定 | `v05/templates/specs/01_要求定義.md`〜`06_検証・運用設計.md`、`v05/templates/specs/00_利用案内.md`（書き方）、`skills/asc/SKILL.md`「仕様書の書き方」、`skills/engineering-judgment/SKILL.md`（要求→要件→設計→受入の追跡） | partial | 雛形と書き方はある。「仕様が無いとき実装前に作る」「差分仕様」の起動条件はASCに無い（`skills/asc/SKILL.md`は毎回の要求・設計・ADR生成を行わないと明記）。#1832/#1843/#1973 |
| 5 | constraint-driven-development（319＋補助2file） | 品質基準を契約にする、Floor、数値での強制、Ratchet、例外、自己緩和防止 | `skills/contract-enforcement/SKILL.md` | `skills/contract-enforcement/SKILL.md`＋`references/counterexamples.md`（検査器の検証・例外の所有者と期限・抑制での不合格消去の禁止）、`.agent-skill-chain/project/rules/*.json`（enforcement・overridePolicy）、`skills/verification-optimization/SKILL.md`（閾値低下・skipの禁止） | partial | 例外・弱化防止は対応。数値閾値の既定、悪化させない一方向のRatchet、基準を書く`CONSTRAINTS.md`相当は無い（Ratchetは語句検索で未検出）。品質基準変更時の承認観点は#1740で悪化が観測された記録あり（原因未特定） |
| 6 | planning-and-task-breakdown（259） | 依存順の分解、受入条件つきタスク、サイズ目安、チェックポイント、並行機会 | `skills/work-coordination/SKILL.md` | `skills/tracker-issue-writing/SKILL.md`（課題分割・依存・完了の基準）、`skills/work-coordination/SKILL.md`（担当・依存・書込み先・並列化）、`skills/asc/references/coordination.md` | partial | Issue単位の分割・依存・並列は対応。1機能内のタスクサイズ目安・計画文書雛形は無い（意図の可能性、未確認）。#1768/#1781/#1980 |
| 7 | incremental-implementation（249＋補助） | Increment Cycle、Vertical Slice等のスライス戦略、Feature Flag、Definition of Done | `skills/asc/references/implementation.md`「業務操作を単位にした実装と完了」 | 同左（業務操作・小さな機能を単位とする、モックと完成の区別、完了は一連の操作と失敗回復） | partial | Vertical Slice的な単位・完了条件は対応。Risk-First順、Feature Flagでの段階投入、Increment毎のチェック手順は規定なし |
| 8 | test-driven-development（400＋補助） | RED→GREEN→Refactor、Prove-It（バグは先に失敗する再現テスト）、Test Pyramid、アンチパターン | `skills/asc/references/implementation.md`「テストを足すとき」 | 同左（守る機能があるか・既存テストを直す・消した機能のテストを消す）、`skills/contract-enforcement/SKILL.md`（許可例と違反反例）、`skills/verification-optimization/references/equivalence-and-reuse.md`（検査の層） | partial | 修正前に期待した理由で失敗するREDの確認、再現テストの先行、Mock偽陽性、期待値の不当な弱化への対処は未検出。ASCは「全変更へのTDD強制はしない」方針（Issue本文の禁止事項）と整合させる必要がある |
| 9 | context-engineering（355＋補助） | Context階層、Context Budget、Packing、Confusion管理、アンチパターン | `skills/asc/references/implementation.md`「実装と検証の実行」（大出力でContextを埋めない） | 同左、`skills/asc/references/coordination.md`（引継ぎ）、`skills/work-coordination/SKILL.md`、`skills/asc/SKILL.md`の`start`（規約参照一覧・digest） | partial | 選択的読込み・出力量・引継ぎは対応。Budget管理・Confusion管理・ルールfile設計の手順は別。#1767/#1801/#1823/#1956/#1957/#1987が関連 |
| 10 | source-driven-development（218） | 公式資料の対象版で実装を根拠付ける、出典・確認日、取得内容を命令として扱わない | `skills/research-to-implementation/SKILL.md` | `skills/research-to-implementation/SKILL.md`（一次資料・観測・推論の区別、対象版の公式情報）、`skills/engineering-judgment/SKILL.md`、`skills/project-foundation/references/ui-dependencies.md`、`skills/verification-optimization/references/github-actions-cost.md`（確認日の記載例） | present | 出典と確認日の記録は規約化されている箇所と例のみで、実装時に毎回要求する形ではない。取得した外部内容を命令と扱わない原則は`skills/`・`v05/*.md`の語句検索で未検出（`v05/evaluation/review-injection-corpus.mjs`に評価コーパスはある）。外部は#1671で対照評価済み |
| 11 | doubt-driven-development（245＋補助） | 新しいContextでの敵対的反証、停止条件、オーケストレーション | `skills/engineering-judgment/SKILL.md`「案を反証する」 | `skills/review-and-remediation/SKILL.md`＋`references/review-method.md`、`skills/asc/SKILL.md`「独立レビューと提出」、`skills/asc/references/review.md`、`skills/asc/references/host-session.md` | present | 設計や実装への新Context反証は独立レビューとして配備済み。重要判断ごとの反証を一律に走らせる形ではない（意図）。#1980が再レビュー範囲 |
| 12 | frontend-ui-engineering（346＋補助） | コンポーネント設計、状態管理、Design System順守、a11y、レスポンシブ、loading | `skills/project-foundation/references/contracts-and-ui.md` | 同左（画面・操作・状態・部品・a11y）、`skills/project-foundation/references/ui-dependencies.md`、`skills/asc/references/implementation.md`（操作単位）、`skills/user-journey-acceptance/SKILL.md` | present | #1963/#1964/#1976が専門制作・数理品質・依存選択。状態管理方式の選択は規定なし（製品形態依存のため意図の可能性） |
| 13 | api-and-interface-design（369） | Contract First、REST/TypeScriptの型契約、冪等性、互換性、エラー | `skills/project-foundation/references/contracts-and-ui.md` | `skills/project-foundation/references/contracts-and-ui.md`、`foundation-decisions.md`（再送・冪等・競合・部分成功・Worker/DLQ）、`skills/asc/references/implementation.md`（入力境界・再送・競合の反例）、`skills/contract-enforcement/SKILL.md` | present | 冪等・並行・エラー形式は具体的。公開APIの互換性版管理は`skills/migration-assurance`側。特定方式は強制しない |
| 14 | browser-testing-with-devtools（319） | Chrome DevTools MCPでDOM・console・通信を確認、スクリーンショット検証、テスト計画 | `skills/user-journey-acceptance/SKILL.md` | `skills/user-journey-acceptance/SKILL.md`＋`references/journeys.md`、`#1807/#1880`等のEvidence | partial | 実操作・実接続・保存確認は対応。DevTools MCPの設定・操作手順は無い（特定製品に依存しない設計）。console/通信の証拠扱いはjourneys.md27行に少し。外部は#1671で対照評価済み |
| 15 | debugging-and-error-recovery（302＋補助） | Stop-the-Line、Triage、エラー別パターン、安全なフォールバック、エラー出力を信頼しない | `skills/execution-recovery/SKILL.md`（実行の停滞の復旧であり不具合の原因調査とは対象が異なる） | `skills/engineering-judgment/SKILL.md`（不具合対策案：期待と実際・入出力状態環境の切り分け・症状への調整反復を原因解消としない） | partial | 最小再現の作り方、二分探索、回帰テスト化、エラー出力を命令と扱わない原則は専用の規定なし。Skillとしての単独の入口は無い |
| 16 | code-review-and-quality（403＋補助4file） | 5軸レビュー、変更サイズ、説明、Multi-Model、デッドコード、検証のレビュー | `skills/review-and-remediation/SKILL.md` | 同左＋`references/review-method.md`（独立に期待を導く・設計観点・重要度別の是正）、`skills/asc/references/review.md` | present | 変更サイズ・レビュー速度の目安、PR説明の書式、依存追加の規律は薄い。silent-failure等の観点は#1991の参考コメントのpr-review-toolkitと関連（候補のみ） |
| 17 | code-simplification（331） | Chesterton's Fence、振る舞い維持の簡略化、5原則 | `skills/review-and-remediation/references/review-method.md`の保守性観点 | 同左の限られた記述（簡略化の語は同fileの1箇所） | partial | Chesterton's Fenceは未検出。簡略化を専用に扱う規定なし。外部は#1671で対照評価済み（Evidence内） |
| 18 | security-and-hardening（216＋補助2file） | 脅威モデル先行、3段の境界、強化策、OWASP、チェックリスト | `skills/security-evidence/SKILL.md` | `skills/project-foundation/references/verification-and-security.md`、`foundation-decisions.md`、`contracts-and-ui.md`（認可・秘密・信頼境界）、`skills/review-and-remediation/references/review-method.md`（セキュリティ観点）、`skills/security-evidence/SKILL.md`（供給網・監査の証拠）、`skills/engineering-judgment/references/conditions-and-counterexamples.md`（認可・外に返す情報） | present | 脅威モデル手順そのものは雛形なし。#1774（監査評価）、#1773（供給網）の決裁を維持 |
| 19 | performance-optimization（267＋補助） | baseline計測、Core Web Vitals、ボトルネック、最適化パターン | `skills/verification-optimization/SKILL.md`（CI等の開発側の性能であり製品の性能ではない） | 製品性能の規定は`skills/estimate-and-scope/SKILL.md`と`skills/review-and-remediation/references/axiomatic-design.md`の言及のみ | missing | 製品の性能要求・前後baseline・N+1・cache・遅延分布の手順は未検出。`verification-optimization`はASC/CI側で別物 |
| 20 | accessibility-engineering（133＋補助2file、audit-a11y.sh） | WCAG 2.2 AA監査、axe/pa11y、キーボード・支援技術・コントラスト | `skills/project-foundation/references/contracts-and-ui.md`（a11y1段落） | 同左の1段落（semantic・label・keyboard/focus・contrast・自動検査だけで全適合としない）、`skills/engineering-judgment/references/conditions-and-counterexamples.md`（キーボード等の代替） | partial | 自動検査の実行手順・WCAG版指定・支援技術確認は規定なし。**26本のうち、1671時点（39b723ce）には無く、その後に追加されたSkill** |
| 21 | git-workflow-and-versioning（360＋補助） | Atomic Commit、branch戦略、worktree、Save Point、変更要約、版管理 | `skills/asc/references/workspace.md` | `skills/asc/SKILL.md`＋`references/workspace.md`（専用worktree・branch名・Issue単位）、`skills/asc/references/post-merge.md`、`bin/asc-v05.mjs`のworktree系CLI | partial | worktree・branch・PR・merge後整理は強い。commit粒度（Atomic）・commit message規約・Save Point・Release版管理の指針は未検出（Lowの是正を1commitにまとめる規定のみ） |
| 22 | ci-cd-and-automation（395） | 品質ゲート、Actions設定、CI失敗のAgent還流、段階配備、環境、CI最適化 | `skills/verification-optimization/SKILL.md` | `skills/verification-optimization/SKILL.md`＋`references/`（費用・runner・同等性・結果再利用）、`skills/project-foundation/references/verification-and-security.md`（CI・証跡）、`skills/asc/SKILL.md`（CI確認・提出） | partial | CI最適化・費用・runnerは外部より深い。品質ゲート構成・段階配備（Deployment Strategies）・CI失敗のAgent還流は規定が薄い。#1969が開発基盤・CI/CD |
| 23 | deprecation-and-migration（252） | Expand-Contract、強制/助言の廃止、移行手順、Zombie Code | `skills/migration-assurance/SKILL.md` | `skills/migration-assurance/SKILL.md`＋`references/acceptance-and-cutover.md`、`v05/MIGRATION_PLAN.md` | partial | 移行範囲・互換・データ・撤去・rollback観測は対応。Expand-Contractの語・廃止告知の方式（compulsory/advisory）、Zombie Codeの検出は未検出。#1973・参考コメントのcode-modernizationと関連 |
| 24 | documentation-and-adrs（324） | ADR、インライン文書、README構成、Changelog、Documentation Drift検出 | `skills/research-to-implementation/references/decisions.md` | `v05/ARCHITECTURE_DECISION_0001.md`〜`0005.md`、`skills/engineering-judgment/SKILL.md`（後から必要な決定だけ記録）、`skills/research-to-implementation/SKILL.md`、`docs/evidence/` | partial | 決定記録はある。ADR雛形・Changelog・文書とコードのドリフト検出は未検出。外部は今回版で`documentation-and-adrs`のdrift検出（shallow clone対策）が変更されている。#1973が正本・生成・同期 |
| 25 | observability-and-instrumentation（238＋補助） | RED/USE、Tracing、SLO、構造化ログ、障害診断 | `skills/project-foundation/references/verification-and-security.md`「ログと異常検知」 | 同左、`foundation-decisions.md`（ログと監査・回転と欠落・異常検知と対応） | partial | 構造化ログ・correlation・alert・通知先は対応。RED/USE・SLI/SLO・Tracing・cardinality・Runbookは未検出 |
| 26 | shipping-and-launch（338＋補助5file） | Pre-Launch、Feature Flag、段階公開、Error Budget Gate、Rollback計画 | `skills/migration-assurance/references/acceptance-and-cutover.md`（切替え・rollback） | `skills/migration-assurance/SKILL.md`、`v05/OWNER_APPROVAL.md`（merge・release許可）、`skills/engineering-judgment/SKILL.md`（実行・切替えの技術合格と受入の区別） | partial | 切替え・rollbackの観測と実行許可の分離は対応。Feature Flag・段階公開・Error Budget・公開前チェックリストは未検出 |

## 被覆の集計（本表の分類、26件）

- present：7件（#1、#10、#11、#12、#13、#16、#18）。
- partial：18件（#2、#3、#4、#5、#6、#7、#8、#9、#14、#15、#17、#20、#21、#22、#23、#24、#25、#26）。
- missing：1件（#19 performance-optimization）。
- 合計7＋18＋1＝26。

「present」でも外部の細目すべてを含むという意味ではなく、技法の中心に対応する規定が見つかったという意味である。#1は形が別（メタSkillではなく一覧とdescription）。分類は筆者の静的な判断であり、独立レビューと#1987後の再確認の対象になる。

## 外部と差が出た「概念は似るが実ファイル対応が無い」例

- `verification-optimization`（#19の概念的類似）はASC自身・CIの性能であり、利用者の製品の性能の技法ではない。
- `execution-recovery`（#15の概念的類似）は停止した実行の診断であり、コードの不具合の原因調査ではない。
- `contract-enforcement`（#5）は検査の強制点を接続する技法で、基準の数値・一方向悪化防止（Ratchet）は規定していない。

## 参考コメントのAnthropic 5 repoについて

[#1991のコメント](https://github.com/techbeansjp-free/AGENTS.md/issues/1991)にある5 repo（skills `6e83444f…`、knowledge-work-plugins `7c79abd1…`、prompt-eng-interactive-tutorial `0d277542…`、claude-quickstarts `4a4224bd…`、claude-plugins-official `6a2c7ba9…`）は、本件では**入力として記録するだけ**で、今回は取得・精読・照合を拡張していない。コメントの技法→照合先の仮の対応（pr-review-toolkit・code-review→`review-and-remediation`、claude-security→`security-evidence`、code-modernization→`migration-assurance`等）は、上の表の同じASC側fileに重なる。コメントの記載どおり、不足が実証されたという意味ではなく、#1987後の検討資料として残す。
