# 画面遷移

このfileは生成物。手で編集しない。生成元：route fileのTypeScript AST（TanStack Router（tsr generate）のroute treeと照合）。

遷移元の`layout:<file>`は画面でないroute。静的に確定できない遷移は「未解決」に示し、存在しないとはみなさない。実行時の観測はしていない。

## 静的に確定した遷移

| 遷移元 | 遷移先 | 種類 | 根拠 |
| --- | --- | --- | --- |
| / | /dashboard | link | src/routes/index.tsx:16 |
| / | /login | link | src/routes/index.tsx:15 |
| /dashboard | /items | link | src/routes/_auth/dashboard.tsx:10 |
| /dashboard | /orders | link | src/routes/_auth/dashboard.tsx:11 |
| /dashboard | /settings | link | src/routes/_auth/dashboard.tsx:12 |
| /items | /items/:itemId | link | src/routes/_auth/items/index.tsx:14 |
| /items | /items/new | link | src/routes/_auth/items/index.tsx:10 |
| /items/:itemId | /items | link | src/routes/_auth/items/$itemId/index.tsx:15 |
| /items/:itemId | /items/:itemId/edit | link | src/routes/_auth/items/$itemId/index.tsx:12 |
| /items/:itemId/edit | /items/:itemId | navigate | src/routes/_auth/items/$itemId/edit.tsx:11 |
| /items/new | /items | navigate | src/routes/_auth/items/new.tsx:10 |
| /login | /dashboard | navigate | src/routes/login.tsx:21 |
| /orders | /orders/:orderId | link | src/routes/_auth/orders/index.tsx:14 |
| /orders/:orderId | /items/:itemId | link | src/routes/_auth/orders/$orderId.tsx:14 |
| /orders/:orderId | /orders | link | src/routes/_auth/orders/$orderId.tsx:20 |
| /settings | /login | navigate | src/routes/_auth/settings/index.tsx:10 |
| /settings | /settings/profile | link | src/routes/_auth/settings/index.tsx:9 |
| /settings/profile | /settings | navigate | src/routes/_auth/settings/profile.tsx:10 |
| layout:src/routes/__root.tsx | / | link | src/routes/__root.tsx:9 |
| layout:src/routes/_auth.tsx | /login | redirect | src/routes/_auth.tsx:7 |

## 未解決（遷移先が実行時に決まる）

| 遷移元 | 種類 | 式 | 根拠 |
| --- | --- | --- | --- |
| / | anchor | {featured.path /* D06 */} | src/routes/index.tsx:17 |
| /dashboard | history | lastVisitedPath() | src/routes/_auth/dashboard.tsx:14 |
| /items/:itemId | history | router.history.back() | src/routes/_auth/items/$itemId/index.tsx:16 |
| /login | location | redirect | src/routes/login.tsx:18 |
| /orders | anchor | {entry.href /* D03 */} | src/routes/_auth/orders/index.tsx:19 |
| /settings/profile | location | ssoUrl() | src/routes/_auth/settings/profile.tsx:13 |

## 外部への遷移

| 遷移元 | 遷移先 | 根拠 |
| --- | --- | --- |
| layout:src/routes/_auth/settings/route.tsx | https://example.com/help | src/routes/_auth/settings/route.tsx:8 |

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
  n11["layout:src/routes/__root.tsx"]
  n12["layout:src/routes/_auth.tsx"]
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
