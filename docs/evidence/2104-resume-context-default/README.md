<!-- evidence-summary: #2104 compactionの後にresume-contextを既定で差し込み、委任の記録の「（聞かずに行う）」の起票の行を要約する。時間はこのrepositoryで1回あたり約0.6〜0.8秒、出力は約1.5〜2.1 KB。実Hostでの発火と起票は未確認 -->
# #2104 compaction後の現在地・委任の記録の差し込みを既定で登録する（0 USDの範囲）

対象: branch `feature/2104-resume-context-default`（base `ddc39db5e`）。有償の実Hostでの試行（完了の基準2・3）はこのPRに含めず、別のsessionで行う。

## 変えたこと

- `project-assets --apply`（`--register-claude-skill`の利用先）が、`.claude/settings.json`の`hooks.SessionStart`へ`resume-context --hook`を1項目足す（`resumeHook`）。扱いは`editHook`・`specHook`と同じ表（`SETTINGS_HOOKS`）で、差分の提示、`--no-resume-hook`での辞退、配布記録（`resumeHook`）、`uninstall`での除去、手での採用の文例を共有する。
  - 項目: matcher `compact|clear`、command `node "$CLAUDE_PROJECT_DIR/.agent-skill-chain/bin/asc.mjs" resume-context --hook 2>/dev/null || :`、timeout 30。
  - 以前の手順の手書きの登録（matcher `compact|clear`・`^(compact|clear)$`・空・`*`、`settings.local.json`を含む）は登録済み（`present`）として足さない。`compact`と`clear`の別々の項目も登録済みとする。`compact`だけ・`startup`だけのmatcher、別のeventの登録は数えない。
- `resume-context`: 既定branch（localの`refs/remotes/origin/HEAD`）に委任の記録があれば、記録の項目のうち操作が「起票」か「Issueの起票」そのもので「（聞かずに行う）」を付けた行を、操作と「」で囲んだ条件の1行（code pointで200文字・5行まで。Unicodeの制御文字・書式文字を除く。フェンス・字下げのコードブロック、HTMLコメント、項目でない文は除く）で示し、その条件に当たりそのPRで直せない実在の欠陥を見つけたら、聞いて終える前・報告して終える前に、fetch後の既定branchの記録とbranchの保護を確かめたうえで聞かずに起票しURLを添える旨を1行で示す。残件の置き場として起票しないこと、要約の文は許可を広げないこと（release・本番反映・merge等は規則のとおり）を添える。起票以外の操作の行の印は、規則で無視することを件数で示す。記録の行に「既定branchの保護を確かめる」を足した。ネットワークなし、全体の時間の上限（約10秒）と終了コード0は従来どおり。記録の本文を読めなければ、記録がある旨の1行だけを残す。

## 設計の判断

- matcherに`startup`を含めない。理由: 新しいsession（`claude -p`の各実行、host-sessionのレビュー、評価の試行を含む）ごとに、下の時間と文の量がかかる。新しいsessionはCLAUDE.mdの読む契機とSkillから規則を読む経路がある。未達が観測されたのは、規則が要約で落ちたcompactionの後である（#2067の試行1）。新しいsessionでの未達は未観測（試行2は未実施）。有償の試行で新しいsessionが未達なら、`startup`を足すかを見直す。
- timeoutは以前の手順の例と同じ30秒。`resume-context`自身が約10秒で打ち切るため、Host側のtimeoutはNodeが起動できない等の異常にだけ効く。
- 要約は起票の行だけにした。規則が「聞かずに行う」を認めるのは起票だけで、他の行の要約はAgentに範囲外の操作を促しうるため。

## 測定（実測）

環境: macOS 26.7.3、Intel Core i7-1068NG7、Node v20.12.2、git 2.50.1。他のsessionが動いており、load averageは測定中6.3〜6.6（直前の数分は20前後）。`resume-context --hook`へ入力のJSONを渡し、標準入力を閉じた条件で、プロセスの起動から終了までの時間を7回ずつ2組測った（`process.hrtime`）。Nodeの空の起動は約74 ms。

| 対象 | 変更前（base） 中央値 | 変更後 中央値 | 出力 |
|---|---|---|---|
| このrepository（worktree 4件、委任の記録なし） | 612 ms / 780 ms | 667 ms / 757 ms | 1,651 B（変更前後で同じ） |
| 試験用repository（worktree 1件、記録の書き方の例を既定branchに置いた） | 246 ms / 284 ms | 279 ms / 282 ms | 変更前1,507 B → 変更後2,132 B |

- compactionまたは`/clear`の1回あたりの追加時間: このrepositoryで約0.6〜0.8秒（hookの全体。時間の大半は各worktreeの`git status`）。要約のためのgitの読取り1回の差は、上の組の間のばらつき（約30〜170 ms）と区別できなかった。
- 文の量: このrepositoryで1,651 B（1,121文字）、記録と起票の行がある場合2,132 B。tokenの数は数えていない（下の未確認）。日本語の文の目安として1文字あたり約0.7〜1 tokenとすると、約800〜1,100 token、記録ありで約1,000〜1,400 tokenと推定する（推定であり実測ではない）。
- sessionあたり: matcherが`compact|clear`のため、compactionも`/clear`も無いsessionでは0（hookは起動しない）。

## 検証（実行したコマンドと結果）

- `node --test test/test_project_edit_hook.mjs test/test_project_assets.mjs test/test_project_uninstall.mjs test/test_project_read_trigger.mjs test/test_resume_context.mjs test/test_skill_size_cap.mjs test/test_package.mjs test/test_source_quality.mjs`: 144件、成功142、失敗0、skip 2（ファイルシステムがNFCの別名を保たないための既存のskip）。
- `node --test test/test_edit_context.mjs test/test_default_deliberation.mjs test/test_native_probe.mjs`: 35件、すべて成功。
- `node scripts/check-distribution-text.mjs`: 終了コード0、検出なし。
- `npx eslint`（変更したsrc・bin・test）: 終了コード0。
- `skills/asc/SKILL.md`は変更していない（36,494 B）。

足したテスト: 既定の提案と差分（前の2つのhookの後のbyteに対する差分）、1回の書込みで3つを足す、記録、通知、uninstallでの除去、辞退の持続、不正な記録の拒否、手書きの登録（2つのmatcher・local・空）を登録済みとする、`compact`だけ・`startup`だけ・別のeventは数えない、Node・launcherが無くてもcommandが何も出さず0で終わる、CLIの`--no-resume-hook`。`resume-context`は、起票の行の要約、起票以外の行の件数、コードブロックと文の除外、長さと制御文字の上限、5行の上限、本文を読めない・時間切れでの縮退。

## 未確認

- 実Host（Claude Code）で、既定の導入から登録されたhookが`/compact`・自動compaction・`/clear`の後に発火し、要約の行を読んだAgentが聞かずに起票するか（完了の基準2）。記録なし・印なしで挙動が変わらないか（基準3）。別のsessionで有償の試行として行う。
- tokenの実数（Hostが差し込んだ文をどう数えるか）。上の値は推定。
- Windows、Linux、他のNode・gitの版での時間。
- worktreeが多いrepository（20件以上）での時間。`resume-context`は約10秒で打ち切るが、その場合の追加時間は最大で約10秒になる。
