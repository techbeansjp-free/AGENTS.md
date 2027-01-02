# Steps: test/steps/integration/test_local_check_2866.steps.mjs
@integration
Feature: test_local_check_2866

  @REQ-LOCALTEST-001
  Scenario: SCN-INT-LOCAL-CHECK-2866-001 #2866: local-check takes the pass of the declared testCommand that the re-check gate or review-run ran on the same clean HEAD tree, and runs nothing
    Then #2866: local-check takes the pass of the declared testCommand that the re-check gate or review-run ran on the same clean HEAD tree, and runs nothing

  @REQ-LOCALTEST-001
  Scenario: SCN-INT-LOCAL-CHECK-2866-002 #2866: local-check takes the pass of the review chain's command that --pre-commit ran on the same tree, not that of another command or tree
    Then #2866: local-check takes the pass of the review chain's command that --pre-commit ran on the same tree, not that of another command or tree
