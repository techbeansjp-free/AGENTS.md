<!-- evidence-summary: #2220（研究モード）P0の照合（読むだけ、LLM試行なし。固定SHA 9e09c65b6・v0.5.385、#2179のPR #2239の差分は12ae22b9dで照合）：添付仕様の要求34件（FR 24・NFR 10）は既存充足0・部分充足18・不足14・矛盾1・未確認1。部分充足の半数超（10件）は根拠が開発repo専用のbenchと評価記録の慣行で、利用者projectへは届いていない。研究データの置き場（仕様案の`.agent-skill-chain/`配下は利用者がGitで共有する場所）、Hookの強制（#2186の止めない契約・CodexにHookなし・設定はproject全体）、正本DB（ADR 0005の条件6）はowner判断が要る。node:sqliteと拡張ロードはNode 22.13.0から使える（実験的機能、Node 22.13.0での実行は未確認）。製品は変えていない -->

# #2220 研究モード P0：添付仕様と現行コードの照合

Issue [#2220](https://github.com/techbeansjp-free/AGENTS.md/issues/2220)の受入A（着手・既存機構との整合）のうち、ownerが2026-12-11に先行を許可した「(1) 添付仕様と現行コードの照合・追跡表・ADR審査の下書き（読むだけ）」の記録。研究の実行・LLMを使う試行・bench・配布物や既存のCLI・Skill・Hookの変更は行っていない。

- 入力の仕様：`ASC-Research-Mode-Spec-v0.2.0.zip`（SHA-256 `6672d5f79e9d4d25af9a47a40ea7003eae232f90dc88c4c2162195b11747ec96`、Issue本文の値と一致）。非公開のため、本書ではFR・NFR・T・O・Dの番号と自分の言葉での短い要約だけを書き、本文・コード・旧検証scriptは転記しない。仕様は旧main `124c6513709a84eba2a77a5bb51e4616baad5c46`（2026-12-09）時点の部分調査で書かれている。
- 照合したコード：worktreeのHEAD `9e09c65b6034386f08f73b142b3b5c5715163433`（v0.5.385）。本書の`path:行`は、断りがなければこのSHAの行番号。照合中にPR #2239（#2179）がmergeされ、mainは`12ae22b9d4c21e90c223abc1cda558e12335329d`（v0.5.386）へ進んだ。PR #2239が変えたfile（`bin/asc-v05.mjs`、`src/edit-context.mjs`、`src/external-change-guard.mjs`、`src/guidance-section.mjs`、`src/host-session.mjs`、`src/risk-check.mjs`、`src/worktree-execution.mjs`、`skills/asc/references/host-session.md`、`v05/USAGE.md`）は`git diff 9e09c65b6 12ae22b9d`を読み、本書で引く行を12ae22b9dでも確かめた（引いた行の番号が変わったのは`src/host-session.mjs`と`bin/asc-v05.mjs`の一部で、表に両方を書く）。
- 判定の語：**既存充足**＝現行の配布物で要求を満たす根拠の行を示せる。**部分充足**＝一部を満たす、または同じ働きの機構が開発repo専用・研究経路で未実証。**不足**＝相当する機構が無い（再利用できる前例はあり得る）。**矛盾**＝仕様の要求と現行の契約・コードが両側の根拠付きで食い違う。**未確認**＝根拠を確かめられなかった。旧v0.4の実装はv0.5の現行機能として数えない。

## 1. 対象commit

照合を始めたとき（9e09c65b6が最新のmain）の`NODENV_VERSION=24.11.0 node docs/evidence/shared-harness/baseline-pin.mjs --issue 2220 --markdown`の出力（終了code 0）：

| 項目 | 値 |
| --- | --- |
| 収集日時 | 2026-12-10T16:48:09.243Z |
| repository | techbeansjp-free/AGENTS.md |
| main（完全SHA） | `9e09c65b6034386f08f73b142b3b5c5715163433`（GitHubのmainと一致） |
| 作業のHEAD | `9e09c65b6034386f08f73b142b3b5c5715163433`（baseを含む） |
| 最新release | `v0.5.385`（2026-12-10T15:53:24Z）。tagのcommit `9e09c65b6034386f08f73b142b3b5c5715163433`（baseと同じ） |
| tarball | `agent-skill-chain-0.5.385.tgz`（594753 byte）sha256 `598610875655d25b561958df5bf3f8ec9163b93393b1ea1694cb08a4baf46574`。SHA256SUMS・GitHubのdigestと一致、収録のpackage.jsonの`version`は0.5.385、`source-commit.txt`はtagのcommitと一致 |
| Host | claude 2.1.339 |
| Node・Git | Node v24.11.0、Git 2.50.1 |

| 種類 | 番号 | 状態 | 詳細 |
| --- | --- | --- | --- |
| Issue | #2220 | OPEN |  |

PR #2239のmerge後に同じコマンドを再実行した出力（終了code 0）。mainは12ae22b9dで、worktreeのHEADは9e09c65b6のまま（rebaseしていない）：

| 項目 | 値 |
| --- | --- |
| 収集日時 | 2026-12-10T16:56:49.096Z |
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

モデル：照合はモデルを評価対象にしていない（LLM試行なし）。本書を書いたのはClaude Code上のサブエージェント（`claude-opus-5-5`）。見直しの条件：#2179の完了（受入A1の基準版の固定）、#2186・#2192・#2183の完了、`bin/asc-v05.mjs`・`src/project-assets.mjs`・`src/project-launcher.mjs`・Hook登録の変更、Host（Claude Code・Codex）のHook仕様の変更、`engines.node`の変更。モデル・Hostの変更だけでは表の判定は変わらない（コードと文書の照合のため）。

関連の状態（2026-12-10、`gh`で確認）：#2179 OPEN、#2186 OPEN、#2192 OPEN、#2183 OPEN、PR #2185 OPEN、#2148 OPEN、#2118 OPEN、#2234 OPEN、#2217 **CLOSED**（Issue本文の既存課題表ではOpen）、#2174・#1614・#1841・#1925・#1766 CLOSED、PR #2239 MERGED（2026-12-10T16:50:29Z）。

## 2. 要求対応表

列：判定／根拠（path:行）／再利用・変更・非変更の候補／仕様の受入T／Issueの受入区分。全行がIssueの受入A（A3：既存充足・部分充足・不足・矛盾・未確認の整理）の対象で、区分の列にはA以外の該当を書く。「#2179」列の「済」は、PR #2239が変えたfileの行を12ae22b9dで照合済みで、#2179の完了時に再照合する行を示す。

### 機能要求（FR）

| ID | 要約 | 判定 | 根拠 | 候補 | T | 区分 | #2179 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| FR-01 | 研究の意図から研究モードを選ぶ。曖昧なら確認 | 部分充足 | 目的別Skillの選択（`skills/asc/SKILL.md:38-40`）と、比較・実証を扱う`research-to-implementation`（`skills/research-to-implementation/SKILL.md:3`、配布対象：`package.json`のfiles）がある。モードの概念、曖昧時の確認、子への継承は無い | 再利用：既存Skillの入口と記述。変更：明示的な研究意図だけで研究の処理に入る分岐（Skill本文）。非変更：通常の`asc` Skillの経路 | T01 | B | |
| FR-02 | 再実行できるsetup・doctor・schema版・失敗時の戻し | 不足 | 研究用は無い。前例：`project-assets`の差分表示と`--apply`・記録・競合での停止（`src/project-assets.mjs:11`、`v05/OVERVIEW.md:13`）、記録した未編集の資産だけを消す`uninstall`（方針：`src/project-assets.mjs:757`。記録のhashと違う資産を競合として削除から外し、一致した資産だけを削除の計画に入れる：`:776-777`。適用時の削除：`:811`） | 再利用：記録・hash・競合停止の作り。変更：研究setupは`project-assets`と別の明示コマンド（Issue B2「通常の`project-assets`だけで研究DBを作らない」） | T02 | B | |
| FR-03 | 研究課題・先行知見・仮説・基準・計画版・実行者の構造化登録 | 不足 | 構造化の登録は無い。Skillの文の指示だけ（`skills/research-to-implementation/references/decisions.md:15`「要求／方式／根拠／変更／受入／有効化条件」） | 新規：研究DBのschemaと登録CLI | T03 | B, C | |
| FR-04 | 探索と確認を区別し、確認の計画を実行前に凍結 | 不足 | 機構は無い。評価記録では「計画・閾値を測る前に固定」が慣行として書かれている（`docs/evidence/1973-artifact-source-stage1/README.md:1`） | 新規：計画版の凍結と改訂の追記 | T03, T04 | B, C | |
| FR-05 | 正式Runを起動前に登録し、入力・環境・条件・コード・評価器を固定 | 部分充足 | 開発repo専用のbenchが条件・hashを記録して比べる（`bench/lib.mjs:7`、`:28`、`:543`、`:556`）。起動前の永続化は無い。benchは配布物でない（`bench/README.md:3`） | 再利用：hashTree・conditionKeyの考え方（コードは配布物へ移すか再実装を判断）。新規：起動前のRun登録 | T04, T05 | C, G | |
| FR-06 | 成功・失敗・中断・時間切れ・予算停止をすべて記録 | 部分充足 | benchの合否と測定不能の区別（`bench/lib.mjs:113`、`:487`、`bench/README.md:69`）、`host-session`の状態と失敗原因（`bin/asc-v05.mjs:190-194`、12ae22b9dでは`:190-199`）。研究の正式Runとしての記録は無い | 再利用：状態の分類。新規：Runの終了状態の永続化 | T05, T06 | C | 済 |
| FR-07 | 生ログ・計測値・欠測をプログラムで採取 | 部分充足 | benchは子sessionの欠測を0にせず下限にし（`bench/README.md:43-44`）、秘密を伏せる（`bench/lib.mjs:387-402`）。開発repo専用 | 再利用：欠測・下限・伏字の規則 | T06, T07 | C | |
| FR-08 | 原本を内容hashで保存し、改変・欠損・孤立・参照不整合を検出 | 不足 | CASは無い。内容hashで結果を共有する方式は評価資産で試作のみ（`v05/ARCHITECTURE_DECISION_0003.md:49`） | 新規：CASと照合 | T07, T08 | C, D | |
| FR-09 | 全Runで公平に比較、除外・失敗を明示して再計算 | 部分充足 | benchは条件の一致を機械で確かめてから比べる（`bench/README.md:71`、`bench/lib.mjs:584-646`）。開発repo専用。比べる条件は`conditionKey`（`bench/lib.mjs:554-581`）の項目だけで、ASCのcommit・雛形のhash・ASCの有無・OSのrelease・Nodeのminor・課題のbranchのhash（`branch`・`branchMeta`、`:549`で記録し`:558`で比較から外す）は、違っても比較を無効にしない | 再利用：条件一致の検査。研究用に使うときは、比較から意図して外す項目（比べたい対象そのもの。例：ASCの有無と版を比べる研究のASC commit）と、研究の条件として一致を追加で確かめる項目（例：課題のbranchのhash、OSのrelease）を研究ごとに分けて計画に書く | T09 | E | |
| FR-10 | 支持・反証・代替説明・論拠・範囲をClaimに関連付けて審査 | 部分充足 | 独立レビューは別Context・読取り専用tool・Hook無効で起動（`src/host-session.mjs:292`、12ae22b9dでは`:302`）、再レビューの記録（`src/review-evidence.mjs`）。型付きのClaim・Evidenceは無い | 再利用：独立審査の起動と記録。新規：Claim・Evidenceの型と関係 | T10, T11 | E | 済 |
| FR-11 | 再現パッケージと独立した再現Run | 部分充足 | 評価記録の対象commit・release・tarball・Host版の記録（`docs/evidence/README.md:24`、`docs/evidence/shared-harness/baseline-pin.mjs`。開発repo専用）。再現パッケージ・再現Runは無い | 再利用：baseline-pinの収集項目 | T12 | F | |
| FR-12 | RDBを正本にし、研究オントロジーを決定論的にグラフへ投影 | 不足 | v0.5に無い。v0.4のSemantic Graph（GraphQLite）は削除済み、repository派生グラフは保留（`v05/ARCHITECTURE_DECISION_0003.md:3`、`:9`） | 新規。ADR 0003は研究グラフを禁じないが、同じ審査が要る（5章） | T13, T14 | D | |
| FR-13 | 研究横断の検索・根拠・反証・影響範囲。SQL基準と照合 | 不足 | 構造化の検索は無い。評価記録の結論の1行の一覧（`docs/evidence/README.md:7-13`）とgrepのみ | 再利用：evidence-summaryの一覧は人の入口として残す。新規：問い合わせ | T13, T14 | D | |
| FR-14 | 研究結果・結論・再現性・採否を独立した状態で持つ | 部分充足 | 規則の文だけ：実行されなかった候補は「未判定」とし「効果なし」「不採用」と分ける（`skills/research-to-implementation/SKILL.md:24`）、試作成功を本番品質にしない（同`:22`） | 再利用：この規則を状態の定義に使う。新規：状態の型 | T11, T15 | E, F | |
| FR-15 | 報告をDBから生成し、全数値・主張を生データまで追跡 | 不足 | 報告は手書きの評価記録。生成器は無い | 新規 | T15, T16 | F | |
| FR-16 | Hookで境界を強制し、迂回・直接書込・未登録実験の正式採用を拒否 | 矛盾 | 仕様はHookでの拒否を求める。現行は：編集toolをHookで拒否・確認しない（`src/edit-context.mjs:482`、#2186）、Hookの故障は出力なし・終了0（同`:14`、`:538`、`src/project-launcher.mjs:7-18`）、CodexにはHookを登録しない（`v05/OVERVIEW.md:32`）。Issue G2・G3は「Hookが故障してもHost全体を止めず、正本側のゲートで正式な確定を拒否」「Codexで同等にできなければ未対応か限定経路」と定めており、Issueが仕様に優先する | 変更：強制の主体をCLI・DB制約・照合（正本側のゲート）へ移し、Hookは案内と検出に限る。非変更：#2186の契約 | T17 | G | 済 |
| FR-17 | 起動時の照合・異常復旧・障害後の再投影 | 不足 | 研究用は無い。前例：`resume-context`（SessionStartで現在地を示すだけ、`v05/OVERVIEW.md:21`） | 新規：doctorと復旧。再利用候補：SessionStartの経路で研究中かを示す（研究中だけ） | T08, T18 | C, D, G | |
| FR-18 | Export・Import、冪等、競合拒否、依存閉包・hash検証 | 不足 | 無い | 新規 | T19, T20 | H | |
| FR-19 | スナップショットのバックアップ・復元・版移行 | 不足 | 無い。`migration-*`（`bin/asc-v05.mjs:285-298`、12ae22b9dでは`:290-303`）はASC本体の旧版からの移行で、研究データ用ではない | 新規 | T21 | H | 済 |
| FR-20 | 採用決定と開発Issue・実装の参照、撤回時の影響抽出 | 部分充足 | 引継ぎの規則（`skills/research-to-implementation/SKILL.md:30-32`）、起票の権限と委任の記録（`v05/OVERVIEW.md:39`、`src/delegation-check.mjs:77`）。撤回の影響抽出は無い | 再利用：起票・委任・権限の既存経路。新規：Decisionと撤回の影響 | T22 | F | |
| FR-21 | 研究モードの解除・再開・隔離、通常モードへの非混入 | 不足 | モードが無い。Hookの登録先はproject全体の`.claude/settings.json`（`src/project-assets.mjs:428-440`）で、session単位で登録する機構は無い。独立レビューの子sessionはHookを無効にして起動する（`src/host-session.mjs:292`、12ae22b9dでは`:302`）ので、Hookで子へ継承させることはできない | 新規：研究中の状態とその範囲（worktree等）。設計の選択は7章のO-08 | T01, T23 | B, G, I | 済 |
| FR-22 | ASCの権限・品質ゲートを維持し、研究結果だけで本番操作を許可しない | 部分充足 | 契約はある：操作の許可を推定しない（`skills/asc/SKILL.md:22`）、mergeの許可の段階（同`:52`）、`start`や検証の成功は公開権限を与えない（`v05/OWNER_APPROVAL.md:3`）、調査の依頼を実装・購入・公開の許可と解釈しない（`skills/research-to-implementation/SKILL.md:12`）。研究経路での実証（T17・T22）は無い | 非変更：既存の権限契約。新規：研究の採否から権限を生まない負の試験 | T17, T22 | F, G | |
| FR-23 | 予算・停止条件・再試行上限・外部呼出の実測かunknown | 部分充足 | benchの`--max-budget-usd 1`と欠測の下限（`bench/README.md:15`、`:43-44`）、無制限に再試行しない原則（`v05/ARCHITECTURE_DECISION_0002.md:38`）、snapshot経路の実行系が使う予算（`src/execution-budget.mjs`、6章#12）。研究Runの予算管理は無い | 再利用：下限・欠測の扱い | T06, T24 | C | |
| FR-24 | 基盤自身をASCなし・現行・追加方式で比べる | 部分充足 | benchの`--no-asc`と基準値との比較（`bench/README.md:12`、`:57`、`:71`）、総合評価の#2148（OPEN）。研究モードの評価課題は無い | 再利用：bench。新規：研究の課題とoracle（#2183の派生課題の利用は許可の範囲で） | T23, T25 | I | |

### 非機能要求（NFR）

| ID | 要約 | 判定 | 根拠 | 候補 | T | 区分 | #2179 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| NFR-01 | 通常モードで研究DB・拡張・研究用文脈・研究Hookが0件 | 未確認 | 追加版が無いので測れない。制約は確認した：CLIは全moduleを静的importする（`bin/asc-v05.mjs:2-18`、`:64-82`、12ae22b9dでも同じ行）ので、研究の処理は動的importにしないと全コマンドで読み込まれる。Hookの起動はlauncherの同一process経路でCLIをimportしない（`src/project-launcher.mjs:7-8`）。`src`の新fileは`src/runtime-files.json`に載せると配布され、利用者の`managed-runtime/`へ写される（`src/project-assets.mjs:229-230`、`v05/USAGE.md:677`）ため、配布サイズ・Git共有の量は通常モードでも増える | 変更：研究の入口を動的importにする。Hook登録の範囲はO-08。計測：既存のdistribution-size（`.github/workflows/distribution-size.yml`）とbenchのtrace | T23 | G, I | 済 |
| NFR-02 | 外部DB・ネット・常駐サービス不要 | 部分充足 | 方針は一致（中央DB・daemonを前提にしない：`v05/ARCHITECTURE_DECISION_0005.md:46`）。標準SQLiteはNode内蔵（4章O-04）。グラフ拡張のbinaryの入手と配布は未決（ネットワークが要るか） | 再利用：`node:sqlite`。未決：拡張の配布 | T02, T25 | D, I | |
| NFR-03 | 単一の書込経路・短いtransaction・冪等・電源断 | 不足 | 研究用は無い。前例：設定fileを横に書いてrenameする（`src/project-assets.mjs:797-798`の`.settings.json.asc-<pid>`）、変更のlock（`.agent-skill-chain/managed-assets-mutation.lock/`） | 再利用：原子的な置換の作り | T05, T18, T20 | C, H | |
| NFR-04 | 同一OSアカウントの意図的な改変への完全耐性は保証しない | 部分充足 | 方針は一致：署名は実在人物の身元や業務の権限を証明しない（`v05/OWNER_APPROVAL.md:17`）、汎用sandboxを再実装しない（`v05/ARCHITECTURE_DECISION_0005.md:44`）。研究経路での明示は無い | 非変更 | T17 | G | |
| NFR-05 | 秘密の最小化・任意の外部送信禁止・Exportの機密検査 | 部分充足 | 入力の秘密検査（`v05/OVERVIEW.md:22`、`src/secret-guard.mjs`）、benchの伏字（`bench/lib.mjs:387-402`）。Exportの検査は無い | 再利用：秘密の検出規則 | T07, T19 | C, H | |
| NFR-06 | 型・単位・UTC・ID・版・hashの明示、再現不能理由 | 部分充足 | 評価の記録でUTC・完全SHA・tarballのsha256を集める（`docs/evidence/README.md:24`）、benchの結果schemaに版（`bench/lib.mjs:177`、`:484`、`:651`）。研究データには無い | 再利用：schema版の付け方 | T07, T12 | C, D | |
| NFR-07 | グラフを正本から隔離し、未投影・不一致・障害で正式判定を安全側へ | 不足 | 実装は無い。方針は一致：派生read modelはauthorityにせず、削除しても正しさが成り立つこと（`v05/ARCHITECTURE_DECISION_0005.md:32`）。研究グラフが8に当たるかは未確定（同`:95`、5章） | 新規。ADR 0005の8の条件を満たす設計にする | T13, T14, T18 | D | |
| NFR-08 | 追加binary・setup時間・CPU/RSS・DB容量・検索時間・token・費用を測り基準内 | 部分充足 | 配布サイズの表示（`.github/workflows/distribution-size.yml:12`）、benchの時間・token・費用（`bench/README.md:3`）。基準値は未決（O-07） | 再利用：両方 | T25 | I | |
| NFR-09 | schema移行・旧版拒否・復旧手順・復元試験 | 不足 | 研究データ用は無い | 新規 | T21 | H | |
| NFR-10 | AIなしで記録検証・投影・再計算・報告の基礎生成 | 部分充足 | benchはAIを評価に使わない（`bench/README.md:3`）、評価一覧は決定論的に生成（`scripts/evidence-index.mjs`） | 再利用：決定論的な検査の作り | T09, T16 | E, F | |

### 集計

| 判定 | FR | NFR | 計 |
| --- | --- | --- | --- |
| 既存充足 | 0 | 0 | 0 |
| 部分充足 | 12 | 6 | 18 |
| 不足 | 11 | 3 | 14 |
| 矛盾 | 1 | 0 | 1 |
| 未確認 | 0 | 1 | 1 |

既存充足が0なのは、要求がすべて追加する研究モードへの要求で、現行の契約が同じ方向でも研究経路での実証が無いため（部分充足とした）。部分充足18件のうち10件（FR-05・06・07・09・11・23・24、NFR-06・08・10）は、根拠の主体が開発repo専用のbench・評価用script・評価記録の慣行にあり、利用者projectには届いていない。受入T01〜T25は上表のどこかに対応し、Issueの区分はA（全行）とB〜Iが現れる。

## 3. 既存機能で足りる要求と不足の具体例

**既存で足りる（再利用する）例**

- 研究の採否から権限を生まない：操作ごとの許可（`skills/asc/SKILL.md:22`、`:52`）と、調査の依頼を実装・公開の許可にしない規則（`skills/research-to-implementation/SKILL.md:12`）。研究モードは新しい承認の仕組みを作らず、これを参照するだけでよい（Issue A4「第二の承認台帳を作らない」）。
- 独立した審査：`host-session`の別Context・読取り専用tool・Hook無効の起動（`src/host-session.mjs:292`）。研究のClaimの審査にも同じ起動の仕組み（別Context・読取り専用・Hook無効）を使え、新しいreviewer機構は要らない。ただし審査対象へのデータの渡し方は未解決で、この起動だけでは足りない：Claudeのreviewerは`--restricted`で読取りを審査対象のworktreeに閉じ、`--add-dir`を使わない（#1800のowner判断。`src/host-session.mjs:284-287`、12ae22b9dでは`:294-297`）。下の推奨（研究DB・CASをmain checkoutの1か所に置く）では、worktreeを対象にした審査は研究DB・CASの原本を読めない。対処には、審査用の抜粋（対象のClaim・Evidence・Runと、参照するCASの原本とhash）を審査対象の中へ書き出す、読取りの範囲に研究データの置き場を加える（#1800の判断の見直しが要る）、等の変更が要り、どれにするかは未決（O-03・O-08とあわせてownerが決める）。
- 未判定と効果なしの区別：`skills/research-to-implementation/SKILL.md:24`。研究の状態の定義の出発点にできる。
- 欠測を0にしない・費用の下限：`bench/README.md:43-44`。研究Runの計測の規則として同じ定義を使える。
- 対象commit・release・Hostの記録：`docs/evidence/shared-harness/baseline-pin.mjs`（ただし開発repo専用）。
- 利用者のfileを消さない撤去：`uninstall`は記録が無いfileを調べも消しもしない（`src/project-assets.mjs:763`）。研究データを`distribution.json`に記録しなければ、撤去で消えない。
- worktree間で共有するlocalの除外：`<git-common-dir>/info/exclude`への1行（`src/migration.mjs:379-407`）。研究データの置き場をGitから外す前例。

**不足の例**

- 利用者projectで「いつ・誰が・どの条件で実行し、何が観測されたか」を起動前から残す手段が無い。benchは配布物でなく（`bench/README.md:3`）、評価記録は手書き。
- 「この証拠を撤回すると、どの結論が影響を受けるか」に答える手段が無い。#1925の結論は「既存の記録で取り出せる」が「不足はこの一覧の陳腐化」（`docs/evidence/1925-knowledge-reuse/README.md:1`）で、手書きの要約が古くなる失敗は観測されている。ただし同じ記録は機構を変えずに是正しており、DBが要る根拠にも、要らない根拠にも読める。
- 内容hashで原本を守るCAS、Export・Import、バックアップ・復元が無い。
- 研究中だけHookを効かせる単位（session・worktree）の登録機構が無い（`src/project-assets.mjs:428-440`はproject全体）。
- 実行者の識別：ASCは実行者のIDを持たない。Gitの設定は合成commitに使うだけ（`src/candidate.mjs:14`）。

## 4. 未決（O-01〜O-04、O-08、O-10）の調査と推奨

### O-01 CLI・Hook・ledger・配布構造（判断者：実装者。配布サイズの許容差はowner）

- CLIは`bin/asc-v05.mjs`の1本で、コマンドは`if/else`で分岐する（`bin/asc-v05.mjs:113-342`、一覧は`:337`。12ae22b9dでは`:113-347`、一覧は`:342`）。moduleは全て静的import（`:2-18`、`:64-82`）。
- Hookは`project-assets --register-claude-skill --apply`がproject の`.claude/settings.json`へ6つを登録する（`src/project-assets.mjs:428-440`、`v05/OVERVIEW.md:15-25`）。#2179で`prompt-context`（UserPromptSubmit）が加わり、仕様の基準commitの時点から常時のHookは1つ増えた（`git diff 124c6513 9e09c65b6 -- v05/OVERVIEW.md`）。Hookはlauncherの同一process経路で動き、CLIをimportせず、故障時は終了0（`src/project-launcher.mjs:7-18`）。
- v0.5に研究用・実行用のledgerは無い。v0.4のStep skill（`.agent-skill-chain/skills/step-*`）とSemantic Graphのadapter（`src/adapters/graphqlite.ts`）は`db49ed048`（v0.5 runtimeへの置換）で削除されたことをcommitの変更一覧で確かめた（v0.4のledgerの削除は確かめていない）。
- 配布物は`package.json`の`files`（`src`はdirectoryで宣言）と`src/runtime-files.json`のinventoryが一致することを`scripts/check-package-inventory.mjs`が検査する（同:15-25）。利用者には`managed-runtime/`へ写され、Gitで共有される（`v05/USAGE.md:33`、`:677`）。
- **推奨**：`research`を既存CLIの1コマンド群として足し、分岐の中で`await import()`する（静的importに加えない）。研究のコードを`src/research/`に置くかは、inventoryの検査（`src`配下のfileを1件ずつ列挙）とmanaged-runtimeへの複写を通るかで決める。研究の常時Hookは足さない。

### O-02 実行者の信頼できる既存ID源・オフライン識別（判断者：owner。権限・信頼境界に関わる）

- 現行ASCは実行者IDを持たない。使える既存の源：(a) Gitの`user.name`・`user.email`（自己申告）、(b) `gh`の認証済みアカウント（GitHubが検証。オンライン時だけ。ASCは`delegation-check`・`merge-check`で`gh`を使う）、(c) 委任の記録の「付与者」（`src/delegation-check.mjs:77`、既定branchの`.agent-skill-chain/project/delegation.md`）、(d) Hostのsession ID・モデル（環境として記録）。snapshot経路のEd25519署名は鍵の所持者を示すだけで、身元を示さない（`v05/OWNER_APPROVAL.md:17`）。
- **推奨**：`executor`は「源の種類＋値＋検証の水準（自己申告・GitHub検証済み・不明）」の組で持ち、UUIDv7への対応はlocalに保持（仕様の方針と一致）。オフラインは自己申告として記録し、後から検証済みへ上げない。正式採用（G7相当）に検証済みの実行者を要るとするかは、権限の境界なのでownerが決める。推奨案：採否の決定だけGitHub検証済みを要し、Runは自己申告でも記録する。

### O-03 研究データの置き場・Git除外・worktreeとの関係（判断者：owner。後から変えにくい。データの移し替えを伴う）

- 仕様の配置案は、利用者projectの`.agent-skill-chain/`配下に研究用のdirectoryを置く案。現行では`.agent-skill-chain/`は利用者がGitで共有する管理資産の場所（`v05/USAGE.md:33`、`:452`「managed-runtime/（Git共有対象）」、`:677`）で、研究DB・WAL・CASを置くには利用者の`.gitignore`を変えるか除外の仕組みが要る。
- ASCの標準は作業ごとの専用worktree（`.worktrees/<日時>-<Issue>-<slug>`）。worktreeの中に置くと、worktreeごとに別のDBになり、merge後の`post-merge-check`は無視されたfileを示して片付けを止め（`src/post-merge-check.mjs:106-113`、`src/risk-check.mjs:162-165`）、`--allow-ignored`で片付けると研究データが消える。
- 前例：`.worktrees/`は`<git-common-dir>/info/exclude`へ1行足して外し、追跡fileを変えない（`src/migration.mjs:379-407`）。旧版は`<git-common-dir>/agent-skill-chain/repository-facts.json`を全worktreeで共有していた（`v05/USAGE.md:117`）。`uninstall`は記録の無いfileに触れない（`src/project-assets.mjs:763`）。
- 選択肢：(1) main checkoutの直下の専用directory（例：`.asc-research/`）を`info/exclude`で外し、全worktreeから絶対pathで同じ1つを使う。(2) `<git-common-dir>`の中。Gitの追跡外で全worktreeで共有されるが、利用者から見えにくく、バックアップ・cloneの外への持出しが分かりにくい。(3) worktreeごとに独立DBとし、Export・Importで統合（仕様の選択肢の一つ）。(4) Git未管理のprojectでは、そのdirectoryの直下。
- **推奨**：(1)を既定とし、研究中のworktreeからはmain checkoutの1つのデータ置き場を使う（同一ホストのlocal FS限定、ネットワークFSでは拒否）。(3)は明示選択。`.agent-skill-chain/`の配下には置かない。除外の行は`info/exclude`へ（追跡fileを変えない）。

### O-04 対応OS・アーキテクチャ・SQLite版・言語・配布方法（判断者：実装者が設計、拡張の配布・対応platformはowner）

一次資料（Node公式）：

- `node:sqlite`は v22.5.0で追加、**v23.4.0・v22.13.0で`--experimental-sqlite`の旗が不要**になったが実験的機能のまま、v25.7.0でRelease candidate（Stability 1.2）：[Node.js sqlite API](https://nodejs.org/api/sqlite.html)。v22.13.0（2025-01-07、LTS 'Jod'）の変更履歴に「unflag sqlite module」（[#55890](https://github.com/nodejs/node/pull/55890)）と「support `db.loadExtension`」（[#53900](https://github.com/nodejs/node/pull/53900)）がある：[CHANGELOG_V22.md](https://github.com/nodejs/node/blob/main/doc/changelogs/CHANGELOG_V22.md#22.13.0)。
- `database.loadExtension()`・`database.enableLoadExtension()`は **v23.5.0・v22.13.0で追加**。`DatabaseSync`の`allowExtension`（既定false。構築時にfalseなら後から有効にできない）は最新docに版の注記が無いが、[v22.13.0のdoc](https://nodejs.org/docs/v22.13.0/api/sqlite.html)に記載がある。
- よって`engines.node >=22.13.0`（`package.json`）の全版で、旗なしの`node:sqlite`と拡張ロードのAPIはある。CIは`engines`の下限22.13.0でも`npm test`を回している（`.github/workflows/ci.yml:25-27`、`:60-64`）。

ローカルの観測（macOS、Node v24.11.0。Node 22.13.0は手元に無く、**22.13.0での実行は未確認**）：

- `node:sqlite`を読むと`ExperimentalWarning`がstderrに出る。同梱のSQLiteは3.50.4。`allowExtension:true`で`loadExtension`・`enableLoadExtension`は関数として存在し、存在しないpathでは`ERR_LOAD_SQLITE_EXTENSION`（dlopenの失敗）。
- Nodeのpermission model（`--permission`）を有効にすると`loadExtension`は「Cannot load SQLite extensions when the permission model is enabled.」で拒否された。
- Node 20.12では`node:sqlite`は無い（`ERR_UNKNOWN_BUILTIN_MODULE`）。ADR 0003の評価資産もNode 24で実行した（`v05/ARCHITECTURE_DECISION_0003.md:76`）。

言語・配布：現行は依存なしのESM（`package.json`に`dependencies`が無い）。研究の正本は`node:sqlite`だけで作れ、新しいruntime・依存は要らない。GraphQLite等の拡張は環境ごとのnative binaryで、v0.4ではLinux・macOSのx64・arm64だけを対象にし、Windowsを除外していた（`docs/reviews/94_課題1061ASC組み込みグラフ投影実装レビュー.md:125`。v0.4の記録）。現行のCIはWindowsでもHost protocolを試験する（`.github/workflows/ci.yml:69-74`）。GraphQLiteの現在の版・license・対応platformは**未確認**（本書では調べていない。G01・G11で固定する）。

**推奨**：標準SQLiteの経路（正本・再帰CTEの検索）を全platformで必須にし、拡張は採否の決裁後に任意の追加として、setup時に固定版・hashを検証して入れる（npmのtarballに同梱しない）。`ExperimentalWarning`をHook・CLIの出力に混ぜない扱い（研究コマンドの中だけで読む）を設計に入れる。拡張の配布方法・対象platformはownerが決める。

### O-08 人間承認・独立検証・Hookの回避防止の能力（判断者：owner。保証範囲の決定）

- 人間承認：標準経路では現在のHostが利用者の指示と操作権限を確かめ、ASCは許可を推定しない（`v05/OWNER_APPROVAL.md:3`、`skills/asc/SKILL.md:22`、`:52`）。mergeは`merge-check`がHEADと許可の時刻に束縛する（`bin/asc-v05.mjs:207`、12ae22b9dでは`:212`）。署名はsnapshot経路の明示選択だけ（`v05/OWNER_APPROVAL.md:5-17`）。
- 独立検証：`host-session`が別sessionを読取り専用tool（Read・Glob・Grep）・`disableAllHooks`・`dontAsk`で起動する（`src/host-session.mjs:289-292`、12ae22b9dでは`:302`）。
- Hookの回避防止：無い。Hookは案内が主で、拒否は取り消せない再帰削除と、名前の無い別session・未準備のレビューの起動（既定で無効）に限る（`v05/OVERVIEW.md:19`、`:27`）。編集toolは拒否しない（`src/edit-context.mjs:482`）、故障時は通す（同`:14`）、個人の環境変数で一部を外せる（`v05/OVERVIEW.md:27`）、Codexには登録しない（同`:32`）、子sessionはHook無効（上記）。
- **推奨**：正式Run・主張の確定・採否は研究CLIとDB制約（正本側のゲート）でだけ通し、Hookは「研究中に管理外の実行をした」ことの検出と案内に限る（Issue G2と一致）。研究中だけのHookが要る場合は、project全体の`settings.json`でなく、研究に使うworktreeの`.claude/settings.local.json`へ登録して終了時に外す案を、Host上で効く範囲（compaction・再開・子session）を確かめてから選ぶ（**未確認**）。Codexは「管理経路内の完全性」だけを保証範囲として表示し、正式確定を許すかはownerが決める。推奨案：Codexでも正本側のゲートで正式確定を許し、Hookによる検出が無いことを報告に明記する。

### O-10 採用後のIssue・PR連携と既存ロードマップ上の時期（判断者：owner）

- 連携の既存経路：起票はtracker-issue-writing（配布Skill）、起票の委任は委任の記録と`delegation-check`、引継ぎの規則は`skills/research-to-implementation/SKILL.md:30-32`。研究の採用決定は、作ったIssueのURLを持つだけでよく、新しい連携機構は要らない。
- 時期：Issue本文は#2179完了と基準版の固定を必須先行とし、#2148との順序はownerの判断とする（推奨は既存版の総合評価を先に行い、追加版を差分評価）。本書はProject順序・既存Issueを変えない。
- **推奨**：採用決定（Decision）にIssue・PRのURLと決裁者を記録し、Issueの作成は既存の許可に従う。撤回時は、そのDecisionを参照するIssueの一覧を出すだけにし、Issueの変更は自動で行わない。#2148との順序は本文の推奨どおり（後者）でownerに確認する。

## 5. ADR 0002・0003・0005の機構追加審査（下書き）

### ADR 0002（最小の仕組み）

条件：新Gate・Agent・Journal・CLI・状態管理について「具体的失敗、反例/Evidence、既存Git/CI/テスト/OS権限では足りない理由、時間/tokens/保守コスト、削除容易性」を確かめ、不要な機構を削除する選択を同等に検討する（`v05/ARCHITECTURE_DECISION_0002.md:42`）。Evidenceは「Git、CI、簡潔な機械可読記録を優先し、新Seal/Journalを前提にしない」（同`:14`）。

| 項目 | 研究モードの状況 |
| --- | --- |
| 具体的失敗 | **利用者projectでの失敗は未確認**。このrepositoryでは、手書きの評価一覧が古くなった（#1925、上の3章）。一方、Git・固定script・JSON・評価記録で研究に当たる評価を多数完了している（例：#1614、#1973の段1〜2b）ので、既存手段で研究ができなかった失敗は示せていない |
| 既存で足りない理由 | 3章の不足の例（起動前の記録、撤回の影響、CAS、交換）。ただし「足りない」を実測で示したものではない |
| 時間・token・保守 | 未測定。通常モードの共通費用（配布サイズ、managed-runtimeの量、Skillの記述）はNFR-01・08で測る必要がある |
| 削除容易性 | 研究データを`distribution.json`に記録せず、研究コードを動的importにすれば、コードの撤去と利用者データの保持を分けられる（`src/project-assets.mjs:763`） |
| Journalに当たるか | 研究DBは研究専用の記録で、通常開発のEvidenceの代わりにしないなら、同`:14`の「新Journalを前提にしない」（開発のEvidence）とは別。ADR 0003はrunごとのref追記を「新しいJournal」として退けた（`v05/ARCHITECTURE_DECISION_0003.md:54`）ので、研究DBを開発のEvidenceに使う設計にしないことを条件にする |

### ADR 0003（repository派生グラフの導入保留）

条件：導入の保留は「具体的な失敗」と「既存手段では足りない理由」を利用者repositoryの実測で示せなかったため（`v05/ARCHITECTURE_DECISION_0003.md:9`）。再検討は、見落としの反復、予測件数を絞った上での15%以上の上積み、比較試験での見落としの減少のいずれか（同`:37-41`）。研究のグラフはコードの依存グラフではなく研究の事実・証拠の関係だが、ADR 0005は「8（派生した読み取りモデル）と#1737のSemantic Projectionは、ADR 0003の再検討条件に従う」と書く（`v05/ARCHITECTURE_DECISION_0005.md:95`）。研究DBから作るグラフがADR 0005の8に当たり、ADR 0003の再検討条件に従うのかは**未確定で、owner判断**（推奨案：研究の記録の派生read modelとして8に当て、authorityにしない・削除しても正しさが成り立つ条件は守るが、ADR 0003の「利用者repositoryでの見落としの実測」という再検討条件はコード依存グラフ用として適用しない。その判断を新しいADRか本Issueの決裁として残し、ADR 0003自体は変えない）。Issue本文も同じ審査を求め、旧repository graphの保留を撤回しないことを禁止事項にしている。

**旧GraphQLite（v0.4のSemantic Graph）の経緯と失敗例**（ADR 0003は保留の理由と設計事項を持つ。削除の経緯と失敗例はIssue #1614の本文とv0.4のレビュー記録`docs/reviews/*`にあり、v0.4の記録である）：

- 導入：`2b1c0e000`（2026-08-30）、Issue #1061。GraphQLite 0.6.1の固定asset（820,712 byte、digest検証）をadapter境界に置き、完全再構築できる派生read modelとした（`docs/reviews/94_課題1061ASC組み込みグラフ投影実装レビュー.md:3`、`:26`、`:117`）。差分は61 path・+12,820行（同`:14`）。
- 削除：v0.5への置換`db49ed048`（2026-10-16）で旧source treeごと削除。個別の撤去判断ではない。
- 失敗例（Issue #1614本文）：全scenarioが緑のまま自repositoryで構築できなかった、Step skillから0件しか参照されなかった、書込みに約5分かかった。
- 試験の欠落：実GraphQLiteを使う16 scenarioは、assetの環境変数が無い環境でskipされ、多くのレビューで「環境依存のskip」として通っていた（`docs/reviews/170_課題1265Codex観測の失敗処理レビュー.md:203`、`docs/reviews/95_課題1054implementerの許可pathへ2 fileを宣言するレビュー.md:159`）。
- 実装時の重大指摘（v0.4レビュー）：Graphの結果がmode・mergeの認可に転化し得た（GR-R1-H01）、同じ内容がworktreeの違いで別hashになった（GR-R1-H02）、manifestの拡張の自己申告を信じ得た（GR-R2-05）、directoryのfsync前にpointerを公開し得た・公開後の後片付けが参照中の世代を消し得た（GR-EXT-01・02）、Windowsで順序付きfsyncを立証できないまま対応に含め得た（GR-EXT-06）（`docs/reviews/94_課題1061ASC組み込みグラフ投影実装レビュー.md:131-149`）。
- ADR 0003のPhase 0の知見（v0.5の評価資産）：SQLiteの再帰CTEで逆到達を書くとplannerが索引を使わず全edgeを走査し、約15,000 fileで5分を超えた。`CROSS JOIN`で結合順を固定し`EXPLAIN QUERY PLAN`を回帰で確かめる（`v05/ARCHITECTURE_DECISION_0003.md:50`）。treeごとにedgeを複写すると4.6 GBになった（同`:49`）。増分更新は追加・削除・設定変更での取りこぼしがあった（同`:48`）。

**今回のGraphQLite比較研究で必ず確かめる点（再発防止）**：

1. 実拡張を使う試験がCIで実際に走ったことを件数で示す。skipを合格に数えない（v0.4の16 scenario）。
2. 利用者の実際の問い（仕様のQ1〜Q8相当）を、研究モードの経路から実際に使って答えたことを示す。作っただけで参照0件にしない。
3. 現実的な規模で、投影の書込み時間と検索時間を分けて測る（v0.4の約5分）。
4. 標準SQLiteの基準は、結合順を固定し`EXPLAIN QUERY PLAN`を確かめた再帰CTEで作る。planner任せの遅いCTEと比べて拡張を有利に見せない。
5. 正確性は独立の固定oracle（期待集合）で照合する。循環・複数経路・空・孤立を含める。互換試験率や宣伝値を使わない。
6. 投影の公開順序（fsync・rename・pointer）と、各境界でのkillを実拡張で試す（GR-EXT-01・02）。
7. 拡張の版・hashは固定catalogと実byteで照合し、manifestの自己申告を信じない（GR-R2-05）。Node・SQLiteの組合せも記録する。
8. グラフの結果が採否・merge・権限に転化しないことを負の試験で示す（GR-R1-H01、ADR 0005の8）。
9. 同じ論理内容がworktree・path・順序に依存せず同じdigestになる（GR-R1-H02）。
10. 対象platformを先に決め、Windows・Linux・macOSのx64・arm64のどこで動くかを実測する。Nodeのpermission modelで拡張ロードが拒否されること（本書4章の観測）と、macOSのbinaryの署名・隔離属性の扱い（未確認）も確かめる。
11. 増分の投影を採る場合は、全再構築と一致することを規則ごとの合成試験で示す（ADR 0003の`synthetic-invalidation`の考え方）。採らない場合は全再構築の時間で足りることを示す。
12. 削除容易性：拡張を外して標準SQLiteだけに戻しても、正本・報告・検索が成り立つ。
13. license・保守状況・脆弱性・配布サイズを、固定した時点の参照で記録する。

### ADR 0005（HostとASCの責務境界）

条件（例外としてASCがruntimeを持つ7条件、`v05/ARCHITECTURE_DECISION_0005.md:50-58`）と、置き場所の判定の問い（同`:76-86`）。関連：中央の共有memory・DB、Graph DBをauthorityにする構成、daemon・DB・migrationを利用の前提にする構成は持たない（同`:46`）。派生read modelは実測で必要な場合だけ、authorityにせず、削除しても正しさが成り立つこと（同`:32`）。

| 条件 | 研究モードの状況 |
| --- | --- |
| 1 Hostに同等の能力がない | Hostは会話・sessionを持つが、研究の構造化記録・CAS・交換は無い。満たす見込み（未実証） |
| 2 ソフトウェア開発に固有 | 利用者projectの技術の比較・採否はASCの責務9（同`:33`）と開発の判断に近い。研究対象をソフトウェア開発の技術に限るなら満たす。一般の研究管理製品にしない（Issueの対象外と一致） |
| 3 薄いadapterで解決できない | DB・CAS・交換は薄いadapterを超える。最小構成（標準SQLiteだけ）から始める |
| 4 失敗の仕方とauthorityの境界が明確 | 設計次第。Hookの故障で通常作業を止めない、正本側のゲートで正式確定を拒否する（Issue G2）を条件にすれば満たせる |
| 5 対照評価で品質が下がらず総費用で価値 | 未実施（受入I、#2179後） |
| 6 第二の正本を作らない／作るならownerが必要性を明示して承認 | 研究DBは研究記録の正本になる。Issue本文の「決まっていること」にownerの同意（SQLite正本と再構築可能なグラフ投影）があるが、ADR 0005の条件6としての明示の承認かは**owner判断**。開発の正本（Git・要求・Contract・CI・Evidence・承認）の代わりにしない範囲を明記して承認を得る |
| 7 任意の経路として分け、標準経路に強制しない | 明示の研究意図とsetupだけで動き、通常モードの処理0件（NFR-01）を測るなら満たす |

置き場所の問い（同`:83`「conversation・DB・graphを新しいauthorityにするか→原則として採らない」）に対しては、研究DBは研究の記録だけのauthorityで、開発のauthority（最上段のProject Authority、同`:12`）を置き換えないことを、上の条件6と一緒に決める。

## 6. 仕様と現行コード・Issueの矛盾・相違

Issue本文は、仕様（旧main 124c6513時点）より本文の追加の課題・ADR・保証境界を優先すると定めている。

| # | 仕様の側 | 現行・Issueの側 | 扱いの案 |
| --- | --- | --- | --- |
| 1 | データ置き場を`.agent-skill-chain/`配下の研究用directoryとする案（仕様の構成の配置案） | `.agent-skill-chain/`は利用者がGitで共有する管理資産の場所（`v05/USAGE.md:33`、`:452`、`:677`）。worktreeの中に置くと片付けで止まるか消える（`src/post-merge-check.mjs:106-113`） | O-03の推奨（main checkoutの専用directory＋`info/exclude`）。owner判断 |
| 2 | Hookで迂回・直接書込を拒否し、Hookの異常時は正式操作をfail closed（FR-16、仕様のHook設計） | 編集toolを拒否しない・故障時は通す（`src/edit-context.mjs:14`、`:482`、#2186）、CodexにHookなし（`v05/OVERVIEW.md:32`）。Issue G2・G3は正本側のゲートに置く | FR-16の矛盾。強制は研究CLI・DB制約、Hookは検出・案内 |
| 3 | 研究専用Hookを研究モード内だけ登録・起動（NFR-01、FR-21） | 登録はproject全体の`.claude/settings.json`（`src/project-assets.mjs:428-440`）で、session単位の登録は無い | 登録の単位（worktreeの`settings.local.json`等）をHostで確かめてから決める（未確認） |
| 4 | 子sessionへmode・研究IDを継承（T01、仕様のH09） | 独立レビューの子はHook無効で起動（`src/host-session.mjs:292`、12ae22b9dでは`:302`） | Hookでなく、起動の引数・依頼fileと研究CLIの照合で継承 |
| 5 | 仕様の引渡し文書の起票用の文例が、研究の指示で研究モードを自動で開始するとしている | Issue B1は曖昧な意図で無断にモードを切り替えない。FR-01自体も曖昧なら確認 | Issue側に従い「明示の研究意図で開始、曖昧なら確認」 |
| 6 | 仕様の照合は124c6513のSkillとOVERVIEWに基づく | 124c6513から9e09c65b6までに78 commit。`skills/research-to-implementation/`は変化なし、`skills/asc/SKILL.md`（+6/−24）・`v05/OVERVIEW.md`（`prompt-context` Hookの追加等）・`bench/README.md`は変化（`git diff --stat 124c6513 9e09c65b6`）。PR #2239（12ae22b9d）でも`bin/asc-v05.mjs`・`src/host-session.mjs`等が変わった | P1の着手時に#2179完了後の基準版で再照合（受入A1・A2） |
| 7 | 研究DB（`research.db`）を研究記録の唯一の構造化正本とする | ADR 0005はDB・graphを新しいauthorityにしない、第二の正本はownerの明示承認が要る（`v05/ARCHITECTURE_DECISION_0005.md:57`、`:83`） | 5章の条件6。owner判断 |
| 8 | 設定fileをTOML形式にする案 | 現行は依存なし（`package.json`に`dependencies`なし）、NodeにTOMLの読み手は無い | JSONにする（実装者の判断で足りる） |
| 9 | 実行者のID源をP0で調べる（O-02） | ASCは実行者IDを持たない（3章） | O-02の推奨 |
| 10 | NodeのSQLite利用は比較検証が要る（仕様の現行照合） | `node:sqlite`は22.13.0から旗なしだが実験的（Stability 1.2はv25.7.0から）、`ExperimentalWarning`をstderrへ出す。permission modelでは拡張ロードが拒否される（4章、ローカル観測） | 研究コマンドの中だけで読む。警告の扱いを設計に入れる |
| 11 | Issue本文の既存課題表：#2217はOpen | #2217はCLOSED（2026-12-10確認） | Issue本文の表の更新はownerの判断（本書は変えない） |
| 12 | 仕様の既存能力の表：`src/execution-budget.mjs`等の再利用可否は未確定 | `src/execution-budget.mjs`をimportするのは`src/workflow.mjs:7`・`src/goal-run.mjs:3`・`src/issue-run.mjs:7`等の実行系で、その入口の`run`・`run-goal`・`run-issues`等は`--snapshot`の明示を要する（`bin/asc-v05.mjs:85-89`）。標準のHost経路の入口（`start`・`host-session`等）からの利用は見つからなかった（`grep`による。実行経路の全確認ではない） | 研究Runの予算は別に定義し、snapshot経路の機構を標準経路へ持ち込まない |

## 7. #2179（PR #2239）のmerge後に照合し直す行

PR #2239はmerge済み（12ae22b9d）。表の「#2179」列が「済」の行（FR-06・10・16・19・21、NFR-01、4章のO-01・O-08、6章の#2・#4）は、PR #2239が変えたfile（`bin/asc-v05.mjs`、`src/edit-context.mjs`、`src/host-session.mjs`）の行を引いており、`git diff 9e09c65b6 12ae22b9d`を読んで12ae22b9dでも同じ内容であることを確かめた（`bin/asc-v05.mjs`は194行目より後が12ae22b9dで5行ずれ、`src/host-session.mjs`の起動引数は292行目から302行目へ移った。本書で引いたものは両方の番号を書いた）。`src/risk-check.mjs:162-165`・`src/worktree-execution.mjs`（O-03で間接に参照）・`src/external-change-guard.mjs`・`src/guidance-section.mjs`は、引いた行の内容がPR #2239で変わっていない。#2179はまだOPENで、完了時（基準版の固定、受入A1）に、上の行と、Hook一覧（`v05/OVERVIEW.md`）・`skills/asc/SKILL.md`・`skills/research-to-implementation/`の入口の記述を再照合する。

## 8. 確かめなかったこと・限界

- Node 22.13.0での`node:sqlite`・`loadExtension`の実行（手元に無い。docとchangelogで確認したのみ）。Windows・Linuxでの観測。
- GraphQLiteの現在の版・license・対応platform・保守状況（G01・G11で行う）。
- Claude Codeで研究中だけHookを効かせる登録の単位（worktreeの`settings.local.json`、Skillのfrontmatter等）が、compaction・再開・子sessionでどう効くか。
- 全Open・Closed Issue・PRの網羅的な照合（受入A3の全範囲）。本書は仕様の要求と、それに関係するコード・ADR・評価記録・上記のIssueに限った。
- 仕様の残りの文書（設計・テンプレート・旧検証）は、要求・受入・未決・現行照合・引渡し・配置案・Hook設計・GraphQLite研究の計画だけを読み、全文の照合はしていない。
- 本書は照合の記録で、研究モードの採否・設計の決定ではない。owner判断の項目（O-02・O-03・O-04の拡張の配布・O-08・O-10、ADR 0005の条件6、研究グラフがADR 0005の8・ADR 0003の再検討条件に当たるか）は推奨案を示しただけ。
