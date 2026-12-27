# Moved 1:1 from test/test_review_run_2379.mjs by scripts/bdd-codemod.mjs. Steps: test/steps/e2e/test_review_run_2379.steps.mjs
@e2e
Feature: test_review_run_2379

  Scenario: SCN-E2E-REVIEW-RUN-2379-001 the arguments of a slash command the user typed are a prompt of the user; local commands and the model's Skill calls are not (#2379)
    Then the arguments of a slash command the user typed are a prompt of the user; local commands and the model's Skill calls are not (#2379)

  Scenario: SCN-E2E-REVIEW-RUN-2379-002 a worktree made after `/asc ASCを最新にして` takes that prompt as the start; a --request-file of it matches (#2379)
    Then a worktree made after `/asc ASCを最新にして` takes that prompt as the start; a --request-file of it matches (#2379)

  Scenario: SCN-E2E-REVIEW-RUN-2379-003 without an identified start, a short prompt passes only as the whole file (#2379)
    Then without an identified start, a short prompt passes only as the whole file (#2379)

  Scenario: SCN-E2E-REVIEW-RUN-2379-004 worktree-create with none makes the ASC update's worktree and records the start of the work (#2379)
    Then worktree-create with none makes the ASC update's worktree and records the start of the work (#2379)

  Scenario: SCN-E2E-REVIEW-RUN-2379-005 a prompt the user sent while the model was working (a queued_command attachment) is a prompt of the user; a queued task notification is not
    Then a prompt the user sent while the model was working (a queued_command attachment) is a prompt of the user; a queued task notification is not

  Scenario: SCN-E2E-REVIEW-RUN-2379-006 a command row is followed by its companion across any number of attachment rows, but not across an assistant row (r0-Q1)
    Then a command row is followed by its companion across any number of attachment rows, but not across an assistant row (r0-Q1)

  Scenario: SCN-E2E-REVIEW-RUN-2379-007 a queued prompt written again as a typed row (linked by source_uuid) is one input; the same text without the link stays two (CodeRabbit on #2381)
    Then a queued prompt written again as a typed row (linked by source_uuid) is one input; the same text without the link stays two (CodeRabbit on #2381)

  Scenario: SCN-E2E-REVIEW-RUN-2379-008 a row that almost matches the command shape is rejected in linear time (CodeRabbit on #2381)
    Then a row that almost matches the command shape is rejected in linear time (CodeRabbit on #2381)
