// bench #2333: passively record one fixed marker; never retain the Host's input or return a permission decision.
import fs from 'node:fs';

const [file, marker] = process.argv.slice(2);
if (marker !== 'S' && marker !== 'P') throw new Error('invalid observer event');
process.stdin.resume();
await new Promise(resolve => process.stdin.on('end', resolve));
try {
  fs.appendFileSync(file, marker, {mode: 0o600});
  // A fixed acknowledgement on stderr is captured in the Host hook_response, not a permission decision.
  process.stderr.write(`ASC_BENCH_OBSERVED_${marker}\n`);
} catch {
  process.stderr.write('ASC_BENCH_OBSERVATION_FAILED\n');
  process.exitCode = 1;
}
