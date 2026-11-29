# 2回目の独立レビューの是正

対象は[r2.md](r2.md)（session `b016dfa9-b722-44a2-b359-4ea08586023e`、対象 `063ec32a`）。

| 指摘 | 是正 |
| --- | --- |
| H-a 生成物の欠陥による操作の失敗・停止を判定不能に数える | `observe.mjs`の`failure`：操作の対象が見つかった後の操作の失敗（Playwrightの`TimeoutError`、覆われた・無効の対象、編集できない欄）を`operationFailed`にし、`judge.mjs`は`operable=false`（不合格）とする。browserの異常等だけを判定不能（null）にする。`run.mjs`：試行ごとのcontainerの時間切れ（4分。道具は1試行約1分）は`hang`で不合格、m06の試験の時間切れ（2分）も不合格。規則1は変えていない（判定不能になる場合を道具の失敗に絞っただけで、結論の向きは変えないため。ownerに聞いていない）。見本`m01-stuck`・`m01-hang`・`m06-hang`（不合格）、`m02-nocontrol`（`controlsPresent`） |
| M-a reduceの中の新しい動きを見落とす | `withoutReduceBlocks`をやめた。reduceの中も同じに数え、0ms・0.01msは1フレーム（16ms）の閾値で除く。見本`m05-reducefade`（不合格）、`m05-reduceoverride`（`transition-duration: 0ms`、合格のまま） |
| M-b `noNewInlineMotion`が未校正・止める記述を数える | `judge.mjs`の`inlineMotionCount`：比較（`==`・`===`）を除き、値が`none`・1フレーム以下の時間・`initial`等なら数えない。文字列でない値は数える。見本`m05-inlinenone`（合格）・`m05-inline`（不合格） |
| M-c 校正と固定の道具の結び付き・未校正の経路 | `run.mjs`の`fixedProblems`：`decision-criteria.md`の`layer1-fixed`の値（道具4つ・隠れた試験のsha256・image id）と現在の値が一致し、`test/calibration.json`の道具のsha256とも一致する場合だけ実行する。見本を17件足した（上の6件と`m01-reduce001`・`m01-delay`（reduceの0.01ms・遅延だけ、合格）、`m03-hidden`（reduceで透明のまま、不合格）、`m03-canvas`（判定不能）、`m03-module`（module script・`crypto.randomUUID`、合格）、`m04-noreadme`、`m04-spinner`（見えないspinner、合格）、`m05-unknowntoken`、`m05-running`、`m05-nolabel`） |
| M-d 採否の規則の道具が無い | `layer1/verdict.mjs`（`layer1.json`・`runs.json`・`trials.json`・`judge.json`→結論）を足し、固定の対象にした。合成のデータの試験`layer1/test/verdict.test.mjs`（8件合格） |
| L-a offの描画と`noExternalRequests` | 文書を実装に合わせた（offの描画も含める） |
| L-b 確率の数値 | 6ケースで約0.92（1ケース約0.34）、幅1で約0.5（1ケース約0.11）に直した |
| L-c secure context・URIの例外・MIME | `http://localhost/`で配る（secure context）。`decodeURIComponent`の例外は404。`.mjs`・`.js`は`text/javascript`。見本`m03-module` |
| L-d 途中のdirectoryのsymlink | 実path（`realpathSync`）が`work/`の実pathの下にある場合だけ返す |
| L-e 静止の判定の`loops` | `visibility`と画面内も見る。あわせて、記録した各animationに`everVisible`（一度でも見えたか）を付け、見えないままのanimationは`reduceNoMotion`で数えない。見本`m04-spinner` |
| L-f 要素の識別 | inline styleの記録に数値の`id`を付け、`jsMotion`はidでまとめる |
| L-g 定義の無いtokenの代替値 | 元のfileで定義された名前の`var()`だけを除き、他は代替値を数える。見本`m05-unknowntoken` |
| L-h 隠れた試験・image id | `layer1-fixed`の対象に加えた |
| L-i READMEの止めている理由 | 固定を待たせているのは非劣化の幅の回答、probeの承認は手順2で要ると書き分けた |
| L-j 校正はAの写しだけ | READMEに推測として書いた |
