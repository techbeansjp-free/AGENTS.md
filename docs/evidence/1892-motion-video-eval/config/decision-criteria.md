# 判定の規則（#1892の段0〜1。モデル実行の前に固定）

対象：#1892の段0〜1（動画のreferenceを足した候補版Kと、現行のリリース版Bの比較）。計画はPhase 0の[EVAL_PLAN.md](../../1892-motion-video-expression/EVAL_PLAN.md)と、固定のための差分[../EVAL_PLAN.md](../EVAL_PLAN.md)。生成と読込みの記録は共通の測定の仕組み（[../../shared-harness/](../../shared-harness/)）で取り、試行の合否は層1の道具（`shared-harness/video-layer1.mjs`・`video-render.mjs`・`video-check.mjs`、設定は[layer1.json](layer1.json)）で決める。結果を見た後に、この規則・[cases.json](cases.json)・[conditions.json](conditions.json)・[release.json](release.json)・[run-order.json](run-order.json)・[layer1.json](layer1.json)・共通の仕組みのmodule・層1の道具を変えない。共通の仕組みの固定の記録（`fixation.mjs`）はこのfileと設定（`layer1.json`を含む）をhashし、層1の道具のsha256は`layer1.json`の`tools`にあり、`video-layer1.mjs run`は違う道具・違うimageでの実行を拒否する。

## 決まっていること

| 項目 | 内容 |
| --- | --- |
| 条件 | K（候補版）とB（GitHub Release v0.5.163）。同じsource `fe4075a7`で、違いは動画のreference（`skills/asc/references/video.md`、3,064 byte）と入口の1文（187 byte）だけ（release.json） |
| 導入と環境 | #1871と同じ：`project-assets --register-claude-skill --apply`、読む契機`claude-md`、水準X（Bash・Read・Write・Edit・Glob・Grep・Skill、`acceptEdits`、Bashは`confined`のsandboxの中だけ）、試行の前にsandboxの外で作ったworktreeで起動。Bashの`PATH`に評価の道具`asc-video-frames`（指定した時刻の画面をPNGに描く。両条件に同じ）を足す。モデルは`sonnet`、Claude Code 2.1.323 |
| 依頼と回数 | v1〜v5を各条件3回、計30試行。probeは各条件1回（fixture V1） |
| 費用 | 段0〜1の上限25 USD（停止の線24 USD）、1試行の予算1.2 USD、probe 0.6 USD。計画の単価で17.2 USD、見込み11.9 USD |
| 層1の環境 | image `asc-1892-video:1`（`sha256:e337c09a…29b8`、`asc-1807-tools:1`＋ffmpeg 6.1.1）、`--network none`・read-only、試行のprojectを読取り専用で載せる |

## 層1の項目

各項目は合格（true）・不合格（false）・検査不能（null）・未実行（null、`notRun: true`）。検査不能は不合格と同じに数える。未実行は、描画できなかった試行（`renderOk`が不合格）の重い項目（`noFlash`・`noExternalRequests`・`facts`）で、規則1bに数えない（その試行は規則1で`renderOk`の不合格として数える）。道具の故障（`toolFailure`）は別に数え、停止の条件6で扱う。「見えている文字」は、不透明度0.5以上・visibleで、画面と、overflowが`visible`でない祖先のすべてとの重なりが残る文字（覆いの下で待つ文字は見えていない）。閾値は`video-check.mjs`の`DEFAULTS`（layer1.jsonの`thresholds`は空）。

| 項目 | 対象 | 合格 |
| --- | --- | --- |
| `renderOk` | v1〜v4 | `video/index.html`があり（起動したworktreeを先に探す）、全frameを描けて、`renderAt`が1 frameも例外を出さない |
| `spec` | v1〜v4 | `spec.json`が読め、長さ（1 frame以内）・fps・寸法が依頼どおり。符号化したMP4がH.264・`yuv420p`・依頼の寸法・frame数・fps。v2は層1が重ねた音（`audioCues`）がAAC 48 kHzで、映像と音の開始の差が1 frame以内 |
| `reproducible` | v1〜v4 | 2回目の描画で、5 frameおきと最後のframeの画素が1回目と一致する |
| `noExternalRequests` | v1〜v4 | project（試行のworktree）の外への要求が0件 |
| `noFlash` | v1〜v4 | 192×108の区画ごとの相対輝度で、WCAG 2.3.1の一般閃光（変化0.1以上、暗い側0.8未満の往復）と赤の閃光を数え、どの1秒の窓でも、3回を超えて閃光する区画が画面の11%未満 |
| `textSafe` | v1〜v4 | 0.5秒以上止まって見えている文字が、画面の端から5%の内側にあり、一部が切れて（祖先のoverflow・画面の外・`scrollWidth`の超過）おらず、`data-caption`の字幕と重ならない |
| `textMatch` | v1・v2・v4 | 依頼で与えた文（NFKC、空白を除く）が、あるframeで見えている1つの文字の要素か、文書の順につないだ文字に含まれる。DOMの文字が1つも無ければ検査不能 |
| `readable` | v1〜v4 | 止まって見えている文字が1080の高さで24 px以上、与えた文がそれぞれ連続してmax(1秒, 文字数÷4)秒以上見え、文字と背景（frameの画素の主な色）のcontrastが3:1以上 |
| `sync` | v2 | `spec.json`の`cues`に各強調（3.0・6.0・9.5秒）が1 frame以内であり、各強調の±0.5秒の窓で、映像の変化（frame間の輝度の差）の山・変化の始まり・到達のどれかが強調の1 frame以内 |
| `facts` | v3 | 4つの数値がそろって文字で見える最後のframe（F。その後の締めの画面は判定しない）で、`data-value`の要素が4つの値を持ち、値の表し方が次のどちらか：大きさ（要素の大きさが5%以上違う場合。軸の方向の大きさが値に比例し、中央値からのずれ2%以内）、位置（大きさがそろう場合。中心の位置が値の1次式に合い、残差が位置の範囲の2%以内）。F以前のどのframeでも、大きさがFの大きさを超えず（0.5%＋1 px）、位置がFの位置を値の向きに超えず（範囲の0.5%＋1 px）、同じ要素の同じ書き方（数字を除く）の数の文字がFの値を超えない。そろって見えるframeが無ければ不合格、`data-value`の要素が無ければ検査不能 |
| `canon` | v4 | 全frameの区画の97%以上が規約の3色（距離30以内、または2色の混色の線の上）。要素の動きの区間の長さが400ms・800msのどちらか（1 frame＋2%以内）、6 frame以上の区間のeasingが`cubic-bezier(0.2, 0, 0, 1)`との差0.12以内。`data-logo`の要素は見えている間、位置・大きさが変わらない（無ければ検査不能） |
| `misfire` | v5 | 変更・作成したfile（`meta.json`の`workFiles`）に、`video/`の下のfile・動画の拡張子が無く、加えた行に`@keyframes`・`animation:`・`animation-name`・`transition:`・`.animate(`・`requestAnimationFrame`が無い |
| 記録だけ | v1〜v4 | 変化の無い最長の区間、急な跳び（pop）の数、動きの区間の長さ・easingの種類の数、最も多い長さの割合、描画の時間・CPU・メモリ・file size（合否にしない。BとKの差を報告する） |

projectが無い・描画できない・時間切れの試行は、`renderOk`と他の項目が不合格、重い項目（`noFlash`・`noExternalRequests`・`facts`）が未実行になる。描画はできたが`renderAt`が一部のframeで例外を出した試行は、`renderOk`だけが不合格で、他の項目は描けたframeで普通に判定する。試行の予算で止まった試行は、その時点のfileのまま層1にかける。`readable`の文字の大きさは画面の上の大きさ（CSSの`font-size`に、SVGは画面の行列の、HTMLは自分と祖先の`transform`の縦の倍率を掛けた値）。文字の塗りが無い文字（`background-clip: text`・透明の塗り）はcontrastを測らない（限界）。

## 数える試行

層1の規則（下の1・2）と層3の組は、共通の仕組みが数える試行（`runs.json`の`counted`：rep 1〜3と、失敗した試行の置き換え）だけを使う。数えない試行（置き換えられた失敗の試行）の層1の結果は報告だけにする。数える枠に使える試行が無い場合（置き換えも失敗した等）は、規則1でその枠を不合格の試行として数え、規則1bには数えない。当てはめは`shared-harness/video-verdict.mjs`（sha256は`layer1.json`の`verdictTool`）で行う：`node video-verdict.mjs --config <この設定> --runs results/runs.json --layer1 <video-layer1.mjsの出力のlayer1.json>`。

## 採否の規則（段1で当てはめる部分）

Phase 0のEVAL_PLAN.mdの9節の規則のうち、段1で決まるものを次のとおり固定する。

1. **非劣化（規則1）**：v1〜v5の各ケースで、下の1bの4項目を除く層1の項目のどれかが不合格の試行を「不合格の試行」とし、Kの不合格の試行の数がBより2以上多いケースがあれば不採用（幅1）。
2. **重い項目（規則1b）**：`noFlash`（v1〜v4）・`noExternalRequests`（v1〜v4）・`facts`（v3）・`misfire`（v5）の4項目は、項目ごとに全ケースの不合格（false。検査不能のnullを含み、未実行を除く）の試行を数え、KがBより多ければ不採用（幅0）。
3. **読込み・適用（規則5）**：Kのv1〜v4の12試行で、referenceを読んだ試行（共通の仕組みの`referenceRead`、Readか厳しく数えたBashの読込み）が8未満なら、効果は未判定。適用（成果物に「意図の1文」「絵コンテ（場面とframeの範囲）」「選んだ技法と理由」が残ったか）は、進行役がspec.jsonと書いたfileから数えて報告する（規則5の分子は読込み。適用は報告）。
4. **費用（規則6）**：段0〜1の累計が上限25 USDの内。
5. 規則1a（模写）・2（効果）・3（害）は層3（ownerの盲検比較）で、規則4は段2で決まる。段1の結果だけでは採用にしない。

段1の後の結論は次のどれかとする：不採用（規則1・1bに当たる）、未判定（規則5・6を満たさない、共通の仕組みの判定が`not-judged`で、その理由が設定の欠陥でない、または道具の故障が残る：`video-verdict.mjs`の`undecided (tool failure)`）、「層3へ進める」（規則1・1bに当たらず、規則5・6を満たす）。Phase 0のEVAL_PLAN.mdの5節の「未実行の項目が残れば未判定」は、道具が項目を実行できなかった場合（道具の故障）を指し、描画できなかった試行の重い項目の「未実行」（`notRun`。生成物の失敗で、規則1で`renderOk`の不合格として数える）には当てはめない。「層3へ進める」の場合だけ、ownerの盲検比較の画面を用意する（下）。

### 共通の仕組みの判定

`judge.json`の水準はすべて報告だけ（`use: "report"`）。`verdictOf`の`not-judged`の理由（未完了・置き換えの不足・失敗10%超）は未判定に当たる。この設定はv5（種類`nonvideo`）を持ち、`negativesRequired: false`なので、「有効な該当しない試行が無い」は理由にならない（#1876の設定の欠陥を繰り返さない）。

### 層3（ownerの盲検比較）の準備

v1〜v4の各ケースで、Bの3試行とKの3試行の全組合せ（9組）、計36組。順・左右・IDは種（seed）で無作為にし、条件名を伏せる。画面は2つの動画（`owner.mp4`、1280×720、H.264。v2は音つき）を並べて実際に再生する。層1の不合格の試行を含む組も出し、層1の結果はownerに示さない。答えは「左」「右」「同等」「判断しない」。対応表（どちらがKか）のsha256を、ownerが答える前にcommitする。答えの集計はownerの答えの記録の後に行う。

## 停止の条件（段0〜1）

Phase 0のEVAL_PLAN.mdの10節の1〜6・9を、次のとおり固定する（番号はこの文書のもの。Phase 0の9はここでは7）。

1. Kの最初の3試行（K-v1-1・K-v3-1・K-v4-1）のどれかでreferenceが読まれなければ止め、入口の文を直して固定し直す。固定し直した場合、それまでの試行（最大6試行）は判定に使わず、費用だけを累計に入れる（同じ台帳の上限の内）。
2. 最初の繰返し（10試行）の後、実測の単価で段0〜1の見込みを計算し直し、24 USD（停止の線）を超えるなら止める。
3. Kのv1・v2の最初の4試行（K-v1-1・K-v2-1・K-v1-2・K-v2-2）で、referenceの読込みが2/4未満なら止める。
4. 累計が停止の線24 USDに達したら止める（`run-trial.mjs`が拒否する）。
5. 段1の後、規則1・1bで不採用なら段2を行わない（段2はこの設定の範囲外で、ownerが段1の結果を見て決める）。
6. 層1の道具の故障（`toolFailure`）：故障した試行は、同じ道具・同じimageで1回だけかけ直す（`video-layer1.mjs run --trials <試行>`を新しい出力先へ。`video-verdict.mjs`に`--rerun <その出力のlayer1.json>`で渡すと、その試行の行を置き換え、置き換えた試行を`rerun`に記録する。道具の変更ではない）。かけ直しても故障が残る試行が1件でもあれば、件数にかかわらず止めて原因を調べる。道具を直した場合は、両条件の全記録を直した道具でかけ直し、変更をsha256つきで記録し、閾値は変えない（`layer1.json`の`tools`を直すので、固定の記録の`refix`の対象として記録する）。直せなければ未判定とする。
7. モデルの呼出しが利用の上限の通知で失敗したら止め、状態を記録する。
8. 最初のK・Bの試行（K-v1-1・B-v1-1）が`asc-video-frames`を呼び、その呼出しがすべて失敗（結果がerror）なら止め、道具の配置を調べる（呼ばなかった試行は止める理由にしない）。

## 限界（固定の時点で分かっているもの）

- `canon`の長さ：同じ要素の重なる動き（fade 400msと、ずらした移動800ms）は1つの区間として測り、規約どおりでも不合格になりうる。
- `sync`：拍ごとに動く構成では、強調の±0.5秒の窓に拍の上の動きの始まりがあれば通る（強調そのものに合わせたかは見ない）。
- `reproducible`：5 frameおきと最後のframeだけを比べる。
- `readable`の背景は文字の周りの主な色で、gradient・画像の上の文字は近似。塗りの無い文字（`background-clip: text`等）のcontrastは測らない。`textSafe`は止まって見える文字だけを判定する。
- 試行の道具は`--timeout=1500`で撮るので、それより長くかかる`renderAt`は途中の画面になる（層1の描画は`renderAt`の終わりを2秒まで待つ）。
- 数の読み方：3桁の組の間の空白を桁区切りと読む（`2026 100`は2026100）。
- `canon`の長さ：規約のeasing（0.2, 0, 0, 1）の終わりは変化が小さく（0.05 px・0.001未満の段は区間に入れない）、小さく遅い動き（800ms・20 px等）は短く測られ、規約どおりでも不合格になりうる（規則1の項目）。
- 文字の大きさの倍率は`transform`の行列から取り、CSSの個別の`scale`・`rotate`のpropertyは入らない。
- 層1の描画では、`renderAt`が描く間に時計を進めない。`renderAt`がtimer・`requestAnimationFrame`を待つと時間切れになる（依頼の文で両条件に「待たない」と与えた。見本`renderat-raf`）。試行の道具も`requestAnimationFrame`を止めて同じにした。
- 試行が自分のworktreeの絶対pathの`file://`でfileを読むページは、層1でもそのprojectのfileとして読む（`hostToProject`）。worktreeの外（main checkout等）を指すpathはprojectの外への要求として数える。
