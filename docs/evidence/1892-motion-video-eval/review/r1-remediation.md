# 独立レビューr1の是正（#1892 段0〜1の計画）

r1（[r1.md](r1.md)、`host-session claude`・opus・Read/Glob/Grep・`--restricted`、対象`6582213f`）の判定は「固定してはいけない」（High 1・Medium 5・Low 6）。すべて次のとおり扱った。

| 指摘 | 扱い |
| --- | --- |
| H1 `facts`が棒を前提、最後のframeを前提 | 直した。値がそろって文字で見える最後のframe（F）で判定し、締めの画面は判定しない。大きさで表す図（比例・0からの軸）と、位置で表す図（中心が値の1次式、残差2%）の両方を認める。行き過ぎはF以前だけ。依頼の文に「4つの値が文字と図形でそろって見える画面を含める」を足した。試験（折れ線の合格・行き過ぎ・順の誤り、締めの画面、年の数字）と校正の見本`facts-line`を足した |
| M1 `audioCues`で音の検査をしない | 直した（`caseCfg.audio || caseCfg.audioCues`）。試験と見本`sync-eased-cues`（音の無いproject＋層1の音） |
| M2 描画できない試行を重い項目の不合格に数える | 直した。重い項目（`noFlash`・`noExternalRequests`・`facts`）は「未実行」（`pass: null`、`notRun: true`）とし、規則1bに数えない。規則1で`renderOk`の不合格として数える（decision-criteria.md） |
| M3 下限をKだけが知る、v1の文が長い | 直した。下限（5%・24 px・3:1・1秒4文字）を「納品の条件」として依頼の文で両条件に与えた。v1の文を63字（下限の合計約16秒）に短くした |
| M4 覆いの下の文字を見えているとする | 直した。画面とoverflowの祖先との重なりが無い文字は見えていない（切れてもいない）、一部だけ残る文字を「切れ」とする。見本`mask-reveal` |
| M5 水準Xの前提が本番の配置で未確認 | 直した。`confinedSettings`の実際の設定と試行の`PATH`で、`renderAt`・CSS・例外のページを描けることを確かめた（EVAL_PLAN.md）。出力先の既定をworktreeの中に、PNGを書けなければ終了code 1、例外は赤い帯。停止の条件8を足した。層1のimageに日本語のfont（Noto CJK）があることを確かめた |
| L1 試行の道具のhashが固定されない | 直した。`layer1.json`の`trialTool`に`video-frames.mjs`とheadless shellのsha256（固定に含まれる） |
| L2 固定し直すときの既存の試行 | 直した（停止の条件1に、判定に使わず費用だけ累計に入れると書いた） |
| L3 停止の条件の番号 | 直した（この文書の番号、Phase 0の9はここで7と書いた） |
| L4 重なる動きが1区間 | 限界に書いた（decision-criteria.md） |
| L5 `sync`が甘い | 限界に書いた |
| L6 以前の数字を行き過ぎと数える | 直した（同じ要素の同じ書き方の数だけを比べる） |

校正：29件すべて期待どおり（[../config/results/calibration.json](../config/results/calibration.json)）。`test/video.test.mjs` 18件合格。
