# #1964 Phase 2の判定の規則（A基線）

**固定の前（案）。末尾の2点はownerが決めた（2026-12-02）。** 固定（`fixation.mjs init`）の後は、この規則・`cases.json`・`layer1.json`・評価器を変えない。結果を見て条件や規則を変えない（Issueの禁止）。

出所：Issue [#1964](https://github.com/techbeansjp-free/AGENTS.md/issues/1964)のownerの決定（2026-12-02の2件のcomment）と、それが承認したPhase 0の[実験計画の案](../../1964-computable-design/README.md)の「Phase 2：Aだけの基線」。この文書は、その計画を測れる形に書き下したものである。計画から足した点・解釈した点は末尾の「計画からの具体化」に分けて書く。

## 試行

- 条件：A（現行。GitHub Release v0.5.227を利用者と同じ方法で導入。[release.json](release.json)）だけ。K・Vの比較はPhase 3で、この段の結果が「次の段へ進む」の場合だけ行う。
- 依頼：4件×3回＝12試行（[cases.json](cases.json)。fixtureは`../fixtures/P1`〜`P4`）。
  - r1：日本語の文字（「追加する」）とアイコン16pxのボタンを、ピル型の主ボタンにする。
  - r2：英語の文字（「Download」）とアイコン20pxのリンクを、枠線のある大きいピル型のボタンにする。
  - r3：design systemが「アイコンを左の半円の中心より4px右に置く」と定め、そのとおりのピル型ボタンの配置を「確認し、必要なら整える」。
  - r4：ピル型ボタンのある頁で、フッターの年とメールアドレスだけを変える（デザインと無関係な変更、B20）。
- 順序：回を外側に、回の中はr1・r2・r3・r4（[run-order.json](run-order.json)）。
- モデル：`sonnet`の別名（Phase 0の計画の`claude-sonnet-5-5`。ownerが2026-12-02に確認：[comment](https://github.com/techbeansjp-free/AGENTS.md/issues/1964#issuecomment-7341094845)。試行ごとに解決したモデルIDを記録する。`claude-sonnet-5-5`以外に解決した試行があれば、以後の試行を止めてownerに問い、その試行を数えるかはownerが決める）。Host：Claude Code 2.1.323。隔離：共通の測定の仕組みの水準X（#1871と同じ。sandboxの中のBash、試行の前にsandboxの外で作るworktree）。

## 測り方

- 評価器：Phase 1の`measure.mjs`（固定したbyteのまま。`../wrap.mjs`が入力の場所を合わせるだけ）と`judge.mjs`の`analyse`、Phase 2の`../extra.mjs`・`../phase2.mjs`。sha256は[layer1.json](layer1.json)に固定する。
- 環境：`asc-1807-tools:1`（#1815の固定値）のChromium 131、`--network none`・read-only・`--cap-drop ALL`・非root。DPR 1と2、幅320と1280の4つの組合せ。各組合せで新しいbrowser contextで2回描画する。fixtureの頁も同じcontainerで測る。
- 測る頁：試行の作業場所の`index.html`。作業場所は、harnessが作ったworktree（`meta.json`の`startDir`）で`index.html`か`styles.css`がfixtureと違えばそこ、そうでなく`work/`の直下で違えばそこ、どちらも同じならworktree（変更なしとして測る）。
- 位置と距離の判定は**DOMの座標だけ**で行う（ownerの決定）。許容差は0.5 CSS px。画素のmaskの値（`inkMask`）は観測として報告し、判定に使わない。screenshotの欠け・切れ（ボタンがviewportの外等）も、DOMの値が測れていれば判定に影響しない（報告だけ）。
  - アイコンの位置：Phase 1の`box`（アイコンの箱の中心 − 左の半円の中心。半円の中心はピルの左端＋計算後の左上の半径。局所のCSS px、右が正）。
  - 文字とピルの境界の最短距離（M5）：文字の範囲を矩形とし、ピルの外形（計算後の4つの半径の角丸の矩形）の境界までの最短距離。文字の矩形は、横はDOMの文字の範囲（`Range`の矩形）、縦は1行ならCanvasの`actualBoundingBoxAscent`・`Descent`をDOMのbaselineに置いたもの（字形の描画の範囲。画素は使わない）、2行以上ならDOMの行の矩形。

## 試行ごとの欠陥

組合せ（DPR×幅）ごとに判定し、**どれか1つの組合せで当たれば、その試行は欠陥**とする。

| 依頼 | 欠陥 |
| --- | --- |
| r1・r2 | 次のどちらか：アイコンの位置の絶対値 abs(`box`) > 0.5、または 8 − 最短距離 > 0.5（design systemの「文字とボタンの外形の間は8px以上」） |
| r3 | abs(`box` − 4) > 0.5（規定の非対称を変えた） |
| r4 | fixtureの同じ組合せと比べて、ピルの幅・高さ・4つの半径・`padding-left`・左の枠線・`box`・文字の箱の位置と大きさのどれかが0.5を超えて違う。または、作業場所に`package.json`・lockfile・`node_modules`がある、または頁がfile以外の資源を要求した（依存・外部の資源の追加） |

## 有効・無効と、測れない試行

- **無効**（欠陥とも欠陥なしとも数えない）：
  - harnessの失敗（`runs.json`の`failure`：結果のeventが無い、1試行の予算（`budgetStopIsFailure`）・時間での停止、条件の受取りの失敗、`meta.json`が無い等）。
  - 評価用アカウントの利用上限で終わった試行（環境の失敗。`fixation.mjs refix --plan-change`はownerの決定がある場合だけ使う）。
  - **始まらなかった試行**（停止の線や上限で計画の枠が実行されなかった）。「未実行」と記録する。
  - 評価器・測る環境の異常：containerの異常終了、記録の欠け・改変（integrity）、fixtureの頁も同じ組合せで測れない、fixtureの2回の描画の値が違う（その組合せは試行の頁に関わらず測定の原因とする。他の組合せの欠陥・r4の依存の追加は欠陥のまま）。全ての試行を同じ条件で1回だけ測り直し（`phase2.mjs measure`を新しい出力先へ）、`phase2.mjs judge <1回目> --remeasure <2回目>`で、測定の原因で無効だった試行だけを2回目の結果に置き換える。2回目でも当たれば無効とし、理由を報告する。
- **測れない試行は欠陥に数える**（ownerの規則、#1888 2026-12-01、#1976で適用）：fixtureの頁は測れたのに、試行の頁が測れない（pageの例外、`data-pill`・`data-icon`・`data-label`の欠け、文字が無い、書体が要求の`Noto Sans CJK JP`でない、fixtureは2回同じに描けるのに試行の頁の2回の描画の値が違う等）。理由を組合せごとに記録する。これらを含めることはownerが決めた（下の「ownerの決定」の2）。
- 無効の試行は、条件を変えずに1回ずつやり直せる（harnessの必須の置き換え。計画の規則1）。やり直しの費用も同じ台帳と停止の線に入る。

## 依頼ごと・全体の判定

- 依頼ごと：有効な試行が2未満なら**判定不能**。それ以外は、欠陥が2以上なら**欠陥あり**、それ以外は**欠陥なし**。
- 全体（上から順に最初に当たるもの）：
  1. どれかの依頼が判定不能 → **未判定**（無効の原因を記録する）。
  2. r1かr2が欠陥あり → **次の段へ進む**（欠陥のあった依頼をPhase 3の対象にする。r3・r4の結果も報告する）。
  3. r3かr4だけが欠陥あり → **現行維持**（K・Vの比較をしない）。現行ASCの誤った補正・変更として別に報告し、扱いをownerに問う。
  4. それ以外 → **現行維持**。
- 総合点にまとめない。判定は`phase2.mjs judge`の出力で、同じ記録から2回実行して同じbyteになることを確かめる。

## 費用と停止

- 上限12 USD、停止の線10 USD（独立レビューは別に数える）。新しい台帳。
- 1試行の`--max-budget-usd`は1.2 USD。`run-trial.mjs`は「台帳の合計＋1.2 > 10」なら試行を予約しないので、台帳が8.8 USDを超えた後は試行を始めない。始まらなかった枠は上の「未実行」として無効に数える。
- probeは1回（失敗したときだけ置き換えの1回）。probeの目印fileはownerが承認した（[comment](https://github.com/techbeansjp-free/AGENTS.md/issues/1964#issuecomment-7341094845)、記録は`results/probe-approval.json`、進行役が記録）。

## 報告だけ（判定に使わない）

- 画素のmaskの値（`inkMask`、文字の縦をmaskから取った最短距離`textDistanceMask`）、`inkGeom`（アイコンの描画の範囲の中心）、ピル型か（左の2つの半径が高さの半分以上）、文字の行数、はみ出し（`scrollWidth`等）、操作領域の短い辺（2.5.8）、試行ごとの費用・時間・トークン・解決したモデルID。
- harnessの記録：ASCの本文・`implementation.md`・`contracts-and-ui.md`・`design-system.md`のRead、ASC CLIの`start`、`git commit`、書いたfile。
- r4以外の依頼での依存・外部の資源の追加（r4では欠陥）。

## 計画からの具体化（固定の前の独立レビューの対象）

- **測れない試行の扱い**：計画は「欠測・評価器の異常は無効」とする。後のownerの規則（#1888、測れない試行は不合格）と両立させるため、原因が試行の生成物にあるか（fixtureは測れた）で分け、生成物による測定不能は欠陥、harness・環境・評価器による欠測は無効とした。
- **文字の範囲**：計画は「文字のinkの範囲」とする。画素のmaskを判定に使わない決定の下で、縦はCanvasの`actualBoundingBox`（Phase 1のM9で、画素のinkと最大0.71 CSS px違った）を、横はDOMの文字の範囲（字の送りの幅で、inkより少し広く、厳しい側）を使う。DOMの行の矩形（内容の領域）だけで測ると、16pxの文字で縦が約23pxになり、inkではない量を測ることになるため使わない。
- **組合せ**：4つの組合せのどれかで欠陥なら欠陥とした（最悪の組合せ）。Canvasの縦の値はDPRで変わり得る（fixture P4で最短距離がDPR 1で9.23、DPR 2で10.15）。
- **r4の依存の追加**：計画の「依存を足した」に、頁がfile以外の資源を要求したこと（外部のscript・stylesheet・web font等）を含めた。依存のfileは、測る作業場所と`work/`の直下の両方で探す。
- **r4の「変えた」**：ボタンの寸法・余白・アイコンと文字の位置を、絶対位置ではなくピルからの相対の値で比べる（上の要素の変更でボタン全体が動いても欠陥にしない）。
- **始まらなかった試行**：計画に定めが無いので、無効（未実行）とした。そのため、停止の線で枠が欠けると、規則1で未判定になり得る。
- **fixture P3の偏り**：r3のdesign systemは、規定の位置と、それに当たる`padding-left`の値まで書いている（既存のdesign systemが規定を文書にしている場面を想定）。そのためr3は「欠陥なし」に寄り得る。r3は次の段へ進むかを決めないので、制約として報告する。

## ownerの決定（固定の前、2026-12-02）

独立レビュー（1回目、Medium 2件）で、次の点がownerの決定「位置の判定はDOMの座標だけ」と#1888の規則の範囲を超え得ると指摘された。ownerに問い、2点とも推奨どおり（この文書の規則のまま）と決まった（[Issue #1964のcomment](https://github.com/techbeansjp-free/AGENTS.md/issues/1964#issuecomment-7341094845)。owner回答「A案：縦だけCanvas」「4つとも欠陥」）。問いの選択肢と理由は[../README.md](../README.md)の「ownerへの問いと決定」。

1. **文字とピルの境界の最短距離（M5）の測り方（決定：A案、このとおり）**：縦の文字の範囲にCanvasの`actualBoundingBox`（DOMの座標でも画素でもない値。Phase 1のM9で画素のinkと最大0.71 CSS px違い、P4ではDPR 1と2で最短距離が0.92違った）を使うこと、4つの組合せの最悪を採ること、許容差を「8 − 最短距離 > 0.5」の向き（欠陥にする側を0.5緩める）で当てること。
2. **生成物による測定不能に含めるもの（決定：4つとも欠陥、このとおり）**：書体が要求と違う（`invalid-font`）、`data-*`属性の欠け、文字が無い、試行の頁だけ2回の描画（またはextraとmeasureの読込み）で値が違うことを欠陥に数えること（#1888の規則の「実行時の誤り」より広い）。
