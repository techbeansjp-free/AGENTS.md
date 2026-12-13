# 研究グラフの比較試験器（#2220）

GraphQLite（SQLiteのグラフ拡張）と標準SQLiteの再帰CTEで、研究記録の問い合わせQ1〜Q8が同じ答えを返すかを、どちらにも依存しない固定oracleで確かめる。あわせて、再構築・故障注入・トランザクション・性能と容量を測る。研究計画（仮説・合格条件・閾値の案・手順）は[計画](../../docs/evidence/2220-graphqlite-study/README.md)にある。

開発用の評価資産であり、配布物（`package.json`の`files`）に入れない。外部のnpm packageは使わず、Node.jsの`node:sqlite`だけで動く（Node 24で確認。Node 22.13は未実測）。GraphQLiteの拡張fileはこのrepositoryに置かない。

## ファイル

| file | 役割 |
| --- | --- |
| `run.mjs` | 試験器のCLI（`check`・`validate-cypher`・`perf`・`dump-fixture`） |
| `graph-lib.mjs` | 正本のDDL、UUIDの変換、型付きの比較、CTE・Cypherの実行、投影、論理digest |
| `projector.mjs` | 投影の世代を一時fileに作り、commitして閉じてからrenameで公開する。正本のdigestが違う世代は使わない |
| `crash-child.mjs` | 故障注入用の子process（`check`が起動する） |
| `fixture.mjs` | 手で設計したgolden fixtureと、seed固定の合成fixture |
| `oracle.mjs` | SQLもグラフ拡張も使わない素朴なJS実装のoracle（合成fixtureの期待値） |
| `oracle/golden-expected.json` | golden fixtureの期待値。問い合わせの定義とfixtureの定義だけから手で書いた |
| `queries/Q<n>.sql`・`queries/Q<n>.cypher` | 問い合わせの標準SQLite版（再帰CTE）とCypher版。`-- part:`・`// part:`の行で部分問い合わせと列（`uuid`か`typed`）を宣言する |

## 使い方

GraphQLiteの拡張は、計画で固定した版のfileを取得し、**`graphqlite.dylib`（Linuxは`graphqlite.so`）という名前で**置く。`node:sqlite`の`loadExtension(path)`は入口の関数名を受け取らず、SQLiteがfile名から入口名を作るため、配布時の名前（`graphqlite-macos-x86_64.dylib`）のままではロードできない。試験器はSHA-256を計画の固定値と照合し、違えばロードせずに止める（別の版を使うのは計画からの逸脱で、`--ext-sha256`で明示し記録する）。

```sh
export GRAPHQLITE_EXT=/path/to/graphqlite.dylib   # または各コマンドに --ext <path>

# 正確性・再構築・故障注入・トランザクション（時間は測らない）
node bench/research-graph/run.mjs check --sizes 1000,10000,100000 --seed 2220 --out check.json

# Cypherの文面の静的検査だけ（cypher_validate。グラフを読まず結果を見ない）
node bench/research-graph/run.mjs validate-cypher --out validate.json

# 性能・容量（他のbench・npm run qualityが動いていない時だけ）
node bench/research-graph/run.mjs perf --timing --confirm-quiet-machine --sizes 1000,10000,100000 --trials 30 --engine both --out perf.json

# fixtureの中身を見る
node bench/research-graph/run.mjs dump-fixture --fixture golden
```

`check`は、golden fixtureと、`--sizes`の各規模の合成fixtureについて次を行い、JSONを出す。

- CTE版の結果を期待値と比べる。golden fixtureでは、`oracle.mjs`の結果も手書きの期待値と比べる（oracle同士の照合）。
- 拡張があれば、正本を別のDB fileへ投影し、Cypher版の結果を同じ期待値と比べる。投影の論理digestが正本と一致するか（UUID文字列・型・NULL・Unicode・重複辺）、投影を消して作り直しても一致するか（再構築）を確かめる。
- golden fixtureでは、正本を変えた後に古い投影を開くと拒否されるか、拡張の接続でのBEGIN・ROLLBACK・COMMIT、投影の途中・commit前後・公開前後でのSIGKILL（前の世代がある場合と無い場合）を確かめる。
- 逆向きの再帰（Q5）が`links_by_target`索引を使い、`links`を全件走査しないことを`EXPLAIN QUERY PLAN`で確かめる（[ADR 0003](../../v05/ARCHITECTURE_DECISION_0003.md)の知見）。
- 正本が投影の前後で変わらず、拡張のschemaが正本に作られていないことを確かめる（投影が動かなかった場合は`not_run`）。

結果は項目ごとに`pass`・`fail`・`error`・`not_run`のどれかになる。拡張を渡さなければ方式B（GraphQLite）の項目はすべて`not_run`になり、`summary.verdict`は`incomplete`、終了値は3になる。`not_run`をpassとして扱わない。終了値は、すべてpassなら0、failがあれば1、errorがあれば2、passとnot_runだけなら3。不正な引数（`--engine`・`--fixture`の未知の値、整数でない`--seed`・`--trials`、1以上の整数の並びでない`--sizes`、空の`--ext`（環境変数へも落とさない）、64桁の小文字16進でない`--ext-sha256`、parseできない引数）は、何も実行せず終了値2で止める。拡張のpathが通常fileでない・読めない場合は、`extension.status`を`error`にした結果を出して終了値2にする。結果のJSONは、標準出力へ出す場合も最後まで書いてから終了する。同じ`--work`を使う`check`・`perf`は同時に1つだけ動く（`<work>/.run.lock`。在れば終了値2で止まる。SIGKILL等で残ったlockは、他に動いていないことを確かめてから手で消す）。

投影の世代は、正本の論理digestとは別に世代の識別子（`generation`、`asc_projection_meta`に残す）を持つ。障害の試験は、公開前に止まれば前の世代が、公開後に止まれば新しい世代が公開名にあることを、この識別子で確かめる。投影する記録・linkと投影のmetaに残す正本のdigestは、正本の同じ読取りtransactionで読む。

`perf`は、規模ごとに正本の作成時間・投影時間・DB fileの大きさ・RSS、Qごとの問い合わせ時間を試行数だけ記録し、生の値と中央値・P95を出す。各試行で全caseを、caseごとに接続を開き直すcold（接続を開く時間は`<方式>:cold-open`、その接続での問い合わせの時間は`<方式>:cold:<Q>`）と、同じ接続を使い続けるwarm（`<方式>:<Q>`）の両方で1回ずつ流す。方式の順序は試行ごとにseed固定の乱数で入れ替える。試験器の鮮度の確認（正本のdigestの再計算）はGraphQLiteの費用ではないので、coldの接続時間に含めず`graph:freshness-check`として別に記録する（正本を開いてdigestを計算する時間だけで、拡張のロード・投影のmetaの読取りを含めない）。投影は1件ずつの`cypher('CREATE …')`で行う（GraphQLiteの大量投入APIはPython・Rustのbindingにしか無い）ため、投影時間はこの試験器の方法での値である。1回目の試行で結果を期待値と照合し、`correctness`に残す（速くても誤った答えを比較に使わない）。照合が全件passなら`verdict`は`pass`で終了値0。1件でもpassでなければ、`verdict`を`fail`（終了値1）にし、誤った答えを返した方式・Qの時間（`<方式>:<Q>`と`<方式>:cold:<Q>`）の名前を規模ごとの`timingsNotComparable`に挙げる（`summary`からは消さない。比較に使わない）。RSSはprocess全体の値なので、方式ごとのRSSは`--engine cte`と`--engine graph`を別processで測る。

## 期待値の作り方

- golden fixture（記録66件・link78件）：UUID、型（integer 3・real 3.0・text '3'・integer 0・NULL）、NULLのstatus・executor_id、Unicode（日本語・NFCとNFDの「é」）、来歴の循環、複数経路、深さの境界（距離8と10）、重複辺、自己引用、別研究の記録、該当0件を含む。期待値は計画の定義から手で書き、どの実装の出力も写していない。
- 合成fixture：研究1件あたり約100記録を`generateFixture({seed, nodes})`で決定論的に作る。期待値は`oracle.mjs`が配列上の幅優先探索で求める。`oracle.mjs`はgolden fixtureで手書きの期待値と一致することを`check`が毎回確かめる。
