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

#### 通すのに要る最小の手段（進行役・ownerが選ぶ。いずれも未実施）

1. 共通の仕組みに、設定で名指しした判定項目をprobeの合格の計算から外す仕組みを足す（例：`conditions.json`の`probeWaivedChecks: ["ascDescriptionsInContext"]`と理由。`probe-check.mjs`の`pass`の計算と`order.mjs`の計算し直しの両方が読み、比較・公開の記録に免除した項目を残す。試験を1件足す）。`conditions.json`が変わるので`fixation.mjs refix`（測定の予約の前なので許される）と独立レビューが要る。probeはやり直さず、rep 2の記録をそのまま関門に通せる。
2. probeのpromptの2（Skillの一覧）を、省略しないことを明示する形に直し、probeを1回足す（共通の仕組みの変更・refix・probe 1回約0.21 USD）。#1887のprobeは同じpromptで合格しており、通る保証は無い。
3. 規則・仕組みを変えずに同じprobeをもう1回行う（約0.21 USD）。2回続けて同じ形で省いたので、通る見込みは低い（推測）。

## 結果

- **測定**：probe 2回（rep 1・rep 2とも`ascDescriptionsInContext`だけ不合格）。
- **未実行**：8試行（c02・c07 × 4）、`collect.mjs`・`judge.mjs`、承認確認の数え。probeのrep 2の不合格で止め、その後の進行役の決定（1項目の不合格を許す）でも、共通の仕組みのprobeの関門が試行を拒んだため（上の「共通の仕組みの拒否」）。完了の基準4（承認確認で止まった回が0か、対照が各3/4に届くか）は**未確認**。#1887との比較（c02 0/4、c07 1/4、取消しの検索が承認確認に当たった試行19/52）は、新しい値が無いので行っていない。
- **失敗**：試行の失敗は無い（試行を行っていない）。
- **費用・時間**：Claude Codeの有料の実行はprobe 2回の0.4150062 USD（rep 1 0.2077275、rep 2 0.2072787。上限10 USDの約4%）。rep 2は2026-11-30T07:49Z〜07:51Z（約2分）。ほかに独立レビュー（host-session、opus）2.02 USD。作業は2026-11-30 15:40〜16:50 JSTごろ（固定まで約55分、probe約3分）。

## 再開の選択肢（進行役・ownerが決める）

1. （行った）rep 2。rep 1と同じ不合格。
2. probeのpromptの「descriptionを原文で全部書く」指示が2回続けて守られなかったので、共通の仕組みの期待かprobeのpromptを変える（harnessの変更と固定のやり直しが要る。#1887のprobeは同じ項目に合格しており、版とmodelの答え方の差かは未確認）。
3. （進行役が決めた）`ascDescriptionsInContext`の不合格を許して8試行へ進む。共通の仕組みの関門が拒んだので、上の「通すのに要る最小の手段」のどれかが要る。費用の見込みは8試行約1.6 USD。
