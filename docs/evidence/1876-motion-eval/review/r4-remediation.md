# 4回目の独立レビューの是正

対象は[r4.md](r4.md)（対象 `4b4e6baa`、範囲を限った確認）。焦点(1) containerの時間切れと(2) m06の取消しは解消とされた。

| 指摘 | 是正 |
| --- | --- |
| M-1 `verdict.mjs`が既定で幅1、幅の未決を出せない | `verdict.mjs`：結論はownerの幅の選択の記録（`config/results/margin-choice.json`：`margin` 0か1・`at`・ownerの回答のURL）が`layer1.json`の`createdAt`より前にある場合だけ、その幅で出す。記録が無い・後なら「未判定（幅の未決）」とし、`byMargin`で幅0・幅1の両方を示す。0・1以外は拒否。`run.mjs`は`layer1.json`に`createdAt`を書く。試験を足した（計16件） |
| M-2 層3の問いと規則3が合わない・層3の道具が固定されない | `layer3/build.mjs`のページは、各側に「適・不適・判断しない」を聞き、「良い方」は補助とした。`layer3/tally.mjs`が回答と対応表からMの側を判断した組の数と「不適」の数を機械的に出し、`verdict.mjs --owner-layer3`の入力にする。`layer3/`の3つを`layer1-fixed`の対象（`run.mjs`の`TOOL_FILES`）に加えた。EVAL_PLAN.mdの6の6を実装に合わせた |
| L-1 probeの再実行の文言 | `decision-criteria.md`と`conditions.json`の`probeNote`を、「#1876ではprobeを再実行しない（ownerの承認は計2回まで）」に揃えた |
| L-2 `docker rm -f`の結果 | 時間切れの後に`docker rm -f`の終了codeと`docker ps`で残りを確かめ、残れば層1を止める。コメントを正確にした |
| L-3 取消しの経路 | `route`に`cancelled`を足し、`m06-loadhang`の期待の`route`にした。文書の「20秒の制限で止めたもの」を「test runnerが取り消したもの（20秒の制限によるものを含む）」に直した。r3-remediation.mdに追記した |
| L-4 録画のcontainerの片付け | `layer3/build.mjs`も`--name`を付け、時間切れの後に`docker rm -f`し、残れば止める |
| L-5 盲検の鍵の置き場・seed | 対応表は`--key-out`の別のpathへ（ページと同じdirectoryは拒否）。乱数の種は実行ごとに生成し、対応表にだけ書く |
| L-6 組の選び方・動画の再生 | 組は`runs.json`で数える試行から、同じケースのMとAを回の順に作る。file://での動画の再生は、ownerに渡す前に実際のbrowserで確かめる（未確認として残す） |
| L-7 古い記述 | README.md・decision-criteria.mdの件数と状態を直した |
| L-8 `verdict.mjs`と`layer1-fixed`の照合 | CLIは`--config`を必須にし、`layer1.json`の`tools`が`layer1-fixed`の表と一致しなければ拒否する |

M-1・M-2の是正（`verdict.mjs`・`layer3/`）は単体の試験で確かめ、範囲を限った5回目の独立の確認を固定の前に行う（[r5.md](r5.md)）。
