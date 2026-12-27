# Moved 1:1 from test/test_project_context.mjs by scripts/bdd-codemod.mjs. Steps: test/steps/integration/test_project_context.steps.mjs
@integration
Feature: test_project_context

  Scenario: SCN-INT-PROJECT-CONTEXT-001 scoped rules avoid irrelevant bodies and bind selected content without exposing it
    Then scoped rules avoid irrelevant bodies and bind selected content without exposing it

  Scenario: SCN-INT-PROJECT-CONTEXT-002 no settings needs no manifest, while legacy and unindexed rules are explicit
    Then no settings needs no manifest, while legacy and unindexed rules are explicit

  Scenario: SCN-INT-PROJECT-CONTEXT-003 malformed, missing and escaping selected references fail instead of silently waiving rules
    Then malformed, missing and escaping selected references fail instead of silently waiving rules

  Scenario: SCN-INT-PROJECT-CONTEXT-004 separate project selections never reuse another project context
    Then separate project selections never reuse another project context

  Scenario: SCN-INT-PROJECT-CONTEXT-005 optional ancestor discovery permits a planned file-to-directory change
    Then optional ancestor discovery permits a planned file-to-directory change

  Scenario: SCN-INT-PROJECT-CONTEXT-006 shared ancestor rules are read once per selection and refreshed on the next call
    Then shared ancestor rules are read once per selection and refreshed on the next call

  Scenario: SCN-INT-PROJECT-CONTEXT-007 optional missing rule cache cannot waive a required manifest rule
    Then optional missing rule cache cannot waive a required manifest rule

  Scenario: SCN-INT-PROJECT-CONTEXT-008 manifest and legacy discovery share one read without losing legacy notice or freshness
    Then manifest and legacy discovery share one read without losing legacy notice or freshness

  Scenario: SCN-INT-PROJECT-CONTEXT-009 one trailing slash on a changed path selects the same rules as the path without it (#1882)
    Then one trailing slash on a changed path selects the same rules as the path without it (#1882)

  Scenario: SCN-INT-PROJECT-CONTEXT-010 only one trailing slash is accepted; other non project-relative changed paths stay rejected (#1882)
    Then only one trailing slash is accepted; other non project-relative changed paths stay rejected (#1882)
