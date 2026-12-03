<!-- evidence-summary: worktreeの容量と準備時間（Phase 0、モデル不要、v0.5.208、macOS・APFS）。現行の`worktree-create`の物理量は通常の`git worktree add`と同じ（このrepoで1本約88 MiB）。APFSのcloneの代理は物理量を約97〜98%減らしたが、作成時間は通常の`git worktree add`より短くならず、現行との差は判定できなかった。実害が確認できず、現行維持（保留）を推奨。作成直後の最初の`git status`が遅い件（CoWとは別）を記録。ownerの判断待ち -->
# 並行開発のworktreeの容量と準備時間：現状の棚卸しと基礎測定（#1957 Phase 0）

開発時の検証資料であり、配布対象に含めない。記載のcommit・版に対する記録で、現行仕様の正本ではない。通常のASC実行時に読み込ませない。

## 結論

**Phase 0の結論は「現行維持（保留）」。CoW（Copy-on-Write）による追加評価（Phase 1）は、いまは行わない。** 製品（Skill・reference・CLI）は変えていない。

- 確認済み：現行の`worktree-create`は、worktreeごとにtracked fileの全量を新しい物理blockとして書く。物理量は通常の`git worktree add`と同じだった。分離したAPFSでは、このrepo（tracked 73.2 MiB）で1本あたり約88 MiB、合成（214 MiB）で約288 MiB。
- 確認済み：APFSのclone（`cp -c`）で同じtracked fileを複製すると、物理量は、このrepoで1本あたり2.7 MiB（C-proxyの全手順。Aの約88 MiBに対し約−97%）だった。合成では、tracked fileの複製だけで6.0 MiB（同じ条件の通常の複製293,268 KiBに対し約−97.9%。indexとworktreeの管理領域を含まない）だった。ただし、これは候補の方式ではなく、上限を見る代理の測定である。対象commitのblobとの照合も、競合への対処もしていない。
- 中央値の傾向（このrepo・合成とも範囲が重なる）：CoWの代理（C-proxy）の作成時間が、通常の`git worktree add`（A2）より短くなる結果は得られなかった（中央値で、このrepo 5.7秒と5.3秒、合成38.3秒と27.7秒）。現行の`worktree-create`（A）との差は、3回・他の負荷で揺れる中では判定できない（中央値はCがAより短い：このrepo 5.7秒と7.7秒、合成38.3秒と46.3秒。範囲は重なる）。
- 作成時間は確認済み（合成）・中央値の傾向（このrepo、範囲が重なる）、最初の`git status`は確認済み（両方、範囲が重ならない）：Aは、A2より作成が遅く（中央値で、このrepo 7.7秒と5.3秒、合成46.3秒と27.7秒）、作成直後の最初の`git status`も遅かった（このrepoで1.9〜3.0秒と0.4〜0.5秒、合成で9.8〜37.4秒と0.5〜0.7秒）。`git status`が遅い原因は、CoWとは別で、`read-tree`で作るindexにfileのstat情報が無いことと考えられる（推論、下の「3.」）。
- 確認済み：このmachineの実際の消費は小さい。worktreeは4本で各84.6 MiB（`du -sk`で86,600 KiB）、どれにも`node_modules`は無い。`.git`は82.6 MiB。空きは約1.6 TB。依存の準備（`npm ci`、cacheあり）は11.4秒で95 MiB・4,916 fileだった。tracked fileとほぼ同じ規模である。
- 推論：[#1611](https://github.com/techbeansjp-free/AGENTS.md/issues/1611)の利用者の観測（#1957本文の背景が引く、merge済みworktree十数個とignoredのbuild成果で数百GB、Docker image約100 GB。この作業では数値を再確認していない）の主因は、ignoredのbuild成果とDockerである。tracked fileではない。この2つは、既存のmerge後の整理（`skills/asc/references/post-merge.md`、`docker-cleanup-plan`）が扱う。tracked fileのCoWだけでは解消しない。
- 未確認：利用者のrepoで、tracked checkoutが並行worktreeの物理消費の主因になる事例。閲覧を許可された利用者の記録が無く、確かめられなかった。Linux（btrfs・reflink有効XFS）、CoWの無いfilesystem、別volume、Windowsも測っていない。外部OSS（git-coworktree）は取得も実行もしていない。

CoWで物理量は大きく減るが、減る絶対量は、このrepoで1本あたり約85 MiBである。時間の改善は確認できていない（A2より速くならず、Aとの差は判定できない）。安全な方式（候補C）では、cloneした各fileをGitのblobと照合する必要があり、その費用は未測定である（推論は「3.」）。実害の証拠（容量不足や手戻り）は、記録からも、このmachineからも見つからなかった。このため、Issue本文の「実害や追加価値が確認できなければ現行維持」に当たる。再開の条件は「6.」に書く。

## 1. 調査時点

| 項目 | 値 |
| --- | --- |
| main完全SHA | `af84df7906b6cd749355cd2513f32f56d6fac217`（作業branchの基点。`origin/main`と一致を確認） |
| 配布版 | release `v0.5.208`（tagのcommitはmainと同じ`af84df79…`）。`package.json`の`version`は`0.5.0`のまま |
| Host | Claude Code 2.1.323 |
| モデル | この調査を行ったAgentは`claude-opus-5-5`。モデルを呼ぶ評価はしていない（費用0 USD） |
| OS・機器 | macOS 26.7.3（25G342）、x86_64 |
| Node・Git・npm | Node.js 20.12.2、Git 2.50.1（Apple Git-155）、npm 10.5.0 |
| filesystem | 作業repoはAPFSのData volume（`/dev/disk1s2`、空き約1.6 TB）。物理量は、別に作ったAPFSのsparse image（6 GB、`hdiutil create -fs APFS`）で測った |
| 調査日 | 2026-12-02 |
| 経路 | 標準Host経路だけを扱う。明示snapshot Controller経路（`--snapshot`）は、作業場所を作らないので対象外 |

## 2. 現行の規則とコードの棚卸し

| 対象 | 内容（確認済み） | 場所 |
| --- | --- | --- |
| 作成 | baseをcommitに確定し、Git管理領域と`.git/worktrees`への書込みを確かめる。既存のbranch・pathは上書きしない。`ls-tree`の全entryを検査してから、`git worktree add --no-checkout`で作り、blobを`wx`で書き出す（12,000,000 byteを超えるblobはstream）。最後に`read-tree`でindexを作る。checkoutのfilter・hookは動かない。途中で失敗した作業先は調査のため残す | `src/migration.mjs:345-413`、`src/source-limits.mjs:3` |
| 作成の差分（Issue本文との違い） | #1972で、作業先の中にとどまるsymlinkと、submodule（空directory）も作るようになった。Issue本文の「通常blob（100644/100755）のみ許容」は、調査基点（`1f11b761…`）の後に変わっている | `src/migration.mjs:358-372`、`v05/USAGE.md:261` |
| 権限 | Git metadataに書けなければ作成前に止まる。sandboxを自分で広げず、利用者のterminalで作る経路を案内する（#1730・#1861） | `src/migration.mjs:187`、`:218`、`skills/asc/references/workspace.md`、`v05/USAGE.md:116`、`:133` |
| 依存の準備 | ASCは依存を準備しない。snapshotやハッシュ付きの依存コピーを作らず、プロジェクトの通常の方法（lockfile、pnpmのstore・link等）で入れる | `skills/asc/references/implementation.md:18`、`:20` |
| 整理 | merge後に、PRのHEADとの照合、未追跡・ignored・未push・使用中の確認をしてから、通常の`git worktree remove`で消す。`--force`・一括削除はしない。Dockerは`docker-cleanup-plan`で読取り専用に一覧し、持ち主を確かめた資源だけを個別に消す（#1611） | `skills/asc/references/post-merge.md`、`src/docker-cleanup-plan.mjs` |
| テスト | `worktree-create`の作成・拒否・権限・binary/mode・大容量・filter非実行・symlink等は`test/test_migration.mjs`にある（`createWorktree`・`worktree-create`の出現31件）。作成時間・物理量のテストは無い | `test/test_migration.mjs` |

作成時の省容量化（CoW・共有）は、現行の規則にもコードにも無い。既存の整理は、merge後に消すことで容量を回収する仕組みで、作成時の物理量は減らさない。

## 3. 測定

### 条件

- 対象は2つ。
  - `real`：このrepoを`git clone --no-hardlinks`で一時directoryへ複製したもの。HEAD `af84df79…`、4,871 file、tracked 76,758,544 byte。
  - `synth`：合成repo。10 MiBの乱数file 20個と、約0.7 KBのtext file 20,000個（100 directory）。20,020 file、224,243,200 byte。秘密やignored fileは含まない。
- 方式は3つ。
  - A：現行の`node bin/asc-v05.mjs worktree-create <repo> <issue> docs <slug> HEAD`（この作業branchのcode）。
  - A2（参考）：`git worktree add -b <branch> <path> HEAD`。checkoutのhook・filterが動き得る点で、現行の契約とは異なる。
  - C-proxy：`git worktree add --no-checkout`の後、元checkoutの各top-level entryを`cp -cRp`（APFSの`clonefile`）で複製し、`read-tree HEAD`する。**候補の方式ではない。** blobとの照合、symlinkの検査、競合への対処をしていない。CoWで物理量と時間がどこまで減るかの目安として測った。
- 各方式で、作成の時間、直後の`git status --porcelain`の時間（1回目と2回目）、`du -sk`、空き容量の差（作成の前後に`sync`して`statvfs`）を記録した。`git status`はどの試行もcleanだった。
- 実行は2回に分けた。
  - 1回目：Data volumeの一時directory、各方式3回。順序は回ごとに逆にした。他のAgentが同時に動いていて、空き容量の差は±1 GB規模で揺れたので、物理量には使わない。時間はこの回の値を使う。
  - 2回目：分離したAPFSのsparse image、各方式2回。物理量はこの回の値を使う。sparse imageは書込みが遅いので、時間には使わない。`synth`のC-proxyは、直前の削除の遅延回収で空き容量の差が負になった（−299,976 KiB）。そのため、空き容量が10秒間1 MiB以内で安定するのを待つ測定を別に行った。
- 終了後、作ったclone・worktree・imageをすべて削除した。既存のworktreeとrepoには、`du`での読取り以外は触れていない。

### 時間（1回目、Data volume、秒）

| 対象 | 方式 | 作成（3回） | 中央値 | 最初の`git status`（3回） | 2回目の`git status` |
| --- | --- | --- | ---: | --- | --- |
| real | A | 5.58、7.68、8.11 | 7.68 | 1.94、1.87、2.96 | 0.23〜0.67 |
| real | A2 | 4.96、5.28、9.79 | 5.28 | 0.43、0.47、0.49 | 0.21〜0.40 |
| real | C-proxy | 5.67、5.29、10.31 | 5.67 | 3.30、4.45、3.66 | 0.24〜0.32 |
| synth | A | 45.84、46.25、61.24 | 46.25 | 9.81、37.39、33.42 | 0.18〜0.65 |
| synth | A2 | 26.85、27.65、44.54 | 27.65 | 0.65、0.62、0.53 | 0.21〜0.41 |
| synth | C-proxy | 35.03、38.31、60.82 | 38.31 | 16.97、19.77、29.51 | 0.21〜0.23 |

### 物理量（2回目、分離したAPFS、KiB）

| 対象 | 方式 | 空き容量の差 | `du -sk` |
| --- | --- | --- | --- |
| real | A | 90,052、89,948 | 86,600 |
| real | A2 | 90,024、89,972 | 86,600 |
| real | C-proxy | 2,764、2,752 | 86,600 |
| synth | A | 294,940、295,104 | 284,804 |
| synth | A2 | 305,316、295,756 | 284,804 |
| synth | C-proxy | 194,224、−299,976（どちらも不採用。負の値は直前の削除の遅延回収と考えられる。194,224は原因不明で、安定を待つ測定と食い違うため使わない） | 284,804 |
| synth（安定を待つ測定） | `cp -cRp`（clone） | 6,124、6,136 | ― |
| synth（安定を待つ測定） | `cp -Rp`（通常の複製） | 293,268 | ― |

`du`はclone同士の共有blockを区別しないので、どの方式でも同じ値になる。物理量の比較には使えない。安定を待つ測定は`cp`だけの値で、worktreeの管理領域とindex（20,020 entry）を含まない。

### このmachineの実際の消費（読取りのみ）

| 対象 | 値 |
| --- | --- |
| 既存のworktree | 4本、各86,600 KiB（`du -sk`）。`node_modules`はどれにも無い |
| `.git` | 84,608 KiB（pack 54.43 MiB、loose 21.75 MiB） |
| npmのcache（`~/.npm/_cacache`） | 6,334,696 KiB |
| この作業worktreeでの`npm ci --prefer-offline` | 11.4秒、`node_modules` 97,600 KiB・4,916 file |

### 読み取れること

- 確認済み：Aの物理量はA2と同じで、worktreeの間で共有は無い。並行数Nなら、tracked分はおよそN倍になる。
- 確認済み：CoWの代理は、物理量を約97〜98%減らした。作成時間がA2より短くなる結果は得られず（このrepo・合成とも中央値の傾向）、Aとの差は判定できない。最初の`git status`は、Aと同じく遅かった。
- 推論：APFSの`clonefile`もfileごとにmetadataを作るので、file数が多いと時間がかかる。
- 推論：Aの最初の`git status`が遅いのは、`read-tree`で作ったindexにstat情報が無く、Gitが全fileを読み直してhashするためである。A2はcheckoutの時にstat情報を書くので速い。最初の`git status`だけの差（AとA2）は、このrepoで1.4〜2.5秒、合成（20,020 file）で9.2〜36.8秒。作成時間の差（中央値で、このrepo 2.4秒、合成18.6秒）は、これとは別の原因（Nodeでのblobの書出し等、推論）である。
- 推論：候補C（cloneしたfileを対象commitのblobと照合する）は、照合で全byteを読んでhashする。Aも全blobを読み出して書くが、Cは書かない。照合の時にindexのstat情報を書けば、最初の`git status`の遅さも同時に解消し得る。ただし、A2並みに速くなる根拠は無く、Aとの比較は未測定である。

## 4. 関連Issueとの重複の照合

| Issue | 状態 | 扱った範囲 | #1957との関係 |
| --- | --- | --- | --- |
| #1932 | closed | ASCなし・旧版・最新版の、Issue 1件の全体の時間・token・品質の比較 | worktreeの作成の費用は測っていない（`docs/evidence/1932-asc-overhead/EVAL_PLAN.md:15`のD1）。重複しない |
| #1967 | closed | 実作業のセッション記録の集計 | `asc-cli`（`asc-v05.mjs`と`git worktree add`）のtoolの時間は、期間全体で53分（`docs/evidence/1967-real-usage/README.md:177`）。PRがmergeされたIssueは79件なので、1件あたりは1分未満（推論。`start`等を含む）。filesystemの物理量は測っていない |
| #1919 | closed | 実行戦略の選択・合成 | 作業場所の資源は扱っていない。重複しない |
| #1956 | open | Context管理 | 別の評価単位。重複しない |
| #1611 | closed | merge後のworktree・Docker資源の整理 | 数百GBの主因（ignoredのbuild成果・Docker）は、この整理が扱う。#1957では再評価しない |
| #1730・#1861 | closed | sandboxでGit metadataに書けないときの停止と、terminalで作る経路 | CoW方式でも、この確認を弱めてはならない。Phase 0では変更なし |
| #1972 | closed | symlink・submoduleを含むrepoの作成 | Issue本文の現行コードの記述より後の変更。上の「2.」に反映した |

GitHubのIssue検索（`reflink`、`coworktree`、`Copy-on-Write`、`clonefile`、`worktree-create`、`ディスク`）で、同じ主目的の未解決Issueは#1957のほかに見つからなかった。

## 5. 追加評価の要否

**いまは不要と判断する。** 理由：

1. 実害が確認できない。このmachineのworktreeは1本約85 MiB、空きは約1.6 TB。大容量の事例（#1611）の主因は、CoWの対象外（ignored・Docker）である。
2. 確認できた価値は、物理量の削減だけである。時間の改善は確認できていない（代理の測定で、A2より速くならず、Aとの差は判定できない）。安全な方式では照合の費用が加わる（未測定）。
3. 費用が大きい。Issue本文の安全性oracle・反例は、filesystemの種類ごとに要る。CoWの経路と通常の経路を併存させる保守も増える。

参考として、ownerが評価を求める場合の計画案を残す（**承認前に固定する前提の案**）。

| 項目 | 推奨案 |
| --- | --- |
| 方式 | A（現行、必須の対照）、A2（参考）、C（`fs.copyFileSync`の`COPYFILE_FICLONE_FORCE`でcloneし、対象commitのblob IDと照合し、不一致・非対応・競合ならAに戻る最小の方式）。B（git-coworktree固定版）は、`--no-checkout`がCoWの経路を通らずdrop-inにならない、hookを実行する、`reset --hard`を使う、という3点で現行の契約に合わないため、実行せず机上の照合で除外する案を推す（外部OSSの実行には別の許可が要る） |
| 対象 | このrepo、`synth`、大規模（10万file・数GB）の3つ。並行数1・4・8 |
| filesystem | APFS（分離したsparse image）と、CoWの無いfilesystem（HFS+のimage）。Linux（btrfs・XFS）とWindowsは、機器がないので未実施と明記する |
| 指標 | 分離したvolumeでの空き容量の差（安定を待つ）、作成と最初の`git status`までの時間、変更後のCoWの増加、`git worktree remove`後の回収量、安全性oracle（全fileのbyte・modeとblobの一致、HEAD・index・status、元checkoutと他worktreeの不変） |
| 採否の閾値 | 安全性・契約の違反が0件。物理量が中央値で−50%以下。作成から最初の`git status`までの時間がA比で+10%以内。CoWの無いfilesystemでA比+5%以内 |
| 費用 | モデル不要で0 USD。作業は2〜4時間程度。外部への送信なし |

## 6. 再開の条件

次のどれかが確認されたら、上の計画案で評価を始める。

- 利用者の記録で、並行worktreeのtracked checkoutの合計が、空き容量の不足や作業の停止を起こした（例：trackedが数GB以上で、並行数4以上）。
- Gitが、CoWによるworktreeの作成を公式に提供した。
- 現行の`worktree-create`の作成方式を、別の理由で作り直すことになった。

この記録の数値を見直す（再測定する）条件：モデルを使わない測定なので、モデル・Hostの変更は含めない。Git・OS・filesystemの変更と、`worktree-create`の作成方式の変更を含める。これらは再測定の条件であり、それだけでは上の評価の再開の条件にならない。

## 7. ownerへの問い

**#1957をPhase 0の結論「現行維持（保留）」で閉じてよいか。**

- 推奨：閉じる。Phase 1（外部OSSの取得・実行、複数のfilesystem、反例の網羅）は行わない。再開の条件は「6.」のとおり。
- 推奨に含める扱い：上の「3.」で見つけた、作成直後の最初の`git status`が遅い件（このrepoで+1.4〜2.5秒、20,020 fileで+9〜37秒）は、CoWとは別の小さい速度の改善候補である。閉じるときに、測定値と再現の手順を付けた別のIssueとして起票する（直し方、たとえば作成の最後にindexのstat情報を埋める方法の検討と評価は、そのIssueで行う）。起票が不要なら、この記録に残すだけにする。この作業では起票していない。
