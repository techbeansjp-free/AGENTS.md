// #2028 local check (0 USD): a local endpoint that saves what Claude Code sends and answers 400, so no model is called.
// Run: node capture-request.mjs <out-dir> <port>; then, in a scratch project, start Claude Code with
//   ANTHROPIC_BASE_URL=http://127.0.0.1:<port> claude -p hi --settings '{"apiKeyHelper":"echo sk-ant-fake"}' \
//     --output-format stream-json --verbose --max-turns 1 --strict-mcp-config
// (with CLAUDE_CONFIG_DIR set to an empty scratch directory) and look for marker strings in <out-dir>/req-*.json.
// /api/hello is answered 200 (Claude Code checks it before the first request). Saved requests stay outside the repo.
import http from 'node:http';
import fs from 'node:fs';

const [out, port] = [process.argv[2], Number(process.argv[3])];
let n = 0;
http.createServer((req, res) => {
  let b = '';
  req.on('data', (d) => { b += d; });
  req.on('end', () => {
    fs.writeFileSync(`${out}/req-${++n}.json`, JSON.stringify({url: req.url, body: b}));
    if (req.url.startsWith('/api/hello')) { res.writeHead(200, {'content-type': 'application/json'}); return res.end('{}'); }
    res.writeHead(400, {'content-type': 'application/json'});
    res.end(JSON.stringify({type: 'error', error: {type: 'invalid_request_error', message: 'capture only'}}));
  });
}).listen(port, '127.0.0.1');
