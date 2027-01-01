# Steps: test/steps/integration/test_review_run_2836.steps.mjs
@integration
Feature: test_review_run_2836

  @REQ-PRECOMMIT-001
  Scenario: SCN-INT-REVIEW-RUN-2836-001 #2836: the base's defaultTestCommand is the --test-command of --pre-commit and of the review after the commit, which reuses the pass
    Then #2836: the base's defaultTestCommand is the --test-command of --pre-commit and of the review after the commit, which reuses the pass

  @REQ-PRECOMMIT-001
  Scenario: SCN-INT-REVIEW-RUN-2836-002 #2836: a --test-command given and a declared testCommand run in place of defaultTestCommand
    Then #2836: a --test-command given and a declared testCommand run in place of defaultTestCommand

  @REQ-PRECOMMIT-001
  Scenario: SCN-INT-REVIEW-RUN-2836-003 #2836: a defaultTestCommand that is not a non-empty string stops, and one only the work branch declares has no effect
    Then #2836: a defaultTestCommand that is not a non-empty string stops, and one only the work branch declares has no effect

  @REQ-PRECOMMIT-001
  Scenario: SCN-INT-REVIEW-RUN-2836-004 #2836: a re-check runs the command its first review recorded from defaultTestCommand, and takes no new default
    Then #2836: a re-check runs the command its first review recorded from defaultTestCommand, and takes no new default

  @REQ-PRECOMMIT-001
  Scenario: SCN-INT-REVIEW-RUN-2836-005 #2836: a new first review that takes over a failed re-check runs the chain's command, not defaultTestCommand, with or without --restart
    Then #2836: a new first review that takes over a failed re-check runs the chain's command, not defaultTestCommand, with or without --restart
