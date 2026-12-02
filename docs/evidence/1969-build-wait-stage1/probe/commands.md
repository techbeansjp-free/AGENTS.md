# 準備と実行のコマンド（#1969 段1）

shellのscriptはrepositoryの言語の規則で`.sh`を置けないため、原文をここに載せる。`B=/private/var/tmp/asc-1969-s1`（作業用の専用directory。Spotlightの索引を`.metadata_never_index`で止める）。利用者のshell設定・PATHの永続設定は変えない（各コマンドの環境だけに`PATH`・`CARGO_HOME`を渡す）。`R`はこのrepositoryのroot（絶対path。`R=$(git rev-parse --show-toplevel)`で、準備の最初に一度だけ決める）。Nodeは18.15.0以上（`bench.mjs`が`fs.statfsSync`を使う。Linuxは`plan.json`のとおり18.20.4）。

各code blockは、`B`・`R`をexportした上で`sh -eu`に渡して実行する（照合を含むどのコマンドが失敗しても、そこで止まる）。

測定の後（PR #2025のレビュー）で、この手順を次のとおり直した。測定はこの修正の前の手順で行った。修正の前の手順は、照合が失敗しても次の行へ進み得る形だった。測定の時の照合（`shasum -c`）の出力はcommitしていない。導入後の`rustc`・`cargo`・`sccache`の版とsccacheの実行fileのsha256は、`bench.mjs`が各コマンドの最初に`plan.json`と照合し、全コマンドで一致した（`results/<環境>/toolchain.jsonl`）。Rustのtarballのsha256は、導入の後には照合していない。

- sha256の照合が成功した場合だけ、展開・導入・containerへの写しへ進む（照合から導入までを`&&`でつないで`( … )`で包み、失敗すれば`sh -eu`がそこで止める）。
- repositoryのfileを`$R`からの絶対pathで指す（準備の`cd`の後に、相対pathがずれないように）。
- hostの負荷を書くloopをbackgroundで動かし、終わりに止める（前景のloopでは次のコマンドへ進まない）。
- 2つ目のレビューで、次も直した。
  - `A && B`の形の行（取得・lockの複製）も`( … )`で包む（包まないと、`A`の失敗で`sh -eu`が止まらない）。
  - `bench.mjs`・`plan.json`を使う前に、測定に使った固定のcommit（`5de843a4e`）と一致することを`git diff --quiet`で確かめる（未commitの変更で別の計画を動かさない）。測定の時はこの確認をしていない。この2つのfileは`5de843a4e`の後に変えていない（`git log`で確認済み）。
  - Linuxの`prep`・`linkprobe`・`timing`を、注記（「同じ形」）でなくコマンドとして書き、hostの負荷の記録が動いている間に実行する。測定の時も、Linuxは4つを続けて実行した（`README.md`の時刻）。`linkprobe`・`timing`の台帳にはhostの負荷が記録されている（`--host-load-file`を渡した）。`oracle`・`prep`は負荷の待ちをしないので、台帳には記録されない。
  - 集計（`summary`）は、両環境の結果がそろった後に1回実行する（macOSの節から移した。`results/summary.tsv`は両環境の集計）。
  - 後片付けをcode blockにし、container名を設定し直す（blockごとに別の`sh`で実行するため）。

## macOSのtoolchain

```sh
mkdir -p $B/dl/rust-mac/x $B/dl/sccache-mac/x $B/rust-mac $B/bin $B/cargo-home $B/locks $B/src
touch $B/.metadata_never_index
cd $B/dl/rust-mac
curl -fsSLO https://static.rust-lang.org/dist/rust-1.100.1-x86_64-apple-darwin.tar.xz
curl -fsSL https://static.rust-lang.org/dist/rust-1.100.1-x86_64-apple-darwin.tar.xz.sha256
curl -fsSL https://static.rust-lang.org/dist/channel-rust-1.100.1.toml -o channel.toml
(echo '5b7037aed7436905b9c8ebc5af92554df9e045408a294a8f08f216ff7687d273  channel.toml' | shasum -a 256 -c \
  && grep -A6 '^\[pkg.rust.target.x86_64-apple-darwin\]' channel.toml | grep xz_hash)   # tarballのsha256と同じ値
(echo 'fcc73fde72f0b89120cf4a163cd0632da8c1b244a962af74c37ae7c330180de4  rust-1.100.1-x86_64-apple-darwin.tar.xz' | shasum -a 256 -c \
  && tar -xJf rust-1.100.1-x86_64-apple-darwin.tar.xz -C x \
  && x/rust-1.100.1-x86_64-apple-darwin/install.sh --prefix=$B/rust-mac \
    --components=rustc,cargo,rust-std-x86_64-apple-darwin --disable-ldconfig)   # plan.jsonのartifacts
cd $B/dl/sccache-mac
curl -fsSLO https://github.com/mozilla/sccache/releases/download/v0.20.1/sccache-v0.20.1-x86_64-apple-darwin.tar.gz
curl -fsSL https://github.com/mozilla/sccache/releases/download/v0.20.1/sccache-v0.20.1-x86_64-apple-darwin.tar.gz.sha256
(echo '9e828824e52e12bd9c164859e893f0fb344cb3811faf7ea708f3c718d108c100  sccache-v0.20.1-x86_64-apple-darwin.tar.gz' | shasum -a 256 -c \
  && tar -xzf sccache-v0.20.1-x86_64-apple-darwin.tar.gz -C x && cp x/*/sccache $B/bin/)
```

## 対象の取得と依存の事前取得

```sh
export CARGO_HOME=$B/cargo-home PATH=$B/rust-mac/bin:$B/bin:/usr/bin:/bin:/usr/sbin:/sbin
(git clone https://github.com/BurntSushi/ripgrep.git $B/src/ripgrep && git -C $B/src/ripgrep checkout 3e85c6c148fdce38a99ceeb9d2780dc7b03b4a4f)
(git clone https://github.com/sharkdp/hexyl.git $B/src/hexyl && git -C $B/src/hexyl checkout 6ecc29b9c8c84d08a7e860f7f69c22b113b480ea)
(cd $B/src/ripgrep && cargo fetch --locked); (cd $B/src/hexyl && cargo fetch --locked)
# 依存の変更（S5）のlock：複製で作り、元のcloneは変えない
(cp -R $B/src/ripgrep $B/locks/rg-tmp && cd $B/locks/rg-tmp && cargo update -p memchr --precise 2.8.2 && cp Cargo.lock ../ripgrep-S5.lock && cargo fetch --locked)
(cp -R $B/src/hexyl $B/locks/hx-tmp && cd $B/locks/hx-tmp && cargo update -p libc --precise 0.2.162 && cp Cargo.lock ../hexyl-S5.lock && cargo fetch --locked)
```

## 実行（環境ごと）

```sh
P=$R/docs/evidence/1969-build-wait-stage1/probe
# 測定に使った固定のcommitと一致しなければ止まる
git -C $R diff --quiet 5de843a4e -- docs/evidence/1969-build-wait-stage1/probe/bench.mjs docs/evidence/1969-build-wait-stage1/probe/plan.json
node $P/bench.mjs oracle    --plan $P/plan.json --base $B --env mac   # 反例。誤合格の条件はtimingから外す
node $P/bench.mjs prep      --plan $P/plan.json --base $B --env mac   # 状態ごとの独立した参照
node $P/bench.mjs linkprobe --plan $P/plan.json --base $B --env mac   # Dの要否
node $P/bench.mjs timing    --plan $P/plan.json --base $B --env mac
```

## Linux（Docker DesktopのVM上のcontainer）

hostで取得・照合したものをcontainerへ写す。依存のcrateはhostで取得した`CARGO_HOME`を写す（`--offline`で使う）。

```sh
mkdir -p $B/dl/rust-linux $B/dl/sccache-linux/x $B/hostload
# 照合が成功した場合だけ展開へ進む。失敗すると`sh -eu`がここで止め、containerへ写さない
(cd $B/dl/rust-linux && curl -fsSLO https://static.rust-lang.org/dist/rust-1.100.1-x86_64-unknown-linux-gnu.tar.xz \
  && echo 'cf0d1dc00dbccc0bc63ec0bdb3da8bafe3e969cb3fbfa36dc5e6205467a50fea  rust-1.100.1-x86_64-unknown-linux-gnu.tar.xz' | shasum -a 256 -c)
(cd $B/dl/sccache-linux && curl -fsSLO https://github.com/mozilla/sccache/releases/download/v0.20.1/sccache-v0.20.1-x86_64-unknown-linux-musl.tar.gz \
  && echo 'c9f6c5a3ae84d9da0956b28c357a365827bda33f3383647fc0b67484c74a5ea9  sccache-v0.20.1-x86_64-unknown-linux-musl.tar.gz' | shasum -a 256 -c \
  && tar -xzf sccache-v0.20.1-x86_64-unknown-linux-musl.tar.gz -C x)
C=asc-1969-s1-linux
docker run -d --name $C -v $B/hostload:/hostload:ro \
  debian@sha256:e67eeead736ff7bbe258ef088bff683635c561b1fcfefad0806c1df4ab49ce0e sleep infinity
docker exec $C sh -c 'apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq --no-install-recommends git gcc libc6-dev nodejs xz-utils ca-certificates && mkdir -p /opt/asc/bin /work/dl'
docker cp $B/dl/rust-linux/rust-1.100.1-x86_64-unknown-linux-gnu.tar.xz $C:/work/dl/
docker cp $B/dl/sccache-linux/x/sccache-v0.20.1-x86_64-unknown-linux-musl/sccache $C:/opt/asc/bin/sccache
docker exec -w /work/dl $C tar -xJf rust-1.100.1-x86_64-unknown-linux-gnu.tar.xz
docker exec -w /work/dl/rust-1.100.1-x86_64-unknown-linux-gnu $C ./install.sh --prefix=/opt/asc/rust \
  --components=rustc,cargo,rust-std-x86_64-unknown-linux-gnu --disable-ldconfig
for d in src locks cargo-home; do docker cp $B/$d $C:/work/$d; done
docker exec $C chown -R root:root /work
# 測定に使った固定のcommitと一致しなければ止まり、containerへ写さない
git -C $R diff --quiet 5de843a4e -- docs/evidence/1969-build-wait-stage1/probe/bench.mjs docs/evidence/1969-build-wait-stage1/probe/plan.json
docker cp $R/docs/evidence/1969-build-wait-stage1/probe $C:/work/probe
# host側：負荷を10秒ごとにfileへ書く（測定の間だけ。backgroundで動かし、このscriptの終わりに止める）
while :; do printf '%s %s\n' "$(date +%s)" "$(sysctl -n vm.loadavg | awk '{print $2}')" > $B/hostload/load.txt.tmp && mv $B/hostload/load.txt.tmp $B/hostload/load.txt; sleep 10; done &
L=$!; trap 'kill $L' EXIT
# containerの中（4つとも負荷の記録が動いている間に実行する。どれかが失敗すればそこで止まる）
for s in oracle prep linkprobe timing; do
  docker exec $C node /work/probe/bench.mjs $s --plan /work/probe/plan.json --base /work --env linux --host-load-file /hostload/load.txt
done
docker cp $C:/work/results/linux $B/results/linux
```

Debianのpackageの版は`bench.mjs`が`dpkg-query`で`plan.json`の値と照合する。

## 集計（両環境の後）

```sh
P=$R/docs/evidence/1969-build-wait-stage1/probe
git -C $R diff --quiet 5de843a4e -- docs/evidence/1969-build-wait-stage1/probe/bench.mjs docs/evidence/1969-build-wait-stage1/probe/plan.json
node $P/bench.mjs summary --plan $P/plan.json --results $B/results   # $B/results/macと$B/results/linux
```

## 後片付け

`$B`を消すので、台帳と集計（`$B/results`）を`README.md`の「公開した記録」に挙げたとおりrepositoryの`results/`へ写した後に実行する（cargoのlogと`refs.json`は写さない）。

```sh
C=asc-1969-s1-linux
docker rm -f $C
rm -rf $B
```

imageの`debian@sha256:e67eee…`は、この測定の前からこの機器にあったかを確かめられない（`docker pull`の出力とimageの記録からは区別できない）ため、消さずに残し、報告に書く。
