import { type RouteConfig, index, layout, prefix, route } from '@react-router/dev/routes';

export default [
  index('routes/home.tsx'),
  route('login', 'routes/login.tsx'),
  layout('routes/auth-layout.tsx', [
    route('dashboard', 'routes/dashboard.tsx'),
    ...prefix('items', [
      index('routes/items.tsx'),
      route('new', 'routes/items.new.tsx'),
      route(':itemId', 'routes/item.tsx'),
      route(':itemId/edit', 'routes/item.edit.tsx'),
    ]),
    ...prefix('orders', [index('routes/orders.tsx'), route(':orderId', 'routes/order.tsx')]),
    route('settings', 'routes/settings-layout.tsx', [
      index('routes/settings.tsx'),
      route('profile', 'routes/settings.profile.tsx'),
    ]),
  ]),
  route('legacy-report', 'routes/legacy-report.tsx'),
] satisfies RouteConfig;
