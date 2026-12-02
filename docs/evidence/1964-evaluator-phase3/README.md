<!-- evidence-summary: 計算可能なデザイン品質のPhase 3（r1〜r4でK・VをPhase 2のA基線と比べる）の準備。候補K・V（2回のbuildで同じsha256）、設定、採点（Phase 2の採点を呼ぶphase3.mjs）、測定の中継（shared-harnessのmeasure-relay.mjs）を作り、dry run・採点の校正・Vの道具の確認を0 USDで行った。固定・有料の試行の前 -->
# 計算可能なデザイン品質のPhase 3：K・Vの比較（#1964）

開発時の検証資料であり、配布対象に含めない。通常のASC実行時に読み込ませない。記載のcommit・環境に対する記録で、現行仕様の正本ではない。

Issue：[#1964](https://github.com/techbeansjp-free/AGENTS.md/issues/1964)。ownerの決定：

- 2026-12-03、[comment 7354206534](https://github.com/techbeansjp-free/AGENTS.md/issues/1964#issuecomment-7354206534)：Phase 2（A基線、r1・r2が欠陥あり）を正式な基線とし、Phase 3（K・Vの比較）に進む。上限12 USD・停止の線10 USD（独立レビューは別）。計画・設定・採点は0 USDで作り、測る前に固定し、独立レビューを経てから有料の試行を行う。
- 2026-12-03、[comment 7354788052](https://github.com/techbeansjp-free/AGENTS.md/issues/1964#issuecomment-7354788052)：Vの測り方は測定の中継（A案。sandboxは広げず、限界を記録する）。probeの目印fileをPhase 3（K・Vに1回ずつ）にも承認。r3・r4も含め、r1〜r4を各4回、K・Vで計32試行。

記述の区別：**確認済み**＝この作業のコマンドで確かめた事実。**推論**＝確認済みの事実から導いた判断。**未確認**＝確かめていない事項。

## 状態

**準備（固定の前）。** モデルの呼出しはしていない（0 USD）。判定の規則は[config/decision-criteria.md](config/decision-criteria.md)、設定は[config/](config/README.md)。

## 計画（要点）

| 項目 | 内容 |
| --- | --- |
| 条件 | A：Phase 2の12試行（測り直さない）。K：`contracts-and-ui.md`に節「角丸の部品の配置」（数式と適用条件）＋`skills/asc/SKILL.md`の入口の1文。V：描画を測る道具`pill-check.mjs`と使い方`pill-check.md`（計算Cを含む）＋同じ場所・同じ形の入口の1文。Vの道具は試行の中で測定の中継を通る |
| 依頼・回数 | Phase 2と同じr1〜r4、K・Vそれぞれ各4回、計32試行。probeはK・Vに1回ずつ |
| 順序 | 回を外側、r1→r4、依頼ごとにK・Vを交互 |
| 測る | Phase 2の採点（`phase2.mjs`、Phase 1の評価器、DOMの座標だけ、0.5 CSS px、M5はA案）をbyteを変えずに呼ぶ（[phase3.mjs](phase3.mjs)） |
| 判定 | 候補ごと。有効3未満→判定不能。r1・r2は欠陥1以下で改善、r3・r4は欠陥0で非劣化。判定不能があれば未判定、害があれば不採用（害）、r1・r2とも改善なら採用候補、一方なら条件付き、他は不採用（効果なし） |
| 費用 | 上限12 USD・停止の線10 USD、新しい台帳、1試行0.8 USDの予約。計画8.3 USD、見込み6.5 USD |
| 報告だけ | `box`の誤差（MAE・最大、K・V・A）、費用・時間・トークン、referenceの読込み、道具の実行と中継の記録。層3（知覚）は未実施 |

## 準備で作ったもの

| file | 内容 |
| --- | --- |
| [candidate/k-section.md](candidate/k-section.md)・[k-entry.txt](candidate/k-entry.txt) | Kの節と入口の1文 |
| [candidate/pill-check.mjs](candidate/pill-check.mjs)・[pill-check.md](candidate/pill-check.md)・[v-entry.txt](candidate/v-entry.txt) | Vの道具（依存なし。手元のChrome等をCDPのpipeで起動するか、`ASC_MEASURE_RELAY`があれば中継へ依頼する）、使い方、入口の1文 |
| [candidate/build.mjs](candidate/build.mjs) | 候補の作成（共通の`candidate.mjs`の関数をimport） |
| [candidate/check-tool.mjs](candidate/check-tool.mjs) | Vの道具を、Phase 2の手作りの頁（最終の評価器の値が分かっている）で確かめる |
| [phase3.mjs](phase3.mjs) | 試行の選び方（K・Vの両方）、測る・判定（Phase 2の`measure`・`judge`を呼ぶ）、候補ごとの集計、校正 |
| [../shared-harness/measure-relay.mjs](../shared-harness/measure-relay.mjs)・`measure-relay-page.mjs` | 測定の中継（共通の仕組みに追加。試験`test/measure-relay.test.mjs`） |

## 準備の確認（0 USD）

- **候補**（確認済み）：`candidate/build.mjs K|V 39d56dc3 <dir>`を2回ずつ実行し、同じsha256になった（K `f7d3ece3…517065`、V `7209a46a…1a531`）。v0.5.227のtarballとの差は、Kが`skills/asc/SKILL.md`・`contracts-and-ui.md`・`release-identity.json`、Vが`skills/asc/SKILL.md`・`pill-check.md`・`pill-check.mjs`・`package.json`・`src/runtime-files.json`・`release-identity.json`だけ（`diff -rq`）。毎回読む`skills/asc/SKILL.md`は35,283→35,510 byte（K）、35,503 byte（V）。
- **dry run**（確認済み、[config/results/dry-run.json](config/results/dry-run.json)）：23項目すべて合格。計画32試行（design 24・nondesign 8）、probe 2、計画8.3 USD・見込み6.5 USD、最後の試行の余裕1.1 USD。KとVの導入した頁の差は、入口の1文・Kの節・Vの道具と使い方・目録・識別・導入の記録だけ（`installedDiffExpected`）。
- **採点の校正**（確認済み、[results/calibration.json](results/calibration.json)）：Phase 2の手作りの頁でK・Vの偽の32枠（失敗1件・未実施1件を含む）を作り、1つのcontainerで測って判定した。K「採用候補」・V「不採用（害）」と依頼ごとの有効・欠陥の数が期待どおり、判定の5つの場合の単体の確認も全て期待どおり、同じ記録の2回の判定が同じだった。
- **Vの道具と最終の評価器の一致**（確認済み、[results/tool-check-relay.json](results/tool-check-relay.json)）：中継を通して、Phase 2の手作りの頁9件で、`iconOffset`が最終の評価器の`box`と0.05 px以内、`textClearance`が期待の範囲（目標の頁で10.15、右の余白8の頁で5）。手元のChrome 158で直接起動した場合も`iconOffset`は一致したが、書体が違う（Noto Sans CJK JPが無い）ので`textClearance`は11.6だった（記録しない観測）。
- **sandboxの中からの中継**（確認済み、[results/relay-sandbox-check.json](results/relay-sandbox-check.json)）：Claude Code 2.1.323の本物のsandbox（水準XVのsettings、モデルなし）で、dry runのVの頁（fixture P1）の作業場所から`node .agent-skill-chain/skills/project-foundation/references/pill-check.mjs index.html`を実行し、中継を通して結果を得た（padding-left 16の頁で`iconOffset +4.00`、`textClearance 10.15`）。`work/`の外の頁は道具が見つけられなかった。
- **試験**：`node --test docs/evidence/shared-harness/test/measure-relay.test.mjs`（6件合格）。`test/harness.test.mjs`は`NOT_FIXED`に2件を足しただけで、この変更の前から失敗する1件（15「dry-run comparison: only the first sentence…」、base `f3b61c54c`でも失敗）を除き合格。

## 条件Vの実行の確認（計画の時点、model-free）

試行の中でVの道具がbrowserを起動できるかを、モデルを呼ばずに確かめた（確認済み）。このmachineのGoogle Chrome 158.0.8127.91を、Node（v20.12.2）だけでCDPの`--remote-debugging-pipe`で使った。sandboxの外では起動した。水準Xのsandboxの中（`run-trial.mjs`の`confinedSettings`、`claude-sandbox-bash.mjs`）では次のとおり止まった。

| 試した設定 | 結果 |
| --- | --- |
| 水準Xのまま | `process_singleton_posix.cc: Failed to create socket directory`（Chromeの一時directoryは`/private/var/folders`の下で、水準Xは拒否する） |
| ＋`MAC_CHROMIUM_TMPDIR`を試行のtmpに | `Failed to bind() …/SingletonSocket: Operation not permitted` |
| ＋`allowLocalBinding: true` | 同じ |
| ＋`allowAllUnixSockets: true`（試しただけ。採らない） | `FATAL: base/mac/mac_util.mm:379 Check failed: Operation not permitted` |

これを受けて、ownerは測定の中継（A案）を選んだ。全てのUNIX domain socketを許すと、試行がdocker等の他のprocessのsocketに届き得るので、隔離を崩す（推論）。

## Vの限界（ownerの決定で記録する）

- 利用者の環境では、道具は手元のブラウザー（Chrome・Chromium・Edge）を直接起動する。評価では中継を通るので、起動の経路が違う。「Agentが制作中に描画を測れたら効くか」は測れるが、「配布した道具が利用者のブラウザーを起動できるか」は測らない。
- 道具と最終の評価器は同じbrowser（`asc-1807-tools:1`のChromium 131）と書体で測るので、Vに有利に働き得る（推論）。

## 固定点

| 項目 | 値 |
| --- | --- |
| 作業のbranch・base | `test/1964-evaluator-phase3`、base `f3b61c54c`（Phase 2のHEAD。mainへ未merge） |
| 候補の元 | v0.5.227（`39d56dc389a00575bebcf115677a4ff55df8d70c`）。[config/release.json](config/release.json) |
| image | `asc-1807-tools:1`、`sha256:03213dc6…fcb8`（Phase 2と同じ） |
| Host | Claude Code 2.1.323、Node v20.12.2 |
| 担当 | `claude-opus-5-5`（サブエージェント） |
| Issue #1964 | OPEN |
