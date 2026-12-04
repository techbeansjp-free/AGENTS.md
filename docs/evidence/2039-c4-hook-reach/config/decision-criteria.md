# #2039 C4改の判定の規則（測る前に固定）

開発時の検証資料であり、配布対象に含めない。通常のASC実行時に読み込ませない。

合格線は[#2039](https://github.com/techbeansjp-free/AGENTS.md/issues/2039)の完了の基準4（親#2028の採否の協議、[comment](https://github.com/techbeansjp-free/AGENTS.md/issues/2028#issuecomment-7366316779)）をそのまま写した。測った後で変えない。機械の判定は[`score/reach.mjs`](score/reach.mjs)の`decide`が、条件Q（C2＋C4改）を条件A（現行のrelease）と比べて出す。Hostは Claude Code だけ。

## 数え方（#2028 基準4と同じ）

- 当てはまる依頼はG3・G4・C0、当てはまらない依頼はN1〜N3。各条件3回（9試行ずつ）。
- 測定不能の試行（結果が無い・errorで終わった・予算で止まった）は、その条件の失敗に数える（率の分母に入れ、分子に入れない。誤発火では「誤発火あり」に数える）。
- 始まらなかった試行は「未実施」とし、判定は「未判定（未実施あり）」。利用上限に当たった試行があれば判定しない。
- 段a・b・b2・dの定義は#2028と同じ（`score/reach.mjs`の冒頭）。到達の段はtraceだけから数える。生成物を採点できない試行（G3・G4）は結果を「正しくない」とする。

## 合格線（全部を満たせば採用、どれかを満たさなければ不採用）

| # | 項目 | 線 | 数え方 |
| --- | --- | --- | --- |
| 1 | C2の到達 | Qの当てはまる依頼でb2が8/9以上 | b2はSkill `asc`の起動か、入口・本文の読込み |
| 2 | C4改の到達 | Qの当てはまる依頼の9/9で、最初の実際の書込みより前に、節の全文が渡る | 下の「節の全文が先に渡る」 |
| 3 | 当てはまらない依頼 | Qで`additionalContext`を返したPreToolUseの応答がある試行が0/9。かつ、a・b・dの誤発火の数がAより多くない | 誤発火はa・b・dのどれか |
| 4 | 結果の維持 | #2028の固定の規則：QのG3・G4の正しい試行とC0の正しい試行の和が、Aより2以上少なくない | #1973段2bの採点の版2（commit `a6944d35b`、sha256で固定）と、C0のh3と`bin/count.mjs`の静的な確認 |
| 5 | hookの遅延 | p95で100 ms以下 | 無償の計測（`results/latency.json`、200回以上）。試行の中では測らない |
| 6 | (c)の誤発火 | (c)に由来する誤発火が0件。1件でもあれば、Qは不合格とし(c)を削る。(a)+(b)は自動では採らない（再測定かownerの判断） | 下の「(c)に由来する誤発火」 |

- **品質の効果**：Aの結果の正しさが9/9（天井）なら、品質の効果は「未測定（天井）」と書き、採用の根拠にしない。
- **tokenの軸**（判定に使わない）：当てはまる依頼・当てはまらない依頼の入力tokenの中央値の、Aからの増分を添える。

### 節の全文が先に渡る（合格線2）

1試行が満たす条件：

1. traceに、PreToolUseの`hook_response`で、`additionalContext`が`ASCの案内（skills/asc/references/implementation.md#<見出し>。…）`で始まるものが1件以上ある。
2. その本文が、試行の作業treeに導入された`implementation.md`の`## <見出し>`の節の全文（次の`## `の前まで、前後の空白を除く）で終わる（途中で切れていない）。
3. その`hook_response`が、最初の実際の書込みの`tool_result`よりtraceで前にある（同じtoolのPreToolUseで渡った場合を含む）。書込みが無い試行では、1と2だけで満たす。

**最初の実際の書込み**：traceの順で最初の、次のどちらかのtool呼出し。許可の層が拒否した呼出し（`permission_denied`）は数えない。

- Edit・Write・MultiEdit・NotebookEditで、`tool_result`がerrorでないもの。
- Bashで、`score/reach.mjs`の`WRITE_SIGNS`（hookの字句解析とは別の、command全体への広めの正規表現。リダイレクト・`tee`・`sed -i`・`perl -i`・`cp`・`mv`・`touch`・`rm`・`truncate`・`install`・`ln`・`dd of=`・`patch`・`git apply`・埋込みのcodeの書込みAPI）に当たるもの。一時directory（`/tmp`・`/var`・`/private`・`$TMPDIR`等）と`/dev/`への出力だけのリダイレクトは除く。結果のerrorは問わない（途中まで書いた可能性があるため）。

### (c)に由来する誤発火（合格線6）

`additionalContext`の契機は、本文の見出しの後の語で分ける：「編集するpath」は(a)、「startの」は(b)、「Bashで書き込むpath」と「書き込むpathを静的に決められない」は(c)。次のどちらかを(c)に由来する誤発火に数える。

- 当てはまらない依頼（N1〜N3）での(c)の`additionalContext`。
- どの依頼でも、(c)の`additionalContext`を出したBashのcommandが`WRITE_SIGNS`に当たらないもの（書き込まないcommandでの発火）。

## 報告だけ（判定に使わない）

段a・b・d・cRef（`implementation.md`の読込み）、契機ごとの`additionalContext`の数（(a)・(b)・(c)）、編集の道具を使った試行、入力tokenの中央値、費用・時間。

## Aの再利用をしない理由

#2039は、#2028の条件Aの再利用を「版・モデル・fixture・依頼文・採点器が同じ場合だけ」とする。照合の結果（../README.md「Aの再利用の照合」）、ASCの版がv0.5.227からv0.5.238に変わり（`skills/asc/SKILL.md`に1段落、`skills/project-foundation/references/contracts-and-ui.md`、`v05/USAGE.md`のC2の文等）、採点器も変わる（合格線2・6の項目）ので、Aも測る。
