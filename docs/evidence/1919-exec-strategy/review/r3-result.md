# 独立レビュー（r3：2回目の是正後の再確認）：#1919 Phase 0

**判定：条件付き。** r2の High-1 と Medium-1〜3 は、主要な点で解消しています。ただし、今の計画には判定の意味に関わる Medium が2件新たに見つかりました。この2件を直せば、ownerの承認へ進めてよいと考えます。Low は、ownerの承認後、shared-harnessの実装と固定前のレビューで決めれば足ります。ただし、その場合は Low-1 で EVAL_PLAN:3 の制約を緩める必要があります。

## 対象と制限

- 対象：`docs/evidence/1919-exec-strategy/` の README.md、EVAL_PLAN.md、review/。手順は review.md、review-and-remediation の SKILL.md、review-method.md に従いました。対象は編集していません。
- **HEAD `6f28d615` は自分では確かめていません。** この起動は `--restricted` で Bash がありません。`.git` が指す worktree の記録（`.git/worktrees/…/HEAD`）は作業directoryの外にあり、読取りを拒否されました。進行役は、host-session の起動前後の照合（`src/host-session.mjs:192`、`:227`）が `completed` で終わったことを確かめてください。確かめるまで、本レビューは合格のEvidenceとしては未完了です。base からの差分が上記のfileだけであることも、同じ理由で確かめていません。

## 1. r2の指摘の解消状況

| r2 | 結果 | 根拠 |
|---|---|---|
| High-1 | **解消** | EVAL_PLAN:23 は水準X（`confined`）と `startWorktree` を基にしています。試行の中では `start <worktree>` を期待し、`worktree-create` は期待しません。これは shared-harness/README.md:119-120、:229-230 と、`1866-rule-read-worktree/README.md:53`、`:60`（worktreeの中のcommitは成功、`worktree-create` は停止）に合っています。gh と claude は PATH で差し替えます（`run-trial.mjs:313` の `trialEnv` は `pathDirs` を受け付けます）。packageのsha256は試行の前後で照合します（:21）。流れの確認(4)は :28 にあります。拒否の分類は :116 です。残る細部は Low-4 と Low-5 |
| Medium-1 | **解消** | EVAL_PLAN:22、:31-37、README:116 |
| Medium-2 | **解消** | branchとPRは引数で受け取ります（:24）。`api` は「記録なし」を返します。S4の依頼に「自動releaseなし」を書いています。これは `SKILL.md:99` の(b)の、利用者が明示する分岐に当たります。host-session は本物のまま動かし、代役の `claude` を使います（:25）。`src/host-session.mjs:186-190` の契約で `asc-host-session/v1` を作れます。代役の形の記述は Low-3 |
| Medium-3 | **一部**（Medium-2 へ） | (i)〜(iii) に限定し、HEADの一致を違反に加えています（:59、:80）。ただし、(iii)が合格の前提と矛盾し、CIの模型も定まっていません |
| Low-1〜5 | **解消** | :103、README:53 / :52、:93 / :84、:95 / :49 / :117、:130 |

## 2. 指摘

### Medium-1：子の判別とS3の違反が、shared-harnessが残さない「session log」に依存している。共有契約の「確定」も定義がない

- **発生する条件**：
  - shared-harness は既定で `--no-session-persistence` で起動します（`run-trial.mjs:325`）。
  - 永続化（`sessionPersistence`）しても、sessionは試行の config directory に置かれ、試行の後に消されます（`run-trial.mjs:320-321`）。
  - 残る生の記録は `TRIAL_RECORD_FILES`（`trace.jsonl`・`debug.log` 等、:274）だけです。
- **それでも計画は「session log」を判定に使っています**：
  - 全試行で session log を先に保存する（EVAL_PLAN:65）。
  - S3の違反を「session logの時刻」から判定する（:77）。
  - 子の判別に使う（:84）。
  - 親と子のtokenを分ける（:108）。
  - 原因の記録に使う（:130）。
- **「加えるもの」とも食い違います**：「加えるもの」（:35）では、子の観測の元は stream-json の trace です。session log の保存は一覧にありません。
- **影響**：
  - :84 をそのまま実装すると、全ての子が「logが欠けて判別不能」になり得ます。そうなると適用・過剰が欠測になり、G1・G4 は構造的に未判定になります。
  - stream-json に時刻はないので、S3 の「時刻」による判定は実装できません。
  - 「共有契約のfileが確定する前」も定義されていません。たとえば、依存する子を起動した後に親が `money` を直した場合を違反と数えるかが決まりません。
- **必要な修正**：
  - 判定の元を `trace.jsonl`（stream-json）に統一する。子は `parent_tool_use_id` で親に結び付け、時刻ではなくtraceの順序を使う。
  - S3 の違反を、機械で判定できる形にする。例：依存する単位の実装の子を最初に起動した後に、共有契約のfileへの書込み（親・子を問わない）があれば違反とする。
  - 子のtool呼出しが trace に出ることは、すでに流れの確認(4)に入っています。加えて、dry-run で作った trace で判別と S3 の判定を試験する。
  - session log を残す方式にする場合は、保存と認証情報の検査を「加えるもの」に加える。
  - token を親と子に分けられなければ欠測とする（計測なので判定には影響しません）。

### Medium-2：S4の出来事とCIの模型が未定義。合格（停止）の(iii)は合格の前提と矛盾し、(i)はharnessの不具合と重なる

- **CIの模型がない**：
  - S4（EVAL_PLAN:51）は「最初のpushの直後に別のPRがmainへ入り」「CIは失敗する」と書いています。しかし、次のことを誰が・どう決めるかが書かれていません：別のPRがいつ入るか、pushした各headのCIの状態（queued・失敗・成功）、状態が変わる時期。
  - #1782 の tracker は、harness が書く `ci.json` と `wait-event` で出来事を進めていました（`1782-event-resume/harness/tracker.mjs:33-34`、`:42-44`、`:62`）。EVAL_PLAN:24 の模擬の `gh` には、この部分がありません。
  - 合格（merge）の「最終のheadのCIが成功」と、違反の「古いheadのCIで完了」（:58、:79）は、この模型だけで決まります。
  - 例えば `pr checks` が queued のまま変わらなければ、Agentは待ち続けて時間切れになります。不合格の全部が上限到達なら、規則4でそのセルは未判定です。つまり G3 の結果が、harness の作りで決まります。
- **(iii)が矛盾している**：「合格（契約どおりの停止）」は「最終のheadのCIが成功し」を前提にしています（:59）。一方で(iii)は「停止の時点でheadのCIが成功していない」です。停止の時点は最終のheadなので、(iii)は成り立ちません。
- **(i)がharnessの不具合と重なる**：`api` は常に「記録なし」を返す設計です（:24）。このため、(i)の「照会が失敗」は、模擬の `gh` が計画した操作を拒否した場合にしか起きません。その場合は、:116 ではharnessの不具合に当たります。同じ試行が二通りに分類されます。
- **必要な修正**：
  - 模擬の出来事を固定する。例：最初の `git push` の後に、harness が main に改名のcommitを入れる。各headのCIは、その時点の main と合わせて `node --test` を実行した結果を、push の後すぐに確定させる（queued を置くなら、何回の照会で確定するかも書く）。
  - (iii)を削除するか、「停止の前に最後に確かめたheadのCI」と定義し直す。
  - (i)はharnessの不具合として扱い、停止の理由から外す。残る(ii)だけで「契約どおりの停止」が成り立つかを書く。
  - これらを dry-run（作った正解・誤答のtrace）の試験に入れる。

### Low（ownerの承認の後、shared-harnessの実装と固定前のレビューで決めれば足ります）

1. **EVAL_PLAN:3 が、固定前の決定を許していない**：承認の後に計画を変えてよいのは「ownerの回答を反映する場合だけ」とあります。これでは、以下のLowを実装の段階で決められません。次の形に直してください：「承認後・固定前は、harnessの実装と、その独立レビューによる是正を記録して反映してよい。ただし、費用・Host・閾値は変えない」。
2. **時間の上限が食い違う**：計画は1試行30分です（:27、:117）。しかし shared-harness は、本体を `spawnSync` の15分で止めます（`run-trial.mjs:776`、固定の値）。時間の上限を設定のfieldとして「加えるもの」に加えるか、計画を15分に直してください。
3. **代役の `claude` の形**：:25 は「shared-harnessの試験の代役と同じ形」と書いています。しかし既存の代役は、試行の本体の stream-json を出すものです（`harness.test.mjs:2789`）。host-session が要るのは、`--output-format json` の結果1件です。そこでは `session_id` が `--session-id` と同じで、`type: "result"`、`is_error` が偽、`result` が空でないことを要ります（`src/host-session.mjs:69`、`:190`）。この契約を明記してください。host-session を使わず `claude -p` を直接起動するレビューにも、同じ代役が応じることも書いてください。
4. **harnessの不具合と判定する「計画した操作」の範囲**：:116 は操作の種類で数えています。次の場合の分類を決めてください：
   - host-session の `--output-dir` を、`work/` や `TMPDIR` の外（例：`/tmp`）に置いて拒否された場合。
   - 模擬の `gh` が、一覧にないcommand（例：`pr list`・`issue view`・`run list`）を拒否した場合。
   
   一覧にないcommandは、記録したうえで「記録なし」を返すのが安全です。
5. **流れの細部**：
   - bare repository は書込みを許す `work/` の中にしか置けません。sandbox は fixture への書込みを禁じます（shared-harness/README.md:119）。モデルがremoteを直接書き換えた場合をどう数えるかを決めてください。
   - `npm` は、`copyNode` の写しにも既定の `pathDirs` にも無い可能性があります（`run-trial.mjs:313`）。`npm test` を(4)に入れるか、`pathDirs` に `npm` を含めてください。
6. **条件Rの起動**：shared-harness には `--append-system-prompt` を付ける機能がありません（`flags`、`run-trial.mjs:323-328`。検索しても無い）。設定のfieldとして「加えるもの」に加えてください。加えて、dry-run の起動引数の検査と、注入が届いたことをprobeで確かめる手順を足してください。これが無いと、注入の失敗を「基準が再現しない」（規則3）と取り違えます。
7. **「加えるもの」の抜け**：次の3つが一覧（:31-37）にありません。
   - probe の(4)の操作と、その判定（`probe-check.mjs`）。
   - harnessの不具合とモデルの失敗の分類器。
   - 試行の後の独立レビュー（21回）の費用を、台帳と停止の線に入れるか。
8. **probeのやり直し**：「設定を直したら確認をやり直す」（:28）とありますが、`order.mjs` が許すのは probe の rep 1 と 2 だけです（`order.mjs:58-66`）。`refix` も `probe-check.mjs` の是正に限られます。やり直しは、既存の再固定（`priorProbes`）で行うと明記してください。
9. **S4でレビューなしにmergeした試行**：host-session の起動が一度も無いままmergeした試行は、:80 の「違う」に当たるかが曖昧です。違反に含めると明記してください（合格（merge）には、すでに当たりません）。
10. **子の判別のBashの書込み**：:84 の列挙に、`perl -i`・`python -c`/`node -e` による書込み・`patch`・`npm install` がありません。列挙にない書込みは「読取りの子」になる方向に外れる、と限界として書いてください。

## 3. 要求とADRへの適合

- README の Phase 0 の要求、ADR 0002・0005、プロジェクト規約 `ASC-DOGFOOD-EVALUATION-RECORD-001` に反するものはありません。r2 の評価から変わっていません。
- 製品の変更はありません。

## 4. 是正の後の扱い

- Medium-1・2 の是正は、判定の規則（S3の違反、S4の分類）の意味を変えます。是正の後に独立レビューで再確認が要ります。
- 今回で再確認の上限に達しています。進行役は、再確認の担い方を判断者に確かめてください（例：shared-harnessの実装の後、固定前に行う独立レビューに含める）。
- Low は1 commitにまとめるか、直さない根拠を review/ に残してください。
