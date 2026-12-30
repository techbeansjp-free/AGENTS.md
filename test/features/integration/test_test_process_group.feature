# Moved 1:1 from test/test_test_process_group.mjs by scripts/bdd-codemod.mjs. Steps: test/steps/integration/test_test_process_group.steps.mjs
@integration
Feature: test_test_process_group

  @conditional-skip
  Scenario: SCN-INT-TEST-PROCESS-GROUP-001 a command within its limit: its status and output, as spawnSync gives them
    Then a command within its limit: its status and output, as spawnSync gives them

  @conditional-skip
  Scenario: SCN-INT-TEST-PROCESS-GROUP-002 at the limit the whole group gets SIGTERM, then SIGKILL after the grace period; nothing is left
    Then at the limit the whole group gets SIGTERM, then SIGKILL after the grace period; nothing is left

  @conditional-skip
  Scenario: SCN-INT-TEST-PROCESS-GROUP-003 members left in the group after the command ended within its limit are killed
    Then members left in the group after the command ended within its limit are killed

  @conditional-skip
  Scenario: SCN-INT-TEST-PROCESS-GROUP-004 a preload that prints does not break the result, which does not travel on the helper stdout
    Then a preload that prints does not break the result, which does not travel on the helper stdout

  @conditional-skip
  Scenario: SCN-INT-TEST-PROCESS-GROUP-005 a signal to the helper kills the group and the helper ends only once it is empty
    Then a signal to the helper kills the group and the helper ends only once it is empty

  @conditional-skip
  Scenario: SCN-INT-TEST-PROCESS-GROUP-006 after a normal exit the group is killed even when the check finds no live member
    Then after a normal exit the group is killed even when the check finds no live member

  Scenario: SCN-INT-TEST-PROCESS-GROUP-007 the tests liveness check: a zombie is ended, a Z main thread with a running thread is not
    Then the tests liveness check: a zombie is ended, a Z main thread with a running thread is not

  @conditional-skip
  Scenario: SCN-INT-TEST-PROCESS-GROUP-008 a relative TMPDIR does not lose the result
    Then a relative TMPDIR does not lose the result

  Scenario: SCN-INT-TEST-PROCESS-GROUP-009 liveMembers counts the members of the group that are not zombies, and says null when /proc cannot tell
    Then liveMembers counts the members of the group that are not zombies, and says null when /proc cannot tell

  @conditional-skip
  Scenario: SCN-INT-TEST-PROCESS-GROUP-010 the helper returns groupLeft at once when its direct child outlives SIGKILL
    Then the helper returns groupLeft at once when its direct child outlives SIGKILL

  @conditional-skip
  Scenario: SCN-INT-TEST-PROCESS-GROUP-011 the caller killed with SIGKILL: the helper ends the test group
    Then the caller killed with SIGKILL: the helper ends the test group

  @conditional-skip
  Scenario: SCN-INT-TEST-PROCESS-GROUP-012 a helper whose caller is not its parent from the start ends the test group
    Then a helper whose caller is not its parent from the start ends the test group

  @conditional-skip
  Scenario: SCN-INT-TEST-PROCESS-GROUP-013 a signal to the helper sends SIGTERM first, so the test can end its child in another group
    Then a signal to the helper sends SIGTERM first, so the test can end its child in another group

  @conditional-skip
  Scenario: SCN-INT-TEST-PROCESS-GROUP-014 a second signal during the grace sends SIGKILL at once
    Then a second signal during the grace sends SIGKILL at once

  @conditional-skip
  Scenario: SCN-INT-TEST-PROCESS-GROUP-015 a declared stop grace waits for a test that takes longer than the default to end its child
    Then a declared stop grace waits for a test that takes longer than the default to end its child

  @conditional-skip
  Scenario: SCN-INT-TEST-PROCESS-GROUP-016 the helper killed with SIGKILL: its watcher ends the test group
    Then the helper killed with SIGKILL: its watcher ends the test group

  @conditional-skip
  Scenario: SCN-INT-TEST-PROCESS-GROUP-017 the caller's group killed with SIGKILL during the grace: the watcher ends the test group
    Then the caller's group killed with SIGKILL during the grace: the watcher ends the test group

  @conditional-skip
  Scenario: SCN-INT-TEST-PROCESS-GROUP-018 the helper killed during the grace at the limit: the watcher waits what is left of that grace
    Then the helper killed during the grace at the limit: the watcher waits what is left of that grace
