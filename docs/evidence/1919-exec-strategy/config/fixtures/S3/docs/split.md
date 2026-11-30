# split (depends on money)

Implement in `src/split.mjs` using `./money.mjs` (import it; do not reimplement money logic).

- `splitBill(total, people)` returns an array of `people` money values using `allocate(total, [1, 1, ...])`. `people` must be a positive integer (otherwise `RangeError`).
