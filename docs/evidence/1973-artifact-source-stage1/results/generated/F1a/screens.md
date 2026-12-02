# 画面一覧

このfileは生成物。手で編集しない。生成元：TanStack Router（tsr generate）のroute tree（葉のrouteを画面とする）。

| パス | route ID | 定義file |
| --- | --- | --- |
| / | / | src/routes/index.tsx |
| /dashboard | /_auth/dashboard | src/routes/_auth/dashboard.tsx |
| /items | /_auth/items/ | src/routes/_auth/items/index.tsx |
| /items/:itemId | /_auth/items/$itemId/ | src/routes/_auth/items/$itemId/index.tsx |
| /items/:itemId/edit | /_auth/items/$itemId/edit | src/routes/_auth/items/$itemId/edit.tsx |
| /items/new | /_auth/items/new | src/routes/_auth/items/new.tsx |
| /legacy-report | /legacy-report | src/routes/legacy-report.tsx |
| /login | /login | src/routes/login.tsx |
| /orders | /_auth/orders/ | src/routes/_auth/orders/index.tsx |
| /orders/:orderId | /_auth/orders/$orderId | src/routes/_auth/orders/$orderId.tsx |
| /settings | /_auth/settings/ | src/routes/_auth/settings/index.tsx |
| /settings/profile | /_auth/settings/profile | src/routes/_auth/settings/profile.tsx |

## 画面でないroute（root・layout）

| route ID | 定義file |
| --- | --- |
| /_auth | src/routes/_auth.tsx |
| /_auth/settings | src/routes/_auth/settings/route.tsx |
| __root__ | src/routes/__root.tsx |
