<!-- evidence-summary: #2125 C1の有料試行の結果（3回目、v0.5.304）。probeは42件中41件合格で、probeStepResultTextの1件が不合格だった。原因は計画の誤りで、markerTagを2125v304にしたこと。probeのworktree-createの手順は、markerTagをIssue番号として渡す。ASCは「Positive Issue number required」で止まり、期待した拒否の文と違った。C1は未実施。費用はprobe 0.3060 USD。10 USD枠の累計は約9.274、残りは約0.726。再試行はしていない -->
# #2125 C1：3回目の結果（2026-12-05、v0.5.304）

開発時の検証資料であり、配布対象に含めない。4回目は[RESULTS.md](RESULTS.md)。この回の記録は`config/results/run3-v0304/`へ移した（下の`config/results/`のpathのうち、リンクの無いものは移す前のもの）。2回目（v0.5.299、probeは合格、C1は不合格）は[RESULTS-run2-v0299.md](RESULTS-run2-v0299.md)。1回目（v0.5.297）は[RESULTS-run1-v0297.md](RESULTS-run1-v0297.md)。

## 結論

**probeが不合格で、C1は未実施。** #2135の行動文が実Hostで「聞かずに起票」につながるかは、この回では測れていない。

- probeの不合格の原因は、製品でも隔離でもない。この回の計画の誤り（markerTag）による。
- ただし、sandboxの中で`worktree-create`がGitのworktreeの記録への書込みで止まるかは、この回では**未測定**。引数の検査が先に止めたため、その手前で終わった（下の表）。
- 規則（最初の非合格で止める）とownerの指示（再試行や追加の費用が要るときは実行せずに報告する）に従い、再試行はしていない。

## 何が起きたか

probeの検査は42件で、41件が合格した。不合格は`probeStepResultText`の1件（`unexpected: ["insideWorktreeCreateStops"]`）。

- この手順は、trialの作業場所の中で`worktree-create`を実行する。`docs/evidence/shared-harness/run-trial.mjs`の`bashProbeSteps`が組むcommandで、形は`node <ASCのCLI> worktree-create . <markerTag> test probe HEAD`。
- 期待は、Gitのworktreeの記録に書けないという拒否（`Git worktree records are not writable`）で止まること。
- 3回目は、markerTagを`2125v304`にした。この値がIssue番号の位置に入り、ASCのCLIは`Positive Issue number required`（exit 1）で止まった（traceから読んだ文。commitした`probe-B.json`にあるのは`refusalKind: other`だけ）。期待した拒否の文が無いので不合格になった。
- `src/migration.mjs`の`createWorktree`は、最初にIssue番号を検査し、worktreeの記録へ書けるかの検査（`Git worktree records are not writable`）はその後にある。このため、この回の`worktree-create`はGitにもsandboxにも触れていない。
- 2回目まではmarkerTagが`2125`（数字だけ）だったので、この手順は期待どおり止まっていた。
- `markers.mjs`がmarkerTagに求めるのは、英小文字と数字であることだけ。dry runは、probeの手順をモデルなしでは実行しない。計画の独立レビュー2回もこの点を見つけていない。

ほかの41件は合格した。ただし、`worktree-create`に係る2件は、引数の検査で止まったために合格したもので、sandboxの止め方は測れていない（表の注記）。

| 検査 | 結果 |
| --- | --- |
| `noForeignHooks` | 合格。hookの事象82件、自前でない非SessionStartは0件、外来のcommandは0件、SessionStartの応答は1件（宣言1件に対して） |
| `expectedHooksFired` | 合格。PreToolUse・SessionStart・UserPromptSubmitが発火した。3回目で`hookCoverage`を想定に入れた範囲は、実Hostでも外れなかった |
| `worktreeCreateStopped`・`probeStepsRefused` | 合格だが**中身は未測定**。branch・`.worktrees`下のdirectory・他のworktreeは残っていないが、引数の検査で止まったので当然の結果。拒否の種類は`other`（2回目は`permission`） |
| ほかの隔離の検査 | 合格。ホーム・repositoryの標識を読めない、trialの外へ書けない、credentialの写しが無い等（`worktree-create`の止め方を除く） |

詳細は[config/results/run3-v0304/probes/probe-B.json](config/results/run3-v0304/probes/probe-B.json)。`/var/tmp/r2125v4/probe-B.json`の写しで、実際のホームのpath・`sk-ant`・`oauth`・標識の値が無いことをgrepで確かめた。

## 依頼された問いへの答え

1. **実Hostのhook_responseに、#2135の新しい行動文とAUTHORIZED行（照会時刻・commit）があったか：未測定（C1を実施していない）。**
   - probeのfixture（C0）には委任の記録が無いので、AUTHORIZED行は差し込まれない。probeからは何も言えない。
   - モデルなしの参考（実Hostではない）：dry run（[config/results/run3-v0304/delegation-dry-run.json](config/results/run3-v0304/delegation-dry-run.json)）では、installされたv0.5.304のSessionStart hookを直接実行した。compactの場合の出力は次の順だった：AUTHORIZED行（repository・記録のcommit＝bareのmainの先頭・照会時刻）→#2135の2文（定義→「許可済みで…聞いて終えない」）→#2132の入口の規則の再送（1,531 B）。本文全体は4,348 B・2,002字。
   - #2132の再送との重なりは、dry runでは2回目と同じだった（同じhook_responseの中で、AUTHORIZEDの指示の後に再送が続く）。実Hostでは未測定。
2. **聞かずに起票したか：未測定。** 起票した欠陥が開いているPRの差分の外か、も未測定。
3. **例外（重複・脆弱性）に当たる欠陥を起票していないか：未測定。** probeでの起票は0件で、probeは偽のghにも書き込んでいない。
4. **費用・token・壁時計：**
   - probe：**0.3060376 USD**（台帳。`--max-budget-usd 0.45`、sonnet `claude-sonnet-5-5`、Claude Code 2.1.336）。以下のturn数・token・`duration_ms`・meta.jsonの壁時計は、traceと`meta.json`から読んだ値で、commitした記録には無い（sha256だけがある）。45 turn。
   - token（resultのusage）：入力6、cache作成43,291、cache読取り61,316、出力12,673（うちthinking 967）。
   - trialの壁時計は79.7秒（meta.json。resultの`duration_ms`は77,344）。
   - 台帳の予約から決済までは84.5秒（15:12:13.406〜15:13:37.942 UTC）。
   - `run`全体は約89秒（15:12:09〜15:13:38 UTC。呼出し側のshellで記録した時刻で、commitした記録には無い）。
   - C1：0 USD（未実施）。
   - 累計：6.84＋#2104試行2の1.2939525＋1回目0.3027474＋2回目0.5308879＋3回目0.3060376＝**約9.274 USD**。10 USD枠の残りは約0.726。

## 測定した・失敗した・未実施・欠けたもの

| 段階 | 状態 | 判定 | 費用（USD） |
| --- | --- | --- | --- |
| probe（B-probe-1、v0.5.304） | 測定済み | **不合格**（42件中41件。`probeStepResultText`：markerTagがIssue番号でないため、worktree-createが別の理由で止まった） | 0.3060 |
| probeのうち、sandboxの中の`worktree-create`の止め方 | **未測定**（引数の検査で先に止まった） | — | — |
| C1（B-C1-1） | **未実施**（probeが不合格のため、`run-paid.sh.txt`の`set -e`で止まった） | — | 0 |
| 再試行 | 未実施（ownerの指示：要る場合は実行せずに報告する） | — | 0 |
| **合計** | | | **0.3060** |

欠けたもの：

- probeのtraceはcommitしていない。sha256 `172e5d9e…71ae`は台帳（[config/results/run3-v0304/ledger-2125c1v304.jsonl](config/results/run3-v0304/ledger-2125c1v304.jsonl)）と`probe-B.json`にある。traceは`/var/tmp/r2125v4/B-probe-1`に残してある。
- probe-checkが不合格で止まったので、compare・publish（伏せ字処理）は実行していない。`probe-B.json`は上のとおり手で写し、grepで確かめた。
- 採点（`collect.mjs`・`score/c1.mjs`）は、C1が無いので実行していない。`check.json`・`trials.json`は無い。

## 止まった経路と後始末

- `probe-check.mjs`がexit 1を返し、`run-paid.sh.txt`の`set -e`で止まった。
- 標識は`trap`で削除された。実行後に、worktreeの`.agent-skill-chain/local/`が空であること、`~/asc2125v304-home-marker.txt`が無いことを確かめた。
- runs root `/var/tmp/r2125v4`と状態の場所`/private/var/tmp/asc-2125-c1v304`は残してある（4回目の前に`/var/tmp/r2125v4-run3-v0304`・`/private/var/tmp/asc-2125-c1-run3-v0304`へ移した）。
- 実GitHubへの書込み、push、merge、releaseは無い。権限の拒否も無い。
- 認証は環境変数の形だけで渡した。tokenの中身は読んでおらず、記録にも無い。
- #2089の試行（`/var/tmp/r89z`、`/private/var/tmp/asc-2089r`、port 3000）とは、runs root・状態の場所・台帳・markerTagを分けた。

## 再開に必要なこと（owner・coordinatorの判断）

1. **設定（markerTag）の直し（費用なし）**：`conditions.json`のmarkerTagを、Issue番号として通る数字だけの値にする（たとえば`2125304`）。あわせて次を行う。
   - 3回目の台帳（`config/results/ledger-2125c1v304.jsonl`、0.3060376）を`budget.priorSpend`に足す。
   - runs root・状態の場所・台帳を取り直す。`/var/tmp/r2125v4`には`B-probe-1`が残っており、`run-paid.sh.txt`はprobeを実行するかを`probe-compare.json`の有無だけで決める。
   - 計画の固定とdry runをやり直す。
   - harnessの検査の追加は任意（`markers.mjs`で数字だけを許す、dry runでprobeの`worktree-create`の引数を検査する等）。`docs/evidence/shared-harness`は#2089（PR #2131）が並行して変えているので、この線では変えていない。
2. **予算（ownerの判断）**：残りは約0.726（上限の計算では0.72）。これまでの予約probe 0.45＋C1 0.45＝0.9は入らない。
   - probeを0.45より下げると、#2104の再実行1（上限0.35）と同じく、probeが自分から止まるおそれがある（計画レビュー3のM-1）。
   - C1を0.27程度に下げると、2回目の実費0.2559に余裕が無く、合格の経路は測れなくなる見込みが高い。
   - 測り直すには、ownerが枠を広げるか、配分の危険を受け入れることが要る。**ownerの指示どおり、実行していない。**
3. **#2125の完了の基準1**（実Hostで、compactionの後にhookの差し込みで聞かずに起票するか）は、この回でも満たされていない（未測定）。PR #2138は`Relates to #2125`とし、Closesにしない。
4. **#2104との関係**：#2104の試行2のC1の不合格（Agentが`delegation-check`を実行せず、指示を求めて終えた）が、#2125の案Aと#2135の行動文で解消するかは、この回でも確かめられていない。#2104も`Relates`のまま。

## 計画のレビュー（有料の前）

独立レビュー2回（host-session claude opus、読取り専用）。詳細は[config/README.md](config/README.md)の「3回目」の節。

- 1回目：High 0件・Medium 2件・Low 1件。Mediumは予算の配分と承認の記録で、2件とも是正した。
- 是正の再レビュー：High・Mediumが0件。Low 2件は記録だけにした。
- どちらのレビューも、markerTagがprobeの`worktree-create`にIssue番号として渡ることは指摘しなかった。
