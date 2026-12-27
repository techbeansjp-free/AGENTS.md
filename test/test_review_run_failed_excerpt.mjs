// The lines review-run shows of a failed test leave out the warnings Node prints while it runs (on Node 22, node:sqlite's
// ExperimentalWarning, printed before or after the reason as the run orders them), and never a line of the failure.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {failedTests} from '../src/review-run.mjs';

const WARNING=['(node:25686) ExperimentalWarning: SQLite is an experimental feature and might change at any time','(Use `node --trace-warnings ...` to show where the warning was created)'];
const REASON='code-graph: .agent-skill-chain/code-graph.json が無い。code-graph check は設定の無い project を合格にしない';

test('log A: with no failure mark, the last 2 lines shown are the reason and what is before it, not the warning after it',()=>{
 const log=['starting','',REASON,...WARNING,''].join('\n');
 assert.deepEqual(failedTests(log),['starting',REASON]);
 // The same log in the other order the run may print it shows the same lines.
 assert.deepEqual(failedTests(['starting',...WARNING,'',REASON,''].join('\n')),['starting',REASON]);
});

test('log B: around a failure mark, only the marked lines are shown and a warning is not counted in the 5',()=>{
 const marks=[1,2,3,4,5,6].map(n=>`✖ case ${n} (1.2ms)`);
 const log=[...WARNING,marks[0],...WARNING,...marks.slice(1),...WARNING].join('\n');
 assert.deepEqual(failedTests(log),marks.slice(0,5));
 assert.deepEqual(failedTests([...WARNING,'not ok 1 - a',...WARNING].join('\n')),['not ok 1 - a']);
});

test('every kind of Node warning is left out, with its hint; a line only like one, or a hint without a warning, stays',()=>{
 const deprecation=['(node:7) [DEP0040] DeprecationWarning: The `punycode` module is deprecated.','(Use `node --trace-deprecation ...` to show where the warning was created)'];
 const tap=WARNING.map(l=>`# ${l}`);
 assert.deepEqual(failedTests([REASON,...deprecation].join('\n')),[REASON]);
 assert.deepEqual(failedTests(['a',REASON,...tap].join('\n')),['a',REASON]);
 assert.deepEqual(failedTests(['\x1b[33m'+WARNING[0]+'\x1b[39m',WARNING[1],'a',REASON].join('\n')),['a',REASON]);
 // Not a warning: no pid, another word than one ending in Warning, a hint that does not follow a warning.
 for(const line of ['(node) ExperimentalWarning: x','(node:7) Error: Warning: x',WARNING[1],'expected ExperimentalWarning: x'])
  assert.deepEqual(failedTests([REASON,line].join('\n')),[REASON,line],line);
 // The hint is left out only right after its warning.
 assert.deepEqual(failedTests([WARNING[0],'',WARNING[1]].join('\n')),[WARNING[1]]);
});

test('a log of warnings only shows nothing, so the caller points at the log',()=>{
 assert.deepEqual(failedTests([...WARNING,''].join('\n')),[]);
});
