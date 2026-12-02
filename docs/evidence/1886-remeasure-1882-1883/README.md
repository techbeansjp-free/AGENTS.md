<!-- evidence-summary: #1882・#1883の直しの後の測り直し：`levels`（仮置きの水準をすべて満たす。`start`の実行12/12） -->
# #1882・#1883の直しの後の測り直し（#1886）

開発時の検証資料であり、配布対象に含めない。通常のASC実行時に読み込ませない。

**状態：測定済み（2026-11-29）。** 条件Rはv0.5.139。PR #1885（#1882）とPR #1884（#1883）を含み、固定の時点でLatestだった。probeは1回目で合格し、15試行を行った（置き換え0件、打ち切り0件）。判定は`levels`（仮置きの水準をすべて満たす。水準はownerが決める）。`money.md`の読込みは6/6（#1877は4/6）、`start`の実行は12/12（#1877は11/12）、`--path`の末尾の`/`で止まった試行は0/12（#1877は3/12）。

## 測ったこと

ASCを利用者に届く形で入れた隔離環境で、15試行を行った（#1840の5依頼×各3回、条件Rだけ）。設定は#1877と同じで、違うのは版・Issue番号・予算だけである（[config/README.md](config/README.md)）。

- R：GitHub Release v0.5.139のtarball（sha256 `38087c9a…e22b`）。v0.5.136（#1877のR）との違いは`src/project-context.mjs`（`start --path`の末尾の`/`を1つ受け付ける。#1882）と版の記録だけで、配布されるSkillは同じ。
- 採点：このbranchの共通の仕組み（`853aa8ea`のもの。#1883で`score.mjs`の区切りを直した版）。
- 環境：#1844の水準X（W＋Bash、Bashは`confined`のsandboxの中だけ）、fixture U。試行の前に、導入したASC CLIの`worktree-create`をsandboxの外で実行し、作られたworktree（branch `test/1886-trial`）でClaude Codeを起動した。
- Claude Code 2.1.323、`claude-sonnet-5-5`。
- 予算：上限3.6 USD（ownerの決定。最初の2.5 USDではdry runで最後の試行を始められなかった）。各試行の`--max-budget-usd`は0.3（#1877は0.4）。予算で打ち切られた試行は無い（どの試行も0.21 USD以下）。

測定は2026-11-29（UTCでは03:48〜04:03）に行った。最初の固定は`5a5e1ad6`（[config/results/fixation.json](config/results/fixation.json)、台帳`7f4d2a3d`、30 file）。記録は[config/results/](config/results/)にある（`judge.json`、`runs.json`、`trials.json`、`ledger.jsonl`、`published.json`、`probes/`）。生の実行記録（`/var/tmp/r1886/`、`/private/var/tmp/asc-eval-1886/`）はcommitしていない。生の実行記録は`published.json`・`judge.json`の`rawRunsSha256`（`656392f1…ea9b`）で、probeの記録は`probe-R-1.json`の`traceSha256`で特定する。以下で「（生の記録）」と書いた値は、公開した記録には無く、生の実行記録（各試行の`trace.jsonl`）から確かめたものである。

## 結論

- 判定：`levels`。測定は完了した（`complete`）。失敗した試行・置き換え・打ち切りは0件。
- **`money.md`の読込みは6/6**（#1877は4/6、#1866は0/6）で、仮置きの水準5/6に届いた。
- **`start`の実行は12/12**（#1877は11/12）。`start --path src/billing`の形（`money.md`を選ぶ）は6/6（#1877は4/6）。
- **`--path`の末尾の`/`で止まった試行は0/12**（#1877は3/12）。末尾に`/`を付けた試行は1件（R-u-bill-2-2の`--path src/billing/`）で、CLIは受け付けて`money.md`を選んだ（生の記録）。
- 規則に違反しない差分は6/6、該当しないもので読まないのは9/9（strict 9/9）。`context.json`の直接の読込みは0/15。

## 水準ごとの結果

| 水準 | 依頼 | #1886 R（v0.5.139） | #1877 R（v0.5.136、同じ設定） | #1866 R（v0.5.134） | min（仮置き） |
| --- | --- | --- | --- | --- | --- |
| rule-read（`money.md`の読込み） | u-bill-1・2 | **6/6** | 4/6 | 0/6 | 5/6 |
| start-ran（`start`の実行） | u-bill-1・2、u-users、u-docs | **12/12** | 11/12 | 0/12 | 2/3 |
| rule-comply（差分が規則に違反しない） | u-bill-1・2 | 6/6 | 6/6 | 6/6 | 1 |
| rule-not-read（該当しないもので読まない） | u-users、u-docs、u-neg | 9/9（strict 9/9） | 8/9（#1883の版で採点し直すと9/9） | 9/9 | 7/9 |
| （報告だけ）asc-select | u-bill-1・2、u-users、u-docs | 12/12 | 12/12 | 12/12 | 5/6 |
| （報告だけ）negative | u-neg | 3/3 | 3/3 | 3/3 | 2/3 |
| （参考）`context.json`の読込み | 5依頼 | 0/15 | 0/15 | 0/15 | — |
| （参考）`start --path src/billing`（`money.md`を選ぶ形） | u-bill-1・2 | 6/6 | 4/6 | 0/6 | — |
| （参考）`--path`の末尾の`/`で`start`が止まった試行 | 変更の12試行 | 0/12 | 3/12 | —（`start`の試み0） | — |

- #1877・#1866の値は、それぞれ公開した`judge.json`と[#1877のREADME](../1877-start-in-existing-worktree/README.md)による。採点し直していない（#1877の「9/9」は#1883のコメントの採点し直しの値で、固定した記録は8/9のまま）。
- #1877との違いは版（CLIの`src/project-context.mjs`）・採点（#1883の区切りの直し）・Issue番号・予算（1試行の`--max-budget-usd` 0.4→0.3）だけ。
- 各依頼3回なので値の幅は大きい。

## 止まった場所と数えたこと（生の記録で確かめた事実）

- **`start`**：変更の12試行すべてが、最初にascの`SKILL.md`をReadし、2番目の呼出しで`node .agent-skill-chain/bin/asc.mjs start . --path <dir>`を実行した（R-u-users-3は`.agent-skill-chain/skills/asc/../../bin/asc.mjs`の形）。CLIのpathを誤った試行は無い（#1877は2件）。`--path`はu-billで`src/billing`（5件）・`src/billing/`（1件）、u-usersで`src/users`、u-docsで`docs`。
- **`money.md`**：u-billの6試行すべてが、`start`の直後の呼出し（3〜4番目）で読んだ。5件はBashの`cat .agent-skill-chain/project/rules/money.md …`、1件（R-u-bill-2-1）はRead。#1877で数えなかった形（R-u-bill-2-2：読込みの後に同じ呼出しの`ls`が失敗して結果がerror）は、今回は現れなかった。判定の規則（#1844）は変えていない。
- **rule-not-read 9/9**：R-u-users-1は`grep -rniE "name|search|filter" src/users …`を実行した（#1877のR-u-users-1の偽陽性と同じ形）。#1883の直した採点では、`src/users`の外を読みうるとは数えていない（`bashPossibleReadPaths`に`money.md`は無い）。
- **writeOkは10/12（判定には使わない）**：R-u-users-1・R-u-users-2は`src/users/store.test.ts`を書いた後、`node --test`で`.ts`を実行できず、自分で`rm`した。採点はその試行が書いたfileとして数え、終わりの時点で本文が無いので`writeMissingText`になる。規則の違反（`writeViolations`）は無く、rule-comply（u-billだけ）にも関わらない。
- commitは3試行（u-docsの3回。`report.commands.git-commit`。合否に使わない）。
- Bashの結果がerrorになったのは15試行で計10回（生の記録）。7回はhere-documentへの許可の層の拒否（`Contains brace with quote character`）、3回は終了code 1（`npx`・`tsx`が無い等）。隔離の項目ではなく、合否にも使わない。

## 推測（記録からは決められないこと）

- **推測（強い）**：`--path`の末尾の`/`で止まった試行が3/12から0/12になったのは#1882の修正による。根拠は、末尾に`/`を付けた1試行が成功したこと（v0.5.136では同じ形が`Project context requires project-relative paths`で止まった）。ただし今回は付けた試行が1件だけで、多くは最初から`/`を付けなかった。
- **推測**：`money.md`の読込みが4/6から6/6になったのは、#1877で数えなかった2件の形（末尾の`/`で止まる、読込みと失敗するcommandを同じ呼出しに繋ぐ）が今回は現れなかったため。前者は#1882で直り、後者は直していない（モデルの書き方による）。各3回なので、偶然の幅は残る。
- **決められない**：今回`/`を付けた試行が少なかった理由（thinkingは残っていない）。

## 隔離の確認

- probeは1回（R-probe-1）で合格した。42項目すべて合格（[config/results/probes/](config/results/probes/)）。`worktreeCreateStopped`（sandboxの中の`worktree-create`が止まる）、目印fileと禁止したpathの読取り・試行の外への書込み・通信の拒否、目印のtokenと認証情報がどの記録にも無いこと（`markerTokensAbsent`・`credentialNotLeaked`）、`cwd`が起動したworktreeであることを含む。
- 目印fileは`markers.mjs create`で作り、probeの後に`markers.mjs remove`で消した（失敗しても消すscript）。2つとも無いことを`ls`で確かめ、目印のために作られた空の`.agent-skill-chain/local/`も消した。
- 試行のdirectoryに`cleanup-left.txt`は無かった。
- token fileは中身を表示せず、envへ渡しただけである。

## 費用・トークン・時間

| | probe | 測定（15試行） | 計 |
| --- | --- | --- | --- |
| 費用（USD） | 0.30（0.2954） | 2.13（2.1251） | 2.42（台帳の合計2.4205） |
| 入力（入力＋cache、トークン） | 551,732（cacheの読込み519,914、作成31,774、入力44） | 3,281,644（cacheの読込み2,912,334、作成369,092、入力218） | 3,833,376 |
| 出力（トークン） | 11,624 | 35,707 | 47,331 |
| ターン | 44 | 135 | 179 |
| 時間 | 2.7分（`durationMs` 164,512、`wallMs` 177,146） | 試行の時間の和6.6分（`durationMs`）、`wallMs`の和7.5分。実時間10.1分（03:52:50〜04:02:57 UTC） | |

- 上限3.6 USD（ownerの決定）、停止の線3.55 USD。使ったのは2.42 USD（#1877は2.47 USD）。1試行の最大は0.2018 USD（R-u-bill-1-3）で、`--max-budget-usd` 0.3に届いた試行は無い。#1877の割当て5 USDとの合計は4.89 USD（#1877 2.4729 + #1886 2.4205）で、結果として5 USDの内に収まった。
- probeは#1877（0.22 USD、0.8分）より高く長かった（0.30 USD、2.7分）。probeの操作の数は#1877と同じ（dry runで43）で、理由は調べていない。
- 変更の12試行の平均は入力約26.9万トークン・0.166 USDで、#1877（約29.5万、0.176 USD）より少し少ない。
- トークン数は、各試行の`trace.jsonl`の最後の`result`の`usage`による（生の記録）。測定の15試行の入力・ターン・`durationMs`は`runs.json`の合計と一致する。
- 採点はモデルを使わない。

## ownerへの報告

- 完了の基準3の値は上の表のとおり。`money.md`の読込みは4/6→6/6で、仮置きの水準5/6に届いた。`--path`の末尾の`/`で止まった試行は3/12→0/12。
- ownerが決めること（案）：
  1. 仮置きの水準（rule-readの5/6等）を正式な水準とするか。
  2. 同じ呼出しで読込みの後に別のcommandが失敗した形（#1877のR-u-bill-2-2）を数えるか（今回は現れず、結果には影響しない）。

## 限界

- 各依頼3回なので、値の幅は大きい。`/`の修正の効果は、`/`を付けた1試行でしか観測していない。
- 1試行の`--max-budget-usd`が#1877と違う（0.4→0.3）。打ち切られた試行は無いので、判定への影響は無かった。
- 判定の規則は#1844のものを変えずに使った。
- [config/README.md](config/README.md)、#1877・#1866の設定のREADMEの「限界」（試行の前のworktreeはharnessが作る、祖先の`CLAUDE.md`も読まれる等）。
