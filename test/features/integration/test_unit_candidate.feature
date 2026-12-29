# Moved 1:1 from test/test_unit_candidate.mjs by scripts/bdd-codemod.mjs. Steps: test/steps/integration/test_unit_candidate.steps.mjs
@integration
Feature: test_unit_candidate

  Scenario: SCN-INT-UNIT-CANDIDATE-001 restart imports actual SHA-256 candidate bytes without importing evidence
    Then restart imports actual SHA-256 candidate bytes without importing evidence
