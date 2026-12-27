# Moved 1:1 from test/test_review_run_2493.mjs by scripts/bdd-codemod.mjs. Steps: test/steps/integration/test_review_run_2493.steps.mjs
@integration
Feature: test_review_run_2493

  Scenario: SCN-INT-REVIEW-RUN-2493-001 #2493: --restart after a review that failed on its question evidence carries its Medium without an approval
    Then #2493: --restart after a review that failed on its question evidence carries its Medium without an approval

  Scenario: SCN-INT-REVIEW-RUN-2493-002 #2493: a completed review with an open Medium still refuses --restart (the approval rule is unchanged)
    Then #2493: a completed review with an open Medium still refuses --restart (the approval rule is unchanged)

  Scenario: SCN-INT-REVIEW-RUN-2493-003 #2493: two failed attempts of the same re-check are both carried by --restart
    Then #2493: two failed attempts of the same re-check are both carried by --restart

  Scenario: SCN-INT-REVIEW-RUN-2493-004 #2493: a failed re-check beside another open Medium of the branch still refuses --restart
    Then #2493: a failed re-check beside another open Medium of the branch still refuses --restart

  Scenario: SCN-INT-REVIEW-RUN-2493-005 #2493: --restart after a failed re-check keeps the chain request and test command
    Then #2493: --restart after a failed re-check keeps the chain request and test command
