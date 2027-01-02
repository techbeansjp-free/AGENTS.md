# Steps: test/steps/integration/test_local_check_2866.steps.mjs
@integration
Feature: test_local_check_2866

  @REQ-LOCALTEST-001
  Scenario: SCN-INT-LOCAL-CHECK-2866-001 #2866: local-check takes the pass of the declared testCommand that the re-check gate or review-run ran on the same clean HEAD tree, and runs nothing
    Then #2866: local-check takes the pass of the declared testCommand that the re-check gate or review-run ran on the same clean HEAD tree, and runs nothing

  @REQ-LOCALTEST-001
  Scenario: SCN-INT-LOCAL-CHECK-2866-002 #2866: local-check takes the pass of the review chain's command that --pre-commit ran on the same tree, not that of another command or tree
    Then #2866: local-check takes the pass of the review chain's command that --pre-commit ran on the same tree, not that of another command or tree

  @REQ-LOCALTEST-001
  Scenario: SCN-INT-LOCAL-CHECK-2866-003 #2866: a failed local-check of a command on a tree makes its earlier passes there not taken again
    Then #2866: a failed local-check of a command on a tree makes its earlier passes there not taken again

  @REQ-LOCALTEST-001
  Scenario: SCN-INT-LOCAL-CHECK-2866-004 #2866: a pass run in a subdirectory of the worktree is not taken for the top directory
    Then #2866: a pass run in a subdirectory of the worktree is not taken for the top directory

  @REQ-LOCALTEST-001
  Scenario: SCN-INT-LOCAL-CHECK-2866-005 #2866: review-run records no pass for a HEAD committed after its verification
    Then #2866: review-run records no pass for a HEAD committed after its verification

  @REQ-LOCALTEST-001
  Scenario: SCN-INT-LOCAL-CHECK-2866-006 #2866: the review after the commit takes a --pre-commit pass only from the same directory
    Then #2866: the review after the commit takes a --pre-commit pass only from the same directory
