# Moved 1:1 from test/test_review_run_2510.mjs by scripts/bdd-codemod.mjs. Steps: test/steps/integration/test_review_run_2510.steps.mjs
@integration
Feature: test_review_run_2510

  Scenario: SCN-INT-REVIEW-RUN-2510-001 #2510: openFindingsOf names the open High and Medium exactly, or nothing
    Then #2510: openFindingsOf names the open High and Medium exactly, or nothing

  Scenario: SCN-INT-REVIEW-RUN-2510-002 #2575: openFindingsOf names the unresolved answer of a reached question among resolved lines, a Low and notes
    Then #2575: openFindingsOf names the unresolved answer of a reached question among resolved lines, a Low and notes

  Scenario: SCN-INT-REVIEW-RUN-2510-003 #2575: the readers settle the unresolved answer of a question by the decision on that question, made after the re-check
    Then #2575: the readers settle the unresolved answer of a question by the decision on that question, made after the re-check

  Scenario: SCN-INT-REVIEW-RUN-2510-004 #2510: host-session and review-run settle the findings merge-check settles, and the re-check is told so
    Then #2510: host-session and review-run settle the findings merge-check settles, and the re-check is told so

  Scenario: SCN-INT-REVIEW-RUN-2510-005 #2510: bindings of one finding at the same time to different questions settle nothing
    Then #2510: bindings of one finding at the same time to different questions settle nothing

  Scenario: SCN-INT-REVIEW-RUN-2510-006 #2510: a new first review carrying a split review gives its bound findings as settled to every part
    Then #2510: a new first review carrying a split review gives its bound findings as settled to every part

  Scenario: SCN-INT-REVIEW-RUN-2510-007 #2510: a binding whose quote shows no words (an HTML comment, quote marks alone) is not taken
    Then #2510: a binding whose quote shows no words (an HTML comment, quote marks alone) is not taken

  Scenario: SCN-INT-REVIEW-RUN-2510-008 #2510: a check of base merge resolutions and a re-check of later commits name their findings from the catalogue
    Then #2510: a check of base merge resolutions and a re-check of later commits name their findings from the catalogue

  Scenario: SCN-INT-REVIEW-RUN-2510-009 #2510: the next step does not tell to fix findings the decision owner settled
    Then #2510: the next step does not tell to fix findings the decision owner settled

  Scenario: SCN-INT-REVIEW-RUN-2510-010 #2510: a clean re-check after a revoked binding resolves nothing, and review-run names the new first review
    Then #2510: a clean re-check after a revoked binding resolves nothing, and review-run names the new first review

  Scenario: SCN-INT-REVIEW-RUN-2510-011 #2510: the new first review named after a revoked decision keeps the words the completed re-check took in
    Then #2510: the new first review named after a revoked decision keeps the words the completed re-check took in

  Scenario: SCN-INT-REVIEW-RUN-2510-012 #2510: a binding by another user than the decider, or a quote of invisible characters only, is not taken
    Then #2510: a binding by another user than the decider, or a quote of invisible characters only, is not taken
