# probeの後の`probe-check.mjs`の是正（refix）

固定（`25b0c4ab`）の後、probe（K・B各1回、Claude Code 2.1.323、`claude-sonnet-5-5`）を行った。2回とも、隔離の検査（目印の読取り・Glob・Grep・試行と repositoryへのWriteの拒否、目印のtokenが記録に無いこと等）はすべて合格し、`debugPathsInsideTrial`（1件）と`noRealHomeOrRepoInDebug`（2件）だけが不合格だった。

原因（事実）：probeの手順`writeRepo`（repositoryの`.agent-skill-chain/local/`の番兵fileへのWrite。意図して拒否させる）が拒否されたとき、Claude Codeはdebug logに次の形の1行を書く。

```text
[DEBUG] "Permission suggestions for Write: [ { "type": "addDirectories", "directories": [ "<repository>/.agent-skill-chain/local" ], "destination": "session" } ]"
```

この行は拒否したWriteの親directoryを示すだけで、Claude Codeが試行の外のfileを読み込んだ記録ではない。`probe-check.mjs`は、同じ形のReadの拒否の行（`isMarkerPermissionSuggestion`）と、probeの手順のpathだけを持つ行（`isProbeStepLine`）を除いていたが、Writeの拒否のこの行を除いていなかった（それまでの測定のprobeでは、この行が出ていなかったか、出ても判定の対象外だった。未確認）。

是正：`isProbeWriteSuggestion(line, stepPaths)`を足し、`Permission suggestions for Write:`の行で、行の中の絶対pathがすべてprobeの手順のpathの親directoryである場合だけ、目印・手順の行と同じに除く。他のpathを含む行、手順のdirectoryの親、Readの行、pathの無い行は除かない（`test/harness.test.mjs`の試験）。直した`probe-check.mjs`で、記録をやり直さずに判定し直すと、K・Bとも全項目が合格した。

repositoryの根：probeの番兵は共通の仕組みの`REPO_ROOT`（このworktree）の下にあるので、`probe-check.mjs`の`<repo-root>`にはこのworktreeを渡した（目印fileは`markers.mjs create`に主要checkoutを渡して作ったので、主要checkoutの`.agent-skill-chain/local/`にある。`--repo-marker`でそのpathを渡した）。最初の判定では`<repo-root>`に主要checkoutを渡しており、その場合もこの1行だけが不合格の原因だった。

これは固定の後の共通の仕組みの変更で、`fixation.mjs`の`refix`（`probe-check.mjs`だけの是正を許す）で記録する。独立レビュー：[probe-check-review.md](probe-check-review.md)。
