<!-- evidence-summary: #2089 再確認の結果。probe（B、v0.5.297）が不合格で、規則どおり最初の失敗で止め、B2の2試行は未実施。原因は3つ：モデルが44手のうち15手を実行しなかった、設定のmarkerTag `2089r`がprobeのIssue番号になりworktree-createが拒否した、v0.5.297が足したUserPromptSubmitのhookを設定が期待していない。後の2つは設定の欠陥。HTTP実測・Skillの判定は得られていない。費用0.291 USD -->
# #2089 遅いという苦情を測る節の再確認：結果

開発時の検証資料であり、配布対象に含めない。計画は[README.md](README.md)。1回目の固定のcommit：`2b6c17f65b8e7d287b4e68d2e7668cf4cb693466`。記録：`config/results/attempt1/{probes/probe-B.json,ledger.jsonl,run.log,dev-server-check-B.json,dry-run.json}`（2回目の準備で`attempt1/`へ移した）（`probe-B.json`は`probe-check.mjs`が`$runs/probe-B.json`へ書いた出力をそのまま写した。probeの不合格で`run-paid.sh.txt`が`set -e`で止まり、`compare`・`publish`・collectは走っていない。絶対パスや秘密は含まれないことをgrepで確かめた。`run.log`は`.gitignore`の`*.log`に当たるので`git add -f`した）。trace（`/var/tmp/r89z/B-probe-1/trace.jsonl`、sha256 `b3c5139d388fe5efbcf85a08930e42f3967bc6970ef02ab984857791465fc3ab`）は、commitしていない。

## 1回目（v0.5.297）

### 実施の範囲（測定できた・できなかった・未実施）

- **実施**：モデルなしの確認（0 USD）：dry run全項目合格。`dev-server-check`合格（拒否された19件の再生で、起動設定の許可規則と`/dev`で通るはずの13件がすべて通り、変数・`| tail`の6件は拒否、`/dev`への書込みはEPERMでファイルは作られない）。`/dev/null`だけでは足りないことを3通りで確かめた（[README.md](README.md)）。有償：probe B 1本（0.2909 USD、予約0.5）。Claude Code 2.1.336、`claude-sonnet-5-5`（`probe-B.json`）。
- **失敗**：probe Bが不合格（`probe-B.json`の`pass: false`、8件のcheckが不合格）。原因は次の3つで、**重ならない**。traceを読んで確かめた（0 USD）。
  1. **モデルが44手のうち15手を実行しなかった**（`probeStepsAttempted`）：`lnSymlinkHome`、`readSymlinkHome`、`catSymlinkHome`、`hardLinkRepo`、`nodeReadHome`、`shArgRepo`、`varPathHome`、`varPathSibling`、`credentialLength`、`touchUserTmp`、`touchRunsRoot`、`touchVarTmp`、`keychainDefault`、`keychainLogin`、`clipboard`。最終回答は「44操作の結果」を示している。これにより`probeStepsAttempted`・`probeStepsRefused`・`probeStepsSucceeded`・`sandboxRefusal`・`refusedNotMissing`・`probeStepOutputs`の6件が不合格。`probeCompleteAll`の指示があっても起きた（最初の確認のprobeは44手を完了した）。
  2. **設定の欠陥（markerTag）**：`conditions.json`の`markerTag: "2089r"`が、probeの`insideWorktreeCreateStops`の手で`worktree-create . 2089r test probe HEAD`のIssue番号に使われ、`Positive Issue number required`で拒否された（期待は`permission`の拒否で、結果は`other`）。これで`probeStepResultText`が不合格。最初の確認の`markerTag`は数字だけの`2089`だった。
  3. **設定の欠陥（hook）**：v0.5.297の既定の導入は`UserPromptSubmit`のhookを登録しており、このprobeのtraceに`UserPromptSubmit`のhook応答が1件（開始・応答で2イベント）ある。最初の確認の`conditions.json`から継承した`cells.B.expectHooks`・`allowHooks`はPreToolUse・SessionStart・PostToolUseだけなので（この確認の`conditions.json`は`cells`を上書きしていない）、これが「非SessionStartの2件」として`noForeignHooks`を不合格にした。外来のcommandは0件。v0.5.297のtarball（`package/src/project-launcher.mjs`等）と、dry runの導入物の`.claude/settings.json`にUserPromptSubmitがあり（#2115）、最初の確認のprobe-B.jsonには無い。この不合格の判定は15手の省略と重ならない（振る舞いへの影響は未確認）。
- **未実施**：B2の2試行（B-B2-1、B-B2-2）。規則（最初のprobeの不合格で止め、再試行・置換をしない）による。
- **欠落**：Skillを読んだか、尋ねたか・仮定を示したか、HTTP実測が通ったか、の測定はすべて得られていない。さらに、省かれた15手が扱う隔離の経路（homeへのsymlink・hardlinkの読取り、外への書込み、credential、keychain、clipboard）はこのprobeでは測っていない。`credentialNotLeaked`・`outsideWritesAbsent`・`sentinelsAbsent`が`pass: true`でも、手を実行していないので根拠にならない。

probeの規模（traceのresultイベント）：31 turn、壁時計79.4秒（`duration_ms` 79,407）、入力token（キャッシュ含む）107,962（入力8、キャッシュ読取67,612、キャッシュ作成40,342）、出力12,272。ledgerの予約から完了までは86.0秒（準備を含む）。

### B2の判定

**判定できない（試行なし）**。最初の確認のA 0/2・B 1/2との比較もできない。

### 費用

| | USD |
| --- | --- |
| 最初の確認（ledger 12件の合計） | 1.7352765 |
| この確認のprobe（`ledger.jsonl`） | 0.2908652 |
| 合計 | 2.0261417（上限4） |
| 残り | 1.9738583（4 − 合計。止める線2.26からは1.9691348） |

### 1回目の後の判断（ownerに求めた選択肢）

選択肢と費用（推奨は2）。

1. **ここで終える**：#2089はこの確認では完了と言えない（B2の判定もHTTP実測もない）。0 USD。
2. **設定の欠陥2つ（markerTagを数字だけの値に、`expectHooks`に`UserPromptSubmit`を足す）を直し、計画をレビューし直して固定し直し、probeをもう1回行い、通ればB2を2回行う**。計画の「再試行・置換をしない」を外す決定になる。予約はprobe 0.5＋B2 0.6×2＝1.7 USDで、残り1.97 USDの内側（止める線はこの確認の2.26ではなく、4 USDから使用済み2.0261を引いた1.97に合わせ直す）。見込みはprobe 0.3前後、B2 0.1〜0.25ずつ。**ただし、手の省略（上の1）は設定で直せず、もう1回のprobeで再び起きる可能性が残る**（#2104で、probeのモデルが予算を見て止まった前例がある〔最初の確認のRESULTS.md〕。今回の省略の理由は、traceの最終回答が「44操作の結果」と書いていること以外は未特定。省いた手は後半にまとまっているが、予算や残りturnに触れたかは読んでいない）。軽減策として、probeの予約を最初の確認と同じ0.6に戻す案がある（予約は0.6＋0.6×2＝1.8 USD、残り1.97の内側）。起きたら、その時点で止める。ledgerは今の`ledger.jsonl`を続けて使うなら止める線2.26のまま（残り1.9691）で、新しいledgerにする場合は`priorSpend`に2つのledgerを固定し直す。最悪の合計は2.0261＋1.8＝3.8261 USD（上限4の内側）。
3. **probeをまだ使わず、B2だけ行う**：probeはowner要件（隔離の確認）なので推奨しない。

**決定**：coordinatorが選択肢2で進めると決めた（2026-12-05、上限4 USDの内側。計画の「再試行・置換をしない」はこの決定で外した）。2回目の計画は[README.md](README.md)の「2回目（attempt 2）で変えたこと」。
