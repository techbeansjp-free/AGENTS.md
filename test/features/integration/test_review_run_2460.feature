# Moved 1:1 from test/test_review_run_2460.mjs by scripts/bdd-codemod.mjs. Steps: test/steps/integration/test_review_run_2460.steps.mjs
@integration
Feature: test_review_run_2460

  Scenario: SCN-INT-REVIEW-RUN-2460-001 #2460: unusedTestCommand names the command that runs instead and why, and nothing when the given one runs
    Then #2460: unusedTestCommand names the command that runs instead and why, and nothing when the given one runs

  Scenario: SCN-INT-REVIEW-RUN-2460-002 #2460, #2622: a re-check given another --test-command runs the recorded one and the given one after it, and says so; the same command given again says nothing
    Then #2460, #2622: a re-check given another --test-command runs the recorded one and the given one after it, and says so; the same command given again says nothing

  Scenario: SCN-INT-REVIEW-RUN-2460-003 #2460: the notice is in --pre-commit's output and in the review-run after the commit, and in a failure's output too
    Then #2460: the notice is in --pre-commit's output and in the review-run after the commit, and in a failure's output too

  Scenario: SCN-INT-REVIEW-RUN-2460-004 #2460: a declared testCommand runs instead of a given --test-command, and the output says so
    Then #2460: a declared testCommand runs instead of a given --test-command, and the output says so

  Scenario: SCN-INT-REVIEW-RUN-2460-005 #2460: the way the notice names to change a re-check's command, a testCommand declared at HEAD, is run by the re-check
    Then #2460: the way the notice names to change a re-check's command, a testCommand declared at HEAD, is run by the re-check

  Scenario: SCN-INT-REVIEW-RUN-2460-006 #2460 (r0-Q2): a docs-only change on the light path runs no test, and a given --test-command is said to be unused, in --pre-commit and after the commit
    Then #2460 (r0-Q2): a docs-only change on the light path runs no test, and a given --test-command is said to be unused, in --pre-commit and after the commit

  Scenario: SCN-INT-REVIEW-RUN-2460-007 #2460 (CodeRabbit on #2464): an unchanged HEAD replays its review; another --test-command is said to be unused there, and nothing runs
    Then #2460 (CodeRabbit on #2464): an unchanged HEAD replays its review; another --test-command is said to be unused there, and nothing runs
