<!-- evidence-summary: worktree-create直後の最初のgit statusの速度（#2013）。修正（read-treeの後にfilter driverを無効にしてupdate-index --refreshでindexのstat情報を埋める）と測定。原因（indexのstat情報の欠落）は確認済み。修正後の最初のgit statusはA2以下。作成＋最初のgit statusの中央値は合成で現行より短く、このrepoでは15回の追加の測定でも0.05秒（1.6%）長く、基準2の後半は未達。ownerの判断待ち -->
# worktree-create直後の最初の`git status`の速度（#2013）

開発時の検証資料であり、配布対象に含めない。記載のcommit・版に対する記録で、現行仕様の正本ではない。通常のASC実行時に読み込ませない。

**状態：修正・テスト・測定は済み。** 結果と基準の判定は「4.」にある。

## 1. 修正

作成の最後（`read-tree`の後）に、`git update-index -q --refresh`でindexに各fileのstat情報を書く（`src/migration.mjs`の`refreshIndexStat`）。

- 推論の原因（#1957）：`read-tree`で作るindexにはstat情報が無い（ctime・mtimeが0）。最初の`git status`は全fileを読み直してhashし、indexを書き直す。通常の`git worktree add`はcheckoutの時にstat情報を書くので速い。
- 修正は、その最初の`git status`が行う読み直しとhashを、作成の中で1回行うものである。違いは1点で、filter driverを動かさない。設定にある全driverの`clean`・`smudge`・`process`を空、`required`を`false`にして実行する（`GIT_CONFIG_COUNT`等の環境変数で渡すので、`=`や`.`を含むdriver名も1つのkeyのまま渡る）。書き出したfileはblobそのものなので、filterを通さずにhashすればblobと一致し、stat情報が書かれる。
- 出力：`worktree-create`のJSONに`indexStat`を加えた（後方互換の追加）。書けたら`refreshed`、失敗したら`skipped`と`indexStatReason`（失敗したGitのcommand（`config`か`update-index`）と失敗の種類だけ。stderrは含めない）。`v05/USAGE.md`に説明を加えた。
- 従来との違い（独立レビューのL2）：filterを通さずにhashするので、利用者の`clean` filterが冪等でない（blobを通すと内容が変わる）fileも、変更されるまでcleanと表示される。従来は最初の`git status`がmodifiedと示し得た。fileのbyteはどちらもblobと同じで、commit・差分の正しさは変わらない。LFSのような冪等なfilterでは差は出ない。
- テストの重複（独立レビューのL3）：追加のfilterのテストは、既存の`does not execute source filters`（作成中のsmudge）と対象の段階が違う（refreshの中のclean・process・hook）ため、別に残す。CLIのテスト（`never repurposes branches`）の`indexStat`の検査は、出力JSONに項目が出ることを確かめる唯一の箇所なので残す。filterのテストはWindowsではshellのmarkerを使えずskipする。Windowsでの無効化はCIでも確かめていない（未確認）。
- 確認済み（このmachine、Git 2.50.1（Apple Git-155）、テストの小さなrepository）：indexと同じ秒に書いたfileは、stat情報があっても次の`git diff-files`で内容を読み直された（「racily clean」の判定が秒の単位で働く）。このためテストは`git diff-files`ではなく`ls-files --debug`のstat情報とfileの`lstat`を比べる。
- 推論・未確認：作成の最後の約1秒に書いたfileは、修正後も最初の`git status`で読み直される。通常の`git worktree add`（A2）でも同じなので、範囲の比較への影響は小さいと見込む。測定で確かめられれば「4. 結果」に書く。

## 2. 安全条件を変えていないこと

| 条件（`skills/asc/references/workspace.md`、`v05/USAGE.md`） | 修正後 | 確かめるテスト（`test/test_migration.mjs`） |
| --- | --- | --- |
| `ls-tree`の全entryの検査 | 変えていない。追加の処理は`read-tree`の後だけ | 既存の#1972・mode・名前の拒否のテスト |
| 既存のbranch・pathを上書きしない | 変えていない。`update-index`はindexだけを書き、worktreeのfileを書かない | 既存の`never repurposes branches`、追加の「blobのbyteが変わらない」 |
| checkoutのfilter・hookを動かさない | filter driverは全部無効にして実行。hook（`core.hooksPath`）とfsmonitorは従来どおり`gitOutput`で無効 | 追加の`runs no filter driver or hook`（`clean`・`smudge`・`process`・`=`を含むdriver名・`post-index-change` hook）、既存の`does not execute source filters` |
| 途中失敗の作業先を残す | 変えていない。stat情報の書込みが失敗しても（例：大きなrepositoryでのtimeout）、`read-tree`のindexのまま作成は成功し（従来と同じ状態）、`indexStat: "skipped"`と理由を出す | 追加の`a failed index stat refresh leaves a correct worktree` |

## 3. 測定の計画（測定の前に固定）

- 方式（同じ回で3つ）：A＝修正前の`worktree-create`（main `39d56dc38`を`git archive`で一時directoryへ展開したもの）、A2＝`git worktree add -b <branch> <path> HEAD`（#1957のA2）、F＝この修正の`worktree-create`。
- 対象：このrepositoryを`git clone --no-hardlinks`した一時repository（`real`）と、20,020 fileの合成repository（`synth`、10 MiBの乱数file 20個と約0.7 KBのtext file 20,000個（100 directory）。`measure.mjs make-synth`で作る）。どちらもAPFSのData volumeの一時directoryに置く。
- 回数：各方式・各対象5回（基準は3回以上）。順序は回ごとに回す（A→A2→F、F→A→A2、A2→F→A）。
- 各試行の前に、1分平均の負荷が8以下になるまで待ち、`sync`する。負荷と待った時間を記録する。
- 記録：作成の時間、直後の`git status --porcelain`の時間（1回目と2回目）、cleanか。作ったworktreeとbranchは測定用の一時repositoryの中でだけ消す。
- 判定：
  - 基準1（原因）：Aの最初の`git status`が遅く、F（違いはstat情報の書込みだけ）の最初の`git status`がA2と同程度なら、原因を確認済みとする。
  - 基準2：両対象で、Fの最初の`git status`の範囲（最小〜最大）がA2の範囲と重なる。かつ、Fの作成＋最初の`git status`の中央値が、Aの中央値以下。
  - 満たさなければ、測定値と理由を記録し、修正の採否を判断し直す。
- 手順（例。`$T`は測定用の一時directory）：

```sh
git -C <repo> archive 39d56dc38 | tar -x -C "$T/asc-base"   # 修正前のCLI
git clone --no-hardlinks <repo> "$T/real"
node measure.mjs make-synth "$T/synth"
node measure.mjs run "$T/result.jsonl" 5 8 "$T/asc-base" <この作業worktree> "$T/real" "$T/synth"
```

生の結果（`result.jsonl`）はcommitせず、要約の表だけをここに書く。

## 4. 結果

### 条件

| 項目 | 値 |
| --- | --- |
| 日時 | 2026-12-03 0:23〜0:27（JST）、1回の実行で全試行 |
| 機器 | macOS 26.7.3（25G342）、x86_64、APFSのData volume（一時directoryは`/private/tmp`の下） |
| Node・Git | Node.js 20.12.2、Git 2.50.1（Apple Git-155） |
| A | main `39d56dc38`の`git archive`。F：この作業branchの`8f079d26d` |
| real | このrepositoryの`--no-hardlinks` clone（HEAD `39d56dc38`）。5,036 file、77,976,172 byte |
| synth | `measure.mjs make-synth`。20,020 file、223,642,200 byte |
| 負荷 | 各試行の前の1分平均で3.1〜4.2。8を超えて待った試行は無い |

全試行で、1回目・2回目の`git status --porcelain`はcleanだった。

### 時間（秒、各5回）

| 対象 | 方式 | 作成 | 最初の`git status` | 2回目の`git status` | 作成＋最初の`git status`（中央値） |
| --- | --- | --- | --- | --- | ---: |
| real | A | 3.01、2.70、2.55、2.59、2.47 | 0.74、0.66、0.65、0.63、0.62 | 0.09〜0.11 | 3.22（3.10〜3.75） |
| real | A2 | 1.64、1.41、1.44、1.50、1.32 | 0.33、0.43、0.36、0.22、0.25 | 0.09〜0.25 | 1.79（1.57〜1.97） |
| real | F | 3.57、3.46、3.24、3.08、3.11 | 0.12、0.17、0.11、0.16、0.19 | 0.09〜0.11 | 3.35（3.24〜3.69） |
| synth | A | 11.47、5.66、5.50、5.31、5.42 | 1.74、1.74、1.88、1.69、1.72 | 0.07〜0.08 | 7.38（7.00〜13.20） |
| synth | A2 | 4.57、3.31、3.30、3.38、3.29 | 0.13、0.19、0.27、0.24、0.12 | 0.08〜0.20 | 3.57（3.41〜4.70） |
| synth | F | 7.16、7.42、7.27、7.10、7.17 | 0.08、0.08、0.08、0.08、0.08 | 0.08 | 7.25（7.17〜7.50） |

この回の値は#1957の値（例：synthのAの作成の中央値46.3秒）より大幅に小さい。#1957の時は他のAgentが同時に動いていた。そのため、#1957の値とは比べず、同じ回の値どうしで判定する（Issueの基準2のとおり）。

### 補助の確認（判定には使わない）

同じ機器で、Aで作ったworktreeに`read-tree HEAD`を繰り返してstat情報を消し、書込みの手段を3回ずつ比べた。

| 手段 | real | synth |
| --- | --- | --- |
| `update-index -q --refresh`（Fの手段） | 0.51〜0.57秒 | 1.67〜2.08秒 |
| `status --porcelain -uno` | 0.52秒 | 1.55〜1.73秒 |
| `add --refresh`（`core.preloadIndex=true`） | 0.52〜0.54秒 | 1.62〜1.65秒 |

どれも、その後の`git status`は0.09〜0.15秒だった。手段を変えても費用はほぼ変わらない。

### 追加の測定の計画（進行役の判断、測定の前に固定）

5回の結果では、realで基準2の後半（作成＋最初の`git status`の中央値がAより長くならない）が0.13秒だけ未達だった。そこで、これを推論で済ませず、realだけで追加の測定を行う。5回の結果は置き換えず、上の表に残す。基準2の後半の判定には、15回の結果を使う。

- 対象と方式：realで、AとFだけ。
- 回数：各15回。順序は回ごとに入れ替える（A→F、F→A）。
- 方法：負荷が8以下になるまで待つこと、`sync`、作り方は上と同じ。
- 実行：`MEASURE_METHODS=A,F node measure.mjs run <out.jsonl> 15 8 <asc-base> <この作業worktree> <real>`
- 判定：基準の文言どおり、Fの作成＋最初の`git status`の中央値が、Aの中央値以下であること。
- 判定後のPR：満たせば`Closes #2013`で準備する。満たさなければ`Relates to #2013`のままとし、ownerへの確認の材料をまとめる。

基準2の前半の読み方（進行役の解釈）：完了の基準の意図は「A2と同程度に速い」ことである。そのため、FがA2より速い側に外れる場合は満たすと読む。遅い側に外れた場合だけ未達とする。

### 追加の測定の結果（real、A・F各15回）

| 項目 | 値 |
| --- | --- |
| 日時 | 2026-12-03 1:51〜1:53（JST） |
| A・F | Aはmain `39d56dc38`。Fは作業branchの`b1d4d66`（`src/`は`700f7dc`と同じ） |
| 負荷 | 1分平均で3.3〜5.1。待った試行は無い |
| status | 全試行clean |

| 方式 | 作成 | 最初の`git status` | 作成＋最初の`git status`（15回） | 中央値 |
| --- | --- | --- | --- | ---: |
| A | 2.39〜2.63（中央値2.49） | 0.59〜0.68（中央値0.60） | 3.25、3.18、3.20、3.24、3.17、3.09、3.02、3.00、3.08、3.05、2.98、3.04、3.09、3.03、3.09 | 3.09 |
| F | 2.95〜3.25（中央値3.01） | 0.10〜0.22（中央値0.10） | 3.19、3.39、3.26、3.23、3.14、3.07、3.07、3.10、3.09、3.05、3.19、3.11、3.19、3.11、3.20 | 3.14 |

2回目の`git status`は、AもFも0.08〜0.10秒だった。同じ回の組（A・Fが隣り合う試行）で、FがA以下だったのは15組中4組だった。

### 基準の判定

- 基準1（原因）：**確認済み。** Aの最初の`git status`は、2回目より遅い（real 0.62〜0.74秒と0.09〜0.11秒、synth 1.69〜1.88秒と0.07〜0.08秒）。stat情報を書く点だけが違うFでは、最初の`git status`が2回目と同じ速さになった（real 0.11〜0.19秒、synth 0.08秒）。計画の判定（「FがA2と同程度」）に加えて、2回目の`git status`とも比べた。FがA2より速い側に外れたため、A2とだけ比べると「同程度」と言えないからである（独立レビューのL4）。
- 基準2の前半（最初の`git status`がA2と同程度）：**A2以下。ただし範囲は重ならない。** Fの範囲（real 0.11〜0.19秒、synth 0.08秒）は、A2の範囲（real 0.22〜0.43秒、synth 0.12〜0.27秒）より下にある。「範囲が重なる」の文言には当たらないが、Fの方が速い側に外れている。
  - 推論：A2が遅い理由は、checkoutの最後に書いたfileが、indexと同じ秒の「racily clean」として読み直されるためと考える。2回目はA2も0.09〜0.25秒だった。
- 基準2の後半（作成＋最初の`git status`の中央値が、Aより長くならない）：**15回の追加の測定でも、realは満たさない。** Fの中央値は3.14秒で、Aの3.09秒より0.05秒（約1.6%）長い。FがA以下だったのは15組中4組で、Fの方が一貫して少し長い。以下は5回の測定での判定で、記録として残す。
  - synthは満たす（7.25秒と7.38秒）。ただし差（0.13秒）はrealと同じ大きさで、5回では区別できない（独立レビューのL4）。
  - **realは満たさない。** 0.13秒（約4%）長い（3.35秒と3.22秒）。範囲は重なる（Fは3.24〜3.69秒、Aは3.10〜3.75秒）。
  - 理由（確認済み）：Fは、最初の`git status`が行っていたhashを作成の中へ移したものである。作成が延びた分（中央値で、real +0.65秒、synth +1.67秒）は、Aの最初の`git status`の費用（real 0.65秒、synth 1.74秒）とほぼ同じだった。補助の確認でも、手段による費用の差は見られなかった。
  - このため、realの0.13秒の差は、移した費用と測定の揺れの範囲と考える（推論）。5回で区別できる差ではない。
- racy gitの見込み（「1.」の推論）：**この測定では影響を観測しなかった。** Fの最初の`git status`は、2回目と同じ速さだった。

**判断が要る点：**
- 基準2の後半は、realで中央値が0.13秒上回った。
- 前半は、FがA2より速い側に範囲が外れた。
- 修正を採るか、基準の文言をどう読むかは、進行役・ownerが判断する。
- 判断が済むまで、PRは閉じるkeywordを付けずに`Relates to #2013`とする（独立レビューのM1）。
- 15回の追加の測定でも基準2の後半を満たさなかった。このため、PRは`Relates to #2013`のままとし、ownerに次の材料で判断を伺う。
  - 差の大きさ：realで、作成＋最初の`git status`の中央値が+0.05秒（+1.6%）。synth（5回）では−0.13秒。最初の`git status`は、realで0.60秒から0.10秒に、synthで1.74秒から0.08秒に短くなった（A2以下）。
  - 仕組み上の理由（確認済み）：Fは、最初の`git status`が行っていた全fileのhashを、作成の中へ移したものである。hashの費用は手段によらずほぼ同じだった（補助の確認）。
  - Fに加わった費用：Gitの子processが2つ増えた（`config --list`と`update-index`）。差の0.05秒は、この起動の費用に当たると考える（推論、未確認）。
  - 費用の位置：hashの費用が、利用者が最初に操作する時ではなく、作成の中に移る。並行して作業場所を作るとき、作成の直後に待つ時間は無くなる。合計の時間は、realでわずかに長く、synthで短い。
  - 選択肢（ownerの判断）：(a)このまま採る（基準2の後半を「区別できる程度に長くならない」と読み替える）。(b)子processを1つにまとめる等で、0.05秒を減らせるかを試す（未試行。`config --list`を省くとfilterの無効化が成り立たない）。(c)採らずに閉じる（Issueの「直すと条件を満たせない場合は記録して閉じてよい」）。
