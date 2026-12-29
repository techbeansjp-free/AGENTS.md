# Moved 1:1 from test/test_notice_delivery.mjs by scripts/bdd-codemod.mjs. Steps: test/steps/e2e/test_notice_delivery.steps.mjs
@e2e
Feature: test_notice_delivery

  Scenario: SCN-E2E-NOTICE-DELIVERY-001 a section whose hook was cancelled after marking is given again by the next call; a delivered one is not
    Then a section whose hook was cancelled after marking is given again by the next call; a delivered one is not

  Scenario: SCN-E2E-NOTICE-DELIVERY-002 a call still running counts as given; a call never recorded while a later result is counts as lost (review M1)
    Then a call still running counts as given; a call never recorded while a later result is counts as lost (review M1)

  Scenario: SCN-E2E-NOTICE-DELIVERY-003 a completed call without delivery proof re-shows ordinary guidance
    Then a completed call without delivery proof re-shows ordinary guidance

  Scenario: SCN-E2E-NOTICE-DELIVERY-004 without a transcript ordinary guidance is re-shown
    Then without a transcript ordinary guidance is re-shown

  Scenario: SCN-E2E-NOTICE-DELIVERY-005 Codex missing prompt or call notice recovers ordinary display and requires Host confirmation
    Then Codex missing prompt or call notice recovers ordinary display and requires Host confirmation

  Scenario: SCN-E2E-NOTICE-DELIVERY-006 criterion 2: a gate refusal whose hook was cancelled does not let the next model-naming launch through
    Then criterion 2: a gate refusal whose hook was cancelled does not let the next model-naming launch through

  Scenario: SCN-E2E-NOTICE-DELIVERY-007 a competing notice claim keeps a model-selection decision pending
    Then a competing notice claim keeps a model-selection decision pending

  Scenario: SCN-E2E-NOTICE-DELIVERY-008 criterion 2: the model gate, and a rule given with an earlier result still pending refuses with the short reason
    Then criterion 2: the model gate, and a rule given with an earlier result still pending refuses with the short reason

  Scenario: SCN-E2E-NOTICE-DELIVERY-009 review M1 for the gate: a refusal never recorded (the Host quit during the hook) does not refuse every later launch with the short reason
    Then review M1 for the gate: a refusal never recorded (the Host quit during the hook) does not refuse every later launch with the short reason

  Scenario: SCN-E2E-NOTICE-DELIVERY-010 a prompt rule: delivered by the prompt hook's context, lost when the prompt hook was cancelled
    Then a prompt rule: delivered by the prompt hook's context, lost when the prompt hook was cancelled

  Scenario: SCN-E2E-NOTICE-DELIVERY-011 restarted review M1: a prompt rule with no record of the prompt hook yet lets the first model-naming launch through; a cancelled prompt hook refuses it with the whole rule
    Then restarted review M1: a prompt rule with no record of the prompt hook yet lets the first model-naming launch through; a cancelled prompt hook refuses it with the whole rule

  Scenario: SCN-E2E-NOTICE-DELIVERY-012 deliveryOf reads the records of the marker's call only
    Then deliveryOf reads the records of the marker's call only

  Scenario: SCN-E2E-NOTICE-DELIVERY-013 CodeRabbit: the call is matched by its ids, not by text quoting them; a cut tail infers nothing from a missing call; a removal keeps a newer marker
    Then CodeRabbit: the call is matched by its ids, not by text quoting them; a cut tail infers nothing from a missing call; a removal keeps a newer marker

  Scenario: SCN-E2E-NOTICE-DELIVERY-014 third initial review M1: in a transcript over the part read, records before the marker make the part whole
    Then third initial review M1: in a transcript over the part read, records before the marker make the part whole

  Scenario: SCN-E2E-NOTICE-DELIVERY-015 a real hook process killed after marking, before its output is taken: the next call gives the section again; concurrent calls give it once
    Then a real hook process killed after marking, before its output is taken: the next call gives the section again; concurrent calls give it once

  Scenario: SCN-E2E-NOTICE-DELIVERY-016 concurrent notice hooks both keep model selection pending
    Then concurrent notice hooks both keep model selection pending

  Scenario: SCN-E2E-NOTICE-DELIVERY-017 both concurrent gate decisions refuse when only one notice claim succeeds
    Then both concurrent gate decisions refuse when only one notice claim succeeds

  Scenario: SCN-E2E-NOTICE-DELIVERY-018 unknown delivery requires Host confirmation on every gated retry without manufacturing proof
    Then unknown delivery requires Host confirmation on every gated retry without manufacturing proof

  Scenario: SCN-E2E-NOTICE-DELIVERY-019 unknown delivery asks with every rule needed by a combined call
    Then unknown delivery asks with every rule needed by a combined call

  Scenario: SCN-E2E-NOTICE-DELIVERY-020 safety rules require valid identifiers and storage failures request Host confirmation
    Then safety rules require valid identifiers and storage failures request Host confirmation

  Scenario: SCN-E2E-NOTICE-DELIVERY-021 delivery proof is cached for the exact immutable marker and survives bounded transcript loss
    Then delivery proof is cached for the exact immutable marker and survives bounded transcript loss

  Scenario: SCN-E2E-NOTICE-DELIVERY-022 read-path notices use delivery state while work facts retain existence semantics
    Then read-path notices use delivery state while work facts retain existence semantics

  Scenario: SCN-E2E-NOTICE-DELIVERY-023 unknown delivery confirmation preserves an existing safety confirmation reason
    Then unknown delivery confirmation preserves an existing safety confirmation reason

  Scenario: SCN-E2E-NOTICE-DELIVERY-024 unknown recovery only retires the observed notice generation
    Then unknown recovery only retires the observed notice generation

  Scenario: SCN-E2E-NOTICE-DELIVERY-025 prompt guidance remains visible on storage failure without treating it as delivered
    Then prompt guidance remains visible on storage failure without treating it as delivered

  Scenario: SCN-E2E-NOTICE-DELIVERY-026 once-notice recovery retains a concurrently published pending generation
    Then once-notice recovery retains a concurrently published pending generation

  Scenario: SCN-E2E-NOTICE-DELIVERY-027 record exclusion survives process interruption and advisory guidance still reaches each call
    Then record exclusion survives process interruption and advisory guidance still reaches each call

  Scenario: SCN-E2E-NOTICE-DELIVERY-028 an interrupted safety-record lock requests user confirmation on every applicable operation
    Then an interrupted safety-record lock requests user confirmation on every applicable operation

  Scenario: SCN-E2E-NOTICE-DELIVERY-029 a deterministically released record lock succeeds on the next bounded publication attempt
    Then a deterministically released record lock succeeds on the next bounded publication attempt

  Scenario: SCN-E2E-NOTICE-DELIVERY-030 short record contention completes within the bound or retries after the owner releases
    Then short record contention completes within the bound or retries after the owner releases

  Scenario: SCN-E2E-NOTICE-DELIVERY-031 retiring an old generation never exposes a newer generation to a third publisher
    Then retiring an old generation never exposes a newer generation to a third publisher

  Scenario: SCN-E2E-NOTICE-DELIVERY-032 each publication has a distinct generation even with identical call and clock
    Then each publication has a distinct generation even with identical call and clock

  Scenario: SCN-E2E-NOTICE-DELIVERY-033 delivery classification cannot use proof for an observed generation after replacement
    Then delivery classification cannot use proof for an observed generation after replacement

  Scenario: SCN-E2E-NOTICE-DELIVERY-034 ordinary unknown guidance remains eligible when a short lock releases at timeout
    Then ordinary unknown guidance remains eligible when a short lock releases at timeout

  Scenario: SCN-E2E-NOTICE-DELIVERY-035 a stalled lock is uncertainty even when its recorded PID is alive
    Then a stalled lock is uncertainty even when its recorded PID is alive

  Scenario: SCN-E2E-NOTICE-DELIVERY-036 safety gate keeps the delivery source from its classified generation
    Then safety gate keeps the delivery source from its classified generation

  Scenario: SCN-E2E-NOTICE-DELIVERY-037 unreadable unknown once-notice preserves its bytes and repeats normal prompt and operation guidance
    Then unreadable unknown once-notice preserves its bytes and repeats normal prompt and operation guidance

  Scenario: SCN-E2E-NOTICE-DELIVERY-038 retirement after EEXIST preserves display for missing state in shared, prompt and operation callers
    Then retirement after EEXIST preserves display for missing state in shared, prompt and operation callers

  Scenario: SCN-E2E-NOTICE-DELIVERY-039 shared once-notice suppresses only confirmed pending or delivered records
    Then shared once-notice suppresses only confirmed pending or delivered records

  Scenario: SCN-E2E-NOTICE-DELIVERY-040 a normally released lock is not delivery uncertainty authorizing pending-generation retirement
    Then a normally released lock is not delivery uncertainty authorizing pending-generation retirement

  Scenario: SCN-E2E-NOTICE-DELIVERY-041 ordinary claim contention that ends with a pending peer does not duplicate its guidance
    Then ordinary claim contention that ends with a pending peer does not duplicate its guidance

  Scenario: SCN-E2E-NOTICE-DELIVERY-042 notice locks preserve falsy thrown values and release the record lock
    Then notice locks preserve falsy thrown values and release the record lock

  Scenario: SCN-E2E-NOTICE-DELIVERY-043 retirement receipt distinguishes removed generation from failed lock release
    Then retirement receipt distinguishes removed generation from failed lock release

  Scenario: SCN-E2E-NOTICE-DELIVERY-044 notice recovery preserves guidance when releasing its own lock fails
    Then notice recovery preserves guidance when releasing its own lock fails

  Scenario: SCN-E2E-NOTICE-DELIVERY-045 shared notice recovery keeps its own failed release unknown for the rest of the call
    Then shared notice recovery keeps its own failed release unknown for the rest of the call

  Scenario: SCN-E2E-NOTICE-DELIVERY-046 invalid thread metadata never reads parent delivery or already-read evidence
    Then invalid thread metadata never reads parent delivery or already-read evidence

  Scenario: SCN-E2E-NOTICE-DELIVERY-047 CLI-owned merge rules remain pending until actual output and recover on lost or unknown delivery
    Then CLI-owned merge rules remain pending until actual output and recover on lost or unknown delivery

  Scenario: SCN-E2E-NOTICE-DELIVERY-048 Codex CLI rule text is pending before completion and proven only by its own recorded output
    Then Codex CLI rule text is pending before completion and proven only by its own recorded output
