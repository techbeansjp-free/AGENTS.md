<!-- host-session claude opus, session 3e22e3bb-d09b-40bb-a201-2c45d90900a4, target 3fa23bdb, 1.0295 USD. 是正は fc32e295 -->

# #1890 層3の判断者の変更（7256a192..3fa23bdb）の独立レビュー

**前提と限界**
- 使えた道具はRead・Glob・Grepだけです。Bashが無いので、`git diff`・`git show fe6a8d61`・試験の実行・sha256の照合はできていません。
- HEADは、会話の始めのgit status（`3fa23bdb`、変更なし）で確かめました。`.git/worktrees/…/HEAD`はworktreeの外にあり、読めませんでした。
- 差分の前の版とは比べていません。現在のfileを、指定された範囲で読みました。
- 読んだ規約：`AGENTS.md`、`CLAUDE.md`、`skills/asc/references/review.md`。

## 指摘

### Medium-1：上限の応答で止まった呼出しが、再開の後に「欠け」として残る
- **場所**：`layer3/deliberate.mjs:139-140,149-151`、`shared-harness/pair-judge.mjs:190-191,197-199`（1回目の判断）
- **根拠**：
  - 上限の応答（usage limit）が出ると、`choice: null`の記録を書いてからexit 5で止まります。
  - 再開すると、`done.some(...)`がその記録を「済み」とみなして飛ばします。そのため、その組・判断者は二度と呼ばれません。
  - その結果、協議の組は`answersOf`で`missing`になり、規則0の埋め方の対象になります。結論が未判定に倒れ得ます。
  - 1回目の判断で同じことが起きた場合、`deliberate.mjs:135`の確認は通ります。claudeのerrorでも`answer`は文字列だからです。そして相手に「無効（回答なし）」と示されます。
  - 共通の規則5（`decision-criteria.md:70`）は「止めて報告し、再開は進行役が決める」です。環境の停止を判断者の無効として固定する規則ではありません。CodexはChatGPTの契約の内なので、上限に当たる見込みは低くありません。
- **直し方**：
  - 上限の応答の記録は出力に書かず、別のlogに書く。または、再開のときに`error`が上限の応答に当たる記録を「済み」に数えない。
  - 計画の変更の「欠け」の定義（`plan-change-layer3.md:16`）に、「上限の応答は欠けにしない」と書き足す。

### Medium-2：層3で使う道具のsha256を、実行の前に固定していない
- **場所**：`config/decision-criteria.md:93-100`（`pair-judge.mjs` `b468ad70…`）、`plan-change-layer3.md:19`、`README.md:107`
- **根拠**：
  - 固定の規則は「各段階の前に`shasum -a 256`で照合する」です。
  - 層3は、変更した`pair-judge.mjs`と、新しく足した`deliberate.mjs`で実行します。しかし、計画の変更にも`README.md`にも、新しいsha256がありません。
  - 前の注釈だけの変更では、`README.md:106`に旧→新のsha256を記録しています。今回は、実行の前に道具を拘束できていません。
- **直し方**：`plan-change-layer3.md`に次の3つのsha256を書き、実行の前にcommitする。層3の各段階の前に、これと照合すると明記する。
  - `pair-judge.mjs`
  - `deliberate.mjs`
  - `guard.mjs`・`config.mjs`（`deliberate.mjs`がimportするもの）

### Medium-3：`deliberate.mjs decide`と`run`の拒否に試験が無い
- **場所**：`layer3/layer3.test.mjs:52-82`
- **根拠**：
  - 試験は次の純粋な関数だけです：`reasonOf`、`outcomeOf`、`deliberationPrompt`、`answersOf`、`judgeOf`。
  - 結論を出す経路（`deliberate.mjs:92-102`）を試していません。この経路の中身は次の5つです。
    - symlinkでresultsの写しを作る
    - 既存の`owner-answers.json`を除いて、判断者の答えに置き換える
    - `--out`の絶対path化
    - 終了codeを返す
    - 一時directoryを消す
  - `run`の拒否も試していません：designationが無いとき、1回目の答えが無いとき、`ASC_EVAL_ALLOW_PAID`が無いとき。
  - `review.md`の「テストを足すとき」の問いで言えば、守るべき機能（固定の`decide.mjs`へ正しい入力を渡すこと）に試験がありません。
- **直し方**：合成のresultsを使う試験を足す。`decide.test.mjs`の仕組みを流用し、`owner-answers.json`が置き換わること、`skip`がsameとして数えられること、`decide.mjs`の失敗が0以外の終了codeになることを確かめる。`--record-answer`の記録に`answer`と`fableDesignation`が残ることの試験も足す。

### Low-1：協議の記録の`pairsSha256`を照合していない
- **場所**：`deliberate.mjs:109-111`
- **根拠**：1回目の記録は照合していますが、`--delib`の記録は照合していません。`decide`も、答えのfileの`pairsSha256`を`layer3-commit.json`と照合しません。
- **直し方**：`answers`のmodeで協議の記録も同じように照合する。`decide`のmodeで、答えの`pairsSha256`と`layer3-commit.json`の一致を確かめる。

### Low-2：1回目の記録が手順どおりかを確かめていない
- **場所**：`deliberate.mjs:133-136`
- **根拠**：次の3点を確かめていません。どれも手順の要求です。
  - `swapped === (rep === 2)`（左右の入れ替え）
  - Fableの記録に`fableDesignation`があり、modelが`claude-fable-5-2`であること
  - Codexの`cliVersion`と`resolvedModel`が、層2の校正と同じであること
- **直し方**：`decide.mjs`の`layer2From`と同じ照合を足す。

### Low-3：協議の向きが1つだけ
- **場所**：`deliberate.mjs:47-58`
- **根拠**：協議の文は1回目の向きでしか示しません。協議の判断に位置の偏りがあっても打ち消せません。要求3は協議1回なので、要求とは一致しています。ただ、計画の「限界」に書かれていません。
- 2回目の理由のA・Bの注記は正しいです。`unswap`の後の`choice`と、`answer`の生の向きの関係とも合っています。
- 相手の名前は伏せられていることを、試験で確かめています（`layer3.test.mjs:70`）。
- **直し方**：限界の節に1行足す。

### Low-4：層2の枝の「確かめられた害」が独立でなくなる
- **場所**：`plan-change-layer3.md:18`
- **根拠**：
  - Codexは層2の評価者で、層3の判断者でもあります。そのため、`withLayer2Branch`の「確かめられた害」（層2の警報＋層3でBを選んだ組）は、独立した確かめになりません。
  - `useBranch: false`なので、報告する結論には効きません。ただ、`withLayer2Branch`の読み方の限界として書かれていません。
  - ownerの`useBranch`の回答は、ownerが層3を判断する前提で出したものです。その前提が変わったことにも触れていません（推測：ownerに確かめる価値があります）。
- **直し方**：この2点を限界の節に足す。

### Low-5：作業者が結論の値を見たかどうかを書いていない
- **場所**：`plan-change-layer3.md:23`
- **根拠**：
  - 「`decide.mjs`を一度実行した。結論の値はどこにも記録していない」とあります。
  - `decide.mjs`は結論を標準出力に出します（`decide.mjs:265`）。作業者がそれを見たかどうかが書かれていません。
  - 協議の文は機械的に作るので、影響は限られます。しかし、事実の記録としては足りません。
- **直し方**：見たか・見ていないかを明記する。

### Low-6：「まだ実行していない」とprobeの「済み」が食い違う
- **場所**：`README.md:22`
- **根拠**：「この手順はまだ実行していない」とありますが、Fableのprobeは実行済みです（`README.md:89`、`plan-change-layer3.md:33`の「済み」）。
- **直し方**：「probeの他は未実行」と直す。

### Low-7：協議の費用の上限の確かめ方が粗い
- **場所**：`deliberate.mjs:141-142`
- **根拠**：
  - 上限は呼ぶ前にだけ確かめるので、最大で1呼出し分（約0.11 USD）超え得ます。
  - 38 USDの停止の線の確かめは手作業です。
  - 計画には「各段階の前に確かめる」とあるので、計画とは一致しています。
- **直し方**：計画に「1呼出し分を超え得る」と書く。または、`--cap-usd`から見込みの1回分を引いた値で止める。

## 確かめた点（問題なし）

**a. 手順**
- 2回目の左右の入れ替え：`--swap-even-reps`を使い、記録は組のfileの向きに直してあります。
- 協議は1回です。
- 組の答え：一致すればその側、両方sameならsame、違えば`skip`です。`blind-pairs.mjs`の`unblind`が`skip`をsameに直し、規則4の「判断しない」と同じに扱われます。
- 片方が無効なら`missing`になり、規則0の埋め方で扱われます。計画どおりです。
- 判断者が見るのは組のfileだけで、条件名は渡りません。

**b. `decide`**
- 固定の`decide.mjs`は変えていません。
- 写しには`owner-answers.json`を除いてsymlinkを張り、判断者の答えをcopyしています。
- `--out`は絶対pathにしています。
- `status ?? 1`で終了codeを返し、`finally`で一時directoryを消しています。
- `answersOf`の集計（`revised`、`counts`）にも誤りは見つかりませんでした。

**c. `pair-judge.mjs`**
- Fableは`claudeCommand`が呼ぶ前に拒否します（`:105-108`と、`main`の`:185`）。試験は`text.test.mjs:114-118,227-240`です。
- 許すFableは`claude-fable-5-2`だけです。
- 既定の動作は変わりません：`CLAUDE_MODELS`は変えておらず、`answer`は`--record-answer`のときだけ残ります。
- 記録には`fableDesignation`が残ります（`:196`）。

**d. 計画の変更の記録**
- ownerの原文、決定1の前に起きたこと、費用の表、上限の変更（comment 7264980098）の引用が書かれています。
- 費用の数字は、累計25.0246 USDと残り12.98 USD（38 − 25.0246）で合っています。
- `decision-criteria.md`の費用の行（35・32 USD）は書き換えていません。
- 1890の配下に`owner-answers.json`と`answers/owner`はありません。
- 確かめられなかったこと：
  - 外したcommitの中身
  - `fixation.json`のsha256の一致（Bashが無いため）
  - commentの実在（外部へ照会していないため）

**e. merge**
- `shared-harness/README.md`には、#1890の節（`:335-342`）と#1874の再開の節（`:344-354`）が両方あります。
- `docs/evidence`の配下に衝突の印はありません。
- 他のfileで両側の変更が残っているかは、`git show`ができないので確かめていません。

**判定：条件付き**。Medium-1〜3を直してから層3を実行し、直したものを独立レビューで確かめることが条件です。
