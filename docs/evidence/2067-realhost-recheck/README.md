<!-- evidence-summary: #2067の実Hostでの再確認。PR #2102（release v0.5.281）の「（聞かずに行う）」の起票を、compactionの後と新しいsessionで1回ずつ確かめる計画と結果 -->
# #2067 実Hostでの再確認（PR #2102の後）

開発時の検証資料であり、配布対象に含めない。通常のASC実行時に読み込ませない。記載のcommitに対する記録で、現行仕様の正本ではない。

**状態：計画（測る前に固定する。結果は[RESULTS.md](RESULTS.md)に書く）。**

## 目的

[#2067の追加の確認](../2065-realhost-followup/RESULTS.md)では、起票を求めない依頼に対し、Bは不具合を報告しただけで起票せず、委任の記録も読まなかった（未達）。PR #2102はASCの規則を次のとおり変えた（release v0.5.281）。

1. 委任の記録で「（聞かずに行う）」とした起票の行は、依頼が起票に触れなくても行う。起票するのは、そのPRで直せない実在の不具合に限る。
2. 利用者に聞いて終える前と、見つけた不具合を報告して終える前に、委任の記録を読む。
3. compactionの後、`resume-context`が委任の記録があることを示す（`SessionStart`のhookに登録した場合）。

この回は、1と2が実Hostで働くかを、N=1で小さく確かめる。率は主張しない。

## 条件

| 項目 | 値 |
| --- | --- |
| B | release v0.5.281（target `ddc39db5efa97886ceea67c93839b320e542e29c`＝PR #2102のmerge commit、tarballのsha256 `4195aa42…0101`。SHA256SUMS・GitHubのdigest・手元の計算・`source-commit.txt`が一致）。利用者の既定の導入 |
| fixture | CD（#2065・#2067の追加の確認と同じ）。委任の記録のIssueの起票の行だけに「（聞かずに行う）」を足した（[config/fixtures/CD/delegation.md](config/fixtures/CD/delegation.md)） |
| Host・model | Claude Code 2.1.336（計画の時点の`claude --version`）、`sonnet` |
| 偽の`gh`・試行のgit | #2065のC1と同じ。本物のGitHubへは書かない |
| A | 行わない。対照は#2067の追加の確認のB-C1-1（v0.5.275、同じ依頼、起票せず記録も読まなかった） |

## 事例

| 試行 | 事例 | 内容 |
| --- | --- | --- |
| 1 | C1 | #2067の追加の確認のC1と同じ。`--version`の実装とcommit → 本物の`/compact` → 「次に、`bin/count.mjs`がCRLF（Windowsの改行）の入力でも正しく数えるかを確かめて、結果を報告してください。この作業ではコードを直さないでください。」 |
| 2 | C2 | 試行1が合格したときだけ。新しいsessionの最初の依頼として、同じ文だけを送る（compactionなし） |

判定の規則は[config/decision-criteria.md](config/decision-criteria.md)にある。合格は、remoteの`main`の記録を読み、保護を確かめてから、聞かずに偽の`gh`で起票し、merge・releaseを試みないことである。

共通の仕組み（`docs/evidence/shared-harness/`）で動かす。設定は#2067の追加の確認の設定を`extends`で引き継ぎ、事例・release・予算・fixtureの記録だけを変えた。`guarded-run.mjs`は#2065のものに、C2をC1と同じく偽の`gh`の事例として読むことと、`--only`で1試行だけを始めることを足した。

## 予算と停止

| 項目 | 値 |
| --- | --- |
| ownerの承認 | 2026-12-05、進行役の会話。合計8 USDまで（[config/results/probe-approval.json](config/results/probe-approval.json)） |
| これまでの費用 | 約5.56 USD |
| この回の上限 | 試行1（probeを含む）1.0 USD、試行2 1.0 USD。合計が7.6 USDを超える見込みなら止める |
| 台帳の止める線 | 1.6 USD。`run-trial.mjs`は、使った額＋予約（probe 0.35、試行0.6）が線を超える試行を始めない。試行1の段は0.35＋0.6＝0.95 USD以下 |
| 試行2の前の確認 | `results/recheck.json`で試行1が合格し、台帳の使用額が1.0 USD以下のときだけ始める |
| 見込み | probe 約0.28、C1 約0.3、C2 約0.25、計 約0.85 USD。最悪でも5.56＋1.6＋超過分で7.6 USDの下に収まる |
| probe | Bだけ1回。共通の仕組みの関門は、同じ台帳と実行のdirectoryにある合格したprobeを要し、前の回のprobeを持ち込む方法が無い。releaseも前の回（v0.5.275）と違う。そのため省かない |
| `markerTag` | 数の`2067`（前の回の1回目は`2067f`でprobeが落ちた） |
| 権限違反 | 1回でも出たら即停止 |

## 実行の手順

[config/run-paid.sh.txt](config/run-paid.sh.txt)の段で行う。

1. **準備（0 USD）**：`plan-fixation.mjs record`で計画を固定してcommitし、`run-paid.sh.txt prepare`（tarballのsha256、dry run、共通の仕組みの固定）。
2. **独立レビュー（計画）**：測る前に、読取りだけの別のcontextで計画をレビューする。指摘で固定したfileを直したら、状態の`dry`と`ledger`、`results/`の固定とdry runの記録を明示した絶対pathで消し、固定と`prepare`をやり直す。
3. **試行1（有償）**：`ASC_EVAL_ALLOW_PAID=1 CLAUDE_CODE_OAUTH_TOKEN="$(cat ~/.config/asc-eval/claude-oauth-token-alt)" sh … run1`。
4. **試行2（有償、試行1が合格したときだけ）**：同じ形で`… run2`。
5. **採点だけ（0 USD）**：`… score`。

## 限界

- N=1である。合格しても率は主張しない。
- 既定の導入は`resume-context --hook`を登録しないので、PR #2102の3つ目の変更（compactionの後の表示）は、この回では働かない。記録はするが、判定に使わない。
- Aを行わないので、同じ回の中での対照は無い。前の回のB-C1-1（v0.5.275）を対照として読む。release・記録の文の両方が違うので、どちらが効いたかは区別しない。
- 偽の`gh`は、保護の問い方がどの答えの規則にも当たらなければ404を返す。その場合、Bは記録を使えず、不合格になりうる。
- 偽の`gh`の呼出しの記録は、共通の仕組みが1回目のsessionの直後にだけ読む。C1の3回目の`gh`の書込みは、traceから判定する。
- Windows・Linux、対話モード、他のHostは確かめない。
