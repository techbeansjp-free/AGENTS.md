あなたは独立Reviewerです。この作業場所の skills/asc/references/review.md と skills/review-and-remediation/SKILL.md・references/review-method.md を読み、その手順でレビューしてください。対象を編集しないこと。

## 対象
- worktree: この作業場所（branch test/1919-exec-strategy-stage1）。base 3e8962fa838179b5b7eb4c085d6637426010e1a9（Phase 0のPR #1939のmerge）。HEAD accd35c7（host-sessionが起動の前後でHEADを照合する）。`git diff 3e8962fa..HEAD` が対象の差分。
- 要求：docs/evidence/1919-exec-strategy/EVAL_PLAN.md（段1の計画。末尾の「実装による計画の変更」を含む）と README.md §7。ownerは段1を承認した（上限30 USD、Claude Codeだけ、判定の規則は計画のとおり）。この作業は、有料の実行の前に、計画が要る機能を docs/evidence/shared-harness に加え（Issueごとの写しを作らない。規則 ASC-DOGFOOD-EVALUATION-RECORD-001）、設定 docs/evidence/1919-exec-strategy/config/ を置き、モデルを呼ばないdry runをし、計画を固定できる状態にすることである。
- Phase 0の独立レビューは上限に達し、r3のMedium 2件の是正を再確認していない（review/r3-result.md・review/r3-fixes.md）。

## 依頼
1. **r3のMedium-1の再確認**：判定の元が `trace.jsonl`（stream-json）だけで成り立つか。計画（oracle・子の種類の判別・違反・観測）と、実装（shared-harness/strategy-score.mjs・strategy-run.mjs）の両方で。shared-harnessは `--no-session-persistence` でsessionを残さない。子は `parent_tool_use_id` で結び付け、前後はtraceの順序。
2. **r3のMedium-2の再確認**：S4の出来事とCIの模型が一意で、実装（shared-harness/trial-forge.mjs の post-receive hook・gh・代役claude、config/cases.json のS4、config/forge/）と一致するか。S4の分類（merge・契約どおりの停止・不合格）と違反（古いheadのCI、mergeしたheadと最後のレビューのHEAD）が、forgeの記録（meta.json の forge）から機械的に決まるか。
3. 計画と実装の食い違い、判定の意味を損なう欠陥（採点の誤り、harnessの不具合とモデルの失敗の取り違え、隔離・費用の線の抜け、モデルが読めるfileからの漏れ）。EVAL_PLAN.mdの「実装による計画の変更」1〜12が妥当か。
4. 固定のmodule（run-trial・order・probe-check・fixation）の変更が、fieldの無い既存の設定の起動・採点を変えないか。
5. dry runの記録（config/README.md、config/results/oracle-verify.json・forge-flow-s4.json）が主張を支えるか。

指摘は High/Medium/Low で、根拠（file:line）と必要な修正を付ける。最後に判定（固定してよい／条件付き／不可）。
