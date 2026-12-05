<!-- evidence-summary: 人向けの1枚（v05/OVERVIEW.md）だけを渡した新しいContextが、#2117の基準2の10問に正しく答えたかの記録（10/10） -->
# 人向けの1枚の読み手確認（#2117の基準3）

**結論**：前提を持たない新しいContext（Claude Code、sonnet、toolなし、hookなし）に`v05/OVERVIEW.md`（cb96cc50c）の本文だけを渡し、10問に答えさせた。10問すべてで、答えは実装・規則と食い違わなかった。

## 条件
- 問いと渡した本文：[questions.md](questions.md)。本文はcb96cc50cの`v05/OVERVIEW.md`。
- 答え：[answers.md](answers.md)。1回だけで、選び直していない。
- 実行：`claude -p --model sonnet --tools '' --strict-mcp-config --settings '{"disableAllHooks":true}'`。作業directoryはrepositoryの外。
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
