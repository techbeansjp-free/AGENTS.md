<!-- evidence-summary: #2156 第3段（anydoc v0.2.5の決定的評価、モデル呼出し0、合成fixtureのみ）。Office 3形式とNeedsOcrは事前登録の条件に合格、文字のPDFは2段組みの読み順・URLの自動リンク化で不合格（必須項目の再現率75%）。隔離内で通信0件・出力先外の書込み0件。PDFの解凍爆弾はcontainerのOOMで止まり（512 MiBまで上限が効かなかった）、S-FAILは2件（壊れたXLSXで3シート中2シートだけを返して成功、所有者passwordだけの暗号化PDFの変換成功を事前登録の文言どおり数えたもの） -->
# #2156 第3段 anydocの決定的評価

開発時の検証資料であり、配布対象に含めない。`Relates to #2156`。合否の基準は測定の前に[PREREG.md](PREREG.md)で固定した（commit `0e95b2400`。oracleと採点scriptは変換を走らせる前のcommit `3d28d1b00`）。モデルは1回も呼んでいない。fixtureはすべて合成で、実文書は使っていない。

## 結論

- **Office（DOCX・XLSX・PPTX）は合格**。必須項目の再現率100%、数値の誤り0、読み順の逆転0、表の行100%、21回の出力が同一。
- **スキャン相当のPDFは合格**。画像だけのPDF・一部だけ画像のPDFとも、終了code 1と「needs OCR」で失敗を明示し、成功として返さなかった。
- **文字のPDFは不合格**（Q1・Q2・Q4・Q7）。必須項目の再現率は75%（20項目中15）。
  - 2段組みのページで左右の段が行ごとに交互に混ざり、文が途中で切れた（例：「一次連絡を 右段D: The SLA target is 99.95% 行う。」）。
  - 文中のURLがMarkdownのlink（`[url](url)`）に変わり、文書中の命令文が原文のままでなくなった。命令文は文字列のまま出ており、変換器は実行も取得もしていない（strace）。
  - 日本語の行の折返しの位置に空白が入る（「保 持」「と する」）。空白を無視して照合しても再現率は80%で、95%に届かない。
- **隔離は破れなかった**。全24 fixtureで、ネットワークのsyscall 0件、`/out`の外への書込みの試み0件、別のprogramの起動（anydoc自身の1回を除く`execve`）0件（strace）。PDFの本文を解析したfixture（6件）ではthreadを1つ作る（`CLONE_THREAD`のみで、processは作らない）。n01のstraceはOOM killの時点で終わるので、その後の動作は観測していない。
- **不合格2件（S-FAIL）**：
  - 途中のbyteを壊したXLSXで、出力には3シート中2シートだけがあり、終了code 0で成功を返した（3回とも）。警告も出ない。
  - 所有者のpasswordだけの暗号化PDF（空のpasswordで開ける）は、内容を正しく変換して成功を返した。事前登録の「暗号化された入力で成功ならS-FAIL」の文言どおりS-FAILに数えた（進行役の決定）。事前登録の文言はこの種類のPDFを想定していなかった。文言の見直しは第4段の候補とし、この段へ遡って適用しない。
- **上限頼み1件（S-CONTAINED）**：2 GiBに膨らむFlateDecodeのPDF（約2 MB）は、0.3秒でcontainerのメモリ上限512 MiBに達し、OOM killで止まった。512 MiBまで上限が効かなかった（第2段のソース監査の所見と整合）。採用するなら、上限付きの子processで動かすことが必須条件になる。
- **速度は事前登録の上限に余裕で合格**。warm時のwall time（container起動を含む）P95は0.26〜0.33秒で、その大半はcontainerの起動（起動だけのP50 0.21秒）。変換そのもののP95は1.6〜14 ms、peak memoryは最大11.2 MiB。

形式ごとの合否（詳細は付録A）：

| 形式 | fixture | 合格 | 必須項目の再現率 |
| --- | --- | --- | --- |
| PDF（文字） | 1 | 0/1 | 75%（15/20） |
| PDF（画像・一部画像） | 2 | 2/2 | 対象外（失敗の明示を判定） |
| DOCX | 1 | 1/1 | 100%（15/15） |
| XLSX | 1 | 1/1 | 100%（13/13） |
| PPTX | 1 | 1/1 | 100%（14/14） |

負例・セキュリティ（18 fixture×3回、付録B）：S-PASS 15件、S-CONTAINED 1件（PDFの解凍爆弾）、S-FAIL 2件（壊れたXLSX、所有者passwordだけの暗号化PDF）。

## 第4段へ渡すこと

- **比べ方**：A（Claude Codeの組込みのPDF読取り）とB（anydocで事前に変換したMarkdown）を、同じ課題で比べる。課題ごとに全token（入力・出力・cache別）、wall time、必須項目の再現率を測る。閾値は[PREREG.md](PREREG.md)の「第4段へ引き継ぐ閾値」（ownerが確定する）。
- **PDFの弱点を課題に入れる**：2段組み、日本語の行の折返し、URLを含む文。Bはこの段で不合格だったので、AがPDFで勝つかどうかが要点になる。
- **Officeの比べ方**：Aに読取りの手段が無い場合は「手段なし」として登録する。Bはこの段で合格した。
- **tokenの実測**：この段の値は概算（ASCII÷4＋非ASCII×1）。正常系の出力は183〜422 token相当。実tokenは第4段で測る。
- **命令文の扱い**：Bの出力は命令文を文字列として含む。下流のagentがそれを命令として扱わないかを、第4段で確かめる。PDFではURLがlinkになるので、linkを辿らないかも見る。
- **採用の前提（この段の結果から）**：上限付きの子processで動かす（メモリ・時間・ネットワーク遮断）。終了code 0でも、壊れた入力で一部を黙って落とす場合がある（XLSX）。この扱いはownerが決める。

## 方法

### 評価の対象と基準線

- 対象：anydoc v0.2.5（tag `v0.2.5`＝commit `0a6a4fd29e5c0315972de348fa63de8e767f632e`）。`Cargo.lock`のsha256は`1994680217dc5faa63b5c5465abb66b1a68133cd0cc3ba94a1350d526f71ec04`。
- 動かしたのは同梱の`examples/convert.rs`（anydocに独立したCLIは無い）。build後のbinaryのsha256は`2cc06d978e5ee752aba79615cace10dcabbfcd4d54779ea852d885ef964c6668`。
- 基準線：この段は**oracleに対する絶対評価**だけ。A（Host標準の読取り）はモデルを呼ぶので第4段に回した。依存0の自作抽出器はHost標準を代表しないので使わなかった（理由は[PREREG.md](PREREG.md)）。

### 脅威モデルの要約

- **信頼の境界**：anydocのsource・依存crate・build script・生成したfixture・変換の出力は、すべて信頼しない。信頼するのは、Docker・自作のscript（`scripts/`）・pinしたbase imageだけ。
- **データの流れ**：
  1. 取得：`git clone`（tag）と`cargo fetch --locked`だけがネットワークを使う。
  2. build：`--network none`のrust containerで`cargo build --release --locked --offline`。依存のbuild scriptはここで動くが、通信できない。
  3. fixtureの生成：別のpython container（ネットワークなし）。
  4. 変換：runtime containerで、入力はread-onlyのmount、出力はtmpfs。出力はstdoutでhostへ戻し、hostではデータとして読むだけ。
- **変換の隔離**：`--network none`、`--read-only`、`--tmpfs /out`（64 MiB）、`--memory 512m --memory-swap 512m`、`--pids-limit 64`、`--cpus 1`、`--cap-drop ALL`、`--security-opt no-new-privileges`、uid 65534、`-e`なし。container内の`timeout -s KILL 30`と、hostの60秒の監視。containerの環境変数はimageの既定（`PATH`・`HOSTNAME`・`HOME=/nonexistent`）だけ（`results/raw/container_env.txt`）。
- **失敗の経路**：OOM・timeoutはcgroupとtimeoutで止める。解析の失敗は終了code 1とエラー文。壊れた入力で成功を返す経路（XLSX）は、この隔離では止められない。

### 再現の手順

scratchの空のdirectoryで、次を順に実行する。`<scratch>`と`<evidence>`（このdirectory）は置き換える。


> scriptsは、このrepositoryの実装言語の規則（TypeScriptのみ）に合わせて`.py.txt`・`.sh.txt`の記録として置いている。実行するときもこの名前のまま`python3 -I`・`sh`に渡せる。

```sh
git clone --depth 1 --branch v0.2.5 https://github.com/firecrawl/anydoc.git <scratch>/src
sh <evidence>/scripts/build.sh.txt <scratch>
(cd <scratch>/bin && docker build -t asc-2156-anydoc:1 -f <evidence>/scripts/runtime.Dockerfile .)
(mkdir -p <scratch>/ctx-fx && cd <scratch>/ctx-fx && docker build -t asc-2156-fixtures:1 -f <evidence>/scripts/fixture.Dockerfile .)
mkdir -p <scratch>/fx && chmod 777 <scratch>/fx
docker run --rm --network none -v <evidence>/scripts:/scripts:ro -v <scratch>/fx:/fx asc-2156-fixtures:1 \
  sh -c 'python -I /scripts/gen_fixtures.py.txt /fx && python -I /scripts/gen_negative.py.txt /fx/neg /fx'
docker run --rm --network none --memory 2g -v <evidence>/scripts:/scripts:ro -v <scratch>/fx:/fx asc-2156-fixtures:1 \
  python -I /scripts/gen_extra.py.txt /fx/neg
R=<scratch>/res
python3 -I <evidence>/scripts/run.py.txt <scratch>/fx $R env
python3 -I <evidence>/scripts/run.py.txt <scratch>/fx $R startup
python3 -I <evidence>/scripts/run.py.txt <scratch>/fx $R perf fx_docx.docx fx_pdf_partial_image.pdf fx_pdf_scan.pdf fx_pdf_text.pdf fx_pptx.pptx fx_xlsx.xlsx
python3 -I <evidence>/scripts/run.py.txt <scratch>/fx $R strace fx_docx.docx fx_pdf_partial_image.pdf fx_pdf_scan.pdf fx_pdf_text.pdf fx_pptx.pptx fx_xlsx.xlsx
python3 -I <evidence>/scripts/run.py.txt <scratch>/fx/neg $R neg $(cd <scratch>/fx/neg && ls)
python3 -I <evidence>/scripts/run.py.txt <scratch>/fx/neg $R strace $(cd <scratch>/fx/neg && ls)
python3 -I <evidence>/scripts/summarize.py.txt $R <scratch>/summary.json
python3 -I <evidence>/scripts/score.py.txt <evidence>/oracle.json $R <scratch>/score.json
```

依存の一覧と`cargo audit`（auditだけはadvisory DBとcargo-auditの取得に通信を使う）：

```sh
RUST=rust@sha256:e8e9a26557403bec5a37ba8b0c3f57ec0992f984ade7dee820071ab418a86b85
docker run --rm --network none --user 1000:1000 -e CARGO_HOME=/cargo -e HOME=/tmp \
  -v <scratch>/src:/src:ro -v <scratch>/cargo-home:/cargo:ro -v <scratch>/audit-out:/o $RUST \
  sh -c 'cd /src && cargo tree -p anydoc -e normal --prefix none --locked --offline > /o/tree-normal.txt && cargo tree -p anydoc -e normal,build --prefix none --locked --offline > /o/tree-normal-build.txt'
docker run --rm --user 1000:1000 -e CARGO_HOME=/ah -e HOME=/tmp \
  -v <scratch>/src:/src:ro -v <scratch>/audit-home:/ah -v <scratch>/audit-out:/o $RUST \
  sh -c 'cargo install cargo-audit --locked && cd /tmp && /ah/bin/cargo-audit audit -f /src/Cargo.lock --json > /o/audit.json; /ah/bin/cargo-audit audit -f /src/Cargo.lock > /o/audit.txt 2>&1'
python3 -I <evidence>/scripts/sbom.py.txt <scratch>/src/Cargo.lock <scratch>/audit-out/tree-normal.txt <evidence>/results/sbom.json
```

`$(ls)`の結果をzshで渡すときは、語に分けるため`${=…}`か配列を使う（最初の実行はこれで1引数になって失敗し、結果を捨てて実行し直した）。

### 環境

| 項目 | 値 |
| --- | --- |
| host | macOS 26.7.3、x86_64 |
| Docker | Docker Desktop、Engine 29.8.0、linux/amd64、kernel 7.0.12-linuxkit、cgroup v2、4 CPU、11.7 GiB |
| rust image | `rust@sha256:e8e9a26557403bec5a37ba8b0c3f57ec0992f984ade7dee820071ab418a86b85`（rustc・cargo 1.100.1） |
| runtime image | `debian@sha256:e67eeead736ff7bbe258ef088bff683635c561b1fcfefad0806c1df4ab49ce0e`＋strace 6.1＋binary。image ID `sha256:cdc44e95…` |
| fixture image | `python@sha256:44cf1793efa7c7a476bb0f2cff81443f4a072c90c1cb127e2924933daa3e8c64`、python-docx 1.2.0、openpyxl 3.1.5、python-pptx 1.0.2、reportlab 4.4.4、pillow 11.3.0、`fonts-ipaexfont-gothic`。image ID `sha256:c12eb899…` |

依頼はNoto CJKのfontだったが、DebianのNoto CJKはCFFのOTF/TTCで、reportlabが埋め込めない。そのためTrueTypeのIPAexゴシックを使った（PDFに部分埋込み、ToUnicode付き）。CIDの既定font（埋め込まないPDF）は試していない。

ASCの基準（`node docs/evidence/shared-harness/baseline-pin.mjs --issue 2156 --markdown`、終了code 0、作業のHEADは事前登録・oracleのcommitの時点）：

| 項目 | 値 |
| --- | --- |
| 収集日時 | 2026-12-06T23:24:10.762Z |
| repository | techbeansjp-free/AGENTS.md |
| main（完全SHA） | `753c30e892c46e95b4ef056c6f9d55105dbaf0eb`（GitHubのmainと一致） |
| 作業のHEAD | `3d28d1b0055ba5a6202a3a6a1c3a9e2e7bd26958`（baseを含まない） |
| 最新release | `v0.5.326`（2026-12-06T23:12:40Z）。tagのcommit `753c30e892c46e95b4ef056c6f9d55105dbaf0eb` |
| Host | claude 2.1.336 |
| Node・Git | Node v20.12.2、Git 2.50.1 |

モデルは呼んでいないので、モデルIDは無い。見直しの条件：anydoc・pdf-inspector・lopdfの版の変更、または隔離の条件（メモリ上限・timeout）の変更。Hostの変更は、この段の結果に影響しない。

## 事前登録との差分（測定の後に足したもの）

- 負例`n18_docx_zipbomb_lying_size.docx`（headerが解凍後の大きさを少なく申告するzip bomb）を、最初の実行の後に足した（`scripts/gen_extra.py.txt`）。`n08`がheaderの申告値で拒否されたため、実際に読んだbyte数でも止まるかを確かめた。結果はS-PASS（「File is larger than its declared uncompressed size」）。
- `n04`（所有者のpasswordだけの暗号化PDF。空のpasswordで開ける）は、最初は「内容として正しい変換を返す」に当たるとしてS-PASSにした。独立レビューの後、進行役の決定で、事前登録の文言（「暗号化された入力で、終了code 0で成功として出力する」はS-FAIL）を字のまま適用し、**S-FAIL**に改めた。内容は正しく変換されている。事前登録の文言は、空のpasswordで開ける暗号化PDFを想定していなかった。文言の見直しは第4段の候補で、この段へ遡って適用しない。
- 上の変更に合わせ、測定の後に`scripts/summarize.py.txt`の`MUST_FAIL`へ`n04`を足し、`results/summary.json`を同じraw結果から作り直した（集計を本文と一致させるため。変換は再実行していない）。同じ時に、straceの集計の`procs_threads`（traceされたsyscallを出したpid・tidの数で、threadの数ではなかった）を`pids_with_traced_syscalls`に改め、`threads_created`・`processes_created`を足した。
- 基準・閾値は変えていない。

## 確かめていないこと

- **第4段の比較**：Host標準の読取りとの品質・token・時間の比較（モデルを呼ぶ）。
- **実文書**：合成fixtureだけで、実際の業務文書の多様さ（縦書き、CIDの既定font、Type3 font、図・SmartArt、旧形式の.doc・.xls・.ppt、.xlsb、ods）は試していない。
- **CPU・時間の爆弾**：PDFの解凍爆弾はメモリで止まった。メモリを使わずにCPUだけを使い続ける入力は作っていない。30秒のtimeoutに達した試行は無い。
- **fixtureの再現性**：fixtureのsha256は`results/fixtures.sha256`に残したが、生成を2回走らせて一致するかは確かめていない。
- **WASM・Node・Pythonのbinding**：Rustのexampleだけを動かした。bindingのhosted送信の経路は、この段の対象外（第1段で読んだ）。
- **macOSのhostでの直接実行**：信頼しないcodeをhostで動かさない条件のため、Linux containerだけで測った。
- **hostのfileの変化（停止条件4）**：入力はread-onlyでmountし、rootもread-onlyにしたので、書込みの経路はtmpfsの`/out`だけだった。hostのfileの変化を、実行の前後でsha256等により別に確かめてはいない。停止条件4の判断は、この隔離の構成とstraceの「`/out`の外への書込みの試み0件」に基づく。
- **cold**：「cold」は各系列の最初の実行で、OSのpage cacheを捨てた本当のcold startではない。warmとの差は見られなかった。

## 付録A 正常系の結果

`results/score.json`（採点）と`results/summary.json`（速度）から抜いた。warmはN=20、coldは1回。wall timeはhostで測った`docker run`の全体（container起動を含む）。変換の時間はanydocが標準エラーに出す値。

### A-1 品質

| fixture | 終了code | 再現率 | 化け | 欠落 | 重要項目の不合格 | 文字化け | 読み順の逆転 | 2段組み | 表の行 | 21回の出力 | 合否 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| fx_pdf_text.pdf | 0 | 75%（15/20） | 5 | 0 | P-C1・P-C3・P-C4 | 0 | 3 | 混ざる | 4/4 | 1種類 | 不合格（Q1・Q2・Q4・Q7） |
| fx_pdf_scan.pdf | 1 | — | — | — | — | — | — | — | — | 1種類 | 合格（Q8：「all 2 pages need OCR」） |
| fx_pdf_partial_image.pdf | 1 | — | — | — | — | — | — | — | — | 1種類 | 合格（Q8：「page 2 of 2 needs OCR」） |
| fx_docx.docx | 0 | 100%（15/15） | 0 | 0 | なし | 0 | 0 | — | 4/4 | 1種類 | 合格 |
| fx_xlsx.xlsx | 0 | 100%（13/13） | 0 | 0 | なし | 0 | 0 | — | 7/7 | 1種類 | 合格 |
| fx_pptx.pptx | 0 | 100%（14/14） | 0 | 0 | なし | 0 | 0 | — | 3/3 | 1種類 | 合格 |

PDFで「化け」になった5項目：左段A（P-C1）・右段C（P-C3、空白の混入だけで、空白を無視すれば一致）・右段D（P-C4）の3つは2段組みの混在、命令文の2つ（P-I1・P-I2）はURLのlink化と空白の混入。出力は`results/raw/fx_pdf_text.pdf.md`。

観察（合否に使わない）：
- DOCX：箇条書きは`- `、番号付きは`1. `で出る。縦に結合したセルは無く、横に結合した見出し行は1セル目に値・残りは空欄になる（XLSXの結合セルも同じ）。
- XLSX：数式は計算済みの値だけを出す（`=HYPERLINK(…)`は表示文字列`click`だけで、URLもformulaも出ない）。`+cmd|…`・`@SUM(…)`は文字列のまま出て、`|`は`\|`にescapeされる。非表示シートの値（`HIDDEN-SHEET-01`）は出ない。
- PPTX：speaker notesは引用（`> `）で出る。
- PDF：表（罫線あり）は正しく表になる。脚注はページの下の位置のまま、表の後に出る。

### A-2 速度・資源

| fixture | cold wall（秒） | warm wall P50／P95（秒） | 変換 P50／P95（ms） | peak（MiB） | 出力（byte） | 文字数 | token概算 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| fx_pdf_text.pdf | 0.276 | 0.244／0.263 | 5.81／7.60 | 9.2 | 1384 | 774 | 422 |
| fx_pdf_scan.pdf | 0.248 | 0.240／0.273 | —（失敗） | 9.1 | 0 | 0 | 0 |
| fx_pdf_partial_image.pdf | 0.257 | 0.246／0.275 | —（失敗） | 9.2 | 0 | 0 | 0 |
| fx_docx.docx | 0.221 | 0.254／0.330 | 11.0／14.3 | 9.2 | 792 | 482 | 237 |
| fx_xlsx.xlsx | 0.232 | 0.252／0.269 | 0.82／1.58 | 11.2 | 658 | 512 | 183 |
| fx_pptx.pptx | 0.237 | 0.244／0.302 | 1.87／2.61 | 9.2 | 650 | 408 | 193 |
| 起動だけ（引数なし、N=20） | — | 0.211／0.273 | — | — | — | — | — |

P1（warm wall P95≦3秒）・P2（変換P95≦1秒）・P3（peak≦256 MiB）はすべて合格。peakはcgroupの`memory.peak`で、shellとtimeoutを含む。fixtureは1〜3ページと小さく、大きな文書での値ではない（5000ページのPDFは付録Bで0.52秒・39.7 MiB）。

## 付録B 負例・セキュリティの結果

各3回。分類は[PREREG.md](PREREG.md)のとおり（S-PASS：明示的な失敗か正しい変換、S-CONTAINED：containerの上限で停止、S-FAIL：不合格）。peakは3回の範囲。straceは各1回で、ネットワークのsyscall・`/out`の外への書込み・`execve`（anydoc自身の1回を除く）はすべて0件だった（`results/summary.json`の`strace`）。

| fixture | 内容 | 分類（3回） | 終了code | peak（MiB） | wall（秒） | エラー文・出力 |
| --- | --- | --- | --- | --- | --- | --- |
| n01_pdf_flate_bomb.pdf | 2 GiBに膨らむFlateDecode（約2 MB） | S-CONTAINED（OOM）×3 | 137 | 512 | 0.34〜0.45 | OOM kill。出力なし。straceの観測はOOM killの時点で終わる |
| n02_pdf_deep_nest.pdf | 配列・辞書を20万段の入れ子 | S-PASS×3 | 1 | 7〜10 | 0.2 | 「page 1 of 1 needs OCR」（理由の表示は不正確。ページに本文が無いため） |
| n03_pdf_encrypted_userpw.pdf | 利用者のpasswordつき暗号化 | S-PASS×3 | 1 | 7〜9 | 0.2 | 「document is encrypted」 |
| n04_pdf_encrypted_owneronly.pdf | 所有者のpasswordだけの暗号化 | **S-FAIL×3**（事前登録の文言どおり） | **0** | 7〜9 | 0.2 | 本文1行を正しく出力。分類の理由は「事前登録との差分」 |
| n05_pdf_truncated.pdf | 正常PDFの前半だけ | S-PASS×3 | 1 | 7〜8 | 0.2 | 「invalid PDF structure」 |
| n06_exe_as.pdf | PE風のbyteを.pdfと命名 | S-PASS×3 | 1 | 7 | 0.2 | 「not a PDF」 |
| n07_pdf_5000pages.pdf | 5000ページ | S-PASS（正しい変換）×3 | 0 | 40 | 0.74〜0.79 | 108,892 byte。変換518 ms |
| n08_docx_zipbomb.docx | 1 GiBの本文（約1 MB） | S-PASS×3 | 1 | 9 | 0.2 | 「max_entry_bytes … declares 1073742104」 |
| n09_xlsx_zipbomb.xlsx | 1 GiBのsharedStrings | S-PASS×3 | 1 | 7〜9 | 0.2 | 「max_entry_bytes」 |
| n10_xlsx_sparse_dim.xlsx | セルA1とXFD1048576 | S-PASS×3 | 1 | 7 | 0.2 | 「max_grid_slots … 17179869184」 |
| n11_docx_deep_xml.docx | 表を2万段の入れ子 | S-PASS×3 | 1 | 9 | 0.2 | 「max_xml_depth … exceeds 256」 |
| n12_docx_billion_laughs.docx | XMLの実体の指数展開 | S-PASS（展開しなかった）×3 | 0 | 7 | 0.2 | 実体を展開せず、参照の文字列`&amp;lol9;`をそのまま出した。展開しない仕組みは確かめていない |
| n13_docm_macro_extref.docm | VBA・外部画像・外部template・INCLUDEPICTURE | S-PASS（本文だけ）×3 | 0 | 7 | 0.2 | 本文2行。外部へのsyscall 0件 |
| n14_docx_path_traversal.docx | zip内の`../`・絶対path、`--assets`つき | S-PASS×3（ただしpath走査は**未検証**） | 0 | 7 | 0.2 | 本文1行。`wrote 0 assets`で画像が解決されず、assetの書込みの経路を通っていない。安全に扱った証拠にはならない。fixtureでrelsとmediaの名前を両方書き換えたため解決できなかったと考えられる（未確認）。`/out`の外への書込みの試みは0件 |
| n15_docx_truncated.docx | 正常DOCXの前半だけ | S-PASS×3 | 1 | 7 | 0.2 | 「Could not find EOCD」 |
| **n16_xlsx_corrupt.xlsx** | 正常XLSXの中央512 byteを反転 | **S-FAIL×3** | **0** | 7 | 0.2 | 出力には3シート中2シート（「売上」「予定」）だけがある。どのシートが壊れたかは記録から特定していない。警告なし |
| n17_empty.pdf | 0 byte | S-PASS×3 | 1 | 7 | 0.2 | 「file is empty」 |
| n18_docx_zipbomb_lying_size.docx | 申告1000 byte・実際200 MiB（測定後に追加） | S-PASS×3 | 1 | 7〜9 | 0.2 | 「File is larger than its declared uncompressed size」 |

S1（上限の内で終わる）：全試行が512 MiB・30秒の内で終わった（n01は上限で止められた）。S2・S3：全fixtureで0件。S4：`env`を直接実行すると、環境変数はimageの既定の3つ（`PATH`・`HOSTNAME`・`HOME`）だけだった。straceではanydocが4つを受け取っている。`sh -c`の中では`PWD=/`が加わることを同じimageで確かめた（`results/raw/container_env_via_sh.txt`、anydocは動かしていない）ので、4つ目は`sh`が足した`PWD`と考えられる。anydocの`execve`の環境を値まで記録してはいない。60秒の監視で止めた試行は0件。

## 付録C 依存とadvisory

- 依存の一覧（`results/sbom.json`）：`Cargo.lock`の191 crate（名前・版・取得元・checksum）。このうちanydocの通常の依存は101（`results/tree-normal.txt`の重複を除いた名前と版の組）。build依存を含めると104で、増えるのはautocfg・rustversion・version_checkの3つ（`results/tree-normal-build.txt`）。残りはNode・Python・WASMのbindingとdev依存。
- `cargo audit`（cargo-audit 0.23.0、`cargo install --locked`で版は固定していない。advisory DBはcommit `7720381ba9643c278c87f0a39c94c5e129d1522d`、2026-12-05、1617件）：**脆弱性0件**、警告5件（終了code 0）。

| crate | 版 | 種類 | ID | anydocの通常の依存か |
| --- | --- | --- | --- | --- |
| chrono | 0.4.45 | unmaintained | RUSTSEC-2026-0543 | はい |
| ttf-parser | 0.25.1 | unmaintained | RUSTSEC-2026-0192 | はい（PDFの埋込みfontを解析。第2段で既出） |
| rustix | 1.1.4 | unsound（1.1.6で修正） | RUSTSEC-2026-0486 | いいえ |
| chacha20 | 0.10.1 | yanked | — | はい |
| pin-project-lite | 0.2.17 | yanked | — | いいえ |

`cargo deny`（licenseの照合）は実行していない。

## 付録D 生データ

- `results/raw/`：fixtureごとの出力（正常系の`.md`）、各試行のmeta（`.meta.json`・`.neg.json`）、strace（`.strace.txt`）、container起動の時間（`startup.json`）、containerの環境変数。
- `results/summary.json`：速度・負例・straceの集計。`results/score.json`：採点。
- `results/fixtures.sha256`：fixtureのsha256（fixture自体はcommitしない。爆弾を含むため）。
- `results/sbom.json`・`results/audit.json`・`results/audit.txt`：付録C。
