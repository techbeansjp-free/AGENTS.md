<!-- evidence-summary: 開発成果物の正本・生成・同期のPhase 0。正本を決めて手編集を禁じ再生成差分をCIで見る原則は、API・イベント・設定のschemaとtokenについて配布物に既にある。仕様書の雛形50 fileのうち表の列の半分超を機械で得られるのは6、一部の列か図だけは20、どちらも無いのは24（推論）。画面の経路・遷移、DBのcatalog、IaCの抽出、CLI・CI・Composeからの投影、仕様書の欄と生成物の接続の案内が無い（候補）。ASCのCLIに生成器を足す根拠は無い。既存ツールの生成の正しさは未実行で、モデルを使わない段1をownerの合意（外部OSSの取得）の後に行う計画案。製品は変えていない -->
# 開発成果物の正本・生成・同期のPhase 0（#1973）

[#1973](https://github.com/techbeansjp-free/AGENTS.md/issues/1973)の「依存と未決」にある最初の段（現行mainの完全SHA・関連Issue/PR/配布物の固定、既存の仕様書の情報種別と生成可能性の対応付け、利用者に必要な生成経路・既存ツールの不足の特定、#1969・#1827・#1830の再利用）の記録。製品（`skills/`・`src/`・`v05/templates/`等）は変えていない。モデルの実行・有料の試行・外部OSSの取得・利用者環境の変更はしていない。

各項目に、**確認済み**（この記録の中で実行・読取りをした）、**推論**（確認済みの事実からの判断）、**未確認**を付ける。

## Phase 0の結論

1. **正本を決めて生成物の手編集を禁じ、再生成差分をCIで見る、という原則は既に配布物にある（確認済み）。** 具体的な生成方向・生成先まで案内しているのはAPI・イベント・設定のschemaとtokenである（`project-foundation`の`contracts-and-ui.md`・`foundation-decisions.md`「Schemaと生成」「トークンと部品」）。生成差分の検査・生成元の正本を一つにする一般原則は、`contract-enforcement`（SKILL.mdと反例「schema・生成」）と`foundation-decisions.md`「規約の強制」にある。仕様書の雛形は「既存のOpenAPI・テスト等が正本なら参照する。書き写さない」とするが、どの欄が機械で得られるかは示さない。
2. **仕様書の雛形50 fileのうち、技術を採用していれば表の列の半分超を機械で得られるのは6、一部の列か図だけを得られるのは20、機械で得られる列も図も無いのは24（推論）。** 分類は各fileの「機械で埋められる列の数／表の全列の数」から決めた。詳細は[classification.md](classification.md)。機械で得られる部分は、画面の経路・API項目・DBの項目とER図・token・ディレクトリ構成・IaCの宣言・テスト結果に集まる。要求・受入条件・業務規則・品質保証範囲・セキュリティ方針等は判断のまま残る。
3. **利用者に必要な生成経路のうち、配布物に案内が無いもの（不足の候補、推論）は次の5つ。**
   - 画面：route定義からの経路・型の生成と、遷移の抽出（静的に確定／未解決／未観測の区別、route treeを遷移とみなさない）。
   - DB：migrationを適用した隔離DBのcatalogからの項目・ER図の生成と、schema driftの検出。
   - IaC：定義・planからの構成の抽出（unknown値・依存graphと通信経路の区別、applyをしない）。
   - 雛形の外の成果物のうち、CLIのhelp・option、CI workflowのjob依存、Compose等の解決済み設定から仕様・図への投影（[雛形の外の対象](#雛形の外の対象)）。
   - 仕様書との接続：雛形の欄を生成物で置き換える／生成物を参照する書き方、生成元・生成器の版・生成日時でない根拠（provenance）の残し方、決定性（順序・改行・locale）の確認。
4. **ASCのCLIに生成器を足す根拠は無い（推論）。** 生成そのものは既存ツール（router typegen、OpenAPIのtooling、DBのcatalogの読取り、`terraform show -json`・`docker compose config`等）で行える見込みで、#1973本文も独自の汎用エンジンを対象外とする。足りないのは、Goalから必要な成果物を選び、正本・生成方向・検証を決める案内である。ただし既存ツールが代表fixtureで正しく決定的に生成できるかは、この機器で1つも実行していない（未確認）。
5. **追加の評価が必要。** #1973の完了の基準（代表fixtureでの初回生成・正本の変更・再生成・不整合の検出・失敗の復旧、従来の手書き／AI生成との比較）は、実行なしには満たせない。#1969と同じ形で、モデルを使わない段1を先に行い、有料のモデル試行（段2）は段1の結果で要否を決める計画を推奨する（[計画案](#追加評価の計画案)）。段1には外部OSS（npmの依存、DB・IaCのツール）の取得が要るので、ownerの合意の後に行う（[ownerへの問い](#ownerへの問い)）。
6. **製品の変更は、この段では提案しない。** 不足の候補を案内に足して、利用者のAgentが書き写しをやめ、生成を選ぶようになるかは測れていない。

## 対象と条件

| 項目 | 値 |
| --- | --- |
| 対象commit | main `69de22fc4f228ab4b714be2d478f651f94c7a0ce`（PR #2009のmerge。作業branch `docs/1973-artifact-source-phase0`のbase。作業場所の作成時のbase `d05f53767`から、commitの無いままfast-forwardした） |
| 最新release | v0.5.210（2026-12-01T22:45:40Z）。tagのcommitは上の対象commitと同じ。`package.json`の`version`（0.5.0）は配布版を区別しない |
| Host | Claude Code 2.1.323。記録を書いたモデルは`claude-opus-5-5`。収集・分類の入力にモデルの別実行は使っていない |
| 機器 | macOS、Node v20.12.2、Docker 29.8.0、sqlite3 3.51.0、Python 3.12.0。`terraform`・`tofu`・`psql`・`tree`・Graphviz・Mermaid CLIは無い（`command -v`で確認） |
| 収集日時 | 2026-12-01T22:4xZ〜22:5xZ（UTC） |
| 見直しの条件 | `v05/templates/specs/`の構成・置き場の表、`project-foundation`・`contract-enforcement`の生成に関する記述、`spec-check`の実装が変わったとき。#2003・#1969の結論が変わったとき。モデル・Hostの変更は、この記録（モデルの判断を測っていない）には影響しない |

## 方法

[#2003](https://github.com/techbeansjp-free/AGENTS.md/issues/2003)の原則のとおり、版・状態・雛形の構造の収集はscript・コマンドで行い、推論は分類と判断にだけ使った。

| script・コマンド | 集めたもの | 結果 |
| --- | --- | --- |
| [`probe/collect-specs.mjs`](probe/collect-specs.mjs)（`node docs/evidence/1973-artifact-source-phase0/probe/collect-specs.mjs .`） | 雛形`details/`の各fileのbyte数・Mermaidの図の種類・表の列名・IDの接頭辞・「生成・自動」を含む行 | [`probe/spec-files.tsv`](probe/spec-files.tsv)（50 file） |
| 同（`--placement`）。置き場の表は`spec-check`（#1830）と同じ関数`placementTable`で読む | 置き場の表の行（情報の種類・正本・ID） | [`probe/placement.tsv`](probe/placement.tsv)（30行） |
| `gh issue view`・`gh pr view`・`gh pr list --state all --search "<番号> in:title,body"`・`git rev-list -n1 v0.5.210` | 関連Issue・PRの状態、merge commit、releaseのcommit | [`probe/related-state.tsv`](probe/related-state.tsv) |
| `gh issue list --state open --search`（語：仕様書、生成、OpenAPI、Terraform、画面遷移、ER図、schema、Mermaid） | 重複の候補 | 下の[関連Issueと境界](#関連issueと境界) |
| `grep -rn -i "生成\|generat\|openapi\|codegen\|mermaid\|typegen" skills`、`grep -rli`（語：router、routeTree、typegen、画面遷移、erDiagram、catalog、schema drift、terraform、opentofu、provenance、決定的） | 配布するSkillの生成に関する記述 | 下の[現行の能力との照合](#現行の能力との照合)。router・routeTree・typegen・erDiagram・catalog・schema drift・opentofu・決定的は0件。画面遷移（`foundation-decisions.md`の受入の観点）・terraform（`github-actions-runners.md`のrunner）・provenance（`project-foundation`の利用者のgraphのデータ設計）は当たるが、成果物の生成の話ではない |

## 確認済み

### 仕様書の雛形の構造

- `v05/templates/specs/details/`は50 file。Mermaidの図を持つのは14 file（flowchart 10、sequenceDiagram 2、stateDiagram-v2 1、erDiagram 1）。図はどれもplaceholderで、生成元の指定は無い。
- 置き場の表は30行で、正本として名指されるfileは27。名指されない23 fileのうち、一覧（索引）以外で生成の候補になるもの（`04_機能/02_状態遷移`・`05_画面/01_画面遷移`・`07_データ/01_データモデル`・`03_アーキテクチャ/02_配置・依存`・`09_基盤・ネットワーク/01_論理ネットワーク`・`14_開発・品質/00_ディレクトリ構成`・`17`・`18`のtoken）は、表に行が無い。利用案内は「表にない種類の情報は、話題が最も近い1ファイルを正本に決める」とするので、規則の欠落ではない。
- 置き場の表の列は「情報の種類／正本／ID／参照だけにする文書」に固定され、`spec-check`がこの列名を検査する（`src/spec-check.mjs`の`HEADER`）。生成元・生成方向・編集可否の列は無い。表に列を足すと`spec-check`と利用者がコピーした表の互換性に関わる。
- 雛形の中で、生成の正本を書く欄は`06_外部インターフェース/01_共通契約.md`の「スキーマの正本と生成: {正本の位置、生成物、互換性方針}」の1行だけ。`17`・`18`の「…場合だけ生成する」はfileを作る条件の意味で、コードからの生成ではない。`14_開発・品質/00_ディレクトリ構成.md`は「生成物、一時物を同じ更新規則で扱わない」とする。
- 利用案内は「既存のIssue・OpenAPI・テスト・設計資料が正本なら、仕様書からは参照する。同じ内容を書き写さない」「`project-assets`による配布は自動生成・自動読込み・専用Agentの起動を行わない」とする。

### 現行の能力との照合

| #1973の完了の基準の観点 | 現行の配布物 | 判定 |
| --- | --- | --- |
| API・イベント・設定の正本schema、生成方向、生成先、互換性、生成DTOをdomainへ直結しない、手編集の禁止、再生成差分のCI | `project-foundation/references/contracts-and-ui.md`、`foundation-decisions.md`「Schemaと生成」 | ある |
| 古い生成物・手編集・別のschemaコピー・失敗後の旧成果物の反例 | `contract-enforcement/references/counterexamples.md`「schema・生成」 | ある |
| source/test/infra/doc/generatedの所在、生成差分の検査対象 | `foundation-decisions.md`「構造と責務」「規約の強制」 | ある |
| design・layout tokenの正本と生成・参照 | `foundation-decisions.md`「トークンと部品」、`contracts-and-ui.md` | ある |
| 生成前後・toolchainを含む検査の同等性、cache | `verification-optimization/references/equivalence-and-reuse.md` | ある（増分生成の同等性に使える） |
| 情報の種類ごとの正本の置き場 | 仕様書の利用案内の置き場の表（#1827） | ある |
| 参照切れ・同じ値の二重記載の検出 | `spec-check`（#1830） | ある（仕様書の中だけ。仕様書の値と生成元の食い違いは見ない） |
| 画面の経路・遷移の生成、静的に確定／未解決／未観測の区別 | `skills/`に生成の記述なし（[方法](#方法)の`grep`） | 無い（候補） |
| DBのcatalogからの項目・ER図、schema drift | 同上 | 無い（候補） |
| IaCの定義・planからの抽出と限界 | 同上（`containers-and-worktrees.md`はprovider境界を扱うが、抽出は扱わない） | 無い（候補） |
| 仕様書の欄と生成物の接続、provenance、決定性 | 同上 | 無い（候補） |
| 生成器 | CLIの26 subcommand（`capabilities`）に生成器は無い。`spec-check`は読取りの検査だけ | 無い（#1973本文も独自エンジンを対象外とする） |

### 雛形の外の対象

#1973本文が調査の台帳に含めるよう求める対象のうち、仕様書の雛形の外にあるもの。配布物の記述は`grep -rli`（語：SBOM、lockfile、coverage、compose、workflow、help、権限表、設定の正本、graph）で探し、当たった行を読んだ（確認済み）。扱いは推論。

| 対象 | 配布物の記述 | 既存ツールの候補 | 扱い |
| --- | --- | --- | --- |
| lockfile・SBOM | `security-evidence`（SBOM・inventoryの照合）、`verification-and-security.md`（コンテナのSBOM） | 各package管理のlockfile、CycloneDX等の生成器 | 参照。生成と検証は`security-evidence`が扱う。#1973で重複して扱わない |
| テスト結果・coverage | `verification-and-security.md`（coverageと未検証範囲を定める）、`equivalence-and-reuse.md`（coverageの計装と集計） | test runnerの報告（JUnit XML等） | 雛形の`15_要件追跡/00_追跡表`への投影だけが候補（classification.mdの一部機械） |
| 設定schema | `contracts-and-ui.md`（設定ごとの正本schema・生成方向） | JSON Schema等 | 案内あり |
| CLIのhelp・option | `foundation-decisions.md`「共通コマンド」はMakefile等の入口とhelpの用意だけ | CLIの定義（引数parserの宣言） | 不足の候補。雛形`06_外部インターフェース/02`のCLIの契約へ投影できる |
| CI workflow・jobの依存 | `verification-optimization`（CIのテスト構成・費用・runner） | workflow定義の読取り | 不足の候補（図・一覧への投影）。CIの時間・費用は#1969 |
| Docker Compose・配布manifest | `containers-and-worktrees.md`（Composeの割当て・独立性） | `docker compose config`（解決済み設定） | 不足の候補（雛形`03_アーキテクチャ/02`への投影）。秘密・環境値の除外が要る |
| 状態機械 | - | 状態機械の定義 | 雛形`04_機能/02`（classification.mdの主に機械） |
| 権限matrix | 権限表の生成の記述は0件 | 権限をコード・設定で持つ場合のpolicy定義 | 雛形`10_セキュリティ/01`（一部機械） |
| ジョブ・イベント・queue | イベントのschemaは`contracts-and-ui.md`（正本schema・生成方向）。ジョブ・queueの定義からの投影は記述なし | scheduler・queue・AsyncAPIの定義 | 雛形`06_外部インターフェース/03`・`08`（一部機械） |
| module・API call・依存graph | `contract-enforcement`の反例「依存方向・循環」（実解決に合わせたgraph） | 言語ごとの依存解析ツール | 検査は案内あり。図への投影は雛形`03_アーキテクチャ/00`（一部機械） |
| 要求IDとテスト・実装の追跡 | 雛形`15_要件追跡/00` | テストのID tagと報告 | 一部機械 |
| 運用設定（監視・backup） | - | alert rule・backup設定のIaC | 雛形`12_運用保守/01`・`02`（一部機械） |

### 既存の評価資産

- React+Viteのfixtureは、このrepoに無い。`docs/evidence/`の`package.json`で`"vite"`を持つものは0件。#1880のfixture（`1880-frontend-prototype/fixtures/A`〜`C`）はNext.js 16.4.6・React 19.3.1で、lockfileと版の固定の形は再利用できる。
- 生成のツール（`terraform`・`tofu`・`psql`等）はこの機器に無い。Dockerは使えるが、imageの取得は外部OSSの取得に当たる。

### 関連Issueと境界

状態は[`probe/related-state.tsv`](probe/related-state.tsv)（2026-12-01T22:4xZ）。

| Issue・PR | 状態 | #1973での扱い |
| --- | --- | --- |
| #1827（PR #1831）置き場の表 | closed | 情報の種類の一覧（30行）をこの分類の入力に使った。表の列を変える場合は`spec-check`と利用者のコピーとの互換性を扱う |
| #1830（PR #1851）`spec-check` | closed | 表の読取りの関数を`collect-specs.mjs`で再利用した。仕様書の中の参照の検査は再実装しない |
| #1832（PR #1838）現在の事実だけを書く | closed | 生成物も「現在の事実」の投影として扱い、経緯は変更履歴に置く規則と両立させる |
| #1836（PR #1839）先行決定、`src/infra` | closed | 先行決定の対象に「生成の正本」を入れる経路として再利用（`project-foundation`の「今決める」に既に「設定/生成の正本」がある） |
| #1880（PR #1894・#1907・#1918）フロントエンド構成 | closed | 結論は不採用。fixtureの版・lockfileの固定、containerでの測定の方法を再利用する |
| #1969（PR #2009）開発基盤・ビルド・CI | open（Phase 0はmerge済み） | 段1（モデルなしのローカル測定）→段2（条件付きの有料試行）の計画の形、外部OSSの導入を合意の後に行う扱いを再利用した。生成の工程の時間・CIの費用の最適化は#1969・`verification-optimization`の範囲で、#1973は生成と同期の正しさを扱う |
| #2003（PR #2005、open）機械で決める判定 | open | 方法の原則として従った。#2003はASC自身の判定（merge直前の確認、Projectの状態、版の固定等のK1〜K11）を扱い、利用者のプロジェクトの成果物の生成と同期は#1973が扱う。照合の結果、重なる候補は無い。#2003の`A26`（`spec-check`、機械化済み）は上の#1830と同じものを指す。#2003の`K3`（評価の冒頭の版の固定）が実装されれば、段1の版の固定に使う |
| #1987・#1991 ASC全体の最適化 | open | #1987は#1973の結果を取り込む側（「成果物の正本・決定的生成・同期」）。#1991は`spec-driven-development`・`documentation-and-adrs`の関連として#1973を参照するだけで、重複は無い |

open Issueの検索で、OpenAPI・Terraform・ER図・Mermaid・schemaに当たるのは#1973だけ（#1991はschemaにも当たるが参照だけ）。検索は全履歴の網羅を保証しない。

## 推論

- 仕様書の雛形をAIが埋めるとき、書き写しと捏造が起きやすいのは「主に機械」「一部機械」の列（経路・API項目・DBの項目・ER図・ディレクトリ構成・token・IaCの台数）である。判断の列は、そもそも機械で得られないので、生成の対象にしない。
- 利用者に要るのは新しい台帳やDSLではなく、`project-foundation`の「Schemaと生成」と同じ形（正本・生成方向・生成先・検査）を、画面・DB・IaC・仕様書の欄へ条件付きで広げる短い案内である可能性が高い。置き場の表に列を足す案は、`spec-check`との互換性の費用があるので、案内だけで足りない場合の後の候補にする。
- 画面の遷移とIaCのネットワークは、静的な抽出で完全性を言えない。成果物に「静的に確定／未解決／未観測」を示す規則が、生成器の選択より重要である。
- #1969と同じく、まずモデルを使わずに既存ツールの生成の正しさと決定性を確かめ、その結果で案内の要否を決める順が、費用と手戻りが最も小さい。

## 未確認

- 既存ツール（router typegen、OpenAPIのtooling、DBのcatalogの読取り、IaCの抽出）が、代表fixtureで正しく・決定的に生成できるか。版ごとの出力の安定性。
- 利用者のAgentが現行のASCで仕様書を作るとき、書き写し・捏造がどの程度起きるか（このrepoに測定は無い）。#1973本文も「発生頻度や削減量は未実測」とする。
- ownerが想定する実際の利用者プロジェクト（React+Vite・API・DB・IaCの組合せ）。
- 生成物をcommitするか、オンデマンドで生成するかの、利用者ごとの適否。

## 追加評価の計画案

推奨案であり、合意前には実行しない。採否の閾値は#1973本文のとおり、測定の後ではなく計画の時点でownerと合意する。

### 段1：モデルを使わないローカルの生成・同期の検証

| 項目 | 推奨案 |
| --- | --- |
| 目的 | 既存ツールだけで、必要な成果物を正しく・決定的に生成し、正本の変更・手編集・古い出力をCIで検出できるかを判定する。足りない部分だけを案内・実装の候補にする |
| 代表fixture | F1：React+Vite。file-basedのルーター（TanStack Router）と宣言的なルーター（React Router）の2種。正解の画面一覧・遷移表を先に固定し、負例（動的な`navigate`、guardによるredirect、モーダル、外部遷移、到達不能なroute）を入れる。F2：OpenAPIのSchema First（一覧・項目表・型の生成、破壊的変更の検出）。F3：SQLite（この機器にある）でmigrationを適用した隔離DBのcatalogから項目表・`erDiagram`。PostgreSQLは段1に入れない。F4：Terraform（またはOpenTofu）の、cloudに接続しないprovider（`local`・`null`等）だけの構成から、module・resource・依存・`count`の限界を抽出。対照：仕様書の要らない小さいCLI案件（生成を勧めないことを確かめる） |
| 環境 | この機器。npmの依存・Terraform（またはOpenTofu）を、版とchecksumを固定して専用の一時directoryへ置く。利用者のglobal設定は変えない。有料の環境・cloudへの接続・applyはしない |
| 場面 | 初回生成、正本の変更→再生成→差分、生成物の手編集、route・tableの削除とrenameによる孤児、生成器の失敗・中断、同じ入力での再生成（3回） |
| 正しさのoracle | 手で固定した正解表（F1の画面・遷移、F3のcolumn・FK）と、故意の不整合の注入。生成器の出力を正解の根拠にしない |
| 予算 | モデルの費用0 USD。機器の時間は4時間まで、ディスクは10GBまで。超えたら止めて報告する |
| 正解表 | 測る前に、項目ごと（画面・遷移・column・FK・resource）に「静的に確定」か「動的（観測が要る）」かを正解表で固定する。生成器の出力を見て分類を変えない。目安の件数は、F1が画面12・静的な遷移20・動的な遷移6、F2がoperation 10、F3がcolumn 30・FK 6、F4がresource 10 |
| 採否の閾値 | fixtureごとに、正解表の「静的に確定」の集合を分母として、誤生成（正解に無い画面・遷移・column・関係）が0件、再現率95%以上（取りこぼしの上限は分母×0.05の切捨て。上の件数ではF1（32件）・F3（36件）が1件まで、F2（10件）・F4（10件）が0件）。「静的に確定」の項目を生成器が「未解決」と出したものは取りこぼしに数える。「動的」の項目は「未解決・未観測」と示す割合を記録し、存在しないと断定した場合は誤りに数える。同じ入力の3回の再生成が正規化後に一致。注入した不整合（手編集・古い出力・孤児）の検出が100%。公開する生成物に秘密・環境識別情報が0件 |
| 結果の扱い | 既存ツールで閾値を満たす成果物は「既存ツールで足りる」として案内の候補だけに残す。満たさない成果物は、薄い変換scriptが要るか、対象外にするかを段1の記録で判断する |

### 段2：モデルの試行（段1で必要になった場合だけ）

段1で既存ツールが使え、しかも現行のSkillの案内ではAgentが生成を選ばず書き写すと考えられる場合だけ、#1932の評価基盤（`docs/evidence/shared-harness`）で「現行のASC」と「条件付きの案内を足したASC」を比べる。課題はF1・F2の仕様書の作成と、正本の変更後の更新。評価は誤生成の件数、正解に対する再現率、不整合の検出、token・時間。対照（仕様書の要らない案件、非該当の技術）で不要な生成・読込みが0件、追加のtokenが+5%以内であることを必須にする。計画（試行数・モデルID・予算の上限）は段1の後に別に示して合意を得る。現時点の目安は25 USD以内（#1976の36試行が22.26 USD）。

### 分割の推奨案

段1の結果が出るまで子課題は作らない。段1で案内・実装が必要と分かった場合の分け方の推奨は、(a) 画面の経路・遷移（F1）、(b) API・DB（F2・F3。既存の「Schemaと生成」の拡張）、(c) IaC（F4）、(d) 仕様書の雛形との接続（生成物の参照の書き方・provenance。置き場の表の列の変更を含む場合は`spec-check`の互換性も）。(d)は(a)〜(c)の少なくとも1つで効果が確認された後にする。

## ownerへの問い

**#1973の段1を、次の推奨案で進めてよいか。**

1. 代表fixtureと適用技術・出力：推奨は[段1の表](#段1モデルを使わないローカルの生成同期の検証)のF1〜F4と対照。ownerに実際のReact+Vite・API・DB・IaCの案件があれば、そのrepositoryの名前（完全SHAで固定する）を優先する。出力はMarkdownの表とMermaidの図とする。理由：#1973の完了の基準は実際の利用者プロジェクトか代表fixtureでの実証を求め、実案件が最も強い根拠になる。
2. 外部OSSの取得：推奨は許可。npmの依存（Vite・React・2種のルーター・OpenAPIのtooling）とTerraform（またはOpenTofu）を、版とchecksumを固定して専用の一時directoryへ取得する。外部への接続は、npm registryと、Terraformの`init`による`local`・`null`等のproviderのregistryからの取得に限る（cloudへの接続・apply・有料の環境は使わない）。npmは`--ignore-scripts`で導入し、install scriptが要るpackageは理由を記録して個別に許す。取得する各packageとproviderの取得元・版・ライセンスを記録し、供給網の確認は`security-evidence`の手順で行う。理由：モデルの費用を使わずに生成の正しさと決定性を測れ、利用者環境を変えない。
3. 採否の閾値：推奨は段1の表のとおり（正解表で静的・動的を測る前に固定、誤生成0件、再現率95%以上、未解決・未観測の明示、再生成の一致、注入した不整合の検出100%、秘密0件）。理由：#1973の「推測を実装事実にしない」「1回の観測から完全性を主張しない」を数値にした。
4. 段1の予算：推奨はモデルの費用0 USD、機器の時間4時間、ディスク10GBまで。超えたら止めて報告する。理由：既存ツールの出力の確認が中心で、build・DBの規模は小さい。
5. 段2（有料のモデル試行）：推奨は、段1で既存ツールが使えると確認された場合だけ、計画を別に示して合意を得ること（目安25 USD以内）。理由：生成が正しくできない段階で案内を評価しても、利用者の不整合は減らない。
6. 分割：推奨は[分割の推奨案](#分割の推奨案)のとおり、段1の結果が出るまで子課題を作らないこと。理由：どの成果物で既存ツールが足りるかで、要る子課題が変わる。

#1973の未決のうち、生成契約の形式・知識の配置・配布方式は、段1の結果（既存ツールで足りる範囲と、足りない部分の形）を見てから決める。今決めると、測る前に形を固定することになる。

回答があるまで段1は始めない（外部OSSの取得を伴うため）。仮置きで進める作業は無い。

## 公開した記録

この記録（`README.md`）、[`classification.md`](classification.md)（雛形ごとの分類。推論）、`probe/`の収集script（`collect-specs.mjs`）と3つの結果（`spec-files.tsv`・`placement.tsv`・`related-state.tsv`）。生の実行記録（tool log・trace）は含めない。`skills/asc/SKILL.md`は変えていない。
