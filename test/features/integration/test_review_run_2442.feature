# Moved 1:1 from test/test_review_run_2442.mjs by scripts/bdd-codemod.mjs. Steps: test/steps/integration/test_review_run_2442.steps.mjs
@integration
Feature: test_review_run_2442

  Scenario: SCN-INT-REVIEW-RUN-2442-001 #2442: the allowed new first review the guidance names is the next run of the record, and review-run continues it with a base merge check and a later commit's re-check
    Then #2442: the allowed new first review the guidance names is the next run of the record, and review-run continues it with a base merge check and a later commit's re-check

  Scenario: SCN-INT-REVIEW-RUN-2442-002 #2442: a new first review written outside the record, or for another branch, is not taken as the chain
    Then #2442: a new first review written outside the record, or for another branch, is not taken as the chain

  Scenario: SCN-INT-REVIEW-RUN-2442-003 #2442 r0-Q1: a first review in the record takes the binding of the chain whose every status hash it carried, followed back by its links
    Then #2442 r0-Q1: a first review in the record takes the binding of the chain whose every status hash it carried, followed back by its links

  Scenario: SCN-INT-REVIEW-RUN-2442-004 #2442 (CodeRabbit on 23d58a2f2): a guided host-session claims its whole run of the record and never writes into a run another review took
    Then #2442 (CodeRabbit on 23d58a2f2): a guided host-session claims its whole run of the record and never writes into a run another review took

  Scenario: SCN-INT-REVIEW-RUN-2442-005 #2442 r0-Q1: a chain without a binding is not re-checked as verified without a test command, and takes the user's later prompts
    Then #2442 r0-Q1: a chain without a binding is not re-checked as verified without a test command, and takes the user's later prompts

  Scenario: SCN-INT-REVIEW-RUN-2442-006 #2442 (CodeRabbit on 686238ae5): the printed name of the new first review stays within host-session's 200 characters
    Then #2442 (CodeRabbit on 686238ae5): the printed name of the new first review stays within host-session's 200 characters

  Scenario: SCN-INT-REVIEW-RUN-2442-007 #2442 (review 008 Q1): the request of a restart keeps the original and the users' prompts, not an older HEAD's sections, and is the same taken again
    Then #2442 (review 008 Q1): the request of a restart keeps the original and the users' prompts, not an older HEAD's sections, and is the same taken again

  Scenario: SCN-INT-REVIEW-RUN-2442-008 #2442 (review 008 M1): a chain without a binding that a re-check verified by an accepted --no-test goes on without flags until the project has tests
    Then #2442 (review 008 M1): a chain without a binding that a re-check verified by an accepted --no-test goes on without flags until the project has tests

  Scenario: SCN-INT-REVIEW-RUN-2442-009 #2445: src/ has no import cycle, and the name of the review-run record is written in one module
    Then #2445: src/ has no import cycle, and the name of the review-run record is written in one module
