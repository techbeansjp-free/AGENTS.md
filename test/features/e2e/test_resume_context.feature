# Moved 1:1 from test/test_resume_context.mjs by scripts/bdd-codemod.mjs. Steps: test/steps/e2e/test_resume_context.steps.mjs
@e2e
Feature: test_resume_context

  Scenario: SCN-E2E-RESUME-CONTEXT-001 lists every worktree with branch, HEAD, uncommitted count and the issue guessed from the standard branch name
    Then lists every worktree with branch, HEAD, uncommitted count and the issue guessed from the standard branch name

  Scenario: SCN-E2E-RESUME-CONTEXT-002 an inherited GIT_DIR does not redirect the listing to another repository
    Then an inherited GIT_DIR does not redirect the listing to another repository

  Scenario: SCN-E2E-RESUME-CONTEXT-003 outside Git it says so instead of failing
    Then outside Git it says so instead of failing

  Scenario: SCN-E2E-RESUME-CONTEXT-004 hook mode takes cwd from the Host input JSON and never fails the hook
    Then hook mode takes cwd from the Host input JSON and never fails the hook

  Scenario: SCN-E2E-RESUME-CONTEXT-005 after compaction or /clear the entry rules follow the state, whole and within their cap; not elsewhere
    Then after compaction or /clear the entry rules follow the state, whole and within their cap; not elsewhere

  Scenario: SCN-E2E-RESUME-CONTEXT-006 parsing helpers accept only what they can confirm
    Then parsing helpers accept only what they can confirm

  Scenario: SCN-E2E-RESUME-CONTEXT-007 the text stays short when there are many worktrees
    Then the text stays short when there are many worktrees

  Scenario: SCN-E2E-RESUME-CONTEXT-008 the current worktree comes first and the guidance survives many worktrees with long paths
    Then the current worktree comes first and the guidance survives many worktrees with long paths

  Scenario: SCN-E2E-RESUME-CONTEXT-009 a slow repository is cut off at the deadline instead of outliving the hook timeout
    Then a slow repository is cut off at the deadline instead of outliving the hook timeout

  Scenario: SCN-E2E-RESUME-CONTEXT-010 reading another worktree does not start its fsmonitor or hooks
    Then reading another worktree does not start its fsmonitor or hooks

  Scenario: SCN-E2E-RESUME-CONTEXT-011 an extremely long current path still leaves the current worktree state and the guidance
    Then an extremely long current path still leaves the current worktree state and the guidance

  Scenario: SCN-E2E-RESUME-CONTEXT-012 hook input is read within its time limit even when the Host keeps stdin open
    Then hook input is read within its time limit even when the Host keeps stdin open

  Scenario: SCN-E2E-RESUME-CONTEXT-013 the hook command answers within its deadline while stdin stays open
    Then the hook command answers within its deadline while stdin stays open

  Scenario: SCN-E2E-RESUME-CONTEXT-014 an extremely long branch name is shortened so the text stays within its limit
    Then an extremely long branch name is shortened so the text stays within its limit

  Scenario: SCN-E2E-RESUME-CONTEXT-015 an unknown option is refused instead of being read as a directory
    Then an unknown option is refused instead of being read as a directory

  Scenario: SCN-E2E-RESUME-CONTEXT-016 a record on the default branch (refs/remotes/origin/HEAD) with a marked filing line adds the delegation lines; without one, only that it exists; a missing ref, a directory or an error adds nothing
    Then a record on the default branch (refs/remotes/origin/HEAD) with a marked filing line adds the delegation lines; without one, only that it exists; a missing ref, a directory or an error adds nothing

  Scenario: SCN-E2E-RESUME-CONTEXT-017 the marked filing lines are summarized as data with one action: run delegation-check, file only when AUTHORIZED
    Then the marked filing lines are summarized as data with one action: run delegation-check, file only when AUTHORIZED

  Scenario: SCN-E2E-RESUME-CONTEXT-018 at startup only the delegation lines are returned, from three Git reads and no worktree listing; nothing without them
    Then at startup only the delegation lines are returned, from three Git reads and no worktree listing; nothing without them

  Scenario: SCN-E2E-RESUME-CONTEXT-019 only an operation that is issue filing itself is summarized; other operations that mention filing are counted
    Then only an operation that is issue filing itself is summarized; other operations that mention filing are counted

  Scenario: SCN-E2E-RESUME-CONTEXT-020 the condition is quoted as data without control or format characters and cut by code points
    Then the condition is quoted as data without control or format characters and cut by code points

  Scenario: SCN-E2E-RESUME-CONTEXT-021 fences by marker and length, indented code and HTML comments are not items, as GitHub shows the record
    Then fences by marker and length, indented code and HTML comments are not items, as GitHub shows the record

  @conditional-skip
  Scenario: SCN-E2E-RESUME-CONTEXT-022 with a marked filing line the hook runs delegation-check itself after compaction and /clear: AUTHORIZED gives the action with the record commit and the query time; a new session gets the instruction without network
    Then with a marked filing line the hook runs delegation-check itself after compaction and /clear: AUTHORIZED gives the action with the record commit and the query time; a new session gets the instruction without network

  @conditional-skip
  Scenario: SCN-E2E-RESUME-CONTEXT-023 DENIED says in one line that the record does not authorize filing; ASC_RESUME_DELEGATION_CHECK=0 keeps the instruction without network
    Then DENIED says in one line that the record does not authorize filing; ASC_RESUME_DELEGATION_CHECK=0 keeps the instruction without network

  @conditional-skip
  Scenario: SCN-E2E-RESUME-CONTEXT-024 UNKNOWN, gh missing or not logged in fall back to the instruction to run delegation-check, quickly and with exit 0
    Then UNKNOWN, gh missing or not logged in fall back to the instruction to run delegation-check, quickly and with exit 0

  @conditional-skip
  Scenario: SCN-E2E-RESUME-CONTEXT-025 a gh that never answers is cut at the hook budget and falls back, well inside the Host hook timeout
    Then a gh that never answers is cut at the hook budget and falls back, well inside the Host hook timeout

  @conditional-skip
  Scenario: SCN-E2E-RESUME-CONTEXT-026 without a marked filing line (or without a record) the hook makes no network call and its output is unchanged
    Then without a marked filing line (or without a record) the hook makes no network call and its output is unchanged

  Scenario: SCN-E2E-RESUME-CONTEXT-027 the verdict lines take only what a delegation-check result proves; anything else keeps the instruction
    Then the verdict lines take only what a delegation-check result proves; anything else keeps the instruction

  Scenario: SCN-E2E-RESUME-CONTEXT-028 the AUTHORIZED grant names the entry rule it is not: SKILL.md says 許可のない操作 in the re-sent block
    Then the AUTHORIZED grant names the entry rule it is not: SKILL.md says 許可のない操作 in the re-sent block
