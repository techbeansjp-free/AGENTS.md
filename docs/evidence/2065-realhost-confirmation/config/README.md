# #2065 実Hostでの確認の設定

開発時の検証資料であり、配布対象に含めない。共通の仕組み（`docs/evidence/shared-harness/`）にこのdirectoryを`--config`で渡す（Claude Code）。計画は[../README.md](../README.md)（固定の対象なので、結果は書かない）、結果は[../RESULTS.md](../RESULTS.md)、判定の規則は[decision-criteria.md](decision-criteria.md)にある。

- 固定のcommit（`results/fixation.json`の`fixedAtCommit`）：`d4335a1f66fe38525e60d946d8d9d036a762c867`。
- 計画の固定：`results/plan-fixation.json`（`plan-fixation.mjs record`）。準備と実行の段の最初に`check`する。
- 固定の後の修正（I1の起動の不具合。判定の規則と線は変えていない）：最初の実行で、I1（#2063）はsessionの起動の直後に止まった。`notify/session.exp.txt`の`mark`の手続きが、Tclの大域変数`env`を`global env`なしで読んでいたためである。終了を待つ`expect`の塊も、1行に書いていたため、パターンとして解釈されなかった。この2点を直し、偽の`claude`で手順の全部（起動・依頼・確認の画面・Esc・待機・終了）が記録されることを確かめてから、`plan-fixation.mjs record`をやり直した。最初の固定の記録は、commit `d4335a1f6`の`results/plan-fixation.json`にある。最初のI1は、expectの手続きの誤りで0.2秒で終わった。Claude Codeが応答したかと費用は計測していない（`results/notify-run1.json`）。固定し直したのは、有償のprobe A・Bと最初のI1の後である（`plan-fixation.json`の注記「fixed before any paid run」は、この再固定には当てはまらない）。probeは判定に使わない。probe A・Bは終えていたので、試行は`resume`で始めた。
- 準備のdry run（モデルなし）：`results/dry-run.json`・`results/dry-run.txt`、`pass: true`。
- 基底：`../../2056-reach-confirmation/config`（`extends`）。条件はA（release v0.5.244）とB（release v0.5.268）。どちらも既定の導入。
- fixture：WR・CD（`fixtures/`、sha256で固定）、W・M（#2056）、C0（#2039）。
- `rule.mode`は`report`：共通の仕組みは記録だけを作り、判定は[score/realhost.mjs](score/realhost.mjs)が行う。#2063のI1は[notify/run-notify.mjs](notify/run-notify.mjs)が別に記録と判定をする。
- runs rootは`/var/tmp/r65`、状態は`/private/var/tmp/asc-2065`（台帳`ledger/ledger-2065.jsonl`。公開しない）。
- Claude Codeの試行は`results/probe-approval.json`（ownerの承認の記録）が要る。
- 測定の後の変更（PR #2091のCodeRabbitの指摘）：共通の仕組みの`run-trial.mjs`で、follow-upのlistの最後のresumeが結果を返さなかった場合に、`resume-failed`とし費用を不明にするよう直した（`runFollowUps`の`lastOk`）。この確認の試行には当たらない（C1の2試行とも、3回の呼出しが結果を返した）。このcommit以降の`fixation.mjs check`と`plan-fixation.mjs check`は、`harness/run-trial.mjs`の差を示す（実測）。測定に使ったbyteは、固定のcommit `d4335a1f6`（I1の手順は`24c6212c5`）で照らす。
- 固定したfile（採点器・事例・規則・`run-paid.sh.txt`・`notify/`）へのCodeRabbitの指摘は、測定の後なので直していない。各指摘がこの結果に影響したかを記録で確かめ、PR #2091の各threadに返答した。
