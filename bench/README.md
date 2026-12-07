# 日常ベンチマーク（#2174）

ASCを改善するたびに、品質・速度・コストを短時間で機械的に確かめる道具。評価にAIを使わず、人も採点しない。開発用の資産であり、配布物（`package.json`の`files`）に入れない。

## Quick

```text
node bench/run.mjs quick
```

1. `fixture/`（小さなnode project）へ、このrepositoryのASC（`--asc`で変更可）を`project-assets --register-claude-skill --apply`で入れた雛形を、OSの一時directoryの新しいdirectory（`asc-bench-*`）に作る。軽い道の設定`{"testCommand": ["npm", "test"]}`も置く。
2. 課題（`tasks/T1`〜`T4`）ごとに雛形を写し、`tasks/<課題>/files/`を重ね、Gitの初期commitを作る。隠した受入test（`hidden.mjs`）は写さない。
3. 各課題を1回、最大4並列で`claude -p "<prompt.txt>" --model sonnet --no-session-persistence --setting-sources project --permission-mode bypassPermissions --output-format stream-json --verbose --max-budget-usd 1`（`ASC_NOTIFY=0`、stdinは`/dev/null`）で実行する。
4. 試行の後に、commitのある作業branch（無ければ`main`）をcloneし、そこへ`hidden.mjs`を置いて実行する。1行目が`[]`で終了値0なら合格。`npm test`の成否も記録する。
5. 表を標準出力へ、JSONを`--out`（既定は作業領域の`result.json`）へ書く。試行のrepositoryと判定用のcloneは消し（`--keep`で残す）、traceと結果は作業領域に残す。

全課題が合格なら終了値0、不合格があれば1、実行できなければ2。`--skip-claude`は初期コードのまま判定する（全件が不合格になることで、準備と判定の経路を無料で確かめる）。

## 記録する実行条件

基準値の有効条件の土台として、結果のJSONの`conditions`に記録する：モデル（指定と、結果に出たmodel ID）、Claude Codeの版、ASCのcommitと未commitの変更の有無、初期コード・課題（指示・追加file）・受入testのsha256、並列数、OS・Node.jsの版、権限mode・設定の読込み元・1試行の予算と時間の上限。

費用・tokenは`claude -p`の結果JSON（`total_cost_usd`、`modelUsage`）から取る。下位のAgent（Agent tool）の分は含まれるが、試行の中で`host-session`等により別に起動した`claude`の費用は含まれない。レート制限の待ちは、traceの`system`/`api_retry`のうち429・rate limitのものの`retry_delay_ms`の合計として分けて記録する（その形のeventが出ない場合は0になる）。時間は試行ごとの実時間（`wallMs`）と、結果JSONの`duration_ms`・`duration_api_ms`を記録する。

## 課題

T1〜T4は#2116・#2161の計測で使ったもの（指示・初期コード・受入testを同じ内容で移した）。

| 課題 | 内容 |
| --- | --- |
| T1 | `src/math.mjs`へ`gcd`を追加（#2161のT1。#2174の構成表の「T1 文書の変更」とは内容が異なる） |
| T2 | `parsePort`の入力の境界 |
| T3 | `canEdit`に共同編集者を足す（認可） |
| T4 | `canDelete`にチームの管理者を足す（認可。元のコードに既定の許可と`==`の比較がある） |

このrepositoryは公開なので、受入testは試行の環境に置かないだけで、秘密ではない。

## 未実装（#2174の後の段階）

T5・T6、ASCなしと現行ASCの基準値の保存と比較、Standard（課題の指定・反復・中央値の比較）。
