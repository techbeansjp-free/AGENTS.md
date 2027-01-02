# Moved 1:1 from test/test_review_run_02_recheck.mjs by scripts/bdd-codemod.mjs. Steps: test/steps/e2e/test_review_run_02_recheck.steps.mjs
@e2e
Feature: test_review_run_02_recheck

  Scenario: SCN-E2E-REVIEW-RUN-02-RECHECK-001 every command the output prints, on every route, runs as printed: the table covers each kind the source prints (#2179 review M2, L1)
    Then every command the output prints, on every route, runs as printed: the table covers each kind the source prints (#2179 review M2, L1)

  Scenario: SCN-E2E-REVIEW-RUN-02-RECHECK-002 H3: a --test-command the guards deny is not run, also when it is the stored command of a chain
    Then H3: a --test-command the guards deny is not run, also when it is the stored command of a chain

  Scenario: SCN-E2E-REVIEW-RUN-02-RECHECK-003 H4: --no-test is refused where the project has tests, a command that verifies nothing is not a pass, and an unrun verification is said to the end
    Then H4: --no-test is refused where the project has tests, a command that verifies nothing is not a pass, and an unrun verification is said to the end

  Scenario: SCN-E2E-REVIEW-RUN-02-RECHECK-004 H5: --restart is refused while the chain has a High or Medium open, whatever the environment says; a clean chain restarts, never as light
    Then H5: --restart is refused while the chain has a High or Medium open, whatever the environment says; a clean chain restarts, never as light

  Scenario: SCN-E2E-REVIEW-RUN-02-RECHECK-005 H6: a chain is bound to its request: another Issue or another file is not re-checked against the old one, also at the same HEAD
    Then H6: a chain is bound to its request: another Issue or another file is not re-checked against the old one, also at the same HEAD

  Scenario: SCN-E2E-REVIEW-RUN-02-RECHECK-006 H6: a request taken from the session binds its start; what the user says after the first review goes to the re-check as an addition
    Then H6: a request taken from the session binds its start; what the user says after the first review goes to the re-check as an addition

  Scenario: SCN-E2E-REVIEW-RUN-02-RECHECK-007 H9: the same HEAD is not shown as reviewed when the record is gone or changed
    Then H9: the same HEAD is not shown as reviewed when the record is gone or changed

  Scenario: SCN-E2E-REVIEW-RUN-02-RECHECK-008 #2340 H12: a clean same-HEAD result cannot replay with a reverse Git review scope
    Then #2340 H12: a clean same-HEAD result cannot replay with a reverse Git review scope

  Scenario: SCN-E2E-REVIEW-RUN-02-RECHECK-009 M1 (#2661): --authorization-read does nothing, and a chain the former flag marked re-checks with the rules in one line
    Then M1 (#2661): --authorization-read does nothing, and a chain the former flag marked re-checks with the rules in one line

  Scenario: SCN-E2E-REVIEW-RUN-02-RECHECK-010 M2: a declaration the fix removed from HEAD still runs from the base; a light re-check runs the test once
    Then M2: a declaration the fix removed from HEAD still runs from the base; a light re-check runs the test once

  Scenario: SCN-E2E-REVIEW-RUN-02-RECHECK-011 a stop before the launch removes the empty run and repeats the command
    Then a stop before the launch removes the empty run and repeats the command

  Scenario: SCN-E2E-REVIEW-RUN-02-RECHECK-012 A-H2, B-M1, A-M9: a record that is there and cannot be trusted is neither "no review" nor a pass; the printed way on runs
    Then A-H2, B-M1, A-M9: a record that is there and cannot be trusted is neither "no review" nor a pass; the printed way on runs

  Scenario: SCN-E2E-REVIEW-RUN-02-RECHECK-013 independent review M1: a broken newer record does not let --restart drop the Medium an older usable review left open
    Then independent review M1: a broken newer record does not let --restart drop the Medium an older usable review left open

  Scenario: SCN-E2E-REVIEW-RUN-02-RECHECK-014 split review part-03 M1: --restart refuses a chain with a broken record (not JSON, hash, EACCES) and after a failed --restart; a clean chain restarts
    Then split review part-03 M1: --restart refuses a chain with a broken record (not JSON, hash, EACCES) and after a failed --restart; a clean chain restarts

  Scenario: SCN-E2E-REVIEW-RUN-02-RECHECK-015 A-M3: the chain for merge-check holds every valid generation past the re-check limit and rejects a cycle
    Then A-M3: the chain for merge-check holds every valid generation past the re-check limit and rejects a cycle

  Scenario: SCN-E2E-REVIEW-RUN-02-RECHECK-016 A-H3: the base is the one worktree-create recorded; a --base that starts later is refused, the same start in other words passes
    Then A-H3: the base is the one worktree-create recorded; a --base that starts later is refused, the same start in other words passes

  Scenario: SCN-E2E-REVIEW-RUN-02-RECHECK-017 a worktree made from a branch since merged into the default base reviews from the PR merge base, as merge-check takes it; a later --base stays refused
    Then a worktree made from a branch since merged into the default base reviews from the PR merge base, as merge-check takes it; a later --base stays refused

  Scenario: SCN-E2E-REVIEW-RUN-02-RECHECK-018 a chain begun at the recorded base before that branch merged: the output names the restart, and --restart reviews from the PR merge base
    Then a chain begun at the recorded base before that branch merged: the output names the restart, and --restart reviews from the PR merge base

  Scenario: SCN-E2E-REVIEW-RUN-02-RECHECK-019 A-H4, B-M2: a --test-command whose failure cannot reach its exit status is not run; one that shows no test is not a pass; tracked tests refuse --no-test
    Then A-H4, B-M2: a --test-command whose failure cannot reach its exit status is not run; one that shows no test is not a pass; tracked tests refuse --no-test

  Scenario: SCN-E2E-REVIEW-RUN-02-RECHECK-020 #2421: a test command cut at its time limit is reported as a time-out with the running file, not as a failed test
    Then #2421: a test command cut at its time limit is reported as a time-out with the running file, not as a failed test

  Scenario: SCN-E2E-REVIEW-RUN-02-RECHECK-021 A-M8: a declared command that cannot start is told apart from a failing test
    Then A-M8: a declared command that cannot start is told apart from a failing test

  Scenario: SCN-E2E-REVIEW-RUN-02-RECHECK-022 A-H5, C-H2: outside Claude Code the Reviewer is not started without the user's choice; the next command of worktree-create is the Host's own route
    Then A-H5, C-H2: outside Claude Code the Reviewer is not started without the user's choice; the next command of worktree-create is the Host's own route

  Scenario: SCN-E2E-REVIEW-RUN-02-RECHECK-023 A-H6, B-H4, A-M1, C-M1: the request is told from the record of the session that made the worktree; nothing of another work is taken, nothing of this one dropped
    Then A-H6, B-H4, A-M1, C-M1: the request is told from the record of the session that made the worktree; nothing of another work is taken, nothing of this one dropped

  Scenario: SCN-E2E-REVIEW-RUN-02-RECHECK-024 B-H4, C-M1, A-H6: a resumed session gets the request from the origin session's record; a file with another matter is a mismatch; later prompts reach the re-check also after a file
    Then B-H4, C-M1, A-H6: a resumed session gets the request from the origin session's record; a file with another matter is a mismatch; later prompts reach the re-check also after a file

  Scenario: SCN-E2E-REVIEW-RUN-02-RECHECK-025 C-H3: a start that only points at an Issue gets the Issue's body, or stops when it cannot be read; a start with its own text is not touched
    Then C-H3: a start that only points at an Issue gets the Issue's body, or stops when it cannot be read; a start with its own text is not touched

  Scenario: SCN-E2E-REVIEW-RUN-02-RECHECK-026 A-M7: a flag the call already has is printed once in the command to run next
    Then A-M7: a flag the call already has is printed once in the command to run next

  Scenario: SCN-E2E-REVIEW-RUN-02-RECHECK-027 CodeRabbit 2: a --request-file that holds the start alone gets the user's later prompts in a section of their own; the re-check does not lose them
    Then CodeRabbit 2: a --request-file that holds the start alone gets the user's later prompts in a section of their own; the re-check does not lose them

  Scenario: SCN-E2E-REVIEW-RUN-02-RECHECK-028 CodeRabbit 3: a start that only points at an Issue is judged as such also after earlier prompts and with --issue
    Then CodeRabbit 3: a start that only points at an Issue is judged as such also after earlier prompts and with --issue

  Scenario: SCN-E2E-REVIEW-RUN-02-RECHECK-029 CodeRabbit 4: a --test-command whose output shows no count is kept for the chain and runs again before the re-check
    Then CodeRabbit 4: a --test-command whose output shows no count is kept for the chain and runs again before the re-check

  Scenario: SCN-E2E-REVIEW-RUN-02-RECHECK-030 CodeRabbit 5: with a High or Medium open the last line is still the open findings and the command, after the verification note
    Then CodeRabbit 5: with a High or Medium open the last line is still the open findings and the command, after the verification note

  Scenario: SCN-E2E-REVIEW-RUN-02-RECHECK-031 CodeRabbit 6: a prompt the user added after the first review goes to the re-checks once, and is counted once
    Then CodeRabbit 6: a prompt the user added after the first review goes to the re-checks once, and is counted once

  Scenario: SCN-E2E-REVIEW-RUN-02-RECHECK-032 CodeRabbit 7, 10: a declared test that could not start is not reported as a failing test
    Then CodeRabbit 7, 10: a declared test that could not start is not reported as a failing test

  Scenario: SCN-E2E-REVIEW-RUN-02-RECHECK-033 CodeRabbit 8: the file for a start that only points at an unreadable Issue holds the start and the Issue body; the printed way passes the check
    Then CodeRabbit 8: the file for a start that only points at an unreadable Issue holds the start and the Issue body; the printed way passes the check

  Scenario: SCN-E2E-REVIEW-RUN-02-RECHECK-034 CodeRabbit 9: outside Claude Code the printed risk-check names the base worktree-create recorded
    Then CodeRabbit 9: outside Claude Code the printed risk-check names the base worktree-create recorded

  Scenario: SCN-E2E-REVIEW-RUN-02-RECHECK-035 CodeRabbit 11: a HEAD that moved after the verification is not reviewed; the printed command runs
    Then CodeRabbit 11: a HEAD that moved after the verification is not reviewed; the printed command runs

  Scenario: SCN-E2E-REVIEW-RUN-02-RECHECK-036 CodeRabbit 2nd (review-run:875): a stop that asks for the Issue body beside a given --request-file names that file once
    Then CodeRabbit 2nd (review-run:875): a stop that asks for the Issue body beside a given --request-file names that file once

  Scenario: SCN-E2E-REVIEW-RUN-02-RECHECK-037 CodeRabbit 2nd (review-run:834): a first review that took no prompt from the record does not mark them read; the re-check gets them
    Then CodeRabbit 2nd (review-run:834): a first review that took no prompt from the record does not mark them read; the re-check gets them

  Scenario: SCN-E2E-REVIEW-RUN-02-RECHECK-038 CodeRabbit 2nd (review-run:777): the completion and the summary of the same HEAD say what that run verified
    Then CodeRabbit 2nd (review-run:777): the completion and the summary of the same HEAD say what that run verified

  Scenario: SCN-E2E-REVIEW-RUN-02-RECHECK-039 CodeRabbit 2nd (review-run:434): a re-check runs the declared test once, in host-session's gate (review-run runs none, risk-check runs none)
    Then CodeRabbit 2nd (review-run:434): a re-check runs the declared test once, in host-session's gate (review-run runs none, risk-check runs none)

  Scenario: SCN-E2E-REVIEW-RUN-02-RECHECK-040 CodeRabbit 2nd (review-run:975): host-session starts only at the HEAD review-run verified
    Then CodeRabbit 2nd (review-run:975): host-session starts only at the HEAD review-run verified

  Scenario: SCN-E2E-REVIEW-RUN-02-RECHECK-041 CodeRabbit 3rd (review-run:893): an Issue body the parent writes under its heading is taken whatever its length
    Then CodeRabbit 3rd (review-run:893): an Issue body the parent writes under its heading is taken whatever its length

  Scenario: SCN-E2E-REVIEW-RUN-02-RECHECK-042 CodeRabbit 3rd (review-run:908): --issue of another number than the start points at stops; the same number reads once
    Then CodeRabbit 3rd (review-run:908): --issue of another number than the start points at stops; the same number reads once

  Scenario: SCN-E2E-REVIEW-RUN-02-RECHECK-043 CodeRabbit 3rd (review-run:980): a declared test host-session could not confirm is this run's verification, at the end and shown again
    Then CodeRabbit 3rd (review-run:980): a declared test host-session could not confirm is this run's verification, at the end and shown again

  Scenario: SCN-E2E-REVIEW-RUN-02-RECHECK-044 M1: after two re-checks a fix commit gets re-check 3 (#2865: no limit), and the stops of --restart with a Medium open and of a lost request name no route that is refused
    Then M1: after two re-checks a fix commit gets re-check 3 (#2865: no limit), and the stops of --restart with a Medium open and of a lost request name no route that is refused

  Scenario: SCN-E2E-REVIEW-RUN-02-RECHECK-045 the way round the chain: a new first review in a worktree whose record has a Medium open takes it over, and merge-check takes only that or the chain
    Then the way round the chain: a new first review in a worktree whose record has a Medium open takes it over, and merge-check takes only that or the chain

  Scenario: SCN-E2E-REVIEW-RUN-02-RECHECK-046 CodeRabbit 4th (host-session:1189): a new first review beside a single review of a run carries its Medium; launch and merge-check agree
    Then CodeRabbit 4th (host-session:1189): a new first review beside a single review of a run carries its Medium; launch and merge-check agree

  Scenario: SCN-E2E-REVIEW-RUN-02-RECHECK-047 given a diff over the limit, when review-run runs, then host-session splits it in the run and review-run reads it as one review (no --diff-path route)
    Then given a diff over the limit, when review-run runs, then host-session splits it in the run and review-run reads it as one review (no --diff-path route)

  Scenario: SCN-E2E-REVIEW-RUN-02-RECHECK-048 #2340 M7: split judgment refuses changes to the retained index or plan during one read
    Then #2340 M7: split judgment refuses changes to the retained index or plan during one read

  Scenario: SCN-E2E-REVIEW-RUN-02-RECHECK-049 given a split review whose part no longer matches its record, or whose part did not complete, then the run is broken or failed, never a pass
    Then given a split review whose part no longer matches its record, or whose part did not complete, then the run is broken or failed, never a pass

  Scenario: SCN-E2E-REVIEW-RUN-02-RECHECK-050 CodeRabbit 4th (same kind): a broken record newer than the review in force, and an unreadable result.txt, stop openChain instead of reading "nothing open"
    Then CodeRabbit 4th (same kind): a broken record newer than the review in force, and an unreadable result.txt, stop openChain instead of reading "nothing open"

  Scenario: SCN-E2E-REVIEW-RUN-02-RECHECK-051 #2606: the record of a re-check keeps its own test time and the gate's apart
    Then #2606: the record of a re-check keeps its own test time and the gate's apart
