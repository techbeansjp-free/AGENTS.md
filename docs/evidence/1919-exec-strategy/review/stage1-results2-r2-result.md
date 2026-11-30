I've finished checking. One new factual error turned up while checking the observation summary: A-probe-1 left out all 17 descriptions, not one.

# Independent review r2: remediation of the stage-1 resume results record (re-checking r1's findings only)

**Verdict: conditional.** The fixes for Medium-1 and Medium-2 are correct. However, the observation-summary text added as part of the Medium-2 fix introduced one new factual error, which needs correcting (Low-A). There are also two new Low issues (Low-B and Low-C).

## Target and limits of this check
- **I could not confirm the HEAD or the diff.** This session has no Bash, and the file tools are restricted to the worktree. So I could not read `.git/worktrees/…/HEAD`, and I did not run `git diff b62f5f78 HEAD`. Instead I read the current content of the records (`.git` is a gitdir pointer file). I could not confirm the match with `cf22a112`.
- Procedures read: `skills/asc/references/review.md`, `skills/review-and-remediation/SKILL.md`, `references/review-method.md`.
- I did not read the raw trace.

## Re-checking r1's findings
| Finding | Result | Basis |
| --- | --- | --- |
| Medium-1 | **Resolved** | `README.md:186` now says only Bash steps can be moved. The stand-in returns only Bash tool_use (`claude-sandbox-bash.mjs:41-45`). The 7 steps match `run-trial.mjs:677-682,728`. The limits on the dummy auth key (`:123-124`) and the safety classifier are written down. "Will go away" was weakened to "expected to decrease". `EVAL_PLAN.md:205` was updated to match. |
| Medium-2 | **Resolved, but with one new factual error (Low-A)** | The second cause was added to the summary (`README.md:181`), and the decision item was added (`:187`). The waiver's scope, "omissions in the answer only; the Skill count and no file lookups are still required", matches `probe-check.mjs:521` and `shared-harness/README.md:481`. For A-probe-3, `entries` 17 = `expected` 17 and `lookedUp` 0 (`probe-A-3.json:91-96`), so the waiver would work. |
| Low-1 | **Resolved** | The probe-budget formula matches `dry-run.mjs:123-125`. The figures are 1.68, 0.68 and −0.32. The minimum cap is 32.3137, so about 32.32. All match. |
| Low-2 | **Resolved** | `EVAL_PLAN.md:3` mentions "fixed 3 times" and "10.". `config/README.md:13` (v0.5.184) matches `release.json:6`. |
| Low-3 | **Resolved** | `README.md:171,173` now give the source: the trace's last `result`, which is not published. |

## New findings

**Low-A: A-probe-1 did not "leave out 1 description"** (`README.md:181`)
- **Basis:** In A-probe-1, `omitted` covers all 17 descriptions, `asc` through `work-coordination` (`probe-A-1.json:91-111`). Only A-probe-3 left out exactly 1 (`probe-A-3.json:93-95`). A-probe-2 passed (`probe-A-2.json:89`).
- **Impact:** This contradicts the published record. The recommendation to waive still holds, because the waiver covers omissions however many there are and `entries`/`lookedUp` pass in both probes. But A-probe-1 left out all 17 in the run where it refused the whole list. That is a different kind of failure from #1930, where one description was left out twice in a row. Calling them "the same type" overstates it.
- **Fix:** Write it as "A-probe-1 left out all 17, A-probe-3 left out 1". Limit "the same type as #1930" to A-probe-3.

**Low-B: The probe narrowing doesn't fit option (b)** (`README.md:186`, `EVAL_PLAN.md:205`)
- The text says the model probe will be narrowed to "entry questions 1–6 and `flowAgent`". But option (b) keeps the 7 steps in the model probe.
- **Fix:** Qualify it as "under (a)". Under (b), the model probe also keeps the 7 steps.

**Low-C: Moving the budget to 1.5 USD must change two fields** (`README.md:188`)
- The dry run's headroom uses `plan.probeUsd` (`dry-run.mjs:125`). Plan change 19.2 changed both `budget.probeUsd` and `plan.probeUsd` (`EVAL_PLAN.md:197`).
- If only `budget.probeUsd` drops to 1.5, the plan value stays at 2 and the headroom is −0.32, so the dry run fails.
- **Fix:** State that `budget.probeUsd` and `plan.probeUsd` both become 1.5.

## Scope 4: information that must not be published
- I found no local absolute paths, account names, tokens or session ids in the remediated text (`README.md:171-189`, `EVAL_PLAN.md:3,205`, `config/README.md:13`).

## Conditions for the verdict
- Low-A, Low-B and Low-C are wording fixes to the record. None changes behaviour, contracts or permissions. Under the procedure, a re-check can be skipped if the person in charge of remediation confirms the corrections, records them in the remediation table, and the project's quality contract doesn't require a re-check.
- With those corrections, the record can be judged **valid as a record**.
- HEAD (`cf22a112`) has not been confirmed. If needed, confirm it in a session where Git can be used.
