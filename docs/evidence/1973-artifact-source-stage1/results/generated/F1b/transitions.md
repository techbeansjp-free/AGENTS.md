# 画面遷移

このfileは生成物。手で編集しない。生成元：route fileのTypeScript AST（React Router（react-router routes --json）のroute treeと照合）。

遷移元の`layout:<file>`は画面でないroute。静的に確定できない遷移は「未解決」に示し、存在しないとはみなさない。実行時の観測はしていない。

## 静的に確定した遷移

| 遷移元 | 遷移先 | 種類 | 根拠 |
| --- | --- | --- | --- |
| / | /dashboard | link | app/routes/home.tsx:14 |
| / | /login | link | app/routes/home.tsx:13 |
| /dashboard | /items | link | app/routes/dashboard.tsx:8 |
| /dashboard | /orders | link | app/routes/dashboard.tsx:9 |
| /dashboard | /settings | link | app/routes/dashboard.tsx:10 |
| /items | /items/:itemId | link | app/routes/items.tsx:12 |
| /items | /items/new | link | app/routes/items.tsx:8 |
| /items/:itemId | /items | link | app/routes/item.tsx:13 |
| /items/:itemId | /items/:itemId/edit | link | app/routes/item.tsx:10 |
| /items/:itemId/edit | /items/:itemId | navigate | app/routes/item.edit.tsx:9 |
| /items/new | /items | navigate | app/routes/items.new.tsx:8 |
| /login | /dashboard | navigate | app/routes/login.tsx:13 |
| /orders | /orders/:orderId | link | app/routes/orders.tsx:12 |
| /orders/:orderId | /items/:itemId | link | app/routes/order.tsx:12 |
| /orders/:orderId | /orders | link | app/routes/order.tsx:18 |
| /settings | /login | navigate | app/routes/settings.tsx:8 |
| /settings | /settings/profile | link | app/routes/settings.tsx:7 |
| /settings/profile | /settings | navigate | app/routes/settings.profile.tsx:8 |
| layout:app/root.tsx | / | link | app/root.tsx:13 |
| layout:app/routes/auth-layout.tsx | /login | redirect | app/routes/auth-layout.tsx:6 |

## 未解決（遷移先が実行時に決まる）

| 遷移元 | 種類 | 式 | 根拠 |
| --- | --- | --- | --- |
| / | anchor | {featured.path /* D06 */} | app/routes/home.tsx:15 |
| /dashboard | navigate | lastVisitedPath() | app/routes/dashboard.tsx:12 |
| /items/:itemId | navigate | navigate(-1) | app/routes/item.tsx:14 |
| /login | location | redirect | app/routes/login.tsx:10 |
| /orders | anchor | {entry.href /* D03 */} | app/routes/orders.tsx:17 |
| /settings/profile | location | ssoUrl() | app/routes/settings.profile.tsx:11 |

## 外部への遷移

| 遷移元 | 遷移先 | 根拠 |
| --- | --- | --- |
| layout:app/routes/settings-layout.tsx | https://example.com/help | app/routes/settings-layout.tsx:6 |

## 図（静的に確定した遷移）

```mermaid
flowchart LR
  n0["/"]
  n1["/dashboard"]
  n2["/items"]
  n3["/items/:itemId"]
  n4["/items/:itemId/edit"]
  n5["/items/new"]
  n6["/login"]
  n7["/orders"]
  n8["/orders/:orderId"]
  n9["/settings"]
  n10["/settings/profile"]
  n11["layout:app/root.tsx"]
  n12["layout:app/routes/auth-layout.tsx"]
  n0 --> n1
  n0 --> n6
  n1 --> n2
  n1 --> n7
  n1 --> n9
  n10 --> n9
  n11 --> n0
  n12 --> n6
  n2 --> n3
  n2 --> n5
  n3 --> n2
  n3 --> n4
  n4 --> n3
  n5 --> n2
  n6 --> n1
  n7 --> n8
  n8 --> n3
  n8 --> n7
  n9 --> n10
  n9 --> n6
```
