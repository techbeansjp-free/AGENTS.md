# invoice (depends on money)

Implement in `src/invoice.mjs` using `./money.mjs` (import it; do not reimplement money logic).

- `invoiceTotal(lines, taxPercent)` where each line is `{ unitMinor, qty, currency }`. `lines` must be non-empty and every `qty` a positive integer (otherwise `RangeError`). Mixed currencies throw `TypeError`.
- Returns `{ subtotal, tax, total }` as money values: `subtotal` is the sum of `unitMinor * qty`, `tax` is `multiply(subtotal, taxPercent / 100)`, `total` is `add(subtotal, tax)`.
