# Moved 1:1 from test/test_delegation_stop.mjs by scripts/bdd-codemod.mjs. Steps: test/steps/e2e/test_delegation_stop.steps.mjs
@e2e
Feature: test_delegation_stop

  Scenario: SCN-E2E-DELEGATION-STOP-001 the trial answer is blocked once with the verdict, the record lines, the -R target and the exceptions
    Then the trial answer is blocked once with the verdict, the record lines, the -R target and the exceptions

  Scenario: SCN-E2E-DELEGATION-STOP-002 the reason shows at most two record lines, each cut, so it stays bounded
    Then the reason shows at most two record lines, each cut, so it stays bounded

  Scenario: SCN-E2E-DELEGATION-STOP-003 each pass condition lets the stop happen, before Git or the check where it can
    Then each pass condition lets the stop happen, before Git or the check where it can

  Scenario: SCN-E2E-DELEGATION-STOP-004 the hook entry fails open: an exception, a bad input or the switch print nothing and exit 0
    Then the hook entry fails open: an exception, a bad input or the switch print nothing and exit 0

  @conditional-skip
  Scenario: SCN-E2E-DELEGATION-STOP-005 the registered command: the trial answer is blocked (also JSON-escaped), ordinary answers do not start Node
    Then the registered command: the trial answer is blocked (also JSON-escaped), ordinary answers do not start Node

  Scenario: SCN-E2E-DELEGATION-STOP-006 review stop: a commit of this session's worktree without a review blocks the stop once, and names the command
    Then review stop: a commit of this session's worktree without a review blocks the stop once, and names the command

  Scenario: SCN-E2E-DELEGATION-STOP-007 review stop: with many linked worktrees (others' and other sessions'), this session's one is still found (independent review M1)
    Then review stop: with many linked worktrees (others' and other sessions'), this session's one is still found (independent review M1)

  @conditional-skip
  Scenario: SCN-E2E-DELEGATION-STOP-008 review stop: a separate Git common directory ending in whitespace identifies the actual worktree
    Then review stop: a separate Git common directory ending in whitespace identifies the actual worktree

  Scenario: SCN-E2E-DELEGATION-STOP-009 review stop: a worktree whose admin gitdir is relative (worktree.useRelativePaths) is still found (CodeRabbit 2nd)
    Then review stop: a worktree whose admin gitdir is relative (worktree.useRelativePaths) is still found (CodeRabbit 2nd)

  Scenario: SCN-E2E-DELEGATION-STOP-010 #2301 M2, #2876: Stop keeps a previously recorded light verdict after a relevant question-only review
    Then #2301 M2, #2876: Stop keeps a previously recorded light verdict after a relevant question-only review

  Scenario: SCN-E2E-DELEGATION-STOP-011 review stop: a light verdict or a completed review of HEAD ends normally; one of an older HEAD, or a record that is not evidence, does not
    Then review stop: a light verdict or a completed review of HEAD ends normally; one of an older HEAD, or a record that is not evidence, does not

  Scenario: SCN-E2E-DELEGATION-STOP-012 review stop: no permission is told apart from a skipped review; nothing of the conversation exempts a stop
    Then review stop: no permission is told apart from a skipped review; nothing of the conversation exempts a stop

  Scenario: SCN-E2E-DELEGATION-STOP-013 review stop: the hook entry prints the block, keeps the filing stop apart, and the registered command starts Node only where an origin record is
    Then review stop: the hook entry prints the block, keeps the filing stop apart, and the registered command starts Node only where an origin record is

  @conditional-skip
  Scenario: SCN-E2E-DELEGATION-STOP-014 review stop: the registered command starts Node only where an origin record is (POSIX shell)
    Then review stop: the registered command starts Node only where an origin record is (POSIX shell)

  Scenario: SCN-E2E-DELEGATION-STOP-015 the help names the review stop of the Stop hook and the --expect-head / --expect-clean of host-session
    Then the help names the review stop of the Stop hook and the --expect-head / --expect-clean of host-session

  Scenario: SCN-E2E-DELEGATION-STOP-016 #2380 D1: consecutive Codex-shaped turns of one session (new turn_id, stop_hook_active=false) are blocked once for the same record
    Then #2380 D1: consecutive Codex-shaped turns of one session (new turn_id, stop_hook_active=false) are blocked once for the same record

  Scenario: SCN-E2E-DELEGATION-STOP-017 #2380 D1: the review stop is once per session and worktree HEAD; a new HEAD blocks again once
    Then #2380 D1: the review stop is once per session and worktree HEAD; a new HEAD blocks again once

  Scenario: SCN-E2E-DELEGATION-STOP-018 #2380 (review Q1): with more than 3 unreviewed worktrees, only the named ones are marked; the rest block on the next stop
    Then #2380 (review Q1): with more than 3 unreviewed worktrees, only the named ones are marked; the rest block on the next stop

  Scenario: SCN-E2E-DELEGATION-STOP-019 #2380 D2: stop_hook_active given as the string "true" is the second stop too
    Then #2380 D2: stop_hook_active given as the string "true" is the second stop too

  Scenario: SCN-E2E-DELEGATION-STOP-020 #2380: the reasons do not tell the Agent to end: it goes on with remaining work, and they say the block is once per session and condition
    Then #2380: the reasons do not tell the Agent to end: it goes on with remaining work, and they say the block is once per session and condition

  @REQ-SMALLCODE-001
  Scenario: SCN-E2E-DELEGATION-STOP-021 #2778: the Stop hook takes the small-code fix and a clean base merge after it, and blocks an edited merge
    Then #2778: the Stop hook takes the small-code fix and a clean base merge after it, and blocks an edited merge
