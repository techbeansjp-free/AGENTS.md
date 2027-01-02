@unit
Feature: bdd_foundation
  The Gherkin suite accepts only scenarios that really ran, and the codemod moves node:test files 1:1.

  @REQ-BDD-001
  Scenario: SCN-UNIT-BDD-FOUNDATION-001 A skipped scenario counts only when it declares a conditional skip
    Given a scenario result "PASSED" with tags ""
    Then the result counts as passing
    Given a scenario result "FAILED" with tags "@conditional-skip"
    Then the result is rejected as "failed"
    Given a scenario result "PENDING" with tags ""
    Then the result is rejected as "pending"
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
    And the later group says unlisted node:test files are "fail"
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

  Scenario: SCN-UNIT-BDD-FOUNDATION-010 During the migration an unlisted node:test file is a warning counted in the later group, not a failure
    Given a project whose unit feature uses "SCN-UNIT-X-001" twice and "SCN-INT-X-002" once
    And a node:test file "test/test_new.mjs" that is not listed for migration
    And a node:test file "test/test_old.mjs" that is not listed for migration
    And the group "G1.json" lists "test/test_old.mjs"
    And the later group says unlisted node:test files are "later"
    When the static check runs
    Then no problem mentions "test/test_new.mjs"
    And no problem mentions "every list in test/bdd-migration is empty"
    And it warns that "test/test_new.mjs" is counted in the later group
    And it reports "SCN-UNIT-X-001 is also used at"

  Scenario: SCN-UNIT-BDD-FOUNDATION-011 The later mode keeps failing on a listed file that is missing and on a file listed in two groups
    Given a project whose unit feature uses "SCN-UNIT-A-001" twice and "SCN-UNIT-A-002" once
    And the later group says unlisted node:test files are "later"
    And a node:test file "test/test_twice.mjs" that is not listed for migration
    And the group "G1.json" lists "test/test_twice.mjs"
    And the group "later.json" lists "test/test_twice.mjs"
    And the group "G1.json" lists "test/test_gone.mjs"
    When the static check runs
    Then it reports "test/test_twice.mjs is listed in more than one group"
    And it reports "lists test/test_gone.mjs, which no longer exists"
    And it gives no warning

  Scenario: SCN-UNIT-BDD-FOUNDATION-012 The switch fails closed: no field, a wrong value or the field outside later.json is not the later mode
    Given a project whose unit feature uses "SCN-UNIT-A-001" twice and "SCN-UNIT-A-002" once
    And a node:test file "test/test_new.mjs" that is not listed for migration
    And the later group has no unlistedNodeTest field
    When the static check runs
    Then it reports "test/test_new.mjs: a node:test file not listed"
    Given the later group says unlisted node:test files are "warn"
    When the static check runs
    Then it reports "unlistedNodeTest is \"warn\", expected one of later, fail"
    And it reports "test/test_new.mjs: a node:test file not listed"
    Given a node:test file "test/test_old.mjs" that is not listed for migration
    And the group "G1.json" lists "test/test_old.mjs"
    And the later group says unlisted node:test files are "later"
    And the group "G1.json" also sets unlistedNodeTest to "later"
    When the static check runs
    Then it reports "G1.json: unlistedNodeTest belongs only in later.json"
    And no problem mentions "test/test_new.mjs"

  Scenario: SCN-UNIT-BDD-FOUNDATION-013 A test registered under a condition outside any function is a codemod warning; a condition inside the body is not
    Given a node:test file "test/test_sample.mjs" with one test under a platform condition and one without
    When the codemod plans its move to "test/steps/unit"
    Then the plan has no manual reason
    And the plan warns once that the test on line 2 is registered under a condition
    Given a node:test file "test/test_sample.mjs" whose condition is inside the test body
    When the codemod plans its move to "test/steps/unit"
    Then the plan has no warning

  Scenario: SCN-UNIT-BDD-FOUNDATION-014 The later mode cannot outlive the migration: with every list empty it fails until the switch is "fail"
    Given a project whose unit feature uses "SCN-UNIT-A-001" twice and "SCN-UNIT-A-002" once
    And the later group says unlisted node:test files are "later"
    When the static check runs
    Then it reports "every list in test/bdd-migration is empty, so the migration is over: set unlistedNodeTest to \"fail\""
    Given the later group says unlisted node:test files are "fail"
    When the static check runs
    Then no problem mentions "every list in test/bdd-migration is empty"

  Scenario: SCN-UNIT-BDD-FOUNDATION-015 The layer counts what the imported test helpers do, through helpers they import, and stops at a bound
    Given a test file that imports only the test helper "fixtures.mjs"
    And the helper "fixtures.mjs" imports the helper "temp-dir.mjs"
    And the helper "temp-dir.mjs" creates a temp dir with mkdtemp
    Then the layer of the test file is "integration"
    Given a test file that imports only the test helper "constants.mjs"
    And the helper "constants.mjs" exports only a number
    Then the layer of the test file is "unit"
    Given a test file that imports only the test helper "a.mjs"
    And the helper "a.mjs" imports the helper "b.mjs"
    And the helper "b.mjs" imports the helper "a.mjs"
    Then the layer of the test file is "unit"
    Given a test file that imports only the test helper "cli.mjs"
    And the helper "cli.mjs" names bin/asc-v05.mjs and spawns git
    Then the layer of the test file is "integration"
    Given a test file that imports "../src/x.mjs" outside the test helpers
    And the module "src/x.mjs" creates a temp dir with mkdtemp
    Then the layer of the test file is "unit"
    Given a test file that imports only "WAIT" from the test helper "bounds.mjs"
    And the helper "bounds.mjs" exports the constant "WAIT" and a function that spawns a child
    Then the layer of the test file is "unit"
    Given a test file that imports only "WAIT" from the test helper "bounds.mjs"
    And the helper "bounds.mjs" exports the constant "WAIT" and spawns git when it is imported
    Then the layer of the test file is "integration"
    Given a test file that imports only the test helper "missing.mjs"
    Then the layer of the test file fails with "cannot read the test helper test/helpers/missing.mjs: pass --layer"
    Given a test file whose test helpers import each other in a chain deeper than the bound
    Then the layer of the test file fails with "pass --layer"
    When the codemod plans its move to "test/steps/unit" with the layer "unit"
    Then the plan has the layer "unit"

  Scenario: SCN-UNIT-BDD-FOUNDATION-016 RegExp.exec is not a spawn: only a spawned ASC CLI makes a file e2e
    Given a test file that names "/pkg/bin/asc-v05.mjs" and calls RegExp exec on a string
    Then the layer of the test file is "unit"
    Given a test file that spawns "bin/asc-v05.mjs" with spawnSync
    Then the layer of the test file is "e2e"
    Given a test file that runs ASC_BIN with execFileSync
    Then the layer of the test file is "e2e"
    Given a test file that runs "bin/asc-v05.mjs" with exec from node:child_process
    Then the layer of the test file is "e2e"

  Scenario: SCN-UNIT-BDD-FOUNDATION-017 The moved files keep the layer the fixed rule gives them
    Then the layer of each moved step file under "integration" is "integration": "test_review_run_04_ledger_issue, test_review_run_04_ledger_retry, test_review_run_2432, test_review_run_2460, test_review_run_2471, test_review_run_2489, test_review_run_2493, test_review_run_2502, test_review_run_2510, test_review_run_2518, test_review_run_2532"
    And the layer of each moved step file under "unit" is "unit": "test_default_deliberation, test_skill_size_cap"
    And the layer of each moved step file under "e2e" is "e2e": "test_delegation_check, test_review_run_02_recheck, test_review_run_2379"

  Scenario: SCN-UNIT-BDD-FOUNDATION-018 A scenario whose later step fails is failed, though its first step passed
    Given a message stream of one scenario whose first step passed and second step failed
    Then the scenario result is "FAILED"

  @REQ-BDD-002
  Scenario: SCN-UNIT-BDD-FOUNDATION-019 A feature longer than its share of the pool runs as parts of alternate scenarios; a suite whose share covers every feature splits none
    Given features of 51, 6 and 3 scenarios
    Then with 2 workers the feature of 51 runs as parts of 26 and 25 alternate scenarios in its order, and the others whole
    And with 3 workers a suite of 48 features of 11 scenarios and one of 51 runs one process each
    And a feature with a Background, a Rule or a Scenario Outline runs whole, and its scenarios count in the share

  @REQ-BDD-002
  Scenario: SCN-UNIT-BDD-FOUNDATION-020 The parts of a feature merge into one run that fails when any part fails or leaves a scenario unrun
    Given two parts of one feature, each running its own half of three scenarios
    Then the merged run has every scenario in the feature's order with the result of the part that ran it
    And a scenario no part ran is not executed, and a step definition used by any part is used
    And the first non-zero exit of a part is the merged exit
    And a feature named twice runs once
