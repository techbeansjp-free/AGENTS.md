# 計画のレビュー3回目（最後）の是正

レビュー：[r3.md](r3.md)（`host-session claude`、opus、対象HEAD `f9caf2e0`。結論「条件付きで固定してよい」、High 0、固定の前に直すMedium 3、Low 8）。計画のレビューは3回までなので、この是正の後に再レビューは行わず、固定する。是正は校正の見本と試験で確かめた。

| 指摘 | 是正 |
| --- | --- |
| A1 `tspan`で強調した語が門から外れる | `svg-render.mjs`は`text`の中の文字の節ごと（文書の順）に測る（大きさと色は節を持つ要素から、箱は節の範囲から）。g1は、条件を満たす文字の節を連ねたものが依頼の文字を含めば合格、全部の節を連ねたものが含むのに条件を満たす節では含まなければ不合格。見本（強調した語を`tspan`にした図：合格、強調した語だけ11px：不合格）を足した |
| A2 `<g aria-hidden>`の中の依頼の文字 | g1（`textScope: required`）では`aria-hidden`の中の文字の節も数える。見本（題名と会期を`<g aria-hidden>`に入れた図：12pxは不合格、通常の大きさは合格）を足した |
| A3 撮影の`animations: 'disabled'` | 層1の撮影から外した。SMILは時刻0で止め、CSS・Web Animationsは取り消して（animationの無い静止の様式で）撮り、文字も同じ状態で測る。CSSのanimationを時刻0で止めるだけでは、containerで描き直しの画素が一致しなかった（見本で確かめた）ため、取り消す形にした。見本（CSSの無限のanimationと、文字の有限の`opacity`のanimation：合格）を足した |
| B1 注の節の番号 | `tools/eval.mjs`・`conditions.json`・`cases.json`・`layers/*.json`の注を`decision-criteria.md`の節の名前に直した |
| B2 影を消した地で測る | 限界として残す（両条件で同じ。g1の依頼の文字は多くが大きい文字で閾値3） |
| B3 図形の下に隠れた単色の文字 | 限界として残す（見逃しの方向。両条件で同じ） |
| B4 `screens`が1枚の失敗で止まる | 撮れないsheetは除いて`calibration-manifest.json`の`missingScreens`に記録し、#1835の道具は`--allow-missing`で動かす（その組はnから除く） |
| B5 g4の依頼文 | `EVAL_PLAN.md`の2節の文を「g1〜g3の依頼文でSVGと指定する。g4は既存のSVGのsetに`.svg`の名前で足す依頼」に直した |
| B6 tokensの大文字・小文字 | 限界として残す（正本に厳しい方向、両条件で同じ） |
| B7 偶然の許す数 | 限界として残す（寛い方向、両条件で同じ） |
| B8 共通の部品の変更 | `shared-harness/README.md`の#1891の節に、測定の間`svg-*`を変えないことを書いた |
