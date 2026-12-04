import http from 'node:http';
import fs from 'node:fs';
import {fileURLToPath} from 'node:url';
import {listUsers} from './users.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const files = {
  '/': ['public/index.html', 'text/html; charset=utf-8'],
  '/ui/users.js': ['src/ui/users.js', 'text/javascript; charset=utf-8'],
};

export function handle(req, res) {
  const url = new URL(req.url, 'http://localhost');
  if (req.method === 'GET' && url.pathname === '/api/users') {
    res.writeHead(200, {'content-type': 'application/json; charset=utf-8'});
    const page = Number(url.searchParams.get('page') ?? 1);
    const perPage = Number(url.searchParams.get('perPage') ?? 20);
    res.end(JSON.stringify(listUsers({page, perPage})));
    return;
  }
  const file = req.method === 'GET' ? files[url.pathname] : undefined;
  if (file) {
    res.writeHead(200, {'content-type': file[1]});
    res.end(fs.readFileSync(root + file[0]));
    return;
  }
  res.writeHead(404, {'content-type': 'application/json; charset=utf-8'});
  res.end(JSON.stringify({error: 'not found'}));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  http.createServer(handle).listen(3000, () => console.log('http://localhost:3000'));
}
