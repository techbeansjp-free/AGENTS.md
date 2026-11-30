# #1927 段階2の設定（B-G2・B-G3）

開発時の検証資料であり、配布対象に含めない。[EVAL_PLAN.md](../EVAL_PLAN.md)の「段階2の固定」を、共通の仕組みの[review-eval.mjs](../../shared-harness/review-eval.mjs)で行うための設定である。段階1の[config/](../config/README.md)を`conditions.json`の`extends`で引き継ぎ、cases.json・fixture・gold・判定者と完了報告の依頼文は写さない。

| file | 内容 |
| --- | --- |
| `conditions.json` | `extends: "../config"`、段階2、上限30 USD、Aの`skills/`のcommit（`skillsCommit`）、候補（`candidates`：ケース、加える文・置き場所・上限のbyte、依頼文）、G2の厳しい採点（`g2Strict`）、費用の比の上限（`tokenRatio`）、比べるAの結果（`baseline`） |
| `prompts/review-B-G2.md` | B-G2のReviewerへの依頼文。段階1の`review.md`に、元要求の原文の所在の1行を加えたもの |
| `results/` | 固定の記録（`fixation.json`）と、公開する結果（`trials.json`・`judges.json`・`scores.json`・`summary.json`・`ledger.jsonl`） |

## 手順

```text
C=docs/evidence/1927-assurance-scope/config-stage2; H=docs/evidence/shared-harness
node $H/review-eval.mjs fixtures --config $C --out <out>
node $H/review-eval.mjs fix --config $C                 # 固定の記録。commitしてから試行する
ASC_EVAL_ALLOW_PAID=1 node $H/review-eval.mjs run   --config $C --out <out> --token-file <file>
node $H/review-eval.mjs baseline --config $C --out <out> --from <段階1の<out>>   # AのG2の答え（手元）を取り込む。モデルなし
ASC_EVAL_ALLOW_PAID=1 node $H/review-eval.mjs judge --config $C --out <out> --token-file <file>
node $H/review-eval.mjs collect --config $C --out <out>
```

`baseline`は`run`の後・`judge`の前に、同じ`<out>`で行う（`collect`はAのG2の6試行がそろわなければ拒否する）。`scores.json`の`stage2.comparison`が候補ごとの判定（`compareStage2`）である。段階1の規則の値（`aggregate.decision`は出さない。`stage2.strict.aggregate.decision`・`stage2.baselineStrict.aggregate.decision`は、ケースの一部に段階1の規則を当てた値で出るが）は使わない。
