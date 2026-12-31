/**
 * #2640 (step 2): the rows of the operations of gh and git that a word filled at run time may choose. Development only:
 * not in the distributed package (package.json "files"). Used by test/test_guard_matrix.mjs, test/test_merge_guard.mjs
 * and scripts/guard-replay.mjs (--synthetic). No row is ever run: the commands are only given to the guards. #2829: the
 * synthetic matrix of writes from outside (writer × path × slot) is gone with the asks it measured.
 */
// #2640 (step 2): the words of gh and git that choose the operation (the command, the subcommand and the options before
// them), filled by the input of xargs, find or parallel or by a command substitution (refused), or by a variable (the
// external-change guard passes it; the merge guard refused it until #2826, which judges only merges written plainly). Each row: {command, base, head,
// merge}: the decision of the external-change guard on main before step 2 (base), and now (head; #2829: it asks for
// nothing, so a row that asked passes), and of the merge guard now (merge; it reads gh only: git rows pass it; #2826: it refuses only a gh pr merge read
// without --match-head-commit). The rows
// of data positions (after the operation, or the value of an option before it) stay as before.
export const OPERATION_ROWS=[
 // gh: a replacement string (-I, -J), a command substitution, the input appended where the operation is
 {command:'echo pr | xargs -I{} gh {} merge 1',base:'pass',head:'deny',merge:'pass'},
 {command:'echo pr | xargs -I % gh % merge 1',base:'pass',head:'deny',merge:'pass'},
 {command:'echo pr | xargs -J% gh % merge 1',base:'pass',head:'deny',merge:'pass'},
 {command:'echo merge | xargs -I{} gh pr {} 1',base:'pass',head:'deny',merge:'pass'},
 {command:'gh "$(echo pr)" merge 1',base:'pass',head:'deny',merge:'pass'},
 {command:'gh `echo pr` merge 1',base:'ask',head:'deny',merge:'pass'},
 {command:'gh pr "$(echo merge)" 1',base:'pass',head:'deny',merge:'pass'},
 {command:'gh -R o/r "$(echo pr)" merge 1',base:'pass',head:'deny',merge:'pass'},
 {command:'cat f | xargs gh',base:'ask',head:'deny',merge:'pass'},
 {command:'echo 1 | xargs gh pr',base:'ask',head:'deny',merge:'pass'},
 {command:'cat f | xargs -I{} gh {}',base:'pass',head:'deny',merge:'pass'},
 {command:'bash -c "echo pr | xargs -I{} gh {} merge 1"',base:'pass',head:'deny',merge:'pass'},
 {command:'echo pr | parallel gh {} merge 1',base:'pass',head:'deny',merge:'pass'},
 {command:'find . -name x -exec gh {} \\;',base:'pass',head:'deny',merge:'pass'},
 {command:'fd x -X gh',base:'pass',head:'deny',merge:'pass'},
 {command:'fd x -x git',base:'pass',head:'deny',merge:'pass'},
 {command:`env -S 'gh "$(echo pr)" merge 1'`,base:'pass',head:'deny',merge:'pass'},
 {command:'gh $((echo pr) ) merge 1',base:'ask',head:'deny',merge:'pass'},
 {command:'gh repo deploy-key "$(echo delete)" 1',base:'pass',head:'deny',merge:'pass'},
 // an option's value that a substitution outside quotes fills: it splits into words, the operation among them
 {command:'gh -R $(echo o/r pr merge 1)',base:'pass',head:'deny',merge:'pass'},
 {command:'git -C $(echo . push --force origin main) status',base:'pass',head:'deny',merge:'pass'},
 // the same in the body of an unquoted ${…} (review N2), and after a $'…' (N1): read from the lexer's record
 {command:'gh -R ${X:-$(echo o/r pr merge 1)}',base:'pass',head:'deny',merge:'pass'},
 {command:'git -C ${D:-$(echo . push --force origin main)} status',base:'pass',head:'deny',merge:'pass'},
 {command:'gh --repo=${X:-$(echo o/r pr merge)} 1',base:'ask',head:'deny',merge:'pass'},
 {command:"gh -R $'\\''$(echo o/r pr merge 1)",base:'pass',head:'deny',merge:'pass'},
 // a variable before the operation or in its place (X='-Ro/r' gives gh another repository): not read
 {command:'gh "$X" pr merge 1',base:'pass',head:'pass',merge:'pass'},
 {command:'gh pr "$X" 1',base:'pass',head:'pass',merge:'pass'},
 {command:'gh $X pr merge 1',base:'ask',head:'pass',merge:'pass'},
 {command:'git "$X" push --force origin main',base:'ask',head:'pass',merge:'pass'},
 // "$@" and "${a[@]}" give a word per item also in double quotes (new initial review M1)
 {command:'set -- pr merge 1; gh "$@"',base:'pass',head:'pass',merge:'pass'},
 {command:'a=(pr merge 1); gh "${a[@]}"',base:'pass',head:'pass',merge:'pass'},
 {command:'gh "$*" view 12',base:'pass',head:'pass',merge:'pass'},
 // the merge guard reads the commands that find -exec, fd -x, parallel and env -S run 
 {command:'find . -name x -exec gh pr merge 1 \\;',base:'pass',head:'pass',merge:'deny'},
 {command:'find . -name x -exec sh -c "gh pr merge 1" \\;',base:'pass',head:'pass',merge:'deny'},
 {command:'echo 1 | parallel gh pr merge {}',base:'pass',head:'pass',merge:'deny'},
 {command:"parallel 'gh pr merge {}' ::: 1",base:'ask',head:'pass',merge:'deny'},
 {command:'fd x -x gh pr merge',base:'pass',head:'pass',merge:'deny'},
 {command:"env -S 'gh pr merge 1'",base:'pass',head:'pass',merge:'deny'},
 {command:'find . -name x -exec gh pr view {} \\;',base:'pass',head:'pass',merge:'pass'},
 // a $'…' in ${…} ends where the shell ends it: the merge after it is read (it passed on main)
 {command:"gh -R ${X:-$'\\''} pr merge 1",base:'pass',head:'pass',merge:'deny'},
 // git: the same forms (a force push, a push to the default branch)
 {command:'echo push | xargs -I{} git {} --force origin main',base:'ask',head:'deny',merge:'pass'},
 {command:'echo push | xargs git',base:'ask',head:'deny',merge:'pass'},
 {command:'git "$(echo push)" --force origin main',base:'ask',head:'deny',merge:'pass'},
 {command:'find . -name x -exec git {} --force \\;',base:'ask',head:'deny',merge:'pass'},
 // as before: data positions, the values of the options before the operation, a variable, gh api (its own table)
 {command:'echo x | xargs -I{} cat {}',base:'pass',head:'pass',merge:'pass'},
 {command:'echo 1 | xargs gh pr view',base:'ask',head:'pass',merge:'pass'},
 {command:'echo 1 | xargs gh pr merge',base:'ask',head:'pass',merge:'deny'},
 {command:'echo a | xargs -I{} gh pr view {}',base:'pass',head:'pass',merge:'pass'},
 {command:'echo f | xargs -I{} git add {}',base:'pass',head:'pass',merge:'pass'},
 {command:'fd x -x git add',base:'pass',head:'pass',merge:'pass'},
 {command:'gh pr view "$(git branch --show-current)"',base:'pass',head:'pass',merge:'pass'},
 {command:'gh pr create --body "$(cat f)"',base:'pass',head:'pass',merge:'pass'},
 {command:'git commit -m "$(cat f)"',base:'pass',head:'pass',merge:'pass'},
 {command:'git push -u origin "$(git branch --show-current)"',base:'pass',head:'pass',merge:'pass'},
 {command:'gh -R "$(echo o/r)" pr view 1',base:'pass',head:'pass',merge:'pass'},
 {command:'git -C "$(pwd)" status',base:'pass',head:'pass',merge:'pass'},
 {command:'git --git-dir="$(git rev-parse --git-common-dir)" log',base:'pass',head:'pass',merge:'pass'},
 {command:'gh --repo="$(echo o/r)" pr view 1',base:'pass',head:'pass',merge:'pass'},
 {command:'gh -R "${X:-$(echo o/r)}" pr view 1',base:'pass',head:'pass',merge:'pass'},
 {command:'gh -R ${X:-"$(echo o/r)"} pr view 1',base:'pass',head:'pass',merge:'pass'},
 // a "…" in a quoted ${…} is quoted again (new initial review M2)
 {command:'gh -R "${R:-"$(echo o/r)"}" pr view 1',base:'pass',head:'pass',merge:'pass'},
 {command:'git -C "${D:-"$(pwd)"}" status',base:'pass',head:'pass',merge:'pass'},
 // a '…' or $'…' in a quoted ${…} is a pair in bash and characters in zsh, dash and POSIX-mode bash: where the two end the
 // word elsewhere the commands after it are not known (re-check N3 and N4: the merge and delete guards refuse)
 {command:`echo "\${X:-$'"'}"; gh pr merge 1 # }"`,base:'pass',head:'pass',merge:'deny'},
 {command:`echo "\${X:-'"'}"; gh pr merge 1 # }"`,base:'pass',head:'pass',merge:'deny'},
 {command:`echo "\${X:-'}"; gh pr merge 1; echo "'}"`,base:'pass',head:'pass',merge:'pass'},
 {command:`echo "\${X:-$'}"; gh pr merge 1; echo "'}"`,base:'pass',head:'pass',merge:'pass'},
 {command:"gh -R \"${X:-'}'}\" pr view 1",base:'pass',head:'pass',merge:'pass'},
 {command:'gh -R $REPO pr view 1',base:'pass',head:'pass',merge:'pass'},
 {command:'gh -R "$REPO" pr view 1',base:'pass',head:'pass',merge:'pass'},
 {command:'gh "--repo=$R" pr view 1',base:'pass',head:'pass',merge:'pass'},
 {command:'find . -name .git -exec git --git-dir={} --work-tree={}/.. status \\;',base:'pass',head:'pass',merge:'pass'},
 {command:'gh browse "$(git rev-parse HEAD)"',base:'pass',head:'pass',merge:'pass'},
 // #2821 (review 001 M2): the replay gives the hook's reader of the values (literal-vars), so this guard reads $X as pr
 // and leaves the merge to the merge guard (merge: deny), as the hook does (#2730)
 {command:'X=pr; gh $X merge 1',base:'pass',head:'pass',merge:'deny'},
 {command:'echo 1 | xargs gh api',base:'ask',head:'pass',merge:'pass'},
];
