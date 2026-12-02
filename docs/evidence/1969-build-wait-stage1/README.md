<!-- evidence-summary: #1969 段1（モデルを使わないローカルのビルド待ち時間の測定）。結論は測定後に記入する（この版は測定前に固定した計画） -->

# ビルド待ち時間のローカル測定（#1969 段1）

[#1969](https://github.com/techbeansjp-free/AGENTS.md/issues/1969)のownerの決定（2026-12-02、Issueのcomment「推奨案で段1を許可」）に従う、モデルを使わない測定の記録。計画の案は[Phase 0の記録](../1969-build-ci-phase0/README.md#段1モデルを使わないローカル測定)にある。製品（`skills/`・`src/`等）と共有file（`docs/evidence/README.md`等）は変えない。モデルの実行・有料の環境は使わない。

各項目に、**確認済み**（この記録の中で実行・読取りをした）、**推論**、**未確認**を付ける。

## 計画（測る前に固定する）

この節と[`probe/plan.json`](probe/plan.json)・[`probe/bench.mjs`](probe/bench.mjs)は、測定の前のcommitで固定した（改訂は[計画の改訂](#計画の改訂)）。固定した後に閾値・反復・場面・停止条件を緩めない。測定・照合・集計・判定（D・ディスクの条件を含む）は`bench.mjs`が行い、推論は計画と解釈にだけ使う。`docs/evidence/shared-harness`はモデルの試行（Skillが読まれるか）のための仕組みで、ビルドの時間の測定には使えないため、この測定は小さい専用のscriptで行う（shared-harnessは写していない）。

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

| 条件                       | 内容                                                                                                                                                                                                  |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A（現行）                  | Rust 1.100.1 stable、worktreeごとの`target/`、既定のdev profile（workspaceのcrateはincremental）                                                                                                      |
| B（stable標準の最適化）    | Aに`--config profile.dev.debug="line-tables-only" --config 'profile.dev.package."*".debug=false'`（debug情報を減らす。`Cargo.toml`・lockは変えない）                                                  |
| C1（sccache）              | worktreeごとの`target/`＋`RUSTC_WRAPPER=sccache`（同じ条件のworktreeで共有のcache）、`CARGO_INCREMENTAL=0`                                                                                            |
| C2（sccache＋incremental） | C1で`CARGO_INCREMENTAL`を既定に戻し、`SCCACHE_ALLOW_INCREMENTAL=1`（incrementalのcrateはcacheしない）                                                                                                 |
| C3（sccache＋basedirs）    | C1に`SCCACHE_BASEDIRS`（各worktreeの絶対pathを鍵から除く）                                                                                                                                            |
| F（並行数）                | 場面S6・S7・S8（新しいworktreeの初回buildを1・2・4並行）として、A・C1・C2・C3で測る。Bは並行の場面を測らない（Bはcacheを共有せず、並行の効果は各buildの短縮と同じ向きで、予算を時間の場面へ回すため） |

- D（リンカー）は、linkが律速の場合だけ。`bench.mjs linkprobe`で、Aの関数の内部の変更（E3と同じ場所、3回）の検証の壁時計にlinkが占める割合を測り（linkerを包むwrapperで各linkの秒数を記録）、中央値が20%以上なら対象とする。対象になっても、別のlinker（mold等）の取得は段1の許可（Rust stableとsccache）の外なので実施せず、要否だけを記録する。E（不安定機能）は除外する。
- sccacheは条件・反復ごとに新しい`SCCACHE_DIR`（空のcache）で始め、専用のport（4391）・`SCCACHE_IDLE_TIMEOUT=0`のserverを起動して、終わりに止める。利用者の設定を読ませないため、`GIT_CONFIG_GLOBAL=/dev/null`・`GIT_CONFIG_NOSYSTEM=1`・存在しない`SCCACHE_CONF`を渡す。
- 各コマンドの最初に、`rustc -V`・`cargo -V`・`sccache --version`とsccacheの実行fileのsha256を`plan.json`の値と機械で照合し、違えば止める。取得物のsha256（Rustのtarball・channelのmanifest・sccacheのtarball）とDebianのimageのdigestも`plan.json`の`artifacts`に固定した。

### 場面と「変更から検証完了まで」

1つの反復（block）は、1つの条件で次を順に行う。時間は検証のコマンドの開始から終了までの壁時計（変更の適用は一瞬で、時間に入れない）。

| 場面            | 内容                                                                                                                                                                    | 照合する状態     |
| --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------- |
| S1-cold         | 新しいworktree（w1）の初回                                                                                                                                              | s0（固定commit） |
| S2-nochange     | 変更なしの再実行                                                                                                                                                        | s0               |
| S3-fn-body      | 関数の内部の変更（hexylは`Printer::print_bytes`、ripgrepは`crates/core/main.rs`の`search`へ1行）                                                                        | s3               |
| S4-public-api   | 公開APIの変更（hexylは`src/lib.rs`、ripgrepは上流の`grep-matcher`へ公開関数を追加。Phase 0の「公開型の変更」を、既存の型を壊さずに上流crateの公開面を変える形で代える） | s4               |
| S5-dependency   | 依存の変更（lockの差替え：hexylは`libc` 0.2.161→0.2.162、ripgrepは`memchr` 2.8.3→2.8.2）                                                                                | s5               |
| S6-new-worktree | 別のworktree（w2、固定commit）の初回                                                                                                                                    | s0               |
| S7-parallel-2   | 新しいworktree 2つ（w3・w4）を同時に。時間は両方の終了まで                                                                                                              | s0               |
| S8-parallel-4   | 新しいworktree 4つ（w5〜w8）を同時に。時間は全部の終了まで                                                                                                              | s0               |

- 反復は各条件5回。条件の順は反復ごとに回す（1回目A・B・C1・C2・C3、2回目B・C1・C2・C3・A…）。対象はhexylを先に全部、次にripgrep。
- 正しさの照合（毎回）：各状態（s0・s3・s4・s5）を、cacheなし・`CARGO_INCREMENTAL=0`・新しい`target`で独立にbuild・testした結果（exit codeと「test binary・test名・結果」の集合）を参照にし、全回をこれと照合する。OSSの変更（S3・S4）はtestの結果を変えないので、この照合は古い成果の流用を必ずしも検出しない。古い成果・別worktreeの成果の流用の検出は、反例のfixtureと故意の失敗が担う。
- 故意の失敗の検出（1回目と5回目のblockの終わり）：FD1 compile errorを入れる、FD2 失敗するtestを足す（w1）、FD3 失敗するtestを別のworktree（w2）だけに足し、w1は合格のままであることを確かめる。
- 中断の扱い：blockの途中の例外はそのblockの`error`として記録して次へ進む。再実行では、記録済みのblockを飛ばす（記録の重複を作らない）。各blockの前に空きディスクが8GB以上あることを確かめる。

### 正しさの反例（合成fixture）

依存の無い小さなworkspace（`core_lib`・proc-macroの`oracle_pm`・build.rsを持つ`app`）を`bench.mjs`が生成し、条件ごとに1つのcacheを全caseで共有して、次を確かめる。期待値は構成から決まり、REF（手順ごとに新しい`target`、cacheなし、incrementalなし）でfixture自体の妥当性も確かめる。値はすべて`app`のlib（sccacheがcacheし得るrlib）に埋め込み、統合test（`app/tests/oracle.rs`。そのrlibをlinkする）が表示する。libの単体test（`rustc --test`。sccacheはcacheしない）で`lib.rs`をcompileしないよう、`[lib] test = false`にする。sccacheの条件では、各手順の後のhitの累計と増分を記録する（cacheが実際に使われたかの手掛かり）。

| case | 内容                                                                                                                                                                                     |
| ---- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| O1   | 同名・同versionのcrateが、別のworktreeで別の値を返す                                                                                                                                     |
| O2   | 故意のtest失敗を別のworktreeだけに入れる                                                                                                                                                 |
| O3   | 故意のcompile errorを別のworktreeだけに入れる                                                                                                                                            |
| O4a  | 別のworktreeが後で同じ内容・別の内容をbuildしても、自分の内容で再buildされる（変更のmtimeは自分の前のbuildより新しく、別のworktreeの後のbuildより古い。cacheの鍵が内容によることの確認） |
| O4b  | 変更のmtimeを自分の`target`より古くする（cargo自体の既知の限界でAでも古い成果が残り得る。誤合格に数えるのは、Aが同じ手順で誤らず候補だけが誤った場合）                                   |
| O5   | checkoutの順の変更（branchを行き来する）                                                                                                                                                 |
| O6   | build.rsの環境入力（`rerun-if-env-changed`）                                                                                                                                             |
| O7   | build.rsのfile入力（`rerun-if-changed`）                                                                                                                                                 |
| O8   | proc-macroが展開時に読む環境変数（別のworktreeの初回build）                                                                                                                              |
| O9   | proc-macroが展開時に読むfile（同上）                                                                                                                                                     |
| O10  | 埋め込まれる絶対path（`env!("CARGO_MANIFEST_DIR")`が自分のworktreeを指すか）                                                                                                             |
| O11  | module fileの内容が別（別のworktree）                                                                                                                                                    |
| O12  | 別の値の2つのworktreeを同時にbuild                                                                                                                                                       |
| O13  | featureの切替え                                                                                                                                                                          |
| O14  | dep-infoに無い新しいfile（`extra.rs`の横に`extra/mod.rs`を足し、`lib.rs`を前にcacheされた内容へ戻す。独立したbuildはE0761で失敗する）                                                    |

反例のcaseで誤合格（O4bの限界を除く）が出た候補は、その時点で不採用が決まるので、時間の測定（timing）を行わない（時間の結果は判定を変えないため）。Aは比較の基準なので、反例の結果にかかわらず測る。

### 誤合格・不一致・測定不能

- **誤合格**：参照（独立build）が失敗する状態で合格した、参照でFAILEDのtestがokになった、反例のcaseで期待と違う値のまま合格した、故意の失敗を検出しなかった（exit 0、または期待した診断が無い）。1件でもあれば、その条件は**不採用**。
- **不一致**：誤合格ではない参照との違い（偽の失敗、testの集合の違い）。その回は時間の比較に使わない（測定不能）。反例・故意の失敗・時間の測定のどこかで不一致があり、場面の基準を満たす条件は「未判定（正しさの不一致）」とする。
- **正しさの検査の欠落**：候補の反例の手順の数がREFと違う、REFが期待どおりでない、sccacheの候補で反例の全手順を通してhitが0（反例がcacheを通らない）、timingした候補の故意の失敗の記録（対象2件×反復2回×3種）が欠ける（予算切れでそのblockを実行しなかった、またはFDの前に予算が尽きた反復を除く。その対象の場面は5回そろわず測定不能になる）。欠落は測定不能として「採用しない」とし、反例で欠落が決まった候補はtimingしない。
- **測定不能**：負荷の待ちの間の予算切れ、予算切れ、不一致、失敗、例外。測定不能は失敗に数え、その場面は基準を満たさない（5回すべてが有効な場合だけ場面を比べる）。verdictでは、測って基準を満たさなかった場面と、測定不能の場面を分けて示す。

### 負荷の記録と条件の揃え方

同じ機器で他の作業が動いている。時間の比較に使う回は、開始時の1分load averageが基準以下の回だけとする（基準はthread数。自分の直前のbuildの残りもこれで待つ）。実行中の負荷は自分のbuildが上げるので選別に使わず、場面ごとにAと候補の開始時・実行中の負荷の平均を並べて示す。

| 環境                               | 基準                                                                                 | 待ち方                                                     |
| ---------------------------------- | ------------------------------------------------------------------------------------ | ---------------------------------------------------------- |
| この機器（macOS）                  | 1分load average ≤ 8（thread数）                                                      | 15秒ごとに確かめ、満たすまで待つ（環境の予算の終わりまで） |
| Linux（Docker DesktopのVM、4 CPU） | VMの1分load average ≤ 4、かつhostの1分load average ≤ 8（hostが10秒ごとにfileへ書く） | 同上                                                       |

中断して再実行したblockは、記録に付けた実行ID（`blockRun`）で区別し、完了したblockの記録だけを集計に使う。

各回の開始時の負荷、実行中の負荷（2秒ごとの平均・最大）、待った秒数を`timing.jsonl`に残す。

### 採否の規則（ownerの決定のとおり）

- 誤合格が1件でもあれば不採用。
- 場面＝（環境・対象・場面）。候補の中央値がAより30%以上短く、候補のp90がAのp90以下（p90はnearest-rank。5回ではp90＝最大値。許容幅なし）なら、その場面は基準を満たす。
- 基準を満たす場面が2つ以上なら**採用候補**、2つ未満なら**現行維持**。
- 物理ディスク（blockのdirectoryと`SCCACHE_DIR`の`du -sk`）を記録する。同じ対象のAの中央値より+50%を超える場合は、採用候補に限定採用の条件を付ける（`bench.mjs summary`が判定）。
- Dの要否（linkの割合の中央値 ≥ 20%）も`bench.mjs summary`が出す。

### 固定の前の予備実行（データに使わない）

計画を固定する前に、harnessが動くかだけを確かめた。結果は判定に使わない。

- hexyl・ripgrepのAのcold・warmを1回ずつ（12:5x、load averageは約430：hexyl 118秒・3秒、ripgrep 240秒）。この機器は、他の作業でload averageが300〜500、CPUのidleが約3%の時間帯があった（13:00頃。170 process実行中）。このため負荷の待ちを計画に入れた。
- 反例のfixtureを全条件で1回。REF（独立build）が全caseで期待どおりになることを確かめた。この予備で、testの実行ファイル（sccacheがcacheしない）にだけ値を埋め込んでいた欠陥が分かり、値をlibへ移した。ただしこの是正は不十分だった（[計画の改訂](#計画の改訂)のH1）。
- linkの割合のprobeをhexylで1回（wrapperが各linkを記録することの確認）。

### 計画の改訂

最初の固定（commit `a07eb6b5a`）の後、測定（反例）を始めたのと並行して受けた独立レビューで、High 1件・Medium 7件の指摘があった。反例の46手順だけを実行した時点で測定を止め、その結果は使わずに捨てた（時間の測定・参照はまだ行っていなかった）。改訂はすべて、欠陥の是正か規則を厳しくする向きで、閾値・反復・場面は緩めていない。

| 指摘                                                            | 改訂                                                                                                                                                                                                                                      |
| --------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| H1 反例の値をtestの実行ファイル（cacheされない）から読んでいた  | 値を`app`のlibに置き、統合testから読む。`[lib] test = false`                                                                                                                                                                              |
| M1 正しさの検査が欠けても採用候補になり得た                     | 欠落・REFの不成立を「採用しない」とする                                                                                                                                                                                                   |
| M2 REFのO12で2つのbuildが同じtargetを使い得た                   | 手順ごとの連番のtarget                                                                                                                                                                                                                    |
| M3 O4が効かない                                                 | O4a（内容による鍵の確認）とO4b（cargoの既知の限界、Aとの比較で数える）に分けた                                                                                                                                                            |
| M4 checksumとimageのdigestが固定されていない、Linuxの手順が無い | `plan.json`の`artifacts`・`expect`に固定し、各コマンドで照合する。`probe/commands.md`にLinuxの手順                                                                                                                                        |
| M5 Linuxの取得が許可の範囲か                                    | 上の環境と予算の節に判断を記録                                                                                                                                                                                                            |
| M6 負荷の基準が緩い                                             | 開始時の基準をthread数へ（16→8、VM 8→4・host 16→8）。Aと候補の負荷を場面ごとに並べる                                                                                                                                                      |
| M7 予算切れと「現行維持」が区別されない、見積りが無い           | verdictで測定不能の場面を分ける。見積りを記録                                                                                                                                                                                             |
| Low                                                             | ディスクの空きの確認、例外の記録と再実行での重複の防止、Aを反例で外さない、test binaryを区別、並行のlinkを区間の和で数える、Dとディスクの条件をsummaryで判定、利用者のgit・sccacheの設定を読ませない、Bで並行を測らない理由とS4の形を記述 |

是正（commit `bad96d61f`）の再確認（差分に限定した独立レビュー）で、Medium 2件とLowの指摘があり、timingの前に次を改訂した（2回目の改訂）。反例（oracle）はこの間も`bad96d61f`の版で動いていたが、反例の手順・照合のcodeは変えていない（変えたのは、再実行の時に前の記録を別名へ移す処理だけ）ので、その結果をそのまま使う。参照（prep）・linkの割合・timingは、2回目の改訂の後に始めた。

| 指摘                                                                                          | 改訂                                                                                                                                                                                                 |
| --------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Medium（M7の不足）予算切れで最後の反復の故意の失敗が欠けると、全候補が「採用しない」になる    | 予算切れで実行しなかった反復の故意の失敗は欠落に数えない（その対象の場面は測定不能になる）                                                                                                           |
| Medium（H1の不足）C2では反例がcacheを通らない（workspaceのcrateはincrementalでcacheされない） | sccacheの候補で反例のhitが0なら「正しさの検査の欠落」とし、その候補はtimingしない                                                                                                                    |
| Low                                                                                           | 中断した blockの記録を実行IDで除く、反例の再実行で前の記録を別名へ移す、test binaryをcrate名まで区別、Debianのpackageの版の照合、channelのmanifestのsha256の照合、imageを消さない理由、Aの欠落の表示 |

### 環境と予算

| 環境         | 内容                                                                                                                                        |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------- |
| この機器     | macOS、Intel Core i7-1068NG7（8 thread）、32GB。Rust 1.100.1とsccache 0.20.1を`/private/var/tmp/asc-1969-s1/`へ置く                         |
| Linux x86_64 | 導入済みのDocker Desktop（VM：4 CPU、11.7GB）上の`debian:bookworm-slim`。同じ物理機器の上なので、別の機器ではない。この機器の測定の後に行う |

- 予算：1環境8時間（最初のコマンドからの壁時計。負荷の待ちを含む）、ディスク100GB（blockごとに消す。空き8GB未満ならそのblockは測定不能）。超えたら止め、残りを測定不能とする。
- 見積り（推論）：負荷が基準以下なら、hexylの1 blockは約5分、ripgrepの1 blockは約15分（予備のcoldの値と並行の場面から）。5条件×5回では約8時間で、反例・参照・負荷の待ちを足すと予算を超え得る。反例で外れる候補があれば短くなる。対象はhexylを先に全部行うので、予算が尽きた場合はripgrepの後の反復が測定不能になり、ripgrepの場面は基準を満たさない（verdictで測定不能として分けて示す）。
- Linuxの環境の取得（Debianのimage、Node・git・gcc等のDebianのpackage）は、ownerの決定の「新規導入が要る場合はその導入も含む」と、進行役の範囲（その導入も許可に含まれる）に当たると判断した。Docker Desktopは導入済み。
- 段2（有料のモデル試行）は行わない。結果から要否と計画案だけを書く。
- 後片付け：toolchain・cache・clone・Docker image・containerを消し、記録に要る小さい出力だけを残す。
