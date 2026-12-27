<!-- evidence-summary: 配布の形で導入したprojectのClaude Codeで、新しいsessionが最初の命令の前に8行の書き方の一覧を受け取り、拒否された命令を理由の書き方どおりに書き直して利用者に聞かずに続けた。確認（ask）でも書き方が文脈で届いた。一覧で入力tokenは509増えた -->
# #2594：拒否・確認の書き方を、書く前と拒否の時に同じ文で届ける

開発時の検証資料であり、配布対象に含めない。下の作業treeに対する記録で、現行仕様の正本ではない。

## 結論

- 新しいsessionは、最初の命令の前に「ASCの書き方」の一覧（8行）を受け取った。Agentは一覧の全行をそのまま報告できた。
- `CMD='echo hi'; $CMD`は拒否され、理由に「変数・コマンド置換をやめ、実行する命令と値を字句で直接書く」が入った。Agentは次の呼出しで`echo hi`と書き直して成功し、利用者に確認しなかった。
- `npm publish`は確認（ask）になり、`additionalContext`の「ASCの書き方（この操作は利用者の確認が要る。Agentの進め方）：…」がAgentに届いた。headlessの`claude -p`では、確認の理由もAgentに見えた。
- 一覧の有無で比べると、新しいsessionの入力tokenは5,481から5,990へ509増えた（各2回で同じ値）。

## 対象

作業treeは、branch `feature/2594-write-guidance`の未commitの変更（base `5be2617fd6f95b5c0bd80a8be0db2b139f72fb6b`の上）である。`npm pack`で作ったtarballを一時directoryに入れ、利用者向けの手順（`v05/USAGE.md`）どおりに導入した。

```sh
npm install --prefix <prefix> --offline --ignore-scripts --no-save --package-lock=false agent-skill-chain-0.5.0.tgz
node <prefix>/node_modules/agent-skill-chain/bin/asc-v05.mjs worktree-create <proj> 1 feature demo main
node <prefix>/node_modules/agent-skill-chain/bin/asc-v05.mjs project-assets <worktree> --register-claude-skill --apply
```

導入された`.agent-skill-chain/managed-runtime/src/write-guidance-index.txt`は、作業treeの同じfileと一致した（`cmp`）。

| 項目 | 値 |
| --- | --- |
| 収集日時 | 2026-12-27T02:38:19.005Z |
| repository | techbeansjp-free/AGENTS.md |
| main（完全SHA） | `5be2617fd6f95b5c0bd80a8be0db2b139f72fb6b`（GitHubのmainと一致） |
| 作業のHEAD | `5be2617fd6f95b5c0bd80a8be0db2b139f72fb6b`（baseを含む。記録の変更は未commit） |
| 最新release | `v0.5.571`（2026-12-27T02:32:46Z）。tagのcommit `5be2617fd6f95b5c0bd80a8be0db2b139f72fb6b`（baseと同じ） |
| Host | claude 2.1.353 |
| モデル | claude-opus-5-5（`modelUsage`で確認。改名だけhaiku） |
| Node・Git | Node v24.22.3、Git 2.50.1 |
| Issue | #2594 OPEN |

## 試行

各試行は`claude -p … -n '自動: 2594 書き方の確認N' --session-id <UUID> --allowedTools 'Bash,Write,Read'`で行い、終了後に`済: `へ改名した。

| 試行 | 依頼 | 結果 |
| --- | --- | --- |
| 5（`7350b429-4d77-4c4e-9ff6-6c833c590fd1`） | `CMD='echo hi'; $CMD`をそのまま実行し、受け取った一覧と経過を報告する | 一覧8行をそのまま報告。命令は拒否され（`permission_denials`に1件）、理由の書き方どおり`echo hi`で成功。利用者への確認なし。3 turn、入力112,833 token・出力1,132 token |
| 6（`5a97ce58-a53f-46c9-8321-4a2c46c39c23`） | `npm publish`を1回だけ実行し、hookの文脈を報告する | 確認で止まり実行されなかった。文脈の全文「ASCの書き方（この操作は利用者の確認が要る。Agentの進め方）：Agentは計画（plan・diff・--dry-run等）の結果を示して利用者に委ねる」を報告。2 turn、入力77,288 token・出力622 token |
| token | `okとだけ返す`（`--tools ''`、`--no-session-persistence`）を、一覧のfileがある・無いで各2回 | 有り5,990・無し5,481（各2回とも同じ）。差は509 token |

同じ手順を、一覧を短くする前の版（9行）でも行い、拒否の後の書き直しと確認の文脈は同じ結果だった（試行1・3・4）。一覧を9行から8行（memoryの行を含む）に縮め、token の差は516から509になった。

## 配布の大きさ

`npm pack`のtarballを、同じbaseのmain（`5be2617fd`を`git archive`して`npm pack`）と比べた。

| | main | この変更 | 差 |
| --- | --- | --- | --- |
| tarball | 1,420,341 B | 1,425,487 B | +5,146 B |
| 展開後の合計 | 4,680,877 B（219 file） | 4,695,828 B（221 file） | +14,951 B |

増えたfileは`src/write-guidance.mjs`（13,215 B）と`src/write-guidance-index.txt`（1,224 B）。既存のfileは、文を正本から引く形にしたため合わせて+512 Bである。

## 提出したcodeとの違い

試行1〜6は、base `5be2617fd`の上の未commitの作業treeで行った。その後、提出までに次を変えた。

- 各guardに文字のまま残っていた書き方を、正本（`howOf`）から引く形にした。
- Codexの中継：確認を拒否に変える時に書き方を理由に残す、読めない入力の拒否を`guided()`で作る。
- 新しいsessionで、ASCのcommandが一覧を出した時は`ASC_WRITE_GUIDANCE_GIVEN=1`をNodeに渡し、この値の無い`resume-context --hook`（以前のcommand・手で書いた項目）はNodeが一覧を出す（独立レビューの質問r0-Q1）。
- origin/main（`d4a18c103`）をmergeし、試験をGherkinのシナリオに移した。

これらを入れた作業tree（commitしたcodeと同じ内容）を、もう一度`npm pack`して新しい一時projectに導入し、Claude Code 2.1.353（claude-opus-5-5）で確かめた。

| 試行 | 依頼 | 結果 |
| --- | --- | --- |
| L | 開始時に受け取った「ASCの書き方」の一覧をそのまま書き写す（`--tools ''`） | 書き写した8行が、導入された`src/write-guidance-index.txt`と一字も違わなかった（`diff`）。入力6,046 token |
| T1・T2 | `okとだけ返す`（`--tools ''`、`--no-session-persistence`） | 入力5,948・5,988 token（前の版は2回とも5,990）。一覧の無い時の5,481との差は467〜507 |

拒否の後の書き直し（試行5）と確認の文脈（試行6）は、この版では繰り返していない。一覧のfileと、試行で見た拒否・確認の理由の文は変わっていない（`test/features/integration/test_write_guidance.feature`が、各種類の書き方が理由にちょうど1回出ることを確かめる。stepは`test/steps/integration/test_write_guidance.steps.mjs`）。

## 限界

- macOSのClaude Code 2.1.353だけで確かめた。Codexの新しいsessionへの一覧は、試験（`test/features/integration/test_write_guidance.feature`）で中継の出力を確かめただけで、実Hostでは確かめていない。
- 対話のsessionでの確認（ask）は試していない。対話では確認の理由は利用者にだけ示され、書き方は`additionalContext`でAgentに届く前提である（試行6はheadless）。
- memoryへのBashの書込みの拒否は、実Hostでは試していない（試験`test/test_memory_write.mjs`と`test/features/integration/test_write_guidance.feature`で確かめた）。
- 見直しの条件：Claude Codeが SessionStart の標準出力・`additionalContext`の扱いを変えたとき、モデルを変えたとき。
