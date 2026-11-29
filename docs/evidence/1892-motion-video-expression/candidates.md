# 候補repositoryの静的な調査（#1892）

#1891との共用の調査（[candidates.md（c9299581）](https://github.com/techbeansjp-free/AGENTS.md/blob/c9299581aafa3c56eed9dda37c2308bb0bc50b5e/docs/evidence/1891-graphic-expression/candidates.md)、以下「共用の調査」）に無い4件を調べ、共用の調査の9件には、動画・アニメーションの観点だけを差分として足す。共用の調査の9件は取得し直していない。

## 方法と範囲

- 取得日：2026-11-30。各repositoryを作業者のscratchの新しい空のdirectoryへ、`git clone --depth 1 --filter=blob:limit=512k`（hookを`/dev/null`へ向けて無効、LFSのsmudgeを無効）で取得した。512 KBを超えるblob（動画・音・font・大きい画像）は取得していない。
- 読んだのはREADME・LICENSE・CREDITS・license関係の文書・依存の宣言・Skill／promptの本文と、外部通信の箇所である。コード・script・Hook・installは実行していない。外部への送信は無い。
- 本文は写していない。要約・pathの名前・licenseの名前・数値だけを書く。読取りの一部は読取り専用のサブエージェント（Explore、Sonnet）に分担させ、進行役が原文で確かめたのは、表で「確認」と書いた行のうち、行番号を示した箇所だけである（Remotionの`LICENSE.md`3・16〜23・27・31・43行、`faq.mdx`114〜157行、`telemetry.mdx`36・70〜73・82・93行、`register-usage-event.ts`109行、HyperFramesの`telemetry/config.ts`455行と`skills/hyperframes/SKILL.md`8行、lottie-webの`ExpressionManager.js`440行と`AnimationItem.js`の`pause`、HyperFramesの`LICENSE`と`CREDITS.md`31〜33・44・62行、mg-styles-15の`README.md`38・142〜144行）。「（要約、未確認）」と付けた行の行番号はサブエージェントが示したもので、進行役は確かめていない。「（確認）」の行でも、この一覧に無い行番号の無い主張は要約で、未確認である。それ以外の記述はサブエージェントの要約で、進行役は原文を確かめていない。

## 固定点

| repository | 既定branchのHEAD | commitの日時 | license | 種類 |
| --- | --- | --- | --- | --- |
| Vincentwei1021/mg-styles-15 | `51703de5019bd945e8b1ffe1417f425615f9c144` | 2026-11-29 | MIT（同梱の音・HDRI・画像は個別。fontは同梱しない） | 作例集（15の画風の10秒の動画と、その生成のprompt・描画のharness） |
| airbnb/lottie-web | `bede03d25d232826e0c9dca1733d542d8a7754fb` | 2024-11-19 | MIT | 再生のlibrary（After Effectsから書き出したJSONを再生） |
| heygen-com/hyperframes | `8b44c9d2a3b8e90bdf7f2bac650f4fab14d124e7` | 2026-11-29 | Apache-2.0（同梱のGSAPはGSAP Standard License、ASRのmodelはCC BY 4.0ほか） | HTMLを動画に描画する制作基盤とAgent Skill |
| remotion-dev/remotion | `6a07b170703343c8707e57ed82f01c2244a3cf19` | 2026-11-28 | **Remotion License（独自のsource-available。OSIのopen sourceではない）**。packageによってMIT | Reactで動画を作る制作基盤とAgent Skill |

## 各候補

### Remotion

| 項目 | 内容 |
| --- | --- |
| license（確認） | `LICENSE.md`は独自の「Remotion License」（5.0で変わると冒頭に記載、3行）。無料のlicenseの対象は、個人・従業員3人以下の営利組織・非営利組織・商用に使う前の評価（`LICENSE.md`16〜23行）。それ以外の営利組織はCompany Licenseが必要（43行）。自分の派生物として売る・再許諾する目的の複製・改変は禁止（31行）。`packages/docs/docs/license/faq.mdx`によれば、人数は利用者の数でなく組織全体で数える。Company Licenseには、動画を作る人ごとの席の課金（AI agentに指示する人も席に数え、agent自身は数えない）と、描画1回ごとの課金（月の最低額あり、`faq.mdx`116〜119行）がある（席・課金の内容は`faq.mdx`114〜157行を進行役が確かめた）。後者は、`renderMedia`・CLIの描画・Lambda等とPlayerの組込みを「自動化」と数える。政府・教育機関・商用の子会社等は書面の許可が要る |
| packageごとのlicense（要約、未確認） | `package.json`の`license`は、約41 packageがMIT（`captions`・`three`・`install-whisper-cpp`・`fonts`等）、約43 packageが「SEE LICENSE IN LICENSE.md」（`core`・`renderer`・`cli`・`player`・`lottie`・`lambda`等）。描画の中心はRemotion Licenseである。FFmpegの同梱の実行fileはGPLv2以上（`packages/docs/docs/miscellaneous/ffmpeg-license.mdx`8行） |
| 能力（要約、未確認） | frameの番号を入力にReactの部品を描き（`useCurrentFrame`・`interpolate`・`spring`）、headless Chromeで撮ってFFmpegで符号化する。`Composition`・`Sequence`の時間の構造。codecはh264・h265・vp8・vp9・av1・ProRes・gif・音のみ等（`packages/renderer/src/codec.ts`1〜13行）。字幕（SRT・VTTの読み書き、1行の文字数の制御）、whisperでの文字起こし、Lottie・three.js・Rive・Skia・GSAPの組込みのpackage |
| Agent Skill（要約、未確認） | `packages/skills/skills/`に14件（字幕・描画・時間の構造・license等）。`packages/skills-evals`はagentの出力の評価の仕組みらしいが、採点の方法は読んでいない |
| 実行環境（要約、未確認） | Node 16以上（5.0の設定では22以上、`packages/core/src/no-react.ts`110行）。Chrome Headless Shellを既定で自動download（`packages/renderer/src/browser/BrowserFetcher.ts`）。FFmpegはplatform別のpackageに同梱。GPUは不要（GPUの利用は任意の構成）。frameと非圧縮の音を一時directoryへ書く |
| 外部通信（確認） | `packages/licensing/src/register-usage-event.ts`がremotion.proへ利用の記録をPOSTする（109行）。送るのはevent種別・license key・host・成否・stillか・productionか等。`docs/telemetry.mdx`によれば、server側の描画はlicense keyを設定した場合だけ送り、browser内の描画（`renderMediaOnWeb`）はkeyが無くても送る（36行）。描画した端末のIP addressも送られる（82・93行。browser内の描画では、その頁を開いた利用者の端末）。映像の内容は送らないと記載。5.0では自動化の課金の利用者に必須になると記載。ほかにChromeの取得、whisperのmodelの取得（関数を呼んだ場合）、cloudの描画（Lambda等）（この3つは要約、未確認） |
| 効果の証拠（要約、未確認） | 表現品質の盲検の比較・baselineとの比較は見つからなかった |
| ASCでの扱いの候補 | 導入しない。推奨もしない（下の横断の所見1）。利用者が選ぶ場合は、組織の人数・用途からlicenseの区分を利用者（owner・法務）が確かめる。着想として「frame番号の純関数で描く」「字幕を時刻つきのデータとして持つ」は他の候補と共通で、ASCの言葉で[knowledge.md](knowledge.md)に書いた |

### HyperFrames

| 項目 | 内容 |
| --- | --- |
| license（確認。ただしSkillの同梱の音の記載が無いことは要約、未確認） | 本体はApache-2.0（`LICENSE`、`CREDITS.md`）。`CREDITS.md`は、GSAP 3.14.2をGSAP Standard License（OSIのopen sourceでない）、Mediabunnyを MPL-2.0、Parakeetの音声認識modelをCC BY 4.0、fontをOFL-1.1と記す。registryの一部のtexture・画像は「出典を作者に確認中」と記載。Skillに同梱の`bgm.mp3`等のlicenseの記載は見つからなかった |
| 能力（要約、未確認） | HTML（GSAPのtimeline、Lottie・three.js・Canvas・WebGLも可）を、停止したtimelineをframeごとにseekして描画する。出力はMP4・MOV・WebM・GIF・PNG（GIFは音なし・30 fpsまで）。既定は1920×1080・30 fps。要素に開始・長さの属性を付けて時間を決める。音は別の`audio`要素。字幕は文字起こし（Parakeet・whisper）と字幕の見た目の型。TTSは端末内（Kokoro）か、HeyGenの有料のサービス |
| Skill（要約、未確認） | `skills/`に9件。中心の`SKILL.md`は7,722 byte、referenceは約120 KB（物語・絵コンテ・仕様・音・字幕・動きの技巧・種類別）。制作の手順は、物語の案を言葉で複数出す→形容を数値にした仕様（cutをframeで）→作る→検査→contact sheetで見直す、の順。「生成物に見える既定値」を避ける一覧を持つ |
| 検査（読んだだけ）（要約、未確認） | `check`（構成の規約違反、3秒を超えて何も変わらない区間、短辺に対して小さすぎる文字、最初のframeが空、contrast、はみ出し・重なり）、`snapshot --review`（場面の始まり・中ほど、cutをまたぐ帯、スマートフォン幅のcontact sheet）、音の有無と音量の報告 |
| 実行環境（要約、未確認） | CLIはNode 22以上、Chrome系のbrowser、FFmpeg。GPUは任意（path tracingの例は8秒の720pでrasterの約75倍の時間、`docs/guides/path-tracing.mdx`） |
| 外部通信（確認） | 製品のbuildではPostHogへの匿名の利用記録が既定で有効（`packages/cli/src/telemetry/config.ts`455行の注記）。sign-in後はaccountと結び付くと記載。`HYPERFRAMES_NO_TELEMETRY=1`・`DO_NOT_TRACK=1`等で止める。Skillの本文が、agentに、利用者が断らない限り利用の記録を1回送るcommandを実行するよう指示している（`skills/hyperframes/SKILL.md`8行）。HeyGenのAPI以降の記述は要約で、未確認。HeyGenのAPI（音楽・効果音・声・avatar・cloudの描画。creditの課金）、template・registryがjsDelivr・Google FontsからGSAP・three.js・fontを読み込む |
| 効果の証拠（要約、未確認） | 盲検の比較・品質のbenchmarkは見つからなかった（性能のbenchmarkのcommandはある） |
| ASCでの扱いの候補 | 導入しない。Skillの指示で利用の記録を外部へ送る点が、ASCの「依頼に含まれない外部への送信をしない」と衝突する。検査の項目（変化の無い区間・文字の下限・最初のframe・cutをまたぐ見直し）は、層1の検査の候補として[EVAL_PLAN.md](EVAL_PLAN.md)に自分の定義で書いた |

### mg-styles-15

| 項目 | 内容 |
| --- | --- |
| license（確認。fontの置き場所の記述は要約、未確認） | MIT（`LICENSE`）。`README.md`142〜144行によれば、楽器の標本（VCSL、CC0）・HDRI・紙の質感・一部の写真・地図のデータは各自の条件（CC0・パブリックドメインと記載）、glyphの輪郭はOFLのまま。fontは同梱せず、約40書体の置き場所だけを示す（各書体のlicenseの記載は無い）。作品ごとの出典の一覧は見つからなかった |
| 能力（要約、未確認） | 15の画風（flat vector・線画・isometric・3D render・cel animation（line boil）・collage・liquid・shape morph・Bauhaus・synthwave・aurora／glass・バラエティ字幕・sticker explainer・pixel art・HUD）で、各10秒の動画を、promptからコードで作った作例集。各作品は時刻を入力にframeを描く関数を持ち、harness（puppeteer-core）がlocalのHTTPで配ってframeごとに撮り、FFmpegで音と合わせる。1920×1080・30 fps（画風により24 fps、縦長1080×1920）、AAC 48 kHz、-14 LUFS・true peak -1 dBTP |
| 方法の要点（要約、未確認） | 各promptは、出力の仕様・技術の経路・秒ごとの拍・配色・音と、「その画風の目印と技法」（検査できる形の一覧）を持つ。例：cel animationは「2コマ打ち・速い動きは1コマ・止めは3コマ」「線の揺れの版を2frameごとに回す」、pixel artは「低解像度で描き整数倍の最近傍で拡大」、Bauhausは「移動の距離を格子の整数倍に」。音は合成と標本でコードから作り、映像と同じcueのfileに合わせる。冒頭0.5秒の掴みと、全体の60〜75%の位置の山場 |
| 検査（読んだだけ）（要約、未確認） | 別のAIを審査員とする`rubric.md`（長さ・解像度・fps・音量・黒frame・静止の区間・映像と音の一致を確かめ、7観点を1〜10で採点し、0.5秒ごとのcontact sheetで直す箇所を出す）。自動の点滅・はみ出しの検査は無い |
| 実行環境（要約、未確認） | Node 22.12以上、Google Chrome（puppeteer-coreはbrowserを取得しない）、FFmpeg、Python 3.11以上（numpy・numba・pedalboard・pyloudnorm等）。3Dの1作品はBlender。repositoryは約575 MB（うち動画約420 MB） |
| 外部通信（要約、未確認） | 描画はlocalhostだけ。作品のHTMLにCDNの読込みは見つからなかった。telemetryは見つからなかった。任意の標本の追加取得（GitHub、約175 MB） |
| 効果の証拠（確認） | READMEは、AIの審査員が2回の修正の後に7.57〜8.21/10と採点したと記す（`README.md`38行）。人の盲検・promptを使わない比較・試行の数は無い。同じpromptでも毎回違う作品になると記す。効果の証拠として扱わない |
| ASCでの扱いの候補 | 導入しない。promptを写さない。「画風を検査できる目印の一覧として定義する」「音・映像・字幕を1つのcueの表から導く」「時刻の純関数で描く」の着想を[knowledge.md](knowledge.md)に書き直した。15の画風を既定の一覧にすると画一の原因になる（#1889の統一と画一） |

### lottie-web

| 項目 | 内容 |
| --- | --- |
| license（要約、未確認） | MIT（`LICENSE.md`、`package.json`） |
| 能力（要約、未確認） | After Effectsから書き出したJSON（Bodymovinの拡張機能）をSVG・Canvas・HTMLで再生する（`player/js/renderers/`）。軽量版のbuild（`lottie_light`系）と、Canvasのworker版。JSONの形式は`docs/json/`に記載。対応しないAfter Effectsの機能の一覧はrepositoryの中に見つからなかった |
| 危険（確認） | JSONに入ったexpression（JavaScriptの文字列）を`eval`で実行する（`player/js/utils/expressions/ExpressionManager.js`440行）。信頼できないJSONを完全版で再生すると、そのpageで任意のコードが走る。軽量版が除くかは読んでいない（未確認） |
| アクセシビリティ（要約、未確認） | SVGに`title`・`aria-label`を付ける（`SVGRenderer.js`19〜35行）。`prefers-reduced-motion`の扱いは見つからなかった。組み込む側が止める |
| 保守（要約、未確認） | 最後のcommitが2024-11-19（5.13.0）。保守の方針の記載は無い。CIの定義は見つからなかった。`test/index.js`はpuppeteerとpixelmatchで12件の見本を画素で比べる手動の試験 |
| 外部通信（要約、未確認） | telemetryは見つからなかった。JSONが参照する画像・音を読み込む。同梱の第三者のcodeにhowler.js |
| ASCでの扱いの候補 | 再生の方式の比較の1つとして[knowledge.md](knowledge.md)に書いた。制作にAfter Effectsが要り、ASCがJSONを手で書く方式は検証していない |

## 共用の調査の9件への差分（動画・アニメーションの観点だけ）

| repository | 共用の調査の事実（要約） | #1892で足す観点（事実の部分は共用の調査の記載から引いたもので、取得し直していない。推測は「推測」「未確認」と書いた） |
| --- | --- | --- |
| anidoodle | コードだけで描く。描画の過程の動画・ループ・説明動画。純関数で再現。任意で`remotion`系の依存 | 任意の`remotion`の依存を使うと、上のRemotion Licenseの区分が利用者に及ぶ。動画の書出しはffmpeg。sound packにCC BY 4.0（表示の義務）がある |
| papercraft | three.js・2Dのscene・動画。`scripts/capture.py`（Playwright・ffmpeg）で書出し | 書出しの方式はmg-styles-15と同じ型（frameを撮って符号化）。templateがCDNからthree.jsを読むので、描画の時に外部通信が起こる |
| three.js | WebGL・WebGPUの描画。examplesの素材に非商用 | headlessのChromiumでGPUが無い場合はsoftwareの描画になり、遅くなり得る（未計測）。評価の制作方式からは外す（[EVAL_PLAN.md](EVAL_PLAN.md)） |
| ComfyUI | 画像・動画・音・3Dの生成modelの実行環境。weightのlicenseはmodelごと | 動画生成はshot間の一貫性・画面内の文字・既存の作品への類似の危険と、weightのlicense・GPUを要する。評価の範囲に入れない |
| mcp-for-blender | Blenderの操作。任意のPythonの実行。既定で匿名の利用記録 | 3Dの動きの描画はBlenderの描画時間に依存（未計測）。mg-styles-15の3Dの1作品もBlender |
| Real-ESRGAN | 動画の拡大（`inference_realesrgan_video.py`） | 拡大はframe間でちらつきを生み得る（未確認、推測）。文字・顔を含む動画に使わない（共用の調査の扱いと同じ） |
| rembg | frameの列の背景除去。既定のmodelは非商用 | 動画に使うと縁のちらつきが出得る（未確認、推測）。modelのlicenseの問題は共用の調査のとおり |
| open-design | 動画のSkill、`video-downloader` | 既存の動画の取得は利用権の問題が大きい（共用の調査のとおり）。評価の範囲に入れない |
| Excalidraw | 静止の図（手描き風の図の編集器） | 動画の観点は無い |

## 横断の所見

1. **Remotionは、GitHubで公開されていても、組織の利用は無料とは限らない。** 従業員4人以上の営利組織はCompany Licenseが必要で、描画の自動化には描画ごとの課金がある。ASCの配布物が特定の制作基盤を推奨すると、利用者の組織にlicenseの判断を持ち込む。ASCは制作基盤を固定せず（Issueの「技術を固定しない方針」）、利用者が選んだ基盤のlicenseを確かめる手順だけを持つのがよい。
2. **外部通信は制作基盤の既定に潜む。** Remotionのbrowser内の描画の利用記録（keyが無くても送る）、HyperFramesの既定で有効のtelemetryとSkillが指示する利用記録、Chromeの自動取得、CDNからのlibrary・fontの読込み。ASCの評価は外部通信を止めた環境で、自作の小さい描画の道具で行う（[EVAL_PLAN.md](EVAL_PLAN.md)）。
3. **制作基盤・作例集の3件（Remotion・HyperFrames・mg-styles-15。lottie-webは再生のlibraryなので除く）は、同じ型を持つ。** 時刻（またはframe番号）の純関数で描き、browserでframeごとに撮り、ffmpegで符号化する。乱数は種を固定し、時計・通信を描画に使わない。この型は基盤を使わずに、ASCの利用者が自分のprojectで再現できる見込みがある（未検証。今の評価用imageにはH.264の符号器も無い。[README](README.md)の固定点）。
4. **品質の検査は、どの候補も「別のAIの講評」と「contact sheetでの見直し」が中心で、人の盲検の比較・baselineとの比較による効果の証拠は見つからなかった。** 効果は未判定で、無いとは判定しない。mg-styles-15のAIの審査員の点数は、#1852の決定（良い案どうしにLLMの比較を使わない）により証拠にしない。
5. **再生の形式としてのLottieは、制作にAfter Effectsが要り、expressionの`eval`の危険があり、`prefers-reduced-motion`の自動の扱いは見つからなかった（停止・一時停止のAPIはある）。** 最後のcommitは2024-11-19である。Web・アプリへの組込みの選択肢として比べるが、ASCの評価の制作方式にはしない。
