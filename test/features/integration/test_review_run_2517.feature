# Moved 1:1 from test/test_review_run_2517.mjs by scripts/bdd-codemod.mjs. Steps: test/steps/integration/test_review_run_2517.steps.mjs
@integration
Feature: test_review_run_2517

  Scenario: SCN-INT-REVIEW-RUN-2517-001 a time-out names the way of the state it ran in: --test-command only where it is the command that runs
    Then a time-out names the way of the state it ran in: --test-command only where it is the command that runs

  Scenario: SCN-INT-REVIEW-RUN-2517-002 a re-check cut at the limit goes on by the way it names: a narrower --test-command, or the declaration in the change
    Then a re-check cut at the limit goes on by the way it names: a narrower --test-command, or the declaration in the change

  Scenario: SCN-INT-REVIEW-RUN-2517-003 a new first review that takes over a failed re-check names, at a time-out, the chain's command and not --test-command
    Then a new first review that takes over a failed re-check names, at a time-out, the chain's command and not --test-command

  Scenario: SCN-INT-REVIEW-RUN-2517-004 testTimeout: the default without a declaration, the declared value in range, a stop for any other value
    Then testTimeout: the default without a declaration, the declared value in range, a stop for any other value

  Scenario: SCN-INT-REVIEW-RUN-2517-005 review-run runs the test with the 30-minute default when the base declares no testTimeoutMs
    Then review-run runs the test with the 30-minute default when the base declares no testTimeoutMs

  Scenario: SCN-INT-REVIEW-RUN-2517-006 review-run uses the base testTimeoutMs, and names it in the time-out with the limit in use
    Then review-run uses the base testTimeoutMs, and names it in the time-out with the limit in use

  Scenario: SCN-INT-REVIEW-RUN-2517-007 a time-out at the largest testTimeoutMs does not advise lengthening the limit (a larger value is refused)
    Then a time-out at the largest testTimeoutMs does not advise lengthening the limit (a larger value is refused)

  Scenario: SCN-INT-REVIEW-RUN-2517-008 a testTimeoutMs the change under review declares is not used (the base value or the default is)
    Then a testTimeoutMs the change under review declares is not used (the base value or the default is)

  Scenario: SCN-INT-REVIEW-RUN-2517-009 an invalid base testTimeoutMs is refused before any test runs, in the review and before the commit
    Then an invalid base testTimeoutMs is refused before any test runs, in the review and before the commit

  Scenario: SCN-INT-REVIEW-RUN-2517-010 --pre-commit runs the test (and the convention test) with the base testTimeoutMs
    Then --pre-commit runs the test (and the convention test) with the base testTimeoutMs

  Scenario: SCN-INT-REVIEW-RUN-2517-011 a re-check verified with the chain's recorded command (config:null) also takes the base testTimeoutMs and names it when cut
    Then a re-check verified with the chain's recorded command (config:null) also takes the base testTimeoutMs and names it when cut
