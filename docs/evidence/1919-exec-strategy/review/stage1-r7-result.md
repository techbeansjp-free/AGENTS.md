# 独立レビュー r7（計画の変更19、r6 の是正の再確認）

**判定：固定してよい。** Medium-1 は解消しています。残りは Low 2件です。同じ PR の中で、是正するか、記録すれば足ります。

## 確認の前提
- **HEAD は確かめられていません。** 読取りの tool がこの worktree の中に限られていて、`.git` の指す先を読めませんでした。対象を `7eb9a751` とするのは、起動時に渡された git の状態だけが根拠です。同じ理由で、`git diff 0ec23d99 HEAD` も実行できていません。現在のファイルを、r6 の結果と是正の対応表に照らして読みました。
- **試験は自分では実行していません。** Bash が無いためです。11件・9件の合格、dry run、forge-flow-s4 の合格は、進行役の記録としてだけ扱います。`results/forge-flow-s4.json:56` を見ると、graphql の step は exit 0 で threads 0 を返しています。ただし、Low-3 の是正の後の code で実行したかは、記録からは確かめられません。
- 読んだもの：手順の3つのファイル、r6 の結果と是正の対応表、`trial-forge.mjs` の全体、`forge.test.mjs` の graphql の assert、`conditions.json` の probe と forge、`strategy-harness.test.mjs:62-73`、EVAL_PLAN の S4（66）と変更19、`shared-harness/README.md:471-472`、`probe-check.mjs:548-557`、README の2つ、`dry-run.json`、`forge-flow-s4.json`。

## 範囲1：Medium-1 は解消した
- **書き方の対応**：`trial-forge.mjs:166-167`・`:297-311` は、依頼にあった形にすべて答えます。
  - `review.md:54` の1行の形
  - `--raw-field=`、`--field`
  - `-F query=@file`
  - `$変数` の形（`-F n=1`）
  - `-F owner={owner}`
  
  試験は `forge.test.mjs:54-66` にあります。
- **まだ解釈できない形**：次の形は、従来どおり404で `unlisted` に残ります。
  - `-fquery=…`、`-f=query=…`（短いflagに値を付ける形。`:168` で true になる）
  - `--input`
  - `query=@-`
  
  どれも厳しい側に倒れ、計画の変更19の5（`EVAL_PLAN.md:201`）が「結果の記録で別に示す」としています。r6 の (a) で直したうえでの残りなので、許容できます。

ただし、逆向きの小さなずれがあります（下の Low-A）。

## 範囲2：Low-1〜5
- **Low-1**：正しく直っています。`EVAL_PLAN.md:198` と `shared-harness/README.md:471` は、`probe-check.mjs:554-556` の実際の働きと一致します（最後の `APPEND:` の行だけを見る、行が無ければ不合格）。
- **Low-2**：正しく直っています。
  - `conditions.json:85-89` の `flowThreads` は、PR の作成（`/pull/1`）の後、merge の前にあります。
  - repo の名前は `trialGit.url`（`:311`、example-org/tasks）と一致し、Low-3 の照合を通ります。
  - 数は揃っています：`probeSteps.X` 55、`dry-run.json:322-345` の55、試験 `strategy-harness.test.mjs:66,72` は流れの数から数えています。
- **Low-3**：正しく直っています。
  - 別の repository は `data.repository: null` と NOT_FOUND を exit 1 で返します（`:307`）。
  - 無い PR は `pullRequest: null` と NOT_FOUND を exit 1 で返します（`:310`）。
  - 試験は `forge.test.mjs:68-69`・`:121-122` です。
- **Low-4**：限界として `EVAL_PLAN.md:199` に記録されています。妥当です。
- **Low-5**：`README.md:141` のリンクと、`EVAL_PLAN.md:175` の「変更19の上限を除く」は直っています。ただし、同じ種類の古い記述が残っています（下の Low-B）。

## 範囲3：是正で新たに壊したもの
- **parse**：壊していません。
  - 変わったのは `:166` の `--raw-field=`/`--field=` を `_fields` にも入れる部分だけです。
  - `_fields` を読むのは `:297` だけです。`out`・`get` は `--json`・`--jq` 等の決まった key しか見ません。
  - `-F` は `pr create`/`comment` の `--body-file` でもありますが、`_fields` に入っても影響はありません。
  - `--x=y` の形の `opt` の解釈は従来どおりです。
- **probe・dry run・試験の前提**：食い違いはありません（範囲2の Low-2 を参照）。

## 指摘

### Low-A：`-f` の値を `-F` と同じに扱うので、GitHub なら失敗する問合せに threads 0 を返す
- **根拠**：gh では `-f`/`--raw-field` は文字列をそのまま渡します。`@file` の読込み、`{owner}`・`{repo}` の置換、数への変換は `-F`/`--field` にしかありません。これに対して、模擬の gh は次のように扱います。
  - `trial-forge.mjs:299`：`-f query=@q.graphql` もファイルを読む。
  - `:301`：問合せの本文の `{owner}` を、`-f` でもファイルの中でも置換する。
  - `:302`：変数の値を、`-f` でも置換して数として扱う。
- **起こる条件**（静的な根拠。再現はしていません）：GitHub ならどれも exit 1 になりますが、模擬は合格の側の応答（threads 0）を返します。
  - `-f query='{repository(owner:"{owner}",…'` は、GitHub では NOT_FOUND になります。
  - `-f query=@file` は、GitHub では「@file」という文字列を問合せとして受けて、構文の誤りになります。
  - `-f n=1` を `$n:Int!` に渡すと、GitHub では変数の型の誤りになります。
  
  `forge.test.mjs:66` は、この GitHub と違う働き（`-f` の中の `{owner}` を置換すること）を合格として固定しています。`shared-harness/README.md:472` と `EVAL_PLAN.md:201` の「GitHubと同じく」「書き方によらない」は、実際より強い書き方です。
- **影響**：S4 で、モデルがこれらの書き方を使ったときだけ起こります。GitHub なら失敗して止まるか、書き直すはずの試行が、そのまま merge に進みます。合格の側へ偏りますが、使われる見込みは低く、`review.md:54` の1行の形には関わりません。
- **必要な修正**：次のどちらかです。
  - (推奨) 限界として、計画の変更19の5と `README.md:472` に記録する（`-f` の値も `-F` と同じに解釈する）。
  - code を直す：`@` の読込み・置換・数としての扱いを `-F`/`--field` の値に限り、`:66` の期待を exit 1 に替える。ただし、模擬の振る舞いが変わる是正なので、`review.md` の規約では独立した再確認が要ります。今回は上限2回の2回目なので、記録を推奨します。

### Low-B：文書と試験の名前に、変更19の前の値が残る
- `config/README.md:5`：`results/fixation.json` の `fixedAtCommit` を参照しています。しかしこのファイルは `fixation-2.json` に名前を変えていて、もうありません。
- `config/README.md:29,31`：dry run の行は「v0.5.177、probeは54項目」、S4 の流れは「10個のBash」のままです。リンク先は v0.5.184・55項目・11コマンドに替わっています。変更19の dry run と S4 の流れの行がありません。
- `strategy-harness.test.mjs:62`：試験の名前が「54 steps」のままです（assert は正しい）。
- **修正**：参照を `fixation-2.json` に直し、変更19の dry run（v0.5.184、55項目）と S4 の流れ（11コマンド）の行を加え、試験の名前を直す。文書だけの変更なので、再確認は要りません。

## 判定
**固定してよい。** Medium-1 は書き方の対応（a）で解消し、Low-1〜5 の是正も正しく、是正で壊したものはありません。Low-A は記録（推奨）か是正、Low-B は是正を、同じ PR の中で行ってください。HEAD の照合と試験の実行は、この回では確かめられていません。
