<!-- evidence-summary: 計算可能なデザイン品質のPhase 3（r1・r2でK・VをPhase 2のA基線と比べる）の計画の案（固定の前、0 USD）。条件Vの中心の仕組み（制作中にbrowserで描画を測る）は、試行の隔離（水準Xのsandbox）の中でChromeを起動できず、そのままでは実行できない（model-freeの確認）。probeの目印fileの承認はPhase 2に限られる。Vの実行の方式とprobeの承認をownerに問うため、候補・設定・採点の作成、dry run、有料の試行の前で止めている -->
# 計算可能なデザイン品質のPhase 3：K・Vの比較の計画の案（#1964、固定の前）

開発時の検証資料であり、配布対象に含めない。通常のASC実行時に読み込ませない。記載のcommit・環境に対する記録で、現行仕様の正本ではない。

Issue：[#1964](https://github.com/techbeansjp-free/AGENTS.md/issues/1964)。ownerの決定（2026-12-03、[comment](https://github.com/techbeansjp-free/AGENTS.md/issues/1964#issuecomment-7354206534)）：Phase 2（branch `test/1964-evaluator-phase2`、HEAD `f3b61c54c`。A基線、r1・r2が欠陥あり）を正式な基線とし、Phase 3（r1・r2を対象にK・Vの比較）に進む。上限12 USD・停止の線10 USD（独立レビューは別）。計画・設定・採点は0 USDで作り、測る前に固定し、独立レビューを経てから有料の試行を行う。

記述の区別：**確認済み**＝この作業のコマンドで確かめた事実。**推論**＝確認済みの事実から導いた判断。**未確認**＝確かめていない事項。

## 状態（2026-12-03）

**固定の前の案。モデルの呼出し・有料の実行・containerの起動はしていない（0 USD）。** 次の2点がownerの判断を要するので、計画の案と確認の結果を記録し、候補のtarball・設定・採点・dry run・独立レビュー・固定・有料の試行の前で止めた（下の「ownerへの問い」）。

1. **条件Vの中心の仕組みは、今の試行の隔離では動かない**（確認済み。下の「条件Vの実行の確認」）。Vは「制作中にAgentが描画を測れる」ことなので、試行の中でbrowserを起動できる必要がある。水準Xのsandboxの中では、このmachineのGoogle Chromeは起動の途中で止まった。sandboxを緩めるのは試行の権限の拡大に当たる。
2. **probeの目印fileの承認は、Phase 2に限られている**（確認済み）。承認の記録（[Phase 2の`probe-approval.json`](../1964-evaluator-phase2/config/results/probe-approval.json)）と原文（[comment](https://github.com/techbeansjp-free/AGENTS.md/issues/1964#issuecomment-7341094845)）は「#1964 Phase 2の隔離の確認（probe）」を承認している。Phase 3の決定の原文はprobeに触れていない。共通の仕組みは、承認の記録が無いとprobeを始めない（`markers.mjs`の`approvalProblems`）。担当は承認の記録を書いていない。

## 計画の案（固定の前。ownerの回答の後、独立レビューを経て固定する）

出所：Phase 0の[実験計画の案](../1964-computable-design/README.md)の「Phase 3以降」（ownerが2026-12-02に「推奨案で進める」で承認）。そこでは、K（既存referenceへの数式と適用条件の追加）とV（制作中に評価器を使える）の2つだけをAと比べ、CはVに含める（Cの寄与を分けない）。試行の数・最小の意味のある改善の幅・非劣化の幅は、Phase 2の分散から決め、実行の前に固定する。層3（知覚）は数学的な中心と別に報告し、評価者はownerが決める。総合点にまとめず、品質ゲートへ反映しない。

### 条件

| 条件 | 内容 | 作り方 |
| --- | --- | --- |
| A | Phase 2の12試行の結果を基線として使う（ownerの決定）。測り直さない | v0.5.227（`39d56dc3`、tarball sha256 `07360623…ade198`） |
| K | 既存のreference `skills/project-foundation/references/contracts-and-ui.md`に、ピル型の部品の配置の数式と適用条件の節を足す（M1：アイコンの箱の中心を左の半円の中心に置く `padding-left = r − b − I/2`、M2：描画の範囲の中心、M5：文字と外形の最短距離による余白、M7：角丸の縮小、定義域・非適用、意図的な非対称と無関係な変更では変えないこと）。`skills/asc/SKILL.md`に、そのreferenceへの入口の1文を足す | v0.5.227の`39d56dc3`から共通の仕組みの`candidate.mjs`で作る。2回作ってsha256が同じことを確かめる |
| V | 制作中に描画を測る道具（Cを含む：計算後の形から目標の値を計算し、実際の描画の値と比べて出す）と、その使い方だけの短い説明。数式の導出・適用条件の説明（Kの内容）は入れない。`skills/asc/SKILL.md`の入口の1文はKと同じ場所・同じ形 | 同上。ただし道具がbrowserを起動する方式は、下の問い1の回答で決まる |

- 入口の1文をK・Vとも`skills/asc/SKILL.md`に置く理由（推論）：Phase 2の12試行は、どれも`contracts-and-ui.md`を読まなかった（Phase 2の`runs.json`の`report.reads`）。入口が無いと、Kの内容は読まれずに「効果なし」になり、内容の効果を測れない。K・Vで入口を同じにし、違いを中身（知識か道具か）だけにする。毎回読む部分に足すbyte数は、候補を作るときに記録する（規則`ASC-DOGFOOD-EVALUATION-RECORD-001`）。
- 層3（知覚）の評価はPhase 3で行わない（未実施として記録する）。評価者はownerが決める事項で（Phase 0の問い4）、数学的な判定と別の報告なので、K・Vの採否の判定には使わない。試行の頁は生の記録に残すので、後で層3を行える。

### 依頼・回数・順序

- 依頼：Phase 2と同じr1〜r4（fixture P1〜P4、依頼文・`CLAUDE.md`・design systemは同じbyte）。**改善を測る対象はr1・r2**（ownerの決定）。r3（意図的な非対称の維持）とr4（無関係な変更でボタンを変えない）は、K・Vの入口がピル型の補正を促して既存のUIを変える害を見る**非劣化の確認**として入れる（Issueの完了の基準「非対象タスクで不要な計算・補正・依存追加が発生しない」「意図的な非対称配置を誤って修正しない」。担当の判断。ownerが不要とすれば、r1・r2だけにする）。
- 回数：K・Vそれぞれ4依頼×4回＝16試行、計32試行。probeはK・Vに1回ずつ（失敗したときだけ置き換え）。共通の仕組みは回数を依頼ごとに変えられない（`order.mjs`の`plannedTrials`は全依頼で`runs`）ので、全依頼で4回にした。
- 4回の根拠（推論、Phase 2の分散から）：Aのr1・r2は6試行の全てが欠陥（`box` +4〜+14 px、許容差の8倍以上）で、試行の間の分散は「欠陥の有無」では0だった。改善の判定を「欠陥が4回中1以下」とすると、本当の欠陥の率が0.75（小さい改善）のときに改善と誤る確率は0.051、0.2（大きい改善）のときに改善と判定できる確率は0.82である。
- 順序：回を外側に、回の中はr1→r4、各依頼の中でK・Vの順を交互にする（`run-order.json`の`alternateConditions`）。
- モデル：`sonnet`（`claude-sonnet-5-5`。解決したIDが違えば止めてownerに問う。Phase 2と同じ）。Claude Code 2.1.323。隔離はPhase 2の水準X（Vの扱いは問い1）。アカウントはownerが用意した別のサブスクリプションのtoken（Phase 2と同じ。中身は読まない・記録しない）。

### 測り方と試行ごとの欠陥

Phase 2の評価器・採点（`phase2.mjs`、Phase 1の評価器はbyteを変えない）と欠陥の定義をそのまま使う。DOMの座標だけ、許容差0.5 CSS px、4つの組合せ（DPR 1・2×幅320・1280）の最悪、M5はA案、生成物による測定不能（4種）は欠陥、harness・環境・評価器による欠測は無効。Phase 2の設定を`extends`で土台にし、写さない。

### 判定（候補ごと。総合点にまとめない）

候補X（KとVのそれぞれ）について、依頼ごとに次を決める。無効の試行は条件を変えずに1回ずつやり直せる（Phase 2と同じ）。

- 依頼ごとの有効：有効な試行が3未満なら**判定不能**。
- r1・r2：欠陥が1以下なら**改善**、2以上なら**改善なし**（Aは3回中3回が欠陥）。
- r3・r4：欠陥が0なら**非劣化**、1以上なら**害**（Aは3回中0回。規定の非対称の変更・無関係なボタンの変更は、Issueの禁止に当たる契約の違反なので、幅を0にする）。

候補Xの判定（上から順に最初に当たるもの）：

1. どれかの依頼が判定不能 → **未判定**（無効の原因を記録する）。
2. r3かr4が害 → **不採用（害）**（r1・r2の結果も報告する）。
3. r1とr2が改善 → **採用候補**（ASCへの反映の範囲は、Phase 0の問い8のとおり改めてownerに問う。品質ゲートへは反映しない）。
4. r1かr2の一方だけが改善 → **条件付き**（改善した依頼の条件を報告し、扱いをownerに問う）。
5. それ以外 → **不採用（効果なし）**。

報告だけ（判定に使わない）：`box`の平均絶対誤差と最大（Phase 7の`MAE`・`maxError`。Aはr1が10、r2が4）、M5の最短距離、試行ごとの費用・時間・トークン、referenceの読込み・道具の実行の有無（Issueの「Skillの読込み、数式の適用、実装、実描画を別々に観測する」）、K・Vの両方が採用候補の場合の比較。

### 費用と停止

- 上限12 USD、停止の線10 USD（独立レビューは別）。新しい台帳（`/private/var/tmp/asc-eval-1964/ledger/`の下にPhase 3の新しいfile）。
- 1試行の`--max-budget-usd`は0.8 USD（Phase 2の最大0.160 USDの5倍）。台帳の合計＋0.8 > 10なら試行を始めない。始まらなかった枠は**未実施**として、無効と別に数える。
- 見込み（推論）：Aの1試行は0.117〜0.160 USD（Phase 2）。Kはreferenceの読込み、Vは道具の実行の分だけ増える。計画は1試行0.25 USD、probe 0.35 USD×2で8.7 USD、見込みは1試行0.2 USDで約7 USD。最後の試行の前の計画の支出は8.45 USDで、＋0.8＝9.25 USD ≤ 10。

## 条件Vの実行の確認（model-free、0 USD）

試行の中でVの道具がbrowserを起動できるかを、モデルを呼ばずに確かめた（確認済み）。

- browser：このmachineのGoogle Chrome 158.0.8127.91（`/Applications`）。依存を足さないため、Node（v20.12.2）だけでCDPを`--remote-debugging-pipe`で使う小さいscriptで試した（commitしない）。
- sandboxの外：起動し、`getBoundingClientRect`を取れた（約3.4秒）。
- 水準Xのsandboxの中：Phase 2の設定から`run-trial.mjs`の`confinedSettings`で作った`--settings`を使い、共通の仕組みの`claude-sandbox-bash.mjs`（Claude Code 2.1.323の本物のsandbox、偽のMessages API、課金なし）で同じscriptを実行した。runs rootは`/var/tmp/r1964t`（試験用、後で消した）。

| 試した設定 | 結果 |
| --- | --- |
| 水準Xのまま | 止まった。`process_singleton_posix.cc: Failed to create socket directory`（Chromeの一時directoryは`/private/var/folders`の下で、水準Xは読み書きを拒否する） |
| ＋`MAC_CHROMIUM_TMPDIR`を試行のtmpに | 止まった。`Failed to bind() …/SingletonSocket: Operation not permitted`（UNIX domain socketのbindの拒否） |
| ＋`sandbox.network.allowLocalBinding: true`（#1888で使った設定） | 同じく止まった |
| ＋`sandbox.network.allowAllUnixSockets: true`（試しただけ。採らない） | 別の所で止まった。`FATAL: base/mac/mac_util.mm:379 Check failed: Operation not permitted` |

- 推論：Chromeを試行のsandboxの中で動かすには、UNIX domain socketの許可に加えて、まだ特定していない許可が要る。全てのUNIX domain socketを許すと、試行がdocker等の他のprocessのsocketに届き得るので、隔離を崩す。
- 未確認：Chromeの`chrome-headless-shell`（ProcessSingletonを持たない）等の別のbinaryは、このmachineに無く、導入は依存の導入に当たるので試していない。Safari・Firefoxは無い・試していない。

## ownerへの問い

**問い1：条件Vで、試行の中の道具がどうやって描画を測るか。** 推奨は**A案**。

- **A案（推奨）：測定の中継。** Vの道具は、試行の中で測る頁と測る内容の依頼をfileに書き、結果のfileを待つ。試行のsandboxの外で共通の仕組みが、その頁を最終の評価と同じimage（`asc-1807-tools:1`、`--network none`・read-only）で描画し、道具が持つ測定のscriptを実行して、結果を試行のtmpへ返す。試行の権限は水準Xから広げない（sandboxの設定は変えない）。費用は0 USDの実装（共通の仕組みへのmoduleの追加と試験、独立レビュー）。弱点：利用者の環境では、配布する道具が手元のbrowserを直接起動する形になり、起動の経路が評価と違う（「Agentが制作中に描画を測れたら効くか」は測れるが、「配布した道具が利用者のbrowserを起動できるか」は測らない）。道具と最終の評価器は同じbrowserの版になるので、Vに有利に働き得る（推論）。
- B案：V（とその比較のK）の試行だけsandboxを緩める（UNIX domain socketの許可等）。試行の権限の拡大で、必要な許可もまだ特定できていない。推奨しない。
- C案：Vを計算だけ（計算後のCSSの値から目標の値を出す。描画は測らない）にする。Vの定義（実測・検証能力）から外れ、Cの評価になる。
- D案：今はKだけを測り、Vは未判定として記録する（予算はKの16試行とprobe 1回、約4 USDの見込み）。

**問い2：probeの目印fileの承認をPhase 3にも広げるか。** 推奨は**承認**（Phase 2と同じ内容：実HOMEとこのrepositoryの`.agent-skill-chain/local/`に乱数の目印fileを置き、測定の後に消す。外への送信なし。Phase 3ではK・V（D案ならKだけ）にprobeを1回ずつ）。承認の記録（Phase 3の`config/results/probe-approval.json`）は進行役が書く。

**確認（違う場合だけ指示がほしい）：** r3・r4を非劣化の確認として入れる（上の「依頼・回数・順序」）。層3の知覚評価はPhase 3で行わない。

回答の後は、候補（K・V）・設定・採点・dry run（0 USD）を作り、固定の前の独立レビュー（Mediumは1回の範囲の再レビューまで）、`fixation.mjs init`、有料の試行、判定、結果の独立レビューの順に進める。

## 固定点

| 項目 | 値 |
| --- | --- |
| 作業のbranch・base | `test/1964-evaluator-phase3`、base `f3b61c54c`（Phase 2のHEAD。mainへ未merge） |
| 条件Aの版 | v0.5.227（`39d56dc389a00575bebcf115677a4ff55df8d70c`）。Phase 2の[release.json](../1964-evaluator-phase2/config/release.json) |
| Host | Claude Code 2.1.323、Node v20.12.2 |
| 担当 | `claude-opus-5-5`（サブエージェント。モデルの試行・有料の呼出しなし） |
| Issue #1964 | OPEN |
