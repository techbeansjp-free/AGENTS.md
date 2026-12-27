# Steps: test/steps/integration/test_review_run_2661.steps.mjs
@integration
Feature: test_review_run_2661

  Scenario: SCN-INT-REVIEW-RUN-2661-001 #2661: the #2116 shape (src/access.mjs, the owner comparison made "always allow") is reviewed in one call; the request has the rules and the location, not the line
    Then #2661: the #2116 shape (src/access.mjs, the owner comparison made "always allow") is reviewed in one call; the request has the rules and the location, not the line

  Scenario: SCN-INT-REVIEW-RUN-2661-002 #2661: the same change in src/doc.mjs (a name that says nothing) gives the same result
    Then #2661: the same change in src/doc.mjs (a name that says nothing) gives the same result

  Scenario: SCN-INT-REVIEW-RUN-2661-003 #2661: a canEdit condition, a role table and a condition removed to a bare return true each reach the Reviewer with their location
    Then #2661: a canEdit condition, a role table and a condition removed to a bare return true each reach the Reviewer with their location

  Scenario: SCN-INT-REVIEW-RUN-2661-004 #2661: return false made return true inside an unchanged canEdit reaches the Reviewer by the file's text
    Then #2661: return false made return true inside an unchanged canEdit reaches the Reviewer by the file's text

  Scenario: SCN-INT-REVIEW-RUN-2661-005 #2661: the shapes that hit without touching authorization do not stop; the request keeps the rules section (decided: not narrowed)
    Then #2661: the shapes that hit without touching authorization do not stop; the request keeps the rules section (decided: not narrowed)

  Scenario: SCN-INT-REVIEW-RUN-2661-006 #2661: a code path whose name says authorization adds a hit when neither its lines nor its text name it; the light path's gate does not read it
    Then #2661: a code path whose name says authorization adds a hit when neither its lines nor its text name it; the light path's gate does not read it

  Scenario: SCN-INT-REVIEW-RUN-2661-007 #2661: the rules are printed through deps.emit before the launch, not held to the end, and not twice
    Then #2661: the rules are printed through deps.emit before the launch, not held to the end, and not twice

  Scenario: SCN-INT-REVIEW-RUN-2661-008 #2661: the re-check of an authorization fix carries the rules and the location of the fix; the implementer gets one line
    Then #2661: the re-check of an authorization fix carries the rules and the location of the fix; the implementer gets one line

  Scenario: SCN-INT-REVIEW-RUN-2661-009 #2661: a split review gives the section to the part with the authorization file only, with its location
    Then #2661: a split review gives the section to the part with the authorization file only, with its location

  Scenario: SCN-INT-REVIEW-RUN-2661-010 #2661: the locations are capped, the rest counted; every path is still named; tests come after the code
    Then #2661: the locations are capped, the rest counted; every path is still named; tests come after the code

  Scenario: SCN-INT-REVIEW-RUN-2661-011 #2661: the hits are the detection: changesAuthorization and namesAuthorization are read from authorizationHits; diff lines are numbered by the hunk header
    Then #2661: the hits are the detection: changesAuthorization and namesAuthorization are read from authorizationHits; diff lines are numbered by the hunk header

  Scenario: SCN-INT-REVIEW-RUN-2661-012 #2661 (review M1): a re-check whose fix names no authorization gets no section, and its line does not say it does
    Then #2661 (review M1): a re-check whose fix names no authorization gets no section, and its line does not say it does

  Scenario: SCN-INT-REVIEW-RUN-2661-013 #2661 (re-check 1 L1): rules first shown by a re-check are named as shown by an earlier call of the chain, not by its first review
    Then #2661 (re-check 1 L1): rules first shown by a re-check are named as shown by an earlier call of the chain, not by its first review

  Scenario: SCN-INT-REVIEW-RUN-2661-014 #2661 (CodeRabbit): a change block of 128,001 lines gives its range without RangeError
    Then #2661 (CodeRabbit): a change block of 128,001 lines gives its range without RangeError

  Scenario: SCN-INT-REVIEW-RUN-2661-015 #2661 (CodeRabbit): the same path in a later diff section (committed, then uncommitted) gives the blocks of both
    Then #2661 (CodeRabbit): the same path in a later diff section (committed, then uncommitted) gives the blocks of both

  Scenario: SCN-INT-REVIEW-RUN-2661-016 #2661 (CodeRabbit): a path with a newline or a quote is written as JSON, so a location stays one line
    Then #2661 (CodeRabbit): a path with a newline or a quote is written as JSON, so a location stays one line

  Scenario: SCN-INT-REVIEW-RUN-2661-017 #2661 (CodeRabbit): rules first printed by a re-check whose launch failed are printed in full again on the retry
    Then #2661 (CodeRabbit): rules first printed by a re-check whose launch failed are printed in full again on the retry
