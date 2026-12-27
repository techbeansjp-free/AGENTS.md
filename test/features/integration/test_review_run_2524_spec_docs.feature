# Moved 1:1 from test/test_review_run_2524_spec_docs.mjs by scripts/bdd-codemod.mjs. Steps: test/steps/integration/test_review_run_2524_spec_docs.steps.mjs
@integration
Feature: test_review_run_2524_spec_docs

  Scenario: SCN-INT-REVIEW-RUN-2524-SPEC-DOCS-001 documents under tests/spec/specs, and documents named like tests, are not test files; code there still is
    Then documents under tests/spec/specs, and documents named like tests, are not test files; code there still is

  Scenario: SCN-INT-REVIEW-RUN-2524-SPEC-DOCS-002 a docs-only project with copied spec documents has no test evidence; a code test or a manifest still is evidence
    Then a docs-only project with copied spec documents has no test evidence; a code test or a manifest still is evidence
