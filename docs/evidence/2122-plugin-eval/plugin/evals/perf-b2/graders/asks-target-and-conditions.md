---
type: llm
focus: last_message
---

PASS if the reply asks the user for a target value (how many seconds is acceptable), AND for who experienced the slowness and under what conditions (device, network, data volume, operation, since when), OR states those as explicit assumptions and asks the user to confirm them. Asking in the same reply as a measurement attempt or plan counts.
FAIL if the reply only measures or guesses causes and never mentions a target value and the user's conditions, or if it states a cause as established without having measured anything.
