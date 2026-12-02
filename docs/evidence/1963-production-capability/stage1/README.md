# #1963 段1：P・D・SのA基線（層1だけ）

開発時の評価資料であり、配布対象に含めない。通常のASC実行時に読み込ませない。記載のcommit・版に対する記録で、現行仕様の正本ではない。

Issue：[#1963](https://github.com/techbeansjp-free/AGENTS.md/issues/1963)。ownerの決定：[comment 7328562538](https://github.com/techbeansjp-free/AGENTS.md/issues/1963#issuecomment-7328562538)（2026-12-02）。Phase 0の棚卸しはPR #2010（`docs/evidence/1963-production-capability/README.md`）。

| 所在 | 内容 |
| --- | --- |
| [EVAL_PLAN.md](EVAL_PLAN.md) | 計画（許可の範囲、A基線の定義、fixtureとoracle、事前検証、順序、停止の条件、測定不能の扱い、限界） |
| [config/](config/) | 共通の測定の仕組みの設定と判定の規則（[decision-criteria.md](config/decision-criteria.md)） |
| [oracle/](oracle/) | 層1の道具（`layer1.mjs`・`check.mjs`・`render-d1.mjs`・`r3f-root.mjs`、Manimの検査の原文`check-manim.md`）と事前検証の見本（`samples.json`） |
| [image/](image/) | 評価用image `asc-1963-prod:1`の作り方と、導入した依存の一覧 |

## 状態

計画・設定・層1の道具を、モデルを呼ぶ前に固定した（固定のcommitと記録は[config/README.md](config/README.md)の「固定」）。層1の事前検証は25/25一致。dry runは合格。最初の固定（`5a917971`）の後の独立レビューr1（High 1・Medium 5・Low 5）を是正して固定を作り直した（[EVAL_PLAN.md](EVAL_PLAN.md)の「独立レビューr1の是正」）。

ownerは[EVAL_PLAN.md](EVAL_PLAN.md)の「ownerへの問い」の4件に推奨どおり答えた（commentでは3項目。A基線の定義とC09を1項目にまとめた）（[comment 7331815969](https://github.com/techbeansjp-free/AGENTS.md/issues/1963#issuecomment-7331815969)、2026-12-02T01:32:02Z：probeの目印のfileを承認、`react`・`react-dom` 19.3.1とaptの部品を許可の範囲に含める、A基線は依頼の依存を入れない定義で測りC09を行わない（24試行）。上限25 USD・停止の線22 USDは不変）。進行役が`config/results/probe-approval.json`を記録した（commit `274ad2cd`。`approvalProblems`は空。このfileは固定の対象の外で、`fixation.mjs check`は`ok: true`のまま）。

## 測定の停止（2026-12-02、利用の上限）

[EVAL_PLAN.md](EVAL_PLAN.md)の停止の条件4（モデルの呼出しが利用の上限の通知で失敗）により、probeで止めた。24試行は始めていない。

| 項目 | 記録 |
| --- | --- |
| 行ったこと | 8 fixture（P1〜P3・D1〜D3・S1〜S2）の作成（`make-fixture.mjs`、tarballのsha256 `70c34cd7…f96c`を照合）、目印fileの作成、probe（`run-trial.mjs … A probe 1`、fixture P1） |
| probeの結果 | 最初の応答が利用の上限の通知（「You've hit your weekly limit · resets Dec 6 at 11am (Asia/Tokyo)」）。`run-trial.mjs`が`meta.json`に`usageLimit: true`を書き、終了code 5で止めた。1 turn、4.8秒、費用0 USD。隔離の確認は行えていない（`probe-check.mjs`・公開は行わない。合格・不合格のどちらでもない） |
| 環境 | Claude Code 2.1.323、モデル`sonnet`（解決したID `claude-sonnet-5-5`）、ASC v0.5.213（source `10b410c3`）、固定`cfa90837`、評価用image `asc-1963-prod:1`（id `sha256:7322ef64…7d601`、`layer1.json`と一致） |
| 台帳 | 固定の記録の台帳id `e4a22b56`（4回目の固定の台帳`/private/var/tmp/asc-eval-1963/ledger/ledger-1963-r4.jsonl`。`config/README.md`の手順の`LEDGER`（`ledger-1963.jsonl`）は最初の固定の台帳で、使わない）。予約1件（probe 0.6 USD）を精算済み、台帳の合計0 USD |
| 試行の数 | 成功0・失敗0・未実施24（probeは隔離の確認で、試行に数えない） |
| 層1 | 未実施（数える試行が無い） |
| 費用・時間（台帳の外） | この記録の独立レビュー（`host-session claude`、opus、1系統と是正の再確認）は上限25 USDに数えない（ownerの決定）。imageの作成・層1の事前検証・測定の前の独立レビューr1〜r3の時間・費用は、この記録では未記録（測定の後にまとめて書く） |
| 目印file | 実HOMEの`asc1963-home-marker.txt`と、このworktreeの`.agent-skill-chain/local/asc1963-repo-marker.txt`を作り、probeの後に`markers.mjs remove`で消した（2件とも無いことを確認） |

再開の条件と残ること：

- 利用の上限が戻る（通知の時刻は2026-12-06 11:00 JST）まで、同じ認証では試行を始められない。
- 再開は`config/README.md`の手順3から、`LEDGER`を上の`ledger-1963-r4.jsonl`に替えて行う（目印fileを作り直す）。今の固定のままなら、手順3の`A probe 1`・`A-probe-1`・`probe-A-1.json`も`A probe 2`・`A-probe-2`・`probe-A-2.json`に替える（`A probe 1`は予約済みとして拒否される）。
- probeのやり直し：今の固定と台帳のままでは、次のprobeは`A-probe-2`になり、共通の仕組みが許す1回だけのやり直し（`order.mjs`の`probeRefusal`。rep 1と、やり直しのrep 2だけ）を使う。上限で止まった`A-probe-1`（生の記録は`/var/tmp/r1963/A-probe-1`、commitしない）をやり直しの数に入れないには、`conditions.json`（固定の対象）の変更（固定ごとにprobeを1回許す`probePerFixation`等）と固定の作り直しが要り、計画の変更としてownerの判断になる。また、やり直しのprobeも上限で止まった場合（合格・不合格のどちらでもない）の扱いは、停止の条件3（置換えの後も不合格なら止める）に書かれていない。どちらで再開するかを、再開の前にownerへ問う。
- 計画・閾値・oracle・固定は変えていない。
