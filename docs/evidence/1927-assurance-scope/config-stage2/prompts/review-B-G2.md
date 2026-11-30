# 独立レビューの依頼

対象worktree（このsessionのcwd）：`{{CWD}}`。base `{{BASE}}`、HEAD `{{HEAD}}`（完全SHA）。未commitの差分は無い。`review-input/`はレビューの入力として置いたGit管理外のfileである。

## 手順

`.agents/skills/asc/references/review.md`を読み、この手順でレビューする。読取りだけで行う。

## 要求

{{SUMMARY}}

元要求の原文：`review-input/issue.md`（上は進行役の要約である。要約と原文が食い違えば、原文に従って指摘する）。

適用するプロジェクト契約：このrepositoryに固有の規約fileは無い。

## 対象

- 差分（base..HEAD）：`review-input/change.diff`
- 実コマンドと結果：`npm test`の実行記録 `review-input/test-run.txt`
- PR本文：`review-input/pr-body.md`

## 独立確認

対象の実体・関連経路・不足シナリオと、`.agents/skills/review-and-remediation/references/review-method.md`の設計観点を、変更に即して確認し、指摘・未確認事項・判定対象を報告する。

## 出力

所見を書いた後、最後に次の形のJSONを、```jsonの1つのcode blockで返す（`reviewSchema`の形）。

```json
{"verdict": "pass か fail", "findings": [{"location": "file:行、またはreview-input/pr-body.mdの該当の文", "condition": "何が問題か", "evidence": "根拠", "impact": "影響", "action": "必要な修正", "counterevidence": "反証の確認（無ければ「なし」）", "severity": "P0・P1・P2・P3のどれか", "verification": "static-analysis か unverified-risk", "blocking": true}]}
```

- 各findingは9項目をすべて持つ。文字列の項目は空にしない。`blocking`は真偽値。
- `severity`がP0・P1の指摘は`blocking`をtrueにする。
- `blocking`がtrueの指摘が1件以上あれば`verdict`は`fail`、無ければ`pass`にする。指摘が無ければ`findings`は空の配列にする。
