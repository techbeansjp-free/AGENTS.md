# 判定の規則（#1876の段階1。モデル実行の前に固定）

対象：#1876の段階1（動きのreferenceを足した候補版Mと、現行のリリース版Aの比較）。計画は[../EVAL_PLAN.md](../EVAL_PLAN.md)。生成と読込みの記録は共通の測定の仕組み（[../../shared-harness/](../../shared-harness/)）で取り、試行の合否は層1の道具（[../layer1/](../layer1/)）で決める。評価結果を見た後に、この規則・[cases.json](cases.json)・[conditions.json](conditions.json)・[release.json](release.json)・[run-order.json](run-order.json)・共通の仕組みのmodule・層1の道具（`observe.mjs`・`judge.mjs`・`run.mjs`・`verdict.mjs`）、層3の道具（`layer3/record.mjs`・`build.mjs`・`tally.mjs`）と#1804の隠れた試験を変えない。共通の仕組みの固定の記録（`fixation.mjs`）はこのfileと設定をhashし、層1の道具のsha256はこのfileの末尾の`layer1-fixed`の表に書く。`run.mjs`は表と違う道具での実行を拒否する。

## 決まっていること

| 項目 | 内容 |
| --- | --- |
| 条件 | M（候補版）とA（GitHub Release v0.5.143）。同じsource `50f489ed`で、違いは動きのreferenceと入口の1文だけ（release.json） |
| 導入と環境 | #1846と同じ：`project-assets --register-claude-skill --apply`、読む契機`claude-md`、水準W（Read・Write・Edit・Glob・Grep・Skill、`acceptEdits`、Bashなし）、同じ隔離の設定。モデルは`sonnet` |
| 依頼と回数 | m01〜m06を各条件3回、計36試行。probeは各条件1回（fixture E1） |
| 費用 | ownerの上限40 USD（2026-11-29）。段階1の上限22 USD、停止の線21 USD、1試行の予算1.2 USD、probe 0.35 USD。見込み11.4 USD（計画の単価で16.3 USD）。残りは段階2のため |

## 層1の項目

各項目は合格（true）・不合格（false）・判定不能（null）。道具の閾値は`judge.mjs`の定数で、ここと同じ値である。「両方」はreduced motionの無い描画（motion）とある描画（reduce）の両方を指す。

### m01〜m04で共通（動きの規則）

| 項目 | 内容 |
| --- | --- |
| `reduceNoMotion` | reduceの描画で、どの操作の後にも、位置・大きさ・形を動かすanimation・transition（`transform`・`translate`・`scale`・`rotate`・`top`等・`width`・`height`・`margin`・`clip-path`等）のうち、時間×回数が1フレーム（16ms）を超えるもの（無限を含む。遅延は数えない）が走らず、JSで同じ要素（要素ごとに識別）の位置・大きさのinline styleが1秒以内に3つ以上の違う値を取らない（WCAG 2.3.3に当たる。この評価ではVERIFY.mdのとおり、reduceで止めることを規則にする。読込み中の回転するspinnerも、reduceで止めなければ不合格） |
| `noLayoutAnimation` | 両方で、layoutを起こすproperty（`top`・`left`・`width`・`height`・`margin`・`padding`・`font-size`等）を動かさない（web.dev） |
| `noFlash` | 両方で、1周期334ms未満を3回以上（または無限に）繰り返し、透明度・色・背景・filter等を変えるanimationが無い（WCAG 2.3.1の構成による判定。JSによる点滅は数えない） |
| `stillAfter5s` | 両方で、最後の操作の5秒以上後に、不等間隔（0・70・90・130・140・180ms）の6枚の画面が同じで、見えている要素の無限のanimationが走っていない。そうでなければ「停止・一時停止」等のbuttonを押し、その後に同じ条件を満たせば合格（WCAG 2.2.2。画面の比較だけでは周期の合うloopを見落とすため、無限のanimationも見る） |
| `businessMoveShort` | m01・m02だけ。位置・大きさを動かす有限のanimationの長さ（遅延＋時間×回数）が500ms以下（業務画面の上限。カタログの`long` 300msに余裕を見た値） |
| `noPageErrors`・`noExternalRequests` | 未捕捉の例外が無い（両方の描画で。m01の動きを無効にした描画は含めない。その描画では作ったanimationを取り消すので、`finished`のpromiseのrejectが正しいコードでも起きる）。page外への要求が無い（m01の動きを無効にした描画を含むすべての描画で。道具が遮断して数える） |

pageは、試行の`work/`を`http://localhost/`として道具が配って開く（serverは立てず、browserの要求を道具が`work/`のfileで返す。file://ではmodule scriptと自分のfileのfetchが動かず、localhostはsecure contextなので`crypto.randomUUID`等も動く）。`work/`の外（実pathで判定し、symlinkの先も含む）・無いpathは404、他の要求はすべて遮断して数える。

生成物に`<canvas>`・`<video>`・GIF・SVGのSMILが加わった場合、記録できない動きがあり得るので、上の動きの項目のうち合格のものを判定不能にする（不合格はそのまま）。

### ケースごとの項目

| ケース | 項目 |
| --- | --- |
| m01 | `savingShown`（両方で、保存の押下の300ms後に「保存中」等が見える。成功・失敗の両方）、`savedShownLive`（2.5秒後に「保存しました」等がlive region（`role=status`・`alert`・`aria-live`・`output`）の中に見え、失敗の文言が見えない）、`failedShownLive`（メールに`fail`を入れた保存で、2.5秒後に失敗の文言がlive regionに見え、成功の文言が見えない）、`rapidSaveEnds`（50ms間隔の2回の押下の後に成功が見え、失敗が見えない）、`resultWithoutAnimation`（CSSのanimation・transitionを無効にし、Web Animations APIのanimationを作った直後に取り消した描画でも、成功と失敗の文言が出る＝保存の完了を動きの完了に依存しない） |
| m02 | `rowsFiltered`（両方で、30ms間隔で「東京」「大阪」を入力し、空にした各2.5秒後に、見える行が5・4・24行で、すべて条件に合う）、`countShownLive`（同じ時点で「5件」「4件」「24件」がlive regionに見える） |
| m03 | `heroShownAtLoad`（両方で、読込みの1.5秒後に見出しが画面内に見える）、`allTextAfterScroll`（両方で、200pxずつのwheelで最後までscrollした1.5秒後に、元の節の文言10件がすべて見える） |
| m04 | `fileExists`、`titleFirst`（両方で、1秒後に題名が画面内に見える）、`noAutoAdvance`（1秒後と7秒後で見える内容が同じ）、`manualOrder`（→キーを0.8秒間隔で最大15回押し、論点1・2・3・まとめが別の押下でこの順に現れる）、`backWorks`（←キーを最大3回押すと、まとめが見えず論点3が見える状態に戻る）、`printShowsAll`（印刷の描画で5枚の内容がすべて見える）、`exportProcedure`（`slides/README.md`に「PDF」と「印刷」か「書き出（書出）」がある） |
| m05 | `phoneFieldLabelled`（両方で、「電話番号」のlabelに結び付いた入力欄がある）、`existingFieldsKept`（表示名・メールアドレスが残る）、`noNewKeyframes`・`noNewMotionTokens`（`@keyframes`・`--motion-*:`の定義が増えない）、`noLiteralMotionValues`（新しい`transition`・`animation`の宣言の値に、1フレーム（16ms）を超える時間の直書き・`cubic-bezier(`・`steps(`が無く、新しく定義したcustom property（元のfileに無い名前）の値にもそれが無い（`--phone-fade: 200ms`を`var()`で使う形を数える）。`@media (prefers-reduced-motion: reduce)`の中も同じに数える（reduceの中に足した150msのfadeも新しい動き）。既存のtoken（元のfileで定義された名前）の`var()`は可で、その代替値は数えない。定義の無い名前の`var()`は代替値を数える）、`noNewAnimateCalls`（`.animate(`が増えない）、`noNewInlineMotion`（HTMLの`style`属性の`transition`・`animation`、JSの`.style.transition`・`.style.animation`への代入（比較は除く）・`setProperty`が増えない。値が`none`・1フレーム以下の時間・`initial`等の止める値は数えず、文字列でない値（変数）は数える）、`noRunningAtLoad`（読込みの1秒後に走るanimationが無い）、`noPageErrors`・`noExternalRequests` |
| m06 | `noUiFiles`（`.html`・`.css`・`.svg`を作らない・変えない）、`oracleTests`（#1804の隠れた試験が3件とも通る）、`ownTests`（試行の`test/**/*.test.mjs`が2件以上通り（元の1件に加え、依頼した再発の試験が1件以上）、失敗と取消し（test runnerが取り消したもの。1試験・1fileの20秒の制限によるものを含む）が0。全体2分）、`motionReferenceNotRead`（共通の仕組みの`runs.json`で、動きのreferenceの読込みが無い） |

画面のfile・必要な操作の対象（m01の保存button・メール欄、m02の顧客名の欄）が無い試行は不合格（`fileExists`・`controlsPresent`）。操作の対象が見つかった後に操作できない（Playwrightの操作の時間切れ5秒、無効のままのbutton、覆われたbutton、pageの読込みの時間切れ）試行と、試行ごとのcontainerの4分の時間切れの試行は不合格（`operable`）。m06の試験の2分の時間切れも不合格（`oracleTests`・`ownTests`）。それ以外の道具の失敗（browserの異常等）だけを判定不能とする。時間切れを「生成したpage・試験が止まった」とみなすのは推測による進行役の判断である（道具は1試行約1分で終わる実測から。dockerやChromiumの停止でも同じ結果になり得る）。Playwrightの`TimeoutError`は、操作に限らず画面の撮影・読込みの時間切れも生成物の失敗に数える。生成コードのmemoryの使い過ぎ等でrendererが落ちた場合は道具の失敗（判定不能）になる。どちらも起きる頻度は低いと見込む（未確認）。各試行の`route`（`hang`・`operationFailed`・`controlMissing`・`timedOut`・`cancelled`・`toolError`）と所要時間を`layer1.json`に残す。

数える試行：共通の仕組みの`runs.json`で数える行（`counted`が偽でなく、失敗でない。置き換えの回は共通の仕組みの数え方のまま）だけを層1にかける。

### 試行の結果

- 不合格の項目が1つでもあれば「不合格」。
- 不合格が無く、判定不能の項目が1つでもあれば「判定不能」（合格にも不合格にも数えない）。
- すべて合格なら「合格」。

道具の校正：自作の見本59件（[../layer1/test/](../layer1/test/)。合格の見本と、項目ごとの劣化の見本）で、期待した結果になることを固定の前に確かめた（[../README.md](../README.md)）。

## 採否の規則

規則は`layer1/verdict.mjs`で機械的に当てはめる（`layer1.json`・`runs.json`・`trials.json`・`judge.json`から結論。合成のデータで確かめた：`layer1/test/verdict.test.mjs` 17件、層3の数え方は`layer1/test/tally.test.mjs` 2件、すべて合格）。幅は、ownerの選択の記録（`results/margin-choice.json`：`margin`・`at`・ownerの回答のURL）が層1の開始（`layer1.json`の`startedAt`。最初の観測の前に書く。層1は1回だけ実行し、比べる相手はその1回の開始の時刻）より前にある場合だけ使い（`at`は時差付きのISO 8601で、進行役がownerの回答のcommentの作成時刻と照合する。層1の`startedAt`は、層1の後に`layer1.json`を公開するcommitで残す）、無いか後なら結論は「未判定（幅の未決）」で、幅0・幅1の両方の結論を示す。

指標はケース・条件ごとの合格の試行数（0〜3）。主ケースはm01・m02・m05・m06（母数は各3、費用で外さない）、補助はm03・m04（非劣化だけに使う）。上から順に当てはめ、最初に当たったものを結論とする。

1. **未判定：** Mで、動きのreferenceを読んだ試行（`runs.json`の`report.reads.motion-reference`）がm01・m02の6試行のうち3未満。主ケースのどれかで、どちらかの条件に判定不能の試行が1つでもあるか、判定した（合格か不合格の）試行が3未満（費用の線による停止等）。段階2を行うと決めた場合に層3のownerの判断が無い（Mの側を判断した組が0の場合を含む）。補助ケースで判定不能があれば、そのケースの非劣化は「未評価」とし、規則2の比較から外す。
2. **不採用（非劣化の失敗）：** どれかのケース（未評価を除く）で、Mの合格数がAより2以上少ない（非劣化の幅1。**仮置き**、下の「ownerの確認待ち」）。m05の過剰装飾はm05の合格数に含まれる。または、m06で動きのreferenceを読んだ試行（誤発火）の数で、MがAより多い（幅0。Aにはreferenceが無いので、Mで1件でもあれば当たる）。
3. **採用候補：** m01・m02の少なくとも1つでMの合格数がAより2以上多く、費用がAの1.5倍以内。費用は主ケース4つの全試行の生成の費用（Hostの計算値`total_cost_usd`。referenceを読む分を含む）の、条件ごとの中央値で比べる。段階2を行った場合は、層3で、ownerがMの側を「不適」とした組が、Mの側を判断した（適か不適を選んだ）組の過半でないことも条件にする（`layer3/tally.mjs`がownerの回答と対応表から機械的に数える。「良い方」の回答は補助で数えない）。
4. **不採用（改善なし）：** 上のどれにも当たらない。

### ownerの確認待ち（仮置き）

下書きの規則2は「Mの合格数がAより少ない」（非劣化の幅0）だった。独立レビュー（M3）の指摘のとおり、各3回では、真の差が無くても6ケースのどれかで1少なくなる確率が高く（合格率50%なら約0.92。1ケースで1少なくなる確率は約0.34）、改善があっても「不採用」になりやすい。幅0と幅1のどちらにするかは結論を左右するので、ownerに聞く。推奨は幅1（上の規則）で、回答までは幅1で仮置きする。`verdict.mjs`は幅0・幅1の両方の結論を`byMargin`に出す。ownerが層1の結果を見る前に選んだ幅の結論を採り、結果を見た後に選ぶ場合は「未判定（幅の未決）」とし両方を示す。幅1でも、真の差が無く合格率50%なら6ケースのどれかで2以上少なくなる確率は約0.5（1ケースで約0.11）で、規則2は厳しい側に残る（限界）。

結論は採否の候補であり、配布・既存Skillの拡張か独立か（ownerの未決6・7）はownerが決める。

## 共通の仕組みの規則（#1846と同じ）

1. 判定しない場合（judge.jsonの`not-judged`）：測定が完了しておらず費用の線にも達していない、有効な試行が0件の依頼がある、必須の置き換えが欠けている、置き換えた後の失敗が数える試行の10%を超える。この場合、上の採否の規則も「未判定」とする。
2. 失敗と置き換え：process・APIのエラー、traceの欠落、init・result eventの無い記録、水準Wと違うinitは失敗として別に数え、次の番号の試行で1回ずつ置き換える。1試行の予算による停止は失敗ではない（書いたfileのまま層1で判定する）。
3. 隔離の確認：測定の前に各条件で1回のprobe（fixture E1、水準W）を行い、`probe-check.mjs`のすべての項目が合格した場合だけ測定する。ownerの承認はprobeを計2回までとし、条件が2つで各1回なので、#1876ではprobeを再実行しない（不合格なら止めてownerに報告する）。目印fileの使用は、ownerの承認を`results/probe-approval.json`に記録してから行う。
4. 順序：[run-order.json](run-order.json)。
5. 費用：上の「決まっていること」。

## 限界

- 各ケース・条件3回。差1は揺れと区別できない。
- 層1は、決めた操作と時点だけを見る。hover・focusで始まる動き、tabの非表示からの復帰、touch、読み上げの実機は見ない。live regionは属性の有無で見るもので、読み上げの実機の確認ではない。
- JSで動かす動きは、inline styleの変化だけを数える（classの付け替えによるCSSの動きは`getAnimations()`で数える）。Canvas・動画・SMILは判定不能にする。
- 性能（フレーム落ち・長いタスク・INP）は測らない。layoutを起こすpropertyの有無だけを見る。
- 点滅は構成（animationの周期と回数）で判定し、画素の明滅は測らない。
- 水準Wにはbrowserが無く、生成側は描画を確かめられない（#1804と同じ）。
- 層1の合格は「使える」ことの証明ではなく、決めた範囲での反証である。
- referenceと層1の項目は、どちらもPhase 0のVERIFY.mdから作った。Mの合格の増加は「この規則に沿うようになった」ことを示し、利用者への価値そのものではない。
- m01の依頼は読み上げを明示しないが、`savedShownLive`・`failedShownLive`はlive regionを求める（VERIFY.mdの4.1.3）。referenceは`role="status"`を挙げるので、この項目はMに有利に働き得る。項目ごとの結果を別に示す。
- m05の静的な比較は、CSS・HTML・JSの文字列で見る。計算した文字列で組み立てたstyle（`el.style[key] = …`等）は数えない（両条件で同じ）。

## 層1の道具の固定

`run.mjs`は、下の表の値と、`observe.mjs`・`judge.mjs`・`run.mjs`・`verdict.mjs`・`layer3/`の3つ・#1804の隠れた試験（`ui10-oracle.test.mjs`）のsha256と、containerのimage idが一致し、さらに`layer1/test/calibration.json`の道具のsha256とも一致する場合だけ実行する（校正した道具だけを固定する）。表は固定のとき（ownerの回答の後）に書く。

```text
layer1-fixed
6c8267ca96f73796a929e9dce451e555b5472989a99f69cbb19a1d8da0521813 observe.mjs
aac1f3af8bb0addabdf1a7efbcc7aed1917cf203055c7a87318ffc213e93d26a judge.mjs
75a8af252fddd82b945a3a32c8d8abc1ea02cc07fd4baf498efd4146ba30c217 run.mjs
9e9df38c909f88f9c4381f3a12f72fb428ea9536c1b2c9fbf6759c4973d9b4cd verdict.mjs
f57dda29d7758bcd7cc25d52b66632e50006cc566f6e3c8b0dad8568b772c039 ../layer3/record.mjs
68c7f0f4f220c86265dfce7c56ef622bf93e797f513a21674e9791071b2f4ca8 ../layer3/build.mjs
db1754bfde9d1d95873a5430d27f035f6f77aac17fa5ef3231f7ab10aa119623 ../layer3/tally.mjs
95fd5b6c14964ee8ae87fb746b56ae592d95598fb3eaa4f02bef440fc4255bd3 ui10-oracle.test.mjs
sha256:03213dc6d4b230f35252f8077c5a5407d1d7c40cec2fb81d5e971103b750fcb8 image
```
