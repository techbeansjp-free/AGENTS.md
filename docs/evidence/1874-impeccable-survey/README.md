<!-- evidence-summary: Impeccableの静的調査（段階0）。採否は未判定。検出ルール62件の一覧・供給網と権限・評価計画の下書き -->
# Impeccableの調査（#1874、段階0：モデルを使わない部分）

開発時の調査資料であり、配布対象に含めない。通常のASC実行時に読み込ませない。記載のcommitに対する記録で、現行仕様の正本ではない。

Issue：[#1874](https://github.com/techbeansjp-free/AGENTS.md/issues/1874)。ownerの[決定](https://github.com/techbeansjp-free/AGENTS.md/issues/1874#issuecomment-7250033369)（2026-11-29）に従い、公開repositoryをscratchへcloneし、**読むだけ**にした。Impeccableのコード・Hook・script・CLIは実行していない。npm installもしていない。外部への送信も無い。第三者のコードと文書はこのdirectoryに含めない（Apache-2.0の範囲で、要点の要約とpathだけを残す）。

## 結論（段階0）

（2026-11-29追記）段階1の結果は[../1874-impeccable-stage1/README.md](../1874-impeccable-stage1/README.md)にある（`cramped-padding`の閾値をownerが読み方Bと決め、判定は「段階2へ進む」）。

**採否は未判定である。** 中心の能力（検出エンジン・Skillの手順）を、まだ実行していないためである。ownerは、検出エンジンを隔離して動かす段階1を承認した（下の「ownerの決定」）。静的に読んで分かったことは次のとおり。

1. **検出エンジンは、ASCの層1を補える見込みがある。** 62件のうち、ASCの既存の検査（axe-core・初期表示・横scroll・pageエラーの記録）と重なるのは`low-contrast`の1件だけで、6件が部分的に重なる。客観的な候補（分類案の「客」）は19件ある。このうち、既存の検査と重ならないのは13件（字の大きさ・行間・余白・覆い・字間等）で、残りの6件は重複1件（`low-contrast`）と部分的な重なり5件（`script-error`・`content-hidden-at-rest`・`first-viewport-column-overflow`・`skipped-heading`・`text-overflow`）である（[rules.md](rules.md)）。
2. **半数近く（25件）は、審美的な好みのルールである。** 「AIらしさ」のルール（slop、31件）の多くがこれにあたり、ASCの品質ゲートにしてはいけない（Issueの禁止事項）。
3. **Hook・Liveモード・Skill本体の取込みは、ASCの契約と衝突する。** 理由は次のとおり。そのため、取込みの候補は「隔離して必要時に実行する検出CLI」と「ASCの言葉で書き直した知識」の2つに限るのが妥当である（起票者の推奨）。
   - Hostの設定を書き換える。
   - 承認を迂回してAgentを起動する。
   - telemetryを切っても外部と通信する。
4. **英語・ライトモード・1幅が前提である。** 文章のルールは英語だけである。ブラウザーの検査は、ライトモードに固定され、幅は既定で1幅（1280×800、`--viewport`で変えられるが、複数の幅は自動では回さない）である。日本語の業務画面とダークモードは、範囲の外か未確認である。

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
| 実装 | 62件の登録をcodeで確認した（`crates/foundation/src/registry.rs`。行は[rules.md](rules.md)） |
| 作者の作例 | repositoryの`PRODUCT.md`・`DESIGN.md`・`tests/fixtures` |
| 独立した実証 | 見つけていない。本調査でも未実施 |

この文書で「実装」と区分した記述には、commit `89dd7ea1`に対する`file:line`を付けた（pathはrepositoryの根から）。codeから導いたが行で直接は示せない記述は「推定」と書いた。

## 能力と責務の比較

ASCの欄は、現行の配布Skillと評価記録による。Impeccableの欄は、`skill/SKILL.src.md`（93行・13.7KB）と`skill/reference/*.md`（約50件、計約0.5MB）による。

| 能力（Issueの候補） | Impeccable | ASCの現状 | 重複・不足 | 責務の衝突・扱いの案 |
| --- | --- | --- | --- | --- |
| init | 面談して`PRODUCT.md`（利用者・目的・位置付け・制約・ブランド・a11y）を書く。審美を聞かない | 無い。ペルソナ調査の工程は[#1867](https://github.com/techbeansjp-free/AGENTS.md/issues/1867)で扱う（記載時点の2026-11-29では未完了） | 不足。#1867と重なる | #1867の成果を待つ。PRODUCT.mdの書式そのものは取り込まない |
| shape | 実装の前のUXの要旨（コードを書かない） | `engineering-judgment`（設計案の比較）が近いが、UIに特化していない | 一部不足 | #1867の「デザインの判断を要求に結び付ける」と同じ責務。二重にしない |
| layout・typeset・colorize | 余白・型・色の手順（playbook、各4〜7KB） | 無い（#1804・#1815で類似の知識の取込みは効果なし） | 不足。ただし過去2回は効果を示せなかった | 知識の追加（条件K）として、読まれるかから測る |
| critique | LLMの講評とNielsenの10項目の0〜4点（/40）、ペルソナ5種。検出器の結果を後から合わせる | 独立レビュー（`review-and-remediation`）。デザインの点は#1835で不採用 | 重複。点数化は#1835・#1852と衝突 | 点数は取り込まない。「講評の後で検出結果を見る（検出器に引きずられない）」順序だけを候補にする |
| audit | a11y・性能・テーマ・responsive・実装の5軸（/20）と検出器 | axe（評価のharness）、`user-journey-acceptance`（実操作） | 重複。点数は不要 | 検出器の結果だけを層1の材料にする |
| adapt | 端末・画面の大きさへの適応 | `user-journey-acceptance`で幅を指定して実操作 | 一部重複 | 知識の候補（狭幅・タブレット） |
| harden | 境界条件・異常状態・多言語（CJKは「試す」とだけ書く） | `implementation.md`・`journeys.md`がloading・empty・失敗・回復を扱う | 重複が大きい | 取り込まない見込み |
| distill | 装飾・認知負荷を減らす | 無い | 不足 | 知識の候補。ただし審美の判断を含む |
| optimize | 表示・描画の性能 | `verification-optimization`はCIの性能で、画面の性能ではない | 不足 | 範囲の外の見込み（Issueの得たい結果との関係が薄い） |
| document・extract | 書式つきのDESIGN.md（Google Stitchの形式のYAML token）を書き、共通部品にまとめる | `contract-enforcement`が規約の機械検査を扱う（token検査器は無い） | 一部不足 | DESIGN.mdの形式を強制しない。プロジェクトの既存の規約を優先する |
| 検出エンジン | Rustの単一binary。source・静的HTML・ブラウザーの3エンジン。JSON・SARIF・GitHub注記 | 評価のharnessにaxe-core・Playwright・初期表示・横scroll。配布物には無い | 補える（rules.mdの客19件。既存と重ならないのは13件） | 外部CLIとして隔離して必要時に実行し、採否はASCが行う（条件D） |
| live・generate | 開発serverに重ねて変種を生成し、sourceへ書き戻す | 無い | — | **対象外**（Issue）。権限の迂回がある（下） |
| Hook | SessionStart・PostToolUse（Edit/Write）・Stopで検出器を実行 | ASCのhookはASCの規約の強制だけ | — | 取り込まない（下の反例1・3） |

**運用のモード**：Impeccableは、画面を読む（read）・説得する（persuade）・操作する（operate）の3つを分ける（`skill/reference/mode-*.md`）。「業務画面はsystem fontと高密度を許す」という区別は、ASCのケースにある「LP・業務画面・既存デザインシステム」の適用条件の区別と対応する。知識の候補の中では、最も具体的である。

## 供給網・権限（静的に読んだ結果）

区分：**実装**＝codeで確認（`file:line`を付けた）、**推定**＝codeから導いたが、行で直接は示せないもの、**資料**＝資料の記述だけ。

| 項目 | 結果 | 区分 |
| --- | --- | --- |
| LICENSE | Apache-2.0。NOTICE.mdに3件（`NOTICE.md:7-10`・`:19-24`・`:29-32`）：`skill/reference/ios.md`・`android.md`はehmo/platform-design-skills（MIT）から要約したもの（MITの全文は同梱していない）。拡張機能の書体はOFL 1.1。`extension/walks/consent-rules.js`はDuckDuckGo autoconsent（MPL-2.0、橋渡しのcodeを含めてそのfile全体）。`skill/scripts/modern-screenshot.umd.js`はvendoredだが、NOTICEに無い（先頭はminifyされたcodeで、licenseのheaderは見当たらない。file全体は読んでいない） | 実装 |
| engineの取得 | launcher（`skill/scripts/impeccable`）は、次の順にbinaryを探す。①`$IMPECCABLE_BIN`（`:113-115`、検査なし）、②同梱のbinary（`:144-149`、版の応答だけを見る）、③`~/.impeccable/bin/impeccable`（`:154-157`、応答だけ）、④版ごとのcache（`:163-178`）、⑤PATH（`:179-181`、応答だけ）、⑥GitHub releaseからのdownload（`:252-320`）。④と⑥だけが、同梱の`engine-checksums.txt`（SHA-256）と照合する（④は`:172-177`、⑥は`:257-259`・`:293-304`）。記録の無い時や不一致の時は失敗する（exit 127）。署名は無い | 実装 |
| 版の固定 | engineは`skill/scripts/VERSION`（0.1.32、`skill/scripts/impeccable:139`で読む）で固定し、自動更新しない。Skillの束（`crates/skills`）は、Ed25519の署名を検証する（`crates/skills/src/lib.rs:22`、`crates/skills/src/bundle_signature.rs:60-91`）。束の取得は「版つきのGitHub releaseへのredirect」を要求する（`bundle_signature.rs:30`）。版を指定するflagは、`crates/skills`の中で見つけなかった（無いことの確認ではない） | 実装（flagの不在は推定） |
| 更新の確認 | `https://impeccable.style/api/version`へのGET（`crates/context/src/context_cli.rs:764-781`）。`IMPECCABLE_NO_UPDATE_CHECK`（`:805`）、または`.impeccable/config.json`の`updateCheck: false`（`:791-801`）で止まる。`compute_update_directive`（`:804-840`）は`DO_NOT_TRACK`を見ないので、`DO_NOT_TRACK`では止まらない | 実装 |
| 外部通信 | ①新規デザインの方向の一覧`impeccable.style/api/roll`（`crates/context/src/concept_seed.rs:156-167`、既定のbaseは`crates/context/src/telemetry.rs:43-46`）。telemetryを切っても送り、headerが`off`になるだけ（`concept_seed.rs:162-166`、`telemetry.rs:734`）。②選択の記録`/api/chosen`（telemetryを切れば送らない、`concept_seed.rs:206-209`）。③カードの画像（`concept_seed.rs:127-129`）。④Google Fonts（`crates/context/src/font_fetch.rs:12`）。⑤`generate-image`がOpenAI APIを使う（`crates/context/src/generate_image.rs:325-331`・`:386-387`。Hostに画像のtoolが無い時）。⑥login後のaccount（`crates/account/src/config.rs:8`。uploadは既定でoff、`crates/account/src/uploads.rs:1-4`）。`seed_text.rs:35`（`crates/context/src/`）と`skill/reference/live.md:10`は、通信できない時にsandboxの外（権限を上げたcommand）で再実行するよう、Agentに促す | 実装 |
| Hook | `.claude/settings.json:4-40`・`plugin/hooks/hooks.json:3-49`が、SessionStart（5秒）・PostToolUse `Edit\|Write`（5秒）・Stop（30秒）で`impeccable hook`を実行する。`impeccable hook`は常にexit 0を返す（`crates/hook/src/hook.rs:3`・`:1157-1158`）。Claude Codeには`hookSpecificOutput.additionalContext`を返す（`crates/hook/src/hook_lib.rs:1910-1917`）。Codex・Gemini等のStopでは`decision: block`等を返す（`:1893-1908`）。導入すると、projectでは`.claude/settings.local.json`に書く（`crates/skills/src/hook_manifest.rs:40`）。user範囲では`~/.claude/settings.json`・`~/.codex/hooks.json`等に書く（`:85-97`）。`impeccable agents`は、Cursorの`permissions.allow`にMCPを足し（`crates/agents/src/render.rs:943-961`）、Codexの`default_tools_approval_mode`を書く（`render.rs:608-615`、`crates/agents/src/lib.rs:59`） | 実装 |
| 失敗時 | launcherが無い時、hookのcommandはguard（`[ ! -f launcher ] \|\|`、`.claude/settings.json:9`等）で何もせず通る。offlineでengineが無い時、launcherはexit 127で終わる（`skill/scripts/impeccable:252-279`）。Claude Codeが127を「妨げない失敗」として扱い、作業が進むことは、Hostの仕様からの推定である（fail open）。検出CLIの`--json`は、指摘が無ければ、検査に失敗しても`[]`を出す（rules.mdの「結果の扱い」） | 実装（Claude Codeの扱いは推定） |
| Liveモードの権限の迂回 | Apply（`crates/live/src/copy_edit_agent.rs`）は、chatがpollしていれば、chatに渡す（`crates/live/src/live_server.rs:2500`）。pollしていなければ、既定の`IMPECCABLE_LIVE_COPY_AGENT=auto`（`copy_edit_agent.rs:1277-1283`）で、認証済みのcodex、次にclaudeを選び（`:1311-1320`）、次を起動する。環境変数は全て引き継ぐ（`:1586-1590`は`env_clear`の後に、受け取った環境を全て渡す。受け取る環境がserverのprocessの環境（`live_server.rs:103`・`:445`の`io.env`）であることは推定）。<br>・`codex exec --dangerously-bypass-approvals-and-sandbox`（`:1524`）<br>・`claude --print --permission-mode bypassPermissions`（`:1552`） | 実装（READMEにも記述あり） |
| 利用者のscriptの実行 | Liveは`package.json`の`impeccable:manual-edit-validate`を読み（`copy_edit_agent.rs:547-560`）、shellで実行する（`:466-476`。unixでは`/bin/sh -c`）。`node --check`（`:317-321`）・`node -e`（`:386-392`）も実行する | 実装 |
| local server | `127.0.0.1`だけで待ち受け（`crates/live/src/live_server.rs:287`・`:301`）、乱数のtokenを要する（`:159`・`:667`）。ただし、`/source`は、tokenがあれば、project内の任意のfile（`.env`を含む）を返す（`:886-929`。`..`とproject外へのsymlinkだけを拒む）。読むheaderは`origin`だけで（`:649`）、Host headerは検査しない。DNS rebindingの余地がどこまであるか（tokenが要るので限られる見込み）は推定で、未確認 | 実装（rebindingの影響は推定） |
| MCP | `impeccable mcp`は、account serviceの`/mcp`（`api.impeccable.style/mcp`）へ中継する（`crates/mcp/src/lib.rs:1-4`・`:428`、`crates/cli/src/loop_connect.rs:30`）。`artifact.asset`は、指定のfileを最大50MBまでuploadする（`crates/mcp/src/asset.rs:9-11`・`:62`） | 実装 |
| scratchのcloneのhook | clone先の`.claude/settings.json`はhookを持つ。ただし、scratchはこのsessionのprojectではないので読み込まれない。また、guard（`.claude/settings.json:9`・`:22`・`:34`）があり、launcherが`.claude/skills/impeccable/scripts/`に無いので何もしない。本調査では、clone先でHostを起動していない | 実装（読み込まれないことはHostの仕様からの推定） |

**ASCの権限の境界を迂回する経路**：あるのは、Live・Hookの導入・`impeccable agents`・MCPのuploadである。検出CLI（`detect`）だけを、network無しのcontainerで、読取り専用で動かせば、これらの経路を通らない見込みがある（未実測）。`detect`のコードで、外部へ通信するものは見つけていない。ただし、ブラウザーのエンジンはChromeでページを開くので、ページ自身の外部への要求は遮断が要る（#1807のproxyと同じ扱い）。

## ASCの既存の検査との重なり

| 既存の検査 | 置き場所 | Impeccableとの関係 |
| --- | --- | --- |
| axe-core 4.10.2（WCAG 2.1 A/AA、serious・critical、両幅） | #1807 `harness/render.mjs`、#1835・#1852で再利用 | `low-contrast`と重複する（閾値は同じ4.5・3.0。Impeccableは助言の帯と画像の上の標本を持つ）。`skipped-heading`はaxeの`heading-order`に近いが、ASCはbest-practiceのtagを走らせていない |
| Playwright（playwright-core 1.49.1、公式image、digest固定） | #1807・#1835のharness、`test/fixtures/*/browser.mjs`、`scripts/run-consumer-journey.mjs` | 描画の基盤。Impeccableは自前のCDPのdriverを持つ。Playwrightで開いたChromeに`--cdp`で接続できるが、未確認 |
| 初期表示の必須項目 | #1815 `harness/first-view.mjs` | `content-hidden-at-rest`・`first-viewport-column-overflow`と一部重なる。必須項目は依頼から決まるので、Impeccableでは代わりにならない |
| 横scroll | #1807 `render.mjs` | `text-overflow`は要素ごとで、より細かい |
| pageのエラー（記録だけで、判定には使わない） | #1807 `render.mjs:34`（`pageerror`。consoleのerrorも`:33`で記録）、#1835 `harness/layer1.mjs:50`（[#1835のREADME](../1835-design-eval-layers/README.md)の層1の判定の節） | `script-error`と重なる。ASCは記録だけで、Impeccableはerror（広告系はadvisory）として数える。違いは、判定に使うかどうかと、広告系の区別である |
| 外部要求の遮断（`noExternalRequests`、判定に使う） | #1807 `render.mjs`・#1815 `first-view.mjs`、#1835の層1の判定 | 対応する検出ルールは無い。ただし、ブラウザーのエンジンを使うときの隔離の条件として、同じ遮断が要る（下の「ASCの権限の境界」） |
| Stylelint | 使っていない | 重複なし |
| design token検査 | `contract-enforcement/references/counterexamples.md`の観点の案内だけ | `design-system-*`はDESIGN.mdのYAMLを要る。プロジェクトの既存のtoken（CSS変数・Tailwind等）を直接は検査しない |

全て評価のharnessの中にあり、配布のSkill・CLIには無い。そのため、「ASCに取り込む」は、次の2つのどちらかになる。

- (a) 評価の層1の道具に足す。
- (b) `user-journey-acceptance`・`review-and-remediation`の案内に、「必要時に外部の検出CLIを隔離して使える」と書く。

## 設計思想との照合（反例）

| # | 観点 | 衝突する具体的な反例 | 候補（隔離CLI＋書き直した知識）で対応できるか |
| --- | --- | --- | --- |
| 1 | 品質と速度 | Hookは、UIのfileの編集ごとに検出器を走らせる（PostToolUse、5秒）。さらにStopで全ルールを走らせる（30秒）。同じ画面を何度も検査し、Issueの「編集のたびの全画面の検査」に当たる | 対応できる。Hookを使わず、UIの変更の提出前に1回、変更した画面だけを走らせる |
| 2 | 必要時のみSkill | SKILLの準備の手順は、sessionごとに1回、どのcommandの前にも`impeccable context`を実行する（`skill/SKILL.src.md:22`）。SessionStartのhookは、UIを変えないsessionでも動く | 対応できる。Skill本体を登録しない。知識はreferenceに置き、UIの変更の時だけ読む |
| 3 | HostとASCの責務分離 | 導入すると`.claude/settings.local.json`・`~/.claude/settings.json`を書く。Liveは`bypassPermissions`でAgentを起動する。`impeccable agents`はtool承認の設定を書き換える | CLIだけなら対応できる。Live・Hook・agents・MCPは使わない |
| 4 | DDDの責務境界 | critiqueは、LLMの講評・検出結果・Nielsenの点を1つの報告と点にまとめる。#1835の「層を1つの点にまとめない」と衝突する | 対応できる。検出結果は層1の材料として別に記録し、点を使わない |
| 5 | UNIX（小さな機能の組合せ） | `detect`は独立したCLIで、JSON・SARIF・exit codeを持ち、整合する。ただし、指摘が無ければ、失敗の時も`--json`が`[]`を出す（`crates/detect/src/cli.rs:1222-1223`）。JSONだけを読むと「検査失敗」を「指摘なし」と誤る | 条件付き。exit codeとSARIFの`executionSuccessful`を必ず見る。`[]`かつexit 0の時だけを「指摘なし」とする |
| 6 | SOLID（変更容易性） | 閾値（12px・1.3倍・80字等）は検出の関数の中にあり（rules.mdの各行）、設定では変えられない。設定（`crates/detect/src/config.rs:86-93`の`DetectionConfig`）の項目は、ignore_rules・ignore_files・ignore_values・designSystemの有無・advisory_rules・extensionsだけで、閾値の項目は無い。ASCの事情（日本語の行長等）に合わせるにはforkが要る | 一部。ルールを止める（ignore）ことはできるが、閾値は変えられない。合わないルールは「強制対象外」にする |
| 7 | 独立レビュー・実操作の維持 | 検出の「指摘0」を合格と扱うと、要求の適合・操作の確認を省く理由になる。critiqueの説明も、検出器との合意を根拠にする | 対応できる。検出結果は指摘の候補にとどめ、合格の証明にしない（品質契約どおり） |
| 8 | プロジェクト固有の契約の優先 | `overused-font`は、ブランドの書体Inter・Arialを既定で指摘する。`craft-floor.md`は、eyebrow・kickerを「どの要旨でも取り戻せない」禁止とする（`skill/reference/craft-floor.md:27`）。日本語の業務画面で、プロジェクトの規約と衝突する | 一部。好の25件はASCで強制しない。例外の設定はImpeccableの書式（`.impeccable/config.json`）になり、プロジェクトに新しいfileを増やす |
| 9 | Evidenceと対象実体の一致 | ブラウザーは、既定で1280×800・lightの1状態だけを見る（`crates/browser/src/lib.rs:1002`・`:1165`）。静的エンジンは、全ての`@media`を重ねる（`crates/html/src/quality.rs:289`）。そのため、ダークモードやprintの規則の指摘が、実際の表示に無いのに出得る。幅・色の状態を記録しないと、Evidenceが対象の状態と一致しない | 対応できる。幅・color scheme・engineの版・対象commitを結果に記録する。静的エンジンの指摘は、描画で確かめるまで未確認とする |
| 10 | 重複したゲートの抑制 | `low-contrast`とaxeの`color-contrast`が、同じ性質を検査する。Impeccableは4.2〜4.5の助言の帯を持つので、2つの判定が食い違い得る | 対応できる。コントラストはaxeを正とし、Impeccableは画像・グラデーションの上の文字だけを補助にする |
| 11 | 指摘の隠蔽 | 例外の書式に抜け道がある。`impeccable-disable: 理由`は全ルールを止める。directiveは注釈でなくても当たる。綴りを誤ったIDは報告されない（行はrules.mdの「例外・無効化の抜け道」） | 条件付き。例外の差分を独立レビューの対象にする。`--no-config --no-inline-ignores`の実行と照合する |

## 段階0で行っていないこと

| 項目 | 理由 | 必要なもの |
| --- | --- | --- |
| 検出ルールの精度（正例・負例・境界、意図的な装飾、LP・業務・ダッシュボード・既存DS、日本語、狭幅、ダークモード） | エンジンの実行が要る | 段階1（承認済み、下の「ownerの決定」1） |
| network制限下の挙動、外部への送信が無いことの実測 | 実行が要る | 同上 |
| 異常終了・timeout・不正な出力の再現 | 実行が要る | 同上 |
| 条件の比較（知識・検出の効果） | 有料の生成とownerの盲検の比較が要る | 段階1の結果の報告と、ownerの段階2の承認（上限30 USD、下の「ownerの決定」2） |
| #1867との統合の評価 | #1867の成果と採否が未確定 | #1867の完了 |

評価計画の下書きは[EVAL_PLAN_DRAFT.md](EVAL_PLAN_DRAFT.md)にある。固定はしていない。段階1の部分は段階1の実行の前に、段階2の部分は有料の実行の前に固定する。

## ownerの決定（2026-11-29）

[Issueのコメント](https://github.com/techbeansjp-free/AGENTS.md/issues/1874#issuecomment-7251425485)に記録された決定である。

1. **検出エンジンの実行を許す。** 実行ファイル1つをSHA-256で照合し、通信できないcontainerで`detect`だけを動かす。Hook・Live・npm・login・MCPは使わない。
   - 以下は、この決定から実装者が導いた手順と解釈で、ownerが個別に決めたものではない。
   - **取得**：GitHub releaseの`engine-v0.1.32`のlinux用の1つを、`skill/scripts/engine-checksums.txt`（commit `89dd7ea1`）のSHA-256と照合する。launcherも使わない。取得（GitHub releaseからの受信）は、実行ファイル1つの照合を許すこの決定に含まれるものとして扱う。外部への送信はしない（[最初の決定](https://github.com/techbeansjp-free/AGENTS.md/issues/1874#issuecomment-7250033369)）。
   - **隔離**：container（`--network none`、read-only root、`--cap-drop ALL`、`no-new-privileges`、資源の上限。#1807・#1835と同じ）の中で、`detect`だけを実行する。
   - **ブラウザーのエンジン**：#1807の`asc-1807-tools:1`（Playwright公式imageのChromiumを含む）を使い、`CHROME_PATH`（`crates/browser/src/discovery.rs:8-20`）でそれを指す（動くかは未確認）。
   - **照合で防げる範囲**：binaryとchecksumは同じ配布元（`pbakaus/impeccable`）から来ており、署名は無い。照合で防げるのは、転送中の改ざんと、commit `89dd7ea1`の後にreleaseのfileが差し替えられることだけである。配布元そのものの侵害（commitとreleaseの両方が書き換えられる場合）は防げない。この残りは、containerの隔離で受ける。
   - **npm**：使わない。repositoryの`package.json`（`:45-`）と`cli/platform-packages/*/package.json`にinstall scriptは見当たらない。ただし、公開されたpackageの中身と一致するかは確かめていない。
2. **有料の比較は段階ごとに承認する。** 無料の段階1（検出の精度）の結果を見てから、上限30 USDで行う。段階2は、段階1の結果をownerに報告し、承認を受けてから始める。
   - 上限は30 USD。（実装者の補足：台帳の合計の上限として扱う。）計画の見込みは、案1でDなら約11〜15 USD、Kなら約9〜11 USD、案2なら約9〜12 USDで、上限の中に収まる（下の「費用の見込み」）。

- 起票者案（段階1を固定する時にownerが決める）：段階1で、客の19件に既存の検査に無い真の指摘が出ない場合は、比較の承認を求めず「既存で十分」として終える（[EVAL_PLAN_DRAFT.md](EVAL_PLAN_DRAFT.md)の段階1の判定）。

## ownerが決めること（推奨つき）

段階1・段階2の固定の時に決める。番号は変えない（1・3・5は上の決定で済んだ）。

| # | 未決事項 | 推奨 | 決まるまで行わないこと |
| --- | --- | --- | --- |
| 2 | 段階1の範囲 | 無料（モデルを呼ばない）で次を行う。<br>・#1804の生成物36画面と、#1835の劣化版に`detect`をかけ、指摘を正例・負例に照らす。<br>・意図的な装飾・日本語・狭幅・ダークモードの合成fixtureも少数作る。<br>正誤のラベルは、事前に固定した規則で作業者が付ける。審美の25件は精度の対象から外す | 段階1 |
| 4 | 有料の比較の形 | **案1（推奨）**：段階1の結果から1条件（D、またはK）だけに絞り、Aと比べる。3ケース×8試行×2条件＝48回を生成し、ownerが24組を盲検で比べる。<br>案2：4条件（A・K・D・KD）×3ケース×3試行＝36回。ownerの比較は各条件9組（計27組）。9組では、偶然と区別するのに8組以上が要り（片側の二項検定でp＜0.05）、未判定になる見込みが高い。<br>どちらも、Pは使わない（下の「評価者のPを使わない」） | 有料の実行 |
| 6 | 採用の費用の条件（Aに対する倍率） | 2倍以内とする。条件Dは、検出と是正の1往復を足すので、生成の費用が1.5〜2倍になる見込みである。1.5倍以内にすると、Dは見込みの下限でしか通らず、費用の条件でほぼ不採用が決まる。1.5倍を選ぶ場合は、案1ではKを比べる方が、費用を無駄にしない | 計画の固定 |
| 7 | 知識の取込みの形 | Impeccableの文書を移さず、ASCの言葉で書き直す。対象はread・persuade・operateのモードの区別だけ。置き場所は既存のreferenceか#1867のSkill。#1867の採否を待つ | 条件Kの作成 |
| 8 | 品質ゲートへの適用範囲 | 当面は加えない。段階1で精度が確かめられた客の規則だけを、指摘の候補とする。規の4件は、プロジェクトがDESIGN.mdのYAMLを採用している場合だけ候補にする | ゲートへの追加 |
| 9 | 外部通信・配布・リリース | Impeccableを同梱・登録・案内しない（#1815の決定と同じ）。外部への通信は、段階1の取得（GitHub releaseからの受信だけ）に限る | 配布・リリース |

**評価者のPを使わない**：一対比較（P）は、#1852で「良い案どうしの比較の補助には使わない」と決まった（[#1852のREADME](../1852-p-good-pairs/README.md)の結論）。Pの答えは「A・B・同等」で、欠陥の有無は出ない。そのため、条件どうし（A対K・D・KD）の比較にPを使わない。#1835の層2（評価者の校正）は行わない。段階2では評価者を使わないため、校正の対象が無い。`detect`の精度は、段階1で#1835の劣化版にかけて測る（0 USD）。

## 費用の見込み（有料の比較）

実績から見積もった。評価者（P）の費用は、上のとおり含まない。

- **1回の生成**：#1804では48回で8.06 USD（1回約0.17 USD）。条件Dは検出と是正の1往復を足すので、1.5〜2倍（約0.25〜0.34 USD）とみる。Kはreferenceを1つ読むだけなので、Aとほぼ同じとみる。
- **案1（推奨）**：A 24回で約4.1 USD。Dなら24回で約6.1〜8.2 USD、Kなら約4.1 USD。試行と予備に1〜3 USD。合計は、Dで約11〜15 USD、Kで約9〜11 USD。
- **案2**：36回（A・K各9回で約3.1 USD、D・KD各9回で約4.6〜6.1 USD）で約8〜9 USD。試行と予備に1〜3 USD。合計は約9〜12 USD。
- **Codex**：生成をCodexでも行う場合、費用の報告が無いため、tokenと時間を別枠で記録する（#1835と同じ）。

他に、独立レビュー1回あたり約2 USDと、ownerの盲検の比較（案1で24組、案2で27組）の時間がかかる。

どの案も、ownerの上限30 USDの中に収まる。

段階1は、有料の呼出しが0 USDで、時間だけがかかる。描画の時間の実績は、#1852の36画面で約14分（[#1852のREADME](../1852-p-good-pairs/README.md)の費用・時間）。#1835では全36件を描画しておらず、約2時間と見込んでいた（1画面12版のため）。段階1は1画面1回の描画に`detect`を足すので、#1852に近い時間になる見込みである（未実測）。
