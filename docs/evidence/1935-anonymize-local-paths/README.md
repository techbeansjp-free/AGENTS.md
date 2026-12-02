<!-- evidence-summary: commit済みの手元のpath・Gitのauthor・session idの匿名化の調査と置換の記録。評価の記録ではない（固定のため残したfileと理由を含む） -->
# commit済みの記録の伏字（#1935）

開発時の記録であり、配布対象に含めない。通常のASC実行時に読み込ませない。

[Issue #1935](https://github.com/techbeansjp-free/AGENTS.md/issues/1935)の結果である。mainのtree（`08584d5c`、`git ls-files`の全text file）を走査し、ownerの手元の環境を特定できる値を置き換え字にした。置き換えは文字列の置換だけで、記録の内容（どの場所・どの作業場所・どの別sessionか）は変えていない。JSON・JSONLのfileは置き換えの後にparseできることを確かめた。

## 置き換え字

| 置き換え字 | 元の値の種類 |
| --- | --- |
| `<repo>` | ownerのhomeの下のrepositoryの絶対path（main checkout）。worktreeは`<repo>/.worktrees/<名前>`のまま区別できる |
| `<home>` | ownerのhome directory（例：`<home>/.local/share/mise/…`） |
| `<scratchpad>` | Claude Codeのsessionの作業領域（homeのpathを含む） |
| `<owner-git-author>` | ownerのGitのauthorの名前（とemail） |
| `<owner>` | 「同一GitHub actor（…）」と書かれたownerの名前（元の値はGitのauthorの名前と同じ値で、GitHubのaccount名ではない。`docs/reviews/221_…`の1箇所） |
| `<user> <user>` | `ls -l`の出力の所有者・groupの名前 |
| `<session-<Issue>-<役割>>` | ownerのHostで動いた独立レビュー等のsession id。同じidは同じ置き換え字（例：1876のr2.mdとr2-remediation.mdは`<session-1876-r2>`）、違うidは別の置き換え字 |

置き換え字は、このPRで置き換えたfileの中だけの意味である。既存の記録にも同じ字面の`<repo>`（例：`docs/evidence/1814-skill-invocation/results/refusals.txt`）・`<user>`（例：`docs/evidence/1891-graphic-eval/review/probe-check-review.md`の`/Users/<user>`）・`<home>`（harnessが`os.homedir()`を置き換えたmacOSのhome。例：`docs/evidence/1844-rule-read-bash/config/sandbox-check.json`）・`<scratchpad>`（#1890で置き換えたもの）・`<owner>`（`skills/asc/SKILL.md`のCLIの引数の記法）があり、file間で同じ値を指すとは限らない。

## 走査の型と扱い

| 型 | 見つかったfile | 伏字にした | そのまま残した |
| --- | --- | --- | --- |
| account名を含むhomeの絶対path（`/home/<name>/…`） | 35 | 28 | 7（下の「固定のため残したfile」6、「意味のため残したfile」1） |
| account名を含むsessionの作業領域（`/tmp/claude-<uid>/-home-<name>-…`） | 1 | 1 | 0 |
| Gitのauthorの名前・email、`ls -l`の所有者の名前 | 15 | 15 | 0 |
| 人の書いた記録（Markdown）の中のsession id | 21 id・18 file | 21 id（18 file）と、同じidを持つ`docs/evidence/1644-host-session-root/observations.json`の1件 | 0（UUIDの形でない先頭8字の短縮形は残した。下の「対象外として残したもの」） |
| 機械で取った記録（trace・measurements・JSON）の中のsession id | 313 file（`session`・`thread`の語の直後のUUID）。UUIDの形の値を含むMarkdown以外のfileは559（session id以外のidを含む上限） | 0（上の1件を除く） | すべて（下の「対象外として残したもの」） |
| `/Users/<name>`・`-Users-<name>`・Claude Codeのscratchpad（`/private/tmp/claude-<uid>/<project>/<session>`） | 0（試験の合成の値`/Users/someone`等を除く） | — | — |
| `/private/tmp`・`/private/var`・`/var/tmp`・`/var/folders`の下のpath | 129（このdirectoryを除く。内訳は下の「対象外として残したもの」） | 0（homeの名前を含む1件は上の作業領域の行） | すべて。account名・session idを含まない（下の「対象外として残したもの」） |

伏字にした58 fileは、このPRの差分（`git diff --name-only`。この`docs/evidence/1935-anonymize-local-paths/`を除く）で、型ごとの内訳は次のとおり（1 fileが複数の型に当たる場合がある）。

<details><summary>homeの絶対path（28 file）</summary>

- `docs/evidence/1509-review-repetition/node-harness-verification.json`
- `docs/evidence/1509-review-repetition/startup-failures/authorization-initial.prompt.txt`
- `docs/evidence/1509-review-repetition/startup-failures/readonly-home/authorization-initial.prompt.txt`
- `docs/evidence/1509-review-repetition/startup-failures/withdrawn-home-override/authorization-initial.prompt.txt`
- `docs/evidence/1509-review-repetition/traces/authorization-after.jsonl`
- `docs/evidence/1509-review-repetition/traces/authorization-after.prompt.txt`
- `docs/evidence/1509-review-repetition/traces/authorization-initial.jsonl`
- `docs/evidence/1509-review-repetition/traces/authorization-initial.prompt.txt`
- `docs/evidence/1509-review-repetition/traces/failed-save-after.jsonl`
- `docs/evidence/1509-review-repetition/traces/failed-save-after.prompt.txt`
- `docs/evidence/1509-review-repetition/traces/failed-save-initial.jsonl`
- `docs/evidence/1509-review-repetition/traces/failed-save-initial.prompt.txt`
- `docs/evidence/1509-review-repetition/traces/private-helper-after.jsonl`
- `docs/evidence/1509-review-repetition/traces/private-helper-after.prompt.txt`
- `docs/evidence/1509-review-repetition/traces/private-helper-initial.jsonl`
- `docs/evidence/1509-review-repetition/traces/private-helper-initial.prompt.txt`
- `docs/evidence/1541-unicode-distribution/quality-output.txt`
- `docs/evidence/1642-host-skill-sync/isolation.json`
- `docs/evidence/1644-host-session-names/observations.json`
- `docs/evidence/1644-host-session-root/01_独立レビュー.md`
- `docs/evidence/1644-host-session-root/observations.json`
- `docs/reviews/150_課題1157のdispatch-claim位置レビュー.md`
- `docs/reviews/151_課題969のCI配送状態判定レビュー.md`
- `docs/reviews/152_課題954の中断staging報告レビュー.md`
- `docs/reviews/191_課題1324issue-validateの誤検知と開発考慮事項の重複要求レビュー.md`
- `docs/reviews/192_課題1323CLI契約の露出と暗黙契約の明文化レビュー.md`
- `docs/reviews/consumer-acceptance/claude-conflict-interruption.json`
- `docs/reviews/consumer-acceptance/claude-review-repair.json`

</details>

<details><summary>Gitのauthorの名前・email、`ls -l`の所有者の名前、sessionの作業領域（15 file）</summary>

- `docs/evidence/1509-review-repetition/traces/private-helper-initial.jsonl`
- `docs/evidence/1622-1627-skill-workflows/traces/tracker.jsonl`
- `docs/evidence/engineering-judgment/routing/verification.jsonl`
- `docs/reviews/153_課題1083静的解析観点レビュー.md`
- `docs/reviews/154_課題960除外述語被覆観測レビュー.md`
- `docs/reviews/155_課題1229名指しSCN突合レビュー.md`
- `docs/reviews/156_課題1216consumer-acceptance実行位置レビュー.md`
- `docs/reviews/188_課題1305managed-asset-record復旧経路レビュー.md`
- `docs/reviews/191_課題1324issue-validateの誤検知と開発考慮事項の重複要求レビュー.md`
- `docs/reviews/192_課題1323CLI契約の露出と暗黙契約の明文化レビュー.md`
- `docs/reviews/193_課題1272artifact-onlyのHEAD移動と取り直しround不要レビュー.md`
- `docs/reviews/194_課題1329review雛形TOCTOU是正レビュー.md`
- `docs/reviews/201_課題1342上流再確定entryレビュー.md`
- `docs/reviews/206_課題1369成果物分割結合度レビュー.md`
- `docs/reviews/221_課題1312staging-digest復旧手順案内レビュー.md`

</details>

<details><summary>session id（19 file）</summary>

- `docs/evidence/1644-host-session-root/00_検証.md`
- `docs/evidence/1644-host-session-root/observations.json`
- `docs/evidence/1876-motion-eval/review/r1-remediation.md`
- `docs/evidence/1876-motion-eval/review/r2-remediation.md`
- `docs/evidence/1876-motion-eval/review/r2.md`
- `docs/evidence/1876-motion-eval/review/r3.md`
- `docs/evidence/1876-motion-eval/review/r4.md`
- `docs/evidence/1876-motion-eval/review/r5.md`
- `docs/evidence/1876-motion-eval/review/r6.md`
- `docs/evidence/1890-writing-eval/review/layer3-plan-r1.md`
- `docs/evidence/1890-writing-eval/review/layer3-results-r1.md`
- `docs/evidence/1890-writing-eval/review/r1-remediation.md`
- `docs/evidence/1890-writing-eval/review/r2-remediation.md`
- `docs/evidence/1890-writing-eval/review/r3-remediation.md`
- `docs/evidence/1890-writing-eval/review/results-r1-remediation.md`
- `docs/reviews/1546_実行コンテキスト分離検証.md`
- `docs/reviews/199_課題1335workflow-advance自動化レビュー.md`
- `docs/reviews/206_課題1374assisted_merge_policyレビュー.md`
- `docs/reviews/217_課題1383linked-worktree-Git書込レビュー.md`

</details>


Issueの本文の「39 file」（`e00919bc`）は、homeの絶対pathに、`/tmp/claude-<uid>`の形のpathを含むfile 4件（うち1件は上の作業領域で、homeの名前を含む）を含めて数えた値である。この表の35 file（`08584d5c`）はaccount名を含むものだけを数えた。2つのcommitの間で、該当するfileの増減は無い。

## 固定のため残したfile

sha256が同じdirectoryの`index.json`で固定されているため、変えていない（変えると固定の照合が壊れる）。どれもhomeの絶対path（`/home/<owner>/…`）を含む。

| file | 固定している記録 |
| --- | --- |
| `docs/evidence/1642-host-skill-sync/lifecycle-20261103/execution.json` | `docs/evidence/1642-host-skill-sync/lifecycle-20261103/index.json` |
| `docs/evidence/1642-host-skill-sync/lifecycle-20261103/old-procedure-execution.json` | 同上 |
| `docs/evidence/1642-host-skill-sync/observed-20261103/before-after-execution.json` | `docs/evidence/1642-host-skill-sync/observed-20261103/index.json` |
| `docs/evidence/1642-host-skill-sync/observed-20261103/consumer-execution.json` | 同上 |
| `docs/evidence/1642-host-skill-sync/uninstall-20261103/execution.json` | `docs/evidence/1642-host-skill-sync/uninstall-20261103/index.json` |
| `docs/evidence/1642-host-skill-sync/uninstall-20261103/related-tests-failed-ancestry.txt` | 同上 |

他に`docs/evidence/1874-impeccable-stage2/config/results/fixation.json`も固定されているが、これは機械で取った記録のsession idだけを含み、下の対象外に当たる。

固定の判定：各fileのsha256（全64字と先頭16字・12字）が、tree内の別のfileに現れるかで調べた。

## 意味のため残したfile（ownerの判断待ち）

- `docs/evidence/1642-host-skill-sync/run.mjs`（115・121行）：containerの中でhostのhome（`/home/<owner>`）が見えないことを確かめる検査の値（`fs.existsSync('/home/…')`）。置き換えると、実行した検査とは別の検査になる。このfileはどの`index.json`にも固定されていない（各subdirectoryの`index.json`が固定するのは、そのsubdirectoryの`run.mjs`）。Issueの完了の基準2は、固定されたfile以外の例外を定めていないため、基準2に対しては未達で、残すかはownerが決める。なお、固定のため残した6 fileに同じaccount名が58箇所（このfileの2箇所を足すと60）あるため、このfileを伏せても、treeから名前は消えない。

## 対象外として残したもの

Issueの「してはいけないことと対象外」の仮の判断による。

- **機械で取った記録の中のsession id**：記録の中と記録の間の一致（同じsessionの続き等）が意味を持つため。数え方は2通りで、どちらも残した。
  - `session`・`thread`の語の直後（`"session_id":"…"`・`session \`…\``等）にUUIDがあるfile：313。`1814-skill-invocation` 112、`1817-skill-application` 112、`1820-write-tools-read` 44、`1622-1627-skill-workflows` 11、`docs/reviews/consumer-acceptance` 10、`1509-review-repetition` 9、`engineering-judgment` 8、`1800-review-read-scope-rest` 2、`1867-design-persona` 2、`1644-host-session-names` 1、`1644-host-session-root` 1、`1874-impeccable-stage2` 1（固定）。
  - UUIDの形の値を1つでも含むMarkdown以外のfile：559。`docs/reviews/consumer-acceptance` 188（`review.id`・`threads[].id`・`rootId`等のCodexのthread id・Claudeのsession idを含む）、`1817-skill-application` 115、`1814-skill-invocation` 114、`1820-write-tools-read` 49、`1509`・`1622-1627`・`engineering-judgment`等は上と同じ数、評価の各config（`1823`〜`1892`）は各3〜5（主に台帳のid）、他に`test/`2・`v05/RELEASE_READINESS.json`1。台帳のid（`ledgerId`）・tool呼出しのid等のsession idでないidも含む上限である。
  - 伏字にするかはownerが決める。決める場合は、上の2つの間で、どのkeyの値をsession idとするかを先に決める必要がある。
- **公開の識別子**：GitHubのaccount名（`adachi-tatsuru`）と公開の合成repositoryのURL。PR・commitのauthorとしてGitHubに公開されている値で、手元の環境を特定しない。一部は試験・scriptの値（`repository!=='…'`）である。
  - Gitのauthorの名前とemail（手元のGitの設定の値）は、GitHubのaccount名とは別の値で、emailは個人の連絡先なので、公開の識別子に含めず伏字にした（実装者の判断）。Issueの対象外の「commit author」は、GitHubのaccount名として表示されるauthorと解した。この解釈はownerの確認待ちである。
- **UUIDの形でないsession id**：`docs/reviews/100_…`・`200_…`の「Claude Code session」等の後の先頭8字の短縮形（例：`4cbae0c2`）は、全体のidを示さないため残した。`docs/reviews/`の旧版の記録の「review session ID」（16進の長い値。例：`99_…`・`102_…`）は、旧ASCの記録が作ったレビューの識別子で、HostのsessionのUUIDではないため残した。Issueはsession idをUUIDとして挙げている。
- **account名・session idを含まない作業用path**：`/var/tmp/r1844`・`/private/var/tmp/asc-eval-1844`等。`/private/tmp`・`/private/var`・`/var/tmp`・`/var/folders`を含む129 fileの内訳：`docs/evidence/` 72（評価のconfig・harness・README等。`1800-review-read-scope-rest` 10、`shared-harness` 5、`1844-rule-read-bash` 5等）、`docs/reviews/` 37（`consumer-acceptance` 11と、各レビューの記録26）、`scripts/` 8、`test/` 5、`src/` 2、`v05/` 4、`skills/asc/references` 1。どれも試験の合成の値・一般の作業用path・`/private/tmp/claude-<uid>`の形で、account名・session idを含まない。
- **macOSの利用者ごとのtmpのuid**：`/private/tmp/claude-502`等の数字（account名ではない）。`docs/evidence/1871-ad-reference-p1/config/README.md`等では、pathの長さ（byte数）の説明に使われている。
- **試験の合成の値**：`/Users/someone`・`/private/tmp/claude-999`・`/home/other`等。

## 既存の記録の説明との関係

次の既存の文は、元の出力を変えずに残したことを述べている。このPRで、その記録の中のaccount名・homeのpathを後から置き換え字にしたので、置き換え字（`<repo>`・`<home>`・`<user> <user>`・`<owner-git-author>`）は元の出力の一部ではない。元の文は変えていない。

- `docs/evidence/1509-review-repetition/00_評価.md`の「元の…trace…を変更せず保持した」：`traces/`・`startup-failures/`の記録を置き換えた。
- `docs/evidence/engineering-judgment/02_暗黙選択と参照読取り.md`の「JSONLのfixture絶対パスのみ`<FIXTURE>`に正規化している」：`routing/verification.jsonl`を置き換えた。
- `docs/evidence/1622-1627-skill-workflows/README.md`の「JSONLはfixture絶対pathだけ正規化し」：`traces/tracker.jsonl`を置き換えた。

## 変更の前後の検証

変更の前（base `08584d5c`の58 fileの内容をこのworktreeに戻した状態）と後（`7c4dba45`）で、同じworktree・同じ環境で実行した。

| 検証 | 前 | 後 | 比較 |
| --- | --- | --- | --- |
| `node --test --test-reporter=tap test/test_*.mjs`（`npm test`と同じ対象） | 696件：pass 504・fail 45・skipped 147 | 696件：pass 503・fail 46・skipped 147 | 試験ごとの合否は1件を除き同じ |
| 固定の照合：`docs/evidence/*/config/results/fixation.json`の15件に`shared-harness/fixation.mjs check` | 15件とも`ok:false`（`differs`はharnessのmoduleだけ） | 前と同じ出力（byteで一致） | 同じ。`differs`に`config/`のfileは無い |
| 固定の照合：`docs/evidence/1642-host-skill-sync/*/index.json`の3件の`files`のsha256 | 3件とも一致 | 3件とも一致 | 同じ |

- 合否が違った1件は`test/test_project_verification_observation.mjs`の「failed commands expose bounded diagnostics without expanding successful output」（後でfail）。この試験は一時directoryのfixtureで子processのstderrの末尾を調べるもので、`docs/`を読まない。このPRは`src/`・`test/`・`bin/`を変えていない。後で単独に3回実行して3回ともfailし、同じ時刻にmain checkout（このPRの変更を含まない）で2回実行して2回ともfailした。実行の環境（sandboxの出力）による失敗で、この変更によるものではないと判断した。
- 両方で失敗した45件は、前後で同じ件名である。主にHost（`claude`・`codex`）・Git・npmの子processを起動する試験で、この実行の環境（sandbox）で失敗した。CIでの結果はPRのCIで確かめる。
- fixationの`ok:false`は、固定の後にshared-harnessが更新されたためで、このPRの前から同じである。

## 履歴

過去のcommitには元の値が残る。履歴の書き換え（force push、filter-repo等）は、このIssueの対象外である（未決、判断者はowner）。

## 再発の防止（提案、足していない）

`git ls-files`の全text fileから`/home/<name>`・`/Users/<name>`・Gitのauthorのemail等を探す試験を`test/`に足すと、`npm test`（CI）で止められる。ただし、利用者の作業ではなくこのrepositoryだけの検査であり、許可する値の一覧（試験の合成の値・固定のため残したfile）を保つ費用がかかる。ASCの最小の仕組みの方針（`v05/ARCHITECTURE_DECISION_0002.md`）に照らし、今回は足さない。同じ値が再び入った場合に足すことを提案する。
