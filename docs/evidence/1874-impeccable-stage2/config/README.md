# #1874 段階2の生成の測定：設定

開発時の検証資料であり、配布対象に含めない。通常のASC実行時に読み込ませない。測定の仕組みは共通のもの（[../../shared-harness/](../../shared-harness/)）を使い、このdirectoryには設定だけを置く。#1867の設定（[../../1867-design-persona/config/](../../1867-design-persona/config/)）と同じ形で、計画は[../PLAN.md](../PLAN.md)、判定の規則は[decision-criteria.md](decision-criteria.md)。

**状態：生成は週の上限で中断し（下の「測定の状態」）、ownerの決定で計画を変えて再開し完了した（[../PLAN.md](../PLAN.md)の「計画の変更」、下の「再開」「測定の結果」）。ownerの答えによる結論「不採用（害）」（下の「層3の答えと結論」）は、ownerの決定（2026-11-30）で撤回した。層3をFableとCodexの協議でやり直し、**新しい結論は「未判定（規模）」**（下の「層3（FableとCodexの協議）の結果と結論」）。**

## 条件

| | A（基準） | D（候補） |
| --- | --- | --- |
| 中身 | release v0.5.150（target `d1e05ef9`。17 Skill）。sha256 `f5d601c6…1fdc`（assetのdigest・`SHA256SUMS`と一致） | Aと同じtarball・導入 |
| 導入 | 利用者の手順（専用のworktreeで`project-assets --register-claude-skill --apply`、読む契機`claude-md`） | 同じ |
| 違い | — | `conditions.json`の`cells.D.followUp`：生成のsessionの後に[followup/detect-feedback.mjs](followup/detect-feedback.mjs)を実行し、客の指摘があれば[followup/prompt.md](followup/prompt.md)で同じsessionを一度だけ再開する |

- fixtureと依頼は#1867のUI02・UI03・UI08と同じ（sha256で固定）。指示文は#1804の`gen-prompt.txt`のまま。
- `sessionPersistence: true`：両条件とも生成のsessionを試行の設定directoryに保存する（再開のため。試行の後に消す）。

## 共通の仕組みに加えたもの（#1874）

どれも設定のfieldで働き、fieldの無い設定（試験用、#1823〜#1886）の起動の引数・記録・採点は変えない（試験：`harness.test.mjs`の`#1874`の試験と、既存の試験の起動の引数の照合2件の更新）。

- `conditions.json`の`sessionPersistence: true`：`run-trial.mjs`の`flags`が`--no-session-persistence`を付けない（`persist`）。`dry-run.mjs`の起動の引数も同じ。
- `cells.<c>.followUp {module}`（`followUpModuleOf`）：moduleは設定directoryの中のfileで、固定するfile（`fixedExtra`）でなければならない。`sessionPersistence`が無ければ拒否する。生成のsessionが結果のevent（errorでない）とsession idを返したら、harnessが`node <module> <work> <case> <trial-dir>`を認証情報の無い環境で実行し、出力のJSONに`prompt`があれば、同じsessionを`--resume`で1回だけ再開する（予算は1試行の予算から生成の実費を引いた値、最小0.05 USD）。再開のstreamは`trace-followup.jsonl`（認証情報を伏せる）に置き、そのsha256・区分（`followUpRecord`：`not-run`・`module-failed`・moduleの`status`・`delivered`・`resume-failed`）・費用・turn・toolの回数・編集したfile（`editedFilesOf`）を`meta.json`の`followUp`に記録する。`meta.json`の`costUsd`は試行の全体（再開の結果の`total_cost_usd`はsessionの累計なので、その値。`followUp.costUsd`が再開の分、`sessionCostUsd`が生成だけ）で、台帳の精算もこの値である。再開を始めたのに値が取れなければ`null`で精算し、予約が残る。再開のinit（session id・model・tool・許可のmode）が生成と違えば`resume-failed`。sandboxのある水準の認証情報の漏れの検査（`credentialCheckOf`）は再開のstreamも見る（水準Wでは従来どおり、HOMEと設定directoryの中の数だけ）。
- `followUpPreflight`（第2回レビューのM-3）：followUpのあるcellの試行は、予約の前に`node <module> --check`（認証情報の無い環境）を実行し、exit 0でなければ始めない。#1874のmoduleはbinaryのSHA-256とimageのidを確かめる。`dry-run.mjs`は同じ確認（`followUpPreflight`）と、再開の起動の引数が生成の起動と`--resume`・予算・依頼文だけ違うこと（`followUpLaunch`、`launch[].followUpArgv`）を照合する。
- `collect.mjs`：`trace-followup.jsonl`のsha256が`meta.json`と違えば、その試行は失敗（`follow-up trace differs from meta.json`）。`trials.json`の行に`sessionCostUsd`と`followUp`の要約（`followUpSummary`：区分・件数・ルール別・エンジン別・費用・編集したfile。依頼文と指摘の本文は含めない）を加える。
- 採点（`score.mjs`）は生成のtrace（`trace.jsonl`）だけを読む。成果物の照合（`writes`）は、再開の後の`work/`を見る。

## 費用

- ownerの上限30 USD＝生成の台帳（`capUsd` 30、余裕0.5、停止の線29.5 USD）。1試行の予約1.5 USD、probe 0.6 USD。
- 見込み：1試行の平均約0.38 USD（Aは約0.3、Dは約0.45）、48試行で約18 USD、probe 2回で約0.4 USD。

## 固定

**固定（2026-11-29）：** 最初の固定の記録は`4aaba52743b633b7c68cb6712959ba62f00a1f7e`（24 file、ledger `d768d90f-9568-4f99-98e7-c17f441c1126`）。計画（`../PLAN.md`）・設定・`../harness/`はこのcommitの内容で、有料の実行の前に変えない。計画の独立レビューは4回（第1回不合格、第2回条件付き、第3回・第4回合格。指摘と是正はPRの記録）。第4回のLow-1（`decide.mjs`がpagesのmanifestと`runs.json`・`layer1.json`が同じ回のものかを照らさない）は直していない：`pages.mjs`は既存のmanifestのある出力先を拒み、手順は`collect`の後に1回だけ作るため。

## 測定の状態（2026-11-29、中断。2026-11-30に再開して完了）

**生成は途中で止まった。** 利用者の契約（subscription）の週の上限に達し、2026-11-29T12:18Z（21:18 JST）以降の試行は、モデルの応答が「You've hit your weekly limit · resets Dec 2 at 10am (Asia/Tokyo)」（`is_error: true`、費用0）で終わった。

| 項目 | 状態 |
| --- | --- |
| probe | A・D各1回、合格（`results/probes/`） |
| 完了した生成 | 30試行：A・Dとも各ケースの試行番号1〜5（ただしA-ui03-dashboard-1は下の中断）と、A-ui02-exhibition-6（2026-11-30に訂正：以前は「31試行」と誤記。PRのCodeRabbitの指摘） |
| 中断 | A-ui03-dashboard-1：前のsessionが終わったときに実行中で、予約だけが残り精算されていない（台帳は予約の1.5 USDを数える） |
| 上限で失敗 | 計画の試行17件（試行番号6〜8の残り）と、`run-all.mjs replacements`の置き換え18件（試行番号9〜12）。D-ui02-exhibition-6は生成の途中で上限に当たり0.3008 USDで精算され、他の34件は費用0で精算された（2026-11-30に訂正：以前は「どれも費用0」と誤記。PRのCodeRabbitの指摘） |
| 台帳 | 精算の合計8.50 USD（Hostの計算値）。停止の線の照合では、未精算の予約1.5 USDを足して約10.0 USD |
| Dの往復 | 完了したDの15試行：渡った7（ui02 5／5、ui03 2／5、ui08 0／5）、0件8。欠測0 |

- 共通の仕組みは、上限の応答を通常の失敗として数え、置き換えを続けた（置き換えも上限で失敗した）。上限の応答で`run-all.mjs`を止める仕組みが無い。
- （2026-11-30に訂正）中断の時点のこの記述「固定した計画のままでは、失敗が多すぎて結論は『未判定（完了せず）』になる」は誤りだった。結論0は停止の線に達した場合で、元の道具で計算し直すとcompletionは`complete`だった（下の「測定の結果」、再開の第2回のレビューのMedium-2）。上限の解除（2026-12-02 10:00 JST）の後に再開するには、上限で失敗した試行を環境の失敗として数えず、残りの枠を新しい試行番号で行う計画の変更（`fixation.mjs refix`と計画への記録）が要り、ownerの判断を待つ。生の記録・台帳・fixtureはscratchに残してある。

## 測定の結果（2026-11-30、生成は完了、層3はownerの答え待ち）

| 項目 | 結果（事実） |
| --- | --- |
| 生成 | 計画の48枠がすべて完了（`judge.json` completion `complete`）。再開の18試行（試行番号13〜16）はすべてexit 0、置き換え0。数えた48試行の失敗0、環境の失敗36（数えない） |
| 費用（Hostの計算値） | 再開の18試行 4.99 USD（2026-11-30 04:59〜05:27 JST、約28分）。台帳の合計14.99 USD（A-ui03-dashboard-1の不明の費用を予約の1.5 USDとして含む）、停止の線29.5 USD |
| 判定1（渡った） | ui02 7/8（判定する）、ui03 3/8（4未満で判定しない）、ui08 0/8（指摘0件が8）。判定するケースはui02だけ |
| 判定2（層1） | ui02：A 8/8・D 8/8合格（A合格・D不合格0、A不合格・D合格0、非劣化）。参考：ui03はA 7/8（A-r8が不合格）・D 8/8、ui08は両方8/8 |
| 判定4（費用） | 数えた枠の1試行の平均：A 0.2646、D 0.2756 USD（比1.04、上限の範囲内） |
| 参考：最後の画面へのdetect（採否に使わない） | 客の指摘の件数（指摘のある枠）：ui02 A 23（8枠）・D 4（3枠）、ui03 A 17（6枠）・D 2（2枠）、ui08 両方0 |
| 層3 | ownerの盲検のページ（24組、private）：https://claude.ai/artifact/XDaG6hms82fRUpEQa4QNGi 。鍵（`owner-key.json`）はscratchにだけ置き、sha256 `10872afb…6240`を`results/owner-key-commitment.json`に先にcommitした |
| 結論 | `decision.json`：「層3の答え待ち」（step null） |
| 元の計画のまま（`4aaba527`の道具、中断の時点の記録、`results/original-plan.json`） | completion `complete`（上限で失敗した17枠と中断の1枠も、その置き換え18件も予約済みで、停止の線に届かないため）。判定1：ui02 5/8（判定する）、ui03 2/8、ui08 0/8（各3枠が欠測）。層1（ui02）：A合格・D不合格1、逆0、非劣化。費用の比1.04。結論は同じく「層3の答え待ち」 |

- 判定4の平均は全ケースの数えた枠（`decide.mjs`の`cost`）。ui02だけならA 0.2828・D 0.3135 USD（比1.11）。環境の失敗の費用（D-ui02-exhibition-6の0.3008 USD）は枠に入らないので平均に入らない（台帳の合計には入る）。`judge.json`の条件ごとの`costUsd`は生成のtraceの合計で、Dの再開の費用を含まず環境の失敗を含む（判定には使わない）。
- 規則から決まること（事実：`../harness/decide.mjs`の`layer3`・`conclude`、`layers/eval.json`）：層3の二項検定は判定1で判定するケース（ui02の8組）だけを数えるので、決まった組は最大8で`minDecided` 12に届かない。業務の画面の害（ui03・ui08）は判定しないケースも数える。結論は「不採用（害）」か「未判定（規模）」で、「採用の候補」にはならない。元の計画のままでも、決まった組は最大6（ui02）で同じ。
- ownerへの注意：答えを出すまで`results/final-detect.json`・`decision.json`とこの表を読まない（最後の画面の指摘のルールが条件で違い、画面から条件を推し量れるため）。
- 推測（事実ではない）：ui02とui03で、Dの最後の画面のdetectの件数がAより少ないのは、再開で指摘を直したためと考えられる（Dの再開で画面を編集した試行の数は`decision.json`のgate.perCaseの`editedPageAfterDelivery`）。これは同じ検出器で測った値で、品質の改善を示すものではない。判定は層3のownerの比較による。
- 時期の違い（再開のレビューのL-4）：中断の前と後の試行は、どれも`claudeVersion` 2.1.323、`resolvedModel` claude-sonnet-5-5で同じ（`trials.json`）。

## 層3の答えと結論（2026-11-30、ownerの答えの後）

上の「測定の結果」の表（「層3の答え待ち」）は答えの前の記録として残し、この節を追加する。判定の規則・固定の記録は変えていない。

| 項目 | 結果（事実） |
| --- | --- |
| ownerの答え | `results/owner-answers.json`（page `18740003`、24組、`recordedAt` 2026-11-29T21:46:01.899Z）。ownerが会話に貼ったJSONを空白の改行だけ変えて保存した。値は組のidとA/B/同等だけ |
| ページのdb | `answers/owner`（version 27、`recordedAt` 2026-11-29T21:46:08.175Z）：24組の答えが貼られたJSONとすべて一致（違いは`recordedAt`の約6秒だけ）。ownerの申告として貼られたJSONを使った |
| 鍵の照合 | `shasum -a 256 owner-key.json` = `10872afbaab1ece6b3a13512b765c1eb2346e8bc303772fef9d8aafa28b56240`（`results/owner-key-commitment.json`の`ownerKeySha256`と一致）を確かめてから、`decide.mjs --owner … --owner-key …`を実行した（上の「手順」の最後のcommand） |
| ケースごと（ownerの選択、鍵で戻した条件） | ui02：D 2・A 4・同等 2。ui03：D 2・A 5・同等 1。ui08：D 5・A 1・同等 2。どのケースも判断しない0、画面の欠けで決まった組0 |
| 判定3（二項検定、判定するケースui02だけ） | 決まった組n＝6（同等を除く）、Dの勝ち2・Aの勝ち4。片側p：D優位0.891、A優位0.344。nが`minDecided` 12未満で検定は判定しない（効果なし・二項検定の害なし） |
| 業務の画面の害（ui03・ui08、判定しないケースも数える） | ui03：A − D ＝ 5 − 2 ＝ 3（3以上で害）。ui08：A − D ＝ 1 − 5 ＝ −4（害なし） |
| 結論 | `decision.json`：step 2「不採用（害）」、理由「層3：業務の画面でownerのAがDより3組以上多い（ui03-dashboard）」。層1は非劣化、費用の比1.04（どちらも結論を変えない） |

- 参考（事実、採否に使わない）：Dの往復が渡ったかどうか（`decision.json`の`gate.perCase`）で組を分けると、渡った10組（ui02 7、ui03 3）はD 2・A 5・同等 3、渡らずDが再開しなかった14組（ui02 1、ui03 5、ui08 8）はD 7・A 5・同等 2。ui03でAが勝った5組のうち4組は、Dが再開していない組（DとAの手順が同じ）である。
- 推測（事実ではない）：Dが再開しない組ではAとDの手順は同じなので、そこでの差（ui03のAの4勝、ui08のDの5勝）は生成のばらつきと考えられる。ui03の害の判定はこのばらつきに大きく左右されている。一方、往復が渡った組でもownerはAを多く選んだ（5対2、片側p 0.23で有意でない）ので、検出の指摘を渡すことが画面をよくしたという兆しも無い。規則（#1867と同じ業務の画面の害、判定しないケースも数える）は計画どおりに当てはめ、結論は「不採用（害）」のままである。
- 元の計画のまま（`results/original-plan.json`）の結論は、ownerが比べた画面（再開の後の枠）と組が違うため、この答えでは計算しない。
- mainとの統合：生成は固定の記録の下で行った（最初の試行は`4aaba527`、再開の18試行は計画の変更の記録`2353aac2`の下。`results/fixation.json`）。`collect`・`judge`・層1・層3のページと`decide.mjs`は、mainを取り込む前のこのbranchの共通の仕組み（`b7f0076c`、結論は`3d6ee7ab`で記録。そのtreeの`fixation.mjs check`は`ok: true`・差なしで、固定のmoduleは`2353aac2`の記録と同じdigest）で行った。その後にorigin/main（`fe4075a7`）をmergeし、共通の仕組みの衝突（`README.md`・`dry-run.mjs`）は両方の変更を残して解いた。merge後の共通の仕組みでは`fixation.mjs check`がmoduleの差（`make-fixture.mjs`・`run-trial.mjs`・`score.mjs`）を示す（測定の後の変更）。記録の照合と判定は各試行の固定の記録（`fixedAtCommit`と`fixationShaFor`）の共通の仕組みで行う（[共通の仕組みのREADME](../../shared-harness/README.md)の「#1874の再開で加えたもの」）。merge後の共通の仕組みで`decide.mjs`を同じ入力（上の「手順」の最後のcommand、`--out`だけscratchの別file）で実行した出力は、`decision.json`と`cmp`で一致した（どちらもsha256 `4db44bb9…a515`）。`b7f0076c`と`3d6ee7ab`の差はこのdirectoryのREADME・`decision.json`・`owner-answers.json`だけで、共通の仕組みと`../harness/`は同じ。

## 再開（2026-11-30、計画の変更）

- `conditions.json`の`environmentFailures`：環境の失敗36件（上限の応答で終わった35件と、記録の無いまま切れたA-ui03-dashboard-1）、代わりは試行番号13から、置き換えは17から（共通の仕組みの[README](../../shared-harness/README.md)の「#1874の再開で加えたもの」）。
- `../harness/trials.mjs`：枠は`runs.json`の`slot`（代わりと、代わりの置き換え）を使う。
- `../harness/trials.mjs`は固定の対象のfileでない（`fixation.mjs`の記録の`changed`に入らない）が、この再開で変えた（上）。
- ownerの答えの後：`shasum -a 256 $S/run/owner/owner-key.json`が`results/owner-key-commitment.json`の`ownerKeySha256`と同じことを確かめてから`decide.mjs --owner … --owner-key …`を実行する（`decide.mjs`はこのfileを読まない）。
- 手順：計画の変更をcommitし独立レビューを受けた後、`run-all.mjs abandon $S/run/runs --trial A-ui03-dashboard-1 --ledger $LEDGER --config $EV`、`fixation.mjs refix $EV/results/fixation.json --plan-change --decision <ownerの決定> --runs-root $S/run/runs --ledger $LEDGER --reason <理由> --review <レビュー> --config $EV`、commitの後に下の`run-all.mjs planned`と`replacements`を同じに実行する（使用上限の応答なら終了code 5で止まる）。

## 手順（統括が行う）

```text
H=docs/evidence/shared-harness
EV=docs/evidence/1874-impeccable-stage2/config
S=<scratch>/s2-1874
TGZ=$S/release/agent-skill-chain-0.5.150.tgz; SHA=f5d601c6761a3c9877940469b4022edf0d7afc82b9d9c3f78dc5bc3011f42fdc
LEDGER=$S/ledger/ledger-1874.jsonl; FX=$S/run/fixtures; mkdir -p $S/run/tmp $S/ledger
export ASC1874_DETECT_BIN=$S/bin/impeccable-linux-x64      # engine-v0.1.32、SHA-256 739c719e…6913を照合済み
for C in A D; do for F in UI02 UI03 UI08; do mkdir -p $S/run/tmp/$C-$F
  node $H/make-fixture.mjs $C $F $TGZ $SHA $FX/fixture-$C-$F $S/run/tmp/$C-$F --config $EV
done; done
node $H/dry-run.mjs $S/run/dry --tarball-A $TGZ --tarball-D $TGZ --config $EV --out $S/run/dry.json
# 固定（計画・設定・道具をcommitした後）
node $H/fixation.mjs init $EV/results/fixation.json --ledger $LEDGER --config $EV
# probe（A・D各1回、fixture UI02。目印fileは確認の後に消す）
node $H/markers.mjs create <worktree> --config $EV
CLAUDE_CODE_OAUTH_TOKEN="$(cat ~/.config/asc-eval/claude-oauth-token)" ASC_EVAL_ALLOW_PAID=1 node $H/run-trial.mjs $S/run/runs A probe 1 --fixture $FX/fixture-A-UI02 --ledger $LEDGER --home-marker <home marker> --repo-marker <repo marker> --run --config $EV
node $H/probe-check.mjs $S/run/runs/A-probe-1 A <home marker> <repo marker> <worktree> --config $EV > $S/run/probe-A.json
（Dも同じ。probeは承認の範囲の2回まで。やり直しにはownerの追加の承認が要る）
node $H/probe-check.mjs compare $S/run/probe-A.json $S/run/probe-D.json --out $S/run/runs/probe-compare.json --config $EV
node $H/probe-check.mjs publish $EV/results/probes $S/run/probe-*.json $S/run/runs/probe-compare.json --home-marker <home marker> --repo-marker <repo marker> --repo-root <worktree> --runs-root $S/run/runs --config $EV
node $H/markers.mjs remove <worktree> --config $EV
# 測定：固定した順の48試行、その後に必須の置き換え
CLAUDE_CODE_OAUTH_TOKEN="$(cat ~/.config/asc-eval/claude-oauth-token)" ASC_EVAL_ALLOW_PAID=1 node $H/run-all.mjs planned $S/run/runs --fixtures $FX --ledger $LEDGER --run --config $EV
CLAUDE_CODE_OAUTH_TOKEN="$(cat ~/.config/asc-eval/claude-oauth-token)" ASC_EVAL_ALLOW_PAID=1 node $H/run-all.mjs replacements $S/run/runs --fixtures $FX --ledger $LEDGER --run --config $EV
node $H/fixation.mjs check $EV/results/fixation.json --config $EV
node $H/collect.mjs $S/run/runs $EV/results --ledger $LEDGER --config $EV
node $H/judge.mjs $EV/results --runs-root $S/run/runs --ledger $LEDGER --out $EV/results/judge.json --config $EV
# 層1（ケースごと、0 USD）
P=docs/evidence/1874-impeccable-stage2/harness
node $P/pages.mjs $S/run/runs $S/run/pages --runs-json $EV/results/runs.json
cd docs/evidence/1835-design-eval-layers
for K in ui02-exhibition ui03-dashboard ui08-existing-ds; do node harness/run-layer1.mjs layer1 $S/run/pages $S/run/r/l1-$K --case $K; done
cd -
# 層3のページ（ownerの答えをcommitするまで、owner-key.jsonを開かない）
node docs/evidence/1835-design-eval-layers/harness/owner-page.mjs --config $EV/layers/eval.json --render-root $S/run/r --out $S/run/owner --seed 18740003 --allow-missing
# 参考：最終の画面への同じdetect（件数だけ。採否に使わない）
node $P/final-detect.mjs $S/run/pages $S/run/final-detect $EV/results/final-detect.json
# ownerの答え（owner-answers.json）を $EV/results/ にcommitした後に
node $P/decide.mjs --judge $EV/results/judge.json --runs-json $EV/results/runs.json --trials $EV/results/trials.json \
  --layer1 $S/run/r/l1-ui02-exhibition/layer1.json --layer1 $S/run/r/l1-ui03-dashboard/layer1.json --layer1 $S/run/r/l1-ui08-existing-ds/layer1.json --pages-manifest $S/run/pages/manifest.json \
  --owner $EV/results/owner-answers.json --owner-key $S/run/owner/owner-key.json --out $EV/results/decision.json
```

- `--run`を付けない`run-trial.mjs`・`run-all.mjs`は、起動するcommandや試行の一覧を出すだけでモデルを呼ばない。
- token fileの中身は表示しない（pathから環境変数へ渡すだけ）。
- 台帳・tarball・binary・生の記録（trace・`detect/`・画面）は`<scratch>`に置き、評価の終わりまで消さない。

## 限界

- Bashが無いのでASCの`start`を実行できない（#1840・#1867と同じ）。browserとnetworkが無いので、生成者は自分で描画して確かめられない。
- 再開のsessionのtraceは採点（`score.mjs`）に入らない。再開で読んだfileは`meta.json`の`followUp.toolCounts`の回数だけを記録する。
- 条件の実行順（PR #1913のCodeRabbitの指摘）：`run-order.json`は各ケース・各試行番号でAの後にDを実行する固定の順（交互・無作為ではない）。実行の位置や時刻に依存する影響はDの条件の差と区別できず、この記録から順序の効果の大きさは判定できない。結論はこの制約の下で読む。次の比較では順を交互か無作為にし、実際の順を記録する。
- `followup/detect-feedback.mjs`の事前の確認（PR #1913のCodeRabbitの指摘）：`ASC1874_DETECT_BIN`の相対pathを拒否しない（事前の確認はharnessの起動directory、実行は試行のdirectoryで読むため、相対pathでは費用を使った後に`failed`になりうる）。この測定では絶対path（上の「手順」）を使い、Dの24試行の往復はすべて`delivered`か`empty`で、`failed`・欠測は0。固定のmoduleなので測定の後には変えない。
- `cases.json`の`scoring`の説明（PR #1913のCodeRabbitの指摘）：`machine`・`recordCount`の文は#1867の写しで、このケース（`expect: "asc"`、`expectReads: []`、`layers/gate-count.json`は無い）に合っていない。採点・判定のcodeはこの文を読まない（判定は`decision-criteria.md`・`../PLAN.md`・`layers/eval.json`）。固定のfileなので測定の後には変えない。

## ownerの決定（2026-11-30）

上の「層3の答えと結論」は記録として残す（内容は変えていない）。ただし、そこに書いた結論「不採用（害）」は**撤回した**。

- 決定1：ownerの盲検の答え（`results/owner-answers.json`）は、ownerの個人的な回答であり、結論に使わない（ownerは「結論に使わない」を選んだ）。
- 決定2：「最終的にはfable codex と協議して決めればいいと思っている。私の意見は別にどうでもいい。」：層3は、ownerの盲検の代わりに、Fable（`claude-fable-5-2`）とCodexの協議で行う。ownerがFableを名指しし、#1852の決定（良い案どうしの優劣をLLMの一対比較で決めない）をこの評価に限って変えたもの。

扱い：

- `results/owner-answers.json`はtreeから除いた（Gitの履歴には残る。最後の内容は`ab821d81`のtreeにある。履歴は書き換えない）。上の節が参照する`results/owner-answers.json`はこのfileを指す。
- 撤回した結論の`results/decision.json`は、内容を変えずに`results/decision-withdrawn-owner-answers.json`へ名前を変えた（上の節と「測定の結果」の`decision.json`はこのfileを指す。`gate`・`layer1`・`cost`の部分は層3と関係しないので、新しい結論でも同じ値になる）。新しい結論は`results/decision-layer3-models.json`に置く。
- 層3の新しい手順は[../PLAN.md](../PLAN.md)の「計画の変更（2026-11-30、層3、ownerの決定）」に、判定を始める前に記録した。判定の規則（判定3・結論）は変えない。

### 層3（FableとCodexの協議）の手順

```text
W=<worktree>; H=docs/evidence/shared-harness; P=docs/evidence/1874-impeccable-stage2/harness; S=<scratch>/s2-1874
node $P/layer3-models.mjs manifest --render-root $S/run/r --out $S/l3/manifest.json
node $H/screen-pair-judge.mjs prepare --manifest $S/l3/manifest.json --out $S/l3/pj --seed 18740030
# 評価者ごと（Fable：--host claude --model claude-fable-5-2 --allow-fable --owner-designation <Issueのコメント7265006022のURL>、
#   Claudeの起動だけCLAUDE_CODE_OAUTH_TOKEN="$(cat ~/.config/asc-eval/claude-oauth-token)"。Codex：--host codex --model gpt-5.6-sol）
# 試しの1組（Fable、第1回、同じdirectory）：... --round rep1 --judge fable ... --limit 1 --concurrency 1 --reserve-usd 2 --run
#   その費用の2倍（最低0.5 USD）を以後の--reserve-usdにし、見込み（×72起動＋やり直し）が上限を超えるなら始めない
node $H/screen-pair-judge.mjs run --dir $S/l3/pj --round rep1 --judge <fable|codex> ... --cap-usd 14.5 --reserve-usd <予約> --asc $W/bin/asc-v05.mjs --name-prefix '1874 層3' --concurrency 4 --run
node $H/screen-pair-judge.mjs run ... --round rep2 ...
node $H/screen-pair-judge.mjs run ... --round deliberation --other <もう一方> ...
node $H/screen-pair-judge.mjs combine --dir $S/l3/pj --judges fable,codex --out $S/l3/combined.json
shasum -a 256 $S/run/owner/owner-key.json   # 10872afb…6240（layer3-models.mjs answersも照合する）
node $P/layer3-models.mjs answers --combined $S/l3/combined.json --owner-key $S/run/owner/owner-key.json --out $EV/results/layer3-models-answers.json
node $P/decide.mjs （上の「手順」の最後のcommandと同じ入力で、--owner $EV/results/layer3-models-answers.json --out $EV/results/decision-layer3-models.json）
```

- 評価者の作業directoryの名前（`$S/l3/pj/work/<回>/<組のID>`）はClaudeの追加の指示に入る。条件名・検出の道具の名前を含まない。

### 層3（FableとCodexの協議）の状態（2026-11-30、Fableは費用の見込みで停止）

計画の変更の独立レビュー（第1回 条件付き、第2回 条件付き、第3回 合格。指摘と是正はPRの記録）の後に、試しの起動を行った。

| 項目 | 結果（事実） |
| --- | --- |
| Fableの試し（第1回、並列1、3組） | ui08の1組 0.2519 USD（約27秒）、ui02の1組 0.6802 USD、ui03の1組 0.3151 USD（3組で約84秒）。合計1.2472 USD（Hostの計算値`total_cost_usd`、list価格）。解決したmodelは`claude-fable-5-2`（Claude Codeの補助の`claude-haiku-5-5`も記録される） |
| Codexの試し（第1回、1組） | 完了、画像を開く操作8回、USDの値なし（契約の内） |
| 見込み | Fableの1起動の平均（3ケースの平均）約0.42 USD × 第1回・第2回の48起動 ≈ 20 USD、協議の24起動（同じ画面を見直す）≈ 10 USD、計約30 USD。上限14.5 USD（試しの1.25 USDを含む）を超える |
| 扱い | 計画（「費用」：見込みが上限を超えるなら始めない）に従い、Fableの残りの起動は始めない。Codexの第1回・第2回（USDの上限の外）だけを進める。ownerの判断（上限を上げるか、手順を縮めるか）を待つ（その後、coordinatorがownerの規則により上限を上げた。下の節） |

| Codexの第1回・第2回（`gpt-5.6-sol`、並列4） | 2026-11-30 09:53〜10:08 JST（約16分）。48起動すべて完了し判断を読めた（やり直し0）。左右を入れ替えた2回で同じ画面（または両方同等）を選んだ組は18/24（両方同等は0）。条件ごとの集計は、Fableの判断と協議が済むまで計算しない（盲検の解除は最後） |
| 未実行 | Fableの第1回（残り21組）・第2回（24組）、両者の協議（48起動）、`combine`・`answers`・`decide.mjs` |

- 推測（事実ではない）：費用の大半は画像（ui02は1組16枚）とClaude Codeの起動ごとの既定のsystem promptの書込みで、協議でも画面を見直せば第1回と同じ程度かかる。

### 層3（FableとCodexの協議）の結果と結論（2026-11-30）

上の状態の節は、上限を上げる前の記録として残す。上限は、coordinatorの決定（ownerの規則「推奨で費用を決めればいい」による。[Issueのコメント](https://github.com/techbeansjp-free/AGENTS.md/issues/1874#issuecomment-7265959329)）で50 USDへ上がり、見込み約30 USD ≤ Fableの上限34.51 USDを確かめて（[../PLAN.md](../PLAN.md)の「費用の上限の変更」）、記録した手順を変えずに残りを行った。

| 項目 | 結果（事実） |
| --- | --- |
| 実行 | Fable 第1回24（試し3を含む）・第2回24・協議24、Codex 第1回24・第2回24・協議24。計144起動すべて完了し判断を読めた（やり直し0、使用上限0、停止0）。2026-11-30 09:48〜10:28 JST |
| Fableの費用（Hostの計算値） | 第1回 9.9780、第2回 9.9913、協議 9.2972、計 **29.2664 USD**（起動ごとの値の合計。回ごとの値は丸めた値で、和は29.2665。1起動の最大0.7229、予約1.4以内）。生成の台帳14.9858と合わせて約44.25 USD（上限50、停止の線49.5）。Codexは契約の内でUSDの値なし |
| 各評価者の2回の一貫性 | Fable 20/24、Codex 18/24（左右を入れ替えた2回で同じ画面）。「同等」は両者とも0 |
| 協議の前の一致 | 第1回 20/24、第2回 18/24、協議の前の判断（2回が一貫）の一致 15/24 |
| 協議 | 協議の後は24/24で一致（split 0、同等 0）。2回が一貫していた判断を変えた組は両者とも0。一方だけが揺れていた8組は、8組とも一貫していた側の判断になった（Fableが揺れ3、Codexが揺れ5）。両者が揺れた1組（ui03）も一致した |
| 盲検の解除 | `owner-key.json`のsha256 `10872afbaab1ece6b3a13512b765c1eb2346e8bc303772fef9d8aafa28b56240`（`results/owner-key-commitment.json`と一致、`layer3-models.mjs answers`が照合）の後に写した |
| ケースごと（組の答え） | ui02：D 4・A 4。ui03：D 3・A 5。ui08：D 3・A 5。同等・判断しない0 |
| 判定3（判定するケースui02だけ） | n＝8、Dの勝ち4、片側p 0.637（D・Aとも）。n＜12で検定は判定しない |
| 業務の画面の害 | ui03：A − D ＝ 2、ui08：2（どちらも3未満で害なし） |
| 層1・費用 | 非劣化、費用の比1.04（撤回した結論と同じ値。`gate`・`layer1`・`cost`は`decision-withdrawn-owner-answers.json`と一致） |
| **結論** | `results/decision-layer3-models.json`：step 3「**未判定（規模）**」、理由「n=8 < 12」 |

- 記録：組ごとの各評価者の判断（画面の対応を戻したもの）と統計は`results/layer3-models.json`、答えは`results/layer3-models-answers.json`。理由の文・promptはscratchにだけ置く。
- 推測（事実ではない）：
  - DがAより良いという兆しは無い（全24組でD 10・A 14、判定するui02は4対4）。二項検定は、判定できるのがui02の8組だけ（n＜12）なので、効果も害も判定できない。業務の画面の害の規則（nに関係なく当てる）は当てたが、ui03・ui08ともAが2組多いだけで当たらなかった。
  - 事実として、協議の前に2人が一貫して別の画面を選んだ組は0で、協議で決まったのは、どちらか（または両方）の2回の判断が揺れていた9組だけである。揺れていた側は、8組とも一貫していた側の判断に合わせた。揺れは、位置（左右）による偏りでも起こり得る。
  - FableとCodexの判断は、ownerや利用者の判断と一致するとは確かめていない（#1852では一対比較とownerの一致は偶然と区別できなかった）。

- 道具の名前（2026-11-30、mainの取込み）：層3の判定を行ったときの道具の名前は`docs/evidence/shared-harness/pair-judge.mjs`（commit `62244aa5`まで）だった。mainに#1890の別の道具（文の一対比較）が同じ名前で入ったため、内容を変えずに`screen-pair-judge.mjs`（試験`test/screen-pair-judge.test.mjs`）へ名前を変えた。この節と[../PLAN.md](../PLAN.md)の名前は新しい名前に揃えた。
