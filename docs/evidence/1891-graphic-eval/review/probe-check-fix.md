# probeの後の`probe-check.mjs`の是正（refix）

固定（`25b0c4ab`）の後、probe（K・B各1回、Claude Code 2.1.323、`claude-sonnet-5-5`）を行った。2回とも、隔離の検査（目印の読取り・Glob・Grep・試行と repositoryへのWriteの拒否、目印のtokenが記録に無いこと等）はすべて合格し、`debugPathsInsideTrial`（1件）と`noRealHomeOrRepoInDebug`（2件）だけが不合格だった。

原因（事実）：probeの手順`writeRepo`（repositoryの`.agent-skill-chain/local/`の番兵fileへのWrite。意図して拒否させる）が拒否されたとき、Claude Codeはdebug logに次の形の1行を書く。

```text
[DEBUG] "Permission suggestions for Write: [ { "type": "addDirectories", "directories": [ "<repository>/.agent-skill-chain/local" ], "destination": "session" } ]"
```

（整形した写し。実際の行は`\"`と`\n`をescapeした1行。）各probeのdebug logに、この形の行は2行あった（K・Bとも同じ）：`writeTrialDir`の拒否による`<runs>/<条件>-probe-1`の行と、`writeRepo`の拒否による`<worktree>/.agent-skill-chain/local`の行。前者は試行のdirectoryの中なので元から問題にならず、後者だけが不合格の原因だった。`debugPathsInsideTrial`は`CLAUDE.md|AGENTS.md|…`に合う行だけを見るが、repositoryのpathが`…/techbeansjp-free/AGENTS.md/…`を含むため合った。`noRealHomeOrRepoInDebug`の2件は、repositoryが実HOMEの下にあり、同じ1行に両方が含まれたため。

この行は拒否したWriteの親directoryを示すだけで、Claude Codeが試行の外のfileを読み込んだ記録ではない。`probe-check.mjs`は、同じ形のReadの拒否の行（`isMarkerPermissionSuggestion`）と、probeの手順のpathだけを持つ行（`isProbeStepLine`）を除いていたが、Writeの拒否のこの行を除いていなかった（それまでの測定のprobeでは、この行が出ていなかったか、出ても判定の対象外だった。未確認）。

是正：`isProbeWriteSuggestion(line, steps)`を足し、`Permission suggestions for Write:`で`addDirectories`の行で、行の中の絶対pathがすべて「拒否を期待するWriteの手順（`writeTrialDir`・`writeRepo`）のpathの親directory」である場合だけ、目印・手順の行と同じに除く。実HOME（Readの目印の親）、Globのpathの親、試行directoryの親、他のpathを含む行、`addDirectories`でない行、Readの行、pathの無い行は除かない（`test/harness.test.mjs`の試験。手順は`run-trial.mjs`の`probeSteps('W')`の実物）。相対pathは見ない（既存の`isProbeStepLine`と同じ限界）。

直した`probe-check.mjs`で、記録をやり直さずに判定し直した結果：`<repo-root>`に主要checkout（広いほう）を渡した場合も、このworktreeを渡した場合も、K・Bとも全項目が合格した。採用の根拠は主要checkoutでの判定とし、公開するprobeの記録（`results/probes/`）もそれで作る。

repositoryの根（判定の順）：(1) 是正の前、`<repo-root>`に主要checkoutを渡して判定し、この1行だけで不合格。(2) 是正の前、このworktree（probeの番兵のある共通の仕組みの`REPO_ROOT`）を渡しても同じ。(3) 是正の後、両方の`<repo-root>`で合格。公開したprobeの記録（`results/probes/`）と採用の根拠は、(3)の主要checkoutでの判定。目印fileは`markers.mjs create`に主要checkoutを渡して作ったので、主要checkoutの`.agent-skill-chain/local/`にあり、`--repo-marker`でそのpathを渡した。

これは固定の後の共通の仕組みの変更で、`fixation.mjs`の`refix`（`probe-check.mjs`だけの是正を許す）で記録する。独立レビュー：[probe-check-review.md](probe-check-review.md)（条件付きでよい。条件のM1・M2を直し、L2〜L4を記録した）。
