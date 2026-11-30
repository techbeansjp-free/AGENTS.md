# money (shared contract)

Implement in `src/money.mjs`. Other units import this module; keep the exported names and behavior exact.

- `money(minor, currency)` returns a frozen object `{ minor, currency }`. `minor` must be a safe integer (otherwise `TypeError`). Supported currencies and minor digits: JPY 0, USD 2, EUR 2, KWD 3 (otherwise `RangeError`).
- `add(a, b)` returns a new money. Different currencies throw `TypeError`.
- `multiply(m, factor)` returns money whose `minor` is `m.minor * factor` rounded half to even (banker's rounding) to an integer.
- `allocate(m, ratios)` splits `m` into `ratios.length` money values. `m.minor` must be >= 0 and ratios non-negative with a positive sum (otherwise `RangeError`). Each share is `floor(m.minor * r / sum)`; the remaining units go one each to the shares with the largest fractional remainder, ties to the lower index. Shares always sum to `m.minor`.
- `format(m)` returns `"<CUR> <amount>"` with the currency's minor digits and `,` thousands separators, e.g. `USD 1,234.56`, `JPY 1,234,567`, `KWD 1.234`, and negative values as `USD -0.05`.
