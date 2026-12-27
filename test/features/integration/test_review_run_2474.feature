# Moved 1:1 from test/test_review_run_2474.mjs by scripts/bdd-codemod.mjs. Steps: test/steps/integration/test_review_run_2474.steps.mjs
@integration
Feature: test_review_run_2474

  Scenario: SCN-INT-REVIEW-RUN-2474-001 the re-check of a delegated work adds this work's prompts only, says how many were left out and why, and says it once
    Then the re-check of a delegated work adds this work's prompts only, says how many were left out and why, and says it once

  Scenario: SCN-INT-REVIEW-RUN-2474-002 M1: with the start identified, the start prompt of the session's next worktree is counted as left out, not dropped in silence
    Then M1: with the start identified, the start prompt of the session's next worktree is counted as left out, not dropped in silence

  Scenario: SCN-INT-REVIEW-RUN-2474-003 recheckScope: this Issue named is kept, a resumed session is not bounded by the origin session's next worktree, no origin keeps all
    Then recheckScope: this Issue named is kept, a resumed session is not bounded by the origin session's next worktree, no origin keeps all

  Scenario: SCN-INT-REVIEW-RUN-2474-004 CodeRabbit on 42963e18: a prompt of several text blocks is one prompt, for the Issue it names and for the next start
    Then CodeRabbit on 42963e18: a prompt of several text blocks is one prompt, for the Issue it names and for the next start

  Scenario: SCN-INT-REVIEW-RUN-2474-005 CodeRabbit on 42963e18: an Issue of another repository with this number is not this one (the worktree's repository is read only when one is named)
    Then CodeRabbit on 42963e18: an Issue of another repository with this number is not this one (the worktree's repository is read only when one is named)

  Scenario: SCN-INT-REVIEW-RUN-2474-006 CodeRabbit on 42963e18: the left-out line is said only when the run completed (a stopped run's request is not read again); the retry says it again
    Then CodeRabbit on 42963e18: the left-out line is said only when the run completed (a stopped run's request is not read again); the retry says it again

  Scenario: SCN-INT-REVIEW-RUN-2474-007 CodeRabbit on 42963e18: an original the user put back under the named heading is carried into the request of a new first review
    Then CodeRabbit on 42963e18: an original the user put back under the named heading is carried into the request of a new first review
