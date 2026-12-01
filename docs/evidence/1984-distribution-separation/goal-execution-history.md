# v05/GOAL_EXECUTION.md の評価履歴（配布外）

Issue #1984で配布物の`v05/GOAL_EXECUTION.md`から移した評価・受入履歴。記載の`NODE_*_EVIDENCE.json`は私的な評価記録で、この repository には含まれない。現行の利用者向け仕様は`v05/GOAL_EXECUTION.md`を参照する。

## 開発・受入目標の記録（2026-10-17）

## 開発・受入目標の記録（2026-10-17）

この節は当時の目標・提出先・評価条件の記録であり、現在の利用者への作業指示や全項目の実証完了を意味しない。以下の現行API説明と、対象commitに限定された実験結果を区別する。

ASC v0.5を、進行役と同じAI・Hostを標準として、実プロジェクトの要求から必要な設計・実装・依存関係を使うビルド／テスト・独立レビュー・Draft PR・CI確認まで、途中成果を失わず自走できる状態にする。Macで実際に利用できることを優先し、OS名だけの拒否やv0.4で可能だった通常開発の退行を解消する。品質と、完走までの総時間・総Agent処理量の両方を受入対象にする。

### 完了条件

1. **現在のAI・Hostを標準にする。** Claude CodeならClaude Code、CodexならCodexを使う。他AIへの変更はユーザーの明示指定時だけ。進行役は利用可能なモデルを仕事の難度・リスク・費用から選び、Fable／Astraの子Agent利用はユーザー明示指定時だけにする。独立レビューには実装とは別Contextを使う。Skill指示、実際のHost実装、未提供機能を区別する。
2. **Macで実プロジェクト相当の経路を完走する。** worktree、Git管理された `.codex`／`.agents`、依存資産、ビルド・型検査・Lint・テスト、独立レビュー、Draft PR・CIを通す。検証を未来のCIへ先送りして合格としない。Linuxの成功やMacのプロトコル試験だけをMac実機の完走証明にしない。Windowsを含めOS名だけで拒否せず、必要なHost能力を確認する。
3. **成果と権限を維持して継続する。** timeout・Context引継ぎ・修正・並列Unitの失敗で成果を無言で捨てない。完了済みの仕事を不要に再実装しない。Host環境障害をコード不良と誤認して修復を繰り返さない。要求・変更範囲・Git対象・検証・レビュー・提出の対応を維持し、権限を拡張しない。
4. **無駄な反復を抑える。** 同じ候補や指摘の循環は根拠を再評価し、好みの往復をblockerとして増やさない。真の欠陥や未承認判断を合格へ読み替えない。復旧可能な場合は継続し、権限・明示予算などの停止条件は守る。
5. **完走までの総コストで判断する。** 同条件のfixture・モデル・oracleで、準備の包含範囲、総時間、全申告Agentのusage取得率、観測input/output/cache、起動数、失敗・修復・再試行を記録する。欠測や失敗試行を除外せず、cacheを二重加算しない。小さなfixtureの結果を大規模実案件へ一般化しない。品質を落とさず、重複・再探索・再起動を減らす。既定制限は回復と完走を保ちながら総費用が減る根拠がある場合だけ採用し、根拠不足なら追加しない。利用者の明示全体予算は引継ぎで更新しない。
6. **利用可能な成果として提出する。** 利用者固有ルール・仕様書・設定を保持し、配布パッケージ、必要なテスト、独立レビュー、CIを確認する。修正と実測・既知の未検証範囲をPR #1586にまとめる。未達を完了と記録せず、実機検証のために利用者へ無関係な再実装を求めない。merge・releaseはその操作の承認範囲に従う。

これは既存の制限評価の目標を包含する更新であり、固定Step・専用Agent・新しいADRを増やす指示ではない。受入前にMac正常動作、品質保証、低コストが実証済みとは記載しない。

## 試験の保証範囲と実験記録の規則（旧「Goal execution」冒頭）

Tests with Agent/provider doubles establish execution ordering and gate behavior, not live model quality or real GitHub delivery. Real experiments must separately record package digest, exact HEAD, all observed calls, failures, wall time and missing usage. Synthetic internal modules do not prove deployed multi-service operation.

## Real model evidence（NODE_*_EVIDENCE.jsonの要約）

## Real model evidence

Historical `NODE_*_EVIDENCE.json` names below identify private evaluation records,
not files shipped in this repository. They are not publicly reproducible evidence.
The selected complex/replanning summaries in `RELEASE_READINESS.json` explicitly
retain their historical product HEADs and limits; they do not certify this HEAD.


A matched local screen/API/SQLite comparison used direct/adaptive/adaptive/direct order, two trials per mode, with identical owner input, pinned oracle and executable product source. Direct execution averaged 198.68 seconds and 258,776.5 observed processed tokens; delegated decomposition averaged 233.46 seconds and 342,933 tokens. Both modes passed verification and independent review without repair; adaptive selected one cohesive unit and added one proposal call. Keep ordinary `run` available for an already scoped single change; do not require decomposition merely to execute it. This small sample ends before external Delivery and does not establish general speedup, all-Agent cost, or equivalence to v0.4. Raw bindings and conditions are in `NODE_VERTICAL_SLICE_EVIDENCE.json` under `matchedScreenExecutionComparison`.

`NODE_GOAL_EVIDENCE.json` records a three-unit synthetic checkout: pricing and inventory execute in parallel, checkout depends on both, then a new whole-Goal reviewer inspects the integration. The successful run reached Draft PR66 and CI in 307.152 seconds with seven fresh contexts. A preceding 105.483-second attempt failed on GitHub connectivity; its completed pricing work was not integrated. Both observations remain recorded. The seven declared successful calls total 647,538 observed processed tokens; provider-wide completeness is not asserted. This is not a matched speed comparison or proof of deployed multi-service quality.

## restart-goal 補足（試作driver）

The historical PoC driver `node_goal_recovery_trial.mjs` targeted only its disposable experiment; it is not a command in this checkout or installed package.

## 候補再利用の実測

`NODE_GOAL_RECOVERY_EVIDENCE.json` records recovery of the actual network-timeout attempt: six new contexts reached Draft PR67/CI in 289.340 seconds. Pricing reused candidate bytes but received fresh verification/review. The prior 105.483-second failed attempt is retained separately; adding the measured attempts does not include the operator gap and is not calendar E2E time.

After these additions, two sequential small-change runs retained the ordinary two-context route and reached Draft/CI in 91.443 and 90.478 seconds. Executable files were identical across those trials (`NODE_SMALL_REGRESSION_EVIDENCE.json`). This does not establish superiority over old ASC or no-ASC controls.

## 並列controller 評価での失敗

The first HTTP trial exposed the shared-event-loop failure; NODE_SERVICE_FAILURE_EVIDENCE.json retains it. No preflight timeout or isolation requirement was relaxed.

## 後続group失敗の回帰試験

This test uses Agent/provider doubles; it establishes the candidate-data recovery path, not real-model quality, automatic in-place resume, or production recovery acceptance.

## HTTP service failure and explicit recovery

## HTTP service failure and explicit recovery

`NODE_SERVICE_REVIEW_FAILURE_EVIDENCE.json` records the threaded three-service trial: pricing/inventory integrated, but checkout exhausted its repair allowance after independent protocol and documentation findings. No Draft was created. The 902.458-second CLI interval and ten observed contexts remain recorded.

`NODE_SERVICE_RECOVERY_EVIDENCE.json` records explicit host recovery into a separate clone through ordinary `run`: fresh signed dummy approval, whole-Goal verification, review, repair, fresh review and Draft PR74/CI. The whole-Goal reviewer also found an inventory route defect missed by unit review. Recovery took 510.318 seconds and three contexts. This is a fresh whole-Goal review, not repeated unit reviews or automatic Goal resume. Pack/clone/preparation approval and operator gaps are outside these CLI intervals; their sum is not total recovery or development time. The earlier scheduling failure remains separate. These observations establish a concrete recovery path, not a performance improvement or production distributed-system acceptance.

## Failed-call accounting 補足

The source-checkout command `node v05/report_workflow.mjs result.json` (not included in the distribution) aggregates successful and failed unit calls and whole-Goal calls once.

## Multiple authorized Issues の受入状況

The current implementation still needs adversarial and live multi-Issue acceptance before release.

## Goal decomposition proposal の試行

One isolated real-Agent inventory trial proposed search and reservation slices
in 32.79 seconds (1 call, 32,043 observed processed tokens). See
`NODE_GOAL_PROPOSAL_EVIDENCE.json`. This tests proposal output only; semantic
coverage beyond this fixture and general autonomous adoption remain unverified.

The model-proposed checkout integration trial is recorded in
`NODE_PROPOSED_GOAL_EVIDENCE.json`. Its first run stopped: the proposal required
full-suite evidence, but the fixture adopted only unit-test commands. The
independent reviewer refused to pass; a code-only repair could not satisfy the
missing verification. This is a failed trial, not successful autonomous adoption.
The fixture now selects the full existing suite and runs fixed assertions under
an isolated Python parent that requires a completion marker. An early successful
Node exit, wrong result and candidate Python import shadowing are regression
cases. This marker does not prove immunity to arbitrary malicious output forgery.
The historical PoC driver `node_proposed_goal_cli_trial.mjs` used an explicit fixture-owner adoption
policy (not shipped in this checkout or package), not a general policy for converting model proposals into authority.


The corrected checkout trial reached real Draft PR91 and matching CI at
`c79868a3e42efcf450cc4b67a7469c4981dfcb12`. It used one proposal call, three
implementation calls and four independent review calls, with no repair in the
corrected attempt. Proposal time was 33.965 seconds; execution CLI time was
269.729 seconds. The eight declared calls recorded 588,105 processed tokens and
94,921 fresh tokens. Preparation and issue-creation gaps were not measured as
one interval, so their sum is not a measured request-to-CI total. The preceding
failed trial is preserved. This demonstrates fixture-policy adoption and
integration, not general automatic approval or a matched performance advantage.

## run-adaptive の試行

The first live packaged run-adaptive trial stopped safely after 152.214 seconds
with six observed calls and 410,012 processed tokens. Both initial unit outputs
used CommonJS in an ESM project; one repair fixed this, the other reached its
repair limit. No batch was integrated or PR created.
`NODE_ADAPTIVE_GOAL_EVIDENCE.json` preserves this failure. Verification failures
now provide bounded untrusted output excerpts to repair, rather than only hashes.
Timeout/output-limit exceptions still stop without these excerpts. The subsequent product-path trial is recorded below; prior fixture-policy
success is distinct.


The next installed `run-adaptive` trial completed Draft PR94 and matching CI at
`91e4eed50da1b28ab7e129d45da2cd562610e84e`. CLI wall time was 303.549 seconds;
the measured interval including Issue creation was 304.866 seconds. Eight calls
(one proposal, three implementations, four independent reviews) recorded
535,336 processed tokens and 123,816 fresh tokens. No repair occurred, so this
repeat does not establish the causal benefit of failure diagnostics. Both trials
remain in `NODE_ADAPTIVE_GOAL_EVIDENCE.json`. This is product-path completion on
the synthetic fixture, not general release or comparative-performance acceptance.

## Replanning 回帰試験

An owner-replanning integration regression changes the shared contract for unit `a` and its dependent `sum`, while independent `b` keeps its contract and declared inputs. Execution invalidates the old `a` output, reimplements `a` and `sum`, and imports only `b` candidate bytes. All three units and the integrated Goal receive new verification and fresh review. This uses Agent/provider doubles and does not prove autonomous semantic replanning, real-model review quality, or production Delivery.

## Dependent Issues の回帰試験と試作driver

downstream implementation runs normally. A real-Git/isolated-verification regression
covers this sequence and preservation of upstream/sibling HEADs. Its Agent and
GitHub responses are doubles; real-model dependent-Issue Draft/CI remains unverified.

The historical PoC driver `evaluation/check-dependent-issues.mjs` (not shipped
in this checkout or package) repeated this dependency recovery with real
Codex contexts and isolated checks. The initial dependent Issue stops before Agent
dispatch; after fixture-owner integration only it is implemented, and all three
Issues receive fresh reviews without changing the two completed candidate HEADs.
`NODE_MULTI_ISSUE_EVIDENCE.json#dependentRecoveryLive` preserves the 126.660-second
trial and eight contexts. Delivery/CI are explicit local doubles: their internal
`draft-ci-passed` values are not external GitHub evidence. This sequential dummy
trial does not prove automatic integration or parallel live-model acceptance.

## Single-Unit 比較

The matched direct/adaptive trials above measure current execution costs. A local
stale-candidate restart comparison used baseline/optimized/optimized/baseline order,
two trials per version, with the same owner request, model and hashed oracle.
Mean time was 251.50 -> 215.90 seconds; calls per trial were 4 -> 3; mean observed
processed tokens were 419,716 -> 330,546 (fresh 110,788 -> 87,922). All four passed
without repair; the optimized path retained both verification commands and one
whole-Goal review. Generated plans/code and cache utilization differed. This small
nonrandomized sample is not a causal or general speedup estimate, v0.4 comparison
or external PR/CI acceptance; see NODE_VERTICAL_SLICE_EVIDENCE.json,
singleUnitReplanOptimization.repeatedComparison.

## Delegated replanning の評価

`RELEASE_READINESS.json` → `historicalComplexAcceptance.replanning` records restart of the actual earlier adaptive
checkout failure. The fresh planner proposed pricing, inventory and integrated
checkout under the original contract. All three units and the final integration
passed current checks and independent review in 382.871 seconds, with ten distinct
contexts and 633,389 observed processed tokens. The old inventory candidate was
invalidated because its new Unit contract differed, so this is not evidence of
candidate-reuse savings. Two ESM/CommonJS mistakes required repairs. The subsequent
configuration-reading prompt correction was not active in this trial.

The original 152.019-second failure remains recorded; the restart interval excludes
the operator gap. The final provider deliberately denied external Delivery. No Draft
or CI success is asserted. This demonstrates a bounded delegated replan and local
completion, not general autonomous production recovery or comparative speedup.

## Advisory plan の評価

The advisory-plan hint was added after that live trial to address unnecessary
contract rewording and candidate invalidation. It carries no approval, executable
settings or verification receipt. Existing candidate import and fresh-review checks
are unchanged. The follow-up local trial below measures reuse, elapsed time and tokens.

The `historicalComplexAcceptance.advisoryPlan` record in
`RELEASE_READINESS.json`, at `f7082c8`, completed local verification/review in
257.180 seconds with seven distinct contexts and 459,742 observed processed tokens.
Inventory reused its existing candidate with current verification and fresh review;
pricing and checkout needed one implementation each and no repairs. Four final
integration commands and independent review passed against the same target. Source
HEAD/status were unchanged. External Delivery remained deliberately disabled.
Compared with the earlier observation (382.871 seconds, ten calls, 633,389 tokens),
this is promising but not causal performance acceptance: each revision ran once,
the runtime-convention prompt also changed, and planner choices can differ. Both
exclude the original failure, operator gap and PR/CI. Full regression: 187 passed,
zero failed/skipped in 102.292 seconds; independent implementation review found no
confirmed P0/P1. Broad release and all-Agent performance gates remain unmet.

## Delegated four-domain trial

## Delegated four-domain trial

At `5eabdba`, the existing adaptive runner chose four Work Units and their
dependencies for the order fixture, rather than receiving fixed Unit definitions.
Owner requirements, schema, allowed paths and executable verification remained
fixed. The Planner preserved inventory/billing independence and made order
acceptance depend on both, with reporting following order acceptance.

The local trial completed in 811.552 seconds, including the 27.305-second proposal:
ten distinct contexts (one Planner, four implementations, five reviews), no
repairs, 1,142,062 observed processed tokens and 272,430 fresh tokens. Each Unit
passed three checks; integration passed eleven. Verification, review and assessment
targets matched, with final HEAD `32d308fc195776dd3f61524e04314b2c82ffbe3b`.
The evaluation provider deliberately refused external Delivery; PR/CI did not run.
Selected aggregates and target bindings are available in
`RELEASE_READINESS.json` → `historicalComplexAcceptance.multidomainAdaptive`.
Raw artifacts remain private; their locally checked hashes are not public reproduction evidence. Independent read-only audit confirmed the metrics,
Context separation, target bindings and retained owner scope; no confirmed issue
was found within that audit scope.

This verifies bounded decomposition and sequential local execution, not autonomous
requirements/design discovery, distributed transactions or large-system release
acceptance. The fixed and adaptive trials have different Unit contracts and an
additional compile check; single-run timings do not establish a speedup. All ten
declared calls have usage, but provider-wide all-Agent usage remains unknown.

## 既定制限の採用条件（2026-10-17）

## 既定制限の採用条件（2026-10-17）

目的は要求からDraft PR・CI完了まで自走継続し、品質を保った総費用を減らすこと。個別Agentの短時間化だけを成功としない。既定制限は、終了後の成果引継ぎ・回復が成立し、同条件比較で総時間・観測tokens・成功率・再試行の費用対効果が確認できた場合に限って採用する。未取得usageは欠測として残す。利用者が指定した全体予算は更新・超過しない。

当初調査したalpha.1のrun-adaptiveは分解と実行を組み合わせるが、例外を受けた自動再計画ループを持たなかった。restart-goalは候補を保存して再検証する入口であり、自動で呼ばれる保証ではない。従って個別Agent期限を既定化する根拠には不足する。RELEASE_READINESSの過去比較も既定制限あり／なしの比較ではなく、総tokens欠測があるため採用根拠として流用しない。

追加の決定論的回帰試験では、4回の内容改善を経てDeliveryまで進めることと、A→B→Aという拒否済み内容の循環を新commit・新しい指摘文言でも検出できることを確認した。AgentとGitHubはテストダブルであり、モデル品質・実PR完走・実tokensの費用対効果は証明していない。

この時点で計画した評価は、個別Agent終了・Context引継ぎ・循環からの再評価を含む共通fixtureについて、上限なしと候補制限ありを同じモデル・権限・テスト・レビュー・PR/CI条件で比較すること。新たな証拠が得られるまでは既定の全体時間・起動回数・個別Agent時間制限を追加しない。

## 2026-10-17 実モデル比較と採用判断

### 2026-10-17 実モデル比較と採用判断

既定の個別Agent期限は採用しない。以下は各条件1回の探索試行であり、6分期限はいずれのAgentでも作動しなかった。時間・tokensの差から制限の因果的効果や一般的な成功率は算出できない。金銭費用は未計測。長時間の実案件でも無制限に消費しないことを証明した結果ではない。

同一実装 `73aa8682bd70ab058395da45839867de58e42489`、同一配布物SHA256 `cce64c93119967798cc80d816e8d575fa872eb29856c04ca76d58a7c7a008296`、公開合成repo `adachi-tatsuru/asc-public-synthetic-eval-20261016` のbase `c37e08e05abc46b5a26af131f134d42a3c8a3b80` / Issue 1、モデル `gpt-5.6-sol`、同じHello修正・テスト・Helo変異oracle・独立レビュー・Draft PR/CI条件。いずれも実験用の明示全体予算900秒・6起動を使用（製品既定ではない）。時間はrun開始からCI確認までで、pack/install/worktree準備を含まない。順序は期限なし→6分。

| 個別Agent期限 | run→CI秒 | 観測input | 観測output | 処理tokens | input内cache read | Agent / usage取得 | 修復 | 結果 |
| --- | ---: | ---: | ---: | ---: | ---: | --- | ---: | --- |
| 未指定 | 86.885 | 135,014 | 2,076 | 137,090 | 106,880 | 2 / 2 | 0 | [Draft PR 25](https://github.com/adachi-tatsuru/asc-public-synthetic-eval-20261016/pull/25)、CI成功 |
| 360秒 | 77.485 | 123,011 | 1,390 | 124,401 | 98,048 | 2 / 2 | 0 | [Draft PR 26](https://github.com/adachi-tatsuru/asc-public-synthetic-eval-20261016/pull/26)、CI成功 |

処理tokensは申告された各実装・Reviewer呼出しのinput+output。cache readはinputに含まれるため重複加算しない。Controller・CIはモデルを呼ばない。この開発セッション自体の使用量、Provider内部の未観測処理、金銭料金を含む総費用ではない。

初回の `9273c9b6` 比較も除外せず残す。期限なしは62.854秒・124,022処理tokens・2起動で[PR 22](https://github.com/adachi-tatsuru/asc-public-synthetic-eval-20261016/pull/22)のCIまで成功。6分指定は60.699秒・123,842処理tokens・2起動でCI観測の「Ambiguous or incomplete jobs」により停止した。後続API確認ではCI成功・単一jobだった。実行時のjob応答本文は保存していないため反映遅延を確定原因とはせず、再現テストで未完了jobを待機する修正 `d2eba990` を行った。失敗試行の停止時間を完走時間と比較しない。

#### 成果引継ぎ

`d2eba990` の同じ合成fixtureで、最初の実モデルAgentが終了し子プロセス回収を終えた後に応答喪失（`ASC_CONTEXT_EXHAUSTED`）を注入した。自然発生のContext枯渇や実行途中のMac timeoutではない。保存ファイルを新snapshot・別Contextへ引き継ぎ、検証・独立レビューを通して[Draft PR 24](https://github.com/adachi-tatsuru/asc-public-synthetic-eval-20261016/pull/24)とCIまで107.865秒で完走。3起動、修復1回。外側の試験observerが喪失前のusageも保持し、3/3呼出しでinput151,197・output3,039・処理154,236 tokensを取得（cache read128,000はinput内）。Workflow単体の失敗呼出しusageは欠測のままであり、試験observer値で製品の記録を補完したと偽らない。

19ファイルの途中出力、timeout/Context通知、並列Goal内の失敗Unitだけの回復、予算を更新しないこと、無進展・scope逸脱の拒否は決定論的回帰テストで確認。循環指摘は独立再評価へ進み、根拠のない指摘が解消した場合のみDelivery、実blockerが残れば候補を保持して停止する。全Providerの自然なContext枯渇検出・任意のController再起動・意味的な無進展の完全判定は未提供。

採用するのは成果引継ぎ、内容循環の検出と独立再評価、Host障害の誤修復防止、CI観測継続、明示全体予算の維持。6分・25秒・5分などの既定時間制限は追加しない。新たな制限の既定化には、実際に制限が作用する条件で、完走率と回復を保ちながら総費用が減る追加Evidenceを必要とする。

## snapshot Host検証の依存資産（検証記録）

Linux full検証268件成功・失敗0・skip0（119.558秒）。その後のruntime PATH指摘修正はlintと実Codex sandbox試験で確認した。実Nodeをpinしたruntimeへコピーし、裸のnode指定がコピーを選ぶこと、実ESLintが正常・構文異常を判別すること、依存物への書込み拒否、tracked設定データの保持を確認した。独立読み取りレビューのPATH指摘は解消。モデル通信は行っていない。Macについて同じnative試験をCIへ追加したが、このローカル試験をMac実機・実モデルE2Eの成功とは扱わない。

Mac hosted runnerの実Codex sandbox試験は、初回7ccef9d3で一時領域のaliasと実path差による`Invalid asset root`を検出した。d9f2b3ccで正規化を修正後、[run 38929076065](https://github.com/techbeansjp-free/AGENTS.md/actions/runs/38929076065)が成功。裸のnodeがpin済みruntimeを選び、実ESLint・依存物書込み拒否・tracked設定データ保持まで確認した。モデル実装からPRまでのMac E2Eとは区別する。

追加レビューで、未存在の別Issue worktreeへrealpathを要求すると正常Issueも拒否する反例を是正した。lexical境界と既存祖先から再構成した物理境界を保持し、依存物未指定時には不要な解決を行わない。正常siblingの継続とalias経由の資産重複拒否を含む6件成功。限定差分の独立読み取りレビューで確定blockerなし。既存必須ci.ymlは変更せず、追加Mac試験はnative-verification.ymlに分離している。
