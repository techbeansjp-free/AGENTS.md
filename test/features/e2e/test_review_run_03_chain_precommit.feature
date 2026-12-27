# Moved 1:1 from test/test_review_run_03_chain_precommit.mjs by scripts/bdd-codemod.mjs. Steps: test/steps/e2e/test_review_run_03_chain_precommit.steps.mjs
@e2e
Feature: test_review_run_03_chain_precommit

  Scenario: SCN-E2E-REVIEW-RUN-03-CHAIN-PRECOMMIT-001 CodeRabbit 4th (review-evidence:122): a long earlier result is carried whole (the Medium past 20000 characters too); over the bound the launch stops before any Reviewer
    Then CodeRabbit 4th (review-evidence:122): a long earlier result is carried whole (the Medium past 20000 characters too); over the bound the launch stops before any Reviewer

  Scenario: SCN-E2E-REVIEW-RUN-03-CHAIN-PRECOMMIT-002 CodeRabbit 3rd (review-run:1005): a file made after the test, before the launch, stops it
    Then CodeRabbit 3rd (review-run:1005): a file made after the test, before the launch, stops it

  Scenario: SCN-E2E-REVIEW-RUN-03-CHAIN-PRECOMMIT-003 x2179i, #2326: the commit is not this CLI's: --commit and --commit-message-file are refused, --pre-commit commits nothing from any shell directory, and every printed commit is the Host's `git -C <wt>` with no `cd`
    Then x2179i, #2326: the commit is not this CLI's: --commit and --commit-message-file are refused, --pre-commit commits nothing from any shell directory, and every printed commit is the Host's `git -C <wt>` with no `cd`

  Scenario: SCN-E2E-REVIEW-RUN-03-CHAIN-PRECOMMIT-004 --pre-commit chain: the test runs once before the Host's commit, the commit holds the tested tree, then the review launches
    Then --pre-commit chain: the test runs once before the Host's commit, the commit holds the tested tree, then the review launches

  Scenario: SCN-E2E-REVIEW-RUN-03-CHAIN-PRECOMMIT-005 #2348: --pre-commit warns of a square-time regular expression and an import cycle with their places, and still passes; the review request carries them
    Then #2348: --pre-commit warns of a square-time regular expression and an import cycle with their places, and still passes; the review request carries them

  Scenario: SCN-E2E-REVIEW-RUN-03-CHAIN-PRECOMMIT-006 #2326: M1's counterexamples no longer hold: review-run never commits, the chain commits from any directory with the Host's own git
    Then #2326: M1's counterexamples no longer hold: review-run never commits, the chain commits from any directory with the Host's own git

  Scenario: SCN-E2E-REVIEW-RUN-03-CHAIN-PRECOMMIT-007 #2348 design warnings use the Git root from a subdirectory and reach stdout before a test
    Then #2348 design warnings use the Git root from a subdirectory and reach stdout before a test

  Scenario: SCN-E2E-REVIEW-RUN-03-CHAIN-PRECOMMIT-008 #2348 long cycle warning reaches the entire stdout pipe before the synchronous test
    Then #2348 long cycle warning reaches the entire stdout pipe before the synchronous test

  Scenario: SCN-E2E-REVIEW-RUN-03-CHAIN-PRECOMMIT-009 #2348 pre-commit awaits an asynchronous warning emitter and retains warnings on emitter failure
    Then #2348 pre-commit awaits an asynchronous warning emitter and retains warnings on emitter failure

  Scenario: SCN-E2E-REVIEW-RUN-03-CHAIN-PRECOMMIT-010 #2348 re-check warning snapshots bind the immediate review, compare only full complete observations, and use the correction HEAD
    Then #2348 re-check warning snapshots bind the immediate review, compare only full complete observations, and use the correction HEAD

  Scenario: SCN-E2E-REVIEW-RUN-03-CHAIN-PRECOMMIT-011 #2326: --pre-commit refuses the default branch, the base's branch and a detached HEAD before the test
    Then #2326: --pre-commit refuses the default branch, the base's branch and a detached HEAD before the test

  Scenario: SCN-E2E-REVIEW-RUN-03-CHAIN-PRECOMMIT-012 #2326: after a review with a Medium open, the next command is the chain with git -C and a message file
    Then #2326: after a review with a Medium open, the next command is the chain with git -C and a message file

  Scenario: SCN-E2E-REVIEW-RUN-03-CHAIN-PRECOMMIT-013 --pre-commit chain: a failing test or a test that changes the tree ends the chain before the commit
    Then --pre-commit chain: a failing test or a test that changes the tree ends the chain before the commit

  Scenario: SCN-E2E-REVIEW-RUN-03-CHAIN-PRECOMMIT-014 --pre-commit chain: a light docs-only change needs and runs no test; a change to code runs its declared test once and is reviewed; a docs-only change that goes normal is tested before its commit
    Then --pre-commit chain: a light docs-only change needs and runs no test; a change to code runs its declared test once and is reviewed; a docs-only change that goes normal is tested before its commit

  Scenario: SCN-E2E-REVIEW-RUN-03-CHAIN-PRECOMMIT-015 --pre-commit: without a test to run it stops; with nothing to commit it stops too (an open Medium: the edit failed; else the review without a commit is named)
    Then --pre-commit: without a test to run it stops; with nothing to commit it stops too (an open Medium: the edit failed; else the review without a commit is named)

  Scenario: SCN-E2E-REVIEW-RUN-03-CHAIN-PRECOMMIT-016 splitChain splits a printed chain at && outside quotes only (CodeRabbit on 3fc827db8)
    Then splitChain splits a printed chain at && outside quotes only (CodeRabbit on 3fc827db8)

  Scenario: SCN-E2E-REVIEW-RUN-03-CHAIN-PRECOMMIT-017 one form of the commit: every printed commit command is commitChain (or the risk-check route of another Host), its git bound to the worktree with -C (#2326)
    Then one form of the commit: every printed commit command is commitChain (or the risk-check route of another Host), its git bound to the worktree with -C (#2326)

  Scenario: SCN-E2E-REVIEW-RUN-03-CHAIN-PRECOMMIT-018 no refused route is printed: with a Medium open, no printed command carries --restart or --commit, and the fix is the chain
    Then no refused route is printed: with a Medium open, no printed command carries --restart or --commit, and the fix is the chain

  @conditional-skip
  Scenario: SCN-E2E-REVIEW-RUN-03-CHAIN-PRECOMMIT-019 CodeRabbit 5th (review-run:108): a run that cannot be read is a broken record, not an empty run
    Then CodeRabbit 5th (review-run:108): a run that cannot be read is a broken record, not an empty run

  Scenario: SCN-E2E-REVIEW-RUN-03-CHAIN-PRECOMMIT-020 CodeRabbit 5th (review-run:165): a re-check whose earlier link was lost is not shown again as submittable
    Then CodeRabbit 5th (review-run:165): a re-check whose earlier link was lost is not shown again as submittable
