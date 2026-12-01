# Goal execution — snapshot Controller

標準経路は現在のAI Hostが既存開発環境で作業する。Git管理済みrepoでは専用worktreeを使い、非Gitフォルダーではworktreeを要求しない。以下の自動Controllerコマンドは明示選択するsnapshot backendの説明であり、通常開発へ依存コピーや別AIを強制しない。標準入口は[USAGE](USAGE.md)を参照。

`asc-v05 goal-plan owner-plan.json` validates an explicit owner plan and prints dependency batches. `asc-v05 run-goal --snapshot external-owner-request.json` executes it. The request must remain outside the candidate repository. Ordinary single-Goal `run --snapshot` remains available; small changes do not require a multi-unit plan.

The run request retains the existing `repo`, `base`, `contract`, model, provider executable, verification assets and Draft delivery settings. Add:

- `goal`: `{schema:"asc-goal/v1", intent, units}`. Its intent must equal the whole-Goal contract.
- Each unit: `id`, `intent`, nonempty `criteria`, `dependsOn`, exact relative `readPaths`/`writePaths`, and `contracts` mapping shared contract names to SHA-256 blob digests.
- `contractFiles`: shared names mapped to `{path}` within Git. The host recalculates the blob hashes before work and after integration; a changed contract stops for replanning.
- `unitRequests`: each unit ID mapped to its own existing workflow `contract` and, when needed, host-owned authority configuration. Intent, criteria and write scope must match the plan. Whole-Goal risks cannot silently disappear; verification policy and pinned assets must match.
- `parallelism`: 1–4, default 2. This is bounded concurrency, not a fixed total Agent count.

Cycles, missing dependencies, conflicting read/write scopes without declared ordering, inconsistent shared contract generations and out-of-Goal writes are rejected. `readPaths` is a dependency declaration, **not an OS read restriction**: each Agent still receives a full bounded source snapshot. Unknown semantic dependencies require owner/design clarification; the planner does not infer them from filenames.

Each execution group uses independent non-shared clones. Each unit is implemented, verified and independently reviewed. The host waits for every started unit in the group to finish. If one fails, that group is not integrated and no Delivery occurs; earlier successful groups remain as inspectable Git commits. Do not interpret this as atomic rollback of the entire Goal.

Integration uses observed Git blobs, only from the declared write scope. The final workflow starts a new controller and repeats whole-Goal verification and fresh independent review before Draft PR/CI. Unit reviews cannot satisfy this final gate. An additional Agent is used only for actual implementation/repair or independent review, not per logical Step.

Authority commands are host programs, never candidate or Git metadata programs. Goal execution checks all effective unit commands before cloning, including future paths and aliases. Executable/file operands must be absolute paths; bare flags are permitted. Do not put inline script code, relative script paths, or candidate files in authority arguments. Approvals still require valid pinned signatures for the actual contract/base/run.

`affectedUnits` in `src/goal-plan.mjs` computes changed units and their dependent closure. Its result is a revalidation plan, not reusable evidence. Current `run-goal` requires the clean starting HEAD; saved logs cannot serve as approval or completion authority. `restart-goal` preserves a partly integrated source and reconstructs a clean-baseline execution; the interrupted Goal restart and delegated replanning sections below describe candidate reuse and its limits. Broad recovery acceptance remains incomplete. No daemon, GraphDB or persistent cache is introduced.

Synthetic internal modules do not prove deployed multi-service operation.

## Restart using old output as candidate data

Optional `unitCandidates` maps a unit ID to `{repo, base, head, contractDigest}`. These are explicit host-owned input references to Git objects; no old result file, approval, test result or reviewer verdict is imported. `contractDigest` equals the digest of the current unit contract and is an input consistency check, not signed provenance.

The host refuses a candidate whose source diff exceeds unit write scope. A changed contract invalidates import, and changed write preimages prevent overwriting newer edits. Changed read inputs may retain candidate bytes, but never old verification or review authority. High-risk/design-approved candidates are imported only after fresh owner approval and current binding checks, as described below. New isolated verification and fresh independent review are mandatory for every imported candidate. Unknown or undeclared dependencies are not proven unchanged by this check; the new reviewer must inspect semantic suitability.

This supports explicit restart from a clean base after a failed group, without repeating implementation of a compatible successful unit. It does not resume a partly integrated root in place or reuse old approval/review authority. `restart-goal` can select candidate references from saved diagnostics into a new clean-baseline clone; those diagnostics do not grant authority. Reverification costs remain intentional.

## Parallel controller scheduling

Live default-provider units use separate trusted Node controller threads, so synchronous Git and verification in one unit cannot starve another unit's network-preflight event loop. These threads are not a permission boundary: Agent tools and candidate tests still use the existing OS sandbox. The parent waits for thread exit, rejects missing results and abnormal exits even after a result message, and checks all returned context identities before integration. The final reviewer remains fresh.

Custom host callback providers with real Agents currently require parallelism 1; they are never silently replaced with the GitHub adapter.

When a later group fails, the first group remains in Git, Delivery is refused, and restarting the partially integrated root is refused. An explicit new clean-baseline run can import prior unit outputs and redo all three unit reviews plus the whole-Goal review. The old root is preserved. Internal unit, import and integration workspaces use separate namespaces, so legal unit IDs cannot collide with host workspace names.

## Failed-call accounting

Failed unit controllers carry their newly produced diagnostic result into the Goal result, including calls, usage or null and actual stage events. A failure remains a rejected unit; diagnostic records never count as approval or successful review. Whole-Goal workflow failures retain their diagnostics too.  Missing unit diagnostics in older files stay missing, not zero, and parallel unit durations are not added to Goal wall time. Provider-wide Agent enumeration remains uncertified, so `allAgentTotalTokens` remains null.

## Multiple authorized Issues

`asc-v05 run-issues --snapshot external-owner-issue-request.json` selects from an owner-enumerated set; it does not discover or authorize arbitrary GitHub Issues. Input is `{schema:"asc-issues/v1", intent, parallelism, budget, issues}`. Each Issue has `id`, `dependsOn`, `readPaths`, optional integer `priority` (higher first), and its ordinary `request` for `run` or `run-goal`. Use a dedicated worktree and distinct delivery branch per Issue. The request file must be outside every candidate. The whole set shares the optional execution budget; per-Issue budgets are rejected instead of silently ignored.

The existing dependency compiler checks cycles and declared read/write conflicts within the same owner-declared GitHub repository. Required policy references also count as reads. These declarations do not prove absence of unknown semantic/API/DB dependencies. Specify those dependencies and retain their normal validation. Distinct ready Issues run up to the requested concurrency; an overlapping actual worktree waits instead of creating a global reservation. Invalid work locations and failed/approval-blocked Issues are recorded individually. Only their dependents are blocked; independent Issues continue. A new invocation recomputes work and never imports this result as review or completion authority.

This schedules existing development paths and provides separate Draft deliveries. Dependency ordering does **not** transfer code, merge PRs, or update another Issue's base. Code-dependent integration remains explicit owner work or an existing `run-goal` unit integration; the queue must not be described as complete automatic cross-Issue integration/replanning.

複数Issueの承認コマンドは、全候補worktreeとGit管理領域の外部に置く。親要求とGoal unitの承認コマンドを起動前・dispatch時に検査し、違反Issueとその依存先だけ停止する。候補の未作成ファイルやaliasも承認コードの出自として認めない。

## Optional Goal decomposition proposal

`asc-v05 goal-propose --snapshot <external-owner-request.json>` uses one read-only isolated
Agent when a complex Goal needs decomposition. It is optional: ordinary `run`
does not incur a planner call. The request supplies the same explicit `repo`,
`base`, `codexExecutable`, `model`, `contract` and optional `budget` fields.
`contractFiles` may map names to `{ "path": "relative/path" }`; the controller
computes their pins from the observed commit. The source must be clean.

The output is either `proposed` or `needs-owner`. A proposal contains a DAG of
user-value Work Units and the observed source/owner-contract binding. It grants
no authority, imports no receipts, changes no repository and performs no
Delivery. Unknown approvals and executable configuration from the model are
not propagated. Out-of-scope writes, invented contract pins and conflicting
units without dependencies are rejected. Snapshot changes are rejected.

The owner must adopt the proposal into the existing `run-goal` request, including
explicit unit verification contracts. Structural validation does not establish
semantic coverage of the original acceptance criteria; independent review must
still assess it. Automated adoption and cross-session continuation are not
provided by this command. Unit check selection from a Controller catalog is
available only through `run-adaptive` (see Owner-delegated decomposition).

## Owner-delegated decomposition

`asc-v05 run-adaptive --snapshot external-owner-request.json` composes proposal and Goal
execution when the owner explicitly supplies `decomposition.mode` as
`within-owner-contract`. Ordinary `run` does not start a planner.
`decomposition.unitChecks` contains `{paths, argvs}` rules covering every allowed
path. These are owner-supplied verification commands, not commands generated by
the model. Rules intersecting a unit's write paths become its additional checks;
the whole-Goal test command remains unchanged. By default each unit inherits
that test command, preserving existing requests. If it requires other units to
be complete, the owner may explicitly set `decomposition.unitTestArgv` to a
nonempty argv array for the unit baseline. The model cannot select or replace
this command. Selected per-path `unitChecks` still run in addition to that
baseline. After integration the original whole-Goal `testArgv` and
`riskTestArgv` run unchanged, followed by fresh whole-Goal review. No passing
unit check replaces this integration evidence. A failed check stops execution
rather than being relaxed.

When the owner omits `decomposition.unitChecks`, the planner selects each Unit's
checks instead of the owner writing them. The Controller builds a catalog from
the observed base: the contract `testArgv` (`contract-test`), each contract
`riskTestArgv` entry (`contract-risk-N`), and, when the basename of `testArgv[0]`
is `npm`, `pnpm` or `yarn`, the base `package.json` scripts whose names are
verification names (`test`, `lint`, `check`, `typecheck`, `types`, `verify`,
`quality`, or those followed by `:`, `.`, `_` or `-` and a suffix) as
`<testArgv[0]> run <name>`. A name with a part that suggests writing or
publishing (for example `fix`, `update`, `format`, `deploy`, `publish`,
`release`, `install`, `watch`) is excluded. Identical argv appear once. The catalog fixes
script names only; the script body comes from the candidate, and the package
manager also runs its `pre<name>`/`post<name>` scripts, all inside the normal
isolated verification. The excluded name parts are a heuristic, not a security
boundary; the boundary is that isolation, as for the owner's own test command.

The proposal returns `verification:{<unit id>:[catalog id,...]}`. Adoption
rebuilds the catalog from the base instead of trusting the proposal, and rejects
unknown ids, argv, duplicates, empty selections and unknown Units. Without an
owner `unitTestArgv`, the first selected check becomes the Unit `testArgv` and
the others its `riskTestArgv`; a Unit without a selection uses `contract-test`.
With an owner `unitTestArgv`, that command is the Unit `testArgv`, the selected
checks become its `riskTestArgv`, and a Unit without a selection adds none. If
the contract declares risks and no distinct check remains, the Unit `testArgv`
is repeated as its risk check.

Planner-selected checks are Unit-only. After integration the owner's
whole-Goal `testArgv` and `riskTestArgv` run unchanged, plus the owner
`unitTestArgv` when given; catalog selections are not added, so the final
verification commands do not depend on the model (the final criteria and
design still include Unit intents, as for any decomposition). A single-Unit Goal whose
Unit has a selected check that the Goal checks (and owner `unitTestArgv`) do
not already include does not use the combined single-Unit contract; it keeps
the separate Unit run and integration, so that check still runs once.
A too-narrow selection
delays detection but cannot pass the Goal. The result records
`unitVerification` per Unit with `source` `proposal`, `default` or `owner`.
Adoption marks the request `unitVerificationSource: "controller-catalog"`;
`runGoal` decides Unit-only checks from this mark, never from the request
shape, so owner-written `unitRequests` keep their obligations. Adoption also lists the Units with a
planner selection as `plannerSelectedUnits`. Only the Controller
sets these fields; do not write them by hand in a request or an edited
`.restart-request.json`.
`restart-goal` keeps the selection when reusing a proposal, passes the catalog
to replanning, and records `unitVerification` and `adoption` in its result. Which files a selected script exercises is not checked

by the Controller: no catalog entry says which files it exercises. The review of a Unit in
`plannerSelectedUnits` receives `unitAssignment.unitChecks` stating that the checks are
planner-selected, and also answers
`unitChecksSufficient`. A repair cannot change the checks, so a too-narrow selection is reported
there, not as a blocking finding. When the passing review answers `false`, the Unit's Controller
runs the owner whole-Goal `testArgv` (the `contract-test` default of an unselected Unit without an
owner `unitTestArgv`) and `riskTestArgv` on the reviewed Unit target before integration, with that Unit's approval, scope and isolation. The Unit
emits `unit-checks-fallback` and records a `verify-also` Controller event; if a check fails, the
Unit is blocked, is not integrated, and the Goal stops. A timeout, an unavailable Host or an output
limit keeps its own error. When the whole-Goal checks need every Unit, a Unit found too narrow
fails this fallback, as an unselected Unit fails its default `contract-test`.

The proposal can choose units and dependencies only within the original scope.
It cannot replace authority, assets, policy, risk requirements or Delivery.
Original Goal acceptance is verified after integration with a fresh reviewer.
Unresolved owner decisions stop before implementation. Proposal and execution
share a call/time admission budget, and the planner context cannot become an
implementation or review context. Reports include the proposal's observed usage
once; missing usage remains unknown. The `run-issues` worker also accepts this
explicit delegation without adding it to other Issues.

Verification failures provide bounded untrusted output excerpts to repair, rather than only hashes. Timeout/output-limit exceptions still stop without these excerpts.

## Interrupted Goal restart

`asc-v05 restart-goal --snapshot <external-owner-request.json>` accepts the original owner
request plus `restart: {directory, resultFile, budget?}` (absolute paths). The directory
must be new. Preparation preserves the partial source and creates an independent
clone at the original base. The saved result selects candidate Git bytes only;
it supplies no approvals, review receipts, commands, or Delivery authority.
Completed unit candidates undergo their current unit checks and fresh independent
review; unfinished units execute normally, followed by whole-Goal verification
and review. Read-input changes alone may retain untrusted candidate bytes when
the unit contract and write preimages still match. They never retain old test or
review authority: current tests and fresh review decide whether repair is needed.
Changed write preimages refuse import so newer destination edits are not overwritten.
Changed contracts require new implementation. High-risk units require fresh owner
approval before compatible candidate bytes may be imported. An adaptive restart
revalidates its saved proposal binding unless explicit delegated replanning creates
a new proposal under the current owner contract.

Approval commands are checked against both source and destination, including Git
metadata, before cloning. High-risk preparation grants no approval: execution
still requires fresh owner approval. A changed unit contract or write preimage
invalidates candidate import and falls back to fresh implementation under the
current contract. Invalid references, scope violations, stale proposal bindings,
or failed approval stop execution. Explicit `restart.replan: true` enables the bounded delegated
replanning described below; unrequested repeated replanning and cumulative cross-run
budget accounting are not provided. For a bounded original request, the owner must supply `restart.budget` with every previously bounded dimension (`maxAgentCalls` and/or `maxElapsedSeconds`). Copying the original request alone never renews its allowance. The explicit allowance applies to the new run; prior result usage cannot grant budget. This is not cumulative cross-session accounting. An originally unbounded request may remain unbounded. Failed
preparation leaves created files for inspection rather than resetting any source.

## Review assessment

The regular single fresh reviewer returns `verdict` and structured `findings`.
Each finding supplies location, triggering condition, evidence, impact, severity,
required action, considered counterevidence, verification status and whether it
blocks delivery. The controller rejects contradictory verdicts and nonblocking
P0/P1 findings. It records the assessment against the current target, contract
(including verification configuration) and reviewer context. Repair receives the
structured assessment; subsequent review observes the new target.

This is format/consistency validation, not proof that the finding is true or that
all defects were detected. The read-only reviewer cannot execute candidate code;
its verification status is `static-analysis` or `unverified-risk`. Neither is a
Host-confirmed reproduction. Existing Host test results remain separate evidence.
No additional reviewer is started merely to populate fields. Comparative review
precision, recall and severity calibration remain unverified.

Restart rejects malformed/duplicate saved unit entries, invalid explicitly supplied Goal plans, missing required proposals, and an already existing restart-request file before creating the clone. This avoids leaving a destination occupied by those input errors. The final exclusive write still refuses concurrent replacement; later candidate Git or adaptive adoption failures can retain a clone for inspection. This is not transactional rollback of every possible restart failure.

Dependent Issues require their declared upstream bytes in the downstream worktree.
If missing, only that Issue stops; independent siblings can finish. The owner may
integrate the verified upstream commit and explicitly update the downstream base,
then invoke the Issue Goal again. This does not import old review/CI receipts:
existing candidates get current verification and fresh review, while the missing

Final integration retains the parent's verification commands and adds distinct
Unit test and risk-test commands (for a delegation without owner `unitChecks`,
only the owner `unitTestArgv`; see Owner-delegated decomposition). They run against the integrated candidate and
again after any final repair, before whole-Goal review and Delivery. Earlier Unit
success does not authorize changed integrated bytes. Identical additional argv
are deduplicated; the parent's explicit checks are preserved. This adds no Agent,
but necessary final Unit checks add verification time.

The final contract also retains parent and Unit acceptance criteria and intents,
all declared risks, and required Unit designs. A Unit requiring design approval
must use the same effective approval command and trusted key set as the Goal;
different authorities require explicit owner replanning before any Agent starts.
Key-set ordering does not change authority. This does not support combining
approvals from separate owners. Child approval receipts never authorize final
repair or Delivery.

The composed final contract includes these commands, so its digest may differ
from the parent contract. An owner approval adapter receives that exact contract
and binding and must authorize it explicitly when approval is required. A
signature for the old parent contract is not reused. Owners whose adapters use
contract allowlists must include the composed final contract; refusal remains
fail-closed. Unit checks must remain meaningful for the integrated Goal; changing
an obsolete obligation requires an explicit owner contract/plan revision.

For multi-Unit work, the host passes the compiled assignment to implementation and review: current capability, other assigned capabilities, dependencies, scopes and integrated/pending state. A Unit review must not require explicitly pending work to be finished early. It still checks broken dependencies, shared invariants and contradictions. This context cannot authorize Delivery; final verification and fresh review assess the complete Goal without deferred obligations. No additional Agent is created for this information.

When a Goal has exactly one Unit with the same scope and execution policy, no
candidate import, no Unit-specific runner settings and no writable shared pins,
execution uses one combined contract directly in the target worktree. Parent
Intent remains unchanged; Unit Intent and criteria are added to the acceptance
criteria. Parent and Unit checks all remain required. The implementation and a
fresh independent review run once; no Unit review receipt is reused and no
integration copy creates a second HEAD. Different authority or policy retains
the existing Unit/integration path. Any required approval binds the combined
contract, not a previous parent signature. An empty candidate map, or a well-formed
reference whose Unit contract digest no longer matches, does not require the
separate Unit/integration path: no old bytes or Evidence are imported. Malformed
Git references still fail. A contract-matching candidate retains the existing
import, fresh validation and independent integration path.

A failed direct execution preserves its candidate commit in the target worktree
and diagnostic output; it does not reset the user's worktree. Delivery remains
blocked. Use the explicit restart/replan path for a new attempt; candidate
preservation is not permission to reuse old verification or review evidence.
Usage is recorded under the combined workflow once. Boundary tests cover both

Combined runs also record observed candidate commit/base and the original Unit
contract digest after failure. Explicit restart may pass those bytes through the
existing candidate importer; scope, write preimages and current contract are
checked again. Dirty or out-of-scope output is not recorded as a candidate.
Candidate data never transfers approval or review: restart currently uses fresh
Unit and whole-Goal verification/review. High-risk candidate import is deferred
until the current Unit obtains fresh owner design approval. The approved Controller
checks the current contract, scope and write preimages before importing bytes; it
then runs current verification and fresh review. No old approval is imported.
Missing or denied approval stops that Unit before import or Agent dispatch.
The independent whole-Goal approval and verification remain required. Review-only
API calls cannot import candidate bytes.

Failed multi-Unit work also records its candidate Git binding when the host can
observe clean, in-scope output. The failure remains a failure; restart imports
bytes only and reruns verification, bounded repair, and fresh review. Dirty or
out-of-scope output is not exported as a candidate. High-risk work retains the
fresh owner-approved execution rule.

### Delegated replanning on restart

An original adaptive request may explicitly set `restart.replan: true`. This
requires the existing `decomposition.mode: "within-owner-contract"` delegation;
explicit `goal`/`unitRequests` requests cannot opt into it. Preparation still
preserves the original source and creates a new clean-baseline clone. A single
fresh read-only planner receives bounded, untrusted prior Unit failure summaries
and, when structurally valid and at most 64 KiB, a field-projected prior plan.
It compares this advisory plan with the current owner contract, retaining unchanged
Unit IDs and acceptance wording only where still correct. Malformed or oversized
prior plans are omitted. It proposes a new decomposition under the original owner
contract. The old
proposal is not adopted or relabeled as fresh work.

The existing adoption checks preserve owner scope, verification commands, policy,
risk, approval and Delivery authority. Matching Unit IDs only select old candidate
Git objects; the existing import checks decide compatibility and every accepted
candidate receives current verification and fresh review. A changed ID or contract
requires new implementation. The planner and execution share the explicitly renewed
restart budget, and the planner context cannot serve as implementer or reviewer.
Clarification stops before implementation. This command does not automatically
retry replanning or renew budget after failure. It does not authorize new business
requirements or cross-Issue integration.

The advisory-plan hint is advisory only. It carries no approval, executable settings or verification receipt. Existing candidate import and fresh-review checks are unchanged.

## 既定制限の扱い

目的は要求からDraft PR・CI完了まで自走継続し、品質を保った総費用を減らすこと。既定の個別Agent期限、全体時間・起動回数の制限は設けない。利用者が指定した全体予算は引継ぎで更新・超過しない。未取得usageは欠測として残す。

### 中断後の実行中引継ぎ

信頼されたHostが旧実行の終了を保証し、`ASC_AGENT_TIMEOUT` または `ASC_CONTEXT_EXHAUSTED` と識別した実装中断は、許可範囲・リンク検査に合格し、開始時から内容が進み、以前の途中内容へ循環していなければ、途中ファイルを新snapshotへ引き継ぐ。元のsnapshotは再使用しない。新しいAgentが残作業を確認・完了し、実検証と独立レビューを経てDeliveryする。起動回数・全体時間・明示修正回数は引継ぎでリセットしない。権限拒否や不明なHost異常を期限切れへ読み替えない。終了を保証しないHost輸送timeout（`ASC_HOST_TRANSPORT_TIMEOUT`）は成果を保存して停止し、自動で次のAgentを並行起動しない。

`interruptedCandidate` は原作業場所に加え、コピーしたcheckpoint・内容fingerprint・削除pathを記録する。いずれも未検証の候補であり承認ではない。Context枯渇コードはHostが通知する契約であり、全ProviderのContext上限を自動検出できるとするものではない。Controller自体の異常終了後の自動再起動、任意の過去checkpointからの自動復旧は別の未提供機能。

レビューが同じ拒否済み内容へ循環した場合は、別Contextで元契約・現差分・過去指摘を再評価する。真の欠陥が残る場合はその候補の自動往復を停止し、候補と指摘を残す。根拠のない好み等で独立レビューがpassになった場合だけ通常のDelivery条件へ進む。これは指摘を強制的に消す権限ではない。異なる内容を永続的に生成する意味的な無進展を完全検知する保証ではない。

### snapshot Host検証の依存資産

ASC本体は直接実行できるmjsとして配布され、利用者にASC自身の開発依存やビルドを要求しない。同梱Codex Hostの不足は、利用先プロジェクトの検証で必要な依存資産を取り込めないことだった。

ownerがdigestを指定したruntime・依存資産を検証呼出し専用領域へコピーし、sandbox内で読取り専用にする。指定runtimeは検証子プロセスのPATH先頭に置く。既存sourceの上書き、権限領域との重複、外向きsymlink、pin不一致を拒否する。trackedな`.codex`・`.agents`は検証データとして保持し、Codexの起動場所を候補の外へ分離する。Agent実装経路の設定注入拒否は維持する。

未存在の別Issue worktreeへrealpathを要求せず、lexical境界と既存祖先から再構成した物理境界を保持する。依存物未指定時には不要な解決を行わない。正常siblingの継続とalias経由の資産重複拒否を保つ。
