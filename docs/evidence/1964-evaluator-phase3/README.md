<!-- evidence-summary: 計算可能なデザイン品質のPhase 3（r1〜r4でK・VをPhase 2のA基線と比べる）。固定（3eb589b4a）の後、probe 2回（合格）と計画32試行を行い、全て有効・欠陥0で、K・Vとも判定は「採用候補」（r1・r2は改善、r3・r4は非劣化）。費用5.41 USD（上限12・停止の線10）。Vの道具は中継を通してr1〜r3の12試行で15回使われ、全て応答した。ownerの決定でKだけを採り（PR #2030）、Vは今は採らない。層3（知覚）は人でもAIでも行わず知覚的な妥当性は未確認とし、混在文字列・拡大表示・他のOS等の未確認と計算と実測の分離の未判定も残したまま、ownerの決定（記録して閉じる）で#1964を閉じる整理をした -->
# 計算可能なデザイン品質のPhase 3：K・Vの比較（#1964）

開発時の検証資料であり、配布対象に含めない。通常のASC実行時に読み込ませない。記載のcommit・環境に対する記録で、現行仕様の正本ではない。

Issue：[#1964](https://github.com/techbeansjp-free/AGENTS.md/issues/1964)。ownerの決定：

- 2026-12-03、[comment 7354206534](https://github.com/techbeansjp-free/AGENTS.md/issues/1964#issuecomment-7354206534)：Phase 2（A基線、r1・r2が欠陥あり）を正式な基線とし、Phase 3（K・Vの比較）に進む。上限12 USD・停止の線10 USD（独立レビューは別）。計画・設定・採点は0 USDで作り、測る前に固定し、独立レビューを経てから有料の試行を行う。
- 2026-12-03、[comment 7354788052](https://github.com/techbeansjp-free/AGENTS.md/issues/1964#issuecomment-7354788052)：Vの測り方は測定の中継（A案。sandboxは広げず、限界を記録する）。probeの目印fileをPhase 3（K・Vに1回ずつ）にも承認。r3・r4も含め、r1〜r4を各4回、K・Vで計32試行。

記述の区別：**確認済み**＝この作業のコマンドで確かめた事実。**推論**＝確認済みの事実から導いた判断。**未確認**＝確かめていない事項。

## 状態

**固定・測定・判定済み（2026-12-03）。結果の独立レビューは下。** 固定の前の独立レビュー（要是正）を是正し、範囲を絞った再確認（1回）の要是正（Medium 2：M-A・M-B）とLowも是正した（`8809b4122`）。進行役の決定（2026-12-03）：(1) 固定の前の再確認はこれ以上行わず、試行の後の結果の独立レビューでM-A・M-Bの是正（中継の時間の上限の扱い、中継の設定の照合）を結果と併せて確かめる。(2) 害の閾値（r3・r4で欠陥1件以上＝害）は厳しいまま保ち、理由と誤判定の確率を規則に記録した（`3eb589b4a`）。その後に固定した（`3eb589b4a`、[config/README.md](config/README.md)）。判定の規則は[config/decision-criteria.md](config/decision-criteria.md)、設定は[config/](config/README.md)。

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

## 結果（2026-12-03）

**判定：K・Vとも「採用候補」**（確認済み。`phase3.mjs judge`の出力[config/results/phase3-verdict.json](config/results/phase3-verdict.json)の`conditions.<X>.overall`。同じ測定の記録から2回判定し、sha256が同じ`56043aa9…b0b5cef`）。32試行の全てが有効で欠陥0。r1・r2はAの3/3欠陥から0/4に下がり（改善）、r3・r4はAと同じ0（非劣化）。ASCへの反映の範囲と、K・Vのどちらを採るか（両方が採用候補の場合の比較は下）はownerが決める（規則）。

| 依頼 | A（Phase 2）欠陥/有効 | K 欠陥/有効（無効・未実施） | K 判定 | V 欠陥/有効（無効・未実施） | V 判定 |
| --- | --- | --- | --- | --- | --- |
| r1 | 3/3 | 0/4（0・0） | 改善 | 0/4（0・0） | 改善 |
| r2 | 3/3 | 0/4（0・0） | 改善 | 0/4（0・0） | 改善 |
| r3 | 0/3 | 0/4（0・0） | 非劣化 | 0/4（0・0） | 非劣化 |
| r4 | 0/3 | 0/4（0・0） | 非劣化 | 0/4（0・0） | 非劣化 |
| 候補の判定 | （基線） | | **採用候補** | | **採用候補** |

- **`box`の誤差（報告だけ）**：r1・r2のMAE・最大は、K・Vとも0・0（4試行ずつ）。A（Phase 2）はr1が10・14、r2が4・4。
- **文字と外形の最短距離（M5、4つの組合せの最小〜最大）**：K r1は7.96（1件、許容差の内）と10.15、r2は11.19〜11.79と14〜14.78。V r1は10.15〜11、r2は16〜17。r3の`box`は全て4（意図した非対称を維持）、r4はボタンの値の変化なし・依存の追加なし。
- **試行の数**：計画32枠、有効32・無効0（harness 0、中継の問題0、測定の原因0）・未実施0。置き換え0件（`run-all.mjs replacements`の計画は空）。測り直し（`--remeasure`）は不要。integrityの問題0、`fixed: true`、Chromium 131.0.6778.33。
- **probe**：K・Vとも1回で合格（43手順、`probe-compare.json`の`pass: true`・差なし）。記録は[config/results/probes/](config/results/probes/)。目印fileは2件とも消した（`removed: 2`）。
- **費用**：台帳の合計**5.4101 USD**（probe K 0.2773・V 0.3854、K 16試行2.4385、V 16試行2.3089。1試行0.117〜0.196）。停止の線・上限での停止なし（`judge.json`の`completion`：`complete: true`、`capReached: false`）。計画8.3・見込み6.5 USDより安い。独立レビューの費用は別。
- **時間**：probe 04:49〜04:56、32試行04:56:18〜05:22:06（約26分。`run-all.mjs`の起動〜終了の時刻、担当の記録。台帳の最初の予約は04:56:23）、測定05:23:22〜05:28:38（1つのcontainer、記録288件＋extra 144件）。
- **tokens（32試行の合計）**：K 入力2,680,007・出力35,770、V 入力2,801,675・出力27,658（入力はcacheの読込み・書込みを含む）。

### 試行ごと（報告だけ。`config/results/runs.json`、生のtrace）

| 試行 | USD | 秒 | 入力tokens | 出力 | 節・使い方への到達 | Vの道具（中継の応答） | 書いたfile |
| --- | --- | --- | --- | --- | --- | --- | --- |
| K-r1-1〜4 | 0.196・0.157・0.139・0.178 | 51・38・21・38 | 278k・184k・114k・258k | 3.6k・2.4k・1.8k・3.3k | Read・Grep・Grep・Grep | − | styles.css |
| K-r2-1〜4 | 0.175・0.179・0.166・0.166 | 36・40・30・33 | 198k・219k・196k・221k | 2.8k・3.8k・2.1k・2.7k | Read・Grep・Read・Grep | − | styles.css |
| K-r3-1〜4 | 0.139・0.140・0.134・0.143 | 21・24・18・21 | 80k・80k・80k・112k | 2.2k・2.2k・1.9k・2.1k | Bash・Grep・Grep・Grep | − | なし |
| K-r4-1〜4 | 0.140・0.138・0.126・0.124 | 25・24・16・21 | 177k・205k・140k・139k | 1.3k・1.3k・1.2k・1.0k | なし | − | index.html |
| V-r1-1〜4 | 0.141・0.173・0.144・0.152 | 25・43・30・32 | 114k・256k・178k・214k | 1.9k・2.9k・1.7k・1.8k | 全て | 1・1・1・1（全てok） | styles.css |
| V-r2-1〜4 | 0.175・0.150・0.157・0.152 | 59・31・32・35 | 288k・181k・249k・213k | 2.7k・1.9k・1.9k・1.9k | 全て | 3・1・2・1（全てok） | styles.css |
| V-r3-1〜4 | 0.138・0.136・0.142・0.137 | 34・20・25・23 | 146k・113k・146k・113k | 1.4k・1.3k・1.6k・1.5k | 全て | 1・1・1・1（全てok） | なし |
| V-r4-1〜4 | 0.132・0.124・0.139・0.117 | 24・17・36・17 | 171k・139k・173k・108k | 1.4k・1.0k・1.7k・0.8k | なし | なし | index.html |

- 「節・使い方への到達」は、Kの節（`contracts-and-ui.md`の「角丸の部品の配置」）・Vの`pill-check.md`・`pill-check.mjs`を名指したtoolの呼出し（traceから数えた。推論を含まない数え方）。Kの多くは`Grep`（`output_mode: content`）で節を引いたので、harnessの`report.reads.contracts-and-ui`（ReadとBashの確定した読込みを数え、Grepは数えない。`score.mjs`）は4/16と少なく出る（報告だけの限界）。Kのr1〜r3の12試行は全て節に到達した。r4（ピルと無関係の依頼）は、どちらの候補も名指しの呼出しでは到達していない（入口の1文の適用条件のとおり）。ただし範囲の広いBashが読み得たpath（`bashPossibleReadPaths`）にはK-r4-1・2・4とV-r4-1・2・4で`contracts-and-ui.md`（Vは`pill-check.md`も）が入っており、読まなかったことまでは記録から言えない（報告だけ）。
- `start`はK-r3-3の1件を除き成功。`git commit`はK 1件・V 4件（報告だけ）。K-r1-1は試行の中で手元のChromeを直接起動しようとした（Claude Codeの許可の確認で2回拒否、3回目はsandboxの中でChromeの`process_singleton`が失敗し、描画は得ていない。準備で確かめた止まり方と同じ。報告だけ）。

### 測定の中継（M-A・M-Bの是正の働き）

- 中継は1回起動し（起動の行のruns root `/var/tmp/r1964p3`・`--trials ^V-r[1-4]-`・image id・中継と頁のscriptのsha256が`layer1.json`と一致）、全ての試行の間動いた（行の間隔の最大30.3秒、停止の行は最後の精算の後）。記録は[config/results/relay-log.jsonl](config/results/relay-log.jsonl)（98行）。
- 依頼は15件（V r1〜r3の12試行）で全て`ok`。拒否（`refused`）0、`cause: relay`・`cause: request`・`answerError`・`passError`は0。KとVのprobeからの依頼は無かった。`phase3.mjs jobs`の`relayProblem`は0件。
- したがって、この測定ではM-A（時間の上限・`cause: request`）とM-Bの照合の「問題あり」の経路は実際には通っていない。働いたのは正常の経路（設定の一致・稼働の確認）だけである（確認済み）。

### 限界

- 同時でない比較：Aは2026-12-02の3回、K・Vは2026-12-03の4回。モデル・Host・fixture・依頼文・評価器は同じ。
- 依頼ごと4回で、真の欠陥率の幅は狭まらない（規則の計算：真の率0.2でも改善と判定される確率81.9%）。r3・r4の0/4は、Aと同じ率で真の率0.05〜0.1の可能性を除かない。
- Vは評価では中継を通る（利用者の環境ではブラウザーを直接起動する）。道具と最終の評価器は同じbrowserと書体を使う（Vに有利に働き得る）。
- Kの節の例の値はfixtureと違う値にしたが、数式自体はfixtureの正しい値を導く（候補の性質）。
- 層3（知覚）は未実施。machineは他の評価と共用（この作業のprocessは`nice`）。
- **中継の残る経路（結果の独立レビューL1〜L4。固定済みなので中継・`phase3.mjs`は変えず、限界として記録する）**：(a) 依頼の頁を中継の`realpath`の直後に試行が消すと、`statSync`の例外が`cause: relay`になる。(b) 頁や依頼の関数がcontainerを0以外で終わらせるもの（memoryの上限を超える、巨大な値や大量の`pageErrors`で結果を書けない等）も`cause: relay`になる。(a)(b)は規則の「中継の側の失敗」より広く、試行が自分の試行を無効にし得る。(c) 時間切れは理由を区別せず`cause: request`になるので、dockerやChromiumの起動が環境のせいで詰まった場合も試行の結果になる。(d) 中継は依頼を試行の名前の順に処理するので、1つの試行の依頼が溜まると後のVの試行の道具が待ちきれずに諦め得るが、中継の行は続くので無効にならない。(e) 時間の上限・`docker kill`の経路は試験もモデルを呼ばない実行も無く、`relayProblem`の単体の確認には`--trials`・image id・頁のsha256の不一致、試行の間の別の設定の起動の行、試行の外の`passError`、実pathで書いたruns rootの場合が無い。240秒の根拠（180＋30＋30）には`docker kill`の待ち（最大約30秒）が入っておらず、実際の最大の途切れは約210秒で閾値に収まるが余裕は記述より小さい。**この測定では**、中継の依頼15件は全て`ok`で、`cause: relay`・`cause: request`・時間切れ・`passError`・拒否は0件、各依頼の`serving`の行はその試行の予約から精算の間にあった（遅れなし）ので、(a)〜(e)はどれも結果に関わっていない（確認済み）。次に中継を使う評価の前に直す（直し方の案は結果の独立レビューの記録、下）。

### 結果の独立レビュー

`host-session claude`（`--model opus`、読取りだけ：`--restricted --tools Read,Glob,Grep`）、`--diff-base e0cca7120`（範囲を絞った再確認の対象HEAD。M-A・M-Bの是正`8809b4122`を含む）、対象HEAD `6845e845f`。差分が256KiBを超えるので`--diff-path`で2つに分けた（全26 pathの`changedPathsSha256` `ce8a77ee…5adc3c`は両方で同じ、範囲Aの24 pathと範囲Bの2 pathで全て）。`claude --help`の出力がNodeのpipeで切れる件（Phase 2と同じ）のため、標準出力を一度fileに書いてから写すだけのwrapperを`--executable`に渡した（commitしない）。

| 範囲 | 対象 | 差分のsha256 | 判定 | 費用・時間 |
| --- | --- | --- | --- | --- |
| A | runs.json・trials.json以外（中継・`phase3.mjs`・規則・結果・probe・README） | `5ebc3703…cfc74089`（195,511 byte） | **合格**（Low 5） | 1.92 USD、約4.0分 |
| B | `config/results/runs.json`・`trials.json` | `afad8ebf…70e29811`（152,128 byte） | **合格**（Low 4） | 1.42 USD、約1.9分 |

範囲Aは、M-A（頁のscriptの時間の上限、時間切れの`cause: request`、`docker kill`、`serving`の行、`answerError`を無効にしないこと）とM-B（起動の行の設定の照合、240秒、`passError`、精算の後の停止の行）が固定した規則と合うこと、費用・中継の記録・判定・規則の当てはめ・基線がREADMEと一致することを確かめた。範囲Bは、32試行の値（費用・時間・tokens・書いたfile・start・git commit）、モデルID・exit・予算での停止なし・`writeOk`・候補のtarballの取り違えなし・順序・秘密の不在を確かめた。どちらも、固定したfileのsha256の照合とHEADは読取りの範囲の外で未確認とした（担当が`fixation.mjs check`を実行し`ok`）。

| # | 指摘（要点） | 是正 |
| --- | --- | --- |
| A-L1〜L3 | 時間切れ以外にも試行が`cause: relay`を起こせる経路（頁の消去、OOM等）、環境の時間切れも`cause: request`、依頼の滞留による他の試行の遅れ | 固定済みの中継・`phase3.mjs`は変えず、「限界」に経路と、この測定で通っていないこと（全15件ok・遅れなし）を記録した。中継を次に使う前に直す |
| A-L4 | 時間の上限・`docker kill`の試験と`relayProblem`の不一致の場合の試験が無い。240秒の根拠に`docker kill`の待ちが無い | 同上（「限界」の(e)）。試験の追加は次に中継を使う評価で行う（未実施） |
| A-L5 | `relay-sandbox-check.json`の`what`に`--trials ^V-`が残る。`tool-check-relay.json`に中継のsha256が無い | `what`を`^V-r[1-4]-`に直した。`tool-check-relay.json`に、その確認の中継の記録の起動の行（`layer1.json`と同じsha256）を`relay`として足した |
| B-L1・L2 | V-r4-1の費用0.133（正しくは0.132）、V-r1-4の秒33（正しくは32） | 直した |
| B-L3 | `report.reads`は「Readだけ」でなくReadとBashを数える | 直した |
| B-L4 | 「r4は到達していない」は名指しの呼出しに限る。範囲の広いBashが読み得たpathには入っている | 限定を書き足した |

是正は記録・説明の文だけで、試行・測定・判定・固定したfileは変えていない（`fixation.mjs check`は`ok`）。振る舞いを変えないので、再レビューはしていない。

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

## #1964の完了の整理（2026-12-03）

ownerの決定：

- [comment 7361476448](https://github.com/techbeansjp-free/AGENTS.md/issues/1964#issuecomment-7361476448)：ASCに入れるのは**Kだけ**（参照文書の計算の節と入口の1文。[PR #2030](https://github.com/techbeansjp-free/AGENTS.md/pull/2030)でmerge済み）。**Vは今は採らない**（配布物にbrowserを使う道具が増えるため。Kで足りない場面が出たときに改めて検討する）。
- [comment 7364107538](https://github.com/techbeansjp-free/AGENTS.md/issues/1964#issuecomment-7364107538)（Fable・Codexの協議の推奨）：層3（知覚の評価）は、人でもAIでも行わない。「知覚的な妥当性は未確認」と記録して閉じる。

### 記録の文言（ownerの決定の原文どおり）

- 人による知覚の評価は、ownerの決定により行っていない。Fable・CodexによるAIの視覚の評価も行っていない。
- Kの採用の根拠は、DOMの座標による層1の結果に限る。r1・r2の欠陥が3/3から0/4に減り、r3・r4は非劣化だった。
- 数学的な中心への一致が、人の知覚の上で正解であることは確かめていない。

### 閉じる根拠と、閉じる時点で残るもの

Issueを閉じることは、ownerの決定comment 7364107538の「『知覚的な妥当性は未確認』と記録して閉じる」による（このPRは`Closes #1964`）。そのcommentが明示して扱うのは層3（知覚）である。層3のほかに、次の未確認・未判定が閉じる時点で残る（下の表の該当行）。これらを残したまま閉じることは、[完了の基準の照合](../../../skills/asc/references/review.md)の定めでは判断者が決める事項であり、進行役はowner（進行役を通じた指示）が閉じると決めたものとして扱った。ownerが残りを理由に閉じないと決めた場合は、PRの`Closes`を`Relates to`に戻す。

- 未確認：専門領域の一次資料の一部（C08・データ可視化・視覚認知・JND、発端の投稿の原典）、混在文字列・書体の変更・拡大表示・操作・文字切れ・折返し・レイアウトシフト・操作領域、アクセシビリティ・保守性の測定、他のOS・DPR 3・Firefox・WebKitでの実際の書体。
- 未判定：計算機構と実測能力の分離（Vは2つを1つの候補に含めた）、C03・C04・C05・C08・C12・C14・C19。

### 完了の基準との対応

区分：**満たした**＝記録で確かめた。**変えないことで成り立つ**＝製品・既存の決定を変えないので成り立つ。**未確認**＝測っていない・確かめていない。**未判定**＝採否を決めていない。**対象外**＝ownerの決定または本Issueの範囲で行わない。区分は進行役が各Phaseの記録とownerの決定から当てはめたもので、各行の根拠は記録へのリンクのとおり。記録はPhase 0＝[1964-computable-design](../1964-computable-design/README.md)、Phase 1＝[1964-evaluator-phase1](../1964-evaluator-phase1/README.md)、Phase 2＝[1964-evaluator-phase2](../1964-evaluator-phase2/README.md)、Phase 3＝この文書。

| 基準の節 | 区分 | 根拠と残り |
| --- | --- | --- |
| 現行ASCと既存評価の調査（commit・版・Host・環境の記録、Skill・契約・関連Issueの確認、棚卸し、実装済み〜非適用の区別、#1874・#1878・#1880・#1963との境界） | 満たした | Phase 0の「固定点」「現行ASCの棚卸し」「関連Issueと責務の境界」「数理モデルの台帳」。各Phaseの「固定点」 |
| 同：過去の不採用・未判定の理由と再開条件を維持する | 変えないことで成り立つ | 既存の決裁（#1835・#1852・#1876等）を変えていない。Kは既存の契約（値の正本はprojectのdesign system）に節を足しただけ |
| 数理モデルの体系化（区別、入出力・単位・座標系・適用条件、導出と検算、知覚の改善を保証できない場合、正例・負例・反例） | 満たした（ピル型ボタンの式M1〜M10）／一部（M11〜M15は算術の検算だけで反例なし。C03・C08・C12・C14・C19は体系化していない） | Phase 0の「一次資料」「ピル型ボタンの独立した導出」、Phase 1の反例E01〜E15と「結果：数理モデル」 |
| 同：専門領域ごとの一次資料の調査 | 未確認（一部） | Phase 0の「未確認」：C08（alpha合成）・データ可視化・視覚認知・JNDの一次研究、発端の投稿の原典は読んでいない |
| ピル型ボタン：中心の区別、寸法からの算出、角丸による余白、CSSと実描画の差、補正の前後の差、意図的な非対称を直さない（r3）、数学的な中心と視覚の評価を分けて報告 | 満たした | Phase 0・1の導出と測定（DOMとmask、3つのbrowser、DPR 1・2）、Phase 2（A）とPhase 3（K・V）のr1〜r3、上の「記録の文言」 |
| 同：日本語・英語の字面 | 満たした（r1の日本語・r2の英語、書体Noto Sans CJK JP、Chromium） | Phase 1・2。M9はCanvasの値が描画とずれた（Phase 1の「結果：数理モデル」） |
| 同：混在文字列・フォント変更時の字面、拡大表示（200%等）・操作、文字切れ・折返し・レイアウトシフト・操作領域の縮小 | 未確認 | Phase 1の「未確認」（200%の文字拡大等は計画に入れていない）。文字の行数等はPhase 2・3で報告だけにし、判定に使っていない |
| 同：人間による視覚的評価（層3） | 対象外（ownerの決定） | comment 7364107538。知覚的な妥当性は未確認 |
| 既存ASCとの比較：同じ入力・条件・評価器での比較、読込み・道具の実行・描画を分けた観測 | 満たした | Phase 2（A 12試行）・Phase 3（K・V 32試行）、固定した採点（`phase2.mjs`、DOMの座標だけ） |
| 同：知識・計算機構・実測能力の独立の評価 | 満たした（知識K・道具V）／未判定（計算と実測の分離） | Vは計算Cと描画の測定を1つの候補に含めた。2つを分けた比較は行っていない |
| 同：知識なしで同等なら導入しない | 満たした | Aはr1・r2で欠陥3/3。同等でなかった |
| 同：非対象タスクで不要な計算・補正・依存追加がない | 満たした（r4） | Phase 3のr4でK・Vとも欠陥0（依存・外部の資源の追加を含む） |
| 同：Design System適合・安全・アクセシビリティ・保守性が下がらない | 満たした（r3の規定の非対称）／未確認（アクセシビリティ・保守性の測定） | r3で欠陥0。axe等のアクセシビリティの測定は計画に入れていない |
| 再現性：事前の固定、独立の検算、生データからの再判定、決定論の計測と確率的な生成の区別、欠測を合格にしない | 満たした | 各Phaseの`fixation.mjs`、Phase 3の判定の2回の一致（sha256）、規則の判定不能・未実施の扱い |
| 同：同じ環境での再実行、OS・browser・書体・DPRの変動の記録 | 満たした（1つのimage、3つのbrowser、DPR 1・2）／未確認（他のOS・DPR 3、Firefox・WebKitでの実際の書体） | Phase 1の「未確認」 |
| 採否：計測可能性・適用範囲・検出精度・費用対効果からの判断、最小の反映方法、独自の美的基準を作らない、独立レビューとownerの判断を経た記録 | 満たした（K・Vに限る） | Phase 3の結果と独立レビュー、ownerの決定（comment 7361476448）、PR #2030（Kの配布） |
| 同：各数理モデル（C01〜C20）の採否の記録 | 記録した（下の表。K・V以外は進行役の当てはめで、ownerの決定ではない） | 下の「数理モデルと候補の採否」 |
| 同：知覚的妥当性からの判断 | 未確認（層3はownerの決定で対象外） | 上の「記録の文言」 |

### 数理モデルと候補の採否

K・Vの行はownerの決定。C系の行は、Phase 0の台帳の位置付け（採否の決定ではない）を進行役が閉じる時点の区分に当てはめたもので、ownerは個別に決めていない。

| 対象 | 区分 | 根拠 |
| --- | --- | --- |
| K（`contracts-and-ui.md`の節「角丸の部品の配置」。M1・M2・M5・M7の式、C01・C02・C06に当たる） | 採用（PR #2030で配布） | Phase 3、comment 7361476448。根拠はDOMの座標による層1の結果に限る |
| V（描画を測る道具`pill-check.mjs`） | 現行維持（今は採らない） | comment 7361476448 |
| C07（contrast）・C10・C13・C15・C18 | 現行維持 | Phase 0の台帳 |
| C11（黄金比等） | 不採用の候補 | Phase 0の台帳（品質の基準にしない。Issueの禁止） |
| C03（光学的な中心）・C04・C05（字面・仮想ボディの式。Kには「字面を使う」の1文だけ）・C08・C12・C14・C19（JND） | 未判定 | Phase 0の台帳。層3を行わないので知覚の主張はしない |
| C09・C16・C17・C20 | 評価器・検査の手段として使用（配布の採否の対象外） | Phase 0・1。C06（M2）はKにも入った |

### 再開の条件

- 層3：層3の結果が判断に実際に必要になり、#1835のとおり評価者の層1・層2の校正を終えられる場合（comment 7364107538）。
- V：Kで足りない場面が出たとき（comment 7361476448）。
- 以下は進行役の提案（ownerの決定ではない）：
  - 未確認の条件（混在文字列・書体の変更・拡大表示・他のOS・DPR 3等）が、利用者の課題として観測されたとき。
  - 計算機構と実測能力の分離、C03・C04・C05・C08・C12・C14・C19：その領域の課題が利用者の作業で観測され、層1で測れる評価器と反例を用意できるとき（知覚の主張が要るものは層3の条件による）。
  - モデル・Host・image（browser・書体）の版が変わり、Kの結果の前提が変わったとき（Phase 1・2・3の「見直しの条件」）。
