# 研究の記録を Git に置く部品（先行作業）

研究モードの記録を、Git の専用 branch に置く部品です。**配布物にも CLI・Skill・Hook にも接続していません。** 正本は branch の text で、SQLite はそこから作り直せる索引です。

## 置き場所

- 既定は、同じ repository の orphan branch `asc-research` です。`openStore({repo, branch})` の `repo` に別の研究用 repository を渡すこともできます。
- 書き込みは plumbing だけで行います（`hash-object`、一時 index への `update-index`、`write-tree`、`commit-tree`、期待する旧値つきの `update-ref`）。利用者の HEAD・index・作業 tree は変えません。branch を checkout している repository では開きません。
- git を呼ぶときは、親から受け継いだ `GIT_*` を捨て（`GIT_DIR`・`GIT_INDEX_FILE` で別の repository や利用者の index へ向かないように）、`core.fsync=committed`・`core.fsyncMethod=fsync` で object と ref を disk へ書きます。

## 記録の形（1 つの出来事を 1 file、足すだけ）

| path | 中身 |
| --- | --- |
| `records/R0012/research.json` | 研究の登録（`derived_from` に派生元） |
| `records/R0012/R0012.3/experiment.json` | 実験（枝番）の登録 |
| `records/R0012/R0012.3/runs/<run-id>/start.json` | Run の開始。commit と ref の更新が終わってから Run を始める |
| `records/R0012/R0012.3/runs/<run-id>/end.json` | Run の終了。1 つの Run に 1 つだけ |
| `records/R0012/corrections/<id>.json` | 訂正。元の file は変えない |
| `freezes/<番号>/<日時>-<種類>/freeze.json`・`uncommitted.patch` | 凍結の記録 |

- 番号は `R<NNNN>`、枝番は `R0012.3` です。branch にある最大の番号に 1 を足します。並行して登録しても、ref の更新で負けた側は新しい tip で数え直すので、番号は重なりません。
- 再試行は新しい Run で、`retry_of` に元の Run を書きます。派生は新しい番号で、`derived_from` に元を書きます。
- 既にある path には書きません。並行する Run は別の file に書くので、ぶつかるのは ref だけで、負けた側は新しい tip の上で作り直します（回数と時間に上限があります）。

## 凍結（`freeze`）

`research/R0012.3/20261227T031500Z-<plan|mid|result|report>` の annotated tag を、次を含む commit に打ちます。

- その時点の branch の全記録
- 生データの SHA-256・大きさ・取得元の一覧（原本は内容 hash の保存先 `cas.mjs` にあり、照合してから書きます）
- 環境：OS/CPU、Node、Git、lock file の hash、モデルの ID、seed、イメージの digest。渡されなかった値は `missing` に名前を書き、推測やゼロで埋めません
- コードの完全な SHA と、HEAD から作業 tree までの差分の patch（追跡していない file を含み、ignore した file は含みません。一時 index で作るので、利用者の index は変えません）

次の場合は、何も書かずに断ります。

- 名前が文法に合わない、または `git check-ref-format` が断る（`:` を含む ISO の時刻など）
- 同じ名前の tag が手元にある。`remote` を渡せば、その remote にあるかも `ls-remote` で確かめます
- 索引の検査に通らない（下記）
- 書く内容に秘密らしい値がある（`secrets.mjs`。規則・path・行だけを返し、値は返しません）

手元の tag は、同じ OS の利用者が付け替えられるので、凍結の根拠にしません。tag の保護を設定した remote へ push した時点を凍結済みと呼びます。この部品は push しません。push の前には `prePushCheck` で、remote にまだない blob を検査します。

## 索引（`record-index.mjs`）

`rebuildIndex(store, dbPath, {casRoot})` は branch の tip から SQLite を作り直します。次のどれかがあれば、索引を書かずに `INTEGRITY` で失敗します（前の索引はそのまま残ります）。

- 履歴に、file の削除・変更・種類の変更がある（足すだけになっていない）
- 読めない file、path と中身が合わない file
- ぶら下がった参照（開始のない終了、研究のない実験、`retry_of`・`derived_from`・訂正の先・凍結の番号が無い、凍結の記録のない研究 tag）
- 原本が無い・壊れている・大きさが違う。原本を参照しているのに保存先を渡していない

索引は作ったときの tip と研究 tag の一覧を持ちます。`indexStatus` は、branch か tag が動いていれば `stale` を返し、`assertIndexFresh` は確定の処理を通しません。`logicalDump` は、作った日時などを除いた行の一覧で、索引を消して作り直しても同じになります。

## 限界

- 同じ OS の利用者は、branch・tag・保存先・この部品のどれでも変えられます。検査で分かるのは、記録の形と参照がそろっていることまでです。
- 秘密の検査は、知られた形の token を探すだけです。見つからないことは、秘密が無いことの証明になりません。
- 原本を持たない clone（fetch しただけ）では、原本を参照する記録の索引は作れません（失敗させます）。
- 別の clone で同時に番号を取ると、同じ番号になり得ます。push の時点で branch が食い違うので、統合の手順は未実装です。
