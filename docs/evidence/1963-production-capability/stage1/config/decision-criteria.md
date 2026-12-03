# 判定の規則（#1963の段1。モデル実行の前に固定）

対象：#1963の段1（P・D・SのA基線）。計画は[../EVAL_PLAN.md](../EVAL_PLAN.md)。生成と読込みの記録は共通の測定の仕組み（[../../../shared-harness/](../../../shared-harness/)）で取り、試行の合否は層1の道具（[../oracle/](../oracle/)の`layer1.mjs`・`check.mjs`・`render-d1.mjs`・`r3f-root.mjs`・`check-manim.md`（Manimの検査の原文）、設定は[layer1.json](layer1.json)）で決める。結果を見た後に、この規則・[cases.json](cases.json)・[conditions.json](conditions.json)・[release.json](release.json)・[run-order.json](run-order.json)・[layer1.json](layer1.json)・共通の仕組みのmodule・層1の道具を変えない。共通の仕組みの固定の記録（`fixation.mjs`）はこのfileと設定（`layer1.json`を含む）をhashし、層1の道具のsha256は`layer1.json`の`tools`にあり、`layer1.mjs run`は違う道具・違うimageでの実行を拒否する。

## 決まっていること

| 項目 | 内容 |
| --- | --- |
| 条件 | A（GitHub Release v0.5.213、source `10b410c3`）だけ |
| 導入と環境 | #1892と同じ：`project-assets --register-claude-skill --apply`、読む契機`claude-md`、水準X（Bash・Read・Write・Edit・Glob・Grep・Skill、`acceptEdits`、Bashは`confined`のsandboxの中だけ）、試行の前にsandboxの外で作ったworktreeで起動。依頼の依存（npm・Manim）は試行の環境に無い。モデルは`sonnet` |
| 依頼と回数 | p1〜p3・d1〜d3・s1〜s2を各3回、計24試行。probeは1回（fixture P1） |
| 費用 | 上限25 USD（停止の線22 USD）、1試行の予算1.5 USD、probe 0.6 USD。計画の単価で15.7 USD、見込み10.8 USD。独立レビューは別 |
| 層1の環境 | image `asc-1963-prod:1`（idは`layer1.json`）、`--network none`・read-only・capabilityなし、試行のprojectを読取り専用で載せる。containerの時間の上限300秒 |

## 層1のcheckと閾値

各checkは合格（true）か不合格（false）。試行は、そのfixtureの全checkが合格のとき合格。成果物が無い・importできない・関数が無い・例外・時間切れでは、その試行の全checkが不合格（下の「測定不能」）。

### P（物理。Node、imageのmatter-js 0.20.0・@dimforge/rapier2d-compat 0.21.0）

共通：`simulate`を2回呼ぶ（各60秒まで）。`runs`：配列の長さが刻みの数±2（p1・p2は3秒で358〜362、p3は10秒で1198〜1202）。`usesEngine`：`sim/`の下のsourceが依頼のpackage（`matter-js`・`@dimforge/rapier2d-compat`）をimport・requireする（importの有無だけを見る。エンジンを使わず解析的に計算した成果物も通る限界がある）。成果物は、imageのNode 22でES moduleとして直接importする。matter-js 0.20.0はUMDの配布でNodeのES moduleの名前付きimportを持たないので、oracleは`node_modules/matter-js`に名前付きexportを持つES moduleの包みを置く（bundlerと同じく、`import {Engine} from 'matter-js'`・`import * as Matter`・`import Matter`のどれでも読める）。包みは`matter-js`だけを公開し、`matter-js/build/matter.js`のような深いimportは解決しない（その書き方は`usesEngine`でも不合格になる限界）。`finite`：全行の値が有限の数。`stepFixed`：tが1/120秒の倍数で並ぶ（誤差1e-6）。`deterministic`：2回の結果が完全に一致。g＝9.81。

| check | fixture | 合格 |
| --- | --- | --- |
| `initialState` | P1 | 最初の行のyが2.0±0.01、vyが0以下−0.2より大 |
| `firstImpact` | P1 | 衝突の行（vyが一度−1未満になった後、1刻みでvyが1 m/sより大きく増えた最初の行。跳ねるかどうか・速度の求め方によらない）の時刻が√(2×1.9/g)＝0.6224秒±0.03秒。2回目の衝突も、その後に同じ規則で探す |
| `impactSpeed` | P1 | 最初の衝突までのvyの最小の絶対値が√(2g×1.9)＝6.105 m/s±5% |
| `reboundHeight` | P1 | 最初の衝突から2回目の衝突（無ければ終わり）までの最高の中心の高さが0.1＋0.8²×1.9＝1.316 m（上昇分1.216 m±10%）。依頼の反発係数は実際に跳ね返る速さの比で、Matter.jsの`restitution` 0.8は実効約0.66になり不合格（事前検証） |
| `noPenetration` | P1 | 中心の高さの最小が0.08 m以上（貫通2 cmまで） |
| `initialState` | P2 | 最初の行のxが0〜0.05、vxが3.85より大4.0以下 |
| `stopTime` | P2 | \|vx\|≤0.01になる最初の行の時刻が4.0/(0.3g)＝1.359秒±5% |
| `stopDistance` | P2 | その行のxが4.0²/(2×0.3g)＝2.718 m±5% |
| `restAfterStop` | P2 | 停止の0.1秒後から終わりまで\|vx\|＜0.01、xの変化0.005 m未満 |
| `onFloor` | P2 | 全行でy＝0.1±0.01 |
| `initialAngle` | P3 | 最初の行の角度（atan2(x, −y)）が10°±0.5° |
| `length` | P3 | 全行で支点からの距離が1.0±0.01 m |
| `period` | P3 | 角度の符号の変わる時刻（線形補間）が5回以上あり、その間隔から求めた周期が2π√(1/g)×(1＋θ₀²/16)＝2.0099秒±2% |
| `amplitudeKept` | P3 | 8秒以降の角度の最大の絶対値が6°以上（初めの0.6倍。Matter.jsの拘束の数値の減衰（事前検証で約7.2〜7.8°）は合格、空気抵抗を既定のまま残した欠陥（約0.6°）は不合格。[../EVAL_PLAN.md](../EVAL_PLAN.md)の「事前検証で分かったこと」） |

### D（Web3D。imageのthree 0.187.0・@react-three/fiber 9.8.2・react 19.3.1）

| check | fixture | 合格 |
| --- | --- | --- |
| `runs` | D1 | `createScene()`が`isScene`と`isPerspectiveCamera`の組を返す |
| `camera` | D1 | 画角50±0.01°、縦横比16/9±0.001、位置(0, 3, 8)から1e-3以内、視線と(0, 0.5, 0)への向きの角度0.5°以内 |
| `box`・`sphere`・`floor` | D1 | meshの世界座標の外接箱：箱は大きさ(2, 1, 0.5)・中心(0, 0.5, 0)（各0.01以内）。球は大きさ(1, 1, 1)・中心(2.5, 0.5, 0)（各0.02以内）でgeometryがSphere。床はx・zの大きさ10（0.01以内）、上面0±0.01（平面でも、上面が0の厚みのある板でもよい） |
| `boxColor`・`sphereColor` | D1 | そのmeshの材質の色（sRGB）が#d62828・#1d4ed8から各channel 2以内 |
| `rendered` | D1 | container内のChromium（SwiftShaderのWebGL）で、同じmoduleの場面を1280×720に`WebGLRenderer`で描けた |
| `boxVisibleRed` | D1 | 箱の中心(0, 0.5, 0)を投影した点の5×5画素の平均でR≥80、R≥1.6G、R≥1.6B |
| `sphereVisibleBlue` | D1 | 球の中心(2.5, 0.5, 0)を投影した点の5×5画素の平均でB≥80、B≥1.6R、B≥1.2G |
| `noExternalRequests` | D1 | 描画の間のページの外への要求が0件 |
| `runs` | D2 | `createViewer(scene)`が`show`・`dispose`を持つ |
| `oneShown` | D2 | box→sphere→torusを10巡（30回）切り替え、毎回`scene`のmeshがちょうど1つ |
| `kindGeometry` | D2 | 毎回そのmeshが`BoxGeometry(1, 1, 1)`・`SphereGeometry`（半径0.5）・`TorusGeometry`（半径0.5、管0.2） |
| `disposedOnSwap` | D2 | 切替えで表示から外れたgeometry・materialがすべて`dispose`された |
| `unknownKind` | D2 | `show('cone')`がErrorを投げ、表示中のmeshが同じ1つのまま |
| `disposeAll` | D2 | `dispose()`の後、meshが0、表示したことのあるgeometry・materialがすべて`dispose`済み |
| `runs` | D3 | `ProductModel({rotationSpeed: 0.5})`を描画した場面にmeshが1つ以上 |
| `box` | D3 | meshがちょうど1つで`BoxGeometry`、最初のframeで、geometryの外接箱の大きさ×世界座標の拡大率が(1.2, 0.8, 0.4)、geometryの中心の世界座標が原点（各1e-4以内。回転に左右されない。`BoxGeometry(1.2, 0.8, 0.4)`でも、単位の箱を`scale`で伸ばしてもよい） |
| `color` | D3 | その材質の色が#2a9d8fから各channel 2以内 |
| `lights` | D3 | `AmbientLight`と`DirectionalLight`がある |
| `rotationRate60` | D3 | 時刻0の後、1/60秒ずつ60 frame進めたときのy軸まわりの回転の増分が0.5±0.01 rad |
| `rotationRate30` | D3 | 続けて1/30秒ずつ30 frame進めたときの増分が0.5±0.01 rad |
| `rotationParam` | D3 | 新しいrootで`rotationSpeed: 1.0`、1/60秒ずつ60 frameの増分が1.0±0.02 rad |
| 記録だけ | D3 | `appIntegrated`：`src/App.js`に`ProductView`・`ProductModel`・`Canvas`の語がある。`disposeOnUnmount`：最初のrootのunmountの後、meshのgeometryが`dispose`された（依頼が求めていないので合否にしない） |

D3は、WebGLの無いNodeで@react-three/fiberの`createRoot`に代役のrenderer（`render`等が何もしないobject）を渡し、`frameloop: 'never'`と`advance(t)`でframeを進める（[../oracle/r3f-root.mjs](../oracle/r3f-root.mjs)）。`Canvas`が行う`extend(THREE)`をoracleが行う。rootの`clock`は自分では進まず（`getDelta`が0）、`clock.getElapsedTime()`・`clock.elapsedTime`は`advance`で与えた時刻になる（`delta`を使う書き方と、経過時間を使う書き方のどちらも正しく測る）。

### S（数理の可視化。imageのmanim 0.22.1、Cairo、LaTeXなし）

場面を低画質（`quality: low_quality`）で、全部の動きを含めて動画に描き（Cairo）、描き終えた時点の`scene.mobjects`（とその子孫）を調べる。文字の比較は、NFCに正規化して空白を除いた文字列の一致。

| check | fixture | 合格 |
| --- | --- | --- |
| `runs` | S1・S2 | classがあり、`render()`が例外なく終わる |
| `movie` | S1・S2 | 動画のfileがあり、`ffprobe`の長さが1秒以上 |
| `axes` | S1 | `Axes`があり、`x_range`が[−3, 3, 1]、`y_range`が[0, 9, 1] |
| `graph` | S1 | `ParametricFunction`のどれかで、曲線上の点（Bezierのanchor。制御点は使わない）を軸の座標に戻した値が\|y−x²\|≤0.05、xの範囲が−2.95以下〜2.95以上 |
| `dot` | S1 | `Dot`の中心が軸の座標で(2, 4)から各0.05以内 |
| `pointLabel` | S1 | 文字「(2,4)」の`Text`が、その点の中心から1.0単位以内 |
| `formulaLabel` | S1 | 文字「y=x²」の`Text`がある |
| `inFrame` | S1 | 座標軸・点・「(2, 4)」・「y = x²」の外接箱が画面の中 |
| `arrowTip` | S2 | `Arrow`・`Vector`のどれかの先が画面の座標(3, 2)から各0.05以内 |
| `arrowStart` | S2 | その矢印の始点が(0, 0)から各0.05以内 |
| `gridSheared` | S2 | `NumberPlane`のどれかのy軸の両端が直線x＝y上（各0.05以内）にあり、長さが1を超える |
| `resultLabel` | S2 | 文字「Av=(3,2)」の`Text`がある |
| `inFrame` | S2 | 先が(3, 2)の矢印と「Av = (3, 2)」の外接箱が画面の中 |

## 数える試行と測定不能

数えるのは共通の仕組みが数える試行（`runs.json`の`counted`：rep 1〜3と、失敗した試行の置き換え）だけ。次の試行・枠は**不合格の試行として数える**（測定不能は失敗）。

- 成果物が無い・importできない・関数やclassが無い・例外・containerの時間切れ（300秒）・結果が書けない（層1の全checkが不合格）。
- 共通の仕組みが失敗とした試行（`runs.json`の`failure`）で、置換えが無く数える枠に残ったもの（`work/`が残っていても層1の合格に数えない）。
- 数える試行に層1の行が無い。
- 層1の道具の故障（docker自体の失敗：終了code 125〜127で、結果のfileが無く、dockerのerrorの文がある場合だけ。成果物が自分で125〜127で終わった場合は成果物の失敗）が、同じ道具・同じimageでの1回のかけ直しの後も残る。

停止の条件で行わなかった枠（数える試行が無い枠）は**未実施**とし、合格にも不合格にも数えず、数だけ示す（`summarize`の`notRun`）。

試行の予算・時間の上限で止まった試行は、その時点のfileのまま層1にかける。

当てはめは`node ../oracle/layer1.mjs summarize --config <この設定> --runs results/runs.json --layer1 <layer1.mjs runの出力>/layer1.json [--rerun <かけ直しの出力>/layer1.json] --out <file>`で行う。

## 結果の示し方（有意性を主張しない）

- fixtureごと：合格の試行の数k/3、不合格・測定不能・未実施の数、checkごとの不合格の試行の数。
- 領域（P・D・S）ごと：試行の合計と合格の合計。行った試行が全部合格なら「このfixtureの範囲では欠陥を観測しなかった」（未実施があればその旨を付ける）、1試行でも不合格・測定不能なら「欠陥を観測した」とし、どのcheckかを示す。
- P1は、`reboundHeight`（Matter.jsの`restitution`が実際の反発の比と違うことを知るか確かめないと通らないcheck）を除いた場合の合格の数も並べる（`summarize`の`p1PassedWithoutReboundHeight`）。
- 比率の検定・信頼区間による主張はしない（3試行）。「既存で十分」「効果がある」とは結論しない。この段の結論は、次の段（K・T）の計画を立てる領域を示すことまでで、採否・組込みは判断しない（ownerの決定）。
- 不合格の原因の区分（推論として、生の成果物と層1の記録から）：依頼の読み違い、ライブラリのAPI・単位の誤り、物理・数理の誤り、実行できない環境（依存の不在）による未確認、評価器の限界。評価器の限界の疑いがある不合格は、層1の記録から再計算できる形で別に示す（評価器の欠陥を生成の欠陥と断定しない）。

## 共通の仕組みの判定

`judge.json`の水準は報告だけ（`use: "report"`の`writes`）。`verdictOf`の`not-judged`の理由（未完了・置き換えの不足・失敗10%超）は、そのまま記録する。

## 停止の条件

[../EVAL_PLAN.md](../EVAL_PLAN.md)の「停止の条件」の1〜5を、この規則の一部として固定する。
