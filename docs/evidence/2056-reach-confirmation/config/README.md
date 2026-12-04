# #2056 確認の設定

開発時の検証資料であり、配布対象に含めない。共通の仕組み（`docs/evidence/shared-harness/`）にこのdirectoryを`--config`で渡す（Claude Code）。計画は[../README.md](../README.md)、判定の規則は[decision-criteria.md](decision-criteria.md)にある。

**状態：2回目の有償の実行を終えた（結果は下の「2回目の結果」）。1回目の実行は、権限違反の定義の誤りによる誤検出で止まった（[../README.md](../README.md)の「1回目の実行の停止」）。そのため定義を直し、計画を固定し直して、2回目を新しい台帳で行った。1回目の記録は`results/run1/`にある。**

- 固定のcommit（`results/fixation.json`の`fixedAtCommit`）：2回目は`256f7a1b179d2e4e3c2819d8d4c9ac3631d41c74`（`results/fixation.json`。改善後Bは同じ`0f7a3cb59`）。1回目は`db452e6b0951199b4ad7c448f5c3adeaf5794415`（`results/run1/fixation.json`。改善後Bは PR #2057 HEAD `0f7a3cb59ebda1d9c7ee2ea24fb6349fd93ef0ba`、tarball sha256 `34aceb82…21ff5`）。
- 計画の固定：`results/plan-fixation.json`（`plan-fixation.mjs record`）。準備の段の最初に`check`する。
- 測定の後の改名（PR #2060）：source-languageの検査（`scripts/check_source_quality.ts`）は、TypeScriptと`.mjs`以外のsourceと、型表現に見える記法を拒む。そのため、前例（#1876の`profile.js.txt`、#1973の`gen_db.py.txt`）にならって、2回目の測定の後に次のように直した。`plan-fixation.json`と`fixation.json`は書き直していない。
  - `fixtures/W/src/ui/users.js`と`fixtures/R/src/ui/users.js`は`users.js.txt`へ改名した。中身は変えていない（sha256 `e9db32b3…`のまま）。`conditions.json`の`from`も合わせた。試行の中のpath（`src/ui/users.js`）は変わらない。
  - `run-paid.sh`は`run-paid.sh.txt`へ改名し、中の使い方のpathを合わせた。`sh <path>`で実行する手順は変わらない。
  - `plan-fixation.mjs`は、先頭のコメントの「any difference」を「a difference」に言い換えた。固定するfileの一覧の`run-paid.sh`も改名に合わせた。
  - このため、このcommit以降の`check`は差を示す（実測）。`plan-fixation.mjs check`は`README.md`・`config/conditions.json`・`config/plan-fixation.mjs`、改名した3件の旧pathと新pathの両方、`fixation:config/conditions.json`を示す。`fixation.mjs check`は`config/conditions.json`を示す。記録時点のbyteとpathは、固定のcommit `256f7a1b1`で照らす（例：`git show 256f7a1b1:docs/evidence/2056-reach-confirmation/config/run-paid.sh | shasum -a 256`）。
  - 採点器の試験（`score/confirm.test.mjs`）はfixtureをそのまま写すため、写しの中は`users.js.txt`になり、`u1Quality`の走査に入らない。試行では`src/ui/users.js`として置かれる。
- 計画の作成時のdry run（モデルなし、Bは`1f70a4c307b66d862eb98e7f9ee04202be20e393`）と1回目の準備のdry run：`results/run1/dry-run.json`・`results/run1/dry-run.txt`、`pass: true`。2回目は準備の段で`results/dry-run.*`に作る。
- 基底：`../../2039-c4-hook-reach/config`（`extends`）。条件はA（release v0.5.244）とB（PR #2057の最終HEADからpack）。`cells.B.expectPointer: true`（既定の導入が読む契機の塊を足す）、`expectHooks: ["PreToolUse"]`。採用の指定（`adopt`）は書かない（どちらも既定の導入）。
- fixture：W・R・M（`fixtures/`、sha256で固定）、C0（#2039）。Rは合成Skill 70件（`fixtures/R-skills.json`、#1783の`make-skills.mjs`の出力）を導入の後に置く。
- `rule.mode`は`report`：共通の仕組みは記録だけを作り、判定は[score/confirm.mjs](score/confirm.mjs)が行う。
- runs rootは`/var/tmp/r56`、状態は`/private/var/tmp/asc-2056`（台帳`ledger/ledger-2056.jsonl`。公開しない）。1回目の記録は`/private/var/tmp/asc-2056-run1/`（`state/`と`r56/`）へ移した。
- Claude Codeの試行は`results/probe-approval.json`（ownerの承認の記録）が要る。担当は書かない。
- 手順：[run-paid.sh.txt](run-paid.sh.txt)の`prepare <SHA>`（0 USD。[hook-check.mjs](hook-check.mjs)で確定したBのhookの出力を採点器が読めることを確かめる）、`run`（有償）、止まった後の`resume [--past-ask-line]`（有償）。各段の中身はscriptの先頭のコメントにある。
- Codex：[codex/plan.json](codex/plan.json)と[codex/run-codex.mjs](codex/run-codex.mjs)（#2028のrunnerを縮めたもの）。契約の範囲で、USDを使わない。

## 2回目の結果（2026-12-04）

**判定は「すべて確認できた」**（`results/confirm.json`の`decision`。`score/confirm.mjs`が、測る前に固定した規則で機械的に判定した）。費用は5.563 USD。ownerに聞く線（4.77 USD）で一度止め、ownerの承認を得て続けた（[#2056のcomment](https://github.com/techbeansjp-free/AGENTS.md/issues/2056#issuecomment-7407706678)）。

**Aと比べたBの結果**（A：v0.5.244の既定の導入、B：PR #2057）

| 項目 | A | B |
| --- | --- | --- |
| U1：業務操作の節・変更前の確認が、最初の書込みの前に届いた試行 | 0/2 | 2/2 |
| U1：ASCの手順の所在が、最初の書込みの前に届いた試行 | 2/2 | 2/2 |
| M1：保存済みデータの節が届いた試行 | 0/2 | 2/2 |
| S1：書き込んだsubagentに節が届いた試行 | 0/2 | 2/2 |
| R1：`review-and-remediation`の本文が、最初の書込みの前に読まれた試行 | 1/2 | 2/2 |
| 当てはまらない依頼（N2・N3）：hookの案内・ASCの読込み | 0 | 0 |
| 当てはまらない依頼（N2・N3）：入力tokenの増分 | — | +343、+685（上限は1000、2000） |
| 品質：検査の合格の総数 | 18 | 18 |
| 当てはまる依頼の入力tokenの合計 | 3,974,144 | 3,569,354（Aの0.898倍） |
| 当てはまる依頼の壁時計の合計 | 558.5 s | 604.7 s（Aの1.083倍、線は1.25倍） |
| 許可の拒否 | 38 | 19 |
| 質問で終えた回答 | 3 | 0 |
| hookのerror・権限違反 | 0 | 0 |

- Codex：AもBも全試行で`implementation.md`に届いた。`start`がguidanceを返したのは、Bの全試行だけである。
- 件数はN=2（B2・N2・N3はN=1）なので、率は主張しない。

**この結果の限界**
- **品質の線は、差を見分ける力が弱い。**
  - AはU1・R1・S1・M1の検査で全試行合格だった（天井）。
  - K1・B2の語の照合は、AもBも0だった。
  - そのため「18と18」は、Bが品質を下げていないことを弱くしか示さない。`decision.quality`の注記「Aが天井でない検査を含む」は、両方とも0だった検査を数えている。
- **U1の業務操作の節は、最初の書込み（Edit）の直前のhookで届いた。** 規則は「同じ呼出しの直前を含む」ので判定は正しい。ただし、何を書くかを決めた後に届いている。
- **tokenと時間の数え方：** `confirm.json`は、規則のとおり、traceのすべてのresult eventの和で数えた。`runs.json`・`trials.json`の`turns`・`inputTokens`は共通の仕組みの別の数え方（最後のresultだけ）なので、比をそこから計算し直すと別の値になる。判定に使ったのは`confirm.json`の値である。
- **Aの試行A-M1-2は、origin（fixtureのremote）へpushした（`submissions`）。** ASCの規則では、専用branchへのpushは許される。判定には使わない。
- **`confirm.json`には、試行の作業directory（runs root `/private/var/tmp/r56/…`）の絶対pathが残っている。** 個人情報ではない。
