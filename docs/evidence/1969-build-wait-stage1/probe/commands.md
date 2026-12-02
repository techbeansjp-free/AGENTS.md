# 準備と実行のコマンド（#1969 段1）

shellのscriptはrepositoryの言語の規則で`.sh`を置けないため、原文をここに載せる。`B=/private/var/tmp/asc-1969-s1`（作業用の専用directory。Spotlightの索引を`.metadata_never_index`で止める）。利用者のshell設定・PATHの永続設定は変えない（各コマンドの環境だけに`PATH`・`CARGO_HOME`を渡す）。

## macOSのtoolchain

```sh
mkdir -p $B/dl/rust-mac $B/dl/sccache-mac $B/rust-mac $B/bin $B/cargo-home
cd $B/dl/rust-mac
curl -fsSLO https://static.rust-lang.org/dist/rust-1.100.1-x86_64-apple-darwin.tar.xz
curl -fsSL https://static.rust-lang.org/dist/rust-1.100.1-x86_64-apple-darwin.tar.xz.sha256
curl -fsSL https://static.rust-lang.org/dist/channel-rust-1.100.1.toml -o channel.toml   # xz_hashと照合
shasum -a 256 rust-1.100.1-x86_64-apple-darwin.tar.xz
tar -xJf rust-1.100.1-x86_64-apple-darwin.tar.xz -C x
x/rust-1.100.1-x86_64-apple-darwin/install.sh --prefix=$B/rust-mac \
  --components=rustc,cargo,rust-std-x86_64-apple-darwin --disable-ldconfig
cd $B/dl/sccache-mac
curl -fsSLO https://github.com/mozilla/sccache/releases/download/v0.20.1/sccache-v0.20.1-x86_64-apple-darwin.tar.gz
curl -fsSL https://github.com/mozilla/sccache/releases/download/v0.20.1/sccache-v0.20.1-x86_64-apple-darwin.tar.gz.sha256
shasum -a 256 sccache-v0.20.1-x86_64-apple-darwin.tar.gz
tar -xzf sccache-v0.20.1-x86_64-apple-darwin.tar.gz -C x && cp x/*/sccache $B/bin/
```

## 対象の取得と依存の事前取得

```sh
export CARGO_HOME=$B/cargo-home PATH=$B/rust-mac/bin:$B/bin:/usr/bin:/bin:/usr/sbin:/sbin
git clone https://github.com/BurntSushi/ripgrep.git $B/src/ripgrep && git -C $B/src/ripgrep checkout 3e85c6c148fdce38a99ceeb9d2780dc7b03b4a4f
git clone https://github.com/sharkdp/hexyl.git $B/src/hexyl && git -C $B/src/hexyl checkout 6ecc29b9c8c84d08a7e860f7f69c22b113b480ea
(cd $B/src/ripgrep && cargo fetch --locked); (cd $B/src/hexyl && cargo fetch --locked)
# 依存の変更（S5）のlock：複製で作り、元のcloneは変えない
cp -R $B/src/ripgrep $B/locks/rg-tmp && (cd $B/locks/rg-tmp && cargo update -p memchr --precise 2.8.2 && cp Cargo.lock ../ripgrep-S5.lock && cargo fetch --locked)
cp -R $B/src/hexyl $B/locks/hx-tmp && (cd $B/locks/hx-tmp && cargo update -p libc --precise 0.2.162 && cp Cargo.lock ../hexyl-S5.lock && cargo fetch --locked)
```

## 実行（環境ごと）

```sh
P=docs/evidence/1969-build-wait-stage1/probe
node $P/bench.mjs oracle    --plan $P/plan.json --base $B --env mac   # 反例。誤合格の条件はtimingから外す
node $P/bench.mjs prep      --plan $P/plan.json --base $B --env mac   # 状態ごとの独立した参照
node $P/bench.mjs linkprobe --plan $P/plan.json --base $B --env mac   # Dの要否
node $P/bench.mjs timing    --plan $P/plan.json --base $B --env mac
node $P/bench.mjs summary   --plan $P/plan.json --results $B/results
```

Linuxは、Docker Desktopの`debian:bookworm-slim`（digestで固定）のcontainerの中で同じ手順を行う（Rustは`rust-1.100.1-x86_64-unknown-linux-gnu.tar.xz`、sccacheは`x86_64-unknown-linux-musl`。Nodeとgit・gccはDebianのpackage）。containerの中では`--host-load-file`で、hostが10秒ごとに書く1分load averageも読む。

```sh
# host側：負荷を10秒ごとにfileへ書く
while :; do printf '%s %s\n' "$(date +%s)" "$(sysctl -n vm.loadavg | awk '{print $2}')" > $B/hostload/load.txt.tmp && mv $B/hostload/load.txt.tmp $B/hostload/load.txt; sleep 10; done
```
