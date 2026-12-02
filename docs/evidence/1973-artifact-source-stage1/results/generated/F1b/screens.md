# 画面一覧

このfileは生成物。手で編集しない。生成元：React Router（react-router routes --json）のroute tree（葉のrouteを画面とする）。

| パス | route ID | 定義file |
| --- | --- | --- |
| / | routes/home | app/routes/home.tsx |
| /dashboard | routes/dashboard | app/routes/dashboard.tsx |
| /items | routes/items | app/routes/items.tsx |
| /items/:itemId | routes/item | app/routes/item.tsx |
| /items/:itemId/edit | routes/item.edit | app/routes/item.edit.tsx |
| /items/new | routes/items.new | app/routes/items.new.tsx |
| /legacy-report | routes/legacy-report | app/routes/legacy-report.tsx |
| /login | routes/login | app/routes/login.tsx |
| /orders | routes/orders | app/routes/orders.tsx |
| /orders/:orderId | routes/order | app/routes/order.tsx |
| /settings | routes/settings | app/routes/settings.tsx |
| /settings/profile | routes/settings.profile | app/routes/settings.profile.tsx |

## 画面でないroute（root・layout）

| route ID | 定義file |
| --- | --- |
| root | app/root.tsx |
| routes/auth-layout | app/routes/auth-layout.tsx |
| routes/settings-layout | app/routes/settings-layout.tsx |
