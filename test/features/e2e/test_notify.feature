# Moved 1:1 from test/test_notify.mjs by scripts/bdd-codemod.mjs. Steps: test/steps/e2e/test_notify.steps.mjs
@e2e
Feature: test_notify

  Scenario: SCN-E2E-NOTIFY-001 the text names the project and the event only, never the prompt or the answer
    Then the text names the project and the event only, never the prompt or the answer

  Scenario: SCN-E2E-NOTIFY-002 nothing is sent for a re-entered Stop, an unrelated notification or another event
    Then nothing is sent for a re-entered Stop, an unrelated notification or another event

  Scenario: SCN-E2E-NOTIFY-003 the OS command is chosen per platform and an unknown platform sends nothing
    Then the OS command is chosen per platform and an unknown platform sends nothing

  Scenario: SCN-E2E-NOTIFY-004 Slack is used only for a hooks.slack.com webhook and failures resolve false
    Then Slack is used only for a hooks.slack.com webhook and failures resolve false

  Scenario: SCN-E2E-NOTIFY-005 the CLI hook exits 0 without output for broken, empty and filtered input
    Then the CLI hook exits 0 without output for broken, empty and filtered input

  Scenario: SCN-E2E-NOTIFY-006 the project directory names the worktree even when the session moved into a subdirectory
    Then the project directory names the worktree even when the session moved into a subdirectory

  Scenario: SCN-E2E-NOTIFY-007 a missing notification command and a command that hangs both resolve false in bounded time
    Then a missing notification command and a command that hangs both resolve false in bounded time

  Scenario: SCN-E2E-NOTIFY-008 Slack text escapes link and mention syntax in the project name
    Then Slack text escapes link and mention syntax in the project name

  Scenario: SCN-E2E-NOTIFY-009 a valid event with failing OS and Slack senders still resolves with exit code 0
    Then a valid event with failing OS and Slack senders still resolves with exit code 0

  Scenario: SCN-E2E-NOTIFY-010 an input the Host writes late (after the old 2 s wait) still notifies; an open stdin with whole JSON ends the wait at once
    Then an input the Host writes late (after the old 2 s wait) still notifies; an open stdin with whole JSON ends the wait at once
