@integration
Feature: bdd_codemod_cli
  The codemod and the proof take --layer with its value as a flag, wherever it stands, and never as a file to convert.

  Scenario: SCN-INT-BDD-CODEMOD-CLI-001 convert takes --layer before or after the file
    Given a scratch project with the BDD scripts and the node:test file "test/test_tiny.mjs"
    When the codemod runs "convert test/test_tiny.mjs --layer integration"
    Then it exits 0 and moved "test_tiny" to the layer "integration" with the ID "SCN-INT-TINY-001"
    Given a scratch project with the BDD scripts and the node:test file "test/test_tiny.mjs"
    When the codemod runs "convert --layer e2e test/test_tiny.mjs"
    Then it exits 0 and moved "test_tiny" to the layer "e2e" with the ID "SCN-E2E-TINY-001"
    Given a scratch project with the BDD scripts and the node:test file "test/test_tiny.mjs"
    When the codemod runs "convert test/test_tiny.mjs --layer system"
    Then it exits 64 saying "--layer system: expected one of unit, integration, e2e" and the node:test file "test/test_tiny.mjs" is still there
    Given a scratch project with the BDD scripts and the node:test file "test/test_tiny.mjs"
    When the codemod runs "convert test/test_tiny.mjs --prefix merge_check"
    Then it exits 64 saying "--prefix \"merge_check\": expected an area" and the node:test file "test/test_tiny.mjs" is still there
    Given a scratch project with the BDD scripts and the node:test file "test/test_tiny.mjs"
    When the codemod runs "convert test/test_tiny.mjs --prefix TINY-2"
    Then it exits 0 and moved "test_tiny" to the layer "unit" with the ID "SCN-UNIT-TINY-2-001"

  Scenario: SCN-INT-BDD-CODEMOD-CLI-002 bdd-proof passes --layer to the codemod and proves the move
    Given a scratch project with the BDD scripts and the node:test file "test/test_tiny.mjs"
    When the proof runs "test/test_tiny.mjs --layer integration"
    Then it exits 0 and moved "test_tiny" to the layer "integration" with the ID "SCN-INT-TINY-001"
