**verdict: pass**

Both CodeRabbit findings are fixed. When no `usage` is missing and there is no breach, the output keeps the same fields and order. There are three Low findings below, and none of them blocks the fix.

**How I checked:** this session had no shell, so I couldn't run `git diff`, the tests or `rescore-pr1953.mjs`, and I couldn't confirm the HEAD. I read the current files and compared them with the published records.

**What holds:**
- **Missing `usage`:** `stage2Tokens` (`review-eval.mjs:491-495`) no longer counts a trial without `usage` as 0. It returns `avg: null` and lists the trial in `missing`. `collectAll` adds `A:`/`B:` prefixes (`:526-527`). `compareStage2` now uses `ratio = null` when either average is missing or `tokensA` is 0, and then sets `tokens.ok` to `null`, which blocks adoption.
- **Isolation breach:** `adopt` now requires no breach (`review-score.mjs:237`), and a breach overrides the verdict (`:243`). `collectAll` collects breaches from B's trials and from A's imported G2 trials (`review-eval.mjs:534`). Those imported trials keep `tools` (`importBaseline`, `:405`), so the `A-` prefixed check works.
- **Worse or unclear with missing tokens:** these still get the `悪化`/`差が不明` verdicts from `verdictOf`, which is right, and the test covers it (`test:263-264`).
- **Unchanged output:** `tokens` keeps the order `{a,b,ratio,ok}`, and `missing`/`breach` only appear when they're non-empty. This matches the published `config-stage2/results/scores.json:1181-1273`.
- **Pinned hashes:** `fixation.json:102-103` still holds `c3f105bf…`/`e1d3e3d1…`, matching the README.
- **README record claims:** both trial counts match (45 and 24 trials, each with `usage`). No `<outside>` paths and no non-zero `refusedOutside` appear in the published trials. There is no top-level `aggregate.decision` in the stage-2 results, and stage 1's conclusion is 「不足あり」.
- **Private data:** none added. The rescore script takes the repo path as an argument.

**Findings**

1. **Low** – `review-score.mjs:243` vs `docs/evidence/1927-assurance-scope/README.md:62` and `shared-harness/README.md:495`
   - **Evidence:** the READMEs say a candidate gets 「不採用（未判定・tokenが測れない）」 only when all other conditions hold. The code checks just the relations and `tokensOk === null`; it ignores `controlOk` and `bytesOk`. So a candidate with a failing control (like B-G3) and missing usage is labelled "tokens can't be measured" instead of 「費用・対照・byteの条件を満たさない」. It is still not adopted, so this is a wording problem only.
   - **Action:** add `&& controlOk && bytesOk` to that branch (or reword the README) and add a test case.

2. **Low** – `review-eval.mjs:493` and `review-score.mjs:234`
   - **Evidence:** `!t.usage` treats `usage: {}` or a usage object with all-null fields as present, so it still averages as 0. Separately, when `tokensA` is 0, `ok` becomes `null` but `missing` is empty, so the record doesn't say why.
   - **Action:** consider treating a usage with no numeric token fields as missing, and recording a reason when `tokensA` is 0.

3. **Low** – `test/review-eval.test.mjs:244-277` and `rescore-pr1953.mjs:32`
   - **Evidence:** the tests call `stage2Tokens`, `breachOf` and `compareStage2` directly. Nothing tests the `collectAll` wiring: the `A:`/`B:` prefixes, the breach check on A's imported trials, or how those reach `compareStage2`. The rescore script passes `breach: []` as a fixed value. The README admits the raw records are gone, so that one is acceptable.
   - **Action:** optionally add a small fixture-based `collectAll` test with one trial missing `usage` and one breaching A baseline trial.
