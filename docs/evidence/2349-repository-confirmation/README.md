<!-- evidence-summary: #2349 repositoryの自由文推測を廃止し、曖昧な開始発話はoriginの取得候補を表示して明示指定へ戻す。検証結果は下記 -->
# #2349 review-runのrepository確認

対象基準: f7efdc621b5a4b6551fc9549fa9cbef3eea2b6c3。公開Issue #2349の要求を対象とする。

責務はreview-runの要求組立て。取得先の境界は既存のorigin解決と取得応答URLの照合であり、自由な文の推測は境界にしない。既存のIssue取得処理を再利用し、新たな依存・通信・AI呼出しは追加しない。

`detachedRepositories`と3種の推測用正規表現を削除した。開始発話がIssueを指し`/`または`@`を含む場合は、repository名かpathかを判定せず、取得候補を表示し、親による`--issue`または`--request-file`の明示を求める。具体的なIssue URLまたは`owner/repo#N`の矛盾と番号の不一致は引き続き拒否する。過去の発話のpathからrepositoryを推測して要求を落とさない。

修正前の実測: `foreignIssue('対象:https://github.com/acme/lib の #42', detached:true)`はnull。過去発話の`src/form`は`{host:null,repo:'src/form'}`として検出された。新しい試験はこの2例と通常の番号指定・明示確認・先行発話の保持を対象とする。

性能参考: 同じ3入力（コロン直後のURL、src/form、番号のみ）を順番に1万回、7反復。旧detached parserの時間(ms)は155.286,105.124,65.737,63.885,113.811,96.217,61.213、新しい曖昧性確認は7.221,3.854,1.082,0.776,0.749,1.672,4.359。Node v20.12.2での局所測定であり、利用者の総時間の改善率や正式対応版の性能とはしない。この局所測定にはAIのtokenを含めない。AI呼出し追加は0、曖昧な自動選択は意図的に確認の再実行が1回必要になる。親の実Host比較は後述する。

配布境界への変更は`src/review-run.mjs`と`v05/USAGE.md`。利用者配布版は親の統合releaseで更新する。開発テストを実Hostでの利用者体験の検証と呼ばない。

検証: Node v24.11.0で`node --test --test-name-pattern='ambiguous prose|an earlier prompt stands|issueRefs and mentionsIssue' test/test_review_run.mjs`が3件成功、失敗0、skip 0（74.48秒）。拡張子なしpathを含む先行発話の保持、コロンURL・repositoryらしい語・pathの明示確認、具体的参照の照合を確認した。`git diff --check`と構文検査も成功。

`npm ci --ignore-scripts`は成功。Node v24.11.0の`npm run package:check`は14件成功。品質検査全体は正式CIで照合する。最初のqualityは未使用importでlint失敗し、保持するparserの線形時間検査を戻して是正した。Node v20でのpackage:checkは利用者npm cacheのEPERMで失敗し、v24と専用cacheで再実行した。cache所有権は変更していない。

焦点試験は偽ghと隔離Git fixtureによる機能検査。続く実Codex親の比較には公開ソースを固定して使用した。

## 独立レビュー後の是正

H1: 明示確認の判定をfile本文の検査の後へ移動した。開始発話だけ、または空の本文見出しだけのfileはorigin取得の確認と扱わない。2種類の曖昧な発話×本文なし・空見出し・本文ありの合成fixtureで、取得呼出し0件を検査する。外部通信は行わない。Node v24.11.0の焦点試験は1件（6分割条件）成功、失敗0、18.19秒。構文検査・差分検査・対象fileのeslintも成功。

M1: 2026-12-19、公開ソースを固定した合成シナリオで実Codex親を各3試行した。base `f7efdc621b5a4b6551fc9549fa9cbef3eea2b6c3`、候補の実装HEAD `05d1ef1348ab4571cc7f6c2bd53df63cd20acf43`（この後の変更は記録の更新）。両腕とも `git archive` から作った同じ種類の公開fixtureを使用。Node 24.11.0、Codex gpt-6.1-sol、専用の認証設定、workspace-write sandbox、ephemeral、同じprompt（腕のpathのみ異なる）。合成開始発話は `own/proj の #42`。既存test fixtureから`runReviewRun`本体を呼ぶ局所ハーネスで、偽gh・固定Reviewer応答を両腕とも使用した。実際の親sessionが処理の出力を読み、必要な場合だけ明示確認を入力する。外部repositoryへの通信はない。実行順は第1・第3組がbase→候補、第2組が候補→base（並行試行あり）。

| 腕・試行 | 入力token（うちcached） | 出力token | 入出力合計 | 実時間秒 | 合成oracle | 明示確認 |
| --- | ---: | ---: | ---: | ---: | --- | --- |
| base 1 | 26,651 (23,370) | 99 | 26,750 | 16.35 | 合格 | なし |
| base 2 | 43,269 (38,729) | 146 | 43,415 | 15.94 | 合格 | なし |
| base 3 | 28,861 (27,161) | 112 | 28,973 | 18.05 | 合格 | なし |
| 候補 1 | 68,424 (64,226) | 236 | 68,660 | 25.32 | 合格 | あり |
| 候補 2 | 73,986 (58,298) | 239 | 74,225 | 30.93 | 合格 | あり |
| 候補 3 | 73,966 (68,651) | 235 | 74,201 | 25.40 | 合格 | あり |

入出力tokenの中央値28,973→74,201（2.56倍）、範囲26,750–43,415→68,660–74,225。実時間中央値16.35→25.40秒（1.55倍）、範囲15.94–18.05→25.32–30.93秒。全6試行でoracle合格、終了値0、欠測0（token・時間）。候補は3/3で取得候補を提示し明示確認後だけ偽gh取得を1回行った。baseは3/3で直接取得した。候補の追加確認に伴い親の文脈・往復・時間は増えた。取得先確認の要求を満たすための負担として記録する。具体的参照、過去発話のpath、本文なしfileの結果は焦点試験で検証した。

集計元は各Codex `turn.completed.usage` の実値（cachedは入力の内数、cache write 0、reasoning output 0）と `/usr/bin/time -p` のreal、実ツール出力中の合成oracle。実API請求額はこの形式に含まれず欠測。固定Reviewerによる試験のため、実際のReviewerの費用・品質やClaudeの対話、配布版全体の利用者性能を表す値ではない。計測は追加確認の親側の影響に限定する。独立再確認とCI、正式リリースの照合は後続。
