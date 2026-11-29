# Impeccableの調査（#1874、段階0：モデルを使わない部分）

開発時の調査資料であり、配布対象に含めない。通常のASC実行時に読み込ませない。記載のcommitに対する記録で、現行仕様の正本ではない。

Issue：[#1874](https://github.com/techbeansjp-free/AGENTS.md/issues/1874)。ownerの決定（2026-11-29）に従い、公開repositoryをscratchへcloneし、**読むだけ**にした。Impeccableのコード・Hook・script・CLIは実行していない。npm installもしていない。外部への送信も無い。第三者のコードと文書はこのdirectoryに含めない（Apache-2.0の範囲で、要点の要約とpathだけを残す）。

## 結論（段階0）

**採否は未判定である。** 中心の能力（検出エンジン・Skillの手順）を、まだ実行していないためである（実行には、ownerの承認が要る）。静的に読んで分かったことは次のとおり。

1. **検出エンジンは、ASCの層1を補える見込みがある。** 62件のうち、ASCの既存の検査（axe-core・初期表示・横scroll）と重なるのは`low-contrast`の1件だけで、6件が部分的に重なる。字の大きさ・行間・余白・あふれ・覆い・本文の隠れ・scriptのerrorなど、客観的な候補が19件ある（[rules.md](rules.md)）。
2. **半数近く（25件）は、審美的な好みのルールである。** 「AIらしさ」のルール（slop、31件）の多くがこれにあたり、ASCの品質ゲートにしてはいけない（Issueの禁止事項）。
3. **Hook・Liveモード・Skill本体の取込みは、ASCの契約と衝突する。** 理由は次のとおり。そのため、取込みの候補は「隔離して必要時に実行する検出CLI」と「ASCの言葉で書き直した知識」の2つに限るのが妥当である（起票者の推奨）。
   - Hostの設定を書き換える。
   - 承認を迂回してAgentを起動する。
   - telemetryを切っても外部と通信する。
4. **英語・ライトモード・1幅が前提である。** 文章のルールは英語だけで、ブラウザーの検査はライトモードと1幅に固定されている。日本語の業務画面とダークモードは、範囲の外か未確認である。

## 固定した対象

| 対象 | 値 |
| --- | --- |
| ASC | `techbeansjp-free/AGENTS.md` main `853aa8ea3e7b45f44e555df830e5fb64c419f1bf`（最新tag v0.5.139、`package.json` 0.5.0） |
| Impeccable | `pbakaus/impeccable` `89dd7ea1627fa5a68fc528212293fa9e46ee8972`（2026-11-28T22:40:45+01:00、PR #1682のmerge）。tagは`skill-v4.12.0`・`cli-v4.12.0`・`engine-v0.1.32`。`package.json` 4.12.0、`ENGINE_VERSION` 0.1.32、追跡file 5,036件 |
| 調査の環境 | macOS 26.7.3（x86_64）、Node v20.12.2、Host Claude Code（本調査はモデルの評価をしていない） |
| 取得 | `git clone`（hook無効）だけ。scratchに置き、commitしない |

**主張の区別**：

| 区分 | 内容 |
| --- | --- |
| READMEの主張 | 62件の決定論的なルール、LLMもAPI keyも不要 |
| 実装 | 62件の登録をcodeで確認した |
| 作者の作例 | repositoryの`PRODUCT.md`・`DESIGN.md`・`tests/fixtures` |
| 独立した実証 | 見つけていない。本調査でも未実施 |

## 能力と責務の比較

ASCの欄は、現行の配布Skillと評価記録による。Impeccableの欄は、`skill/SKILL.src.md`（93行・13.7KB）と`skill/reference/*.md`（約50件、計約0.5MB）による。

| 能力（Issueの候補） | Impeccable | ASCの現状 | 重複・不足 | 責務の衝突・扱いの案 |
| --- | --- | --- | --- | --- |
| init | 面談して`PRODUCT.md`（利用者・目的・位置付け・制約・ブランド・a11y）を書く。審美を聞かない | 無い。#1867でペルソナ調査の工程を作成中 | 不足。#1867と重なる | #1867の成果を待つ。PRODUCT.mdの書式そのものは取り込まない |
| shape | 実装の前のUXの要旨（コードを書かない） | `engineering-judgment`（設計案の比較）が近いが、UIに特化していない | 一部不足 | #1867の「デザインの判断を要求に結び付ける」と同じ責務。二重にしない |
| layout・typeset・colorize | 余白・型・色の手順（playbook、各4〜7KB） | 無い（#1804・#1815で類似の知識の取込みは効果なし） | 不足。ただし過去2回は効果を示せなかった | 知識の追加（条件K）として、読まれるかから測る |
| critique | LLMの講評とNielsenの10項目の0〜4点（/40）、ペルソナ5種。検出器の結果を後から合わせる | 独立レビュー（`review-and-remediation`）。デザインの点は#1835で不採用 | 重複。点数化は#1835・#1852と衝突 | 点数は取り込まない。「講評の後で検出結果を見る（検出器に引きずられない）」順序だけを候補にする |
| audit | a11y・性能・テーマ・responsive・実装の5軸（/20）と検出器 | axe（評価のharness）、`user-journey-acceptance`（実操作） | 重複。点数は不要 | 検出器の結果だけを層1の材料にする |
| adapt | 端末・画面の大きさへの適応 | `user-journey-acceptance`で幅を指定して実操作 | 一部重複 | 知識の候補（狭幅・タブレット） |
| harden | 境界条件・異常状態・多言語（CJKは「試す」とだけ書く） | `implementation.md`・`journeys.md`がloading・empty・失敗・回復を扱う | 重複が大きい | 取り込まない見込み |
| distill | 装飾・認知負荷を減らす | 無い | 不足 | 知識の候補。ただし審美の判断を含む |
| optimize | 表示・描画の性能 | `verification-optimization`はCIの性能で、画面の性能ではない | 不足 | 範囲の外の見込み（Issueの得たい結果との関係が薄い） |
| document・extract | 書式つきのDESIGN.md（Google Stitchの形式のYAML token）を書き、共通部品にまとめる | `contract-enforcement`が規約の機械検査を扱う（token検査器は無い） | 一部不足 | DESIGN.mdの形式を強制しない。プロジェクトの既存の規約を優先する |
| 検出エンジン | Rustの単一binary。source・静的HTML・ブラウザーの3エンジン。JSON・SARIF・GitHub注記 | 評価のharnessにaxe-core・Playwright・初期表示・横scroll。配布物には無い | 補える（rules.mdの客19件） | 外部CLIとして隔離して必要時に実行し、採否はASCが行う（条件D） |
| live・generate | 開発serverに重ねて変種を生成し、sourceへ書き戻す | 無い | — | **対象外**（Issue）。権限の迂回がある（下） |
| Hook | SessionStart・PostToolUse（Edit/Write）・Stopで検出器を実行 | ASCのhookはASCの規約の強制だけ | — | 取り込まない（下の反例1・3） |

**運用のモード**：Impeccableは、画面を読む（read）・説得する（persuade）・操作する（operate）の3つを分ける（`skill/reference/mode-*.md`）。「業務画面はsystem fontと高密度を許す」という区別は、ASCのケースにある「LP・業務画面・既存デザインシステム」の適用条件の区別と対応する。知識の候補の中では、最も具体的である。

## 供給網・権限（静的に読んだ結果）

区分：**実装**＝codeで確認、**資料**＝資料の記述だけ。

| 項目 | 結果 | 区分 |
| --- | --- | --- |
| LICENSE | Apache-2.0。NOTICE.mdに3件：`skill/reference/ios.md`・`android.md`はehmo/platform-design-skills（MIT）から要約したもの（MITの全文は同梱していない）。拡張機能の書体はOFL 1.1。`extension/walks/consent-rules.js`はDuckDuckGo autoconsent（MPL-2.0、橋渡しのcodeを含めてそのfile全体）。`skill/scripts/modern-screenshot.umd.js`はvendoredだが、NOTICEに無い（licenseのheaderは未確認） | 実装 |
| engineの取得 | launcher（`skill/scripts/impeccable`）は、次の順にbinaryを探す。①`$IMPECCABLE_BIN`、②同梱のbinary、③`~/.impeccable/bin/impeccable`、④版ごとのcache、⑤PATH、⑥GitHub releaseからのdownload。⑥だけが、同梱の`engine-checksums.txt`（SHA-256）と照合する。不一致や記録の無い時は失敗する（exit 127）。①②③⑤はhashを見ない。署名は無い | 実装 |
| 版の固定 | engineは`skill/scripts/VERSION`（0.1.32）で固定し、自動更新しない。Skillの束（`crates/skills`）は、Ed25519の署名を検証する。ただし、更新はserverのredirectが指す版を取り、版を指定するflagは見つけなかった | 実装 |
| 更新の確認 | `https://impeccable.style/api/version`へのGET。`DO_NOT_TRACK`では止まらない。`IMPECCABLE_NO_UPDATE_CHECK`、または`updateCheck: false`で止まる | 実装 |
| 外部通信 | ①新規デザインの方向の一覧`impeccable.style/api/roll`（telemetryを切っても送る。headerが`telemetry: off`になるだけ）。②選択の記録`/api/chosen`（telemetryを切れば送らない）。③カードの画像。④Google Fonts。⑤`generate-image`がOpenAI APIを使う（Hostに画像のtoolが無い時）。⑥login後のaccount（`api.impeccable.style`。uploadは既定でoff）。`seed_text.rs`と`live.md`は、通信できない時にsandboxの外で再実行するよう、Agentに促す | 実装 |
| Hook | `.claude/settings.json`・`plugin/hooks/hooks.json`が、SessionStart（5秒）・PostToolUse `Edit|Write`（5秒）・Stop（30秒）で`impeccable hook`を実行する。Claude Codeには常にexit 0と`additionalContext`を返す（妨げない）。Codex・Gemini等のStopでは`decision: block`を返す。導入すると`.claude/settings.local.json`等を書く。user範囲では`~/.claude/settings.json`・`~/.codex/hooks.json`等を書く。`impeccable agents`は、Cursorの`permissions.allow`にMCPを足し、Codexのtool承認のmodeを書く | 実装 |
| 失敗時 | launcherが無い・offlineの時、hookは何もせず通る（fail open）。検出CLIの`--json`は、失敗の時も`[]`を出す（rules.md） | 実装 |
| Liveモードの権限の迂回 | Apply（`crates/live/src/copy_edit_agent.rs`）は、chatがpollしていなければ次を起動する。環境変数は全て引き継ぐ。既定は`IMPECCABLE_LIVE_COPY_AGENT=auto`。<br>・`codex exec --dangerously-bypass-approvals-and-sandbox`（1524行）<br>・`claude --print --permission-mode bypassPermissions`（1552行） | 実装（READMEにも記述あり） |
| 利用者のscriptの実行 | Liveは`package.json`の`impeccable:manual-edit-validate`を`sh -c`で実行する。`node --check`・`node -e`も実行する | 実装 |
| local server | `127.0.0.1`だけで待ち受け、乱数のtokenを要する。ただし、`/source`はtokenがあればproject内の任意のfile（`.env`を含む）を返す。Host headerは検査しない | 実装 |
| MCP | `impeccable mcp`は`api.impeccable.style/mcp`へ中継する。`artifact.asset`は、指定のfileを最大50MBまでuploadする | 実装 |
| scratchのcloneのhook | clone先の`.claude/settings.json`はhookを持つ。ただし、scratchはこのsessionのprojectではないので読み込まれない。また、guard（`[ ! -f launcher ] ||`）があり、launcherが無いので何もしない。本調査では、clone先でHostを起動していない | 実装 |

**ASCの権限の境界を迂回する経路**：あるのは、Live・Hookの導入・`impeccable agents`・MCPのuploadである。検出CLI（`detect`）だけを、network無しのcontainerで、読取り専用で動かせば、これらの経路を通らない見込みがある（未実測）。`detect`のコードで、外部へ通信するものは見つけていない。ただし、ブラウザーのエンジンはChromeでページを開くので、ページ自身の外部への要求は遮断が要る（#1807のproxyと同じ扱い）。

## ASCの既存の検査との重なり

| 既存の検査 | 置き場所 | Impeccableとの関係 |
| --- | --- | --- |
| axe-core 4.10.2（WCAG 2.1 A/AA、serious・critical、両幅） | #1807 `harness/render.mjs`、#1835・#1852で再利用 | `low-contrast`と重複する（閾値は同じ4.5・3.0。Impeccableは助言の帯と画像の上の標本を持つ）。`skipped-heading`はaxeの`heading-order`に近いが、ASCはbest-practiceのtagを走らせていない |
| Playwright（playwright-core 1.49.1、公式image、digest固定） | #1807・#1835のharness、`test/fixtures/*/browser.mjs`、`scripts/run-consumer-journey.mjs` | 描画の基盤。Impeccableは自前のCDPのdriverを持つ。Playwrightで開いたChromeに`--cdp`で接続できるが、未確認 |
| 初期表示の必須項目 | #1815 `harness/first-view.mjs` | `content-hidden-at-rest`・`first-viewport-column-overflow`と一部重なる。必須項目は依頼から決まるので、Impeccableでは代わりにならない |
| 横scroll | #1807 `render.mjs` | `text-overflow`は要素ごとで、より細かい |
| Stylelint | 使っていない | 重複なし |
| design token検査 | `contract-enforcement/references/counterexamples.md`の観点の案内だけ | `design-system-*`はDESIGN.mdのYAMLを要る。プロジェクトの既存のtoken（CSS変数・Tailwind等）を直接は検査しない |

全て評価のharnessの中にあり、配布のSkill・CLIには無い。そのため、「ASCに取り込む」は、次の2つのどちらかになる。

- (a) 評価の層1の道具に足す。
- (b) `user-journey-acceptance`・`review-and-remediation`の案内に、「必要時に外部の検出CLIを隔離して使える」と書く。

## 設計思想との照合（反例）

| # | 観点 | 衝突する具体的な反例 | 候補（隔離CLI＋書き直した知識）で対応できるか |
| --- | --- | --- | --- |
| 1 | 品質と速度 | Hookは、UIのfileの編集ごとに検出器を走らせる（PostToolUse、5秒）。さらにStopで全ルールを走らせる（30秒）。同じ画面を何度も検査し、Issueの「編集のたびの全画面の検査」に当たる | 対応できる。Hookを使わず、UIの変更の提出前に1回、変更した画面だけを走らせる |
| 2 | 必要時のみSkill | SKILLの準備の手順は、どのcommandでも毎回`impeccable context`を実行する。SessionStartのhookは、UIを変えないsessionでも動く | 対応できる。Skill本体を登録しない。知識はreferenceに置き、UIの変更の時だけ読む |
| 3 | HostとASCの責務分離 | 導入すると`.claude/settings.local.json`・`~/.claude/settings.json`を書く。Liveは`bypassPermissions`でAgentを起動する。`impeccable agents`はtool承認の設定を書き換える | CLIだけなら対応できる。Live・Hook・agents・MCPは使わない |
| 4 | DDDの責務境界 | critiqueは、LLMの講評・検出結果・Nielsenの点を1つの報告と点にまとめる。#1835の「層を1つの点にまとめない」と衝突する | 対応できる。検出結果は層1の材料として別に記録し、点を使わない |
| 5 | UNIX（小さな機能の組合せ） | `detect`は独立したCLIで、JSON・SARIF・exit codeを持ち、整合する。ただし、失敗の時も`--json`が`[]`を出す。JSONだけを読むと「検査失敗」を「指摘なし」と誤る | 条件付き。exit codeとSARIFの`executionSuccessful`を必ず見る。`[]`かつexit 0の時だけを「指摘なし」とする |
| 6 | SOLID（変更容易性） | 閾値（12px・1.3倍・80字等）はbinaryに組み込まれていて、変えられない。ASCの事情（日本語の行長等）に合わせるにはforkが要る | 一部。ルールを止める（ignore）ことはできるが、閾値は変えられない。合わないルールは「強制対象外」にする |
| 7 | 独立レビュー・実操作の維持 | 検出の「指摘0」を合格と扱うと、要求の適合・操作の確認を省く理由になる。critiqueの説明も、検出器との合意を根拠にする | 対応できる。検出結果は指摘の候補にとどめ、合格の証明にしない（品質契約どおり） |
| 8 | プロジェクト固有の契約の優先 | `overused-font`は、ブランドの書体Inter・Arialを既定で指摘する。`craft-floor.md`は、eyebrow・kickerを「どの要旨でも取り戻せない」禁止とする。日本語の業務画面で、プロジェクトの規約と衝突する | 一部。好の25件はASCで強制しない。例外の設定はImpeccableの書式（`.impeccable/config.json`）になり、プロジェクトに新しいfileを増やす |
| 9 | Evidenceと対象実体の一致 | ブラウザーは1280×800・lightの1状態だけを見る。静的エンジンは、全ての`@media`を重ねる。そのため、ダークモードやprintの規則の指摘が、実際の表示に無いのに出得る。幅・色の状態を記録しないと、Evidenceが対象の状態と一致しない | 対応できる。幅・color scheme・engineの版・対象commitを結果に記録する。静的エンジンの指摘は、描画で確かめるまで未確認とする |
| 10 | 重複したゲートの抑制 | `low-contrast`とaxeの`color-contrast`が、同じ性質を検査する。Impeccableは4.2〜4.5の助言の帯を持つので、2つの判定が食い違い得る | 対応できる。コントラストはaxeを正とし、Impeccableは画像・グラデーションの上の文字だけを補助にする |
| 11 | 指摘の隠蔽 | 例外の書式に抜け道がある。`impeccable-disable: 理由`は全ルールを止める。directiveは注釈でなくても当たる。綴りを誤ったIDは報告されない | 条件付き。例外の差分を独立レビューの対象にする。`--no-config --no-inline-ignores`の実行と照合する |

## 段階0で行っていないこと

| 項目 | 理由 | 必要なもの |
| --- | --- | --- |
| 検出ルールの精度（正例・負例・境界、意図的な装飾、LP・業務・ダッシュボード・既存DS、日本語、狭幅、ダークモード） | エンジンの実行が要る | ownerの承認（第三者のbinaryを隔離して実行すること） |
| network制限下の挙動、外部への送信が無いことの実測 | 実行が要る | 同上 |
| 異常終了・timeout・不正な出力の再現 | 実行が要る | 同上 |
| 4条件の比較（知識・検出の効果） | 有料の生成と評価が要る | ownerの承認（費用の上限） |
| #1867との統合の評価 | #1867の成果と採否が未確定 | #1867の完了 |

評価計画の下書きは[EVAL_PLAN_DRAFT.md](EVAL_PLAN_DRAFT.md)にある。固定はしていない（ownerの回答の後に固定する）。

## ownerが決めること（推奨つき）

| # | 未決事項 | 推奨 | 決まるまで行わないこと |
| --- | --- | --- | --- |
| 1 | 第三者のengineのbinaryを実行してよいか | 承認する。ただし範囲を限る：GitHub releaseの`engine-v0.1.32`の自分の環境用の1つを、`engine-checksums.txt`のSHA-256と照合して取得する。container（`--network none`、read-only root、`--cap-drop ALL`、#1807と同じ条件）の中で、`detect`だけを実行する。launcher・npm・Hook・Live・login・MCPは使わない | 段階1（精度の測定） |
| 2 | 段階1の範囲 | 無料（モデルを呼ばない）で次を行う。<br>・#1804の生成物36画面と、#1835の劣化版に`detect`をかけ、指摘を正例・負例に照らす。<br>・意図的な装飾・日本語・狭幅・ダークモードの合成fixtureも少数作る。<br>正誤のラベルは、事前に固定した規則で作業者が付ける。審美の25件は精度の対象から外す | 段階1 |
| 3 | 有料の4条件比較を行うか | 段階1の結果で決める。客の19件で、既存の検査に無い真の指摘が出ない場合は、比較をせず「既存で十分」として終える | 有料の実行 |
| 4 | 有料の比較の費用の上限 | 30 USD（見込みは下のとおり約20〜26 USD） | 有料の実行 |
| 5 | 知識の取込みの形 | Impeccableの文書を移さず、ASCの言葉で書き直す。対象はread・persuade・operateのモードの区別だけ。置き場所は既存のreferenceか#1867のSkill。#1867の採否を待つ | 条件Kの作成 |
| 6 | 品質ゲートへの適用範囲 | 当面は加えない。段階1で精度が確かめられた客の規則だけを、指摘の候補とする。規の4件は、プロジェクトがDESIGN.mdのYAMLを採用している場合だけ候補にする | ゲートへの追加 |
| 7 | 外部通信・配布・リリース | Impeccableを同梱・登録・案内しない（#1815の決定と同じ）。外部への通信は、段階1の取得（GitHub releaseからの受信だけ）に限る | 配布・リリース |

## 費用の見込み（有料の4条件比較）

実績から見積もった。

- **生成**：#1804では48回で8.06 USD（1回約0.17 USD）。条件Dは検出と是正の1往復を足すので、1.5〜2倍とみる。4条件×3ケース×3試行＝36回で、約7〜11 USD。
- **層2（P）**：明らかな欠陥の確認に限る。Aと他の3条件の組をケースごとに3組とり、27組×2回×0.23 USD（#1852の1回の実績）で、約12 USD（Fable）。Codexは費用の報告が無いため、tokenと時間を別枠で記録する。
- **試行と予備**：1〜3 USD。

合計は約20〜26 USDになる。他に、独立レビュー1回あたり約2 USD、ownerの盲検の比較が27〜36組かかる。

段階1は、有料の呼出しが0 USDで、時間だけがかかる。描画は#1835の実績で36画面14分。
