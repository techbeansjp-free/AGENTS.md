<!-- evidence-summary: Linux では回収中の process が /proc で Z の後に X と読める（500回中44回）。Z だけを終わったと見なす判定が CI の失敗の原因だった -->

# #2586：回収中の process は /proc で Z の後に X と読める

CI の cgroup の試験が「owned descendants remain after SIGTERM」で落ちた原因の記録。

## 結論

Linux では、殺されて親に回収される process の `/proc/<pid>/stat` は、Z の後に X（回収中）を経て消える。start は変わらない。Z だけを「終わった」と見なす判定は、Z を見た直後の再読で X を見ると、同じ process を「動いている」と読む。CI の失敗はこの読み違いで起きた（`src/proc-stat.mjs` の `endedState` が Z と X を終わったと見なす）。

## 付録A：CI の失敗

run 51980222045 attempt 1（linux job、2026-12-27 02:23 JST）。試験は 215ms で失敗した。待ちの上限は5分なので、待ちの loop は「残り無し」を見て終わり、その直後の assertion の再読が同じ pid・start の process を `live:true` と読んだ。

```
✖ Controller termination stops Agent and detached descendants through the transient service cgroup (214.996663ms)
  AssertionError [ERR_ASSERTION]: owned descendants remain after SIGTERM
  actual: [ { pid: 167564, live: true, start: '72097' } ], expected: []
```

## 付録B：Linux での観測（observed.txt）

`docker run --rm -v <この directory>:/p:ro node:24 sh -c 'uname -r; node --version; node /p/probe.mjs 500'` の出力。1行目が kernel、2行目が node の版。各行は、子を SIGKILL して回収する間に別 process が読んだ状態の列（同じ状態の連続は1つにまとめた）と、その間の start が一つだったか（`sameStart`）、およびその回数。500回のうち、Z の後に X を読んだ列が44回あり、どれも start は同じだった。

## 付録C：修正前の判定での失敗（before-fix.txt）

`endedState` を Z だけに戻し、`test/test_test_process_group.mjs` の `running` も Z だけに戻して、`node --test test/test_proc_stat.mjs test/test_test_process_group.mjs` を実行した出力のうち、失敗した試験（`✖`）・assertion・件数の行を抜き出し、`sort -u` で並べ替えたもの（出力の順ではないので、assertion と試験の対応は assertion の文で読む）。後半の3行は、`running` の X の fixture を直した後に `test/test_test_process_group.mjs` だけを同じく実行した出力。修正後はどちらの命令も失敗0で通る。`test/test_proc_stat.mjs` の「the check before #2586」の試験は、同じ列で旧判定が失敗することを常に確かめる。
