<!-- evidence-summary: #2075 既定のhookで再帰削除を拒否・確認する変更が、#1988（止めるhookを配布から外した決定）の「自律運用の途中停止」に当たるかの協議（Fable＋Codex、読取りだけ）と実機のprobe。denyは当たらない（両者一致）。askは無人実行で停止点になり得るという指摘があり、`claude -p`ではaskが待たずに不実行＋理由の返却になることを確かめた。askの範囲はIssueの完了の基準2のまま残し、ownerの判断事項としてPRに挙げる -->
# #2075 再帰削除のhookと#1988の整合

開発時の検証資料であり、配布対象に含めない。記載のcommitに対する記録で、現行仕様の正本ではない。

- 対象：[#2075](https://github.com/techbeansjp-free/AGENTS.md/issues/2075)。基点 `0f7a3cb59ebda1d9c7ee2ea24fb6349fd93ef0ba`（#2057のHEAD）。
- 協議：Fable（`claude-fable-5-2`、tool は Read・Grep・Glob だけ、promptはstdin）と Codex（`codex exec --sandbox read-only`、stdinは閉じた）へ、同じ依頼文を独立に渡した（相手の回答は渡していない）。費用：Fable 約1.12 USD・35秒、Codex 約2万token。
- 論点：denyでも理由を返すのでAgentは書き直して続けられる、fail-open、networkなし。この性質が#1988の「自律運用の途中停止」に当たるか。

## 結論

| 論点 | Fable | Codex | 採った扱い |
| --- | --- | --- | --- |
| deny | 当たらない。#1988の原因はfail closed・network依存・静的に確かめられない形での停止。今回は決定的な字句解析で、失敗時は通る。mergeと違い、localの削除には後段で止める場所が無い | 当たらない。拒否されるのは当該toolだけで、Agentは安全なcommandへ直して続けられる | 実装する |
| ask | 無人実行では人を待つか不実行になり、停止点になり得る。既定から外し、denyと通すに振り分ける案 | 無人実行で確認できなければ完了不能を招く。denyへ寄せる案 | 下のprobeで「待たない」ことを確かめ、完了の基準2（ownerの要求）どおり残す。範囲を変えるかはownerの判断事項としてPRに挙げる |
| 理由文 | 該当した字句と通る形の例を入れる。根（/・home・repositoryの根）には「書き直す」ではなく「個別の子を指定する、または利用者に委ねる」 | 同じ。根には「この対象は許可しない」と分ける | 採用（根とそれ以外で文を分け、例を入れた） |
| 文書 | USAGEの「hookは許可の判定を返さない」が偽になる | — | 採用（同じ変更で直した） |
| 試験 | 通す例でdenyの誤検出0、削除でないcommandの出力0 byte | 引用符・heredoc・代入・`--`・find/xargs・mktempを回帰試験に | 採用（`test/test_delete_guard.mjs`） |

## probe：無人実行でのask

使い捨てのdirに、Bashの`echo probe-ask`に`permissionDecision: "ask"`を返すhookを置き、`claude -p --model claude-haiku-5-5 --allowedTools Bash`で実行した（2026-12-04）。

- 結果：commandは実行されず、`permission_denials`に1件。hookの理由（`permissionDecisionReason`）がtoolの結果としてmodelへ返り、modelはそれを報告して正常に終わった（終了コード0、7秒）。待ちは生じなかった。
- このため、無人実行（`-p`）でのaskは、denyと同じく「不実行＋理由の返却」になり、sessionは止まらない。対話のsessionでは利用者の確認を待つ（完了の基準2の意図）。auto modeでの扱いは確かめていない。
- askの理由文には、利用者が確かめられない実行ではAgentが作業場所の中の明示の絶対pathへ書き直すか利用者に委ねる、という案内を入れた。

## 判定

#1988の「途中停止」には当たらない（denyは両者一致。askは無人実行で待たないことをprobeで確認）。実装を続けた。

## 独立レビュー（#1988との整合を含む）

- 1回目：`host-session claude`（opus、`--restricted --tools Read,Glob,Grep`）、HEAD `7c099a19227a3e74ff8c5608a1bb04d3f04e5da8`、差分sha256 `7b3cb2f5da4311a4a3c1c64bef7e3a690419d9fb3bdd1d790933b76fe5ee8c57`。基準5（network なし・fail-open）と基準6（同じprocess・削除でないcommandの出力が同じ）は満たすと判定。拒否の抜けと文書の指摘（High 1・Medium 3・Low 7）を同じPRで是正した。
  - H1：`find`の`-name '*'`・`!`・`-o`・`-name .git`で根・中身全部・.gitの削除が通る → 全部を選ぶ名前・否定・選択肢は個別の削除とみなさず、`.git`を名前で選ぶ削除は拒否。
  - 前置の代入（`TMPDIR=/tmp/x rm -rf "$TMPDIR"`）・subshellの中の`cd`・静的に決まらない`cd`の後の`sh -c`：レビュー中に是正済み。
  - M1 値を変える展開（`${X%/*}`等）、M2 brace展開 → 静的に決まらないとして拒否。M3 採用済みの利用先の外し方 → USAGEに`.claude/settings.json`の1項目を消すと書いた。
  - L1 引数を取るwrapperのoption、L2 `find -exec`・`xargs`のshell・`~user`、L4 mktempの後に続くcommand → 拒否。L3 `-empty`は個別の削除、`-mtime`等は全部とみなす（repositoryの根では.gitを壊すため）。L5 文書の矛盾 → 直した。L7 確認（ask）でも案内の目印を作っていた → 判定を出したcallでは案内を出さず目印も作らない。
  - 未対応（Low、記録のみ）：`echo 'rm -rf /' | sh`のようにpipeでshellへ渡すcodeは読まない。
- 2回目（是正の再レビュー、範囲を限定）：HEAD `d6d4eaa648446b794b3bfd1f0dff47167e96a006`、差分sha256 `a7184feaec23b7a43492a4a263b72e9e09ab229913ca9c43fca7dad478c65e36`。H1の一部（`-path`・`-regex`で全部を選ぶ、`-regex`・globで`.git`を選ぶ）が残り、範囲外のMedium（command置換・process置換の中の削除を読まない）が新たに出た。
  - 是正：`-path`・`-wholename`・`-regex`は個別の削除とみなさない。`-name`・`-path`・`-regex`の型を`.git`に当てはめ、一致すれば拒否。`,`演算子も個別とみなさない。`-exec`の後のwrapper（`sudo rm`）を読む。`$(…)`・`` `…` ``・`<(…)`の中を同じ判定にかける。
  - 是正しないLow（記録のみ）：`env -C`・`sudo -D`による作業dirの変更、subshell・pipeの範囲での変数の区切り、main checkoutの根での`find . -type d -empty -delete`（`.git`の空dirが消え得るが作り直せる）、pipeでshellへ渡すcode。
- 3回目（是正の再レビュー）：HEAD `2b988893697e54128d41ad9ed095a1df190de57a`、差分sha256 `8e1770d447bbe24f7ddb1000a4c671bf81dda4a7fa7cddefe726caca21ff3737`。前回の指摘はすべて解消。是正差分の回帰のMedium（二重引用符の中でescapeした`` \` ``・`\$(`を置換として読み、commit messageを誤って拒否する）と、範囲外のMedium（main checkoutの根からの`find -name`が`.git`の中の名前も選ぶ）が出た。
  - 是正：lexer（`src/bash-writes.mjs`）が、実行される置換の中身だけを語の`subs`として返し、判定はそれだけを読む。repositoryの根（以上）からの`-name`の型が`.git`の中の名前（objects・refs・logs・*.pack等）に当たれば拒否。`.git`の判定は`-name`の全部でない型だけにかけ、globの`\`を扱う。`-exec rm`の`{}`以外の引数も判定する。
  - 是正しないLow（記録のみ）：`$(cat <<'EOF' … EOF)`の本文に対にならない`)`がある場合の読み違い。
- 4回目（是正の再レビュー）：HEAD `b149f3471b5449205cfa2c362e4ac5e78968b932`、差分sha256 `e6debdca08f2ef40b11a2cd0bd2e8a15fa3c1c1b364a3e7d92803318c322999a`。前回のMedium 2件・Low 4件はすべて解消、範囲外の新しいHigh・Mediumなし。Lowの回帰（`${…}`・`$((…))`・`[[…]]`の中の置換を読まない）と、`GIT_NAMES`の代表名（`pack-*.pack`）、古いコメントを1 commitで是正した（Lowのため再レビューしない）。
  - 是正しないLow（記録のみ）：repositoryの下位dirからの`-path`・`-regex`で入れ子のcloneの`.git`を選ぶ削除、linked worktreeの根・`-maxdepth 1`・`-name '*.lock'`の過剰な拒否（安全側）。
- 5回目（#2057 のmerge後、origin/main `dc36755f9ad97b2ae631a01cebae343fb6e4ba88` を取り込んだ後）：HEAD `f22146e95106880d406be976a78a1b667db1cbaf`、base を origin/main にしてこのPRの10個のpathに限った差分（sha256 `e4b4b1c4cb543537f69fe1e9747c1cd2c118cc0ef392c175083d79bf7f761b49`）。衝突の解消（在庫の3file、上限322、binの説明）と 9f51516 の Low の是正に High・Mediumなし。mainの notify（Notification・Stop）・secret-guard（UserPromptSubmit）はPreToolUseと別のイベントで、DECISIONSの経路と矛盾しない。
  - 是正しないLow（記録のみ）：`${…}`・`[[…]]`の中の二重引用符にある`'`を単一引用符の始まりとして読み、その後ろの置換を読み落とす。`.git`の`*.rev`・`*.keep`を選ぶ`-name`。
- 6回目（origin/main `7b996e9b6` の取込み後）：HEAD `8833206d029f748198290e06a3a2a38fc1a81df6`、差分sha256 `7909c1147976134cd09285cf73a38c396affc4b66d2d422372b6b8b7bf9e8247`。High・Mediumなし。委任の記録（coordination.md）との食い違いなし。その後の `e6d539548` の取込みは、このPRのpathを変えていない。
- CodeRabbit（`8b2a6ec`・`2d2e24f`）：`find -delete -name x`のように動作の後の`-name`を絞り込みに数えていた（Major）、`.git`の`*.idx`・`pack-*.keep`を選ぶ`-name`が通る（Major）、値の組合せが64件を超えると残りを判定しない（Minor）、引用符なしのhere-documentの本文の置換を読まない（Minor）→ すべて是正した。
- 7回目（是正の再レビュー）：HEAD `b0067992f14213da790e169ec2af412b45d8daeb`、差分sha256 `3974dbdb3ff472a14dd46328e87335abd4ab0df49950f714a9a6ef32939fa29c`。4件とも解消、High・Mediumなし。是正しないLow（記録のみ）：冒頭のコメントのhere-documentの説明が古い、`.git`の`*.bitmap`・`commit-graph`等を選ぶ`-name`。
- CodeRabbit（`1f2cfa2`、origin/main `60fa2b9b1` の取込み後）：`.[!.]*`のような括弧式を含む全entryのglobを名前付きglobとして通していた（Minor）、空白を含む値の変数（引用符なしでは単語分割される）を1つのpathとして判定していた（Major）→ 括弧式を1文字として全entryを判定し、空白を含む値の変数は静的に決まらないとして拒否する。
