#!/bin/sh
# 直近のworkflow runのjobごとに、所要時間（秒）とrunnerの待ち（job作成から開始まで、秒）を集める。GitHub APIの読取りだけ。
# 使い方: ci-durations.sh <run数> <event>  出力: run_id, workflow, head(9桁), job, conclusion, 所要, 待ち（TSV）
set -eu
N=${1:-60}; EVENT=${2:-pull_request}
gh run list --event "$EVENT" --status completed --limit "$N" --json databaseId,workflowName,headSha,conclusion \
 --jq '.[] | "\(.databaseId)\t\(.workflowName)\t\(.headSha[0:9])\t\(.conclusion)"' |
while IFS="$(printf '\t')" read -r id wf sha concl; do
  gh api "repos/{owner}/{repo}/actions/runs/$id/jobs?per_page=100" --jq '.jobs[] | select(.started_at!=null and .completed_at!=null) | "\(.name)\t\(.conclusion)\t\((.completed_at|fromdateiso8601)-(.started_at|fromdateiso8601))\t\((.started_at|fromdateiso8601)-(.created_at|fromdateiso8601))"' |
  while IFS="$(printf '\t')" read -r job jc dur q; do printf '%s\t%s\t%s\t%s\t%s\t%s\t%s\n' "$id" "$wf" "$sha" "$job" "$jc" "$dur" "$q"; done
done
