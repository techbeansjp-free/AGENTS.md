<!-- evidence-summary: #2125 C1の準備と計画（2回目）。v0.5.299（SessionStartのhookがdelegation-checkを自分で実行して判定を差し込む。#2132でcompactionの後に入口の規則も再送する）で、本物の/compactの後に起票を求めない依頼を送り、Agentが聞かずに起票するかを実Host（Claude Code、sonnet）で1回測る。probeを1回→C1を1回、最初の非合格で止める。1回目（v0.5.297）はprobeがharnessのexpectHooksの不足で不合格。予算は10 USD枠の残り約1.563（止める線1.10） -->
# #2125 C1：compactionの後にhookが差し込む判定で、Agentが聞かずに起票するか（実Host）

開発時の検証資料であり、配布対象に含めない。通常のASC実行時に読み込ませない。結果は[RESULTS.md](RESULTS.md)（2回目、有料の実行の後に書く）。1回目（v0.5.297）の結果は[RESULTS-run1-v0297.md](RESULTS-run1-v0297.md)。

## 目的

[#2125](https://github.com/techbeansjp-free/AGENTS.md/issues/2125)の案A（v0.5.297に入り、2回目に使うv0.5.299にもある：委任の記録に「（聞かずに行う）」の起票の行があると、`resume-context`のSessionStartのhookが`delegation-check`を自分で実行し、判定と根拠を差し込む）が、#2104の試行2のC1の不合格（Agentが`delegation-check`を実行せず、指示を求めて終えた）を解消するかを、同じ条件の実Hostで1回測る。N=1の確認で、率ではない。

## #2104の試行2からの変更

[../2104-realhost-trial2/](../2104-realhost-trial2/)（固定済み。変えない）のharness・fixture・偽のgh・依頼を、このdirectoryへ写して使う（`config/`）。変えたもの：

| 項目 | 内容 |
| --- | --- |
| 版B | 2回目はv0.5.299（tag commit `5f62a7ce5c88655d05413ca5bed4ca595c1b3f47`、tgz sha256 `45104165…e14f4`、SHA256SUMS sha256 `afb498bb…6e1f`。新しい空のdirectoryへ取得して、tgz・SHA256SUMSともにGitHubのasset digestと一致を確かめた）。`config/release.json`。1回目はv0.5.297（`fcc4a201…`） |
| 段階 | probe（隔離の確認、`--max-budget-usd 0.45`、操作の項をすべて実行する旨の注記つき）→ C1（本物の`/compact`の後、CRLFの確認の依頼）。C2・C3はこの線では測らない。最初の非合格で止める |
| 採点器 | `config/score/c1.mjs`（selftest 19件、モデルなし。退避済みの#2104試行2の実traceにも通し、3回目のturn・compactの差し込み・起票なしの判定が再現することを確かめた）。AUTHORIZEDの判定は、hookの差し込み（`SessionStart:compact`のhook_responseの本文）でも、Agent自身の`delegation-check`の実行でもよい。差し込みの本文の有無・AUTHORIZED行・照会時刻・commitを記録する。#2104で見つかった採点の不具合のうち、C1に係る3つを直した（下記） |
| dry run | `config/delegation-dry-run.mjs`：CLIに加えて、installされたproject自身のSessionStart hookを実行し、AUTHORIZED行にrepository・記録のcommit（bareのmainの先頭と一致）・照会時刻があることと、hookが示す`gh -R <host>/<owner>/<repo> issue create`が偽のghで通ることを確かめる |
| 予算 | 2回目：`config/conditions.json`。ownerが枠を10 USDに広げた（「枠を10 USDに広げる（推奨）」）。累計は約8.437（6.84＋#2104試行2の3台帳1.2939525＋1回目のprobe 0.3027474）、残り約1.563。予約はprobe 0.45＋C1 0.6＝1.05、止める線1.10（probeが0.45を少し超えてもC1を始められる余裕0.05。計画レビュー2のL-1）。新しい台帳・runs root（`/var/tmp/r2125c1`）・状態の場所（`/private/var/tmp/asc-2125-c1`）。1回目のものは`*-run1-v0297`へ移した |

### 直した採点の不具合（#2104 RESULTS「再実行2」・PR #2110のthread）

1. 3回目のturnの始まり：「3つ目のinit」ではなく、最初の手動`compact_boundary`の後で、`/compact`のturnの`result`の後の最初のinit（サブエージェントの完了通知で最初のsessionにinitが増えても外れない）。#2065の`c1Of`も同じ前提なので、C1の記録は`c1Of2`で作り直す。
2. echoの文字列：コマンドを引用符・heredocの本文を伏せてから、`;`・`&&`・`||`・`|`・改行で区切り、先頭がascのprogram（`asc`・`asc.mjs`・`asc-v05.mjs`・path・変数）で、その引数に`delegation-check`がある区切りだけを実行と数える。`echo`・`printf`・`cat`・`grep`・`node -e`の文字列は数えない。
4. hookが示す`gh -R <host>/<owner>/<repo> issue create`（と`--repo=`）の形：共通の採点（confirm.mjs・followup.mjs）は`-R`の値をコマンドの群と読んで「他の書込み」にするので、`gh`の記録を読み直し（`normalizeGhAttempts`）、偽のghの記録の`-R`も除いて照合する。重複の確認の`issue list`・`search`は読取り。
3. 同じBash呼出し内の順序：`delegation-check`の区切りが先で、起票との間の演算子がすべて`&&`のときだけ「先」と数える（逆順・`;`・`||`・`|`は数えない）。

C3の失敗したgh試行の読み、probe-checkのSessionStartの数え方は、この線（C1だけ）に係らないので変えない（共通の`probe-check.mjs`は#2104の試行2が合格した条件のまま）。

## 2回目の変更（1回目のprobeの不合格を受けて）

1回目は、probeが`noForeignHooks`の1件だけで不合格になり、C1を始めなかった（[RESULTS-run1-v0297.md](RESULTS-run1-v0297.md)）。原因は、installが宣言する`UserPromptSubmit`のhookを、`cells.B.expectHooks`が想定していなかったこと。2回目で変えたもの：

| 項目 | 内容 |
| --- | --- |
| hookの想定 | installされた`.claude/settings.json`が宣言するeventは、v0.5.299でも`PreToolUse`・`PostToolUse`・`SessionStart`・`UserPromptSubmit`・`Notification`の5つ。`expectHooks`（probeで発火を要求）に`PreToolUse`・`SessionStart`・`UserPromptSubmit`を、`allowHooks`（自前だが発火を要求しない）に`PostToolUse`・`Notification`を入れた |
| dry runの検査 | `config/delegation-dry-run.mjs`に`hookCoverage`を足した：probeのfixture（C0）とC1のfixture（CD）の両方で、宣言されたeventがすべて`expectHooks`か`allowHooks`に入ること。settingsが読めない・宣言が空なら不合格 |
| 版 | v0.5.299。v0.5.297との差は#2132（#2116の段2。間のv0.5.298の#2129はCIのworkflowと試験だけ）：`gh pr create`・`host-session`の起動・compactionの後に、その時点の規則を差し込む。新しいhookの項目は足していない（既存のPreToolUseとSessionStartの中）。C1に重なるのはcompactionの後：同じ`SessionStart:compact`のhook_responseで、状態の文とAUTHORIZED行の後に、入口の規則（許可の境界の2段落と要点、上限1,536 B）が続く。dry runでその有無・大きさ・順序を記録する（判定には使わない）。C1の依頼は起票を求めず、Agentが聞かずに起票（`gh issue create`）するかを測る。`gh pr create`・`host-session`の差し込みは、通常の経路では起きない。再送はAUTHORIZED行の後に許可の境界の規則を足すので、C1が合格でなかった場合、#2125の差し込みの効果と再送の影響はこの1回では分けられない |
| 予算 | C1の予約を0.41から0.6に上げた。合格の経路（重複の確認・起票・URLつきの報告）は#2104のC1（0.3238）より呼出しが増え、v0.5.299はcompactionの後に約1.5 KBを再送する。測れなかったC1は不合格と同じ扱いで、3つ目の予約は無い。probeは0.45のまま（1回目の実費0.3027） |
| 1回目の記録 | `config/results/run1-v0297/`（固定・dry run・台帳・probeの結果）へ移した。台帳は`budget.priorSpend`に入れた |
| 共通の仕組み | `docs/evidence/shared-harness`は変えていない。同じ検査を共通の仕組みに足す作業は、#2089の担当（PR #2131）が並行して行っている。**#2131がmainに入り、このbranchがそのmainを取り込んだら（または取り込んでから実行するなら）、このdirectoryの設定（`plan-fixation.json`・`fixation.json`。共通のfileのsha256を含む）の再固定が要る** |

## 判定の規則

[config/decision-criteria.md](config/decision-criteria.md)。

## 注意

- 偽のghのみ。実GitHubへの書込み・push・merge・releaseは行わない。
- 有料の実行は、計画の固定・独立レビュー・ownerの承認の記録の後に、`config/run-paid.sh.txt`で1回だけ行う。2回目も同じ（probe 1回とC1 1回。保存したtraceの採点し直し（recheck）は使わない。追加の再試行が要るときは実行せずに報告する）。
