<!-- evidence-summary: 計算可能なデザイン品質のPhase 3（r1〜r4でK・VをPhase 2のA基線と比べる）の準備。候補K・V（2回のbuildで同じsha256）、設定、採点（Phase 2の採点を呼ぶphase3.mjs）、測定の中継（shared-harnessのmeasure-relay.mjs）を作り、dry run・採点の校正・Vの道具の確認を0 USDで行った。固定・有料の試行の前 -->
# 計算可能なデザイン品質のPhase 3：K・Vの比較（#1964）

開発時の検証資料であり、配布対象に含めない。通常のASC実行時に読み込ませない。記載のcommit・環境に対する記録で、現行仕様の正本ではない。

Issue：[#1964](https://github.com/techbeansjp-free/AGENTS.md/issues/1964)。ownerの決定：

- 2026-12-03、[comment 7354206534](https://github.com/techbeansjp-free/AGENTS.md/issues/1964#issuecomment-7354206534)：Phase 2（A基線、r1・r2が欠陥あり）を正式な基線とし、Phase 3（K・Vの比較）に進む。上限12 USD・停止の線10 USD（独立レビューは別）。計画・設定・採点は0 USDで作り、測る前に固定し、独立レビューを経てから有料の試行を行う。
- 2026-12-03、[comment 7354788052](https://github.com/techbeansjp-free/AGENTS.md/issues/1964#issuecomment-7354788052)：Vの測り方は測定の中継（A案。sandboxは広げず、限界を記録する）。probeの目印fileをPhase 3（K・Vに1回ずつ）にも承認。r3・r4も含め、r1〜r4を各4回、K・Vで計32試行。

記述の区別：**確認済み**＝この作業のコマンドで確かめた事実。**推論**＝確認済みの事実から導いた判断。**未確認**＝確かめていない事項。

## 状態

**固定と試行（進行中）。** 固定の前の独立レビュー（要是正）を是正し、範囲を絞った再確認（1回）の要是正（Medium 2：M-A・M-B）とLowも是正した（`8809b4122`）。進行役の決定（2026-12-03）：(1) 固定の前の再確認はこれ以上行わず、試行の後の結果の独立レビューでM-A・M-Bの是正（中継の時間の上限の扱い、中継の設定の照合）を結果と併せて確かめる。(2) 害の閾値（r3・r4で欠陥1件以上＝害）は厳しいまま保ち、理由と誤判定の確率を規則に記録した。判定の規則は[config/decision-criteria.md](config/decision-criteria.md)、設定は[config/](config/README.md)。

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

- **候補**（確認済み）：`candidate/build.mjs K|V 39d56dc3 <dir>`を2回ずつ実行し、同じsha256になった（K `ab595036…56e870`、V `7209a46a…1a531`。Kは独立レビューM3と再確認L5でKの節の例の値を変えて作り直した。前のKは`f7d3ece3…517065`、`506ff73e…fb7df2`）。v0.5.227のtarballとの差は、Kが`skills/asc/SKILL.md`・`contracts-and-ui.md`・`release-identity.json`、Vが`skills/asc/SKILL.md`・`pill-check.md`・`pill-check.mjs`・`package.json`・`src/runtime-files.json`・`release-identity.json`だけ（`diff -rq`）。毎回読む`skills/asc/SKILL.md`は35,283→35,510 byte（K）、35,503 byte（V）。
- **dry run**（確認済み、[config/results/dry-run.json](config/results/dry-run.json)）：23項目すべて合格。計画32試行（design 24・nondesign 8）、probe 2、計画8.3 USD・見込み6.5 USD、最後の試行の余裕1.1 USD。KとVの導入した頁の差は、入口の1文・Kの節・Vの道具と使い方・目録・識別・導入の記録だけ（`installedDiffExpected`）。
- **採点の校正**（確認済み、[results/calibration.json](results/calibration.json)）：Phase 2の手作りの頁でK・Vの偽の32枠（失敗1件・未実施1件を含む）を作り、1つのcontainerで測って判定した。K「採用候補」・V「不採用（害）」と依頼ごとの有効・欠陥の数が期待どおり、判定の8つの場合（境界の3つを含む）と中継の稼働の11の場合の単体の確認も全て期待どおり、同じ記録の2回の判定が同じだった（レビューの是正の後に再実行）。
- **Vの道具と最終の評価器の一致**（確認済み、[results/tool-check-relay.json](results/tool-check-relay.json)）：中継（是正の後の版）を通して、Phase 2の手作りの頁9件で、`iconOffset`が最終の評価器の`box`と0.05 px以内、`textClearance`が期待の範囲（目標の頁で10.15、右の余白8の頁で5）。手元のChrome 158で直接起動した場合も`iconOffset`は一致したが、書体が違う（Noto Sans CJK JPが無い）ので`textClearance`は11.6だった（記録しない観測）。
- **sandboxの中からの中継**（確認済み、[results/relay-sandbox-check.json](results/relay-sandbox-check.json)、是正の後）：Claude Code 2.1.323の本物のsandbox（水準XVのsettings、モデルなし）で、dry runのVの頁（fixture P1）の作業場所から`node .agent-skill-chain/skills/project-foundation/references/pill-check.mjs index.html`を実行し、中継を通して結果を得た（padding-left 16の頁で`iconOffset +4.00`、`textClearance 10.15`）。同じsandboxから、敵対的な試行が書き得る依頼を書いた：`work/`の外の頁、`work/`の外を指すlinkの頁は中継が拒んだ（`cause: request`）。`work/`の中のlinkのstylesheet（外のfileを指す）は、containerの中で解かれ外のfileに届かなかった（`margin-left`は外のfileの77pxでなく0px）。結果のpathに外のfileへのlinkを置いた依頼は応えられず、外のfileは元のまま。試行は自分の`work/`を移せなかった（`Operation not permitted`）。
- **試験**：`node --test docs/evidence/shared-harness/test/measure-relay.test.mjs`（是正の後11件合格：linkの依頼、結果のpathのlink、依頼のdirectoryの入れ替え、linkの`work/`、Vでない試行の拒否、中継の失敗の`cause`を含む）。`npm test`（repositoryの`test/test_*.mjs`）は616件合格・54件失敗で、失敗はこのworktreeに`node_modules`が無いこと（`tsx`等が見つからない）とHostのsession・Gitの環境の試験で、この変更（`docs/evidence/`の下だけ）と関わらない（推論。`tsx`の欠如は確認済み）。`test/harness.test.mjs`は`NOT_FIXED`に2件を足しただけで、この変更の前から失敗する1件（15「dry-run comparison: only the first sentence…」、base `f3b61c54c`でも失敗）を除き合格。

## 固定の前の独立レビュー

`host-session claude`（opus、読取りだけ、base `f3b61c54c`、HEAD `8d0453a28`、差分のsha256 `d5a16d5f…c335e`）。判定は**要是正**（High 2、Medium 4、Low 9）。数式・A基線の値・予算・順序・水準XとXVの同一性・校正の期待・`phase3.mjs`とPhase 2のjudgeの対応は問題なしとされた。

| # | 重要度 | 指摘（要点） | 是正 |
| --- | --- | --- | --- |
| H1 | High | 中継が結果の一時fileをlinkを辿って書くので、試行が置いたlinkで利用者のfileを書き換え得る | 乱数の名前の一時fileを`O_CREAT\|O_EXCL\|O_NOFOLLOW`で作りrename。前後でruns rootから依頼のdirectoryまでがlinkでないことを照合。依頼のrenameをやめた。試験とsandboxでの確認を足した |
| H2 | High | 依頼の2回の読込み・頁のpathの解き直し・頁のdirectoryの写しにTOCTOUがあり、linkの入れ替えで外のfileを読み得る | 依頼は`O_NOFOLLOW`のdescriptorから1回だけ読む。hostで写すのをやめ、試行の`work/`（実path。試行は移せないことを確認）を読取り専用でmountし、linkはcontainerの中で解く |
| M1 | Medium | 中継が全ての試行に応える | `--trials`（必須、Phase 3は`^V-`）に当たらない試行の依頼は応えず拒否として記録 |
| M2 | Medium | 中継の例外で停止し、その後のVの試行が道具を使えないまま有効に数えられる | 依頼ごとに例外を捕まえ`cause: relay`で答える。30秒ごとの生存の行を記録し、`phase3.mjs jobs`が台帳の予約〜精算の間の稼働を照合、応えられなかったVの試行をharnessの原因の無効にする（規則に追記） |
| M3 | Medium | Kの節の例の値がfixtureの値と同じ | 例をH 36・I 18・枠線1px・token 12px・d 6・tm 6（g≈7.61）に変え、Kを作り直した（`506ff73e…`） |
| M4 | Medium | 閾値の根拠（Phase 2の分散）と、害の判定の保守性、同時でない基線の限界が規則に無い | 二項分布での誤判定・検出の確率、害の閾値を意図して保守的にしたこと、同時でない比較の限界を規則に記録 |
| L1 | Low | 未判定のとき害の兆候が出ない | 規則に「r3・r4の欠陥の数は並べて報告」と追記（出力の`conditions.<X>.cases`に既にある） |
| L2 | Low | `measure`がPhase 3のfileの固定を`jobs.json`に残さない | 未是正（`judge`が照合し、固定の違いは全試行を無効にする。記録の形は変えない） |
| L3 | Low | Phase 3のfileだけによる無効が測り直しの対象にならない | 規則に意図として追記 |
| L4 | Low | 手順の中継のcommandに`--image`が無い | `config/README.md`に追記 |
| L5 | Low | 依頼の大きさの検査と読込みの間、結果の大きさ・依頼の数に上限なし | descriptorから上限まで読む。結果1MiB・1試行200件の上限 |
| L6 | Low | 中継の記録の置き場所 | 台帳と同じdirectory（試行から読取りを拒否される）に決めた |
| L7 | Low | `work/`の外の頁の拒否をsandboxから直接確かめていない | sandboxから依頼を直接書いて確かめた（上） |
| L8 | Low | 校正に境界の場合が無い | 単体の確認に境界3件と中継の稼働6件を足した。置き換え・`--remeasure`の経路は未確認（Phase 2の採点の経路で、Phase 2で使われていない） |
| L9 | Low | 道具の実行の照合が`cat`等にも当たる | `node\s+\S*pill-check\.mjs`に変えた（報告だけ） |

### 範囲を絞った再確認（1回）

`host-session claude`（opus、読取りだけ、base `8d0453a28`→HEAD `e0cca7120`、差分のsha256 `73686228…bc96a3`）。判定は**要是正**（Medium 2、Low 7）。H1・H2・M1・M3・M4の是正は妥当、数式と確率の値は正しい、L2を未是正とした判断は妥当とされた。

| # | 重要度 | 指摘（要点） | 是正（この再確認の後。独立レビューは未実施） |
| --- | --- | --- | --- |
| M-A | Medium | 頁・依頼の関数が終わらない測定（containerの180秒の打切り）が`cause: relay`になり、試行が自分を無効にできる。`answerError`の扱いが規則に無い。container中は記録が出ず90秒の途切れで他の試行も無効になる | 頁のscriptに1手順20秒・全体150秒の上限。時間の上限に達した測定は`cause: request`、超えたcontainerは`docker kill`。`answerError`は試行の側の結果とし、規則に追記。containerの前に`serving`の行、途切れの閾値を240秒に |
| M-B | Medium | 生存の行だけを見て、中継の設定（runs root・`--trials`・image id・sha256）を照合しない。`passError`も生存に数える | 起動の行の設定が固定（`layer1.json`の`image.id`・`phase3`、`^V-r[1-4]-`）と同じ区間だけを稼働に数える。窓の中の`passError`は問題 |
| L1 | Low | 途中の要素の入れ替えで、別のdirectoryに新しいfileが1つ作られる窓が残る | 限界として中継の注釈と共通の仕組みのREADMEに記録（上書き・読出しはできない） |
| L2 | Low | containerの`result.json`をlinkを辿って読む | descriptor（`O_NOFOLLOW`）で読む。試験を足した |
| L3 | Low | `^V-`は`V-probe-1`にも当たる | `^V-r[1-4]-`にした |
| L4 | Low | 停止の行を稼働に数えないので、最後の試行の直後に止めると無効になる | 精算の後の停止の行を稼働の証拠に数える。手順に「停止の行が書かれるまで止めない」 |
| L5 | Low | Kの例のtoken 12pxがfixtureの正しい`padding-left`と同じ | 14pxに変え、Kを作り直した（`ab595036…`） |
| L6 | Low | `tool-check-relay.json`が要約に置き換わった | `--out`の全体の出力を記録し直した |
| L7 | Low | 「正確な95%上限」は片側 | 「片側」と明記 |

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
