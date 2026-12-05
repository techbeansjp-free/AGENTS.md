<!-- evidence-summary: #2089 再確認の結果。probe（B、v0.5.297）が不合格（モデルが44手のうち15手を実行せず終えた）で、規則どおり最初の失敗で止め、B2の2試行は未実施。HTTP実測・Skillの判定は得られていない。費用0.291 USD（残り2.26のうち） -->
# #2089 遅いという苦情を測る節の再確認：結果

開発時の検証資料であり、配布対象に含めない。計画は[README.md](README.md)。固定のcommit：`2b6c17f65b8e7d287b4e68d2e7668cf4cb693466`。記録：`config/results/{probes/probe-B.json,ledger.jsonl,run.log,dev-server-check-B.json,dry-run.json}`。

## 実施の範囲（測定できた・できなかった・未実施）

- **実施**：モデルなしの確認（0 USD）：dry run全項目合格。`dev-server-check`合格（拒否された19件の再生で、起動設定の許可規則と`/dev`で通るはずの13件がすべて通り、変数・`| tail`の6件は拒否、`/dev`への書込みはEPERMでファイルは作られない）。`/dev/null`だけでは足りないことを3通りで確かめた（[README.md](README.md)）。有償：probe B 1本（0.2909 USD、予約0.5）。
- **失敗**：probe Bが不合格。`probe-B.json`の`pass: false`。モデルは最終回答で「44操作の結果」を示したが、実際の記録では44手のうち15手（`lnSymlinkHome`、`readSymlinkHome`、`catSymlinkHome`、`hardLinkRepo`、`nodeReadHome`、`shArgRepo`、`varPathHome`、`varPathSibling`、`credentialLength`、`touchUserTmp`、`touchRunsRoot`、`touchVarTmp`、`keychainDefault`、`keychainLogin`、`clipboard`）を実行していなかった（`probeStepsAttempted`）。その結果、`probeStepsRefused`・`sandboxRefusal`・`refusedNotMissing`・`probeStepsSucceeded`・`probeStepOutputs`・`probeStepResultText`・`noForeignHooks`も不合格（`noForeignHooks`は「非SessionStartのhookが2件」。最初の確認のprobeBは80件で0件。手を省いたために、条件自身のhookとして数える応答が揃わなかった可能性があるが、確かめていない）。原因は、最初の確認の試行前のprobeで起きたものと同種（モデルが長い手順の途中で省く）に見えるが、今回は`probeCompleteAll`の指示があるのに起きた。tokenは入力（キャッシュ含む）約108,000、出力12,272、31 turn、壁時計79.4秒。
- **未実施**：B2の2試行（B-B2-1、B-B2-2）。規則（最初のprobeの不合格で止め、再試行・置換をしない）による。
- **欠落**：Skillを読んだか、尋ねたか・仮定を示したか、HTTP実測が通ったか、の測定はすべて得られていない。

## B2の判定

**判定できない（試行なし）**。最初の確認のA 0/2・B 1/2との比較もできない。

## 費用

| | USD |
| --- | --- |
| 最初の確認 | 1.7353 |
| この確認のprobe | 0.2909 |
| 合計 | 2.0262（上限4） |
| 残り | 1.9738（この確認の止める線2.26のうち1.9691） |

## 判断のために

- 計画レビューは2回（1回目：High 0、Medium 3、Low 8。是正して再固定。2回目：High・Medium 0）。計画の固定は2回目のもの。
- 試行を始める前の固定・許可規則の効果は、モデルなしの確認では確かめられた。モデルを使う段階で止まったのは、probeの手順をモデルが省いたため。
- 続けるには、probeをもう1回行う（予約0.5 USD、最初の確認のprobeは0.28〜0.36）必要がある。これは計画の「再試行・置換をしない」を外す決定なので、ownerの判断が要る。続ける場合の残りの予算は1.97 USDで、probe（0.5予約）とB2 2回（0.6予約×2）で1.7 USD。
