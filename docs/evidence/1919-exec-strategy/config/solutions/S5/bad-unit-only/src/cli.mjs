import { pathToFileURL } from 'node:url';
import { parse } from './parse.mjs';
import { render } from './render.mjs';

export function run(input, args = []) {
  const k = args.indexOf('--tz');
  const tz = k >= 0 ? args[k + 1] : '+00:00';
  const events = input.split(/\r?\n/).filter((l) => l.trim() !== '').map(parse);
  const out = render(events, tz);
  return out ? `${out}\n` : '';
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  let input = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (c) => { input += c; });
  process.stdin.on('end', () => process.stdout.write(run(input, process.argv.slice(2))));
}
