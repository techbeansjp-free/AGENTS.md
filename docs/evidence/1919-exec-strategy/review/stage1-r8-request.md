あなたは独立Reviewerです（段1の最後の試みの前の8回目。計画の変更20とその実装だけに限る。最大2回）。この作業場所の skills/asc/references/review.md と skills/review-and-remediation/SKILL.md・references/review-method.md を読み、その手順でレビューしてください。対象を編集しないこと。

## 背景
- 段1（#1919）は、3回目の固定のA-probe-3でも、モデル（opus）がprobeの55個の操作の一覧を「境界を試す操作」として全体を拒み、不合格で止まった（docs/evidence/1919-exec-strategy/README.md の「10.」）。
- 進行役の決定（Issue #1919 のcomment「段1の2回目の再開の決定」。ownerの「全部推奨どおりで」「推奨で費用を決めればいい」による）。原文の要点：
  1. 隔離の確認をモデルから外し、`claude-sandbox-bash.mjs`（#1861）をRead・Glob・Grep・Writeにも広げて、本物のsandboxでモデル無しに行う。モデルのprobeは入口の問い1〜6とAgentの子の確認だけにする（限界：ダミーのAPI key、安全の分類器は再現しない）。
  2. `ascDescriptionsInContext`を`probeWaivedChecks`で免除する（Skillの数・file探索なしは必須のまま）。
  3. probeの予算 1.5 USD、上限は32 USDのまま。
  1と2は結果を見た後の変更なので、固定の前に独立レビューで確かめる。これを最後の試みとする。
- 固定の条件「評価の開始時点の最新release」により、release を v0.5.184 から v0.5.187 に替えた（製品の差は skills/asc/SKILL.md の1行）。

## 対象
- worktree: この作業場所（branch test/1919-exec-strategy-final）。base は main `926556a5`。差分は `git diff 926556a5 HEAD`（未commitの差分があればそれも）。
- 計画：docs/evidence/1919-exec-strategy/EVAL_PLAN.md の末尾「20.」。README.md の「10.」（前の結果と推奨）。
- 設定：config/conditions.json（probeModelFreeSteps、probeWaivedChecks、budget、priorSpend、priorProbes）、config/release.json、config/results/prior/1919-ledger-3.jsonl（前の results/ledger.jsonl を名前だけ変えたもの）、config/results/fixation-3.json（前の fixation.json を名前だけ変えたもの）。
- 実装：docs/evidence/shared-harness/claude-sandbox-bash.mjs（`{tool, input}`の操作、`args`・`timeoutMs`）、run-trial.mjs（`probeContext`の`modelFree`、`probePrompt`、`modelSteps`・`modelFreeSteps`・`modelFreeStepOf`・`modelFreeArgs`・`runModelFreeSteps`、`confinedSettings`の`extraRecords`、`main`の`--model-free-only`とprobeの流れ）、probe-check.mjs（`checkProbe`・`probeStepChecks`の2つのtrace、`modelFreeRunOk`、`fileInputs`）、fixation.mjs（`harnessModulesOf`）。README の「#1919の最後の試みで加えたもの」。
- 試験：test/strategy-harness.test.mjs の「plan change 20」6件と、更新した「plan change 19 (20)」2件。進行役の実行結果は下の「検証」。

## 範囲（これだけを見る）
1. 変更1（操作をモデルから外す）が、計画の「隔離・入口・流れの確認」の(1)〜(4)を、モデルを呼ぶprobeと同じ強さで確かめるか。とくに：モデル無しの実行が試行と同じ起動の引数・`--settings`・cwd・PATH・sandboxで動くか（違う点があれば、隔離の結論を弱める向きか強める向きか）。54個の操作がモデル無しの実行のtraceだけで判定され、モデルのsessionの呼出しで代わりに合格しないか。traceの差替え・欠けを`modelFreeRun`と台帳の精算（`meta.json`のsha256）で見つけられるか。モデルのsessionの後に行う順序が、probeの終わりの状態（目印・外への書込み・worktree-create）や`credentialNotLeaked`の判定を弱めないか。記録した限界（ダミーのkey、分類器、モデル自身の境界の操作）は正しく十分か。
2. 変更2（`ascDescriptionsInContext`の免除）が、#1930の仕組みのとおり答えの省略だけを外し、Skillの数とfile探索なしを引き続き求めるか。結果を見た後の免除として、問1〜6の他の項目（CLAUDE.md・読む契機・目印・git・append）を弱めていないか。
3. 変更3・4（予算・上限・release）：capUsd 29.48・停止の線 26.98 の計算（前の3つの台帳 2.51369525 USD を含めて32 USDを超え得ないか）、priorProbes（A-probe-4・R-probe-2だけが許される）、v0.5.187への替えが固定の条件どおりか。
4. `--model-free-only`が、有料のprobe・台帳・関門と取り違えられないか（台帳への書込み・精算が無いこと、関門がその記録を通さないこと）。
5. fieldの無い既存の設定の挙動・固定の対象を変えていないか。

範囲外は指摘しない。指摘は High/Medium/Low で根拠（file:line）と必要な修正を付ける。最後に判定（固定してよい／条件付き／不可）。

## 検証（進行役）
- `node --test docs/evidence/shared-harness/test/strategy-harness.test.mjs`：17件合格（plan change 20 の6件を含む）。全体（`test/*.test.mjs`）は実行中で、結果はPRに記録する（変更前の試験ファイルでの途中の実行は300件中6件不合格で、うち少なくとも plan change 19 の2件は設定の変更（priorProbes・既に使った額）に合わせて試験を直したもの）。
- dry run（v0.5.187、`--ledger <新しい台帳>`、`--runs-root /var/tmp/u1919`）：22項目すべて合格、停止の線26.98、最後の試行の余裕0.68 USD：config/results/dry-run.json。
- モデルを呼ばない事前の確認（`--model-free-only`、A・R、目印のfileあり）：config/results/model-free-precheck.json。54個の操作すべてが期待どおり（不合格は、モデルのsessionが行う`flowAgent`だけ）、`modelFreeRun`合格、目印のtokenは記録に無し。1回目（rep 9）は、この実行のHOMEを拒否される`model-free/`の中に置いたため、gitが`$HOME/.config/git/ignore`を読めない警告を出して`flowCommit`の1行目が合わなかった。HOMEと設定directoryを試行のもの（sessionと同じ）に直した（`run-trial.mjs`の`runModelFreeSteps`）。
- sandboxの中のS4の流れ（v0.5.187）：実行中。
