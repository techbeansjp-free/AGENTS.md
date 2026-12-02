<!-- evidence-summary: #1969 段1（モデルを使わないローカル測定、macOSとDocker上のLinux、公開OSS 2件）。採用候補なし：誤合格は全条件0件。B（debug情報の削減）は基準を満たす場面が1つで現行維持。sccache（C1・C3）は新しいworktree・並行の場面で中央値31〜71%短縮（7場面）したが、ripgrepの並行の場面のtest不一致（Aでも同じ種類が起きた。原因はtestの一時directoryの共有と時刻に依存するtestと推定）で固定した規則により未判定。C2は反例がcacheを通らず採用しない。段2は不要（採用候補なし） -->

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
  - 補足（測定の後のレビューで分かったこと。規則は変えない）：`bench.mjs`は`plan.json`の`diskGB`（100GB）を読まず、機械で照合するのは各blockの前の空き8GB未満（`minFreeGB`。そのblockを測定不能にして次へ進む）だけだった。100GBは機械では照合していない。blockごとの`du`（blockのdirectoryと`SCCACHE_DIR`）の最大はmacOS 5.9GiB・Linux 9.8GiB（1GiB＝1024³ byte。確認済み、`blocks.jsonl`）。toolchain・`CARGO_HOME`・clone・参照等を含めた合計の使用量は記録していない（未確認）。
- 見積り（推論）：負荷が基準以下なら、hexylの1 blockは約5分、ripgrepの1 blockは約15分（予備のcoldの値と並行の場面から）。5条件×5回では約8時間で、反例・参照・負荷の待ちを足すと予算を超え得る。反例で外れる候補があれば短くなる。対象はhexylを先に全部行うので、予算が尽きた場合はripgrepの後の反復が測定不能になり、ripgrepの場面は基準を満たさない（verdictで測定不能として分けて示す）。
- Linuxの環境の取得（Debianのimage、Node・git・gcc等のDebianのpackage）は、ownerの決定の「新規導入が要る場合はその導入も含む」と、進行役の範囲（その導入も許可に含まれる）に当たると判断した。Docker Desktopは導入済み。
- 段2（有料のモデル試行）は行わない。結果から要否と計画案だけを書く。
- 後片付け：toolchain・cache・clone・Docker image・containerを消し、記録に要る小さい出力だけを残す。

## 結果

測定は固定した計画（commit `5de843a4e`）で行った。この節の値は`results/`の台帳から`bench.mjs summary`が出したもの（`verdict.json`は、その出力をprettierで整形したもの。中身は同じ）（[`results/summary.tsv`](results/summary.tsv)・[`results/verdict.json`](results/verdict.json)）。

### 実施した範囲（確認済み）

| 環境                               | 反例（oracle）                          | 参照（prep）                                                     | linkの割合     | timing                                         | 予算                                                        |
| ---------------------------------- | --------------------------------------- | ---------------------------------------------------------------- | -------------- | ---------------------------------------------- | ----------------------------------------------------------- |
| macOS（この機器）                  | 2026-12-02T04:46Z〜05:01Z、6条件×39手順 | 05:01Z〜05:07Z、全状態exit 0（hexyl 56 test、ripgrep 1381 test） | 05:07Z〜05:35Z | 05:35Z〜12:47Z、251回。負荷の待ちの合計4.8時間 | 8時間で尽きた。ripgrepの反復4の途中から後（11件）が測定不能 |
| Linux（Docker DesktopのVM、4 CPU） | 12:48Z〜12:49Z、同上                    | 12:49Z〜12:52Z、全状態exit 0（hexyl 56、ripgrep 1392）           | 12:52Z〜12:54Z | 12:54Z〜15:10Z、300回。負荷の待ちの合計0.8時間 | 約2.4時間で完了                                             |

- timingした条件はA・B・C1・C3。C2は反例でsccacheのhitが0だった（workspaceのcrateはincrementalでcacheされない）ため、計画のとおり「正しさの検査の欠落」でtimingしていない。
- 版の照合（`toolchain.jsonl`）は全コマンドで一致した。

### 正しさ（確認済み）

| 検査                          | 結果                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 反例O1〜O14（39手順、両環境） | 全条件で誤合格0件。REFは全手順で期待どおり。偽の失敗はO4b（cargo自体の限界）の1手順だけで、Aも同じ                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| 反例でcacheが使われたか       | C3は18手順でhitが増えた（別のworktreeの同じ内容の`core_lib`等）。C1は2手順だけ（同じworktreeでbranchを戻したO5と、同じworktreeで変更のmtimeを古くしたO4b）。`app`のlib（環境・file・pathを埋め込むcrate）が別のworktreeからhitした手順は観測されなかった（別のworktreeの手順ではhitの増分が1以下で、2になったのは同じworktreeでbranchを戻したO5だけ。推論：鍵に入る何かがworktreeごとに違う。候補は`-C metadata`、`CARGO_MANIFEST_DIR`等の環境変数、proc-macroの`--extern`のpath。sccacheの統計には「missing input」もある。同じpath依存の`core_lib`は別のworktreeからhitしたので、どれかは確かめていない）。このため、O6〜O10は「cacheが誤った成果を返す状況」を作れておらず、C1・C3の誤合格0件は、その状況での安全を示さない |
| 故意の失敗（FD1〜FD3）        | 84件すべて検出（macOS 36件・Linux 48件）。FD3で別のworktreeは全件合格のまま                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| timingの各回と参照の照合      | 誤合格0件。不一致は下の表                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |

### 不一致の原因（補足の分析。判定は変えない）

不一致は、ripgrepの並行の場面（S7・S8）に集中し、Aでも同じ種類が起きた（並行でない不一致は、macOSのAのripgrep S4の反復1の1件だけで、時刻に依存するsortのtest）。[`probe/classify-mismatch.mjs`](probe/classify-mismatch.mjs)で、不一致のworktreeごとにlogを参照と照らして分けた（logはcommitしていない。結果は[`results/mismatch-causes.tsv`](results/mismatch-causes.tsv)）。分類は、logごとに決まった順で診断文を調べ、最初に当たった原因を1つ割り当てる。失敗したtestごとには分けていないので、同じlogの別の原因は数に出ない。

| 原因（logの診断文）                                                                                                                        |                A |               C1 |                C3 |
| ------------------------------------------------------------------------------------------------------------------------------------------ | ---------------: | ---------------: | ----------------: |
| ripgrepのtestの一時directory（`$TMPDIR/ripgrep-tests/<test名>/<番号>`）が消された（`failed to get current working directory`）             | macOS 6・Linux 1 | macOS 9・Linux 4 | macOS 14・Linux 3 |
| ignore crateのtestでfileが無い（`kind: NotFound`。一時directoryが別のworktreeのtestに消されたと推定。この診断文は一時directoryに限らない） |          Linux 4 |          Linux 9 |          Linux 11 |
| `No files were searched`（一時directoryの中身が別のworktreeのtestに置き換えられた疑い）                                                    |          Linux 9 |          Linux 5 |           Linux 4 |
| 時刻に依存するsortのtest（`sort_accessed`・`f2361_sort_nested_files`等）の揺れ                                                             | macOS 1・Linux 4 |          Linux 4 |           Linux 1 |
| harnessの解析の限界（test binaryの区切りはstderr、結果はstdoutで、到着順が入れ替わる。exit 0でtestの集合も同じ）                           |          Linux 1 |          Linux 2 |           Linux 1 |

- どの原因も、Aでも起きる種類だった（推論。原因はlogの診断文で分けた）。ただし頻度は条件で違う（一時directoryの原因の不一致のworktreeは、macOSでA 6・C1 9・C3 14）。cacheでbuildが速くなるとtestが同時に走りやすくなり、頻度に効く可能性がある（推論）。計画の規則（不一致があり、場面の基準を満たす候補は未判定）は変えない。
- Linuxのhexyl S7のC1の1回の不一致は、表の5つ目の原因（harnessの解析）だった。

### 時間（確認済み、中央値・p90は秒）

基準を満たした場面（中央値がAより30%以上短く、p90がA以下）。

| 環境  | 対象    | 場面            | A 中央値 / p90 | 候補 | 候補 中央値 / p90 |  短縮 |
| ----- | ------- | --------------- | -------------- | ---- | ----------------- | ----: |
| macOS | hexyl   | S1-cold         | 26.5 / 34.3    | B    | 17.3 / 25.3       | 34.6% |
| macOS | hexyl   | S1-cold         | 26.5 / 34.3    | C1   | 18.0 / 26.7       | 32.0% |
| macOS | hexyl   | S6-new-worktree | 18.5 / 36.5    | C1   | 12.7 / 14.1       | 31.4% |
| macOS | hexyl   | S6-new-worktree | 18.5 / 36.5    | C3   | 9.1 / 22.8        | 50.7% |
| macOS | hexyl   | S7-parallel-2   | 47.9 / 51.8    | C1   | 20.8 / 26.8       | 56.5% |
| macOS | hexyl   | S7-parallel-2   | 47.9 / 51.8    | C3   | 23.2 / 35.0       | 51.5% |
| macOS | hexyl   | S8-parallel-4   | 86.8 / 89.1    | C1   | 42.9 / 55.0       | 50.6% |
| macOS | hexyl   | S8-parallel-4   | 86.8 / 89.1    | C3   | 56.9 / 69.2       | 34.4% |
| Linux | hexyl   | S6-new-worktree | 11.7 / 12.7    | C1   | 3.9 / 4.3         | 66.3% |
| Linux | hexyl   | S6-new-worktree | 11.7 / 12.7    | C3   | 3.7 / 3.9         | 68.3% |
| Linux | hexyl   | S7-parallel-2   | 24.6 / 27.1    | C3   | 7.2 / 7.7         | 70.9% |
| Linux | hexyl   | S8-parallel-4   | 48.8 / 52.7    | C1   | 15.0 / 15.1       | 69.2% |
| Linux | hexyl   | S8-parallel-4   | 48.8 / 52.7    | C3   | 14.5 / 15.3       | 70.3% |
| Linux | ripgrep | S6-new-worktree | 29.6 / 33.2    | C1   | 18.9 / 23.3       | 36.0% |
| Linux | ripgrep | S6-new-worktree | 29.6 / 33.2    | C3   | 16.4 / 19.9       | 44.4% |

- **編集の後の検証（S3・S4）は、C1・C3で遅くなった。** Linuxでは中央値がAより34〜102%長い（hexyl S3 0.9→1.5秒、S4 0.7→1.4秒、ripgrep S3 7.0→9.4秒、S4 7.7→11.8秒）。C1・C3は`CARGO_INCREMENTAL=0`なので、自分のcrateの再compileが遅くなる。macOSのhexylではほぼ同じ（Aとの差は−6〜+4%の範囲）。macOSのripgrepは測定不能だが、参考値はS3でC1 23.1秒・C3 21.2秒に対しA 18.9秒、S4でC1・C3 27.8秒に対しA 28.6秒で、方向が揃わない。
- Bの短縮は場面で−5〜35%（測った18場面のうち17場面が24%未満）で、基準を満たしたのはmacOSのhexyl S1-coldだけ。
- 無変更（S2）・依存の変更（S5）は、どの候補も基準に届かない。
- ripgrepは、macOSで予算が尽き（反復4の途中まで）、全場面が測定不能。並行の場面（S7・S8）は両環境でAも不一致があり、測定不能。
- 開始時の負荷は、場面ごとにAと候補でほぼ同じ（macOSで平均5.9〜7.6、LinuxのVMで2.7〜3.9。`summary.tsv`）。実行中の負荷はAの並行の場面で高い（macOS hexyl S8でA 65.6、C1 16.1）。これは自分のbuildの量の差で、外部の負荷ではない（推論）。
- 物理ディスク（blockの`du`の中央値のAとの比）：Bは0.15〜0.24、C1・C3は0.58〜0.91（incrementalの成果を置かないため）。+50%を超えた候補は無い。
- linkの割合：Linuxのhexylで31%（Dの対象）、他は8〜13%。Dに要る別のlinkerの取得は段1の許可の外なので、行っていない。

### 採否の判定（`bench.mjs summary`）

| 候補 | 判定                                 | 根拠                                                                                                        |
| ---- | ------------------------------------ | ----------------------------------------------------------------------------------------------------------- |
| B    | **現行維持**                         | 誤合格0件。基準を満たす場面は1つ（macOS hexyl S1-cold）                                                     |
| C1   | **未判定（正しさの不一致）**         | 誤合格0件。基準を満たす場面は7つ。ripgrepの並行の場面とLinux hexyl S7で参照との不一致がある（原因は上の表） |
| C2   | **採用しない（正しさの検査の欠落）** | 反例でsccacheのhitが0。timingしていない                                                                     |
| C3   | **未判定（正しさの不一致）**         | 誤合格0件。基準を満たす場面は7つ。不一致はC1と同じ種類                                                      |

**採用候補は無い。** 固定した規則では、C1・C3は採用候補にならない（未判定）。B・C2は現行維持・採用しない。

### harnessの限界と、この測定への影響（測定の後のレビューで分かったもの）

PR #2025のレビューで、`bench.mjs`が次の状況を扱わないことが分かった。`bench.mjs`は測定に使った版のまま変えず、判定も変えない。この測定でその状況が起きたかを台帳で確かめた。

| 限界                                                                                                             | この測定で                                                                                                                                                                                                                                                                                                                                                                                              |
| ---------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 負荷の待ちの間に予算が尽きた後で負荷が下がると、その回を測定として始め得る（timing・linkprobe）                  | macOSの最後の測定の開始（12:46:50Z、ripgrepの反復4のAのS3）は、場面ごとの予算の確認を通った直後に負荷の待ち無し（`gateWaitSec` 0）で始まり、次の場面（S4）から予算切れで測定不能になった。この状況（待ちの間に予算を越える）は起きていない（確認済み、`timing.jsonl`・`bench.mjs`）。macOSのripgrepは全場面が測定不能なので、判定にも効かない。Linuxは約2.4時間で終え、予算切れの記録は無い（確認済み） |
| logの書込みの失敗を処理しない（後片付けをせずに終わり得る）                                                      | 異常終了は無い：`blocks.jsonl`の`error`は両環境0件、`timing-runs.jsonl`は各環境1行で再開は無い（確認済み）                                                                                                                                                                                                                                                                                              |
| 参照（`prep`）が失敗しても、その結果を参照として保存する                                                         | 参照は両環境の全状態でexit 0（確認済み、`ref.jsonl`）                                                                                                                                                                                                                                                                                                                                                   |
| 例外で終わったblockも完了として扱う（再開で飛ばし、集計に使う）                                                  | `blocks.jsonl`の`error`は両環境0件（確認済み）                                                                                                                                                                                                                                                                                                                                                          |
| 反例のO2・O3・O14の失敗側は、非ゼロ終了だけで判定し、期待した診断（対象のtestの失敗・compile error）を照合しない | 全条件・REFとも該当の手順はexit 101（確認済み）。logはcommitしていないので、期待した診断だったかは未確認。故意の失敗（FD1〜FD3）は、終了codeと期待した診断文の両方を照合している                                                                                                                                                                                                                        |
| 故意の失敗で、期待した診断の無い非ゼロ終了も誤合格に数える（検査不能と分けない。厳しい側）                       | 84件すべて検出で、該当は無い（確認済み）                                                                                                                                                                                                                                                                                                                                                                |
| 反例の手順の数がREFと同じなら、途中で止まった実行も欠落に数えない                                                | 全条件で`error`は無く39手順、手順（case・step・worktree）の集合がREFと一致（確認済み）                                                                                                                                                                                                                                                                                                                  |
| 場面の測定を終えた後でFDの前に予算が尽きると、FDの欠けを欠落に数えない                                           | FDの記録に`unmeasurable`は無い。FDを実行しなかったのはmacOSのripgrepの反復5で、その場面は測定不能（確認済み）                                                                                                                                                                                                                                                                                           |
| linkの割合のwarmupの終了codeを見ない                                                                             | warmupの終了codeは記録していない（未確認）。各対象の1回目の壁時計（Linux hexyl 1.5秒・ripgrep 8.7秒、macOS hexyl 6.3秒・ripgrep 14.8秒）はAのS1-coldの中央値（12.0・31.9・26.5・64.6秒）よりずっと短く、S3の中央値（0.9・7.0・4.0・18.9秒）に近いので、warmupで依存はbuildされていたと考える（推論）                                                                                                    |
| testの照合で、stdoutとstderrを到着順に結合して読む                                                               | 上の[不一致の原因](#不一致の原因補足の分析判定は変えない)の5つ目の原因。次の測定の案（[段2](#段2有料のモデル試行の要否と計画案)の1）で直す                                                                                                                                                                                                                                                              |

次に測る時は、測る前にこれらを直して固定し直す。

## 解釈（推論）

- sccacheの効果は、主に「新しいworktreeの初回」と「複数のworktreeの同時の初回」に出た。依存のcrateを別のworktreeからcacheで得るためと考える。macOSのhexylのcold（空のcacheで始まる）でもC1が32%短かったが、別のworktreeのcacheでは説明できず、`CARGO_INCREMENTAL=0`の効果かmacOSの揺れかは分けていない。並列のAgentがworktreeを次々に作る使い方では待ちを30〜70%減らし得るが、同じworktreeで編集と検証を繰り返す場面では、incrementalを切る分だけ遅くなり得る（Linux）。全案件への一律の推奨は根拠が無い。
- 反例は、cacheが別のworktreeの`app`の成果を返す状況を作れていない（hitの増分から）。したがって「C1・C3は安全」とは言えない。sccacheの文書が挙げる危険（proc-macroの外部入力、basedirsと`env!`の絶対path、dep-infoに無いfile）は、この測定では未確認のまま残る。
- ripgrepのtestは、`$TMPDIR`の下の固定の名前のdirectoryを使うので、同じ機器で複数のworktreeが同時にtestすると、cacheの有無に関わらず（Aでも）偽の失敗が出た（頻度は条件で違う）。並列のAgentでは、build cacheより先に、worktreeごとの`TMPDIR`等の一時領域の分離が要る場合がある（新しい観点。ASCの配布物は変えていない）。
- この機器（macOS）では、外部の負荷の待ちが予算の6割を使った。Linux（VM）は同じ測定を約2.4時間で終えた。

## 段2（有料のモデル試行）の要否と計画案

**段2は不要（現時点）。** 段2の前提は「段1で採用候補があり、しかも現行のSkillの案内ではAgentがそれを選べない」ことだが、採用候補が無い。

C1・C3の未判定を解くには、モデルを使わない追加の測定（段1の続き）が先に要る。ownerの判断を求める案：

1. **未判定の解消のための追加測定（推奨、モデル費用0）**：worktreeごとに`TMPDIR`を分け、cargoの出力をstdoutとstderrの到着順に頼らずに読む形（test binaryの区切りと結果を同じ出力先へ出させて順序を保つ）に計画を改め、測る前に固定する。対象はC1・C3とA、場面はS3〜S8、環境はLinux（VM）を優先（約2〜3時間）。反例には、`app`の成果が別のworktreeからhitする状況を加える。どうすればhitするかは分かっていないので、予備でhitを確かめてから計画を固定し、そのhitを確かめた上で安全を判定する。
2. その結果、採用候補が出て、現行のSkill（`verification-optimization`等）の案内でAgentがそれを条件付きで選べないと分かった場合だけ、段2として#1932の評価基盤で「現行のASC」と「条件付きreferenceを足したASC」を比べる。課題はRustの新規・既存案件での「新しいworktreeの初回・並行」の待ちと、反例（非Rust、同じworktreeの編集の繰返し）。必須の条件は、反例で不要な導入が0件、追加のtokenが+5%以内。予算の目安は15 USD以内（Phase 0のとおり）。試行数・モデルIDは1の結果の後に示す。

## 未確認

- ownerの実際のRust案件での律速（公開OSS 2件で代えた）。
- 別の物理機器のLinux（Docker DesktopのVMは同じ機器の上）。
- sccacheが別のworktreeの`app`（環境・file・pathを埋め込むcrate）の成果を返す状況での正しさ。
- ripgrepのmacOSでの時間（予算切れ）、両環境の並行の場面のripgrepの時間（不一致で測定不能）。
- D（別のlinker）の効果。

## 公開した記録

- 計画とscript：`README.md`、`probe/plan.json`、`probe/bench.mjs`、`probe/commands.md`、`probe/classify-mismatch.mjs`（補足の分析）。
- 台帳（`results/<環境>/`）：`toolchain.jsonl`（版の照合）、`oracle.jsonl`・`oracle-conditions.jsonl`・`oracle-rejected.json`（反例）、`ref.jsonl`（参照の要約）、`linkprobe.jsonl`、`timing.jsonl`・`timing-runs.jsonl`・`blocks.jsonl`（時間・負荷・ディスク・sccacheの統計）、`failure-detection.jsonl`。集計：`results/summary.tsv`・`results/verdict.json`・`results/mismatch-causes.tsv`。
- commitしていないもの：cargoの出力のlog（生の実行記録）、参照のtest一覧（`refs.json`、約400KB。`prep`で再生成できる）。

## 後片付け

測定の後に、`/private/var/tmp/asc-1969-s1/`（toolchain・`CARGO_HOME`・clone・cache・log）と、Docker のcontainer `asc-1969-s1-linux`を消した。Debianのimage（`debian@sha256:e67eee…`）は、この測定の前からあったかを確かめられないため残した。利用者のshell設定・PATH・global設定は変えていない。
