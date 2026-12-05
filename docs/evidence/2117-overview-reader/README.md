<!-- evidence-summary: 人向けの1枚（v05/OVERVIEW.md）だけを渡した新しいContextが、#2117の基準2の10問に正しく答えたかの記録（10/10） -->
# 人向けの1枚の読み手確認（#2117の基準3）

**結論**：前提を持たない新しいContext（Claude Code、sonnet、toolなし、hookなし）に`v05/OVERVIEW.md`（cb96cc50c）の本文だけを渡し、10問に答えさせた。10問すべてで、答えは実装・規則と食い違わなかった。

## 条件
- 問いと渡した本文：[questions.md](questions.md)。本文はcb96cc50cの`v05/OVERVIEW.md`。
- 答え：[answers.md](answers.md)。1回だけで、選び直していない。
- 実行：`cd /tmp && claude -p --model sonnet -n '自動: 2117 1枚の読み手確認' --tools '' --permission-mode dontAsk --strict-mcp-config --settings '{"disableAllHooks":true}' < questions.md`。repositoryの外（`/tmp`）で起動したため、このrepositoryのhookは掛かっていない。終了後にsessionの名前を「済: 自動: 2117 1枚の読み手確認」へ改めた。
- 採点：進行役が、各答えを実装（`src/project-assets.mjs`の`SETTINGS_HOOKS`、`src/external-change-guard.mjs`）と規則（`skills/asc/SKILL.md`）に照らした。

## 採点

| 問い | 基準2の項目 | 判定 | 根拠 |
|---|---|---|---|
| 1 何をするか | ASCがすること | 正 | 冒頭の説明と一致 |
| 2 しないこと | ASCがすること | 正 | 固定工程を強制しない。Hostの権限設定を書き換えない |
| 3 既定のhook | 既定で入るもの | 正 | 3つのhookのevent・matcherが`SETTINGS_HOOKS`と一致 |
| 4 spec hookだけ外す | 外し方 | 正 | `--no-spec-hook`、採用後は手で消す |
| 5 外部変更の確認を止める | 外し方 | 正 | `ASC_EXTERNAL_CHANGE_ASK=0`、削除の判定は残る |
| 6 既定で入らないもの | 既定で入るもの | 正 | notify・secret-guard・Hostの許可設定（この版の時点） |
| 7 丸ごと外す | 外し方 | 正 | `uninstall`→`--apply`、CLAUDE.mdの塊は残る |
| 8 merge・release | 利用者が判断すること | 正 | 許可なしのmergeは不可。releaseは別の許可 |
| 9 承認が要る操作 | 利用者が判断すること | 正 | SKILL.mdの5種と一致 |
| 10 詳しい手順 | 詳しい手順への参照 | 正 | USAGE・SKILL.md・coordination.md・OWNER_APPROVAL.md |

## 限界
- N=1、モデルはsonnetの1種だけである。人の読み手では確かめていない。
- 採点者は進行役1人で、独立の採点ではない。
- 既定で入るものは、この版の時点のものである。既定の登録が変われば、1枚と問い6の正答も変わる。
- 問い7は、撤去がhookの項目を条件なしに取り除くという、cb96cc50cの単純化した説明に沿った答えを正とした。実装は、settingsのfileの形が変わっていれば取り除かず一覧に示し、`.claude/settings.local.json`に手で書いた項目も取り除かない。1枚はその後この条件を書き足したが、書き足した本文では読み手確認をしていない。
- `delegation-check`が判定するのは「（聞かずに行う）」の起票の行だけで、merge等の委任は判定しない。cb96cc50cの1枚はどの委任も確かめられるように読め、10問はこの点を問うていなかったため、この確認では検知できなかった。1枚はその後書き直したが、読み手確認はしていない。
- 同じ時に書き足した他の点（「ユーザー全体の設定を書き換えない」を`project-assets`に限ったこと、「常に許可」の記録先、release・本番反映を起動するmergeの扱い、承認の例外）も、読み手確認をしていない。
