<!-- host-session claude（opus）、対象 56122b3a、2026-11-30。応答の全文 -->

# 独立レビュー：#1891 層3の実行の変更（commit 56122b3a）

**前提と限界**：このsessionで使えたのはRead・Grep・Globだけで、git・shasum・nodeは実行できませんでした。そのため次の3点は確かめていません。
- HEADが56122b3aであること（`.git`の先の`HEAD`は、`--restricted`の制限で読めませんでした）
- `layer3-refix`のsha256が実際のfileと合うこと
- 試験が通ること

これらは進行役の側で確かめてください。以下は、worktreeの`deliberate.mjs`・`plan-change-layer3.md`・`eval-l3.json`・`run-eval.mjs`を読んだ結果です。file・設定は変更していません。

## High

**H-1 協議のcwdの道の名前に、組のID（条件名と回の番号）が入り、評価者に届く**
- 根拠：`tools/deliberate.mjs:176`の`dir = path.join(out, ev, it.id.replace(...))`で、cwdは`.../codex/L3_g1_K-r1_B-r2/work`になります（`:180`、`:195`）。Claude Codeの`-p`はsystem promptに作業directoryを示します。Codexも`-C`のcwdをenvironment contextに入れます。そのため両方の評価者が「K-r1」「B-r2」とケース名を見られます。
- 影響：A/BとK/Bの対応までは道の名前から分かりません。しかし計画の`plan-change-layer3.md:59`「判断者は匿名の束だけを見る」と、道具の冒頭の`:11`「No condition name reaches an evaluator」に反します。1回目の束の道（`round<r>/<packet>`）は匿名なので、協議だけで起きる新しい漏れです。
- 是正：協議のdirを1回目の束のID（`r1[0]`）で名付けます。試験に「promptとcwdに`K-r|B-r|L3:|g[1-4]`を含まない」の確認を足します。

## Medium

**M-1 使用の上限の検出が、Fableの生の出力の全体（画像のbase64を含む）を対象にしていて、誤検出し得る**
- 根拠：1回目は`:51`・`:74`で全attemptのstdoutとstderrを照合し、協議は`:205`でstdoutの全体を照合します。正規表現`:43`の`quota`は5文字だけです。stream-jsonはRead道具の結果（PNGのbase64）を含むはずです（推測、記録では確かめていません）。大文字小文字を区別しないので、1位置で当たる確率は約(2/64)^5≈3×10⁻⁸です。数MBの出力なら、1呼出しあたり数%の確率で当たり得ます。
- 影響：本当に無効な答え（images-not-read等）が「環境の応答」と扱われます。記録は消され（`:74`の`rmSync`）、終了code 5で止まり、再開すると呼び直されます。固定した`--retries 1`を超えて、無効な答えにやり直しの機会を与えることになり、欠けの数が偏ります。
- 是正：照合する範囲を、Fableはresult eventの`result`（`is_error`のとき）とstderr、Codexは`error`・`turn.failed`のeventとstderrに限ります。試験に、base64に似た長い文字列とBRIEF.mdのRead結果を含む無効な出力で止まらない場合を足します。

**M-2 1回目の予算の止め方が上限を守らない。計画の「30.18 USD以下」は保証されない**
- 根拠：`:70`の条件は`spent + (n−1)×0.8 < cap`です。一方、自分の呼出しの予算は`runEvaluator`の`min(0.8, cap − spent)`です（他のworkerの実行中の分を引きません）。さらに`--retries 1`の2回目の試行は、`runEvaluator`の開始時に読んだ台帳と自分の追記だけで残額を数えます（他のworkerの支出を読み直しません）。
- 最悪の場合（n=3）：S≈23.39で3 workerが同時に条件を通ると、各workerが最大2試行×0.8 USDを使い、合計は約28.2 USDになります。`--max-budget-usd`の超過は含めていません。全体では33.4 USDで35 USDの内ですが、`plan-change-layer3.md:70`の「30.18 USD以下」は事実として成り立ちません。上限を超えると、協議のFableの呼出しは`:188`ですべて止まり、それらの組は判断しないになります。
- 是正：条件を`spent + n×(1+retries)×0.8 ≥ cap`に改めるか、計画の文を「最悪の超過は約X USD」と正しい上限に直します。独立レビューの費用を35 USDに含めるかどうかも明記してください（`:70`は「別に報告」とだけ書いています）。

**M-3 認証の失敗・空のHOMEでの起動の失敗では止まらず、72束が「欠け」として記録され得る**
- 根拠：`usageLimitedText`は認証の誤り（token切れ・無効、`Credit balance is too low`等）に当たりません。result eventの無い失敗は`chargedUsd = budgetUsd`（0.8 USD）として台帳に数えられ、`status.json`も書かれます。再開はその束を飛ばします（`:67`）。
- 影響：tokenが合わないと約30回で25 USDの上限に「見かけの支出」で達し、Fableの1回目がほぼすべて欠けとして固定されます。計画の層3の手順の表には、実行前の確認の呼出し（上の節の「最初の確認」に当たるもの）もありません。
- 是正：round1の前に、同じ`fableEnv`と`fableArgs`で確認の呼出しを1回行う手順を計画に足します。あわせて「exitが0でない・result eventが無い」ことが続けて起きたら止める（記録を書かない）判定を足してください。

**M-4 盲検の要約は「commitの後に答えが変わらない」ことを示しきれない**
- 根拠：協議（`run`）は対応表を読んで動き、最後の両方の指定での実行は`result.json`（K/Bの名前を含む）を要約のcommitの前に書きます（`plan-change-layer3.md:71-72`）。要約（`:237-256`）は最後のattemptのstdoutのsha256だけを持ち、台帳の行の数・sha256を持ちません。
- 影響：誰かが`status.json`を消して呼び直しても、要約からは見えません。
- 是正：要約に、両方の台帳（`runs/ledger.jsonl`・`out/ledger.jsonl`）のsha256と呼出しの行の数、全attemptのstdoutのsha256を入れます。結果を書く両方の指定での実行は、要約のcommitの後に行う順にしてください（部分の実行は結果を書かないので、この順で動きます）。

## Low

- **L-1** 予算で止めた協議の`status.json`（`:188`）に`packet`がありません。そのため要約（`:252`）では`delib["undefined"]`に混ざります。`packet: r1[0]`を足してください。
- **L-2** `verdictOf`は、1回が同等でもう1回がKの場合を同等にします（`:94`）。計画の表（`plan-change-layer3.md:21`）はこの場合を書いていません。規則は変えずに、文に明記してください。
- **L-3** 並列のworkerが同じ`--fable-home`（`CLAUDE_CONFIG_DIR`）を共有します。同時に起動したClaude CLIが`.claude.json`を書き合うと壊れることが知られています（推測、この環境では確かめていません）。また`fableEnv`は「空」であることを確かめていません（`:46-50`）。workerごとの下位directoryにし、最初に空であることを確かめてください。
- **L-4** 「空のHOMEで#1835の限界を除く」（`:67`）は確かめていない主張です。「除くことを狙う（未確認）」と書くか、init eventで読み込まれたmemoryが無いことを記録してください。
- **L-5** 協議は`spawn`の`status`・`error`（timeout）を見ていません（`:195`）。Codexがtimeoutで止められても、`agent_message`が出ていれば有効と扱われ得ます。
- **L-6** `run`は`--cap-usd`が`cfg.budget.capUsd`以下であることを確かめていません（`:149`）。
- **L-7** 要約の`keySha256`は`JSON.stringify(key)`のsha256で、表のfileのbytesのsha256とは別の値です（`:255`）。fileのbytesのsha256に揃えてください。
- **L-8** 固定の表にClaude CLIの版がありません（Codexの版はあります）。束の道（scratch）は「1891」と「graphic-eval」を含み、層2と同じ既存の限界です。これも限界の節に書いてください。
- **L-9** 試験はround1の予算の停止とFableのprocess.envの置き換え（`:59-63`。dry-runでは通らない道）を確かめていません。
- **L-10** 資格情報の扱いは問題ありません。tokenは`fableEnv`の中でだけ読まれ、argv.json・台帳・誤りの文には出ません。Fableの道具はRead・Glob・Grepだけでcwdの内に限られ、envを読めません。

## 観点ごとのまとめ

| 観点 | 結果 |
| --- | --- |
| 1 盲検 | H-1（協議のcwd）とM-4（要約の効力）。1回目の束は匿名 |
| 2 規則・協議・並列 | `roundChoice`・`finalOf`・AB変換は計画の表のとおり（L-2を除く）。予算の止め方はM-2。status.jsonはworkerごとに束が分かれていて競合しない |
| 3 使用の上限・隔離 | M-1（誤検出）、M-3（見逃し）、L-3 |
| 4 計画の記述 | 費用の「以下」（M-2）、L-4 |
| 5 固定 | 対応表`key.json`が画面のPNGのsha256を持つ（`make-packets.mjs:60`）ので、束の画像は表で間接に固定される。抜けはL-8だけ |

## 判定：条件付き

次をすべて満たしてから層3を実行してください。
1. H-1を直す（協議のdirを1回目の束のIDで名付け、その試験を足す）。
2. M-1〜M-4を直す：使用の上限の検出範囲を狭める、予算の条件か計画の文を直す、確認の呼出しと連続失敗での停止を足す、要約に台帳のsha256を入れる。
3. `layer3-refix`のsha256を直した後の値に更新し、短い再レビューを受ける。
4. HEADと表のsha256を、git・shasumで照合する。

Lの指摘は記録に残せば、実行の前に直さなくてもかまいません。
