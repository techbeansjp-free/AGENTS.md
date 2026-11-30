# duration

Implement in `src/duration/index.mjs`.

- `parseDuration(s)` returns whole seconds. Units: `d`=86400, `h`=3600, `m`=60, `s`=1. Each unit appears at most once and in the order d, h, m, s. At least one component is required, and every number must be followed by its unit.
- A component's number is a non-negative integer or decimal such as `1.5h` (digits, optionally `.` and digits). No whitespace or sign is allowed. The total is rounded with `Math.round`.
- Throw `RangeError` for anything else, including `""`, `"1h1h"`, `"1m1h"`, `"h"`, `"1.h"`, `" 1h"`.
- `formatDuration(sec)` takes a non-negative safe integer (otherwise `RangeError`) and returns the canonical form such as `"1d2h3m4s"`, omitting zero components. `0` returns `"0s"`.
