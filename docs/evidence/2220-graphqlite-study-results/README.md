<!-- evidence-summary: 正確性は合格・性能は未実行。GraphQLite v1.0.0と標準SQLite再帰CTEの両方式が、golden fixtureとseed 2220〜2222×1,000〜100,000ノードの全caseで期待値と完全一致し、再構築・故障注入・トランザクション・正本の保全もすべて合格した（Node 24・macOS x86_64のみ） -->

# 2220-graphqlite-study-results：GraphQLite対標準SQLite再帰CTEの比較の結果

[事前登録した計画](../2220-graphqlite-study/README.md)の手順0〜3を実行した結果である。計画・試験器・期待値・合格条件は実行の前に固定したもので、この実行では変えていない（計画からの逸脱は無い）。

- 実行日：2026-12-11（UTC 00:31〜）
- 実行者：計画を書いた担当と別のsubagent。repositoryのfileを変えずに実行した。
- 計画の固定版：commit `2785e13d8`（「ownerの決裁（測定前）」を足したcommit）。手順0で、`bench/research-graph/`と計画に未commitの変更が無いこと、最後に変えたcommitがこの版であること、24 fileのSHA-256が計画の表と全行一致することを確かめた。
- 拡張：GraphQLite v1.0.0の`graphqlite-macos-x86_64.dylib`を新しい空のdirectoryへ取得し、SHA-256 `cc4c8e36ee66b4c14edc51442a5ab5063e5abf777284f291bb3081c555ccbfe4`（固定値と一致）を確かめて`graphqlite.dylib`に名前を変えて使った。各JSONの`extension`は`status: ok`・`overriddenSha256: false`。
- 環境：Node v24.11.0、SQLite 3.50.4、macOS（Darwin 25.6.0）x86_64、Intel Core i7-1068NG7。試験器の`harnessVersion`は2。
- 生の結果：[raw/](raw/)（`validate.json`、`check-2220.json`・`check-2221.json`・`check-2222.json`）。

## 結果

### 手順2：Cypherの文面の静的検査

`validate-cypher`は終了値0、判定`pass`。26件のすべてで`cypher_validate()`が妥当と返した。

### 手順3：正確性・再構築・障害・トランザクション

| seed | 終了値 | 判定 | pass | fail | error | not_run |
| --- | --- | --- | --- | --- | --- | --- |
| 2220 | 0 | pass | 370 | 0 | 0 | 0 |
| 2221 | 0 | pass | 370 | 0 | 0 | 0 |
| 2222 | 0 | pass | 370 | 0 | 0 | 0 |

各seedの実行は、golden fixture（記録66件・link78件、25 case）と、合成fixture3規模（各45 case）を含む。

| seed | 1,000ノード | 10,000ノード | 100,000ノード |
| --- | --- | --- | --- |
| 2220 | 記録980・link 1,534 | 9,800・15,449 | 98,000・153,328 |
| 2221 | 980・1,553 | 9,800・15,288 | 98,000・153,102 |
| 2222 | 980・1,561 | 9,800・15,333 | 98,000・153,354 |

- **正確性（G03）**：CTE版・Cypher版とも、全fixtureの全case・全部分で期待値と完全一致した（不一致0）。golden fixtureでは`oracle.mjs`の結果も手書きの期待値と一致した。**Cypher版の結果を観測したのはこの実行が初めてである。**
- **投影の忠実さ**：投影の論理digest（UUID文字列・型・NULL・Unicode・重複辺）が、全fixtureで正本と一致した。UUIDの往復も一致した。
- **再構築**：投影を消して作り直した世代が、全fixtureで正本と一致した。
- **古い投影の拒否**：正本を変えた後に古い投影を開くと、`stale`として拒否された。
- **トランザクション**：拡張の接続で、BEGIN前0件→transaction内1件→ROLLBACK後0件→COMMIT後1件だった。
- **故障注入（G05）**：前の世代が無い場合と有る場合のそれぞれで、ノードの投入後・辺の投入後・公開前・公開後の4点でSIGKILLした8件がすべて合格した。公開前に止めた場合、前の世代が無ければ公開名に投影は無く（`missing`）、有れば前の世代のまま開けた。公開後に止めた場合は新しい世代が開け、正本と一致した。どの場合も正本は変わらなかった。公開前に止めた場合は一時file（`knowledge.db.tmp`と、その途中のjournal）が残った。次の投影がそれを片付けるかは、この試験の範囲外で、確かめていない。
- **索引の使用**：Q5の逆向きの再帰は`SEARCH l USING COVERING INDEX links_by_target`で、`links`の全件走査は無かった。
- **正本の保全**：全fixtureで、投影の前後で正本が変わらず、拡張のschemaが正本に作られなかった。

## 実行しなかったこと・確かめられなかったこと

- **手順4（性能・容量）**：未実行。同じ機械で別のsessionの`npm run quality`が動いており、時間の計測に適さないため、計測の可能な時間を待っている。性能の閾値の判定（ownerの決裁の4点のうち正確性以外）は、まだ無い。
- **手順5（Node 22.13）**：未実行。この機械に22.13系のNodeが無い（`nodenv`にあるのは16・18・20・24系）。
- 実行中の機械のload averageは50〜80で、別のsessionの負荷があった。時間を測る試験ではないので、正確性の判定には影響しない。100,000ノードを含む1 seedの`check`は約10〜25分かかったが、負荷のある中での値で、性能の比較には使わない。
- 計画の「確かめられなかったこと」のうち、macOS 26より前でのロード、他OS・CPU、sourceからのbuildとreleaseのbinaryの一致、ライセンスの網羅的な確認、OSVのpackage名の確認は、この実行の対象外で、まだ確かめていない。
- G06（統合）・G07（安全）・G09（復元）・G10（ASC結合）・G12（LLMでの実用価値）は計画のとおり対象外。

## 結論（正確性の範囲）

固定版のGraphQLite v1.0.0は、この機械とNode 24で、Q1〜Q8について標準SQLiteの再帰CTEと同じ答えを返し、計画の正確性・再構築・障害・トランザクション・正本の保全の合格条件をすべて満たした。採否は、性能・容量の結果と、上の確かめていない項目を合わせて決める。正確性だけで採用を決めない。
