<!-- evidence-summary: 技法の選択のreference（K）と現行（B）の比較：不採用（規則3：害のケースg3・g4でBが選ばれた。層3はownerの指定でFableとCodexの協議。効果の規則2は効果あり）。層1はK 12試行・B 12試行の計24試行すべて合格（非劣化の違反なし）。共通の仕組みにSVGの層1の検査を足した -->
# 技法の選択のreferenceの比較評価（#1891）

開発時の検証資料であり、配布対象に含めない。通常のASC実行時に読み込ませない。記載のcommitに対する記録で、現行仕様の正本ではない。

Phase 0（[1891-graphic-expression](../1891-graphic-expression/README.md)）の評価計画を固定し、条件K（技法の選択のreferenceと入口の1文を足した候補版）と条件B（現行のリリース版v0.5.162）を比べる記録。

| file | 内容 |
| --- | --- |
| [EVAL_PLAN.md](EVAL_PLAN.md) | 固定した計画（下書きから変えた点、層、手順、費用） |
| [config/](config/) | 共通の測定の仕組みの設定（[decision-criteria.md](config/decision-criteria.md)が判定の規則）、層1〜3の設定（`layers/`） |
| [candidate/](candidate/) | 条件Kの差分（`graphic.md`・`entry.txt`）と、候補版を作る`build.mjs` |
| [tools/](tools/) | Issueの小さな接続（`eval.mjs`：層1・見本のsheet・層2の表・採否の規則）と試験・層1の道具の校正（`test/`） |

SVGの検査そのものは共通の仕組みに足した（[shared-harness/README.md](../shared-harness/README.md)の「#1891で加えたもの」）。

## 結論（固定の規則の当てはめ）

**不採用（規則3：害のケースの比較）。** 層3の判断者は、ownerの指定でFable（`claude-fable-5-2`）とCodex（`gpt-6.2-sol`）の協議である（[config/plan-change-layer3.md](config/plan-change-layer3.md)）。害のケースg3・g4の両方で、判断者がBを選んだ組がKを選んだ組を3以上上回った（g3：B 6・K 3、g4：B 6・K 1、各9組）。効果（規則2）は「効果あり」（g1・g2で判断の付いた17組のうちK 15、閾値15）だが、固定の規則の順で規則3の不採用が先に立つ。この不採用は協議で決まった組があって成り立ち（初めから両者が一致した組だけではg3・g4とも差1）、g3は閾値ちょうどである（下の「層3」）。配布物（`skills/`）は変えない。

| 規則 | 結果 | 根拠 |
| --- | --- | --- |
| 1 非劣化（層1） | 該当なし | K 12試行・B 12試行の計24試行すべて層1に合格（不合格0・検査失敗0・未対応0）。[config/results/layer1.json](config/results/layer1.json) |
| 1a 模写 | 未判定 | 人の確認者がいない。`tools/eval.mjs verdict`は印の無い答えを「該当なし」と出すが、計画の変更のとおり未判定と読む（規則3で不採用なので結論は変わらない） |
| 2 効果（g1・g2） | 効果あり | 18組のうち判断の付いた17組（判断しない1組）でK 15・B 2、閾値15（二項0.0012、並べ替え0.045）。[config/results/verdict-layer3.json](config/results/verdict-layer3.json) |
| 3 害（g3・g4） | **不採用** | g3：B 6・K 3（差3）、g4：B 6・K 1・同等2（差5）。どちらも閾値3以上 |
| 4 層2 | 未判定 | Fableの系統の層2を実行していない（Fableの指定は層3についてのもの）。Codexの校正は基準を満たした（下）。`verdict-layer3.json`の`r4.why`の「Fableを使わない」は層2についての道具の文 |
| 5 読込み・記録 | 満たす | Kの12試行すべてでreferenceを読み、完了の報告に意図と技法を書いた（12/12・12/12） |
| 6 費用 | 上限の内 | 約22.8 USD（生成とprobe 5.18、層3のFable 14.29、独立レビュー（層3の変更3回・結果1回）3.33。上限35 USD）。下の「層3」 |

共通の仕組みの判定（`judge.json`）は`levels`（完了、失敗0、置き換え0）。`judge.json`の`graphic-reference`はBでも12/12と出るが、Bにはreferenceが無く、その値は意味を持たない（共通の仕組みが参照の無い条件を「到達」と数えるため）。規則の当てはめは[config/results/verdict-layer3.json](config/results/verdict-layer3.json)（`tools/eval.mjs verdict`に層3の答えを渡したもの）。層3の前の当てはめ[config/results/verdict.json](config/results/verdict.json)（層3の答えなし、未判定）は記録として残す。

## ownerの決定（2026-11-30）

進行役を通じて次の決定を受けた。

1. ownerの盲検比較の答えは個人の判断で、結論に使わない。ownerに判断を求めるページを作らない・公開しない。→ **ページは作っていない・公開していない**（対応表も作っていない）。
2. その後のownerの言葉（原文）：「最終的にはfable codex と協議して決めればいいと思っている。私の意見は別にどうでもいい。」→ 層3をFableとCodexの協議で行う手順と道具を用意した（[config/plan-change-layer3.md](config/plan-change-layer3.md)、[tools/deliberate.mjs](tools/deliberate.mjs)、[config/layers/eval-l3.json](config/layers/eval-l3.json)、試験）。最初の確認の呼出しは、この作業sessionの許可の仕組み（Claude Codeのauto modeの判定）で拒否された（回避も代替もしなかった）。
3. 拒否の後、ownerは「再試行する」を選んだ（進行役が伝えた）。進行役は、決定2をFableとCodexを層3の判断者とする明示の指定として伝えた。→ 計画の変更を層3の前に記録し、独立レビュー3回（条件付き・条件付き・実行してよい）を経て固定をやり直し（[config/results/fixation-layer3.json](config/results/fixation-layer3.json)）、層3を実行した。今回はFableの呼出しは拒否されなかった。

## 結果（2026-11-30、Claude Code 2.1.323、`claude-sonnet-5-5`、固定 `25b0c4ab`＋refix）

### 事実（測定値）

| | K | B |
| --- | --- | --- |
| 試行 | 12（失敗0） | 12（失敗0） |
| 層1の合格 | 12/12 | 12/12 |
| referenceの読込み | 12/12 | —（referenceが無い） |
| 完了の報告に「意図」と技法の語 | 12/12 | 0/12（技法の語だけ2/12） |
| 費用の合計（Hostの計算値） | 2.7812 USD | 2.1787 USD |
| 1試行の費用の中央値 | 0.1776 USD | 0.1659 USD |
| 生成の時間の合計 | 15.1分 | 9.0分 |
| 出力token | 115,059 | 72,594 |
| 入力token（cache込み） | 1,469,608 | 1,604,421 |
| turn | 146 | 141 |

- 費用の内訳（台帳）：probe 2回 0.2180 USD、生成24試行 4.9599 USD、計5.1779 USD（上限35 USD、段0〜1の停止の線15 USDの内）。層2のCodexは費用の報告が無い（44回、校正26回・警報18回、各約30秒、計約18分）。層2のFableは0回（層3のFableは下の「層3」）。
- 時間（wall）：probe 2回と生成24試行で約1時間10分（他の作業のcontainerと並行）。層1のcontainerの実行（24試行・102file）約30.5分（`layer1.json`の`wallMs`）、見本のsheetと劣化版の層1 約15分。
- 層1の記録だけの値（合否に使わない）：g2のKはfilterを3個使い（Bは0）、file sizeはK 51.3 KB・B 42.2 KB（9file）。g1はKが図形48・`text`9、Bが図形29・`text`15・gradient 2。色の値が変数・`currentColor`を参照する割合は、g4（両条件とも1.0）を除き0〜0.08（最大はK-g2-3）。file sizeのKBは1000 byte。
- 収束の観測（進行役が描画を見て数えた。盲検ではなく、画像を公開していないので第三者は確かめられない。規則に入れない）：g1の6試行すべてが、舟（ベか舟）・水面と干潟の横の帯・flatなベクターの図で、海苔の網（ひび）が5/6、太陽か月の円が4/6、紺・深緑の地が5/6（K-r3だけ明るい地）。
- 層2（Codexだけ、[config/results/layer2.json](config/results/layer2.json)）：校正の基はB-g1-1・B-g3-1・B-g4-1。作れた劣化版10（g1 4・g3 3・g4 3。g3・g4の文字の崩れは文字が無く作れない）、層1を通った劣化版6（g1の文字・境界、g4の様式・装飾は層1で落ちた）。層1を通った強い劣化の検出12/12、再現性13/13、陰性対照の誤検出0/6で、#1835の最低の基準を満たした。層1で落ちた劣化版も、Codexは4版×2回すべて元を選んだ。警報（同じ回のKとB、2回とも同じ側）は9組中5組：Bへ2組（g3の回1、g4の回1）、Kへ3組（g1の回3、g3の回2・回3）。Fableの系統が無いので、計画の警報（両評価者の一致）は作れず、規則4は未判定。

### 推測（確かめていない）

- g1の収束は#1804 ui02の「12/12が水面と舟の図」と同じ型で、Kで収束が減った様子は見えない（上の盲検でない観測からの解釈）。

- 層1で差が出なかったのは、両条件とも小さなSVGで、文字・代替テキスト・外部の参照の誤りが起きにくい依頼だったためと考える。referenceの「確かめる」が層1と重なるので、規則1はKに有利になりうるが、Bも全件合格したので結論には影響しなかった。
- Kの生成の時間と出力tokenが多いのは、referenceを読み、意図と画風の仕様を書いてから描いたためと考える（g2の回2・回3で長い）。
- Codexの警報はKへ3・Bへ2で、どちらかへの偏りは見えない。良い案どうしの比較にLLMの判断を使わない（#1852）ので、効果の根拠にしない（層3はownerの決定でこの規則を上書きした：[config/plan-change-layer3.md](config/plan-change-layer3.md)）。

### 公開した記録

[config/results/](config/results/)：`fixation.json`（固定とrefix）、`probe-approval.json`、`probes/`、`trials.json`・`runs.json`・`ledger.jsonl`・`published.json`・`judge.json`（共通の仕組み）、`layer1.json`、`layer2.json`、`verdict.json`（層3の前）、`dry-run.json`、層3の`fixation-layer3.json`・`layer3-judges.json`（盲検の要約）・`layer3-result.json`・`layer3-answers.json`・`layer3-key.json`・`verdict-layer3.json`。生のtrace・生成物・画像・評価者の生の出力は公開していない（作業者のscratch）。

## 層3（FableとCodexの協議、2026-11-30）

### 事実（測定値）

- 手順：36組（ケースごとにKの3回×Bの3回）を72束（2回目は左右とIDを替える）にし、Fable・Codexがそれぞれ72束すべてを判断した。各評価者の判断（2回とも同じ側ならその側、それ以外は同等）が一致した組はその結果、違う組は協議を1回行った（[config/plan-change-layer3.md](config/plan-change-layer3.md)）。
- 1回目：144呼出しすべて有効（Fable 72/72、Codex 72/72。再試行0、欠け0、使用の上限0、環境の失敗0）。確認の呼出し（preflight）は1回目の前と協議の前に1回ずつ行い、2回とも成功（台帳の1回目の146呼出しはこの2回を含む）（init eventに`memory_paths`は無かった）。
- 一致：同じ束での選択の一致は56/72。評価者の判断の一致は20/36組（g1 5・g2 7・g3 5・g4 3）。違った16組はすべて、片方が同等で他方が側を選んだ組で、KとBで正面から割れた組は0。
- 左右の入替えでの一貫（2回とも同じ選択）：Fable 30/36、Codex 26/36。1回の答えが同等だったのはFable 5回・Codex 5回。
- 協議（16組×2）：16組のうち15組で一致した（両者が同じ側）。判断を変えたのは、同等から側へ移った場合だけ（Codex 10組、Fable 6組）。側を選んでいた判断が逆の側へ変わった例は0。15組では同等だった方が相手の側へ移り、split の1組ではCodexが同等からFableと逆の側へ移った。1組（g1）はsplit（Fable K、Codexは同等からBへ）で判断しない。
- 組の結果（[config/results/layer3-result.json](config/results/layer3-result.json)）：g1 K 7・B 1・判断しない 1、g2 K 8・B 1、g3 K 3・B 6、g4 K 1・B 6・同等 2。全体でK 19・B 14・同等 2・判断しない 1。
- 結果の決まり方（ケースごと）：g1 一致5組（K 5）・協議3組（K 2・B 1）・split 1組、g2 一致7組（K 7）・協議2組（K 1・B 1）、g3 一致5組（B 3・K 2）・協議4組（B 3・K 1）、g4 一致3組（B 1・同等 2）・協議6組（B 5・K 1）。**規則3の不採用は協議の結果があって成り立つ**：初めから一致していた組だけでは、g3・g4ともBとKの差は1。g3の差3は閾値ちょうどで、Bの組が1つ変われば当たらない。g4で協議によりBになった組の理由の多くは、評価者自身が「差は小さい」「僅差」と書いている（主に印刷のアイコンの形の差。[config/results/layer3-judges.json](config/results/layer3-judges.json)）。
- 費用：Fable 14.2922 USD（1回目72回 11.3329、協議16回 2.9052、確認2回 0.0541。上限25 USD）。Codexは費用の報告が無い。Fableのtoken：出力123,722、cache作成557,584、cache読込み1,818,202。Codexの1回目のtoken：入力4,720,610（cache読込み4,088,064）、出力30,741。
- 時間（wall）：1回目 約15分（Fable 3 worker・Codex 2 worker、並行）、協議 約7分。呼出しの時間の合計はFableの1回目27.3分、Codexの1回目29.9分。
- 記録の順：盲検の要約[config/results/layer3-judges.json](config/results/layer3-judges.json)（束のIDとA/Bだけ）をcommit `52dd19ee`で公開した後に、新しい呼出しをしない指定（`--no-new-calls`）で結果を書き、対応表[config/results/layer3-key.json](config/results/layer3-key.json)を当てた。結果を書いた後の台帳のsha256（`23e4a02f…`・`d092314a…`）と`key.json`のsha256（`62c55b65…`）は、要約と固定の記録に一致した。

### 推測（確かめていない）

- g3（在庫一覧の空の状態とアイコン、判読と一覧性を優先）とg4（既存のアイコンのsetへの追加）でBが選ばれたことについて、Kがreferenceに従って意図・画風を作り込み、簡素さや既存の様式との一致が求められる依頼で過剰になった可能性はある。ただし、g4の協議の理由は細部の差（アイコンの形）に留まり、この解釈を支えるほどではない。層2のCodexの警報はg3でK 2・B 1、g4でB 1で、向きは一定でない（g3の同じ回の3組は層3でもK-r1がB、K-r2・K-r3がK）。Codexは層2と層3の両方の評価者なので独立な確かめではない。
- g1・g2の「効果あり」はちょうど閾値（15/17）で、Kを選んだ組が1つ減れば（k＝14）閾値を下回る（判断しない1組がBでも、n＝18で閾値は15のままで結果は同じ）。良い案どうしの比較にLLMを使うこと自体の妥当性は校正していない（#1852の限界）。

### 限界

- 判断者はLLMで、人の利用者の代わりではない。Fableは生成（Claude）と同じ系統で、同系統の出力を好む偏りが入り得る。FableとCodexの協議は校正していない（ownerの指定であり、校正を条件にしていない）。
- 協議は相手に寄せる圧力を生み得る。今回の変更は16組のうち15組で同等から相手の側への移動で、圧力か再検討かは区別できない。規則3の不採用は協議の結果があって成り立つ（上）ので、この限界は規則2より規則3に強く効く。
- 計画の変更は生成・層1・層2の結果の後に書いた。作業者は層2の警報の向きを見ていた。判断者は匿名の束だけを見た。
- 他の限界は[config/plan-change-layer3.md](config/plan-change-layer3.md)の「限界」と独立レビューのLow（N-1〜N-3）。

## 独立レビュー

- 計画：`host-session claude`（opus）で3回（[review/](review/)）。1回目 High 4・Medium 7・Low 8、2回目 High 2・Medium 7・Low 8、3回目「条件付きで固定してよい」（固定の前に直すMedium 3、Low 8）。すべて是正か扱いを記録した（`r*-remediation.md`）。
- probeの後の`probe-check.mjs`の是正：1回（[review/probe-check-review.md](review/probe-check-review.md)、条件付きでよい。条件を是正した）。
- 結果：1回（[review/results-r1.md](review/results-r1.md)、「条件付きで提出してよい」。条件のM1・M2・L3と、L1・L2・L4・L5を是正した：[review/results-r1-remediation.md](review/results-r1-remediation.md)）。
- 層3の計画の変更：3回（[review/l3-change-r1.md](review/l3-change-r1.md) 条件付き High 1・Medium 4・Low 10、[review/l3-change-r2.md](review/l3-change-r2.md) 条件付き Medium 1・Low 6、[review/l3-change-r3.md](review/l3-change-r3.md) 実行してよい・Low 3）。是正は`l3-change-r*-remediation.md`と計画の変更の文書。
- 層3の結果：1回（[review/l3-results-r1.md](review/l3-results-r1.md)、「条件付きで提出してよい」、Medium 2・Low 8。M-1（規則2の感度の記述の誤り）・M-2（不採用が協議の結果で成り立つことの書き漏れ）とL-1〜L-8をREADMEで是正した。数値・束のIDからの再計算・規則の当てはめは問題なしとされた）。

## CodeRabbitの指摘（固定・測定済みのfile、2026-11-30）

PR #1923のCodeRabbitのreview（19件）のうち、固定の記録（`results/fixation.json`・層1の`layer1-fixed`・`results/fixation-layer3.json`）で固定して測定に使ったfile、または使った手順の文書への指摘は、測定と結論の対応を保つため書き換えない。この測定への影響と残る限界を記録する（影響の確かめは作業者が記録で行った）。

| file | 指摘 | この測定への影響 | 残る限界 |
| --- | --- | --- | --- |
| `shared-harness/svg-check.mjs` | 単色fillの文字が後の図形に隠れても`textContrast`が合格し得る／輪郭の不透明度をhaloの判定に入れない／stylesheetの要素限定tokenを照合しない | 確かめていない。層1は両条件とも24/24合格で規則1に当たらず、結論は規則3（層3）で決まるので結論は変わらない | 層1は、隠れた文字・半透明の輪郭・stylesheetの限定に対して偽の合格（または誤り）を出し得る |
| `shared-harness/svg-render.mjs` | 再描画（`1-again`）の失敗を観測に残さない | 確かめていない（層1の検査失敗は0） | 再描画の決定性の確認で、道具の失敗と画像の不一致を区別できない |
| `shared-harness/svg-degrade.mjs` | 置換しても変わらない文字列を劣化版として返し得る | 無し：作った文字の劣化版はg1だけで、元と異なる（「2027年」→「2227年」、層1で不合格）。g3・g4は文字が無く作らなかった | 他の設定で変化のない劣化版が出得る |
| `tools/eval.mjs` | 欠落したSVGの代替のpathを採点し得る／校正用SVGの欠落の報告が遅い／narrowのsheetがscale 1の失敗でも除かれる／`status.json`の無い回を校正の欠落に数えない／共有moduleのimportとCLIの入口のpathの形 | 無し：層1の欠落0、校正のSVGはすべてあった、層2・層3の束で欠けた画面0、校正の呼出しは全回で`status.json`があった（再現性13/13）、作業のpathに`#`等は無く道具はすべて実行できた | 欠落・失敗・特殊な文字のpathがある将来の実行では、数え方が外れ得る |
| `tools/deliberate.mjs` | CLIの入口の判定（`pathToFileURL`） | 無し：作業のpathに特殊な文字は無く、1回目・協議・要約はすべて実行できた（層3の固定のsha256を保つため変えない） | 空白・`#`等を含むpathでは入口が動かない |
| `candidate/build.mjs` | repositoryの中の出力先を作成前に拒否しない | 無し：候補版はscratchに作った | 誤ってrepositoryの中を指定すると作成してしまう |
| `config/README.md` | 一括実行の前に停止条件3の確認点が無い／総合判定の`--layer1`がscratchの集計でなく公開の写し | 無し：Kの12試行すべてでreferenceを読んだ（停止条件3に当たらない）。公開の`results/layer1.json`はscratchの集計とsha256が同じ（`66760cea…`） | 手順の文書としての不足（実行した手順の記録なので書き換えない） |
| `tools/owner-artifact.mjs` | 前回の保存の読込みの前に保存できる | 無し：ownerの決定1でページを作らず、使っていない | 使う場合は直してから使う |

固定していない試験と一覧は直した：`tools/test/deliberate.test.mjs`（使用の上限の呼出しが行われ、statusが残らないことを実際の出力先で確かめる）、`tools/test/eval.test.mjs`（縮小の閾値k＝13）、`docs/evidence/README.md`（一覧の結論）。

## 状態

測定は終わった（層1〜3）。結論は不採用（規則3）。
