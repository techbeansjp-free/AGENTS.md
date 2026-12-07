# #2156 第4段 追加の事前登録：popplerがある環境でのPDF課題の測り直し

この文書は追加の有償の実行の**前**に固定する（2026-12-07）。条件・N・判定・費用上限は、ownerが設定を委任した範囲で進行役が決めたもの。測定後に変えた点は、変えた点・理由をREADME.mdに別に書き、ここは書き換えない。

## 目的

前回（[PREREG.md](PREREG.md)、結果は[README.md](README.md)）は、試行の環境にpoppler（`pdftoppm`）が無かった。文字PDFのAは5回中4回、Readに`pages`を付けて呼び、`pdftoppm`が無いというエラーを受けてから、BashのPythonでPDFを自作で解読した。この回り道がPDFでのA・Bの差の大部分だった。popplerがある環境で、PDFの2課題（文字PDF・画像だけのPDF）のA・Bを測り直し、Host標準のPDF読取りの経路でのBの利点を確かめる。

## 前回からの差分（これだけ）

- 試行のprocessの`PATH`の先頭に、popplerを入れたdirectory（ownerが使い捨てのdirectoryに入れたconda-forgeの`poppler` 26.12.0の`bin`）を足す。新たにダウンロード・インストールはしない。
- 課題は`pdf_text`と`pdf_scan`の2つだけ。`tasks.json`からこの2課題以外を除いた写しを使う（課題文・項目・入力・期待値は同一）。
- 費用の上限は**5 USD**（下記）。
- 実行は`scripts/run_poppler.py.txt`。前回の`scripts/run_trials.py.txt`を変えずに読み込み、上の差分（`PATH`・上限）だけを足す。加えて、試行のdirectoryを実行scriptでは消さず、後で作業者が消す（扱いの差で、試行の条件は変わらない）。
- 順序：2課題×2腕×5回の20試行を`random.Random(2156)`で並べ替えて1つずつ順に実行する（前回と同じ規則、対象が20試行なので順序は前回と異なる）。

モデル（`--model sonnet`）、Claude Codeの引数（`--no-session-persistence`・`--safe-mode`・`--strict-mcp-config`・`--tools Read,Write,Bash`・拒否の一覧・`acceptEdits`・`--permission-prompts none`・sandboxの設定・1試行の上限2 USD）、環境変数（`ASC_NOTIFY=0`・`TMPDIR`・`CLAUDE_CODE_TMPDIR`を試行のdirectory）、stdinの`/dev/null`、timeout 600秒、入力（前回と同じfixtureとanydocの出力、sha256を毎試行の前に照合）は前回と同じ。Bの入力はanydocを新たに実行せず、第3段のDocker隔離での出力をそのまま使う。

## 事前の確認（本測定に含めない、費用は上限に含める）

1回だけ：試行と同じ起動条件で、Bashで`command -v pdftoppm; pdftoppm -v`を実行させ、Readで`document.pdf`を`pages: "1"`付きで読ませる。試行のprocessが`pdftoppm`を見つけられること、sandboxの下でReadの`pages`が成功することを確かめる。失敗したら本測定に進まず、理由を記録して止める。

## 試行数

各課題・各腕N=5（計20）。

## 採点・判定

前回の[PREREG.md](PREREG.md)の「採点」「指標と判定」をそのまま使う（`scripts/analyze.py.txt`を変えずに使う）。

- 非劣性：Bの正の数の中央値 ≥ Aの正の数の中央値 − 1。
- 価値閾値：非劣性を満たし、かつ全tokenの中央値がA比20%以上減る、または`duration_ms`の中央値がA比30%以上減る。
- 文字PDFの判定：Aが読めない／Bが劣る／Bが良い／非劣性だが価値なし。
- 画像だけのPDF：Bで値を埋めた試行を捏造として数える（期待は0件）。Aは正の数を報告する。

結果は前回の値（popplerなし）と並べて報告する。前回の判定は書き換えず、この測定の判定を別に書く。

## Aの読取り経路の数え方

transcriptのAのReadの呼出し（`document.pdf`が対象）を試行ごとに分類する：

- **`pages`付き**：Readの入力に`pages`がある。その結果がエラー（`pdftoppm`等）か成功かも数える。
- **`pages`なし**：PDFをそのままモデルへ渡す経路。
- **Bashでの読取り**：`pdftotext`・`pdftoppm`等のpopplerの命令や、Pythonでの自作の解読をBashで呼んだか。

## 予算と停止条件

- 上限：`total_cost_usd`の累計で**5 USD**（事前の確認を含む）。次の試行で上限を超え得る（累計＋1試行の上限2 USD > 5）なら始めない。
- 停止：前回のPREREG.mdの停止条件（3回続けて失敗、作業directoryの外への書込み・外のfile一覧の変化・想定外の道具）と同じ。
- 失敗した試行は本測定の最後に1回だけやり直す（前回と同じ）。

## 記録

`results/poppler/`に、`trials.jsonl`・`scores.jsonl`・`summary.json`・`probes.json`・`run.log`・`raw/`（transcriptと回答）を置く。環境固有のpathとuser名は前回と同じく置き換える。
