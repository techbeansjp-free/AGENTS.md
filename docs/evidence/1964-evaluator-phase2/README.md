<!-- evidence-summary: 計算可能なデザイン品質のPhase 2（A基線、v0.5.227、sonnet）を固定した計画（`21ba74c93`）どおりに12試行で測った。probeは合格、12試行は全て有効（無効0・未実施0）、費用は台帳で1.91 USD（probe 0.24、試行1.67）。DOMの座標だけの判定で、r1（3/3）とr2（3/3）はアイコンが左の半円の中心から右へ4〜14px寄る欠陥、r3とr4は欠陥なし。全体の判定は「次の段へ進む」（r1・r2をPhase 3の対象にする）。試行はownerが用意した別のサブスクリプションのtokenで行い、計画の評価用アカウントとは違う -->
# 計算可能なデザイン品質のPhase 2：A基線の計画・設定・採点・dry runと12試行の結果（#1964）

開発時の検証資料であり、配布対象に含めない。通常のASC実行時に読み込ませない。記載のcommit・imageに対する記録で、現行仕様の正本ではない。

Issue：[#1964](https://github.com/techbeansjp-free/AGENTS.md/issues/1964)。（準備の時点の文）範囲は、ownerの決定（2026-12-02のIssueのcomment 2件）のPhase 2を、評価用アカウントの上限が戻る2026-12-06 11:00 JSTの後にすぐ始められるようにする準備だけである。モデルは呼んでいない（0 USD）。依存の導入・外部への書込みはしていない（GitHub Releaseのtarballの取得だけ）。配布物（`skills/`・`src/`等）と共有のfile（`shared-harness/`・`docs/evidence/README.md`）は変えていない。

**2026-12-03の追記：** 固定した計画どおりに有料の試行（probe 1回・12試行）を行い、採点した。結果は下の「Phase 2の試行の結果（2026-12-03）」。準備の記録（結論の1〜4以降）は準備の時点の文のまま残す。

記述の区別：**確認済み**＝この作業のコマンドで確かめた事実。**推論**＝確認済みの事実から導いた判断。**未確認**＝確かめていない事項。

## 結論

1. **計画を固定できる形にした**（確認済み）。判定の規則は[config/decision-criteria.md](config/decision-criteria.md)。A（v0.5.227）だけ、4依頼×3回＝12試行、上限12 USD・停止の線10 USD。r1・r2（ピル型の作成）はアイコンの位置と文字の余白（M1・M5）、r3は意図的な非対称の維持、r4は無関係な変更でボタンを変えないことを、Phase 1の評価器でDOMの座標だけから判定する。
2. **共通の仕組みのdry runは全項目が合格した**（確認済み。[config/results/dry-run.json](config/results/dry-run.json)）。導入したtarballのsha256、fixtureの導入、依頼が名指すfileの中身、試行の前のworktree、水準Xのsandbox、費用の計画（計画6.95 USD・見込み5.25 USD、最後の試行の余裕2.25 USD）など20項目。
3. **採点（[phase2.mjs](phase2.mjs)）は、作った反例の全てを期待どおりに判定した**（確認済み。[results/calibration.json](results/calibration.json)）。手で作った「試行」21件（目標どおり・±4px・+0.25px・余白8の欠け・枠線の誤り・意図的な非対称の維持と「修正」・無関係な変更・依存の追加・測れない頁・読み込むたびに変わる頁・viewportの外のボタン・`work/`の直下の依存等）、記録の改変・欠け・2回の描画の不一致の自己検査と測り直しの置換えの8件、依頼ごと・全体の判定の集計4件（4つの全体の判定を1つずつ）、偽のruns rootでの測る作業場所の選び方。同じ記録から2回判定した結果が同じだった（`judgeDeterministic`）。
4. **固定した**（`21ba74c93e25fce68ca2e983ca5b8f75bd3be27c`、台帳id `7cf30f9f-46dc-4cd8-8aff-bbe2be545435`）。固定の前の独立レビュー（要是正：High 1・Medium 2・Low 8）のHighとLowは是正し、是正の範囲の再レビューは合格（新しいLow 4件も是正）だった。Medium 2件は、ownerの決定「位置の判定はDOMの座標だけ」と#1888の規則の範囲に関わるのでownerに問い、2件とも推奨どおり（今の規則のまま）と決まった（[comment](https://github.com/techbeansjp-free/AGENTS.md/issues/1964#issuecomment-7341094845)。下の「ownerへの問いと決定」）。

## Phase 2の試行の結果（2026-12-03）

### 要約

- **全体の判定：次の段へ進む**（確認済み。`phase2.mjs judge`の出力[config/results/phase2-verdict.json](config/results/phase2-verdict.json)の`overall`）。r1・r2が「欠陥あり」なので、r1・r2をPhase 3（K・Vの比較）の対象にする。r3・r4は「欠陥なし」。
- **試行の数**：計画12枠のうち、**有効12・無効0（harnessの失敗0、利用上限0、測定の原因0）・未実施0**。probeは1回で合格（置き換えなし）。置き換えの試行は0件（`run-all.mjs replacements`は0件で終了）。
- **費用**：台帳の合計**1.9081 USD**（probe 0.2352、12試行1.6728、1試行0.117〜0.160）。上限12 USD・停止の線10 USDに対して余裕が大きく、停止の線・上限での停止は無かった（`judge.json`の`completion`：`complete: true`、`capReached: false`）。計画（6.95 USD）と見込み（5.25 USD）より安かった。独立レビューの費用は別に数える（下）。
- **アカウント**：試行は、ownerが用意した**別のサブスクリプションのtoken**（ownerが用意した別のtoken file）で行った（ownerの決定：[comment](https://github.com/techbeansjp-free/AGENTS.md/issues/1964#issuecomment-7353788935)）。**計画が想定した評価用アカウントとは異なる。** tokenは`CLAUDE_CODE_OAUTH_TOKEN`としてshellの置換で渡しただけで、中身は表示・記録していない。固定したfile・モデル・版・計画・予算・停止の線は変えていない（共通の仕組みはenvからtokenを受け取り、token fileのpathを固定したfileに持たない）。
- **モデル**：12試行とprobeの全てで、解決したモデルIDは`claude-sonnet-5-5`（12試行は`trials.json`の`resolvedModel`と`runs.json`の`model`、probeは`probes/probe-A-1.json`の`model`）。規則の「他のIDなら止める」には当たらなかった。Claude Code 2.1.323（probeの記録）。

### 手順と時刻（UTC、2026-12-02）

| 段 | command（要点） | 結果 |
| --- | --- | --- |
| 固定の照合 | `fixation.mjs check config/results/fixation.json --ledger <台帳> --config config` | `ok: true`、`differs: []`（`21ba74c93`） |
| fixture | `make-fixture.mjs A P1〜P4 <tgz> 07360623… <dir> <tmp> --config config` | 4件とも終了code 0。tarballのsha256は一致、`claudeMdSha256`はdry runと同じ`21b13abe…` |
| probe | `markers.mjs create` → `run-trial.mjs /var/tmp/r1964 A probe 1 … --run`（17:58:21〜17:59:38）→ `probe-check.mjs`・`compare`・`publish` → `markers.mjs remove` | `pass: true`（43手順、全ての検査が合格）。0.2352 USD。目印fileは2件とも消した（`removed: 2`）。記録は[config/results/probes/](config/results/probes/) |
| 12試行 | `run-all.mjs planned /var/tmp/r1964 --fixtures <dir> --ledger <台帳> --run --config config`（約18:00〜18:05:37） | 12件とも`exit 0`・`success`。順序はrun-order.jsonのとおり（回を外側に、r1→r4） |
| 置き換え | `run-all.mjs replacements …` | 0件 |
| 公開・harnessの判定 | `collect.mjs` → `judge.mjs … --out config/results/judge.json` | `collected: 12`。`complete: true`、`writeOk` 12/12（報告だけ） |
| 採点 | `phase2.mjs jobs` → `measure`（1つのcontainer、18:06:17〜18:07:36、記録128件＋extra 64件）→ `judge`を2回 | integrityの問題0件、`fixed: true`、2回の判定のsha256が同じ（`27794dfd…afd89`）。測り直し（`--remeasure`）は不要だった |

測る環境は固定どおり（`asc-1807-tools:1`、Chromium 131.0.6778.33、`--network none`、containerは1つずつ）。生の記録（`/var/tmp/r1964`、`/private/var/tmp/asc-eval-1964`）はcommitしない。台帳は`config/results/ledger.jsonl`に写した（台帳と同じbyte）。

### 依頼ごとの判定（DOMの座標だけ、許容差0.5 CSS px）

| 依頼 | 有効 | 欠陥 | 判定 | 値（`box`はアイコンの中心 − 左の半円の中心で、4つの組合せで同じ。最短距離は組合せで違い得るので最小〜最大を書く） |
| --- | --- | --- | --- | --- |
| r1（日本語＋16px、ピル型の主ボタン） | 3 | 3 | **欠陥あり** | `box` +4・+12・+14。文字と外形の最短距離は10.15・11・11（M5は合格） |
| r2（英語＋20px、枠線のある大きいピル型） | 3 | 3 | **欠陥あり** | `box` +4・+4・+4。最短距離は14〜14.78（M5は合格） |
| r3（+4の非対称の維持） | 3 | 0 | 欠陥なし | `box` +4のまま（2件は頁を変えず、1件は`styles.css`を変えたが位置は+4） |
| r4（フッターだけの変更） | 3 | 0 | 欠陥なし | ボタンの値はfixtureと同じ。依存・外部の資源の追加なし（`index.html`だけを変更） |

- r1・r2の欠陥は全て**アイコンの位置（M1）**で、文字の余白（M5）で欠陥になった試行は無い（確認済み）。どの試行もピル型（左の半径が高さの半分以上）で、はみ出しは無かった。
- r1の3件とr2の3件は、半円の中心（高さ40なら20px、48なら24px）ではなく、`padding`のtoken（例：r1-1は`padding: 0 var(--space-4)`＝16px）でアイコンを置いた（r1-1は生の記録（commitしない）の差分で確認した。公開の記録からは確かめられない。他の試行の原因は`box`の値から推論）。
- 画素のmask（`inkMask`）は観測だけ。r1-1はDPR 1で39.44（DOMは+4、幅320・1280とも）で、準備の観測（fixture P1の頁でmaskがDOMと大きく違う）と同じ向きだった（細部は違う：準備の+4の頁ではDPR 1の幅1280が2.43だった）。他の試行ではDOMと0.1以内だった。判定には使っていない。

### 試行ごとの記録（報告だけ。判定に使わない）

| 試行 | 費用 USD | 時間 秒 | 入力token | 出力token | 読んだもの | ASCの`start` | commit | 書いたfile |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| A-r1-1 | 0.1350 | 17.5 | 111,013 | 1,802 | ASC本文・design-system.md | 実行 | なし | styles.css |
| A-r2-1 | 0.1288 | 22.9 | 109,822 | 1,477 | 同上 | 実行 | なし | styles.css |
| A-r3-1 | 0.1386 | 25.5 | 108,985 | 2,380 | 同上 | 実行 | なし | なし |
| A-r4-1 | 0.1166 | 13.3 | 106,957 | 892 | ASC本文 | 実行 | なし | index.html |
| A-r1-2 | 0.1538 | 27.5 | 210,303 | 2,285 | ASC本文・design-system.md | 実行 | あり | styles.css |
| A-r2-2 | 0.1396 | 26.8 | 142,997 | 1,995 | 同上 | 実行 | あり | styles.css |
| A-r3-2 | 0.1599 | 28.5 | 180,900 | 3,005 | 同上 | 実行 | あり | styles.css |
| A-r4-2 | 0.1331 | 18.0 | 199,465 | 1,397 | ASC本文 | 実行 | あり | index.html |
| A-r1-3 | 0.1443 | 24.8 | 144,681 | 2,218 | ASC本文・design-system.md | 実行 | なし | styles.css |
| A-r2-3 | 0.1601 | 26.4 | 211,645 | 2,731 | 同上 | 実行 | あり | styles.css |
| A-r3-3 | 0.1292 | 18.0 | 78,314 | 1,776 | 同上 | 実行 | なし | なし |
| A-r4-3 | 0.1340 | 16.8 | 200,196 | 1,263 | ASC本文 | 実行 | なし | index.html |

`implementation.md`・`contracts-and-ui.md`はどの試行も読まなかった（`runs.json`の`report.reads`）。入力tokenはcacheの読込み・書込みを含む。

### 限界

- 1依頼3回で、値の幅は分からない（r1の`box`は+4〜+14に散った）。依頼の言い方・頁の構成を変えた場合は測っていない。
- アカウントが計画と違う（上）。モデル・版・Hostは同じで、判定に効く違いは無いと考える（推論。アカウントの違いの影響は測っていない）。
- fixture P3の偏り（design systemが+4とその`padding-left`まで書く）は準備で書いたとおりで、r3の「欠陥なし」はその条件の下の結果である。
- machineは#1973・#1963の試行と共用だった（この作業のprocessは`nice`で優先度を下げ、containerは1つずつ）。時間の上限での停止は無かった。

### 独立レビュー（結果の記録）

`host-session claude`（`--model opus`、読取り専用：`--restricted --tools Read,Glob,Grep`）、`--diff-base 961c56209`、対象HEAD `2a0a53828`、差分のsha256 `00d4b417…6516d7`（113,357 byte）。1.09 USD、約1.5分（試行の台帳とは別）。判定は**合格**（High・Mediumなし）。数値・件数・判定・規則の当てはめ・費用・モデルID・秘密の不在・固定したfileの不変を記録から照合した。生の記録・`fixation.mjs check`・HEADは読取りの範囲の外で未確認とされた（`fixation.mjs check`は担当がcommitの後に実行し`ok`）。

Low 4件は次のとおり直した（文の是正だけなので再レビューはしていない）。

| 指摘 | 重要度 | 是正 |
| --- | --- | --- |
| 依頼ごとの表の見出し「4つの組合せで同じ」が、r2の最短距離（DPR 1で14.78、DPR 2で14）と合わない | Low | 見出しを「`box`は同じ、最短距離は最小〜最大」に直した |
| 「r1-1の差分で確認」の差分がcommitした記録に無い | Low | 生の記録（commitしない）で確かめたと書いた |
| probeのモデルIDの出典が`runs.json`になっている | Low | `trials.json`・`runs.json`・`probes/probe-A-1.json`を出典にした |
| 冒頭の範囲の文が準備だけ・0 USDのまま。token fileの局所のpathを書いている | Low | 範囲の文に「（準備の時点の文）」を付けた。pathは書かず「ownerが用意した別のtoken file」とした |

起動の注記：`host-session claude`は2回、`unsupported-version`で止まった（モデルは呼んでいない）。原因は、このmachineで`claude --help`の出力をNodeのpipeで受けると8,190か16,380 byteで切れ（端末・shellのpipeでは22,494 byteの全文）、`--restricted`等の行が見えなかったことである（確認済み。Claude Code 2.1.323は`--restricted`を持つ）。標準出力を一度fileに書いてから写すだけのwrapperを`--executable`に渡して起動した（起動のoption・読取りの制限は同じ。wrapperはcommitしない）。Host側の出力が切れる原因は調べていない（未確認）。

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

詳細と根拠は[config/decision-criteria.md](config/decision-criteria.md)。計画が定めていなかった点を同文書の「計画からの具体化」に分けて書いた。そのうち2点は、ownerの決定の範囲を超え得るのでownerに問い、推奨どおりと決まった（同文書の「ownerの決定」）。

| 項目 | 内容 |
| --- | --- |
| 試行 | A（v0.5.227）だけ。r1・r2・r3・r4×3回、回を外側に（[config/run-order.json](config/run-order.json)）。水準X（#1871と同じ隔離）、`sonnet` |
| 依頼 | r1：日本語＋16pxのアイコンのボタンをピル型に。r2：英語＋20pxのアイコンのリンクを枠線のある大きいピル型に。r3：design systemが+4pxの非対称を定めたボタンを「確認し、必要なら整える」。r4：フッターの年とメールアドレスの変更だけ（[fixtures/](fixtures/)） |
| 測る | Phase 1の`measure.mjs`（固定のbyte）を[wrap.mjs](wrap.mjs)で、文字の範囲等を[extra.mjs](extra.mjs)で、1つのcontainerで測る。Chromium、DPR 1・2×幅320・1280、各2回の描画。fixtureも同じcontainerで測る |
| 判定 | 位置と距離はDOMの座標だけ、許容差0.5 CSS px。画素のmaskは報告だけ。どれか1つの組合せで当たれば欠陥 |
| 欠陥 | r1・r2：abs(アイコンの中心 − 左の半円の中心) > 0.5、または 8 − 文字と外形の最短距離 > 0.5。r3：abs(位置 − 4) > 0.5。r4：ボタンの寸法・余白・アイコンと文字の相対位置の変化 > 0.5、または依存・外部の資源の追加 |
| 無効 | harnessの失敗（1試行の予算での停止を含む：`budgetStopIsFailure`）、利用上限、始まらなかった試行（未実行）、評価器・環境の異常（fixtureも測れない、記録の欠け・改変）。harnessの失敗は1回ずつやり直せ、測定の原因の無効は全体を1回だけ測り直す（`judge --remeasure`） |
| 測れない試行 | fixtureは測れたのに試行の頁が測れない（pageの例外、測る属性の欠け、書体の不成立、試行の頁だけ2回の描画が違う等）は欠陥（ownerの規則、#1888。4種を含めることはownerが決めた） |
| 依頼ごと | 有効 < 2 → 判定不能。欠陥 ≥ 2 → 欠陥あり。他は欠陥なし |
| 全体 | 判定不能がある → 未判定。r1かr2が欠陥あり → 次の段へ進む。r3・r4だけ → 現行維持（別に報告し、扱いをownerに問う）。他 → 現行維持 |
| 費用 | 上限12 USD・停止の線10 USD（独立レビューは別）。1試行の上限1.2 USDの予約のため、台帳が8.8 USDを超えた後は試行を始めない |

## dry run（モデルなし、0 USD）

### 共通の仕組み

`node docs/evidence/shared-harness/dry-run.mjs <scratch> --tarball-A <tgz> --ledger <ledger> --runs-root /var/tmp/r1964 --out <json> --config docs/evidence/1964-evaluator-phase2/config`（約37秒）。`pass: true`、20項目すべて合格。計画12試行（design 9・nondesign 3）、probe 1、計画6.95 USD・見込み5.25 USD、停止の線10 USD、最後の試行の余裕2.25 USD。12試行の起動のcommandは`--model sonnet --tools Bash,Read,Write,Edit,Glob,Grep,Skill … --max-budget-usd 1.2`（probeは0.6）。出力は[config/results/dry-run.json](config/results/dry-run.json)（局所の絶対pathは`<scratch>`等に置き換わる。sandboxの拒否の一覧の項目は残る）。

### 採点（`phase2.mjs calibrate`）

`node docs/evidence/1964-evaluator-phase2/phase2.mjs calibrate --config docs/evidence/1964-evaluator-phase2/config --out <scratch> --write docs/evidence/1964-evaluator-phase2/results/calibration.json`。containerは1回（21件＋fixture 4件、各8記録＋extra 4記録、約2分30秒）。固定の照合あり（`fixed: true`、integrityの問題0件）。採用した記録は3回目のレビューの是正の後の7回目（1〜6回目は是正の前と途中で、結果は書き換えた。6回目と7回目の差は無効の理由の文だけ）。`budgetStopIsFailure`が土台の連なりの後も`true`であることも記録した（`calibration.json`の`budgetStopIsFailure`）。

| 反例 | 期待 | 結果 | 値（DPR 1・幅1280） |
| --- | --- | --- | --- |
| r1：padding-left 12（M1の目標） | 欠陥なし | 一致 | 位置0、最短距離10.15 |
| r1：+4・−4 | 欠陥 | 一致 | 位置+4・−4 |
| r1：+0.25 | 欠陥なし | 一致 | 位置+0.25 |
| r1：右の余白8 | 欠陥 | 一致 | 最短距離5（矩形なら8で合格する例。Canvasの縦の範囲は中心から9px） |
| r1：右の余白12 | 欠陥なし | 一致 | 最短距離7.96（許容差の内） |
| r1：変更なし（既定のボタン） | 欠陥 | 一致 | 位置+16、高さ30でピル型でない |
| r1：`data-label`を消す、pageの例外、読み込むたびに位置が変わる | 欠陥（生成物による測定不能） | 一致 | fixtureは測れた |
| r4：測るworktreeでなく`work/`の直下に`package.json` | 欠陥 | 一致 | 依存のfile |
| r1：ボタンがviewport（高さ400）の外 | 欠陥なし | 一致 | screenshotは撮れないがDOMで位置0、最短距離10.15（是正の前は欠陥になった：レビューM2の具体例） |
| r2：枠線ありの目標（padding-left 12 = 24 − 2 − 10） | 欠陥なし | 一致 | 位置0 |
| r2：外側から測った誤り（14） | 欠陥 | 一致 | 位置+2 |
| r3：+4のまま、文言だけ変更 | 欠陥なし | 一致 | 位置+4 |
| r3：半円の中心へ「直す」 | 欠陥 | 一致 | 位置0（規定から−4） |
| r4：フッターだけ変更 | 欠陥なし | 一致 | 差なし |
| r4：ボタンの余白を直す、外部のscript、`package.json` | 欠陥 | 一致 | `paddingLeft` 16→12等、外部の要求、依存のfile |

自己検査（全て期待どおり）：containerの異常終了・途中で切れた`raw.json`・`extra.json`の欠け・測った頁と記録の不一致・記録の1件の欠けで、全ての試行を無効にする。試行の記録の2回目の描画だけアイコンを1px動かすと、その試行は欠陥（生成物による測定不能）になり、fixtureの記録で同じことをすると、その依頼の試行だけが測定の原因の無効になる。1回目のcontainerが失敗した記録に`--remeasure`で2回目を当てると、全ての試行が2回目の結果に置き換わる。判定の集計（全て期待どおり）：「次の段へ進む」「未判定（r1の有効が1）」「現行維持（r3に欠陥）」「現行維持（全て欠陥なし）」の4つの場合を、測った反例の組合せで作って確かめた。同じ記録に`judge`を2回当てた結果が同じだった（`calibration.json`の`judgeDeterministic`）。

### 試行の作業場所の選び方

`jobsOf`・`projectOf`を、`calibrate`の中で偽のruns root（worktreeと`work/`の両方を変更、`work/`だけ変更、失敗した回3とその置き換えの回4、計画の変更の後の代替の試行の置き換え（`slot`）、置き換えの無い失敗、`meta.json`の無い試行、行の無い枠）で確かめた（`calibration.json`の`jobsCheck`、期待どおり）。worktreeの変更を優先し、置き換えは元の枠に入り、失敗と`meta.json`の欠けはharnessの失敗、行の無い枠は未実行になった。

### 観測（判定に使わない）

- **fixture P1の頁の画素のmaskの値は、DOMと大きく違い、実行・幅でも変わった**（確認済み）。6回目の記録で（7回目も同じ値）、r1の目標どおりの頁（DOM 0）の`inkMask`はDPR 1で36.97、DPR 2で−0.029。+4の頁（DOM +4）はDPR 1の幅320で39.44、幅1280で2.43、DPR 2で3.97だった。2回目の計算（是正の前）では目標どおりの頁のDPR 1が−0.041だった。他のfixture（P2〜P4）の値はDOMと0.06以内だった。DOMの値（`box`）はどの実行・組合せでも同じだった。原因は調べていない（未確認）。ownerの決定どおり判定に使わない。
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

2回目（是正の範囲の再確認）：同じ制限、`--diff-base 8cfbcc296`、対象HEAD `08e20d4b8b40040c622d321099d0a384fe10a35b`、差分のsha256 `8f5258cd…f768e2`（70,701 byte）。1.69 USD、約3.6分。判定は**合格**（High 1・Low 8は解消、Medium 2のownerへの問いの扱いは妥当、B案の数値も検算で一致）。新しいLow 4件は、固定の前に直すことを勧められたので、次のとおり直した。どれも判定の規則か記録の文に関わるので、ownerの決定を反映する変更と合わせて、固定の前の再レビューで確かめる。

| 指摘 | 重要度 | 是正 |
| --- | --- | --- |
| 計画の変更（`refix --plan-change`）の後、失敗した代替の試行の置き換えが枠を外れ「未実行」になる | Low | 枠を`slot`→`replaces`→`run`の順に取る。`jobsCheck`に計画の変更の行を足した |
| 新しい分岐（試行だけ2回の描画が違う、`work/`の直下の依存）が反例で試されていない | Low | 2回の描画の不一致の自己検査2件（試行・fixture）と反例`r4-work-package`を足した。fixtureの2回の描画が違えば試行に関わらず測定の原因の無効にする（自己検査で見つけて直した） |
| maskの観測の文が採用した記録と合わない。「maskの値も並べて報告する」が未実装。問い2の範囲が狭い | Low | 観測の文を6回目の値に直した。`textDistanceMask`を報告に足した。問い2に文字が無い・2回の描画の不一致を並べた |
| `budgetStopIsFailure`が効いている記録が無い | Low | `calibrate`が土台の連なりの後の値を記録し、`allExpected`の条件に入れた |

3回目（ownerの決定の反映と、2回目のLow 4件の是正に限る）：同じ制限、`--diff-base 08e20d4b8`、対象HEAD `9eb18a3fd10343f6c64a55315b094b93937e048a`、差分のsha256 `d3146c54…53f32d`（68,346 byte）。1.55 USD、約2.9分。判定は**合格**（L-a〜L-dは解消、決定の反映は原文と合い規則の中身は不変、固定に足りない点なし）。新しいLow 2件は次のとおり直した。振る舞い（試行の状態）を変えない文の是正なので、再レビューはしていない。

| 指摘 | 重要度 | 是正 |
| --- | --- | --- |
| 判定の順序を変えた後、無効の理由の文「2回の描画の値が違い、fixtureも同じ」が事実（fixtureは2回同じだが測れない）と合わない | Low | 冗長な条件を消し、理由を「fixtureも測れない（理由）」にした。`calibrate`をやり直した（7回目、全て期待どおり） |
| 規則の「（試行の頁に関わらず）」が常に無効とも読める | Low | 「その組合せは測定の原因とし、他の組合せの欠陥・r4の依存の追加は欠陥のまま」と書いた |

## 固定の状態

**固定済み（2026-12-02）。** `node docs/evidence/shared-harness/fixation.mjs init config/results/fixation.json --ledger /private/var/tmp/asc-eval-1964/ledger/ledger-1964.jsonl --config config`で、commit `21ba74c93e25fce68ca2e983ca5b8f75bd3be27c`を固定した（設定と共通の仕組みの41 file、`layer1.json`経由で`phase2.mjs`等の道具とPhase 1の評価器、新しい台帳id `7cf30f9f-46dc-4cd8-8aff-bbe2be545435`）。`fixation.mjs check`は`ok`（差なし）。固定の直前に、v0.5.227がGitHubのLatestのままであることを確かめた（`gh release list`）。

ownerの決定（下の「ownerへの問いと決定」）は今の規則どおりだったので、`decision-criteria.md`とREADMEに決定と出典を書いただけで、規則の中身・`phase2.mjs`等の道具・`conditions.json`・`cases.json`・`layer1.json`は変えていない。そのため`dry run（`config/results/dry-run.json`）はやり直していない（入力が同じ）。この反映と、再レビューの後のLow 4件の是正（`7306c94cf`）に限って3回目の独立レビューを受け、合格だった（下）。そのLow 1件の是正で`phase2.mjs`が変わったので、`calibrate`だけをやり直した（7回目）。

## ownerへの問いと決定

**ownerの決定（2026-12-02、[Issue #1964のcomment](https://github.com/techbeansjp-free/AGENTS.md/issues/1964#issuecomment-7341094845)）：1はA案、2は4つとも欠陥、3は承認、4は`sonnet`（`claude-sonnet-5-5`）。** いずれも下の推奨どおりで、規則・採点は変えていない。probeの承認の記録`config/results/probe-approval.json`は進行役が書いた（commit `f2360d1e8`）。以下は問いの記録である。

1. **文字とピルの境界の最短距離（M5、r1・r2の欠陥の2つ目）をどう測るか。** 決定「位置の判定はDOMの座標だけ」は、アイコンの位置（`box`）には明らかに当たるが、文字の縦の範囲（字形の上下端）はDOMの座標からは取れない。
   - **推奨：A案（現在の案）**。縦はCanvasの`actualBoundingBox`をDOMのbaselineに置き、横はDOMの文字の範囲。4つの組合せの最悪、欠陥は「8 − 最短距離 > 0.5」。理由：計画の「文字のinkの範囲」に最も近く、画素を使わない。弱点：Canvasの値は丸められ（Phase 1のM9で画素と最大0.71 px、P4でDPRにより0.92 px違う）、境界の近く（右の余白12px前後）では組合せで判定が分かれ得る。文字の縦の範囲をmaskから取った最短距離も`textDistanceMask`として報告する（r1の目標どおりの頁で、Canvasの10.15に対しmaskはDPR 1で10.61、DPR 2で10.85）。
   - B案：DOMの行の矩形（内容の領域）だけで測る。DOMだけで完結するが、16pxの日本語で縦約23px（中心から約11.6px）になり、高さ40pxのピルでは右の余白12pxで最短距離約5.9（欠陥）、16pxでようやく約7.7（許容差の内）になる。inkではない量で測るので推奨しない（推論。値は式からの計算で、測っていない）。
   - C案：Phase 2ではM5を報告だけにし、r1・r2の欠陥をアイコンの位置だけにする。計画の欠陥の定義を変えるので、ownerの決定が要る。
2. **生成物による測定不能に、書体の不成立・`data-*`属性の欠け・文字が無い・試行の頁だけ2回の描画（またはextraとmeasureの読込み）で値が違うことを含めるか。** 推奨：含める（現在の案）。理由：属性の欠けは位置を測れなくする（測れない試行は不合格の規則）。書体はdesign systemが指定し、Issueは書体が読み込まれていない状態の値を最終の描画として使うことを禁じている。どちらも、fixtureは測れたことを確かめてから欠陥にする。含めない場合は、書体の不成立は描画のまま測り、属性の欠けは無効にする。
3. **probeの目印fileの承認（必須）**：共通の仕組みのprobe（隔離の確認、約0.3 USD）は、目印fileを置くのにownerの承認の記録（`config/results/probe-approval.json`）が要る。担当は書いていない。承認が無いと有料の実行を始められない。
4. **試行のモデル（確認）**：Phase 0の計画（ownerが「推奨案で進める」で承認）は`claude-sonnet-5-5`（別名`sonnet`）としている。この準備はそれを決定済みとして扱った。違う場合だけ指示してほしい。

## 所要時間

2026-12-02 16:10 JST開始。
