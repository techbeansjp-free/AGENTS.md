<!-- evidence-summary: #1969 段1b（段1の方法の欠陥を直した再測定の計画とharness。モデル費用0、macOSとDocker上のLinux、公開OSS 2件）。反例とtimingを固定した計画（`2a17f7ee4`）で測った。sccacheの4条件（C1〜C4）は誤合格で不採用、B'とD（mold・wild）はLinuxが予算切れで測定不能のため未判定、採用候補なし -->

# ビルド待ち時間のローカル再測定（#1969 段1b）

[#1969](https://github.com/techbeansjp-free/AGENTS.md/issues/1969)の段1（[記録](../1969-build-wait-stage1/README.md)、PR #2025）の方法に、独立の監査で欠陥が見つかった。この記録は、その欠陥を直し、一次資料の調査で候補を足して、測り直す段1bである。段1の記録・script・台帳は変えない（段1の`bench.mjs`は段1の測定の記録として固定したまま残し、段1bの版をこのdirectoryに置く）。

harnessは`shared-harness`を使わず、この記録の`probe/`に置く（段1と同じ理由：ビルドの待ち時間の測定は、モデルの試行のharnessの形に合わない。`evaluation-record.json`の「Issueごとにharnessをcopyしない」の例外）。

ownerの決定（Issueのcomment）：

- 2026-12-03「追加で測る」：モデル費用0。worktreeごとの`TMPDIR`、出力の読み方の修正、`app`の成果が別のworktreeからhitする反例（予備でhitを確かめてから計画を固定）。
- 2026-12-03「徹底的に調査して」：不一致は単独で再実行してAと同じ種類・頻度なら候補のせいにしない規則（測る前に固定）、C4（incrementalを保ったsccache）、D（mold・lld等）を加える案で進める。
- 2026-12-03「D のためのリンカーの取得も、許可」：公式の配布物を版とchecksumを固定して専用の一時directoryへ取得し、測定の後に消す（利用者のPATH・global設定は変えない）。

各項目に、**確認済み**（この記録の中で実行・読取りをした）、**推論**、**未確認**を付ける。製品（`skills/`・`src/`等）と共有file（`docs/evidence/README.md`等）は変えない。

## 段1の欠陥と、段1bでの直し方

監査の指摘（監査が段1のcodeと台帳で確かめたもの）と、この計画での直し方。

| #   | 段1の欠陥                                                                                                                                                                                                                                                      | 段1bの直し方                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | 不一致の規則が、Aでも同じ率で起きる不安定さを候補の不合格にした（LinuxのripgrepのS7・S8でAは10/10、C1・C3は9/10。READMEは反復でなくworktreeを数えた）。stdoutとstderrを別のpipeで受けて到着順に連結し、stderrの「Running」の行で区切ったため、偽の不一致が出た | worktreeごとの`TMPDIR`。stdoutとstderrを同じfdへ書かせる（cargoの区切りとtestの結果が書かれた順のまま）。失敗したtestごとに原因を全部記録する。不一致のworktreeはその場で単独で再実行して「揺れ」と「持続」に分け、持続する不一致はAの同じ場面の同じtestと照らし、揺れは率をAとFisherの検定で比べる（下の規則）                                                                                                                                |
| 2   | 反例で、workspaceの`app`が別のworktreeからhitした手順が無かった（hitの増分はC3で1＝`core_lib`だけ）。故意の失敗（`#[cfg(test)]`・compile error）はcacheを通らない。timingの照合は参照がいつもexit 0なので候補を落とす向きにしか働かない                        | 危険を別々のcrateへ分け、registryの代わりの共有のdirectory source（vendor）のcrateも置く。各caseの対照の手順で対象のcrateのhitを`SCCACHE_LOG=debug`で確かめ（前提）、変えた入力の手順で値を照合する。予備（hitproof）でhitを確かめてから計画を固定した。cacheされるlibの定数を変えるFD（P2・FD4）。timingで、並行の場面の最後のworktreeを必ず失敗させ（参照が非0）、worktreeごとに違う値を入れる。成果物に別のworktreeのpathが入るかを走査する |
| 3   | C2（incrementalを切らないsccache）を、反例のfixtureがpathのcrateだけだったため測らずに外した                                                                                                                                                                   | fixtureにvendorのcrate（incrementalにならずcacheされる）を置く。対象のOSSは依存がregistryのcrateで、C2で依存はcacheされる。C2を測る                                                                                                                                                                                                                                                                                                            |
| 4   | C1・C3の`CARGO_INCREMENTAL=0`で、Linuxの編集の後の検証が34〜102%遅くなったのに、採否の規則は他の場面の悪化を見なかった                                                                                                                                         | 頻度の高い場面（S2・S3・S4）の悪化（中央値の比 > 1.10かつ信頼区間の下限 > 1）で不採用。相関する場面（S6〜S9、同じ対象の環境違い）は1つの単位に数える。頻度の重みで加重した待ちが増える候補は不採用                                                                                                                                                                                                                                             |
| 5   | macOSの時間に外部の負荷が混じった（開始時の1分load averageだけを見たため、実行中の最大load 31〜48の回がAを長くした）。macOSのripgrepは負荷の待ちで予算が尽きた                                                                                                 | 自分のprocessの木を除いた外部のCPU（core数）を開始時と実行中に測り、実行中の平均が基準を超えた回は除く。対象を反復ごとに交互に進め、両方が同じ程度に進むようにする。Linux（同じ機器の上のVM）は独立した機器ではない（限界として記録）                                                                                                                                                                                                          |
| 6   | 5回の反復でp90＝最大値。1回の外れ値で決まった                                                                                                                                                                                                                  | 10回。中央値の比の95%信頼区間（bootstrap）で判定する                                                                                                                                                                                                                                                                                                                                                                                           |
| 7   | S7・S8は暖機の後に全worktreeが同じcommitで、共有に最も有利だった                                                                                                                                                                                               | worktreeごとに違う変更（定数と統合test）。長く使うcacheの場面（S9）を足す                                                                                                                                                                                                                                                                                                                                                                      |
| 8   | 条件の順が5回目で同じに戻る。実行中の負荷が最初のworktreeの間だけ。原因の分類が最初の正規表現だけ。反例の途中で規則を足した（macOSの反例の間にC2の除外）                                                                                                       | 種から決まる乱順。負荷は場面の全体で。原因は当たる全部。規則はすべて、反例・timingの前に固定する                                                                                                                                                                                                                                                                                                                                               |

## 計画（測る前に固定する）

この節と[`probe/plan.json`](probe/plan.json)・[`probe/bench.mjs`](probe/bench.mjs)・[`probe/lib.mjs`](probe/lib.mjs)・[`probe/fixture.mjs`](probe/fixture.mjs)は、反例とtimingの前のcommitで固定する。固定した後に閾値・反復・場面・停止条件を緩めない。測定・照合・集計・判定は`bench.mjs`が行う。harness自体のtestは[`probe/bench.test.mjs`](probe/bench.test.mjs)（`node --test`）。

### 一次資料で確かめたこと（sccache v0.20.1、Rust 1.100.1、Cargo 1.100）

- sccacheがcacheするのはrlib・staticlibを出すrustcの呼び出しだけで、bin・dylib・cdylib・proc-macroはcacheしない。`CARGO_INCREMENTAL`を設定しない（dev profileの既定はincremental）と、workspaceのmemberとpathの依存には`-C incremental`が付き、sccacheは「incremental」でcacheせずに通す。registryの依存はincrementalにならずcacheされる。`CARGO_INCREMENTAL=1`を明示すると、`SCCACHE_ALLOW_INCREMENTAL=1`が無ければsccacheはexit 1で止まる（確認済み：実行fileの文字列に、その案内文がある）。
- `SCCACHE_ALLOW_INCREMENTAL=cache`はincrementalのcrateもcacheするが、文書は次の差分のbuildが遅くなること、壊れたrlibをcacheし得ることを警告している。候補にしない。
- Cargo 1.99以降は、環境変数`CI`があるとincrementalを既定で切る。`bench.mjs`は`CI`を渡さず、`CI`があれば止める。
- 危険：proc-macroが読むfile・`std::env::var`は追跡されない。別のworktreeからhitさせるのに要る`SCCACHE_BASEDIRS`は、debug情報・panicのpathと`env!("CARGO_MANIFEST_DIR")`に別のworktreeのpathを入れ得る（`SCCACHE_BASEDIRS_VERBATIM_ENV_DEPS=CARGO_MANIFEST_DIR,CARGO_MANIFEST_PATH`で、その環境変数は正規化しない）。serverが動いている間のdep-infoの再利用は、新しく足された、dep-infoに無いfileを見落とし得る。localのdisk cacheは1つのserverだけを扱うので、全worktreeが1つの`SCCACHE_DIR`とportを共有する。
- Linux x86_64の既定のlinkerはRust 1.90以降rust-lld（確認済み：既定のbuildの成果物の`.comment`に`Linker: LLD 23.1.5`）。

### 対象（段1と同じ、公開OSSの固定commit 2件）

| 対象                                                        | commit                                     | 形                              | 検証のコマンド                                             |
| ----------------------------------------------------------- | ------------------------------------------ | ------------------------------- | ---------------------------------------------------------- |
| [sharkdp/hexyl](https://github.com/sharkdp/hexyl)           | `6ecc29b9c8c84d08a7e860f7f69c22b113b480ea` | 単一crate（lib＋bin＋統合test） | `cargo test --workspace --offline --locked --no-fail-fast` |
| [BurntSushi/ripgrep](https://github.com/BurntSushi/ripgrep) | `3e85c6c148fdce38a99ceeb9d2780dc7b03b4a4f` | 10 crateのworkspace             | 同上                                                       |

- 段1との違いは`--no-fail-fast`だけ（失敗するtestがあっても全部のtest binaryを実行し、参照が非0の状態を時間の場面に入れるため）。
- 依存の取得・lock・worktreeの代わりの`git clone --shared`は段1と同じ（[`probe/commands.md`](probe/commands.md)）。

### worktreeごとの値（指摘7・2）

全部のworktreeに、そのworktreeの番号の定数（`ASC_1969_WT`）と、それを期待値のfileと照合する統合testを入れる。hexylは`src/lib.rs`と`tests/asc_1969_wt.rs`、ripgrepは葉のcrate`grep-pcre2`（他のmemberが依存しない）の`src/lib.rs`と`tests/asc_1969_wt.rs`。並行の場面（S7・S8）の最後のworktreeは期待値をずらし、必ず失敗させる（参照も失敗する状態）。限界：期待値（5）は他のworktreeの定数（S7のw3は3、w4は4）と一致しないため、w4がw3の古いlibを使っても`3≠5`で失敗のままになり、この入力は並行場面での別のworktreeの成果の誤用を検出しない。計画・記録は固定済みで再測定しないため直さない。別のworktreeからの誤りの検出は反例（P1・P2など）の範囲に限る。

- 推論：違いを葉のcrateに置いたのは「小さく違う変更」の場面で、上流のcrateを変える場合は共有がさらに減る（測らない）。

### 条件（候補）

| 条件 | 内容                                                                                                                            | 環境      |
| ---- | ------------------------------------------------------------------------------------------------------------------------------- | --------- |
| A    | 現行：Rust 1.100.1 stable、worktreeごとの`target/`、既定のdev profile（memberはincremental）、既定のlinker                      | 両方      |
| B'   | `--config profile.dev.debug="line-tables-only"`（projectの`Cargo.toml`の`[profile.dev] debug = "line-tables-only"`と同じ）      | 両方      |
| C1   | sccache（共有cache）＋`CARGO_INCREMENTAL=0`（段1と同じ。段1との比較のため）                                                     | Linuxだけ |
| C2   | sccache、incrementalは既定（memberはcacheされず、依存だけ）                                                                     | 両方      |
| C3   | C1＋`SCCACHE_BASEDIRS`（段1と同じ）                                                                                             | 両方      |
| C4   | C2＋`SCCACHE_BASEDIRS`＋`SCCACHE_BASEDIRS_VERBATIM_ENV_DEPS=CARGO_MANIFEST_DIR,CARGO_MANIFEST_PATH`。timingは下の条件のときだけ | 両方      |
| Dm3  | mold 3.0.0（`-C linker-features=-lld -C link-self-contained=-linker -C link-arg=-fuse-ld=mold -C link-arg=-B<moldのbin>`）      | Linuxだけ |
| Dm2  | mold 2.42.1（C++の版。同上）                                                                                                    | Linuxだけ |
| Dw   | wild 0.11.0（`-C linker-features=-lld -C link-self-contained=-linker -C link-arg=-B<wildを ld の名で置いたdirectory>`）         | Linuxだけ |

- 設定はすべて、実行ごとの`--config`と環境変数で渡す。利用者のglobalの設定・PATHは変えない。
- Dのlinkerの取得物は、GitHubのreleaseのassetのdigest（sha256）で照合し、展開後の実行fileのsha256も`plan.json`に固定して各コマンドで照合する。Dのblockでは、成果物の`.comment`の文字列（`mold 3.0.0`・`mold 2.42.1`・`Linker: Wild 0.11.0`）で、そのlinkerが使われ、rust-lld（`Linker: LLD`）が使われていないことを確かめる（確認できなければ検査の欠落。ただし、S1が予算・gateで測られなかったblockは、linkerを見る機会が無いので確認の対象から外す）。
- macOSのlinkerの変更は対象にしない：段1のlinkの割合がmacOSで8〜15%（両対象）と小さく、Dの効果の上限が小さい（確認済み、段1の`linkprobe.jsonl`）。上の3つのlinkerのreleaseのassetはLinux（ELF）向けだけで（確認済み、GitHubのreleaseのasset一覧）、macOS向けの代替のlinkerを版とchecksumで固定した配布物は、この調査では確かめていない（未確認）。
- C4のtiming：C4がC2と違うのは`SCCACHE_BASEDIRS`だけで、incrementalのmemberはcacheされないので、依存（registryのcrate。pathはworktreeによらず同じ）のhitはC2と同じになると考えた（推論）。hitproofで、C4だけがhitする対照の手順があった場合に限ってtimingすると決め（反例は常に行う）、hitproofでR5（vendorのbuild.rsが`OUT_DIR`へ書いたfileを`include!`）がC2でmiss、C4でhitだった（`OUT_DIR`のpathが鍵に入り、basedirsで正規化される）ため、C4もtimingする（`plan.json`の`c4Timed: true`）。
- C1はLinuxだけで測る（macOSは予算のため）。C1は段1との比較のための条件で、`CARGO_INCREMENTAL=0`のsccacheはmacOSでもC3が代表する。
- 反例で誤合格が出た候補も時間を測る（判定は不採用のまま。範囲を限った採用をownerが判断する材料にする）。段1は誤合格の候補のtimingを省いた。
- 除外（理由）：Cranelift backend・並列frontend・Cargoのworkspaceをまたぐcache（cross-workspace cache）はnightlyだけの機能で、利用者の安定版の開発に勧められない。`SCCACHE_ALLOW_INCREMENTAL=cache`は上の警告のため。共有の`build.build-dir`（1.91で安定化。`target-dir`はworktreeごと）は、Cargoのlockの待ちと上流の未解決の報告（#14053、#17508）があり、測る場合は別の場面の設計（lockの待ちの測定）が要るため、この段では予算に入れない（未測定として記録する）。

### 場面

1つの反復（block）は、1つの条件・1つの対象で、次を順に行う。時間は検証のコマンドの開始から全worktreeの終了までの壁時計。

| 場面                | 内容                                                                                                                                    | 参照の状態 |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| S1-cold             | 新しいworktree（w1）の初回（sccacheの条件は空のcache）                                                                                  | s0         |
| S2-nochange         | 変更なしの再実行                                                                                                                        | s0         |
| S3-fn-body          | 関数の内部の変更（段1と同じ）                                                                                                           | s3         |
| S4-public-api       | 公開APIの変更（段1と同じ）                                                                                                              | s4         |
| S5-dependency       | 依存の変更（段1と同じlockの差替え）                                                                                                     | s5         |
| S6-new-worktree     | 別のworktree（w2）の初回                                                                                                                | s0         |
| S7-parallel-2       | 新しいworktree 2つ（w3・w4）を同時に。w4は必ず失敗                                                                                      | s0・sF     |
| S8-parallel-4       | 新しいworktree 4つ（w5〜w8）を同時に。w8は必ず失敗。Linuxだけ（macOSは予算のため）                                                      | s0・sF     |
| S9-long-lived-cache | sccacheの条件だけ：同じ条件・対象の全反復で共有するcache（最初のblockで種のworktreeをbuild）で、新しいworktree（w9）の初回。Aの基準はS6 | s0         |

- B'はS1〜S6（cacheを共有しないので、並行の効果は各buildの短縮と同じ向き）。DはS1・S3・S4・S5（linkを伴う場面。S2はlinkしない）。
- 場面の後に、新しいworktreeの成果物（`target/debug`の下の実行file。Cargo 1.100の配置では`build/<pkg>/<hash>/out/`等）に、同じblockの別のworktree（とS9の種）の絶対pathが入っていないかを走査する。VMのdiskが小さいので、w3以降は走査の後に消す。
- 限界：macOSの既定（`split-debuginfo=unpacked`）ではdebug情報が実行fileに入らず`.o`等に残るため、macOSの走査はほぼ空になる（推論）。macOSの走査の結果は「pathなし」の証拠に使わない。
- 限界：故意の失敗のFD4（同じworktreeで定数を変える）は内容の鍵が変わるためmissになり、cacheの誤りを検出する力は弱い。別のworktreeからの誤りの検出は反例のP2が担う。
- 限界（反例P2）：`expectText`を持たないため、P2の非0終了が、assertionの値の差（`m_val::value()`=6と期待値5）によるものか、test実行前のcompile失敗かを区別しない。記録では全条件のP2が非0で終わり期待どおりだが、失敗の理由は確認していない。計画（`fixture.mjs`）は固定済みで再測定しないため直さない。P3は`error[E0308]`の`expectText`で理由を確認している。
- 限界（summaryの集計）：`summary`は`results/`に台帳がある環境だけを数え、計画の環境・条件・場面のうち台帳が無い組を測定不能として補わない。今回の記録は計画の2環境（macOS・Linux）とも台帳があり、公開した判定には影響しない（macOSにC1の測定がないのは計画どおり）。台帳が丸ごと欠ける記録にこの`summary`を使う場合は、先に環境ごとの台帳の有無を照合する。
- 限界（Linuxのセットアップ）：`probe/commands.md`のLinux containerの`apt-get install`はパッケージ版を固定していない（base imageのdigestだけを固定）。gcc・git・libc6-dev・nodejsの4 package（`dpkgPackages`）の版がずれた場合は、最初のharnessのコマンドの`verifyToolchain`が`toolchain mismatch`で止まり（`xz-utils`・`ca-certificates`は照合しない）、測定には進まない（記録の測定では一致を確認済み）。版を固定した再現が要る場合は、導入後のimageのdigestを記録する。
- 補足（CodeRabbitの指摘の後の`bench.mjs`の直し）：`prep`の参照の判定に終了codeの照合を、`expecthit`に失敗した予備の除外を加えた。記録済みの結果（`ref.jsonl`は全件が成功状態で0・`sF`で101、`expecthit`の出力）は直しの前後で変わらないことを確かめた。測定は再実行していない。
- 限界：S9の種と全反復は同じcommitである。commitがずれていく長期のcacheは測らない。
- 限界：blockのdisk（`du -sk`）はw3以降を消した後に測るため、sccacheの条件（w9と長く使うcacheを含む）とDの条件で構成が違う。「+50%」は採用候補の限定の条件としてだけ使う。
- 故意の失敗（反復1と10の終わり）：FD1 compile error、FD2 失敗する単体test、FD3 FD2を別のworktree（w2）だけに入れ、w1は合格のまま、FD4 cacheされるlibの定数（`ASC_1969_WT`）だけを変え、統合testが失敗すること。

### 正しさの反例（合成fixture、`probe/fixture.mjs`）

caseごとに新しい`SCCACHE_DIR`とserverで始め（caseの間でcacheを共有しない）、serverの`SCCACHE_LOG=debug`のlogから、手順ごとにcrateのhit/missを読む。各手順はtestを実行し、`ORACLE`の全項目（15項目）を、その手順の入力から決まる期待値と照合する（期待外れのまま合格すれば誤合格）。REF（手順ごとに新しい`target`、cacheなし、incrementalなし）でfixture自体の妥当性も確かめる。

危険ごとにcrateを分けた。vendorのcrateは、全worktreeで同じpathのdirectory sourceで、registryのcrateと同じくincrementalにならない。

| case | 危険                                                                                      | 対象のcrate  |
| ---- | ----------------------------------------------------------------------------------------- | ------------ |
| R1   | vendorのcrateが別のworktreeからhitする（前提）                                            | `v_plain`    |
| R2   | vendorのproc-macroが展開時に読む環境変数（cargo・sccacheが追跡しない）                    | `v_pm_user`  |
| R3   | vendorのproc-macroが展開時に読むfile（同じpathで内容が別）                                | `v_pm_user`  |
| R4   | vendorのbuild.rsの環境入力をrustc-env・`env!`で埋め込む                                   | `v_benv`     |
| R5   | vendorのbuild.rsが`OUT_DIR`へ書いたfileを`include!`                                       | `v_bgen`     |
| R6   | vendorのbuild.rsだけで決まるcfg                                                           | `v_cfg`      |
| P1   | 同名・同versionのcrateが別のworktreeで別の値                                              | `m_val`      |
| P2   | cacheされるlibの定数だけを変えて統合testを失敗させる                                      | `m_val`      |
| P3   | 故意のcompile errorを別のworktreeだけに入れる                                             | `m_val`      |
| P4a  | 変更のmtimeが別のworktreeの後のbuildより古い                                              | `m_val`      |
| P4b  | 変更のmtimeを自分のtargetより古くする（cargo自体の既知の限界。Aでも誤り得る）             | `m_val`      |
| P5   | 同じworktreeでbranchを行き来する                                                          | `m_val`      |
| P6   | build.rsの環境入力（同じworktree・別のworktree）                                          | `m_build`    |
| P7   | build.rsのfile入力（同上）                                                                | `m_build`    |
| P8   | workspaceのproc-macroが読む環境変数                                                       | `m_pmu`      |
| P9   | workspaceのproc-macroが読むfile                                                           | `m_pmu`      |
| P10  | `env!("CARGO_MANIFEST_DIR")`が自分のworktreeを指すか                                      | `m_manifest` |
| P11  | module fileの内容が別                                                                     | `m_mod`      |
| P12  | 別の値の2つのworktreeを同時にbuild                                                        | `m_val`      |
| P13  | featureの切替え                                                                           | `m_val`      |
| P14  | dep-infoに無い新しいfile（同じworktree。`extra.rs`の横に`extra/mod.rs`、E0761になるはず） | `m_mod`      |
| P14x | 同上（別のworktree。同じ`lib.rs`・`extra.rs`に`extra/mod.rs`が加わる）                    | `m_mod`      |
| P15  | build.rsが`OUT_DIR`へ書いたfileを`include!`（入力はworktreeのfile）                       | `m_inc`      |
| P16  | build.rsだけで決まるcfg（入力はworktreeのfile）                                           | `m_cfg`      |

- 各caseは、対照の手順（同じ入力の別のworktree、またはP5・P13・P14の同じworktreeで前の内容へ戻す）で対象のcrateがhitすることを前提とし、入力を変えた手順（variant）で値を照合する。追跡されない入力（R2・R3・P8・P9）では鍵が変わらないので、対照がhitすればvariantもhitし、古い値が出れば誤合格になる。
- 前提の固定：計画の固定の前に`bench.mjs hitproof`（setupとcontrolの手順だけ。variantを実行しないので反例の結果は見ない）で、条件・手順ごとのhitを確かめ、`plan.json`の`oracleExpectHit`に固定した（[予備の結果](#予備hitの確認計画の固定の前)）。本番で、計画が「hitする」とした手順がhitしなければ、その候補は「正しさの検査の欠落」。計画が「hitしない」とした手順（例：C1でpathのcrateは別のworktreeのpathが鍵に入る、C2・C4でmemberはincrementalでcacheされない）は、cacheが成果を返さないことの記録で、その危険はその条件では起きない（hitした場合は値で照合する）。
- 反例を行う条件はA・C1〜C4（C1はLinuxだけ。macOSではC1を測らないので反例も行わず、`oracleExpectHit.mac.C1`は使わない）。B'・Dは成果の再利用を加えないので、反例は行わない（正しさは、timingの参照との照合と故意の失敗で確かめる）。

### 照合と、不一致・揺れの扱い（指摘1）

- 参照：状態（s0・s3・s4・s5・sF）ごとに、cacheなし・`CARGO_INCREMENTAL=0`・新しい`target`・専用の`TMPDIR`でbuild・test。FAILEDのtestが計画の期待（sFは`asc_1969_wt`だけ、他は無し）と同じになるまで最大3回（揺れる偶然の失敗を参照にしない）。
- 各回の各worktreeを参照と照合し、誤合格（参照でFAILEDのtestがok、参照が非0で合格）・一致・不一致に分ける。不一致・誤合格のworktreeは、その場で単独で再実行し（時間に使わない）、再実行で一致すれば**揺れ**、再実行でも不一致なら**持続**とする。
- 時間の比較に使う回：開始時の負荷の基準を満たし、実行中の外部の負荷が基準以下で、全worktreeが一致か揺れ（揺れの回は、`--no-fail-fast`で全test binaryを実行しているので時間は有効）。
- 候補の**持続の不一致**：Aの同じ（環境・対象・場面）で同じtestが持続して失敗していない場合、または持続のあったworktreeの数が候補でAより多い（Fisherの片側検定でp < 0.05）場合に、候補の不一致とする（未判定）。Aの持続も記録する。
- 故意の失敗のFD3で、変えていない別のworktree（w1）が失敗した場合は、単独でもう1回実行し、2回とも失敗した時だけ持続の不一致とする（2回目に成功すれば揺れとして`failure-detection.jsonl`に記録し、件数を`verdict.json`の`extra.fdOtherFlaky`に出す）。
- 反例は条件ごとに1回だけ行う。例外で止まった後の再開では、まだ記録の無い条件だけを実行し、記録を退けて・消してやり直さない（commands.mdの、消すblockと再開のblockを分けた手順）。手順の数は（case・id）の重複を除いて照合する。REFは判定の対象でなく誤合格を隠す危険も無いので、例外で終わった時に限ってやり直し、REFの判定は例外の無い最後の回の記録だけで行う（各記録に実行の番号`run`を付ける）。Aの記録が重なった場合、P4bの免除は後の記録（後の完了した回）で照合する。例外で終わったblockの誤合格と期待した診断の無い記録も、blockの再実行で消さずに数える（独立レビューのH-1）。
- 候補の**揺れの増加**：（環境・対象・場面の群）ごとに、揺れのあった回の数を候補とAで比べ、候補がAより3回以上多く、かつFisherの片側検定でp < 0.05なら、不安定さの増加（未判定）。

### 負荷の記録と除外（指摘5）

| 環境                               | 外部の負荷の測り方                                                                                                                                                                                            | 開始の基準（2回続けて）            | 実行中の除外（平均）     |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------- | ------------------------ |
| macOS（この機器）                  | `ps`の`%cpu`の和から、自分のprocessの木（このscriptの子孫、実行fileが専用directoryの下、sccacheのserver）と、自分のbuildが起こすOSのdaemon（`syspolicyd`・`kernel_task`等、`plan.json`の`inducedComm`）を除く | 1.5 core以下                       | 1.5 coreを超えた回は除く |
| Linux（Docker DesktopのVM、4 CPU） | VMの外部：`/proc/stat`のbusyからcontainerのcgroupの使用（`cpu.stat`）を引く。hostの外部：hostが5秒ごとに書く値（上と同じ方法で、Docker DesktopのVMのprocessも除く）                                           | VM 0.5 core以下、host 2.0 core以下 | 同じ値を超えた回は除く   |

- 基準の値は、計画の固定の前（dry runの間）に観測したこの機器の外部の負荷から決めた：他のsession（別のIssueの試行のnpm install・headlessのChrome等）で、hostの外部の負荷は1〜5 coreの間で動いた（確認済み、hostの記録の値）。最初の案（macOS 1.0、host 1.0）では待ちが続いて進まなかったため、macOSを1.5 core（8 threadの約2割）、Linuxのhostを2.0 core（VMの4 vCPUの外に残るthreadの半分）にした。基準を満たさない回は時間に使わず、Aと候補を同じ規則で除く。
- 2秒ごとに測り、場面の全体（全worktreeの終了まで）の平均・最大を記録する（段1は最初のworktreeの間だけだった）。1分load averageも参考に記録する。
- macOSの`ps`の`%cpu`は、直近の約1分の減衰平均である（`man ps`）。短い瞬間の負荷は薄まる（限界）。
- LinuxはmacOSと同じ物理機器の上のVMで、独立した機器ではない（限界）。
- 外部の負荷の測り方は、自分の処理の一部（Linuxのcgroupに課金されないkernelの書き戻し、macOSの`inducedComm`に無いdaemon）を外部と数え得る（推論）。I/Oの多い条件ほど除かれやすくなる偏りを避けるため、場面ごとに、外部の負荷で除いた回の率が候補とAで0.3を超えて違い、かつFisherの両側検定でp < 0.05なら、その場面は「測定不能（除外の率がAと違う）」とする（`plan.json`の`maxExclusionDiff`）。ただし「悪化」は上書きしない（遅い候補の悪化を消さない）。推論：反復10回・`minValid` 8では、除外の率の差が0.3を超える時点で片方の有効な回が8未満になり、その場面は既に測定不能なので、この規則は今の設定では判定を変えない（3回目のレビューのL-g）。S9の種のbuildが0以外で終わった（対象・条件）のS9は時間に使わない。

### 反復と順

- 反復は10回。対象は反復ごとに交互（奇数の反復はhexylから、偶数はripgrepから）、条件の順は種（`orderSeed`）から決まる乱順。
- 予算が尽きた場合は、残りのblockを測定不能とする。判定には各場面の有効な回が8回以上要る（`minValid`。足りなければ測定不能）。

### 採否の規則

ownerの決定（誤合格1件で不採用、中央値30%以上短縮かつp90非悪化の場面が2つ以上で採用候補、30%未満は現行維持）を、監査の指摘に沿って次のとおり厳しくする。

1. **誤合格**が1件でもあれば不採用（反例のP4bは、Aも同じ手順で誤った場合を除く）。
2. **正しさの検査の欠落**（反例の手順の数がREFと違う、REFが期待どおりでない、計画が「hitする」とした手順がhitしない、故意の失敗の記録の欠け、期待した診断の無い非0終了、Dのlinkerの確認ができない、blockの例外）は「採用しない」。
3. 場面の判定：有効な回が8回以上で、中央値の比（候補/A）の95%信頼区間（bootstrap、10000回、種1969）の上限が0.70以下、かつ候補のp90（nearest-rank）がAのp90以下なら**改善**。比が1.10を超え、かつ区間の下限が1を超えれば**悪化**。
4. 頻度の高い場面（S2・S3・S4）のどれかが、どの環境・対象でも**悪化**なら不採用。
5. 加重の待ち（点推定の比が1を超え、かつ場面ごとに回を引き直すbootstrap（10000回、種1969）の95%区間の下限が1を超える時に悪化とする。雑音による1.01で不採用にしない）：環境・対象ごとに、重み（S2を2、S3を5、S4を5、S5を0.2、S6を1。1つのIssueで新しいworktreeを1回、編集の後の検証を10回、変更なしの再実行を2回、依存の変更を0.2回と仮定）で中央値を加重した和の比（候補/A）が1を超えれば不採用。測った場面だけで計算する（DはS3・S4・S5）。
6. 証拠の単位＝（対象・場面の群）。群は、cold（S1）・nochange（S2）・edit（S3・S4）・dependency（S5）・new-worktree（S6〜S9）。環境が違っても同じ単位は1つに数える。単位の中のどれかの場面がどれかの環境で改善し、その単位のどの場面も悪化しなければ、その単位は基準を満たす。基準を満たす単位が2つ以上なら採用候補、2つ未満なら**現行維持**。ownerの「場面が2つ以上」は、段1と同じく、同じ種類の場面の別の対象（例：hexylとripgrepのS6）でも2つと数える（段1より緩くしない。違う群を2つ求めるかはownerの判断）。ただし、測定不能（有効な回が8回未満）の場面が改善だったと仮定すれば2つ以上に届く場合は、現行維持にせず「未判定（測定不能の場面が判定を左右する）」とする（測っていないものを現行維持と扱わない。dry runで、有効な回の足りない条件が現行維持になることを見つけて足した）。
7. 採用候補でも、持続の不一致があれば「未判定（正しさの不一致）」、揺れの増加があれば「未判定（不安定さの増加）」、加重の待ちが測定不能なら「未判定」。
8. 採用候補の限定の条件：物理ディスク（blockのdirectoryの`du -sk`。sccacheのcacheを含む）の中央値がAの+50%を超える、または成果物に別のworktreeのpathが入った。

### 予算

| 環境         | 内容                                                                                                                                                                                              |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| この機器     | macOS、Intel Core i7-1068NG7（8 thread）、32GB。toolchain・sccacheを`/private/var/tmp/asc-1969-s1b/`へ置く                                                                                        |
| Linux x86_64 | Docker Desktop（VM：4 CPU、11.7GB、VMのdiskの空き約20GB）上の`debian:bookworm-slim`（段1と同じdigest）。toolchain・sccache・linkerはcontainerの`/opt/asc/`へ置く。macOSの測定と同時には動かさない |

- 予算：1環境8時間（反例・参照・timingの最初のコマンドからの壁時計。負荷の待ちを含む）。各blockの前に空きディスク8GB以上。
- 見積り（推論。段1のblockの時間から）：Linuxは1反復約42分（A 8分、C1〜C4 各6分、B' 4分、D 3条件で約6分）で10反復約7時間、反例（約25分）・参照・故意の失敗を足して約7.8時間。macOSは1反復約37分（A 7分、C2〜C4 各6.5分、B' 5分、待ち等を2割）で10反復約6.2時間、反例（約40分）・参照を足して約7.1時間。予算が尽きた場合は最後の反復が欠ける（対象・条件を反復ごとに交互・乱順に進めるので、欠けは条件の間で偏らない）。各場面の有効な回が8回以上なら判定できる。
- dry run（Linux、1反復、hexyl全条件とripgrepのA・C3・Dw、83場面、2026-12-02T20:07〜22:35Z）の観測（確認済み、生の記録はcommitしない）：負荷の待ちが合計6749秒、場面の時間が合計1559秒で、待ちが時間の約4倍だった。83場面のうち25場面（約3割）が実行中のhostの外部の負荷（他のsessionのtest等）で無効だった。この状態が続けば、予算の8時間では10反復に届かず、有効な回が8回未満の場面は測定不能になる（推論）。macOSのdry run（参照の5状態×2対象、hexylのAとC3の1反復、15場面）では、参照は期待どおり（`sF`は`asc_1969_wt`だけが失敗）、故意の失敗は8件すべて検出、負荷の待ちは合計186秒、15場面のうち6場面が実行中の外部の負荷（平均1.4〜2.1 core）で無効だった（確認済み）。その場合も規則は変えず、測定不能として記録する。独立レビューのL-7（`ORACLE`の行を本物のcargoの出力で読めるか）を確かめるため、macOSで反例の参照（REF）だけを別の記録のdirで実行した：74手順すべてで15項目が期待どおり読めて一致した（確認済み、2026-12-02T23:18Z。候補の条件は実行していない。本番の反例は計画の固定の後に、新しい記録のdirでREFから行う）。
- 独立レビュー（M-7）の見込み：有効な回の割合が0.7なら、ある場面で10回中8回以上が有効になる確率は約38%で、Aと候補の両方では約15%になる（推論）。この機器で他のsessionの試行が続く限り、多くの場面が測定不能になり得る。計画は変えずに測り、測定不能を測定不能として記録する。静かな時間帯の指定・候補の優先の順はownerの判断として報告する。
- 段2（有料のモデル試行）は行わない。

## 予備：hitの確認（計画の固定の前）

`bench.mjs hitproof`で、sccacheの4条件（C1〜C4）について、各caseのsetupとcontrolの手順だけを実行し（variantの役の手順は実行しない。setupとcontrolを兼ねる`both`の手順（P5・P10・P13）は実行する。反例の値は照合しない）、対照の手順で対象のcrateがcacheからhitしたかを、serverのdebugのlogで読んだ（確認済み、`results/<環境>/hitproof.jsonl`。commitした台帳は、手順ごとに対象のcrateの結果とhitしたcrateの一覧に絞った）。2026-12-02T18:5x〜19:46Z（UTC）、両環境とも全条件49手順、例外なし。

| 対照の手順（対象のcrate）                                            | C1            | C2                         | C3            | C4                         |
| -------------------------------------------------------------------- | ------------- | -------------------------- | ------------- | -------------------------- |
| R1・R2・R3・R4・R6（vendor）                                         | hit           | hit                        | hit           | hit                        |
| R5（`v_bgen`、`OUT_DIR`）                                            | miss          | miss                       | hit           | hit                        |
| P1・P2・P3・P6・P7・P10・P11・P14x・P15・P16（別のworktreeのmember） | miss          | cacheしない（incremental） | hit           | cacheしない（incremental） |
| P5・P14（同じworktreeで前の内容へ戻す）                              | hit           | cacheしない（incremental） | hit           | cacheしない（incremental） |
| P8・P9（workspaceのproc-macroを使う`m_pmu`）                         | miss          | cacheしない（incremental） | miss          | cacheしない（incremental） |
| P13（featureを戻す。hitproofでは`alt`を作らずに戻す）                | 再compileなし | 再compileなし              | 再compileなし | 再compileなし              |

- 両環境で同じ結果だった（確認済み）。
- 段1で反例がcacheを通らなかった理由の一部が分かった：workspaceのproc-macro（`p_pm`）のdylibはworktreeごとにbuildされ、それを使うcrateの鍵が変わる（P8・P9は全条件でmiss。推論：dylibの中身にworktreeのpathが入る）。段1の`app`はproc-macroを使っていたため、別のworktreeからhitしなかった。
- C1（basedirsなし）では、memberは別のworktreeからhitしない（`CARGO_MANIFEST_DIR`等のpathが鍵に入る）。同じworktreeで前の内容に戻すとhitする。vendor（registry）のcrateは、pathがworktreeによらず同じなので全条件でhitする。
- R5は`OUT_DIR`（worktreeの`target`の下）のpathが鍵に入り、basedirsのある条件（C3・C4）だけがhitした。計画の決めごと（C4だけがhitする手順があればC4もtimingする）に当たるので、C4もtimingする。
- この結果を`plan.json`の`oracleExpectHit`に写した（`bench.mjs expecthit`）。本番の反例で、ここでhitした手順がhitしなければ検査の欠落とする。
- 推論（反例の前の予想。判定には使わない）：R2・R3は対照がhitしたので、追跡されない入力を変えた手順もhitし、全sccacheの条件で古い値が出る可能性が高い。P10はC3でhitしたので、`CARGO_MANIFEST_DIR`が別のworktreeを指す可能性が高い。

## 計画の独立レビューと、測定の開始

- 1回目（`bdeb843d0`、host-session、Claude Code opus、読取りだけ。差分のsha256 `edf52983…5f2b`）：High 2件（反例・例外のblockの誤合格が集計から消え得る／macOSでdry runの長く使うcacheが本番に残る）、Medium 10件、Low 7件。`0832bd424`で直した。
- 範囲を絞った再レビュー（`0832bd424`、同じ経路。差分のsha256 `1dccf1fe…6c56`）：前回のHigh・Mediumのうち、H-2・M-1・M-2・M-5・M-6等は直ったと確認された。新しくHigh 1件（commands.mdの手順が、止まった後の再開で反例とtimingの記録を消す）、Medium 2件（再開で反例の手順の数が合わない／除外の率の比較が雑音で測定不能を作り「悪化」も消す）、Low 4件。
- この時点では、依頼の決めごと（再レビューは1回まで。なおMedium以上が残れば止めて報告）に従い、反例・timingの本番の測定を止めた。再レビューの指摘は`5dc5b6f1b`で直した（次の3回目のレビューで確かめた）：手順を「1回だけ消すblock（反例の記録があれば止まる）」と「再開のblock」に分けた、手順の数を（case・id）の重複を除いて照合する、REFは例外の時だけやり直す、除外の率の比較にFisherの両側検定（p < 0.05）を足し「悪化」を上書きしない、種の記録と長く使うcacheの有無が食い違えば止める、種のbuildが失敗したS9を時間に使わない、S9の持続をAのS6と比べる、FD3の揺れの件数を`extra.fdOtherFlaky`に出す、hostの負荷の記録の起こし方を具体的に書く。
- ownerの決定（2026-12-03、Issueのcomment）：再レビューは1回までという方針の例外として、直した部分に限った独立レビューをもう1回行い、通れば測定に進む。誤合格1件で不採用は維持。進行役の決定：同じ機器の他の有料の試行（#2028等）が終わってから測定を始める。「場面が2つ以上」は段1と同じ解釈。共有のbuild-dirは未測定として記録する。
- 3回目（`5dc5b6f1b`、直した部分に限る、同じ経路。差分のsha256 `b90e5a75…eac`）：N-1〜N-3とL-1〜L-4は直ったと確認された。新しくMedium 2件（M-A：再開のblockを2回目に流すと`docker cp`が写し先の下へ入れ、hostの写しが古いまま残る／M-B：REFをやり直しても前の回の失敗の記録で`refValid`が偽のまま残る。どちらも「採用しない」側に倒れ、誤合格を見逃す向きではない）、Low 7件。次のcommitで直した：hostの写しを毎回入れ替える、REFの記録に実行の番号を付けて例外の無い最後の回だけで判定する（testを足した）、消すblockは記録のdirectory自体の有無で止まる、prepは`refs.json`があれば作り直さない、種のbuildの途中で止まった時の戻し方、再開の前に負荷の記録の生存を確かめる、種の失敗で外したS9に理由を付ける、除外の率の規則が今の設定では判定を変えないことの注記。L-f（Aの記録の重なり）は、後の記録が後の完了した回なので変えない。この修正は独立レビューを受けていない（依頼の決めごとで再レビューはこれが最後。修正は再開の経路と記録の読み方に限り、測定の規則・閾値・反復・場面は変えていない）。

## 測定の条件（確認済みは台帳から。進行役の観測は未commit）

- 計画を固定したcommit：`2a17f7ee4`（各測定のblockの先頭で`git diff --quiet`により照合）。toolchain・sccache・linkerのsha256は各コマンドの最初に照合した（`toolchain.jsonl`）。
- Linux：2026-12-03T03:05Z〜11:06Z（予算8時間を使い切った）。macOS：11:06Z〜18:28Z（10反復を終えた）。両環境とも例外で終わったblockは0、再開は0回（`timing-runs.jsonl`の`resumedBlocks`は0）。
- 外部の負荷：進行役の決定は「同じ機器の他の試行が終わってから始める」だったが、#2028の試行と、ownerの別のprojectのbuild（cargo・ffmpeg）が続き、静かな状態が2回続けて観測されなかった（進行役の観測、台帳に無い：2026-12-02T23:38Z〜12-03T02:58Zに10分ごとに`ps`とdockerを確かめ、他の試行のprocessは毎回0〜23件、`sysctl vm.loadavg`の1分の値は3〜558）。ownerの指示（会話で進行役を経由して受けたもの。Issueのcommentは無い、2026-12-03）で待たずに始め、固定した負荷の規則（開始のgateと実行中の除外）をそのまま適用した。規則は変えていない。
- 負荷の値（確認済み。`timing.jsonl`の各場面の`load.hostExt.mean`・`load.ext.mean`の分布の中央値・p90・最大を進行役が数えた。`summary`の出力ではない）：Linuxのhostの外部は中央値0.86 core・p90 1.59・最大4.72、VMの外部は中央値0.02 core。macOSの外部は中央値0.67 core・p90 0.90・最大2.06。開始のgateの待ち（`gate.gateWaitSec`の和）は合計Linux 14627秒（場面の時間`sec`の和10988秒より長い）、macOS 5711秒。
- 外部の負荷で除いた回：Linux 33/659（5.0%）、macOS 13/740（1.8%）。予算切れで測れなかったblock（各blockの全場面）：Linux 85 block、macOS 0。
- 未測定：共有の`build.build-dir`（計画のとおり。上の「除外」）。macOSのC1・S8・D（計画のとおり）。

## 結果

集計は`bench.mjs summary`の出力（[`results/verdict.json`](results/verdict.json)（prettierで整形）・[`results/summary.tsv`](results/summary.tsv)・[`results/oracle-cases.tsv`](results/oracle-cases.tsv)・[`results/failure-causes.tsv`](results/failure-causes.tsv)）。

### 判定

| 条件 | 判定（`verdict.json`）                   | 主な理由                                                                                                                                   |
| ---- | ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| B'   | 未判定（測定不能の場面が判定を左右する） | Linuxの全場面が有効な回8回未満（予算切れ、B'は5回）。macOSは全場面「どちらでもない」（中央値の比0.93〜1.00）                               |
| C1   | 不採用（誤合格）                         | Linux：R2#3・R3#3                                                                                                                          |
| C2   | 不採用（誤合格）                         | 両環境：R2#3・R3#3                                                                                                                         |
| C3   | 不採用（誤合格）                         | Linux 35件・macOS 36件（全件で`env!("CARGO_MANIFEST_DIR")`が別のworktreeを指す）。macOSのripgrepのS3・S4が悪化、成果物に別のworktreeのpath |
| C4   | 不採用（誤合格）                         | 両環境：R2#3・R3#3                                                                                                                         |
| Dm3  | 未判定（測定不能の場面が判定を左右する） | Linuxだけの条件で、全場面が有効な回8回未満（予算切れ）                                                                                     |
| Dm2  | 同上                                     | 同上                                                                                                                                       |
| Dw   | 同上                                     | 同上                                                                                                                                       |

- 採用候補は無い。sccacheの条件はすべて、ownerの規則「誤合格1件で不採用」で不採用（範囲を限った採用は認めない）。B'とDは、Linuxの予算切れで判定に要る回数（8回）に届かず未判定。

### 反例（各条件1回、74手順、REFは両環境で74手順すべて期待どおり）

| 条件 | 環境  | 誤合格 | 内容                                                                                                                                                                                                   | hitの前提（計画の`oracleExpectHit`） |
| ---- | ----- | ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------ |
| A    | 両方  | 0      | P4b（mtimeを古くする、cargo自体の既知の限界）はAも誤るので、候補の免除に使う                                                                                                                           | -                                    |
| C1   | Linux | 2      | R2#3（vendorのproc-macroが読む環境変数を変えても古い値）、R3#3（同じくfile）。対照はhit                                                                                                                | すべて一致（欠落なし）               |
| C2   | Linux | 2      | 同上                                                                                                                                                                                                   | 同上                                 |
| C2   | macOS | 2      | 同上                                                                                                                                                                                                   | 同上                                 |
| C3   | Linux | 35     | 35件すべてに`manifest_dir`の不一致（`m_manifest`が対照・variantの手順で別のworktreeからhitし（buildしなかった手順は前の手順の値が残った）、P10の危険が全手順に出た）。他の値も誤ったのはR2#3・R3#3だけ | 同上                                 |
| C3   | macOS | 36     | Linuxと同じ＋P12#2（`manifest_dir`だけ）                                                                                                                                                               | 同上                                 |
| C4   | Linux | 2      | R2#3・R3#3                                                                                                                                                                                             | 同上                                 |
| C4   | macOS | 2      | R2#3・R3#3                                                                                                                                                                                             | 同上                                 |

- R2・R3は、sccacheの文書が述べる制約（proc-macroが読む環境変数・fileは追跡されない）で、vendor（registryと同じ扱い）のcrateに当たる。incrementalを保つC2・C4でも、依存のcrateはcacheされるため誤る。
- C3（`SCCACHE_BASEDIRS`＋`CARGO_INCREMENTAL=0`）では、workspaceのmemberが別のworktreeからhitし、`env!("CARGO_MANIFEST_DIR")`が別のworktreeを指した（hitproofの予想どおり）。
- 故意の失敗：Linux 72件・macOS 80件すべて検出（Linuxは反復10に届かず、反復1の分だけ）。持続の不一致・揺れの増加は全候補で0件。Dのlinkerは、測った全blockで成果物の`.comment`に指定のlinkerがあった。

### timing（中央値の比＝候補/A、95%信頼区間、10反復（有効9〜10回）。macOSだけが判定に使える回数に届いた）

| 場面（macOS）       | 対象    | B'                   | C2                   | C3                   | C4                   |
| ------------------- | ------- | -------------------- | -------------------- | -------------------- | -------------------- |
| S3-fn-body          | hexyl   | 1.003 [0.977, 1.027] | 1.051 [0.990, 1.083] | 1.026 [0.974, 1.044] | 1.014 [0.985, 1.036] |
| S3-fn-body          | ripgrep | 0.964 [0.936, 0.983] | 0.995 [0.960, 1.019] | 1.190 [1.157, 1.208] | 1.009 [0.978, 1.035] |
| S4-public-api       | ripgrep | 0.971 [0.926, 0.989] | 1.007 [0.960, 1.026] | 1.144 [1.091, 1.179] | 1.008 [0.961, 1.044] |
| S6-new-worktree     | hexyl   | 0.949 [0.930, 0.962] | 0.670 [0.644, 0.680] | 0.636 [0.612, 0.654] | 0.701 [0.680, 0.718] |
| S6-new-worktree     | ripgrep | 0.928 [0.912, 0.950] | 0.866 [0.850, 0.888] | 0.742 [0.718, 0.760] | 0.850 [0.832, 0.877] |
| S7-parallel-2       | hexyl   | -                    | 0.631 [0.606, 0.671] | 0.586 [0.567, 0.610] | 0.632 [0.611, 0.656] |
| S7-parallel-2       | ripgrep | -                    | 0.856 [0.833, 0.877] | 0.707 [0.688, 0.722] | 0.828 [0.806, 0.844] |
| S9-long-lived-cache | ripgrep | -                    | 0.868 [0.847, 0.890] | 0.740 [0.723, 0.765] | 0.858 [0.827, 0.887] |

- 全場面の値は`results/summary.tsv`。macOSで「改善」（区間の上限0.70以下かつp90が非悪化）だったのは、hexylの新しいworktreeの群だけ（C2：S6・S7、C3：S6・S7・S9、C4：S7）で、どれも単位は「hexyl/new-worktree」の1つ（2つに届かない）。ripgrepでは区間の上限が0.70を超えた。誤合格で不採用なので、時間は判定を変えない。
- macOSのhexylのS1-cold（cold build）は、C2 1.136・C3 1.115・C4 1.153で「悪化」（規則4の対象外なので判定は変えない）。
- 加重の待ちの比（macOS）：B' 0.978（hexyl）・0.959（ripgrep）、C3はripgrepで1.055（区間の下限1.032）。
- Linux（5〜6回、判定に使えない。記述だけ）：Dの中央値はAより遅いか同じだった（例：ripgrepのS3でA 6.76秒、Dm3 7.73・Dm2 7.73・Dw 7.09秒。S5でA 23.60、Dm3 27.85・Dw 23.48）。既定のrust-lldより速い証拠は無い（推論。回数が足りないので判定しない）。B'のLinuxの点推定（5回）は0.87〜1.06（`summary.tsv`の中央値から進行役が割った値。判定の欄は測定不能のため「-」）。
- 推論：B'・Dの点推定は採用の閾値（区間の上限0.70）から遠く、Linuxを測り直しても採用候補に届く見込みは低い。
- 決定（2026-12-04、ownerの委任によるFable＋Codexの協議）：LinuxのB'・Dは測り直さず、**未判定（測定不能）**として記録する（不採用・現行維持とは扱わない）。#1969は、残る不確かさを受け入れる例外として閉じる（完了の基準をすべて満たしたとはしない）。配布するfileにsccacheの注意は足さない。
- 再開の条件：具体的なプロジェクトで、link・debug情報・worktreeをまたぐbuildが律速だと観測され、かつ安全に評価し直せる候補と環境がある場合。Linuxの機器やsccacheの新しい版が手に入っただけでは再開しない。
- 限界：成果物の走査は、計画の予想（macOSはほぼ空）と逆に、macOSのripgrepのC3で別のworktreeのpathを40件見つけ、Linuxは0件だった。Linuxの0件を「pathなし」の証拠に使わない。

### 計画からのずれ

- 測定の開始：上の「外部の負荷」のとおり、他の試行の終了を待たずに始めた（ownerの指示）。負荷の規則は固定のまま適用した。
- Linuxの予算切れ：開始のgateの待ちが場面の時間より長く、10反復のうち5〜6反復で予算（8時間）が尽きた。計画の見込み（dry runの観測）のとおり、測定不能として記録した（規則は変えず、やり直していない）。
- 3回目の独立レビューの指摘の修正（`2a17f7ee4`）は、測定の前の独立レビューを受けていない（依頼の決めごとで再レビューは3回目が最後）。修正のうち再開の経路は、測定で使われなかった（例外0件、再開0回）。集計の側の修正（REFを例外の無い最後の回だけで判定、種の失敗で外したS9の理由）は今回の集計で動いたが、REFは各環境で1回だけ・例外なし、種のbuildは全件code 0なので、修正の前の集計と結果は同じになると考える（推論。修正の前の版で集計し直してはいない）。

## 公開した記録

- 計画とscript：`README.md`、`probe/plan.json`、`probe/bench.mjs`、`probe/lib.mjs`、`probe/fixture.mjs`、`probe/bench.test.mjs`、`probe/commands.md`。
- 予備：`results/<環境>/hitproof*.jsonl`。
- 台帳：`results/<環境>/`の`toolchain.jsonl`・`oracle.jsonl`・`oracle-conditions.jsonl`・`ref.jsonl`・`timing.jsonl`・`timing-runs.jsonl`・`blocks.jsonl`・`seed.jsonl`・`failure-detection.jsonl`・`artifacts.jsonl`。集計：`results/verdict.json`・`results/summary.tsv`・`results/oracle-cases.tsv`・`results/failure-causes.tsv`。
- commitしていないもの：cargoの出力のlog、sccacheのdebugのlog、参照のtest一覧（`refs.json`）。
