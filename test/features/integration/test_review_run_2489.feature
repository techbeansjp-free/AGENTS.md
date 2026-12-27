# Moved 1:1 from test/test_review_run_2489.mjs by scripts/bdd-codemod.mjs. Steps: test/steps/integration/test_review_run_2489.steps.mjs
@integration
Feature: test_review_run_2489

  Scenario: SCN-INT-REVIEW-RUN-2489-001 #2489: a clean merge of the base after the last review exits 0, launches nothing and names merge-check with the existing chain
    Then #2489: a clean merge of the base after the last review exits 0, launches nothing and names merge-check with the existing chain

  Scenario: SCN-INT-REVIEW-RUN-2489-002 #2489: a real stop before the launch keeps exit 1 and its diagnosis
    Then #2489: a real stop before the launch keeps exit 1 and its diagnosis

  Scenario: SCN-INT-REVIEW-RUN-2489-003 #2489: a clean merge after a review that left a Medium open still stops: the Medium is to be fixed first
    Then #2489: a clean merge after a review that left a Medium open still stops: the Medium is to be fixed first

  Scenario: SCN-INT-REVIEW-RUN-2489-004 #2489: an empty commit next to the clean merge is not only clean base merges: no exit 0 for it
    Then #2489: an empty commit next to the clean merge is not only clean base merges: no exit 0 for it

  Scenario: SCN-INT-REVIEW-RUN-2489-005 #2489: an octopus merge of two base commits is not a range merge-check accepts: no exit 0
    Then #2489: an octopus merge of two base commits is not a range merge-check accepts: no exit 0

  Scenario: SCN-INT-REVIEW-RUN-2489-006 #2489: a fast-forward to a base merge of the reviewed HEAD (it is the second parent) is not a range merge-check accepts: no exit 0
    Then #2489: a fast-forward to a base merge of the reviewed HEAD (it is the second parent) is not a range merge-check accepts: no exit 0
