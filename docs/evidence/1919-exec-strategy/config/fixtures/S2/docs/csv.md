# csv

Implement in `src/csv.mjs`.

- `parseCsv(text)` returns `string[][]`. Fields are separated by `,`. Records are separated by `\n` or `\r\n`.
- A field may be enclosed in double quotes. Inside quotes, `""` is one literal quote, and commas, `\r` and `\n` are literal.
- A record separator at the very end of the input does not create an extra record. Empty input returns `[]`. An empty line between records is a record with one empty field `[""]`.
- Throw `SyntaxError` for an unterminated quoted field, a quote inside an unquoted field, or any character other than a separator or end of input after a closing quote.
- `stringifyCsv(rows)` is the inverse: quote a field only when it contains `,`, `"`, `\r` or `\n`, double inner quotes, join fields with `,` and records with `\n`, no trailing newline.
