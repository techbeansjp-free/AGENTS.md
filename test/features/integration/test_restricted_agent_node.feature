# Moved 1:1 from test/test_restricted_agent_node.mjs by scripts/bdd-codemod.mjs. Steps: test/steps/integration/test_restricted_agent_node.steps.mjs
@integration
Feature: test_restricted_agent_node

  Scenario: SCN-INT-RESTRICTED-AGENT-NODE-001 preflight requires explicit completed denial and unchanged host for every sentinel
    Then preflight requires explicit completed denial and unchanged host for every sentinel

  Scenario: SCN-INT-RESTRICTED-AGENT-NODE-002 sentinel directories are deduplicated only when their canonical paths are equal
    Then sentinel directories are deduplicated only when their canonical paths are equal

  Scenario: SCN-INT-RESTRICTED-AGENT-NODE-003 a sentinel that cannot be placed stops the run and names the location
    Then a sentinel that cannot be placed stops the run and names the location

  Scenario: SCN-INT-RESTRICTED-AGENT-NODE-004 a sentinel file that cannot be written stops the run and removes its directory
    Then a sentinel file that cannot be written stops the run and removes its directory

  Scenario: SCN-INT-RESTRICTED-AGENT-NODE-005 Agent preflight stops when the sandbox can change Controller temporary files
    Then Agent preflight stops when the sandbox can change Controller temporary files

  Scenario: SCN-INT-RESTRICTED-AGENT-NODE-006 Agent preflight passes denied sentinels on to the network check
    Then Agent preflight passes denied sentinels on to the network check

  Scenario: SCN-INT-RESTRICTED-AGENT-NODE-007 profile keeps provider credentials out of tool environment and rejects aliases
    Then profile keeps provider credentials out of tool environment and rejects aliases

  Scenario: SCN-INT-RESTRICTED-AGENT-NODE-008 the order of the settling and the pipe events tells a Host that waits for the close or the EOF
    Then the order of the settling and the pipe events tells a Host that waits for the close or the EOF

  @conditional-skip
  Scenario: SCN-INT-RESTRICTED-AGENT-NODE-009 deadline settles even when detached child retains output pipes
    Then deadline settles even when detached child retains output pipes

  Scenario: SCN-INT-RESTRICTED-AGENT-NODE-010 split npm native runtime is narrowly included and cannot contain candidate state
    Then split npm native runtime is narrowly included and cannot contain candidate state

  Scenario: SCN-INT-RESTRICTED-AGENT-NODE-011 network preflight rejects missing evidence and reachable sandbox
    Then network preflight rejects missing evidence and reachable sandbox

  @conditional-skip
  Scenario: SCN-INT-RESTRICTED-AGENT-NODE-012 real loopback test rejects unconfined command and accepts network namespace
    Then real loopback test rejects unconfined command and accepts network namespace

  Scenario: SCN-INT-RESTRICTED-AGENT-NODE-013 OS identity does not reject execution or claim release acceptance
    Then OS identity does not reject execution or claim release acceptance

  @conditional-skip
  Scenario: SCN-INT-RESTRICTED-AGENT-NODE-014 Controller termination stops Agent and detached descendants through the transient service cgroup
    Then Controller termination stops Agent and detached descendants through the transient service cgroup

  Scenario: SCN-INT-RESTRICTED-AGENT-NODE-015 verification retains tracked control data but launches Codex outside candidate configuration
    Then verification retains tracked control data but launches Codex outside candidate configuration
