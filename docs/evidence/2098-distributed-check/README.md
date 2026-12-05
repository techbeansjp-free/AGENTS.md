<!-- evidence-summary: #2098 完了の基準6。release v0.5.285を既定の手順で導入したprojectで、導入されたhookのlauncherにPreToolUseの入力を渡し、別セッションの命名の拒否と許可を確かめた（0 USD、モデル呼出しなし） -->
# #2098 配布先での命名のhookの確認（完了の基準6）

開発時の検証資料であり、配布対象に含めない。記載のreleaseに対する記録で、現行仕様の正本ではない。

## 対象

| 項目 | 値 |
| --- | --- |
| release | v0.5.285（2026-12-05 02:06 UTC、workflow run 47465467500 成功） |
| source commit | `405a709b79fba23d6223d4ae90e1ca455a48dc07`（PR #2099のmerge。PR #2105の`eaa15a351`を含む：`git merge-base --is-ancestor`で確認） |
| tarball | `agent-skill-chain-0.5.285.tgz`、sha256 `69984148d7e90c057ef36bdb31a6b6157cb22f3be92e01034091dcfd7e48792b`（`shasum -a 256 -c SHA256SUMS`がOK。GitHubのasset digest・`source-commit.txt`とも一致） |
| Host | macOS、Claude Code 2.1.336（launcherを直接呼んだ。モデルの呼出しは無い） |

## 手順

一時directoryにgit repositoryを作り、ASCのCLIの`worktree-create`で専用worktreeを作って、利用者向けの手順（`v05/USAGE.md`）どおりに導入した。

```sh
npm install --prefix <prefix> --cache <prefix>/npm-cache --offline --ignore-scripts --no-audit --no-fund --no-save --package-lock=false <tarball>
node <prefix>/node_modules/agent-skill-chain/bin/asc-v05.mjs project-assets "$PWD" --register-claude-skill          # 差分の表示（exit 0）
node <prefix>/node_modules/agent-skill-chain/bin/asc-v05.mjs project-assets "$PWD" --register-claude-skill --apply  # 適用（exit 0）
```

導入された`.claude/settings.json`は[installed-settings.json](installed-settings.json)（sha256 `d0e47599…6196`）。`runtime.json`の版は`0.5.285`。次に、そのPreToolUseのcommandをそのまま（`CLAUDE_PROJECT_DIR`をworktreeにして）`sh -c`で実行し、標準入力にPreToolUse（`tool_name: Bash`）のJSONを渡した。出力の全文は[hook-outputs.txt](hook-outputs.txt)。

## 結果

| 入力のcommand | 期待 | 結果 |
| --- | --- | --- |
| `claude -p "review this" < prompt.txt`（名前なし） | 拒否と書き直しの案内 | **拒否**（`permissionDecision: deny`。理由文が`host-session claude … --name`と、直接なら`-n '自動: …' --session-id`、終了後の「済: 」への改名を示す） |
| `claude -p -n '自動: x' "review this" < prompt.txt` | 許可 | **許可**（出力なし、exit 0） |
| `codex exec --sandbox read-only "review" </dev/null` | 拒否 | **拒否**（理由文が`host-session codex`か`codex exec --ephemeral`を示す） |
| `codex exec --ephemeral --sandbox read-only "review" </dev/null` | 許可 | **許可** |
| `ASC_SESSION_NAMING_DENY=0`で名前なしの`claude -p` | 許可 | **許可** |
| `ASC_SESSION_NAMING_DENY=0`で`--ephemeral`なしの`codex exec` | 許可 | **許可** |

どの呼出しもexit 0だった（拒否はJSONの判定で返す）。

## #2104の要件：SessionStartのhook

既定の`--apply`が`hooks.SessionStart`に`resume-context --hook`（matcher `compact|clear`、timeout 30）を登録した。`distribution.json`は`resumeHook.state: adopted`。登録は`installed-settings.json`に記録した。`SessionStart`（`source: compact`）の入力を渡したときの出力は、このdirectoryには記録していない（この確認の記録の範囲では確かめていない）（実Hostでの発火と差し込みは[#2104の結果](../2104-realhost-check/RESULTS.md)の試行1で確かめた）。

## 限界

- 判定は、導入されたhookのcommandへClaude Codeと同じ形の入力を渡して確かめた。導入先でClaude Codeのsessionを動かし、Agentが`claude -p`を試みて拒否される場面は再現していない（モデルの呼出しが要るため、この確認の範囲外）。
- macOSだけで確かめた。
