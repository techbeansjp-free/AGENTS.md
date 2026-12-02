<!-- evidence-summary: #1969 段1（モデルを使わないローカルのビルド待ち時間の測定）。結論は測定後に記入する（この版は測定前に固定した計画） -->

# ビルド待ち時間のローカル測定（#1969 段1）

[#1969](https://github.com/techbeansjp-free/AGENTS.md/issues/1969)のownerの決定（2026-12-02、Issueのcomment「推奨案で段1を許可」）に従う、モデルを使わない測定の記録。計画の案は[Phase 0の記録](../1969-build-ci-phase0/README.md#段1モデルを使わないローカル測定)にある。製品（`skills/`・`src/`等）と共有file（`docs/evidence/README.md`等）は変えない。モデルの実行・有料の環境は使わない。

各項目に、**確認済み**（この記録の中で実行・読取りをした）、**推論**、**未確認**を付ける。

## 計画（測る前に固定する）

この節と[`probe/plan.json`](probe/plan.json)・[`probe/bench.mjs`](probe/bench.mjs)は、測定の前のcommitで固定した。固定した後に閾値・反復・場面・停止条件を緩めない。測定・照合・集計・判定は`bench.mjs`が行い、推論は計画と解釈にだけ使う。

### 対象（公開OSSの固定commit 2件）

ownerのRust案件は示されていないので、Phase 0の選び方（単一crateの小さいもの、workspace）で公開OSSを2件選び、完全SHAで固定した。

| 対象                                                        | commit                                     | 形                              | Cargo.lockの package数 | 検証のコマンド                              |
| ----------------------------------------------------------- | ------------------------------------------ | ------------------------------- | ---------------------: | ------------------------------------------- |
| [sharkdp/hexyl](https://github.com/sharkdp/hexyl)           | `6ecc29b9c8c84d08a7e860f7f69c22b113b480ea` | 単一crate（lib＋bin＋統合test） |                     68 | `cargo test --workspace --offline --locked` |
| [BurntSushi/ripgrep](https://github.com/BurntSushi/ripgrep) | `3e85c6c148fdce38a99ceeb9d2780dc7b03b4a4f` | 10 crateのworkspace             |                     64 | 同上                                        |

- 依存は測定の前に`cargo fetch --locked`で専用の`CARGO_HOME`へ取得し、測定は`--offline`で行う（網の待ちを測らない）。
- 「worktree」は、取得したcloneから`git clone --shared`で作る別のcheckoutで代える（このrepoのhookが`.worktrees/`以外での`git worktree add`を止めるため）。作成の時間は測らない（#1957の範囲）。
- 反例として計画案にあった「最適化の要らない小さい案件」は、hexylで兼ねる（対象は2件というownerの決定に従う）。

### 条件

| 条件                       | 内容                                                                                                                                                 |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| A（現行）                  | Rust 1.100.1 stable、worktreeごとの`target/`、既定のdev profile（workspaceのcrateはincremental）                                                     |
| B（stable標準の最適化）    | Aに`--config profile.dev.debug="line-tables-only" --config 'profile.dev.package."*".debug=false'`（debug情報を減らす。`Cargo.toml`・lockは変えない） |
| C1（sccache）              | worktreeごとの`target/`＋`RUSTC_WRAPPER=sccache`（同じ条件のworktreeで共有のcache）、`CARGO_INCREMENTAL=0`                                           |
| C2（sccache＋incremental） | C1で`CARGO_INCREMENTAL`を既定に戻し、`SCCACHE_ALLOW_INCREMENTAL=1`（incrementalのcrateはcacheしない）                                                |
| C3（sccache＋basedirs）    | C1に`SCCACHE_BASEDIRS`（各worktreeの絶対pathを鍵から除く）                                                                                           |
| F（並行数）                | 場面S6・S7・S8（新しいworktreeの初回buildを1・2・4並行）として、A・C1・C2・C3で測る。Bは並行の場面を測らない                                         |

- D（リンカー）は、linkが律速の場合だけ。`bench.mjs linkprobe`で、Aの関数の内部の変更（E3と同じ場所、3回）の検証の壁時計にlinkが占める割合を測り（linkerを包むwrapperで各linkの秒数を記録）、中央値が20%以上なら対象とする。対象になっても、別のlinker（mold等）の取得は段1の許可（Rust stableとsccache）の外なので実施せず、要否だけを記録する。E（不安定機能）は除外する。
- sccacheは条件・反復ごとに新しい`SCCACHE_DIR`（空のcache）で始め、専用のport（4391）・`SCCACHE_IDLE_TIMEOUT=0`のserverを起動して、終わりに止める。

### 場面と「変更から検証完了まで」

1つの反復（block）は、1つの条件で次を順に行う。時間は検証のコマンドの開始から終了までの壁時計（変更の適用は一瞬で、時間に入れない）。

| 場面            | 内容                                                                                             | 照合する状態     |
| --------------- | ------------------------------------------------------------------------------------------------ | ---------------- |
| S1-cold         | 新しいworktree（w1）の初回                                                                       | s0（固定commit） |
| S2-nochange     | 変更なしの再実行                                                                                 | s0               |
| S3-fn-body      | 関数の内部の変更（hexylは`Printer::print_bytes`、ripgrepは`crates/core/main.rs`の`search`へ1行） | s3               |
| S4-public-api   | 公開APIの変更（hexylは`src/lib.rs`、ripgrepは上流の`grep-matcher`へ公開関数を追加）              | s4               |
| S5-dependency   | 依存の変更（lockの差替え：hexylは`libc` 0.2.161→0.2.162、ripgrepは`memchr` 2.8.3→2.8.2）         | s5               |
| S6-new-worktree | 別のworktree（w2、固定commit）の初回                                                             | s0               |
| S7-parallel-2   | 新しいworktree 2つ（w3・w4）を同時に。時間は両方の終了まで                                       | s0               |
| S8-parallel-4   | 新しいworktree 4つ（w5〜w8）を同時に。時間は全部の終了まで                                       | s0               |

- 反復は各条件5回。条件の順は反復ごとに回す（1回目A・B・C1・C2・C3、2回目B・C1・C2・C3・A…）。対象はhexylを先に全部、次にripgrep。
- 正しさの照合（毎回）：各状態（s0・s3・s4・s5）を、cacheなし・`CARGO_INCREMENTAL=0`・新しい`target`で独立にbuild・testした結果（exit codeと「test 名前 ... 結果」の集合）を参照にし、全回をこれと照合する。
- 故意の失敗の検出（1回目と5回目のblockの終わり）：FD1 compile errorを入れる、FD2 失敗するtestを足す（w1）、FD3 失敗するtestを別のworktree（w2）だけに足し、w1は合格のままであることを確かめる。

### 正しさの反例（合成fixture）

依存の無い小さなworkspace（`core_lib`・proc-macroの`oracle_pm`・build.rsを持つ`app`）を`bench.mjs`が生成し、条件ごとに1つのcacheを全caseで共有して、次を確かめる。期待値は構成から決まり、REF（毎回新しい`target`、cacheなし、incrementalなし）でfixture自体の妥当性も確かめる。値はすべてlib（cacheされ得るrlib）に埋め込み、testが表示する。sccacheの条件では、各手順の後のhitの累計を記録する（cacheが実際に使われたかの手掛かり）。

| case | 内容                                                                                                                                  |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------- |
| O1   | 同名・同versionのcrateが、別のworktreeで別の値を返す                                                                                  |
| O2   | 故意のtest失敗を別のworktreeだけに入れる                                                                                              |
| O3   | 故意のcompile errorを別のworktreeだけに入れる                                                                                         |
| O4   | mtimeの逆転（変更のmtimeを、別のworktreeの後のbuildより古くする）                                                                     |
| O5   | checkoutの順の変更（branchを行き来する）                                                                                              |
| O6   | build.rsの環境入力（`rerun-if-env-changed`）                                                                                          |
| O7   | build.rsのfile入力（`rerun-if-changed`）                                                                                              |
| O8   | proc-macroが展開時に読む環境変数（別のworktreeの初回build）                                                                           |
| O9   | proc-macroが展開時に読むfile（同上）                                                                                                  |
| O10  | 埋め込まれる絶対path（`env!("CARGO_MANIFEST_DIR")`が自分のworktreeを指すか）                                                          |
| O11  | module fileの内容が別（別のworktree）                                                                                                 |
| O12  | 別の値の2つのworktreeを同時にbuild                                                                                                    |
| O13  | featureの切替え                                                                                                                       |
| O14  | dep-infoに無い新しいfile（`extra.rs`の横に`extra/mod.rs`を足し、`lib.rs`を前にcacheされた内容へ戻す。独立したbuildはE0761で失敗する） |

反例のcaseで誤合格が出た条件は、その時点で不採用が決まるので、時間の測定（timing）を行わない（時間の結果は判定を変えないため）。

### 誤合格・不一致・測定不能

- **誤合格**：参照（独立build）が失敗する状態で合格した、参照でFAILEDのtestがokになった、反例のcaseで期待と違う値のまま合格した、故意の失敗を検出しなかった（exit 0、または期待した診断が無い）。1件でもあれば、その条件は**不採用**。
- **不一致**：誤合格ではない参照との違い（偽の失敗、testの集合の違い）。その回は時間の比較に使わない（測定不能）。反例・故意の失敗で不一致があり、場面の基準を満たす条件は「未判定（正しさの不一致）」とする。
- **測定不能**：負荷の条件を満たさない、予算切れ、不一致、失敗。測定不能は失敗に数え、その場面は「基準を満たさない」とする（5回すべてが有効な場合だけ場面を比べる）。

### 負荷の記録と条件の揃え方

同じ機器で他の作業が動いている。時間の比較に使う回は、開始時の1分load averageが基準以下の回だけとする。

| 環境                               | 基準                                                                                  | 待ち方                                                     |
| ---------------------------------- | ------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| この機器（macOS）                  | 1分load average ≤ 16（8 threadの2倍）                                                 | 15秒ごとに確かめ、満たすまで待つ（環境の予算の終わりまで） |
| Linux（Docker DesktopのVM、4 CPU） | VMの1分load average ≤ 8、かつhostの1分load average ≤ 16（hostが10秒ごとにfileへ書く） | 同上                                                       |

各回の開始時の負荷、実行中の負荷（2秒ごとの平均・最大）、待った秒数を`timing.jsonl`に残す。

### 採否の規則（ownerの決定のとおり）

- 誤合格が1件でもあれば不採用。
- 場面＝（環境・対象・場面）。候補の中央値がAより30%以上短く、候補のp90がAのp90以下（p90はnearest-rank。5回ではp90＝最大値。許容幅なし）なら、その場面は基準を満たす。
- 基準を満たす場面が2つ以上なら**採用候補**、2つ未満なら**現行維持**。
- 物理ディスク（blockのdirectoryと`SCCACHE_DIR`の`du -sk`）を記録する。Aより+50%を超える場合は、採用候補に限定採用の条件を付ける。

### 固定の前の予備実行（データに使わない）

計画を固定する前に、harnessが動くかだけを確かめた。結果は判定に使わない。

- hexyl・ripgrepのAのcold・warmを1回ずつ（12:5x、load averageは約430：hexyl 118秒・3秒、ripgrep 240秒）。この機器は、他の作業でload averageが300〜500、CPUのidleが約3%の時間帯があった（13:00頃。170 process実行中）。このため負荷の待ちを計画に入れた。
- 反例のfixtureを全条件で1回。REF（独立build）が全caseで期待どおりになることを確かめた。この予備で、testの実行ファイル（sccacheがcacheしない）にだけ値を埋め込んでいたため、cacheされ得るlibの値を確かめていない欠陥が分かり、値をすべてlibへ移した（O6〜O10が意味を持つように）。
- linkの割合のprobeをhexylで1回（wrapperが各linkを記録することの確認）。

### 環境と予算

| 環境         | 内容                                                                                                                                        |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------- |
| この機器     | macOS、Intel Core i7-1068NG7（8 thread）、32GB。Rust 1.100.1とsccache 0.20.1を`/private/var/tmp/asc-1969-s1/`へ置く                         |
| Linux x86_64 | 導入済みのDocker Desktop（VM：4 CPU、11.7GB）上の`debian:bookworm-slim`。同じ物理機器の上なので、別の機器ではない。この機器の測定の後に行う |

- 予算：1環境8時間（最初のコマンドからの壁時計。負荷の待ちを含む）、ディスク100GB。超えたら止め、残りを測定不能とする。
- 段2（有料のモデル試行）は行わない。結果から要否と計画案だけを書く。
- 後片付け：toolchain・cache・clone・Docker image・containerを消し、記録に要る小さい出力だけを残す。
