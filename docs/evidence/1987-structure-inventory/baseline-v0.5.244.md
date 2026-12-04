# #1987 (e) 基準版の固定と0 USDの隔離導入（v0.5.244）

記録日: 2026-12-04。根拠の決定: [#1987 手順4の後の扱い（Q2 (e)）](https://github.com/techbeansjp-free/AGENTS.md/issues/1987#issuecomment-7398706985)、[手順4の決定](https://github.com/techbeansjp-free/AGENTS.md/issues/1987#issuecomment-7397709286)。

**費用: 0 USD。モデルは一度も呼んでいない**（`claude -p`・`codex`の実行なし）。製品の変更なし。導入の確認はfileの照合だけで行った。

## 結論

- 基準版は**release v0.5.244**に固定した。tagの指すcommitはPR #2043のmerge commit `6d3cc7592f19f13c296d4f648ff97973396707b0`そのもので、手順4の決定の「#2043を含む最初の正式release」に当たる。
- 公開tarballを、隔離した新しいGit projectへ導入できた（導入に使ったNodeはv20.12.2で、tarballの`engines`の対応範囲外。下の表を参照）。`managed-runtime/`の168 fileはtarballと完全に一致した（`cmp`）。既定ではhookが登録されない。
- **基準版Aの有償の基準実測は「未実測」**である。受け皿にする予定だったE1は行わない（手順4の後の決定）ため、実測していない。このfileの値は、固定と導入の確認であり、性能・費用の測定値ではない。
- 後続の文書変更（(b) 読取り`gh`の許可設定の案内、(d) `v05/USAGE.md`の内部名の言い換え）は、**この基準版より後の変更**である。基準版には含まれない。

## 固定した値

| 項目 | 値 | 確かめ方 |
| --- | --- | --- |
| tag | `v0.5.244`（release、draft・prereleaseではない。公開 2026-12-04T02:04:49Z） | `gh release view v0.5.244` |
| tagのcommit（完全SHA） | `6d3cc7592f19f13c296d4f648ff97973396707b0`（PR #2043 `feature/2039-c4-hook-reach`のmerge commit。2026-12-04T11:03:41+09:00） | `git rev-parse 'v0.5.244^{commit}'`と、releaseの`targetCommitish`と、asset `source-commit.txt`の3つが一致 |
| tarball | `agent-skill-chain-0.5.244.tgz`（391,025 byte） | `gh release download v0.5.244` |
| tarballのsha256 | `4e69f289002ebfc7a1e120351d87881ba833c15fd93fff6ce0f47fbc69382bbc` | 下の3か所が一致 |
| 照合1 | releaseの`SHA256SUMS`（asset自体のdigest `7c3b3ccc9f35cd0985ca3e8b3631a9378d51b3efd0da5f09639db474631c9122`）に同じ値 | `shasum -a 256 -c SHA256SUMS`でOK |
| 照合2 | GitHubが報告するasset digest `sha256:4e69f289...382bbc` | `gh release view --json assets` |
| 照合3 | ダウンロードしたfileを手元で計算した値 | `shasum -a 256` |
| 内部の版 | `package.json`の`version`は`0.5.244`、導入後の`.agent-skill-chain/runtime.json`は`{"schema":"asc-runtime/v1","version":"0.5.244"}` | 導入後に確認 |
| Claude Code | `2.1.323 (Claude Code)` | `claude --version`。#1965の評価記録（`trials.json`の`claudeVersion`）と同じ版 |
| 評価用のmodel（計画・**未実行**） | 手順4の計画は`sonnet`。過去の評価（#1965、`docs/evidence/1965-asc-overhead-cut/config/results/trials.json`）で`sonnet`が解決されたID: `claude-sonnet-5-5`。**計画であり、今回は実行していない** | 過去の記録から転記。今回のモデル解決は行っていない |
| 設定 | **C4改のhook（編集・Bashで静的に分かる書込み・`start`の直前に、該当するASCの節を届けるhook）は登録しない（基準版A）**。実装（`edit-context --hook`）はtarballに同梱されているが、Hostの設定へは登録されない。read-trigger（CLAUDE.mdの案内文）も採用しない。projectの`.claude/settings*.json`は作られない | 下の導入結果 |
| Node（導入に使った。基準版の環境として固定する値ではない） | `v20.12.2`。基準版で使うNodeは、tarballの`engines`に合わせて「22.13以上とする予定」であり、決定ではない。22.13以上での導入は未確認。tarballの`engines`は`>=22.13.0`のため、`npm install`が`EBADENGINE`の警告を出した。`project-assets`・`start`はこの版で正常に完了した | 有償評価を行う場合は、Node 22.13以上で再確認する |

`baseline-pin.mjs`の出力（`node docs/evidence/shared-harness/baseline-pin.mjs --release v0.5.244 --issue 1987 --pr 2043 --host claude --markdown`、終了コード0、「すべての項目を読み、照合が一致した」）: 収集 2026-12-04T02:19:38Z、`origin/main`（GitHubのmainと一致）`9b17513fd6d5d71621c4861ff41e82ed7d77acc7`、tagのcommitはbaseと異なる、tarballはSHA256SUMS・GitHub digestと一致・収録`package.json`の`version`は0.5.244・`source-commit.txt`はtagのcommitと一致、Host `claude 2.1.323`、Node v20.12.2、Git 2.50.1、Issue #1987 OPEN、PR #2043 MERGED（head `e2173c93a59e`、merge `6d3cc7592f19`）。上の表の値と一致する。

tarballの`source-commit.txt`の中身は`6d3cc7592f19f13c296d4f648ff97973396707b0`。リポジトリのmainは、tag後にPR #2047などが進んでいる（この記録の基準は、あくまでtagのcommit）。

## 0 USDの隔離導入

手順は[`v05/USAGE.md`（tag v0.5.244の版）](https://github.com/techbeansjp-free/AGENTS.md/blob/v0.5.244/v05/USAGE.md)の冒頭の導入手順に従った。

1. 空の作業directoryに新しいGit repo（`git init`、`README.md`1つをcommit）を作った。最初に`project-assets`を通常のrepoで実行すると、「Use a dedicated Git worktree, or explicitly select isolated-clone」で終了コード1になった（観測）。そのため、そのrepoにASCの`worktree-create`で専用worktreeを作り、そこを導入先にした（導入先のHEADは空の初期commit）。
2. tarballを、新しい専用の一時prefix（`TMPDIR`も専用の`mktemp -d`）へ`npm install --offline --ignore-scripts --no-audit --no-fund --no-save --package-lock=false`で導入した。
3. その一時prefixのCLIで`project-assets <worktree> --register-claude-skill`（差分表示、終了コード0）→ `--apply`（終了コード0）。`--adopt-read-trigger`は指定していない（既定どおり、案内文を足さない）。
4. 導入後に`node .agent-skill-chain/bin/asc.mjs start <worktree>`が`asc-worktree/v1`を返した。同じ`project-assets`を再実行すると、変更0件・競合なし（`applied:false`、`changes:0`）。
5. 一時prefix・npm cache・`TMPDIR`の専用directoryは確認後に削除した。

### 導入されたもの

| 項目 | 結果 |
| --- | --- |
| `.agent-skill-chain/`のfile | 278 |
| `.claude/`のfile | 18（Skill入口17、`agents/asc-independent-reviewer.md` 1） |
| 全体 | 296 file。一覧とsha256は[`baseline/installed-files.sha256`](baseline/installed-files.sha256)（相対path。この一覧fileのsha256は`743616d5cbc2ed1e449d476c555713a5ddf463b9e137b2494f78e2ef3350c4e9`） |
| `managed-runtime/`と展開したtarballの照合 | 168 file中、差0・tarballに無いfile 0（`cmp`） |
| 導入先に作られなかったもの | `CLAUDE.md`・`AGENTS.md`・`.claude/settings*.json`・hookの登録 |

### 主要fileのsha256

| file（導入先の相対path） | sha256 |
| --- | --- |
| `.agent-skill-chain/managed-runtime/skills/asc/SKILL.md`（tarballの`skills/asc/SKILL.md`と同一） | `09417d145280c53024950ca0f7528cd5546213a20c8709ce3d55bcac68d1df98` |
| `.agent-skill-chain/skills/asc/SKILL.md` | `ed387ad4ea66dc13d6f91ea7a44943be50a5b57822f64895444c0059094b9367`（Skill本体の導入先の配置。managed-runtime側のsha256とは別の値で、`.claude`の入口はこちらを指す） |
| `.claude/skills/asc/SKILL.md`（Claude Codeの入口。本体への相対リンクのみ） | `a4fcb0accab4a11716cec067c24ddec9858ec9a35db26e453d71591cb96c0858` |
| `.claude/agents/asc-independent-reviewer.md` | `e5cc7e6fe3e263d64f5964fb60daaab1e96bcada35a84788f0474a7e3155d2e4` |
| `.agent-skill-chain/runtime.json` | `96669ad1ca290fce852056adfababcb167b8df62eebba353af6161d5d9d87775` |
| `.agent-skill-chain/distribution.json`（`registeredHosts: [".claude"]`） | `0d9fdbfa8900293f30152bc5f2d9cf4cae50476b83ea5d69565342690ae857ed`（導入先の絶対pathは含まない） |

### CLAUDE.mdの事実の塊（read-trigger）

`--register-claude-skill`の差分表示は、`CLAUDE.md`の新規作成案を`readTrigger`として示した（`default: claude-md`、現在のfileは`absent`、追記する塊のsha256は`682526be7bc5b243743cd493dbcbd2d0834fd8649cbaae6f93d712aab8be79dc`）。基準版Aでは**採用しなかった**ため、導入先に`CLAUDE.md`は存在しない。採用する条件を評価に含める場合は、別の条件として固定する。

### hookが既定で登録されないこと

- 導入先に`.claude/settings.json`・`.claude/settings.local.json`は作られない（`find`で確認）。`.claude/`の下はSkill入口17とagent 1だけ。
- `project-assets`は利用者のHost設定を書き換えない（`v05/USAGE.md`の記述どおり）。hookの実装（`src/edit-context.mjs`など）と登録例の説明（`v05/USAGE.md`）は配布物に含まれるが、Hostの設定への登録は`project-assets`が行わない。
- このため、C4改のhook（編集・Bashで静的に分かる書込み・`start`の直前にASCの節を届けるhook）は登録されていない。これが基準版Aである。

## 未実測と範囲

- **基準版Aの有償の基準実測: 未実測**（E1は行わない）。今回の導入確認は、費用・時間・品質の測定ではない。
- model IDの`claude-sonnet-5-5`は**計画の値**であり、今回の導入では呼んでいない。有償評価を行う場合は、そのときの解決IDを再確認する。
- 導入の確認は、tarballと導入先のfileの一致、CLIの起動、既定の登録の有無までである。実際のsessionでSkillが読まれるか・hookの挙動は、モデルを呼ばない範囲では確かめていない。
- 基準版Aの権限設定（permission modeなど）は記録していない（今回の導入は権限を変えない既定のまま）。
- 「評価用のmodel（計画）」は、手順4で計画した評価（E1）を指す。E1は行わないため、今後の有償評価のときに再決定する。
- 導入先の`.agent-skill-chain/v05/USAGE.md`のsha256は、tarballの`v05/USAGE.md`と異なる。導入時に相対リンク（例：`templates/…`→`../templates/…`）が書き換えられるためで（`diff`で1行を確認）、`managed-runtime/v05/USAGE.md`はtarballと一致する。
- 開発repoの配布外hook（`asc-guard`）は、導入先に存在しない。

#1991は、この記録を参照する。
