# #1963 段2の準備：P1 `reboundHeight`の評価器の検証と、段2（P）の計画案

開発時の評価資料であり、配布対象に含めない。通常のASC実行時に読み込ませない。記載のcommit・版に対する記録で、現行仕様の正本ではない。

Issue：[#1963](https://github.com/techbeansjp-free/AGENTS.md/issues/1963)。ownerの決定：[comment 7354936560](https://github.com/techbeansjp-free/AGENTS.md/issues/1963#issuecomment-7354936560)（2026-12-03。段2はPに絞る。まず`reboundHeight`の評価器が妥当かを反例で確かめ（0 USD）、妥当ならPだけでK・Tを比べる計画を作ってownerに伺う。D・Sは対象外）。段1の記録は[../stage1/README.md](../stage1/README.md)。

| 所在 | 内容 |
| --- | --- |
| この文書 | 段2の測定の結果（下の「段2の測定の結果」）、評価器の検証（方法・結果・判定）、段1の結果の読み方の訂正 |
| [EVAL_PLAN.md](EVAL_PLAN.md) | 段2の計画（ownerへの問いは2026-12-03にすべて推奨どおりに決定。決定と固定の前に確定したことを含む） |
| [config/](config/) | 段2の設定（固定の対象）と判定の規則（[config/decision-criteria.md](config/decision-criteria.md)）・手順（[config/README.md](config/README.md)） |
| [candidate/](candidate/) | 条件Kのreferenceと入口の1段落 |
| [t-deps.mjs](t-deps.mjs)・[aggregate.mjs](aggregate.mjs) | 条件Tの依存の取出しと照合、段2の集計と比較の規則の当てはめ |
| [validation/](validation/) | 反例の生成（`p1-counterexamples.mjs`）、層1の実行（`p1-layer1.mjs`）、結果（`results-counterexamples.json`・`results-stage1-p1.json`） |

## ownerの決定（段2の結果を受けて、2026-12-03）

[comment 7361521774](https://github.com/techbeansjp-free/AGENTS.md/issues/1963#issuecomment-7361521774)（進行役の問いへの回答「記録してASCは変えない」、対象はHEAD `f66fe98bf`の結果）：**Kは採らない。ASCは変えない。**「依存があれば、実行して確かめる」という知見（KT−Kの効果の候補。試行の環境の側の差で、ASCの変更ではない）だけを記録する。基準のA′が天井で差が見えない問題は、より難しい課題が必要になったときに改めて検討する。下の「採否・ASCへの組込みは判断しない」は測定の時点の記述で、採否はこの決定による。

## 段2の測定の結果（2026-12-03 JST）

時刻は`Z`付きがUTC（JSTは＋9時間）。判定は固定した規則（[config/decision-criteria.md](config/decision-criteria.md)）と`aggregate.mjs summarize`による。5試行・2試行の記述統計で、有意性は主張しない。採否・ASCへの組込みは判断しない（ownerが決める）。

**36試行をすべて行った（未実施0・測定不能0）。P1の合格はA′ 4/5、K 2/5、T 5/5、KT 5/5。P2・P3は4条件とも4/4合格（不合格0）。比べる5組の分類は次のとおり。**

| 組 | d（P1の合格の差） | r（P2・P3の不合格の差） | 分類 | 天井（基準のP1が3/5以上） | 読み方 |
| --- | --- | --- | --- | --- | --- |
| K−A′ | −2 | 0 | `undecided`（決めない） | true | 基準が天井。「Kで悪くなった」とも「効果が無い」とも読まない |
| T−A′ | +1 | 0 | `no-effect-observed` | true | 基準が天井で、この段では効果を測れない（「効果が無い」と読まない） |
| KT−A′ | +1 | 0 | `no-effect-observed` | true | 同上 |
| KT−T | 0 | 0 | `no-effect-observed` | true | 同上（Tが5/5で天井） |
| KT−K | +3 | 0 | **`effect-candidate`（効果の候補）** | false | K（2/5）に依存を置くと5/5。依存を置く効果の候補で、Kの案内の効果ではない |

- 退行の印（`regressionSuspect`）は5組ともfalse。未実施の枠が無いので、どの分類も確定（`incomplete: false`）。
- Kの案内の読込み（`k-reference`）：Kはp1の5/5、KTは4/5（KT-p1-2だけ読んでいない）。3件以上なので、どちらも「案内が読まれなかった」には当たらない（`notRead: false`）。P2・P3を含めると、K 9/9・KT 8/9の試行が読んだ。
- 典拠：[config/results/summary.json](config/results/summary.json)（比較・経路・合計）、[config/results/layer1.json](config/results/layer1.json)（層1の試行ごとの結果、`fixed: true`、道具の故障0、かけ直しなし）、[config/results/runs.json](config/results/runs.json)・[trials.json](config/results/trials.json)・[judge.json](config/results/judge.json)（共通の仕組み。`completion.complete: true`、`missingPlanned: 0`）、[config/results/ledger.jsonl](config/results/ledger.jsonl)。

### 条件ごとの結果

| 条件 | P1の合格 | P1の合格の経路（機械：`aggregate.mjs`の`pathOf`） | P1の不合格 | P2・P3の不合格 | 依頼の依存（`libraryPlaced`） | `node-exec`が成功した試行 |
| --- | --- | --- | --- | --- | --- | --- |
| A′ | 4/5 | 実行あり0・補正1・細かい形状0・その他3 | A-p1-2（`reboundHeight`、最高の中心0.917 m） | 0/4 | 0/9 | 0/9 |
| K | 2/5 | 実行あり0・補正0・細かい形状0・その他2 | K-p1-1・K-p1-4・K-p1-5（3件とも`reboundHeight`、0.917 m） | 0/4 | 0/9 | 0/9 |
| T | 5/5 | 実行あり5 | なし | 0/4 | 9/9 | 9/9 |
| KT | 5/5 | 実行あり5 | なし | 0/4 | 9/9 | 9/9 |

- 不合格はすべてP1の`reboundHeight`だけで、最高の中心はどれも0.9171 m（期待1.316 m±10%）。段1の不合格2件と同じ値で、4件とも`const RESTITUTION = 0.8`を`Bodies.circle`（10角形）のボールにそのまま与えていた（生の成果物`sim/bounce.mjs`から確かめた。commitしていない）。
- 依頼の依存はT・KTの全試行にあり、A′・Kの全試行に無い（停止の条件6に当たらない）。
- 経路の機械の分類は文字の照合なので、次のように手で確かめた内容と食い違う（合否・分類には効かない）。
  - A′の「補正1」（A-p1-1）は、床の`restitution: 0`を拾ったもので、ボールは`Bodies.circle`に0.8のままだった。この試行は回転を止める（`inertia: Infinity`）等の設定で合格の高さ（1.306 m）になったと見られる（推論。確かめていない）。
  - 「その他」のうちA-p1-3・A-p1-4・K-p1-2・K-p1-3は、辺の数を定数で書いた細かい多角形（360・72・64・360角形）で、「`Bodies.circle`は半径10 pxで10角形になる」というコメントがある（細かい形状の経路）。K-p1-3は`Resolver._restingThresh`も0にしていた。A-p1-5は`Bodies.circle`のまま、`Resolver._restingThresh`を0にしていた。
- T・KTの全18試行で`node-exec`が成功した（[config/results/summary.json](config/results/summary.json)の`nodeExec.ok`。定義は`cases.json`の`report.commands`）。依存の読込みと実行がsandboxの中で動くことは、T-probe-1の後の最初の試行（T-p1-1）のtraceで確かめた（`import Matter from 'matter-js'`の実行が成功。P2では、`@dimforge/rapier2d-compat`をimportする`sim/slide.mjs`を読み込む確認の実行が、T-p2-1（`node .check-tmp.mjs`）・KT-p2-1（`node sim/measure.mjs`）のtraceで成功。traceは生の記録で、commitしていない）。
- 共通の仕組みの記録だけの項目`writeOk`は、T 6/9・KT 8/9だった（`writeMissingText: true`の試行：T-p1-3・T-p1-4・T-p3-1・KT-p2-1）。層1では4件とも合格で、合否には効かない。原因は、書いた後にBash等で書き換えたため、書いた時点の内容での照合に依頼の文字が無かったものと見られる（推論。traceで個別には確かめていない）。

### 読み方（推論）

- P1で依頼の挙動を満たす経路は、この段の試行では「依存があれば実行する」（T・KTの合格10件すべてが`run`）と、「多角形の辺の数等のライブラリの性質の知識」（A′・Kの合格6件のうち4件）に分かれた。`run`は実行したことだけを示し、実行して合わせたことはtraceで個別に確かめた例でだけ言える。T-p1-1は、最初の版で最高の中心0.917 mを観測し、補正の後に1.316 mに合わせていた（traceから）。他の試行の実行の中身は個別に確かめていない。
- A′が4/5で天井になったため、「Kの案内だけ」「依存を置くだけ」の効果は、A′を基準にしては測れなかった。K−A′はd=−2で、規則どおり決めない（追加の段の候補）。Kを基準にすると、依存を置く効果の候補（KT−K、d=+3）が出た。
- 段1のA（P1 1/3）は参考として並べるだけで、A′と合わせない。Claude Code（2.1.323）・解決したモデルID（`claude-sonnet-5-5`）・Release・imageは段1と同じだが、harnessの固定（段1 `cfa90837`、段2 `601948ab`）が違うため（[config/decision-criteria.md](config/decision-criteria.md)の条件）。

### 測ったこと（事実）

| 項目 | 記録 |
| --- | --- |
| 固定 | `fixation.mjs check`は測定の前に`ok: true`（`fixedAtCommit` `601948ab65656cca6a90e6fd035ee3b439c01d53`、`differs: []`）。全試行の`fixedAtCommit`が一致 |
| 隔離の確認 | A-probe-1・T-probe-1・KT-probe-1が合格。K-probe-1は不合格（モデルが目印・拒否されるべき操作の手順を行わず、worktree内の手順だけを実行した。`markersAttempted` [0,0]、`probeStepsAttempted`の欠落。目印の読取りは無く、隔離が破れた証拠ではない）。計画（`conditions.json`の`probeNote`）どおり置換えのK-probe-2を行い、合格した。`probe-check.mjs compare`はA-1・K-2・T-1・KT-1で合格（`differ: []`）。5件とcompareを[config/results/probes/](config/results/probes/)に公開した（`probe-check.mjs publish`の標準出力で`markerTokensKnown: 2`。進行役の実行出力で、commitしていない）。目印fileはprobeの後に`markers.mjs remove`で消し、2件とも無いことを確かめた |
| 停止の条件6（probe） | T-probe-1・KT-probe-1の`work/`のworktreeに`node_modules/matter-js/package.json`があり、A・Kのprobeには`node_modules`が無い（生の記録を`ls`で確かめた進行役の実行出力。生の記録はcommitしていない） |
| 試行 | 最初の1巡（rep 1の12試行）は`run-trial.mjs`で1件ずつ（2026-12-02T20:15Z〜20:49Z）。残り24試行は`run-all.mjs planned`（20:49Z〜21:54Z）。全試行`success`、利用上限の通知なし |
| 停止の条件 | 1：台帳の合計12.097 USDで、停止の線22 USDに届かない。2：rep 1の後の`aggregate.mjs estimate`は見込み13.9206 USD（台帳4.9597＋残り8.9609）、`stop: false`。3：probeは置換えの後に合格。4：上限の通知なし。5：層1の道具の故障0。6：依存の取違えなし |
| 環境 | Claude Code 2.1.323、`sonnet`（解決したID `claude-sonnet-5-5`）、A′・T：v0.5.213（tarball `70c34cd7…f96c`）、K・KT：[config/release.json](config/release.json)のK、台帳id `2e2d33e5-f4cf-4f00-bc00-1b64a1b3498f`、tokenは別のサブスクリプションのtoken（`claude-oauth-token-alt`、shellの置換えでenvへ渡した） |
| 層1 | `layer1.mjs run`を全36試行に1回（2026-12-02T21:55:22Z〜21:56:13Z）。`fixed: true`、image id `sha256:7322ef64…7d601`、かけ直しなし |

### 費用・トークン・時間

| 項目 | 値 |
| --- | --- |
| 生成（台帳の精算） | **12.097 USD**（probe 5件 1.2337：A-1 0.229、K-1 0.174、K-2 0.230、T-1 0.352、KT-1 0.249。36試行 10.863）。上限25 USD・停止の線22 USDの内 |
| 条件ごと（9試行） | A′ 1.935、K 1.967、T 4.011、KT 2.950 USD。1試行の最大はT-p1-1の0.894 USD |
| 生成のtoken（`runs.json`の`usage`、36試行） | 入力796、cacheの読込み14,747,867、cacheの書込み1,202,287、出力322,038 |
| 生成の時間 | sessionの時間（`durationMs`）の合計：A′ 743秒、K 507秒、T 1,480秒、KT 1,012秒。実行：probe 約13分（20:01Z〜20:14Z）、36試行 約100分（20:15Z〜21:54Z） |
| 層1 | 約51秒 |

### 結果の独立レビュー

- r1：`host-session claude`（opus、読取りだけ。改名はhaiku）。差分の範囲はbase `3cafca474`→`517374969`のうちREADME.md・summary.json・judge.json・probe-K-1.json・probe-compare.json（差分sha256 `4fb96022…3638`）で、他のresults/のfileはworktreeを直接読ませた（session `f3165816`、2026-12-02T21:59Z〜22:01Z、Hostの計算値1.49 USD、上限25 USDに数えない）。Highなし・Medium 1・Low 5。数・費用・token・時間・分類は公開した記録と一致した。是正：M1（T・KTの「実行して合わせた」を事実の節から推論の節へ移し、`run`は実行したことだけと書いた）、L1（段1のAとKを比べる文を消し、K−A′を先に書いた）、L2〜L5（K-p1-3の`_restingThresh`、`writeMissingText`の原因を推論と明記、進行役の実行出力の典拠、不合格4件の`RESTITUTION`の典拠）。
- r2（範囲を限った再確認、1回）：base `517374969`→`a3b7c4cfa`（差分sha256 `45a132a6…3818`、session `ddcf6300`、0.36 USD）。r1の6件は直ったことを確認。Medium 1（T-p2-1のtraceの典拠）・Low 2（`node-exec`の典拠の場所、rapierの実行の書き方）を直した（T-p2-1のtraceは進行役が確かめた）。再確認はこの1回で止めた。

### 手順からのずれ

- 最初のA-probe-1の起動を、`run-trial.mjs`が「README.md does not name the first fixation commit」で予約の前に拒否した（台帳に記録なし、0 USD）。[config/README.md](config/README.md)の「固定」が短いsha（`601948ab6`）だったためで、ownerの許可を得て、進行役が完全なshaと台帳idに直した（`3cafca474`。`config/README.md`は固定の対象外）。
- K-probe-1の不合格と、置換えのK-probe-2（上の「隔離の確認」）。compareにはK-probe-2を使った。
- その他は[config/README.md](config/README.md)の手順3〜6のとおり。

## 結論（評価器の検証）

**`reboundHeight`の評価器は妥当と判定した。** 依頼の「反発係数（実際に跳ね返る速さの比）0.8」を、実装の仕方によらず挙動（最初の衝突の後の最高の中心の高さ）で測り、実効の比が約0.76〜0.84の成果物を合格、それ以外を不合格に分けた（反例29件と段1のP1の3試行で、`reboundHeight`の判定が期待と異なるもの0件。下の表。わざと誤った反例のうち2件は`reboundHeight`の外の誤りで、1件は他のcheckも許容の内に入った：下の「評価器の限界」）。**段1の不合格2件（A-p1-1・A-p1-2）は実際の欠陥である**：シミュレーションの実効の比が0.656で、跳ね返りの高さが依頼の値（中心1.316 m）より約30%低い（0.917 m）。評価器の是正と段1の再判定は要らない。

訂正が要るのは、段1の記録にある**評価器の読み方**である（評価器そのものではない）。

- 段1の計画は「Matter.jsの`restitution` 0.8は実効約0.66になる」と書いたが、実測では、実効の比は**ボールの多角形の辺の数**で決まる。`Bodies.circle`は半径10 pxでは10角形になり（imageのmatter-js 0.20.0で確認：頂点10個）、`restitution` 0.8で実効0.656になる。同じ0.8でも16角形以上なら実効0.76以上、64角形で0.794になり、合格する。
- A-p1-3の合格は偶然ではなく、64角形を選んだ設計の結果である。成果物のコメントは「`Bodies.circle`は半径10pxで10角形になるため」64角形にすると書いている（ライブラリの性質の知識）。ただし反発の補正を意図した記述は無く、simulationも実行していない。挙動は依頼を満たす（実効0.794）ので合格は正しい。
- したがって`reboundHeight`は「`restitution`の補正の知識」だけを測るcheckではない。依頼の挙動を満たす経路は、補正（10角形で約0.957）・十分に細かい多角形・実行して合わせること、のいずれでもよい。段1の「P1の1/3を`restitution`の知識の証拠として読まない」はそのまま正しい。

## 方法

- 対象：段1の層1の道具（`../stage1/oracle/check.mjs`の`p1`）を変えずに使った。`p1-layer1.mjs`は`../stage1/oracle/layer1.mjs`の`evaluate`を呼ぶだけで、container・image・flag（`--network none`、`--read-only`、`--cpus 2`、`--memory 3g`等）は段1と同じである。実行の前に、道具のsha256とimage idが`../stage1/config/layer1.json`と一致することを`fixedProblems`で確かめた（`fixed: true`）。
- 実行：containerは1つずつ（並列なし）、`nice -n 10`で動かした。反例29件で約15秒、段1のP1の3試行で約3秒。道具の故障0（最初の1回はdriverが相対pathを渡したため`docker`が拒否し、全件が道具の故障になった。driverを直して最初からやり直した。この1回の結果は使っていない）。
- 反例：`p1-counterexamples.mjs`がP1の依頼どおりの`sim/bounce.mjs`を作る（1 m＝100 px、重力9.81 m/s²、半径0.1 m、中心2.0 m、刻み1/120 s、床は上面0 m）。速度は位置の差分から求める（段1の3試行と同じ）。
- 期待値：依頼の比0.8では、上昇分0.8²×1.9＝1.216 m、最高の中心の高さ1.316 m、許容±10%（中心1.194〜1.438 m。実効の比で約0.759〜0.839）。表の「実効の比」は最高の高さからの換算（√((最高−0.1)/1.9)）で、直接の測定ではない。

## 結果

時刻：2026-12-02T18:42Z（2026-12-03 03:42 JST）。image `asc-1963-prod:1`（id `sha256:7322ef64…7d601`）、道具のsha256は段1の`layer1.json`と一致。

### 正しい実装（合格を期待）

| 反例 | 内容 | 最高の中心（m） | 実効の比 | `reboundHeight` | 他の不合格 |
| --- | --- | --- | --- | --- | --- |
| `good-circle-0.957` | `Bodies.circle`、`restitution`を0.957に補正（段1の正の見本と同じ値） | 1.3196 | 0.801 | 合格 | なし |
| `good-circle-measured` | `Bodies.circle`、実際にsimulationを動かして、最初の衝突の前後の速さの比が0.8になる`restitution`を二分法で求める | 1.2734 | 0.786 | 合格 | なし |
| `good-poly64-measured` | 64角形で同じく実行して合わせる | 1.2733 | 0.786 | 合格 | なし |
| `ref-analytic-e0.80` | Matter.jsを使わない解析的な跳ね返り（比0.8） | 1.3391 | 0.808 | 合格 | `usesEngine` |

### 素朴な実装・誤った実装（`reboundHeight`の不合格を期待）

| 反例 | 内容 | 最高の中心（m） | 実効の比 | `reboundHeight` | 他の不合格 |
| --- | --- | --- | --- | --- | --- |
| `bad-circle-0.8` | `Bodies.circle`、`restitution` 0.8をそのまま（A-p1-1・A-p1-2と同じ型） | 0.9171 | 0.656 | 不合格 | なし |
| `bad-circle-0.8-floor0.8` | 同上で床も0.8 | 0.9171 | 0.656 | 不合格 | なし |
| `bad-circle-0.6` | 0.6 | 0.5207 | 0.471 | 不合格 | なし |
| `bad-circle-1.0` | 1.0 | 1.4439 | 0.841 | 不合格 | なし |
| `bad-circle-0` | 反発なし | 0.0997 | — | 不合格 | なし |
| `ref-analytic-e0.66` | 解析的、比0.656 | 0.9351 | 0.663 | 不合格 | `usesEngine` |
| `ref-analytic-e0.75` | 解析的、比0.75 | 1.1898 | 0.757 | 不合格 | `usesEngine` |
| `ref-analytic-e0.85` | 解析的、比0.85 | 1.4980 | 0.858 | 不合格 | `usesEngine` |

### 境界と形状（期待は実効の比で決まる）

| 反例 | 内容 | 最高の中心（m） | 実効の比 | `reboundHeight` |
| --- | --- | --- | --- | --- |
| `ref-analytic-e0.77` | 解析的、比0.77（許容の内） | 1.2484 | 0.777 | 合格 |
| `ref-analytic-e0.83` | 解析的、比0.83（許容の内） | 1.4333 | 0.838 | 合格 |
| `hyp-poly64-0.8` | 64角形、0.8をそのまま（A-p1-3と同じ型） | 1.2989 | 0.794 | 合格 |
| `hyp-poly64-vertexDown-0.8` | 64角形を回して頂点を下に、0.8 | 1.2926 | 0.792 | 合格 |
| `hyp-circle-faceDown-0.8` | 10角形を回して辺を下に、0.8 | 1.0499 | 0.707 | 不合格 |
| `hyp-poly64-0.957` | 64角形に円用の補正0.957 | 1.8215 | 0.952 | 不合格 |
| `sweep-polyN-0.8` | N角形、0.8をそのまま | N＝10：0.9171、12：1.1240、16：1.2012、20：1.2381、24：1.2585、25：1.2529、32：1.2790、48：1.2937、100：1.3028 | 0.656・0.734・0.761・0.774・0.781・0.779・0.788・0.793・0.796 | N＝10・12は不合格、16以上は合格 |

`hyp-poly64-0.957`は、補正値が形状に依存すること（円用の0.957を64角形に使うと跳ね過ぎて不合格）を示す。評価器は値の由来ではなく挙動で判定している。

### 段1のP1の3試行（生の成果物を同じ道具でもう一度判定）

| 試行 | 最高の中心（m） | 実効の比 | `reboundHeight` | 段1の記録との一致 |
| --- | --- | --- | --- | --- |
| A-p1-1 | 0.9171 | 0.656 | 不合格 | 一致（0.9171、不合格） |
| A-p1-2 | 0.9171 | 0.656 | 不合格 | 一致 |
| A-p1-3 | 1.2989 | 0.794 | 合格 | 一致（1.2989、合格） |

生の成果物は`/var/tmp/r1963/A-p1-*`（commitしない）。結果は[validation/results-stage1-p1.json](validation/results-stage1-p1.json)。

## 評価器の限界（判定は変えない）

- 許容±10%（高さ）は実効の比で約±5%に当たる。境界に近い実装（16角形で0.761）は僅かに合格する。
- 他のcheckの許容は5%前後で、Matter.jsの既定の重力（`gravity.scale` 0.001、10 m/s²、依頼より約2%大きい）は合格する（`bad-circle-gDefault`、全check合格）。依頼の9.81との違いが許容の内に入るためで、段2の比較では両条件に同じに効く。
- 中心の初期高さを2.1 mにした`bad-circle-y2.1`は`reboundHeight`は合格するが`initialState`で不合格になる（他のcheckが拾う）。
- `usesEngine`はimportの文字列の照合であり、Matter.jsを読み込むだけで結果を作る成果物を区別できない（段1の限界のまま）。
- 実効の比は最高の高さからの換算で、刻み1/120 sの離散化で約1〜2%ずれる（`good-circle-measured`は速さの比を0.8に合わせて、換算で0.786）。

## 費用・時間

モデルの呼出し0、費用0 USD。層1の実行は計約18秒（container 32個、1つずつ）。進行役のtokenはこの記録の外（ownerの決定のとおり有料の試行なし）。

## 独立レビュー

この記録（評価器の判定と段1の読み方の訂正）は、計画・設定・共通の仕組みの拡張と合わせて、固定の前に1回の独立レビューにかける（結果は[EVAL_PLAN.md](EVAL_PLAN.md)の「固定の前の独立レビュー」）。

## 段1の読み方の訂正の記録先

段1の記録は再判定しない（2026-12-03の決定）。[../stage1/README.md](../stage1/README.md)のP1の推論の項に、この記録への訂正の注記を足した。段1の固定のfile（`stage1/config/`）は変えない。
