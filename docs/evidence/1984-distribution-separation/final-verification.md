# 利用者に届くASCの最終確認（#1984）

利用者のprojectへ実際に導入したASCに、ASCを作る側の記述が残っていないかを確かめた記録。配布物ではない。

## 対象

- 新版：main `f758c5a1e`（#1985・#1986・#1990 のmerge後）に、この変更（検査の追加と下の検閲の是正）を加えたcheckoutから `scripts/pack-candidate.mjs` で作ったtarball。
- 旧版：#1984 着手前の main `674b4331a` から同じ方法で作ったtarball。

## 隔離環境での導入

`node:20.19.5-bookworm` のcontainerを `--network none` で起動し、tarballを新しい一時prefixへ `--offline` で導入して、新しい利用者projectのworktreeへ `project-assets --register-skill --register-claude-skill --apply` した。

| 確認 | 結果 |
| --- | --- |
| 新規導入 | 305ファイルを配置（終了値0） |
| 導入結果の機械的な走査（`scripts/check-distribution-text.mjs <導入先>`：Issue/PR番号、受入記録、非公開の評価記録名、開発repoにしかないpath） | 0件 |
| CLIの出力（`--help`・`capabilities`・`start`・`resume-context`・`resume-context --hook`・`worktree-create`・`probe-native`）の同じ走査と、`evaluation`・`評価`・`releaseReady`・`受入`の検索 | 0件 |
| 旧版を導入した利用先を新版へ更新 | `RELEASE_READINESS.json`（managed-runtime配下と直下）・ADR 0001・0002 が削除された（差分表示にも削除予定として出る）。旧版にあった `src/merge-guard.mjs` も既存の撤去の一覧どおり削除 |
| 旧版の導入後に利用者が `RELEASE_READINESS.json` を編集していた利用先を更新 | 終了値2（競合）で停止。編集した内容は残り、何も削除されない |

## 導入結果の検閲

導入結果のうち文書として読まれるものを3つ（Skill 46ファイル、文書・CLIの出力・Host用の入口 48ファイル、仕様書の雛形 57ファイル）に分け、`host-session claude`（`--restricted --tools Read,Glob,Grep`、新しいContext、モデルopus）に全文を読ませた（計151ファイル。305ファイルとの差は、managed-runtime配下のコードと、Skill本文の重複配置・Host用の入口の重複分）。そのうえで作る側の経緯・採否の基準・未配布資料への誘導・受入記録・作る側の計測/記録の作法・開発者向け手順を探させた。

| 対象 | 指摘 | 主なもの |
| --- | --- | --- |
| Skill | 5 | 独立レビューのたびに対応版と実検証の対象をPRへ記録させる文、依頼が無くてもCI構成の見直しや委譲時の記録を行うと読める文、ASC自身の試行結果 |
| 文書・CLIの出力・Host用の入口 | 12 | `USAGE.md`の「観測usageを保存する」、版番号付きの撤去の経緯、以前の上限の経緯、入力例の評価時の名前、受入の状態として読める見出し、作る側の評価の作法として読める導入後の確認 |
| 仕様書の雛形 | 0 | — |

17件すべてをこの変更で是正した。是正後のcheckout（`010d9ab25`）からtarball（sha256 `9baed3e2…`）を作り直し、上の隔離環境での導入・更新・走査をやり直して同じ結果（305ファイル、走査0件、更新で撤去、編集済みは停止）を確かめた。是正した箇所の再確認は、このPRの独立レビューで行う（各指摘の「直し方の案」に沿い、利用者向けの規則・制限の意味は変えない。依頼された場面に限る条件を足したものを含む）。Issue/PR番号、開発repoにしかない資料への誘導、ASC自身の採否の基準、受入・release判定の記録は、3つとも0件。

費用：3つ合わせて約3.2 USD、出力約3.6万tokens、並列で約2分。

## 振る舞いの確認

使い捨ての利用者project（小さなNodeのlibrary、`AGENTS.md`に配布の文例、Claude Code用の入口を登録）で、新しいClaude Code（sonnet、`--setting-sources project`、hook無効、Bashは許可した命令だけ）に「入力検証を足してテストも」という普通の依頼を1件ずつさせた。

| 版 | 結果 |
| --- | --- |
| 新版 | ASCの手順どおり専用worktreeを作り、`start`で規約を確かめ、実装・テスト・commitまで完了。約62秒、約0.30 USD |
| 旧版 | 専用worktreeで実装まで進んだが、`cd`を含む命令が許可外でテストの実行に届かず未完了。約47秒、約0.26 USD |

どちらの版でも、依頼していない比較・計測・効果の評価は行わなかった。最初の試行は`--restricted`でproject設定が読まれずASCが使われなかったため無効とし、起動条件を直してやり直した。旧版の試行は検証の許可設定のために完了しておらず、旧版との比較としては不完全。小さな依頼1件では、利用者から報告された振る舞い（頼んでいない比較で採否を決める）は旧版でも現れにくく、この確認は新版で悪化していないことの確認にとどまる。

## 残るもの

- コードのコメントのIssue番号・経緯は #1984 の対象外。
- 意味で読む混入は機械的な検査では見つけられない。`scripts/check-distribution-text.mjs` は形式で分かる混入だけを止める。
- 番号の形式のうち、`#`だけの3桁（`#333`等）は雛形の色の値と区別できないため検出しない（4〜5桁と、`PR`・`Issue`付き、IssueやPRのURLは検出する）。
- コードが出力する文は、`--help`と`capabilities`の出力だけを必須テストで検査する。他のコマンドの出力は、この記録の1回の確認にとどまる。
