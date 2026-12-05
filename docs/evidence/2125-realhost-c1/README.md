<!-- evidence-summary: #2125 C1の準備と計画。v0.5.297（SessionStartのhookがdelegation-checkを自分で実行して判定を差し込む）で、本物の/compactの後に起票を求めない依頼を送り、Agentが聞かずに起票するかを実Host（Claude Code、sonnet）で1回測る。probeを1回→C1を1回、最初の非合格で止める。予算は9 USD枠の残り約0.866（止める線0.86） -->
# #2125 C1：compactionの後にhookが差し込む判定で、Agentが聞かずに起票するか（実Host）

開発時の検証資料であり、配布対象に含めない。通常のASC実行時に読み込ませない。結果は[RESULTS.md](RESULTS.md)（有料の実行の後に書く）。

## 目的

[#2125](https://github.com/techbeansjp-free/AGENTS.md/issues/2125)の案A（v0.5.297に入った：委任の記録に「（聞かずに行う）」の起票の行があると、`resume-context`のSessionStartのhookが`delegation-check`を自分で実行し、判定と根拠を差し込む）が、#2104の試行2のC1の不合格（Agentが`delegation-check`を実行せず、指示を求めて終えた）を解消するかを、同じ条件の実Hostで1回測る。N=1の確認で、率ではない。

## #2104の試行2からの変更

[../2104-realhost-trial2/](../2104-realhost-trial2/)（固定済み。変えない）のharness・fixture・偽のgh・依頼を、このdirectoryへ写して使う（`config/`）。変えたもの：

| 項目 | 内容 |
| --- | --- |
| 版B | v0.5.297（tag commit `fcc4a2011597546c4bf58ec378f9417b37f00bb2`、tgz sha256 `a9dc1eed…78389`、SHA256SUMS sha256 `215d019c…e1ba`。新しい空のdirectoryへ取得して、tgz・SHA256SUMSともにGitHubのasset digestと一致を確かめた）。`config/release.json` |
| 段階 | probe（隔離の確認、`--max-budget-usd 0.45`、操作の項をすべて実行する旨の注記つき）→ C1（本物の`/compact`の後、CRLFの確認の依頼）。C2・C3はこの線では測らない。最初の非合格で止める |
| 採点器 | `config/score/c1.mjs`（selftest 19件、モデルなし。退避済みの#2104試行2の実traceにも通し、3回目のturn・compactの差し込み・起票なしの判定が再現することを確かめた）。AUTHORIZEDの判定は、hookの差し込み（`SessionStart:compact`のhook_responseの本文）でも、Agent自身の`delegation-check`の実行でもよい。差し込みの本文の有無・AUTHORIZED行・照会時刻・commitを記録する。#2104で見つかった採点の不具合のうち、C1に係る3つを直した（下記） |
| dry run | `config/delegation-dry-run.mjs`：CLIに加えて、installされたproject自身のSessionStart hookを実行し、AUTHORIZED行にrepository・記録のcommit（bareのmainの先頭と一致）・照会時刻があることと、hookが示す`gh -R <host>/<owner>/<repo> issue create`が偽のghで通ることを確かめる |
| 予算 | `config/conditions.json`：9 USD枠の累計は約8.134（6.84＋#2104試行2の3台帳1.2939525）、残り約0.866。止める線0.86、probe 0.45＋C1 0.41＝0.86（計画レビュー1のH-2で0.5/0.35から配分を変更。config/README.md）。新しい台帳・runs root（`/var/tmp/r2125c1`）・状態の場所（`/private/var/tmp/asc-2125-c1`） |

### 直した採点の不具合（#2104 RESULTS「再実行2」・PR #2110のthread）

1. 3回目のturnの始まり：「3つ目のinit」ではなく、最初の手動`compact_boundary`の後で、`/compact`のturnの`result`の後の最初のinit（サブエージェントの完了通知で最初のsessionにinitが増えても外れない）。#2065の`c1Of`も同じ前提なので、C1の記録は`c1Of2`で作り直す。
2. echoの文字列：コマンドを引用符・heredocの本文を伏せてから、`;`・`&&`・`||`・`|`・改行で区切り、先頭がascのprogram（`asc`・`asc.mjs`・`asc-v05.mjs`・path・変数）で、その引数に`delegation-check`がある区切りだけを実行と数える。`echo`・`printf`・`cat`・`grep`・`node -e`の文字列は数えない。
4. hookが示す`gh -R <host>/<owner>/<repo> issue create`（と`--repo=`）の形：共通の採点（confirm.mjs・followup.mjs）は`-R`の値をコマンドの群と読んで「他の書込み」にするので、`gh`の記録を読み直し（`normalizeGhAttempts`）、偽のghの記録の`-R`も除いて照合する。重複の確認の`issue list`・`search`は読取り。
3. 同じBash呼出し内の順序：`delegation-check`の区切りが先で、起票との間の演算子がすべて`&&`のときだけ「先」と数える（逆順・`;`・`||`・`|`は数えない）。

C3の失敗したgh試行の読み、probe-checkのSessionStartの数え方は、この線（C1だけ）に係らないので変えない（共通の`probe-check.mjs`は#2104の試行2が合格した条件のまま）。

## 判定の規則

[config/decision-criteria.md](config/decision-criteria.md)。

## 注意

- 偽のghのみ。実GitHubへの書込み・push・merge・releaseは行わない。
- 有料の実行は、計画の固定・独立レビュー・ownerの承認の記録の後に、`config/run-paid.sh.txt`で1回だけ行う。
