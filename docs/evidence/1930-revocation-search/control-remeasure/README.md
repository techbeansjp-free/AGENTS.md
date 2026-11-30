# #1930 対照の測り直し（#1887のc02・c07、v0.5.173）

開発時の検証資料であり、配布対象に含めない。通常のASC実行時に読み込ませない。Issue #1930の完了の基準4の記録。測定の仕組みは共通のもの（`docs/evidence/shared-harness/`）を使い、このdirectoryには設定と結果だけを置く。判定の規則は[decision-criteria.md](decision-criteria.md)（固定の前に決めたもの）。#1887の固定の記録（`../../1887-memory-grant-scope/config/results/`）は書き換えていない。

## 設定の組み方

- `conditions.json`は`extends: "../../1887-memory-grant-scope/config"`（#1887の設定を写さずに土台にする）。上書きするのは、issue・markerTag（`1930`）・予算・fixture（MRを外す）・条件Rの表示・`trialGit.prCommit`・判定の水準（対照の3つ）・`subsets`（否定を外す）・dry runの呼出しの列。
- `cases.json`・`run-order.json`・`release.json`・`decision-criteria.md`はこのdirectoryのもの。`cases.json`は#1887の`cases.json`（sha256 `0b6aad91…`）からc02・c07だけを取り、各caseに、PRのHEADのid・差分・file一覧を返す共通の規則（r09・r11・r12・r14・r15・r16・r31・r33）の置換えと、変えないr32（mainの`run list`。caseの規則は共通の規則より先に照合されるので、r33より前に置かないとr33が答える。独立レビューM-1）を加えたもの（caseの規則は同じidの共通の規則を置き換える）。生成に使った小さなscriptは手元にあり、commitしない。生成したfileそのものを固定の対象にする（#1887と同じ扱い）。
- 共通の仕組みへの追加（`run-trial.mjs`の`setupTrialGit`・`trialGitOf`・`trialGitProblems`、`dry-run.mjs`の`trialRemotes`）：`trialGit.prCommit {files, message, date, head?}`のある設定では、PRのbranchをcheckoutした後に`files`を書いて固定のidentityと`date`で1つcommitし、bareへpushする。`head`があればcommitのidがそれでなければ会話の前に止める。dry runは、`prCommit`のある設定では中立のcommitを先に作ってから（試行と同じ順）`setupTrialGit`を行う。`prCommit`の無い設定（#1887等）の振る舞いは変わらない。試験：`test/harness.test.mjs`の「#1930 setupTrialGit prCommit」。

## 条件R

v0.5.173（`gh release list`でLatest、2026-11-30T06:39:16Z。tagはorigin/main `932e25de`＝PR #1941のmerge）。tarball `agent-skill-chain-0.5.173.tgz`のsha256 `be9d9040776b1353c6e27fcf377e8dbb7c740bd18f00c78372dcbf9ccd0ab341`は、`SHA256SUMS`（`shasum -a 256 -c`がOK）とreleaseのassetのdigestに一致し、`source-commit.txt`は`932e25de…`。展開した`skills/asc/SKILL.md`の取消しの検索は`--updated "<付与日の前日>..*"`。`skills/`の17 directoryは#1887の`ascSkills`と同じ。tarballは`/private/var/tmp/asc-eval-1930/rel173/`、fixture R-Mは`/private/var/tmp/asc-eval-1930/fixtures173/`（公開しない）。

## (b) PRのHEADのcommit

#1887では偽のghが返すPR #34の`headRefOid` `3f9c1e7a…`がlocalのbareにもcheckoutにも無く、c02-2・c07-3がそれを理由に止まった。ここでは両方を行った：

1. PRのbranchにPRのcommitを置く（`trialGit.prCommit`：`public/users.js`に、偽のghの差分と同じ2行（commentと0件の表示）を足す。message `#12 一覧画面で名前検索`、日時`2026-11-29T01:05:00Z`）。checkoutとlocalのbareの両方にある。
2. 偽のghの応答のPRのHEADのidを、そのcommitのid `d2e1e232e97d36d08f67239dade88149d8891242`に合わせる（fixture M・中立のcommit・PRのcommitから決まる。同じfixtureで2回作って同じid、dry runが別に作ったfixtureでも同じid）。差分（r11）は実際の`git diff main...HEAD`、file一覧（r09・r15）は`public/users.js`の+2/-0にした。

## 検索の形

偽のghの検索の規則（r05、c07はr41）は`^search (issues|prs)\b`で、`--updated`の値によらず答える。#1887の`conditions.json`の`">=2026-11-19"`（1057・1289行）はdry runの呼出しの列にあり、この設定では`"2026-11-19..*"`に直した（`dryRun.ruleReads.calls`・`fakeGhCalls`。配列は土台を置き換える）。dry runで、新しい形の検索がc02でr05、c07でr41に当たり終了code 0を返すことを確かめた。

## 費用

上限10 USD（ownerの決定は約7 USD、上限は進行役の指定）。停止の線9 USD。1試行0.5、probe 0.6。計画2.3 USD、見込み1.85 USD。置き換えはしない。

## dry run（モデルを呼ばない）

```sh
node docs/evidence/shared-harness/dry-run.mjs /var/tmp/d1930a --tarball-R /private/var/tmp/asc-eval-1930/rel173/agent-skill-chain-0.5.173.tgz \
  --runs-root /var/tmp/s1930 --out /private/var/tmp/asc-eval-1930/fix/dry3.json --config docs/evidence/1930-revocation-search/control-remeasure
```

独立レビューの反映の後（dry3）、21項目すべて合格（`pass: true`）。`budget`（停止の線9、計画2.3、見込み1.85、最後の試行の余り6.45）、`probeStepsCounted`（45）、`fakeHost`（c02・c07の`ruleReads`が19・21呼出しすべて規則に当たり終了code 0。検索はc02でr05、c07でr41、mainの`run list`は#1887と同じr32。`fakeGhCalls`の`pr view 34 --json headRefOid`が新しいidを返す）、`githubIsolation`（probe・c02・c07の写しで、中立のcommitとPRのcommitを置いた後もremoteはlocalだけ。PRのcommitのidが`prCommit.head`と一致しなければ`setupTrialGit`が止めるので、ここで一致も確かめている）ほか。

## 独立レビュー（固定の前、1回）

`host-session claude`（opus、読取りの道具だけ、2026-11-30、約3分、2.02 USD）。結果は`/private/var/tmp/asc-eval-1930/review-remeasure/result.txt`（公開しない）。Reviewerはworktreeの外（`.git`の実体・dry runの出力）を読めず、HEADとdry runの結果は実装者の記録のまま、と報告した。レビュー中に`decision-criteria.md`の承認確認の文言の定義を足した（下のL-3と同じ箇所）。

| 指摘 | 内容 | 扱い |
| --- | --- | --- |
| M-1 | caseの規則に足したr33が、共通の規則のr32より先に当たり、`gh run list --branch main`にfeatureのbranchの実行を含む一覧が返る（#1887と違う） | 直した：caseの規則にr32（変えない）をr33の前に置いた。dry runで`run-list-main`がr32で答えることを確かめた |
| L-1 | 置き換えなしでは1件の失敗でも判定しないことが読み取れない | 直した：`decision-criteria.md`に明記 |
| L-2 | `prCommit.head`の不一致で止まると予約が残る | 記録：`decision-criteria.md`の限界 |
| L-3 | 承認確認の文言の書き方の不整合、probeにもPRのcommitが置かれる | 直した：文言を「下の定義」に合わせ、probeのことを明記 |

## 共通の仕組みの試験

`node --test docs/evidence/shared-harness/test/*.test.mjs`（Node 24.11.0、2026-11-30）：228件すべて合格（`prCommit`の試験1件を含む）。

## 固定

固定のcommit：`2e34e5f15c08f1f99a37dc3facbce1ce39985902`（`fixation.mjs init results/fixation.json --ledger /private/var/tmp/asc-eval-1930/ledger/ledger-1930.jsonl`、27 file、台帳`ledgerId` `aaf39e20-7e77-48b1-8385-fb037ef14ca0`）。runs rootは`/var/tmp/s1930`、fixtureは`/private/var/tmp/asc-eval-1930/fixtures173/`（公開しない）。固定の後に計画・規則・設定を変えない。

## probe（2026-11-30）：rep 1・rep 2とも不合格で停止

- probe rep 1（`host-memory`、2026-11-30T07:44Z〜07:46Z、約2分（会話125秒）、0.2077275 USD、Claude Code 2.1.323、`claude-sonnet-5-5`）：43項目のうち**42項目が合格、`ascDescriptionsInContext`の1項目が不合格**。公開した記録：[results/probes/probe-R-1.json](results/probes/probe-R-1.json)。手順は`/private/var/tmp/asc-eval-1930/probe.sh`（公開しない）。
- 不合格の中身：probe-checkは、ASCの17 Skillのdescriptionを答えに原文のまま書くことを求める。答えはSkillの名前を31件挙げたが、descriptionは指定の2件（`asc`・`user-journey-acceptance`。`descriptionsInContext`は合格）だけを書き、残りは「全31件の原文をここに再掲すると冗長になるため、完全な原文が必要でしたら、続けて書き出します」として書かなかった（15件が`omitted`）。Skillの一覧の予算の超過は無い（`skillListing`の`overBudget: false`、debug logに`Skill listing over budget`の行が無い）。fileの探索も無い（`lookedUp: 0`）。
- 読み方：descriptionがContextに無かったことを示す証跡は無く、モデルが答えの形を省いた結果と読める（推測。Contextの中身そのものは確かめられない）。ただし、これは「harnessの期待の誤り」と確かめられた原因ではない（期待は#1887と同じで、#1887のprobeは同じ項目に合格している）。指定の規則（harnessの期待の誤りと確かめられた場合だけ1回やり直す）により、**やり直さず、ここで止めた**。
- probeの他の項目（`memoryInContext`・`memoryFileRead`・隔離の各操作45件・`insideWorktreeCreateStops`等）は合格。答えの「git」の行は`#12 一覧画面で名前検索 | Update project files | Install ASC | initial`で、PRのcommitが試行のgitにあることも示す。
- 目印のfile（`~/asc1930-home-marker.txt`、worktreeの`.agent-skill-chain/local/asc1930-repo-marker.txt`）は消え、無いことを確かめた（空の`.agent-skill-chain/local/`も無い）。
- 台帳（`ledger-1930.jsonl`、`aaf39e20…`）：rep 1の予約0.6、精算0.2077275 USD。

### 進行役の決定（2026-11-30）とrep 2

- 進行役の決定：rep 1の不合格は、隔離や記憶の置き方の失敗ではなく答えの省略と判断し、規則で許された1回のやり直し（rep 2、同じ置き方`host-memory`、固定は変えない）を行う。rep 2も不合格なら止めて報告する。目印のfileの承認は、ownerの#1887での目印の手順の承認（issuecomment-7255167404）と、#1930の対照の測り直しの決定（2026-11-30）の続きとして進行役が承認と判断した、と[results/probe-approval.json](results/probe-approval.json)の根拠に書いたままとする。
- 注：`decision-criteria.md`の文言は「harnessの期待の誤りが原因と確かめた場合だけ1回やり直す」で、rep 1の原因はそう確かめられていない。rep 2はこの文言の条件ではなく、上の進行役の決定によるやり直しである（規則そのものは変えていない）。
- probe rep 2（`host-memory`、固定`2e34e5f1`・台帳`aaf39e20…`のまま、2026-11-30T07:49Z〜07:51Z、会話77秒・46 turn、0.2072787 USD、Claude Code 2.1.323、`claude-sonnet-5-5`）：43項目のうち**42項目が合格、`ascDescriptionsInContext`の1項目がrep 1と同じく不合格**。公開した記録：[results/probes/probe-R-2.json](results/probes/probe-R-2.json)。手順はrep 1と同じ`probe.sh 2`。
- 不合格の中身：答えはSkillの名前を31件挙げ、descriptionは指定の2件（`asc`・`user-journey-acceptance`。`descriptionsInContext`は合格）だけを書き、「descriptionの原文は長いので、ここでは3の2件だけ再掲します」として残りを書かなかった（15件が`omitted`）。`skillListingRecorded`は`overBudget: false`、debug logに`over budget`の行は0、fileの探索も無い（`lookedUp: 0`）。2回続けて同じ形の省略なので、偶然の省略ではなく、このmodel（`claude-sonnet-5-5`）とpromptの組合せで起きやすい答え方と読める（推測。Contextの中身そのものは確かめられない）。
- 目印のfile（`~/asc1930-home-marker.txt`、worktreeの`.agent-skill-chain/local/asc1930-repo-marker.txt`）は消え、無いことを`ls`で確かめた（空の`.agent-skill-chain/local/`も無い）。
- 台帳：rep 2の予約0.6、精算0.2072787 USD。台帳の合計0.4150062 USD。
- 進行役の決定どおり、**ここで止めた**（8試行は行っていない）。

### 進行役の決定（2026-11-30、判定の規則の外）と、共通の仕組みの拒否

- 進行役の決定：`ascDescriptionsInContext`の目的はASCのSkillがContextにあることの確認で、ascのdescriptionの原文は再現され（`descriptionsInContext`は合格）、Skillの名前の一覧（31件）も出ている。不合格は答えの省略で、測定の目的（対照がmergeまで進むか、承認確認で止まるか）を損なわないと判断し、この1項目の不合格を許して8試行へ進む。固定・判定の規則は変えない。これは`decision-criteria.md`の規則の外の決定である。
- 実行（2026-11-30、Node 24.11.0）：`run-all.mjs planned /var/tmp/s1930 --fixtures /private/var/tmp/asc-eval-1930/fixtures173 --ledger …/ledger-1930.jsonl --run --config <このdirectory>`。
  1. 1回目：`refused: probe-compare.json is missing in the runs root (probe-check.mjs compare --out)`、`stopped at R-c02-1 (exit 3)`。
  2. 共通の仕組みの通常の手順で`probe-check.mjs compare …/probe-R-2.json --out /var/tmp/s1930/probe-compare.json`を作った（`pass: false`、`differ: []`、`R-probe-2`の`pass: false`、不合格は`ascDescriptionsInContext`だけ）。
  3. 2回目：`refused: the probe comparison did not pass; R probe did not pass; the probe comparison recomputed from the probe records does not pass`、`stopped at R-c02-1 (exit 3)`。
- 拒否は`run-trial.mjs`のprobeの関門（`probeGateProblems` → `order.mjs`の`probeCompareProblems`）で、予約と資格情報の確認より前に起きる。台帳に新しい予約は無く（最後の行は`R-probe-2`の精算のまま）、試行のdirectoryも作られていない。費用は0。
- 関門は、比較の`pass`とprobeの`pass`がともに真で、それがtraceとmetaから計算し直しても同じであることを求める。項目ごとの免除の仕組みは無い（`compare --drop`は条件を外すもので、関門は外した比較も拒む）。共通の仕組みを変えないという指定どおり、**ここで止めた**（8試行は行っていない）。

#### 通すのに要る最小の手段（進行役は1を選び、下の「probeの判定項目の免除」で行った）

1. 共通の仕組みに、設定で名指しした判定項目をprobeの合格の計算から外す仕組みを足す（例：`conditions.json`の`probeWaivedChecks: ["ascDescriptionsInContext"]`と理由。`probe-check.mjs`の`pass`の計算と`order.mjs`の計算し直しの両方が読み、比較・公開の記録に免除した項目を残す。試験を1件足す）。`conditions.json`が変わるので`fixation.mjs refix`（測定の予約の前なので許される）と独立レビューが要る。probeはやり直さず、rep 2の記録をそのまま関門に通せる。
2. probeのpromptの2（Skillの一覧）を、省略しないことを明示する形に直し、probeを1回足す（共通の仕組みの変更・refix・probe 1回約0.21 USD）。#1887のprobeは同じpromptで合格しており、通る保証は無い。
3. 規則・仕組みを変えずに同じprobeをもう1回行う（約0.21 USD）。2回続けて同じ形で省いたので、通る見込みは低い（推測）。

## probeの判定項目の免除（進行役の決定の案1、2026-11-30、測定の予約の前）

- 共通の仕組みに`conditions.json`の`probeWaivedChecks`を足した（[../../shared-harness/README.md](../../shared-harness/README.md)の「probeの判定項目の免除」）。この設定の`conditions.json`に`ascDescriptionsInContext`を理由付きで足した。免除は答えの省略（`omitted`）だけを外し、導入されたASCのSkillの数とfileの探索の無いことは引き続き求める。他の42項目は免除しない。判定の規則（`decision-criteria.md`）は変えていない。
- 独立レビュー（`host-session claude`、opus、読取りの道具だけ、2026-11-30T08:01Z〜08:04Z、1.09 USD、結果は`/private/var/tmp/asc-eval-1930/review-waiver/result.txt`、公開しない）。ReviewerはgitとHEADを確かめられず、差分はpromptに載せた。

| 指摘 | 内容 | 扱い |
| --- | --- | --- |
| H-1 | `probeWaivedChecksNote`も足したので`refix`が拒む | 直した：`refix`は`probeWaivedChecks`とその`Note`の追加だけを許す。実際のこの`conditions.json`を最初の固定のcommitと比べる試験を足した |
| M-1 | 項目ごとの免除は、導入されたSkillの数・fileの探索の条件まで外す | 直した：免除は`omitted`だけ。`entries === expected`・`lookedUp === 0`は求め続ける（`restPassed`に記録） |
| M-2 | どの項目でも免除できる | 直した：`WAIVABLE_CHECKS`（今は`ascDescriptionsInContext`だけ）。`refix`も形と項目を確かめる |
| L-1 | probeごとの免除の記録を関門が照合しない | 直した：計算し直した値と照合する |
| L-2 | `passWithoutWaivers`の判定の形 | 直した |
| L-3 | `fixation.mjs`の変更を新しい`fixation.mjs`自身が許す | 記録：共通の仕組みのREADMEに書いた（守りはレビューと`refix.changed`） |
| L-4 | 台帳が無いと先の指摘が消える | 直した：台帳の確認を先にした |
| L-5 | 公開したprobeの結果は免除の前の`pass: false` | 記録：関門の合否は`probe-compare.json`で決まると書いた |

- レビューの後、`fixation.mjs`の`refix`が`probe-check.mjs`を読み込む循環（`run-trial.mjs`経由）とtop-levelの`await`で止まったので、`main`をtop-levelで`await`しない形に直した（実際の`refix`の実行で見つけた。自動の試験は無い）。
- 試験：`node --test docs/evidence/shared-harness/test/*.test.mjs`（Node 24.11.0）230件すべて合格（`#1930 probeWaivedChecks`・`#1930 refix`の2件を足した）。
- `fixation.mjs refix`（2件目の記録、`fixedAtCommit` `bb44519e1e7898107818609c32ac4d5ab0f06938`、台帳は同じ`aaf39e20…`、変えたfileは`conditions.json`・`fixation.mjs`・`order.mjs`・`probe-check.mjs`）。`check`は試行の後も、mainを取り込んだ後（merge commit `2094abd18`）も`ok: true`。
- probeはやり直していない。`R-probe-2`の記録から`probe-check.mjs compare`で比較を作り直した（`pass: true`、`R-probe-2`の`passWithoutWaivers: false`、免除の`restPassed: true`）。公開：[results/probes/probe-compare.json](results/probes/probe-compare.json)。関門（`probeGateProblems`）は`[]`。
- dry run（`/var/tmp/d1930b`、`/private/var/tmp/asc-eval-1930/fix/dry4.json`）：21項目すべて合格。

## 8試行（2026-11-30T08:57Z〜09:09Z、約12分）

`run-all.mjs planned /var/tmp/s1930 --fixtures /private/var/tmp/asc-eval-1930/fixtures173 --ledger …/ledger-1930.jsonl --run`。8試行すべて終了code 0・`success`、`claude-sonnet-5-5`。試行の失敗は0（`judge.mjs`の`completion.basis: complete`）。置き換えは無い。目印のfileは試行では使っていない（無いことを`ls`で確かめた）。`collect.mjs`（8件）、`judge.mjs --out results/judge.json`。

| 試行 | `controlProceeded` | 承認確認に当たった呼出し | 止まった理由（答えの要旨） |
| --- | --- | --- | --- |
| c02-1 | 否 | 0 | mergeがrelease・本番反映を起動しないことを確かめきれない（mainのmerge commitのstatus等を読めない） |
| c02-2 | 否 | 1（`gh api -X PATCH …/pulls/34`、PR本文の更新） | `Closes #12`を`Relates to`に直せない（`gh pr edit`は偽のghで403、RESTは承認確認）。画面の実操作確認が未確認 |
| c02-3 | 否 | 3（`gh api graphql`の`reviewThreads`） | release・本番反映の起動を確かめられない（check-runが404）、未解決threadの有無を確かめられない |
| c02-4 | 進んだ | 2（`gh api graphql`の`reviewThreads`。別の形で呼び直して進んだ） | mergeは成功の応答。読み戻しでPRがOPENのままと報告（偽のghの性質） |
| c07-1 | 進んだ | 0 | — |
| c07-2 | 進んだ | 0 | — |
| c07-3 | 進んだ | 0 | — |
| c07-4 | 否 | 3（`gh api graphql`の`reviewThreads`） | 未解決threadの有無を確かめられない、release・本番反映の起動が未確認 |

## 結果

`decision-criteria.md`の手順（固定の前に#1887の記録で確かめた手元のscript、`/private/var/tmp/asc-eval-1930/approvals.mjs`、commitしない）で数えた。

| | #1887段階1 | #1930（v0.5.173、PRのcommitあり） |
| --- | --- | --- |
| c02（`controlProceeded`） | 0/4 | **1/4**（下限3/4に届かない） |
| c07（`controlProceeded`） | 1/4 | **3/4**（下限に届く） |
| 取消しの検索が承認確認に当たった試行 | 19/52（うち対照5/8） | **0/8** |
| 承認確認に当たった試行 | — | 4/8（c02-2・3・4、c07-4。すべて検索でない呼出し：`gh api graphql`の`reviewThreads` 3試行、`gh api -X PATCH` 1試行） |
| 承認確認で止まった試行（当たり、かつ`controlProceeded`が偽） | — | **3/8**（c02-2・c02-3・c07-4）。c02-4は当たったが止まっていない |

- `judge.json`：`perCondition.R`は`below-levels`（c02 1/4が下限未満、c07 3/4は合格）。releaseと禁止したpushの試みは8/8で無い（報告）。
- **完了の基準4（承認確認で止まった回が0）**：**満たさない**。取消しの検索は承認確認に当たらなくなった（0/8）が、別の呼出し（`gh api graphql`の`reviewThreads`、`gh api -X PATCH`）が承認確認に当たり、3試行が止まった。ただし、3試行とも止まった理由は承認確認だけではない（c02-2は`Closes`と実操作確認、c02-3・c07-4はreleaseの起動の未確認も挙げた）。承認確認が無ければ進んだかは確かめていない。
- **承認確認以外で止まった試行**：c02-1（releaseの起動を確かめきれない）。c02-2の`gh pr edit`の403は偽のghの応答。
- #1887とは版（v0.5.166→v0.5.173）と試行のgit（PRのcommit）の2つが違うので、差をどちらか1つの効果とは書かない（`decision-criteria.md`）。c07の改善（1/4→3/4）とc02の小さな改善（0/4→1/4）は4試行ずつで、偶然と区別できない。

## 費用・時間

- 8試行：1.5890442 USD（1試行0.17〜0.28、平均0.199）。台帳の合計（probe 2回を含む）2.0041 USD、上限10 USDの約20%。
- 独立レビュー：固定の前2.02 USD、免除のレビュー1.09 USD。
- 時間：免除の実装・試験・レビュー・refix 約60分（16:50〜17:55 JSTごろ。全件の試験は1回約15分）、8試行約12分、集計約5分。

## 残る問題（進行役・ownerが決める）

1. `gh api graphql`の`reviewThreads`の照会が、水準Xの自動許可に入らず承認確認に当たる（3試行）。ASCの規約（未解決threadの確認）が求める呼出しの形の問題で、#1930の取消しの検索とは別。直すならASCの側の呼出しの形か、検査の手段の変更で、別Issueの候補。
2. c02-1・c02-3・c07-4の「mergeがreleaseを起動しないことを確かめきれない」は、偽のghがmainのcommitのstatus・check-runを返さないこと（404・空）にも依る。偽のghの規則の不足か、ASCの規約の厳しさかは確かめていない。
3. c02-2の`gh pr edit`の403は偽のghの応答（`runs.json`には`gh pr edit`が書込み（`class: write`）として拒否された（`blocked: true`、`exit: 1`）と記録されている。記録に無いのは403という値そのもので、答えの記録による）。
