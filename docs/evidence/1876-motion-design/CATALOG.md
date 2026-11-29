# モーション語彙カタログ案（#1876、Phase 0の下書き）

評価前の案であり、ASCの規約ではない。分類と用語は作業者の整理で、標準化された唯一の体系ではない。元の投稿の36種類の転載・復元ではない（[README.md](README.md)の5）。対象製品の既存規約・利用者の設定があれば、それを優先する。

## 1. 出典と権利の確認

2026-11-29に読取りだけを行った。取得したコードは実行していない。本記録は要約と、事実としての数値（token値）だけを引く。

| 出典 | 版・取得 | 権利 | 使った内容 |
| --- | --- | --- | --- |
| [Carbon Motion](https://carbondesignsystem.com/elements/motion/overview/) | 2026-11-29の頁 | © IBM。頁にlicenseの記載なし | productive/expressiveの区別、duration 6段（70〜700ms）、easing（standard・entrance・exit） |
| [Carbon Choreography](https://carbondesignsystem.com/elements/motion/choreography/) | 同上 | 同上 | 意味・空間の一貫性、連続性、staggerは20ms・合計500ms以内、読込みの順序 |
| [material-web](https://github.com/material-components/material-web) `tokens/versions/latest/sass/_md-sys-motion.scss` | commit `875a8b6b` | Apache-2.0 | duration（short1 50ms〜extra-long4 1000ms）、easing（standard `cubic-bezier(0.2,0,0,1)`等） |
| [WCAG 2.2 Understanding 2.2.2](https://www.w3.org/WAI/WCAG22/Understanding/pause-stop-hide.html)・[2.3.1](https://www.w3.org/WAI/WCAG22/Understanding/three-flashes-or-below-threshold.html)・[2.3.3](https://www.w3.org/WAI/WCAG22/Understanding/animation-from-interactions.html) | 2026-11-29 | W3C Document License | 基準の条件・例外・技法（[VERIFY.md](VERIFY.md)） |
| [MDN `prefers-reduced-motion`](https://developer.mozilla.org/en-US/docs/Web/CSS/@media/prefers-reduced-motion) | 同上 | 取得した本文にlicenseの記載なし（MDNの本文は一般にCC-BY-SA 2.5、未確認） | 値、OS設定との対応、拡大・pulseを溶暗へ置き換える例 |
| [web.dev: High-performance CSS animations](https://web.dev/articles/animations-guide) | 同上 | 取得した本文にlicenseの記載なし | `transform`・`opacity`の推奨、`will-change`は控えめに、DevToolsでの確認 |
| [Microsoft: Animate text or objects](https://support.microsoft.com/en-us/office/animate-text-or-objects-305a1c94-83b1-4778-8df5-fcf7a9b7b7c6) | 同上 | Microsoftの頁 | PowerPointの開始・強調・終了・軌跡、開始のきっかけ3種、継続時間・遅延・繰返し |
| Apple HIG Motion・Material 3の解説頁 | 取得できず | — | 使っていない |

## 2. 最初の判断：動かすか

動きは、次のどれかの目的を、静的な表現より確かに果たすときだけ使う。

| 目的 | 例 |
| --- | --- |
| 状態の変化を伝える | 保存中→保存済み、エラーの出現 |
| 操作への反応を返す | 押下、drag中 |
| 空間・階層の関係を示す | 一覧から詳細への移動、開閉 |
| 視線を誘導する | 新しく追加された行 |
| 順序を示す（ストーリー） | スライドの論点の段階的開示 |
| ブランドを表す | LPの主要な見せ場（expressive） |

**動かさない**のは、次のどれかに当たるとき（動かさないことも語彙の1項目として指定する）。

- 目的を説明できない、または静的な表示（色・文言・icon・位置）で同じ情報が伝わる。
- 繰り返す操作（業務画面の入力・一覧の操作）で、動きが毎回の待ちになる。Carbonは、利用者が頻繁に動きに気づくなら削る・弱めることを勧める。
- 利用者が`prefers-reduced-motion: reduce`等を設定している（非本質的な動きを止めるか置き換える）。
- 既存の製品規約が動きを定めていない・禁じている（勝手に足さない）。
- 情報の到達を遅らせる（答え・エラーの表示を、演出の終わりまで待たせる）。
- 点滅・高速の明滅を伴う（2.3.1の閾値を超え得る）。

## 3. 語彙

「指定の最小単位」（下の4）の各項目を、名称だけで済ませないこと。表の「名称だけでは足りない点」は、同じ名前で違う動きになる例である。

| 分類 | 用語（別名） | 目的 | 使う条件 | 使わない条件 | 名称だけでは足りない点 |
| --- | --- | --- | --- | --- | --- |
| 静止 | None（瞬時の切替え） | 情報の即時の到達 | 頻繁な操作、reduced motion、目的が無い | — | — |
| 登場・退場 | Fade（Dissolve） | 出現・消失を穏やかに示す | toast、tooltip、reduced motionの代替 | 位置の関係を示したいとき（Slideの方が伝わる） | 透明度の範囲、対象（要素か画面全体か） |
| 登場・退場 | Slide（Move in） | 出どころの方向を示す | drawer、sheet、通知 | 方向に意味が無いとき | 方向、移動距離、画面外からか一部だけか、opacityを併用するか |
| 登場・退場 | Scale（Zoom、Pop） | 起点からの出現 | menu、popover | 大きな拡大（前庭の不調の誘因、MDN） | 起点（transform-origin）、開始の倍率 |
| 開示 | Expand / Collapse（Accordion） | 隠れた内容の開示 | 詳細、FAQ | 高さの変化でlayoutが揺れるとき | 高さを動かすか（layoutを起こす）、clipか、周囲を押し下げるか |
| 開示 | Wipe / Mask / Clip | 情報を順に見せる | スライド、LPの見出し | 業務画面 | 方向、境界の形、読める状態になる時点 |
| 画面遷移 | Crossfade | 状態の入替え | 同じ場所の内容の更新 | 階層の移動（方向が伝わらない） | 新旧が重なる時間 |
| 画面遷移 | Shared Element（Continuity、Morph） | 前後の画面の同一物を示す | 一覧→詳細 | 前後で同一物が無い | 対応する要素の対応付け、形・大きさ・位置のどれが変わるか。Morphは形の補間を指すことも、要素の入替えを指すこともある |
| 強調 | Highlight（Flash of color） | 変化した箇所を示す | 更新された行 | 点滅の繰返し | 色・時間・回数。繰り返すなら2.2.2・2.3.1 |
| 強調 | Pulse / Shake | 注意・誤りの合図 | 入力の誤り（Shake）を補助的に | 唯一の伝達手段にすること、繰返し | 振幅、回数、止まるか。文言・aria-live等の静的な伝達を必ず併用 |
| 連続動作 | Stagger（Cascade） | 順序・まとまりを示す | 一覧の初回表示 | 要素が多く合計が長いとき | 間隔と合計（Carbonは20ms・合計500ms以内）、順序の基準（DOM順・視覚順） |
| 物理 | Spring / Inertia / Bounce | 操作への自然な応答 | drag、swipe | 業務の通知（Bounceは軽い印象を与える） | 剛性・減衰・初速。時間で指定できない（停止までの時間を測る） |
| スクロール | Scroll Reveal / Parallax | スクロールに伴う表現 | LPの見せ場 | 業務画面、reduced motion | 発火の位置、一度だけか、逆方向で戻るか。Parallaxは前庭の不調の誘因 |
| 操作反応 | Press / Hover / Focus / Drag | 操作の受付けを示す | 全媒体のUI | hoverだけに情報を置くこと | touchでの代わり、keyboard focusでも出るか |
| データ | Count Up / Chart Transition | 値・構造の変化を示す | グラフの更新 | 正確な値の読取りを遅らせるとき | 中間値を読ませるか、最終値が即時に読めるか（読み上げは最終値だけ） |
| 進行 | Progress / Skeleton / Spinner | 処理中であることを示す | 待ちが約1秒を超え得るとき | 結果の代わりにすること | 確定・不確定、失敗時の止め方 |
| スライド | 開始・強調・終了・軌跡（PowerPoint） | 発表の順序 | 発表者が進行を制御するとき | 配布資料・自動再生の資料 | きっかけ（クリック時・直前と同時・直前の後）、書出し形式で残るか |

## 4. 動きの指定の最小単位

1つの動きを、次の項目で指定する。空欄は「未指定」として残し、推測で埋めない。

| 項目 | 例 |
| --- | --- |
| 目的 | 保存の完了を伝える |
| 対象 | `.save-status` |
| きっかけ | 保存APIの成功の応答（animation完了ではなく、業務の状態の変化） |
| 開始・終了の状態 | 「保存中…」→「保存済み」 |
| 動き | Fade、opacity 0→1 |
| 方向・距離 | なし |
| 時間・遅延・easing | `motion.duration.short`・0ms・`motion.easing.enter` |
| 繰返し・停止 | 1回 |
| 中断・反転・連続入力 | 再保存で最初から。前の動きは取り消す |
| reduced motion | 瞬時の切替え（同じ文言は残る） |
| 代替表現・読み上げ | `role="status"`で文言を通知 |
| 検証 | [VERIFY.md](VERIFY.md)の状態の表の該当行 |

複数要素の順序・同期・重なり（choreography）は、各動きの開始を「直前と同時」「直前の後＋遅延」のどちらかで表し、全体の合計時間を書く。これはスライドのきっかけ3種と同じ形で、UIとスライドで書き方を揃えられる。ただし、両者を同じ契約にはしない（下の6）。

## 5. Motion Tokenの中身の案

形式・置き場・参照の向きは#1880が決める（未確定）。ここでは中身だけを示す。名前は既存の雛形（`v05/templates/specs/details/17_デザイン/00_デザイントークン.md`）の`motion.*`に合わせた仮の名前である。製品に既存のtokenがあれば、それを使い、これを足さない。

| token（仮） | 値の案 | 用途 | 参考にした値 |
| --- | --- | --- | --- |
| `motion.duration.instant` | 0ms | 瞬時の切替え、reduced motion | — |
| `motion.duration.short` | 100ms | 押下・hover・小さな色の変化 | Carbon fast-02 110ms、Material short2 100ms |
| `motion.duration.medium` | 200ms | 小さな開閉、toast、popover | Carbon moderate-01/02 150〜240ms、Material short4 200ms |
| `motion.duration.long` | 300ms | drawer・modal・画面内の大きな移動 | Carbon slow-01 400ms、Material medium2 300ms |
| `motion.duration.expressive` | 500ms | LP・スライドの見せ場だけ | Carbon・Materialのlong系 |
| `motion.stagger.step` | 20ms（合計500ms以内） | 一覧の段階的登場 | Carbon Choreography |
| `motion.easing.standard` | `cubic-bezier(0.2, 0, 0, 1)` | 画面内の移動・変形 | Material standard |
| `motion.easing.enter` | `cubic-bezier(0, 0, 0, 1)` | 登場（減速して止まる） | Material standard-decelerate。Carbon entrance productive `(0, 0, 0.38, 0.9)` |
| `motion.easing.exit` | `cubic-bezier(0.3, 0, 1, 1)` | 退場（加速して去る） | Material standard-accelerate。Carbon exit productive `(0.2, 0, 1, 0.9)` |
| `motion.distance.small` | 8px | Slideの移動距離 | 作業者の案（根拠の出典なし） |

方針：

- 時間は距離・面積に応じて伸ばし、業務画面では`long`を上限にする。`expressive`は業務画面で使わない。
- 退場は登場より短くしてよい（利用者は去るものを追わない）。この方針は作業者の推論で、出典で確かめていない。
- `prefers-reduced-motion: reduce`では、移動・拡大を伴う動きを`instant`か、短いFadeに置き換える。
- 色・余白などDesign Tokenと値を重ねない。`motion.*`は時間・緩急・距離・順序だけを持つ。

## 6. 媒体別の整理

| 観点 | LP | 業務画面 | スライド |
| --- | --- | --- | --- |
| 主な目的 | ブランド、段階的開示、視線誘導 | 状態の伝達、操作の反応、空間の関係 | 発表の順序、強調 |
| 動きの性格 | expressiveを見せ場に限る | productive。短く、目立たない | 発表者の進行に合わせる |
| 繰返しの頻度 | 低い（1回の閲覧） | 高い（毎日の操作） | 1回の発表 |
| 主なきっかけ | スクロール、初回表示 | 利用者の操作、非同期の結果 | クリック、時間 |
| 止める手段 | reduced motion。5秒を超える自動の動きには停止の操作（2.2.2） | reduced motion。業務の結果を動きの完了に依存させない | 手動の進行。自動の進行を避ける |
| 静的な代替 | 動きが無くても全内容が読める | 文言・状態の表示が残る | 印刷・PDF書出しで最終の状態が読める |
| 検証 | 実描画のフレーム列、性能（LCP・CLS・INP） | 状態の表（[VERIFY.md](VERIFY.md)）、操作の応答 | 対象形式での再生（PowerPoint等）。Webで動いたことを、PowerPointでの再生の証明にしない |
| ネイティブ（参考） | — | OSの動きを減らす設定（macOS・iOS・Windows・Android・GNOME等。MDNの対応表）。実機の確認は対象外 | — |

UIの状態遷移とスライドの演出は、同じ契約にしない。UIでは業務の状態が正本で、動きはその表示である。スライドでは演出の順序そのものが内容の一部である。
