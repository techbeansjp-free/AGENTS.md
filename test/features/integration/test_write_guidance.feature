# Moved 1:1 from test/test_write_guidance.mjs by scripts/bdd-codemod.mjs. Steps: test/steps/integration/test_write_guidance.steps.mjs
@integration
Feature: test_write_guidance

  Scenario: SCN-INT-WRITE-GUIDANCE-001 #2594: every kind has an example whose decision carries the kind and whose reason holds its way
    Then #2594: every kind has an example whose decision carries the kind and whose reason holds its way

  Scenario: SCN-INT-WRITE-GUIDANCE-002 #2594: guided keeps the decision as before and adds a way the reason does not hold
    Then #2594: guided keeps the decision as before and adds a way the reason does not hold

  Scenario: SCN-INT-WRITE-GUIDANCE-003 #2594: an ask gives its way to the model as context; a deny keeps it in the reason
    Then #2594: an ask gives its way to the model as context; a deny keeps it in the reason

  Scenario: SCN-INT-WRITE-GUIDANCE-004 #2594: the short list is at most 10 lines, names every group, and the distributed file equals it
    Then #2594: the short list is at most 10 lines, names every group, and the distributed file equals it

  @conditional-skip
  Scenario: SCN-INT-WRITE-GUIDANCE-005 #2594: a new session gets the short list from the SessionStart shell (Claude Code) and the Codex hook
    Then #2594: a new session gets the short list from the SessionStart shell (Claude Code) and the Codex hook

  Scenario: SCN-INT-WRITE-GUIDANCE-006 #2594: after compaction or /clear the short list comes again before the rules; a new session does not get it from resume-context
    Then #2594: after compaction or /clear the short list comes again before the rules; a new session does not get it from resume-context

  Scenario: SCN-INT-WRITE-GUIDANCE-007 #2594: rule-graph-check fails when a kind, a decision, a way or a class is left without its entry
    Then #2594: rule-graph-check fails when a kind, a decision, a way or a class is left without its entry

  Scenario: SCN-INT-WRITE-GUIDANCE-008 #2594: Codex turns an ask into a deny and keeps its way to write in the reason
    Then #2594: Codex turns an ask into a deny and keeps its way to write in the reason
