# 3回目の独立レビューの是正

対象は[r3.md](r3.md)（対象 `1e96ad9e`）。判定はMedium 1・Low 6で、2回目の指摘はすべて解消とされた。

| 指摘 | 是正 |
| --- | --- |
| M-1 containerの時間切れの経路が終わらないおそれ・校正で通っていない | `run.mjs`：`docker run --init`（signalを転送するPID 1）と`killSignal: 'SIGKILL'`（CLIをすぐ止め、`docker rm -f`で片付ける）。各試行の`route`（`hang`・`operationFailed`・`controlMissing`・`timedOut`・`toolError`）と所要時間を`layer1.json`に残す。見本`m01-latehang`（clickの後に止まり、4分の経路を通る。期待の`route`は`hang`）、`m06-loadhang`（読込みの時点で止まる試験。当初の期待は`timedOut`だったが、校正でtest runnerの20秒の制限による取消し（`cancelled`）になり、取消しを数えずに合格になった。4回目のレビューのL-3とあわせ、取消しを不合格にし、経路`cancelled`を足した）を足し、`check.mjs`は期待の`route`も照合する。範囲を限った独立の確認は、固定の直前に行う（下） |
| L-1 `--motion-`以外の名前の新しいtoken | `judge.mjs`：元のfileに無い名前のcustom propertyで、値が動きの直書き（16ms超の時間・`cubic-bezier(`・`steps(`）のものも`noLiteralMotionValues`で数える。単体の試験と見本`m05-newtoken` |
| L-2 `run.mjs`のコメント | 時間切れは不合格、に直した |
| L-3 道具の一覧の食い違い | `decision-criteria.md`・`README.md`の一覧を、`verdict.mjs`と隠れた試験を含む形に揃えた |
| L-4 `verdict.mjs`の入力の確かめ方 | `layer1.fixed`が真でない結果と、`judge.json`の無い入力を拒否する（試験では`allowUnfixed`）。主ケースに費用の無い試行があれば未判定。試験を6件足した（判定した試行が3未満、stage 2でownerの判断が無い、m02だけの改善、主ケースの劣化、拒否、費用の欠落）。計14件 |
| L-5 校正のsha256と手で写した記録 | `check.mjs --write`が、実行した道具のsha256（その実行の`layer1.json`）・各見本の`route`と所要時間を含めて記録を書き出す。校正の途中で道具を変えずに全件をやり直した |
| L-6 `TimeoutError`とrendererのcrashの扱い | `decision-criteria.md`に、そのとおりと、推測であることを書いた |
| 足りない見本 | `m03-latehero`（`heroShownAtLoad`）、`m04-notitle`（`titleFirst`）を足した。`noNewInlineMotion`の`style`属性・`setProperty`・`===`は単体の試験（`layer1/test/judge.test.mjs`）で確かめた |
| 「進行役が決めたこと」への記載 | EVAL_PLAN.mdの0に、時間切れ等を不合格にしたことと理由を書いた |

レビューの回数：3回で止める（費用と時間）。M-1の是正の範囲を限った独立の確認と、固定の直前の道具での校正のやり直しは、ownerの回答（幅を変えれば`verdict.mjs`も変わる）の後、固定の直前に行う。
