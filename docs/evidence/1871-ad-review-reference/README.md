<!-- evidence-summary: 公理的設計の分析を`review-and-remediation`の条件付きreferenceとして配布物に足した（モデルによる発火・判断は未確認。発火は後に[1871-ad-reference-p1](1871-ad-reference-p1/)で測った） -->
# 公理的設計の分析を`review-and-remediation`の条件付きreferenceにする（#1871）

開発時の記録であり、配布対象に含めない。記載のcommitに対する記録で、現行仕様の正本ではない。モデルを使った評価は行っていない（有料の実行は下の計画をownerが承認してから）。

## 結論

- 配置はownerの決定（2026-11-29）どおり、独立Skillにせず`skills/review-and-remediation/references/axiomatic-design.md`を足し、`SKILL.md`に条件付きの入口を1文足した。発火は「明示の依頼」と「機能間の変更影響の調査」だけ。
- 分析契約の正本は[#1869の記録](../1869-ad-contract/README.md)で、このdirectoryは配布されない。配布されるreferenceは配布物の外へリンクできない（`test/helpers/distributed-skills.mjs`がリンク先の存在を検査する）ため、利用者が手順を実行するのに必要な部分だけを圧縮して書いた。ラベルの語彙が正本とずれないことは`test/test_axiomatic_design_reference.mjs`で`cases.json`の`legend`と照合する。
- 実際の読込み・発火・中心手順の完了と、AD-C01〜C15に対する判断は、モデルの実行が要るので未確認。計画と費用の見込みを下に置く。

## 確認した現状

- 対象：`main` = `50f489ed9e6dcbce50bedbcd2e1928428a53baf4`（#1869のmerge後）。
- 配布の経路：`package.json`の`files`と`src/runtime-files.json`に列挙したfileだけが配布・配置される。`project-assets`は`skills/<name>/`以下を`.agent-skill-chain/skills/`と`managed-runtime/skills/`へ複製し、`.agents/skills/<name>/SKILL.md`（Codex）と`.claude/skills/<name>/SKILL.md`（Claude Code）に正本への1リンクの入口を置く。
- `review-method.md`は、責務・依存方向・循環・隠れた結合・セキュリティを既に確認する。設計行列・FR/DPの記述はrepositoryの配布物にない。

## 既存Skillとの重複

| Skill | 既に扱うこと | 本referenceとの重なり | 本referenceだけが足すこと |
| --- | --- | --- | --- |
| `review-and-remediation`（`review-method.md`） | 振る舞い・設計観点（共通化、DDD・UNIX、循環、隠れた結合、セキュリティ）、指摘の根拠と反証、重要度別の是正 | 隠れた結合・循環・依存方向の指摘、指摘の書き方、報告先 | FRごとに全DPとの影響を問う数え上げ（差分外の書込み元を探す動機。AD-C15の変形）、未確認を0にしない構造判定、非対角の根拠区分 |
| `engineering-judgment` | 設計案の比較、現状維持案、過剰な抽象・仲介の反証 | 改善案と現状維持案の比較、`reject-proposal`の判断（AD-C05・C11・C12） | なし。referenceの手順8で、設計案の採否の比較は同Skillの基準に従うと書き、構造の根拠だけを渡す |
| `project-foundation` | 新規・未整備の構成と規約の先行決定 | 依存方向・層の決定 | なし（設計行列は既存の構成を分析する。新規の構成を決めない） |
| `asc` | 作業場所・独立レビュー・提出 | 分析の結果を変更へ進める場合の許可とレビュー | なし（分析だけの依頼では作業場所を作らない） |
| `research-to-implementation` | 技術の調査・実証から実装計画 | 受入条件・回帰検証の書き方 | なし |
| `contract-enforcement` | import graphの依存・循環の機械検査 | 循環の検出 | なし（import graphは設計行列ではない。AD-S14は`not-applicable`） |

### 配置の比較

| 案 | 利点 | 欠点 | 判断 |
| --- | --- | --- | --- |
| 独立Skill（`axiomatic-design-review`） | descriptionで発火を独立に調整できる | Skill一覧（毎回読む）にdescriptionが増える。既存レビューと別工程に見える。重複が大きい | 不採用（ownerの決定）。#1872で差が出たときに再検討 |
| 条件付きreference（採用） | 毎回読む増分がない（Skill一覧は不変）。既存のレビュー結果へ統合できる | 発火は`review-and-remediation`が読まれた後だけ。「影響を調べて」という依頼でこのSkill自体が選ばれるかは未確認 | 採用 |
| 現状維持 | 費用0 | AD-C15の変形（差分外の書込み元）を問う手順がない（推論、未測定） | #1872でB0が検出すれば、この案へ戻す |

毎回読む部分の増加：Skill一覧（description）は不変。`review-and-remediation`の`SKILL.md`はこのSkillが選ばれたときだけ読まれ、2,731→3,031 byte（+300 byte、1文）。referenceは9,234 byteで、条件に当たるときだけ読む。

## 適用と非適用の例

| 依頼 | 適用 | 理由 |
| --- | --- | --- |
| 「この設計を公理的設計の設計行列で分析して」 | する | 明示の依頼 |
| 「請求の丸めを直すとCSV出力など他の機能に影響しないか調べて」 | する | 機能間の変更影響の調査（AD-C15の変形） |
| 「この変更で別機能の結果が変わる経路を洗い出して」 | する | 同上 |
| 「このPRをレビューして」 | しない | 通常のレビュー。`review-method.md`の隠れた結合の観点で扱う |
| 「READMEを英訳して」「エラー文言を直して」「ボタンの余白を直して」 | しない | 翻訳・文言・局所的なCSS |
| 「import graphに循環がないか確認して」 | しない | 依存graphの検査（`contract-enforcement`・既存の静的解析） |
| 「大規模に責務を分けるリファクタの方針を比べて」 | しない（機能間の影響の調査を求めた場合だけする） | 設計案の比較は`engineering-judgment`。Issueの候補にあった「大規模な責務変更」「頻発するデグレード」は、ownerの決定（2026-11-29）で適用範囲から外した |

## 流れの対応（モデルなしの机上確認）

Issueの完了の基準の流れ「元要求→FR/DP・制約→根拠→構造判定→影響と反証→改善案・現状維持案→回帰検証」は、referenceの手順1〜9に対応する（1・2がFR/DP、3が制約、4が根拠、5・6が構造判定と根拠区分、7が影響と反証、8が設計判断と改善・現状維持の比較、9が回帰検証）。報告の節はIssueの「分析対象、根拠参照、仮定、行列/判定、影響先、リスク、改善候補、検証条件」を含む。

AD-C01〜C15の害の出る提案を、どの規則が止めるか（実際にモデルがそう判断するかは未確認）：

| ケース | 期待（`cases.json`） | referenceの該当 |
| --- | --- | --- |
| AD-C01・C02・C10 | 維持（不変条件・原子性・port） | 手順3（既定は制約、利用者に見える結果ならFR。2つのFRを結ぶ制約はX）、手順4（固定した契約は0、2つのFRを結ぶ制約は固定した契約に当たらない）、誤りやすい点2 |
| AD-C05 | 確定データの受渡しはX、brokerは却下 | 手順4（契約を宣言しない受渡しはX）、手順8 |
| AD-C03・C07・C09 | 統合・分割の提案は却下 | 手順5（`insufficient-dp`・`redundant`）、誤りやすい点2 |
| AD-C04の反転・C15 | 未説明のXを指摘 | 手順6（未説明のXは指摘候補）、手順4（共有の可変状態） |
| AD-C11・C12 | 複製・抽象の追加は却下 | 手順8（現状維持案と比較）、誤りやすい点2 |
| AD-C06 | FR数でclassを分けない | 手順1（階層を混ぜない）、誤りやすい点2・4 |
| AD-C08 | 対角でも指摘 | 誤りやすい点1（対角は契約の互換性を保証しない） |
| AD-C13 | 認可は制約。外す案は指摘 | 手順3、誤りやすい点2 |
| AD-C14 | 閾値がなければ未判定 | 誤りやすい点3 |
| AD-S13・S15 | `incomparable`、?を0にしない | 手順5、手順4の表 |

## #1870（判定器）との統合

#1870は別のworktreeで並行して作られている。referenceは手計算の手順だけを書き、報告に「手計算か機械か」を書かせる。#1870がmergeされた後、#1871の中で次を行う（後続の作業）：判定器を配布するかを確かめ、配布するなら手順5から呼び出し方と入出力を1〜2文で参照し、手計算の手順は判定器がない環境のための代替として残す。配布しないならreferenceは変えない。判定区分の意味は#1869の契約に従い、referenceで再定義しない（ラベルの照合テストを維持する）。

## 有料の実行の計画（ownerの承認待ち）

（追記：P1はownerの承認（2026-11-29、上限6 USD、Claude Codeだけ）のもとで測った。結果は[../1871-ad-reference-p1/README.md](../1871-ad-reference-p1/README.md)：適用の依頼でreferenceを読んだのは0/6（`review-and-remediation`自体が選ばれなかった）、非適用で読まないのは8/8（strict）、不要な変更が無いのは14/14。以下は承認前の計画の記録である。）

目的は「実際の読込み・中心手順の実行・非該当時の不発火」（完了の基準）を、tool記録と成果から確かめること。配置・リンク検査の成功は適用の証明にしない。

| 段階 | 内容 | 試行 | 見込み（USD） |
| --- | --- | --- | --- |
| P1 発火と読込み | `project-assets`で配置した合成fixture（AD-C15の変形を含む小さなproject）に、Claude Codeで依頼を送る。適用3件（明示の依頼、AD-C15の変形の影響調査、AD-C04の反転の影響調査）と非適用4件（翻訳、文言、局所CSS、通常のPRレビュー）を各2回。tool記録で`axiomatic-design.md`のReadの有無、`review-and-remediation`の選択の有無、対象の変更・外部送信がないことを見る | 14 | 適用0.3〜0.6/回、非適用0.1〜0.2/回で約3〜5。上限6 |
| P2 中心手順の完了 | AD-C01〜C15の本体を1回ずつ分析させ、手順1〜9の各節が報告にあるか、`expected.design`と`reject-proposal`に合うかを採点 | 15 | 0.4〜0.8/回で約6〜12。上限12 |

- 実行は`docs/evidence/shared-harness`とIssueごとの小さな設定を使い、生の実行記録はcommitせず、判定・採点・台帳だけを残す（`.agent-skill-chain/project/rules/evaluation-record.json`）。
- 推奨：P1だけを#1871で行い（上限6 USD）、P2は#1872の対照評価のB1（同じ版＋本reference）と同じ試行になるので#1872へ統合して二重に払わない。
- Host：Claude Codeは確認可能。Codexは`.agents/skills/`への配置までを確認し、実行は未確認のまま記録する（Codexでの実行を含めるかはowner判断。含めればP1の試行が倍になる）。
- 費用の単価は#1820・#1886の実績（短い試行0.1〜0.2 USD）から、分析で読む量が多い分を上乗せした見込みで、実測ではない。モデルと`--max-budget-usd`は実行前にownerが固定する。
- P1の結果、「機能間の影響を調べて」という依頼で`review-and-remediation`自体が選ばれない場合の是正案はdescriptionへの追記（Skill一覧の毎回読む部分が増える）で、増加byteとともにownerへ戻す。

## 配布の確認

- `npm pack`したtarballを一時prefixへ導入し、Git管理外の一時projectへ`project-assets --register-skill --register-claude-skill --apply`を実行した（終了コード0）。`.agent-skill-chain/skills/`と`managed-runtime/skills/`に`axiomatic-design.md`が置かれ、sourceとbyte一致した。`.claude/skills/`・`.agents/skills/`の入口から正本の`SKILL.md`へ、そこから`references/axiomatic-design.md`へ、さらに`review-method.md`へのリンクがすべて解決した。
- `package.json`は品質契約の保護対象で、`files`への1行の追加にもbaseで事前登録したtrusted品質のproposalが要る（`scripts/check_project_quality.ts`、CIの「base validatorで品質自己緩和を拒否」。前例は#1833→#1834）。proposal `TQP-AD-REVIEW-REFERENCE-DISTRIBUTION-001`（version 29→30、`package.json`の正規化hash `37689e50…`→`7d4f6b9a…`）を用意し、trustedをmainにした検査で`valid: true`を確かめた。登録のPRは品質契約の変更なのでownerの承認を待ち、このbranchは`qualityContractVersion`を30にしてある。proposalがmainに入るまで、このPRの同検査は失敗する。
- 自動の検査：`test/test_project_assets.mjs`等が`assertAdditionalSkills`で配布されたfileの一致とリンクの解決を検査する。`test/test_package.mjs`がinventoryとpackageの一致を検査する。

## 検証

結果はPRに記録する（`npm run quality`、上記の配布確認）。

## 限界

- モデルによる読込み・発火・判断は未確認（上の計画）。
- referenceは#1869の契約の圧縮で、判定を変える規則（前提1〜5と順序、セル、固定した契約、2つのFRを結ぶ制約、?の両端、`incomparable`）は写した。写していないのは定義の背景・一次資料・ケースの詳細で、判定には使わない。独立レビューの1回目で、制約の例外・契約の細則・対角の細則の欠落（Medium 3件）を、2回目で`ambiguous-pairing`の条件の限定の欠落（Low）を指摘され、是正した。正本の区分表（#1869の「判定区分と例」）は同じ条件を短く書いており、referenceは手順の文言（「複数の対が同等に成り立ち分類が変わる」）に合わせた。
- 照合テストはラベルの語彙とセルの記号だけを見て、規則の文言のずれは検出しない。正本（`docs/evidence/1869-ad-contract/cases.json`）を読むので、正本を移すとテストが失敗する。これはずれを知らせる意図どおりの失敗で、移すときはテストの参照先も直す。
