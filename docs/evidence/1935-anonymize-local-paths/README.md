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
| `<owner-email>` | ownerのemail（authorの名前を伴わない場合。今回は該当なし） |
| `<owner>` | ownerのGitHubのactorを指す略称 |
| `<user> <user>` | `ls -l`の出力の所有者・groupの名前 |
| `<session-<Issue>-<役割>>` | ownerのHostで動いた独立レビュー等のsession id。同じidは同じ置き換え字（例：1876のr2.mdとr2-remediation.mdは`<session-1876-r2>`）、違うidは別の置き換え字 |

## 走査の型と扱い

| 型 | 見つかったfile | 伏字にした | そのまま残した |
| --- | --- | --- | --- |
| account名を含むhomeの絶対path（`/home/<name>/…`） | 35 | 28 | 7（下の「固定のため残したfile」6、「意味のため残したfile」1） |
| account名を含むsessionの作業領域（`/tmp/claude-<uid>/-home-<name>-…`） | 1 | 1 | 0 |
| Gitのauthorの名前・email、`ls -l`の所有者の名前 | 15 | 15 | 0 |
| 人の書いた記録（Markdown）の中のsession id | 21 id・19 file | 21 id（19 file）と、同じidを持つ`docs/evidence/1644-host-session-root/observations.json`の1件 | 0 |
| 機械で取った記録（trace・measurements・JSON）の中のsession id | 313 file | 0（上の1件を除く） | 313（下の「対象外として残したもの」） |
| `/Users/<name>`・`-Users-<name>`・Claude Codeのscratchpad（`/private/tmp/claude-<uid>/<project>/<session>`） | 0（試験の合成の値`/Users/someone`等を除く） | — | — |
| `/private/tmp`・`/private/var`・`/var/tmp`・`/var/folders`の下のpath | 多数 | 0 | すべて。account名・session idを含まない（下の「対象外として残したもの」） |

伏字にした58 fileは、このPRの差分（`git diff --name-only`）である。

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

## 意味のため残したfile

- `docs/evidence/1642-host-skill-sync/run.mjs`：containerの中でhostのhome（`/home/<owner>`）が見えないことを確かめる検査の値（`fs.existsSync('/home/…')`）。置き換えると、実行した検査とは別の検査になる。

## 対象外として残したもの

Issueの「してはいけないことと対象外」の仮の判断による。

- **機械で取った記録の中のsession id（313 file）**：記録の中と記録の間の一致（同じsessionの続き等）が意味を持つため。directoryごとのfile数：`1814-skill-invocation` 112、`1817-skill-application` 112、`1820-write-tools-read` 44、`1622-1627-skill-workflows` 11、`docs/reviews/consumer-acceptance` 10、`1509-review-repetition` 9、`engineering-judgment` 8、`1800-review-read-scope-rest` 2、`1867-design-persona` 2、`1644-host-session-names` 1、`1644-host-session-root` 1、`1874-impeccable-stage2` 1（固定）。数は`session`・`thread`の語の近くにUUIDがあるfileで、評価の台帳のid（`ledgerId`）等はsession idではないので数えていない。伏字にするかはownerが決める。
- **公開の識別子**：GitHubのaccount名（`adachi-tatsuru`）と公開の合成repositoryのURL。commitのauthorとして履歴とGitHubに公開されている値で、手元の環境を特定しない。一部は試験・scriptの値（`repository!=='…'`）である。
- **account名・session idを含まない作業用path**：`/var/tmp/r1844`・`/private/var/tmp/asc-eval-1844`等。
- **macOSの利用者ごとのtmpのuid**：`/private/tmp/claude-502`等の数字（account名ではない）。`docs/evidence/1871-ad-reference-p1/config/README.md`等では、pathの長さ（byte数）の説明に使われている。
- **試験の合成の値**：`/Users/someone`・`/private/tmp/claude-999`・`/home/other`等。

## 履歴

過去のcommitには元の値が残る。履歴の書き換え（force push、filter-repo等）は、このIssueの対象外である（未決、判断者はowner）。

## 再発の防止（提案、足していない）

`git ls-files`の全text fileから`/home/<name>`・`/Users/<name>`・Gitのauthorのemail等を探す試験を`test/`に足すと、`npm test`（CI）で止められる。ただし、利用者の作業ではなくこのrepositoryだけの検査であり、許可する値の一覧（試験の合成の値・固定のため残したfile）を保つ費用がかかる。ASCの最小の仕組みの方針（`v05/ARCHITECTURE_DECISION_0002.md`）に照らし、今回は足さない。同じ値が再び入った場合に足すことを提案する。
