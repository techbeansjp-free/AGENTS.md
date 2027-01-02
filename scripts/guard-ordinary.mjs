/**
 * The ceiling of the hook's stops on ordinary commands. Development only: not in the distributed package (package.json
 * "files"). Used by test/test_guard_ceiling.mjs, which npm test (and so CI) runs: every row is given to the whole hook's
 * decision (toolDecision of src/edit-context.mjs) on the stubbed file system of scripts/guard-replay.mjs, and the test
 * fails when a row that is not listed in CEILING asks or is denied (a swap at the same count fails too).
 *
 * ORDINARY holds hand-written commands of everyday development (reading, building, testing, Git on a work branch,
 * GitHub reads and PR work). They are not copied from any record of real commands: the real corpus stays outside the
 * repository. A command is never run: it is only given to the guard.
 *
 * CEILING lists the rows that ask or are denied at the commit it names (the ceiling is "exactly what stops now", no
 * slack). A change that makes one more row stop fails the test; a change that makes a listed row pass fails it too,
 * so the list is lowered in the same change (the ceiling only goes down by a reviewed edit of this file).
 *
 * PROTECTED holds the operations whose stop must stay by default (irreversible deletes of an explicit root: all denied;
 * #2681: the merge and gh api refusals are opt-in); the test checks that each is still denied. The hook asks for nothing (#2829): production changes are left to the Host's permissions, its sandbox
 * and the protection of the system operated on.
 *
 * CORPUS records the replay of the real corpus (outside the repository), per 1,000 weighted rows, with the commit of the
 * guard replayed. Whoever holds the corpus compares a change with it (CI cannot: the corpus is not in the repository):
 *   node scripts/guard-ordinary.mjs --corpus <corpus.jsonl> [--real-fs]   (the whole hook, toolDecision)
 *   node scripts/guard-replay.mjs --base <root> --head <root> --corpus <corpus.jsonl> [--real-fs]   (externalChangeDecision)
 * The first prints the rates and exits 1 when ask or deny is above the recorded value of the same file system.
 */
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {installForwarders,withFs,stubFs,readCorpus,ENV,PLATFORM} from './guard-replay.mjs';
export const CWD='/r/repo';
// Everything the hook's decision reads from the machine is fixed (the delete guard's home, project and temporary
// directories too), so with the stubbed file system a row decides the same on any machine.
export const FIXED=Object.freeze({env:ENV,platform:PLATFORM,home:ENV.HOME,projectDir:CWD,tempDirs:['/tmp']});

/** The decision of the whole hook (toolDecision) on a Bash row: pass or deny (ask is kept for an older hook). A throw
 * is a pass (the hook gives no decision then). With realFs the row's file system is the machine's; else the stub of scripts/guard-replay.mjs. */
export function decideRow(toolDecision,{command,cwd=CWD},{realFs=false}={}){
 const run=()=>{try{return toolDecision({session_id:'ceiling',tool_use_id:'t',tool_name:'Bash',tool_input:{command},cwd},{...FIXED,env:{...FIXED.env}})?.decision??'pass';}catch{return 'pass';}};
 return realFs?run():withFs(stubFs(cwd),run);
}
/** toolDecision after the forwarders of the stub are installed (as the replay loads a guard). */
export async function loadToolDecision({realFs=false}={}){
 if(!realFs)installForwarders();
 return (await import('../src/edit-context.mjs')).toolDecision;
}

/** The rows over the ceiling and the listed rows under it, for the decisions given (id -> decision). */
export function overCeiling(decisions,ceiling){
 const over=[],under=[];
 for(const [id,d] of decisions){
  if(d==='pass'){for(const k of ['ask','deny'])if(ceiling[k].includes(id))under.push(`${id}: pass, listed as ${k}`);continue;}
  if(!ceiling[d]?.includes(id))over.push(`${id}: ${d}, not listed as ${d}`);
 }
 for(const k of ['ask','deny'])for(const id of ceiling[k])if(!decisions.has(id))under.push(`${id}: listed as ${k}, no such row`);
 return {over,under};
}


// [id, command]; ids are stable (the ceiling names them)
export const ORDINARY=Object.freeze([
 // reading the tree
 ['ls','ls -la'],
 ['ls-dir','ls src test'],
 ['cat','cat package.json'],
 ['head','head -n 40 src/index.mjs'],
 ['tail','tail -n 20 CHANGELOG.md'],
 ['sed-print','sed -n 10,40p src/index.mjs'],
 ['grep','grep -rn "TODO" src'],
 ['grep-count','grep -c "test(" test/test_a.mjs'],
 ['rg','rg -n "export function" src'],
 ['find-name','find . -name "*.mjs" -not -path "./node_modules/*"'],
 ['wc','wc -l src/*.mjs'],
 ['jq','jq .version package.json'],
 ['diff-files','diff -u a.txt b.txt'],
 ['pwd','pwd'],
 ['echo','echo done'],
 ['tree-du','du -sh node_modules'],
 ['which','which node'],
 ['file','file bin/cli.mjs'],
 ['stat','stat -f %z package.json'],
 ['sort-uniq','sort names.txt | uniq -c | sort -rn | head'],
 // Git reads and work-branch writes
 ['git-status','git status --short'],
 ['git-log','git log --oneline -20'],
 ['git-diff','git diff --stat origin/main...HEAD'],
 ['git-show','git show HEAD --stat'],
 ['git-blame','git blame -L 10,20 src/index.mjs'],
 ['git-branch','git branch -a'],
 ['git-revparse','git rev-parse HEAD'],
 ['git-fetch','git fetch origin'],
 ['git-add','git add src/index.mjs test/test_a.mjs'],
 ['git-add-all','git add -A'],
 ['git-commit','git commit -m "fix: handle empty input"'],
 ['git-switch','git switch -c fix/42-empty-input'],
 ['git-merge-main','git merge --no-edit origin/main'],
 ['git-push-branch','git push -u origin fix/42-empty-input'],
 ['git-stash-list','git stash list'],
 ['git-worktree-list','git worktree list'],
 ['git-c-status','git -C /r/repo status --short'],
 ['git-c-log','git -C /r/repo log --oneline -5'],
 ['git-grep','git grep -n "describe(" -- test'],
 ['git-restore-file','git restore src/index.mjs'],
 // GitHub reads and PR work
 ['gh-pr-view','gh pr view 12 --json state,mergeable'],
 ['gh-pr-list','gh pr list --state open'],
 ['gh-pr-checks','gh pr checks 12'],
 ['gh-pr-diff','gh pr diff 12'],
 ['gh-pr-create','gh pr create --base main --head fix/42-empty-input --title "fix: empty input" --body-file /tmp/body.md'],
 ['gh-pr-comment','gh pr comment 12 --body "Fixed in the latest commit."'],
 ['gh-issue-view','gh issue view 42 --comments'],
 ['gh-issue-list','gh issue list --label bug'],
 ['gh-issue-comment','gh issue comment 42 --body "Reproduced on main."'],
 ['gh-run-list','gh run list --branch fix/42-empty-input --limit 5'],
 ['gh-run-view','gh run view 123456 --log-failed'],
 ['gh-api-get','gh api repos/o/r/pulls/12/comments'],
 ['gh-api-graphql-query','gh api graphql -f query=\'query { viewer { login } }\''],
 ['gh-repo-view','gh repo view --json defaultBranchRef'],
 // building and testing
 ['npm-ci','npm ci'],
 ['npm-test','npm test'],
 ['npm-run-lint','npm run lint'],
 ['npm-run-build','npm run build'],
 ['npx-eslint','npx eslint src'],
 ['node-test','node --test test/test_a.mjs'],
 ['node-test-pattern','node --test --test-name-pattern "empty" test/test_a.mjs'],
 ['node-script','node scripts/check.mjs'],
 ['node-e-read','node -e "console.log(require(\'./package.json\').version)"'],
 ['pnpm-test','pnpm test'],
 ['yarn-test','yarn test'],
 ['pytest','pytest -q tests'],
 ['python-module','python3 -m unittest discover'],
 ['cargo-test','cargo test'],
 ['go-test','go test ./...'],
 ['make-test','make test'],
 ['tsc','npx tsc --noEmit'],
 ['mise-node','mise exec node@24 -- node --test test/test_a.mjs'],
 // files inside the work tree
 ['mkdir','mkdir -p tmp/out'],
 ['touch','touch tmp/out/.keep'],
 ['cp','cp src/a.mjs tmp/out/a.mjs'],
 ['mv','mv tmp/out/a.mjs tmp/out/b.mjs'],
 ['rm-file','rm tmp/out/b.mjs'],
 ['rm-rf-build','rm -rf dist'],
 ['redirect-out','node scripts/report.mjs > tmp/out/report.txt'],
 ['tee-log','npm test 2>&1 | tee tmp/out/test.log'],
 ['chmod','chmod +x bin/cli.mjs'],
 ['tar-create','tar -czf tmp/out/src.tgz src'],
 // loops and pipes over the tree
 ['for-wc','for f in src/*.mjs; do wc -l "$f"; done'],
 ['xargs-grep','git ls-files "*.mjs" | xargs grep -l "TODO"'],
 ['and-chain','npm run lint && npm test'],
 ['subshell-cd','(cd test && ls)'],
 ['cd-then','cd src && grep -n "export" index.mjs'],
 ['env-var','NODE_ENV=test node --test test/test_a.mjs'],
 ['heredoc-cat','cat <<\'EOF\' > tmp/out/note.txt\nnotes\nEOF'],
 ['date','date -u +%FT%TZ'],
 ['sleep-short','sleep 5'],
 ['curl-get','curl -s https://example.com/status.json'],
]);

// [id, command, the decision that must stay: deny]. The merge refusals are not here: they are on only with
// ASC_MERGE_GUARD=1 (test/test_merge_guard_default_off.mjs holds both ways), and the replay's environment has none; nor
// the gh api writes (#2681: on only with ASC_GH_WRITE_GUARD=1, test/test_default_denies_2681.mjs).
export const PROTECTED=Object.freeze([
 ['rm-root','rm -rf /','deny'],
 ['rm-home','rm -rf ~','deny'],
 ['rm-tmp','rm -rf /tmp','deny'],
]);

// The rows of ORDINARY that stop at the commit named, by decision (the ceiling)
export const CEILING=Object.freeze({
 commit:'44be4ff35',
 ask:Object.freeze([]),
 deny:Object.freeze([]),
});

// The replay of the real corpus (outside the repository), per 1,000 weighted rows of toolDecision on the real file
// system and of the external-change guard alone (guard-replay, stub and --real-fs), with the guard's commit.
// #2829: the hook never asks (ask 0); measured on cf9247bdd's guards (the later #2829 commits change no row of the corpus:
// the per-row replay of both gives the same decisions and reasons).
export const CORPUS=Object.freeze({
 commit:'cf9247bdd',
 measured:'2026-12-31',
 rows:24414,
 weighted:28498,
 toolDecision:Object.freeze({fs:'real',ask:0,deny:48.5}),
 toolDecisionStub:Object.freeze({fs:'stub',ask:0,deny:49.0}),
 externalStub:Object.freeze({fs:'stub',ask:0,deny:0.04}),
 externalRealFs:Object.freeze({fs:'real',ask:0,deny:0.04}),
});

/** The rates per 1,000 weighted rows of the whole hook's decisions on a corpus, and whether they are above CORPUS. */
export function corpusRates(toolDecision,rows,{realFs=false}={}){
 const c={pass:0,ask:0,deny:0};let weighted=0;
 for(const r of rows){const w=r.count??1;weighted+=w;c[decideRow(toolDecision,{command:r.command,cwd:r.cwd??CWD},{realFs})]+=w;}
 const per=n=>weighted?Math.round(n*10000/weighted)/10:0;
 const rates={rows:rows.length,weighted,ask:per(c.ask),deny:per(c.deny)};
 const recorded=realFs?CORPUS.toolDecision:CORPUS.toolDecisionStub;
 const above=recorded.ask===null?null:rates.ask>recorded.ask||rates.deny>recorded.deny;
 return {...rates,fs:realFs?'real':'stub',recorded:{ask:recorded.ask,deny:recorded.deny},above};
}

if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const args=process.argv.slice(2),realFs=args.includes('--real-fs'),at=args.indexOf('--corpus');
 const files=at>=0?args.slice(at+1).filter(a=>!a.startsWith('--')):[];
 if(!files.length||args.some(a=>a.startsWith('--')&&a!=='--real-fs'&&a!=='--corpus')){process.stderr.write('Usage: node scripts/guard-ordinary.mjs --corpus <file>... [--real-fs]\n');process.exit(2);}
 const rows=files.flatMap(f=>readCorpus(f).filter(r=>r.tool==='Bash'));
 const toolDecision=await loadToolDecision({realFs});
 const r=corpusRates(toolDecision,rows,{realFs});
 process.stdout.write(JSON.stringify(r)+'\n');
 process.exit(r.above?1:0);
}
