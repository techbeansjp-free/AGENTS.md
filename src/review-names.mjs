/** The names of the review-run record that the PreToolUse hook reads on many Bash calls in an ASC worktree, in a module
 * without dependencies (#2807: the hook reads them without loading review-evidence and session-request). Those modules
 * re-export them, so every reader still takes them from one place (#2445). */
/** The directory of a worktree's review-run record under its Git directory (<git-dir>/asc-review). */
export const STATE_DIR='asc-review';
/** The record of the worktree's start (worktree-create): its file, schema and the log of earlier starts. */
export const ORIGIN_FILE='origin.json',ORIGIN_SCHEMA='asc-review-origin/v1',ORIGIN_LOG='origins.jsonl';
