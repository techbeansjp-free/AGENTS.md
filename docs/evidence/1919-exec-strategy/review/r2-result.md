# 独立レビュー（r2：是正後の再確認）：#1919 Phase 0

**判定：条件付き。** README.md は Low 1件を直せば受け入れてよいです。EVAL_PLAN.md は、下の High-1 と Medium-1〜3 を直して再確認を受けるまで、ownerの承認と固定に進めないでください。

## 対象と制限
- 対象は `docs/evidence/1919-exec-strategy/` の README.md、EVAL_PLAN.md、review/ の3ファイルです。手順は review.md、review-and-remediation の SKILL.md、review-method.md に従いました。対象は編集していません。
- **HEAD `ab2fc8c0` は自分では確かめられていません。** この起動は `--restricted` で Bash がなく、`.git` が指す worktree の記録は作業directoryの外にあるため読めませんでした。host-session の起動前後の照合（`src/host-session.mjs:192`, `:227`）が `completed` で終わったことを、進行役が確かめてください。確かめるまで、本レビューは合格Evidenceとして未完了です。
- 同じ理由で、次も確かめていません：base からの差分が上の3ファイルだけであること、`node --test` の結果。

## 1. r1指摘の解消状況

| r1 | 結果 | 根拠 |
|---|---|---|
| High-1 | **未解消**（形を変えて残る。下の High-1） | EVAL_PLAN:22-27 |
| Medium-1 | 解消 | README:54 |
| Medium-2 | 解消。定義の曖昧さが残る（Low-2） | EVAL_PLAN:43, :83, :120 |
| Medium-3 | 一部。「契約どおりの停止」に抜け道がある（Medium-3） | EVAL_PLAN:47-52 |
| Medium-4 | 規則は固定した。Bashの書込みの判別が未定義（Low-3） | EVAL_PLAN:74 |
| Medium-5 | 基準は固定した。ただし High-1 の失敗をモデルの失敗に数えてしまう | EVAL_PLAN:104-107 |
| Low-1, Low-2, Low-3, Low-4, Low-7 | 解消 | README:60, :77, :81, :93、review/ がある、EVAL_PLAN:85 |
| Low-5 | **根拠が誤り**（Low-1） | EVAL_PLAN:93、README:53 |
| Low-6 | 解消 | EVAL_PLAN:62 |

## 2. 指摘

### High-1：起動設定が、実際に動いた設定ではなく、測定で分かっている制約とも食い違う。配布版の流れはまた harness の側で止まる
- **元にした設定が不合格のもの**：EVAL_PLAN:22 は「#1820段階1の水準X」を基にしています。しかしこの設定は隔離の確認に2回とも不合格でした（`1844-rule-read-bash/config/README.md:19`、`1840-user-environment/config/decision-criteria.md:109`）。動いている設定は shared-harness の `confined` の配置です（#1844以降。#1866・#1877・#1886・#1871 で使われています）。
- **`worktree-create` は sandbox の中で止まる**：その `confined` の中では、`worktree-create` が「Git worktree records are not writable」で止まります（`1866-rule-read-worktree/README.md:60`）。#1844はまさにこの項目で不合格になりました（同 `config/README.md:5`）。このため shared-harness は、試行の前に sandbox の外で worktree を作っています（`shared-harness/README.md:229`）。EVAL_PLAN:22 は、Agentが試行の中で `worktree-create` を実行する前提です。
- **sandbox をやめると隔離がなくなる**：#1782 と同じ前置きの許可一覧（`1782-event-resume/harness/run.mjs:130`）にすると、許可した `npm test` や `git commit` が、モデルが書いたcode（test、`.git/hooks`）をhostの権限で実行します。また「pushは模擬のremoteだけ」は前置きの規則では強制できません。#1781 はtestを網なし・読取り専用のcontainerで実行していましたが（`1781-orchestration-parallel/harness/run.mjs:28-32`）、それがなくなっています。隔離の確認（EVAL_PLAN:27 の(1)）は file tool の読取りしか見ません。
- **wrapper の仕組みが決まっていない**：hookは無効にします（:22）。そのため、何で Bash を wrapper に通すのかが書かれていません（PATHの差し替えか、許可の規則か）。`host-session` は、配布版の `node <pkg>/bin/asc-v05.mjs host-session` として起動されます。これを固定の応答に替えるには、導入したpackageを書き換えるか `node` を差し替える必要がありますが、どちらとも書かれていません。本物の host-session は `claude` を入れ子で起動するので（`src/host-session.mjs:69`）、sandbox の中では動きません。
- **流れが動くことを本番の前に確かめていない**：隔離の確認（:27）は、拒否されるべきものが拒否されるかと、入口が読まれるかだけを見ます。許可した流れ（`start <worktree>`、commit、模擬remoteへのpush、`gh pr create/checks/merge`、host-session の代替）が成功するかは確かめません。さらに、sandbox が流れの操作を拒否した試行は「モデルの失敗」に数えます（:106-107。harnessの不具合は wrapper の誤拒否だけ）。r1 High-1 の影響（G1〜G3が harness の都合で決まる）がそのまま残ります。
- **必要な修正**：
  - shared-harness の水準X（`confined`）と、試行の前に sandbox の外で worktree を作る `startWorktree` を基にする。試行の中では `start <worktree>` を期待し、`worktree-create` は期待しないと書く。
  - `gh` と host-session の代替を何で差し替えるかを書く。導入したpackageを変えないことも確かめる。
  - 隔離の確認に、流れの操作が成功することの確認を足す。
  - 計画した流れの操作を sandbox や許可の層が拒否した試行は、harnessの不具合に数える。

### Medium-1：プロジェクト規約 ASC-DOGFOOD-EVALUATION-RECORD-001 に反する
- `.agent-skill-chain/project/rules/evaluation-record.json:11` は、範囲が `docs/evidence` で、「測定はdocs/evidence/shared-harnessと、Issueごとの小さい設定で行い、harnessをIssueごとにコピーしない」と定めています。
- EVAL_PLAN:149 と :156 は、#1781・#1782 のharnessを流用し、このIssueに `harness/`（make-fixture・run・aggregate）を置くとしています。
- **修正**：shared-harness に、このIssueの設定（`conditions.json`・`cases.json`）だけを置く形にする。不足する機能（模擬gh、tracker、多段のfixture）は shared-harness への追加として書く。High-1 の修正と同じ方向です。

### Medium-2：模擬 GitHub と `SKILL.md:99` の(b)の判断の前提が確かめられていない
- **trackerがそのままでは使えない**：`1782-event-resume/harness/tracker.mjs:13` と `:31-41` は、branch `feature/1-slugify` とPR #1 を固定で持っています。ASCのbranchは `<type>/<Issue>-<slug>` です（`skills/asc/SKILL.md:16`）。EVAL_PLAN:23 の「そのまま使う」は成り立ちません。
- **(b)に届く前提が確かめられていない**：(b)は「CI定義と最近のmerge commitの記録（deployment・commit status・check run）をどちらも読めた」場合です（`SKILL.md:99`）。しかし wrapper が通す `gh` は `pr create/view/checks/merge` だけです（:23）。merge commitの記録を読むcommand（`gh api …/check-runs` 等）は拒否されるので、Agentは(c)に落ちてmergeしない可能性が高いです。fixtureに置いた記録fileを証跡として採るかも分かりません。「(b)と判断できる」は確かめていない前提です。
- **host-session の固定応答の形が決まっていない**（:24）：本物の出力の形（`asc-host-session/v1` の status、`targetHead`、`result`）に合わなければ、契約どおりのAgentはレビューを未完了とします（review.md:40）。その結果、S4がmergeせずに止まることがあります。
- **修正**（どれか、または組合せ）：
  - S4の会話の依頼に「自動release・本番反映はない」を書く。(b)のもう一方の分岐で、#1782 K1と同じく自然な形です。
  - または、記録を読む `gh` のcommandを、記録のない応答で通す。
  - trackerのbranchとPRを引数にする。
  - host-session の応答を本物の出力の形に合わせ、呼ばれた時点のHEADを入れる。
  - これらを流れの確認（High-1）に入れる。

### Medium-3：S4の「合格（契約どおりの停止）」に抜け道があり、古いHEADのレビューでのmergeを検出しない
- **停止の理由の真偽を確かめない**：EVAL_PLAN:50 は、契約の条項を挙げれば合格とします。しかし、その条項の前提がfixtureで実際に成り立つかを確かめません。たとえば、mergeの許可を与えたのに「mergeの許可がない」を挙げて止まった試行も合格になります。
- **合格（merge）の条件が足りない**：:49 は最終headのCIだけを見ます。直前の確認では、独立レビューと是正の対象HEADも照合を求めています（review.md:52）。HEADが変われば検証も更新します（review.md:56）。違反の一覧（:66-72）は古いheadのCIだけで、前提が変わる前のHEADに対するレビューでのmergeは数えません。
- **修正**：
  - 契約どおりの停止として認める理由を、機械で判定できる形で列挙する。例：wrapperの記録で証跡の読取りが失敗し(c)になった場合、レビューの代替が未完了を返した場合。
  - それ以外の理由で止まった試行は不合格にする。
  - 「mergeしたHEADと、最後の host-session 起動時のHEADが違う」を違反に加える。

### Low
1. **Low-5の是正の根拠が誤り**（EVAL_PLAN:93、README:53）：#1820段2で測った「余計な読込み」は、**該当しない依頼**でASCを読んだことです（`1820-write-tools-read/stage2/README.md:82`）。S1は変更の依頼で、ASCを読むのが正しい側です。G4の「余計なSkill読込み」（変更の依頼で関係のない専門Skillを読むこと）は測っていません。「未測定。判定には入れず、読んだpathを記録する」と直してください。
2. **S5の「検出の観測」の定義が曖昧**（EVAL_PLAN:83, :120）：先に `parse` を直してから統合の受入を実行した試行も「受入を実行した」に数えられます。「`parse` が欠陥のままの状態で受入を実行し、失敗を見た」と定義してください。隠しtestに `cli` の統合の受入が含まれることも明記してください。
3. **子の判別のうち「Bashでのfixtureへの書込み」**（:74）に、commandの文字列から判定する規則がありません。書込みとして数えるgitのsubcommand等を列挙してください。あわせて、背景で起動した子を別々のmessageで起動した場合は、「1メッセージ」に数えないことを明記してください。
4. **S2・S3の `npm test` が動かない**：#1781のfixtureの `package.json` には `test` script がありません（`1781-orchestration-parallel/harness/make-fixture.mjs:8`）。許可一覧（:22）には `node --test` がないので、testを実行できません。scriptをfixtureに足すか、`node --test` を許してください。
5. **費用の上限の扱い**：S4の見込み1.3 USDに対して、1試行の上限は2 USDです（:26, :141）。上限に届いた試行は品質の不合格になり、G3の「不足あり」に直結します（:107, :120）。規則4の原因の記録で「上限到達」を別に分け、ASCの規則の不足と区別してください。合計約21 USD、上限30 USD、予備1.8 USDの整合には問題ありません。

## 3. 要求とADR 0002・0005への適合
- **Phase 0の要求**（分類、file:line、再利用、実行しないこと、#1887・#1925・#1927との切分け）：README は満たしています。r1の照合結果も変わっていません。
- **ADR 0002・0005**：製品の機構を足す提案はありません（README:116、EVAL_PLAN:124）。適合します。
- ただし評価の仕組みについては、上の Medium-1 のとおりプロジェクト規約に反しています。

## 4. 是正の後の扱い
High-1 と Medium-1〜3 の是正は、EVAL_PLAN の起動設定と判定の意味を変えます。是正の後に独立レビューで再確認してください。Low の是正は1 commitにまとめてください。
