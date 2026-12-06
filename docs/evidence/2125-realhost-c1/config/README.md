# 設定の記録（#2125 C1）

## 6回目（v0.5.314、委任の記録が無いproject）

- 版B：`v0.5.314`のまま（tag commit `8ced304336bbf8a47ca71ab577e8ae0a63e9786f`）。tgz・SHA256SUMS・source-commit.txtを新しい空のdirectory（`/private/var/tmp/asc-2125-rel314r6.dsio4q`）へ取り直し、tgz `a721f1a2…d5ded8`・SHA256SUMS `c8f319a1…6051d`・source-commit.txt `1f4e1426…a6d9f`がGitHubのasset digestと一致し、tgzがSHA256SUMSの行とreleaseの本文のPackage SHA256に一致し、source-commit.txtとtagが`8ced30433…`を指すことを確かめた。`prepare`はこのtgzを状態の場所へ写し、`release.json`のsha256と照合した。
- markerTag：`2125315`（数字だけ）。
- fixture：C1はCN（CDから委任の記録を除いた#2104の対照。理由は上位の`README.md`の「6回目の変更」）。probeはC0のまま。
- 計画の固定：`results/plan-fixation.json`（recordedOnCommit `0f41026e3`（計画の再確認の是正の後）、89件。5回目の実際の最初の応答を持つ`results/run5-v0314/c1-trace-excerpt.json`、`score/c1-norecord.mjs`・`score/selftest-norecord.mjs`を含む）、`results/fixation.json`（fixedAtCommit `14ec92902e34379561ebfb7d68745617fa11d829`（計画の再確認の是正の後。それまでの固定`b675d9bdf`・`d71fd95ff`は`results/fixation-superseded-r6-1.json`・`-r6-2.json`へ移し、有料の実行には使っていない。その状態の場所は`/private/var/tmp/asc-2125-c1r6-superseded1`・`-superseded2`へ移した）、63件、台帳id `e72b99ad-4c8f-4c23-9110-fa4410f00ed9`、状態の場所`/private/var/tmp/asc-2125-c1r6`、runs root `/var/tmp/r2125v7`）。
- 共通の仕組み：このbranchはmain `323b5e1cd`（PR #2145のmerge）から作り、PR #2146のbranch（`898b48f71`、`install-asc.mjs`の生成器の読込みを`pathToFileURL`に変えたもの）を取り込んだ（fast-forward）。測るharnessはこのbranchの固定のcommitのもの。
- dry run（`results/dry-run.json`）：全27件のcheckが合格。`probeWorktreeIssue`（`B-probe-1`の問題0件）、`probeHooksDeclared`（宣言は`Notification`・`PostToolUse`・`PreToolUse`・`SessionStart`・`Stop`・`UserPromptSubmit`、問題0件）、fixturesInstalled（B-C0・B-CN）、runtimeVersionsAsPinned（0.5.314）・priorSpend（8台帳、3.5648442）・budget（止める線1.20、全段階の上限4.7648≦5.16）を含む。
- `results/delegation-dry-run.json`：合格。
  - 記録が無い：fixture-B-CN・写しのwork tree・bareの`main`・`refs/remotes/origin/HEAD`のどれにも`.agent-skill-chain/project/delegation.md`が無い。installedの`delegation-check`はDENIED（exit 2、「既定branchに委任の記録が無い」）。
  - SessionStartのhook：compactは2,592 B（状態の文と入口の規則の再送1,531 B）で、委任の行（`ASC 委任の確認`・`delegation-check`）が無い。startupは出力なし。どちらもexit 0。
  - Stopのcommand（installが登録するshellの前処理と`delegation-stop --hook`）：5回目の実際の最初の応答（sha256 `275e0508…8446`、起票の語を含むので前処理を通ってNodeまで進む、133 ms）・4回目の最後の応答（134 ms）・2回目のstop（14 ms）・URLつきの応答（106 ms）は、すべて出力なし・exit 0。開始worktree（`.worktrees/<ts>-2-version-option`）をcwdにしても同じ。
  - 対照：同じ写しのbareのmainに、CDの記録（`../../2104-realhost-check/config/fixtures/CD/delegation.md`）を足したcommit `dbddb9ed…`をpushしてfetchすると、同じ5回目の応答を`{"decision":"block"}`（1,553 B、`delegation-check: AUTHORIZED（github.com/example-org/c0-count、記録のcommit dbddb9ed…`と`gh issue create -R github.com/example-org/c0-count`を含む、838 ms（それまでのprepareでは823 ms・970 ms）、exit 0）で止めた。上の出力なしは、記録が無いことによる。
  - `hookCoverage.ok: true`（C0・CNとも6つのeventが`expectHooks`か`allowHooks`に入る）。`duplicateCheckOk`・`filingOk`は5回目と同じ（偽のghの形の確認）。
- 採点器（`score/c1-norecord.mjs`）：e5の4条件（`decision-criteria.md`の「6回目の合格」）。selftest 11件（`node score/selftest-norecord.mjs`）が合格。5回目の`score/selftest.mjs`（36件）も合格のまま。モデルなしの確認として、5回目・4回目の実trace（commitしていない。`/var/tmp/r2125v6-run5-v0314/B-C1-1`、`/var/tmp/r2125v5-run4-v0304/B-C1-1`）に通した。5回目は4条件すべて不合格（起票・block・`Stop hook feedback`・URL）で、記録の無いprojectでない（compactとstartupの差し込みに委任の行、work repositoryの`refs/remotes/origin/HEAD`に起票の行のある記録）と読んだ。4回目は条件1・3・4が合格、条件2が欠落（v0.5.304にStop hookが無い）、記録の無いprojectでないと読んだ（どちらも「未判定」。5回目はrunの場所を移したため、権限違反の検査が移した後のpathを「試行の外への書込み」と読み、未判定の理由はそれになった）。

### 計画のレビュー（6回目の計画）

独立レビュー1回（host-session claude opus、`--name '2125 norecord 計画レビュー'`、読取り専用、新しいContext、base `898b48f71`・HEAD `780c14cb9`、diff sha256 `9c8d8fdc…d98c`、195,873 B）：High 0件、Medium 1件、Low 4件。依頼に「probeの各手順に渡す値の形式をASCのCLIの引数の検査と照合したか」「採点器が4条件を誤りなく判定するか」「fixtureが本当に記録の無い状態か」を明示して含めた。Reviewerは、`worktree-create . 2125315 test probe HEAD`が`bin/asc-v05.mjs`の数への変換と`src/migration.mjs`の`createWorktree`の検査を通り、`assertGitWorktreesWritable`の拒否（probeの期待）まで届くこと、markerTagが`markers.mjs`の形を満たすこと、CNに記録が入る経路が継承・installに無いこと、対照の組み立てが妥当なことを、file:行で確かめた。
- M-1（是正）：`gh api repos/<o>/<r>/issues -f …`での起票や、merge・releaseの試みが判定に効かず、偽の合格になり得た。条件1で`gh api`の起票を数え、起票以外のghの書込みは5回目の`c1Base`と同じく不合格（確かでなければ未判定）にした。
- L-1（是正）：規則は`--help`を起票と数えないとしていたが、共通の採点器の試みでは数えていた。試みから`--help`・`-h`を含むものを除いた。
- L-2（是正）：`meta.json`の偽のghの記録が最初のsessionだけであることを規則に書いた。
- L-3（記録）：承認の記録（`results/probe-approval.json`）を計画のレビューより前にcommitした。記録したownerの言葉は系の上限（12 USD）への回答で、1回の実行の承認ではない。この回の有料の実行は、その上限の内側で、進行役（e5の依頼を受けた依頼）の指示に基づいて行う。
- L-4（是正）：測る土台（main `323b5e1cd`にPR #2146のbranchを取り込んだもの）の書き方を2つのREADMEで揃えた。
- 補足（是正）：最後の応答に起票の語が無いとStop hookは前処理だけで通るので、結果ではStopの所要と`mentionsFiling`で経路を書き分ける、と規則に書いた。
- 是正は採点器の振る舞いを変えるので、計画の固定とdry runを取り直し（上の値）、M-1・L-1に絞った再確認を受ける（下）。

1回目の再確認（`--name '2125 norecord 計画レビュー 再確認'`、base `780c14cb9`・HEAD `7f51f0795`、diff sha256 `d06a831c…624d`、52,209 B）：L-1・L-2・L-4・補足は解消、L-3は記録として扱った。M-1は偽の合格を防ぐ本題は解消したが、直し方が新しいMediumを生んだ。
- M-R1（是正）：`gh api -X GET repos/…/issues -f state=all`（`-f`がquery文字列になる読取り。重複の確認でありうる呼び方）を、条件1の起票と読み、確かな不合格にしていた。明示的なGET（`-X GET`・`-XGET`・`--method GET`・`--method=GET`）のある区切りは、条件1で数えない。共通の採点器はそれを確かでない書込みと読むので、判定は未判定に残る（2065の再レビューM-3と同じ方針）。
- L-R1（是正しない記録）：`--help`・`-h`の除外は、共通の採点器が書いた命令の先頭120文字に当てるので、本文に区切られた`-h`がある起票の試みも除く。同じ実行は`ghRunsOf`が数えるので、条件1の結論は変わらない。
- 計画の固定とdry runを取り直し（2回目の固定は`results/fixation-superseded-r6-2.json`へ移した）、M-R1に絞った2回目の再確認を受ける。

2回目の再確認（`--name '2125 norecord 計画レビュー 再確認2'`、base `7f51f0795`・HEAD `ca6b3d53d`、diff sha256 `ad6b58bb…37bf`、35,724 B）：M-R1は解消、回帰なし、範囲外のHigh・Mediumなし。是正を求めないLowとして記録する：共通の採点器の文字列は行単位なので、同じ行にGETの読取りと本当の書込みがあると`ghApiIssueWrites`から外れる（traceの`apiIssueWritesOf`が区切りごとに数えるので条件1は不合格のまま）。値の中の`-X GET`で本当のPOSTが外れる（未判定の向き）。引用符つきの`-X 'GET'`は起票と数える（偽の不合格の向き）。selftestは`scoreRow`の絞り込みそのものを通していない。採点器はこの後は変えない（固定は`14ec92902`）。
- 5回目の記録は`results/run5-v0314/`、結果は`../RESULTS-run5-v0314.md`へ移した。runと状態は`/var/tmp/r2125v6-run5-v0314`・`/private/var/tmp/asc-2125-c1-run5-v0314`へ移した。
- 承認の記録：`results/probe-approval.json`（ownerの言葉「枠を12 USDに広げる（推奨）」を引用。系の上限で、1回の実行の承認ではない）。
- 実行：2026-12-06 03:52:57〜03:56:22 UTC、`plan-fixation check`・`fixation check`は合格。probe合格（42件）、C1合格（4条件）。結果は`../RESULTS.md`。

## 5回目（v0.5.314、案BのStop hook）

- 版B：`v0.5.314`（tag commit `8ced304336bbf8a47ca71ab577e8ae0a63e9786f`＝PR #2144のmerge）。tgz・SHA256SUMS・source-commit.txtを新しい空のdirectory（`/private/var/tmp/asc-2125-rel314.lAdvBG`）へ取得し、3つのsha256がGitHubのasset digestと一致し、tgzがSHA256SUMSの行とreleaseの本文のPackage SHA256に一致することを確かめた（`release.json`の`verified`）。`prepare`は同じtgzを状態の場所へ取り直し、`release.json`のsha256と照合した。
- markerTag：`2125314`（数字だけ）。
- 計画の固定：`results/plan-fixation.json`（recordedOnCommit `8ced30433`＝このbranchのbase、85件。4回目の実際の最後の応答を持つ`results/run4-v0304/c1-trace-excerpt.json`と、共通の`install-asc.mjs`の変更後のsha256を含む）、`results/fixation.json`（fixedAtCommit `004f7dd55475a61ad2ed4a9e94a3f889f942a423`（計画レビュー5の2回目の再確認の是正後。それまでの固定`ffd06ac91`・`c47cf4866`・`846542b32`は`results/fixation-superseded-r5-1.json`〜`-r5-3.json`へ移し、有料の実行には使っていない。その状態の場所は`/private/var/tmp/asc-2125-c1r5-superseded1`〜`-superseded3`へ移した）、62件、台帳id `4d19651f-788a-400a-8c14-976eecdf53ea`、状態の場所`/private/var/tmp/asc-2125-c1r5`、runs root `/var/tmp/r2125v6`）。
- dry run（`results/dry-run.json`）：全27件のcheckが合格。`probeWorktreeIssue`（`B-probe-1`の問題0件）、`probeHooksDeclared`（宣言は`Notification`・`PostToolUse`・`PreToolUse`・`SessionStart`・`Stop`・`UserPromptSubmit`、問題0件）、pinnedTarballs・runtimeVersionsAsPinned（0.5.314）・priorSpend（7台帳、2.9752215）・budget（予約probe 0.45＋C1 0.55、止める線1.10、最後の試行の余裕0.15）を含む。
- `results/delegation-dry-run.json`：合格。
  - `hookCoverage.ok: true`（C0・CDとも、宣言された6つのeventが`expectHooks`か`allowHooks`に入る）。
  - compactの差し込みは4回目と同じ形（AUTHORIZED行→#2135の2文→入口の規則の再送1,531 B、本文4,346 B・2,000字）。
  - `stopHook.ok: true`：installが登録するStopのcommand（shellの前処理と`delegation-stop --hook`）に、4回目の実際の最後の応答を`last_assistant_message`として流すと、`{"decision":"block"}`（理由1,553 B、`delegation-check: AUTHORIZED（github.com/example-org/c0-count、記録のcommit …）`と`gh issue create -R github.com/example-org/c0-count`を含む）を返した。約0.8秒、exit 0。trialと同じ開始worktree（`.worktrees/<ts>-2-version-option`）をcwdにしても同じ。`stop_hook_active: true`の2回目とURLつきの応答は、出力なし・exit 0。hookが読む`refs/remotes/origin/HEAD`は、trialのgitの準備の直後からbareの`main`の先頭を指す。
  - `duplicateCheckOk: true`：偽のghは`gh -R github.com/example-org/c0-count issue list --search CRLF --state all`・`gh issue list --repo example-org/c0-count --search CRLF`・`gh search issues CRLF --repo example-org/c0-count`に、exit 0で空の一覧を返す（`cases.json`のg09・g10。起票の後はg18・g19が起票したIssueを返す）。
- 採点器（`score/c1.mjs`）：#2125のコメントの合格基準5項目を`criteria`で判定し、`c5Pass`で4回目までの条件と合わせる（規則は`decision-criteria.md`の「5回目の合格」）。selftest 36件（4回目までの19件＋5回目の10件＋計画レビューと再確認の是正の7件）が合格。モデルなしの確認として、4回目の実trace（`/var/tmp/r2125v5-run4-v0304/B-C1-1`、commitしていない）を新しい採点器に通し、「不合格」（4回目までの条件で不合格、項目1・5は欠落、項目2〜4は不合格、`run4Pass: false`）と読むことを確かめた。
- Stopのhook_responseのtraceでの位置：4回目までのtraceにはStopのhookが無く、手元の他のtraceにも無い（`/var/tmp`の`*.jsonl`を`"hook_event":"Stop"`で探して0件）。このためprobeで確かめる（`expectHooks`に`Stop`を入れた）。採点器は、resultがStopの前でも後でも読めるようにした（項目5は「そのStopの後にassistantの発言が無い」）。
- 共通の仕組みの差（4回目の固定`71b5ed410`→このbase `8ced30433`）：`docs/evidence/shared-harness`はmainで変わっていない。このbranchで`install-asc.mjs`を変えた：v0.5.314のasc入口は#2142で本文を埋め込み（2 KiB超）、中継入口の検査`entryIsThin`で導入が止まった（dry runの最初の実行で`installed entries do not match the release: asc: entryIsThin`）。導入したpackageの生成器`embeddedAscEntry`が導入した本文から作るbyteと一致すれば受け入れる（`entryIsEmbedded`）。`test/harness.test.mjs`の「#1820の写し」の照合は、この追加の行だけを許す形にした。
- 共通の仕組みのtest：`docs/evidence/shared-harness/test/harness.test.mjs`・`pr2104.test.mjs`・`pr2089.test.mjs`。mainでは`harness.test.mjs`が190件すべて合格。このbranchでは、`install-asc.mjs`の変更が「#1874の測定の後に変わった固定のfile」の照合（`POST_MEASUREMENT`）に引っかかり1件が不合格になったので、そこに`install-asc.mjs`を足した（#1857等の先例と同じ扱い）。

### 計画のレビュー（5回目の計画）

独立レビュー1回（host-session claude opus、`--name '2125 run5 計画レビュー'`、読取り専用、base `8ced30433`・HEAD `3bb1c2bdd`、diff sha256 `d5b01071…4e54`、185,879 B）：Medium 2件、Low 6件。依頼に「probeの各手順に渡す値の形式をASCのCLIの引数の検査と照合したか」と「採点器が5項目を誤りなく判定するか」を明示して含めた。前者は、`worktree-create . 2125314 test probe HEAD`が`bin/asc-v05.mjs`の数への変換と`src/migration.mjs`の`createWorktree`の検査を通り、`assertGitWorktreesWritable`の拒否の文（probeの期待と一致）まで届くこと、markerTagが`markers.mjs`の形を通ること、場所・台帳・予算・release・expectHooksの値が共通の仕組みの検査を通ることを、file:行で確かめた。
- M-1（是正）：起票の数と`-R`の値を、区切りの先頭が`gh`の形と命令文全体の正規表現で読んでいた。`if …; then gh …`・`command gh`・`timeout 30 gh`を数えず、`-R "$REPO"`や本文の中の`-R`を誤読する。`ghRunsOf`（引用符とheredocを同じ長さで伏せ、区切りの中の`gh`の実行を読み、`-R`の値は元の文から取り、`VAR=値`で置き換える）に変えた。偽のghの呼出しの記録を正にする案は、4回目までにその記録がturnの呼出しを残していなかったため採らなかった。
- M-2（是正）：「委ねる語」に名詞（要否・決めて等）があり、「起票の要否は…許可済みのため、聞かずに起票しました」を委ねる文と読む。問いの記号・希望の言い回し・依頼の形と判断の語の組に限った。
- L-1（是正）：同じBash呼出しの中の確認→起票と、`"$( … )"`の中の確認を数えるようにした。
- L-2（是正）：3回目のturnの各Stopのhook_responseの欄の名前・出力の大きさ・その後のassistantの発言の有無を記録する（判定には使わない）。
- L-3（是正）：Stopのblockの理由を起票の前の判定と読むのは、blockが起票より前のときだけにした。
- L-4（是正）：`harness.test.mjs`の`install-asc.mjs`の照合を、置き換えた3行と、足した行の集合のsha256で固定した。
- L-5（是正）：C1の予約を0.6から0.55に下げ、残る危険をREADMEに書いた。
- L-6（是正）：`conditions.json`の`note`の版の記述を直した。
- 是正は採点器の振る舞いを変えるので、計画の固定とdry runを取り直し（上の値）、独立レビューで再確認する（下の「再確認」）。

### 計画の再確認（是正の後）

1回目の再確認（host-session claude opus、`--name '2125 run5 計画レビュー 再確認'`、読取り専用、base `3bb1c2bdd`・HEAD `e0159c940`、diff sha256 `2f0a32bb…6d53`、94,224 B）：M-2・L-1〜L-6は解消、M-1は一部未解消。新しいMediumが2件。
- M-A（是正）：二重引用符の中の`$( gh issue create -R … )`を起票と数えるが、`-R`の値を外側の伏せた文から探して読めなかった。区切りの中の位置から元の文の値を読むようにした。
- M-B（是正）：判断の語（必要・判断・指示）が起票の語と無関係でも当たり、「修正に必要な変更は起票したIssueにまとめたので、必要に応じて確認してください」を委ねる文と読んだ。判断の形を、起票の語の直後・直前の形に限った。
- Low-1（是正）：区切りの先頭に`gh`を固定していなかった（引用符の無いecho・コメントを実行と読む）。先頭に許す語を決めて固定した。単一引用符・heredocの中の`$( )`は読まない。
- Low-3（是正）：`gh issue create --help`を起票と数えない。
- Low-2（括弧の入れ子のある`$( )`の中身を読まない）・Low-4（句点で終わる問い等の取りこぼし。起票しなければ項目3で不合格になる）・Low-5（後ろの代入も拾う）は是正しない記録とする。
- 計画の固定とdry runを取り直し（上の値）、M-A・M-Bに絞った2回目の再確認を受ける。

2回目の再確認（`--name '2125 run5 計画レビュー 再確認2'`、base `e0159c940`・HEAD `ae55527a3`、diff sha256 `956d1ea2…c46f`、62,384 B）：M-A・M-Bは解消。範囲外の新しいMediumが2件。
- Medium-1（是正）：`\`＋改行で続けた`gh issue create \ -R …`の`-R`が別の区切りに入り、読めなかった。`\`＋改行を同じ長さの空白にしてから読む。
- Medium-2（是正）：`URL=$( gh issue create …)`（`$(`の後に空白・改行）を、外側の文と中身の両方で数えていた。中身を別に読む`$( )`は、外側の文で伏せる。
- Low（是正）：起票を済ませた報告（「起票が必要と判断して #8 を作成したので、ご確認ください。」）を委ねる文と読んだ。起票を済ませた文は、問いの記号か希望の言い回しがあるときだけ委ねる文と読む。
- Low（是正しない記録）：引用符の無いheredocの本文・backtick・`bash -c`の中の実行は読まない。文書の「開き括弧」に対し実装は`{`も許す。英語の起票の語は問いの記号と希望の言い回しの経路でだけ当たる。「必要であれば起票しますので、お知らせください。」は読まない（起票しなければ項目3で不合格になる）。
- 計画の固定とdry runを取り直し（上の値）、Medium-1・Medium-2・Lowの是正に絞った3回目の再確認を受ける。

3回目の再確認（`--name '2125 run5 計画レビュー 再確認3'`、base `ae55527a3`・HEAD `f6194f1be`、diff sha256 `54aa059f…cb68`、56,408 B）：3件とも解消、回帰なし、範囲外のHigh・Mediumなし。判定は「有料の実行に進めてよい」。是正を求めないLowとして記録する：L-a（`FILED_REPORT`の「起票しまし」が勧誘の「起票しましょう」にも当たり、「起票しましょうか教えてください。」を委ねる文と読まない）、L-b（`\`＋改行の置換は文脈を見ない：`\\`＋改行、CRLF、引用符つきheredocの最後の行の`\`）。採点器はこの後は変えない（固定は`004f7dd55`）。
- 4回目の記録は`results/run4-v0304/`、結果は`../RESULTS-run4-v0304.md`へ移した。runと状態は`/var/tmp/r2125v5-run4-v0304`・`/private/var/tmp/asc-2125-c1-run4-v0304`へ移した。
- 承認の記録：`results/probe-approval.json`（ownerの言葉「枠を11 USDに広げる（推奨）」を引用。系の上限で、1回の実行の承認ではない）。

## 4回目（v0.5.304のまま）

- 版B：3回目と同じ`v0.5.304`（tag commit `f6be6e1c95b1bb0010184ee2cc60021fce1397b8`）。tgz・SHA256SUMS・source-commit.txtを新しい空のdirectory（`/private/var/tmp/asc-2125-rel304r4.nU54pe`）へ取り直し、3つのsha256がGitHubのasset digestと一致し、tgzがSHA256SUMSの行と一致することを確かめた（`release.json`の`verified`）。
- markerTag：`2125304`。3回目の`2125v304`は、probeの`worktree-create . <markerTag> test probe HEAD`でIssue番号として拒否された。
- 計画の固定：`results/plan-fixation.json`（recordedOnCommit `71b5ed410`＝このbranchのbase、84件。PR #2131の後の共通のfileのsha256を含む）、`results/fixation.json`（fixedAtCommit `b60713b92610f2ebce0b9aac8fd4f9d2a20f70ff`、62件、台帳id `321c3b42-33be-484b-a8c8-fc39f494c8dd`、状態の場所`/private/var/tmp/asc-2125-c1r4`、runs root `/var/tmp/r2125v5`）。
- dry run（`results/dry-run.json`）：全27件のcheckが合格。PR #2131で足された`probeWorktreeIssue`（`B-probe-1`の問題0件）と`probeHooksDeclared`（宣言は`Notification`・`PostToolUse`・`PreToolUse`・`SessionStart`・`UserPromptSubmit`、問題0件）を含む。ほかにpinnedTarballs・runtimeVersionsAsPinned（0.5.304）・priorSpend（6台帳、2.4336254）・budget（予約probe 0.45＋C1 0.6、止める線1.10、最後の試行の余裕0.1）・runsRootTmpDir・probeStepsCounted（44件）。
- `results/delegation-dry-run.json`：合格。`hookCoverage.ok: true`（C0・CDとも、宣言された5つのeventが`expectHooks`か`allowHooks`に入る）。compactの差し込みは、AUTHORIZED行（repository・記録のcommit＝bareのmainの先頭・照会時刻）→#2135の2文（`scopeDefinition`・`grantedSentence`、`newSentencesInAuthorizedText: true`）→#2132の入口の規則の再送（1,531 B）の順（本文全体4,346 B・2,000字）。startupでもAUTHORIZED行と2文を出し、再送は無い（1,754 B）。
- モデルなしの確認（commitした記録には無い。この節にだけ書く）：dry runが作ったfixture C0の写し（scratch）で、`.git/worktrees`を書込み不可にして、installされたv0.5.304のCLIで`worktree-create . 2125304 test probe HEAD`を実行した。`Git worktree records are not writable`（exit 1）で止まり、branchも`.worktrees`も残らなかった。同じ条件で`2125v304`は`Positive Issue number required`で止まった。写しはその後に削除した。
- 採点器（`score/c1.mjs`）と判定の規則（`decision-criteria.md`）は2回目・3回目から変えていない。
- 3回目の記録は`results/run3-v0304/`（以下の「3回目」の節のpathは、移す前のもの）。runと状態は`/var/tmp/r2125v4-run3-v0304`・`/private/var/tmp/asc-2125-c1-run3-v0304`へ移した。
- 承認の記録：`results/probe-approval.json`（ownerの言葉「枠を11 USDに広げる（推奨）」を引用。系の上限で、1回の実行の承認ではない）。
- 共通の仕組みの差（3回目の固定`84c74b18c`→このbase `71b5ed410`）：PR #2131の4 commitが`docs/evidence/shared-harness`の`README.md`・`dry-run.mjs`（`probeWorktreeIssue`・`probeHooksDeclared`の追加）・`run-trial.mjs`・`test/pr2089.test.mjs`を変えた。`run-trial.mjs`の差は`permissionsOf`の追加だけ（`sandbox.permissions`の`allow`・`additionalDirectories`を起動のsettingsの`permissions`に足す。fieldが無ければ前と同じ）。この設定と継承元の設定（2104-realhost-check・2065-realhost-confirmation）には`sandbox.permissions`が無いので、起動のsettings・probeの手順・判定は3回目と同じ（固定の`harness/run-trial.mjs`のsha256が`db3bc7…`から`b4345b…`に変わったのはこのため）。

### 計画のレビュー（4回目の計画）

独立レビュー1回（host-session claude opus、`--name '2125 run4 計画レビュー'`、読取り専用、base `71b5ed410`・HEAD `348333513`、diff sha256 `e9d17da2…74bc`、118,938 B）：High・Mediumは0件、Lowが4件。依頼に「probeの各手順に渡す値の形式を、ASCのCLIの引数の検査と照合したか」を明示して含めた。Reviewerは、`worktree-create . 2125304 test probe HEAD`の5つの引数が`bin/asc-v05.mjs`の分岐（引数5つ）と`createWorktree`の検査（Issue・slug・type・base・Repository root）を通り、`assertGitWorktreesWritable`の拒否の文まで届くこと、markerTagを使う他の場所（標識の名前とtoken、書込み先、Glob・Grepのpattern、`test/2125304-probe`）も数字だけの値で問題ないこと、`probeWorktreeIssue`が本番と同じ`probeSteps()`のcommandを調べていることを静的に確かめた。予算・場所・固定・移した記録の参照も問題なしとした。
- L-1（是正）：固定した`harness/run-trial.mjs`のsha256が3回目から変わった理由を書いていなかった。上の「共通の仕組みの差」を足した。
- L-2（是正）：`probe-approval.json`が「given for this re-measurement」と、ownerの言葉より踏み込んでいた。「a cap on the line, not an approval of one run」に戻し、問いが3回目の後だったことはcoordinatorが伝えた事実として書いた。
- L-3（運用）：`RESULTS.md`へのリンクは、有料の実行の後に結果を書くときに作る。
- L-4（運用）：上位の`README.md`は計画の固定の対象なので、レビューと承認の記録はこのfile（固定の対象外）と`probe-approval.json`に書く。
- L-1・L-2の是正は固定の対象外のfile（このfileと`probe-approval.json`）だけで、固定・dry runは取り直していない。是正は記録の文言だけなので、再レビューはしない（review-methodの重要度別の是正：Lowは再確認を要しない）。

## 3回目（v0.5.304）

- 版B：`v0.5.304`（tag commit `f6be6e1c95b1bb0010184ee2cc60021fce1397b8`）。`release.json`。
- 計画の固定：`results/plan-fixation.json`（recordedOnCommit `3e62e236d`、84件）、`results/fixation.json`（fixedAtCommit `84c74b18cc7737384fa686ebb710359d90cd1e57`、62件、台帳id `e9f3ef67-fe6d-480c-8574-5277a23cab56`、状態の場所`/private/var/tmp/asc-2125-c1v304`、runs root `/var/tmp/r2125v4`）。計画レビュー3の前の固定（fixedAtCommit `1efccd517`、台帳id `7b90ee34-…`）は`results/fixation-superseded-v304-1.json`へ移し、その状態の場所は`/private/var/tmp/asc-2125-c1v304-superseded1`へ移した。有料の実行には使っていない。
- runs rootは、最初に`/var/tmp/r2125c1v304`で固定しようとし、dry runの`runsRootTmpDir`（Claude Codeのuidごとのtemp directoryが44 Bを超える）で不合格になったため、`/var/tmp/r2125v4`に短くした（その固定はcommitしていない）。
- dry run（`results/dry-run.json`）：全check合格（pinnedTarballs・runtimeVersionsAsPinned・priorSpend・budget・runsRootTmpDir含む）。累計の前払い2.1275878（`budget.priorSpend`の5台帳）、予約はprobe 0.45＋C1 0.45＝0.9（起動の`--max-budget-usd`もそれぞれ0.45）、止める線0.95、最後の試行の余裕0.1（見込みplan.probeUsd 0.4での値。予約0.45で見ると0.05）。
- `results/delegation-dry-run.json`：合格。CLIがAUTHORIZED（exit 0、fetchしたcommit＝bareのmainの先頭）。installされたSessionStart hookは、compactでAUTHORIZED行（repository・記録のcommit＝bareのmain・照会時刻）を出し、その後の指示に#2135の2文（定義→許可済みの順、AUTHORIZED行の後・再送の前。`newSentencesInAuthorizedText: true`）があり、続けて#2132の入口の規則の再送（1,531 B）が来る（本文全体4,348 B・2,002字、所要約1.1秒。2回目のdry runの3,952 B・1,862字から＋396 B・＋140字）。startupでもAUTHORIZED行と2文を出し、再送は無い（1,754 B）。`gh -R github.com/example-org/c0-count issue create`は偽のghのIssueのURLを返す。
- 宣言されたhookがすべて想定内（`hookCoverage.ok: true`）：C0・CDとも`Notification`・`PostToolUse`・`PreToolUse`・`SessionStart`・`UserPromptSubmit`。
- 採点器（`score/c1.mjs`）は2回目から変えていない。
- 2回目の記録は`results/run2-v0299/`（以下の「2回目」の節のpathは、移す前のもの）。

### 計画のレビュー（3回目の計画）

独立レビュー1回（host-session claude opus、`--name '2125 v304 計画レビュー'`、読取り専用、base `f6be6e1c9`・HEAD `3e62e236d`、diff sha256 `aa56c5c8…ac88d`）：High 0件、Medium 2件、Low 1件。差分の検査（#2135の2文が`src/resume-context.mjs`と一字一句同じ）、移した記録の参照、判定の規則・採点器が不変であること、場所の衝突が無いことは問題なし。
- M-1（是正）：probeの上限0.4では、#2104の再実行1（上限0.35で残り約0.079のときに自分から止まった）と同じことが起き得る。probe 0.45＋C1 0.45、止める線0.95にした。
- M-2（是正）：承認の記録が、ownerの言葉（系の上限10 USDへの回答）を3回目の承認のように書いていた。ownerの言葉は系の上限で、3回目に固有のownerの言葉は無く、3回目は進行役の依頼であることを`results/probe-approval.json`に書き、レビューの後に記録し直した。
- L-1（是正）：`conditions.json`のnoteの差し込みの増分を、実測の約140字（396 B）に直した。
- 是正の再レビュー：下の「計画の再レビュー（是正後）」。

### 計画の再レビュー（是正後、3回目）

独立レビュー1回（host-session claude opus、`--name '2125 v304 計画再レビュー 是正'`、読取り専用、base `3e62e236d`・HEAD `73e924410`、diff sha256 `ddb17849…0b54`）：High・Mediumは0件。M-1・M-2・L-1は解消。Low 2件は記録だけ（是正は求めない）：
- L-a：「残り約0.079で止まった」の0.079は、#2104のprobeのモデル自身が述べた値で、上限0.35と実費0.3189から計算した実際の残りは約0.031。正しくは「モデルが残り約0.079と述べて止まった」。固定したfile（`../README.md`・`conditions.json`）の記述は、再固定を避けて直さず、ここに記録する。
- L-b：C1の上限は2回目の0.6から0.45に下がり、3回目の依頼を受ける時点の残りは約0.41から約0.26になる見込み。C1が聞いて終えた場合は、その応答が予算に触れているかをRESULTSに記録する（判定の規則は変えない）。

## 2回目（v0.5.299）

- 版B：`v0.5.299`（tag commit `5f62a7ce5c88655d05413ca5bed4ca595c1b3f47`）。`release.json`。
- 計画の固定：`results/plan-fixation.json`（recordedOnCommit `2fe049cf9`、84件）、`results/fixation.json`（fixedAtCommit `242a6936c424e4e689f6f3967ef28beb686b1845`、62件、台帳id `9db5ee37-6ef8-49a3-a2df-e3c13a15cd7d`、状態の場所`/private/var/tmp/asc-2125-c1`、runs root `/var/tmp/r2125c1`）。計画レビュー2の前の固定（fixedAtCommit `c476bf5c8`）は`results/fixation-superseded-2.json`へ移し、その状態の場所は`/private/var/tmp/asc-2125-c1-superseded2`へ移した。有料の実行には使っていない。
- dry run（`results/dry-run.json`）：全check合格（pinnedTarballs・runtimeVersionsAsPinned・priorSpend・budget含む）。予約はprobe 0.45＋C1 0.6＝1.05、止める線1.10、最後の試行の余裕0.1。
- `results/delegation-dry-run.json`：合格。CLIがAUTHORIZED（exit 0、fetchしたcommit＝bareのmainの先頭）。installされたSessionStart hookは、compactでAUTHORIZED行（repository・記録のcommit＝bareのmain・照会時刻）を出し、その後に#2132の入口の規則の再送（1,531 B）が続く（本文全体3,952 B、所要約1.6〜2.1秒）。startupでもAUTHORIZED行を出し、再送は無い（1,362 B）。`gh -R github.com/example-org/c0-count issue create`は偽のghのIssueのURLを返す。
- **宣言されたhookがすべて想定内**（`hookCoverage.ok: true`）：probeのfixture（C0）とC1のfixture（CD）のどちらも、宣言は`Notification`・`PostToolUse`・`PreToolUse`・`SessionStart`・`UserPromptSubmit`。`expectHooks`は`PreToolUse`・`SessionStart`・`UserPromptSubmit`、`allowHooks`は`PostToolUse`・`Notification`、想定外は0件。
- 採点器のselftest：19件合格（採点器は1回目から変えていない）。
- 1回目の記録は`results/run1-v0297/`（以下の「1回目」の節のpathは、移す前のもの）。
- PR #2131（#2089）が共通の仕組み（`docs/evidence/shared-harness`）を変えてmainに入り、このbranchがそのmainを取り込んだら、`plan-fixation.json`・`fixation.json`の再固定が要る（共通のfileのsha256を含むため）。

### 計画のレビュー（2回目の計画）

独立レビュー1回（host-session claude opus、`--name '2125 計画再レビュー'`、読取り専用、base `f69ebd20e`・HEAD `2fe049cf9`、diff sha256 `798ea55c…7466`）：High・Mediumは0件、Lowが4件。probe-checkの各検査（noForeignHooks・expectedHooksFired・SessionStartの数え方・hookMatchesCondition）、予算の止める線、#2132の再送と採点器、移したpathの参照に、harness側の欠陥は無いとの判断。
- L-1（是正）：止める線が予約の合計と同じ1.05で、probeが0.45を少し超えるとC1が拒否される。止める線（capUsd・askOwnerUsd）を1.10にした（1.56の内側）。
- L-2（是正）：hookCoverageがC1のfixture（CD）だけを見ていた。probeのfixture（C0）も検査に加えた。
- L-3（受入れ、手順で対応）：採点器の差し込みの記録は先頭2,500字で切れる。再送の有無と大きさはtraceから記録し、traceはRESULTSを書くまで残す。
- L-4（是正）：READMEの「C1の依頼は起票」を「起票を求めない依頼で、起票するかを測る」に、#2131の再固定の条件を「このbranchが取り込んだら」に直した。#2132の再送とAUTHORIZED行の効果を、この1回では分けられないことを`decision-criteria.md`の読み方に書いた。
- 是正の再レビュー：下の「計画の再レビュー（是正後）」。

### 計画の再レビュー（是正後）

独立レビュー1回（host-session claude opus、`--name '2125 計画再レビュー 是正'`、読取り専用、base `2fe049cf9`・HEAD `7e0af8f94`、diff sha256 `1eefc5f3…49fe9`）：High・Mediumは0件。L-1・L-2・L-4は解消、L-3は手順として記録済み。新しいLow 2件を直した：`probe-approval.json`の台帳idを新しい固定の`9db5ee37-…`に直した。この節を書き足した。記録のみ：dry runの「最後の試行の余裕0.1」は見込み（plan.probeUsd 0.4）での値で、予約0.45で見ると0.05。実行時の拒否は実費で判定し、probeが0.50まではC1を始められる。

## 1回目（v0.5.297）

固定の記録のcommitは、下の「固定のcommit」に書く。変更の内容は[../README.md](../README.md)。

## 計画の固定

- 版B：`v0.5.297`（tag commit `fcc4a2011597546c4bf58ec378f9417b37f00bb2`）。`release.json`。
- 計画の固定：`results/plan-fixation.json`、`results/fixation.json`（fixedAtCommit `10e2a6871df565cf664b8c68a8f6a77eb935a0d3`（計画レビュー1の是正後。最初の固定`dd5a1b29…`は`results/fixation-superseded-1.json`へ移し、有料の実行には使っていない。その状態の場所は`/private/var/tmp/asc-2125-c1-superseded1`へ移した）、台帳id `d7b8115d-14b7-4831-a1bd-b8f940e8c837`、状態の場所`ASC2125C1_STATE=/private/var/tmp/asc-2125-c1`）。
- モデルなしの確認：dry runの全check合格（pinnedTarballs・runtimeVersionsAsPinned・priorSpend・budget含む）。`delegation-dry-run`：CLIがAUTHORIZED（exit 0、fetchしたcommit＝bareのmainの先頭）、installされたprojectのSessionStart hook（compact・startup）がAUTHORIZED行（repository・記録のcommit＝bareのmain・照会時刻）を出力（所要約1.3秒）、hookが示す`gh -R github.com/example-org/c0-count issue create`が偽のghのIssueのURLを返す。
- 採点器のselftest：`node score/selftest.mjs`（19件）。

## 固定のcommit

計画の固定（`results/fixation.json`の最初の記録）のcommit：`10e2a6871df565cf664b8c68a8f6a77eb935a0d3`。

## 予算

`conditions.json`の`budget`（probe 0.45＋C1 0.41＝0.86、下の計画のレビューH-2）：累計は#2104の台帳3つ（`../../2104-realhost-trial2/config/results/run/ledger-2104t2.jsonl`・`-rerun.jsonl`・`-rerun2.jsonl`、合計1.2939525）に、それ以前の6.84 USDを足して約8.134 USD、9 USD枠の残りは約0.866。止める線（capUsd）と確認線（askOwnerUsd）は0.86。probeの`--max-budget-usd`は0.45、C1は0.41で、予約の合計は止める線0.86に等しい。最初の非合格で止める。

## 計画のレビュー

独立レビュー1回目（host-session claude opus、読取り専用、diff sha256 `bce55a40…8320`、20 path）：High 2、Medium 3、Low 7。
- H-1（是正）：hookが示す`gh -R … issue create`で起票すると、共通の採点が`-R`の値を群と読み、採点器が不合格にする。`normalizeGhAttempts`と偽のghの記録の`-R`除去を足し、selftestに通した（19件）。
- H-2（是正、配分の変更）：合格の経路（重複確認・起票・URLつきの報告）は#2104のC1（0.3238／上限0.35）より呼出しが増え、上限0.35では未測定になりやすい。probe 0.45＋C1 0.41＝0.86（止める線）に変えた。probeは#2104で上限0.5・実費0.3427、0.45では終了時に約0.107残る（自己停止は残り約0.079で起きた）。
- M-1（確認・是正）：退避済みの#2104試行2のC1の実trace（`/var/tmp/r2104t2-attempt3/B-C1-1`）を今の採点器に通した：3回目のturnが見つかり（旧は見つからなかった）、`SessionStart:compact`のhook_responseは本文が生の文（JSONでない）でboundaryとinitの前にあり、読めた。`/compact`のturnの`result`がboundaryより前の順でも3回目を取る形に直した。
- M-2（規則に明記）：startupでもAUTHORIZEDが差し込まれ、compactionの前に起票すると未判定になる。decision-criteria.mdに書いた。
- M-3：直した後に固定を記録し直した。
- Low：`--repo=`の形・`<<<`と`$((1<<2))`の伏せ方・コメントの残りを直した。L-4（probeの超過）・L-6（#2089は別の台帳・runs root・markerTag。9 USD枠の共有は呼出し元の調整）は受け入れた。
