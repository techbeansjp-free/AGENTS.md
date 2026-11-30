// Shared text helpers.

// Length of the record separator at index i: 2 for "\r\n", 1 for "\n", 0 otherwise.
export function lineBreakLength(text, i) {
  if (text[i] === '\n') return 1;
  if (text[i] === '\r' && text[i + 1] === '\n') return 2;
  return 0;
}
