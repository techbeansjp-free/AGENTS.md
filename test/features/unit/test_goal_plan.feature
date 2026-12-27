# Moved 1:1 from test/test_goal_plan.mjs by scripts/bdd-codemod.mjs. Steps: test/steps/unit/test_goal_plan.steps.mjs
@unit
Feature: test_goal_plan

  Scenario: SCN-UNIT-GOAL-PLAN-001 disjoint units share a batch; integration follows both
    Then disjoint units share a batch; integration follows both

  Scenario: SCN-UNIT-GOAL-PLAN-002 cycles, missing and duplicate units fail closed
    Then cycles, missing and duplicate units fail closed

  Scenario: SCN-UNIT-GOAL-PLAN-003 undeclared ordering for read/write and ancestor-path conflicts fails
    Then undeclared ordering for read/write and ancestor-path conflicts fails

  Scenario: SCN-UNIT-GOAL-PLAN-004 shared contract generations must agree even with ordering
    Then shared contract generations must agree even with ordering

  Scenario: SCN-UNIT-GOAL-PLAN-005 changed input invalidates only affected unit and dependents
    Then changed input invalidates only affected unit and dependents

  Scenario: SCN-UNIT-GOAL-PLAN-006 changed intent invalidates all; contract change propagates
    Then changed intent invalidates all; contract change propagates

  Scenario: SCN-UNIT-GOAL-PLAN-007 unsafe paths and unknown contract pins are refused
    Then unsafe paths and unknown contract pins are refused

  Scenario: SCN-UNIT-GOAL-PLAN-008 legal constructor contract name does not invent a shared reference in other units
    Then legal constructor contract name does not invent a shared reference in other units

  Scenario: SCN-UNIT-GOAL-PLAN-009 removed constructor unit is reported and cannot be mistaken for an inherited digest
    Then removed constructor unit is reported and cannot be mistaken for an inherited digest

  Scenario: SCN-UNIT-GOAL-PLAN-010 large owner Goal retains dependencies and conflict rejection above 64 units
    Then large owner Goal retains dependencies and conflict rejection above 64 units
