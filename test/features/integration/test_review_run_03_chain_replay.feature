# Moved 1:1 from test/test_review_run_03_chain_replay.mjs by scripts/bdd-codemod.mjs. Steps: test/steps/integration/test_review_run_03_chain_replay.steps.mjs
@integration
Feature: test_review_run_03_chain_replay

  Scenario: SCN-INT-REVIEW-RUN-03-CHAIN-REPLAY-001 #2340: a renamed branch keeps the open findings of its former name
    Then #2340: a renamed branch keeps the open findings of its former name

  Scenario: SCN-INT-REVIEW-RUN-03-CHAIN-REPLAY-002 #2301 M2: review-run continues and replays a Git-verified renamed branch, never an ambiguous reused name
    Then #2301 M2: review-run continues and replays a Git-verified renamed branch, never an ambiguous reused name

  Scenario: SCN-INT-REVIEW-RUN-03-CHAIN-REPLAY-003 #2340: a finding published during verification stops an unapproved fresh review
    Then #2340: a finding published during verification stops an unapproved fresh review

  Scenario: SCN-INT-REVIEW-RUN-03-CHAIN-REPLAY-004 host-session retains an open finding without a verified scope if a predecessor branch alias changes during publication
    Then host-session retains an open finding without a verified scope if a predecessor branch alias changes during publication

  Scenario: SCN-INT-REVIEW-RUN-03-CHAIN-REPLAY-005 #2340 M2: completion and same-HEAD replay both refuse submission when another review records open findings
    Then #2340 M2: completion and same-HEAD replay both refuse submission when another review records open findings

  Scenario: SCN-INT-REVIEW-RUN-03-CHAIN-REPLAY-006 #2301 M20, #2876: review-run keeps light guidance when review questions are relevant
    Then #2301 M20, #2876: review-run keeps light guidance when review questions are relevant

  Scenario: SCN-INT-REVIEW-RUN-03-CHAIN-REPLAY-007 #2301 M20: single and split rechecks carry questions from the full PR scope, excluding its base
    Then #2301 M20: single and split rechecks carry questions from the full PR scope, excluding its base

  Scenario: SCN-INT-REVIEW-RUN-03-CHAIN-REPLAY-008 completed question reporting remains visible when concurrent findings prevent submission
    Then completed question reporting remains visible when concurrent findings prevent submission

  Scenario: SCN-INT-REVIEW-RUN-03-CHAIN-REPLAY-009 #2301 M18, #2876: completion and replay give the submission with a concurrent question, and a restart carries it
    Then #2301 M18, #2876: completion and replay give the submission with a concurrent question, and a restart carries it

  Scenario: SCN-INT-REVIEW-RUN-03-CHAIN-REPLAY-010 same-HEAD replay refuses a changed terminal review even if the chain itself remains valid
    Then same-HEAD replay refuses a changed terminal review even if the chain itself remains valid

  Scenario: SCN-INT-REVIEW-RUN-03-CHAIN-REPLAY-011 same-HEAD submission refuses a changed but valid split index and accepts its restoration
    Then same-HEAD submission refuses a changed but valid split index and accepts its restoration

  Scenario: SCN-INT-REVIEW-RUN-03-CHAIN-REPLAY-012 #2413: a change that adds a test breaking the declared convention stops before the commit; fixed, it is committed and its test is not run again
    Then #2413: a change that adds a test breaking the declared convention stops before the commit; fixed, it is committed and its test is not run again

  Scenario: SCN-INT-REVIEW-RUN-03-CHAIN-REPLAY-013 #2413: the convention test is not run for a change outside the test area, nor without a declaration; a declaration that is not an argv stops
    Then #2413: the convention test is not run for a change outside the test area, nor without a declaration; a declaration that is not an argv stops

  Scenario: SCN-INT-REVIEW-RUN-03-CHAIN-REPLAY-014 #2413: changesTests counts both paths of a rename, and a change outside the test area as none
    Then #2413: changesTests counts both paths of a rename, and a change outside the test area as none

  Scenario: SCN-INT-REVIEW-RUN-03-CHAIN-REPLAY-015 #2413: on a re-check, a remediation that adds a test breaking the convention stops before its commit
    Then #2413: on a re-check, a remediation that adds a test breaking the convention stops before its commit
