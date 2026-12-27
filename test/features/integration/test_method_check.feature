# Moved 1:1 from test/test_method_check.mjs by scripts/bdd-codemod.mjs. Steps: test/steps/integration/test_method_check.steps.mjs
@integration
Feature: test_method_check

  Scenario: SCN-INT-METHOD-CHECK-001 the section: within 760 characters and 1,880 B; the self-questions, the scenarios first, then design and verification; the result is left in the tests
    Then the section: within 760 characters and 1,880 B; the self-questions, the scenarios first, then design and verification; the result is left in the tests

  Scenario: SCN-INT-METHOD-CHECK-002 the names of the list are the names the check knows, in order; each line is the name and when it applies, nothing more
    Then the names of the list are the names the check knows, in order; each line is the name and when it applies, nothing more

  Scenario: SCN-INT-METHOD-CHECK-003 scenario names: the name of a test or scenario on an added line, in the common forms of several languages; comments and rows without a name give none
    Then scenario names: the name of a test or scenario on an added line, in the common forms of several languages; comments and rows without a name give none

  Scenario: SCN-INT-METHOD-CHECK-004 the record: null without a change of code; tests added with the change are counted by file and line, at most 12 names are listed, and names with a word of refusal or boundary are counted
    Then the record: null without a change of code; tests added with the change are counted by file and line, at most 12 names are listed, and names with a word of refusal or boundary are counted

  Scenario: SCN-INT-METHOD-CHECK-005 risk-check records the tests added in merge-base..HEAD in its verdict line and never changes the decision by it
    Then risk-check records the tests added in merge-base..HEAD in its verdict line and never changes the decision by it

  Scenario: SCN-INT-METHOD-CHECK-006 scenarioNames: a long run of spaces before an unquoted argument does not take quadratic time
    Then scenarioNames: a long run of spaces before an unquoted argument does not take quadratic time

  Scenario: SCN-INT-METHOD-CHECK-007 the request section: the scenarios as data, what the machine read, and the missing scenario as the centre of the review
    Then the request section: the scenarios as data, what the machine read, and the missing scenario as the centre of the review

  Scenario: SCN-INT-METHOD-CHECK-008 the section is one of the sections the hook gives, common to every change of code
    Then the section is one of the sections the hook gives, common to every change of code
