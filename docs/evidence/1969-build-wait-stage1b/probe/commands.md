# 準備と実行のコマンド（#1969 段1b）

shellのscriptはrepositoryの言語の規則で`.sh`を置けないため、原文をここに載せる。各code blockは、`B`・`R`・`F`・`C`をexportした上で`sh -eu`に渡して実行する（どのコマンドが失敗しても、そこで止まる）。

- `B=/private/var/tmp/asc-1969-s1b`（作業用の専用directory。Spotlightの索引を`.metadata_never_index`で止める）。
- `R`はこのrepositoryのroot（`R=$(git rev-parse --show-toplevel)`）。
- `C=asc-1969-s1b-linux`（Linuxのcontainerの名前）。
- `F`は計画を固定したcommit（`plan.json`・`bench.mjs`・`lib.mjs`・`fixture.mjs`を、反例・timingの前に`git diff --quiet $F --`で照合する）。
- 利用者のshell設定・PATHの永続設定・globalの設定は変えない（各コマンドの環境だけに`PATH`・`CARGO_HOME`を渡す）。Nodeは18.15以上。
- 段1の手順（[段1のcommands.md](../../1969-build-wait-stage1/probe/commands.md)）との違い：作業directory、Dのlinkerの取得、hitproof、hostの外部の負荷の書き方、linkprobeを行わない（Dを直接測る）。

## macOSのtoolchain

```sh
mkdir -p $B/dl/rust-mac/x $B/dl/sccache-mac/x $B/rust-mac $B/bin $B/cargo-home $B/locks $B/src
touch $B/.metadata_never_index
cd $B/dl/rust-mac
curl -fsSLO https://static.rust-lang.org/dist/rust-1.100.1-x86_64-apple-darwin.tar.xz
curl -fsSL https://static.rust-lang.org/dist/channel-rust-1.100.1.toml -o channel.toml
(echo '5b7037aed7436905b9c8ebc5af92554df9e045408a294a8f08f216ff7687d273  channel.toml' | shasum -a 256 -c \
  && echo 'fcc73fde72f0b89120cf4a163cd0632da8c1b244a962af74c37ae7c330180de4  rust-1.100.1-x86_64-apple-darwin.tar.xz' | shasum -a 256 -c \
  && tar -xJf rust-1.100.1-x86_64-apple-darwin.tar.xz -C x \
  && x/rust-1.100.1-x86_64-apple-darwin/install.sh --prefix=$B/rust-mac \
    --components=rustc,cargo,rust-std-x86_64-apple-darwin --disable-ldconfig)
cd $B/dl/sccache-mac
curl -fsSLO https://github.com/mozilla/sccache/releases/download/v0.20.1/sccache-v0.20.1-x86_64-apple-darwin.tar.gz
(echo '9e828824e52e12bd9c164859e893f0fb344cb3811faf7ea708f3c718d108c100  sccache-v0.20.1-x86_64-apple-darwin.tar.gz' | shasum -a 256 -c \
  && tar -xzf sccache-v0.20.1-x86_64-apple-darwin.tar.gz -C x && cp x/*/sccache $B/bin/)
```

## 対象の取得と依存の事前取得（段1と同じ）

```sh
export CARGO_HOME=$B/cargo-home PATH=$B/rust-mac/bin:$B/bin:/usr/bin:/bin:/usr/sbin:/sbin
(git clone https://github.com/BurntSushi/ripgrep.git $B/src/ripgrep && git -C $B/src/ripgrep checkout 3e85c6c148fdce38a99ceeb9d2780dc7b03b4a4f)
(git clone https://github.com/sharkdp/hexyl.git $B/src/hexyl && git -C $B/src/hexyl checkout 6ecc29b9c8c84d08a7e860f7f69c22b113b480ea)
(cd $B/src/ripgrep && cargo fetch --locked)
(cd $B/src/hexyl && cargo fetch --locked)
(cp -R $B/src/ripgrep $B/locks/rg-tmp && cd $B/locks/rg-tmp && cargo update -p memchr --precise 2.8.2 && cp Cargo.lock ../ripgrep-S5.lock && cargo fetch --locked)
(cp -R $B/src/hexyl $B/locks/hx-tmp && cd $B/locks/hx-tmp && cargo update -p libc --precise 0.2.162 && cp Cargo.lock ../hexyl-S5.lock && cargo fetch --locked)
rm -rf $B/locks/rg-tmp $B/locks/hx-tmp
(cd $B/locks && shasum -a 256 hexyl-S5.lock ripgrep-S5.lock)   # plan.jsonのlocksと同じ値
```

## Linuxの取得物（hostで照合してからcontainerへ写す）

```sh
mkdir -p $B/dl/rust-linux $B/dl/sccache-linux/x $B/dl/linkers $B/hostload
(cd $B/dl/rust-linux && curl -fsSLO https://static.rust-lang.org/dist/rust-1.100.1-x86_64-unknown-linux-gnu.tar.xz \
  && echo 'cf0d1dc00dbccc0bc63ec0bdb3da8bafe3e969cb3fbfa36dc5e6205467a50fea  rust-1.100.1-x86_64-unknown-linux-gnu.tar.xz' | shasum -a 256 -c)
(cd $B/dl/sccache-linux && curl -fsSLO https://github.com/mozilla/sccache/releases/download/v0.20.1/sccache-v0.20.1-x86_64-unknown-linux-musl.tar.gz \
  && echo 'c9f6c5a3ae84d9da0956b28c357a365827bda33f3383647fc0b67484c74a5ea9  sccache-v0.20.1-x86_64-unknown-linux-musl.tar.gz' | shasum -a 256 -c \
  && tar -xzf sccache-v0.20.1-x86_64-unknown-linux-musl.tar.gz -C x)
# Dのlinker：GitHubのreleaseのassetのdigest（gh api repos/<repo>/releases/tags/<tag>の.assets[].digest）と照合する
(cd $B/dl/linkers \
  && curl -fsSLO https://github.com/rui314/mold/releases/download/v3.0.0/mold-3.0.0-x86_64-linux.tar.gz \
  && curl -fsSLO https://github.com/rui314/mold/releases/download/v2.42.1/mold-2.42.1-x86_64-linux.tar.gz \
  && curl -fsSLO https://github.com/wild-linker/wild/releases/download/0.11.0/wild-linker-0.11.0-x86_64-unknown-linux-gnu.tar.gz \
  && printf '%s\n' \
    '6c90d4a474c7c0409dfb575be03a5345878ac14fdba18de8b40fa58c60121189  mold-3.0.0-x86_64-linux.tar.gz' \
    '6ff270c9bf07d2bec5c98aa324eb7c4daf6a1a4d815c05ff1708049616047855  mold-2.42.1-x86_64-linux.tar.gz' \
    '25012a78de164686f552b7703b5d0223adab4829c79cd1fb351108221d61c7d8  wild-linker-0.11.0-x86_64-unknown-linux-gnu.tar.gz' \
  | shasum -a 256 -c)
```

## Linuxのcontainer

```sh
C=asc-1969-s1b-linux
docker run -d --name $C -v $B/hostload:/hostload:ro \
  debian@sha256:e67eeead736ff7bbe258ef088bff683635c561b1fcfefad0806c1df4ab49ce0e sleep infinity
docker exec $C sh -c 'apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq --no-install-recommends git gcc libc6-dev nodejs xz-utils ca-certificates && mkdir -p /opt/asc/bin /opt/asc/linkers /work/dl'
docker cp $B/dl/rust-linux/rust-1.100.1-x86_64-unknown-linux-gnu.tar.xz $C:/work/dl/
docker cp $B/dl/sccache-linux/x/sccache-v0.20.1-x86_64-unknown-linux-musl/sccache $C:/opt/asc/bin/sccache
for f in mold-3.0.0-x86_64-linux.tar.gz mold-2.42.1-x86_64-linux.tar.gz wild-linker-0.11.0-x86_64-unknown-linux-gnu.tar.gz; do docker cp $B/dl/linkers/$f $C:/work/dl/; done
docker exec -w /work/dl $C sh -c 'tar -xJf rust-1.100.1-x86_64-unknown-linux-gnu.tar.xz \
  && rust-1.100.1-x86_64-unknown-linux-gnu/install.sh --prefix=/opt/asc/rust --components=rustc,cargo,rust-std-x86_64-unknown-linux-gnu --disable-ldconfig \
  && cd /opt/asc/linkers && tar -xzf /work/dl/mold-3.0.0-x86_64-linux.tar.gz && tar -xzf /work/dl/mold-2.42.1-x86_64-linux.tar.gz \
  && tar -xzf /work/dl/wild-linker-0.11.0-x86_64-unknown-linux-gnu.tar.gz \
  && mkdir -p wild-ld && ln -sf ../wild-linker-0.11.0-x86_64-unknown-linux-gnu/wild wild-ld/ld'
# 展開後の実行fileのsha256（plan.jsonのlinkers.*.binSha256）は、bench.mjsが各コマンドの最初に照合する
for d in src locks cargo-home; do docker cp $B/$d $C:/work/$d; done
docker exec $C chown -R root:root /work
```

## hostの外部の負荷（Linuxの測定の間だけ、backgroundで）

`ps`の`%cpu`の和から、Docker DesktopのVM・dockerのprocessと、自分の測定が起こすOSのdaemon・`kernel_task`（pid 0）を除いた値（core数）を5秒ごとに書く。

中身を`$B/hostload/loop`（repositoryの外）へ書き出し、shellの終了と切り離して起こす（blockを渡したshellの終了で止まると、fileが古くなり、Linuxのgateが予算の尽きるまで待つ）。後片付けで止める。

```sh
mkdir -p $B/hostload
cat > $B/hostload/loop <<'LOOP'
B=/private/var/tmp/asc-1969-s1b
while :; do
  v=$(ps -A -o pid=,ppid=,%cpu=,comm= | awk '$1 != 0 && $0 !~ /Virtualization|com\.docker|Docker|docker|syspolicyd|amfid|XprotectService|trustd|taskgated|fseventsd|mds|mdworker|logd/ {s += $3} END {printf "%.3f", s / 100}')
  printf '%s %s\n' "$(date +%s)" "$v" > $B/hostload/load.txt.tmp && mv $B/hostload/load.txt.tmp $B/hostload/load.txt
  sleep 5
done
LOOP
nohup sh $B/hostload/loop >/dev/null 2>&1 &
echo $! > $B/hostload/pid
```

## 予備：hitの確認（計画の固定の前。反例の値は見ない）

```sh
P=$R/docs/evidence/1969-build-wait-stage1b/probe
node $P/bench.mjs hitproof --plan $P/plan.json --base $B --env mac --results $B/prelim/mac
docker exec $C rm -rf /work/probe && docker cp $P $C:/work/probe
docker exec $C node /work/probe/bench.mjs hitproof --plan /work/probe/plan.json --base /work --env linux --results /work/prelim/linux
docker cp $C:/work/prelim/linux $B/prelim/linux
node $P/bench.mjs expecthit --plan $P/plan.json --results $B/prelim   # plan.jsonのoracleExpectHitへ写す
```

## dry run（計画の固定の前。記録は判定に使わない）

```sh
node $P/bench.mjs prep   --plan $P/plan.json --base $B --env mac --results $B/results-dryrun/mac
node $P/bench.mjs dryrun --plan $P/plan.json --base $B --env mac --projects hexyl
docker exec $C node /work/probe/bench.mjs prep   --plan /work/probe/plan.json --base /work --env linux --results /work/results-dryrun/linux
docker exec $C node /work/probe/bench.mjs dryrun --plan /work/probe/plan.json --base /work --env linux --host-load-file /hostload/load.txt
```

## 測定（Linux。hostの外部の負荷の記録が動いている間に）

測定の前に1回だけ、前の実行の残りを消す（測定の記録のdirectoryが既にあれば止まる。記録・予算の時計を消してやり直さない）。

```sh
git -C $R diff --quiet $F -- docs/evidence/1969-build-wait-stage1b/probe
docker exec $C test ! -e /work/results/linux
docker exec $C rm -rf /work/probe /work/results /work/runs /work/longlived && docker cp $R/docs/evidence/1969-build-wait-stage1b/probe $C:/work/probe
```

測定（例外で止まった後の再開も、このblockだけを実行する。記録は消さない。反例は記録の無い条件（REFは例外で終わった時だけやり直す）、prepは`refs.json`が無い時だけ、timingは終わっていないblockだけを実行する）。hostの負荷の記録が止まっていれば先に起こし直す（止まったままだとgateが予算の尽きるまで待つ）。

```sh
git -C $R diff --quiet $F -- docs/evidence/1969-build-wait-stage1b/probe
kill -0 "$(cat $B/hostload/pid)"
for s in oracle prep timing; do
  docker exec $C node /work/probe/bench.mjs $s --plan /work/probe/plan.json --base /work --env linux --host-load-file /hostload/load.txt
done
mkdir -p $B/results
rm -rf $B/results/linux.new && docker cp $C:/work/results/linux $B/results/linux.new && rm -rf $B/results/linux && mv $B/results/linux.new $B/results/linux
```

- containerの中の記録が正本で、hostの写しは毎回入れ替える（`docker cp`は写し先があるとその下へ入れるため）。
- S9の種のbuildの途中でprocessが止まると、`longlived/<対象>-<条件>`はあるのに`seed.jsonl`に記録が無く、timingは照合で止まる。その時は、種の記録が無い（対象・条件）の`longlived/<対象>-<条件>`だけを消してから再開する（種の記録がある組は消さない）。

## 測定（macOS。Linuxの後）

測定の前に1回だけ（前の実行の長く使うcache・worktreeを残さない。測定の記録のdirectoryが既にあれば止まる）：

```sh
test ! -e $B/results/mac
rm -rf $B/longlived $B/runs $B/oracle $B/results/mac
```

測定（再開もこのblockだけ。種のbuildの途中で止まった時の扱いはLinuxと同じ）：

```sh
git -C $R diff --quiet $F -- docs/evidence/1969-build-wait-stage1b/probe
P=$R/docs/evidence/1969-build-wait-stage1b/probe
for s in oracle prep timing; do node $P/bench.mjs $s --plan $P/plan.json --base $B --env mac; done
```

## 集計（両環境の後）

```sh
node $P/bench.mjs summary --plan $P/plan.json --results $B/results
```

## 後片付け

台帳と集計を`README.md`の「公開した記録」のとおりrepositoryの`results/`へ写した後に実行する。

```sh
kill "$(cat $B/hostload/pid)" || true
docker rm -f asc-1969-s1b-linux
rm -rf $B
```

Debianのimage（`debian@sha256:e67eee…`）は段1の前からこの機器にあったかを確かめられないため残す（段1と同じ）。
