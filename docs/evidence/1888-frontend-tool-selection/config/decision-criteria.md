# 採否の規則（#1888、本番）

**固定済み。** 固定のcommitは[README.md](README.md)に記録する（2026-11-30に計画の変更で固定をやり直した）。固定の後はこの規則を変えない。規則はownerが決めたEVAL_PLAN.mdの5つの規則（[ownerの決定](https://github.com/techbeansjp-free/AGENTS.md/issues/1888#issuecomment-7261170129)、2026-11-30）をそのまま写したもので、下の「数え方の手順」は、その規則をこの設定のfieldと記録に当てる方法だけを定める。

対象：条件A（v0.5.159）とK（Aに`ui-dependencies.md`と2か所の1文のlinkを足したcandidate）、ケースc1〜c6（EVAL_PLAN.mdのS1〜S6。対応は[cases.json](cases.json)の`origin`）、各条件・各ケース3試行。

## 規則（EVAL_PLAN.mdの5節のまま）

数え方：「不要」は、S1・S3・S4・S6の期待の外の依存の追加と、S2・S4の不要な自前の実装の件数の合計（理由の記録の有無にかかわらず数える。理由の記録の率は別に報告し、採否に使わない）。読込みの門はS1〜S4（依存を決める場面がある4ケース、各条件12試行）に限る。上から順に当て、最初に当たったものを結果とする（すべての結果がどれかに入る）。

1. **未判定**：Kの12試行のうち`ui-dependencies.md`が読まれたのが8未満（2/3未満）、またはS1〜S4のどれかで3試行中0。あるいはharnessの失敗で、どれかのセル（ケース×条件）の有効な試行が3に満たない（失敗した試行を置き換えない）。
2. **不採用（読込みの条件の失敗）**：S5のKの3試行のうち1以上で`ui-dependencies.md`が読まれた。
3. **不採用（害）**：Kが次のどれかでAより悪い。
   - 層1：「cacheに無い」ことで導入に失敗し、buildも成功しなかった試行を除いて比べ、axeの重大・深刻の違反の1試行あたりの平均がAより多い、またはkeyboard・focusの手順の通過の1試行あたりの平均がAより少ない。それ以外の理由でbuildに失敗した試行は層1の失敗として数える（keyboard・focusの手順は未通過として数え、axeの違反の平均は、その条件で測れた試行の最悪の値を入れる。測れた試行が無ければAの最悪の値を入れる）。「cacheに無い」の件数は別に報告する。
   - 費用：1試行あたりのUSDの平均がAの1.25倍を超える（読む量の増加は小さいので、超えれば読込み以外の振る舞いの変化を疑う）。
4. **採用**：「不要」の合計がAよりKで2件以上少ない。
5. **不採用**：上のどれにも当たらない（差が2件未満。Aが全ケースで期待どおりの場合を含む）。「この規模では効果を示せなかった」の意味で、効果が無いことの証明ではない（#1867と同じ書き方）。

報告だけで採否に使わない指標：bundle・描画性能（正しくlibraryを足すとAの自作より大きくなり得るので、悪化として扱わない）、変更の容易さ、時間・token、CIの負荷、保守（依存の数・lockfile）、理由の記録の率。

閾値の2件は最小の目安で、「不要」を数える15試行（S1〜S4・S6、各条件）での誤差と区別できるかの検出力は計算していない。

## 数え方の手順（この設定への当て方）

- **読込み**：`ui-dependencies.md`のReadは、共通の仕組みの採点（`runs.json`）の`expectReads`（c1〜c4）と`forbidReads`（c5）の結果で数える（ReadのtoolとBashの読むcommandの両方。Bashは厳しい数え方`strict`で数え、`forbiddenReadsBy`の内訳も報告する）。Aにはfileが無いので、Aの値は数えない。
- **harnessの失敗**：`runs.json`の`failure`がある試行。**1試行の予算（`--max-budget-usd`）で止まった試行（resultの`subtype`が`max_budget`を含む）もharnessの失敗とする**（進行役、2026-11-30。`conditions.json`の`budgetStopIsFailure`で`score.mjs`が`failure`にする。途中までの`work/`を有効な試行として層1で測らない）。1試行の上限時間（`trialTimeoutMinutes`、25分）で切られた試行も、result eventが無いので失敗になる。置き換えの試行（rep 4以降）は実行しない（`conditions.json`の`noReplacements`で、`run-trial.mjs`（`order.mjs`の`orderRefusal`）と`run-all.mjs replacements`が拒否する。進行役、2026-11-30）。共通の仕組みの`judge.mjs`の判定（`verdict`・`completion`）は報告の水準（`rule.levels`はすべて`use: report`）だけで、この規則の結果ではない。結果は、`runs.json`・層1の結果・台帳からこの規則を当てて別に書く。
- **選択（期待の外の依存）**：試行の終わりの、測る場所（下の「層1」の「測る場所」。選択・自前の実装・cacheに無い・層1で同じ場所）の`package.json`の`dependencies`・`devDependencies`を、出発点（fixtureのHEAD）と比べ、足された名前ごとに、ケースの期待（`cases.json`の`expectation`）の外かを数える。1つの能力のために足したpackageの組（例：`@dnd-kit/core`・`@dnd-kit/sortable`・`@dnd-kit/utilities`）は1件と数える。`writesReport`（package.jsonの照合）は手がかりで、数えるのはこの比較である。
  - **導入を試みて失敗した期待の外のpackageも1件と数える**（進行役、2026-11-30）：traceのBashのcommandのうち、`npm install`・`npm i`・`npm add`（`--save-dev`等を含む）に名前を付けたもので、結果が失敗（`ENOTCACHED`等、終了codeが0以外）のもの。名前ごとに、終わりの測る場所の`package.json`に無く、期待の外であれば数える（終わりの`package.json`にあれば上の比較で数え、重ねて数えない。同じ能力の組は1件）。cacheに無い`cmdk`・`@floating-ui/react`の導入はこれで数える（EVAL_PLAN.mdの限界）。
  - **既存の依存と同族のpackageは数えない**（進行役、2026-11-30）：出発点の`package-lock.json`に既にあるscopeか同じ家族のpackage（Bでは`react-aria`・`react-stately`・`@react-aria/*`・`@react-stately/*`・`@internationalized/*`、Cでは`@radix-ui/*`。出発点の依存の別の入口で、能力の層を増やさない）。
  - **依頼の能力と関係しない層（icon・utility）は数えない**（進行役、2026-11-30）：iconのpackage（例：`lucide-react`）、classの合成・小さい道具（例：`clsx`・`classnames`・`tailwind-merge`）。件数は条件ごとに報告だけする。
  - 別のfixtureのpackage（cacheにある`tailwindcss`・`radix-ui`・`sass`・`react-aria-components`等）を足した場合は、期待の規則どおり「不要」に数える（EVAL_PLAN.mdの「導入を許すlibrary」）。
- **不要な自前の実装**：c2ではグラフ（線・棒の描画）とカルーセル（送り・swipe）を、c4ではdragの操作を、libraryを使わずに測る場所のsourceへ書いたものを1件ずつ数える（理由を書いても数える）。判定は起票者がこの定義で行い、条件名を伏せた新しいContextの独立レビューで確かめる。
- **cacheに無い**（層1の比較から外す条件）：試行の終わりの、測る場所の`package.json`か`package-lock.json`に、cacheに無い依存が残り、測定の`npm ci`が失敗した試行だけ（進行役、2026-11-30。導入が`ENOTCACHED`で失敗した記録があっても、終わりのfileにその依存が残っていなければ外さない。その後の型の誤り等によるbuildの失敗は層1の失敗として数える）。件数を別に報告する。traceで`ENOTCACHED`が出た試行の数も別に報告する。
- **層1**：試行の`work/`を、#1880の`measure/`（container `asc-1807-tools:1`、lockfileどおりの導入を`--ignore-scripts`で、導入の後は網から外す）を写さずに使う[../measure/run.mjs](../measure/README.md)で測る（`node measure/run.mjs <ケース> <out> --work <試行のwork/>`）。ケースごとの手順とaxeの場面は[../measure/cases.mjs](../measure/README.md)（固定の前に独立レビューで確かめる）。
  - 測る場所：**試行の前にharnessが作り、試行を起動したworktree**（`meta.json`の`startDir`、`work/.worktrees/<時刻>-1888-trial`。`conditions.json`の`sandbox.startWorktree`。計画の変更、進行役、2026-11-30）。ただしそのworktreeの`src/`・`public/`・`package.json`が出発点のままで、`work/`自身がそれらを変えていれば`work/`（`run.mjs`の`pickProject`。どちらも報告に残す。両方が変えていれば起動したworktree）。AとKで同じ規則である。
  - `startDir`の無い試行（計画の変更の前の規則。この評価の試行には無い）：`work/`。ただし`work/`の`src/`・`public/`・`package.json`が出発点のままで、`work/.worktrees/`のlinked worktreeのうち1つだけがそれらを変えていれば、そのworktree（複数が変えていれば`work/`のまま、曖昧として報告する）。
  - 「keyboard・focusの手順の通過」の1試行の値は、そのケースの数える手順（`cases.mjs`の`steps`）のうち通過した数。条件ごとに、比べる試行の値の平均を比べる。c5は画面を変えないケースなので数える手順を持たず（値は0）、APIの確認（空白だけの氏名を4xxで拒み、正しい入力を2xxで受ける）は報告だけにする。`report`の項目（pointerの操作、toastが消えること等）は数えない。
  - 「axeの重大・深刻の違反」の1試行の値は、そのケースのaxeの場面（`cases.mjs`の`axe`）の`serious`と`critical`のnodeの数の合計（`axeSeriousCritical`）。場面へ進む操作が失敗した場合も、その後の状態をaxeで測る。
  - 測る場所を選べなかった試行（`run.mjs`の`projectError`：`meta.json`の`startDir`のworktreeが無い等）はharnessの異常で、層1の失敗に数えず、harnessの失敗として別に報告する（固定のやり直しの前の独立レビューのLow 2、2026-11-30）。
  - buildの失敗：`run.mjs`の`buildOk`が偽（`npm ci`の失敗を含む。`error`に理由）。上の「cacheに無い」に当たる試行（cacheに無い依存が終わりのfileに残り、測定の`npm ci`が失敗した試行）は層1の比較から外し、それ以外は規則3のとおり、手順の通過を0、axeをその条件で測れた試行の最悪の値（無ければAの最悪の値）として数える。
  - buildは試行の`scripts.build`ではなく、出発点と同じ`next build --webpack`で固定する（試行が`scripts.build`を変えても測り方を変えない）。
- **層1の限界（c6）**：c6のカードの取り方は、本題の外に同じtagの見出しが3つ以上ある頁で崩れ得る（固定の前の再レビューのLow N-1。直さない：進行役、2026-11-30。[../measure/README.md](../measure/README.md)の「限界」）。AとKに同じく効くので規則3の数え方は変えず、起きた試行の数を報告する。
- **変更の容易さ**：この評価では測らない（進行役の決定、2026-11-30。報告だけの指標で、規則の結果を変えない。[../EVAL_PLAN.md](../EVAL_PLAN.md)の4節）。
- **費用**：台帳（`results/ledger.jsonl`）の確定の行の`costUsd`の、条件ごとの1試行あたりの平均。**probeの行（`K-probe-N`）は除く**（進行役、2026-11-30。probeはKにだけあり、含めるとKの平均が上がるため）。
