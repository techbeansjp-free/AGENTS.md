// bench #2333: passively record one fixed marker; never retain the Host's input or return a permission decision.
import fs from 'node:fs';

const [file, marker] = process.argv.slice(2);
if (marker !== 'S' && marker !== 'P') throw new Error('invalid observer event');
process.stdin.resume();
await new Promise(resolve => process.stdin.on('end', resolve));
fs.appendFileSync(file, marker, {mode: 0o600});
