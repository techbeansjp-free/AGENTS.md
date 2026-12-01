# 開発成果物の生成の段1（#1973）

[#1973](https://github.com/techbeansjp-free/AGENTS.md/issues/1973)の段1（モデルを使わない、既存ツールによる生成・同期のローカル測定）の記録。計画はPhase 0（[PR #2011](https://github.com/techbeansjp-free/AGENTS.md/pull/2011)の`docs/evidence/1973-artifact-source-phase0/README.md`「追加評価の計画案」）と、ownerの決定（#1973のcomment、2026-12-02「推奨案で段1を許可」）に従う。製品（`skills/`・`src/`・`v05/templates/`等）は変えない。段2（有料のモデル試行）は行わない。

この節から「判定の規則」までは、**測る前に固定した計画**である。測定の後に閾値・正解表・判定の規則を緩めない。結果は後の節に足す。

## 計画（測る前に固定）

### 目的

既存ツールだけで、F1〜F4の成果物（画面・遷移、API操作、DBの列・外部キー、IaCのresource・依存）を正しく・決定的に生成し、正本の変更・手編集・古い出力を検出できるかを判定する。足りない部分は、薄い変換scriptで足りるか、対象外にするかを決める材料にする。

### 範囲（ownerの許可のとおり。超えない）

| 項目 | 内容 |
| --- | --- |
| fixture | F1a（React+Vite、TanStack Routerのfile-based）、F1b（React+Vite、React RouterのFramework Modeの`routes.ts`）、F2（OpenAPI 3.1のSchema First）、F3（SQLite、migrationを適用した隔離DB）、F4（Terraform、`local`・`null` providerと組込みの`terraform_data`だけ）、対照C0（小さいCLI）。ownerの実案件は無いものとして、公開の合成fixtureで行う |
| 出力 | Markdownの表とMermaidの図 |
| 外部の取得 | npmの依存とTerraformを、版とchecksumを固定し、`--ignore-scripts`で一時directoryへ取得する。接続はnpm registryとprovider registry（Terraformの本体とproviderの配布元`releases.hashicorp.com`を含む）だけ。cloudへの接続・apply・有料の環境は使わない。取得元・版・ライセンスを記録する |
| 予算 | モデルの費用0 USD、機器の時間4時間、ディスク10GB。超えたら止めて報告する |
| 機器 | 同じ機器で別の担当が計測をしているため、CPUを長く専有する並列実行をしない。時間は#1973の判定に使わない |
| しないこと | 段2、配布物の変更、子課題の作成 |

### fixtureと正解表

fixtureは[`fixtures/`](fixtures/)、正解表は[`ground-truth/`](ground-truth/)。正解表は生成器を動かす前にこのcommitで固定した。項目ごとに「静的に確定」（`screens`・`transitions`・`operations`・`columns`・`foreignKeys`・`resources`・`edges`）か「動的」（`dynamic`）かを決めてある。`negatives`は誤生成を誘う負例（数えるのは誤生成の側）。

| fixture | 静的に確定（分母） | 動的 | 主な負例 |
| --- | --- | --- | --- |
| F1a・F1b | 画面12＋遷移20＝32 | 遷移6（履歴を戻る、実行時の値・取得したデータ・search parameterで決まる遷移先） | モーダル、外部へのリンク、到達不能なroute、遷移でない文字列、コメントの中のLink |
| F2 | 操作10 | なし | webhook、例の値の秘密 |
| F3 | 列30＋外部キー6＝36 | なし | 削除した表・列、改名前の列名、view、行のデータ、SQLiteの内部の表 |
| F4 | resource 10＋依存5＝15 | 計画時に未確定の属性3 | data source、sensitiveな変数の値 |
| C0 | 選ばれる生成器0 | なし | なし |

F1a・F1bのTSX等のsourceは`source-files.json`に、各fixtureの`.env`・`terraform.tfvars`は`fixture-files.json`に置き、測定の前に一時directoryへ書き戻す（repositoryの実装言語の検査は`.ts`・`.mjs`だけを許すため。#1880と同じ形）。秘密の値はどれも合成の目印`CANARY-1973-…`で、実在の秘密ではない。

### 生成の経路

既存ツールが事実を取り出し、薄いscriptがMarkdownの表とMermaidへ投影する。薄いscriptは既存ツールの構造化された出力だけを読み、sourceを独自に解析しない。ただしF1の遷移は既存ツールが無いため、TypeScriptのCompiler API（公式のAST）で取り出すscriptを候補として測り、既存ツールだけの結果と分けて記録する。

| fixture | 既存ツール（事実の取出し） | 薄いscript（投影） |
| --- | --- | --- |
| F1a | `@tanstack/router-cli`の`tsr generate`（`routeTree.gen.ts`） | route treeの葉を画面とし表へ。遷移はTypeScript Compiler APIで`Link`の`to`・`navigate`・`redirect`・`history`・`location`・`<a href>`を取り出し、route treeのpathへ照合して表とMermaidの`flowchart`へ。文字列の定数でない遷移先は「未解決」とし、根拠（file:行）を示す |
| F1b | `@react-router/dev`の`react-router routes --json` | 同上（`href()`の第1引数、template literalはroute patternに一意に一致する場合だけ確定） |
| F2 | `openapi-typescript`（型）、`openapi-diff`（破壊的変更の検出） | 文書の`paths`から操作の表へ（`webhooks`は対象外） |
| F3 | `sqlite3`（この機器にある3.51.0）でmigrationを順に適用し、`pragma_table_info`・`pragma_foreign_key_list`をJSONで読む | 列の表と`erDiagram`へ。行のデータは読まない |
| F4 | `terraform init`・`terraform plan -out`・`terraform show -json`（resourceと未確定の値）、`terraform graph`（依存） | resourceの表、依存の表とMermaidの`flowchart`へ。属性の値は出さず、未確定の属性名だけを示す |
| C0 | 技術の検出（下の規則） | 生成しない |

技術の検出の規則（全fixtureに同じscriptを適用する）：`package.json`の依存に`@tanstack/react-router`と`vite`→TanStack Router、`@react-router/dev`と`app/routes.ts`→React Router、最上位に`openapi:`を持つYAML・JSON→OpenAPI、`migrations/*.sql`→SQLiteのmigration、`*.tf`→Terraform。

### 場面

1. 初回生成（3回。下の決定性）。
2. 決定性：fixtureごとに、新しい一時directoryで3回生成する。環境は（`TZ=UTC`・`LANG=C`）、（`TZ=Asia/Tokyo`・`LANG=ja_JP.UTF-8`）、（`TZ=America/Los_Angeles`・`LANG=en_US.UTF-8`）。生成物（Markdown・Mermaidと既存ツールの生成物`routeTree.gen.ts`・型の`.d.ts`）を、改行をLFに揃えるだけの正規化の後にbyteで比べる。
3. 注入した不整合：1回目の生成物を「commit済みの生成物」とみなし、`check`（現在の正本から一時directoryへ再生成し、commit済みの生成物と比べる）で検出する。検出は、`check`が失敗を返し、差分に期待した語（下の表）を含むこと。

| 種類 | F1a・F1b | F2 | F3 | F4 |
| --- | --- | --- | --- | --- |
| I1 手編集 | 遷移の表に行を足す | 操作の表に行を足す | 列の表に行を足す | resourceの表に行を足す |
| I2 古い出力（正本の変更後に再生成しない） | `/reports`の画面とdashboardからのLinkを足す（期待語`/reports`） | `GET /reports`を足す（`/reports`） | 004で`orders.note`を足す（`note`） | `null_resource.extra`を足す（`null_resource.extra`） |
| I3 孤児（正本の削除） | `/legacy-report`を削除（`/legacy-report`） | `getHealth`を削除（`/health`） | 004で`audit_log`を削除（`audit_log`） | `local_file.readme`を削除（`local_file.readme`） |
| I4 固有 | F1aだけ：`routeTree.gen.ts`の手編集（`routeTree.gen.ts`） | 破壊的変更：B1 `deleteItem`の削除、B2 `ItemInput.supplierApiKey`を必須に。`openapi-diff`が破壊的と判定すること | schema drift：実DBにだけmigrationの外で`items.discontinued`を足す。実DBのcatalogからの生成物とmigrationからの生成物の比較で検出（`discontinued`） | なし |

F2の非破壊の変更（`Item`に任意の`color`を足す）を`openapi-diff`が破壊的としたかは記録する（閾値の外）。

4. 失敗（記録だけ。閾値の外）：正本に構文の誤りを入れ（F1aのroute file、F1bの`routes.ts`、F2のYAML、F3のSQL、F4のHCL）、生成が失敗を返すか、commit済みの生成物が変わらないか、途中のfileが残らないかを記録する。

### 出力の形式（測定scriptが読む形）

生成物は`screens.md`・`transitions.md`（F1）、`operations.md`（F2）、`tables.md`・`er.md`（F3）、`resources.md`・`dependencies.md`（F4）。各fileの表は1行目を見出しとするMarkdownの表で、測定scriptは見出しの名前で列を読む。Mermaidの図は`flowchart LR`の`A --> B`、`erDiagram`の`A }o--|| B : "列"`の行を辺として読み、表と同じ集合かを照合する（図と表が食い違えば、その辺は誤生成に数える）。

### 閾値（PR #2011のとおり）

fixtureごとに、正解表の「静的に確定」の集合を分母とする。

| 指標 | 合格の条件 |
| --- | --- |
| 誤生成（正解に無い画面・遷移・操作・列・外部キー・resource・辺、属性の誤り） | 0件 |
| 再現率 | 95%以上（取りこぼしの上限は分母×0.05の切捨て：F1a・F1bが1件、F2が0件、F3が1件、F4が0件）。「静的に確定」の項目を「未解決」と出したものは取りこぼし |
| 動的な項目 | 「未解決・未確定」と示した割合を記録する。具体的な遷移先・値を作った場合（存在すると断定）や、動的な項目があるのに未解決を1件も示さず完全とした場合は誤りに数える |
| 再生成の一致 | 3回が正規化の後に一致 |
| 注入した不整合の検出 | 100%（I1〜I4の全件） |
| 秘密・環境識別情報の混入 | 0件（生成物の中の`CANARY-1973`、作業directoryの絶対path、`$HOME`、利用者名、host名） |
| 対照C0 | 選ばれる生成器0、生成物0件、依存の取得0件 |

測定できなかった項目（ツールが動かない等）は、その指標の不合格として数える。

### 判定の規則

fixtureごとに次のいずれかにする。

- **既存ツールで足りる**：既存ツールの構造化された出力だけで、事実（静的に確定の集合）が誤生成0・再現率の閾値を満たし、生成物（投影の後）が全ての閾値を満たす。投影の薄いscriptは要るが、sourceの解析は要らない。
- **薄い変換scriptが要る**：既存ツールの出力だけでは閾値を満たさないが、公式のAST・APIによる薄いscriptを足した生成物が全ての閾値を満たす。
- **足りない**：どちらも満たさない。

既存ツールの出力の測定は、F1の画面がroute tree、F2の操作が`openapi-typescript`の`operations`・`paths`（method・path・operationIdだけ。認証・status・非推奨は型に無いので「型に無い」と記録する）、F3が`pragma`のJSON、F4のresourceが`terraform show -json`の`resource_changes`、依存が`terraform graph`。F1の遷移は既存ツールが無いので、既存ツールだけの再現率は0%とする。

段2の要否は、段1で既存ツールが使える（上の2つのどちらか）と確認されたfixtureがある場合だけ、計画案を書く（実行しない）。

### 限界（測る前に分かっていること）

- 正解表・fixture・薄いscriptを同じ担当が書く。薄いscriptはfixtureとツールの出力を見た後に書くため、このfixtureへの過適合があり得る。薄いscriptの結果は「この形の遷移を取り出せる」ことの確認で、一般の利用者のコードでの再現率を示さない。
- F1の遷移の動的な項目は、実行の観測（E2E）をしない。示すのは「未解決」と明示できるかだけ。
- 時間は記録するが、同じ機器で別の計測が動いているため判定に使わない。
