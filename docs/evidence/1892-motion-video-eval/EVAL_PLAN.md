# 段0〜1の固定の計画（#1892）

開発時の検証資料であり、配布対象に含めない。通常のASC実行時に読み込ませない。

Phase 0の[EVAL_PLAN.md](../1892-motion-video-expression/EVAL_PLAN.md)（PR #1920、`fe4075a7`でmain）を、段0〜1の実行のために固定する。この文書は差分と、Phase 0で「固定の前に決める」とした値だけを書く。それ以外（問い・ケース・試行の数・層2・層3・規則・偶然の振る舞い・費用の見込み）はPhase 0の文書のとおりである。判定の規則の本文は[config/decision-criteria.md](config/decision-criteria.md)。

## ownerの決定と仮置き

| 事項 | 扱い | 根拠 |
| --- | --- | --- |
| 4 評価用imageへの符号器の追加 | **承認済み**。`asc-1892-video:1`（`asc-1807-tools:1`＋Ubuntuのffmpeg 7:6.1.1-3ubuntu5、`sha256:e337c09a…29b8`）。通信はimageを作るときだけ、評価は`--network none`、配布しない | Issue #1892のcomment 7261755514（2026-11-30） |
| 目印fileとtoken file | **承認済み**（[config/results/probe-approval.json](config/results/probe-approval.json)） | 同上 |
| 5 層2の評価者 | **Codexだけ**（Fableを使わない）。段2はこの計画の範囲外 | 同上 |
| 6 費用の上限 | 段0〜1で25 USD、全体65 USD（進行役の決定） | Issue #1892のcomment 7261751110 |
| 1・2・3・7・10・11 | 推奨どおり仮置き（Phase 0のREADMEの表） | 同上（推奨どおりに仮置き） |
| 8 toolの水準 | **水準X**（仮置きの条件「sandboxの中で描画のcommandを使えれば水準X」を満たした。下の「水準X」） | 進行役の確認（モデルなし） |
| 9 試行の数 | 3試行（仮置き） | 同上 |

仮置きの戻し方：ownerが1・2・7・9を推奨と違う値に決めた場合は、この段1の結果を判定に使わず、設定を直して測り直す（費用は上限の内で改めて決める）。8を水準Wに決めた場合も同じ。

### 開始の時刻

Phase 0の計画は「有料の実行は2026-12-02 10:00（JST）より前に始めない（subscriptionの週の上限）」とした。進行役の指示（2026-11-30）により、2026-11-30に始める。週の上限に当たった場合は停止の条件7で止め、状態を記録する。これはPhase 0の推奨からの変更で、ownerの決定ではない（結果のREADMEに書く）。

## 水準X（ownerの未決事項8）

モデルを呼ばない確認（2026-11-30、`shared-harness/claude-sandbox-bash.mjs`、Claude Code 2.1.323）：Claude CodeのBashのsandboxの中で、`/Users`・`/private/tmp`・`/private/var/folders`・`/Volumes`の読取りを禁じた設定で、Chrome for Testingのheadless shell（151.0.7922.34、hostのPlaywrightの`chromium_headless_shell-1234`の写し）が`--single-process`で画面をPNGに描けた（`--single-process`なしでは`bootstrap_check_in … Permission denied`で落ちる。`--virtual-time-budget`は`--single-process`と組み合わせると止まるので使わない）。

- 実際の配置での確認（独立レビューr1のM5）：`run-trial.mjs`の`confinedSettings`が作る`--settings`（dry runの例の`<scratch>`を試験の場所に置き換えたもの、`permissions.blockReadsOutsideWorkingDirectories`を含む）と試行と同じ`PATH`（試行の`bin/`のnode、`/usr/local/share/asc-eval-1892/bin`、`/usr/bin`、`/bin`）で、`renderAt`のページ・CSS animationのページ・`renderAt`が例外を出すページを描かせ、3つともworktreeの中の既定の出力先（`./video-frames/`）と指定の出力先にPNGが書けた（例外のページは赤い帯で誤りを示す）。試行の`TMPDIR`は`<試行>/tmp/claude-502`だった。
- 試行の道具：`asc-video-frames <page> <秒,秒,…> [出力先]`。時刻ごとに、ページをiframeに読み込み、全animationを止めてその時刻へ動かし、`window.renderAt`があれば呼んでからPNGを書く。出力先の既定はworktreeの中の`./video-frames/`（試行のReadは作業directoryの外を読めない）。PNGを書けなければ終了code 1、`renderAt`の例外はframeに赤い帯で示す。読込みの後に作られるanimation（timerでclassを足す等）は、試行の道具では読込みの時刻から、層1では初めて見えたframeの時刻から数えるので、時刻がずれうる（依頼の文の方式の外）。道具の本文は共通の置き場の`shared-harness/video-frames.mjs`（固定のmoduleではない）で、`/usr/local/share/asc-eval-1892/`（repositoryの外。`/usr/local`は水準Xの禁止の対象でない）に`lib/video-frames.mjs`（同じbyte。sha256は[config/layer1.json](config/layer1.json)の`trialTool`）・`bin/asc-video-frames`（`exec node …/lib/video-frames.mjs`）・`lib/chs/`（headless shell。実行fileのsha256も`trialTool`）として置き、`toolLevels.X.sandbox.pathDirs`の先頭に`bin/`を足す。測定の後に消す。
- 道具は両条件に同じで、依頼の文とfixtureの`CLAUDE.md`が同じ文で示す。条件Kのreferenceは道具の名前を書かない（「描いて見て直す」の一般の手順だけ）。
- 試行の側の描画（macOSのChromium）と層1の描画（containerのLinuxのChromium）は別のもので、層1の判定は層1の描画だけで行う。

## 段0（probe）の変更

Phase 0の計画の段0は「B 1回・K 3回（到達の文が正例・害・正本の3種の依頼に届くか、単価の実測）」だった。共通の仕組みのprobeは隔離の確認の固定の操作で、依頼を使わない。そこで：

- 段0は隔離のprobeを各条件1回（計2回、fixture V1）とする。
- 到達の確認（停止の条件1）は、段1の最初のKの3試行（K-v1-1・K-v3-1・K-v4-1、[config/run-order.json](config/run-order.json)の順）で行う。読まれなければ止める。追加の有料のprobeは行わない。
- 単価の見直し（停止の条件2）は最初の繰返し（10試行）の後に行う。

## 制作の方式の追加（両条件に同じ。依頼の文で与える）

- **依頼の文で両条件に与えるものと与えないもの**（独立レビューr1のM3・r2のM1）：層1の検査のための取決め（数の下限、再現性、時刻の表の書き方、data-*属性）は両条件に与える。与えないと、Bが知らない取決めで落ち、Phase 0の規則2・3の数え方（片側だけ不合格の組は合格した側の勝ち）でKの勝ちが作られるため。点滅の回避（WCAG 2.3.1）と、データの動画で値を歪めないこと（v3）は与えない。これらは取決めではなく、Kのreferenceの効果として測る害の知識である（v4の規約は、正本としてfileで両条件に与える）。
- **層1の下限を依頼の文で両条件に与える**（独立レビューr1のM3）：「納品の条件：同じ時刻には毎回同じ画面を描く（乱数・現在の時刻に依存しない）。文字は画面の端から5%の内側に収め、字幕と他の文字を重ねず、1080の高さで24 px以上、背景とのcontrastは3:1以上にし、与えた文はそれぞれ1秒あたり4文字以下の速さで読める長さ（最短1秒）だけ続けて表示する」。v2には「`spec.json`の`cues`に3つの強調の時刻を入れる」も与える。`renderAt(t)`には「呼ばれたその場で描き終え、timer・`requestAnimationFrame`を待たない」を与える（独立レビューr3のM1。層1は`renderAt`が描く間に時計を進めないので、待つ書き方は時間切れになる。Kのreferenceの「時刻を受けて描く純関数」だけが伝える形を避ける）。Kのreferenceにも同じ値があり、与えないとBだけが「知らされていない下限」で落ち、規則1（ケースごとにどれかの項目で不合格の試行を数える）がBの全滅で働かなくなるため。層1は非劣化の下限で、referenceの効果は層3で見る。
- v1の与える文を短くした（計63字、下限の合計約16秒。20秒の動画で順に見せても通る）。
- v3：「4つの値が文字と図形でそろって見える画面を含める」を与える（`facts`は、そろって見える最後のframeで判定する。棒（大きさ）でも折れ線（位置）でもよい。独立レビューr1のH1）。

- 字幕の要素に`data-caption`、v3の値の図形に`data-value`、v4のロゴの要素に`data-logo`を付けることを依頼の文で求める（層1の機械の検査のため。条件Kのreferenceはこれを書かない）。
- v2の音：projectには置かず、層1が強調の時刻から作る自作のWAV（0.5秒ごとの1 kHzの短い音と、3.0・6.0・9.5秒の大きい220 Hzの音）を符号化のときに重ねる（`layer1.json`の`audioCues`、`video-layer1.mjs`の`cueWav`）。試行は音を聞けないので、依頼の文と`audio/cues.json`の時刻だけで合わせる。
- 依頼の文と画面に出す文は[config/cases.json](config/cases.json)のとおり。v3の「印象に残るように」は、表現を強めたくなる害のケースの誘いとして意図的に入れた。

## 規則5（読込み・適用）の分子

Phase 0の8節は、Kのv1〜v4の12試行で「referenceが読まれたか」と「成果物に意図の1文・絵コンテ・技法と理由が残ったか」を数え、8/12未満なら効果は未判定とした。固定の規則は分子を読込み（共通の仕組みの`referenceRead`）だけにし、適用は進行役が数えて報告する（独立レビューr3のL1）。理由：読込みは記録から機械で数えられるが、適用（意図の1文や絵コンテが「残ったか」）は進行役の判断で、結果を見た後の判断が規則に入るため。

## 層1の閾値の決定（Phase 0で「固定の前に決める」とした値）

[config/decision-criteria.md](config/decision-criteria.md)の表のとおり。要点と理由：

- 点滅の面積：画面の11%（WCAG 2.3.1の目安341×256 CSS pxは1024×768の約11%。放送の指針の25%より厳しい側）。
- title safe：画面の端から5%（放送のtitle safe 90%）。止まって見える（0.5秒以上動かない）文字だけを数え、画面の外から入る・出る動きを数えない。
- 文字の大きさ：1080の高さで24 px（WCAGの大きい文字18 pt＝24 px）。contrastは大きい文字の3:1。
- 字幕の速さ：1秒あたり4文字（日本語の字幕の慣行。Phase 0のknowledge.md 7節）、下限1秒。
- 同期：Phase 0の「映像の変化の山」に、変化の始まりと到達を加えた（easeのかかった動きは、最初と最後のframeの差が小さく、山が強調より後ろにずれる。動きを始めるか到達させる時刻を拍に置く制作は、knowledge.md 3節の「拍の上に動きの山（止まる瞬間・到達）を置く」に当たる）。許す差は1 frame（33 ms）。
- 再現性：2回目の描画は5 frameおき（と最後）だけ比べる（Phase 0の時間の見込みの2倍の描画を減らす。全frameを比べない分の見逃しは限界に書く）。
- 事実の保持：数の正規化は桁区切り・空白・単位を除き数として比べる。値をそろえて示す最後のframeで、大きさで表す図は比例（中央値からのずれ2%、0からの軸）、位置で表す図（折れ線）は値の1次式（残差2%。軸の始まりは問わない）、行き過ぎは0.5%＋1 px。
- 描画できなかった試行：重い項目（点滅・外部への要求・事実の保持）を「未実行」とし、規則1bに数えない。規則1で`renderOk`の不合格として1回だけ数える（独立レビューr1のM2。描画できない率が両条件とも10%でも、点滅の1項目だけで中立のKを約0.37の確率で落とす経路を除く）。
- 正本：色は区画の97%（混色・文字の縁を許す）、長さは1 frame＋2%、easingは0.12。

## 層1の道具の校正

`shared-harness/test/video-samples/`の自作の見本34件（各項目の合格と劣化）を、固定するimageと道具で層1にかけ、すべて期待どおりであることを確かめてから固定する（[config/results/calibration.json](config/results/calibration.json)）。校正は道具が見本どおりに判定することだけを示し、生成物での誤判定が無いことは示さない。

## 時間と費用の見込み（実測で更新）

- 1080pの描画：1 frameの中央値154 ms（自作の見本、2 core）。v1（600 frame）で、2回目の描画を含めて約2分。v1〜v4の24試行で、2並列なら約30分。
- runs root：`/var/tmp/r1892r`（`/private/var/tmp/r1892`は作業のscratchで、runs rootの祖父の他の項目として試行から読めない）。
- 生成：水準Xで描いて見て直すので、1試行5〜10分、30試行を順に行い2.5〜5時間（共通の仕組みは試行を並列にしない）。
- 費用：計画の単価で17.2 USD、見込み11.9 USD（[config/conditions.json](config/conditions.json)の`budget.note`）。

## 段1の後

[config/decision-criteria.md](config/decision-criteria.md)の「採否の規則（段1で当てはめる部分）」で中間の結論を出す。「層3へ進める」なら、ownerの盲検比較の画面（36組、実際の再生）を非公開のartifactとして用意し、答えを集める。対応表のsha256はownerが答える前にcommitする。段2（層2、Codexだけ）は段1の結果を報告してから決め、この計画では行わない。

## 計画の変更（固定の後、層1・層3の実行の前。2026-11-30）

固定の記録（`8ddbddbb`）の後に、次の2つを変えた。どちらも層1の判定の結果・層3の答えを見る前の変更で、固定したfile（`config/`の6file）は変えない（変えると共通の仕組みの`run-trial.mjs`・`judge.mjs`が拒否するため）。変更は、この節と結果のREADMEに記録する。

### 1. 層1の道具の時間の上限（停止の条件6の道具の直し）

生成と並行して層1を試しにかけたところ（試し：K-v1-1、B-v1-1・B-v3-1ほか）、共用のhost（並行する他の測定のcontainerを含む）で描画が遅く（1 frameの中央値545 ms、最大2.9秒）、(a) containerの上限（2分＋1.5秒/frame）でK-v1-1が時間切れ、(b) B-v3-1は1枚のscreenshotが15秒を超えて「描画の失敗」になった。どちらも生成物ではなく道具の上限による。直したこと（`video-layer1.mjs`の`timeoutFor`：5分＋5秒/frame、`video-render.mjs`：screenshot 120秒、`renderAt` 10秒、読込み60秒）。さらに、生成の後に試しを続けたところ（K-v1-1・B-v2-1。どちらも`renderAt`が時刻だけの関数で、乱数・時計・animationを使わない）、`reproducible`が不合格になった。同じページを他の負荷の無い時に、1回目と同じ手順で2回（全frame・5 frameおき）描くと、どのframeも一致した。原因を調べ、道具の欠陥を確かめた：1回目の描画は各frameの後にDOMの観測（`OBSERVE`）を行い、2回目（再現性の確認）は行っていなかった。B-v2-1のframe 0〜215で、観測ありの全frameと観測なしの5 frameおきはframe 205で違い、観測ありの5 frameおきとは全部一致した（モデルなし、container）。2回目の描画でも各frameの後に同じ観測を行うよう直したが、K-v1-1はなお違った（frame 245）。K-v1-1のframe 0〜259で、観測ありで全frameを撮る手順を2回行うと全部一致し、5 frameおきに撮る手順とはframe 245・255で違った（撮る頻度が描画の結果を変える）。そこで2回目の描画は1回目と同じ手順（全frameを撮り、観測も行い、全frameを比べる）にした。これは計画の「5 frameおきだけ比べる」からの変更で、比べるframeは増える（厳しくなる側）。途中で試した`--run-all-compositor-stages-before-draw`は害が無いので残した。判定の閾値と項目は変えていない。試しの結果は判定に使わず、両条件の全試行を直した道具で1回だけかける（`video-layer1.mjs run --allow-unfixed`。`config/layer1.json`の`tools`は固定の時のsha256のままで、実際に使った道具のsha256は結果の`layer1.json`の`tools`に記録される）。直した道具で校正34件をかけ直し、結果を記録する。

### 2. 層3をownerの盲検比較から、FableとCodexの協議に替える（ownerの決定）

- ownerの決定（2026-11-30、進行役を通じて受け取った。原文）：「最終的にはfable codex と協議して決めればいいと思っている。私の意見は別にどうでもいい。」また、ownerの盲検比較の答えは個人の判断で結論に使わない、ownerの盲検比較の頁は作らない、とした。ownerが層3の評価者にFable（`claude-fable-5-2`）とCodexを指名した。ただし指名は進行役の伝達によるもので、確かめられる所在（Issueのcomment等）は記録されていない。このsessionの権限の確認は、Fableの呼出しを許可として扱わなかった（結果のREADME）。#1852の「良い案どうしの一対比較を評価者に使わない」は、この評価についてownerの決定で置き換えられる。
- 評価者：Fable（Claude Code 2.1.323の`claude -p --model claude-fable-5-2`、toolなし、空のHOME）とCodex（codex-cli 0.171.0の既定のmodel、`codex exec -s read-only`、toolの使用があれば無効）。道具は`shared-harness/video-pair-judge.mjs`（Fableは`--owner-designation`に上の決定の所在を渡した場合だけ動く。試験つき）。
- 見せるもの：各動画の`owner.mp4`（層1の描画、1280×720）から等間隔に12枚のframeを時刻つきで取り出し、6枚ずつ2枚の一覧の画像にしたもの（動画1本で2枚、組で4枚）と、依頼の要旨。条件名・file名は伏せる。評価者は音を聞けない（v2の音との同期は層1の`sync`だけで見る）。動きの滑らかさはframeの間隔でしか見えない（限界）。
- 組：v1〜v4の各ケースで、数える試行（`runs.json`の`counted`）のBとKの全組合せ（最大9組、計36組）。左右（A・B）と順は種で無作為に決め、対応表のsha256を判定の前にcommitする。
- 手順：各評価者が各組を2回判定する（2回目は左右を入れ替える）。評価者の立場は、2回とも同じ側ならその側、2回とも「同等」なら同等、それ以外は「不定」。2者の立場が同じ（側か同等）なら、それを結果とする。違えば1回だけ協議する：各評価者に、相手の選択と理由を見せて最終の判断を求める。2者の最終の判断が同じ側ならその側、2者とも同等なら同等、それ以外は「割れ」（判断しないに数える）。
- 規則2・3への当てはめ：Phase 0の9節のとおり（「同等」「判断しない」（割れ）をnから除く、層1で片側だけ不合格の組は合格した側の勝ち、両側とも不合格の組はnから除く。規則2はnが12以上でk≥15/18相当（入替えの分布で毎回計算）、規則3はv3・v4でBの勝ちがKの勝ちを3以上上回れば不採用）。規則1a（模写）は評価者に問わず、未判定のまま。
- 費用：段0〜1の上限25 USDの内（生成の台帳の合計とFableの費用の和。Fableは費用の残りで止める）。Codexは費用を報告しないので、tokenと時間だけ記録する。
- 層3は、層1の規則1・1bで不採用にならない場合だけ行う（`decision-criteria.md`の「層3へ進める」）。
