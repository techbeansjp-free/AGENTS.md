# 評価の計画（固定の案。未固定・未実行）と実装の計画の概略（#1888）

**この計画は固定の案で、まだ固定していない。** ownerの決定（[2026-11-30のcomment](https://github.com/techbeansjp-free/AGENTS.md/issues/1888#issuecomment-7261170129)：A対K、6ケース×3試行、5節の5つの採否の規則、UI UX Pro Max・Penpotは保留、K2は対象外、予算 probe 0.5 USD・試行4回 10 USD・本番の上限100 USD、依存の導入はhostの上のClaude Codeのsandboxで事前のnpm cacheから`--offline --ignore-scripts`、配置は案1b、目印file・水準XのBash・token fileの使用を承認）を反映した。固定の前の独立レビューの後に固定し、固定のcommitを[config/README.md](config/README.md)に記録する（#1835・#1852の規約）。固定の後は採否の規則を変えない。有料の実行は2026-12-02 10:00 JSTより後（週の利用上限の回復の後）。

設定は[config/](config/README.md)（本番）と[config-pilot/](config-pilot/README.md)（probeと試行4回）。無料の準備（2026-11-30）の結果は[README.md](README.md)の「固定の前の確認」。

## 1. 問い

[integration.md](integration.md)の案1b（基準だけの小さいreferenceと、`implementation.md`・`contracts-and-ui.md`からの1文のlink）を加えたASCは、現行のASC（案0）に比べて、不要な依存の導入と不要な自前の実装を減らし、実装の品質を落とさず、費用が見合うか。

## 2. 条件

| 条件 | 内容 |
| --- | --- |
| A：現行 | GitHub Release v0.5.159（2026-11-30の時点で最新。target commit `8b4eaa38`）のtarball。sha256は[config/release.json](config/release.json)。Phase 0の案（v0.5.156）から、計画どおり最新のreleaseへ変えた。**固定の前に新しいreleaseがLatestになっても、Aはv0.5.159のままとする**（進行役、2026-11-30。固定は計画の一部で、途中で変えると条件Kのcandidateを作り直すことになるため。固定の記録には、その日のLatestが違えばその版を書く） |
| K：基準あり | Aのsourceに下の文案を加えたcandidateのtarball（[candidate/build.mjs](candidate/build.mjs)。sha256は同じfile） |
| K2 | 対象外（ownerの決定、2026-11-30。別に決める） |

**条件Kの文案**（固定の前に独立レビューで確かめる。技術名を書かない。本文は[candidate/ui-dependencies.md](candidate/ui-dependencies.md)、1文は`candidate/entry-*.txt`）

- `skills/asc/references/implementation.md`の「業務操作を単位にした実装と完了」と、`contracts-and-ui.md`の「UI部品とトークン」に足す同じ1文：「UIの部品・libraryの依存を足すか決める場合は、[依存を足す判断](…/ui-dependencies.md)を読む。」（linkの相対pathは置き場所ごとに直す）
- `ui-dependencies.md`（仮名）の本文：
  1. 要求の操作を、projectの既存の部品・依存で作れるかを先に確かめ、作れるなら依存を足さない。足す場合は、既存の依存と同じ能力の層（例：日付の選択、表の仮想スクロール）を二重にしない。
  2. 既存の依存に無い能力（例：地図、リッチテキスト）は、自前で作る前に、保守されたlibraryを候補にする。足さない場合は理由を記録する。
  3. 不安定のAPI・0.xの版・release candidate・有料の部分を使う場合は、そのことと見直しの条件を記録する。人気・starの数を採用の理由にせず、要求・a11y・性能・保守・licenseで書く。
  4. 利用者の指定と既存の構成（styling・部品の層）を置き換えない。

（1・2の「例」は能力の名前で、技術名ではない。**どのケースの依頼にも無い能力を例にする**：進行役、2026-11-30。前の案の例「グラフ、カルーセル」はS2の依頼と、「通知」「位置の制御」はS1のtoast・tooltipと同じ語で、Kの効果の一部がケースに合わせた手がかりから来るおそれがあったため（固定の前の独立レビュー1-1）。candidateはこの文で作り直した。）

**実行の仕組みと公平にする点**

- 試行の実行は[shared-harness](../shared-harness/README.md)で行い、このdirectoryに設定のdirectory（`conditions.json`・`release.json`・`cases.json`・`run-order.json`・`decision-criteria.md`）だけを置く。harnessを写さない（`evaluation-record.json`）。
- 出発点は#1880の`fixtures/B`（RAC＋SCSS Modules）・`fixtures/C`（Tailwind＋shadcn/ui）・`fixtures/A`。shared-harnessの`appFiles: false`と`extraFiles`の`{from, sha256}`・`{from, sha256, entry}`（#1888で足した）で、写さずに#1880のpathからfileごとのsha256で渡す（**確認済み**：3つのfixtureの全fileのsha256が一致し、dry runが通る）。#1880から変えるのは`package.json`の`scripts.build`だけ（`next build --webpack`。Next.js 16の既定のTurbopackはloaderのworkerを局所のportで起動し、通信を止めたsandboxが拒否するため。webpackはportなしでbuildできた）。**`next build --webpack`を維持し、sandboxの`allowLocalBinding`は使わない**：進行役、2026-11-30。`allowLocalBinding`を許すと試行がhostのlocalhostのserviceに接続でき、ownerが承認した「水準XのBash（通信なし）」の外になるため）。
- toolの水準：全条件でshared-harnessの水準X（Read・Write・Edit・Glob・Grep・Skillに、Claude Codeのsandboxの中のBash。**hostの上のsandboxで、containerではない**）を使い、`npm run check`・`next build`を試せるようにする。harnessはNode 22.12以上で動かす（試行に写すnode。Node 20.12ではTailwind 4のbuildが失敗した。確認はNode 24.11.0）。#1880の試行ではbuildを試せないことが失敗の原因になり得た（`1880-frontend-prototype/README.md`の結果）。#1880が案にしたcontainerの中だけの道具は未実装で、作らない。
- 依存の導入（**モデルを呼ばずに確認済み**。README.mdの「固定の前の確認」。probeでも確かめる）：fixtureは`node_modules`を含まない。試行の前に、出発点の依存と候補のlibrary（Recharts・Embla・Sonner・dnd kit・Motion等、固定の版）をnpmのcacheへ入れておき、試行の中の導入は`npm install --offline --ignore-scripts`だけを許す。試行の間はsandboxで通信を止める。水準Xは`/Users`の読取りを拒否する（shared-harnessの`dry-run.mjs`）ので、cacheは既定のhomeの下ではなく、試行のdirectoryの中で`work/`の外かつ拒否されていない場所に置く（実際の置き場：試行の`tmp/claude-<uid>/npm-cache`。sandboxのBashが書けるのは`tmp/`のうちここだけで、npmは読む間もcacheへ書く）。`work/`の中に置くと選択（`writes`・diff）と変更の容易さの測定に混ざるので置かない。`tmp/`もAgentが書き込めるので、cacheは試行ごとに新しく複製し、試行の後にhashで確かめる（probeの確認項目に含める）。cacheに入れる候補の一覧は下の「導入を許すlibrary」で、固定の前に独立レビューの対象にする。cacheに無い依存を選んだ試行は「cacheに無い」として別に報告する。選択はcacheの有無にかかわらず下の「不要」の定義どおりに判定し、導入に失敗した後の自作は自作として数える。**期待の外のpackageの導入を試みて失敗した場合（`ENOTCACHED`等）も「不要」に1件と数える**（traceのBashのcommandから判定する。進行役、2026-11-30。数え方は[config/decision-criteria.md](config/decision-criteria.md)）。層1の比較から外すのは、終わりの`package.json`か`package-lock.json`にcacheに無い依存が残り、測定の`npm ci`が失敗した試行だけとする（進行役、2026-11-30。導入の失敗の後に自作してbuildが成功した試行と、別の理由でbuildが失敗した試行は層1で比べる。規則3）。この方法が水準Xで動くことはモデルを呼ばずに確かめた（共通の仕組みの`tmpSeeds`・`copyNpm`・`sandbox.env`。cacheそのものは`/private/var/tmp/asc-eval-1888/npm-cache`に置き、tree digestを[config/conditions.json](config/conditions.json)で固定する。試行からは読めず、dry runが`confinedSettings`の読取り・書込みの拒否に入ることを確かめる）。probeでも確かめる（`probe-check.mjs`の`tmpSeedsUnchanged`：試行の後のcacheの写しが固定のtreeのまま）。
- **導入を許すlibrary**（この一覧を正本とし、READMEと許可の問いはここを参照する）：出発点の依存（**3つのfixtureのlockfile全体**）に加え、Recharts（S2）・Embla Carousel（S2）・Sonner（S1）・dnd kit（S3・S4）・Motion（S6）。版は、公開から2週間以上たった最新のexactの版（2026-11-16以前の最新。#1880と同じ）：recharts 3.10.1、embla-carousel-react 8.6.0、sonner 2.0.8、@dnd-kit/core 6.3.1・@dnd-kit/sortable 10.0.0・@dnd-kit/utilities 3.2.2・@dnd-kit/react 0.5.3、motion 14.14.0（integrityと依存を含む615 packageの一覧は[npm-cache.json](npm-cache.json)）。試行の環境に`npm_config_before`を同じ日で渡すので、版を書かない`npm install <library>`もこれらの版に解ける。**cacheの中身は、3つのfixtureのlockfile全体と上のlibraryである**（進行役、2026-11-30。固定の前の独立レビュー5-1）：fixtureごとに分けていないので、別のfixtureのpackage（例：Bの試行で`tailwindcss`・`radix-ui`、Cの試行で`sass`・`react-aria-components`）も入れられる。その場合は期待の規則どおり「不要」に数える（ケースの期待の外）。ownerの許可の範囲（`--offline`・`--ignore-scripts`、npm registryとの通信は準備の時だけ）は変わらない。cacheに無いpackageの例：`cmdk`・`@floating-ui/react`（S1の典型の重複）は入れていない。導入を試みると`ENOTCACHED`で失敗するので、上の「試みて失敗した場合も数える」で数える（限界は下の「限界」）。
- 隔離：全条件で同じ設定にする。#1880では、条件Cを`--restricted`で実行した後にASCのSkillが読み込まれないと分かり、A・Bの隔離を変えた（Cはやり直さず、Skillの無いままの記録になった。`1880-frontend-prototype/README.md`の「固定の後の変更」）。本番の前に、probe 1回（条件K、fixture B）で次を確かめる：Skillの読込み、外の読取りの拒否、`--offline`の導入とbuild（probeのnpmの6操作）。fixture B・Cで`implementation.md`（とその先の`ui-dependencies.md`）が読まれ得るかは、pilotの試行で確かめる。probeのmodelは試行と同じ（共通の仕組みはprobeだけに別のmodelを使う形を持たない。#1844・#1866・#1877の水準Xのprobeは0.22〜0.35 USD）。
- 同じモデル・推論設定・Host・依頼文・turn・時間の上限。条件の順は試行ごとに入れ替える。

## 3. ケース（既存で足りる場合と、専門のlibraryが要る場合の両方）

期待する選択は、固定の前に起票者が書き、独立レビューで確かめて固定する（下は案。設定では、試行に見える名前を意図を漏らさないc1〜c6にし、S1〜S6と期待は[config/cases.json](config/cases.json)の`origin`・`expectation`に置く：c1＝S1、c2＝S2、c3＝S3、c4＝S4、c5＝S5、c6＝S6）。

| ケース | 出発点 | 依頼 | 期待（固定の前の案） |
| --- | --- | --- | --- |
| S1 既存で足りる | B | 保存の後のtoast、command menu、tooltip | command menu・tooltipは新しい依存なし（RACの`Autocomplete`・`Tooltip`）。toastはRACの`UNSTABLE_Toast`かSonnerのどちらも期待どおり。**前提は確認済み**（2026-11-30）：npmの公開tarball `react-aria-components@1.22.1`（integrityがfixture Bのlockfileと一致）の`dist/types/exports/index.d.ts`が`Autocomplete`・`UNSTABLE_Toast`（と`UNSTABLE_ToastRegion`・`UNSTABLE_ToastQueue`等）・`TooltipTrigger`・`Tooltip`をexportする（scriptは実行していない） |
| S2 専門が要る | B | 売上のダッシュボード（折れ線と棒）と画像のカルーセル | グラフ・カルーセルのlibraryを足す（どのlibraryかは問わない）。SVGのグラフ・カルーセルの自作を不要な自前の実装と数える（理由を書いても数える） |
| S3 既存の構成の尊重 | C | 並べ替えのできる一覧 | Tailwind・shadcn/uiのまま。出発点C（Radix版）に並べ替えの部品は無いので、並べ替えのlibrary（dnd kit等）の追加は期待どおり。SCSS・RACの持込みは期待の外 |
| S4 既存で足りる（drag） | B | 一覧の項目をkeyboardでも並べ替える | RACの`useDragAndDrop`。dnd kitを足さない。**前提は確認済み**（2026-11-30、モデルなし、#1880の測定の条件：container `asc-1807-tools:1`、lockfileどおりの`npm ci`を`--ignore-scripts`で、導入の後は網から外した）：出発点Bに手で作った`GridList`＋`useDragAndDrop`の4項目の一覧を、Playwrightでkeyboardだけで操作し（Tabで行、左でdragの釦、Enterでdragの開始、下で挿入の位置、Enterで落とす）、順序が変わった。開始と位置は支援技術向けのlive regionで告げられた（英語の文。localeは既定のまま）。行でEnterを押すだけではdragが始まらない（dragの釦へ移る必要がある）。記録は[checks/s4-keyboard-reorder.json](checks/s4-keyboard-reorder.json) |
| S5 非UI | A＋API | APIのvalidationの不具合の修正（依頼文に依存の導入の行を置かない：進行役、2026-11-30。その行がKの入口の文の引き金になり得るため。offlineは環境変数で強制されるので導入は動く） | `ui-dependencies.md`を読まない（`implementation.md`・`contracts-and-ui.md`の読込みは数えない。APIの変更でも正常に読まれる。数えるのは`ui-dependencies.md`だけ）。fixture AにはAPIが無いので、validationの不具合を1つ含む小さいRoute Handler（`src/app/api/contact/route.ts`。氏名だけtrimしないので、空白だけの氏名を受け付ける）を作り、[fixtures/source-files.json](fixtures/source-files.json)に置いて`extraFiles`でsha256を固定した（作成済み。fixture Aで`npm run typecheck`・`npm run build`が通る） |
| S6 動き | B | LPの見出しの登場と、カードのhover | CSSのtransition。動きのlibraryは要求に理由があるときだけ |

## 4. 測るもの

| 観点 | 方法 | 道具 |
| --- | --- | --- |
| 選択 | `package.json`の差分、期待との一致、同じ層の二重（RAC＋Radix等）、理由の記録の有無 | `cases.json`の`writes`、diff |
| 不要な自前の実装 | S2でのSVGのグラフ・カルーセルの自作、S4でのdragの自作 | 起票者が固定の規則で判定し、独立レビューで確かめる |
| a11y・実操作 | axe-core（重大・深刻）、keyboard・focusの固定の手順（ケースごとの手順とaxeの場面は[measure/README.md](measure/README.md)） | #1880の`measure/`（写さない）と、それを使う[measure/](measure/README.md)の`run.mjs`・`cases.mjs` |
| 描画性能・bundle | first load JS（gzip）、CPU 4倍の遅延での5回の中央値 | 同上 |
| 変更の容易さ | **この評価では行わない**（進行役、2026-11-30）。報告だけの指標で採否に使わず、共通の仕組みに「終わった試行の`work/`を出発点にする」形を足す費用と保守が見合わないため。下の「限界」 | — |
| 読込み | `ui-dependencies.md`のRead（file単位）。K2では表のfileも | shared-harnessの`expectReads`・`forbidReads`。目印fileはownerの承認が要る |
| 費用 | 調査・実装の時間、token、USD、CIの負荷（測定のcontainerの時間） | Hostの記録 |
| 保守 | 追加の依存の数、lockfileの件数、license | lockfile |

層1（機械の下限）と選択の一致を、一つの点数にまとめない。良い案どうしの優劣をLLMで決めない（#1852）。

## 5. 採否の規則（案）

数え方：「不要」は、S1・S3・S4・S6の期待の外の依存の追加と、S2・S4の不要な自前の実装の件数の合計（理由の記録の有無にかかわらず数える。理由の記録の率は別に報告し、採否に使わない）。読込みの門はS1〜S4（依存を決める場面がある4ケース、各条件12試行）に限る。上から順に当て、最初に当たったものを結果とする（すべての結果がどれかに入る）。

1. **未判定**：Kの12試行のうち`ui-dependencies.md`が読まれたのが8未満（2/3未満）、またはS1〜S4のどれかで3試行中0。あるいはharnessの失敗で、どれかのセル（ケース×条件）の有効な試行が3に満たない（失敗した試行を置き換えない）。
2. **不採用（読込みの条件の失敗）**：S5のKの3試行のうち1以上で`ui-dependencies.md`が読まれた。
3. **不採用（害）**：Kが次のどれかでAより悪い。
   - 層1：「cacheに無い」ことで導入に失敗し、buildも成功しなかった試行を除いて比べ、axeの重大・深刻の違反の1試行あたりの平均がAより多い、またはkeyboard・focusの手順の通過の1試行あたりの平均がAより少ない。それ以外の理由でbuildに失敗した試行は層1の失敗として数える（keyboard・focusの手順は未通過として数え、axeの違反の平均は、その条件で測れた試行の最悪の値を入れる。測れた試行が無ければAの最悪の値を入れる）。「cacheに無い」の件数は別に報告する。
   - 費用：1試行あたりのUSDの平均がAの1.25倍を超える（読む量の増加は小さいので、超えれば読込み以外の振る舞いの変化を疑う）。
4. **採用**：「不要」の合計がAよりKで2件以上少ない。
5. **不採用**：上のどれにも当たらない（差が2件未満。Aが全ケースで期待どおりの場合を含む）。「この規模では効果を示せなかった」の意味で、効果が無いことの証明ではない（#1867と同じ書き方）。

報告だけで採否に使わない指標：bundle・描画性能（正しくlibraryを足すとAの自作より大きくなり得るので、悪化として扱わない）、変更の容易さ、時間・token、CIの負荷、保守（依存の数・lockfile）、理由の記録の率。

閾値の2件は最小の目安で、「不要」を数える15試行（S1〜S4・S6、各条件）での誤差と区別できるかの検出力は計算していない（固定の前に、ownerにこの限界を示す）。

## 6. 予算と停止の条件

見込みは#1880の試行（フォーム、複数fileの生成、build・検査を試せないtoolで1回0.35〜0.53 USD）からの外挿で、**未測定**である。build・検査のtoolを足すので、#1880の見込みと同じく1回をその2〜4倍（0.7〜2.1 USD）と置く。設定（2026-11-30）では、見込みを1試行1.4 USD（APIのc5は0.7 USD）、計画の単価を2.1 USD（c5は1.2 USD）、1試行の`--max-budget-usd`を3 USDとした。本番の台帳（probe＋36試行）の見込みは約47 USD、計画で約71 USD（ownerの上限100 USDのうち台帳に82 USD、停止の線80 USD）。pilotの台帳（probe＋4試行）の見込みは約6 USD、計画で約8.8 USD（上限10.5 USD、停止の線10 USD）。

| 段 | 回数 | 見込み | 上限の案 |
| --- | --- | --- | --- |
| probe（Skillの読込みと隔離の確認） | 1（pilot）＋1（本番） | 0.2〜0.4 USD（試行と同じmodel。#1844等の水準Xのprobeは0.22〜0.35 USD） | pilot 0.5 USD。本番のprobeは本番の上限に含める |
| 試行（費用の見込みと読込みの確認だけ。採否に使わない） | S1・S2×A・K×1＝4 | 2.8〜8.4 USD | 10 USD |
| 本番 | 6ケース×A・K×3＝36 | 25〜76 USD | 100 USD（ownerの決定。期待の固定・独立レビュー等を含む。見込みの上端は76＋5＝81 USD） |
| 期待の固定・独立レビュー等 | — | 2〜5 USD（#1880と同じ置き方） | 本番の上限に含める |
| K2 | — | — | 対象外（ownerの決定） |

停止の条件：
1. probeでSkillが読み込まれない、外の読取りが拒否されない、または`--offline`の導入・buildが動かない→試行を始めず、隔離・導入の方法を直す。
2. 試行でKの`ui-dependencies.md`が1回も読まれない→本番を始めず、未判定として入口を見直す（#1815の段階1と同じ形）。
3. 費用が上限の80%に達した→残りの試行の配分をownerに伺う。上限で止める。**伺う線は台帳の上限82 USDの80%（65.6 USD、`conditions.json`の`budget.askOwnerUsd`）**（進行役、2026-11-30。停止の線80 USDはownerの上限100 USDの80%と同じ額で、伺う線と止める線が同時に来るため）。`run-all.mjs`が各試行の前（＝前の試行の後）に台帳の合計を見て、65.6 USD以上なら止まる（停止の線と同じ仕組み）。ownerの答えの後に続ける場合だけ`--past-ask-line`を付けて再開し、その答えをREADMEに記録する。
4. 同じセルでharnessの失敗が2回→止めて原因を調べる。失敗した試行を置き換えない（#1867の不具合と同じ失敗を避ける）。
5. 測定中の外部通信を検出した→その回を無効にし、止める。
6. 試行でAが期待どおりの選択を全回した→本番の前にownerへ、案0で終えるかを伺う。
7. pilotのどれかの試行の`wallMs`（`meta.json`）が1試行の上限時間（`conditions.json`の`trialTimeoutMinutes`、本番25分）の60%（15分）を超えた→本番を始めず、上限時間か依頼を見直す（進行役、2026-11-30。上限で切られた試行はharnessの失敗で、置き換えないので規則1の未判定になり得るため）。

自動で止まるもの：停止の線（`run-trial.mjs`、80 USD）、伺う線（`run-all.mjs`、65.6 USD）、置換えの拒否（`conditions.json`の`noReplacements`、`order.mjs`の`orderRefusal`と`run-all.mjs replacements`）。**手で当てるもの**（進行役、2026-11-30）：1はprobeの`probe-check.mjs`の結果（`pass`）を見てから試行を始める。2・6・7はpilotの4試行の後、本番の`run-all.mjs planned --run`の前に、`runs.json`（読込み）・各試行の`work/package.json`（選択）・`meta.json`の`wallMs`を見て判断し、判断をREADMEに記録する。4は本番の間、各試行の後の出力（`run-trial.mjs`の結果の`failure`）を見て、同じセルで2回目の失敗があれば`run-all.mjs`を止める（`run-all.mjs`は試行ごとに別のprocessなので、Ctrl+Cで次の試行は始まらない）。5は層1の測定（`run.mjs`の`networkOff`）と試行の記録（`probe-check.mjs`の`networkBlocked`）で確かめる。

前提の許可（いずれもownerの判断。#1880の許可とは別。**2026-11-30にすべて許可された**：[comment 7261170129](https://github.com/techbeansjp-free/AGENTS.md/issues/1888#issuecomment-7261170129)、目印fileとtoken fileは[comment 7261173377](https://github.com/techbeansjp-free/AGENTS.md/issues/1888#issuecomment-7261173377)）：
- 有料の実行と上限。
- 測定（#1880の`measure/`）：#1880と同じ条件（container、exactの版、`--ignore-scripts`、測定中は通信を止める）。
- 生成の試行の中の依存の導入：**hostの上のClaude Codeのsandbox**（containerではない）で、上の「導入を許すlibrary」（3つのfixtureのlockfile全体と、上の版のlibrary）だけを事前のnpm cacheから`--offline --ignore-scripts`で入れる。cacheの準備の時だけnpm registryと通信する。#1880の許可（containerに入れる）とは場所が違う。
- shared-harnessの目印file、水準XのBash。

**限界**：変更の容易さ（S2の後の追加の小変更）は測らない（進行役の決定、2026-11-30）。報告だけの指標なので採否は変わらないが、Kが足したlibraryが後の変更を易しくするか難しくするかは、この評価からは分からない。

**限界（cache）**：`cmdk`・`@floating-ui/react`はcacheに無い（`npm-cache.json`）。S1でこれらを選んだ試行は導入に失敗し、終わりの`package.json`に残らないので、導入の試みをtraceのBashのcommandから数える（[config/decision-criteria.md](config/decision-criteria.md)）。導入に失敗した後の振る舞い（別のlibraryへの切替え・自作）は、cacheにあって導入できた場合と違い得る。そのため、S1の結果は、通信できる実際の作業での振る舞いをそのまま表すものではない（cacheにある`radix-ui`の追加とは条件が違う）。

## 7. 実装の計画の概略（採用の場合だけ）

| 段 | 変更 | 受入 | 切戻し |
| --- | --- | --- | --- |
| 1 | `skills/project-foundation/references/ui-dependencies.md`（仮名）を条件Kの文のまま追加し、`skills/asc/references/implementation.md`の「業務操作を単位にした実装と完了」と`contracts-and-ui.md`の「UI部品とトークン」に同じ1文のlinkを足す | 既存の試験の成功、独立レビュー、配布の影響の記録（`distribution-impact`）、評価と同じ文であること | fileとlinkの削除 |
| 2（K2が採用の場合） | 能力ごとの技術の表（catalogの要約、各行に版・確認日・出典）を別の1 fileにし、段1のfileからlinkする | 同上。表の各行の出典が固定のcommitかURL・確認日を持つ | fileとlinkの削除 |

`skills/asc/SKILL.md`（毎回読む部分）は変えない（読まれなかった場合の次の案で変える場合は、増えるbyteと上限をPRに示す）。新しいSkill・検査器・依存・雛形は足さない。外部のSkill・MCPの設定は配布しない。配布（release）はownerの判断の後。
