<!-- evidence-summary: 事前登録の計画（実行済み。結果は[2220-graphqlite-study-results](2220-graphqlite-study-results/)：正確性は両方式とも合格、性能はGraphQLiteが4基準のうち3つで不合格）。GraphQLite v1.0.0と標準SQLite再帰CTEをQ1〜Q8・独立oracle・再構築・故障注入・性能で比べる計画と試験器を、実行前に固定した -->

# 2220-graphqlite-study：GraphQLite対標準SQLite再帰CTEの比較研究（研究計画）

**実行後の注記（2026-12-13）：** この計画は2026-12-11に実行した。結果と判定は[2220-graphqlite-study-results](../2220-graphqlite-study-results/README.md)にある。閾値・試行数は測定前にownerが承認した（下の「ownerの決裁（測定前）」）。Node 22.13での手順2・3も実行した（結果の「手順5」）。この注記より下の本文（「計画のみ・未実行」「案・未承認」「この機械にNode 22.13が無く」等の記述を含む）は、実行前に固定した計画のまま書き換えていない。実行後に変えた点は、末尾の「実行後の注記」に記す。

**状態：計画のみ・未実行。** この文書は結果を観測する前に固定する事前計画であり、比較の結果ではない。計画をcommitした後に、別の担当が下の手順で実行し、結果を別の記録に残す。実行時に問い合わせ・期待値・合格条件を変える必要が出たら、それは計画からの逸脱として理由とともに記録し、この計画を上書きしない。閾値・試行数は**案・未承認**で、owner（[#2220](https://github.com/techbeansjp-free/AGENTS.md/issues/2220)の依存と未決、添付仕様のO-05・O-07）が測定前に決める。

- 対象：[#2220](https://github.com/techbeansjp-free/AGENTS.md/issues/2220) 受入D（最後の項：GraphQLiteの正式採用前に標準SQLite再帰CTEと比較する）。ownerの2026-12-11の例外（配布物・既存CLI/Skill/Hookに触れず、LLMを使わない範囲の先行）の(2)に当たる。
- 入力の仕様：添付仕様 `ASC-Research-Mode-Spec-v0.2.0.zip`（SHA-256 `6672d5f79e9d4d25af9a47a40ea7003eae232f90dc88c4c2162195b11747ec96`）の GraphQLite採用研究プロトコル（G01〜G12）、性能比較、グラフ投影、データモデル、オントロジー（関係表とQ1〜Q8）、前回の基礎試験の記録、未決O-05・O-07。仕様の本文・codeは転記せず、IDと要約だけを使う。
- 試験器：[bench/research-graph/](../../../bench/research-graph/README.md)（配布物に入らない）。
- LLMを使わない。token・費用の項目は対象外（下の「この計画で扱わない項目」）。

## 基準版

`node docs/evidence/shared-harness/baseline-pin.mjs --issue 2220 --markdown`（終了code 0）の出力。

| 項目 | 値 |
| --- | --- |
| 収集日時 | 2026-12-10T17:02:52.135Z |
| repository | techbeansjp-free/AGENTS.md |
| main（完全SHA） | `12ae22b9d4c21e90c223abc1cda558e12335329d`（GitHubのmainと一致） |
| 作業のHEAD | `9e09c65b6034386f08f73b142b3b5c5715163433`（baseを含まない） |
| 最新release | `v0.5.386`（2026-12-10T16:51:35Z）。tagのcommit `12ae22b9d4c21e90c223abc1cda558e12335329d`（baseと同じ） |
| tarball | `agent-skill-chain-0.5.386.tgz`（596356 byte）sha256 `659ccf27017da6f5ce57afa41754f4ef7747854b5e8f344de519763c3ada18ce`。SHA256SUMS・GitHubのdigestと一致、収録のpackage.jsonの`version`は0.5.386、`source-commit.txt`はtagのcommitと一致 |
| Host | claude 2.1.339 |
| Node・Git | Node v24.11.0、Git 2.50.1 |

| 種類 | 番号 | 状態 | 詳細 |
| --- | --- | --- | --- |
| Issue | #2220 | OPEN |  |

この比較はASCの配布物を使わないため、ASCの版は結果に影響しない。結果に効くのは、試験器のcommit（計画をcommitしたSHA）、GraphQLiteの固定版、Node・SQLiteの版、OS・CPUである。計画の作成はClaude Code（モデルID `claude-opus-5-5`）が行った。実行にモデルは関与しない。

## 研究課題と仮説

研究課題：研究記録の検索に、SQLiteのグラフ拡張GraphQLiteを使うと、標準SQLiteの再帰CTEと比べて、正確性・正本の保全・可搬性を損なわずに、問い合わせの記述と保守の負担を下げられるか。

- **H1（正確性）**：Q1〜Q8のCypher版が、固定oracleの期待集合とすべてのcaseで一致する。CTE版も同じ期待集合と一致する。
- **H2（再構築・障害）**：投影を消して作り直すと論理的に同じになり、投影の途中・commit前後・公開前後で強制終了しても、正本は変わらず、未完成・古い投影を正式に使わない。
- **H3（便益）**：問い合わせの記述・保守の負担が、依存を足す費用を上回る。**この計画では測らない**（下の「この計画で扱わない項目」）。この計画で測る問い合わせ文面の大きさ（文字数・行数）は参考値で、H3の判定には使わない。

H1・H2が満たされないこと、性能・容量が許容差を外れることは、それぞれ採用しない根拠になる。H1・H2が満たされても、それだけでは採用の根拠にならない（[ADR 0003](../../../v05/ARCHITECTURE_DECISION_0003.md)と同じく、より単純な基準方式に対する上積みを示す必要がある）。

## 比較対象

| 方式 | 内容 |
| --- | --- |
| A：標準SQLite再帰CTE | 正本（`records`・`links`、UUIDはBLOB 16 byte）に索引（`links(source_id,relation,target_id)`・`links(target_id,relation,source_id)`・`records(research_id,kind)`）を張り、`queries/Q<n>.sql`を直接流す。再帰の結合は`CROSS JOIN`で順序を固定する |
| B：GraphQLite固定版 | 同じ正本から、別のDB file（`knowledge.db`）へ全体を投影し、`queries/Q<n>.cypher`を`cypher_rows()`で流す。拡張は投影DBの接続にだけロードする |
| 代替候補（今回は挙げるだけ） | (1) 他のSQLiteグラフ拡張：候補名・版・ライセンスは未調査。Bが不採用か保留になったときに一次資料で選ぶ。(2) 拡張を使わず、正本の隣接表をJSに読み込んで有界BFSで探索する方式（旧v0.4の探索はこの形だった）。(3) Aだけで運用し、Cypher要件を未達として明示する暫定経路 |

AとBは、同じfixture・同じ意味の問い合わせ・同じOS/CPU・同じNode/SQLite・同じ計測器で比べる。Bの投影時間は検索時間と分けて記録し、検索だけの速さで全体の費用を隠さない。

## GraphQLiteの固定版

2026-12-10（UTC）に一次資料（GitHubのrelease・tag・source）で確かめた。

| 項目 | 値 |
| --- | --- |
| 版 | v1.0.0（2026-11-10公開、prereleaseではない。最新release） |
| 取得元 | release asset `graphqlite-macos-x86_64.dylib`：`https://github.com/colliery-io/graphqlite/releases/download/v1.0.0/graphqlite-macos-x86_64.dylib`。source：`https://github.com/colliery-io/graphqlite/archive/refs/tags/v1.0.0.tar.gz` |
| tag・commit | annotated tag object `9ecb23e6dd8089b463aba51fae9838f76a652c87` → commit `6210368cf4b0d02f595b2bbd7d12421a68113c26`（sourceはこのcommitで固定する） |
| SHA-256（dylib） | `cc4c8e36ee66b4c14edc51442a5ab5063e5abf777284f291bb3081c555ccbfe4`（974392 byte）。GitHub APIのasset digestと一致 |
| SHA-256（source tarball） | `528e730aad5c398e56280237d6a1fe6ed880235b8e82b67d1063fc3ac325966e`（取得したbyteの値。GitHubのarchiveはbyteが安定する保証が無いため、sourceの固定はcommitで行う） |
| ライセンス | MIT（tarballの`LICENSE`本文で確認。Copyright (c) 2025 GraphQLite Contributors）。拡張に組み込まれるsourceのうち`src/backend/runtime/gql_tzdata.c`はIANA time zone database（public domain）から生成と明記。`vendor/tck/`はopenCypher TCK（Apache-2.0、NOTICEあり）の試験用の写しで、拡張の`Makefile`のbuild対象に入らない。SQLiteのheader（`bindings/python/vendor/sqlite`、public domain）をbuildに使う |
| 依存 | dylibのリンク先は`/usr/lib/libSystem.B.dylib`だけ（`otool -L`）。SQLiteの関数は読み込み側のSQLiteから使う（`-undefined dynamic_lookup`）。実行時にSQLite 3.45以上が必要（公式のinstallation文書。同じ文書の別の節に3.35以上という記述もあり、文書内で食い違う） |
| ビルド方法（未実施） | `Makefile`の`extension`target。gcc（またはclang）・bison・flex・SQLiteの開発用headerが要る。macOSではHomebrewのbisonが要ると文書にある。sourceからbuildしたbinaryがreleaseのbinaryと一致するか（再現可能なbuildか）は確かめていない |
| binaryの性質 | `LC_BUILD_VERSION`の`minos`が**26.0**（macOS 26より前ではロードできない可能性が高い。未実測）。署名なし（`codesign`で`not signed at all`）。releaseのworkflowは`macos-latest`でbuildしている |
| 脆弱性・保守（2026-12-10時点） | GitHubのsecurity advisory 0件。OSVのPyPI・crates.ioの`graphqlite`への照会は0件（これらのpackage名がこのprojectのものかは確かめていない）。open issue 0件、最終commit 2026-12-10、release 33件（全pageを取得して数えた）、v1.0.0のCHANGELOGに正確性の修正が多数ある |

### この機械でのロード確認（動作確認だけ・比較ではない）

macOS 26.7.3（Darwin 25.6.0）・x86_64・Node v24.11.0（同梱SQLite 3.50.4）で、`new DatabaseSync(path, { allowExtension: true })`と`loadExtension()`を使った。

- 配布時の名前`graphqlite-macos-x86_64.dylib`のままでは**ロードできない**（`dlsym(..., sqlite3_graphqlitemacosx_init): symbol not found`）。SQLiteはfile名から入口名を作り、`node:sqlite`の`loadExtension(path)`は入口名を指定する引数を持たないため。`graphqlite.dylib`へ名前を変えて写すと、`graphqlite_test()`が成功し、`CREATE`した1件を`MATCH`で読み戻せた。利用者の導入手順と配布では、この名前の制約を扱う必要がある。
- 試験器の`validate-cypher`で、Q1〜Q8の全21部分と、投影・読み戻しの文面5件が`cypher_validate()`で`valid: true`になった。`cypher_validate()`はグラフを読まない静的検査で、問い合わせの結果は観測していない。

### Node 22.13（`engines`の下限）での可否

一次資料（Node v22.13.0の`doc/api/sqlite.md`と`CHANGELOG_V22.md`、`deps/sqlite/sqlite3.h`）によれば、v22.13.0で`node:sqlite`はflagなしで使え（"unflag sqlite module"）、`allowExtension`と`database.loadExtension(path)`が追加され（`added: v22.13.0`）、同梱SQLiteは3.47.2でGraphQLiteの要求（3.45以上）を満たす。v22.12.0では`--experimental-sqlite`が必要で`allowExtension`が無い。**この機械にNode 22.13が無く、実測していない。** 文書上は可能、実測では未確認とする。試験器は`readOnly`の接続も使うため、実行前に22.13でその可否も確かめる。

（実行後の注記：Node v22.13.0で手順2・3を実行し、Node 24と同じ結果だった。結果の「手順5」を参照。）

### 他のOS・CPU

Linux x86_64・aarch64、macOS arm64、Windows x86_64のassetがreleaseにあるが、**どれも未計測**。旧v0.4でもWindowsは対象外にしていた（下記）。対象OS・CPUの範囲はownerが決める。

## 前回のGraphQLiteの失敗を再発させない観点

旧v0.4はGraphQLite 0.6.1を固定のcatalog・digest・sizeで組み込み、repositoryの依存グラフを投影していた（[docs/reviews/94](../../reviews/94_課題1061ASC組み込みグラフ投影実装レビュー.md)）。その後、[ADR 0003](../../../v05/ARCHITECTURE_DECISION_0003.md)で標準経路への導入を保留した。今回の計画に入れた観点：

1. **価値を単純な基準と比べて示す。** ADR 0003の保留は、グラフの上積みを非グラフ基準に対して示せなかったことが理由で、判定の数値基準も測定前に固定していなかった。今回は基準方式Aを同じ条件で必ず測り、閾値をownerが測定前に決める。
2. **実物の拡張を通さない試験をpassに数えない。** 旧版の統合試験では、拡張のpath（`ASC_GRAPHQLITE_TEST_EXTENSION`）が未設定の環境で、実物の拡張を要する16 scenarioがskipされた記録が複数のレビューにある（[docs/reviews/113](../../reviews/113_課題1035merge-branchesの3役明記と警告base候補の限定レビュー.md)、[docs/reviews/177](../../reviews/177_課題1284delivery入力境界レビュー.md)）。試験器は拡張が無いとき方式Bの項目を`not_run`とし、全体の判定を`incomplete`（終了値3）にする。
3. **逆向きの再帰CTEの結合順。** ADR 0003で、plannerが`dst`側の索引を使わず全edgeを走査した例が記録されている。CTE版は`CROSS JOIN`で順序を固定し、試験器がQ5の`EXPLAIN QUERY PLAN`を毎回確かめる。
4. **対応OSの境界を偽らない。** 旧版はWindowsを対象外にしてfail closeした。今回もこの機械（macOS x86_64）以外は未計測と書き、結果を一般化しない。
5. **正本と投影を分ける。** GraphQLiteはロードした接続のDBに自分のschemaを作るため、拡張は投影DBにだけロードし、正本が変わらないこと・正本に拡張のtableが無いことを毎回確かめる。古い投影（正本のdigestが違う世代）は開かない。

## 問い合わせ群（Q1〜Q8）の定義

オントロジーの種別（Research、Protocol、Experiment、Run、Artifact、Observation、Metric、Analysis、Evidence、Claim、Criterion、Decision、ImplementationRef、Reproduction 等）と関係（DEFINES、PLANS、EXECUTED_AS、PRODUCED、DERIVED_FROM、SUPPORTS、CONTRADICTS、EVALUATED_AGAINST、INFORMS、AUTHORIZES、REPRODUCES、REPRODUCTION_RESULT、REFERENCES）で定義する。添付仕様のQ1〜Q8に対応させた、この研究で比べる最小の部分集合であり、研究モードの最終的な問い合わせ仕様ではない。

共通の約束：

- 結果は**集合**で比べる（行の順序と重複は比べない）。経路の数は比べない。
- 来歴の探索（DERIVED_FROM）は最大8辺、引用の探索（REFERENCES）は最大3辺。Cypherの可変長パターン（関係を繰り返さないtrail）と、CTEの深さ付き歩行は、深さの上限の中で到達するノードの集合が一致する（最短の歩行は単純な経路なので）。
- 始点の種別が違う（例：Q1にEvidenceのIDを渡す）ときは、すべて0件。
- UUIDは正規の小文字ハイフン付き文字列で比べる（正本はBLOB、グラフは文字列）。それ以外の値は型ごと比べる（integerの3、realの3.0、textの'3'は別）。NULLの属性は、グラフでは属性が無いものとして投影し、読むとnullになる。Unicodeは正規化しない（NFCとNFDの「é」は別の実行者）。
- 重複辺はlink_idが違う別の辺として投影する。Q1のevidence部分はlinkごとの行を返すので、重複辺は2行になる。

| ID | 問い（受入Dの言い方） | 引数 | 部分と列 | 定義 |
| --- | --- | --- | --- | --- |
| Q1 | 根拠の生データは何か | Claim | evidence(id, polarity, link_id)、upstream(id)、artifacts(id) | ClaimへSUPPORTS・CONTRADICTSするEvidenceとそのlink、それらのEvidenceからDERIVED_FROMを1〜8辺辿った記録、そのうちArtifact |
| Q2 | なぜ採用したか | Decision | claims、criteria、evidence、upstream、implementation（いずれもid） | DecisionへINFORMSするClaim、ClaimのEVALUATED_AGAINST先のCriterion、Claimを支持・反証するEvidence、Evidenceから来歴1〜8辺、DecisionがAUTHORIZESするImplementationRef |
| Q3 | 失敗した条件は | Research | runs(id, status) | Research→DEFINES→Protocol→PLANS→Experiment→EXECUTED_AS→Runのうち、statusがfailed・excluded・inconclusive・abortedのRunと、statusがNULLのRun（`unknown`として出す。欠測を成功にしない） |
| Q4 | 以前同じ条件で研究したか | Research | researches(id) | REFERENCESを向きを問わず1〜3辺辿って到達するResearch（自分を除く。途中の種別は問わない） |
| Q5 | この証拠の撤回がどの結論に影響するか | 任意の記録X | derived、evidence、claims、decisions、implementation | XからDERIVED_FROMを逆に1〜8辺辿った記録、そのうちのEvidenceとXがEvidenceならX、それらがSUPPORTS・CONTRADICTSするClaim、ClaimがINFORMSするDecision、DecisionがAUTHORIZESするImplementationRef |
| Q6 | 再現できるか | Run | reproductions(id, new_run_id, verdict) | RunをREPRODUCESするReproductionごとに、REPRODUCTION_RESULTのRun（無ければNULL）と判定（NULLは`unknown`） |
| Q7 | 実行者・条件で結果が違うか | Experiment | metrics(executor_id, run_id, metric_id, value) | ExperimentのRunの実行者、Run、RunがPRODUCEDしたMetricと値（型を保つ） |
| Q8 | 未検証・矛盾・欠損は | 研究ID | unsupported、contested、cycle、no_artifact | 研究に属する記録のうち、EvidenceからのSUPPORTSが無いClaim、SUPPORTSとCONTRADICTSの両方を受けるClaim、DERIVED_FROMを1〜8辺で自分に戻る記録（来歴の循環は不正）、DERIVED_FROMを1〜8辺でArtifactに届かないEvidence |

「反証は」はQ1のpolarityとQ8のcontested、「再現できるか」はQ6で扱う。Q4は引用（REFERENCES）での到達だけを扱い、条件（Condition・環境・引数）の一致による「同じ条件の研究」の探索は含まない。Q7は実行者ごとの計測値だけを扱い、条件・環境の差は含まない。どちらも、この比較で両方式が同じ答えを返すかを確かめるための代表であり、研究モードの問い合わせとして十分であることは示さない。

## 固定oracleとfixture

oracleは、グラフ拡張にもCTEにも依存しない。

- **golden fixture**（記録66件・link78件、`fixture.mjs`の`goldenFixture`）：UUIDv7の形のID、型（integer 3・real 3.0・text '3'・integer 0・NULL）、NULLのstatus・executor_id・研究ID、Unicode（日本語・絵文字・NFCとNFDの「é」）、来歴の循環（N3→N4→N3）、複数経路（Artifactへ2つのAnalysisから）、深さの境界（Artifactまでの距離がちょうど8と10）、重複辺（同じ支持を2本、同じPRODUCEDを2本、同じ引用を2本）、自己引用、引用の循環、別研究の記録（範囲外に漏れないか）、該当0件、孤立したArtifactを含む。
- **手書きの期待値**（`oracle/golden-expected.json`、25 case）：上の定義とfixtureの定義だけから手で書いた。どの実装の出力も写していない。
- **素朴なJS実装**（`oracle.mjs`）：SQLを使わず、fixtureの配列上の幅優先探索で定義どおりに計算する。CTE版・Cypher版の文面を参照しない。golden fixtureで手書きの期待値と一致することを毎回確かめたうえで、合成fixtureの期待値に使う。
- **合成fixture**（`generateFixture({seed, nodes})`）：研究1件あたり約100記録。seedで決まる乱数（mulberry32）で、来歴の循環、重複辺、NULL、型の違い、Unicode、引用の循環を一定の割合で含む。規模は1,000・10,000・100,000ノード（seed 2220で生成した記録数・link数は980・1,534、9,800・15,449、98,000・153,328）。問い合わせの引数は最初の3研究から決まった規則で選ぶ（各規模45 case）。

## 合格条件

| 試験（仕様のID） | 手順 | 合格条件 |
| --- | --- | --- |
| 正確性（G03） | golden fixtureと、seed 2220・2221・2222（案）×3規模の合成fixtureで、全caseの全部分をCTE版・Cypher版の両方で流す | 両方式とも、全case・全部分で期待集合と完全一致（不一致0）。1件でも不一致なら、その方式は不合格。Cypherの文面を直した場合は計画からの逸脱として記録し、直した後の文面で全caseをやり直す |
| ID・型（G02） | 投影を読み戻した論理digestを正本の論理digestと比べる | ノード数・辺数・digestが一致（UUID文字列、label、研究ID、status、executor_id、title、型付きの値、link_id・関係型・両端） |
| 再構築（G04） | 投影を消して作り直す | 作り直した投影の論理digestが正本と一致 |
| 古い投影（G05の一部） | 正本に1件足した後に、前の投影を開く | `stale`として拒否 |
| 障害（G05） | 投影の途中（ノード作成後・辺作成後、commit前）・commit後で公開前・公開後でSIGKILL。前の世代が無い場合とある場合 | 正本のdigestが変わらない。公開前に止まった場合は、前の世代が無ければ`missing`、あれば前の世代が正本と一致して開ける。公開後に止まった場合は新しい世代が正本と一致 |
| トランザクション | 拡張の接続でBEGIN→CREATE→ROLLBACK、BEGIN→CREATE→COMMIT | ROLLBACKでノード数が戻り、COMMITで1増える |
| 正本の保全 | 投影の前後で正本を比べる | 正本のdigestが同じで、正本に拡張のtableが無い（投影が動かなかった場合は`not_run`） |
| 逆向き再帰の計画 | Q5のderived部分の`EXPLAIN QUERY PLAN` | `links_by_target`を使い、`links`を全件走査しない |
| 配布・ライセンス（G01・G11） | 下の確認項目 | ownerが受け入れられると判断する（数値条件ではない） |

### 実行時に直してよいものと逸脱

- **配線の修正は許す**：`graph-lib.mjs`・`projector.mjs`・`run.mjs`・`crash-child.mjs`の、実行できない・例外で止まる等の不具合の修正。ただし下の「逸脱として扱う」に当たる関数・定数には触れないものに限る。直した内容・理由・直す前後のfileのSHA-256を結果の記録に残し、直した後に全項目をやり直す。方式Bの配線（投影、`cypher_rows`の読み取り、論理digest、故障注入、トランザクション）は、計画の時点で一度も実行していない（下の「確かめられなかったこと」）。
- **逸脱として扱う**：理由・変更前後の差・観測済みの結果を記録し、全caseをやり直す。結果を見てから合格に寄せる変更はしない。対象は次のとおり。
  - `queries/`・`oracle.mjs`（`SPEC`・`expandGolden`を含む）・`oracle/golden-expected.json`・`fixture.mjs`・合格条件・閾値の変更。
  - 結果の正規化・比較・合否判定・固定版の照合・投影の型の写し方・digest・DDLの変更。配線の修正と同じfileにあっても、次は逸脱である。
    - `graph-lib.mjs`：`canonCell`・`canonRows`・`diffParts`・`typed`（`invalid-uuid`の扱いを含む）、`PINNED_EXTENSION`・`checkExtension`、`projectToGraph`の型の写し方、`graphLogicalDigest`、`SOURCE_DDL`（索引を含む）。
    - `run.mjs`：`compare`、`summarizeStatuses`、`queryShapeCheck`、`fixtureCases`、`crashCheck`の合格式、`staleCheck`、`transactionCheck`、`planQ5Reverse`の正規表現、`sourceUnchanged`の期待table一覧。
  - 判断に迷う変更は逸脱として扱う。
- **判定に関わるfileのSHA-256**：本実行の前に、次の値と実際のfileを照合する（手順0）。1つでも違えば、その差を上の区分に当てはめて結果の記録に残す。この文書自身は自己参照になるため一覧から除く（この文書は、手順0の`git status`で未commit・未追跡の変更が無いことと、`git log`で最後に変えたcommitが改訂履歴の最終版であることを確かめる）。値は下の「計画の改訂履歴」の第3版の補足の時点のもの。第3版の決裁ではこの一覧のfileを変えていないので、本実行に使った版（commit `2785e13d8`）の値と同じで、結果の`raw/`の各JSONの`env.files`（`bench/research-graph/README.md`を除く23 file）と一致する。

| file | SHA-256 |
| --- | --- |
| `bench/research-graph/README.md` | `c4f14a6d2af2b6f8dfc9f3a6bf2d7584879c7b8948eca8a8bcb54773cff94c87` |
| `bench/research-graph/crash-child.mjs` | `e8a72e8401eb030bb192ce8a16882913b9c329c865a694d190d40642d73fe079` |
| `bench/research-graph/fixture.mjs` | `dfc7f940c675661948220e74e2fe2b48f402dc6eda60a569e26c969da9242f9b` |
| `bench/research-graph/graph-lib.mjs` | `ab55bf3ea734e2f3bf1916cf4b5ea40008dfeb1927660419c79b20c1a96762d2` |
| `bench/research-graph/oracle.mjs` | `6cee710d83bf4aaca65ba45d5779cd882fd7d8ac10b5392e0924f8b27f3787f5` |
| `bench/research-graph/oracle/golden-expected.json` | `6ac846ac99080d6dcb42882232c155079fb0413d99ff6bbae61a54f70a8bae8a` |
| `bench/research-graph/projector.mjs` | `e52c2d0eb90ffe6e9a36cec03380bff099141b7f7621adbdd98e82bb4d0d8777` |
| `bench/research-graph/queries/Q1.cypher` | `f3e00ec594b4e0dbfd207e867cbf79aa93c5a2d578875ec7eb26de1067d5a156` |
| `bench/research-graph/queries/Q1.sql` | `0275161bf64a6bea5e174a6e37cdd6eb667899ccf75872f0fe3bd7f2ac88418c` |
| `bench/research-graph/queries/Q2.cypher` | `7a7725dde5ec8dc058bb7902ae6f53c09c9dff2bf46f40028eba0109efb284bf` |
| `bench/research-graph/queries/Q2.sql` | `841e738ec895d56c23dc180296473c5fde201a33edda598eda2dbe0ca4005a61` |
| `bench/research-graph/queries/Q3.cypher` | `57c62b9effc203f94ecf84e9a597475151c034da1a3eaf31b729ae1d469c7546` |
| `bench/research-graph/queries/Q3.sql` | `5ea2043165c6454c962b151e02ffac7971fa1e07c5d3442f6b715a83147e9bad` |
| `bench/research-graph/queries/Q4.cypher` | `5992cb55e8346f89b13f3a18fc1641093e55f1ed2a96f24e546df6e4934bbcc2` |
| `bench/research-graph/queries/Q4.sql` | `371a3939e322e68fef40a7d71e6e288ddc3fbb899f4a0e45c94c8bbbbe443375` |
| `bench/research-graph/queries/Q5.cypher` | `6201a90a71dbdae85f63d838ac36b951ece3cf0faf2cc9448434f5deb9f76d77` |
| `bench/research-graph/queries/Q5.sql` | `832a05db49490141c6ff78ba98e1bb5ee600cd9511832ab394e0fcfa48358cfa` |
| `bench/research-graph/queries/Q6.cypher` | `9e1068ac1a80b650aadabac3bd3ff4271f022d64053fa89b1731bd9a7766c812` |
| `bench/research-graph/queries/Q6.sql` | `6b6c09642162078015c0ca08bb2a442bb81721ee039018530a0d7d9cab64ee10` |
| `bench/research-graph/queries/Q7.cypher` | `1699c82c2d57bda1afb24cb22708fd8fbb05635cc150d9f4a070838aa0456c19` |
| `bench/research-graph/queries/Q7.sql` | `ee94d9a489b995bc51c6e8bdc9030f3bb48dbb5e1973a94276cbb80a4fa5cb67` |
| `bench/research-graph/queries/Q8.cypher` | `8ca9bde7c4fae0bcd975a35c36230fffcd8d837440d6a7a5517f46f5c8fd0b21` |
| `bench/research-graph/queries/Q8.sql` | `462bea8c4ea3a7768b3af6b4d809cbb0196b049b7657692a6e7748dc355dcc6c` |
| `bench/research-graph/run.mjs` | `7270c08d455c2c21fb993568b3e4f3db48ed2522ae0abf0368bf380481e7e56f` |

### ライセンス・配布・依存・脆弱性の確認項目

- 固定版のtag・commit・assetのSHA-256（上表）と、実行時に使ったfileのSHA-256の一致（試験器が照合する）。
- ライセンス本文（MIT）と、拡張に組み込まれる第三者のsource（IANA tzdata由来のdata、SQLiteのheader）。配布するならMITの著作権表示の同梱が要る。
- 入口名の制約（file名を`graphqlite.<拡張子>`にする）を、利用者の導入手順でどう満たすか。
- macOSの最小版（`minos 26.0`）と署名なし（Gatekeeper・quarantine属性の扱い）。sourceからのbuildで最小版を下げられるか。
- 対象OS・CPUごとのassetの有無と実測（今回はmacOS x86_64だけ）。
- 実行時のSQLiteの版（3.45以上）。Node 22.13（3.47.2）と24（3.50.4）。
- GitHubのsecurity advisory・OSV・CHANGELOGの正確性の修正、upstreamの活動（実行時点で取り直す）。
- 依存を足さないこと：GraphQLiteを`package.json`・配布物に入れない（採否の決裁まで）。

## 性能・容量・セットアップの計測（案・未承認）

この節の試行数・閾値はすべて**案・未承認**である。ownerが計測の前に決める。決まった値はこの節を書き換えず、決裁の記録として別に残す。

| 項目 | 測り方（試験器の`perf`） | 案 |
| --- | --- | --- |
| 規模 | 合成fixture 1,000・10,000・100,000ノード、seed 2220 | 3規模 |
| 試行数 | Qごとの全caseを、warm（同じ接続）で各試行1回、cold（caseごとに接続を開き直す。Bは拡張のロードを含み、鮮度の確認は含まない）で各試行1回 | 30試行（中央値とP95を出すため。予備測定の分散を見て変える場合は、本測定の前にownerが決める） |
| 順序 | 試行ごとに方式の順序をseed固定の乱数で入れ替える | そのまま |
| 検索の時間 | Qごとの中央値・P95（ms） | 10,000ノードで、Bの中央値がAの2倍以内、P95が3倍以内なら非劣性とする |
| 投影の時間 | 正本から公開までの全体投影（ms）。Aには無い費用として別に出す | 100,000ノードで60秒以内 |
| 容量 | `source.db`と`knowledge.db`のbyte数 | `knowledge.db`が`source.db`の3倍以内 |
| RSS | 方式ごとに別processで`--engine cte`・`--engine graph`を流し、終わりのRSS | 100,000ノードで、BがAより256 MB以上増えない |
| セットアップ | 導入手順の段数、取得するfileの数と大きさ、名前の変更などの手作業の有無 | 数を記録するだけ（閾値なし） |
| 問い合わせの文面 | `queries/`の各fileの文字数・行数 | 参考値（H3の判定に使わない） |

- **方式の扱いの非対称**：Aには索引2本と`CROSS JOIN`による結合順の固定を入れた。Bは、GraphQLiteが初期化時に作る索引（`edges(source_id,type)`・`edges(target_id,type)`・label・型ごとの属性値の被覆索引。公式のstorage-model文書）を使い、追加の調整をしない。GraphQLiteの文書が勧める大量投入のAPI（`insert_nodes_bulk`等、Cypherの`CREATE`より100〜500倍速いと文書にある）はPython・Rustのbindingにしか無く、`node:sqlite`からは使えない。そのため試験器の投影は1件ずつの`cypher('CREATE …')`で行う。**Bの投影時間はこの試験器の投影方法の上限であり、GraphQLiteで可能な最短の投影時間ではない。** 投影時間の閾値を判定に使う場合は、この非対称を前提にownerが決める。
- 試験器の鮮度の確認（正本のdigestの再計算）は、方式Bのcold-openに含めず`graph:freshness-check`として別に記録する（正本を開いてdigestを計算する時間だけで、拡張のロード・投影のmetaの読取りを含めない）。
- 時間の計測は、**他のbench・`npm run quality`等が動いていない時間**にだけ行う（この計画の作成時は別のsessionが同じ機械で計測中だったため、時間を測っていない）。`perf`は`--timing`と`--confirm-quiet-machine`の両方が無いと動かない。電源接続・他のアプリの停止など、計測時の条件を結果に記録する。
- 1回目の試行で各方式の結果を期待値と照合し、誤った答えの方式の時間は比較に使わない。
- 単一機械・単一OSの値であり、他の環境へ一般化しない。

## ownerの決裁（測定前）

2026-12-11、ownerが会話で、上の節の案をすべてそのまま承認した（試行数・閾値・規模・順序を変えていない）。あわせて、この機械でGraphQLiteの固定版の拡張（署名のない第三者のdylib）をロードし、試験用の一時DBで手順2〜4を実行することを許可した。結果は1件も観測していない時点の決裁である。上の節の「案」の表記は書き換えず、この節を決裁の記録とする。

- 正確性：両方式とも不一致0（「合格条件」の表のとおり）。
- 試行数：warm・coldとも30試行（coldは鮮度の確認を含まない）。
- 検索の時間：10,000ノードで、Bの中央値がAの2倍以内、P95が3倍以内なら非劣性。
- 100,000ノード：投影60秒以内、`knowledge.db`が`source.db`の3倍以内、RSSの増加が256 MB未満。

## 実行手順

計画をcommitした後に、実行担当が次を行う。

```sh
# 0. 計画の固定版を確かめる（このファイルと bench/research-graph/ に、未commitの変更・未追跡のfileが無く、最後に変えたcommitが改訂履歴の最終版であること）
git status --porcelain --untracked-files=all -- bench/research-graph docs/evidence/2220-graphqlite-study   # 出力が空であること（作業tree・indexの変更も検出する）
git log -1 --format=%H -- bench/research-graph docs/evidence/2220-graphqlite-study   # 改訂履歴の最終版を足したcommitであること
git ls-files bench/research-graph | xargs shasum -a 256   # 「判定に関わるfileのSHA-256」の表と全行一致すること

# 1. 固定版を、新しい空のdirectoryへ取得して照合し、名前を変えて写す
DL="$(mktemp -d)"; EXT_DIR="$(mktemp -d)"   # 取得先と拡張の置き場（どちらも新しい空のdirectory）
gh release download v1.0.0 --repo colliery-io/graphqlite --pattern graphqlite-macos-x86_64.dylib --dir "$DL"
shasum -a 256 "$DL/graphqlite-macos-x86_64.dylib"   # cc4c8e36ee66b4c14edc51442a5ab5063e5abf777284f291bb3081c555ccbfe4 と一致すること
cp "$DL/graphqlite-macos-x86_64.dylib" "$EXT_DIR/graphqlite.dylib"
export GRAPHQLITE_EXT="$EXT_DIR/graphqlite.dylib"

# 2. 文面の静的検査
node bench/research-graph/run.mjs validate-cypher --out validate.json

# 3. 正確性・再構築・障害・トランザクション（seedごと）
for s in 2220 2221 2222; do node bench/research-graph/run.mjs check --sizes 1000,10000,100000 --seed $s --out check-$s.json; done

# 4. 性能・容量（他の計測が無い時間に。ownerが試行数・閾値を決めた後）
node bench/research-graph/run.mjs perf --timing --confirm-quiet-machine --engine both --trials 30 --out perf-both.json
node bench/research-graph/run.mjs perf --timing --confirm-quiet-machine --engine cte --trials 30 --out perf-cte.json
node bench/research-graph/run.mjs perf --timing --confirm-quiet-machine --engine graph --trials 30 --out perf-graph.json

# 5. Node 22.13がある環境で、手順2・3を繰り返す
```

生のJSON・環境（OS・CPU・Node・SQLite・試験器のfileのSHA-256は各JSONの`env`に入る）・逸脱・失敗を、すべて結果の記録に残す。`not_run`・`error`をpassと書かない。

## 事前の健全性確認（比較結果ではない）

2026-12-10（UTC）、拡張なしで`check --sizes 1000,10000`を実行した（時間は測っていない）。

- 問い合わせfileの部分・列の宣言が、oracleの定義と一致した。
- golden fixtureの25 caseで、`oracle.mjs`の結果が手書きの期待値と全部分で一致し、CTE版も一致した。
- 合成fixture（980記録・1,534 link、9,800記録・15,449 link）の各45 caseで、CTE版が`oracle.mjs`と一致した。
- Q5の逆向き再帰は`SEARCH l USING COVERING INDEX links_by_target`で、`links`の全件走査は無かった。正本のUUIDの往復と、正本が変わらないことを確かめた。
- 方式Bの項目（投影・Cypher版・再構築・障害・トランザクション）と、投影を伴う正本の保全は計130件すべて`not_run`で、判定は`incomplete`（終了値3）だった（pass 145・fail 0・error 0）。**Cypher版の結果は1件も観測していない。**
- 100,000ノードの`check`は、CTE版も含めて実行していない（時間が掛かり、別の計測と重なるため）。
- 試験器の検出力の確認として、CTE版の深さの上限を1つ減らした変異（Q1・Q4・Q5・Q8）を、それぞれgolden fixtureの1〜2 caseが検出した（scratch上の一時的な変異で、記録には残していない）。

2026-12-10（UTC）、第3版の試験器で、拡張なしの`check --sizes 1000,10000`を再実行した（時間は測っていない）。件数は上と同じ（pass 145・fail 0・error 0・not_run 130、判定は`incomplete`、終了値3）。合成fixtureの記録数・link数も同じだった。

これはCTE版と試験器の配線が動くことの確認であり、AとBの比較結果ではない。

## この計画で扱わない項目

| 項目 | 理由 |
| --- | --- |
| 総token費用・G12（LLMでの実用価値） | ownerの先行許可はLLMを使わない範囲に限られる。#2179完了後の研究実行で扱う。測っていないので「効果なし」とも書かない |
| G06（統合）・G07（安全）・G09（復元）・G10（ASC結合） | 研究モードの交換形式・CLI・Hookが未実装で、比較の対象が無い。P1以降で扱う |
| 他OS・CPU、Node 22.13 | この機械に無い。未計測と明記する |
| 増分投影 | 仕様どおり初期は全体投影。増分は実測で必要になってから |

（実行後の注記：表のNode 22.13は、手順5で手順2・3を実行した（性能は測っていない）。他OS・CPUは未計測のまま。）

## 確かめられなかったこと

- Cypher版がoracleと一致するか（実行前のため。事前登録のために観測していない）。
- 方式Bの試験器のcode（`projectToGraph`・`cypherRows`・`graphLogicalDigest`・`buildGeneration`・`openPublished`・故障注入・トランザクション・`perf`のgraph経路）は一度も実行していない。動作確認したのは、拡張のロード、1件の`CREATE`と`MATCH`、`cypher_validate()`による文面の静的検査だけ。
- 100,000ノードでのCTE版とoracleの一致。
- Node 22.13での動作、macOS 26より前でのロード、他OS・CPUでの動作。
- sourceからのbuildがreleaseのbinaryと一致するか。
- 拡張に組み込まれた全sourceのライセンスの網羅的な確認（`src/`の主なfileと`Makefile`のbuild対象を見ただけ）。
- OSVの照会したpackage名がこのprojectのものか。

## 計画の改訂履歴

本実行の前（結果を1件も観測していない時点）の改訂だけを記す。本実行の後の変更は、この計画を上書きせず逸脱として結果の記録に残す。

| 版 | commit | 内容 |
| --- | --- | --- |
| 初版 | `00fd06e61`（事前登録。rebase後は`62edb9ff8`、内容は同一） | 計画・固定oracle・試験器を事前登録した |
| 第2版 | この表を足したcommit | 独立レビューの指摘による改訂。(1)「実行時に直してよいものと逸脱」で、配線と同じfileにある判定・比較・正規化・照合・digest・DDLの関数と定数を逸脱として明記した。(2) 判定に関わるfileのSHA-256の表と、手順0での照合を足した。(3) `run.mjs`が不正な引数（`--engine`・`--fixture`の未知の値、整数でない`--seed`・`--trials`、不正な`--sizes`、parseできない引数）を終了値2で拒否するようにした。合格条件・閾値・問い合わせ・期待値・fixtureは変えていない |
| 第3版 | この行を足したcommit | PR #2245の外部の自動レビュー（CodeRabbit）の指摘による改訂。本実行の前で、結果は1件も観測していない。(1) `fixture.mjs`：Q6の引数選びで、再現先ごとに全記録を走査していたのを、研究ごとのRun一覧と再現先の一覧を1回ずつ作る形に直した。生成する内容は変えていない（seed 2220・2221・2222×1,000・10,000・100,000ノードの合成fixture9件とgolden fixtureの`dump-fixture`の出力のSHA-256が、変更前とすべて一致）。(2) `graph-lib.mjs`：`checkExtension`は、通常fileでない・読めない拡張pathを例外にせず`error`で返す（照合する値と条件は同じ）。`projectToGraph`は、投影する記録・linkとmetaに残す正本のdigestを、正本の同じ読取りtransactionで読み、metaに世代の識別子`generation`を足した（型の写し方は変えていない）。`sourceLogicalDigest`はrecordとlinkを同じ読取りtransactionで読む（計算する値は同じ）。(3) `projector.mjs`：拡張のロードに失敗したら接続を閉じる。グラフの接続を開けなくても正本の接続を閉じる。`buildGeneration`・`openPublished`は`generation`を返す。(4) `run.mjs`：`crashCheck`の合格式に世代の確認を足した（公開前に止まれば前の世代のまま、公開後なら前と違う新しい世代）。合格条件の表の「障害（G05）」の行はもともとこれを求めており、論理digestだけでは同じ正本から作った前後の世代を区別できなかった。`sourceUnchanged`は、拡張の照合に通っても投影が最後まで動かなければ`not_run`にする（表の「正本の保全」の行の「投影が動かなかった場合は`not_run`」に合わせた。期待table一覧は同じ）、同じ場合に投影に続く項目（`projectionMatchesSource`・`rebuild`・`staleProjectionRefused`・`transaction`・`crash`）の`not_run`の理由を「拡張が無い」でなく「投影が動かなかった」にした。`check`・`validate-cypher`は結果のJSONを書き終えてから終了する（`process.exit()`で、pipeへの出力が64 KiBで切れていた）。空の`--ext`（環境変数へ落とさない）と、64桁の小文字16進でない`--ext-sha256`を終了値2で拒否する。同じ`--work`での並行実行を`<work>/.run.lock`で止める。`HARNESS_VERSION`を2にした。(5) `perf`（性能の節。案・未承認）：coldを先頭の1 caseだけでなく全caseで測り（「試行数」の行のとおり）、`graph:freshness-check`は正本のdigestの再計算だけを測る。「試行数」の行の「Bは拡張のロードと鮮度の確認を含む」は、同じ節の鮮度の確認の行と試験器（鮮度の確認を別に記録する）と食い違っていたので、「鮮度の確認は含まない」に揃えた。(6) 手順0に、未commit・未追跡の変更を`git status`で確かめる行を足し、手順1で取得先と拡張の置き場のdirectoryを作るようにした。合格条件の表・閾値の案・問い合わせ・期待値・fixtureの内容は変えていない。方式Bの配線（世代の確認を含む）は、この版でも拡張を使って実行していない |
| 第3版の補足 | この行を足したcommit | 第3版の独立レビューの指摘（Low）による文言の修正。`run.mjs`で、投影は最後まで動いたが公開した世代を開けなかった場合に、続く項目の`not_run`の理由を「投影が動かなかった」でなく「公開した投影を開けなかった」とした。判定（status）は変えていない。合格条件・閾値・問い合わせ・期待値・fixtureも変えていない。値はこの補足の時点のSHA-256に更新した |
| 第3版の決裁 | この行を足したcommit | 「ownerの決裁（測定前）」の節を足した。案の値を承認したことと、拡張のロードの許可を記録しただけで、試験器・合格条件・閾値・問い合わせ・期待値・fixtureは変えていない |

## 実行後の注記

本実行の後（2026-12-13）に、PR #2245の独立レビューの指摘で次を変えた。上の本文・合格条件・閾値・改訂履歴、「判定に関わるfileのSHA-256」の表の値は書き換えていない（表の値は本実行に使った版のもので、記録済みの結果はすべてその版で得た）。

- `bench/research-graph/run.mjs`（指摘M1、Medium）：`perf`は、1回目の試行の照合（`correctness`）にfailがあっても終了値0で、誤った答えの時間を`summary`に残していた。照合が1件でもpassでなければ、結果のJSONの`verdict`を`fail`にして終了値1で終え、誤った答えを返した方式・Qの時間の名前を規模ごとの`timingsNotComparable`に挙げるようにした。変えたのは`perf`の終了値と判定の出力（`verdict`・`timingsNotComparable`の追加と標準エラーの1行）だけで、照合が全件passのときは既存のfieldと値は変わらず、`verdict: "pass"`が増えるだけである。問い合わせ・期待値・fixture・合格条件・閾値・計測の手順と、`check`の判定・「逸脱として扱う」の関数（`compare`等）は変えていない。記録済みの`perf`の結果は照合が全件passで、この変更の後の条件でも`pass`に当たる。
- `bench/research-graph/README.md`：`perf`の説明に、上の`verdict`・終了値・`timingsNotComparable`の1文を足した。
- 変更後のSHA-256：`run.mjs` `290cb1027b185607310fc71671230c3db523b4b391a91b3e3f817699a571c919`、`README.md` `19c802f1c1b6f8711089bf0b0e119898266545af07a32a32b0935af524560ac7`（表の値はそれぞれ`7270c08d…`・`c4f14a6d…`のまま）。ほかの22 fileは変えていない。
- 文書（指摘L1・L2、Low）：1行目の結論と冒頭に実行後の注記と結果へのlinkを足し、Node 22.13の2か所に実行後の注記を足した。SHA-256の表の前置きは、値がいつの時点のものかの記述が改訂履歴（第3版の補足）と食い違っていたので、事実（第3版の補足の時点、本実行の版と同じ）に合わせた。

## 見直しの条件

GraphQLiteの版、Node・SQLiteの版、OS・CPU、問い合わせ群の定義、正本のschemaのどれかが変わったら、この計画の結果は使えない。新しい計画版を作り、固定版・期待値・合格条件を結果の観測前に固定し直す。Hostやモデルの変更は、この比較の結果に影響しない（LLMを使わないため）。
