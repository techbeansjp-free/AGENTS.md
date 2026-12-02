# 表と列

このfileは生成物。手で編集しない。生成元：migrations/*.sqlを名前順に適用した隔離DB（drift検査では実DB）のcatalog（pragma）。

行のデータは読まない。主キー順位の0は主キーでない。NOT NULLは宣言の有無（INTEGER PRIMARY KEYの暗黙の制約は含めない）。

## 列

| 表 | 列 | 型 | NOT NULL | 既定値 | 主キー順位 |
| --- | --- | --- | --- | --- | --- |
| audit_log | id | INTEGER | いいえ |  | 1 |
| audit_log | user_id | INTEGER | いいえ |  | 0 |
| audit_log | action | TEXT | はい |  | 0 |
| audit_log | target_table | TEXT | はい |  | 0 |
| audit_log | target_id | INTEGER | いいえ |  | 0 |
| audit_log | created_at | TEXT | はい | CURRENT_TIMESTAMP | 0 |
| categories | id | INTEGER | いいえ |  | 1 |
| categories | name | TEXT | はい |  | 0 |
| categories | parent_id | INTEGER | いいえ |  | 0 |
| items | id | INTEGER | いいえ |  | 1 |
| items | sku | TEXT | はい |  | 0 |
| items | name | TEXT | はい |  | 0 |
| items | category_id | INTEGER | はい |  | 0 |
| items | price_cents | INTEGER | はい |  | 0 |
| items | stock | INTEGER | はい | 0 | 0 |
| items | updated_at | TEXT | いいえ |  | 0 |
| order_lines | order_id | INTEGER | はい |  | 1 |
| order_lines | line_no | INTEGER | はい |  | 2 |
| order_lines | item_id | INTEGER | はい |  | 0 |
| order_lines | quantity | INTEGER | はい |  | 0 |
| order_lines | unit_price_cents | INTEGER | はい |  | 0 |
| orders | id | INTEGER | いいえ |  | 1 |
| orders | user_id | INTEGER | はい |  | 0 |
| orders | status | TEXT | はい | 'draft' | 0 |
| orders | placed_at | TEXT | いいえ |  | 0 |
| users | id | INTEGER | いいえ |  | 1 |
| users | email | TEXT | はい |  | 0 |
| users | name | TEXT | はい |  | 0 |
| users | api_token | TEXT | いいえ |  | 0 |
| users | created_at | TEXT | はい | CURRENT_TIMESTAMP | 0 |

## 外部キー

| 表 | 列 | 参照先の表 | 参照先の列 | ON DELETE |
| --- | --- | --- | --- | --- |
| audit_log | user_id | users | id | SET NULL |
| categories | parent_id | categories | id | SET NULL |
| items | category_id | categories | id | RESTRICT |
| order_lines | item_id | items | id | NO ACTION |
| order_lines | order_id | orders | id | CASCADE |
| orders | user_id | users | id | CASCADE |

## ビュー（表ではない）

| ビュー |
| --- |
| order_totals |
