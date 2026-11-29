# 独立レビューr3の是正（#1892 段0〜1の計画）

r3（[r3.md](r3.md)、`host-session claude`・opus・Read/Glob/Grep・`--restricted`、対象`73a8d144`）の判定は「このHEADのままでは固定してはいけない」（r2の指摘はすべて直っている。新しいMedium 4・Low 6）。

**計画のレビューは3回までと決めている（進行役の指示）。** r3の是正はどれも局所的（依頼の文1文、道具の小さな直し、規則の文）で、見本と試験で確かめた。r3の是正を確かめる4回目の計画のレビューは行わず、固定する。是正の差分（`git diff 73a8d144..<固定のcommit>`）は、段1の結果の独立レビューで明示して確かめてもらう（ASCのreview.mdはMediumの是正の再レビューを求める。結果のレビューでそれを行う。固定の後に誤りが見つかった場合は、停止の条件6か未判定の扱いになる）。

| 指摘 | 扱い |
| --- | --- |
| M1 timer・rAFを待つ`renderAt`が層1で必ず落ちる | (b)で直した：依頼の文（両条件）に「`renderAt(t)`は呼ばれたその場で描き終え、timer・`requestAnimationFrame`を待たない」を足した。(a)（描く間に時計を進める）は、`renderAt`の後にpageのrAFの再生のloopが画面を上書きする経路を作るので採らなかった。見本`renderat-raf`（`renderOk`が不合格になることの記録）。試行の道具も`requestAnimationFrame`を止め、層1と同じ振る舞いにした（L4） |
| M2 道具の故障が1〜3件のとき | 直した：故障した試行は同じ道具・imageで1回だけかけ直す（`video-verdict.mjs --rerun`）。残れば件数にかかわらず止めて原因を調べ、直せなければ未判定。結論の一覧に`undecided (tool failure)`を足した |
| M3 Phase 0の「未実行が残れば未判定」との食い違い | 直した：その文は道具の故障を指し、描画できなかった試行の重い項目の`notRun`には当てはめないとdecision-criteria.mdに書いた |
| M4 自分のworktreeの絶対pathの`file://` | 直した：層1は試行のprojectのhost上のpath（とその実path）の下の`file://`を、載せたprojectの同じfileとして読む（`hostToProject`、試験つき） |
| L1 規則5の分子 | EVAL_PLAN.mdに理由とともに書いた |
| L2 `facts`の`data-value="1,240"`、数の行き過ぎ | 直した（`numOf`で読む。同じ要素の同じ位置の数を比べる） |
| L3 `canon`の小さく遅い動き | 限界に書いた |
| L4 試行の道具でrAFのloopが上書き | 直した（M1） |
| L5 倍率の`hypot(c, d)`、個別の`scale` | 直した（`hypot(c, d)`）、個別のpropertyは限界に書いた |
| L6 奇数の寸法・frame数0 | 直した（`validSpec`が拒み、`spec`の不合格になる。見本`spec-odd`） |

校正：34件すべて期待どおり（[../config/results/calibration.json](../config/results/calibration.json)）。`test/video.test.mjs` 21件合格。試行の道具は、負荷の高い時にframeの2枚目で止まったので、frameごとに新しいprofileを使い、止まったbrowserをSIGKILLで止めるよう直し、実際の配置（confinedの設定）で3つのページを描けることを確かめ直した。
