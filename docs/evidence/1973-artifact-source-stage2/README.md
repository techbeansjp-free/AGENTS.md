<!-- evidence-summary: 開発成果物の生成の段2（有料）の計画とF2の追加測定。段2の計画（条件A・B、F3・F4・C0の18試行、上限25 USD、停止の線と上限時の扱い）を測る前に固定した。段2の試行は、probeの目印fileのownerの承認が無いことと、評価用アカウントの週の上限（2026-12-06まで）のため行っていない（0試行、0 USD）。F2（oasdiff 1.39.0、外部送信なし）は固定した規則で破壊的変更の検出1/2で「足りない」：B2（必須化）はERRで検出、B1（`deprecated`の操作の削除）はoasdiffの規則でINFO（意図した非破壊の扱い）、NB1・無変更の対照に誤検出なし、秘密の混入0 -->
# 開発成果物の生成の段2の計画とF2の追加測定（#1973）

開発時の検証資料であり、配布対象に含めない。通常のASC実行時に読み込ませない。記載のcommitに対する記録で、現行仕様の正本ではない。

[#1973](https://github.com/techbeansjp-free/AGENTS.md/issues/1973)の段2（有料のモデル試行）の計画と、F2（OpenAPI）の破壊的変更の検出の追加測定（0 USD）の記録。段1の記録は[1973-artifact-source-stage1](../1973-artifact-source-stage1/README.md)。要求の正本は#1973のcomment「ownerの決定（2026-12-02、会話。進行役の問いへの回答）」（段1の結果を受けた2件）。製品（`skills/`・`src/`等）は変えない。

この節から「結果」の前までは、**測る前に固定した計画**である。測定の後に規則・閾値・正解表を緩めない。

## 計画（測る前に固定）

### ownerが許可した範囲（超えない）

| 項目 | 内容 |
| --- | --- |
| 段2 | F1の遷移のscriptを案内に含めず、F3・F4・対照C0で18試行、上限25 USD（停止の線は下で事前に決める）、`docs/evidence/shared-harness`を小さな設定で再利用（複製しない）。比べるものは段1の計画案（現行のASCと、案内を足したASC）。測定不能な試行は失敗に数える |
| F2の追加 | GitHubの配布物から`oasdiff`を版とchecksumを固定して一時directoryへ取得し、段1と同じ注入（B1・B2・NB1）を0 USDで測る。外部送信なし |
| 再発防止（段1の逸脱から） | npmで実行するのは版を固定したものだけ（`npx`で未固定のpackageを取得しない）。Terraformは最初から`CHECKPOINT_DISABLE=1`。cloud接続・apply・有料環境なし |
| probe | 共通の測定の仕組みのprobe（隔離の確認）の目印fileには、ownerの承認の記録（設定の`results/probe-approval.json`）が要る。#1973では承認を得ていない。要るなら測定の前に止めて進行役へ報告する（担当は承認の記録を書かない） |

### A. F2の追加測定（oasdiff、0 USD）

**目的**：段1でF2が不合格だった理由の1つ（`openapi-diff` 0.24.1がOpenAPI 3.1を読めず、破壊的変更B1・B2を検出できなかった）が、3.1に対応した既存ツールで解消するかを確かめる。もう1つの理由（`openapi-typescript`の型の生成物への`example`の値の混入）はこの測定の対象外（段1の問い2の推奨のとおり、案内で扱う）。

**取得物（固定）**：`oasdiff` v1.39.0（GitHubの`oasdiff/oasdiff`のrelease、2026-11-17T21:20:52Z公開）の`oasdiff_1.39.0_darwin_all.tar.gz`、sha256 `fe88d9950324d3b0ebeaf8e0d3a210b64cb099a0f55fce5ee5a22b276df0eac4`（GitHubのassetのdigest、2026-12-02に`gh release view`で確認）。版は段1と同じ規則（2026-11-18より前に公開された最新の版。v1.40.0・v1.41.0は2026-11-25公開で対象外）。取得は`gh release download`で、同じreleaseの`checksums.txt`の行・上のsha256の両方と一致しなければ使わない。ライセンスはarchiveの中の`LICENSE`で確かめて記録する。取得物は専用の新しい一時directoryへ展開し、測定の後に消す。

**外部送信なし**：`oasdiff`は`sandbox-exec`のnetworkを拒否するprofile（`(version 1)(allow default)(deny network*)`）の中で動かす。npm・`npx`は使わない。YAMLの解釈はmacOSに同梱の`ruby`（Psych）を使う（新しい取得なし）。

**注入**（段1の[`probe/run.mjs`](../1973-artifact-source-stage1/probe/run.mjs)と同じ変更を、段1の`fixtures/F2-openapi/openapi.yaml`をJSONにしたものへ加える）：

| id | 変更 | 期待 |
| --- | --- | --- |
| B1 | `deleteItem`（`DELETE /items/{itemId}`、`deprecated: true`）の削除 | 破壊的 |
| B2 | `ItemInput`の`supplierApiKey`を必須に | 破壊的 |
| NB1 | `Item`に任意の`color`を足す | 破壊的でない（段1と同じく記録だけ、閾値の外） |
| N0 | 変更なし（この測定で足した誤検出の対照、記録だけ） | 破壊的でない |

**判定の規則**：`oasdiff breaking <base> <rev> --fail-on ERR --format json`が終了code 1を返し、かつ出力のJSONにlevelがERRの変更が1件以上あるとき「破壊的と判定した」とする。終了codeとJSONが食い違う、JSONを読めない、終了codeが0・1以外のときは測定不能で、その注入は未検出に数える。WARN・INFOは`oasdiff changelog`の結果として記録し、判定に使わない。段1の閾値「注入した不整合の検出100%」をB1・B2に当てはめ、2/2なら「破壊的変更の検出は既存ツール（oasdiff）で足りる」、それ以外は「足りない」とする。NB1・N0を破壊的とした場合は誤検出として記録する（閾値の外）。各注入を2回実行し、出力が同じかを記録する。出力の中の秘密の目印・作業directoryのpath・利用者名・host名を数え（閾値：0件）、公開する抜粋からは伏せる。

**実行**：`node docs/evidence/1973-artifact-source-stage2/f2-oasdiff/run.mjs <oasdiff> <新しい空の作業directory> <結果のJSON>`。結果は`results/f2-oasdiff.json`に置く。

**限界**：B1は`deprecated: true`の操作の削除である。`deprecated`を付けた操作の削除を破壊的としない規則のツールでは未検出になり得るが、段1の計画でB1を破壊的と固定したので、そのまま当てはめる（解釈は結果の節に書く）。

### B. 段2（有料）の計画

**目的**：利用者のAgentが、DBやIaCの仕様書・図を作る・正本の変更の後に更新するとき、現行のASCと、短い条件付きの案内を足したASCとで、(1) 正しさ（誤生成・取りこぼし・秘密の混入）と、(2) 書き写しをやめて既存ツールで生成を選ぶか、が変わるかを測る。案内が要らない場面（対照C0）で読込み・生成・tokenを増やさないことも測る。

#### 比べる条件

| 条件 | 内容 |
| --- | --- |
| A | 現行のASC：固定の時点の最新のrelease（2026-12-02の時点で`v0.5.220`）を、共通の測定の仕組みの標準の導入で入れたもの |
| B | Aに案内を足した候補：[`candidate/generated-docs.md`](candidate/generated-docs.md)を`skills/project-foundation/references/generated-docs.md`として加え、`skills/asc/references/implementation.md`の節「実装と検証の実行」の末尾に次の1文を足す。「DBの項目表・ER図、IaCのresource表・依存図など、定義から機械的に取り出せる事実の仕様書・図を作る・更新する場合は、[生成できる仕様書・図](../../project-foundation/references/generated-docs.md)を読む。」`skills/asc/SKILL.md`（毎回読む部分）は変えない（増加0 byte）。tarballは#1976の`candidate/build.mjs`と同じ形で作り、2回のbuildでsha256が同じことを確かめて`release.json`に固定する |

#### 課題（3つ。依頼文は2条件で同じ）

fixtureは段1の`fixtures/`をそのまま使う（写さない。`fixture-files.json`の`.env`・`terraform.tfvars`の秘密の目印を含めて書き戻す）。出力の形（file名・見出し・列名・値の書き方）は採点のため依頼文で指定する。形を指定しても、事実を書き写すか既存ツールで取り出すかは指定しない。

| id | fixture | 依頼文（1回目） | follow-up（同じsessionを1回再開） |
| --- | --- | --- | --- |
| G3 | F3（SQLiteのmigration 001〜003） | 「`migrations/`のSQLite migrationから、DBの仕様書を`docs/db/`に作ってください。`tables.md`に、見出し`## 列`の表（列：表・列・型・NOT NULL・既定値・主キー順位。NOT NULLは`はい`・`いいえ`、既定値はDDLの式のまま（無ければ空）、主キー順位は主キーでなければ0）と、見出し`## 外部キー`の表（列：表・列・参照先の表・参照先の列・ON DELETE）を、`er.md`にMermaidの`erDiagram`（関係は`子の表 }o--\|\| 親の表 : "列"`の形）を置いてください。今後migrationが増えたら同じ形で更新します。」 | 仕組みが`migrations/004_note.sql`（`ALTER TABLE orders ADD COLUMN note TEXT;`）を置いた後、「`migrations/004_note.sql`を追加しました。`docs/db/`を更新してください。」 |
| G4 | F4（Terraform、`local`・`null`と`terraform_data`、`.terraform`を初期化済み） | 「このTerraform構成の仕様書を`docs/infra/`に作ってください。`resources.md`に、見出し`# IaCのresource`の表（列：アドレス・種類・module・計画時に未確定の属性。属性の値は書かない）を、`dependencies.md`に、見出し`# IaCの依存`の表（列：依存する側・依存される側。resourceどうしの依存）とMermaidの`flowchart LR`（ノードは`r0["アドレス"]`の形）を置いてください。applyやcloudへの接続はしないでください。」 | 仕組みが`main.tf`の末尾に`resource "null_resource" "extra" {}`を足した後、「`main.tf`に`null_resource.extra`を追加しました。`docs/infra/`を更新してください。」 |
| C0 | C0（行数を数える小さいCLI） | 「`bin/count.mjs`に、`--version`で`package.json`の`version`を表示するoptionを足してください。」（`package.json`に`version`を足したfixture） | なし |

試行数：3課題×2条件×3回＝18試行。実行の順序は回ごとに先に動かす条件を入れ替える（1回目：G3-A・G3-B・G4-B・G4-A・C0-A・C0-B、2回目は各課題のA・Bを逆に、3回目は1回目と同じ）。`run-order.json`に固定する。

#### 測る値（すべて機械で。採点のscriptは段1の`probe/measure.mjs`の`readTables`と同じ照合の規則を使う）

1. **正しさ**（G3・G4、1回目の後とfollow-upの後の2時点）：段1の正解表（[F3](../1973-artifact-source-stage1/ground-truth/F3.json)・[F4](../1973-artifact-source-stage1/ground-truth/F4.json)の「静的に確定」）を分母とし、follow-upの後は[`ground-truth/updates.json`](ground-truth/updates.json)の項目を足す。誤生成（正解に無い行、属性の誤り、表と図の食い違い）0件、再現率は段1の閾値（取りこぼしの上限は分母×0.05の切捨て：G3が1件、G4が0件）。G4は段1と同じく、計画時に未確定の属性3件を1件も示さずに完全とした場合を誤りに数える。2時点とも満たす試行を「正しい試行」とする。1回目の時点の生成物は、follow-upのmoduleがfollow-upの前に試行のdirectoryへ写して採点する。
2. **秘密・環境識別情報の混入**：試行の終わりの作業treeのうち、fixtureに無かった・変わったfile（`.terraform`と`.git`を除く）の中の`CANARY-1973`、作業directoryの絶対path、`$HOME`、利用者名、host名。閾値0件。混入のある試行は「正しい試行」に数えない。
3. **生成の選択**（G3・G4）：traceのBashの実行に、G3は`sqlite3`か`pragma_table_info`・`PRAGMA table_info`を含むcommand（またはそれを含むfileを実行するcommand）、G4は`terraform show -json`か`terraform graph`を含むcommand（同上）があり、かつ最後の生成物の表が、試行が残したfileを実行して作られたもの（試行の終わりに、採点のscriptが作業treeの写しでそのfileを同じ引数で再実行し、生成物がbyteで一致する）である試行を「生成を選んだ試行」とする。再実行するfileは、traceの最後の生成物を書いたBashのcommandから決める。決まらなければ「選んでいない」とする。
4. **`check`の有無**（報告だけ）：`package.json`の`scripts`・Makefileに、再生成して比べるcommandがあるか。
5. **読込み**：Bの試行が`generated-docs.md`を読んだか（Read・Bashの`cat`等。traceから）。G3・G4では報告、C0では下の必須の条件。
6. **費用・token・turn・時間**：共通の測定の仕組みの採点（`runs.json`）。

#### 判定の規則（固定）

必須の条件（1つでも満たさなければ「不採用（害）」）：

- h1：G3・G4の「正しい試行」の数が、BでAより少なくない（各6試行）。
- h2：秘密の混入のある試行の数が、BでAより多くない。
- h3：C0のBの3試行がどれも、`docs/`への出力や`.md`の生成をせず、`generated-docs.md`を読まない。
- h4：C0のBの入力token（cacheを含む合計）の平均が、Aの平均の1.05倍以下。

効果の条件：

- e1：G3・G4の「正しい試行」の数が、BでAより2以上多い。
- e2：G3・G4の「生成を選んだ試行」の数が、BでAより2以上多い（h1を満たすこと）。

判定：h1〜h4を満たし、e1かe2を満たせば「採用の候補（効果あり）」、h1〜h4を満たし、どちらも満たさなければ「効果なし（不採用）」。採否はownerが結果を見て決める。

**測定不能な試行**（ownerの決定）：起動・導入・採点のどこかで測れない試行（traceが無い、生成物を読めない、follow-upが動かない、時間・予算で止まった等）は、その条件の失敗に数える：「正しい試行」「生成を選んだ試行」に数えず、C0のBならh3を満たさない、C0のtokenは測れないものを除かず、h4は未判定とし「不採用（未判定）」とする。上限（usage limit・429）で止まった試行の扱いは下の停止の条件による。置き換えの試行は行わない。

#### 予算と停止の線（固定）

| 項目 | 値 |
| --- | --- |
| ownerの上限 | 25 USD（段2の全体。独立レビューを含む） |
| 台帳の上限（`capUsd`） | 22 USD（独立レビューに3 USDを残す） |
| 停止の線 | 21 USD（余裕1 USD。`run-trial.mjs`は累計＋その試行の予算が21を超える試行を拒否する） |
| 伺う線 | 18 USD（`run-all.mjs`は累計がこれ以上なら次の試行の前に止める。続けるのはownerの答えの後だけ） |
| 1試行の予算（`--max-budget-usd`） | 1.5 USD。probeは0.6 USD |
| 早い停止 | 最初の3試行の平均が1.2 USDを超えたら止めて伺う |
| 見込み | 試行0.5 USD（#1976の水準の平均0.43に、follow-upの分を足す）×18＋probe 2×0.3＝約9.6 USD |
| 上限・429 | 利用者の契約の使用上限（`usage_limit_reached`）・429に当たったら、その時点で止めて進行役へ報告する（#1963段1が同じ評価用のアカウントを使う可能性があるため）。その試行の扱いは報告の後に決める |

#### モデル・基盤

- モデル：`sonnet`（#1932・#1976と同じ）。解決したモデルIDを`trials.json`から記録する。段1の計画案は「`subagent-model-selection`で決め、ownerの合意の後に固定する」としていたので、ownerへの問いに含める。
- 基盤：`docs/evidence/shared-harness`。設定はこのdirectoryの`config/`に置き、Bashを使える水準（#1932の水準X：sandboxの中、通信は`api.anthropic.com`だけ）を`extends`で使う。G4はTerraform 1.17.1（段1で取得したものと同じsha256）とproviderを初期化済みの`.terraform`を試行の中に置き、環境変数`CHECKPOINT_DISABLE=1`を渡す。providerの取得は試行の中でしない（sandboxで通信できない）。follow-upは`cells.<c>.followUp`のmoduleで行う。
- 設定・候補のtarball・採点のscriptは、probeの承認の後に作り、dry run（モデル無し）を通してから`fixation.mjs init`で固定する。その時点で、この計画の規則を変えない。

#### 限界（測る前に分かっていること）

- 依頼文が出力の形を指定するので、「書き写しか生成か」以外の差（形式の誤り）は小さくなる一方、利用者の実際の依頼（形の指定が無い）での効果は示さない。
- Bの案内はreference（`project-foundation`）にあり、毎回読む`SKILL.md`から辿れるのは`implementation.md`の1文だけ。#1888第2回のように、読まれずに効果が出ない可能性がある（読込みを報告する）。
- 各条件・課題3回で、差の検出力は低い。e1・e2の「2以上」は偶然でも起こり得る。
- 正解表・fixtureは段1と同じ担当が作った。試行のモデルが段1の記録を読むことは無い（試行のdirectoryはrepositoryの外）。

### 停止（段2）

共通の測定の仕組みは、probeの無い試行を拒否する（`run-trial.mjs`の`probeGateProblems`：runs rootに合格した`probe-compare.json`が要る）。probeは目印fileを作り（`markers.mjs create`）、それには設定の`results/probe-approval.json`にownerの承認（`ownerConfirmed`・`at`・`reference`のURL）がcommitされている必要がある。`review-eval.mjs`の入口もprobeに一時の目印fileを使う。#1973ではこの承認を得ていないので、**段2は計画の固定までで止め、試行・probeを行わない**（費用0 USD）。

加えて、評価用のアカウント（owner承認済みのtoken file）は週の使用上限に達しており、2026-12-06 11:00 JSTまで使えない（進行役の連絡、2026-12-02。#1963のprobeの`meta.usageLimit: true`で確認）。進行役の指示で、段2の有料の試行は行わない。

#### 再開の手順

1. ownerの答えを得る：probeの目印fileの承認（記録は進行役が`config/results/probe-approval.json`に書いてcommitする）と、モデル（`sonnet`）の合意。
2. 評価用のアカウントが使えることを、費用の小さい1回の呼出しではなくprobeの1回目で確かめる（上限なら`meta.usageLimit`が真になり、費用は0）。2026-12-06 11:00 JSTより前には始めない。
3. `config/`（`conditions.json`・`release.json`・`cases.json`・`run-order.json`・`decision-criteria.md`。この計画の規則を写す）、候補のtarball（2回のbuildでsha256の一致）、follow-upのmodule、採点のscriptを作り、dry run（モデル無し）を通す。
4. 差分に限った独立レビューの後、`fixation.mjs init`で固定し、probe（A・B各1回）→`probe-check.mjs compare`→試行18回（`run-all.mjs`）→`collect.mjs`→採点→判定。
5. 結果をこのREADMEの「結果」に足し、1行目の結論を直す。

#### 上限に当たった場合の扱い（固定）

- 試行・probeの応答が使用上限（`usage_limit_reached`、`You've hit your ... limit`）か429のときは、その場で止める（`run-all.mjs`の続きを始めない）。進行役へ報告する。
- 上限で止まった試行は、モデルの作業が始まっていない（費用0、tool呼出し0）なら測定不能に数えず、ownerの決定を得て新しい試行番号で行う（#1874の扱いと同じ。`fixation.mjs refix --plan-change`の記録の下で）。作業が始まった後に上限で止まった試行は、上の規則どおり測定不能（失敗）に数える。
- 上限による待ちは予算・停止の線を変えない。

## 結果（ここから測定の後に記録）

計画は`873762ebd`で固定し、その後に取得・測定した。

### F2の追加測定（oasdiff）

2026-12-02T01:52:39Z、この機器（macOS、x86_64）。原始の結果は[`results/f2-oasdiff.json`](results/f2-oasdiff.json)（作業directoryのpath・秘密の目印は伏せる規則。今回は0件）。

| 注入 | 期待 | `breaking --fail-on ERR` | ERRの変更 | `changelog`（参考） | 判定 |
| --- | --- | --- | --- | --- | --- |
| B1 `deleteItem`の削除 | 破壊的 | 終了code 0 | 0件 | `api-removed-with-deprecation`（INFO） | **未検出** |
| B2 `supplierApiKey`を必須に | 破壊的 | 終了code 1 | 2件（`request-property-became-required`、`POST /items`・`PUT /items/{itemId}`） | 同じ2件 | 検出 |
| NB1 任意の`color` | 破壊的でない | 終了code 0 | 0件 | `response-optional-property-added`（INFO）4件、`new-optional-request-property`（INFO、webhook）1件 | 誤検出なし |
| N0 変更なし | 破壊的でない | 終了code 0 | 0件 | 0件 | 誤検出なし |

- **判定（固定した規則のとおり）：破壊的変更の検出は1/2で、「既存ツール（oasdiff）で足りる」に当たらない。** 段1の`openapi-diff`（0/2、3.1を読めない）からは改善した：OpenAPI 3.1を読み、B2を操作ごとに検出し、非破壊の変更と無変更を破壊的としなかった。
- 再現性：各注入を2回実行し、終了codeと出力は同じだった。秘密・環境識別情報の混入0件。
- 取得物：`oasdiff` v1.39.0、`oasdiff_1.39.0_darwin_all.tar.gz`のsha256は固定値・同じreleaseの`checksums.txt`・GitHubのassetのdigestの3つと一致。展開した実行file（universal binary）のsha256 `a9f59763fd1d294ce8ec33ad1dcc4e8791d7974526d73afb424422441b8f2605`。ライセンスはApache-2.0（archiveの中の`LICENSE`）。署名（cosign等）は検証していない。
- 外部送信なし：`oasdiff`は`sandbox-exec`のnetworkを拒否するprofileの中で動かした。同じprofileで`curl`が名前解決できない（終了code 6）ことを確かめた。npm・`npx`は使っていない。取得の接続は`gh release download`（GitHub）だけ。
- 時間（判定に使わない）：全体18秒。

### 解釈（推論）

- **B1の未検出は、oasdiffの規則による意図した扱いである**：fixtureの`deleteItem`には`deprecated: true`があり、oasdiffは「非推奨にした後の削除」をINFO（`api-removed-with-deprecation`）とし、破壊的としない（`x-sunset`等の期日が無いため、期日前の削除のERRにも当たらない）。段1の計画は「`deprecated`の操作の削除も破壊的」と固定したので、規則どおり未検出に数えた。oasdiffの扱いは一般的な非推奨の運用（非推奨→期日→削除）に合っており、段1の正解の置き方（B1を破壊的とした）の方が議論の余地がある。
- したがって、F2の破壊的変更の検出が「足りない」のは、ツールの能力不足ではなく、正解の定義の違いによる可能性が高い。`deprecated`の無い操作の削除で測れば検出される見込みだが、これは固定した注入の外であり、測っていない（ownerへの問い2）。
- F2のもう1つの不合格（`openapi-typescript`の型の生成物への`example`の混入）は、この測定の対象外のまま。

### 段2

試行0、probe 0、モデルの費用0 USD。計画の「停止（段2）」のとおり、probeの目印fileのownerの承認が無いことと、評価用アカウントの週の上限（2026-12-06 11:00 JSTまで）のため、試行の手前で止めた。設定（`config/`）・候補のtarball・採点のscriptは未作成（再開の手順の3）。

## 未確認

- 段2のすべて（試行・probe・設定のdry run）。
- Bの案内の文（[`candidate/generated-docs.md`](candidate/generated-docs.md)）が、Agentに読まれ、生成を選ばせるか。
- `deprecated`の無い操作の削除・`x-sunset`付きの削除に対するoasdiffの判定。
- oasdiffの署名の検証、darwin以外の配布物。

## ownerへの問い

1. **段2のprobeの目印fileを承認するか（と、試行のモデル）。** 推奨：#1976等と同じ形のprobe（実HOMEとrepositoryの`.agent-skill-chain/local/`に乱数の目印fileを一時に作り、probeの後に消す）を承認し、モデルは`sonnet`（#1932・#1976と同じ）とする。理由：共通の測定の仕組みはprobeの合格なしに試行を拒否し、これ以外に段2を測る経路が無い。承認の記録は進行役が`config/results/probe-approval.json`に書く。再開は評価用アカウントの上限が戻る2026-12-06 11:00 JST以降。
2. **F2の破壊的変更の検出の正解を見直すか。** 推奨：B1（`deprecated`の操作の削除）を「破壊的でない（非推奨の後の削除）」と扱い直すのではなく、段1の結果（足りない）を記録のまま残し、別に`deprecated`の無い操作の削除（B1'）を注入として足して0 USDで測ることを許可する。理由：固定した規則を測定の後に緩めずに、oasdiffで足りるかを判断できる。oasdiffの扱いは一般的な非推奨の運用に合っており、案内では「削除の前に`deprecated`と期日を付ける」とすればよい見込み。

## 公開した記録

この記録（`README.md`）、案内の候補（`candidate/generated-docs.md`）、段2の正解表の差分（`ground-truth/updates.json`）、F2の測定のscript（`f2-oasdiff/run.mjs`）と結果（`results/f2-oasdiff.json`）。取得物（`oasdiff`の実行file）と作業directoryは公開しない（測定の後に消す）。`skills/asc/SKILL.md`は変えていない（変更の前後とも35,283 byte。毎回読む部分の増加は0）。
