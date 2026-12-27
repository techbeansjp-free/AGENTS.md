# Moved 1:1 from test/test_no_ci_merge_path.mjs by scripts/bdd-codemod.mjs. Steps: test/steps/e2e/test_no_ci_merge_path.steps.mjs
@e2e
Feature: test_no_ci_merge_path

  Scenario: SCN-E2E-NO-CI-MERGE-PATH-001 the files ASC installed are not tests of the project: --no-test is taken in a docs-only project with ASC installed
    Then the files ASC installed are not tests of the project: --no-test is taken in a docs-only project with ASC installed

  Scenario: SCN-E2E-NO-CI-MERGE-PATH-002 chainTestOf: the last command a re-check adopted, else the first review's command
    Then chainTestOf: the last command a re-check adopted, else the first review's command

  Scenario: SCN-E2E-NO-CI-MERGE-PATH-003 local-check runs the command the review chain recorded when the base declares none, and its evidence is bound to the chain
    Then local-check runs the command the review chain recorded when the base declares none, and its evidence is bound to the chain

  Scenario: SCN-E2E-NO-CI-MERGE-PATH-004 a --no-test chain has no command for local-check and reads as unrun
    Then a --no-test chain has no command for local-check and reads as unrun

  Scenario: SCN-E2E-NO-CI-MERGE-PATH-005 a test the re-check gate could not finish is not a passed verification for merge-check
    Then a test the re-check gate could not finish is not a passed verification for merge-check
