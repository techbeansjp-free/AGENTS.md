# Moved 1:1 from test/test_review_run_04_ledger_retry.mjs by scripts/bdd-codemod.mjs. Steps: test/steps/integration/test_review_run_04_ledger_retry.steps.mjs
@integration
Feature: test_review_run_04_ledger_retry

  Scenario: SCN-INT-REVIEW-RUN-04-LEDGER-RETRY-001 #2340 H14: a persisted split with only terminal failed attempts can retry without any completed part
    Then #2340 H14: a persisted split with only terminal failed attempts can retry without any completed part

  Scenario: SCN-INT-REVIEW-RUN-04-LEDGER-RETRY-002 #2340 M1: a zero-finding initial retry still checks branch and merge base immediately before launch
    Then #2340 M1: a zero-finding initial retry still checks branch and merge base immediately before launch

  Scenario: SCN-INT-REVIEW-RUN-04-LEDGER-RETRY-003 retry of an unreadable Issue keeps the original request when only the retrieval diagnostic changes
    Then retry of an unreadable Issue keeps the original request when only the retrieval diagnostic changes

  Scenario: SCN-INT-REVIEW-RUN-04-LEDGER-RETRY-004 #2340 H14: an interrupted Issue review binds the actual title, URL and body before verification
    Then #2340 H14: an interrupted Issue review binds the actual title, URL and body before verification

  Scenario: SCN-INT-REVIEW-RUN-04-LEDGER-RETRY-005 #2340 H14: a failed split with clean completed parts still binds the original request
    Then #2340 H14: a failed split with clean completed parts still binds the original request

  @conditional-skip
  Scenario: SCN-INT-REVIEW-RUN-04-LEDGER-RETRY-006 #2340 H14: a killed host process retains completed parts beside a planned blank part
    Then #2340 H14: a killed host process retains completed parts beside a planned blank part

  Scenario: SCN-INT-REVIEW-RUN-04-LEDGER-RETRY-007 openChain reads a missing linked worktree through its retained administration directory
    Then openChain reads a missing linked worktree through its retained administration directory

  @conditional-skip
  Scenario: SCN-INT-REVIEW-RUN-04-LEDGER-RETRY-008 an interrupted split part with retained output but no completed status can retry its exact plan
    Then an interrupted split part with retained output but no completed status can retry its exact plan
