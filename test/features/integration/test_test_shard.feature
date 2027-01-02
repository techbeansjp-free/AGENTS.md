# Moved 1:1 from test/test_test_shard.mjs by scripts/bdd-codemod.mjs. Steps: test/steps/integration/test_test_shard.steps.mjs
@integration
Feature: test_test_shard

  Scenario: SCN-INT-TEST-SHARD-001 package.json still runs the command whose files the shards split
    Then package.json still runs the command whose files the shards split

  Scenario: SCN-INT-TEST-SHARD-002 every shard count splits the real test files into disjoint, non-empty shards that cover them all
    Then every shard count splits the real test files into disjoint, non-empty shards that cover them all

  Scenario: SCN-INT-TEST-SHARD-003 the split is the same whatever order the files are listed in, and stays within the greedy bound
    Then the split is the same whatever order the files are listed in, and stays within the greedy bound

  Scenario: SCN-INT-TEST-SHARD-004 a file without a recorded time weighs the median and is still placed; times of removed files are ignored
    Then a file without a recorded time weighs the median and is still placed; times of removed files are ignored

  Scenario: SCN-INT-TEST-SHARD-005 more shards than files is refused, not split into empty shards
    Then more shards than files is refused, not split into empty shards

  Scenario: SCN-INT-TEST-SHARD-006 a link named like a test file is listed as the shell glob lists it
    Then a link named like a test file is listed as the shell glob lists it

  Scenario: SCN-INT-TEST-SHARD-007 the shard argument is <index>/<total> with the index within the total
    Then the shard argument is <index>/<total> with the index within the total

  Scenario: SCN-INT-TEST-SHARD-008 CLI: the shards together run every file once and a failing file fails only its shard
    Then CLI: the shards together run every file once and a failing file fails only its shard

  Scenario: SCN-INT-TEST-SHARD-009 CLI: it stops before running anything when package.json runs other files, a shard is empty or the argument is wrong
    Then CLI: it stops before running anything when package.json runs other files, a shard is empty or the argument is wrong

  @REQ-CI-001
  Scenario: SCN-INT-TEST-SHARD-012 a file that runs a pool of processes weighs its CPU time, seconds times its width
    Then a file that runs a pool of processes weighs its CPU time, seconds times its width

  @REQ-CI-001
  Scenario: SCN-INT-TEST-SHARD-013 CLI: a width that is not a finite number of at least 1 stops the split before running anything, and a valid one splits by CPU time
    Then CLI: a width that is not a finite number of at least 1 stops the split before running anything, and a valid one splits by CPU time

  @REQ-CI-001
  Scenario: SCN-INT-TEST-SHARD-010 CI runs every shard of each Node.js version, as many as it passes to the script
    Then CI runs every shard of each Node.js version, as many as it passes to the script

  @REQ-CI-002 @conditional-skip
  Scenario: SCN-INT-TEST-SHARD-011 the required checks linux and linux (engines floor) pass only when every shard of their version passed
    Then the required checks linux and linux (engines floor) pass only when every shard of their version passed
