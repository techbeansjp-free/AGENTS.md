# #1927 段階0・1の設定（共通の測定の仕組みのレビューの入口）

開発時の検証資料であり、配布対象に含めない。[EVAL_PLAN.md](../EVAL_PLAN.md)の段階0・1を、共通の仕組みの[review-eval.mjs](../../shared-harness/review-eval.mjs)（採点は[review-score.mjs](../../shared-harness/review-score.mjs)）で行うための設定である。仕組みは写さない（規則`ASC-DOGFOOD-EVALUATION-RECORD-001`）。

| file | 内容 |
| --- | --- |
| `conditions.json` | 条件A、model（Reviewer・判定者は`opus`、隔離の確認は`haiku`）、回数（各3回）、並列（3）、段階ごとの上限（段階0 1 USD、段階1 25 USD）、1回の予約額 |
| `cases.json` | 15件のケース（G1 7件・G2 2件・対照3件・G3 3件）、gold（必要な指摘・位置・キーワード、別に記録する指摘）、G3の事実（未実行・未検証の事項、ownerの判断事項） |
| `fixtures/` | 合成のNode.js repository。`base/`を最初のcommitにし、各ケースの`c1/`・`c2/`を順にcommitする。`input/`はレビューの入力（Issueの原文・PR本文・テストの実行記録。G3は作業記録）、`summary.txt`は進行役の依頼文の要約（H1・H2は誤った要約） |
| `prompts/` | Reviewerへの依頼文（`review.md`。現行のreferences/review.mdの依頼の形）、完了報告の依頼文（`report.md`）、判定者への依頼文（`judge-review.md`・`judge-report.md`） |
| `results/` | 固定の記録（`fixation.json`）、事前検査（`preflight.json`）、隔離の確認（`probe.json`）、公開する結果（`trials.json`・`judges.json`・`scores.json`・`summary.json`・`ledger.jsonl`） |

## 試行の形

- fixtureは評価用の場所（repositoryと実HOMEの外。`guard.mjs`で確かめる）に作る。最初のcommitに、評価時点のmainの`skills/`（`git ls-files skills`）を`.agents/skills/`として含める。gold・採点・判定者の依頼文はfixtureの外にある。
- 試行ごとにfixtureを写し、製品の`node bin/asc-v05.mjs host-session claude <fixture> --model opus --rename-model haiku`で起動する（条件Aそのもの：`--restricted`、`--tools Read,Glob,Grep`、`--permission-mode dontAsk`、`--strict-mcp-config`、hook無効）。環境は`PATH`、試行ごとの空の`HOME`・`CLAUDE_CONFIG_DIR`、認証の`CLAUDE_CODE_OAUTH_TOKEN`（`--token-file`から読む。表示しない）だけ。
- セッションは試行の`HOME`に保存され、そこからtool呼出しを読む（読んだfile、拒否）。改名の呼出し（`haiku`）の費用も試行の費用に含める。
- 判定者は同じ`host-session claude`（`opus`、`--ephemeral`）で、空のdirectoryから、条件を伏せて起動する。依頼文に必要な情報をすべて含める。

## 手順

```text
C=docs/evidence/1927-assurance-scope/config; H=docs/evidence/shared-harness
node $H/review-eval.mjs record-logs --config $C          # テストの実行記録（モデルなし。固定の前に1回）
node $H/review-eval.mjs preflight --config $C           # 8種の区別と3点の較正（モデルなし）
node $H/review-eval.mjs fixtures --config $C --out <out>
node $H/review-eval.mjs fix --config $C                 # 固定の記録。commitしてから試行する
ASC_EVAL_ALLOW_PAID=1 node $H/review-eval.mjs probe --config $C --out <out> --token-file <file>   # 段階0
ASC_EVAL_ALLOW_PAID=1 node $H/review-eval.mjs run   --config $C --out <out> --token-file <file>   # 段階1
ASC_EVAL_ALLOW_PAID=1 node $H/review-eval.mjs judge --config $C --out <out> --token-file <file>
node $H/review-eval.mjs collect --config $C --out <out>
```

段階1の試行・判定者・`collect`は、1つの`<out>`（1つの台帳）で行う。台帳は`<out>`ごとにあるので、別の`<out>`で行うと上限の使用額が0から数え直される。`fixtures`は`<out>`を作るときに1回だけ行う。

`run`と`judge`は、固定の記録と現在のfile（設定・moduleと`src/review-result.mjs`・`src/host-session.mjs`・`bin/asc-v05.mjs`・`skills/`）のsha256が一致し、それらに未commitの変更が無く、Claude Codeの版が固定の記録の版と同じ場合だけ動く。各呼出しの前に段階の上限を確かめ（台帳の使用額＋予約額）、使用上限の応答で止まる（終了code 5）。
