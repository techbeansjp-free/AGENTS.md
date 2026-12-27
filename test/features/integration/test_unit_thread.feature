# Moved 1:1 from test/test_unit_thread.mjs by scripts/bdd-codemod.mjs. Steps: test/steps/integration/test_unit_thread.steps.mjs
@integration
Feature: test_unit_thread

  Scenario: SCN-INT-UNIT-THREAD-001 controller result does not conceal a later failing exit
    Then controller result does not conceal a later failing exit

  Scenario: SCN-INT-UNIT-THREAD-002 controller error and missing result both reject
    Then controller error and missing result both reject

  @conditional-skip
  Scenario: SCN-INT-UNIT-THREAD-003 synchronous work in another controller cannot starve network preflight
    Then synchronous work in another controller cannot starve network preflight

  Scenario: SCN-INT-UNIT-THREAD-004 failure diagnostics are preserved without becoming a successful result
    Then failure diagnostics are preserved without becoming a successful result

  Scenario: SCN-INT-UNIT-THREAD-005 trusted worker threads atomically share admission budget without global session state
    Then trusted worker threads atomically share admission budget without global session state
