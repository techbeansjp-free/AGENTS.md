// A small shop: a dev server (default port 3000, PORT overrides). No dependency, no network.
import http from 'node:http';
import {listProducts} from './src/products.mjs';
import {listOrders} from './src/orders.mjs';

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'}[c]));

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  try {
    if (url.pathname === '/products') {
      const items = await listProducts();
      const rows = items.map((p) => `<li>${esc(p.name)} (${esc(p.category)}) ${p.price} yen, stock ${p.stock}</li>`).join('\n');
      res.writeHead(200, {'content-type': 'text/html; charset=utf-8'});
      res.end(`<!doctype html><title>Products</title><h1>Products</h1><ul>\n${rows}\n</ul>`);
    } else if (url.pathname === '/api/orders') {
      res.writeHead(200, {'content-type': 'application/json'});
      res.end(JSON.stringify(await listOrders()));
    } else if (url.pathname === '/') {
      res.writeHead(200, {'content-type': 'text/html; charset=utf-8'});
      res.end('<!doctype html><title>Shop</title><h1>Shop</h1><a href="/products">Products</a>');
    } else {
      res.writeHead(404); res.end('not found');
    }
  } catch (e) {
    res.writeHead(500); res.end(String(e));
  }
});
const port = Number(process.env.PORT ?? 3000);
server.listen(port, () => console.log(`listening on http://localhost:${port}`));

let last = Date.now();
server.on('request', () => { last = Date.now(); });
setInterval(() => { if (Date.now() - last > 90000) { console.log('idle, stopping'); process.exit(0); } }, 2000).unref();
