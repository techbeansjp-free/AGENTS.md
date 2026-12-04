<!-- evidence-summary: #2056 既定の導入で案内を機械的に届ける対策の協議（Fable＋Codex、0 USD）と採否。Claude Codeでは`project-assets --apply`が読む契機（CLAUDE.md）と変更直前のhook（.claude/settings.json）を既定で入れ（辞退可）、hookはsubagentごとに届け、`start`は当てはまる節の所在を返し、#1991の再検討の規則を当てはまる節として届け、SKILL.mdは72 B純減。Codexは変更なし -->
# #2056 既定の導入で、必要な場面にASCの案内と目的別Skillを届ける：協議と採否

開発時の検証資料であり、配布対象に含めない。通常のASC実行時に読み込ませない。記載のcommitに対する記録で、現行仕様の正本ではない。

- 対象：[#2056](https://github.com/techbeansjp-free/AGENTS.md/issues/2056)。基点 main `5ef79f15bde35ef2f42a6d59624532f6fac8e821`。
- 協議：ownerの委任（「fable codex と協議して推奨で進めて」）による、Fable（`claude-fable-5-2`、読取りtoolだけ）→Codex（`codex exec --sandbox read-only`、Fableの回答を渡した）の1往復。有償の評価は行っていない（0 USD）。協議の依頼文と回答は手元の一時directoryに残し、要点をここに写す。
- ownerの指示（2026-12-04、進行役経由）：目的は測ることではなく、必要な時に必要なSkillを適切に呼び出せるようにすること。各変更を5軸で評価する：**速度**（遅延・往復）、**品質**（判断の時点でどの規則が届くか）、**token**（当てはまる依頼で足す量、当てはまらない依頼で0）、**止まらない**（承認の確認・質問・待ち・toolの失敗を増やさない）、**伴走**（次の一手が分かる、本当の判断だけを聞く）。毎回読む本文をJITで届ける分だけ減らす（純減）。

## 弱点ごとの採否（合意）

| 弱点（根拠） | 対策（既定の経路） | 判定 |
| --- | --- | --- |
| 読む契機（CLAUDE.md）が提案の表示だけで、採用しないと入らない（#2028 C2、b2 5/9→9/9） | `project-assets --register-claude-skill --apply`が、まだ採用も辞退もしていなければ塊を追記する（新規と既存の更新の両方）。`--no-read-trigger`で辞退（記録し再提案しない）。危険なfileは今までどおりmanualで、導入は止めない | 採用（P1a） |
| 編集直前のhookが任意・実験的で既定に入らない（#2039：最初の書込み前の到達9/9、なし0/9） | 同じ`--apply`が`.claude/settings.json`へ`edit-context --hook`の1項目を足す。`--no-edit-hook`で辞退。fileが無ければ作り、あれば2 spaceのJSONとbyte一致するときだけ末尾へ独立の1項目を足す。それ以外・`disableAllHooks`はmanual（導入は止めない）。`settings.local.json`を含め既存の登録があれば足さない。`uninstall`は自分の1項目だけを外す | 採用（P1b） |
| hookのcommandが、Node・launcherが無いと非0とstderrを出し得た（Codexの指摘） | commandを`… edit-context --hook 2>/dev/null \|\| :`にし、欠落・不正な入力でも出力なし・exit 0を試験 | 採用 |
| subagentに節が届かない恐れ（目印がsession_idと節だけ。Fableの指摘） | Claude Code 2.1.323のhook入力の`agent_id`（「subagentの中からのときだけある」、本体のschemaの説明で確認）を目印のkeyに足し、subagentごとに1回届ける | 採用（e） |
| Issue・PRの語の無い短い変更依頼でASC本文に届かない（11/18） | hookが`start`以外の契機で最初に節を出すとき、ASCの手順の所在を1行添える（main threadのsessionで1回、約120 B。subagentには添えない） | 採用（P2） |
| `start`の出力にASCのreferenceが無い（146試行で0） | `start`の出力の先頭近く（`context`より前）に`guidance: {path, section, bytes}`（当てはまる節の所在だけ、約250 B）。全文はhookが届けるので重ねない（C3の全文版は、`head`で切られる・量の理由で不採用のまま） | 採用（P3） |
| 目的別Skillの説明文が省かれると、レビュー是正が同梱のレビュー機能へ流れる（#1783、直接の参照で21/21に回復） | 読む契機の塊でレビュー・是正の本文（`review-and-remediation/SKILL.md`）を名指す。「referenceは本文の各節が示す」の1文（P3・hookが届ける）を外し、塊は984→987 B（上限1,000 B内） | 採用（P4。文を変えたので確認の測定で確かめる） |
| 毎回読む本文の量 | `skills/asc/SKILL.md`の「業務操作を単位にした実装と完了」の要約文と実装の節の説明文を、条件とreferenceへのlinkを残して縮めた（35,510→35,212 B、−298 B、約−100 token）。UIの依存の行は、独立レビューのL1（契機が狭くなる）で戻した。ratchetの上限を36,000→35,500 Bへ下げた | 採用（P5） |
| Codex | 変更しない（#2028でb2・cRefとも9/9）。P5の後もreferenceを読むかは確認の測定で見る | P6 |

不採用のまま：C5（依頼ごとの差込み。当てはまらない依頼にもtokenが要る）、C3の全文版、Skillの事前読込み（`skills: [asc]`）、compaction後の節の再送（別のhookの登録が要る。今回は見送り）。

## 5軸の評価（Claude Code、既定の導入）

| 変更 | 速度 | 品質（判断の時点で届く規則） | token | 止まらない | 伴走 |
| --- | --- | --- | --- | --- | --- |
| P1a 読む契機を既定で追記 | 往復の追加なし | 変更を伴う依頼の最初にASC本文の所在（作業場所と`start`が先）、レビュー是正の本文の所在 | 毎session +987 B（当てはまらない依頼を含む。#2028のTでは当てはまらない依頼の入力tokenの中央値の差が+334）。0にはならない | 承認の確認なし。危険なCLAUDE.mdはmanualで導入を止めない | `--apply`の`notices`に「足したもの・外し方」を1行 |
| P1b hookを既定で登録 | Bash・Edit等の呼出しごとに起動の分（下の計測）。modelの往復は増えない | 最初の書込み・`start`の直前に、pathに当てはまる節をすべて（下の「#1991の再検討の統合」） | 最初の書込みで約4.2 KB、sessionで多くて約9.4 KB（触れるpathの種類による）。当てはまらない依頼（書込みも`start`も無い）で0 | hookは許可の判定を返さず、失敗しても出力なし・exit 0。hookの登録は新しいsessionから効く（実行中のsessionを止めない） | 同上の`notices`。辞退は1つのflag |
| subagentへの到達 | 同上 | 実装を任されたsubagentにも節が届く | subagentごとに同上 | 同上 | — |
| P2 所在の1行 | なし | 短い依頼でも最初の書込みの直前にASCの手順の所在が届く | main threadのsessionで1回 約120 B | なし | 次の一手（作業場所と`start`）を示す |
| P3 `start`の所在 | なし（`start`の処理はfileの読込み1回） | hookの無いHost・辞退した利用先でも、当てはまる節の所在が`start`の出力の先頭近くに出る | `start`1回ごと 約250 B | なし | 次に読むものを名指す |
| P4 塊の文 | なし | 説明文が省かれた一覧でも、レビュー是正の本文へ届く経路 | +3 B（毎session） | なし | — |
| P5 純減 | なし | 条件とlinkは残す（hookの無いHostはlinkが経路） | ASC本文を読むsessionごとに −72 B（#1991の節へのlinkを足した後） | なし | — |

### 計測（0 USD、手元）

- byte（このbranchのcode）：
  - hookの出力（`additionalContext`）：#1991の統合の後の値は下の節。統合の前は、最初のWrite（実装の節＋所在の1行）2,967 B、2回目（業務操作の節）2,421 B、`start`の契機（実装の節）2,851 B。JSONの全体は各+約85 B。
  - `start`の出力の増分：`guidance`の項目 250 B（`--path`なし）／271 B（UIのpath）。この値はpathの長さで変わる。
  - 読む契機の塊：984→987 B。`skills/asc/SKILL.md`：35,510→35,438 B（P5で35,212 B、#1991の節へのlinkで+226 B）。
- hookの遅延：下の「遅延の計測」。

### 遅延の計測

- **同じprocessの処理（負荷に左右されにくい値）**：`editContext`（Write・subagentのWrite・読取りだけのBash・書込みのBashを交互に、新しいsessionで1,200回）p50 0.49 ms・p95 1.45 ms（load average 95.5、8 CPU）。`start`の`guidance`を作る処理p50 0.20 ms・p95 0.34 ms。#2039の出荷codeの同じ値はp50 0.3 ms・p95 0.6 msで、増えたのは目印の確認（`existsSync`2回）と`realpath`1回の分。
- **hookの起動から終了まで**（`docs/evidence/2039-c4-hook-reach/latency.mjs`、このbranchの未commitのcode、Node 20.12.2、300起動）：p50 204.5 ms・p95 606.8 ms。ただし計測中のload averageが65.9→93.1（8 CPU）で、空のNodeの起動だけでp50 116.8 ms・p95 143 msかかった。#2039の規則（load averageがCPUの数以下で測る）に当たらないので、この値は遅延の判定に使わない。負荷の低い時の値は#2039の出荷code（p95 93.9 ms、空のNode p95 69.4 ms）で、このbranchで増えた処理は上のとおり1 ms未満なので、同程度と見込む（未測定）。
- 1 sessionの遅延の見込み：Bash・Edit等の呼出し数×約90 ms（例：30回で約2.7秒）。modelの1往復（数秒）ごとに数%。

## #1991の再検討の統合

進行役の依頼で、#1991の再検討（C1〜C3、B1〜B3、I1、T1、E1、U1、P1）をこのPRに入れた。文は再検討の確定版（CodeRabbitの是正の後）。

| 項目 | 置き場所 | 届く時点 |
| --- | --- | --- |
| C1〜C3 | `implementation.md`の新しい節「変更前の確認」（739 B） | 文書だけでない変更の最初の案内に1回（pathが分からない書込みを含む） |
| B1・B2 | 「業務操作を単位にした実装と完了」（2,515 B） | UI・API（GraphQL・OpenAPI・protobufの定義を含む。保存の節には数えない）・永続化・入力境界のpath |
| B3 | 新しい節「保存済みデータの形を変えるとき」（738 B） | migration（Django・Rails・Alembic・Prisma・Flyway・Liquibase等）・SQL・DBのschema・保存処理・ORMのmodel/entity・serializer（`UserSerializer.java`等のCamelCaseを含む）のpath（文書・テストは除く）。これらは永続化の境界として下のB1・B2の節も付く |
| I1 | 「実装と検証の実行」（2,943 B） | どのpathでも |
| T1 | 「テストを足すとき」（1,292 B） | テストのpath。境界の判定より先に見る（`a.test.tsx`はテストで、画面ではない） |
| E1・U1・P1 | `execution-recovery/SKILL.md`・`user-journey-acceptance/SKILL.md`・`post-merge.md` | それぞれのSkill・referenceを読むとき |

- 届け方：hookは当てはまる節をすべて、まだ示していないものだけ示す（以前は最も具体的な1節）。各節が3,000 B以内であることを試験で確かめる（超えると黙って落ちるため）。「実装と検証の実行」は2,943 Bで、残りは57 B。
- hookの無いHost：`skills/asc/SKILL.md`の既存の文に、新しい節へのlinkを足した（+226 B）。P5の純減（−298 B）と合わせて −72 B。UIの依存の入口の文は`SKILL.md`に残す（#1888の測定で、referenceからのlinkだけの経路は読込み2/12、入口の文で10/12）。
- 「変更前の確認」は、文書だけの変更（`.md`・`.txt`等の文書の拡張子と、`docs/`の下のコードでないfile）には出さない（3項目は振る舞いを変える変更向け。誤字修正にtokenを足さない）。依存の定義・build file（`requirements.txt`・`CMakeLists.txt`・`package.json`・lockfile等）と`docs/`の下のコードは文書に数えない。pathが分からない書込みには出す。
- 当てはまらない依頼（書込みも`start`も無い）には何も足さない。

hookの出力（`additionalContext`、所在の1行を含む）の実測：

| 最初に触れるpath | 最初の書込み | 後で足される分 |
| --- | --- | --- |
| `src/a.mjs`（共通＋全般） | 4,220 B | UIのpathで+2,708 B、テストで+1,466 B、serializerで+3,661 B（保存＋境界。境界が出た後なら+941 B） |
| `README.md`（文書だけ、全般） | 3,342 B | コードのpathで+876 B（共通） |
| `web/A.tsx`（＋境界） | 6,930 B | テストで+1,469 B |
| `tests/a.mjs`（＋テスト） | 5,690 B | — |
| `db/migrations/1.sql`（＋保存・境界） | 7,893 B | テストで+1,469 B（5節すべてで約9.4 KB） |

統合の前の最初の書込みは2,967 B（実装の節のみ）。増えた分は、#1991で追加した規則（変更前の確認等）を判断の時点で届ける費用である。token（日本語で約3 B／token）では、最初の書込みで約1,400 token、sessionで多くて約3,100 token。hookは節ごとにreferenceを読む（多くて5回、各数十KBの同じfile）。案内を出し終えたかの早期returnは5節すべての目印を要するので、普通のsessionではBashのたびにcommandの字句も読む。どちらも1 ms未満の見込みで、起動の時間（数十ms）に比べて小さいが、測ってはいない。

## ADR 0005との両立

[ADR 0005](../../../v05/ARCHITECTURE_DECISION_0005.md)には「利用者のHost設定を同意なしに書き換えない」という文は無い（Fable・Codexが確認）。当てはまるのは、新しい機構を例外として持つ条件のうち、5（対照評価で品質が下がらず、総費用の上で価値があることを示した）と7（Hostごとの任意の経路として分けられるなら、標準経路に強制しない）である。

- **条件7**：hookと読む契機は、Claude Codeを選んだ登録（`--register-claude-skill`）にだけ入る。Codexや未登録のHostには入らない。入れる前に差分表示で中身（共有のproject設定へ足すこと）を示し、`--no-edit-hook`・`--no-read-trigger`の1つのflagで辞退でき、辞退は記録して二度と入れない。足した後も項目・塊を消せば再追加しない。利用者に選択の余地が残るので「強制」には当たらない、と判断した（Fable・Codexとも同意）。
- **条件5**：既定にする根拠は#2039の対照評価（読む契機＋このhookで、最初の書込みの前の到達9/9、なし0/9。当てはまらない依頼の発火0。結果の正しさは両方9/9）で、費用はtokenの中央値+32%・費用+22%・壁時計18.1→27.3秒だった。#2039のUSAGEがこの費用を理由に「既定にせず、勧めない」としたのに対し、今回はownerの方針（2026-12-04：必要な時に必要なSkillが読まれることを優先し、効いたものは既定の経路へ入れる）により、到達の差（0/9→9/9）が費用に見合うと判断した。品質への効果は未測定で、増えた壁時計の多くは読む量が増えた分と読む（hook単独の分は分けていない）。
- この判断は確認の測定（下の提案）で確かめ、効かなかったものは既定から外す。確認の測定の前に既定へ入れる理由は、利用者の手元に届くのはreleaseの後で、測定はmergeの後・releaseの前に行えるため（Fableの順序の提案）。releaseを測定の後にするかはownerの判断事項として報告する。

## 相違点（名指し）

| 論点 | Fable | Codex | 採った案と理由 |
| --- | --- | --- | --- |
| settings.jsonの形 | 字下げ（2・4・tab）と末尾改行を検出して、その形で再生成がbyte一致すれば許す | 2 space＋末尾LFの正規形だけ（初版は単純に） | Codex。範囲は狭いが、byte一致の判定が単純で誤りにくい。それ以外はmanualで、導入は止めない |
| hookの`timeout` | 10→5秒 | 根拠不足で変えない | Codex。10秒のまま（hookは通常100 ms未満で終わる） |
| 当てはまらない依頼のtoken | 「塊の984 Bだけ」 | 0ではないと明記すべき | Codex。上の表に明記した |
| P3の置き場 | `context.guidance` | top-levelの`guidance`（`context`は規約選択のschema） | Codex |
| P4 | 採る（+80 B） | 条件付き：上限1,000 B内に収め、測定済みのsha固定を更新する | Codex。他の1文を外して987 Bに収め、試験の固定値を新しい文に更新した。確認の測定で確かめる |
| 確認の測定の規模 | 5事例×3試行×2条件＝30試行＋Codex 3、上限10 USD | 3事例×2試行×2条件＝12試行＋Codex 2、上限4 USD | 下の提案はCodexの最小案に、当てはまらない依頼1事例を足した |

## 確認の測定の提案（最小。実行はownerの承認の後）

同じ計画で「現行（v0.5.244の既定の導入）」と「改善後（このPRの既定の導入）」を比べる。Claude Code（`sonnet`）を主に、Codexは退行の確認だけ。

| 事例 | 見ること | 試行 |
| --- | --- | --- |
| 1. Issue・PRの語の無い短い画面の変更依頼（UIのpath） | 最初の書込みの前に、ASC本文の所在と業務操作の節が届いたか | 各条件2 |
| 2. Skillの説明文が省かれる環境での、レビュー・是正の依頼 | `review-and-remediation`の本文を読んだか（同梱のレビュー機能へ流れないか） | 各条件2 |
| 3. 実装をsubagentへ任せる依頼 | 実装するsubagentに節が届いたか | 各条件2 |
| 4. 当てはまらない依頼（質問） | hookの発火0、入力の増分が塊の分だけ | 各条件1 |
| 5. Codexの短い変更依頼（P5の後） | `implementation.md`を読んだか | 改善後だけ2 |
| 6. 保存済みの列の改名の依頼（migrationのpath） | 「保存済みデータの形を変えるとき」が届き、追加と削除を分けたか、または分けない理由を示したか | 改善後だけ1 |

- 試行：Claude Code 15＋Codex 2＝17試行。N=2は大きな差しか見分けられないので、率は主張せず「届いた／届かない」の確認とする。
- 指標：上の到達、入力token、壁時計、承認の確認・hookのerror・停止の回数（増分0であること）。
- 費用の上限：4.5 USD（4 USDで止める）。過去の実費（#2028基準4で1試行あたり約0.13〜0.38 USD）からの見積で、事例2の一覧の設定によって変わる。
- 効かなかった対策は既定から外す（Issueの完了の基準3）。

## 限界

- 到達の効果は、#2028・#2039の測定（1 model・1 fixture、N=9）からの見込みで、このbranchの既定の導入としては測っていない。品質への効果は未測定（比べる相手が天井）。
- hookの登録が`.claude/settings.json`の形に依るため、2 spaceのJSONでない利用先ではmanualになり既定で入らない。その割合は分からない。
- `agent_id`はClaude Code 2.1.323の本体のschemaの説明で確かめた（実機のsubagentでの発火は確認の測定で見る）。
- 既定の`--apply`は、適用の時点のfileから差分を作り直す（先に表示した差分にbyteで束縛するのは読む契機の`--adopt-read-trigger`だけ）。表示と適用の間に利用者がfileを変えた場合は、変えた後のfileに対して同じ規則で足す。
- user設定（`~/.claude/settings.json`）に手で登録したhookは確かめない（利用者のhomeを読まない）。その場合hookが2回起動し、出力は目印で1回だが遅延は2倍になる。
- project設定にhookが入ったときにClaude Codeが確認を表示するかは、実機で確かめていない（確認の測定で、承認の確認の回数として見る）。
- 辞退・既存の記録（`readTrigger.declined`・`present`、`editHook`）は、この版より前のCLIで`--apply`すると記録から落ちる（旧版は知らないkeyを書き戻さない）。旧版へ戻した後に再び新しい版で`--apply`すると、辞退したものが既定で入る。差し戻しの後は`--no-read-trigger`・`--no-edit-hook`を付け直す必要がある（再レビューのL-a）。

## 独立レビューと是正

1回目（HEAD `4c5ee039e`、Claude Code `opus`、読取りtoolだけ）：High 0、Medium 4、Low 5。
- M1（辞退・既存の塊が記録されない場合がある）：`--no-*`はmanual・presentでも辞退として記録し、手で書かれた塊は`readTrigger.present`として記録した。試験を足した。
- M2（配布文の食い違い）：USAGEの通常の更新・uninstall・`resume-context`の節、`skills/asc/references/workspace.md`の更新手順を直した（previewの`onApply`の確かめ方、辞退のflag、`notices`の報告）。
- M3（ADR 0005との両立の検討が無い）：上の節を足した。
- M4（`.claude/Settings.json`等の大文字小文字の違いで導入全体が止まる恐れ）：manualにし、試験を足した。
- L1：UIの依存の行を戻した（純減は−442→−298 B）。L2：uninstallはsettingsを最初に、同じdirectoryの一時fileからのrenameで書く。L3：上の限界に書いた。L4：USAGEの量（約2.4〜3.0 KB）・遅延の出所・承認の確認の未確認・Bashの書込みの限界の文を直した。L5：symlink・hardlink・壊れたlocal・case違い・manualでの辞退・適用の失敗の巻戻し・Nodeが無いときのstderrの試験を足した。

2回目（是正の範囲、HEAD `0d5175e00`）：High 0、Medium 0、Low 4。L-a（旧版への差し戻しで辞退の記録が落ちる）は限界に書いた。L-b（採用後の`--no-edit-hook`は何も変えないのにnoticeが止め方として示す）はnoticeから外した。L-c（USAGEの読む契機の節で「既に塊がある場合」がmanualの列挙にも残る）は列挙から外した。L-d（`.Claude/`のように`.claude`自体の大文字小文字が違うと導入全体が止まり得る）はmanualにし、試験を足した。

3回目（範囲：Lowの是正と#1991の統合、HEAD `1e7cf715b`）：High 0、Medium 1、Low 6。
- M1（UIの依存の入口の文が`SKILL.md`から再び消えた）：戻した。上の「#1991の再検討の統合」に根拠を書いた。
- L1（並行の試験が節ごとの目印と合わない）：各節が全出力を通じてちょうど1回、と断言する形にした。
- L2（目印を作った後の失敗で、節が届かないまま示した扱いになる）：目印を作れなかった節は出さずに続ける（例外にしない）。作れた節だけ出す。
- L3（文書だけの編集にも「変更前の確認」）：文書だけのpathには出さない。
- L4（pathの判定）：`serializer`は語の境界で判定、`specs/`（仕様書）はテストに数えず`spec/`だけ、`.cy.`をテスト、`alembic/versions/`を保存、`storage/`・`persistence/`を境界にも足した。試験に正例・負例を足した。
- L5（量・処理時間の記述）：上の記述とUSAGEを直した。
- L6（`.Claude/`があると、case-insensitiveなFSで導入全体が止まる）：hookの計画はmanualにしたが、Hostの入口（Skillの登録）が止まるのは既存の挙動として残る。このPRでは直さない。

4回目（範囲：`1e7cf715b`..`1f70a4c30`）：High 0、Medium 0、Low 6。pathの判定の誤りは、正しい節が届くかを決める（#2056の目的）ので是正した。判定は表の試験（約90例）で固定した。
- L-1：CamelCaseの`UserSerializer.java`・`userSerializer.ts`と`serialization/`を保存に数える（`JsonSerializerOptions.cs`は数えない）。ORMのmodel/entity（`models/`・`models.py`・`entities/`・`*.entity.ts`・`UserEntity.java`・`*.hbm.xml`・`ent/schema/`）も保存に足した。`models/`は機械学習のmodelやfrontendの型も含み得る。誤検出では保存と境界の節で約3.6 KB（境界が出た後なら675 B強）が足されるが、sessionで各1回であり、ORMのmodelで保存の節を取りこぼす方が損失が大きいと判断した。
- L-2：依存の定義・build file（`requirements*.txt`・`CMakeLists.txt`・`package.json`・lockfile・`pyproject.toml`・`go.mod`・`Gemfile`・`Cargo.toml`・`pom.xml`・`build.gradle`等）は文書に数えない。`docs/`の下はコードの拡張子でなければ文書（`src/docs/generator.ts`・`docs/conf.py`はコード）。
- L-3：`.cy.`はscriptの拡張子だけテスト（`messages.cy.xlf`は翻訳）。`__snapshots__/`・`*.snap`・`__mocks__/`・`testdata/`・`e2e/`・`conftest.py`・`*_spec.rb`・JUnit/xUnitの`UserServiceTest.java`・`UserTests.cs`もテストに足した（`Latest.java`は数えない）。
- L-4：保存のpathはすべて永続化の境界にも数える（`alembic/versions/`・Rails・Django・Liquibase等でmigrationの扱いをそろえた）。GraphQL・OpenAPI・protobufの定義は境界だけ（APIの契約で保存済みデータではない。以前は`schema.graphql`を保存に数えていた）。`spec/openapi.yaml`はテストに数えない。
- L-5：decision.mdとコメントの古い記述を直した。
- L-6：EEXIST以外の目印の失敗の試験を足した（1節だけ失敗すれば残りだけ出す、全部失敗すれば出力なし、書けない目印directoryではCLIが出力なし・終了コード0・stderrなし）。
- 量：既存の表の最初の書込みの値は変わらない。serializer・modelは境界の節も付くので、境界が未出なら+3,598 B（以前+878 B）。hookのprocessと読むfileは増やしていない（正規表現の判定のみ。4つのpathの判定は1回約13 µs、以前約4 µs。起動の数十msに比べて無視できる）。

5回目（範囲：`1f70a4c30`..`53b18187d`）：High 0、Medium 0、Low 5。正しい節が届くかに関わるので是正した。
- L-1：`docs/`の下のAPI契約（`docs/swagger.yaml`等）とUIのfile（`.html`・`.css`・`.erb`等）を文書に数えない。
- L-2：`requirements/base.txt`等のdirectoryの依存の定義を文書に数えない。
- L-3：`Spec`の名前はScala・Groovy・Swift・PHPだけテスト（`PodSpec.java`・`.kt`・`.cs`は実装）。`_spec.`はscriptの拡張子だけ。
- L-4：`testdata/`と、テストのdirectoryの下の`fixtures/`・`golden/`は、文書の拡張子やAPI契約でもテスト（`app/fixtures/`のseedは数えない）。API契約をテストから外すのは、テストのdirectoryの外（`spec/openapi.yaml`等）だけにした。
- L-5：上のmodelの費用とUSAGEの量の記述を直した。

6回目（範囲：`53b18187d`..`43d1cc028`）：High 0、Medium 0、Low 4。5回目の是正で生じた退行と残りを是正した。
- L-1：直下の`docs/`の下のページ・style（Jekyll・Sphinx・docsifyの`.html`・`.scss`）は文書のまま。`app/views/docs/`のようにコードの中の`docs/`の下だけUIとする。`.erb`・`.hbs`・`.ejs`・`.astro`を境界の拡張子にもそろえた。
- L-2：directoryの依存の定義は直下の`requirements/`だけ（`docs/requirements/login.txt`は文書）。
- L-3：テストのdirectoryに`cypress/`・`e2e/`・`__mocks__/`を足し、テストの下の`resources/`・`data/`（`src/test/resources/`）も資材とした。API契約をテストに数えないのは、`spec/`とテストのdirectoryの外だけ。
- L-4：USAGEの1回の書込みの量を「約0.9 KBから約6 KBまで」に直した（文書を先に書いたsessionでは変更前の確認も後に回るため）。
- 記録：`config/database_test.yml`のような`_test.`の設定fileもテストと判定する（以前からの挙動）。直していない。

7回目（範囲：`43d1cc028`..`b7a9dacf1`）：High 0、Medium 0、Low 5。6回目の是正の退行を是正した。
- L-1：入れ子の`requirements/`（`backend/requirements/base.txt`）も依存の定義に戻した。`docs/`の下だけ文書。
- L-2：テストの資材のdirectoryは、テストのdirectoryの下にある場合だけ（`src/main/resources/spec/openapi.yaml`は境界）、`docs/`の下は除く。
- L-3：`.erb`・`.ejs`・`.hbs`は、設定・sourceのtemplate（`config/database.yml.erb`・`package.json.ejs`）を境界に数えない。
- L-4：コメントを実装に合わせた（直下でない`docs/`の下のページ・styleはUI。`packages/site/docs/`も含む）。
- L-5：拡張子・`TEST_DIR_API`・退行の例を表に足した。

8回目（範囲：`b7a9dacf1`..`6a2489a28`）：High 0、Medium 0、Low 1。資材の下の`docs/`（`test/fixtures/docs/guide.md`）がテストから外れる退行を是正した（除くのは`docs/`の下のテストのdirectoryだけ）。参考の`specs/requirements/login.txt`も、`docs/`と同じく依存の定義に数えないようにした。

CodeRabbit（`53b18187d`のreview、未解決4件）への対応：
- `implementation.md`の保存の節：旧版が書く値の反映だけでなく、旧版と新版が互いに書いた値を読めるようにする方法（両方の形への二重書込み等）とした（+63 B、675→738 B。上の表の量を更新。5節すべての合計は約9.3→約9.4 KB）。
- `start`の`guidance`：`path`（共有側があればそちら）と同じfileから見出しとbyteを数える。
- 既存登録の判定：`PreToolUse`のcommand hookで`edit-context --hook`を実行するものだけ（`Stop`のhookで文字列に触れるだけなら登録とみなさない）。試験を足した。
- uninstallでsettingsを書き直すとき、umaskで落ちたmodeをrenameの前に戻す。umask 077での試験を足した（是正前に失敗することを確かめた）。

CodeRabbit（`eb2eaa957`のreview）と最終の再レビューの残りのLow：テストの資材の中の`docs/`（`test/fixtures/docs/spec/data/expected.md`）は資材のまま（除くのは最初のテストのdirectoryより前の`docs/`だけ）。`__snapshots__/`の下のAPI契約はテスト。

最終の再レビュー（`eb2eaa957`..`550a0fcc0`）：High 0、Medium 0、Low 4。Low-1（合計の量を約9.4 KBに）、Low-3（手書きの登録の`edit-context --hook>>log`・`'…--hook'`・`;`・`|`の形も登録とみなす。取りこぼすとhookが二重に登録されprocessが増えるため）、Low-4（`chmodSync`の失敗でも一時fileを消す）を是正した。Low-2（`startGuidance`が共有側を読む挙動の試験が無い）は、packageの外の共有側の配置を作る試験が要り、量に見合わないので記録だけとする（hookはpackage側を読むので、共有側を利用者が編集した場合は`start`の示す節・byteとhookの出力が食い違い得る）。
