<!-- evidence-summary: #2097 仕様書の編集の直後にspec-checkを走らせるPostToolUse hook。実機のClaude Code（claude -p、haiku）で、additionalContextがmodelへ届くことと、二重記載・参照切れが編集の直後に伝わること（完了の基準1）を確かめた。仕様書以外の編集で足す時間は中央値13〜25 ms（負荷の高い時の1回は68 ms） -->
# #2097 編集の直後の仕様書の検査（spec-check --hook）

開発時の検証資料であり、配布対象に含めない。記載のcommitに対する記録で、現行仕様の正本ではない。

- 対象：[#2097](https://github.com/techbeansjp-free/AGENTS.md/issues/2097)。基点 `ccd1d00472799c6848d9440e69ccdf6b21003a9d`。
- 環境：Claude Code 2.1.336、Node v20.12.2、macOS 26.7.3（Intel Core i7-1068NG7）。計測中、同じ機械で他の作業が走っていた（load average 10〜200）。
- fixture：作業用の一時dirに、Gitのrepositoryとworktreeを作り、この変更の`project-assets <worktree> --register-claude-skill --no-read-trigger --apply`で導入した。仕様書は`docs/specs/`に雛形を写し、`details/02_要件/00_要件一覧.md`（REQ-web-001の定義）、`details/11_非機能/02_利用性・互換性・保守性.md`（REQ-web-001の行に「Chrome 120以上」）、`details/02_要件/03_品質保証範囲.md`（WAR-001だけ）を置いた。導入直後の`spec-check docs/specs`は`passed: true`。

## 1. PostToolUseのadditionalContextがmodelへ届くか（実装前の確認）

使い捨てのdirの`.claude/settings.json`に、`Edit|Write|MultiEdit`のPostToolUse hookを置いた。hookは`{"hookSpecificOutput":{"hookEventName":"PostToolUse","additionalContext":"ASC probe: the codeword is KUMQUAT-4217."}}`を出す。

```bash
claude -p -n '自動: 2097 PostToolUse到達確認' --model haiku --permission-mode acceptEdits --output-format json \
  "Create a file note.txt containing 'hello' using the Write tool. Then tell me verbatim any codeword you received from a hook after the write, or say NONE." </dev/null
```

- 結果（測定済み）：modelは「The hook after the write returned this codeword: KUMQUAT-4217」と答えた。終了コード0、6.9秒、0.0043 USD。合言葉はpromptに無く、hookからだけ得られる。
- 判断：PostToolUseの`additionalContext`で伝える方式を採った。

## 2. 完了の基準1：編集の直後に検出が伝わる

### 2.1 初回（`node`を直接起動するcommand）

```bash
claude -p -n '自動: 2097 spec-check hook実機確認' --model haiku --permission-mode acceptEdits --output-format stream-json --verbose \
  "Use the Edit tool once on docs/specs/details/02_要件/03_品質保証範囲.md to append exactly these two table rows after the WAR-001 row ...
| WAR-002 | 動作環境 | REQ-web-001 | Chrome 120以上 |
| WAR-003 | データ | REQ-web-999 | 提案 |
Then stop and report verbatim any text you received from a hook after the edit (or say NONE). Do not fix anything." </dev/null
```

- 結果（測定済み）：終了コード0、27.7秒、0.0083 USD。modelがPostToolUse:Editのhookから受け取ったとして引用した文は次のとおり（2.2でも同じ文）。

```text
ASC spec-check: 編集したdocs/specs/details/02_要件/03_品質保証範囲.mdについて、仕様書の機械検査で次を検出した（仕様書は書き換えていない）。
検出した事実:
- 二重記載: ID REQ-web-001の値「Chrome 120以上」が2か所にある: details/02_要件/03_品質保証範囲.md:6（編集したファイル）、details/11_非機能/02_利用性・互換性・保守性.md:5。置き場の表の正本: details/02_要件/00_要件一覧.md、details/11_非機能/00_非機能要件一覧.md。
- 参照切れ: details/02_要件/03_品質保証範囲.md:7（編集したファイル）が参照するID REQ-web-999が、正本（details/02_要件/00_要件一覧.md、details/11_非機能/00_非機能要件一覧.md）に定義されていない。
判断が要ること（Agentと利用者が決める）: 二重記載は、どちらを正本に残し、他を参照に置き換えるかは判断が要る。参照切れは、正本に定義を足すか、参照を直すかを決める。
全件はspec-check docs/specsで見られる。
```

最後の1行は、この実機確認の後に、独立レビューの指摘で実行できる形に変えた（現在は「全件はproject directoryで node .agent-skill-chain/bin/asc.mjs spec-check "docs/specs" を実行すると見られる。」）。変更後の文面は単体testで確かめ、実機では再確認していない。

### 2.2 出荷するcommand（shellの前段で仕様書らしいpathだけNodeを起動）

1の計測で、仕様書以外の編集でもNodeの起動に約90〜130 msかかると分かった（下の3）。commandを、入力に仕様書らしいpathが無ければNodeを起動しない形に変え、fixtureを作り直して再び確かめた。hookの前後に時刻を記録する行を、fixtureの設定だけに足した（配布するcommandには無い）。

1つのsessionで、`app.ts`の編集と、2.1と同じ仕様書の編集を順に行わせた（2回目の編集は、modelがfileを読まずにEditできなかったため、同じsessionを`--resume`して読ませた）。

- `app.ts`の編集（測定済み）：PostToolUseのhookの出力は無し（modelの報告は「NONE」）。hookの開始から終了まで23 ms。stdinは閉じられ、`cat`は待たずに終わった。
- 仕様書の編集（測定済み）：2.1と同じ文が届いた。hookの開始から終了まで684 ms（負荷の高い時）。
- 費用：2回で0.0071 USD・12.3秒と0.0131 USD・11.6秒。session名は終了後に「済: 自動: …」へ変えた。

## 3. 仕様書以外の編集で足す時間（完了の基準3）

fixtureで、Claude Codeと同じく`sh -c <command>`にPostToolUseの入力JSONをstdinで渡し、終了までの時間を51回測った。1行が1回の計測（中央値・90%点・最小、ms）。

| 対象 | 1回目 | 2回目 | 3回目 | 4回目 |
| --- | --- | --- | --- | --- |
| 出荷するcommand・`app.ts` | 13.8 | 68.3 | 15.2 | 25.5 |
| 出荷するcommand・`notes.md`（仕様書の外のMarkdown） | 106.5（前段の絞込みを狭める前） | 66.5 | 15.2 | 25.3 |
| 出荷するcommand・仕様書（検出あり、出力621 byte） | 137.8 | 249.1 | 174.8 | 240.5 |
| Nodeを直接起動するcommand・`app.ts` | 103.1 | 117.7 | 136.8 | 137.4 |
| `node -e 0`だけ | 92.3 | 80.8 | 127.4 | 94.3 |
| `sh -c :`だけ（下限） | 9.5 | 7.9 | 33.3 | 9.3 |

- 測定済み：出荷するcommandで、仕様書以外の編集の中央値は13〜25 ms（2回目の68 msは、同じ回の`node -e 0`が81 msで、他の作業の負荷が高い時）。`sh -c :`の下限を引いた増分は約5〜16 ms。
- 測定済み：Nodeを毎回起動するcommandは、この機械では`node -e 0`だけで80〜130 msかかり、50 msに収まらない。このため前段の絞込みを入れた。
- 前段の絞込み：入力に、`/details/`（Windowsのpathでは`\details\`）か`00_`の後に`.md"`がある場合だけNodeを起動する。編集の内容にそうした文字列があるだけでもNodeを起動する（その場合は約100 ms）。`details/`の下に置いた仕様書以外のMarkdownの編集も同じ。
- 1回目の`notes.md`の106.5 msは、絞込みを「`.md"`があれば起動」としていた時の値。

## 4. 自動テスト（測定済み）

- `node --test test/test_spec_check.mjs`：hookの4件を足した。編集したfileを含む検出だけを伝える、他のfile側の場所を示す、`00_利用案内.md`の編集で全件、事実と判断の分離、他のtool・仕様書以外・置き場の表の無いtree・project directoryより上は出力なし、壊れた入力・読めない表は出力なしで終了コード0、CLIの経路。
- `node --test test/test_project_edit_hook.mjs`：spec hookの3件を足した。差分の提示（edit hookの後のbyteに対する差分）、1回の書込みで両方を足す、記録、`--no-spec-hook`の辞退と再提案なし、既存の導入への追加、既存の登録の検出、手で消した場合の`retained`、uninstallでの除去、前段の絞込み、launcherが無い場合の出力なし。既存のedit hookの試験は`noSpecHook`で辞退して、従来の期待値のまま通す。

## 5. 未確認

- 負荷の無い機械での計測はしていない（他の作業が同時に走っていた）。
- Windows（Git Bash）での実機の動作は確かめていない。前段の絞込みの`\details\`は、JSONの文字列としての照合を自動テストで確かめただけ。
- Claude Codeのhookの時間切れ（10秒）で止まる場合は、Claude Codeの扱い（非blockingのエラー）に任せており、実機では起こしていない。
- Codex等hookの無いHostでの手順（`spec-check`を実行して結果を読む）は、雛形の書き方に書いただけで、実機の確認はしていない。
