<!-- evidence-summary: ASC の repo の追跡 file すべてに役割が 1 つずつ付き、問題 0 件。source の 1 file にたどり着く試験は import だけで中央値 12・最大 119、試験による起動を含めて中央値 88・最大 129。CLI の入口が src 84 file を読み込むことが最大の集まり -->
# #2595 file の役割と試験のつながり：この repo での実行結果

## 求め

Issue #2595 の完了の基準「ASC の repo で検査が通り、報告に上の数字が出ることを、記録する」の記録である。この記録は下の commit に対するもので、今の状態を示すものではない。今の状態は、repo の直下で `node scripts/file-graph-check.mjs` を流して作り直す。

## 作り方

PR #2598 の commit `e80936872`（main `6abd86887` から分岐）で、mise の Node 24 を使い、repo の直下で次を流した。終了値は 0（問題なし）だった。標準出力の全文は [report.md](2595-file-graph/report.md) にある。

```sh
node scripts/file-graph-check.mjs
```

この記録の file 自身（doc 2 個）は、上の commit にはまだ無い。そのため、数には入っていない。

## 結果

- 役割：追跡している file 6,788 個に、役割が 1 つずつ付いた。内訳は config 61、doc 6,116、entry 3、fixture 125、harness 89、script 90、source 92、test 189、test-helper 19、vendor 4。役割の無い file、重なり、逆向きの依存、読み込み先の無い import、npm test が流すのに test の役割でない file は、どれも 0 件。
- source の 1 file にたどり着く試験の数（source のコード 91 file）：
  - import だけ：中央値 12、最大 119。
  - 試験による起動を含む：中央値 88、最大 129。
  - 上限：中央値 129、最大 143。source が名前を出す起動と、数え切れていない試験も含む。
- CLI の入口 `bin/asc-v05.mjs` は、source 84 file を static に読み込む。この入口を起動し得る試験は 81 個ある。
- 読み切れない読み込みは 26 か所（13 file）ある。試験 189 個のうち 129 個が、そのどれかにたどり着く。
- 分ける候補の 1 位は `src/external-change-guard.mjs`（3,958 行）。読めた線で試験 98 個がたどり着き、上限は 129 個。記録秒の合計は 24.7 分、上限は 28.1 分。全試験の記録秒の合計は 31.8 分で、記録の無い試験は 13 個。
- import の循環は 0 件。

## 見直しの条件

モデルは使っていない（構文木と glob による機械の検査だけ）。結論が変わるのは、file・import・`scripts/test-shard-weights.json`・`.agent-skill-chain/file-roles.json` が変わったときである。

## 対象

| 項目 | 値 |
| --- | --- |
| 収集日時 | 2026-12-26T23:38:21.861Z |
| repository | techbeansjp-free/AGENTS.md |
| main（完全SHA） | `ec215b5efdbb07afca6a7bc8f89d2a7c21a80b4d`（GitHubのmainと一致） |
| 作業のHEAD | `e80936872df45833988fcec45bbe768febd835a0`（baseを含まない） |
| 最新release | `v0.5.566`（2026-12-26T23:32:36Z）。tagのcommit `ec215b5efdbb07afca6a7bc8f89d2a7c21a80b4d`（baseと同じ） |
| tarball | `agent-skill-chain-0.5.566.tgz`（1414220 byte）sha256 `1c61511ef7de2db944d6c02316b678d5c807644e256196e849b64f5bd3bf66d3`。SHA256SUMS・GitHubのdigestと一致、収録のpackage.jsonの`version`は0.5.566、`source-commit.txt`はtagのcommitと一致 |
| Host | claude 2.1.353 |
| Node・Git | Node v24.22.3、Git 2.50.1 |

| 種類 | 番号 | 状態 | 詳細 |
| --- | --- | --- | --- |
| Issue | #2595 | OPEN |  |
