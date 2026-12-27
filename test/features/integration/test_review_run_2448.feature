# Moved 1:1 from test/test_review_run_2448.mjs by scripts/bdd-codemod.mjs. Steps: test/steps/integration/test_review_run_2448.steps.mjs
@integration
Feature: test_review_run_2448

  Scenario: SCN-INT-REVIEW-RUN-2448-001 a prompt the user said before the session's previous worktree, a prompt naming other Issues only, or questions only, is not this work's start
    Then a prompt the user said before the session's previous worktree, a prompt naming other Issues only, or questions only, is not this work's start

  Scenario: SCN-INT-REVIEW-RUN-2448-002 review-run stops with the worktree's Issue filled in, launches nothing, and goes on with --issue; the subagent's task is never the request
    Then review-run stops with the worktree's Issue filled in, launches nothing, and goes on with --issue; the subagent's task is never the request

  Scenario: SCN-INT-REVIEW-RUN-2448-003 a worktree removed after its merge still bounds the session's next start (the common log); requestCaptured and the next line agree
    Then a worktree removed after its merge still bounds the session's next start (the common log); requestCaptured and the next line agree

  Scenario: SCN-INT-REVIEW-RUN-2448-004 a chain whose first review took its start from the record before this change goes on to its re-check where the start is no longer identified
    Then a chain whose first review took its start from the record before this change goes on to its re-check where the start is no longer identified

  Scenario: SCN-INT-REVIEW-RUN-2448-005 a request that names a related Issue (「#2434で見つけた問題を起票して直して」) stops for the filed Issue, and the printed way gives the user's words beside the Issue
    Then a request that names a related Issue (「#2434で見つけた問題を起票して直して」) stops for the filed Issue, and the printed way gives the user's words beside the Issue
