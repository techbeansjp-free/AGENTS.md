# 評価用image `asc-1963-prod:1`（#1963 段1の層1）

開発時の評価資料であり、配布対象に含めない。

- 作り方：[Dockerfile](Dockerfile)。下のcommandで、基のimage `asc-1892-video:1`のidを照合してから作る（このrepositoryはshellのsourceを置かないので、commandは原文で示す）。通信はこの作成のときだけ（apt・pip・npmの取得。素材は取得しない）。ownerの決定（Issue #1963のcomment 7328562538、2026-12-02）。

```text
# 基のimageのidを照合してから作る（FROMはregistryに無いlocalのimageのdigestを固定できないため）
test "$(docker image inspect asc-1892-video:1 --format '{{.Id}}')" = sha256:e337c09a7d008f95fe9833afecf3859620a3361ecb651f82991a5169ef9729b8
docker build --pull=false -t asc-1963-prod:1 docs/evidence/1963-production-capability/stage1/image
docker image inspect asc-1963-prod:1 --format '{{.Id}}'   # ../config/layer1.jsonのimage.idと同じこと
```

- 作成：2026-12-02、image id `sha256:7322ef648ef13cda8779c8f27a998bb459a857fae47edf3f36425fdfb2e7d601`（[../config/layer1.json](../config/layer1.json)の`image.id`。`layer1.mjs`は違うidでの実行を拒否する）。localだけにあり、registryへ送らない。
- npm：[package.json](package.json)（版を完全に固定）。導入の結果の[package-lock.json](package-lock.json)（imageの`/opt/asc1963/package-lock.json`の写し、sha256 `c70ac842…9d8c`、20 package、取得先はすべて`registry.npmjs.org`）。`npm install --ignore-scripts`（導入のscriptを実行しない）。
- pip：`manim==0.22.1`をvenv `/opt/manim`へ。導入の結果の[pip-freeze.txt](pip-freeze.txt)（imageの`/opt/manim/freeze.txt`の写し、32 package。manim 0.22.1、ManimPango 0.7.1、pycairo 1.29.2、av 19.0.2、numpy 2.5.5）。
- apt：`python3-venv python3-dev build-essential pkg-config libcairo2-dev libpango1.0-dev`（Manimの構築と実行に要る部品）。LaTeXは入れない（`which latex`が無いことを確認）。
- 層1のcontainerの起動：`--network none --read-only --tmpfs /tmp --cap-drop ALL --security-opt no-new-privileges --user pwuser --memory 3g --cpus 2 --pids-limit 512`（[../oracle/layer1.mjs](../oracle/layer1.mjs)の`runContainer`）。
- 測定の後：imageは測定の記録の再計算のため残す。消す場合は`docker image rm asc-1963-prod:1`（基のimageは消さない）。
