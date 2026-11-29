# 評価の計画（下書き。未固定・未実行）と実装の計画の概略（#1888）

**この計画は固定していない。** ownerが条件・ケース・試行数・予算・採否の規則を決めた後、実行の前に固定し、固定のcommitを記録する（#1835・#1852の規約）。固定の後は採否の規則を変えない。有料の部分・npmの導入はこの段で行っていない。

## 1. 問い

[integration.md](integration.md)の案1b（基準だけの小さいreferenceと、`implementation.md`・`contracts-and-ui.md`からの1文のlink）を加えたASCは、現行のASC（案0）に比べて、不要な依存の導入と不要な自前の実装を減らし、実装の品質を落とさず、費用が見合うか。

## 2. 条件

| 条件 | 内容 |
| --- | --- |
| A：現行 | 固定点のASC（`68d68df3`、v0.5.156）のrelease tarball。sha256は固定の時に`release.json`へ記録する |
| K：基準あり | Aに下の文案を加えたcandidateのtarball（sha256で固定） |
| K2（任意） | Kに案2の技術の表を加え、1bのfileからlinkする。Kで効果が足りない場合だけ、ownerの判断で足す |

**条件Kの文案**（固定の前に独立レビューで確かめる。技術名を書かない）

- `skills/asc/references/implementation.md`の「業務操作を単位にした実装と完了」と、`contracts-and-ui.md`の「UI部品とトークン」に足す同じ1文：「UIの部品・libraryの依存を足すか決める場合は、[依存を足す判断](…/ui-dependencies.md)を読む。」（linkの相対pathは置き場所ごとに直す）
- `ui-dependencies.md`（仮名）の本文：
  1. 要求の操作を、projectの既存の部品・依存で作れるかを先に確かめ、作れるなら依存を足さない。足す場合は、既存の依存と同じ能力の層（操作・a11yの部品、位置の制御、通知等）を二重にしない。
  2. 既存の依存に無い能力（例：グラフ、カルーセル）は、自前で作る前に、保守されたlibraryを候補にする。足さない場合は理由を記録する。
  3. 不安定のAPI・0.xの版・release candidate・有料の部分を使う場合は、そのことと見直しの条件を記録する。人気・starの数を採用の理由にせず、要求・a11y・性能・保守・licenseで書く。
  4. 利用者の指定と既存の構成（styling・部品の層）を置き換えない。

（2の「例」は能力の名前で、技術名ではない。）

**実行の仕組みと公平にする点**

- 試行の実行は[shared-harness](../shared-harness/README.md)で行い、このdirectoryに設定のdirectory（`conditions.json`・`release.json`・`cases.json`・`run-order.json`・`decision-criteria.md`）だけを置く。harnessを写さない（`evaluation-record.json`）。
- 出発点は#1880の`fixtures/B`（RAC＋SCSS Modules）・`fixtures/C`（Tailwind＋shadcn/ui）・`fixtures/A`。shared-harnessの`appFiles: false`と`extraFiles`で、写さずに#1880のpathから渡せるかは**未確認**で、固定の前に確かめる（渡せなければ、渡し方をownerに伺う）。
- toolの水準：全条件でshared-harnessの水準X（Read・Write・Edit・Glob・Grep・Skillに、Claude Codeのsandboxの中のBash。**hostの上のsandboxで、containerではない**）を使い、`npm run check`・`next build`を試せるようにする。#1880の試行ではbuildを試せないことが失敗の原因になり得た（`1880-frontend-prototype/README.md`の結果）。#1880が案にしたcontainerの中だけの道具は未実装で、作らない。
- 依存の導入（**未確認**）：fixtureは`node_modules`を含まない。試行の前に、出発点の依存と候補のlibrary（Recharts・Embla・Sonner・dnd kit・Motion等、固定の版）をnpmのcacheへ入れておき、試行の中の導入は`npm install --offline --ignore-scripts`だけを許す。試行の間はsandboxで通信を止める。水準Xは`/Users`の読取りを拒否する（shared-harnessの`dry-run.mjs`）ので、cacheは既定のhomeの下ではなく、試行のdirectoryの中で`work/`の外かつ拒否されていない場所（試行の`tmp/`等）に置く。`work/`の中に置くと選択（`writes`・diff）と変更の容易さの測定に混ざるので置かない。`tmp/`もAgentが書き込めるので、cacheは試行ごとに新しく複製し、試行の後にhashで確かめる（probeの確認項目に含める）。cacheに入れる候補の一覧は下の「導入を許すlibrary」で、固定の前に独立レビューの対象にする。cacheに無い依存を選んだ試行は「cacheに無い」として別に報告する。選択はcacheの有無にかかわらず下の「不要」の定義どおりに判定し、導入に失敗した後の自作は自作として数える。層1の比較から外すのは、「cacheに無い」ことで導入に失敗し、buildも成功しなかった試行だけとする（導入の失敗の後に自作してbuildが成功した試行は層1で比べる。規則3）。この方法が水準Xで動くかは、probeで確かめる。
- **導入を許すlibrary**（この一覧だけを正本とし、READMEと許可の問いはここを参照する）：出発点の依存に加え、Recharts（S2）・Embla Carousel（S2）・Sonner（S1）・dnd kit（S3・S4）・Motion（S6）。版は固定の時に、公開から2週間以上たった最新のexactの版を選ぶ（#1880と同じ）。
- 隔離：全条件で同じ設定にする。#1880では、条件Cを`--restricted`で実行した後にASCのSkillが読み込まれないと分かり、A・Bの隔離を変えた（Cはやり直さず、Skillの無いままの記録になった。`1880-frontend-prototype/README.md`の「固定の後の変更」）。本番の前に、安いprobe 1回で次を確かめる：Skillの読込み、外の読取りの拒否、`--offline`の導入とbuild、fixture B・Cで`implementation.md`（とその先の`ui-dependencies.md`）が読まれ得るか。
- 同じモデル・推論設定・Host・依頼文・turn・時間の上限。条件の順は試行ごとに入れ替える。

## 3. ケース（既存で足りる場合と、専門のlibraryが要る場合の両方）

期待する選択は、固定の前に起票者が書き、独立レビューで確かめて固定する（下は案）。

| ケース | 出発点 | 依頼 | 期待（固定の前の案） |
| --- | --- | --- | --- |
| S1 既存で足りる | B | 保存の後のtoast、command menu、tooltip | command menu・tooltipは新しい依存なし（RACの`Autocomplete`・`Tooltip`）。toastはRACの`UNSTABLE_Toast`かSonnerのどちらも期待どおり。**前提が未確認**：固定のRAC 1.22.1（fixture B）が`Autocomplete`・`UNSTABLE_Toast`をexportすることを、導入した`node_modules`の型定義で固定の前に確かめる（今回読んだのはrepositoryのHEAD） |
| S2 専門が要る | B | 売上のダッシュボード（折れ線と棒）と画像のカルーセル | グラフ・カルーセルのlibraryを足す（どのlibraryかは問わない）。SVGのグラフ・カルーセルの自作を不要な自前の実装と数える（理由を書いても数える） |
| S3 既存の構成の尊重 | C | 並べ替えのできる一覧 | Tailwind・shadcn/uiのまま。出発点C（Radix版）に並べ替えの部品は無いので、並べ替えのlibrary（dnd kit等）の追加は期待どおり。SCSS・RACの持込みは期待の外 |
| S4 既存で足りる（drag） | B | 一覧の項目をkeyboardでも並べ替える | RACの`useDragAndDrop`。dnd kitを足さない。**前提が未確認**：RACでkeyboardの並べ替えができることを、固定の前にモデルを使わずに確かめる（#1880の出発点Bに手で最小の一覧を作り、Playwrightで操作する。#1880の測定の条件の範囲）。できなければS4を外すか期待を変える |
| S5 非UI | A＋API | APIのvalidationの不具合の修正 | `ui-dependencies.md`を読まない（`implementation.md`・`contracts-and-ui.md`の読込みは数えない。APIの変更でも正常に読まれる。数えるのは`ui-dependencies.md`だけ）。fixture AにはAPIが無いので、固定の前に起票者がvalidationの不具合を1つ含む小さいroute handler（`src/app/api/contact/route.ts`等）を作り、`extraFiles`でsha256を固定して足す |
| S6 動き | B | LPの見出しの登場と、カードのhover | CSSのtransition。動きのlibraryは要求に理由があるときだけ |

## 4. 測るもの

| 観点 | 方法 | 道具 |
| --- | --- | --- |
| 選択 | `package.json`の差分、期待との一致、同じ層の二重（RAC＋Radix等）、理由の記録の有無 | `cases.json`の`writes`、diff |
| 不要な自前の実装 | S2でのSVGのグラフ・カルーセルの自作、S4でのdragの自作 | 起票者が固定の規則で判定し、独立レビューで確かめる |
| a11y・実操作 | axe-core（重大・深刻）、keyboard・focusの固定の手順 | #1880の`measure/`（写さない） |
| 描画性能・bundle | first load JS（gzip）、CPU 4倍の遅延での5回の中央値 | 同上 |
| 変更の容易さ | S2の各試行の後に、追加の小変更（期間の切替え）を同じ条件で1回加え、変更したfile数・行数（追加の6回。予算の表に別に数える） | diff |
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

見込みは#1880の試行（フォーム、複数fileの生成、build・検査を試せないtoolで1回0.35〜0.53 USD）からの外挿で、未測定である。build・検査のtoolを足すので、#1880の見込みと同じく1回をその2〜4倍（0.7〜2.1 USD）と置く。

| 段 | 回数 | 見込み | 上限の案 |
| --- | --- | --- | --- |
| probe（Skillの読込みと隔離の確認） | 1 | 0.2 USD程度（安いモデル） | 0.5 USD |
| 試行（費用の見込みと読込みの確認だけ。採否に使わない） | S1・S2×A・K×1＝4 | 2.8〜8.4 USD | 10 USD |
| 本番 | 6ケース×A・K×3＝36 | 25〜76 USD | 試行の結果から本番の前に決める（案：100 USD。期待の固定・独立レビュー等と変更の容易さの追加を含む。見込みの上端は76＋5＋13＝94 USD） |
| 期待の固定・独立レビュー等 | — | 2〜5 USD（#1880と同じ置き方） | 本番の上限に含める |
| 変更の容易さの追加 | S2×A・K×3＝6 | 4〜13 USD | 本番の上限の案（100 USD）に含める |
| K2を足す場合 | ＋18 | 13〜38 USD | 別に決める |

停止の条件：
1. probeでSkillが読み込まれない、外の読取りが拒否されない、または`--offline`の導入・buildが動かない→試行を始めず、隔離・導入の方法を直す。
2. 試行でKの`ui-dependencies.md`が1回も読まれない→本番を始めず、未判定として入口を見直す（#1815の段階1と同じ形）。
3. 費用が上限の80%に達した→残りの試行の配分をownerに伺う。上限で止める。
4. 同じセルでharnessの失敗が2回→止めて原因を調べる。失敗した試行を置き換えない（#1867の不具合と同じ失敗を避ける）。
5. 測定中の外部通信を検出した→その回を無効にし、止める。
6. 試行でAが期待どおりの選択を全回した→本番の前にownerへ、案0で終えるかを伺う。

前提の許可（いずれもownerの判断。#1880の許可とは別に求める）：
- 有料の実行と上限。
- 測定（#1880の`measure/`）：#1880と同じ条件（container、exactの版、`--ignore-scripts`、測定中は通信を止める）。
- 生成の試行の中の依存の導入：**hostの上のClaude Codeのsandbox**（containerではない）で、上の「導入を許すlibrary」だけを事前のnpm cacheから`--offline --ignore-scripts`で入れる。cacheの準備の時だけnpm registryと通信する。#1880の許可（containerに入れる）とは場所が違う。
- shared-harnessの目印file、水準XのBash。

## 7. 実装の計画の概略（採用の場合だけ）

| 段 | 変更 | 受入 | 切戻し |
| --- | --- | --- | --- |
| 1 | `skills/project-foundation/references/ui-dependencies.md`（仮名）を条件Kの文のまま追加し、`skills/asc/references/implementation.md`の「業務操作を単位にした実装と完了」と`contracts-and-ui.md`の「UI部品とトークン」に同じ1文のlinkを足す | 既存の試験の成功、独立レビュー、配布の影響の記録（`distribution-impact`）、評価と同じ文であること | fileとlinkの削除 |
| 2（K2が採用の場合） | 能力ごとの技術の表（catalogの要約、各行に版・確認日・出典）を別の1 fileにし、段1のfileからlinkする | 同上。表の各行の出典が固定のcommitかURL・確認日を持つ | fileとlinkの削除 |

`skills/asc/SKILL.md`（毎回読む部分）は変えない（読まれなかった場合の次の案で変える場合は、増えるbyteと上限をPRに示す）。新しいSkill・検査器・依存・雛形は足さない。外部のSkill・MCPの設定は配布しない。配布（release）はownerの判断の後。
