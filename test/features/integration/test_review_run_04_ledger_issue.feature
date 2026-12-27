# Moved 1:1 from test/test_review_run_04_ledger_issue.mjs by scripts/bdd-codemod.mjs. Steps: test/steps/integration/test_review_run_04_ledger_issue.steps.mjs
@integration
Feature: test_review_run_04_ledger_issue

  Scenario: SCN-INT-REVIEW-RUN-04-LEDGER-ISSUE-001 #2340: a completed part of a failed split survives ledger loss and can be resolved
    Then #2340: a completed part of a failed split survives ledger loss and can be resolved

  Scenario: SCN-INT-REVIEW-RUN-04-LEDGER-ISSUE-002 #2340: an unrelated valid review cannot resolve an open record via a marker
    Then #2340: an unrelated valid review cannot resolve an open record via a marker

  Scenario: SCN-INT-REVIEW-RUN-04-LEDGER-ISSUE-003 #2340: a full review in another worktree settles competing completed split reviews
    Then #2340: a full review in another worktree settles competing completed split reviews

  Scenario: SCN-INT-REVIEW-RUN-04-LEDGER-ISSUE-004 ghIssue reads the Issue of the worktree's origin repository, not the one the caller's GH_REPO names
    Then ghIssue reads the Issue of the worktree's origin repository, not the one the caller's GH_REPO names

  Scenario: SCN-INT-REVIEW-RUN-04-LEDGER-ISSUE-005 ghIssue does not take an answer for another repository, and does not ask gh when origin is no GitHub repository
    Then ghIssue does not take an answer for another repository, and does not ask gh when origin is no GitHub repository

  Scenario: SCN-INT-REVIEW-RUN-04-LEDGER-ISSUE-006 --issue: the body of another repository's Issue with the same number never becomes the request
    Then --issue: the body of another repository's Issue with the same number never becomes the request

  Scenario: SCN-INT-REVIEW-RUN-04-LEDGER-ISSUE-007 a start that points at an Issue: the body of another repository's Issue with the same number never becomes the request
    Then a start that points at an Issue: the body of another repository's Issue with the same number never becomes the request

  Scenario: SCN-INT-REVIEW-RUN-04-LEDGER-ISSUE-008 a start that names another repository's Issue (URL or owner/repo#N) stops without reading this repository's Issue of the same number
    Then a start that names another repository's Issue (URL or owner/repo#N) stops without reading this repository's Issue of the same number

  Scenario: SCN-INT-REVIEW-RUN-04-LEDGER-ISSUE-009 a longer start with a request of its own that names another repository's Issue stops --issue of the same number
    Then a longer start with a request of its own that names another repository's Issue stops --issue of the same number

  Scenario: SCN-INT-REVIEW-RUN-04-LEDGER-ISSUE-010 a start that names this repository's Issue (URL in any letter case, www., owner/repo#N, #N) reads it as before
    Then a start that names this repository's Issue (URL in any letter case, www., owner/repo#N, #N) reads it as before

  Scenario: SCN-INT-REVIEW-RUN-04-LEDGER-ISSUE-011 an unconfirmed prior location is context but cannot replace the unread Issue body
    Then an unconfirmed prior location is context but cannot replace the unread Issue body

  Scenario: SCN-INT-REVIEW-RUN-04-LEDGER-ISSUE-012 H1: ambiguous request files require a nonempty Issue body before any fetch
    Then H1: ambiguous request files require a nonempty Issue body before any fetch

  Scenario: SCN-INT-REVIEW-RUN-04-LEDGER-ISSUE-013 ghIssue resolves the origin as git and gh do: insteadOf, an ssh alias, ssh.github.com, GitHub Enterprise
    Then ghIssue resolves the origin as git and gh do: insteadOf, an ssh alias, ssh.github.com, GitHub Enterprise

  Scenario: SCN-INT-REVIEW-RUN-04-LEDGER-ISSUE-014 a stop on the repository says what to check, not only to run the same command again
    Then a stop on the repository says what to check, not only to run the same command again
