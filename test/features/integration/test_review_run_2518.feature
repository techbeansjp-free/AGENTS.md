# Moved 1:1 from test/test_review_run_2518.mjs by scripts/bdd-codemod.mjs. Steps: test/steps/integration/test_review_run_2518.steps.mjs
@integration
Feature: test_review_run_2518

  Scenario: SCN-INT-REVIEW-RUN-2518-001 #2518: every kind of printed review-run command is accepted by reviewRunArgs, after every call the check accepts
    Then #2518: every kind of printed review-run command is accepted by reviewRunArgs, after every call the check accepts

  Scenario: SCN-INT-REVIEW-RUN-2518-002 #2518: the restart command drops the arguments that continue a chain, with their values, and keeps the rest
    Then #2518: the restart command drops the arguments that continue a chain, with their values, and keeps the rest

  Scenario: SCN-INT-REVIEW-RUN-2518-003 #2518: the commands review-run prints with arguments added (the question choices, a test command, an Issue) are accepted too
    Then #2518: the commands review-run prints with arguments added (the question choices, a test command, an Issue) are accepted too

  Scenario: SCN-INT-REVIEW-RUN-2518-004 #2518: the prose ways to a new first review say the question arguments are dropped with --restart
    Then #2518: the prose ways to a new first review say the question arguments are dropped with --restart

  Scenario: SCN-INT-REVIEW-RUN-2518-005 #2518 (review L1): the prose of review-run that names a new first review says the question arguments are dropped
    Then #2518 (review L1): the prose of review-run that names a new first review says the question arguments are dropped

  Scenario: SCN-INT-REVIEW-RUN-2518-006 #2518: after a re-check call with --unreached-question, the printed --restart command runs as printed (a clean base merge)
    Then #2518: after a re-check call with --unreached-question, the printed --restart command runs as printed (a clean base merge)
