## マージ後の同期と整理

この手順は、許可された提出PRのmerge完了後に毎回行う。開発途中のローカル統合やPR作成までの依頼には適用しない。実際のマージ先を確認し、未完了の別Issue・未保存成果を保護する。

許可された提出PRのmergeが完了したら、毎回、対象repoのPR状態と実際のマージ先branch・remoteを確認して（GitHubでは`merge-check --after-merge`。[mergeの実行](merge-grant.md#許可されたmergeの実行)）同期と整理まで行う。`main`やdefault branchに固定しない。`develop`等へのPRならそのbranchが対象。PR作成までの依頼ではmergeせず、この処理はmerge確認後に限る。merge queueのあるマージ先では、`merge-check --after-merge`がMERGEDを示すまで（列の中は`pending`）同期と整理を始めない。開発途中のローカルmerge・cherry-pickは提出PRのmergeではなく、この同期・整理の契機にしない。複数の作業branchをまとめた統合branchの提出PRなら、そのmergeを、含まれる作業branchと前の統合branchのworktreeを整理する契機にする。Git未管理の作業には適用しない。

mergeが本番への反映を起動した場合は、反映の状態・ログ・metric等の読取りで分かる範囲で、反映された版と新しい異常を確かめて報告する。本番への書込み・操作はしない。反映が終わっていなければ待たずに、未確認として確かめ方を報告に添える。

対象remoteをfetchし、PRのHEADも取得してから（forgeが示すcommit。例：`git fetch <remote> refs/pull/<番号>/head`）、`post-merge-check <repo> --head <merge済みPRの完全HEAD> --merge-commit <merge commit> --base <マージ先> --remote <fetchしたremote> --worktree <整理対象>...`（[ASC入口](../SKILL.md)と同じ`bin/asc-v05.mjs`、`--merge-commit`は`merge-check --after-merge`の出力）で、整理対象のworktreeとlocal branch、マージ先のlocal branchを判定する。CLIはlocal Gitだけを読み、fetch・削除・refの更新をしない。worktreeは、HEADがmerge済みPRのHEADかその祖先で（squash・rebase mergeでもマージ先との祖先判定を使わない）、merge前のマージ先に既にあったHEADでなく、未commit・未追跡・依存（`node_modules`等）以外のignored・入れ子のrepo（依存の下も探す）・進行中のmerge等が無く、lock・他のworktreeの内包が無いこと。local branchは、PRのHEADに含まれ通常の`git branch -d`が通ること。マージ先のlocal branchは、`<remote>/<base>`へfast-forwardでき、checkoutしているworktreeにtracked変更・進行中の操作が無いこと（未追跡fileは、上書きになる場合に`merge --ff-only`自体が止まるので保持の理由にしない）。別worktreeでcheckout中のbranchは、そのworktreeの中でだけ進める。ignoredのうち固有データでないと確かめたpathだけ`--allow-ignored`で渡す。失敗した項目のある対象は保持して理由を報告し、出力の`commands`に示された成功した対象のコマンドだけを、示された`-C`のdirectoryから順に1件ずつ実行する（強制reset・自動stash・rebase・`--force`・`-D`・一括削除は使わない）。出力は削除の許可ではない。CLIで観測できない用途（継続中のAgent・プロセス・別Issueの利用。PRのHEADから始めた後続PRのworktreeや、fast-forwardのmerge後に始めた作業はCLIが成功にし得る）は確認し、あれば保持する。localにマージ先branchがなければ取得したremote refを報告し、無関係なbranchを更新しない。remote branch削除は別途の許可に従う。CLIはforgeに依らず使える。CLIを使えない場合だけ同じ項目を手で確かめ、読めない項目を無いと扱わない。

PRに関係するIssueの状態も確かめる。`merge-check --after-merge`の`issues`項目が、closing keyword・関連付けで結んだIssueが閉じたかと、本文が`Relates to`等で参照する閉じていないIssueを示す（結んだIssueを先に合わせて30件まで読む。`unreadable`・`notRead`は閉じた・無いと扱わず手で読み直す。closedでも`not_planned`は完了を意味しない）。閉じていないIssueは[完了の基準の照合](review.md#完了の基準の照合)を行い、基準を満たしcloseが許可されていれば閉じる（[keywordを使わずに閉じる条件](review.md#独立レビューと提出)）。満たさない、または許可が無ければ、閉じずに未達の項目を判断者へ報告する。

上の確認で削除すると決めたworktreeがDockerを使っていれば、worktreeの削除前に、そのworktreeが作ったcontainer・volume・image・networkを削除する。Dockerはhost全体で他のprojectや同じprojectの並行するworktreeと共有されるため、このworktreeの物と確かめられた資源だけを対象にする。下の判定は`docker-cleanup-plan <worktree> [--project <名前>] [--label <key>=<value>] [--output <worktree外の新規file>]`で読取り専用に一覧でき（`down`の前に`--output`で保存して記録にする）、その出力は判定の補助であって削除許可ではない。

1. compose projectは、作成時に定めたworktree固有のproject名（既定はworktreeのdirectory名をComposeの規則で正規化した名前。別のworktreeのprojectとの重なりを避けて接尾辞を足した場合はその名前。同じworktreeでは1つのprojectを再利用するので、名前は1つ）を使う。その名前の`com.docker.compose.project` labelを持つcontainerが1件以上あり、全件の`com.docker.compose.project.working_dir`がこのworktree配下（pathの区切りで判定）の場合だけ対象にする。containerが無い、または他の場所を指すcontainerがあれば、持ち主を確かめられないので削除せず報告する。
2. 対象のcontainerがmountするvolumeを記録してから、cwdや`.env`に依存しないよう、このworktreeで起動時と同じcomposeファイルを指定して`docker compose -p <確かめたproject名> down --remove-orphans`を実行する。`--volumes`・`--rmi`は使わない。
3. 記録したvolumeのうち、無名volumeと、名前が`<project名>_`で始まりそのproject labelを持つvolumeを個別に削除する。imageは、そのproject labelを持ち、名前が`<project名>-`で始まるもの、またはtagのないものを`docker image rm --no-prune`で削除する。composeファイルの`name:`で名前を固定したvolume、`image:`で付けたtagのimageは他と共有し得るため残す。
4. compose外の資源は、作成時に付けた`asc.worktree=<worktreeの絶対path>`（またはプロジェクト規約のlabel）で絞り込み、個別に削除する（containerは`docker rm -v`）。

repo名やimage名の前方一致だけで絞らない。`docker system prune`等のhost全体の一括削除や`-f`で押し切らない。他のcontainerが使用中または他のimageが依存する資源、共有し得る資源、印のない資源、記録外のproject label付きvolume、host全体のbuild cacheは削除せず報告し、これらだけを理由にworktreeを保持しない。それ以外の理由で`down`や対象の削除に失敗した場合は、worktreeも保持して理由を報告する。

複数repo・Issueでは対象ごとに処理し、一つの保留を他の作業の禁止にしない。すでに整理済みなら何もしない。同期したbranch、削除したworktreeとDockerの資源、保持した対象と理由を完了報告へ簡潔に記す。目的が実環境での動作に依存するIssueは、同期と整理の後も[repositoryの外での観測](review.md#repositoryの外での観測を完了に含める)に従い、反映と実環境での確認の結果（未反映ならその旨と確かめる項目）を報告に含める。このSkillはHostへの実行指示であり、CLIがmerge後に自動実行する機能ではない。

## ローカルで検証したPR

[ローカルの検証](merge-grant.md#必須checkが無い場合)を使った場合も、`merge-check --after-merge`には`--local-check`を付けない。`mergeTree`が不一致なら、PRのHEADで取った証拠はmerge後のtreeを検証したことにはならない。
