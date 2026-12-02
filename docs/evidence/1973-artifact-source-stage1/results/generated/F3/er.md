# ER図

このfileは生成物。手で編集しない。生成元：migrations/*.sqlを名前順に適用した隔離DB（drift検査では実DB）のcatalog（pragma）。

```mermaid
erDiagram
  audit_log {
    INTEGER id PK
    INTEGER user_id FK
    TEXT action
    TEXT target_table
    INTEGER target_id
    TEXT created_at
  }
  categories {
    INTEGER id PK
    TEXT name
    INTEGER parent_id FK
  }
  items {
    INTEGER id PK
    TEXT sku
    TEXT name
    INTEGER category_id FK
    INTEGER price_cents
    INTEGER stock
    TEXT updated_at
  }
  order_lines {
    INTEGER order_id PK, FK
    INTEGER line_no PK
    INTEGER item_id FK
    INTEGER quantity
    INTEGER unit_price_cents
  }
  orders {
    INTEGER id PK
    INTEGER user_id FK
    TEXT status
    TEXT placed_at
  }
  users {
    INTEGER id PK
    TEXT email
    TEXT name
    TEXT api_token
    TEXT created_at
  }
  audit_log }o--|| users : "user_id"
  categories }o--|| categories : "parent_id"
  items }o--|| categories : "category_id"
  order_lines }o--|| items : "item_id"
  order_lines }o--|| orders : "order_id"
  orders }o--|| users : "user_id"
```
