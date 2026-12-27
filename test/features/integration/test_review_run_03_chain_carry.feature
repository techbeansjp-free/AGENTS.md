# Moved 1:1 from test/test_review_run_03_chain_carry.mjs by scripts/bdd-codemod.mjs. Steps: test/steps/integration/test_review_run_03_chain_carry.steps.mjs
@integration
Feature: test_review_run_03_chain_carry

  Scenario: SCN-INT-REVIEW-RUN-03-CHAIN-CARRY-001 CodeRabbit 5th (review-run:593): --restart --pre-commit after a record runs the test of the full review before the commit, also for a docs-only change
    Then CodeRabbit 5th (review-run:593): --restart --pre-commit after a record runs the test of the full review before the commit, also for a docs-only change

  @conditional-skip
  Scenario: SCN-INT-REVIEW-RUN-03-CHAIN-CARRY-002 CodeRabbit 5th (asc-v05:289): a light verdict whose record cannot be written stays light and says so on stderr
    Then CodeRabbit 5th (asc-v05:289): a light verdict whose record cannot be written stays light and says so on stderr

  Scenario: SCN-INT-REVIEW-RUN-03-CHAIN-CARRY-003 CodeRabbit 5th (host-session:877): a review started with --host claude keeps it in every command of the chain
    Then CodeRabbit 5th (host-session:877): a review started with --host claude keeps it in every command of the chain

  Scenario: SCN-INT-REVIEW-RUN-03-CHAIN-CARRY-004 CodeRabbit 5th (review-run:1173): a --test-command a re-check adopted runs before the next re-check, the first binding unchanged
    Then CodeRabbit 5th (review-run:1173): a --test-command a re-check adopted runs before the next re-check, the first binding unchanged

  Scenario: SCN-INT-REVIEW-RUN-03-CHAIN-CARRY-005 CodeRabbit 5th (merge-check:266): the record of earlier reviews is read only from the worktree the first review ran in
    Then CodeRabbit 5th (merge-check:266): the record of earlier reviews is read only from the worktree the first review ran in

  Scenario: SCN-INT-REVIEW-RUN-03-CHAIN-CARRY-006 CodeRabbit 5th (host-session:1142): review-run asks host-session for a clean tree at the HEAD it verified
    Then CodeRabbit 5th (host-session:1142): review-run asks host-session for a clean tree at the HEAD it verified

  Scenario: SCN-INT-REVIEW-RUN-03-CHAIN-CARRY-007 #2313 (CR4 review-run:177): two re-checks of the same review, the older leaving a Medium and the newer clean: openChain, the launch and merge-check stop
    Then #2313 (CR4 review-run:177): two re-checks of the same review, the older leaving a Medium and the newer clean: openChain, the launch and merge-check stop

  Scenario: SCN-INT-REVIEW-RUN-03-CHAIN-CARRY-008 #2326 (review L3): commitBranchStop names a base other than main, master and the remote's default branch
    Then #2326 (review L3): commitBranchStop names a base other than main, master and the remote's default branch

  Scenario: SCN-INT-REVIEW-RUN-03-CHAIN-CARRY-009 #2324: findings High 0 Medium 1 carry from a different worktree and evidence without them is refused
    Then #2324: findings High 0 Medium 1 carry from a different worktree and evidence without them is refused

  Scenario: SCN-INT-REVIEW-RUN-03-CHAIN-CARRY-010 #2324: findings High 1 Medium 0 carry from a different worktree and evidence without them is refused
    Then #2324: findings High 1 Medium 0 carry from a different worktree and evidence without them is refused

  Scenario: SCN-INT-REVIEW-RUN-03-CHAIN-CARRY-011 #2340: surviving worktree review remains owed when the shared ledger is lost
    Then #2340: surviving worktree review remains owed when the shared ledger is lost

  Scenario: SCN-INT-REVIEW-RUN-03-CHAIN-CARRY-012 #2324: given a Medium left in an output directory outside the record, when that directory is gone, then it is still owed and carried, not resolved
    Then #2324: given a Medium left in an output directory outside the record, when that directory is gone, then it is still owed and carried, not resolved

  Scenario: SCN-INT-REVIEW-RUN-03-CHAIN-CARRY-013 #2340: a path-limited review preserves previous findings until a review covers the whole change
    Then #2340: a path-limited review preserves previous findings until a review covers the whole change

  Scenario: SCN-INT-REVIEW-RUN-03-CHAIN-CARRY-014 #2340 H6 and H12: all local split parts must agree before branch filtering or resolving a predecessor
    Then #2340 H6 and H12: all local split parts must agree before branch filtering or resolving a predecessor

  Scenario: SCN-INT-REVIEW-RUN-03-CHAIN-CARRY-015 #2340: a review resolved in another worktree stays resolved when the branch returns
    Then #2340: a review resolved in another worktree stays resolved when the branch returns

  Scenario: SCN-INT-REVIEW-RUN-03-CHAIN-CARRY-016 #2340: a valid older linked chain resolves its predecessor without inferring branch ownership
    Then #2340: a valid older linked chain resolves its predecessor without inferring branch ownership

  Scenario: SCN-INT-REVIEW-RUN-03-CHAIN-CARRY-017 #2340 H6/H12: adjacent local retirement requires actual repository ownership and a clean tree
    Then #2340 H6/H12: adjacent local retirement requires actual repository ownership and a clean tree

  Scenario: SCN-INT-REVIEW-RUN-03-CHAIN-CARRY-018 #2340 H11: a verified legacy chain with an external intermediate resolves every earlier review
    Then #2340 H11: a verified legacy chain with an external intermediate resolves every earlier review

  Scenario: SCN-INT-REVIEW-RUN-03-CHAIN-CARRY-019 #2340 H15: explicitly claimed legacy status retains its original bytes and branch debt
    Then #2340 H15: explicitly claimed legacy status retains its original bytes and branch debt

  Scenario: SCN-INT-REVIEW-RUN-03-CHAIN-CARRY-020 #2340 H15: explicitly claiming a valid branchless recheck preserves the entire legacy chain
    Then #2340 H15: explicitly claiming a valid branchless recheck preserves the entire legacy chain

  Scenario: SCN-INT-REVIEW-RUN-03-CHAIN-CARRY-021 #2340 H15: a branchless recheck of manual initial parts can be assigned through all exact links
    Then #2340 H15: a branchless recheck of manual initial parts can be assigned through all exact links

  Scenario: SCN-INT-REVIEW-RUN-03-CHAIN-CARRY-022 #2340 H15: explicitly claimed partial legacy recheck keeps its valid predecessor and open part hashes
    Then #2340 H15: explicitly claimed partial legacy recheck keeps its valid predecessor and open part hashes

  Scenario: SCN-INT-REVIEW-RUN-03-CHAIN-CARRY-023 #2340: legacy findings carried into a full review stay resolved when reopening the worktree record
    Then #2340: legacy findings carried into a full review stay resolved when reopening the worktree record

  Scenario: SCN-INT-REVIEW-RUN-03-CHAIN-CARRY-024 #2324: given a split review outside the record with a Medium in each part, then a new first review carries every part, and its clean result resolves it
    Then #2324: given a split review outside the record with a Medium in each part, then a new first review carries every part, and its clean result resolves it

  Scenario: SCN-INT-REVIEW-RUN-03-CHAIN-CARRY-025 #2324: a Medium of another branch is not carried, and a review of another branch resolves nothing
    Then #2324: a Medium of another branch is not carried, and a review of another branch resolves nothing
