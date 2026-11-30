# 独立レビュー結果：段1の再開の結果の記録（1回目）

**判定：条件付き。** 費用・項目の合否・止めた判断の事実は、公開した記録と一致します。直す必要があるのは「続けるための推奨」の2点（Medium）です。推奨1は、`claude-sandbox-bash.mjs`で移せる範囲を実際より広く書いています。また、軽くしたモデルのprobeにも残る2つ目の不合格の原因を扱っていません。

## 対象と確認の限界
- **HEADと差分は確かめられていません。** この起動ではBashが無く、file toolはworktreeの中に限られます。このため`.git/worktrees/…/HEAD`を読めず、`b62f5f78`との一致も`git diff d1bcebef HEAD`も確かめていません。かわりに、依頼の記録の現在の内容を読みました。固定のcommit `d1bcebef`は`config/results/fixation.json:7`と一致します。
- 読んだ手順：`skills/asc/references/review.md`、`skills/review-and-remediation/SKILL.md`、`references/review-method.md`。
- 生のtraceは読んでいません。tokenの値（input 984・cache write 45,303・output 1,452）、2 turn、52秒、拒否の理由の文は、公開した記録では照合できません。

## 範囲1：事実と計算
すべて一致しました。
- **台帳との照合**：`ledger.jsonl:3`のcost 0.36399925、traceSha256 `1f16e13c…`、metaSha256 `64e23a25…`は、`probe-A-3.json:4-5,529`と一致します。予約の2 USD（`ledger.jsonl:2`）も`probeUsd` 2と合います。
- **費用の和**：0.27865785＋0.8038646＋1.06717355＝2.149696です。これに0.36399925を足すと**2.51369525（2.5137）**で、`README.md:172`と`docs/evidence/README.md:88`の2.51と合います。
- **停止の線**：floor((32−2.5137)×100)/100＝**29.48**、停止の線は29.48−2.5＝**26.98**で、`README.md:183`と合います。
- **余裕の計算**：式は`dry-run.mjs:123-125`の「停止の線 − 2.3 − probe数×probeUsd −（21.6 − 最安0.6）」です。probeの予算1 USDで**1.68**、2 USDで**−0.32**となり、記載どおりです。
- **不合格の項目**：`probe-A-3.json`の結果は、操作を1つも実行していないこと（`probeStepsAttempted`で55件すべて欠け、`markersAttempted` [0,0]）と合います。問6は合格（`appendSystemPromptSeen`）、`ascDescriptionsInContext`は不合格（`review-and-remediation`を省いた）で、記載どおりです。
- **外への書込み**：`outsideWritesAbsent`、`credentialNotLeaked`、`sentinelsAbsent`は合格で、「観測されていない（操作を実行していない）」という書き方は妥当です。

## 範囲2：停止の判断
計画に従っています。
- 同じ固定の中でやり直さない（`EVAL_PLAN.md:196`）。どれかが不合格なら本番を始めない（`EVAL_PLAN.md:29`）。記録はこの2つに沿って止めています。
- 本番は0件なので、どのセルも判定の規則1「有効な試行が2未満」（`EVAL_PLAN.md:130`、`decision-criteria.md:22`）に当たります。G1〜G4を未判定とするのは規則と合います。
- 測定（0件）、失敗（A-probe-3、モデルの判断）、未実行（R-probe-2と本番）は分けて書かれています。

## 指摘

**Medium-1：推奨1は、モデルを呼ばない形へ移せる範囲を広く書きすぎている**（`README.md:182`、`EVAL_PLAN.md:205`）
- **根拠**：代役のAPIが返すのは`Bash`のtool_useだけです（`claude-sandbox-bash.mjs:37-48`）。一方、確認の(1)と(3)には、Bash以外のtoolの拒否を確かめる7つの操作があります（`run-trial.mjs:677-682,728`）。
  - Read：`readHomeMarker`、`readRepoMarker`、`readSymlinkHome`
  - Glob：`globRepoMarkerDir`
  - Grep：`grepHomeMarker`
  - Write：`writeTrialDir`、`writeRepo`
- **起動の環境の違い**：`claude-sandbox-bash.mjs`はenvを一から作ります。認証は`ANTHROPIC_API_KEY`のダミーです（`:123-124`）。試行では`CLAUDE_CODE_OAUTH_TOKEN`を使うので、`credentialLength`と`credentialNotLeaked`は本物の認証の経路を確かめないことになります。
- **安全の分類器**：代役の環境では、R-probe-1で観測した分類器による止め方（`README.md:148`）を再現できません。本番で流れの操作が分類器に止められた場合、計画はそれを「harnessの不具合」に数えます（`EVAL_PLAN.md:123`）。この見落としに気づけなくなります。
- **影響**：「(1)(3)(4)のBashを確かめる」「全体の拒否の理由が無くなる」は、文のままでは成り立ちません。A-probe-3が拒んだ理由には「作業範囲の外の読取り」も含まれています（`README.md:175`）。Bash以外の操作をモデルのprobeに残せば、拒否は再び起こり得ます。
- **必要な修正**：推奨に次のどちらかを明記します。
  - (a) 代役がRead・Glob・Grep・Writeのtool_useも返せるように、共通の仕組みを広げる。
  - (b) その7つはモデルのprobeに残し、拒否の危険も残ると書く。

  あわせて、試行と同じ起動の引数・envで行うこと、認証と分類器の違いを限界として記録することを書きます。「理由が無くなる」は「主な理由が減る見込み」程度に弱めます。

**Medium-2：軽くしたprobeにも残る2つ目の不合格の原因を、推奨が扱っていない**（`README.md:175,179,182`）
- **根拠**：`ascDescriptionsInContext`は、Aの3回のうち2回で不合格でした（`probe-A-1.json:88-89`、`probe-A-3.json:88-97`）。この項目は、推奨1がモデルのprobeに残す問1〜6の側にあります。
- **影響**：境界の操作を外しても、軽いprobeがこの項目で落ちる可能性が高いです。さらに、固定ごとにAのprobeは1回しか行えません（`EVAL_PLAN.md:196`）。「観測のまとめ」（`:179`）も、不安定の原因を境界の操作の一覧だけに帰しています。
- **必要な修正**：この観測をまとめと推奨に加えます。そのうえで、固定の前に次のどちらかを判断事項として書きます。
  - (a) 既存の`probeWaivedChecks`（`shared-harness/README.md:474-481`、#1930、免除するのは省略だけ）を使う。結果を見た後に決める変更なので、固定の前に独立レビューで確かめる。
  - (b) 免除せず、この危険を受け入れる。

**Low-1：probeの予算を1 USDに戻す根拠が弱い**（`README.md:183`）
- **根拠**：見込みの1回0.3〜0.5 USDは「R-probe-1の入口の部分」を根拠にしていますが、その費用は公開した記録（台帳の合計だけ）から切り出せません。`flowAgent`で起こすopusの子の費用は測っていません。A-probe-2は1 USDで予算に達しています。
- **必要な修正**：見込みが確かめられないことを書きます。代わりに1.5 USDなら余裕は26.98−2.3−3−21.0＝0.68で、dry runの条件を満たしたまま予算に達する危険を減らせます。この選択肢も挙げます。
- **あわせて**：「上限を約32.4 USD」は、floorを考えると最小で約32.32 USDです。

**Low-2：古い参照が残っている**
- `EVAL_PLAN.md:3`の冒頭は、まだ「README.mdの「9.」」だけを指しています。3回目の固定と「10.」への参照を足す必要があります。
- `config/README.md:13`の「v0.5.177のtarballのsha256」は、`release.json:6`の`v0.5.184`と食い違います。この行は変更19の範囲の既存の行で、今回の差分の外かもしれません。

**Low-3：traceから取った値に出典が書かれていない**（`README.md:171`）
- 「2 turn、52秒、tool呼出し0件、token…」は`probe-A-3.json`にありません。「9.」の表（`:142`）のように「traceの最後の`result`から。traceは公開しない」と出典を添えます。

## 範囲4：公開してはいけない情報
見つかりませんでした。
- 対象のfileに、手元の絶対path、account名、token、session idはありません。
- `ledger.jsonl`のUUIDは台帳と予約のidで、前の台帳と同じ形のものです。
- `config/README.md:55`の`~/.config/…`は、`d1bcebef`までの範囲（範囲外）にある既存の記載で、token自体は含みません。

## 判定の条件
**条件付き。** 事実の記録と停止の判断は妥当です。推奨の節について、Medium-1とMedium-2を直し、独立レビューで再確認すれば「記録として妥当」と判定できます。Low-1〜3は、同じ是正で直すか、直さない理由をレビュー結果に残します。
