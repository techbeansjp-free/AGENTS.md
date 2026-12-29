<!-- evidence-summary: 字句の値を入れた変数の merge（#2719）は、実の命令の集めで merge.head→merge.evidence が126行、新たに止まる行は0（toolDecision・guard-replay の stub・--real-fs・--synthetic） -->
# #2719 字句の値を入れた変数の merge の判定の再生（基準4）

対象：PR #2732 の判定の code（`src/literal-vars.mjs`・`src/merge-guard.mjs`）。比べたのは origin/main `100949c5a0a5628d7e000745d6fe2c8df5e712d7` と、その main を取り込んだ PR の HEAD `7d1f19e1c`（判定の code は H1 の是正 `1fd58901b` のまま）。実の命令の集め（24,414 行、重み 28,498）は commit しない。件数だけを記録する。

## 結果（重み付き）

| 再生 | base | head | 変わった行 |
| --- | --- | --- | --- |
| `toolDecision`（実 fs） | pass 25136・ask 1936・deny 1426 | 同じ | 0（新たに止まる行 0） |
| `mergeDecision` | deny 660 | deny 534 | deny→pass 126、pass→deny 0 |
| 理由の移り（deny のまま） | `merge.head` | `merge.evidence` | 126（新たに止まる行に数えない） |
| `ghWrite` | deny 315 | 同じ | 0 |
| `guard-replay --synthetic`（500 行） | pass 30・ask 441・deny 29 | 同じ | 0、退行 0 |
| `guard-replay`（stub） | pass 22675・ask 1738・deny 1 | 同じ | 0、退行 0 |
| `guard-replay --real-fs` | pass 22382・ask 2031・deny 1 | 同じ | 0、退行 0 |

- `toolDecision` の数が変わらないのは、集めた行に merge-check の合格の証拠が無く、照合に進んだ行も `merge.evidence` で止まるため。証拠のある merge は、この形で通る（PR #2732 の実Host の確認）。
- 拒否のまま：`$(git rev-parse HEAD)` から入れた値（89件）・remote から読んだ値（96件）・条件の後や pipe の中の代入。
- 設計の比較（同じ集め）：builtin の allow-list（`e0c1a40e9`）187、許す文法の最初（`e09d8d10b`）127、H1 の是正の後 126。

## 版と見直しの条件

| 項目 | 値 |
| --- | --- |
| 収集日時 | 2026-12-29T07:40:17.173Z |
| repository | techbeansjp-free/AGENTS.md |
| main（完全SHA） | `9fc93e88dd3d84662d3984a2559e589ea24c60a1`（GitHubのmainと一致） |
| 作業のHEAD | `7d1f19e1c7a058bd6404ee3a4786aca658c49133`（baseを含まない） |
| 最新release | `v0.5.620`（2026-12-29T07:34:00Z）。tagのcommit `9fc93e88dd3d84662d3984a2559e589ea24c60a1`（baseと同じ） |
| tarball | `agent-skill-chain-0.5.620.tgz`（1668270 byte）sha256 `86e75d65a0cda99e1e599cff1c6393b002b66d277632d91c5a4e141130ab8d30`。SHA256SUMS・GitHubのdigestと一致、収録のpackage.jsonの`version`は0.5.620、`source-commit.txt`はtagのcommitと一致 |
| Host | claude 2.1.353 |
| Node・Git | Node v24.22.3、Git 2.50.1 |

| 種類 | 番号 | 状態 | 詳細 |
| --- | --- | --- | --- |
| Issue | #2719 | OPEN |  |

- 判定にモデルは使わない（再生は hook の関数を直接呼ぶ）。見直しの条件：`src/literal-vars.mjs`・`src/merge-guard.mjs` の判定、または bash・zsh の builtin・変数の表が変わった時。
