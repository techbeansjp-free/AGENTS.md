# Moved 1:1 from test/test_review_run_04_ledger_split.mjs by scripts/bdd-codemod.mjs. Steps: test/steps/e2e/test_review_run_04_ledger_split.steps.mjs
@e2e
Feature: test_review_run_04_ledger_split

  Scenario: SCN-E2E-REVIEW-RUN-04-LEDGER-SPLIT-001 #2340 M6: durable review paths accept real aliases and genuine absence, never malformed references
    Then #2340 M6: durable review paths accept real aliases and genuine absence, never malformed references

  @conditional-skip
  Scenario: SCN-E2E-REVIEW-RUN-04-LEDGER-SPLIT-002 #2324: branch and common Git directory preserve significant trailing whitespace
    Then #2324: branch and common Git directory preserve significant trailing whitespace

  @conditional-skip
  Scenario: SCN-E2E-REVIEW-RUN-04-LEDGER-SPLIT-003 #2324 review M1: when the record of open findings cannot be written, the review (single, and each part of a split one) is failed, never completed
    Then #2324 review M1: when the record of open findings cannot be written, the review (single, and each part of a split one) is failed, never completed

  Scenario: SCN-E2E-REVIEW-RUN-04-LEDGER-SPLIT-004 #2324 review N1: a split re-check whose part failed leaves the earlier record; one whose parts all completed replaces it
    Then #2324 review N1: a split re-check whose part failed leaves the earlier record; one whose parts all completed replaces it

  Scenario: SCN-E2E-REVIEW-RUN-04-LEDGER-SPLIT-005 #2301 M1: initial review-run and split review guidance records excluded same-kind reasons at their exact sources
    Then #2301 M1: initial review-run and split review guidance records excluded same-kind reasons at their exact sources

  Scenario: SCN-E2E-REVIEW-RUN-04-LEDGER-SPLIT-006 #2301 M2: a verified failed split on another branch does not block independent full or light review
    Then #2301 M2: a verified failed split on another branch does not block independent full or light review

  Scenario: SCN-E2E-REVIEW-RUN-04-LEDGER-SPLIT-007 #2340 H14: failed initial split retries carry findings at the same HEAD including before index publication
    Then #2340 H14: failed initial split retries carry findings at the same HEAD including before index publication

  @conditional-skip
  Scenario: SCN-E2E-REVIEW-RUN-04-LEDGER-SPLIT-008 #2340 H14: a process killed before any split result can safely retry its persisted plan
    Then #2340 H14: a process killed before any split result can safely retry its persisted plan
