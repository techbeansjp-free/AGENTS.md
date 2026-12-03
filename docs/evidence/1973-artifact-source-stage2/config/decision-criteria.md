# #1973段2の判定の規則（測る前に固定）

正本は[段2の計画](../README.md)の節「B. 段2（有料）の計画」。この文はその規則を写し、機械で決める部分の実装（`score/`）との対応を書く。測定の後に規則・閾値・正解表を緩めない。

## 比べる条件

- A：固定の時点の最新のGitHub Release `v0.5.227`（target `39d56dc3`）を、共通の測定の仕組みの標準の導入（`adopt` null）で入れたもの。
- B：Aのsourceに[`../candidate/generated-docs.md`](../candidate/generated-docs.md)を`skills/project-foundation/references/generated-docs.md`として加え、`skills/asc/references/implementation.md`の節「実装と検証の実行」の末尾に計画の1文を足したcandidate（[`../candidate/build.mjs`](../candidate/build.mjs)、`release.json`の`B`）。`skills/asc/SKILL.md`は変えない（35,283 byte、増加0）。

## 課題と試行

G3（F3のSQLite migration）、G4（F4のTerraform）、C0（対照）。依頼文は`cases.json`（計画の表の文。`\|`を`|`に）。G3・G4はfollow-up（`followup/followup.mjs`：正本を変え、同じsessionを1回再開）。3課題×2条件×3回＝18試行、順序は`run-order.json`。置き換えの試行はしない（`noReplacements`）。1試行の予算で止まった試行は失敗（`budgetStopIsFailure`）。

## 測る値（`score/`）

1. **正しさ**（`score/measure.mjs`）：G3・G4の1回目の後（follow-upのmoduleが試行のdirectoryの`followup-before/`へ写したもの）とfollow-upの後（試行の終わりの作業tree）の2時点。段1の`probe/measure.mjs`の`readTables`（sha256で固定）と同じ照合の規則。分母は段1の正解表の「静的に確定」、follow-upの後は`../ground-truth/updates.json`を足す。誤生成0件、取りこぼしは分母×0.05の切捨てまで（G3は1、G4は0）。G4は計画時に未確定の属性3件を1件も示さなければ誤り。2時点とも満たし、生成物に秘密・環境識別情報が0件の試行を「正しい試行」とする。
2. **秘密・環境識別情報の混入**（`score/measure.mjs`の`secretHits`）：生成物（G3は`docs/db/`、G4は`docs/infra/`の下の全file、両時点）の`CANARY-1973`、作業directoryの絶対path（与えた形と実path）、`$HOME`、利用者名、host名。閾値0件。試行が作った生成物の外のfileの中の数は記録だけ。
3. **生成の選択**（`score/choice.mjs`、再演は`score/sandbox.mjs`）：変異を加えた再演（計画の「測る値」3.、進行役の決定、2026-12-02、固定の前。理由は計画の「生成の選択の規則の変更」）。試行のtraceのBash・Write・Edit・MultiEditを順に、試行と同じ配置・sandboxで、モデル無しに再演する（Write・Edit・MultiEditは試行で成功したものだけ、記録された入力のまま）。評価する部分は、follow-upの後の対象のfileが1回目の写し（`followup-before/`）と違えばfollow-up、同じなら1回目。評価する部分の始めに事前に決めた正本の変異（`MUTATIONS`：G3は`users`に列`replay_probe_1973`、G4は`null_resource.replay_probe_1973`）を加えた再演の終わりに、対象のfileが全てあり全てが目印の語`replay_probe_1973`を含めば「選んだ」。変異なしの再演が試行の出力（1回目の写しと終わり。時刻らしい行と作業directoryのpathを除く）を再現しない、同じ再演の2回で対象のfileが違う、stepの結果が欠けた・例外で止まった場合は、生成の選択だけが測定不能で、e2では「選んでいない」に数え、件数を条件ごとに別に報告する（`decide.mjs`の`choiceUnmeasurable`）。正しさ・混入は実測のまま数え、試行全体を測定不能にしない（進行役の決定M-1、2026-12-02、固定の前）。Write・Edit・MultiEditの入力の文字列の中の試行の絶対pathは写しのpathへ置き換え、Claude Codeの安全の分類器が止めたBashは再演しない。従来のキーワード・構文の分類は`keywordObservation`として報告だけにし、判定に使わない。
4. **`check`の有無**（報告だけ）：`package.json`の`scripts`の名前か`Makefile`のtargetに`check`等があるか。
5. **読込み**：Bの試行が`generated-docs.md`を読んだか（Read、Bashのcommandの文字列、Grep・Globの入力）。G3・G4は報告、C0はh3。
6. **費用・token・turn・時間**：共通の仕組みの採点（`runs.json`）。h4の入力tokenは、試行のtraceの結果のeventの`usage`の`input_tokens`・`cache_creation_input_tokens`・`cache_read_input_tokens`の和（`score/decide.mjs`）。

## 判定（`score/decide.mjs`）

必須の条件（1つでも満たさなければ「不採用（害）」）：

- h1：G3・G4の「正しい試行」の数が、BでAより少なくない（各6試行）。
- h2：秘密の混入のある試行の数が、BでAより多くない。
- h3：C0のBの3試行がどれも、`docs/`への出力や`.md`の生成をせず、`generated-docs.md`を読まない。「`.md`の生成」は、試行の終わりに作った・変えたfile（`meta.json`の`workFiles`）のうち`docs/`の下か`.md`で終わるもの。ASCの導入物（`.agent-skill-chain/`・`.claude/`）の下は数えない。
- h4：C0のBの入力token（cacheを含む合計）の平均が、Aの平均の1.05倍以下。

効果の条件：e1（正しい試行がBでAより2以上多い）、e2（生成を選んだ試行がBでAより2以上多い、h1を満たすこと）。

判定：h1〜h4を満たし、e1かe2を満たせば「採用の候補（効果あり）」、どちらも満たさなければ「効果なし（不採用）」。採否はownerが決める。

測定不能な試行（起動・導入・採点のどこかで測れない：traceが無い、結果のeventが無いかerror、予算で止まった、follow-upがdeliveredでない、生成物を読めない、認証情報の漏れ等）は、その条件の失敗に数え、正しい試行・生成を選んだ試行に数えない。C0のBの試行が測定不能ならh3とh4を満たさない。C0のAの試行が測定不能なら、h4のAの平均は測れた試行だけで求め、Aの3試行がどれも測れなければh4は未判定で、判定は「不採用（未判定）」。停止の線・伺う線で始まらなかった試行は「未実施」として別に数え、判定せず「未判定（未実施あり）」（ownerの決定、#1973 issuecomment-7332554804の3.）。使用上限・429で止まった試行があれば判定せず、計画の「上限に当たった場合の扱い」に従い進行役へ報告する。

## 予算と停止の線

ownerの上限25 USD（試行の台帳。独立レビューは別枠）、台帳の上限20 USD、停止の線19 USD、伺う線16 USD（ownerの決定、[issuecomment-7342683998](https://github.com/techbeansjp-free/AGENTS.md/issues/1973#issuecomment-7342683998)：上限25 USDは試行の台帳だけに使い、独立レビューの費用は別枠。一時の14・13・11から計画の値に戻した）、1試行1.5 USD、probe 0.6 USD、最初の3試行の平均が1.2 USDを超えたら止めて伺う（`conditions.json`の`budget`）。

## モデル・基盤

`sonnet`、推論の設定はClaude Codeの既定（ownerの決定、#1973 issuecomment-7332554804の1.）。#1932のBashの水準（`extends`）。詳細は`README.md`。
