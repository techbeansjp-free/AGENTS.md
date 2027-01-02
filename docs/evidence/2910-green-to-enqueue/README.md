<!-- evidence-summary: 2027-01-02 の長かった 5 件の「CI の成功から列に入れるまで」を 4 つに分けた。合計で一番大きいのは 1 件だけの CodeRabbit の rate limit（約 40 分）で、毎回起きるのは merge-check（1 件 2 回）。merge-check の gh の待ちを並べて先に読み、PR #2907 の記録で中央値 26.8 秒から 11.6 秒にした。文言どおりの基準 2（一番大きいもの）は満たしていない（#2910） -->
# CI の成功から merge queue に入れるまでの内訳と、merge-check の短縮（#2910）

## 対象

| 項目 | 値 |
| --- | --- |
| 収集日時 | 2027-01-02T16:53:01.750Z |
| repository | techbeansjp-free/AGENTS.md |
| main（完全SHA） | `05bd40dcab1998fb78312e23e4b66845cb5e261f`（GitHubのmainと一致） |
| 作業のHEAD | `b5929388e625e0e578ac02080c7fbefa5a80ae73`（baseを含む） |
| 最新release | `v0.5.688`（2027-01-02T15:57:58Z）。tagのcommit `05bd40dcab1998fb78312e23e4b66845cb5e261f`（baseと同じ） |
| tarball | `agent-skill-chain-0.5.688.tgz`（1715715 byte）sha256 `415e70cb9cdb2ba3269f08be858ef239c55dfa1f6d0dcf3ffa9f24de9d5c7500`。SHA256SUMS・GitHubのdigestと一致、収録のpackage.jsonの`version`は0.5.688、`source-commit.txt`はtagのcommitと一致 |
| Host | claude 2.1.353 |
| Node・Git | Node v24.22.3、Git 2.50.1 |

| 種類 | 番号 | 状態 | 詳細 |
| --- | --- | --- | --- |
| Issue | #2910 | OPEN |  |

すべての項目を読み、照合が一致した。

- 見直しの条件：merge-check が読む GitHub の呼出しの組が変わったとき、gh・GitHub の応答の速さが大きく変わったとき、親の land の手順（担当と親で 2 回 merge-check を走らせる）が変わったとき。モデル・Host の変更は、この測定の結論を変えない。
- 完了の基準 3（直した後の件で、この段の時間を示す）は、この PR の merge の後の件でしか測れない。まだ測っていない。

## 長かった 5 件の内訳（完了の基準 1）

会話の記録（親の session と PR ごとの subagent）と GitHub の時刻から分けました。時刻は JST です。「CI の成功」は、必須の check 8 本のうち最後に終わった時刻です（最後の HEAD の check-runs）。

| PR | CI の成功 → 列に入れる | merge-check | CodeRabbit | 待機の間隔（報告・気付くまで） | 人の許可待ち | その他 |
|---|---|---|---|---|---|---|
| #2888 | 16:09:39 → 16:55:52（46.2 分） | 1.7 分（担当 53 秒、親の land 48 秒） | **約 40 分**（CodeRabbit が rate limit。16:36・16:45・16:49 に `@coderabbitai review` を送り、16:50:06 に status が success） | 4.6 分（CodeRabbit の成功から担当の報告まで） | 0 | — |
| #2868 | 09:31:08 → 09:38:02（6.9 分）、最後に入れたのは 09:55:36（24.5 分） | 2.1 分（親の land 1 回目）＋1.1 分（2 回目） | 0 | 4.5 分（親が別 PR の review-run で塞がっていた） | 0 | **13.2 分**：列の CI が、変更と無関係な試験（#2875）で落ちて外れ、入れ直した |
| #2899 | 19:52:42 → 20:08:48（16.1 分） | 0.8 分（担当 26 秒、親 24 秒） | 0 | 0.1 分 | **約 13.8 分**（親が memory file を Edit した呼出しが 19:53:57 から 20:07:44 まで戻らなかった。時刻からの推定で、許可の画面の記録はない） | 報告まで 2.1 分 |
| #2869 | 15:25:17 → 15:40:06（14.8 分） | **約 9 分**（担当の merge-check が 15:27:18 から約 6 分かかり、180 秒で background に移った。親の land で 3.1 分、ghCalls 32） | 0 | 2.7 分（merge-check の後、担当が本文を直して報告するまで） | 0 | — |
| #2879 | 11:26:50 → 11:34:17（7.5 分）※ | 2.2 分（担当 81 秒、親 53 秒）＋担当が出力の JSON から合否を探すのに 1.0 分 | 0 | 0.1 分 | 0 | 担当の review-run（同じ HEAD、Reviewer は起動せず）1.8 分 |

※ #2906 の表では #2879 は 14.3 分でした。担当が flaky の確認のために shard を 10 回流し直したため、最後の check の時刻が後ろにずれています。ここでは最後の check の時刻を使いました。

### 分かったこと
- 一番長いのは、1 件だけに起きた CodeRabbit の rate limit（#2888、約 40 分）と、人の許可待ち（#2899、約 14 分）と、列からの外れ（#2868、13 分）です。どれも毎回は起きません。
- **毎回起きて ASC の中にあるのは `merge-check` です。** 1 件につき 2 回（担当と親の land）走ります。親の land の `merge-check` だけで、18 件の合計は 17.2 分でした（21〜185 秒、中央値 48 秒。load の高い時間ほど長い）。
- 1 回の中身（PR #2907 の記録 7 つで測った。load 4〜5）：合計 25 秒のうち、gh の呼出し 30 回を順に待つ時間が 16.5 秒、git が 4.2 秒（`merge-base --is-ancestor` 48 回で 2.2 秒）、残りが JS です。gh の 30 回は、ほとんどが判定の前に引数だけで決まる読取りです。

### 仮説 (b)・(c) の確認
- (b) GitHub の文書（[Merging a pull request with a merge queue](https://docs.github.com/en/pull-requests/collaborating-with-pull-requests/incorporating-changes-from-a-pull-request/merging-a-pull-request-with-a-merge-queue)、[Managing a merge queue](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/configuring-pull-request-merges/managing-a-merge-queue)）では、PR が列に入れるのは必須の check が通った後です。`enqueuePullRequest` は、入れられなければ error を返します。PR の CI を待たずに入れる道はありません（文書で確認。実際に enqueue して試してはいません）。
- (c) 「Merge when ready」（auto-merge）は、要件がそろった時に GitHub が列に入れるので、待機の間隔をなくせます。ただし、この repo は `allow_auto_merge: false` で、設定の変更が要ります。ASC は `enablePullRequestAutoMerge` を、確認した HEAD と結び付けられない merge の経路として止めています（src/gh-api-write.mjs）。上の 3 件の外れ値（CodeRabbit、許可待ち、列の外れ）には効きません。

### 完了の基準 2 との関係（満たしていない点）

5 件の合計で一番大きいのは CodeRabbit の待ち（約 40 分、#2888 の 1 件だけ）です。次が merge-check（5 件で約 18 分）、人の許可待ち（約 14 分）、待機の間隔（約 12 分）です。基準 2 の文言どおりに読むと、一番大きいのは CodeRabbit で、この変更はそれを短くしていません。したがって、文言どおりの基準 2 は満たしていません。

この変更が merge-check を選んだのは、次の理由による推奨です。どちらの読み方にするかは判断者が決めます。

- CodeRabbit の待ちは、rate limit に当たった 1 件だけに起きました。ほかの 17 件では CodeRabbit は CI より先に終わっています。merge-check は 18 件すべてで 2 回ずつ起きます。
- CodeRabbit は必須の check ではなく、待つかどうかは ASC の規則（CodeRabbit の指摘を merge の前に処置する）の扱いです。その規則を変えるのは、速度の変更ではなく品質の規則の変更になります。
- 人の許可待ちは、Host の許可の設定（memory の file の編集）の問題で、merge-check とも CodeRabbit とも別です。

この段でより大きく縮む見込みがあるのは、ASC の外の、親の手順です。親の land は、担当が通した merge-check をもう一度走らせています（1 件 21〜185 秒）。また、担当の報告から land の起動までに、親が別の作業で塞がる間があります（#2868 で 4.5 分）。

CodeRabbit の待ちを短くするなら、rate limit に当たったことを検出して、待たずに続ける条件を決める別の Issue にするのがよいと考えます。

## 短縮の測定（完了の基準 2）

PR #2907（閉じた PR。記録 7 つ）に対して、旧（base `05bd40dca`）と新（この PR）の merge-check の判定の関数を交互に 5 回ずつ呼んだ。手元の load は 6〜8（8 CPU）。項目の name・status・detail は、旧と新ですべて同じだった。

| 回 | 旧 合計 | 旧 gh | 新 合計 | 新 gh | 新の batch |
|---|---|---|---|---|---|
| 1 | 27.5 秒 | 17.2 秒 | 13.1 秒 | 3.4 秒 | 3 回、先読み 30・未使用 0 |
| 2 | 26.8 秒 | 16.7 秒 | 13.2 秒 | 3.8 秒 | 同上 |
| 3 | 28.7 秒 | 17.5 秒 | 11.4 秒 | 3.3 秒 | 同上 |
| 4 | 22.9 秒 | 16.3 秒 | 11.6 秒 | 3.7 秒 | 同上 |
| 5 | 23.4 秒 | 16.3 秒 | 11.3 秒 | 3.5 秒 | 同上 |
| 中央値 | 26.8 秒 | 16.7 秒 | 11.6 秒 | 3.5 秒 | |

CodeRabbit の指摘で、取消しの読取りを判定の直前に戻し、UNKNOWN の待機の前に先に読んだ答えを捨てるようにした後、同じ条件で交互に 3 回ずつ測り直した（load 3〜17。ほかの作業と重なり、上の表より重い）。項目は旧と新ですべて同じだった。

| 回 | 旧 合計 | 旧 gh | 新 合計 | 新 gh | 新の batch |
|---|---|---|---|---|---|
| 1 | 32.7 秒 | 19.8 秒 | 21.3 秒 | 5.7 秒 | 4 回、先読み 30・未使用 0 |
| 2 | 37.2 秒 | 18.6 秒 | 21.3 秒 | 5.3 秒 | 同上 |
| 3 | 33.6 秒 | 18.1 秒 | 19.4 秒 | 5.2 秒 | 同上 |
| 中央値 | 33.6 秒 | 18.6 秒 | 21.3 秒 | 5.3 秒 | |

- 1 回あたり約 15 秒の短縮（load が高いと約 12 秒）。1 件で 2 回走るので約 0.5 分で、この段の中央値 5.3 分の 1 割ほどにあたる（段の時間としては未測定）。
- 旧は gh を 30 回、1 回ずつ順に起動した。新は batch（最初の表では 3 回、13・7・10 本。直した後は取消しを別に読むので 4 回）で同じ 30 回を読み、判定が使った読取りの数（ghCalls）は 30 で変わらない。
- 残る約 8 秒は手元の処理。git が 4.2 秒（`merge-base --is-ancestor` が別々の commit に 48 回で 2.2 秒）、残りが JS。
