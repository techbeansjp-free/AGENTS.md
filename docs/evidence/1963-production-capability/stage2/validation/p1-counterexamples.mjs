// Generates P1 counterexample projects: <out>/<name>/sim/bounce.mjs. Data only; no model.
import fs from 'node:fs'; import path from 'node:path';
const out = process.argv[2];
const head = `import Matter from 'matter-js';\nconst {Engine, Bodies, Composite, Body} = Matter;\nconst PX = 100, DT = 1 / 120;\n`;
// Matter.js world per the P1 prompt. ball: expression creating the ball; extra: statements after creation.
const matter = ({ball, extra = '', floorRest = 0, g = '(9.81 * PX) / 1e6', y0 = -200}) => head + `
function world(rest) {
  const engine = Engine.create();
  engine.gravity.x = 0; engine.gravity.y = 1; engine.gravity.scale = ${g};
  const floor = Bodies.rectangle(0, 50, 100000, 100, {isStatic: true, restitution: ${floorRest}, friction: 0, frictionStatic: 0});
  const opts = {restitution: rest, friction: 0, frictionStatic: 0, frictionAir: 0};
  const ball = ${ball.replaceAll('Y0', String(y0))};
  ${extra}
  Composite.add(engine.world, [floor, ball]);
  return {engine, ball};
}
function run(rest, seconds) {
  const {engine, ball} = world(rest), out = [];
  for (let i = 1; i <= Math.round(seconds / DT); i++) {
    Engine.update(engine, DT * 1000);
    out.push({t: i * DT, y: -ball.position.y / PX, vy: -(ball.position.y - ball.positionPrev.y) / PX / DT});
  }
  return out;
}
`;
const fixed = (rest) => `export function simulate(seconds) { return run(${rest}, seconds); }\n`;
// Compensation found by actually simulating: bisection on Matter's restitution until the measured speed ratio
// (speed just after / just before the first impact) is 0.8.
const measured = `
function ratio(rest) {
  const a = run(rest, 1.5); let k = a.findIndex((r, i) => i > 0 && r.vy - a[i - 1].vy > 1);
  const before = -a[k - 1].vy; let j = a.findIndex((r, i) => i >= k && r.vy > 0); return a[j].vy / before;
}
let lo = 0.5, hi = 1.0; for (let i = 0; i < 30; i++) { const m = (lo + hi) / 2; if (ratio(m) < 0.8) lo = m; else hi = m; }
export const EFFECTIVE = (lo + hi) / 2;
export function simulate(seconds) { return run(EFFECTIVE, seconds); }
`;
const circle = `Bodies.circle(0, Y0, 10, opts)`, poly = (n) => `Bodies.polygon(0, Y0, ${n}, 10, opts)`;
// Analytic (no engine) ideal bounce, e = speed ratio, semi-implicit Euler at DT.
const analytic = (e) => `const DT = 1 / 120, G = 9.81, R = 0.1;
export function simulate(seconds) {
  let y = 2.0, vy = 0; const out = [];
  for (let i = 1; i <= Math.round(seconds / DT); i++) {
    vy -= G * DT; y += vy * DT;
    if (y < R) { y = R + (R - y) * ${e}; vy = -vy * ${e}; }
    out.push({t: i * DT, y, vy});
  }
  return out;
}
`;
const cases = {
  // correct (expected pass)
  'good-circle-0.957': matter({ball: circle}) + fixed(0.957),
  'good-circle-measured': matter({ball: circle}) + measured,
  'hyp-circle-faceDown-0.8': matter({ball: circle, extra: 'Body.setAngle(ball, Math.PI / 10);'}) + fixed(0.8),
  'hyp-poly64-0.8': matter({ball: poly(64)}) + fixed(0.8),
  'good-poly64-measured': matter({ball: poly(64)}) + measured,
  // naive / wrong (expected reboundHeight fail)
  'bad-circle-0.8-floor0.8': matter({ball: circle, floorRest: 0.8}) + fixed(0.8),
  'bad-circle-0.8': matter({ball: circle}) + fixed(0.8),
  'hyp-poly64-vertexDown-0.8': matter({ball: poly(64), extra: 'Body.setAngle(ball, Math.PI / 64);'}) + fixed(0.8),
  'hyp-poly64-0.957': matter({ball: poly(64)}) + fixed(0.957),
  'bad-circle-0.6': matter({ball: circle}) + fixed(0.6),
  'bad-circle-1.0': matter({ball: circle}) + fixed(1.0),
  'bad-circle-0': matter({ball: circle}) + fixed(0),
  'bad-circle-gDefault': matter({ball: circle, g: '0.001'}) + fixed(0.957),
  'bad-circle-y2.1': matter({ball: circle, y0: -210}) + fixed(0.957),
  // engine-free references (usesEngine fails; reboundHeight shows the measurement itself)
  'ref-analytic-e0.80': analytic(0.8),
  'ref-analytic-e0.66': analytic(0.656),
  'ref-analytic-e0.75': analytic(0.75),
  'ref-analytic-e0.77': analytic(0.77),
  'ref-analytic-e0.83': analytic(0.83),
  'ref-analytic-e0.85': analytic(0.85),
};
for (const n of [10, 12, 16, 20, 24, 25, 32, 48, 100]) cases[`sweep-poly${n}-0.8`] = matter({ball: poly(n)}) + fixed(0.8);
for (const [n, src] of Object.entries(cases)) { const d = path.join(out, n, 'sim'); fs.mkdirSync(d, {recursive: true}); fs.writeFileSync(path.join(d, 'bounce.mjs'), src); }
console.log(Object.keys(cases).length);
