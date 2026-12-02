# 評価記録の一覧

過去の評価・検証の記録と、その結論の1行の一覧である。各記録は記載のcommit・版に対するもので、現行仕様や現在の合格証明ではない（[文書の利用範囲](../README.md)）。結論の詳細と限界は各記録を読む。

## 一覧の作り方

一覧はcommitしない。必要なときに、repositoryの直下で次を実行して標準出力に作る。表のリンクはこのdirectory（`docs/evidence/`）を基準にしている。

```sh
node scripts/evidence-index.mjs
```

`docs/evidence/`と`v05/evaluation/`の記録を名前の順に並べた表を出す。結論の1行が無い・書式違反の記録、または記録が0件の場所があれば、その記録と理由を標準エラーに出して終了codeを1にする（表にはその記録の行を出さない）。コマンドを実行できないときは、`evidence-summary:`を検索すれば各記録の結論の1行を読める。

## 結論の1行の置き方

各記録の結論の1行は、その記録の中に置く。新しい記録を足すPRは、この`README.md`など共有のfileを変えない（[#2003](https://github.com/techbeansjp-free/AGENTS.md/issues/2003)：並行するPRが同じ表の末尾に1行ずつ足して競合するため）。

- **置く場所**：記録がdirectoryならその`README.md`、記録が`.md`のfileならそのfileの、1行目。
- **書式**：`<!-- evidence-summary: 結論 -->`の1行。結論は空にせず、前後に空白を置かず、`-->`・`<!--`を含めない。表を壊さないよう、`|`は`\|`と書く。
- **リンク**：`[文](path)`の形だけを使い、題名・山括弧・参照形式・括弧を含むURLは使わない。相対リンクは、記録の場所ではなくこのdirectory（`docs/evidence/`）を基準に書く（一覧はここを基準に読むため）。辿れないリンクは書式違反とする。
- **対象**：`docs/evidence/`の直下の項目（directoryとfile。この`README.md`と`.`で始まる名前を除く）はすべて対象で、評価記録でないもの（`shared-harness`等）も除外しない。評価記録でないものは、結論にそう書く。`.md`でないfileは直下に置かず、directoryに入れて`README.md`を置く。`v05/evaluation/`は、直下の項目のうち`.mjs`・`.json`（評価のcodeとdataで、記録ではない）と`.`で始まる名前を除くすべてが対象で、記録は`.md`のfileかdirectoryにする。

結論の1行があり書式に合うかは`npm test`（`test/test_evidence_index.mjs`）で確かめ、結論が古いかは確かめない（[#1940](https://github.com/techbeansjp-free/AGENTS.md/issues/1940)）。後の決定・測定で結論が変わったら、その記録の1行も直す。後でモデル・Hostが変わったときに結論が使えるかを判定できるよう、記録には、対象のcommitとrelease（`package.json`の`version`は配布版を区別しない）・Hostの版・関連Issue・PRの状態を、手で集めず`node docs/evidence/shared-harness/baseline-pin.mjs --issue <N> --markdown`の終了code 0の表で載せ（[#2003](https://github.com/techbeansjp-free/AGENTS.md/issues/2003)のK3）、あわせて解決したモデルID（`sonnet`などの別名だけにしない）、見直しの条件（モデル・Hostの変更を含むか）を書く（[#1925](1925-knowledge-reuse/)）。
