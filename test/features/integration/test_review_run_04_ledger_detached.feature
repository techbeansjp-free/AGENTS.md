# Moved 1:1 from test/test_review_run_04_ledger_detached.mjs by scripts/bdd-codemod.mjs. Steps: test/steps/integration/test_review_run_04_ledger_detached.steps.mjs
@integration
Feature: test_review_run_04_ledger_detached

  Scenario: SCN-INT-REVIEW-RUN-04-LEDGER-DETACHED-001 submission output is held until the exact verified evidence is still valid after rendering
    Then submission output is held until the exact verified evidence is still valid after rendering

  Scenario: SCN-INT-REVIEW-RUN-04-LEDGER-DETACHED-002 #2876: light submission and risk-check keep their light record when a question is published during recording
    Then #2876: light submission and risk-check keep their light record when a question is published during recording

  Scenario: SCN-INT-REVIEW-RUN-04-LEDGER-DETACHED-003 #2340: a detached review in the same worktree does not carry onto an unrelated branch
    Then #2340: a detached review in the same worktree does not carry onto an unrelated branch

  Scenario: SCN-INT-REVIEW-RUN-04-LEDGER-DETACHED-004 #2340 review M1: given a Medium left open on branch feature, when a first review on a detached HEAD did not carry it, then merge-check refuses it through the PR branch (prBranch) and passes when that branch owes nothing or it was carried
    Then #2340 review M1: given a Medium left open on branch feature, when a first review on a detached HEAD did not carry it, then merge-check refuses it through the PR branch (prBranch) and passes when that branch owes nothing or it was carried

  Scenario: SCN-INT-REVIEW-RUN-04-LEDGER-DETACHED-005 #2340 review 5 M1: given a detached HEAD, when host-session writes outside the worktree record, then it is refused before the launch; inside the record or on a branch it runs
    Then #2340 review 5 M1: given a detached HEAD, when host-session writes outside the worktree record, then it is refused before the launch; inside the record or on a branch it runs

  Scenario: SCN-INT-REVIEW-RUN-04-LEDGER-DETACHED-006 #2340: a detached worktree refuses a re-check before launching any part
    Then #2340: a detached worktree refuses a re-check before launching any part

  Scenario: SCN-INT-REVIEW-RUN-04-LEDGER-DETACHED-007 #2301 M19: unassociated detached HEAD completes and replays its questions without adopting another branch
    Then #2301 M19: unassociated detached HEAD completes and replays its questions without adopting another branch

  Scenario: SCN-INT-REVIEW-RUN-04-LEDGER-DETACHED-008 an explicitly claimed detached question carries to its named branch, not any other branch
    Then an explicitly claimed detached question carries to its named branch, not any other branch

  Scenario: SCN-INT-REVIEW-RUN-04-LEDGER-DETACHED-009 questions recorded on a detached HEAD remain owed by its original branch after amend
    Then questions recorded on a detached HEAD remain owed by its original branch after amend

  Scenario: SCN-INT-REVIEW-RUN-04-LEDGER-DETACHED-010 questions from a committed detached base are excluded while dirty questions stay owed
    Then questions from a committed detached base are excluded while dirty questions stay owed

  Scenario: SCN-INT-REVIEW-RUN-04-LEDGER-DETACHED-011 #2340: a detached review remains owed after the same branch amends its HEAD
    Then #2340: a detached review remains owed after the same branch amends its HEAD

  Scenario: SCN-INT-REVIEW-RUN-04-LEDGER-DETACHED-012 #2340: a clean detached historical review does not block a later branch
    Then #2340: a clean detached historical review does not block a later branch

  Scenario: SCN-INT-REVIEW-RUN-04-LEDGER-DETACHED-013 #2340: a committed detached review already in base may have legacy ownership
    Then #2340: a committed detached review already in base may have legacy ownership

  Scenario: SCN-INT-REVIEW-RUN-04-LEDGER-DETACHED-014 #2340: a detached record without launch-time ownership cannot adopt a later branch
    Then #2340: a detached record without launch-time ownership cannot adopt a later branch

  Scenario: SCN-INT-REVIEW-RUN-04-LEDGER-DETACHED-015 #2340: a detached review remains visible by reviewed HEAD after its worktree switches branches
    Then #2340: a detached review remains visible by reviewed HEAD after its worktree switches branches

  Scenario: SCN-INT-REVIEW-RUN-04-LEDGER-DETACHED-016 #2340 H6: local detached review associations must all be valid even for a clean review
    Then #2340 H6: local detached review associations must all be valid even for a clean review

  Scenario: SCN-INT-REVIEW-RUN-04-LEDGER-DETACHED-017 #2340: detached findings from the base of a stacked change are independent of that change
    Then #2340: detached findings from the base of a stacked change are independent of that change

  Scenario: SCN-INT-REVIEW-RUN-04-LEDGER-DETACHED-018 #2340: an unknown earlier review scope is settled only by a verified full replacement
    Then #2340: an unknown earlier review scope is settled only by a verified full replacement

  Scenario: SCN-INT-REVIEW-RUN-04-LEDGER-DETACHED-019 #2340: a re-check retains the scope of its initial review when findings remain
    Then #2340: a re-check retains the scope of its initial review when findings remain

  Scenario: SCN-INT-REVIEW-RUN-04-LEDGER-DETACHED-020 #2340 H13: overlapping split ledger counts must match every part result
    Then #2340 H13: overlapping split ledger counts must match every part result

  Scenario: SCN-INT-REVIEW-RUN-04-LEDGER-DETACHED-021 #2340 H13: durable scope survives a missing local predecessor and rejects a contradictory copy
    Then #2340 H13: durable scope survives a missing local predecessor and rejects a contradictory copy

  Scenario: SCN-INT-REVIEW-RUN-04-LEDGER-DETACHED-022 #2340: a full replacement from an earlier ancestor may cover the exact carried review scope
    Then #2340: a full replacement from an earlier ancestor may cover the exact carried review scope

  Scenario: SCN-INT-REVIEW-RUN-04-LEDGER-DETACHED-023 #2340: a later re-check settles a wider full review that was recorded before scope retirement was supported
    Then #2340: a later re-check settles a wider full review that was recorded before scope retirement was supported

  Scenario: SCN-INT-REVIEW-RUN-04-LEDGER-DETACHED-024 #2340 review 5 M1: a split review on a detached HEAD with its output outside the worktree record is refused before any part
    Then #2340 review 5 M1: a split review on a detached HEAD with its output outside the worktree record is refused before any part

  @conditional-skip
  Scenario: SCN-INT-REVIEW-RUN-04-LEDGER-DETACHED-025 Git common directory ending in CR is preserved through review state and ledger publication
    Then Git common directory ending in CR is preserved through review state and ledger publication

  Scenario: SCN-INT-REVIEW-RUN-04-LEDGER-DETACHED-026 #2324: independent processes publish High-only and Medium-only findings together and the next worktree must carry both
    Then #2324: independent processes publish High-only and Medium-only findings together and the next worktree must carry both

  Scenario: SCN-INT-REVIEW-RUN-04-LEDGER-DETACHED-027 #2324: reviews completing at once each keep their own record; a clean review with no proof resolves nothing; a missing record stops
    Then #2324: reviews completing at once each keep their own record; a clean review with no proof resolves nothing; a missing record stops
