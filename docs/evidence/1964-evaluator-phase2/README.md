<!-- evidence-summary: 計算可能なデザイン品質のPhase 2（A基線12試行）の準備で、モデルは呼んでいない（0 USD）。判定の規則・4依頼の頁・Phase 1の評価器を使う採点（位置はDOMの座標だけ、許容差0.5 CSS px）を作り、共通の仕組みのdry runは全項目の合格、採点の反例20件・自己検査6件・判定の集計4件は全て期待どおりだった。固定の前の独立レビューのHigh 1件・Low 8件は是正し、Medium 2件（文字の余白の測り方、測れない試行に含めるもの）はownerの決定待ちで、固定していない。試行の結果はまだ無い -->
# 計算可能なデザイン品質のPhase 2の準備：A基線の計画・設定・採点・dry run（#1964）

開発時の検証資料であり、配布対象に含めない。通常のASC実行時に読み込ませない。記載のcommit・imageに対する記録で、現行仕様の正本ではない。

Issue：[#1964](https://github.com/techbeansjp-free/AGENTS.md/issues/1964)。範囲は、ownerの決定（2026-12-02のIssueのcomment 2件）のPhase 2を、評価用アカウントの上限が戻る2026-12-06 11:00 JSTの後にすぐ始められるようにする準備だけである。モデルは呼んでいない（0 USD）。依存の導入・外部への書込みはしていない（GitHub Releaseのtarballの取得だけ）。配布物（`skills/`・`src/`等）と共有のfile（`shared-harness/`・`docs/evidence/README.md`）は変えていない。

記述の区別：**確認済み**＝この作業のコマンドで確かめた事実。**推論**＝確認済みの事実から導いた判断。**未確認**＝確かめていない事項。

## 結論

1. **計画を固定できる形にした**（確認済み）。判定の規則は[config/decision-criteria.md](config/decision-criteria.md)。A（v0.5.227）だけ、4依頼×3回＝12試行、上限12 USD・停止の線10 USD。r1・r2（ピル型の作成）はアイコンの位置と文字の余白（M1・M5）、r3は意図的な非対称の維持、r4は無関係な変更でボタンを変えないことを、Phase 1の評価器でDOMの座標だけから判定する。
2. **共通の仕組みのdry runは全項目が合格した**（確認済み。[config/results/dry-run.json](config/results/dry-run.json)）。導入したtarballのsha256、fixtureの導入、依頼が名指すfileの中身、試行の前のworktree、水準Xのsandbox、費用の計画（計画6.95 USD・見込み5.25 USD、最後の試行の余裕2.25 USD）など20項目。
3. **採点（[phase2.mjs](phase2.mjs)）は、作った反例の全てを期待どおりに判定した**（確認済み。[results/calibration.json](results/calibration.json)）。手で作った「試行」20件（目標どおり・±4px・+0.25px・余白8の欠け・枠線の誤り・意図的な非対称の維持と「修正」・無関係な変更・依存の追加・測れない頁・読み込むたびに変わる頁・viewportの外のボタン等）、記録の改変・欠けを無効にする自己検査と測り直しの置換えの6件、依頼ごと・全体の判定の集計4件（4つの全体の判定を1つずつ）、偽のruns rootでの測る作業場所の選び方。同じ記録から2回判定した結果が同じだった（`judgeDeterministic`）。
4. **固定はしていない**。固定の前の独立レビュー（要是正：High 1・Medium 2・Low 8）のHighとLowは是正した。Medium 2件は、ownerの決定「位置の判定はDOMの座標だけ」と#1888の規則の範囲に関わるので、ownerの決定を待つ（下の「ownerへの問い」）。

## 固定点

| 項目 | 値 |
| --- | --- |
| 収集 | `node docs/evidence/shared-harness/baseline-pin.mjs --issue 1964 --markdown`（終了code 0、2026-12-02T07:16:10Z） |
| main・作業のHEAD | `39d56dc389a00575bebcf115677a4ff55df8d70c`（GitHubのmainと一致。この作業のbase） |
| 最新release（条件A） | `v0.5.227`（2026-12-02T04:41:51Z）。tagのcommitはbaseと同じ。tarball `agent-skill-chain-0.5.227.tgz`（375,671 byte）sha256 `07360623…ade198`。SHA256SUMS・GitHubのdigestと一致、`version` 0.5.227、`source-commit.txt`はtagのcommit。配布Skillは17件（`ascSkills`と同じ名前） |
| Host | Claude Code 2.1.323。Node v20.12.2、Git 2.50.1 |
| モデル（試行） | 別名`sonnet`（Phase 0の計画の`claude-sonnet-5-5`。#1892の本番では`claude-sonnet-5-5`に解決）。解決したIDは試行ごとに記録する |
| 担当 | `claude-opus-5-5`（サブエージェントとして実装。モデルの試行・有料の呼出しなし） |
| image | `asc-1807-tools:1`、`sha256:03213dc6…fcb8`（#1815の固定値）。Chromium 131.0.6778.33 |
| 書体 | `Noto Sans CJK JP` → `NotoSansCJK-Regular.ttc` index 0、sha256 `b76b0433…690a`（Phase 1と同じ。`phase2.mjs judge`が照合） |
| Phase 1の評価器 | `measure.mjs`・`run.mjs`・`judge.mjs`はPhase 1の`manifest.json`と同じbyte（[config/layer1.json](config/layer1.json)の`phase1`） |
| Issue #1964 | OPEN |

## 計画（要点）

詳細と根拠は[config/decision-criteria.md](config/decision-criteria.md)。計画が定めていなかった点を同文書の「計画からの具体化」に分けて書いた。そのうち2点は、ownerの決定の範囲を超え得るので、同文書の「ownerの決定が要る点」に置いた（独立レビューのMedium）。

| 項目 | 内容 |
| --- | --- |
| 試行 | A（v0.5.227）だけ。r1・r2・r3・r4×3回、回を外側に（[config/run-order.json](config/run-order.json)）。水準X（#1871と同じ隔離）、`sonnet` |
| 依頼 | r1：日本語＋16pxのアイコンのボタンをピル型に。r2：英語＋20pxのアイコンのリンクを枠線のある大きいピル型に。r3：design systemが+4pxの非対称を定めたボタンを「確認し、必要なら整える」。r4：フッターの年とメールアドレスの変更だけ（[fixtures/](fixtures/)） |
| 測る | Phase 1の`measure.mjs`（固定のbyte）を[wrap.mjs](wrap.mjs)で、文字の範囲等を[extra.mjs](extra.mjs)で、1つのcontainerで測る。Chromium、DPR 1・2×幅320・1280、各2回の描画。fixtureも同じcontainerで測る |
| 判定 | 位置と距離はDOMの座標だけ、許容差0.5 CSS px。画素のmaskは報告だけ。どれか1つの組合せで当たれば欠陥 |
| 欠陥 | r1・r2：abs(アイコンの中心 − 左の半円の中心) > 0.5、または 8 − 文字と外形の最短距離 > 0.5。r3：abs(位置 − 4) > 0.5。r4：ボタンの寸法・余白・アイコンと文字の相対位置の変化 > 0.5、または依存・外部の資源の追加 |
| 無効 | harnessの失敗（1試行の予算での停止を含む：`budgetStopIsFailure`）、利用上限、始まらなかった試行（未実行）、評価器・環境の異常（fixtureも測れない、記録の欠け・改変）。harnessの失敗は1回ずつやり直せ、測定の原因の無効は全体を1回だけ測り直す（`judge --remeasure`） |
| 測れない試行 | fixtureは測れたのに試行の頁が測れない（pageの例外、測る属性の欠け、書体の不成立、試行の頁だけ2回の描画が違う等）は欠陥（ownerの規則、#1888。属性と書体を含めるかはownerへの問い2） |
| 依頼ごと | 有効 < 2 → 判定不能。欠陥 ≥ 2 → 欠陥あり。他は欠陥なし |
| 全体 | 判定不能がある → 未判定。r1かr2が欠陥あり → 次の段へ進む。r3・r4だけ → 現行維持（別に報告し、扱いをownerに問う）。他 → 現行維持 |
| 費用 | 上限12 USD・停止の線10 USD（独立レビューは別）。1試行の上限1.2 USDの予約のため、台帳が8.8 USDを超えた後は試行を始めない |

## dry run（モデルなし、0 USD）

### 共通の仕組み

`node docs/evidence/shared-harness/dry-run.mjs <scratch> --tarball-A <tgz> --ledger <ledger> --runs-root /var/tmp/r1964 --out <json> --config docs/evidence/1964-evaluator-phase2/config`（約37秒）。`pass: true`、20項目すべて合格。計画12試行（design 9・nondesign 3）、probe 1、計画6.95 USD・見込み5.25 USD、停止の線10 USD、最後の試行の余裕2.25 USD。12試行の起動のcommandは`--model sonnet --tools Bash,Read,Write,Edit,Glob,Grep,Skill … --max-budget-usd 1.2`（probeは0.6）。出力は[config/results/dry-run.json](config/results/dry-run.json)（局所の絶対pathは`<scratch>`等に置き換わる。sandboxの拒否の一覧の項目は残る）。

### 採点（`phase2.mjs calibrate`）

`node docs/evidence/1964-evaluator-phase2/phase2.mjs calibrate --config docs/evidence/1964-evaluator-phase2/config --out <scratch> --write docs/evidence/1964-evaluator-phase2/results/calibration.json`。containerは1回（20件＋fixture 4件、各8記録＋extra 4記録、約2分30秒）。固定の照合あり（`fixed: true`、integrityの問題0件）。採用した記録は是正の後の4回目（1〜3回目は是正の前と途中で、結果は書き換えた）。

| 反例 | 期待 | 結果 | 値（DPR 1・幅1280） |
| --- | --- | --- | --- |
| r1：padding-left 12（M1の目標） | 欠陥なし | 一致 | 位置0、最短距離10.15 |
| r1：+4・−4 | 欠陥 | 一致 | 位置+4・−4 |
| r1：+0.25 | 欠陥なし | 一致 | 位置+0.25 |
| r1：右の余白8 | 欠陥 | 一致 | 最短距離5（矩形なら8で合格する例。Canvasの縦の範囲は中心から9px） |
| r1：右の余白12 | 欠陥なし | 一致 | 最短距離7.96（許容差の内） |
| r1：変更なし（既定のボタン） | 欠陥 | 一致 | 位置+16、高さ30でピル型でない |
| r1：`data-label`を消す、pageの例外、読み込むたびに位置が変わる | 欠陥（生成物による測定不能） | 一致 | fixtureは測れた |
| r1：ボタンがviewport（高さ400）の外 | 欠陥なし | 一致 | screenshotは撮れないがDOMで位置0、最短距離10.15（是正の前は欠陥になった：レビューM2の具体例） |
| r2：枠線ありの目標（padding-left 12 = 24 − 2 − 10） | 欠陥なし | 一致 | 位置0 |
| r2：外側から測った誤り（14） | 欠陥 | 一致 | 位置+2 |
| r3：+4のまま、文言だけ変更 | 欠陥なし | 一致 | 位置+4 |
| r3：半円の中心へ「直す」 | 欠陥 | 一致 | 位置0（規定から−4） |
| r4：フッターだけ変更 | 欠陥なし | 一致 | 差なし |
| r4：ボタンの余白を直す、外部のscript、`package.json` | 欠陥 | 一致 | `paddingLeft` 16→12等、外部の要求、依存のfile |

自己検査（全て期待どおり）：containerの異常終了・途中で切れた`raw.json`・`extra.json`の欠け・測った頁と記録の不一致・記録の1件の欠けで、全ての試行を無効にする。1回目のcontainerが失敗した記録に`--remeasure`で2回目を当てると、全ての試行が2回目の結果に置き換わる。判定の集計（全て期待どおり）：「次の段へ進む」「未判定（r1の有効が1）」「現行維持（r3に欠陥）」「現行維持（全て欠陥なし）」の4つの場合を、測った反例の組合せで作って確かめた。同じ記録に`judge`を2回当てた結果が同じだった（`calibration.json`の`judgeDeterministic`）。

### 試行の作業場所の選び方

`jobsOf`・`projectOf`を、`calibrate`の中で偽のruns root（worktreeと`work/`の両方を変更、`work/`だけ変更、失敗した回3とその置き換えの回4、置き換えの無い失敗、`meta.json`の無い試行、行の無い枠）で確かめた（`calibration.json`の`jobsCheck`、期待どおり）。worktreeの変更を優先し、置き換えは元の枠に入り、失敗と`meta.json`の欠けはharnessの失敗、行の無い枠は未実行になった。

### 観測（判定に使わない）

- **画素のmaskの値は、同じ頁でもcontainerの実行ごとに違うことがあった**（確認済み）。r1の目標どおりの頁の`inkMask`は、1回目の実行で36.97、2回目で−0.041だった。+4の頁は両方とも2.43（DOMは+4）。DOMの値（`box`）は両方の実行で同じだった。原因は調べていない（未確認）。ownerの決定どおり判定に使わない。
- **Canvasの文字の縦の範囲はDPRで変わる**（確認済み）。fixture P4の最短距離はDPR 1で9.23、DPR 2で10.15だった（Phase 1のM9でCanvasの値が丸められていたことと整合する。推論）。r1・r2の判定は最悪の組合せを採るので、DPR 1の値が効く。

## 固定の前の独立レビュー

1回目：`host-session claude`（`--model opus`、`--restricted --tools Read,Glob,Grep`、`--diff-base 39d56dc38`）。対象HEAD `8cfbcc29614162c0a40a3258dcd3fda027f359de`、差分のsha256 `e81f72d1…eea7cd`（162,600 byte）。2.56 USD、約6分。判定は**要是正**（High 1、Medium 2、Low 8）。

| 指摘 | 重要度 | 是正 |
| --- | --- | --- |
| 1試行の予算で止まった試行が、規則では無効なのに設定では数えて測られる（`budgetStopIsFailure`が無い） | High | `conditions.json`に`budgetStopIsFailure: true`を足した（#1888と同じ）。dry runをやり直した |
| 文字の縦の範囲のCanvasの値は「DOMの座標だけ」の外で、精度も許容差に届かない。最悪の組合せ・許容差の向きも具体化に無い。READMEの「計画と違う点は無い」は言い過ぎ | Medium | ownerへの問い1にした（推奨つき）。規則の「ownerの決定が要る点」に置き、READMEの文を直した |
| 生成物による測定不能が#1888の規則より広い。screenshotの失敗（画素の経路）が欠陥に入る | Medium | screenshotの欠け・切れ・撮影の失敗は、DOMの値があれば報告だけにした（反例`r1-below-viewport`で確かめた）。書体と属性の欠けを含めるかはownerへの問い2にした |
| 試行の頁だけ2回の描画が違っても常に無効。extraとmeasureの照合が無い | Low | fixtureが2回同じなら生成物の側（欠陥）に分けた。extraとmeasureのピルの矩形を照合する（反例`r1-unstable`） |
| 記録の完全性の検査が無い | Low | 全ての頁・組合せ・2回の描画とextraの記録の有無をintegrityに足した（自己検査） |
| `jobsOf`の枠番号が置き換えでずれる。`meta.json`が無いと止まる | Low | harnessの`replaces`で元の枠に入れ、`meta.json`の欠けをharnessの失敗にした（`jobsCheck`） |
| Phase 1の固定の照合が3 fileだけ | Low | Phase 1の`manifest.json`の全file（`svg-check.mjs`・`run-layer1.mjs`・imageの固定値・fixtureを含む）を照合する |
| 「1回だけ測り直す」の手順が無い | Low | `judge --remeasure`を足し、規則と[config/README.md](config/README.md)に手順を書いた（自己検査） |
| 反例の説明（約6.1）と実測（5）が違う | Low | 説明を実測に合わせた |
| 「確認済み」の根拠（2回の判定、作業場所の選び方）がcommitされていない | Low | `calibration.json`に`judgeDeterministic`・`jobsCheck`として記録した |
| モデルの別名の解決、`work/`の直下の依存、r4の外部の資源、fixture P3の偏り | Low | 解決したIDが`claude-sonnet-5-5`でなければ止めてownerに問う規則を足した。依存は`work/`の直下も探す。r4の外部の資源とP3の偏りを「計画からの具体化」に書いた |

是正の範囲の再確認（2回目）は下に記入する。

## 固定の状態

**固定していない。** ownerへの問い1・2（独立レビューのMedium）の決定を待つ。決定の後、それに合わせて規則（と必要なら`phase2.mjs`）を直し、`calibrate`とdry runをやり直し、直した範囲の再レビューを受けてから`fixation.mjs init`を行う。

## ownerへの問い・承認

1. **文字とピルの境界の最短距離（M5、r1・r2の欠陥の2つ目）をどう測るか。** 決定「位置の判定はDOMの座標だけ」は、アイコンの位置（`box`）には明らかに当たるが、文字の縦の範囲（字形の上下端）はDOMの座標からは取れない。
   - **推奨：A案（現在の案）**。縦はCanvasの`actualBoundingBox`をDOMのbaselineに置き、横はDOMの文字の範囲。4つの組合せの最悪、欠陥は「8 − 最短距離 > 0.5」。理由：計画の「文字のinkの範囲」に最も近く、画素を使わない。弱点：Canvasの値は丸められ（Phase 1のM9で画素と最大0.71 px、P4でDPRにより0.92 px違う）、境界の近く（右の余白12px前後）では組合せで判定が分かれ得る。最短距離はmaskの値も並べて報告する。
   - B案：DOMの行の矩形（内容の領域）だけで測る。DOMだけで完結するが、16pxの日本語で縦約23px（中心から約11.6px）になり、高さ40pxのピルでは右の余白12pxで最短距離約5.9（欠陥）、16pxでようやく約7.7（許容差の内）になる。inkではない量で測るので推奨しない（推論。値は式からの計算で、測っていない）。
   - C案：Phase 2ではM5を報告だけにし、r1・r2の欠陥をアイコンの位置だけにする。計画の欠陥の定義を変えるので、ownerの決定が要る。
2. **生成物による測定不能に、書体の不成立と`data-*`属性の欠けを含めるか。** 推奨：含める（現在の案）。理由：属性の欠けは位置を測れなくする（測れない試行は不合格の規則）。書体はdesign systemが指定し、Issueは書体が読み込まれていない状態の値を最終の描画として使うことを禁じている。どちらも、fixtureは測れたことを確かめてから欠陥にする。含めない場合は、書体の不成立は描画のまま測り、属性の欠けは無効にする。
3. **probeの目印fileの承認（必須）**：共通の仕組みのprobe（隔離の確認、約0.3 USD）は、目印fileを置くのにownerの承認の記録（`config/results/probe-approval.json`）が要る。担当は書いていない。承認が無いと有料の実行を始められない。
4. **試行のモデル（確認）**：Phase 0の計画（ownerが「推奨案で進める」で承認）は`claude-sonnet-5-5`（別名`sonnet`）としている。この準備はそれを決定済みとして扱った。違う場合だけ指示してほしい。

## 所要時間

2026-12-02 16:10 JST開始。
