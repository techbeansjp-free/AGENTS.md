# Moved 1:1 from test/test_default_deliberation.mjs by scripts/bdd-codemod.mjs. Steps: test/steps/unit/test_default_deliberation.steps.mjs
@unit
Feature: test_default_deliberation

  Scenario: SCN-UNIT-DEFAULT-DELIBERATION-001 the reference states objective triggers, explicit non-triggers, a bounded parallel procedure and the output
    Then the reference states objective triggers, explicit non-triggers, a bounded parallel procedure and the output

  Scenario: SCN-UNIT-DEFAULT-DELIBERATION-002 model rules: same-model contexts are allowed but not called multi-model; Fable/Astra only on explicit designation; no fallback
    Then model rules: same-model contexts are allowed but not called multi-model; Fable/Astra only on explicit designation; no fallback

  Scenario: SCN-UNIT-DEFAULT-DELIBERATION-003 the purpose Skills and the ASC principle point to the reference; the optional explicit-only Skill is gone
    Then the purpose Skills and the ASC principle point to the reference; the optional explicit-only Skill is gone

  Scenario: SCN-UNIT-DEFAULT-DELIBERATION-004 the reference stays small and is read only where it applies
    Then the reference stays small and is read only where it applies
