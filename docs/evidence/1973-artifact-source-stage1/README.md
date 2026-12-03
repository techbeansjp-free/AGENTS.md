<!-- evidence-summary: 開発成果物の生成の段1（モデルを使わない既存ツールの測定、0 USD）。計画・正解表・閾値を測る前に固定。DB（SQLiteのcatalog）とIaC（Terraformのplan・graph）は既存ツールだけで誤生成0・再現率100%・再生成一致・不整合の検出100%。画面は既存ツールで足りるが遷移は既存ツールが無く、公式ASTの薄いscriptで閾値を満たした。OpenAPIは型の生成物へのexampleの混入と、破壊的変更の検出ツールの3.1未対応で不合格。段2の計画案とownerへの問いを記録 -->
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

## 結果（ここから測定の後に記録）

計画・正解表・閾値は`d5f730932`で固定し、生成・測定のscriptとlockfileは`c753e9af7`で足した（どちらも本測定の前）。1回目の本測定（2026-12-02T00:01Z、結果`a6dbdc6f0`）の後、独立レビューの指摘で生成・測定のscriptを直し（下の「独立レビューによる是正」）、同じ正解表・閾値で全体を測り直した。下の数値は測り直し（`node probe/run.mjs <scratch> results`、2026-12-02T00:20:49Z〜00:23:50Z、この機器）の結果で、判定は1回目と同じだった。原始の結果は[`results/results.json`](results/results.json)（作業directoryのpathは`<scratch>`等に伏せ、エラーはstack traceを除いた行だけ）、1回目の生成物（Markdown）は[`results/generated/`](results/generated/)。fixtureごとの総合の合否と不合格の理由は`results.json`の`overall`にscriptが出す。

### 結論

| fixture | 判定 | 理由 |
| --- | --- | --- |
| F1a（TanStack Router） | **薄い変換scriptが要る** | 画面は既存ツール（`tsr generate`のroute tree）だけで12/12。遷移を出す既存ツールは無く、既存ツールだけの再現率は12/32。TypeScript Compiler APIの薄いscriptを足すと32/32・誤生成0・動的6/6を未解決と明示し、全ての閾値を満たした |
| F1b（React Router） | **薄い変換scriptが要る** | 同上（`react-router routes --json`で画面12/12、scriptを足して32/32） |
| F2（OpenAPI） | **足りない**（閾値2つが不合格） | 操作の事実は既存ツールでも投影でも10/10・誤生成0。不合格は、(1) `openapi-typescript`が型の生成物（`api.d.ts`）のJSDocへschemaの`example`の値（秘密の目印）を写した（混入1件）、(2) `openapi-diff` 0.24.1がOpenAPI 3.1を読めず（"Unsupported OpenAPI version: 3.1.0"）、破壊的変更B1・B2を検出できなかった |
| F3（SQLite） | **既存ツールで足りる** | `sqlite3`のcatalog（`pragma`）の1対1の投影で36/36・誤生成0。削除・改名した列、削除した表、view、`sqlite_sequence`、行のデータは出なかった。drift（I4）を検出し、driftの無い実DBでは`check`が通った |
| F4（Terraform） | **既存ツールで足りる** | `terraform show -json`の`resource_changes`と`terraform graph`で15/15・誤生成0、計画時に未確定の属性3/3を示した。planのJSONにはsensitiveな値の目印が平文で3か所入っていた（`run.mjs`が数えた）。生成物は値を出さない投影にしたので混入0 |
| C0（対照） | 合格 | 検出された生成器0、生成物0件。依存の取得0件は、`package.json`に依存が無く生成器がnpmを呼ばないことからの推論（取得を観測したのではない） |

F2とF4は、どちらも生成器の既定のままだと秘密が漏れる点で同じである。違いは計画の数え方による：F2は既存ツールの生成物`api.d.ts`を公開する生成物に数え（計画の「決定性」の節のとおり）、F4はplanのJSONを公開する生成物にしない投影にした。F2は秘密を除いても、B1・B2を検出できないので判定は変わらない。

### fixtureごとの指標

| fixture | 再現率（静的に確定） | 誤生成 | 動的を未解決と明示 | 再生成3回の一致 | 注入した不整合の検出 | 正本を変えない`check` | 秘密・環境識別情報の混入 | 既存ツールだけの再現率 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| F1a | 32/32（100%） | 0 | 6/6 | 一致 | 4/4（I1〜I4） | 通過 | 0 | 12/32（遷移の既存ツールが無い） |
| F1b | 32/32（100%） | 0 | 6/6 | 一致 | 3/3（I1〜I3） | 通過 | 0 | 12/32（同上） |
| F2 | 10/10（100%） | 0 | 対象なし | 一致 | **3/5**（I1〜I3は検出、B1・B2は未検出） | 通過 | **1**（`tool/api.d.ts`） | 10/10（method・path・operationIdだけ。認証・status・非推奨は型に無い） |
| F3 | 36/36（100%） | 0 | 対象なし | 一致 | 4/4（I1〜I4） | 通過（driftの無い実DBも通過） | 0 | 36/36（投影と同じ採点。独立の測定ではない） |
| F4 | 15/15（100%） | 0 | 3/3 | 一致 | 3/3（I1〜I3） | 通過 | 0 | 15/15（resourceは投影と同じ採点、依存はDOTで独立に測った） |

注入は全体で19件（`check`によるもの17件、`openapi-diff`によるもの2件）で、検出は17件。

- 再生成の一致：fixtureごとに新しい一時directoryで3回、環境（`TZ`・`LANG`・`LC_ALL`）を変えて生成し、生成物（既存ツールの生成物`routeTree.gen.ts`・`routes.json`・`api.d.ts`・`graph.dot`を含む）が3回とも同じだった。正規化の前のbyte（sha256）も3回とも同じだった。
- 誤検出の対照：全fixtureで、正本を変えずに`check`を実行すると通過した（差分0）。
- 負例：F1のモーダル・コメントの中のLink・遷移でない文字列・到達不能なrouteへの遷移は出ず、外部へのリンクは「外部への遷移」に分けて出た。動的な箇所から静的な遷移を作った行は0（目印の行で照合）。F2の`webhooks`は操作の表に出なかった（`openapi-typescript`の型には`webhooks`として出る。表の照合は`paths`だけ）。
- 手編集（I1）の行は、`run.mjs`が各生成物の**最後の表**に足した（F1は「外部への遷移」、F2は操作、F3は「ビュー」、F4はresourceの表）。計画の表の書き方（「遷移の表」「列の表」）と違うが、`check`はfile全体を比べるので検出の結果に影響しない。
- F2の非破壊の変更（NB1）も、同じ理由（3.1を読めない）で`openapi-diff`は判定できなかった（終了コード1）。
- 失敗（記録だけ）：5つのfixtureとも、正本の構文の誤りで生成は失敗を返し（終了コード1）、commit済みの生成物は変わらず、出力先の一時directory（`.tmp-`）と作業directoryの一時file（`.generated-`・`.diff-`）は残らなかった。既存ツールが作業directoryに書くもの（`tsr`の`routeTree.gen.ts`、`.terraform`）は検査していない。F1aは`tsr generate`がroute fileの構文の誤りで止まった（TypeScriptのASTは誤りに寛容なので、route treeの生成器が止めた）。
- 時間（判定には使わない。同じ機器で別の計測が動いていた）：1回の生成はF1a 3〜7秒、F1b 4〜10秒、F2 6〜8秒、F3 0.5秒、F4 3〜5秒。全体（18回の生成、注入19件、対照、失敗5件）は3分1秒。

### 解釈（推論）

- **機械で正しく決定的に作れる範囲は広い**：画面一覧、DBの項目表とER図、IaCのresourceと依存は、既存ツールの構造化された出力を表とMermaidへ1対1に写すだけで、誤生成0・再生成の一致・不整合の検出100%を満たした。AIに書かせる理由は、このfixtureの範囲では無い。
- **画面遷移は既存ツールが無い**：route treeは遷移ではない（#1973本文のとおり）。公式のASTで`Link`・`navigate`・`redirect`等を取り出す薄いscriptで、静的な遷移は取りこぼし0、動的な遷移は6/6を「未解決」と根拠付きで示せた。ただし同じ担当がfixtureと出力を見て書いたscriptで、一般の利用者のコード（独自のwrapper、別名のimport、遷移の定義を別moduleに置く等）での再現率は示さない（限界）。
- **生成物の公開範囲は、生成器の既定に任せると漏れる**：`openapi-typescript`はschemaの`example`をJSDocへ写し、`terraform show -json`はsensitiveな値を平文で含む。Markdownへの投影で値を出さないこと、既存ツールの生成物を公開する場合は秘密の検査を通すことが要る。
- **破壊的変更の検出は、ツールの対応版を確かめる必要がある**：`openapi-diff` 0.24.1（npmの`latest`）はOpenAPI 3.1に未対応だった。npmで探した範囲（`npm view`で3つ）では、許可の範囲で動かせる代わりは無かった：`@pb33f/openapi-changes` 0.4.4はpostinstallで本体（Goのbinary）を取得する作り、`@useoptic/optic` 1.0.9は依存に`@segment/analytics-node`・`@sentry/node`を持ち外部へ送信し得る、npmの`oasdiff`は版`0.0.1-security`の置換えのpackageだった。どれも実行していない。網羅的な探索ではない。
- **`check`（再生成して比べる）は単純で強い**：手編集・古い出力・孤児・driftを全件検出し、正本を変えない対照では誤検出0だった。

### 取得したもの（取得元・版・ライセンス）

| 取得物 | 取得元 | 版・checksum | ライセンス |
| --- | --- | --- | --- |
| F1aのnpm依存（直接9、全118） | npm registry | [`fixtures/F1a-tanstack/package-lock.json`](fixtures/F1a-tanstack/package-lock.json)（各packageの`integrity`） | 直接：MIT（`typescript`はApache-2.0）。全体：MIT 92・MPL-2.0 12・ISC 6・Apache-2.0 3・BSD-3-Clause 2・CC-BY-4.0 1・Unlicense 1・0BSD 1 |
| F1bのnpm依存（直接8、全115） | npm registry | [`fixtures/F1b-react-router/package-lock.json`](fixtures/F1b-react-router/package-lock.json) | 直接：MIT（`typescript`はApache-2.0）。全体：MIT 89・MPL-2.0 12・ISC 7・Apache-2.0 3・BSD-3-Clause 1・CC-BY-4.0 1・Unlicense 1・0BSD 1 |
| F2のnpm依存（直接4、全92） | npm registry | [`fixtures/F2-openapi/package-lock.json`](fixtures/F2-openapi/package-lock.json) | 直接：`openapi-typescript` MIT、`openapi-diff` Apache-2.0、`typescript` Apache-2.0、`yaml` ISC。全体：MIT 77・Apache-2.0 6・ISC 6・BSD-3-Clause 1・Python-2.0 1・(MIT OR CC0-1.0) 1 |
| Terraform 1.17.1（darwin_amd64） | `releases.hashicorp.com` | zipのsha256 `fde92387cf9c0de74255003c85291f8fbede54585c10d0635ca7a43633d4d171`（同じ取得元の`SHA256SUMS`と一致）。GPGの署名は、この機器に`gpg`が無く未検証 | BUSL-1.1（同梱の`LICENSE.txt`） |
| provider `hashicorp/local` 2.9.1・`hashicorp/null` 3.3.2 | `registry.terraform.io`（配布元`releases.hashicorp.com`） | [`fixtures/F4-terraform/.terraform.lock.hcl`](fixtures/F4-terraform/.terraform.lock.hcl)のhash | MPL-2.0（公開されている版のライセンス。取得物の中にLICENSEのfileが無く、この機器では確かめていない） |

- 版は、2026-11-18（2週間前）より前に公開され、この機器のNode（nodenvにある24.11.0。利用者のglobal設定は変えず、pathで指定）の`engines`に合う最新を選んだ（`typescript`は5系の最新5.9.3。Compiler APIの互換のため）。
- `--ignore-scripts`で飛ばしたinstall scriptは`fsevents@2.3.3`（macOSのfile監視、optional）だけで、生成に使っていない。
- `npm audit --package-lock-only`は3つとも脆弱性0件。`npm audit signatures`は、F1a 118件・F1b 85件・F2 92件を監査し、全て署名を検証（失敗0件）。F1bはlockfileの記録のうち他のplatform用のoptional package 27件（`@rolldown/binding-*`・`lightningcss-*`等）が`node_modules`に無く、監査は実際に入ったpackageが対象（件数の残りの差と、F1aが全118件を監査した理由は特定していない）。
- 一時directoryの使用量は最大約0.8GB。

### 許可の範囲からの逸脱（記録）

1. 探索の段階で`npx tsc`を実行し、依存の木が欠けていたため、npmが固定外の`tsc@2.0.4`（TypeScriptの名を使った案内だけのpackage）をnpm registryから取得して実行した（案内の文を表示しただけ）。`--ignore-scripts`は付けていなかったが、このpackageに`scripts`は無い（`npm view tsc@2.0.4 scripts`が空）。接続先はnpm registryの範囲だが、版を固定していない取得である。以後は`node_modules/.bin`を直接呼び、npxのcacheを消した。
2. 取得直後の`terraform version`が、版の確認のため`checkpoint-api.hashicorp.com`へ1回接続した。許可した接続先（npm registryとprovider registry）の外。以後は`CHECKPOINT_DISABLE=1`で止めた。
3. F1bの依存の木が、探索中に一部欠けた（原因は未特定）。lockfileから`npm ci --ignore-scripts`で入れ直し、本測定はその木で行った。
4. OpenAPIの差分ツールの代わりを探すため、npm registryへ`npm view`（metadataの参照だけ。取得・実行はしていない）を行った。

cloudへの接続・apply・有料の環境は使っていない。モデルの費用は0 USD（独立レビューは除く。レビューはASCの通常の手順で、測定ではない）。

### 独立レビューによる是正

独立レビュー（`host-session claude`、読取り専用・`--restricted`、対象HEAD `a6dbdc6f0`、差分のsha256 `077a3f0e…4371`）はHigh 0・Medium 5・Low 10を挙げた（数え直した正解表に誤り無し、判定の当てはめは計画どおり）。是正したもの：

| 指摘 | 是正 |
| --- | --- |
| F3のdrift検査は、実DBから生成すると見出しの「生成元」が変わり、driftが無くても必ず差が出る。誤検出は測っていない（Medium） | 見出しを両方で同じにした。全fixtureに「正本を変えない`check`」、F3に「driftの無い実DBの`check`」の対照を足し、全て通過 |
| 注入の件数の誤り（14件→19件）（Medium） | 直した |
| planのJSONの秘密の件数に根拠が無い（Medium） | `run.mjs`で数えて記録（3か所） |
| 「npmで最新」「代わりが無かった」の探索範囲が無い（Medium） | 探した範囲（3候補）と、許可の範囲で動かせない理由を書いた |
| `skills/asc/SKILL.md`のbyte数の前後が無い（Medium） | 下の「公開した記録」に書いた |
| ER図の`PK FK`はMermaidの構文の誤り（対象外の指摘、Medium） | `PK, FK`とカンマで区切った |
| 動的な箇所から作った静的な行を誤生成に数えない（Low） | 目印の行と照合して誤生成に数えるようにした（0件） |
| 総合の合否がscriptに無い（Low） | `results.json`の`overall`に出した |
| LFの正規化の記述、失敗の検査の範囲、手編集の行の位置、C0の依存の取得、既存ツールだけの数値の独立性、F2とF4の非対称、F1bの署名の件数、`tsc@2.0.4`のinstall script（Low） | 本文を測ったとおりに直した。正規化の前のbyteの一致も測った |
| `LIKE 'sqlite_%'`の`_`が任意の1文字に一致する（Low） | `ESCAPE`を付けた |
| 生の実行記録に近いstack trace（Low） | エラーの行だけを残すようにした |
| 遷移の種類（`kind`）・ER図の型とkeyの印を照合していない（Low） | 未確認に書いた（今回の判定には影響しない） |

### 段2の要否と計画案（実行しない）

計画の規則どおり、既存ツールが使えると確認されたfixture（F1a・F1b：薄いscriptが要る、F3・F4：既存ツールで足りる）があるので、計画案を書く。**推奨は、段2を行う前に、薄いscript（F1の遷移）をどこに置くか（利用者のproject側に置く例として案内するか、置かないか）をownerが決めること**。段2は「現行のASC」と「条件付きの案内を足したASC」でAgentが書き写しをやめて生成を選ぶかを測るもので、F1の遷移はscriptの置き場が決まらないと案内の中身が決まらない。

| 項目 | 計画案 |
| --- | --- |
| 比べる条件 | A：現行のASC。B：Aに短い条件付きの案内（正本・既存ツール・投影・`check`・値を出さない・未解決の明示）を足したもの。案内はreferenceに置き、毎回読む`SKILL.md`は増やさない |
| 課題 | F3（DBの項目表とER図を作り、migrationを足した後に更新する）、F4（IaCの構成表と依存図）、F1a（画面一覧と遷移。遷移のscriptを案内に含める場合だけ）。対照：C0（仕様書を作らない） |
| 試行数 | 課題3×条件2×3回＋対照1×条件2×3回＝24試行（F1aを外す場合は18試行） |
| 評価 | 段1と同じ正解表・測定script（誤生成・再現率・未解決の明示・秘密の混入・`check`の有無）、token・時間。対照で不要な生成・読込みが0件、Bの追加tokenがAの+5%以内を必須にする |
| 基盤 | `docs/evidence/shared-harness`（#1932）。harnessはIssueごとにコピーしない |
| 予算 | 上限25 USD（#1976の36試行が22.26 USD）。モデルIDと推論の設定は`subagent-model-selection`で決め、ownerの合意の後に固定する |
| F2の扱い | 段2から外す。破壊的変更の検出ツールの3.1対応と、型の生成物への`example`の混入の扱いを先に決める（下の問い2） |

子課題は作っていない（ownerの決定のとおり段1の結果まで作らない）。段1の結果からの分割の推奨は、Phase 0の(a)画面（F1、薄いscriptの置き場の判断を含む）、(b)API・DB（F3は既存ツールで足りる。F2は破壊的変更の検出と秘密の混入が未解決）、(c)IaC（F4は既存ツールで足りる）、(d)仕様書の雛形との接続。

## 未確認

- Mermaidの図の構文の検証（描画器・parserを導入していない）。測ったのは、図の辺・列が表と同じ集合であることだけ。ER図の型・keyの印、遷移の種類（`kind`）は照合していない。
- 動的な遷移の実行時の観測（E2E）。示したのは「未解決」と明示できることだけ。
- 薄いscript（F1の遷移）の、このfixture以外のコードでの再現率。
- OpenAPI 3.1に対応した破壊的変更の検出ツール（`oasdiff`のGitHubの配布物等）。許可した取得元の外。
- OpenTofu、PostgreSQL等の別のDB、cloudのprovider（unknown値・外部data sourceが多い構成）。
- Terraformの本体のGPGの署名、providerのライセンスfileの中身。
- 利用者のAgentが現行のASCで仕様書を作るとき、書き写し・捏造がどの程度起きるか（段2の対象）。
- repositoryの`npm test`のうち`test/test_package.mjs`の3件（npm packの出力のJSONの解釈）は、この機器ではbase（`c5514da32`）でも同じく失敗する。この変更（`docs/evidence/`だけ）とは無関係と判断した。

## ownerへの問い

1. **段2を行うか、行う場合にF1の遷移の薄いscriptを案内に含めるか。** 推奨：段2の前に、薄いscriptは「利用者のprojectに置く例」として案内に含めず、F3・F4（既存ツールで足りる）と対照C0だけで段2を行う（18試行、上限25 USD）。理由：F3・F4は既存ツールだけで閾値を満たし、案内の効果だけを測れる。F1の遷移のscriptは同じ担当がfixtureに合わせて書いたもので、配布や案内の形を決める前に一般のコードでの再現率を確かめる必要がある。
2. **F2の破壊的変更の検出ツールを追加で測るか。** 推奨：段2とは別に、OpenAPI 3.1に対応する`oasdiff`（GitHubの配布物、Apache-2.0）を版とchecksumを固定して取得し、段1と同じ注入（B1・B2・NB1）を0 USDで測ることを許可する。理由：F2の不合格の1つはツールの版の対応の問題で、npmで探した範囲では、許可の範囲（npm registryだけ、install scriptなし、外部送信なし）で動かせる代わりが無かった。もう1つの不合格（`example`の型への混入）は、案内で「`example`に秘密を書かない・生成物を秘密の検査に通す」とすれば足りる見込みで、追加の取得は要らない。

## 公開した記録

この記録（`README.md`）、fixture（`fixtures/`。TSX等と`.env`はJSONに格納）、正解表（`ground-truth/`）、生成・測定のscript（`probe/`）、結果（`results/results.json`と1回目のMarkdownの生成物`results/generated/`）。既存ツールの生成物（`routeTree.gen.ts`・`api.d.ts`・planのJSON等）と生の実行記録は含めない。`skills/asc/SKILL.md`は変えていない（変更の前後とも35,459 byte。毎回読む部分の増加は0）。
