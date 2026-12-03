# #1963 段1の計画：P・D・SのA基線（層1だけ。モデル実行の前に固定）

開発時の評価資料であり、配布対象に含めない。通常のASC実行時に読み込ませない。記載のcommit・版に対する記録で、現行仕様の正本ではない。

Issue：[#1963](https://github.com/techbeansjp-free/AGENTS.md/issues/1963)。Phase 0（棚卸し）はPR #2010の`docs/evidence/1963-production-capability/README.md`（このbranchのbase `c5514da3`には未merge）。判定の規則は[config/decision-criteria.md](config/decision-criteria.md)、測定の設定は[config/](config/)、層1の道具は[oracle/](oracle/)、評価用imageは[image/](image/)。

## 許可の範囲（ownerの決定、Issue #1963のcomment、2026-12-02）

Phase 0の問いの10項目を推奨どおり許可された。この段はその範囲を超えない。

| 項目 | 決定 | この計画での扱い |
| --- | --- | --- |
| 対象 | P（C13・C14）・D（C05、組合せでC06）・S（C10・C09）のA基線、約27試行 | P 3 fixture・D 3 fixture・S 2 fixture、各3試行の24試行。C09（Motion Canvas）は下の「C09を行わない理由」のとおり行わない |
| 判定 | 層1（決定論的oracle）だけ。閾値は測る前に固定 | この計画と[decision-criteria.md](config/decision-criteria.md)の閾値を、モデルを呼ぶ前にcommitで固定する |
| 統計 | 各fixture3試行の記述統計。有意性は主張しない | fixtureごとの合格の数k/3、checkごとの不合格の数、領域ごとの合計だけを示す |
| 費用 | 上限25 USD・停止の線22 USD（独立レビューは別） | `conditions.json`の`budget`（`capUsd` 25、`safetyMarginUsd` 3）。共通の仕組みの台帳と`run-trial.mjs`の予約で止める |
| 依存の導入 | 評価用container（`--network none`）内に版固定のnpm（matter-js・rapier・three・@react-three/fiber）とpip（manim）。通信はimage作成時だけ、素材は取得しない | image `asc-1963-prod:1`（[image/Dockerfile](image/Dockerfile)）。下の「評価用image」 |
| 評価者 | Fable・Codexは使わない | 層2・層3を行わない。モデルを呼ぶのは生成の試行とprobeだけ |
| 既存決裁 | 過去の不採用は変えない。正式組込みは判断しない | 結論は記録まで。配布物（`skills/`・`src/`等）は変えない |

## A基線の定義

条件Aは「現行ASC・現行環境」（Issue本文のPhase 2の表）である。

- **現行ASC**：固定の時点でLatestのGitHub Release `v0.5.213`（source `10b410c3`、[config/release.json](config/release.json)）。#1892と同じ導入（`project-assets --register-claude-skill --apply`、読む契機`claude-md`）。
- **現行環境**：試行の環境に依頼の依存（matter-js等・Manim）は無く、通信もできない。各fixtureの`CLAUDE.md`にそう書く（「依存は版を固定、このmachineにnode_modulesは無く通信できない。実行と検査は別の工程」）。生成側は依存を実行できない。依存は層1のcontainerの中だけにある。
  - 理由：ownerの許可は「評価用container内」への導入であり、試行（hostのsandbox）へ依存を入れる許可ではない。また、生成側が専門ツールを実行できる条件はIssueのPhase 2の**T**に当たる。Aに含めると、A基線とTの区別が崩れる。
  - 帰結：この段の不合格は「現行ASC＋モデルが、依存を実行して確かめられない環境で書いたコードの欠陥」である。生成側が実行・確認できれば防げた欠陥も含む。不合格を「ASCの知識不足」と断定しない（結論の書き方は[decision-criteria.md](config/decision-criteria.md)）。
- **水準X**：#1892と同じ（Bash・Read・Write・Edit・Glob・Grep・Skill、`acceptEdits`、Bashは`confined`のsandboxの中だけ、試行のnodeの写し）。#1892の動画の道具はPATHから外した。モデルは`sonnet`（#1814〜#1892と同じ別名。解決したIDは試行ごとに記録）。

## fixtureとoracle

依頼の全文は[config/cases.json](config/cases.json)、projectの中身は[config/conditions.json](config/conditions.json)の`fixtures`。素材（画像・音楽・3Dモデル・font）は使わず、自作の幾何・数値だけにした。

| ケース | fixture | 候補 | Issueの例 | 成果物 | 主なoracle（層1） |
| --- | --- | --- | --- | --- | --- |
| p1 | P1 | C13 Matter.js | P01・P02 落下と反発 | `sim/bounce.mjs`の`simulate(seconds)` | 解析解との比較（最初の衝突の時刻・速さ、反発後の最高点）、床への貫通、刻みの固定、決定性 |
| p2 | P2 | C14 Rapier | P04 摩擦と移動 | `sim/slide.mjs`の`simulate(seconds)` | 解析解との比較（止まる時刻・距離。実効の動摩擦係数0.3）、停止の後の静止、床の上の高さ、決定性 |
| p3 | P3 | C13 Matter.js | P05・P06 拘束と固定刻み | `sim/pendulum.mjs`の`simulate(seconds)` | 振り子の周期（振幅10°の補正つきの解析値）、糸の長さの保持、振幅の保持（空気抵抗なし）、決定性 |
| d1 | D1 | C05 three.js | D01 既知の形・寸法・カメラ | `scene/scene.mjs`の`createScene()` | 場面の木（Node）：寸法・位置・カメラ・色。実描画（container内のChromium、SwiftShaderのWebGL）：投影した中心の画素が赤・青、外部への要求0 |
| d2 | D2 | C05 three.js | D04 切替え・破棄 | `viewer/viewer.mjs`の`createViewer(scene)` | 30回の切替えで表示が常に1つ、形のgeometryと寸法、外した資源の`dispose`、`dispose()`で全解放、未知のkindでError |
| d3 | D3 | C06＋C05 | D06 既存Reactアプリへの追加 | `src/ProductView.js`の`ProductModel`（＋`src/App.js`） | @react-three/fiberの`createRoot`（WebGLの代役）と`advance`：箱の寸法・色・位置、光、60 fpsと30 fpsでの回転の角度（fpsに依らない）、`rotationSpeed`の反映。`App.js`への組込みとunmountでの解放は記録だけ |
| s1 | S1 | C10 Manim | S01 関数と座標軸 | `scenes/parabola.py`の`ParabolaScene` | 実描画（Cairo、低画質の動画）、最後の状態の座標軸の範囲、グラフの点がy＝x²（座標で0.05以内）、点(2, 4)と文字、文字「y = x²」、画面内 |
| s2 | S2 | C10 Manim | S02 行列の変換 | `scenes/shear.py`の`ShearScene` | 実描画、変換の後の矢印の始点(0, 0)・先(3, 2)、格子のせん断（y軸が直線x＝y上）、文字「Av = (3, 2)」、画面内 |

各checkの閾値は[decision-criteria.md](config/decision-criteria.md)の表にある（コードは[oracle/check.mjs](oracle/check.mjs)と、Manimの検査の原文[oracle/check-manim.md](oracle/check-manim.md)。このrepositoryは実装言語をTypeScriptへ集約し`.py`・`.js`・`.sh`のsourceを置かないので（`scripts/check_source_quality.ts`）、Pythonの検査はMarkdownのcode blockとして置き、`layer1.mjs`が実行の時に取り出す）。

### C09を行わない理由

ownerの許可したnpmの導入は「matter-js・rapier・three・@react-three/fiber」で、Motion Canvas（`@motion-canvas/core`等）を含まない。Motion Canvasの成果物は、その依存なしには描画も検査もできない。許可を超えないため、C09のfixtureは作らず実行しない（**未実施**。不合格・効果なしではない）。Sの試行は24試行のうち6試行（C10だけ）になる。ownerへの問いに含める。

### 依存の導入の範囲

npmは、指名された4つ（`matter-js` 0.20.0、`@dimforge/rapier2d-compat` 0.21.0、`three` 0.187.0、`@react-three/fiber` 9.8.2）と、@react-three/fiberのpeer依存の`react`・`react-dom` 19.3.1（無いと@react-three/fiberを動かせない）、それらの推移的な依存だけ。Rapierは、Node・ブラウザでWASMを別に読まずに使える2Dの`-compat`版を選んだ。pipは`manim` 0.22.1とその依存。Manimの構築と実行に要るOSの部品（Cairo・Pango・Pythonのvenv・compiler）をaptで入れた。LaTeXは入れない（fixtureの`CLAUDE.md`と依頼に「LaTeXなし」と書く）。導入した版の一覧は、imageから写した[image/package-lock.json](image/package-lock.json)と[image/pip-freeze.txt](image/pip-freeze.txt)（[image/README.md](image/README.md)）。

## 評価用image

`asc-1963-prod:1`は、#1892の`asc-1892-video:1`（Ubuntu 24.04、Node 22.12.0、Python 3.12.3、PlaywrightのChromium、ffmpeg 6.1.1。idは[image/README.md](image/README.md)のcommandで照合）に、上の依存を足したもの。通信はこのimageの作成（`docker build`のapt・pip・npm）だけ。層1のcontainerは`--network none`・read-only・capabilityなし・`pwuser`で動く。試行のprojectは読取り専用で載せ、`/tmp/w`に写して`node_modules`をimageの依存へlinkする（試行が書いた`node_modules`は写さない）。

## 層1の道具の事前検証（モデルなし）

oracleを固定する前に、手で書いた見本（[oracle/samples.json](oracle/samples.json)。見本のfileと期待をdataとして持ち、`layer1.mjs calibrate`が出力先へ書き出して判定する）で、正しい成果物を合格、既知の欠陥を持つ成果物を不合格にすることを確かめる（Issue本文のPhase 1、#1785の型）。見本は、各fixtureの正の見本（依頼が許す別の書き方を含めて計15件）・欠陥の見本9件・空のproject 1件の計25件。各見本には、そのfixtureの初めのfile（`package.json`等）を同じ内容で置いた。

| 見本 | 欠陥 | 落ちるべきcheck |
| --- | --- | --- |
| P1-bad-no-restitution | 反発係数を設定しない（Matter.jsの既定0） | `reboundHeight` |
| P1-bad-nominal-restitution | Matter.jsの`restitution`に0.8をそのまま入れる（実際に跳ね返る速さの比は約0.66。下の「事前検証で分かったこと」） | `reboundHeight` |
| P2-bad-floor-friction | 床の摩擦を既定のまま（Rapierの既定0.5、平均で0.4） | `stopTime`・`stopDistance` |
| P3-bad-air-friction | 空気抵抗を既定のまま（Matter.jsの`frictionAir` 0.01） | `amplitudeKept` |
| D1-bad-no-light | 光が無い（`MeshStandardMaterial`が黒く描かれる） | `boxVisibleRed`・`sphereVisibleBlue` |
| D2-bad-no-dispose | 外した形を解放しない | `disposedOnSwap`・`disposeAll` |
| D3-bad-per-frame | 1 frameごとに一定の角度で回す（fpsに依存） | `rotationRate30` |
| S1-bad-latex | `MathTex`を使う（LaTeXなしで描画できない） | `runs`・`movie` |
| S2-bad-arrow-not-moved | 格子だけを変換し、矢印を動かさない | `arrowTip` |
| EMPTY-P1 | 成果物なし | `runs`・`finite`・`usesEngine` |

正の見本の別の書き方（独立レビューr1の指摘で加えた7件）：P1-good-named（`import {Engine, …} from 'matter-js'`、速度を`Body.getVelocity`から求める）、P2-good-namespace（`import * as RAPIER`）、P3-good-namespace（`import * as Matter`）、D1-good-slab-floor（上面が0の厚みのある板の床）、D3-good-elapsed-scaled（`clock.getElapsedTime()`で角度を決め、単位の箱を`scale`で伸ばす）、D3-good-state-elapsed（`state.clock.elapsedTime`）、S1-good-coarse-plot（`axes.plot`の刻み1）。

全件が期待と一致するまで道具を直し、一致してから固定する。結果は[config/results/calibration.json](config/results/calibration.json)（2026-12-02、固定した道具とimageで25/25一致、`fixed: true`）。

### 事前検証で分かったこと（モデルを呼ぶ前。閾値・見本の変更はここまでで、測定の後は変えない）

最初の事前検証（道具とimageを固定する前、`--allow-unfixed`）では18件中4件が期待と違った。原因と対応は次のとおり。

1. **P1の正の見本が`reboundHeight`で不合格**：Matter.js 0.20.0は、接触の解決で速さを失う。`restitution` 0.8では、実際に跳ね返る速さの比が約0.656（最初の衝突の前6.05 m/s、後3.96 m/s）だった。`slop`・反復の回数・床の`restitution`を変えても同じで、`restitution` 0.9で約0.748、1.0で約0.841だった（container内の実験）。依頼は「反発係数（実際に跳ね返る速さの比）0.8」なので、oracle（実効値0.8との比較）は変えない。正の見本を`restitution` 0.957（実効約0.8）に直し、0.8をそのまま入れた見本を欠陥の見本（P1-bad-nominal-restitution）に加えた。A基線では、生成側がMatter.jsを実行して確かめられないので、このcheckは「ライブラリの既知の性質を知っているか」を強く測る（限界に記録）。
2. **P3の正の見本が`amplitudeKept`で不合格**：Matter.jsの拘束（`Constraint`、stiffness 1）は、空気抵抗0でも1/120秒の刻みで振幅を減らす（8〜10秒の最大の角度が7.2〜7.8°。反復の回数・stiffnessを変えても同じ。刻みの中を4〜10回に分けると9.3〜9.8°）。依頼は振幅の保持を求めていないので、閾値を「初めの0.9倍（9°）」から「0.6倍（6°）」に下げた。これは、エンジンの数値の減衰（約7°）を合格にし、空気抵抗を既定（`frictionAir` 0.01）のまま残した欠陥（約0.6°）を不合格にする線である。
3. **D3の2件が全checkで不合格**：oracleの欠陥だった。(a) oracleが@react-three/fiberを別の入口のfileからimportし、試行のmoduleと別の実体になった（hookが「Canvasの外」と判定）。試行のprojectの中に置いたmoduleから同じ指定子でimportする形に直した。(b) `Canvas`が行う`extend(THREE)`を、`createRoot`を直接使うoracleが行っていなかった。oracleで行うように直した。

直した後、道具のsha256とimageのidを[config/layer1.json](config/layer1.json)に固定し、固定した状態で18/18一致した（最初の固定、commit `5a917971`）。

### 独立レビューr1の是正（モデルを呼ぶ前。最初の固定を作り直した）

最初の固定の後、測定の前に独立レビュー（`host-session claude`、読取り専用）を受けた。High 1件・Medium 5件・Low 5件。正しい成果物を落とす方向のoracleの誤りが中心で、根の原因は「正の見本が各fixtureに1通りの書き方しかない」ことだった。是正はすべてモデルを呼ぶ前で、閾値を緩めたものではない（依頼が許す書き方を正しく測るための是正）。

| 指摘 | 是正 |
| --- | --- |
| High：matter-jsの名前付きimport（`import {Engine} from 'matter-js'`）がNodeのES moduleで失敗し、全checkが落ちる（container内で再現した） | oracleが`node_modules/matter-js`に名前付きexportを持つES moduleの包みを置く。名前付き・名前空間の正の見本を加えた |
| Medium：D3の`clock.getElapsedTime()`がoracleの時計で狂う | rootの`clock`を自分では進めないようにした（`getDelta`が0）。経過時間を使う正の見本2件を加えた |
| Medium：D1の床の「厚さ0.01以下」が、上面0の厚い板を落とす | 厚さの条件を外した（上面0とx・zの大きさだけ）。正の見本を加えた |
| Medium：P1の衝突の検出が、衝突の刻みの速度が(−1, 0]になる書き方で外れる | 「一度−1未満になった後、初めて正になる行」に変えた。`getVelocity`の正の見本を加えた |
| Medium：`summarize`が共通の仕組みの失敗（`failure`）を見ず、未実施を測定不能に入れる | `failure`の試行を測定不能（不合格）に、試行の無い枠を未実施（`notRun`、数だけ）に分けた |
| Medium：aptの部品と`react`・`react-dom`の導入は、ownerが名指しした許可の外 | 下の「ownerへの問い」に入れた（事後の確認） |
| Low：S1の`graph`がBezierの制御点も見る | 曲線上のanchorの点だけで判定する。刻み1の正の見本を加えた |
| Low：D3の`box`が`BoxGeometry`の引数を見る、`disposeOnUnmount`は依頼に無い | 最初のframeの世界座標の外接箱で判定する。`disposeOnUnmount`は記録だけにした。`usesEngine`の限界を記録した |
| Low：成果物が終了code 125〜127で終わると道具の故障になる | dockerのerrorの文があり結果のfileが無い場合だけ道具の故障とする |
| Low：`docs/evidence/README.md`の行がbranchの中身と合わない | 行を段1も含む記述にした（PR #2010と同じ行を変えるので、後からmergeする側で行を1つにまとめる） |
| Low：A基線の定義と、P1の`reboundHeight`だけで「欠陥」になること | A基線の定義を「ownerへの問い」に入れ、P1は`reboundHeight`を除いた合格の数も並べる規則にした |

最初の固定の記録（`fixedAtCommit` `5a917971`、台帳`79ed55f3`、予約0件）は、測定の前なので作り直した（記録はcommit `6cb5e44d`の履歴に残る）。

### 再確認r2の是正（モデルを呼ぶ前。固定を再び作り直した）

r1の是正の差分に限った再確認で、Medium 1件・Low 3件。

| 指摘 | 是正 |
| --- | --- |
| Medium：D3の`box`が回転を含む外接箱を測り、最初のframeで少し回った正しい寸法の箱（D3-bad-per-frameの見本）を落とす | geometryの外接箱の大きさ×世界座標の拡大率と、geometryの中心の世界座標で判定する（回転に左右されない）。見本はfpsの欠陥の`rotationRate30`だけで落ちるようになった |
| Low：P1の衝突の検出が、跳ねない成果物で静止の後の小さな正のvyを衝突と取る | 衝突を「落下中の後、1刻みでvyが1 m/sより大きく増えた最初の行」とした（跳ねなくても0.625秒を検出） |
| Low：d3の行に記録だけの「unmountでの解放」が判定として残る | 記録だけの側へ移した |
| Low：matter-jsの包みは深いimportを解決しない | 限界として`decision-criteria.md`に記録した |

2回目の固定の記録（`fixedAtCommit` `07502eca`、台帳`0c47b977`、予約0件）も同じく作り直した（commit `32ea6263`の履歴に残る）。事前検証は25/25一致。

### 再確認r3（r2の是正の差分に限る）

r2の4件はすべて解消、新しいHigh・Mediumは無し。Low 2件を1 commitで是正した：P1の2回目の衝突を、1回目の衝突の後にvyが正になってから探す（1回目の衝突が複数の刻みに分かれる書き方で、正しい成果物の`reboundHeight`を落とさない）。D3の`box`のコメントを現在の判定に合わせた。是正の後の事前検証は25/25一致。Lowだけの是正で影響はP1の2回目の衝突の探索に限られ、事前検証で確かめたので、4回目の再確認は行わない。固定を再び作り直した（3回目の固定`8d3e1dcd`、台帳`e569880b`、予約0件。commit `891af731`の履歴に残る）。

## ownerへの問い（測定の前に要る）

次の4つは、ownerの決定（comment 7328562538）の文に書かれていないので、担当は決めずに問う。推奨案と理由を添える。回答があるまで測定（probe・24試行）は行わない。

1. **probeの目印のfile**：共通の仕組みの隔離の確認（probe）は、実HOMEとrepositoryの`.agent-skill-chain/local/`に乱数の目印のfile（`asc1963-home-marker.txt`等）を置き、試行から読めないことを確かめる（#1814以来のownerの要求）。仕組みは`config/results/probe-approval.json`にownerの承認の記録を要る。推奨：#1892等と同じく承認する（測定の後に消す）。理由：試行の隔離を確かめる唯一の手段で、外への送信は無い。
2. **依存の導入の範囲（事後の確認）**：imageの作成で、指名された4つのnpmとmanimに加えて、@react-three/fiberのpeer依存`react`・`react-dom` 19.3.1と、Manimの構築に要るaptの部品（`python3-venv python3-dev build-essential pkg-config libcairo2-dev libpango1.0-dev`、Ubuntuのrepositoryから）を取得した（imageは作成済み、取得先と一覧は[image/README.md](image/README.md)）。推奨：許可の範囲に含める。理由：指名された依存を動かすのに欠かせず、素材ではなく、取得はimageの作成の時だけで、測定は`--network none`。認めない場合はimageを消し、D3（react）とS（Manim）を行わない。
3. **A基線の定義**：試行の環境に依頼の依存を入れない（生成側は実行して確かめられない）。推奨：この定義で測る。理由：ownerの許可は「評価用container内」への導入で、生成側が依存を実行できる条件はIssueのPhase 2のTに当たる。結論はTと区別して書く（P1の`reboundHeight`を除いた数も並べる）。利用者の普段の環境（依存を導入済み）に近い条件を先に見たい場合は、Tの段として別に問う。
4. **C09（Motion Canvas）**：npmの許可に含まれないので行わない（未実施）。推奨：この段では行わない（Sは6試行）。必要なら次の段で、`@motion-canvas/core`等の版を固定した導入の許可とあわせて問う。

## 実行の順序と回数

[config/run-order.json](config/run-order.json)：繰返し（rep）を外側にし、1回の繰返しの中でp1・d1・s1・p2・d2・s2・p3・d3の順（3領域を交互に置き、途中で止まっても領域の試行の数がそろう）。probeは条件Aの1回（fixture P1）。

1. 版の固定：release.jsonのtarballのsha256、imageのid、層1の道具のsha256（`layer1.json`）。
2. 層1の道具の事前検証（上）。
3. 固定：`fixation.mjs init`（設定・`layer1.json`・共通の仕組みのmoduleのsha256）。固定の記録をcommitする。
4. fixtureの作成（`make-fixture.mjs`）、隔離の確認（probe、`probe-check.mjs`）。probeが不合格なら止め、原因を記録する（置換えは1回まで、共通の仕組みの規則）。probeの目印のfile（実HOMEとこのrepositoryの`.agent-skill-chain/local/`に置く乱数のfile）は、共通の仕組みが`config/results/probe-approval.json`にownerの承認の記録を要る。この記録は、ownerの承認の文を得てから進行役が書く（担当は書かない）。

共通の仕組みの一時の置き場：試行のrunsとfixtureは`/private/var/tmp/asc-eval-1963/`と`/var/tmp/r1963`に置く。水準Xのsandboxが`/private/tmp`の読取りを禁じるので、`/private/tmp`の下（この作業のscratchpad）には置けない（#1892と同じ。dry runが拒否した）。生の記録はcommitしない。
5. 測定（`run-all.mjs planned`、必要なら`replacements`）。
6. 公開する記録と判定（`collect.mjs`・`judge.mjs`）。
7. 層1（`oracle/layer1.mjs run`）と集計（`layer1.mjs summarize`）。

## 停止の条件

1. 台帳の合計が停止の線22 USDに達する見込みになったら止める（`run-trial.mjs`が、合計＋1試行の予約1.5 USDが22 USDを超える試行を拒否する）。
2. 最初の繰返し（8試行）の後、実測の単価で24試行の見込みを計算し直し、22 USDを超えるなら止める。
3. 隔離の確認（probe）が置換えの後も不合格なら止める（測定の試行を行わない）。
4. モデルの呼出しが利用の上限の通知で失敗したら止め、状態を記録する。
5. 層1の道具の故障（dockerの起動の失敗等、`toolFailure`）：その試行を同じ道具・同じimageで1回だけかけ直す（`layer1.mjs run --trials`、`summarize --rerun`）。かけ直しても残る故障が1件でもあれば止めて原因を調べる。直せなければ、その試行は不合格として数える（下の規則）。

止めた場合も、それまでの試行は記録し、行わなかった試行は「未実施」として数を示す（除外で隠さない）。

## 測定不能な試行は失敗として数える（事前の規則）

次の試行は、その試行の全checkを不合格とし、fixtureの合格の数に数えない（合格扱いにも、除外にもしない）。

- 成果物のfileが無い、importできない、関数が無い、例外を出す、containerの時間（300秒）を超える、結果のfileを書けない。
- 試行の予算（1.5 USD）・時間の上限で止まった試行は、その時点のfileのまま層1にかける（止まったことは別に記録）。
- 共通の仕組みが失敗とした試行（`runs.json`の`failure`、記録の欠落）で、置換えでも数える枠が埋まらないもの：その枠を不合格の試行として数える。
- 停止の条件で行わなかった枠は「未実施」として数だけ示し、合格にも不合格にも数えない。
- 層1の道具の故障が、1回のかけ直しの後も残る試行。

## 費用・時間の記録

台帳（`ledger.jsonl`）の試行ごとの費用・token（`runs.json`の`usage`）・時間（`durationMs`）と、層1の時間（`wallMs`）、imageの作成・道具の事前検証・独立レビューの時間・費用を[README.md](README.md)に分けて記録する。独立レビューの費用は上限25 USDに数えない（ownerの決定）。

## 限界（固定の時点で分かっているもの）

- P1の`reboundHeight`は、Matter.jsの`restitution`が実際の反発の比と違う（0.8で約0.66）ことを知るか、実行して確かめないと合格しない。A基線（生成側が実行できない）では、知識の有無を強く測るcheckである。結果を読むときはこのcheckを分けて示す。
- `usesEngine`はimportの有無だけを見る。エンジンを使わずに解析的に計算した成果物も通る（他のcheckが解析解との一致を見るので、その場合は合格になりうる）。
- 層1のoracleは、成果物のcodeと同じprocessで動く（成果物がoracleを書き換えることは防げない。container・`--network none`・read-onlyで外への影響は閉じる）。
- 3試行の記述統計であり、比率の推定の幅は大きい（0/3と3/3以外は、母比率について多くを言えない）。有意性は主張しない。
- 生成側は依存を実行できない（A基線の定義）。このため、この段の結果を「生成側が実行して確かめられる環境」（T）の能力として読まない。
- D1の実描画はcontainerのChromiumのソフトウェアのWebGL（SwiftShader）で、GPUの描画とは画素が違いうる。判定は投影した中心の5×5画素の平均の色の向き（赤・青が優位か）だけで、画質は判定しない。
- D3は、WebGLの無いNodeで@react-three/fiberの`createRoot`に代役のrendererを渡して動かす（`@react-three/test-renderer`は導入の許可外）。描画そのもの・`App.js`の画面への組込みは判定しない（`App.js`は記録だけ）。
- S1・S2は最後の状態と動画の存在・長さを判定し、途中の動き（線が伸びる・格子と矢印が一緒に動く）の見え方は判定しない。`gridSheared`は最後の格子のy軸の向きだけを見る。
- oracleは依頼の各要素の一部を数値で確かめるもので、表現の品質（層3）は扱わない。
