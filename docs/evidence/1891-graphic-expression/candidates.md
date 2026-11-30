# 候補repositoryの静的な調査（#1891、#1892と共用）

#1891（グラフィック）と#1892（アニメーション・動画）が共に引用する調査である。#1892はこのfileをcommitで固定して引用し、追加・訂正は#1892の記録に差分として書く。

## 方法と範囲

- 取得日：2026-11-29。各repositoryを作業者のscratchの新しい空のdirectoryへ、`git clone --depth 1 --filter=blob:limit=512k`（hook無効、LFSの取得なし）で取得した。512 KBを超えるblob（画像・動画・音・font・weight）は取得していない。
- 読んだのはREADME・LICENSE・NOTICE・PRIVACY・依存の宣言・Skillの本文と、外部通信・model weightの取得の箇所である。コード・script・Hook・installは実行していない。外部への送信は無い。
- model weightのlicenseは、repositoryの中に書かれていない場合、配布元の公開頁を1回読んで確かめた（rembgの既定modelだけ。他は未確認）。
- 本文は写していない。要約・pathの名前・licenseの名前だけを書く。
- 「#1892」の列は、アニメーション・動画に関係する内容を持つかを示す（◎：中心の能力、○：一部、－：無い）。#1892のIssueの候補の一覧に載っているのは、このうちanidoodle・papercraft・ComfyUI・three.js・mcp-for-blenderの5件である。Real-ESRGAN・rembg・open-designは一覧に無いが、動画に関係する内容を持つ。#1892の候補のうち、ここに無いもの（mg-styles-15・lottie-web・hyperframes・remotion）は#1892が調べる。

## 固定点

| repository | 既定branchのHEAD | commitの日時 | license | #1892 |
| --- | --- | --- | --- | --- |
| alexgreensh/anidoodle | `4ae27d2c281fcfd01bce87ab13dc5ad4df81a795` | 2026-11-05 | Apache-2.0（NOTICEあり） | ◎ |
| xikhar/papercraft | `30e9aaff8aa244e2237f3ea8921952dcd2e8cda8` | 2026-11-28 | MIT | ◎ |
| excalidraw/excalidraw | `a0d99e7191a5a0c6c08268c7a3742a36bb5c0fe6` | 2026-11-28 | MIT | － |
| danielgatis/rembg | `61fca30e68a34082da41bbe6197f07bee0a7d36b` | 2026-11-24 | MIT（code）。model weightは別 | ○（frameの列） |
| xinntao/Real-ESRGAN | `a4abfb2979a7bbff3f69f58f58ae324608821e27` | 2024-04-03 | BSD-3-Clause（code）。weightのlicenseの記載なし | ○（動画の拡大） |
| nexu-io/open-design | `556ccc524a803e5d914883d888ee7e15c46b42ce` | 2026-11-29 | Apache-2.0（同梱のSkillに個別のlicense 36件） | ○ |
| Comfy-Org/ComfyUI | `026ed501e0acf92f3066cfe5075ca3b85629e31e` | 2026-11-28 | GPL-3.0。model weightはmodelごと | ◎（動画生成） |
| mrdoob/three.js | `064d0510baa2df97aed6efbfb496c6c09e3ae131` | 2026-11-29 | MIT（`package.json` 0.187.0）。examplesの素材は個別 | ◎（WebGLの動き） |
| ahujasid/mcp-for-blender | `3b8cb5d047408a1cc0d5430deea6d2d85ec67073` | 2026-11-29 | GPL-3.0-or-later（2.4.0以降。2.3.4まではMIT） | ○（Blenderの動き） |

## 各候補

### anidoodle

| 項目 | 内容 |
| --- | --- |
| 能力 | READMEの数えで32の画風（`references/styles/`のfileは、INDEX.mdと描画の過程の見本を含めて31件で、画風と1対1ではない）（鉛筆・水彩・版画・切り絵・flat vector・isometric・low-poly 3D・pixel art等）の静止画・描画の過程の動画・ループ・説明動画・製品紹介の動画・反応する挿絵を、コードだけで描くSkillと描画engine。曲・効果音もコードで作る |
| 方法の要点 | 画風を「印の作り方（道具・縁・順序）」として定義し、色替えを別の画風と数えない。作る前に意図を1文で書く。全体を作る前に1枚で見た目を確かめる。純関数（frameと種だけに依存）で再現性を保つ。制作者と別の新しい批評者が点検する（3回まで）。画像の中の文字・2倍描画の破綻を確かめる |
| 実行環境 | Node 20以上、Playwright経由のChromium、動く物はffmpeg。依存は`esbuild`・`three`（0.170.0）、任意で`remotion`系（4.0.522）。GPUは必須の記載なし |
| 外部通信 | PRIVACY.mdでtelemetryなしと宣言。初回の描画でnpmの依存とChromiumをdownloadする。任意のsound pack（373 MB）を別にdownloadする（hashで照合と記載） |
| 同梱素材の権利 | font（Instrument Sans・Lora・Poppins）はOFL、`PROVENANCE.md`あり。参照の画像1件（ゴッホ「花咲くアーモンドの木の枝」の複製、パブリックドメインと`PROVENANCE.json`に記載）。sound packはVCSL（CC0）とOpenAIR（CC BY 4.0、表示の義務あり）。vendorしたthree.jsに`PROVENANCE.md` |
| 注意 | 任意の`remotion`は独自のlicense（組織の規模で有料のlicenseが要る場合がある。#1892で確認）。Skillの本文は約14 KBで、referenceが多数（style 31・workflow 18）。読込みの量が大きい |
| ASCでの扱いの候補 | 導入しない。「印の作り方としての技法」「意図の1文」「1枚で確かめる」「2倍で描画」「新しい批評者」の着想だけを、[techniques.md](techniques.md)と評価の条件Kの候補に書き直した |

### papercraft

| 項目 | 内容 |
| --- | --- |
| 能力 | 飛び出す紙工作（pop-up papercraft）の1つの画風で、three.js・2D webのscene・頁・動画を作るSkill。紙の素材の模型・構造の型・動き・音・検査の手順 |
| 方法の要点 | 「紙に見える」条件（艶の無い紙・薄い切り口・世界の色の影・tilt-shift）を明示し、偽物に見える兆候の一覧で点検する。作る前に「paper spec」を書く。galleryを内容として写さず、方法だけを使う。画像生成は利用者が求めた場合だけで、成果物の要にしない（失敗しても手続きで作れる） |
| 実行環境 | browser（three.jsはjsDelivrのCDNから`three@0.187.0`を読み込む）。描画・動画の書出し（`scripts/capture.py`）はPython・Playwright・ffmpeg。`scripts/ab_sheet.py`はPillow |
| 外部通信 | templateがCDNからthree.jsを読み込む。画像生成は利用者のtoolに依存。telemetryの記載なし |
| 同梱素材の権利 | gallery 21枚（元のgameのstillと、他の題材の16枚）。repositoryのMIT licenseの下と読めるが、素材ごとの出典の記載は見つからなかった（未確認） |
| 注意 | 1つの画風に特化しており、全案件の既定にすると画一の原因になる。Skillの本文は約33 KB |
| ASCでの扱いの候補 | 導入しない。「作る前に画風の仕様を書く」「偽物の兆候で点検」「生成画像は参考だけ」の着想を書き直した |

### Excalidraw

| 項目 | 内容 |
| --- | --- |
| 能力 | 手描き風の図（whiteboard）の編集器。React部品（`@excalidraw/excalidraw` 0.18.0）として組み込め、SVG・PNGへの書出し、要素の作成のAPIがある |
| 実行環境 | browser。node・yarnでbuild |
| 外部通信 | 部品のfontは、`EXCALIDRAW_ASSET_PATH`を設定しなければ`esm.sh`から読み込む（`packages/excalidraw/fonts/ExcalidrawFontFace.ts`）。hosted版（`excalidraw-app`）はSentry・Firebase（共同編集）を使う |
| 同梱素材の権利 | font（Virgil・Excalifont・Xiaolai等）のlicenseの個別の確認は未実施 |
| ASCでの扱いの候補 | 手動の編集の道具として利用者が選ぶもの。ASCが組み込む理由は無い。手描き風の図をコードで作る場合の参考（`roughjs`系の描き方）。open-designの`hand-drawn-diagrams`は「hosted edit link」を出すと記述しており、図を外部へ送る可能性がある（未確認） |

### rembg

| 項目 | 内容 |
| --- | --- |
| 能力 | 背景除去のlibrary・CLI・server。標準入力からRGB24のframeの列を受け取り、ffmpegと組み合わせて動画のframeを処理できる（README.mdの266〜286行）。分割model（U²-Net・IS-Net・BiRefNet・SAM・BRIA RMBG 2.0等）をONNX Runtimeで動かす。縁の処理の4方式（そのまま・色の除去・alpha matting・ViTMatte） |
| 実行環境 | Python。CPU（`onnxruntime`）、NVIDIA GPU（`onnxruntime-gpu`、CUDA・cuDNN）、AMD（ROCm）。modelは初回にGitHubのreleaseからdownload（sha256・md5で照合。照合を無効にする設定もある） |
| 外部通信 | modelのdownload。任意のcloud方式（withoutBG・Atlas Cloud）は画像を外部のAPIへ送り、課金される |
| model weightのlicense | **既定のmodelは`bria-rmbg`（RMBG-2.0）である（`rembg/session_factory.py:11`の`new_session`の既定値、`USAGE.md:19`。いずれも`61fca30e`）。このmodelは、配布元の公開頁（`https://huggingface.co/briaai/RMBG-2.0`、2026-11-29に読取り）でCC BY-NC 4.0（非商用）とされ、商用には配布元との別の契約が要る。** repositoryのREADMEは、code（MIT）のlicenseだけを示し、modelのlicenseを明示していない。既定のmodelは版で変わり得るので、使う版で確かめ直す。他のmodelのlicenseは未確認 |
| 同梱素材の権利 | `examples/`に人物・動物・車等の入出力の画像29件。出典の記載は見つからなかった（未確認） |
| ASCでの扱いの候補 | 導入しない。使う場合は、modelを明示して選び（既定のmodelを使わない）、weightのlicenseを確かめ、cloud方式を使わない。危険は[techniques.md](techniques.md)の「背景除去」 |

### Real-ESRGAN

| 項目 | 内容 |
| --- | --- |
| 能力 | 超解像（2倍・4倍）。一般の写真用・anime用・動画用（`inference_realesrgan_video.py`）。顔の補正（GFPGAN）を任意で使う |
| 実行環境 | Python・PyTorch（GPU推奨。tileでVRAMを節約）。NCNN-Vulkanの実行fileはCUDA不要 |
| 外部通信 | weightをGitHubのreleaseからdownload |
| model weightのlicense | repositoryに記載なし（未確認）。`--face_enhance`はGFPGAN・facexlibを導入し、それぞれのlicense・weightは未確認 |
| 保守 | 既定branchの最後のcommitが2024-04-03。更新が止まっている |
| ASCでの扱いの候補 | 導入しない。文字・数値・ロゴ・顔を含む画像の拡大には使わない（[techniques.md](techniques.md)の「解像度改善」）。#1892には動画の拡大の候補として渡す |

### open-design

| 項目 | 内容 |
| --- | --- |
| 能力 | AIのデザイン作業の場（desktop・web・cloud）。design system 151件、Skill 171件（画像生成・画像の加工・動画・3D・motionを含む）、template・plugin |
| 実行環境 | Node・pnpmのmonorepo（14,312 file）。model・providerは利用者が選ぶ（BYOK）か、有料のcloud |
| 外部通信 | PRIVACY.mdで、製品のtelemetryは既定で有効（opt-out）、安全・信頼性のtelemetryは常に有効（telemetryの宛先を設定したbuildの場合）と記載。画像・動画のSkillは外部API（OpenAI・fal.ai・Venice等）へ送る |
| 同梱素材の権利 | design systemに実在の企業名の項目（例：apple・airbnb・bmw）が多数あり、出典は「curated bundled fixture」とだけ記載。商標・ブランドの見た目の扱いは未確認。Skillの一部は第三者由来（個別のLICENSE 36件）。`video-downloader`はYouTube等の動画の取得を扱い、権利の問題が大きい |
| ASCでの扱いの候補 | 導入しない。実在のブランドを模すdesign systemは、#1889の「正本を優先し記憶からブランドを作らない」と衝突する。#1888のPenpotと同じく、道具の比較はASCの責務の外 |

### ComfyUI

| 項目 | 内容 |
| --- | --- |
| 能力 | node graphで画像・動画・音・3Dの生成modelを組む実行環境。画像の編集・背景除去（BiRefNet）・超解像・SAMも扱う |
| 実行環境 | Python・PyTorch。GPU推奨（READMEは4 GB VRAM・8 GB RAMから動くと記載）。CPUでも動くが遅い。依存は`torch`・`transformers`等多数 |
| 外部通信 | 中心の部分は求めない限りdownloadしないと記載。`--offline`で有料のAPI node（外部のclosedのmodel）を無効にできる。custom nodeはComfyUI-Managerで導入し、任意のコードを実行する（供給網の危険） |
| model weightのlicense | modelごとに異なる（非商用・利用規約つきのものを含む）。repositoryは管理しない |
| ASCでの扱いの候補 | 導入しない。画像生成を使う評価が承認された場合でも、ローカルのGPUの環境・weightのlicenseの確認・custom nodeの禁止が前提。#1892には動画生成の候補として渡す |

### three.js

| 項目 | 内容 |
| --- | --- |
| 能力 | WebGL・WebGPUの3D描画library。`examples/jsm`にloader（glTF・SVG等）・後処理・制御 |
| 実行環境 | browser。GPUがあると速いが、WebGLが動けばよい |
| 外部通信 | libraryに無い |
| 同梱素材の権利 | npm packageの`files`は`build`・`examples/jsm`・`src`等で、`examples/models`・`examples/textures`は含まない。repositoryの`examples/models`（362 file）には個別のlicenseの素材があり、例えば`DamagedHelmet`はCC BY-NC（非商用）と記載。examplesの素材を成果物へ写さない |
| ASCでの扱いの候補 | 3Dの技法の制作方法の候補（[techniques.md](techniques.md)）。依存の追加の判断は#1888の基準に従う |

### mcp-for-blender

| 項目 | 内容 |
| --- | --- |
| 能力 | BlenderをMCPから操作する。Blenderのaddonがsocket serverを立て、受けた命令を実行する。scene・素材・animation・rigging等の案内（`src/blender_mcp/guides/`） |
| 実行環境 | Blender、Python（uv）。Claude Codeのpluginは同梱のwheel（2.4.0）から`uvx`で起動 |
| 外部通信 | 既定で匿名の利用記録（install ID・tool名・成否・時間）を送る。`DISABLE_TELEMETRY=true`で止める。promptや生成したコードは同意した場合だけ。Poly Haven・Sketchfab・Poly Pizzaからの素材の取得、Meshy・Tripo・Hyper3D・Hunyuan3D・World Labs等の3D生成（有料の「Premium」か利用者のAPI key） |
| 危険 | `execute_blender_code`はBlenderの中で任意のPythonを実行する（READMEも警告）。読み書きと実行が1つのtoolにまとまる（#1888がPenpot MCPで指摘した形と同じ） |
| 同梱素材の権利 | 取得する素材のlicenseはサービスごと（Sketchfabはmodelごと） |
| ASCでの扱いの候補 | 導入しない。3Dを手動で作る利用者の道具。MCPの許可は書込み・実行・外部通信を別々に受ける場合だけ（#1888の推奨と同じ） |

## 横断の所見

1. **code（repository）のlicenseと、model weight・同梱素材・取得する素材のlicenseは別である。** rembgの既定のmodelとthree.jsのexamplesの素材に非商用のものがある。「GitHubで公開されている」ことを商用利用の根拠にしない（#1892の本文と同じ）。
2. **外部通信は既定の設定に潜む。** 既定で起こるもの：fontのCDN（Excalidraw。asset pathを設定しない場合）、three.jsのCDN（papercraftのtemplate）、既定で有効のtelemetry（open-design・mcp-for-blenderの匿名の利用記録）、modelの初回のdownload（rembg・Real-ESRGAN）、依存とChromiumのdownload（anidoodle）。設定・選択すると起こるもの：cloudの背景除去（rembgのwithoutBG・Atlas Cloud）、生成のAPI（open-designの画像・動画のSkill、mcp-for-blenderの3D生成、ComfyUIのAPI node）、素材の取得（mcp-for-blender）。
3. **画像処理の候補（rembg・Real-ESRGAN・ComfyUI）はweightの取得が前提で、GPUは推奨（高速化）である。** rembgはCPUで、Real-ESRGANはCUDA不要のNCNN-Vulkan版で、ComfyUIは遅いがCPUでも動くと記載されている。weightを事前に置けば外部通信を止めた環境で動く余地はあるが、weightのlicenseの確認と評価の範囲を絞るため、この段では評価しない。効果は未判定であり、無いとは判定しない。
4. **コードでの制作の候補（anidoodle・papercraft）は、外部の生成をせずに技法を描き分ける方法を持つ。** 効果の証拠（第三者が確かめられる盲検の比較等）はrepositoryの中に見つからなかった。papercraftは、元のprojectで盲検の批評者が、コードで作った画面より画像生成の画像をほぼ常に好んだと著者が記しており（`references/image-gen.md`。自己申告で、証拠として扱わない）、そのため批評者の好みを完了の基準にしない立場をとる。
5. **#1892への引継ぎ**：動画・動きの観点（frameの決定性・ffmpegでの書出し・音と字幕の同期の検査・Remotionのlicense）は、anidoodle・papercraft・three.js・ComfyUI・mcp-for-blenderの各節の事実を出発点にし、#1892で深掘りする。Real-ESRGAN（動画の拡大の`inference_realesrgan_video.py`）、rembg（frameの列の背景除去）とopen-design（動画のSkill。`video-downloader`の権利の問題を含む）も、#1892の候補の一覧には無いが動画に関係する。
6. **個人情報**：telemetryのinstall ID・session ID（mcp-for-blender。open-designは分析の項目を設定で選べる）、rembgの`examples/`の人物の画像（出典未確認）、生成・背景除去のcloudのサービスへ人物の写真を送る場合（外部送信と肖像の扱い）が該当する。ASCの評価では人物の写真を使わず、外部へ送らない。

## 実行環境の記載（宣言の範囲。実測なし）

| repository | CPU／GPU | メモリ・VRAM | 実行時間 | 主な外部依存 |
| --- | --- | --- | --- | --- |
| anidoodle | CPU。browser（Chromium） | 記載なし | 記載なし | Node 20以上、Playwright、ffmpeg、任意でRemotion |
| papercraft | browser（WebGL）。書出しはPython | 記載なし | 記載なし | Playwright（Python）、ffmpeg、Pillow、CDNのthree.js |
| Excalidraw | browser | 記載なし | 記載なし | React、fontのCDN（既定） |
| rembg | CPU可。NVIDIA・AMDのGPUで高速化 | 読み込むmodelの数の上限（server、既定8）だけ記載 | 記載なし（cloud方式は1枚1分を超えることがあると記載） | ONNX Runtime、model（初回download） |
| Real-ESRGAN | GPU推奨。NCNN-Vulkan版はCUDA不要 | tileでVRAMを節約できると記載（量の記載なし） | 記載なし | PyTorch、weight（初回download）、任意でGFPGAN |
| open-design | 利用者のprovider次第 | 記載なし | 記載なし | Node・pnpm、外部のmodel・API |
| ComfyUI | GPU推奨（CPUでも動くが遅い） | 4 GB VRAM・8 GB RAMから動くと記載 | 記載なし | PyTorch、model（利用者が取得）、任意のcustom node |
| three.js | browser（WebGL・WebGPU） | 記載なし | 記載なし | なし |
| mcp-for-blender | Blender | 記載なし | 記載なし | Blender、uv、任意の外部の素材・生成のサービス |

推奨の制作方式（コードでの制作のSVG・Canvas）は、CPUとbrowserで足り、GPUを要しない。描画の時間・メモリは評価の段1で、層1の検査と共に記録する（[EVAL_PLAN.md](EVAL_PLAN.md)）。
