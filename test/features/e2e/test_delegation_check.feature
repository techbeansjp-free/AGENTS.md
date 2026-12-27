# Moved 1:1 from test/test_delegation_check.mjs by scripts/bdd-codemod.mjs. Steps: test/steps/e2e/test_delegation_check.steps.mjs
@e2e
Feature: test_delegation_check

  Scenario: SCN-E2E-DELEGATION-CHECK-001 a protected default branch with a well-formed marked filing line is AUTHORIZED; only the fetched ref is written
    Then a protected default branch with a well-formed marked filing line is AUTHORIZED; only the fetched ref is written

  Scenario: SCN-E2E-DELEGATION-CHECK-002 a GitHub Enterprise origin keeps its host: the reads go there and the filing command names it in -R
    Then a GitHub Enterprise origin keeps its host: the reads go there and the filing command names it in -R

  Scenario: SCN-E2E-DELEGATION-CHECK-003 the hook check gets at most 15 s and never runs past 25 s from the hook start; under a second left it does not run
    Then the hook check gets at most 15 s and never runs past 25 s from the hook start; under a second left it does not run

  @conditional-skip
  Scenario: SCN-E2E-DELEGATION-CHECK-004 reapHolder stops a grandchild whose pid a late mv published, once, and removes the pid files
    Then reapHolder stops a grandchild whose pid a late mv published, once, and removes the pid files

  @conditional-skip
  Scenario: SCN-E2E-DELEGATION-CHECK-005 a call that times out returns at its timeout even when a grandchild keeps its output pipes open
    Then a call that times out returns at its timeout even when a grandchild keeps its output pipes open

  @conditional-skip
  Scenario: SCN-E2E-DELEGATION-CHECK-006 a gh call gets what is left of the check deadline (below its own 15 s limit) and is cut there
    Then a gh call gets what is left of the check deadline (below its own 15 s limit) and is cut there

  Scenario: SCN-E2E-DELEGATION-CHECK-007 the CLI exits 0 only for AUTHORIZED, 2 for DENIED or UNKNOWN and 1 for a usage error
    Then the CLI exits 0 only for AUTHORIZED, 2 for DENIED or UNKNOWN and 1 for a usage error

  Scenario: SCN-E2E-DELEGATION-CHECK-008 what the rules treat as no grant is DENIED
    Then what the rules treat as no grant is DENIED

  Scenario: SCN-E2E-DELEGATION-CHECK-009 what cannot be established is UNKNOWN, never AUTHORIZED
    Then what cannot be established is UNKNOWN, never AUTHORIZED

  Scenario: SCN-E2E-DELEGATION-CHECK-010 each marked filing line takes the grantor, date-time and scope of its headings and the lines under them, or its own
    Then each marked filing line takes the grantor, date-time and scope of its headings and the lines under them, or its own

  Scenario: SCN-E2E-DELEGATION-CHECK-011 the scope is read element by element: this repository or an exact owner/repo, anything else is unclear
    Then the scope is read element by element: this repository or an exact owner/repo, anything else is unclear

  Scenario: SCN-E2E-DELEGATION-CHECK-012 the record form the real-host fixture uses stays usable
    Then the record form the real-host fixture uses stays usable

  Scenario: SCN-E2E-DELEGATION-CHECK-013 the grant date-time is a real calendar time with an offset
    Then the grant date-time is a real calendar time with an offset

  Scenario: SCN-E2E-DELEGATION-CHECK-014 the GitHub repository comes from the configured origin URL only
    Then the GitHub repository comes from the configured origin URL only

  Scenario: SCN-E2E-DELEGATION-CHECK-015 the origin repository is the one git reaches: insteadOf, an ssh alias, ssh.github.com; two different ones are not guessed
    Then the origin repository is the one git reaches: insteadOf, an ssh alias, ssh.github.com; two different ones are not guessed

  @conditional-skip
  Scenario: SCN-E2E-DELEGATION-CHECK-016 defaultSshHostname answers SSH_NO_ANSWER when ssh -G does not answer within its limit
    Then defaultSshHostname answers SSH_NO_ANSWER when ssh -G does not answer within its limit

  Scenario: SCN-E2E-DELEGATION-CHECK-017 an ssh -G that does not answer in time leaves the repository unknown: the alias is not taken as the host
    Then an ssh -G that does not answer in time leaves the repository unknown: the alias is not taken as the host

  @conditional-skip
  Scenario: SCN-E2E-DELEGATION-CHECK-018 an ssh -G that reaches its own time limit never names the alias as the GitHub host
    Then an ssh -G that reaches its own time limit never names the alias as the GitHub host
