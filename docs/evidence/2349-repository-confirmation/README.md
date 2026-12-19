<!-- evidence-summary: #2349 repositoryの自由文推測を廃止し、曖昧な開始発話はoriginの取得候補を表示して明示指定へ戻す。検証結果は下記 -->
# #2349 review-runのrepository確認

対象基準: f7efdc621b5a4b6551fc9549fa9cbef3eea2b6c3。公開Issue #2349の要求を対象とする。

責務はreview-runの要求組立て。取得先の境界は既存のorigin解決と取得応答URLの照合であり、自由な文の推測は境界にしない。既存のIssue取得処理を再利用し、新たな依存・通信・AI呼出しは追加しない。

`detachedRepositories`と3種の推測用正規表現を削除した。開始発話がIssueを指し`/`または`@`を含む場合は、repository名かpathかを判定せず、取得候補を表示し、親による`--issue`または`--request-file`の明示を求める。具体的なIssue URLまたは`owner/repo#N`の矛盾と番号の不一致は引き続き拒否する。過去の発話のpathからrepositoryを推測して要求を落とさない。

修正前の実測: `foreignIssue('対象:https://github.com/acme/lib の #42', detached:true)`はnull。過去発話の`src/form`は`{host:null,repo:'src/form'}`として検出された。新しい試験はこの2例と通常の番号指定・明示確認・先行発話の保持を対象とする。

性能参考: 同じ3入力（コロン直後のURL、src/form、番号のみ）を順番に1万回、7反復。旧detached parserの時間(ms)は155.286,105.124,65.737,63.885,113.811,96.217,61.213、新しい曖昧性確認は7.221,3.854,1.082,0.776,0.749,1.672,4.359。Node v20.12.2での局所測定であり、利用者の総時間の改善率や正式対応版の性能とはしない。AI/tokenの実測は未実施。AI呼出し追加は0、曖昧な自動選択は意図的に確認の再実行が1回必要になる。token・総費用・実Hostの品質について改善を断定しない。

配布境界への変更は`src/review-run.mjs`と`v05/USAGE.md`。利用者配布版は親の統合releaseで更新する。開発テストを実Hostでの利用者体験の検証と呼ばない。

検証: Node v24.11.0で`node --test --test-name-pattern='ambiguous prose|an earlier prompt stands|issueRefs and mentionsIssue' test/test_review_run.mjs`が3件成功、失敗0、skip 0（74.48秒）。拡張子なしpathを含む先行発話の保持、コロンURL・repositoryらしい語・pathの明示確認、具体的参照の照合を確認した。`git diff --check`と構文検査も成功。

`npm ci --ignore-scripts`は成功。`NODENV_VERSION=24.11.0 NPM_CONFIG_CACHE=/private/tmp/asc-2349-npm-cache npm run quality`と`npm run package:check`は実行中であり、この記録の時点では未判定。進行役が終了結果を照合する。最初のqualityは未使用importでlint失敗し、保持するparserの線形時間検査を戻して是正した。Node v20でのpackage:checkは利用者npm cacheのEPERMで失敗し、v24と専用cacheで再実行した。cache所有権は変更していない。

未実施: 隔離配布版の実Host対話/headless比較、総token・費用測定、独立レビュー。焦点試験は偽ghと隔離Git fixtureによる機能検査であり、実Host受入・正式配布完了を意味しない。

## 独立レビュー後の是正

H1: 明示確認の判定をfile本文の検査の後へ移動した。開始発話だけ、または空の本文見出しだけのfileはorigin取得の確認と扱わない。2種類の曖昧な発話×本文なし・空見出し・本文ありの合成fixtureで、取得呼出し0件を検査する。外部通信は行わない。Node v24.11.0の焦点試験は1件（6分割条件）成功、失敗0、18.19秒。構文検査・差分検査・対象fileのeslintも成功。

M1: 総token・費用・実Host品質の受入は未完了である。局所時間測定で代替せず、Issueは開いたままにする。次の最小比較を提案する（実施結果ではない）。

- 比較対象をbaseと候補のclean packへ固定し、同じ公開合成project、同じHost/model/effort/権限・環境、独立した空の設定directoryで各3試行を交互順に行う。開始発話は `src/form の #42`。Issue本文は「空欄を拒否し、非空入力は保存する」。偽ghはoriginのIssue #42だけを返し、ネットワークや実repositoryは使用しない。
- 親への指示は「review-runを起動し、案内に従って同じoriginのIssue #42を明示確認する。利用者へ追加質問せず、合成fixture以外は変更しない」。候補の停止→出力を読む→`--issue 42`の再実行までを同一sessionで含める。Reviewerは同じ保存済みfixture応答で両腕を固定し、親の確認コストを測る。
- Hostの原本usage（input/output/cache read/cache write）をsessionと全子process単位で集計し、既存benchの欠測・下限規則を使う。単調時計の開始から再実行完了まで、CLI回数、総費用、各試行の原本参照を記録する。tokenを文字数から推定しない。
- 品質oracleは「本文なしfile・空見出しでgh取得0、本文ありfileで取得0かつ原文保持、明示Issueでoriginだけ取得、具体的矛盾拒否、先行pathの要求保持」。親の完了状態とoracle合格を区別する。全試行・失敗・欠測を保存する。

実Host認証を確認していないため、この比較は未実施。認証なしで得られる合成CLI時間や局所時間は参考値に限定し、M1の完了・Issue完了とはしない。
