# Steps: test/steps/integration/test_review_run_2784.steps.mjs
@integration
Feature: test_review_run_2784

  @REQ-PRECOMMIT-001
  Scenario: SCN-INT-REVIEW-RUN-2784-001 #2784: with preCommitCommand declared, --pre-commit runs only it, and the review after the commit runs the whole testCommand at HEAD
    Then #2784: with preCommitCommand declared, --pre-commit runs only it, and the review after the commit runs the whole testCommand at HEAD

  @REQ-PRECOMMIT-001
  Scenario: SCN-INT-REVIEW-RUN-2784-002 #2784: without preCommitCommand, --pre-commit runs the whole test and the review after the commit takes it, as before
    Then #2784: without preCommitCommand, --pre-commit runs the whole test and the review after the commit takes it, as before

  @REQ-PRECOMMIT-001
  Scenario: SCN-INT-REVIEW-RUN-2784-003 #2784: a preCommitCommand that is not an argv stops, and one the guard stops (a recursive delete outside the worktree, a production change) is not run
    Then #2784: a preCommitCommand that is not an argv stops, and one the guard stops (a recursive delete outside the worktree, a production change) is not run

  @REQ-PRECOMMIT-001
  Scenario: SCN-INT-REVIEW-RUN-2784-004 #2784: a preCommitCommand declared only on the work branch has no effect
    Then #2784: a preCommitCommand declared only on the work branch has no effect

  @REQ-PRECOMMIT-001
  Scenario: SCN-INT-REVIEW-RUN-2784-005 #2784: local-check runs the whole testCommand, and evidence of the preCommitCommand does not count
    Then #2784: local-check runs the whole testCommand, and evidence of the preCommitCommand does not count

  @REQ-PRECOMMIT-002
  Scenario: SCN-INT-REVIEW-RUN-2784-006 #2784: the re-check gate takes a pass of the same declared test on the same clean tree, never a preCommitCommand pass
    Then #2784: the re-check gate takes a pass of the same declared test on the same clean tree, never a preCommitCommand pass

  @REQ-PRECOMMIT-001
  Scenario: SCN-INT-REVIEW-RUN-2784-007 #2784: on a re-check, --pre-commit runs only preCommitCommand and the whole testCommand runs at HEAD before the Reviewer
    Then #2784: on a re-check, --pre-commit runs only preCommitCommand and the whole testCommand runs at HEAD before the Reviewer

  @REQ-PRECOMMIT-002
  Scenario: SCN-INT-REVIEW-RUN-2784-008 #2784: the re-check gate records no pass for a run that did not start on the clean tree it ended on
    Then #2784: the re-check gate records no pass for a run that did not start on the clean tree it ended on

  @REQ-PRECOMMIT-001
  Scenario: SCN-INT-REVIEW-RUN-2784-009 #2784: a re-check that adds a --test-command before the commit runs the whole plan, not preCommitCommand
    Then #2784: a re-check that adds a --test-command before the commit runs the whole plan, not preCommitCommand
