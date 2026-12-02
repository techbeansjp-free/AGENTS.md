<!-- evidence-summary: 開発基盤・ビルド・CI/CDの最適化のPhase 0。ASC自身の導入・起動は約15秒（この機器、各5回の中央値の合計）で遅い工程ではなく、利用者側の律速は未測定。現行Skillは言語に依らない計測・cache・CI構成を既に持ち、不足の候補（設計時のfeedback時間の行、Rust等の技術固有の知識）は効果未実証で製品は変えない。モデルを使わないローカル測定（段1）の計画案とownerへの問いを記録。モデルの実行なし -->
# 開発基盤・ビルド・CI/CDの最適化のPhase 0（#1969）

[#1969](https://github.com/techbeansjp-free/AGENTS.md/issues/1969)の「依存と未決」にある最初の段（実際に遅い工程と新規プロジェクトでの設計判断の実態の把握、現行能力と関連決裁の照合）の記録。製品（`skills/`・`src/`等）は変えていない。モデルの実行・有料の試行・外部OSSの導入・利用者環境の変更はしていない。

各項目に、**確認済み**（この記録の中で実行・読取りをした）、**推論**（確認済みの事実からの判断）、**未確認**を付ける。

## Phase 0の結論

1. **ASC自身の導入・起動は、遅い工程ではない（確認済み、1台）。** この機器で、tarballのofflineの導入が中央値約7.4秒、`project-assets --register-skill --apply`が約5.4秒、`start`が約1.9秒で、合計約15秒（各5回。別の作業が並行していた）。このrepoの実作業の記録（[#1967](../1967-real-usage/)）でも、`asc-v05.mjs`と`git worktree add`のtoolの時間は合計53分で、toolの時間の合計9,305分の0.6%。
2. **ownerが遅いと感じた「開発側」の工程は特定できていない（未確認）。** 利用者のプロジェクト（Rust案件を含む）の依存導入・ビルド・テスト・CIの時間の記録は、このrepoに無い。この機器にはRustのtoolchainも無い。1のとおりASC自身の導入は約15秒なので、遅さは利用者のプロジェクト側（依存導入・ビルド）にある可能性が高い（推論）が、実測で確かめていない。
3. **現行の能力は、言語に依らない部分を既に持つ（確認済み）。** 不足の候補は2つある（推論）が、効果は実証されていない。
   - 新規プロジェクトの先行決定の一覧に、開発時のfeedbackの時間（ビルド・テストの待ち）を扱う行が無い。`verification-optimization`は遅くなってから使う入口になっている。
   - Rust等の技術に固有の知識（sccacheとincrementalの制約、共有target-dirの既知の不具合、既定のリンカーの変化）が配布物に無い。
4. **製品の変更は、この段では提案しない。** 上の候補を入れて利用者の待ちが減るかは測れていない。必要性を証明した場合だけ提案するという#1969の条件を満たさない。
5. **追加の評価が必要。** 完了の基準の1（実際に遅い工程の特定）・8（cold/warm等の比較）は、測定なしには満たせない。まずモデルを使わないローカル測定（段1）を行い、有料のモデル試行（段2）は段1の結果で要否を決める計画を推奨する（[計画案](#追加評価の計画案)）。段1にはRustのtoolchain等の取得・導入（外部OSSの導入）が要るので、ownerの合意の後に行う（[ownerへの問い](#ownerへの問い)）。
6. **#1732の決裁は変えない。** このrepoのCIでは、jobの所要の中央値は`linux`が最長（252.5秒）だが、macOSのrunnerの割当て待ちが300秒を超え、判定できた4つのcommitでは、PRのcheck全体の完了をその待ち（最大705秒）が決めていた。これらはASCを開発する側の事情で、利用者の待ちとは別のもの。記録だけにする。

## 対象と条件

| 項目 | 値 |
| --- | --- |
| 対象commit | main `d05f53767c5f4face32912e514f630742c7ba856`（作業branch `docs/1969-build-ci-phase0`のbase） |
| 最新release | v0.5.209（2026-12-01T21:36:14Z）。`package.json`の`version`（0.5.0）は配布版を区別しない |
| Host | Claude Code 2.1.323。記録を書いたモデルは`claude-opus-5-5`。測定にモデルは使っていない |
| 機器 | macOS 26.7.3、Intel Core i7-1068NG7（8 thread）、メモリ32GB、Node v20.12.2、npm 10.5.0、Git 2.50.1。同じ機器で別の作業が並行していた（負荷は固定していない） |
| 測定日時 | CIと上流の状態は2026-12-01T21:5xZ、ASCの導入・起動は2026-12-01T22:03Z（UTC） |
| 見直しの条件 | ASCの導入経路・`project-assets`・`start`の実装が変わったとき、`.github/workflows/`の構成が変わったとき、`project-foundation`・`verification-optimization`の本文が変わったとき。モデル・Hostの変更は、この記録の測定（モデルを使わない）には影響しない |

## 方法

[#2003](https://github.com/techbeansjp-free/AGENTS.md/issues/2003)の原則のとおり、版・状態・時間の収集はscriptで行い、推論は分類と判断にだけ使った。scriptは`probe/`に置く（shellのscriptは、repositoryの言語の規則で`.sh`を置けないため、`probe/commands.md`に原文を載せる）。

| script | 集めたもの | 結果 |
| --- | --- | --- |
| [`asc-setup-timing.sh`](probe/commands.md#asc-setup-timingsh) | `npm pack`のtarballをUSAGEの手順のとおり専用の一時prefixへofflineで導入し、Git未管理の一時fixtureへ`project-assets --register-skill --apply`、`start`を実行する壁時計 | [`probe/asc-setup-timing.tsv`](probe/asc-setup-timing.tsv)（末尾の5行は、同じscriptで測った、このworktreeでの`start --path docs/evidence/README.md`） |
| [`ci-durations.sh`](probe/commands.md#ci-durationssh)・[`probe/summarize-ci.mjs`](probe/summarize-ci.mjs) | 直近60件のpull_requestのworkflow runの、jobごとの所要時間とrunnerの待ち（jobの作成から開始まで） | [`probe/ci-jobs.tsv`](probe/ci-jobs.tsv) |
| [`upstream-state.sh`](probe/commands.md#upstream-statesh) | #1969のcommentが参照した上流Issueの状態と、関係するツールの最新release | [`probe/upstream-state.tsv`](probe/upstream-state.tsv) |

関連Issueの状態は`gh issue view`、重複の確認は`gh issue list --state open --search`（語：Rust、cargo、sccache、ビルド、開発基盤、project-foundation、verification-optimization、CI 待ち、Docker）で集めた。

## 確認済み

### ASC自身の導入と起動

| 操作 | 5回の値（秒） | 中央値 |
| --- | --- | ---: |
| tarballのofflineの導入（専用の一時prefix） | 7.43・7.35・6.12・6.45・10.05 | 7.35 |
| `project-assets --register-skill --apply`（Git未管理のfixture、配置は2,212KB） | 4.92・5.45・5.42・4.25・11.35 | 5.42 |
| `start`（同じfixture、配置された`.agent-skill-chain/bin/asc.mjs`） | 2.10・1.46・1.92・1.53・2.72 | 1.92 |
| `start --path`（このrepoのworktree） | 2.13・2.03・1.77・1.83・1.67 | 1.83 |

- 全回とも成功した。5回目は全操作が遅く、並行していた別の作業の負荷とみられる（負荷は固定していない）。scriptを直す前の同じ日の測定（commit `5abc0213a`の`probe/asc-setup-timing.tsv`。`start`が失敗したらもう一方の入口で再実行する条件で、全回成功）では、合計は約11秒だった。

- `npm pack`（17.0秒）は配布する側の操作で、利用者はGitHub Releaseのtarballを使う。利用者の時間には入れない。
- tarballの取得（GitHub Releaseからのdownloadと`SHA256SUMS`の照合）は測っていない。
- ASC本体は依存packageを持たない（`package.json`の`dependencies`は空）。ASCのためのビルドは無い。

### 実作業の工程の時間（#1967の再利用）

[#1967の記録](../1967-real-usage/)（このrepoの2026-11-23〜11-30のセッション記録）の工程ごとのtoolの時間から、#1969に関係する行を抜いた。新しい集計はしていない。

| 工程 | toolの時間（分） | toolの時間の合計9,305分に対する割合 |
| --- | ---: | ---: |
| wait（`sleep`・watch・Monitor。CIの待ちと評価の待ちを区別できない） | 2,918 | 31.4% |
| test | 337 | 3.6% |
| asc-cli（`asc-v05.mjs`・`git worktree add`） | 53 | 0.6% |

- waitはCI・評価の待ちを数え、ASCの導入・起動（asc-cli）とは別の工程に分類されている。CIの待ちと評価の待ちの内訳は、#1967でも区別できていない。待ちの減らし方（`sleep`の繰返しをやめる）は#1967で候補になっている。
- このrepoはNode.jsの`.mjs`で、ビルドの工程が無い。このrepoの記録から、利用者のビルドの時間は分からない。
- [#1932](../1932-asc-overhead/)の固定課題（偽のGitHub）は、CI・ビルドの待ちを再現しない（同記録の限界）。#1969の測定には、評価基盤（試行の台帳・採否の規則の固定）だけを再利用できる。

### このrepoのCI（ASCを開発する側。参考）

直近60件のpull_requestのrun（2026-12-01T11:59Z〜21:46Z）。成功したjobだけ。中央値は、偶数件なら中央2値の平均。runnerの待ちは`started_at`−`created_at`で、再実行（attempt 2。`gh run view <id> --json attempt`で確認）のrun 4件では負の値になる（11行）。この負の値も中央値に含めている。

| workflow / job | 成功件数 | 所要の中央値（秒） | p90 | 最大 | runnerの待ちの中央値 | 待ちの最大 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| v0.5 Linux品質検証 / linux | 14 | 252.5 | 281 | 285 | 2 | 24 |
| Native verification assets / Mac native sandbox and dependencies | 10 | 92 | 101 | 125 | 162 | 604 |
| Current Host worktree execution / worktree (windows-latest) | 20 | 73 | 81 | 87 | 2 | 15 |
| v0.5 Linux品質検証 / Host protocol (windows-latest) | 17 | 68 | 75 | 79 | 2 | 14 |
| v0.5 Linux品質検証 / Host protocol (macos-latest) | 14 | 37.5 | 48 | 48 | 5.5 | 604 |
| v0.5 Linux品質検証 / Host protocol (ubuntu-24.04) | 19 | 34 | 41 | 43 | 2 | 14 |
| Current Host worktree execution / worktree (macos-latest) | 14 | 31.5 | 37 | 40 | 4 | 705 |
| Current Host worktree execution / worktree (ubuntu-24.04) | 21 | 19 | 24 | 24 | 2 | 14 |

- jobの所要の中央値では`linux`が最長。macOSのjobの待ちが300秒を超えたのは14件（worktree (macos-latest)で成功14件中5件、Mac native sandbox and dependenciesで10件中5件、Host protocol (macos-latest)で14件中4件）で、8つのcommitにまたがる。
  - 判定できた4つのcommit（c742d2572・6ce722335・07990d9a7・f6a1c9939）では、どれもmacOSのjobが最後に終わり、PRのcheck全体の完了をmacOSのrunnerの待ちが決めていた（例：待ち705秒＋所要36秒。同じcommitのlinuxは待ち3秒＋所要247秒）。
  - 残りの4つのcommitは判定していない。macOSのjobかlinuxのjobが再実行のrunの中にある（778910c00・82a82db9e・f2023ba8e）か、同じcommitのlinuxのrunが60件の範囲に無い（876da4c23）。
  - 比較は、同じcommitのworkflowが同時に作られたことを前提にしている（runの作成時刻は集めていない）。
- 成功以外のjobは30件で、すべて`cancelled`。うち22件がmacOSのjob。`ci.yml`・`worktree-execution.yml`・`native-verification.yml`は`cancel-in-progress: true`で、新しいpushによる取消しとrunnerの未割当てによる取消しは、この集計では区別していない。
- [#1732](https://github.com/techbeansjp-free/AGENTS.md/issues/1732)は、PRで全部を流す・pathでの振り分けをしない・linuxのshardをしない、と決めた（merge後の自動releaseが、merge したPRのheadで全checkの成功を求めるため）。上の値はこの決裁を変える根拠にしない。

### 現行の能力との照合

| #1969の完了の基準の観点 | 現行の配布物 | 判定 |
| --- | --- | --- |
| 律速の計測、cold/warm・同時負荷の区別、条件を揃えた比較 | `verification-optimization`の「検査の保証と費用を分ける」「律速から変更する」 | ある（言語に依らない） |
| cacheと合格の区別、入力の識別、信頼境界、不明なら範囲を広げる | `verification-optimization/references/equivalence-and-reuse.md`「合格の再利用」「cache」 | ある |
| CIのテスト構成（仕事量の削減→分割→後段への移設）、費用・runner | 同reference「CIのテスト構成を設計する」、`github-actions-cost.md`、`github-actions-runners.md` | ある（#1732・#1762で入れた） |
| runtime・依存・lockの版の固定、CIの再現性、共通の入口 | `project-foundation/references/foundation-decisions.md`「ツールと供給網」「共通コマンド」「CIと再現性」、`containers-and-worktrees.md` | ある |
| provider固有機能をAdapter・設定へ閉じる（Cloud Run・VPS等への移植性） | `containers-and-worktrees.md`（HTTP/OpenAPI・OCI・S3互換等の境界、出口コスト） | ある（Fargate等を必須にしていない） |
| 新規プロジェクトの設計時に、開発時のfeedbackの時間を先に考える | `foundation-decisions.md`の表に、ビルド・テストの待ちの行が無い。`verification-optimization`のdescriptionは「CI・ローカル検証の遅さや費用を計測・改善するときに使う。」 | 無い（候補） |
| Rust等の技術に固有の条件付きの知識（sccache・incremental・target-dir・リンカー） | `skills/`にcargo・sccache・moldの記述が無い（`grep -i`で0件）。`v05/`では評価用のscript（`v05/evaluation/repository-graph/phase0.mjs`）が`Cargo.toml`・`Cargo.lock`を扱うだけで、利用者への案内ではない | 無い（候補） |
| 決定的な処理は機械で、AIは判断に | `start`等のCLIと#2003（open）。ビルドの対象選択・cacheの照合は、利用者の既存ツールに任せる | 現行の方針と一致 |

### 関連Issueと決裁

| Issue | 状態（2026-12-01T21:5xZ） | #1969での扱い |
| --- | --- | --- |
| #1957 worktreeのディスク消費と準備時間 | open（並行して調査中） | 境界は[下の節](#1957との境界) |
| #1932 固定課題での全体比較 | closed / completed | 評価基盤（台帳・規則の固定）を段2で再利用。CIの待ちは再現しない |
| #1967 実作業ログの時間・token・品質 | closed / completed | 工程の時間を上で再利用。新しい集計はしない |
| #1965 ASC手順の時間・USD | closed / not_planned | 再開しない |
| #1732 CIのテスト設計 | closed / completed | 決裁を変えない |
| #2003 機械で決められる判定はCLIで | open | 方法の原則として従った |
| #1987・#1991 ASC全体の最適化 | open | #1987のReady順は#1957→#1969→#1973。この順を変えない。#1991は#1969をci-cd-and-automationの関連として参照するだけで、重複は無い |
| #1973 正本と生成 | open | #1969の成果を再利用する側。重複は無い |

open Issueの検索で、cargo・sccacheに当たるのは#1969だけだった。Rust・Dockerは#1957・#1963・#1973にも当たるが、ビルドの最適化を目的にしたIssueは#1969だけ（検索は全履歴の網羅を保証しない）。

### 上流の資料の状態の再確認

#1969のcomment（2026-12-01）が参照した上流の状態を、`upstream-state.sh`で読み直した。commentの記述と食い違いは無い。

| 対象 | 状態 |
| --- | --- |
| rust-lang/cargo#17312（共有`build-dir`で再buildされない） | closed / duplicate（#12516へ） |
| rust-lang/cargo#12516（共有`CARGO_TARGET_DIR`で同名・同versionのpath依存を区別しない） | open |
| rust-lang/cargo#14053（共有target-dirで項目が見つからない） | open |
| rust-lang/cargo#17508（`-Zfine-grain-locking`のdeadlock） | open |
| rust-lang/cargo#5931（利用者ごとの共有cache） | open |
| sccache | 最新v0.20.1（2026-11-24） |
| Rust | 最新1.100.1（2026-11-27） |
| mold | 最新v3.0.0（2026-10-05） |
| cargo-chef | 最新v0.1.78（2026-08-12） |

## 推論

- ownerの「ASCのセットアップ時に開発側が遅い」は、ASC本体の導入（約15秒）ではなく、ASCを入れた後の利用者のプロジェクトの依存導入・ビルド・テスト・CIを指す可能性が高い。
- 並列のAgentが複数のworktreeで同じRust workspaceをビルドする場合、待ちはworktreeごとのcold buildの繰返しと、CPU・メモリ・I/Oの競合で増える。共有target-dirは上流に未解決の誤buildの報告があり、無条件には使えない。worktreeごとのtarget-dirとsccacheの組合せが、最初の比較対象になる（#1969のcommentの候補C）。
- 不足の候補の2つは、`project-foundation`・`verification-optimization`の条件付きreferenceで扱える可能性がある。新しいSkill・Hook・daemonが要るという根拠は、今のところ無い。
- このrepoのCIのmacOSの待ちは、利用者のCIにも起こり得る種類の待ちだが、`github-actions-runners.md`が既に扱う範囲。

## 未確認

- 利用者のプロジェクトで、どの工程（依存導入・型検査・codegen・link・test・CI・runnerの待ち）が律速か。
- ownerが遅いと感じた具体的な案件・環境・時間。
- 新規プロジェクトで、`project-foundation`を使った設計判断にビルドの速さが入っているか。このrepoの記録で新規の基盤選択を扱ったのはフロントエンドの評価（[1880-frontend-stack](../1880-frontend-stack/)・[1888-frontend-tool-selection](../1888-frontend-tool-selection/)）で、どちらもビルドの時間は扱っていない。
- Rust・sccache・mold等の効果と正しさ（このrepo・この機器では測っていない）。上流の作者の測定値は、ASCの測定とみなさない。
- tarballのdownloadの時間、Linux・Windowsでの導入・`start`の時間。
- CIの`cancelled`のうち、runnerの未割当てによるものの件数。
- #1969のcommentのX投稿の本文（commentの時点から変わらず）。

## #1957との境界

| 主題 | 担当 |
| --- | --- |
| worktreeの作成方式（CoW・reflink、`worktree-create`との比較）、作成の時間・容量、作成時の安全性 | #1957 |
| 依存store・`node_modules`・Dockerのcacheの、worktreeごとのディスク消費の実態 | #1957 |
| 作成した後のビルド・テスト・CIの時間、build cache（Cargoのtarget-dir・build-dir・sccache）の効果と正しさ、並行するビルドの資源競合 | #1969 |
| 新規プロジェクトの設計時の開発基盤の判断 | #1969 |

#1969は#1957の結果を待たずに始められる（#1969本文）。共有target-dir等の容量を測る場合は、#1957の物理使用量の測り方（共有blockを二重に数えない）を再利用し、worktreeの作成時間は測らない。

## 追加評価の計画案

推奨案であり、合意前には実行しない。採否の閾値は#1969本文のとおり、測定の後ではなく計画の時点でownerと合意する。

### 段1：モデルを使わないローカル測定

| 項目 | 推奨案 |
| --- | --- |
| 目的 | 利用者側の律速の特定と、候補が正しさを落とさずに待ちを減らすかの判定 |
| 評価対象 | (a) ownerのRust案件1件（優先）、なければ (b) 公開OSSのRust案件2件（単一crateの小さいもの、数十crateのworkspace）を完全SHAで固定。反例として、最適化の要らない小さいRust案件1件（候補が利益を出さず、追加の資源だけを使うことを確かめる）。非Rustの案件で不要な読込み・導入が起きないかは、モデルの判断の問題なので段2で扱う |
| 環境 | この機器（macOS・Intel・APFS）とLinux x86_64の1台。Linuxはownerが既に持つ機器（費用0）か、この機器に既に導入済みの仮想化softwareの上の仮想環境とする（仮想化softwareやLinuxのimageを新しく取得・導入する場合は、それも外部OSSの導入として合意を得る）。有料のcloudやCIのrunnerを新しく使う場合は、改めて費用を示して合意を得る。Rust stable（評価時に版を固定、現時点の最新は1.100.1）とsccache（現時点v0.20.1）を、checksumを照合して専用の`RUSTUP_HOME`・`CARGO_HOME`・prefixへ置く。利用者のglobal設定・lockfileは変えない |
| 比較 | #1969のcommentの候補A（現行stable、worktreeごとのtarget）、B（stable標準の最適化）、C（worktreeごとのtarget＋sccache。incremental単独、sccache＋incrementalなし、`SCCACHE_ALLOW_INCREMENTAL=1`）、F（並行1・2・4 worktree）。D（リンカー）はlinkがwarm buildの20%以上の場合だけ。E（不安定機能）は段1に入れない |
| 場面 | cold、warmの変更なし、関数の内部の変更、公開型の変更、依存の変更、別worktreeの初回、並行2・4 |
| 反復 | 各条件・場面で5回、条件の順を交互にする |
| 正しさのoracle | #1969のcommentの案（同名・同versionのcrateに別の出力、mtimeの逆転、故意のcompile error・test failure、build.rs・proc-macro・環境入力）。cacheなしの独立したbuild・testの結果と照合する |
| 予算 | モデルの費用0 USD。機器の時間は1環境8時間まで、ディスクは100GBまで。超えたら止めて報告する |
| 採否の閾値 | 誤合格（別worktreeの成果の流用、古い成果での合格）が1件でもあれば不採用。失敗の検出は100%維持。そのうえで「変更から検証完了まで」の壁時計の中央値が候補Aより30%以上短く、p90が悪化しない場面が2つ以上あれば採用候補。30%未満なら現行維持。物理ディスクの増加は記録し、+50%を超えれば限定採用の条件を付ける |
| 結果の扱い | 採用候補が無ければ、現行維持として#1969の完了の判断へ進む |

### 段2：モデルの試行（段1で必要になった場合だけ）

段1で採用候補があり、しかも現行のSkillの案内ではAgentがそれを選べないと分かった場合だけ、#1932の評価基盤で「現行のASC」と「条件付きreferenceを足したASC」を比べる。課題はRustの新規プロジェクトの基盤設計と、反例（非Rust（Node等）の案件、最適化の要らない案件）。反例で不要な導入が0件、追加のtokenが+5%以内であることを必須にする。計画（試行数・モデルID・予算の上限）は段1の後に別に示して合意を得る。現時点の目安は15 USD以内。

ベンダー固有（OCI・Cloud Run・VPS・ECS Fargate）の評価は、Goalにそれが必要な案件が出た場合だけとし、段1・段2には入れない。

## ownerへの問い

**#1969の追加評価（段1）を、次の推奨案で進めてよいか。**

1. 遅いと感じた対象：推奨は、ownerがRust案件1件（repositoryの名前か、時間の分かる記録）を示すこと。示せない場合は公開OSSの固定commit 2件で代える。理由：利用者の実際の律速を測るのが#1969の最初の基準で、公開OSSは代わりにしかならない。
2. 段1の実施と、Rust stable・sccacheを専用のdirectoryへ取得・導入すること（外部OSSの導入に当たる）：推奨は許可。環境はこの機器と、Linux x86_64の1台（ownerが既に持つ機器か、この機器に既に導入済みの仮想化softwareの上の仮想環境。仮想化softwareやLinuxのimageの新しい取得・導入が要る場合は、それも含めて許可を求める。有料の環境は使わない）。理由：モデルの費用を使わずに律速と正しさを測れ、利用者のglobal設定を変えない。Linuxの機器を示せる場合は、その機器も教えてほしい。
3. 採否の閾値：推奨は[段1の表](#段1モデルを使わないローカル測定)のとおり（誤合格0件、中央値30%以上の短縮でp90の悪化なし、2場面以上）。理由：単一の場面の大幅な短縮やcache hitの率だけで採用しないという#1969のcommentの規則を、数値にした。
4. 段2（有料のモデル試行）：推奨は、段1で採用候補と案内の不足が両方確認された場合だけ、計画を別に示して合意を得ること（目安15 USD以内）。理由：段1で効く候補が無ければ、案内を足しても利用者の待ちは減らず、モデルの費用が無駄になる。

回答があるまで段1は始めない（外部OSSの導入を伴うため）。仮置きで進める作業は無い。

## 公開した記録

この記録（`README.md`）、`probe/`の収集script（shellの3つは`commands.md`に原文、`summarize-ci.mjs`はfile）と3つの結果（`asc-setup-timing.tsv`・`ci-jobs.tsv`・`upstream-state.tsv`）。生の実行記録（tool log・trace）は含めない。`skills/asc/SKILL.md`は変えていない。
