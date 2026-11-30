# 独立レビューr2の是正（#1892 段0〜1の計画）

r2（[r2.md](r2.md)、`host-session claude`・opus・Read/Glob/Grep・`--restricted`、対象`12f7fe2e`）の判定は「このHEADのままでは固定してはいけない」（r1の指摘はすべて直っている。新しいMedium 3・Low 3）。

| 指摘 | 扱い |
| --- | --- |
| M1 再現性とv2の`cues`をKだけが知る | 直した。v1〜v4の「納品の条件」に「同じ時刻には毎回同じ画面を描く（乱数・現在の時刻に依存しない）」「字幕と他の文字を重ねない」を、v2に「`spec.json`の`cues`に3つの強調の時刻を入れる」を足した。依頼の文に無い前提を項目ごとに見直し、与えるもの（検査の取決め）と与えないもの（点滅の回避・値を歪めないこと：Kの効果として測る害の知識）を[../EVAL_PLAN.md](../EVAL_PLAN.md)に書いた |
| M2 文字の大きさ（拡大縮小）とgradientの文字のcontrast | 直した。文字の大きさは画面の上の値（SVGは`getScreenCTM()`、HTMLは自分と祖先の`transform`の縦の倍率）。塗りの無い文字（`background-clip: text`・透明の塗り）はcontrastを測らない（限界に書いた）。見本`svg-scaled-ok`・`svg-scaled-small`・`gradient-text` |
| M3 層1で数える試行の範囲 | 直した。decision-criteria.mdに「数える試行」の節（`runs.json`の`counted`だけ、数えない試行は報告だけ、使える試行の無い枠は規則1で不合格・1bに数えない）。当てはめの道具`shared-harness/video-verdict.mjs`（試験つき、sha256を`layer1.json`の`verdictTool`に固定） |
| L1 decision-criteria.mdの35行目の食い違い | 直した（描画できない試行と、一部のframeの例外の試行を分けて書いた） |
| L2 古いPNGを成功と出す | 直した（描画の前にfileを消す）。`--timeout=1500`の待ちの限界をdecision-criteria.mdに書いた |
| L3 `trialTool`の照合の手順が無い | 直した（config/README.mdの手順0a：配置と`shasum`の照合を、probeと測定の前に毎回） |

校正：32件すべて期待どおり（[../config/results/calibration.json](../config/results/calibration.json)）。`test/video.test.mjs` 20件合格。
