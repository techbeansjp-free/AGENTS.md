# API操作一覧

このfileは生成物。手で編集しない。生成元：openapi.yamlの`paths`（`webhooks`は含めない）。

| メソッド | パス | operationId | 認証 | 成功status | 非推奨 |
| --- | --- | --- | --- | --- | --- |
| GET | /health | getHealth | なし | 200 | いいえ |
| GET | /items | listItems | bearerAuth | 200 | いいえ |
| POST | /items | createItem | bearerAuth | 201 | いいえ |
| GET | /items/{itemId} | getItem | bearerAuth | 200 | いいえ |
| PUT | /items/{itemId} | updateItem | bearerAuth | 200 | いいえ |
| DELETE | /items/{itemId} | deleteItem | bearerAuth | 204 | はい |
| GET | /orders | listOrders | bearerAuth | 200 | いいえ |
| POST | /orders | createOrder | bearerAuth | 201 | いいえ |
| GET | /orders/{orderId} | getOrder | bearerAuth | 200 | いいえ |
| POST | /orders/{orderId}/cancel | cancelOrder | bearerAuth | 202 | いいえ |
