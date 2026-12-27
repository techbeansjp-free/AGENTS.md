@unit
Feature: bdd_foundation
  The Gherkin suite accepts only scenarios that really ran, and the codemod moves node:test files 1:1.

  Scenario: SCN-UNIT-BDD-FOUNDATION-001 A skipped scenario counts only when it declares a conditional skip
    Given a scenario result "SKIPPED" with tags "@conditional-skip"
    Then the result counts as passing
    Given a scenario result "SKIPPED" with tags ""
    Then the result is rejected as "skipped without @conditional-skip"
    Given a scenario result "UNDEFINED" with tags ""
    Then the result is rejected as "undefined"
    Given a scenario result "NOT_RUN" with tags ""
    Then the result is rejected as "not executed"

  Scenario: SCN-UNIT-BDD-FOUNDATION-002 The codemod moves the test body verbatim and keeps relative paths resolving from the old place
    Given a node:test file "test/test_sample.mjs" with a relative import, import.meta.url and two tests
    When the codemod plans its move to "test/steps/unit"
    Then the step file calls Then with nodeTest for each test
    And the test bodies are unchanged
    And the relative import points at the same file from "test/steps/unit"
    And import.meta.url is replaced by the URL of the old file

  Scenario: SCN-UNIT-BDD-FOUNDATION-003 The codemod refuses what it cannot move 1:1
    Given a node:test file "test/test_sample.mjs" that uses describe and test.only
    When the codemod plans its move to "test/steps/unit"
    Then the plan lists "imports describe from node:test" as a manual reason
    And the plan lists a manual reason starting with "test.only"

  Scenario: SCN-UNIT-BDD-FOUNDATION-004 SCN IDs are unique and match their layer, and the node:test drift ratchet holds
    Given a project whose unit feature uses "SCN-UNIT-X-001" twice and "SCN-INT-X-002" once
    And a node:test file "test/test_new.mjs" that is not listed for migration
    When the static check runs
    Then it reports "SCN-UNIT-X-001 is also used at"
    And it reports "SCN-INT-X-002 is not a unit ID"
    And it reports "test/test_new.mjs: a node:test file not listed"

  Scenario: SCN-UNIT-BDD-FOUNDATION-005 Repeated test names get a numbered step text, in the order node:test reports them
    Given node:test reported the tests "a", "b", "a", "a"
    Then their step texts are "a", "b", "a [2]", "a [3]"

  Scenario: SCN-UNIT-BDD-FOUNDATION-006 A file-level test.after becomes AfterAll of the feature process; process.argv inside a fixture string is not a reason to refuse
    Given a node:test file "test/test_sample.mjs" with a file-level test.after and process.argv[1] inside a string
    When the codemod plans its move to "test/steps/unit"
    Then the plan has no manual reason
    And the step file imports AfterAll and calls it in place of test.after

  Scenario: SCN-UNIT-BDD-FOUNDATION-007 A subtest's skip ends only the subtest, as in node:test
    Given a moved test whose subtest calls skip and whose own assertion passes
    When its step runs
    Then the step result is passed, not skipped
    Given a moved test that calls skip in its own body
    When its step runs
    Then the step result is skipped

  Scenario: SCN-UNIT-BDD-FOUNDATION-008 A step definition that no scenario uses fails the run
    Given a message stream where "test/steps/unit/x.steps.mjs" defines two steps and a scenario uses only the first
    Then the unused step definitions of "test/steps/unit/x.steps.mjs" are the second step only
    And a step file of another feature is not reported
    And a stream that writes the step file path with backslashes reports the same unused step

  Scenario: SCN-UNIT-BDD-FOUNDATION-009 The step usage check cannot pass silently, and shared steps are checked over the whole suite
    Given a run of "test/features/unit/x.feature" whose stream records step definitions only under another path
    Then the step usage problems say no step definition of the own step file was recorded
    Given runs of two features that both load the shared step "test/steps/common/shared.steps.mjs" and neither uses it
    Then the whole suite reports the shared step as used by no feature
    And a run of only some features does not report it
