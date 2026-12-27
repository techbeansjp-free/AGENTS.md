# Moved 1:1 from test/test_review_run_2471.mjs by scripts/bdd-codemod.mjs. Steps: test/steps/integration/test_review_run_2471.steps.mjs
@integration
Feature: test_review_run_2471

  Scenario: SCN-INT-REVIEW-RUN-2471-001 #2471 (#2452): after a Medium and a question, the printed re-check names r0-Q1 for each choice and the old command stops before its test and commit
    Then #2471 (#2452): after a Medium and a question, the printed re-check names r0-Q1 for each choice and the old command stops before its test and commit

  Scenario: SCN-INT-REVIEW-RUN-2471-002 #2471 (#2441, #2455): a question alone gives the same-HEAD re-check with its id; a re-check without a disposition launches no Reviewer
    Then #2471 (#2441, #2455): a question alone gives the same-HEAD re-check with its id; a re-check without a disposition launches no Reviewer

  Scenario: SCN-INT-REVIEW-RUN-2471-003 #2471: --unreached-question lets the re-check run without asking about the question, is repeated in the next command, and does not stop a later delta
    Then #2471: --unreached-question lets the re-check run without asking about the question, is repeated in the next command, and does not stop a later delta

  Scenario: SCN-INT-REVIEW-RUN-2471-004 #2471: host-session refuses a re-check without a disposition before the launch, and refuses an unknown or doubled one
    Then #2471: host-session refuses a re-check without a disposition before the launch, and refuses an unknown or doubled one

  Scenario: SCN-INT-REVIEW-RUN-2471-005 #2471 (independent review M1): after a delta that leaves a Medium, the printed re-check names the chain's question still without a disposition
    Then #2471 (independent review M1): after a delta that leaves a Medium, the printed re-check names the chain's question still without a disposition

  Scenario: SCN-INT-REVIEW-RUN-2471-006 #2471 (independent review L1, L2): an id the chain does not have stops a --pre-commit call before its test, and a delta of host-session before its launch
    Then #2471 (independent review L1, L2): an id the chain does not have stops a --pre-commit call before its test, and a delta of host-session before its launch
