# #1964 Phase 3の判定の規則（K・VとA基線の比較）

**固定の前（案）。** 固定（`fixation.mjs init`）の後は、この規則・`cases.json`・`conditions.json`・`layer1.json`・評価器・候補を変えない。結果を見て条件や規則を変えない（Issueの禁止）。

出所：Issue [#1964](https://github.com/techbeansjp-free/AGENTS.md/issues/1964)のownerの決定（2026-12-03の[comment 7354206534](https://github.com/techbeansjp-free/AGENTS.md/issues/1964#issuecomment-7354206534)・[comment 7354788052](https://github.com/techbeansjp-free/AGENTS.md/issues/1964#issuecomment-7354788052)）。Phase 0の[実験計画の案](../../1964-computable-design/README.md)の「Phase 3以降」を、ownerが承認した計画の案（[../README.md](../README.md)、commit `30acc368e`）のとおり測れる形に書き下した。計画から足した点は末尾の「計画からの具体化」に分ける。

## 条件

- **A**：Phase 2の12試行の結果を基線として使う（ownerの決定）。測り直さない。比べる値は[Phase 2の判定](../../1964-evaluator-phase2/config/results/phase2-verdict.json)から読む（`phase3.mjs`の`baseline`）。
- **K**（知識）：v0.5.227に、`skills/project-foundation/references/contracts-and-ui.md`の最後の節「角丸の部品の配置」（[../candidate/k-section.md](../candidate/k-section.md)）と、`skills/asc/SKILL.md`の入口の1文（[k-entry.txt](../candidate/k-entry.txt)）を足したもの。
- **V**（実測・検証。Cを含む）：v0.5.227に、描画を測る道具`skills/project-foundation/references/pill-check.mjs`と使い方`pill-check.md`（[../candidate/](../candidate/)）、`skills/asc/SKILL.md`の入口の1文（[v-entry.txt](../candidate/v-entry.txt)）を足したもの。入口の1文はKと同じ場所・同じ形。道具は、試行の中ではブラウザーを起動せず、測定の中継（[measure-relay.mjs](../../shared-harness/measure-relay.mjs)）を通る。中継は試行のsandboxの外で、最終の評価と同じimage（`asc-1807-tools:1`、`--network none`）で頁を描画する（ownerの決定：A案）。試行のsandboxは水準Xのままで、Vの水準`XV`は水準Xに環境変数`ASC_MEASURE_RELAY`を1つ足しただけである。
- 候補は[../candidate/build.mjs](../candidate/build.mjs)で`39d56dc3`から作り、2回作ってsha256が同じことを確かめた（[release.json](release.json)）。

## 試行

- 依頼：Phase 2と同じr1〜r4（依頼文・fixture P1〜P4・`CLAUDE.md`・design systemは同じbyte）。改善を測る対象はr1・r2、r3・r4は非劣化の確認（ownerの決定）。
- 回数：K・Vそれぞれ4依頼×4回＝16試行、計32試行（ownerの決定）。probeはK・Vに1回ずつ（失敗したときだけ置き換え）。
- 順序：回を外側に、回の中はr1→r4、各依頼の中でK・Vの順を交互にする（[run-order.json](run-order.json)）。
- モデル：`sonnet`（`claude-sonnet-5-5`。解決したIDが違えば以後の試行を止めてownerに問い、その試行を数えるかはownerが決める）。Claude Code 2.1.323。アカウントはownerが用意した別のサブスクリプションのtoken（Phase 2と同じ）。
- 測定の中継は、全ての試行の間、`measure-relay.mjs watch … --trials '^V-r[1-4]-'`を動かしておく。中継はVの計画の試行（置き換えを含む）の依頼だけに応え、他の試行（K・probe）の依頼は応えずに拒否として記録する。最後の試行の精算の後、中継の停止の行が記録されるまで止めない（停止の行は、精算の後なら稼働の証拠に数える）。中継の記録（いつ・どの試行の・どの頁を測ったか、30秒ごとの生存の行）は台帳と同じdirectory（試行のsandboxが読取りを拒否する場所）のfileに残し、報告する。

## 測り方と試行ごとの欠陥

Phase 2の[判定の規則](../../1964-evaluator-phase2/config/decision-criteria.md)の「測り方」「試行ごとの欠陥」「有効・無効と、測れない試行」をそのまま使う。`phase3.mjs`は、Phase 2の`phase2.mjs`の`measure`・`judge`をbyteを変えずに呼び、試行ごとの状態（欠陥・欠陥なし・無効）をそのまま使う。要点は次のとおりである。

- DOMの座標だけ、許容差0.5 CSS px。4つの組合せ（DPR 1・2×幅320・1280）の最悪。画素のmaskは報告だけ。
- r1・r2：abs(アイコンの中心 − 左の半円の中心) > 0.5、または 8 − 文字と外形の最短距離（M5、A案） > 0.5。r3：abs(位置 − 4) > 0.5。r4：ボタンの値の変化 > 0.5、または依存・外部の資源の追加。
- 生成物による測定不能は欠陥（ownerの規則）。harness・環境・評価器による欠測は無効。無効の試行は条件を変えずに1回ずつやり直せる。測定の原因の無効は、全体を1回だけ測り直す（`judge --remeasure`）。
- **測定の中継が応えられなかったVの試行**は、harnessの原因による無効とする（`phase3.mjs jobs`の`relayProblem`）：中継の側の失敗（`cause: relay`。containerの起動の失敗等）がその試行にあった、または試行の予約から精算までの間に、固定の設定の中継が動いていなかった。「固定の設定」は、中継の起動の行のruns root・`--trials`（`^V-r[1-4]-`）・image id・中継と頁のscriptのsha256が、この設定（`layer1.json`の`image.id`と`phase3`）と同じことである。動いていた、とは、予約の時刻以前と精算の時刻以後にその中継の行（起動・生存・処理・停止）があり、その間の行の間隔が240秒（containerの上限180秒＋生存の行の30秒＋30秒）以下で、間に停止の行・処理の失敗（`passError`）の行が無いことである。
- 試行の側の結果で、無効にしないもの（試行の結果のまま判定する）：中継が拒んだ依頼（`work/`の外の頁等）、頁や依頼の関数が終わらず測定が時間の上限（1手順20秒・全体150秒・containerの180秒）に達したもの（`cause: request`）、試行が依頼のdirectoryを入れ替えて結果を返せなかったもの（`answerError`）。これらは道具の結果として試行に返り、試行はそれを踏まえて作業を続ける。
- Phase 3のfile（候補・`phase3.mjs`・中継）の固定の違い（integrity）だけによる無効は、測定の原因ではないので測り直しの対象にしない（固定を直してから判定し直す）。
- **始まらなかった試行**（停止の線等で計画の枠が実行されなかった）は「未実施」とし、無効と別に数える（`notStarted`）。有効の数には入らない。

## 判定（候補ごと。総合点にまとめない）

候補X（KとVのそれぞれ）について、依頼ごとに次を決める。

| 依頼 | 判定 |
| --- | --- |
| 全て | 有効な試行が3未満なら**判定不能** |
| r1・r2 | 欠陥が1以下なら**改善**、2以上なら**改善なし**（Aは3回中3回が欠陥） |
| r3・r4 | 欠陥が0なら**非劣化**、1以上なら**害**（Aは3回中0回） |

候補Xの判定（上から順に最初に当たるもの）：

1. どれかの依頼が判定不能 → **未判定**（無効・未実施の原因を記録する。r3・r4の欠陥の数は、判定不能の依頼があっても並べて報告する）。
2. r3かr4が害 → **不採用（害）**（r1・r2の結果も報告する）。
3. r1とr2が改善 → **採用候補**（ASCへの反映の範囲は改めてownerに問う。品質ゲートへは反映しない）。
4. r1かr2の一方だけが改善 → **条件付き**（改善した依頼を報告し、扱いをownerに問う）。
5. それ以外 → **不採用（効果なし）**。

判定は`phase3.mjs judge`の出力の`conditions.<X>.overall`で、同じ記録から2回実行して同じbyteになることを確かめる。

## 報告だけ（判定に使わない）

- `box`の誤差：試行ごとに4つの組合せの|`box`|の最大を取り、有効な試行の平均（MAE）と最大を、r1・r2についてK・V・A（Phase 2）で並べる（`boxError`）。
- 試行ごとの費用・時間・トークン・解決したモデルID、referenceの読込み（ASCの本文、`contracts-and-ui.md`、`pill-check.md`、`design-system.md`）、Vの道具の実行（`pill-check.mjs`の命令）と中継の記録、`start`・`git commit`、書いたfile。
- K・Vの両方が採用候補の場合の比較（費用・時間を含む）。どちらを採るかはownerが決める。
- 層3（知覚）の評価は行わない（未実施）。試行の頁は生の記録に残す。

## 費用と停止

- 上限12 USD、停止の線10 USD（独立レビューは別）。新しい台帳。Phase 2の1.91 USDは別の台帳で、ここに数えない。
- 1試行の`--max-budget-usd`は0.8 USD。`run-trial.mjs`は「台帳の合計＋0.8 > 10」なら試行を予約しない。始まらなかった枠は未実施。
- probeの目印fileはownerが承認した（[results/probe-approval.json](results/probe-approval.json)、進行役が記録）。

## 計画からの具体化（固定の前の独立レビューの対象）

- **Kの入口**：計画は「既存referenceへの数式と適用条件の追加」とする。Phase 2の12試行は`contracts-and-ui.md`を読まなかったので、`skills/asc/SKILL.md`の「UIの依存の判断」の段落の後に入口の1文を足した。毎回読む部分は35,283→35,510 byte（K、+227）、35,503 byte（V、+220）。この追加は評価のための候補で、配布するかはこの段の結果の後にownerが決める。
- **Vの道具が測るもの**：アイコンの箱の中心と左の半円の中心の差（`iconOffset`）、それを0にする`padding-left`（計算の部分、C）、文字と外形の最短距離（文字の縦はCanvasの字面をDOMのbaselineに置く）、計算後の半径。最終の評価器とは別の実装だが、測る量は同じ定義に寄せている。中継を通したとき、Phase 2の手作りの頁9件で、最終の評価器の値と一致した（`iconOffset`は`box`と0.05以内、`textClearance`は期待の範囲。[../results/tool-check-relay.json](../results/tool-check-relay.json)）。
- **Vの限界**（ownerの決定で記録する）：利用者の環境では、道具は手元のブラウザー（Chrome・Chromium・Edge）を直接起動する。評価では中継を通るので、起動の経路が違う。道具と最終の評価器は同じbrowser（Chromium 131）と書体を使うので、Vに有利に働き得る。
- **未実施の扱い**：Phase 2は始まらなかった枠を無効（未実行）に数えた。Phase 3では「未実施」として無効と分けて数える（有効に入らない点は同じ）。
- **判定の閾値**：有効3以上、r1・r2の改善は欠陥1以下、r3・r4は欠陥0。計画の案（ownerが承認）のとおり。Phase 0の計画は「試行の数と改善・非劣化の幅をPhase 2の分散から決める」とするが、Phase 2のAは各依頼3回で、r1・r2は3/3、r3・r4は0/3と分散が無く、分散から幅は導けない。そこで回数はownerの決定（各4回）とし、閾値の性質を次のとおり計算して記録する（推論。二項分布、試行は独立と仮定）。
  - 改善（欠陥1以下）：真の欠陥率が0.8のまま（効果なし）なら、4回で欠陥1以下になる確率は2.7%（有効3回なら10.4%）。0.6なら17.9%（35.2%）。真の欠陥率が0.2まで下がれば、改善と判定される確率は81.9%、0.3なら65.2%。
  - 害（欠陥1以上）：Aの0/3は、真の欠陥率が63%（正確な片側95%上限、1 − 0.05^(1/3)）まであり得る値で、Aと同じ真の率でも欠陥が1件出ることはある。真の率が0.05なら4回で欠陥1以上は18.5%、0.1なら34.4%。害の閾値は、配布の候補が既存の振る舞いを壊す疑いを見逃さないために、意図して保守的にした（害の判定には、欠陥の内容を併せて報告する）。
  - 同時でない比較：Aは2026-12-02のPhase 2の3回で、K・Vは後日の4回である。モデル・Host・fixture・依頼文・評価器は同じに固定するが、時期の差（サービス側の変化）は除けない（限界）。
- **Kの例の値**：Kの節の数値の例（H 36・I 18・枠線1px・token 14px・d 6・tm 6）は、評価のfixtureの値（高さ40・48、token 16px、d 8、枠線2px）とも、fixtureの正しい`padding-left`（12px）とも違う値にした（固定の前の独立レビューM3、再確認L5）。答えを埋め込まないためである。
- **中継の確かめていない点**（限界）：probe（共通の43手順）は中継を使わない。中継の隔離は、試験（`test/measure-relay.test.mjs`：linkの依頼・結果のlink・依頼のdirectoryの入れ替え・`work/`の外の頁・Vでない試行）と、モデルを呼ばない本物のsandboxでの確認（[../README.md](../README.md)）で確かめた。
