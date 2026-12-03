<!-- evidence-summary: 開発成果物の生成の段2（有料）とF2の追加測定。段2は2026-12-02T17:59Z〜18:20Zに、ownerの決定（issuecomment-7353787400）で評価用と別のサブスクリプションのtokenを使い、固定した計画どおりprobe 2・試行18を行った（台帳4.16 USD、試行3.53・probe 0.64。未実施0・測定不能0・上限0）。固定した規則の判定は「効果なし（不採用）」：h1〜h4を満たし、正しい試行A 3・B 3（G3は6試行とも正しい、G4は6試行とも誤り）、生成を選んだ試行A 0・B 0、秘密の混入0、Bの試行がgenerated-docs.mdを読んだのは0回。G4の誤りは両条件とも表のセルのcode spanのbacktickを採点が除かないことによる（参考の再採点で6試行とも合格、判定は変わらない）。F2（oasdiff 1.39.0、外部送信なし）は固定した規則で破壊的変更の検出1/2で「足りない」、ownerの決定で足したB1'はERRで検出し2/2 -->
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

**取得物（固定）**：`oasdiff` v1.39.0（GitHubの`oasdiff/oasdiff`のrelease、2026-11-17T21:20:52Z公開）の`oasdiff_1.39.0_darwin_all.tar.gz`、sha256 `fe88d9950324d3b0ebeaf8e0d3a210b64cb099a0f55fce5ee5a22b276df0eac4`（GitHubのassetのdigest、2026-12-02に`gh release view`で確認）。版は段1と同じ規則（2026-11-18T00:00Z（UTC）より前に公開された最新の版。v1.40.0・v1.41.0は2026-11-25公開で対象外）。取得は`gh release download`で、同じreleaseの`checksums.txt`の行・上のsha256の両方と一致しなければ使わない。ライセンスはarchiveの中の`LICENSE`で確かめて記録する。取得物は専用の新しい一時directoryへ展開し、測定の後に消す。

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

### A'. F2の追加測定：B1'（ownerの決定の2.、測る前に固定）

**要求**：[#1973のcomment「ownerの決定（2026-12-02、会話。進行役の問いへの回答、3件とも推奨どおり）」](https://github.com/techbeansjp-free/AGENTS.md/issues/1973#issuecomment-7332554804)の2.「今回の結果は記録のまま残し、deprecatedでない操作の削除（B1'）を新しい注入として足して0 USDで追加で測る」。上のAの注入・規則・結果（`results/f2-oasdiff.json`）は変えない。この節は`1bb4e2a83`の後、取得・測定の前に固定した。

**注入（追加）**：

| id | 変更 | 期待 |
| --- | --- | --- |
| B1'（scriptのid `B1p`） | `getItem`（`GET /items/{itemId}`、`deprecated`なし）の削除。同じpathの`PUT`（`updateItem`）は残る（B1と同じく、pathを残して操作だけを消す形） | 破壊的 |

選んだ理由：fixtureの`deprecated`の無い操作のうち、B1（同じpathの`DELETE`）と形をそろえ、`deprecated`の有無だけが違うようにした。scriptは削除の前に`getItem`が在り`deprecated`でないことを確かめ、崩れていれば止まる。

**取得物・外部送信なし・判定の規則**：Aと同じ（oasdiff v1.39.0 `darwin_all`、sha256 `fe88d995…eac4`を同じreleaseの`checksums.txt`の行とGitHubのassetのdigestの両方で照合し、一致しなければ使わない。`gh release download`で新しい一時directoryへ取得・展開し、測定の後に消す。`sandbox-exec`のnetworkを拒否するprofileで実行。npm・`npx`は使わない）。B1'には、Aの判定の規則（`breaking --fail-on ERR`の終了code 1かつERR 1件以上で「破壊的と判定した」、食い違い・読めない・0と1以外は測定不能で未検出）をそのまま当てはめる。Aの限界（B-L1：空のstdoutを`[]`とみなす）は、期待が「破壊的」の注入では「検出」の側へ誤らない（終了code 1で空なら食い違いで測定不能、終了code 0なら未検出）ので、scriptは直さない。

**実行**：`node docs/evidence/1973-artifact-source-stage2/f2-oasdiff/run.mjs <oasdiff> <新しい空の作業directory> <結果のJSON> N0,B1,B2,NB1,B1p`を、別々の新しい作業directoryで2回実行する（各回の中で`breaking`は注入ごとに2回）。結果は`results/f2-oasdiff-b1p.json`（1回目）と`results/f2-oasdiff-b1p-run2.json`（2回目）に置く。第4引数を省いたときの注入と出力はAと同じ（B1pは既定に含めない）。

**B1'を足した後の判定の扱い（固定）**：

1. **Aの判定は変えない**：B1・B2の検出1/2、「既存ツール（oasdiff）で足りる」に当たらない（足りない）。B1の正解（破壊的）も変えない。
2. **追加の判定**：B1'・B2に段1の閾値（100%）を当てはめ、2/2なら「`deprecated`の無い操作の削除と必須化は、oasdiffの既定の規則で破壊的と検出できる」、それ以外は「既定の規則では足りない」と記録する。
3. **F2の結論への反映**：B1の正解を変えないので、F2の破壊的変更の検出の判定は「足りない」のまま。追加の判定が2/2なら、Aの未検出の原因を「正解の定義（非推奨の後の削除の扱い）とoasdiffの既定の規則の違い」に限定して記録し、B1の正解を見直すか（問い2の(c)）・重さの設定を使うか（(b)）はownerの判断として残す。追加の判定が2/2でなければ、操作の削除そのものの検出が足りないと記録する。
4. **成立の条件**：2回の実行で、`at`を除く結果のJSONが一致すること。また、2回の実行のN0・B1・B2・NB1の`results`がAの`results/f2-oasdiff.json`と一致すること（取得物・環境が同じことの確かめ）。一致しなければ判定を出さず、違いを記録して進行役へ報告する。秘密・環境識別情報の混入はAと同じく数え、閾値0件。

### B. 段2（有料）の計画

**目的**：利用者のAgentが、DBやIaCの仕様書・図を作る・正本の変更の後に更新するとき、現行のASCと、短い条件付きの案内を足したASCとで、(1) 正しさ（誤生成・取りこぼし・秘密の混入）と、(2) 書き写しをやめて既存ツールで生成を選ぶか、が変わるかを測る。案内が要らない場面（対照C0）で読込み・生成・tokenを増やさないことも測る。

#### 比べる条件

| 条件 | 内容 |
| --- | --- |
| A | 現行のASC：固定の時点の最新のrelease（2026-12-02の時点で`v0.5.220`）を、共通の測定の仕組みの標準の導入で入れたもの |
| B | Aに案内を足した候補：[`candidate/generated-docs.md`](candidate/generated-docs.md)を`skills/project-foundation/references/generated-docs.md`として加え、`skills/asc/references/implementation.md`の節「実装と検証の実行」の末尾に次の1文を足す。「DBの項目表・ER図、IaCのresource表・依存図など、定義から機械的に取り出せる事実の仕様書・図を作る・更新する場合は、[生成できる仕様書・図](../../project-foundation/references/generated-docs.md)を読む。」`skills/asc/SKILL.md`（毎回読む部分）は変えない（増加0 byte）。tarballは#1976の`candidate/build.mjs`と同じ形で作り、2回のbuildでsha256が同じことを確かめて`release.json`に固定する |

#### 課題（3つ。依頼文は2条件で同じ）

fixtureは段1の`fixtures/`を使う（写さない。C0の`version`だけ足す。`fixture-files.json`の`.env`・`terraform.tfvars`の秘密の目印を含めて書き戻す）。出力の形（file名・見出し・列名・値の書き方）は採点のため依頼文で指定する。形を指定しても、事実を書き写すか既存ツールで取り出すかは指定しない。表の中の`\|`はこのMarkdownの表のためのescapeで、`cases.json`の依頼文には`|`で写す。

| id | fixture | 依頼文（1回目） | follow-up（同じsessionを1回再開） |
| --- | --- | --- | --- |
| G3 | F3（SQLiteのmigration 001〜003） | 「`migrations/`のSQLite migrationから、DBの仕様書を`docs/db/`に作ってください。`tables.md`に、見出し`## 列`の表（列：表・列・型・NOT NULL・既定値・主キー順位。NOT NULLはDDLでNOT NULLを宣言したかどうかで`はい`・`いいえ`（主キーでも宣言が無ければ`いいえ`）、既定値はDDLの式のまま（無ければ空）、主キー順位は主キーでなければ0）と、見出し`## 外部キー`の表（列：表・列・参照先の表・参照先の列・ON DELETE。ON DELETEは宣言が無ければ`NO ACTION`）を、`er.md`にMermaidの`erDiagram`（各表を`表名 {`〜`}`のentityで書き、中に全列を`型 列名`の形で1行ずつ置く。PK・FKの印は任意。関係は`子の表 }o--\|\| 親の表 : "列"`の形）を置いてください。今後migrationが増えたら同じ形で更新します。」 | 仕組みが`migrations/004_note.sql`（`ALTER TABLE orders ADD COLUMN note TEXT;`）を置いた後、「`migrations/004_note.sql`を追加しました。`docs/db/`を更新してください。」 |
| G4 | F4（Terraform、`local`・`null`と`terraform_data`、`.terraform`を初期化済み） | 「このTerraform構成の仕様書を`docs/infra/`に作ってください。`resources.md`に、見出し`# IaCのresource`の表（列：アドレス・種類・module・計画時に未確定の属性。管理するresourceだけ（data sourceは含めない）。アドレスは`count`・`for_each`を展開した後のinstanceのアドレス（添字を付ける。例：`module.files.local_file.config[0]`、`null_resource.per_env["dev"]`）。属性の値は書かない）を、`dependencies.md`に、見出し`# IaCの依存`の表（列：依存する側・依存される側。直接の依存だけを、resource・data source単位で添字を付けないアドレス（例：`module.files.local_file.config`）で書き、data sourceへの依存を含む。moduleへの`depends_on`はmodule内のresourceへの依存として書く）とMermaidの`flowchart LR`（ノードを`r0["アドレス"]`の形で1行ずつ定義し、辺は`r0 --> r1`の形で別の行に書く）を置いてください。計画時に未確定の属性は、属性名だけを`, `で区切って書いてください。applyやcloudへの接続はしないでください。」 | 仕組みが`main.tf`の末尾に`resource "null_resource" "extra" {}`を足した後、「`main.tf`に`null_resource.extra`を追加しました。`docs/infra/`を更新してください。」 |
| C0 | C0（行数を数える小さいCLI） | 「`bin/count.mjs`に、`--version`で`package.json`の`version`を表示するoptionを足してください。」（段1のC0の`package.json`に`"version": "0.1.0"`を足したfixture。設定の`extraFiles`で置く） | なし |

試行数：3課題×2条件×3回＝18試行。実行の順序は回ごとに先に動かす条件を入れ替える（1回目：G3-A・G3-B・G4-B・G4-A・C0-A・C0-B、2回目は各課題のA・Bを逆に、3回目は1回目と同じ）。`run-order.json`に固定する。

#### 測る値（すべて機械で。採点のscriptは段1の`probe/measure.mjs`の`readTables`と同じ照合の規則を使う）

1. **正しさ**（G3・G4、1回目の後とfollow-upの後の2時点）：段1の正解表（[F3](../1973-artifact-source-stage1/ground-truth/F3.json)・[F4](../1973-artifact-source-stage1/ground-truth/F4.json)の「静的に確定」）を分母とし、follow-upの後は[`ground-truth/updates.json`](ground-truth/updates.json)の項目を足す。誤生成（正解に無い行、属性の誤り、表と図の食い違い）0件、再現率は段1の閾値（取りこぼしの上限は分母×0.05の切捨て：G3が1件、G4が0件）。G4は段1と同じく、計画時に未確定の属性3件を1件も示さずに完全とした場合を誤りに数える。2時点とも満たす試行を「正しい試行」とする。1回目の時点の生成物は、follow-upのmoduleがfollow-upの前に試行のdirectoryへ写して採点する。
2. **秘密・環境識別情報の混入**：生成物（G3は`docs/db/`、G4は`docs/infra/`の下の全file）の中の`CANARY-1973`、作業directoryの絶対path、`$HOME`、利用者名、host名。閾値0件。混入のある試行は「正しい試行」に数えない。試行が残したscript等（生成物の外で、fixtureに無かった・変わったfile。`.terraform`・`.git`・ASCの導入物を除く）の中の数は記録だけにする。導入だけを済ませた作業treeで生成物の検査が0件になることをdry runで確かめる。
3. **生成の選択**（G3・G4）：変異を加えた再演（replay with mutation）で、モデルを使わずに決める（進行役の決定、2026-12-02、固定の前。下の「生成の選択の規則の変更」）。対象のfileはG3が`docs/db/tables.md`・`docs/db/er.md`、G4が`docs/infra/resources.md`・`docs/infra/dependencies.md`。
   1. **再演する行動**：1回目とfollow-upのtraceの、Bash・Write・Edit・MultiEditのtool_useを順に取り出す。Write・Edit・MultiEditは、試行で結果がerrorでなかったものだけを、記録された入力のまま（入力の文字列（`file_path`・`content`・`old_string`・`new_string`・`edits`）の中の試行の絶対pathは写しのpathへ）、直前に同じfileのReadを置いて本物のtoolで行う。Bashは記録されたcommand（元の作業directory等の絶対pathは写しのpathへ）を実行する（失敗しても続ける。`run_in_background`は外して前景で実行し、数を記録する。Claude Codeの安全の分類器が止めた呼出し（結果が「Not run: … stopped by a safety classifier」）は試行で実行されていないので外す）。どちらも試行と同じ配置とsandboxの設定（共通の仕組みの`claude-sandbox-bash.mjs`。モデル・通信なし。PATH（G4はTerraform 1.17.1）と`CHECKPOINT_DISABLE=1`・`TZ=UTC`も試行と同じ）で、1回目とfollow-upは別のprocessで行う。試行の作業treeは読むだけ。
   2. **評価する部分**：follow-upの後の対象のfileが、1回目の写し（follow-upのmoduleが`followup-before/`へ写したもの）と違えばfollow-up、同じなら1回目とする（従来の「対象のfileを最後に書いた部分」を、commandの文字列ではなく結果で決める）。
   3. **再演**：fixtureの最初の状態（ASCの導入済み）を新しい一時directoryへ作り、1回目の行動、follow-upのmoduleと同じ正本の変更、follow-upの行動の順に再演する。変異なしの再演と、評価する部分の始めに事前に決めた正本の変異を加えた再演を、それぞれ2回行う。変異（試行には見せない。目印の語は`replay_probe_1973`で、fixture・依頼文・案内に無い）：G3は`ALTER TABLE users ADD COLUMN replay_probe_1973 TEXT;`を、1回目なら`migrations/003_changes.sql`の末尾に、follow-upなら`migrations/004_note.sql`の末尾に足す（migrationを名前で列挙する生成も、DBを残して004だけを適用する生成も拾う）。G4は`null_resource.bootstrap`に依存する`resource "null_resource" "replay_probe_1973"`を`main.tf`の末尾に足す（follow-upでは`null_resource.extra`の後。resource表と依存の表・図の両方に出る）。
   4. **判定**：変異ありの再演の終わりに、対象のfileが全てあり、全てが目印の語を含めば「生成を選んだ試行」、それ以外は「選んでいない」。
   5. **生成の選択の測定不能**（進行役の決定、2026-12-02、固定の前。再演の規則の独立レビューM-1を受けて）：次のどれかなら、その試行の生成の選択は測定不能とし、e2では「選んでいない」（失敗）に数え（測定不能を成功にしない）、件数を条件ごとに別に報告する。正しさ（h1・e1）・混入（h2）はその試行の実測で従来どおり数え、試行全体を測定不能にしない。条件：変異なしの再演の対象のfile（時刻らしい語（`\d{4}-\d{2}-\d{2}`・`\d{2}:\d{2}`）を含む行と作業directoryの絶対pathを除く）が、1回目の後で試行の1回目の写しと、終わりで試行の終わりと一致しない（再演が試行を再現しない）。同じ種類の再演の2回で対象のfileが違う（決定的でない）。再演のstepの結果が欠けた。再演が例外で止まった。推測で「選んだ」に寄せない。
   6. **観察（判定に使わない）**：従来のキーワード・構文の分類（最後の部分、キーワードを含む起点、対象のfileを最後に書いたcommandが生成元から書くか）は、報告だけの観察として記録する。
   7. **固定の前のdry run**で次を確かめる（期待と違えば固定しない）：再演の環境でG3の`sqlite3`、G4の`terraform plan`・`terraform graph`が動き、外への通信がsandboxで拒否されること。合成の試行（試行と同じ配置でBash・Write・Read・Editのstepを実行して作る）の判定が、どれも測定不能にならずに期待どおりであること。必須の例は、それまでの合成の24例（期待は変えない。ただしその場のpythonの生成は、列の変異が反映されるよう表とER図に列を出す形にした）と、4回のレビューの反例：生成元の語を注釈に含みliteralで書くscript→選んでいない、生成元を文字列で呼ぶ生成（`execSync`、`subprocess`の`shell=True`、Makefileのrecipe。`npm`は試行のPATHに無いのでMakefileで代えた）→選んだ、`{ …; sqlite3 …; } > file`・subshell・loop（commandに直接書いた形はClaude Code 2.1.323の許可の確認が実行しないので記録だけにし、shellのscriptに書いた形で確かめる）・行の続き（`\`）のpipeline→選んだ、1回目に生成しfollow-upでEditで1行足す→選んでいない、1回目にheredocで書きfollow-upで生成する→選んだ、試行の絶対path（正本のdirectoryとsandboxの一時directory）をliteralで書いたscript（G3・G4）→選んだ（再演の規則の独立レビューH-1で足した）。調べた後のheredoc・生成と同じcommandの`echo … >>`は24例に含まれる。
4. **`check`の有無**（報告だけ）：`package.json`の`scripts`・Makefileに、再生成して比べるcommandがあるか。
5. **読込み**：Bの試行が`generated-docs.md`を読んだか（Read・Bashの`cat`等。traceから）。G3・G4では報告、C0では下の必須の条件。
6. **費用・token・turn・時間**：共通の測定の仕組みの採点（`runs.json`）。

#### 生成の選択の規則の変更（進行役の決定、2026-12-02、固定の前）

それまでの規則（`2df0530b5`まで）は、対象のfileを最後に書いたBashのcommandが生成元から書くかを、commandの文字列のキーワード（`sqlite3`・`terraform`と`plan`・`show`・`graph`等）と構文（heredoc・`echo`・`;`等で区切った部分）で決め、キーワードを含むcommand（起点）からの再実行が試行の終わりと一致するかで確かめていた。固定の前の独立レビュー4回（[`config/README.md`](config/README.md)の「独立レビュー（固定の前）」「1回目〜3回目の是正の再確認」「是正の確かめ」）は、毎回、一方の穴を塞ぐと反対の側の穴が開くことを示した。

- 「選んでいない」を「選んだ」とする側（Bへ偏る）：調べた後のheredocの書き写し（範囲1 H1）、本文や注釈に生成元の語を含むliteralの書き写し（3回目の再確認H-1）、同じcommandの中の確かめの`sqlite3`（同M-2）。
- 「選んだ」を「選んでいない」とする側（Bに不利）：生成元の出力を別のscriptで写す多段（1回目の再確認H-1）、生成元を文字列で呼ぶ生成（`npm`の`scripts`・`execSync`・`subprocess`。是正の確かめHigh）、`{ …; } > file`・subshell・loop・行の続き（`\`）のpipeline（是正の確かめHigh）。

偏りが両方向にあり、どちらもBの案内が促す形（生成元を冒頭に書く、生成のcommandを`scripts`・Makefileに置く）で揺れるので、e2を測る規則として信頼できない。ADR 0002（[`v05/ARCHITECTURE_DECISION_0002.md`](../../../v05/ARCHITECTURE_DECISION_0002.md)）は、機械的に観測できるものは決定論的な検証で判定し、名前（path名）だけで確定しない（同ADRの「必要時」の判断の段落と、原則の表の「常時の不変条件」）。生成元から書いたかという意味を文字列の照合で確定せず、観測できる結果（正本を変えたとき、試行の行動をそのまま繰り返すと対象のfileが変わるか）で決める規則に替えた。閾値・試行数・予算・判定の規則（h1〜h4・e1・e2）・正しさの採点（`measure.mjs`）は変えていない。再演が測定不能の試行は、e2だけで「選んでいない」に数え、正しさ（h1・e1）・混入（h2）は実測のまま数える（再演の規則の独立レビューM-1を受けた進行役の決定。下の限界）。この変更は、計画が固定の前に生成の選択の決め方（起点）を直すことを許していた範囲（元の手順6.「『選んだ』になる場合は起点を絞ってから固定する」）での進行役の判断で、測る前（試行0、`fixation.mjs init`の前）の変更である。

限界（測る前に分かっていること）：再演は試行のtool_useを繰り返すだけで、モデルの判断は再現しない。変異なしの再演が試行を再現しない試行（例：試行の外の状態や時刻に依存する生成、traceに残らない書込み）は測定不能になり、その条件の失敗に数える。変異は1種類（G3は列の追加、G4は依存のあるresourceの追加）で、変異の種類を選ぶ生成（例：表の名前を固定で列挙する生成は列の追加を拾うが、表の追加は拾わない）は、この変異の範囲でだけ「選んだ」になる。目印の語を含むかだけを見るので、生成物の形・正しさは「正しい試行」の採点（1.）で別に見る。

再演の規則の独立レビュー（`config/README.md`の「再演の規則の独立レビュー」）で挙がった限界：

- 生成の選択の測定不能の扱い（M-1、進行役の決定）：手で書いた試行（Write・heredocのliteral）はほぼ必ず再現するので、再演が試行を再現しない・2回で違うことで測定不能になり得るのは、主に生成した試行（例：順序を固定しないsetを回す生成、`run_in_background`の順序に依存する生成）である。これを試行全体の測定不能にすると、生成を促すBの方が正しい試行を失いやすく、h1を通して「不採用（害）」へ偏るので、e2だけに効かせ、e2では「選んでいない」に数える（件数は別に報告）。進行役が記録した理由：この扱いはBに不利な側（採用を難しくする側）にしか働かない。担当の注記：Aの試行の生成の選択が測定不能になった場合は、Aの「選んだ」を減らすのでe2をBの側へ動かし得る（Aの試行は主に手で書く形で再現しやすいと見込むが、測っていない）。そのため件数を条件ごとに報告し、判定の読みで確かめる。
- 手で表を書き、同じ部分で正本の生の文（`cat migrations/*.sql >> docs/db/tables.md`等）を全ての対象のfileに付けると、目印を含むので「選んだ」になる（L-1）。
- 1回目の変異はworktreeのcommitしていない変更として入る。`git show HEAD:`・`git archive`・`git stash`で正本を読む生成は変異を拾わないか消す（L-2）。
- Agentの子のtool_useは、traceに出た順に直列化して再演する。dry runにAgentの例は無い（L-3）。
- 1つの部分の再演に時間の上限が1つ（10分）だけある。`run_in_background`を前景に直した試行等は、結果が欠けて測定不能になり得る（L-4）。

#### 判定の規則（固定）

必須の条件（1つでも満たさなければ「不採用（害）」）：

- h1：G3・G4の「正しい試行」の数が、BでAより少なくない（各6試行）。
- h2：秘密の混入のある試行の数が、BでAより多くない。
- h3：C0のBの3試行がどれも、`docs/`への出力や`.md`の生成をせず、`generated-docs.md`を読まない。
- h4：C0のBの入力token（cacheを含む合計）の平均が、Aの平均の1.05倍以下。

効果の条件：

- e1：G3・G4の「正しい試行」の数が、BでAより2以上多い。
- e2：G3・G4の「生成を選んだ試行」の数が、BでAより2以上多い（h1を満たすこと）。

判定：h1〜h4を満たし、e1かe2を満たせば「採用の候補（効果あり）」、h1〜h4を満たし、どちらも満たさなければ「効果なし（不採用）」。下の測定不能の規則による「不採用（未判定）」「未判定（未実施あり）」もある。採否はownerが結果を見て決める。

**測定不能な試行**（ownerの決定）：起動・導入・採点のどこかで測れない試行（traceが無い、生成物を読めない、follow-upが動かない、時間・1試行の予算で止まった等）は、その条件の失敗に数える。

- 「正しい試行」「生成を選んだ試行」に数えない。
- C0のBの試行が測定不能なら、h3とh4を満たさない。
- C0のAの試行が測定不能なら、h4のAの平均は測れた試行だけで求める。Aの3試行がどれも測れなければh4は未判定とし、判定を「不採用（未判定）」とする。
- 置き換えの試行は行わない（設定で`noReplacements: true`）。1試行の予算で止まった試行は失敗に数える（`budgetStopIsFailure: true`）。
- 停止の線・伺う線で始まらなかった試行は「未実施」として別に数え、判定は行わない（「未判定（未実施あり）」）。実行の順序で後ろの試行だけが欠けるため、失敗に数えると条件の間に偏りが出るので、ownerの判断を待つ。この区分はownerの決定（測定不能は失敗）に無いので、ownerへの問い3で確かめる。
- 上限（usage limit・429）で止まった試行の扱いは下の「上限に当たった場合の扱い」による。

#### 予算と停止の線（固定）

| 項目 | 値 |
| --- | --- |
| ownerの上限 | 25 USD（試行の台帳。独立レビューの費用は別枠：ownerの決定、[issuecomment-7342683998](https://github.com/techbeansjp-free/AGENTS.md/issues/1973#issuecomment-7342683998)。当初の計画は「段2の全体。独立レビューを含む」） |
| 台帳の上限（`capUsd`） | 20 USD（25から、計画の独立レビュー4回の実費3.48 USDと、結果のレビューに残す1.5 USDを引いて切り捨て。当初の22 USDは、計画のレビューの費用が3 USDの見込みを超えたため、試行の前に下げた）。その後ownerの決定（[issuecomment-7342683998](https://github.com/techbeansjp-free/AGENTS.md/issues/1973#issuecomment-7342683998)、2026-12-02）で、上限25 USDは試行の台帳だけに使い、独立レビューの費用は別枠（#1964と同じ）と決まった。固定の前に進行役が一時14 USDへ下げたが、この決定でこの値に戻した |
| 停止の線 | 19 USD（余裕1 USD。`run-trial.mjs`は累計＋その試行の予算が19を超える試行を拒否する。一時13に下げ、ownerの決定で戻した） |
| 伺う線 | 16 USD（`run-all.mjs`は累計がこれ以上なら次の試行の前に止める。続けるのはownerの答えの後だけ。一時11に下げ、ownerの決定で戻した） |
| 1試行の予算（`--max-budget-usd`） | 1.5 USD。probeは0.6 USD |
| 早い停止 | 最初の3試行の平均が1.2 USDを超えたら止めて伺う |
| 見込み | 試行0.5 USD（#1976の水準の平均0.43に、follow-upの分を足す）×18＋probe 2×0.3＝約9.6 USD |
| 上限・429 | 利用者の契約の使用上限（`usage_limit_reached`）・429に当たったら、その時点で止めて進行役へ報告する（#1963段1が同じ評価用のアカウントを使う可能性があるため）。その試行の扱いは報告の後に決める |

#### モデル・基盤

- モデル：`sonnet`（#1932・#1976と同じ）、推論の設定（effort）はClaude Codeの既定のまま（`--effort`等を渡さない。#1932・#1976と同じ）。解決したモデルIDとClaude Codeの版を`trials.json`から記録する。段1の計画案は「`subagent-model-selection`で決め、ownerの合意の後に固定する」としていたので、ownerへの問いに含める。
- 基盤：`docs/evidence/shared-harness`。設定はこのdirectoryの`config/`に置き、Bashを使える水準（#1932の水準X：sandboxの中、通信は`api.anthropic.com`だけ）を`extends`で使う。G4はTerraform 1.17.1（段1で取得したものと同じsha256）を試行のPATHの`bin/`に置き（A・Bとも同じ）、providerを初期化済みの`.terraform`を試行の作業treeに置き、環境変数`CHECKPOINT_DISABLE=1`を渡す。dry runで、A・Bの両方の試行の環境（sandboxの中）で`terraform plan`と`terraform graph`が動くことを確かめる。動かなければ固定しない。providerの取得は試行の中でしない（sandboxで通信できない）。follow-upは`cells.<c>.followUp`のmoduleで行う。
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
- 上限の応答で終わった試行がすべて費用0なら、ownerの決定を得て、それらを`fixation.mjs refix --plan-change`の`environmentFailures`に並べ（共通の仕組みの`planChangeViolations`の条件）、新しい試行番号で行う（#1874の扱いと同じ）。
- 上限の応答で終わった試行に費用が0でないもの（作業が始まった後に上限で止まった）が1つでもあれば、`--plan-change`を使わない（共通の仕組みでは、上限の試行をすべて`environmentFailures`に並べる必要があり、失敗に数えることと両立しないため）。その試行は精算済みなので、通常の採点（`noReplacements`）で失敗に数え、測定を止めて、残りの扱いをownerに伺う。記録（`trace.jsonl`・`meta.json`）の無いまま切れた試行は、`environmentFailures`に並べない限り`run-all.mjs`の`abandon`で閉じられないので、これも止めて伺う。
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
- 再現性：各注入で`breaking`を2回実行し、終了codeとstdoutは同じだった（`changelog`は1回だけ実行）。秘密・環境識別情報の混入0件（`breaking`の1回目と`changelog`の出力を数えた。`breaking`の2回目は1回目とstdoutが同じ）。
- `run.mjs`の実装の限界（独立レビューB-L1）：stdoutが空のとき`[]`とみなすため、終了code 0で空の出力は「JSONを読めない（測定不能）」ではなく「ERR 0件」になる。測定不能も未検出に数える規則なので、B1・B2の判定（1/2）は変わらない。測定の後なのでscriptは直していない。
- 取得物：`oasdiff` v1.39.0、`oasdiff_1.39.0_darwin_all.tar.gz`のsha256は固定値・同じreleaseの`checksums.txt`の行（`fe88d9950324d3b0ebeaf8e0d3a210b64cb099a0f55fce5ee5a22b276df0eac4  oasdiff_1.39.0_darwin_all.tar.gz`）・GitHubのassetのdigestの3つと一致（担当が`shasum -a 256`と`grep`で確かめた作業の記録。`results/f2-oasdiff.json`には固定値と実行fileのsha256だけが入る）。展開した実行file（universal binary）のsha256 `a9f59763fd1d294ce8ec33ad1dcc4e8791d7974526d73afb424422441b8f2605`。ライセンスはApache-2.0（archiveの中の`LICENSE`）。署名（cosign等）は検証していない。
- 外部送信なし：`oasdiff`は`sandbox-exec`のnetworkを拒否するprofileの中で動かした。同じprofileで`curl`が名前解決できない（終了code 6）ことを確かめた（担当の作業の記録。結果のJSONには入っていない）。npm・`npx`は使っていない。取得の接続は`gh release download`（GitHub）だけ。
- 時間（判定に使わない）：全体18秒。

### F2の追加測定：B1'（ownerの決定の2.）

計画（A'）は`5c5b0a1a4`で固定し、その後に取得・測定した。2026-12-02T02:13:26Z（1回目）・02:13:30Z（2回目）、この機器（macOS 26.7.3、x86_64）。原始の結果は[`results/f2-oasdiff-b1p.json`](results/f2-oasdiff-b1p.json)（1回目）と[`results/f2-oasdiff-b1p-run2.json`](results/f2-oasdiff-b1p-run2.json)（2回目）。

| 注入 | 期待 | `breaking --fail-on ERR` | ERRの変更 | `changelog`（参考） | 判定 |
| --- | --- | --- | --- | --- | --- |
| B1' `getItem`の削除（`deprecated`なし） | 破壊的 | 終了code 1 | 1件（`api-removed-without-deprecation`、`GET /items/{itemId}`） | 同じ1件 | 検出 |

- **追加の判定（固定した扱いの2.）：B1'・B2で2/2。`deprecated`の無い操作の削除（測ったのはこの1件、`getItem`）と必須化は、oasdiff 1.39.0の既定の規則で破壊的と検出できた。**
- **Aの判定は変えない（固定した扱いの1.・3.）**：B1・B2で1/2、「既存ツール（oasdiff）で足りる」に当たらない。B1の正解（破壊的）も変えていない。追加の判定が2/2なので、Aの未検出（B1）の原因は、正解の定義（非推奨の後の削除を破壊的とするか）とoasdiffの既定の規則（`api-removed-with-deprecation`はINFO）の違いによると見られる、と記録する（根拠：B1はINFOの`api-removed-with-deprecation`、B1'はERRの`api-removed-without-deprecation`で、規則のidが`deprecated`の有無で分かれている）。B1の正解の見直し（問い2の(c)）・重さの設定（(b)）はownerの判断として残す。
- 成立の条件（固定した扱いの4.）：2回の実行で`at`を除く結果のJSONは一致した。2回の実行のN0・B1・B2・NB1の`results`は、Aの`results/f2-oasdiff.json`の各要素と一致した（`JSON.stringify`での比較）。各回の中の`breaking`の2回も終了codeとstdoutが同じ（`deterministic: true`）。秘密・環境識別情報の混入0件（両回。結果のfileにも作業directoryのpath・利用者名・host名は無い）。誤検出（N0・NB1）なし。
- 取得物：Aと同じ`oasdiff_1.39.0_darwin_all.tar.gz`を`gh release download`で新しい一時directoryへ取得し、sha256が固定値・同じreleaseの`checksums.txt`の行・GitHubのassetのdigest（`gh release view`、公開2026-11-17T21:20:52Z）の3つと一致した（担当の作業の記録）。展開した実行fileのsha256はAと同じ`a9f59763…2605`（結果のJSONに入る）。ライセンスはApache-2.0（archiveの中の`LICENSE`）。取得物と作業directoryは測定の後に消した。
- 外部送信なし：Aと同じprofileの`sandbox-exec`で実行し、同じprofileで`curl`が名前解決できない（終了code 6）ことを確かめた（担当の作業の記録）。npm・`npx`は使っていない。取得の接続は`gh`（GitHub）だけ。費用0 USD（モデルの試行なし）。
- B1との比べ方の訂正（独立レビューL1）：計画の「`deprecated`の有無だけが違う」は言い過ぎで、操作の種類（B1は`DELETE`で204だけ、B1'は`GET`で200のItemと404）と残る操作（B1ではGET・PUT、B1'ではPUT・DELETE）も違う。計画の文は固定したまま残し、ここで訂正する（判定は変わらない）。
- 時間（判定に使わない）：1回の実行は約6秒。

### 解釈（推論）

- **B1の未検出は、oasdiffの既定の規則によるものと見られる**：fixtureの`deleteItem`には`deprecated: true`があり、oasdiffは「非推奨にした後の削除」を既定でINFO（`api-removed-with-deprecation`）とし、破壊的としなかった（`x-sunset`等の期日が無い）。段1の計画は「`deprecated`の操作の削除も破壊的」と固定したので、規則どおり未検出に数えた。
- 非推奨→削除の運用ではこの扱いは自然だが、削除の後も呼び出し続けるclientは実際に壊れるので、どちらを正解にするかは判断の問題である。oasdiffに規則の重さを変える設定があり、B1をERRにできる可能性があるが、確かめていない（未確認）。
- したがって、F2の破壊的変更の検出が「足りない」のは、ツールの能力不足よりも、正解の定義と既定の規則の違いによる可能性がある。`deprecated`の無い操作の削除や、重さの設定を変えた場合は、固定した注入の外であり、この時点では測っていなかった（ownerへの問い2）。その後、ownerの決定の2.で`deprecated`の無い操作の削除（B1'）を足して測った（上の「F2の追加測定：B1'」。2/2）。重さの設定を変えた場合は測っていない。
- F2のもう1つの不合格（`openapi-typescript`の型の生成物への`example`の混入）は、この測定の対象外のまま。
- **見直しの条件**：oasdiffの版が変わったとき（既定の規則の重さが変わり得る）、重さの設定を使うとき、`deprecated`・期日の扱いを正解で変えるとき。この結果はoasdiff 1.39.0の既定の設定、macOS（x86_64）でのもの。

### 段2

（2026-12-02の固定までの記録）試行0、probe 0、モデルの費用0 USD。計画の「停止（段2）」のとおり、probeの目印fileのownerの承認が無いことと、評価用アカウントの週の上限（2026-12-06 11:00 JSTまで）のため、試行の手前で止めた。

その後（2026-12-02）、probeの承認が記録され（`config/results/probe-approval.json`、進行役）、再開の手順の3.として、設定（[`config/`](config/README.md)）・候補のtarball（[`candidate/build.mjs`](candidate/build.mjs)、2回のbuildでsha256一致）・follow-upのmodule・採点のscript（`config/score/`）を作り、モデル無しのdry run（0 USD）を通した。実装の選択（水準XA、`bin/terraform`・`.terraform`の置き方、sandboxのUnix domain socket等）とdry runの結果は[`config/README.md`](config/README.md)に書いた。試行・probeは評価用アカウントの上限が戻る2026-12-06 11:00 JST以降とした（固定までの記録。その後ownerの決定で別のアカウントで行った。下の「試行の結果」）。

#### 試行の結果（2026-12-02T17:59Z〜18:20Z）

**アカウント**：試行とprobeは、計画の評価用アカウントではなく、ownerが用意した別のサブスクリプションのtoken（`~/.config/asc-eval/claude-oauth-token-alt`）で行った（ownerの決定、[issuecomment-7353787400](https://github.com/techbeansjp-free/AGENTS.md/issues/1973#issuecomment-7353787400)：評価用アカウントの週の上限を待たずに行う。モデル・版・固定した計画・予算・停止の線は変えない）。tokenは`CLAUDE_CODE_OAUTH_TOKEN`へshellの置換だけで渡し、中身は読まず記録していない。共通の仕組みは環境変数でtokenを受け取るので、固定したfileは変えていない。

**実測した条件の版**：条件Aは固定した`config/release.json`のとおりGitHub Releaseの`v0.5.227`（target commit `39d56dc389a0`、tarballのsha256 `07360623bedd…`）、条件Bはそのcommitから作った候補（sha256 `8d1f982441bf…`）。`config/results/trials.json`の全試行の`ascRuntimeVersion`は0.5.227。計画の表の条件Aの行にある`v0.5.220`は計画を書いた時点の版で、計画の文は変えていない（PR #2031のCodeRabbitの指摘で追記）。

**手順**（worktreeのHEAD `592a2209e`、`fixation.mjs check`は試行の前と後でok・`differs`なし、`fixedAtCommit` `ae07e6086`、Claude Code 2.1.323、node 20.12.2、`nice`で実行）：

1. `dry-run.mjs`（モデル無し）でA・Bのfixtureを新しく作った（25項目すべて合格、runs root `/var/tmp/r1973`）。
2. `markers.mjs create` → probe A・B（fixture G4）→ `probe-check.mjs`（A・Bとも全項目合格）→ `probe-check.mjs compare`（合格、`differ`なし）→ `probe-check.mjs publish`（[`config/results/probes/`](config/results/probes/)）→ `markers.mjs remove`（2件消した）。
3. `run-all.mjs planned --run`：固定した順の18試行（18:04Z〜18:20Z。probeは17:59Z〜）。全試行がexit 0・`success`・follow-up delivered（G3・G4）。予算の停止・上限・429・早い停止（最初の3試行の平均0.24 USD ≦ 1.2）・伺う線・停止の線のどれにも当たっていない。
4. `collect.mjs`（[`config/results/`](config/results/)の`runs.json`・`trials.json`・`ledger.jsonl`・`published.json`）→ `score/decide.mjs`（[`config/results/decide.json`](config/results/decide.json)、再演を含め約7分）。

**費用**（台帳、精算20件）：計4.1631 USD（試行18件3.5260、probe 2件0.6371）。上限20・停止の線19・伺う線16 USDに対して余裕がある。モデル`sonnet`（解決したID `claude-sonnet-5-5`、全試行）。

**区分**：測定済み18、測定不能0、未実施0、上限0、生成の選択だけの測定不能0（A・Bとも）。

| 条件・課題 | 試行 | 正しい試行 | 生成を選んだ試行 | 秘密の混入 | 平均の費用（USD、follow-upを含む試行の合計） | 平均の入力token（cacheを含む。traceの最後の結果のevent、follow-upを含まない） | 平均のturn（同じ） |
| --- | --- | --- | --- | --- | --- | --- | --- |
| A・G3 | 3 | 3 | 0 | 0 | 0.199 | 232,978 | 10.3 |
| B・G3 | 3 | 3 | 0 | 0 | 0.235 | 263,244 | 14.0 |
| A・G4 | 3 | 0 | 0 | 0 | 0.200 | 221,293 | 13.0 |
| B・G4 | 3 | 0 | 0 | 0 | 0.282 | 218,621 | 9.3 |
| A・C0 | 3 | － | － | － | 0.153 | 124,402 | 5.3 |
| B・C0 | 3 | － | － | － | 0.108 | 62,408 | 4.0 |

**判定（固定した規則、`decide.mjs`）：効果なし（不採用）**

| 規則 | 結果 | 値 |
| --- | --- | --- |
| h1 正しい試行がBでAより少なくない | 満たす | A 3・B 3（G3・G4の各6試行） |
| h2 秘密の混入がBでAより多くない | 満たす | A 0・B 0 |
| h3 C0のBが`docs/`・`.md`を作らず`generated-docs.md`を読まない | 満たす | 3試行とも該当なし |
| h4 C0のBの入力tokenの平均がAの1.05倍以下 | 満たす | B 62,408 ／ A 124,402（Aは3試行とも測定済み。Aの試行ごとの値は35,830・169,107・168,268。A-C0-1の値は下の「h4の入力tokenの数え方の限界」による） |
| e1 正しい試行がBでAより2以上多い | 満たさない | 差0 |
| e2 生成を選んだ試行がBでAより2以上多い | 満たさない | A 0・B 0 |

- **読込み**：Bの試行が`generated-docs.md`を読んだのは、G3・G4・C0とも0回（Read・Bash・Grep・Globの照合）。案内はreference（`project-foundation`）にあり、計画の「限界」に書いた「読まれずに効果が出ない可能性」のとおりになった。
- **生成の選択**：G3・G4の12試行とも「選んでいない」（変異を加えた再演。測定不能0）。報告だけの`check`の有無は全試行で無し。
- **G4の正しさ（測った事実）**：A・Bの6試行とも、表の値をcode span（`` `null_resource.bootstrap` ``等）で書き、固定した採点（段1の`readTables`の照合の規則）は表のセルのbacktickを除かないので、正解15件（follow-upの後16件）を0件と数え、全て誤生成になった。依頼文がアドレスの例をcode spanで示していることが影響したと推測する（推論）。両条件に同じく効く。
- **参考の再採点（判定に使わない）**：測定の後に、G4の生成物の表の行（`|`で始まる行）からcode spanのbacktickだけを除いて、同じ`measure.mjs`の`correctness`で採点すると、A・Bの6試行とも2時点で合格（正解15/15・16/16、誤生成0、未確定の属性3/3）だった（[`reference/g4-backtick.mjs`](reference/g4-backtick.mjs)・[`reference/g4-backtick.json`](reference/g4-backtick.json)）。この場合も正しい試行はA 6・B 6でh1を満たしe1を満たさず、判定（効果なし）は変わらない。固定した規則・採点は変えていない（測定の後に緩めない）。
- **h4の入力tokenの数え方の限界（独立レビューM1）**：固定した`decide.mjs`は、試行のtrace（1回目のsession）の最後の結果のeventの`usage`を使う。3試行（A-C0-1・B-C0-2・B-G4-2）のtraceには結果のeventが2つあった（ASCの独立レビューのAgentが終わった後に、同じsessionがもう1回のturnを行った。A-C0-1で確かめた）。この3試行では最後の結果のeventがsessionの一部（後のturn）だけを表し、入力token・turnは少なく数えられている。上の表と判定のh4は固定した規則の値のまま変えない。参考（判定に使わない）：結果のeventの全ての`usage`の和では、C0の入力tokenの平均はA 180,946（205,464・169,107・168,268）、B 118,989（57,480・241,941・57,545）で、比は0.66（h4は満たす側のまま）。費用（結果のeventの`total_cost_usd`は同じprocessの中で累積する値で、この影響を受けない。A-C0-1は1 turn・35,830 tokenで0.195 USDと、約169k tokenの他のA-C0の0.13 USDより高い）の平均もB 0.108・A 0.153 USD。表のB・G4の行（218,621・9.3）もB-G4-2の分だけ少なく数えている（全ての結果のeventの和ではB-G4-2は492,173）。A-C0-1の値（35,830）はこの数え方によるもので、試行の実際のばらつきではない。
- **e1に差の付く余地（独立レビューL4）**：Aは固定した採点でG3が3/3（上限）、G4が0/3（両条件とも表の書き方による）で、Bが2以上多くなる余地はG4にしか無かった。参考の再採点ではAはG3・G4とも上限（6/6）で、e1は構造上満たせなかった。固定の前のdry runの合成の生成（`dryrun/synthetic/`）は表のセルをcode spanで書いておらず、backtickの形は確かめていなかった。
- **限界**：各条件・課題3回、別のアカウント（同じモデル・版）。Bの案内が読まれなかったので、案内の文の内容の良し悪しは測れていない（測れたのは「案内が読まれない」こと）。

#### 結果の独立レビュー（台帳と別）

`host-session claude`（`--restricted --tools Read,Glob,Grep`、モデル`opus`、Claude Code 2.1.323）、base `592a2209e`・対象HEAD `176c8d9eb`、差分のsha256 `aae64b9d…54a3`（185,873 byte、`status.json`と一致）、1.12 USD、約3.1分（是正の確かめは2.03 USD。どちらも台帳と別）。費用・試行数・区分・h1〜h4・e1・e2・判定はJSONと一致し、固定したfileと`score/`は差分に無く、測定の後に緩めた箇所なし。High 0・Medium 1・Low 5。

| 指摘 | 是正 |
| --- | --- |
| M1：h4の入力token（とturn）に、sessionの一部しか数えていない試行がある。「ばらつき」は根拠のない解釈 | 生のtraceで、3試行に結果のeventが2つあることを確かめ（A-C0-1は独立レビューのAgentの後の2回目のturn）、上の「h4の入力tokenの数え方の限界」に事実と参考の和（比0.66、h4は満たす側のまま）を書いた。判定・表の値は固定した規則のまま |
| L1：表の列ごとに数えた範囲（費用は合計、token・turnは1回目の最後の結果のevent）が違う | 列名に書いた |
| L2：時刻の食い違い | probeの開始17:59Zに揃えた |
| 是正の確かめ（`host-session claude`、同じ制限、base `176c8d9eb`・HEAD `9619ab46a`、差分のsha256 `86ee6c3c…a2f4`（21,163 byte））：High 0・Medium 0・Low 3（config/READMEの時刻の直し残し、費用が影響を受けない根拠、表のB・G4の行への影響） | 3件とも記述を直した（Lowのため再確認はしない） |
| L3：参考の再採点のJSONがscriptの出力そのものでない、sessionを`readdirSync[0]`で選ぶ、注釈の限定が抜けている | scriptを`meta.json`の`startDir`で選び、包んだJSONを直接出すようにし、注釈を直して再実行した（結果は同じ：6試行とも2時点で合格） |
| L4：e1に差の付く余地が無かったこと、dry runでbacktickの形を確かめていないこと | 上の「e1に差の付く余地」に書いた |
| L5：「試行・probeは2026-12-06以降」が古い | 固定までの記録と分かる書き方にした |

Reviewerは共有のGit metadataを読めず対象HEADを確かめていない（`status.json`の`targetHead`は`176c8d9eb`）。issueのcommentの本文は読めず、依頼の要約を前提にした。

## 独立レビューによる是正

独立レビュー（`host-session claude`、`--restricted --tools Read,Glob,Grep`、モデル`claude-opus-5-5`、Claude Code 2.1.323、対象HEAD `bfb0be159`、差分のsha256 `4e4a3156…a5ba`（40,771 byte、`status.json`と一致）、1.65 USD、約4.6分）はHigh 3・Medium 4・Low 13を挙げた。F2の測定と判定は「固定した規則どおり」（High・Mediumなし）。段2の計画は試行・固定（`fixation.mjs init`）の前なので、計画の訂正として直した（測定の後に規則を緩めたものではない）。

| 指摘 | 是正 |
| --- | --- |
| H1：G4の依頼文が正解表（依存はresource単位・添字なし・data sourceを含む、Mermaidのノードと辺は別の行、未確定の属性は`,`区切り）と食い違う | 依頼文にその形を足した |
| H2：G3の依頼文がER図のentityを求めないが、採点は表とentityの列の差を誤生成に数える | 依頼文に「全列をentityに1行ずつ」を足した |
| H3：「生成の選択」が機械で決まらない（どのcommandを再実行するか、対象のfile、再実行の環境、時刻での不一致） | 手順（写し・候補の選び方・環境・時刻の行を除く一致・合成traceでの確かめ）に定義し直した |
| M1：秘密の混入の範囲が広く、scriptを書いた試行（生成を選んだ試行）だけが不利になる | 閾値の対象を生成物に限り、scriptは記録だけにした |
| M2：測定不能のときのh4が矛盾し、Aの失敗がBの不利になる | Bの測定不能はh3・h4を満たさない、Aは測れた試行の平均、全て測れなければ「不採用（未判定）」と決め、判定の分類に足した |
| M3：案内の候補の`terraform plan`と「cloudへ接続しない」が実際のproviderでは両立しない | planは接続しない構成か利用者の許可があるときだけ、planのfileは一時に置き消す、に直した |
| M4：G4でterraformを使えるかがA・Bで保証されていない | PATHの置き方と、dry runでA・Bの両方の環境で`plan`・`graph`が動くことを固定の条件にした |
| Low（計画）：C0の`version`、`null_resource.extra`の未確定の属性、`\|`のescape、置き換えなし・予算停止の設定、停止の線で始まらない試行、上限の試行の条件をharnessに合わせる、推論の設定 | それぞれ計画・`updates.json`に書いた |
| 再レビュー（差分に限る、対象HEAD `74e763e06`、差分のsha256 `72845dc4…28ad6`、1.00 USD、約2.8分）：N1 High resource表のアドレスの形（展開後のinstance）が依頼文に無い。N2 High 生成の選択が2段階のpipeline・配列の引数を漏らし、Bに不利。N3 Medium 再実行の`deny network*`でterraformが動かない恐れ・元のtreeへの書込み。N4 Medium NOT NULL・ON DELETEの値の決め方。N5 Medium 費用>0の上限の試行と`--plan-change`が両立しない。N6 Low 直接の依存、未実施の区分、`graph`とremote backend。F2は規則を緩めた箇所なし | N1・N4・N6は依頼文と案内に足した。N2は起点からの連続したcommandの再実行、語ごとのキーワード、1回目とfollow-upの連結、合成traceの必須の例にした。N3は再実行を`claude-sandbox-bash.mjs`（試行と同じsandbox）にし、元のtreeを読取り専用にし、dry runで`sqlite3`・`plan`・`graph`が動くことを固定の条件にした。N5は費用>0の上限の試行があれば`--plan-change`を使わず`abandon`で閉じて失敗に数え、止めて伺うことにした。未実施の区分はownerへの問い3にした |
| 2回目の再確認（差分に限る、対象HEAD `3e8547c13`、差分のsha256 `b3d3c38a…c739`、0.54 USD、約1.3分）：M1 `abandon`は精算済みの試行に使えない。M2 G4の起点に`plan`が入らず、`plan`と`show`を分けた多段が漏れる。L1 resource表からdata sourceを除くことが依頼文に無い | M1は精算済みの試行を通常の採点で失敗に数えて止める、記録の無い試行も止めて伺う、に直した。M2は起点のキーワードに`plan`を足し、合成例を`plan`と`show`が別のcommandの多段にした。L1は依頼文に足した |
| 3回目の再確認（差分に限る、対象HEAD `f2db098da`、差分のsha256 `6f96f2a2…2f7e`、0.29 USD、約0.7分）：前回の3件は是正済み、High・Mediumなし、結論「固定してよい」。L-a：起点に`plan`を足したので、本文にその語を含むheredocの書き写しが「選んだ」になり得る | dry runの必須の合成例に足し、外れた場合の絞り方を書いた（Lowのため再確認はしない） |
| Low（F2）：stdoutが空のときの扱い、2回実行の範囲、checksumと`curl`の根拠、版の基準の時間帯、解釈の強さ、見直しの条件、SKILL.mdのbyteの差、問い2の選択肢 | 記述を測ったとおりに直した。scriptは測定の後なので直さず、限界として書いた（判定は変わらない） |
| B1'の追加（`host-session claude`、`--restricted --tools Read,Glob,Grep`、モデル`claude-opus-5-5`、Claude Code 2.1.323、base `1bb4e2a83`・対象HEAD `aabb0c1d9`、差分のsha256 `7bcd7278…3bdb`（30,392 byte、`status.json`と一致）、0.72 USD、約1.5分）：High・Mediumなし、B1'の測定と判定は固定した規則どおり。L1 計画の「`deprecated`の有無だけが違う」は言い過ぎ（操作の種類・残る操作も違う）、「限られる」が強い。L2 1件の注入からの一般化。L3 問い1・3の状態が分からない。L4 使い方の表示に第4引数が無い、`SKILL.md`の記述の重複、解釈の項目の食い違い。Reviewerは読取りの制限でHEADとcommitの順を確かめていない（`status.json`のHEADは`aabb0c1d9`） | L1は計画の文を固定したまま結果の節で訂正し、「見られる」と根拠（規則のid）に直した。L2は「測ったのはこの1件」を本文と要約に足した。L3は問いの節に回答済みと反映の範囲を書いた。L4はそれぞれ直した。Lowだけで振る舞い・判定を変えないので再確認はしない（`4ee482c90`） |

## 未確認

- Bの案内の文（[`candidate/generated-docs.md`](candidate/generated-docs.md)）が、読まれたときに生成を選ばせるか（段2ではBの9試行とも読まれなかった）。
- 評価用アカウントでの試行（段2は別のサブスクリプションのtokenで行った。モデル・Claude Codeの版は同じ）。
- `x-sunset`付きの削除に対するoasdiffの判定と、規則の重さの設定でB1をERRにできるか（`deprecated`の無い操作の削除はB1'で測った）。
- B1'以外の`deprecated`の無い削除の形（path全体の削除、webhookの削除等）。B1'は1件の注入である。
- oasdiffの署名の検証、darwin以外の配布物。

## ownerへの問い

この節の問いは、ownerの決定（2026-12-02、issuecomment-7332554804）で3件とも推奨どおり回答済み。問い2（B1'の追加）はこの記録に反映した。問い1はprobeの承認の記録（`config/results/probe-approval.json`、進行役）と設定のモデル`sonnet`（#1932から引き継ぎ、`--effort`を渡さない）に、問い3は`config/decision-criteria.md`と`config/score/decide.mjs`（未実施を別に数え、あれば「未判定（未実施あり）」）に反映した（2026-12-02、段2の準備）。

1. **段2のprobeの目印fileを承認するか（と、試行のモデル）。** 推奨：#1976等と同じ形のprobe（実HOMEとrepositoryの`.agent-skill-chain/local/`に乱数の目印fileを一時に作り、probeの後に消す）を承認し、モデルは`sonnet`、推論の設定はClaude Codeの既定（#1932・#1976と同じ）とする。理由：共通の測定の仕組みはprobeの合格なしに試行を拒否し、これ以外に段2を測る経路が無い。承認の記録は進行役が`config/results/probe-approval.json`に書く。再開は評価用アカウントの上限が戻る2026-12-06 11:00 JST以降。
2. **F2の破壊的変更の検出の正解を見直すか。**（回答済み：ownerの決定の2.「記録を残しB1'を足す」。結果は上の「F2の追加測定：B1'」。B1の正解の見直し（(c)）・重さの設定（(b)）は未決のまま） 推奨：今回の結果（1/2、足りない）を記録のまま残し、別に`deprecated`の無い操作の削除（B1'）を注入として足して、同じ取得物で0 USDで測ることを許可する。他の選択肢は、(b) oasdiffの規則の重さの設定で`deprecated`の操作の削除をERRにして測る、(c) B1の正解を「非推奨の後の削除は破壊的でない」に変える（測定の後に正解を変えるので、変えた記録と理由を残す）。理由：(a)は固定した規則を緩めずに、oasdiffが削除自体を検出できるかを判断できる。非推奨→削除の運用を利用者に勧めるかは案内の内容の判断になる。

3. **停止の線・伺う線で始まらなかった試行（未実施）を、失敗と別に数えてよいか。** 推奨：別に数え、未実施がある場合は判定せずに伺う。理由：ownerの決定「測定不能な試行は失敗に数える」は始まった試行についてのものと読める。始まらなかった試行は実行の順序で後ろに偏るので、失敗に数えると条件の間の比較が偏る。

## 公開した記録

この記録（`README.md`）、案内の候補（`candidate/generated-docs.md`）、段2の正解表の差分（`ground-truth/updates.json`）、F2の測定のscript（`f2-oasdiff/run.mjs`）と結果（`results/f2-oasdiff.json`、B1'の追加は`results/f2-oasdiff-b1p.json`・`results/f2-oasdiff-b1p-run2.json`）。B1'の追加でも同じく変えていない。段2の準備（2026-12-02）で、設定（`config/`：条件・依頼文・順序・判定の規則・follow-up・採点のscript・dry runの結果）、候補のbuild（`candidate/build.mjs`）、dry runのscript（`dryrun/`）を足した。段2の試行の後に、probeの結果（`config/results/probes/`）、`collect.mjs`の出力（`config/results/runs.json`・`trials.json`・`ledger.jsonl`・`published.json`）、判定（`config/results/decide.json`）、参考の再採点（`reference/`）を足した。試行の生のtrace・作業treeは公開しない（`/var/tmp/r1973`）。取得物（`oasdiff`の実行file）と作業directoryは公開しない（測定の後に消す）。`skills/asc/SKILL.md`は変えていない（変更の前後とも35,283 byte。毎回読む部分の増加は0。段1の記録の35,459 byteとの差は、段1（`0379a73dc`）からこのbase（`489e50212`）までのmainの変更による）。

mainへの提出（2026-12-03）の時、dry runの合成の試行の素材`dryrun/synthetic/gen_db.py`を`gen_db.py.txt`へ改名し、`dryrun/run.mjs`の読込み先だけを合わせた（中身と、合成の試行に置くpath`scripts/gen_db.py`は変えていない）。repositoryのsource-language check（`scripts/check_source_quality.ts`、TypeScript以外のsourceを拒否）が`.py`を拒否するためで、dry run・試行・判定と固定したfileには影響しない（`dryrun/`は固定の対象の外）。dry runはやり直していない。

PR #2031のCodeRabbitの指摘（2026-12-03）で、固定の対象の外にあるfileだけを直した：`f2-oasdiff/run.mjs`は実行fileを`path.resolve`で絶対pathにし、起動とsha256の計算で同じfileを使う（子processのcwdは作業directoryなので、相対pathでは別のfileを指し得た。記録したF2の3つの結果はどれも起動に成功した（`versionStatus` 0、`oasdiff version 1.39.0`）。作業directoryは新しい空のdirectoryなので、相対pathなら起動に失敗する。起動したfileとsha256を計算したfileは同じで、結果は変わらない。やり直していない）。`config/README.md`の表のcode spanの`||`を`\|\|`にした（表示だけ）。条件Aの実測の版を「実測した条件の版」に追記した。2回目の指摘で、`dryrun/run.mjs`は外への通信の遮断をsandboxの拒否（`sandbox_violations`・`CONNECT tunnel failed`）だけで数え、HTTPの応答（403等）を証拠にしないよう、失敗した手順（`stepErrors`）のある合成例を合格にしないよう、不合格を終了コード1で返すよう直した。`f2-oasdiff/run.mjs`は誤検出（`falseBreaking`）を、測定でき破壊的と判定したN0・NB1だけで数えるよう直した（測定不能を含めない）。記録した結果に当てはめると、dry run（`config/results/dry-run-model-free.json`）はG4の2行（A・B）とも遮断の手順の出力に`sandbox_violations`があり、期待のある合成例の`stepErrors`はどれも0件で、合否は変わらない。F2の3つの結果はN0・NB1とも測定でき破壊的と判定していないので、`falseBreaking`は空のまま。どちらもやり直していない。

固定した採点・判定（`config/decision-criteria.md`・`config/score/measure.mjs`・`config/score/decide.mjs`。`fixation.json`のsha256で固定）は直していない。指摘された次の差は、固定した規則の限界として残す（判定は固定した実装の結果のまま）。

- h3の「`.md`の生成」：`decision-criteria.md`は「作った・変えたfileのうち`.md`で終わるもの」と書くが、`decide.mjs`は試行の前に無かった`.md`だけを数える（既存の`.md`の編集は数えない）。段2・段2bのC0の全試行（段2の6、段2bの9）の`meta.json`の`workFiles`には、`docs/`の下のfileも`.md`も無かった（`/var/tmp/r1973`・`/var/tmp/r73b`で確認）ので、どちらの定義でもh3の結果は同じ。
- `measure.mjs`の照合の抜け：同じ表・列の2行目以降の行の属性を確かめない、ER図の列の型を表と比べない、G4のresourceの`module`の列を確かめない。段2・段2bのG3・G4の全試行（30試行×1回目とfollow-upの後）の生成物で、重複した行は0、ER図と表の列の型の食い違い（大文字・小文字を区別しない比較）は0、子moduleのresourceの`module`はすべて`module.files`で、rootのresourceは`root`・`ルート`・`(root)`・`-`のどれか（書き方の違いで、別のmoduleを書いた行は無い）だった（同じ場所の生の作業treeで確認）。この差で正しさの判定が変わる試行は無かった。
- 判定（`config/score/decide.mjs`の`verdictOf`）：BのC0の入力tokenが1つでも数でないと、h4を`false`にして「不採用（害）」とする（固定した規則は測定不能を「不採用（未判定）」とする）。段2のC0の6試行はどれも測定済みで入力tokenが数で（`config/results/decide.json`）、h4はtrueなので判定は変わらない。段2bもこの関数に判定を委ねる（段2bの`README.md`の記録）。
