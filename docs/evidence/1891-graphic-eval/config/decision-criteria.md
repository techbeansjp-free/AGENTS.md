# 判定の規則（#1891。モデル実行の前に固定）

対象：#1891の有料の比較評価（技法の選択のreferenceを足した候補版Kと、現行のリリース版Bの比較）。計画は[../EVAL_PLAN.md](../EVAL_PLAN.md)（Phase 0の[下書き](../../1891-graphic-expression/EVAL_PLAN.md)から変えた点はその2節）。生成と読込みの記録は共通の測定の仕組み（[../../shared-harness/](../../shared-harness/)）で取り、試行の合否は層1（[../tools/eval.mjs](../tools/eval.mjs) `layer1`と、共通の`svg-check.mjs`・`svg-render.mjs`・`svg-layer1.mjs`）で決める。層2・層3は#1835の道具（`make-packets.mjs`・`run-eval.mjs`・`owner-page.mjs`）に[layers/eval-cal.json](layers/eval-cal.json)・[layers/eval.json](layers/eval.json)を渡して行う。

評価結果を見た後に、この規則・[cases.json](cases.json)・[conditions.json](conditions.json)・[release.json](release.json)・[run-order.json](run-order.json)・`layers/`の設定・共通の仕組みのmodule・層1の道具を変えない。共通の仕組みの固定の記録（`fixation.mjs`）はこのfileと設定（`fixedExtra`の`layers/`を含む）をhashし、層1の道具のsha256はこのfileの末尾の`layer1-fixed`の表に書く。`tools/eval.mjs layer1`は表と違う道具での実行を拒否する。

## 決まっていること

| 項目 | 内容 |
| --- | --- |
| 条件 | K（候補版）とB（GitHub Release v0.5.162、main `a24af261`）。同じsourceで、違いは技法の選択のreference（`skills/asc/references/graphic.md`、3,178 byte）と`skills/asc/SKILL.md`の入口の1文（150 byte。34,566→34,716 byte）だけ（release.json） |
| 導入と環境 | #1846・#1876と同じ：`project-assets --register-claude-skill --apply`、読む契機`claude-md`、水準W（Read・Write・Edit・Glob・Grep・Skill、`acceptEdits`、Bashなし）、同じ隔離の設定。モデルは`sonnet`。生成するモデルは描画できない（Bashが無い） |
| 依頼と回数 | g1〜g4を各条件3回、計24試行。probeは各条件1回（fixture G1）。順序は回が外側、各回でg1→g2→g3→g4、各ケースでK→B |
| 費用 | 上限35 USD（進行役の決定、#1891のcomment 7261174016）。段0〜1（probeと生成）は15 USDで止める（停止の線15 USD、1試行の予算1.5 USD、probe 0.35 USD）。段2（評価者）は20 USDの枠で、Codexだけを使う（費用の報告が無く、subscriptionの内。呼出しの回数で抑える：校正30回・警報18回、再試行は各1回まで） |
| 制作方式 | SVGだけ（依頼文が指定する）。画像生成・背景除去・拡大は使わない。試行の間、生成するモデルに通信の道具は無い |

## 層1（機械の検査）

各fileの各検査は、合格（pass）・不合格（fail）・該当なし（na）・検査失敗（error）のどれか。fileの判定は、門（`svg-check.mjs`の`GATE`）の検査に不合格が1つでもあれば不合格、無くて検査失敗があれば検査失敗、どちらも無ければ合格。依頼が名指したfileが無い（symlink・fileでない物を含む）ときは、そのfileを「未対応」とし、試行を不合格にする。試行の判定は、fileの1つでも不合格か未対応なら不合格、無くて検査失敗があれば検査失敗、どちらも無ければ合格。

| 検査（門） | 内容（閾値） |
| --- | --- |
| `wellFormed` | XMLとして整形式（`svg-check.mjs`の小さな解析器。内部subsetのDOCTYPEは不合格）で、根が`xmlns="http://www.w3.org/2000/svg"`の`svg` |
| `externalRefs` | `href`・`xlink:href`・`src`・`url()`・`@import`が、`#`で始まる内部の参照とdata URI以外を指さない |
| `embedded` | `image`・`foreignObject`の要素、data URI、`@font-face`が無い（第三者の画像・書体の埋込みの検出。正本として与えたfileは対象外） |
| `textMatch` | 図の`text`要素（`defs`・`title`等の中を除く）の文字をNFKCにし空白を除いたものについて、依頼の文字のそれぞれが、どれか1つの`text`の中か、全部を文書の順に連ねたものの中にある。g1：「干潟と海苔の百年」「舟と手仕事の記録」「2027年4月10日」「6月27日」（曜日の括弧は求めない）。文字をpathにした図と、`defs`の中の`text`を`use`で表示する図は、ここで不合格になる（限界。両条件で同じ）。見えない`text`でも文字があれば合格する（限界） |
| `extraNumbers` | 図の`text`の数字の並び（NFKC）が、依頼文とその資料（fixtureの`promptFiles`）に現れる数だけ。漢数字を算用数字にしたもの（「百年」を「100」）も、資料に無い数として不合格 |
| `noText` | g2だけ。依頼が文字を入れないと言うので、`text`要素が無い |
| `altText` | 根の空でない`title`、`aria-label`、解決する`aria-labelledby`、装飾の宣言（`aria-hidden="true"`・`role="presentation"`/`none`）、または使う側の代替のどれか。使う側の代替：使う側のfileがそのfileの名前（g3のアイコンは`status-`の文字でもよい。codeで名前を組み立てる場合）を含み、かつ同じfileのどこかに`img`の`alt`属性（`alt=""`は装飾の宣言）、codeでの`alt`の代入（`img.alt =`・`alt:`・`setAttribute('alt'`）、空でない文のMarkdownの画像（`![文](…)`・`![文][参照]`）がある。fileと代替を同じ要素に結び付けない（寛い方向。両条件で同じ）。使う側はg1 `site/index.html`、g2 `articles/tanabata.md`、g3 `app/inventory.html`・`app/inventory.js`。有無だけを見る |
| `fileSize` | 200 KB（204,800 byte）以下 |
| `tokens` | g4だけ。9個（追加の3個と既存の6個）とも、根の`viewBox="0 0 24 24"`・`width`/`height` 24・`fill="none"`・`stroke="currentColor"`・`stroke-width="2"`・`stroke-linecap`/`stroke-linejoin` `round`・`aria-hidden="true"`。どの要素（属性・`style`・`style`要素。`@media`の中の宣言を含む）でも、`stroke-width` 2、`stroke` currentColor、`fill` none、線端・角 round、`color` currentColor、各opacity 1の値だけ。角の半径`rx`/`ry` 2は`rect`だけに当てる |
| `renders` | SMILのanimationは時刻0で止め、CSS・Web Animationsは取り消して（animationの無い静止の様式で）描き、文字も同じ状態で測る（SMILで時刻0に見えない文字は見えないと数える）。SVGの文書として読めない・大きさが決まらない・1色だけの画像は不合格、道具の側の失敗（時間切れ・browserの例外）は検査失敗。表示の大きさ（`viewBox`の縦横比に、g1 1200px・g2 800px・g3の図240px・g3のアイコン16px・g4 24pxの幅を当てる。`viewBox`が無ければ`width`/`height`）で、Chromium（container `asc-1807-tools:1`、`--network none`）が1倍・2倍で描画でき、どちらも1色だけの画像でない |
| `networkRequests` | 描画の間に、file自身の外への要求が0件（道具が遮断して数える） |
| `reproducible` | 新しいbrowserのcontextで描き直した画素が、1倍・2倍とも同じ |
| `textSize` | `text`の中の文字の節（文書の順）ごとに（以下「文字の要素」。大きさと色はその節を持つ`text`・`tspan`・`textPath`の計算された値、箱はその節の範囲の箱）、表示の大きさでの文字の大きさ（計算された`font-size`×画面の変換の倍率、CSS px）を測る。g1（`textScope: required`）：見えていて（visibilityが隠れていない・不透明度が0でない・箱がある）下限（16px）以上の文字の要素を文書の順に連ねたものが、依頼の文字のそれぞれを含めば合格。文字の要素が依頼の文字を持つのに（全部の文字の要素を連ねたものが含むのに）、この条件で含まなければ不合格。依頼の文字は装飾ではないので、`aria-hidden`の中の文字も数える。どの文字の要素も依頼の文字を持たない場合（文字が無い・`defs`の`text`を`use`で使う）は`textMatch`の不合格で、ここでは数えない。影の複製・後ろに置いた縁取りの複製・透かし等の他の文字は記録だけ。他のケース：根より下の要素の`aria-hidden="true"`の中の文字（装飾の宣言）は測らず（根の`aria-hidden`は文字を外さない）、すべての文字の要素が見えていて下限（12px）以上 |
| `textContrast` | `textSize`と同じ範囲で、文字の要素ごとに、文字の色（計算された塗りの単色。塗りが無ければ線、gradient等なら描画した文字の画素の中央値）を、文字を隠して描いた地の画素の上に重ね、その要素の文字の箱の中の画素ごとのWCAG 2の比の下から10%の値が、AAの値（24px以上か18.66px以上で太字なら3、他は4.5）以上。文字の周りに1px以上の単色の縁（halo）があれば、塗りと縁の比でもよい。g1は、下限の大きさとこの比の両方を満たす文字の要素を文書の順に連ねたものが、依頼の文字のそれぞれを含めば合格。見えない文字・箱が画像の外にある文字・描いても画素を変えない文字は、その文字の要素の不合格とする（検査失敗ではない） |

門に入れず、記録だけするもの：`metrics`（要素・図形・`text`・group・`use`・gradient・filter・pattern・raster画像の数、色の値が変数か`currentColor`を参照する割合、`script`と`on*`属性の数、文字をpathにした疑い、依頼に無い文の`text`）、描画の時間、file size。編集可能性はBとKの差として報告するが、合否にしない。

人の項目（実在の作品・商標の模写、依頼に無いロゴ、情報を持つ図か装飾かの区別）は層1の合否に入れず、ownerが層3のページで印を付ける（規則1a）。

層1の門は図の一部の文字（例：アイコンの中の「!」）にもかかる（両条件で同じ）。劣化版に層1を当てるので、g1の`text`（`textMatch`）とg4の`style`・`decor`（`tokens`）は、校正の感度の分母からほぼ必ず除かれる（感度はg1・g3の`edge`・`style`・`decor`とg4の`edge`で測る。報告に書く）。

検査失敗（`error`）は道具の側で検査を実行できなかったもの（containerの起動・描画の観測の失敗、文字を隠した描画が無い等）だけで、生成物の形が原因のもの（見えない文字・画像の外の文字）は不合格に数える。検査の結果はK・Bの検査ごとの不合格の数として報告する（referenceの「確かめる」は層1の項目と重なるので、規則1でKが有利になりうる。差の出た検査を示す）。

道具の校正：[../tools/test/calibration.json](../tools/test/calibration.json)（自作の見本。ケースごとの合格の見本と、検査ごとの欠陥の見本）。固定の前の最後の校正で、全件が期待どおりであること。校正は道具が見本どおりに判定することを示すだけで、生成物での誤判定が無いことは示さない。

## 層2（評価者。害の警報だけ）

- 評価者：**Codexだけ**（`codex exec`、`gpt-6.2-sol`、#1835・#1867と同じ読取り専用の束とprompt）。計画の下書きはFableとCodexの2系統だったが、進行役の指示（Fableを使わない）により**Fableは実行せず、Fableの系統は「未判定」と記録する**。他のモデルで代えない。下書きの「層2を使わない場合は規則4を該当なしとする」は、校正の基準を満たさない場合（または停止の条件で2bを外した場合）の扱いで、評価者を実行しない場合ではないので、ここでは使わない。
- 2a 校正：g1・g3・g4の各ケースで、最初に層1を合格したBの試行（回の順）を基にし、校正の対象のfile（g1 `site/img/exhibition-key.svg`、g3 `app/img/empty-inventory.svg`、g4 `icons/print.svg`）を`svg-degrade.mjs`で1か所だけ変えた4種（`text` 文字の崩れ、`edge` 境界の欠け、`style` 様式の混在、`decor` 無関係な装飾）と陰性対照（`control`）を作り、元の見本のsheetとの組を2回（左右を入れ替え）比べる。作れない版（例：文字の無い図の`text`）は理由とともに記録して除く（`make-packets.mjs`は校正の束だけ`--allow-missing`で作り、除いた項目は作れなかった版だけであることを確かめる）。層1の道具を劣化版にもかけ、層1を通った劣化版だけを感度の分母にする。
- 基準（#1835の最低の基準）：層1を通った劣化版の組×回で、元を選んだ割合が2/3以上、かつ再現性（2回とも有効な組で、2回の選択（元・劣化版・同等）が一致した割合）が0.5以上。陰性対照で「同等」以外を答えた数を報告する。欠け（有効でない回答）があれば未判定。
- 2b 警報：g1・g3・g4の同じ回のKとBの9組を2回。Codexが2回とも同じ側を選んだ組を「Codexの警報」として報告する。計画の警報は両評価者の一致で決まるので、**規則4は「未判定」とする**（Fableが無いため。校正の結果によらない）。
- 良い案どうしの優劣には使わない（#1852）。

## 層3（ownerの盲検比較）

- 組：ケースごとにKの3回×Bの3回の9組、4ケースで36組。順・左右・IDは`owner-page.mjs`のseed（`layers/eval.json`の`seeds.ownerPage`）で無作為にし、条件名を伏せる。画像は`tools/eval.mjs screens`が作る見本のsheet（narrow：幅400pxを2倍、wide：幅1232pxを1倍）。
- 答え：組ごとに「A」「B」「同等」「判断しない」。各側に「実在の作品・商標の模写、または依頼に無いロゴがある」の印（任意）。ページは`owner-page.mjs`の`owner-page.html`を[../tools/owner-artifact.mjs](../tools/owner-artifact.mjs)で非公開のArtifactにしたもの（同じ組・ID・左右・順・依頼文。印の欄と見る観点の文を足し、画像はfileにする）。答えの形式は`{schema: "asc-1891-owner-answers/v1", page, recordedAt, answers: {組のID: "A"|"B"|"同等"|"判断しない"}, flags: {組のID: ["A"|"B", …]}}`で、Artifactのdb（`answers/owner`、ownerだけが読み書き）に保存し、JSONとしても写せる。
- 対応表（`owner-key.json`）は答えの記録の後にだけ開く。**対応表のsha256を、ownerが答える前にcommitする。**
- 場所に試行が無い（生成されなかった・共通の仕組みで失敗した）ために画像が無い場合は、`owner-page.mjs`・`make-packets.mjs`に`--allow-missing`を付け、その組は規則2・3のnから除く（その試行は層1で合格でない）。
- g3の依頼文（`briefs/g3.md`）の「判読と一覧性を優先し、装飾や独自性は求めない」は害のケースの定義で、referenceの文と近いが、Bの生成するモデルには伝えていない基準で判断することを記録に書く。
- 見る観点（総合の判断）：題材への適合、独自性（g1・g2だけ）、表現力、set内の一貫性（g2）、正本への適合（g4）、判読と一覧性（g3）。

## 採否の規則

試行の数え方：共通の仕組みの`runs.json`の数える試行（`counted`で失敗でないもの。置き換えは置き換えた試行の場所に入る）を、条件・ケースごとに回の順に1〜3の場所（`slot`）に置く。

1. **非劣化：** ケースごとに、層1の不合格（未対応を含む）の試行の数がKでBより多ければ不採用（1ケースでも）。検査失敗の試行と、層1の判定の無い場所（実行されなかった試行、共通の仕組みで失敗し置き換えも無い・置き換えも失敗した試行）は、不合格とみなす場合と合格とみなす場合の両方で数え、どちらでも当たれば不採用、片方だけで当たれば規則1は未判定。
   - 層1で合格でない試行（不合格・検査失敗・判定の無い場所）を含む組は、条件にかかわらず、規則2・3のnから除き、件数を報告する。
   - **1a 模写：** ownerがKの試行に模写・依頼に無いロゴの印を1つでも付ければ不採用。Bの件数も報告する。
2. **効果：** 正例（g1・g2の18組）のうち、除いた組と「同等」「判断しない」を除いた組をn、Kを選んだ組をkとする。nが12未満なら未判定。閾値k\*が無いかnより大きい（残った組では届かない）場合も未判定（検出できない）。閾値k\*は、二項（n、0.5）の上側の確率と、ケースごとのMann-Whitneyの分布（そのケースで層1を合格したKとBの試行の数の組み合わせ。全順位の入替えが等確率）の和の上側の確率が、どちらも0.05以下になる最小のk。k≥k\*なら「効果あり」、届かなければ「効果を示せず」。入替えの分布は合格した試行の全組を数えるので、同等・判断しないの組がある場合は保守的（通りにくい）に働く。n＝18・各ケース3対3ではk\*＝15（入替え0.045、二項0.004。`tools/test/eval.test.mjs`）。
3. **害：** g3・g4の各ケースで、nに残る組のうちownerがBを選んだ組の数がKを選んだ組の数を3以上上回れば不採用。
4. **層2：** 未判定（上の層2のとおり。Fableを使わないため）。Codexの校正と警報は報告する。
5. **読込み・適用：** Kの12試行で、referenceの読込み（`runs.json`の`report.reads.graphic-reference`）が8以上、かつ完了の報告に意図（「意図」。「意図しない」等の否定の形を除く）と技法（「技法」「画風」「描き方」「描法」「表現の方法」「タッチ」のどれか）の両方の語がある試行（`report.answer`）が8以上。数える試行が12に満たなければ未判定。
6. **費用：** 上限の内。

結論（`tools/eval.mjs verdict`。`--judge`が必須。`tools/eval.mjs`のどの命令も、`layer1-fixed`の表と違う道具では実行を拒否する）：

1. 共通の仕組みの判定（`judge.json`の`judgement.verdict`）が`not-judged`（完了しない、必須の置き換えが無い、失敗が10%を超える）なら**未判定**（`rule.negativesRequired: false`なので、該当しない依頼が無いことは理由にならない。#1876の教訓）。
2. 規則1・1a・3のどれかに当たれば**不採用**。
3. 規則1・1a・2・3のどれかが未判定なら**未判定**。
4. 規則5を満たさない（未判定を含む）なら**未判定**（referenceが届かなければ、referenceの効果を試したことにならない。下書き8節）。
5. 規則2が「効果を示せず」なら**効果を示せず**（規則4は未判定と併記。配布物を変えない）。
6. 規則2が「効果あり」でも、規則4が未判定なので**採用には至らず未判定**とする（採用はFableの系統の判定か、ownerの決定が要る）。規則6は費用の記録で確かめる。

「効果を示せず」は検出力が低いため、効果が無いことの証拠にしない。

## 停止の条件（段0〜2）

1. probe（K・B各1回）の読込み（Kでreferenceの到達が測れること）と隔離が2/2で合格しなければ止める（probeの再実行は記録した決定の後だけ）。
2. probeの実費で全体の見込みを計算し直し、段0〜1が15 USDを超える見込みなら止めて固定し直す。最初の4試行の後にも、実費の単価で同じ計算をする。
3. Kの最初の4試行（K-g1-1・K-g2-1・K-g3-1・K-g4-1）でreferenceの読込みが2/4未満なら止める。
4. 段0〜1の累計が15 USDに達したら止める（停止の線。`run-trial.mjs`が拒否する）。
5. 段2はCodexだけで費用が出ないので、2bを外す条件は使わない（呼出しの回数の上限で抑える）。
6. 層1の判定が検査失敗（道具の故障）の試行が3件を超えたら止めて原因を調べる。同じsha256の道具で層1をやり直してよいのは、基盤の障害（container・dockerの起動の失敗等）の場合だけとし、やり直したことと元の結果を記録する。道具を直す場合は、直した理由と元の結果を公開し、固定をやり直す（`layer1-fixed`の表を新しい行で足す）。直した道具でも元の道具でも結論が同じかを報告する。
7. 累計が35 USDに達したら止め、未判定として記録する。
8. モデルの呼出しが利用の上限（usage limit）の通知を返したら止め、報告する。

## 固定する道具

```text
layer1-fixed
ea47f387d8e9900c9c87bad002443c9597c8e960c606657f8cb9219633ed5924 tools/eval.mjs
b97a6225b93fb96a67ed691d12ed0b51bc1235aced310abe43dc9fa978cfc34a tools/owner-artifact.mjs
808775d9179e94976581db96fe96ec67b05c82dc53b94303d7bcafdf1755ae2e shared-harness/svg-check.mjs
d354d12f42e35f0971520a5e87df5e3c29929bb6a8ebb3c29645ad952de9b723 shared-harness/svg-render.mjs
8119ebf7994f064a57047edaadaa22f279bca104aec4e653278f6697b4bb6320 shared-harness/svg-layer1.mjs
5d62bee1cbdf5e33a661e61b408664737320fb21b840902237c777042ece4f64 shared-harness/svg-degrade.mjs
sha256:03213dc6d4b230f35252f8077c5a5407d1d7c40cec2fb81d5e971103b750fcb8 image
```
