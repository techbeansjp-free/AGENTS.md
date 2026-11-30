# 有料の比較評価の計画（#1891、固定の版）

開発時の検証資料であり、配布対象に含めない。通常のASC実行時に読み込ませない。

Phase 0の[計画の下書き](../1891-graphic-expression/EVAL_PLAN.md)（main `a24af261`）を、実行できる形に固定したもの。問い・条件・4ケース・試行の数・層の構成・採否の規則の骨組みは下書きのままで、変えた点を2節に挙げる。規則の正確な文は[config/decision-criteria.md](config/decision-criteria.md)が正本で、結果を見た後に変えない。

## 1. 問いと条件

現行ASC（B：GitHub Release v0.5.162 = main `a24af261`）に、題材・意図から技法を選ぶ知識の条件付きreference（K：`skills/asc/references/graphic.md` 3,178 byte、[candidate/graphic.md](candidate/graphic.md)）と、そこへの到達の1文（`skills/asc/SKILL.md`へ150 byte、[candidate/entry.txt](candidate/entry.txt)。下書き2.1の(b)）を足すと、イラスト・図版で、非劣化を保ったまま、題材への適合・独自性・表現力が上がるか。業務画面（g3）と正本のあるアイコンのset（g4）で悪くしないか。

- referenceは[techniques.md](../1891-graphic-expression/techniques.md)をASCの言葉で縮めたもの（正本の優先と適用の境界、作る前の意図の1文と画風の仕様、題材に固有の主役と入替えのテスト、印の作り方による技法の選択（7種の表）、制作方式（コードが既定、画像生成・背景除去・超解像は明示の承認だけ）、確かめること、完了の報告に意図と技法を書くこと）。候補repositoryの本文は写していない。
- `skills/asc/SKILL.md`の毎回読む部分は34,566→34,716 byte（＋150。上限200 byte）。評価用の版だけで、mainは変えない。
- 4ケース：g1 郷土資料館の企画展の告知の図版（1200×630、展覧会名と会期の文字を入れる）、g2 地域の記事の挿絵3枚のset（文字なし）、g3 業務画面（在庫一覧）の空の状態の図と状態のアイコン3つ（害のケース）、g4 既存のアイコンのset（線のアイコン6個と規則）への3個の追加（正本のケース）。依頼文は[config/cases.json](config/cases.json)、projectのfileは[config/conditions.json](config/conditions.json)のfixture G1〜G4。
- 2条件×4ケース×3試行＝24試行。g2・g3・g4は1試行で3〜4個のfileを作る。

## 2. 下書きから変えた点（固定の前の決定）

| # | 下書き | 固定の版 | 理由 |
| --- | --- | --- | --- |
| 1 | 層2の評価者はFableとCodexの2系統 | **Codexだけ**。Fableの系統は実行せず「未判定」と記録する。他のモデルで代えない。規則4（層2の害）は**未判定**とし、採用には至らない（結論は「不採用」「効果を示せず」「未判定」のどれか） | 進行役の指示（Fableを使わない。評価者を実行できなければ代えずに未判定とする） |
| 2 | 制作方式はSVG・HTML Canvas | **SVGだけ**（g1〜g3の依頼文でSVGと指定する。g4は既存のSVGのsetに`.svg`の名前で足す依頼） | 層1の機械の検査（`text`の照合・token・描画）をSVGで定義したため。Canvasは評価の範囲の外 |
| 3 | 図版は「描画・2倍の確認・やり直し」で出力が増える（費用の見込み） | 生成するモデルは描画できない（水準W、Bashなし。#1804・#1876と同じ）。両条件で同じ | #1876と同じ隔離の水準。描画して確かめる能力は比べない |
| 4 | 層1の閾値は「固定の前に見直す」 | 200 KB、文字の下限はg1で16px（1200pxの表示）・他は12px、contrastは文字の箱の中の地の画素の下から10%の値でAA。g2は文字を入れない依頼なので`noText`を門に入れる。g4のtokenは既存の6個にも当てる。代替テキストは使う側（`img`の`alt`、Markdownの画像の文）でもよい | 下書きの表の項目を検査できる形にした（[config/decision-criteria.md](config/decision-criteria.md)の層1） |
| 5 | 規則2の入替えの分布は「その都度計算する手順を固定の前に固定する」 | 層1を合格したKとBの試行の数から、ケースごとのMann-Whitneyの分布の和を正確に数える（`tools/eval.mjs`の`rule2Threshold`）。同等・判断しないの組がある場合は保守的に働く | 手順の固定 |
| 6 | 規則5「referenceが読まれたか」「意図の1文・技法と理由が残ったか」 | 読込みは`runs.json`の`report.reads`、記録は完了の報告に「意図」と技法の語（技法・画風・描き方・描法・表現の方法・タッチ）の両方があること。どちらも8/12以上 | 機械で数える形にした |
| 7 | 校正の材料は「g1・g3・g4の各1つの成果物から」 | 各ケースで最初に層1を合格したBの試行（回の順）。劣化は共通の`svg-degrade.mjs`の4種（文字の崩れ・境界の欠け・様式の混在・無関係な装飾）と陰性対照 | 手順の固定。Bを基にするのは、#1835がA（現行）の画面を基にしたのと同じ |
| 8 | 停止の条件5（2bを外す） | 使わない。Codexは費用を報告しないので、呼出しの回数（校正30回、警報18回、再試行は各1回まで）で抑える | 層2がCodexだけになったため |
| 9 | 試行の数（未決事項9） | 3試行で始める（Phase 0の推奨。仮置き） | ownerの未決事項を推奨どおりに仮置きした（Issueのcomment） |
| 10 | 層3のownerの答え | 1835の`owner-page.mjs`の組・seedのまま、非公開のArtifactで答えを集める。各側に「模写・依頼に無いロゴ」の印を足す（規則1a） | 人の項目を同じ画面で記録する（下書き7節） |
| 11 | （計画のレビュー1回目） | 層1：`tspan`ごとに大きさ・色を測る、g1は依頼の文字を持つ`text`だけを門にする（`aria-hidden`の文字は測らない）、見えない文字は検査失敗でなく不合格、SMILは時刻0で止める、使う側の代替をcodeの代入・Markdownの参照式にも広げる、`rx`/`ry`は`rect`だけ、`@media`の中のtokenも照合。規則：判定の無い場所は規則1で両方に数える、規則5を満たさなければ規則2より先に未判定、`judge.json`のnot-judgedを道具で見る、置き換えは置き換えた場所に入る、劣化版にも層1を当てる、ownerの答えの形式とArtifactの道具（`tools/owner-artifact.mjs`）を固定、停止の条件6のやり直しの扱い | [review/r1.md](review/r1.md)のHigh 4・Medium 7・Low 8 |
| 12 | （計画のレビュー2回目） | 層1：根の`aria-hidden`は文字を外さない、g1は依頼の文字ごとに見えて読める文字の要素で覆われれば合格（影・縁取りの複製・透かしは記録だけ）、文字の要素の箱はその文字だけ、描画の失敗を不合格と検査失敗に分ける、CSSのanimationも時刻0で止める。規則：閾値に届かないnは未判定（検出できない）、どの命令も固定と違う道具を拒否、欠けた場所の組は`--allow-missing`でnから除く | [review/r2.md](review/r2.md)のHigh 2・Medium 7・Low 8 |
| 13 | （計画のレビュー3回目） | 層1：文字の節ごとに測る（`tspan`で強調した語を含めて依頼の文字を覆う）、g1の依頼の文字は`aria-hidden`の中でも測る、SMILは時刻0で止め、CSS・Web Animationsは取り消して撮る。`screens`は撮れないsheetを記録して除く。注の節の番号を直した | [review/r3.md](review/r3.md)の「固定の前に直す」Medium 3と、Low 8のうち4 |

収束の観測（下書き7節）：g1の6試行の主役（ベか舟、海苔の網・道具、干潟・海の風景、人物、文字だけ、その他）・配色の系統・技法（完了の報告に書かれたもの）を、進行役が描画を見て数え、#1804 ui02の12試行の数え（12/12が水面と舟の図）と並べる。盲検ではなく、記述統計の参考で、規則に入れない。

## 3. 層

- 層1：機械の検査（[config/decision-criteria.md](config/decision-criteria.md)）。共通の仕組みに足した`svg-check.mjs`・`svg-render.mjs`・`svg-layer1.mjs`（Chromium、container `asc-1807-tools:1`、`--network none`）を[tools/eval.mjs](tools/eval.mjs) `layer1`が試行ごとに当てる。道具の校正は[tools/test/calibration.json](tools/test/calibration.json)。
- 層2：Codexだけ。2a 校正（g1・g3・g4×（劣化4＋陰性対照1）×2回）、2b 警報（g1・g3・g4の同じ回の9組×2回）。#1835の`make-packets.mjs`・`run-eval.mjs`に[config/layers/eval-cal.json](config/layers/eval-cal.json)・[config/layers/eval.json](config/layers/eval.json)を渡す。
- 層3：ownerの盲検比較（36組）。`owner-page.mjs`（[config/layers/eval.json](config/layers/eval.json)のseed）で組と対応表を作り、非公開のArtifactで答えを集める。対応表のsha256を、ownerが答える前にcommitする。

## 4. 手順

1. 候補版の作成：`node docs/evidence/1891-graphic-eval/candidate/build.mjs a24af261 <scratch>/candK`。Bは`gh release download v0.5.162`（sha256をSHA256SUMS・assetのdigest・release notesと照合）。
2. dry run（モデルなし）：`shared-harness/dry-run.mjs`（[config/README.md](config/README.md)）。
3. 層1の道具の校正（モデルなし）：`node docs/evidence/1891-graphic-eval/tools/test/calibrate.mjs <scratch>/cal --write`。
4. 計画の独立レビュー（最大3回）と是正。
5. 固定：`fixation.mjs init`（設定と`layers/`、共通の仕組みのmodule）と、`decision-criteria.md`の`layer1-fixed`の表。commitしてpushする。
6. probe（K・B各1回、ownerが承認した目印のfile。`results/probe-approval.json`）。停止の条件1・2を確かめる。
7. 生成24試行（`run-all.mjs`）。最初の4試行の後に停止の条件2・3を確かめる。
8. 収集（`collect.mjs`）と判定（`judge.mjs`）、層1（`tools/eval.mjs layer1`）。
9. 見本のsheetと劣化版の層1（`tools/eval.mjs screens`）、層2a・2b（`make-packets.mjs`。校正の束は作れない劣化版を除くため`--allow-missing`・`run-eval.mjs --evaluator codex --methods P --retries 1`）、表（`tools/eval.mjs cal`）。この一連は、固定の前に、校正の見本で作った24試行の模擬のruns rootでモデルなし（`run-eval.mjs --dry-run`）に通した。
10. 層3のページ（`owner-page.mjs`→Artifact）。対応表のsha256をcommitする。ownerの判断は作らない。
11. 規則の当てはめ（`tools/eval.mjs verdict`）。ownerの答えが無い間は規則1a・2・3が未判定。
12. 結果の独立レビュー。

## 5. 費用

上限35 USD（段0〜1で15 USD、段2で20 USD）。見込み：probe 2回0.3〜0.4、生成24試行8.4〜13.4 USD（下書きの単価の上端0.56）。段2はCodexだけで、USDの費用は生じない（subscriptionの内。tokenと時間を記録する）。下書きの見込み（段2のFable分12〜15 USD）は使わない。停止の条件は[config/decision-criteria.md](config/decision-criteria.md)。

## 6. 検出力

下書き9.1のとおり低い（正例でKを0.75の確率で選ぶ真の効果があり、害のケースで中立でも、採用に至る確率は独立とみなして約0.17）。さらに規則4が未判定なので、この評価は採用に至らない。目的は、強い効果か害を見つけることと、層1の機械の検査で非劣化を確かめることである。「効果を示せず」を効果が無いことの証拠にしない。
