# 生成できる仕様書・図

DBの項目表・ER図、IaCのresource表・依存図、API操作の一覧など、定義から機械的に取り出せる事実の仕様書・図を作る・更新するときに読む。求められていない仕様書は作らない。要求・設計意図・未決事項は機械で取り出せないので、手で書き、生成物と分ける。

- **正本は定義**：migration・DDL、IaCの定義、OpenAPI等を正本とし、仕様書はその投影にする。定義を読んで表を手で書き写さない（列の削除・改名、`count`・`for_each`、moduleの展開を取りこぼしやすい）。
- **既存ツールで事実を取り出す**：DBはmigrationを一時fileの隔離DBへ順に適用し、catalogを読む（SQLiteは`pragma_table_info`・`pragma_foreign_key_list`、PostgreSQLは`information_schema`・`pg_catalog`）。行のデータは読まない。IaCの依存は`terraform graph`で定義から取り出す（remote backendではstateを読むために接続し得る）。`terraform plan -out`と`terraform show -json`（`resource_changes`）は、cloudへ接続しない構成か、利用者が接続と認証情報の利用を許可したときだけ使う（実際のcloudのproviderではplanがrefresh・data source・remote stateのために接続する）。planのfileもsensitiveな値を平文で含むので、一時directoryに置き、使った後に消す。applyはしない。Terraformは`CHECKPOINT_DISABLE=1`で動かす。OpenAPIは文書の`paths`を読む。
- **投影は小さいscriptで**：取り出した構造化の出力だけを表・Mermaidへ写す。並びを安定させ、時刻・絶対path・利用者名を出さない。同じ入力から同じbyteになること。
- **値を出さない**：planのJSONはsensitiveな値を平文で含む。`example`・行データ・環境の値も出さない。名前・型・関係だけを出す。
- **決まらないものは未確定と書く**：計画時に決まらない属性、動的な値は「未確定」と示し、推測で埋めない。
- **再生成と`check`を残す**：生成のcommandを利用者の既存の`scripts`・Makefile等に置き、生成物の冒頭に「生成物。手で編集しない。生成元」を書く。`check`は一時directoryへ再生成してcommit済みの生成物と比べ、差があれば失敗にする。正本を変えたら再生成し、生成物を手で直さない。
