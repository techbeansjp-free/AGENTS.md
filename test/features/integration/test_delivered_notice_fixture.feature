# Moved 1:1 from test/test_delivered_notice_fixture.mjs by scripts/bdd-codemod.mjs. Steps: test/steps/integration/test_delivered_notice_fixture.steps.mjs
@integration
Feature: test_delivered_notice_fixture

  Scenario: SCN-INT-DELIVERED-NOTICE-FIXTURE-001 delivered-notice fixtures share proof only for the same state directory, session and agent
    Then delivered-notice fixtures share proof only for the same state directory, session and agent
