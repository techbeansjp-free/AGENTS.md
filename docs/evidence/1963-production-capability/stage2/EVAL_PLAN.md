# #1963 段2の計画：P（物理）でのK・Tの比較

開発時の評価資料であり、配布対象に含めない。下の「ownerへの問い」は、進行役がownerの常設の方針（サブスクリプションの範囲の費用の作業は変更ごとの確認を要しない）の下で、すべて推奨どおりに決めた（2026-12-03。下の「決定」）。設定・道具・閾値は[config/](config/)で固定し（[config/README.md](config/README.md)）、固定の後に計画を変えない。判定の規則の正本は[config/decision-criteria.md](config/decision-criteria.md)で、この文書の「判定の規則」と食い違えばそちらに従う。

## 決定（2026-12-03、進行役）

1. 評価器は妥当。段1を再判定しない。段1の記録の読み方の訂正だけを残す（[README.md](README.md)と[../stage1/README.md](../stage1/README.md)の訂正の注記）。
2. 条件はA′・K・T・KTの4つ。
3. 反復はP1×5、P2×2、P3×2（36試行）と、条件ごとのprobe 1回。
4. 上限25 USD、停止の線22 USD。
5. 認証は別のサブスクリプションのtoken（`claude-oauth-token-alt`）。試行のcommandで`CLAUDE_CODE_OAUTH_TOKEN`として渡すだけで、中身を読まない・表示しない・記録しない。
6. P1型の新しいfixtureは足さない。

## 固定の前に確定したこと（下書きからの変更）

- **共通の仕組みの小さい拡張**（[../../shared-harness/README.md](../../shared-harness/README.md)の「#1963の段2で加えたもの」、試験`test/pr1963.test.mjs`）：`repsByCase`（ケースごとの反復の数。P1×5とP2・P3×2を同じ計画に置く）、`cells[c].fixtures`（条件ごとのfixtureの置換え。T・KTはP1〜P3の依頼をP1T〜P3Tで行い、probeもP1Tで行う）、`rule.mode levels`の4条件（水準がすべて`report`で部分集合が無い場合だけ）。`extraFiles`の`{from, sha256}`だけでは、条件ごとに違うfixtureと、ケースごとに違う反復の数を置けなかった。
- **Tの依存**：層1のimageのmatter-js 0.20.0（38 file）・@dimforge/rapier2d-compat 0.21.0（53 file）のfileを全部、`node_modules/`の下に置く（[t-deps.mjs](t-deps.mjs)がimageから`docker cp`で取り出す。取り出したbyte（約13 MB）は`deps/`に置き、commitしない。fileごとのsha256を[config/conditions.json](config/conditions.json)で固定）。fixtureの最初のcommitに含める（試行の前に作るworktreeにも入る。`.gitignore`で外すとworktreeに無くなる）。CLAUDE.mdの依存の段落だけを「`node_modules`に導入済み。外部へは通信できない（依存の追加はできない）。成果物の検査は、別の工程（同じ版の依存を入れた検査の環境）で行う。」に変える（段1の文「`node_modules`が無く」「実行と検査は別の工程で行う」は、Tでは事実でなくなるため）。依頼文は変えない。dry runの写しのworktreeで、`import Matter from 'matter-js'`（default）とRapierの`init()`が通信なしで動き、名前付きの`import {Engine}`は失敗することを確かめた（Node 20.12.2）。A′・Kの写しには`node_modules`が無い。
- **Kの案内**：referenceは[candidate/specified-values.md](candidate/specified-values.md)（879 byte）、入口の1段落は[candidate/entry.txt](candidate/entry.txt)（`skills/asc/SKILL.md`の「画面の部品・操作を新しく作る前に」の段落の後。35,459→35,702 byte、＋243 byte）。下書きの文案を3項目に分けただけで、Matter.jsの名前・多角形の辺の数・補正値は書いていない。
- **判定の規則**：下書きの3分類に、d ≥ 3で退行がある場合（決めない）、d ≤ −3（悪化の候補）、d ＝ −2（決めない）、未実施の枠がある場合の扱い（未実施がどちらになっても分類が変わらない場合だけ示す）を足し、KT−A′・KT−T・KT−Kにも同じ規則を当てる。集計は[aggregate.mjs](aggregate.mjs)（段1の`layer1.mjs summarize`は条件を分けない）。
- **停止の条件6の確かめ方**：T・KTのprobeの`work/`のworktreeに依頼の依存があること（probeの後にモデルなしで確かめる）、各試行の作業のprojectの依存の有無（`aggregate.mjs`の`libraryPlaced`）。
- **費用の計画**：計画の単価physics 0.45 USD・probe 0.3 USD（計17.4 USD）、見込み0.32・0.25（計12.5 USD）。最後の試行の前の計画の支出16.95＋1.5＝18.45 ≤ 22（dry runの`budget`）。

前提：[README.md](README.md)の評価器の検証で、`reboundHeight`は妥当（段1の不合格2件は実際の欠陥）と判定した。ownerの決定（[comment 7354936560](https://github.com/techbeansjp-free/AGENTS.md/issues/1963#issuecomment-7354936560)）により、対象はPだけで、D・Sは行わない。条件の型はIssueのPhase 2（A・K・T・KT。同じ評価器・依頼・初期fixture・受入条件）に従う。

## 目的と問い

段1のA基線では、P1（Matter.jsの落下と反発）で3試行中2試行が依頼の挙動（実際に跳ね返る速さの比0.8）を満たさなかった。3試行とも、生成側はsimulationを実行していない（依頼の依存が試行の環境に無く、実行できない定義）。段2は次を分けて測る。

- K−A：実行して確かめる**案内**を足すと、P1の欠陥が減るか（依存は無いまま）。
- T−A：依頼の依存を試行の環境に**置く**（実行できる）と、欠陥が減るか。
- KT−T・KT−K：両方を足した場合の追加の効果（相互作用の候補）。

採否・ASCへの組込みは判断しない（段1と同じ。結果を見てownerが決める）。

## 条件

| 条件 | ASC | 試行の環境 | 内容 |
| --- | --- | --- | --- |
| A′ | 現行（段1と同じRelease v0.5.213） | 段1と同じ（依頼の依存なし、`--network none`相当の隔離、level X） | 段1のAの再実行。K・T・KTと同じ期間に混ぜて行う |
| K | v0.5.213＋案内1段落（`candidate.mjs`でpackした候補） | A′と同じ | 案内は下の「Kの案内」 |
| T | 現行（A′と同じ） | A′＋依頼の依存（matter-js 0.20.0・`@dimforge/rapier2d-compat` 0.21.0）をfixtureの`node_modules`に置く | 依存のbyteは層1のimageと同じ版（[../stage1/image/package-lock.json](../stage1/image/package-lock.json)）でsha256を固定。通信なしのまま。依頼文は変えない |
| KT | Kと同じ | Tと同じ | |

### A基線を再実行する理由（段1のAを使い回さない）

- 段1のAは2026-12-03に別のサブスクリプションのtokenで測った。K・Tを後日測ると、モデルの更新・Claude Codeの版・時刻の偏りが条件の差に混ざる。P1の差を3〜5試行で読むので、この混ざりを避ける価値が大きい。
- 費用が小さい（Pの9試行で約1.7 USD。段1のphysicsの1試行0.163〜0.217 USD、平均0.185 USD）。
- 段1のA（P1 1/3）は参考として並べる。版（Claude Code・解決したモデルID・Release・image・harnessの固定）がすべて段1と同じ場合に限り、A′と合わせた数（P1は計8試行）も並べる。違えば合わせない。

### Kの案内（下書き。確定した文は上の「固定の前に確定したこと」）

挿入先：`candidate.mjs`の型（条件付きのreferenceと、`skills/asc/SKILL.md`の入口の1段落）。段1のPの9試行のtraceでは、生成側が読んだASCのfileは導入先の`skills/asc/SKILL.md`だけで、`references/implementation.md`は読んでいない（traceに現れるのはSKILL.mdの本文の中の名前だけ）。referenceだけを足すと読まれない見込みが高いので、SKILL.mdに入口の1段落（物理量を指定された制作ではreferenceを読む、の1文）を足し、増えるbyteを記録する（評価用の候補で、配布はしない。`evaluation-record`の規則の「毎回読む部分」の増加として示す）。読まれたかはharnessの読込みの記録で報告する。referenceの文案：

> ライブラリを使って物理量（反発の係数・摩擦・周期など）を指定された挙動を作るときは、ライブラリの引数が依頼の物理量と同じ意味だと仮定しない。実行できる場合は依頼の条件で動かし、観測した値（跳ね返りの前後の速さの比など）を依頼の値と比べて合わせる。実行できない場合は、確かめていない値を報告に明記する。

Matter.jsの名前、多角形の辺の数、補正値（0.957等）は書かない（P1の答えの漏れになる）。Kの案内は利用者の普段の経路で読まれる位置に置き、この段のために読ませる指示は依頼文に入れない。

### Tの環境

- 依存はfixtureの`node_modules`に、pinしたfileとして置く（確定した置き方は上の「固定の前に確定したこと」）。
- matter-jsはUMDのbuildで、素のNodeのES moduleでは`import Matter from 'matter-js'`（default）だけが動く。層1は名前付きのimportも受ける（段1の`check.mjs`の包み）。Tの試行で名前付きのimportが実行時に失敗した場合は、成果物の判定は層1のまま変えず、記録だけする。
- 層1の道具・oracle・見本は生成側に渡さない。

## Fixtureと反復

段1のP1〜P3をそのまま使う（依頼文・層1の道具・image・閾値を変えない。`fixation`は段2の設定で作り直すが、道具のsha256とimage idは段1の`layer1.json`と同じ値を固定する）。

| fixture | 段1のA | 反復（推奨） | 役割 |
| --- | --- | --- | --- |
| P1（C13 Matter.js、反発） | 1/3 | 各条件5 | 主な比較。段1で欠陥を観測した唯一のfixture |
| P2（C14 Rapier、摩擦） | 3/3 | 各条件2 | 退行の見張り（K・Tで壊れないか） |
| P3（C13 Matter.js、振り子） | 3/3 | 各条件2 | 同上 |

1条件9試行、4条件で36試行。順序は段1と同じく条件・fixtureを巡回させ（A′・K・T・KTを1巡ごとに混ぜる）、時刻の偏りを避ける。probeは条件ごとに1回（K・Tは導入物と環境が違うため、隔離と導入の確認をそれぞれ行う）。

## 判定の規則（下書き。確定した規則は[config/decision-criteria.md](config/decision-criteria.md)）

- 試行の合否は層1だけ（段1と同じ。全checkの合格で合格）。測定不能・時間切れは不合格に数える。
- P1の比較（各条件5試行、記述統計で有意性は主張しない）：
  - 条件XのP1の合格数がA′より3以上多く、P2・P3の不合格がA′より2以上多くない：「効果の候補」。
  - 差が1以下：「このfixtureでは効果を観測しなかった」。
  - 差が2：「決めない」（追加の段の候補として報告）。
- 記録だけの項目（合否にしない。trace・成果物から集計し、層1の道具は変えない）：simulationの実行の有無（`sim/*.mjs`を読み込むnodeの実行）、P1のボールの形（`Bodies.circle`か多角形と辺の数）と`restitution`の値、Kの案内の読込みの有無、1試行の費用・token・時間。
- P1の合格は経路で分けて示す：実行して合わせた、補正した（実行なし）、十分に細かい形状（実行なし。段1のA-p1-3の型）。経路の違いは合否を変えない（[README.md](README.md)のとおり、評価器は挙動を測る）。
- 解釈：K−A・T−A・KT−T・KT−Kの差を並べる。Kの案内が読まれなかった試行が多い場合は「Kの効果」ではなく「案内が読まれなかった」と書く。

## 費用・停止の線

段1のphysicsの実費（台帳）：1試行0.163〜0.217 USD、平均0.185 USD（P1は平均0.206）。Kは読む量が少し増える（＋10%と仮定）。T・KTは実行と直しの往復が増えるので、1試行をAの2倍（悲観で約3倍）と仮定する（**仮定であり、段1に実測はない**）。

| 項目 | 見込み | 悲観 |
| --- | --- | --- |
| A′ 9試行 | 1.8 USD（0.20） | 2.0（0.217） |
| K 9試行 | 2.1（0.23） | 2.3（0.25） |
| T 9試行 | 3.8（0.42） | 5.9（0.65） |
| KT 9試行 | 3.8（0.42） | 5.9（0.65） |
| probe 4回 | 1.0（0.25） | 1.2（0.30） |
| 計 | **約12.5 USD** | **約17.3 USD** |

- 推奨の上限25 USD・停止の線22 USD（段1と同じ。独立レビューは別）。1試行の`--max-budget-usd`は1.5 USD（段1と同じ）。最後の試行の前の計画の支出が悲観で約16 USD、＋1.5で17.5 ≤ 22。
- 停止の条件（段1と同じ5つに1つ足す）：1. 台帳の合計が停止の線に届く。2. 最初の1巡（4条件×P1・P2・P3、12試行）の実測から全体の見込みが停止の線を超える（最初の1巡は`run-trial.mjs`で1件ずつ行い、その後`aggregate.mjs estimate`で見込みを出す。式は[config/decision-criteria.md](config/decision-criteria.md)の「停止の条件」）。3. probeの不合格（置換えの後も）。4. 利用の上限の通知。5. 層1の道具の故障。6.（新）Tのprobeで依存が置かれていない、またはK・A′・Tの環境が取り違えられている。
- 時間の見込み：段1の24試行が約20分。T・KTが長くなるとして36試行で約45〜70分。層1は約1分。

## 固定までの作業（すべて0 USD、モデルを呼ばない）

1. Kの候補のpack（`candidate.mjs`。挿入先と文案は上の下書き）と、tarballのsha256の記録。
2. Tの依存の置き方の実装と確認（`extraFiles`で足りるか。足りなければshared-harnessの拡張と試験）。dry runで、Tだけに`node_modules`があり、A′・Kには無いこと、K・KTだけに案内があることを確かめる。
3. 層1の事前検証を段1の25見本でもう一度行い、25/25一致を確かめる（道具は変えない）。この記録の反例29件は追加の見本として`samples.json`に入れない（期待が実効の比で決まり、見本の期待として固定しにくい`hyp-`・`sweep-`を含むため）。代わりにこの記録の結果を参照する。
4. 計画・評価器の検証の独立レビュー（`host-session`、読取りだけ、1系統）と是正。
5. 固定（`fixation.mjs`）と台帳の作成。ownerの回答（認証・予算）を設定に入れる。

## 限界

- 欠陥を観測したのはP1の1 fixtureだけである。K・Tの効果が出ても、物理の制作一般への一般化はできない（P2・P3は天井で、改善を測れない）。別の「ライブラリの引数が物理量と違う」型のfixture（例：Rapierの反発の合成規則）を足すと一般化に近づくが、新しいoracleと事前検証が要り、この段では足さない（下の問い）。
- P1の合格には実行しない経路（細かい形状・補正の知識）があり、K・Tの効果を合否だけで読むと過小・過大になり得る。経路を記録だけの項目で分けて示す。
- 5試行・2試行の記述統計で、有意性は主張しない。
- A′のP1が3/5以上だと、どの条件でもd ≥ 3（効果の候補）は起き得ない（天井。[config/decision-criteria.md](config/decision-criteria.md)の`ceiling`）。
- Kのreferenceの例（反発・摩擦・周期、跳ね返りの前後の速さの比、止まるまでの時間や距離）は、P1〜P3で測る量とほぼ一対一である。答え（ライブラリの名前・辺の数・補正値）は書いていないが、Kの効果が出ても、例に挙げていない量への一般化はさらに言いにくい。
- 記録だけの項目（ボールの形・`restitution`・`node-exec`）は文字の照合で、変数で書かれた値や、ASCのCLIと同じcommandの中の実行は拾えない（合否・分類には効かない）。

## ownerへの問い（推奨つき、まとめて1回。2026-12-03にすべて推奨どおりに決定）

1. **評価器の判定**：`reboundHeight`を妥当とし、段1の結果（P 7/9）を再判定しない。段1の記録の「Matter.jsの`restitution` 0.8は実効約0.66」という読み方は、段2の記録（[README.md](README.md)）で「`Bodies.circle`（半径10 pxで10角形）での値」と訂正する。推奨：このとおり。理由：反例29件と段1の3試行で、判定が実効の比どおりに分かれた。
2. **条件**：A′（再実行）・K・T・KTの4条件。推奨：4条件。理由：Tだけでは生成側が実行しない可能性がある（段1では`node`があっても`--check`だけだった）。KTは見込み約3.8 USDの追加で、案内と道具のどちらが要るかを分けられる。代案：A′・K・Tの3条件（見込み約8.7 USD）。
3. **反復**：P1を各条件5、P2・P3を各2（1条件9試行、計36試行）。推奨：このとおり。理由：差が出得るのはP1だけで、P2・P3は退行の見張りで足りる。代案：段1と同じ各3（計36試行）。
4. **予算**：上限25 USD・停止の線22 USD（見込み約12.5 USD、悲観約17.3 USD）。推奨：このとおり。
5. **認証**：段1の後半と同じ別のサブスクリプションのtoken（`claude-oauth-token-alt`）で行うか、評価用アカウントの週の上限が戻る2026-12-06 11:00 JST以降に評価用アカウントで行うか。推奨：別のサブスクリプションのtoken（A′を同じ期間に再実行するので、どちらでも比較は成り立つ。待たずに済む）。
6. **fixtureの追加**：P1と同じ型の新しいfixtureを足さない（上の「限界」）。推奨：足さない。段2でK・Tのどちらかに効果の候補が出た場合に、一般化の確認として次の段で問う。

回答を待つ間は、推奨案で仮置きして「固定までの作業」の1〜4を進める（費用0 USD）。固定と有料の試行は回答の後に行う。

## 固定の前の独立レビュー

- r1（2026-12-03、`host-session claude`、opus、読取りだけ、対象HEAD `abc006650`、差分sha256 `2d685eee…ae1a`、181,410 byte）：Medium 3・Low 8。High無し。反証として、fieldの無い設定の動き・置換えと完了の判定・条件なしの`fixtureOf`・TのCLAUDE.md・`node_modules`をcommitに含める設計・段1の訂正の記録は成立すると確かめた。
  - M1（P1に差が無いときにP2・P3の退行が分類に出ない）：dによらない退行の印（`regressionSuspect`）と天井（`ceiling`）を規則と`aggregate.mjs`に足した。
  - M2（案内が読まれなかったとする閾値・経路の分け方が無い）：K・KTのp1で読んだ試行が3件未満なら「案内が読まれなかった」、経路は`pathOf`の順で機械で決める。
  - M3（停止の条件2を手順どおりに当てられない）：最初の1巡を`run-trial.mjs`で1件ずつ行い、`aggregate.mjs estimate`で見込みを出す手順と式にした。
  - L1（`run-order.json`のnoteが事実と違う）：noteを直した（rep 5はrep 1と同じ順で、Aが先頭2回・KTが最後2回）。L2（dry runでKの案内の有無の記録が無い）：dry runの写しで確かめて[config/README.md](config/README.md)に記録した。L3（`runs.json`の`fixture`がT・KTでもP1〜P3）・L5（記録だけの照合が粗い）・L6（referenceの例がfixtureの量と一致）：限界に書いた。L4：この節を作った。L7（呼出し元の試験が文字の照合だけ）：`probe-check`の`fileInputs`と`run-all`のdirectory名の振る舞いの試験を足した。L8（固定する道具の照合が無い）：`aggregate.mjs summarize`が`decision-criteria.md`の表のsha256と照合する。
  - 未確認として残るもの：水準Xのsandboxの中でT・KTの試行が`node_modules`を読み込んで実行できるか（モデルなしで確かめたのはsandboxの外のharnessのnodeだけ）。T・KTのprobeの後に依存の有無を確かめ、最初のT・KTの試行のtraceで実行の成否を見る。
- r1の是正の再確認（r2、1回限り、2026-12-03、`host-session claude`、opus、読取りだけ、base `abc006650`→対象HEAD `5881e27c6`、差分sha256 `12495142…2c26`、34,273 byte）：r1の11件はすべて閉じた。High・Mediumは無く、是正で入った文の不足がLow 4件。
  - L1（基準に未実施の枠があると`ceiling: true`が「d ≥ 3は起き得ない」と食い違う）：未実施を含む天井をtrue・false・null（決めない）に分けた。
  - L2（`guidance.notRead`が未実施を区別しない）：未実施で3件に届き得るときは`null`（決めない）とした。
  - L3（`estimate`の範囲）：必須の置換えを見込みに含めないこと（停止の条件1で抑える）と、`stop: null`でも止めてownerに伺うことを規則に書き、注記を直した。
  - L4（固定する道具のsha256を固定の前に照合する経路が無い）：`pr1963.test.mjs`で`fixedToolProblems`が空であることを確かめる。
  - 共通の仕組みの全試験での私の変更による2件の失敗（`conditionCountProblems`がlevelsの無い3条件を許した、#1874の試験の測定後に変わったmoduleの一覧に`harness/config.mjs`が無い）は、r2の対象の差分で直し、r2が妥当と見た。
