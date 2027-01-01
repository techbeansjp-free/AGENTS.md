# Moved 1:1 from test/test_review_run_2460.mjs by scripts/bdd-codemod.mjs. Steps: test/steps/integration/test_review_run_2460.steps.mjs
@integration
Feature: test_review_run_2460

  Scenario: SCN-INT-REVIEW-RUN-2460-001 #2460: unusedTestCommand names the command that runs instead and why, and nothing when the given one runs
    Then #2460: unusedTestCommand names the command that runs instead and why, and nothing when the given one runs

  Scenario: SCN-INT-REVIEW-RUN-2460-002 #2460, #2866: a re-check given another --test-command runs it in place of the recorded one, and says so; the same command given again says nothing
    Then #2460, #2866: a re-check given another --test-command runs it in place of the recorded one, and says so; the same command given again says nothing

  Scenario: SCN-INT-REVIEW-RUN-2460-003 #2460, #2866: the replacement is said by the review-run after the commit, which runs no test again; a failure of the given command stops before the commit
    Then #2460, #2866: the replacement is said by the review-run after the commit, which runs no test again; a failure of the given command stops before the commit

  Scenario: SCN-INT-REVIEW-RUN-2460-004 #2866: where the base declares testCommand, a given --test-command runs in its place in the first review, the commit before a re-check and the re-check; the Reviewer reads both; the declaration is not run and stays the check before the merge
    Then #2866: where the base declares testCommand, a given --test-command runs in its place in the first review, the commit before a re-check and the re-check; the Reviewer reads both; the declaration is not run and stays the check before the merge

  Scenario: SCN-INT-REVIEW-RUN-2460-005 #2460, #2866: a testCommand declared at HEAD is run by a re-check given no --test-command
    Then #2460, #2866: a testCommand declared at HEAD is run by a re-check given no --test-command

  Scenario: SCN-INT-REVIEW-RUN-2460-006 #2460 (r0-Q2): a docs-only change on the light path runs no test, and a given --test-command is said to be unused, in --pre-commit and after the commit
    Then #2460 (r0-Q2): a docs-only change on the light path runs no test, and a given --test-command is said to be unused, in --pre-commit and after the commit

  Scenario: SCN-INT-REVIEW-RUN-2460-007 #2460 (CodeRabbit on #2464): an unchanged HEAD replays its review; another --test-command is said to be unused there, and nothing runs
    Then #2460 (CodeRabbit on #2464): an unchanged HEAD replays its review; another --test-command is said to be unused there, and nothing runs
