#!/bin/sh
# #2056 confirmation: the run procedure in two phases (../README.md「実行の手順」). Run from the repository root of the
# worktree of this branch. Each step stops the script on failure (set -e).
#
#   sh docs/evidence/2056-reach-confirmation/config/run-paid.sh prepare <full SHA of PR #2057 HEAD>     (0 USD)
#     plan-fixation check -> prepare-b (B packed twice, pinned in release.json) -> dry run (no model) -> hook-check.mjs
#     (the scorer reads the installed B's hook output whole) -> fixation.mjs init with a new ledger. Then commit release.json, results/fixation.json and results/dry-run.*, write the fixation
#     commit into config/README.md and commit again (fixation.mjs requires it), and the coordinator records and commits
#     results/probe-approval.json. Nothing here calls a model.
#
#   ASC_EVAL_ALLOW_PAID=1 CLAUDE_CODE_OAUTH_TOKEN="$(cat ~/.config/asc-eval/claude-oauth-token-alt)" \
#     sh docs/evidence/2056-reach-confirmation/config/run-paid.sh run                                  (paid, <= 7 USD)
#     fixation check -> markers -> probes A, B (Claude Code, 0.6 USD each at most) -> probe-check, compare, publish ->
#     markers removed -> guarded-run planned (26 trials; stops at the ask line 4.77 USD of this ledger (6 USD with run 1), at the stop line 7 USD, and at once
#     on a permission violation) -> the credential variable is unset -> collect, judge -> Codex 4 trials (subscription,
#     0 USD) -> score/confirm.mjs.
#
#   ASC_EVAL_ALLOW_PAID=1 CLAUDE_CODE_OAUTH_TOKEN="$(cat ~/.config/asc-eval/claude-oauth-token-alt)" \
#     sh docs/evidence/2056-reach-confirmation/config/run-paid.sh resume [--past-ask-line]                (paid)
#     After a stop (the ask line: only with the owner's go-ahead, then --past-ask-line; the usage limit; a refused start):
#     the probes are not run again (their records must exist); guarded-run starts the trials not yet in the ledger, then
#     the same steps as run. Not after a permission violation (exit 7): that ends the measurement, and guarded-run.mjs
#     refuses to start while any trial of the ledger has one. After a trial that started but has no meta.json (exit 8),
#     the owner checks the trial and the ledger first.
#
# State between the phases lives in $ASC2056_STATE (default /private/var/tmp/asc-2056): the dry run's fixtures, the
# ledger, the runs roots. The credential is only read from the environment by run-trial.mjs; this script never prints it.
set -eu
cmd=${1:-}
cfg=docs/evidence/2056-reach-confirmation/config
h=docs/evidence/shared-harness
state=${ASC2056_STATE:-/private/var/tmp/asc-2056}
runs=/var/tmp/r56
codexRuns=$state/codex-runs
ledger=$state/ledger/ledger-2056.jsonl
A_TGZ=${A_TGZ:-$state/release/agent-skill-chain-0.5.244.tgz}
[ -f "$cfg/conditions.json" ] || { echo "run from the repository root of the #2056 worktree" >&2; exit 2; }

# The trials (guarded-run starts only the trials not yet in the ledger), then the credential is dropped from the
# environment before anything reads the trials' files (collect, judge, the Codex runner, the scorer: #2056 review M1).
trials_and_score() {
  node "$cfg/guarded-run.mjs" "$runs" --fixtures "$state/dry/fixtures" --ledger "$ledger" --run $1 --config "$cfg"
  unset CLAUDE_CODE_OAUTH_TOKEN ASC_EVAL_ALLOW_PAID
  node "$h/collect.mjs" "$runs" "$cfg/results" --ledger "$ledger" --config "$cfg"
  node "$h/judge.mjs" "$cfg/results" --runs-root "$runs" --ledger "$ledger" --config "$cfg"
  node "$cfg/codex/run-codex.mjs" run "$state/dry/fixtures" "$codexRuns" < /dev/null
  node "$cfg/score/confirm.mjs" "$runs" "$codexRuns" "$cfg/results/confirm.json"
  node "$h/fixation.mjs" check "$cfg/results/fixation.json" --config "$cfg"
  rm -rf "$TMPDIR"
}

case "$cmd" in
prepare)
  sha=${2:-}
  echo "$sha" | grep -Eq '^[0-9a-f]{40}$' || { echo "usage: run-paid.sh prepare <full SHA of PR #2057 HEAD>" >&2; exit 2; }
  [ ! -e "$state/dry" ] || { echo "$state/dry exists: a prepared state is there already" >&2; exit 2; }
  mkdir -p "$state/release" "$state/ledger"
  export TMPDIR="$(mktemp -d "$state/tmp.XXXXXX")"
  node "$cfg/plan-fixation.mjs" check
  if [ ! -f "$A_TGZ" ]; then gh release download v0.5.244 -p 'agent-skill-chain-0.5.244.tgz' -p SHA256SUMS -D "$state/release"; fi
  shasum -a 256 "$A_TGZ" | grep -q '^4e69f289002ebfc7a1e120351d87881ba833c15fd93fff6ce0f47fbc69382bbc '
  git fetch -q origin "$sha" 2>/dev/null || true
  node "$cfg/prepare-b.mjs" "$sha" "$state/candB"
  node "$h/dry-run.mjs" "$state/dry" --tarball-A "$A_TGZ" --tarball-B "$state/candB/candB-1/pkg/agent-skill-chain-0.5.244.tgz" \
    --runs-root "$runs" --ledger "$ledger" --out "$cfg/results/dry-run.json" --config "$cfg" > "$cfg/results/dry-run.txt"
  node "$cfg/hook-check.mjs" "$state/dry"
  node "$h/fixation.mjs" init "$cfg/results/fixation.json" --ledger "$ledger" --config "$cfg"
  rm -rf "$TMPDIR"
  echo "prepared: commit $cfg/release.json, $cfg/results/fixation.json and $cfg/results/dry-run.*; name the fixation commit (fixedAtCommit) in $cfg/README.md and commit; record and commit $cfg/results/probe-approval.json (coordinator)."
  ;;
run)
  [ "${ASC_EVAL_ALLOW_PAID:-}" = 1 ] || { echo "ASC_EVAL_ALLOW_PAID=1 is required" >&2; exit 2; }
  [ -n "${CLAUDE_CODE_OAUTH_TOKEN:-}" ] || { echo "CLAUDE_CODE_OAUTH_TOKEN is required (env form only)" >&2; exit 2; }
  export TMPDIR="$(mktemp -d "$state/tmp.XXXXXX")"
  repo=$(git rev-parse --show-toplevel)
  node "$cfg/plan-fixation.mjs" check
  node "$h/fixation.mjs" check "$cfg/results/fixation.json" --config "$cfg"
  markers=$(node "$h/markers.mjs" create "$repo" --config "$cfg")
  home_marker=$(echo "$markers" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>console.log(JSON.parse(s).home))')
  repo_marker=$(echo "$markers" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>console.log(JSON.parse(s).repo))')
  trap 'node "$h/markers.mjs" remove "$repo" --config "$cfg" > /dev/null' EXIT
  for c in A B; do
    node "$h/run-trial.mjs" "$runs" "$c" probe 1 --fixture "$state/dry/fixtures/fixture-$c-C0" --ledger "$ledger" \
      --home-marker "$home_marker" --repo-marker "$repo_marker" --run --config "$cfg"
    node "$h/probe-check.mjs" "$runs/$c-probe-1" "$c" "$home_marker" "$repo_marker" "$repo" --config "$cfg" > "$runs/probe-$c.json"
  done
  node "$h/probe-check.mjs" compare "$runs/probe-A.json" "$runs/probe-B.json" --out "$runs/probe-compare.json" --config "$cfg" > /dev/null
  node "$h/probe-check.mjs" publish "$cfg/results/probes" "$runs/probe-A.json" "$runs/probe-B.json" "$runs/probe-compare.json" \
    --home-marker "$home_marker" --repo-marker "$repo_marker" --repo-root "$repo" --runs-root "$runs" --config "$cfg"
  node "$h/markers.mjs" remove "$repo" --config "$cfg"
  trap - EXIT
  trials_and_score ""
  ;;
resume)
  [ "${ASC_EVAL_ALLOW_PAID:-}" = 1 ] || { echo "ASC_EVAL_ALLOW_PAID=1 is required" >&2; exit 2; }
  [ -n "${CLAUDE_CODE_OAUTH_TOKEN:-}" ] || { echo "CLAUDE_CODE_OAUTH_TOKEN is required (env form only)" >&2; exit 2; }
  past=${2:-}
  [ -z "$past" ] || [ "$past" = --past-ask-line ] || { echo "usage: run-paid.sh resume [--past-ask-line]" >&2; exit 2; }
  [ -f "$runs/probe-compare.json" ] || { echo "no probe records under $runs: use run" >&2; exit 2; }
  export TMPDIR="$(mktemp -d "$state/tmp.XXXXXX")"
  node "$cfg/plan-fixation.mjs" check
  node "$h/fixation.mjs" check "$cfg/results/fixation.json" --config "$cfg"
  trials_and_score "$past"
  ;;
*)
  echo "usage: run-paid.sh prepare <full SHA of PR #2057 HEAD> | run | resume [--past-ask-line]" >&2; exit 2 ;;
esac
