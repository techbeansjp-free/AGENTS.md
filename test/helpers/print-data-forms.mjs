// #2295 (review H1): statements that break a condition under which the arguments of echo and printf are data
// (printData, src/bash-writes.mjs), shared by the guards' tests. X stands for a command the rebound name would run.
// Each line before a command with data in the arguments of echo or printf keeps the decision from before #2295 (ask or
// deny): the name is rebound (an alias, a function, their tables, however spelled), code is read from a file, a variable
// that a child shell reads at its start is set (also through printf, a loop or read), or the text is not the simple form
// (a here-document, a comment, a control character).
export const BREAKS_DATA=[
 // review H1: brace expansion, the alias tables of bash and zsh, a . that is not the first word
 '{ali,}as echo=X','BASH_ALIASES[echo]=X','galiases[echo]=X','X=1 . ./f','case a in a) . ./f;; esac','time -p . ./f','command -p . ./f',
 // the same kind: other spellings of the alias and function builtins and tables
 'alias echo=X','aliases[echo]=X','functions[echo]=X','[a]lias echo=X','ali?s echo=X','ALIAS echo=X',"a\\\nlias echo=X",'\\a\\l\\i\\a\\s echo=X','~/alias echo=X',
 'echo() X','function echo { X; }','echo () { X; }','set -A aliases echo X','autoload echo','unset -f echo','enable -n echo','hash -p /bin/sh echo',
 // a modifier or a compound command before the builtin, code read from elsewhere, code run later
 'noglob alias echo=X','- alias echo=X','builtin alias echo=X','exec alias echo=X','! alias echo=X','{ alias echo=X; }','(alias echo=X)','coproc alias echo=X',
 'eval alias echo=X','. ./f','if . ./f; then :; fi','trap X DEBUG','emulate sh -c X','sched +1 X','r','fc -e -','print -z X',
 'shopt -s expand_aliases','setopt aliases','export -f echo','typeset -f echo',
 // a variable set without an assignment word (zsh and ksh evaluate a numeric argument of printf, of test and of let)
 "printf '%d' HOME=5","printf '%s %d' a HOME=5",'printf -v HOME /x','for HOME in /x; do :; done','read HOME','let HOME=5','test HOME=5 -eq 5',
 // an assignment, also through env
 'BASH_ENV=f','ZDOTDIR=/x','env BASH_ENV=f true',
 // not the simple form: a here-document, a comment, a control character
 'echo x <<E\nE','x #c','x\rb',
];
