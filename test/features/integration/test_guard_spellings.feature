# Moved 1:1 from test/test_guard_spellings.mjs by scripts/bdd-codemod.mjs. Steps: test/steps/integration/test_guard_spellings.steps.mjs
@integration
Feature: test_guard_spellings

  Scenario: SCN-INT-GUARD-SPELLINGS-001 #2295 (property): each spelling of the command word gets the decision of the plain spelling
    Then #2295 (property): each spelling of the command word gets the decision of the plain spelling

  Scenario: SCN-INT-GUARD-SPELLINGS-002 #2295: the table of spellings and data words (delete and merge guards)
    Then #2295: the table of spellings and data words (delete and merge guards)

  Scenario: SCN-INT-GUARD-SPELLINGS-003 #2295: a cd after a wrapper is not read as a move of the shell (relative deletions after it are refused)
    Then #2295: a cd after a wrapper is not read as a move of the shell (relative deletions after it are refused)

  Scenario: SCN-INT-GUARD-SPELLINGS-004 #2295: noglob, nocorrect and - run the next word (rm, gh pr merge); a cd after them leaves the directory not known
    Then #2295: noglob, nocorrect and - run the next word (rm, gh pr merge); a cd after them leaves the directory not known

  Scenario: SCN-INT-GUARD-SPELLINGS-005 #2295: the code nested below find -exec and xargs shells is read by the words that run
    Then #2295: the code nested below find -exec and xargs shells is read by the words that run

  Scenario: SCN-INT-GUARD-SPELLINGS-006 #2295: the rm in the code of find -exec and xargs shells is found in time linear in the code
    Then #2295: the rm in the code of find -exec and xargs shells is found in time linear in the code

  Scenario: SCN-INT-GUARD-SPELLINGS-007 #2295: the merge test of a cut command leaves out echo and printf arguments that reach nothing
    Then #2295: the merge test of a cut command leaves out echo and printf arguments that reach nothing

  Scenario: SCN-INT-GUARD-SPELLINGS-008 #2295: printData gives the data reading to the permitted form only
    Then #2295: printData gives the data reading to the permitted form only

  @conditional-skip
  Scenario: SCN-INT-GUARD-SPELLINGS-009 #2295: each builtin and reserved word of the installed shells is known as harmless or refuses the data reading
    Then #2295: each builtin and reserved word of the installed shells is known as harmless or refuses the data reading

  Scenario: SCN-INT-GUARD-SPELLINGS-010 #2295: the hook entry gives the same decisions (the stdin JSON to the hook output)
    Then #2295: the hook entry gives the same decisions (the stdin JSON to the hook output)

  Scenario: SCN-INT-GUARD-SPELLINGS-011 #2295: the text tests before lexing are linear in the length of the command
    Then #2295: the text tests before lexing are linear in the length of the command
