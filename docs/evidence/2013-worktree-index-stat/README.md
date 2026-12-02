<!-- evidence-summary: worktree-create直後の最初のgit statusの速度（#2013）。修正（read-treeの後にfilter driverを無効にしてupdate-index --refreshでindexのstat情報を埋める）と測定の計画。測定は未実施 -->
# worktree-create直後の最初の`git status`の速度（#2013）

開発時の検証資料であり、配布対象に含めない。記載のcommit・版に対する記録で、現行仕様の正本ではない。通常のASC実行時に読み込ませない。

**状態：修正とテストは済み。時間の測定は未実施**（測定の機器で別の負荷の高い測定が動いていたため、計画を固定して待っている）。以下の「原因」は測定で確かめるまで推論である。

## 1. 修正

作成の最後（`read-tree`の後）に、`git update-index -q --refresh`でindexに各fileのstat情報を書く（`src/migration.mjs`の`refreshIndexStat`）。

- 推論の原因（#1957）：`read-tree`で作るindexにはstat情報が無い（ctime・mtimeが0）。最初の`git status`は全fileを読み直してhashし、indexを書き直す。通常の`git worktree add`はcheckoutの時にstat情報を書くので速い。
- 修正は、その最初の`git status`が行う読み直しとhashを、作成の中で1回行うものである。違いは1点で、filter driverを動かさない。設定にある全driverの`clean`・`smudge`・`process`を空、`required`を`false`にして実行する（`GIT_CONFIG_COUNT`等の環境変数で渡すので、`=`や`.`を含むdriver名も1つのkeyのまま渡る）。書き出したfileはblobそのものなので、filterを通さずにhashすればblobと一致し、stat情報が書かれる。
- 出力：`worktree-create`のJSONに`indexStat`を加えた（後方互換の追加）。書けたら`refreshed`、失敗したら`skipped`と`indexStatReason`（Gitの操作名と失敗の種類だけ。stderrは含めない）。`v05/USAGE.md`に説明を加えた。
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

未実施。
