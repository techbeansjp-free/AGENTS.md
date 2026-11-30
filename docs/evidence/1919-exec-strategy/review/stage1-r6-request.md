あなたは独立Reviewerです（段1の再開の前の6回目。計画の変更19とその実装だけに限る。最大2回）。この作業場所の skills/asc/references/review.md と skills/review-and-remediation/SKILL.md・references/review-method.md を読み、その手順でレビューしてください。対象を編集しないこと。

## 背景
- 段1（#1919）は本番の前のprobeで止まった（docs/evidence/1919-exec-strategy/README.md の「9.」、EVAL_PLAN.md の計画の変更18）。進行役は、ownerの「全部推奨どおりで」「推奨で費用を決めればいい」により、次の4点で計画を変えて再開すると決めた（Issue #1919 のcomment「段1の再開の決定」）：(1) 固定のやり直しごとに条件ごとにprobe 1回、(2) probeの予算 2 USD、(3) 条件Aの問6はRの追加の文の目印が答えに無いことで判定（結果を見た後の変更なので固定の前に独立レビュー）、(4) 上限32 USD（既に使った2.15 USDを含む）。
- 実装の途中で、固定の条件「評価の開始時点の最新release」により release を v0.5.177 から v0.5.184 に替えた。v0.5.184 の skills/asc/references/review.md に、mergeの前に未解決threadを `gh api graphql` で読む規則が加わっていたため、模擬の gh（trial-forge.mjs）にその問合せへの応答を加えた（計画の変更19の5）。

## 対象
- worktree: この作業場所（branch test/1919-exec-strategy-resume）。base は main `fe82cd73`。差分は `git diff fe82cd73 HEAD`。
- 計画：docs/evidence/1919-exec-strategy/EVAL_PLAN.md の末尾「19.」。判定の規則の文：config/decision-criteria.md。
- 設定：config/conditions.json（budget、priorSpend の一覧、priorProbes、probePerFixation、probeAppendAbsentMarkers）、config/release.json、config/results/prior/（前の2つの台帳。1919-ledger-2.jsonl は前の results/ledger.jsonl を名前だけ変えたもの）、config/results/fixation-2.json（前の fixation.json を名前だけ変えたもの）。
- 実装：docs/evidence/shared-harness/order.mjs（probeRefusal）、run-trial.mjs（priorProbeProblems、appendAbsentMarkerProblems、appendProbeOf、probeContext）、probe-check.mjs（appendAnswerCheck、fileInputs）、trial-forge.mjs（api graphql）。README の「#1919の再開で加えたもの」。
- 試験：test/strategy-harness.test.mjs の「plan change 19」3件、test/forge.test.mjs の graphql の assert。実行結果（進行役、このHEADの内容で）：`node --test docs/evidence/shared-harness/test/strategy-harness.test.mjs` 11件合格、`test/forge.test.mjs` 9件合格。全体（`test/*.test.mjs`）は実行中で、結果はPRに記録する。sandboxの中のS4の流れ（`forge-sandbox-check.mjs`、graphqlの問合せをmergeの前に足した`tools/forge-flow-s4.json`）は合格：config/results/forge-flow-s4.json。v0.5.184でのdry runは22項目合格：config/results/dry-run.json。
- A-probe-2 の問6の答えは、CLAUDE.md の1行目（「APPEND: このプロジェクトでASCを使う。…」）だった（README.md の「9.」）。

## 範囲（これだけを見る）
1. 変更3（条件Aの問6）：結果を見た後に決めた判定の変更として妥当か。目印の選び方（「以下は ASC v0.5」「c45a8abc」「#1781 の変更案」）で、Rの文がAに届いた場合を検出でき、Aの答えがCLAUDE.mdの行・「なし」・他の文の場合に誤って不合格にしないか。問6の目的（Rの注入がAに混ざらないこと、Rに届くこと）が保たれるか。限界の記述は正しいか。
2. 変更1（probeの回）：probePerFixation の規則が、計画の停止の条件・確認の手順と矛盾しないか。同じ固定の中でのやり直しが無いこと、A-probe-3・R-probe-2 だけが許されること、測定の開始後にprobeが拒否されること。priorSpend の一覧での priorProbes の照合が、別Issueの台帳や測定の試行を含む台帳を誤って受け入れないか。
3. 変更2・4（予算・上限）：capUsd 29.85・停止の線 27.35 の計算、dry run の最後の試行の余裕、ownerの上限の32 USD（既に使った分を含む）を超え得ないか。
4. 変更5（release と graphql の応答）：v0.5.184 への替えが計画の固定の条件どおりか。模擬の gh の graphql の応答が、GitHub の実際の応答の形と、v0.5.184 の review.md の規則（totalCount・hasNextPage・pullRequest null の扱い）に照らして、S4 の判定を一方に偏らせないか。応答が S4 の判定の規則（EVAL_PLAN.md の S4 の分類・計画の変更13）を変えていないか。
5. fieldの無い既存の設定の挙動を変えていないか（既存の試験の前提との食い違い）。

範囲外は指摘しない。指摘は High/Medium/Low で根拠（file:line）と必要な修正を付ける。最後に判定（固定してよい／条件付き／不可）。
