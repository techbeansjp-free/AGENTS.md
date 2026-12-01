#!/bin/sh
# #1969のcommentが参照した上流Issue・releaseの現在の状態を読み取る（GitHub APIの読取りだけ）。
set -eu
for n in 17312 12516 14053 17508 5931; do gh api repos/rust-lang/cargo/issues/$n --jq '"rust-lang/cargo#\(.number)\t\(.state)/\(.state_reason)\t\(.updated_at)\t\(.title)"'; done
gh api repos/mozilla/sccache/releases/latest --jq '"mozilla/sccache latest\t\(.tag_name)\t\(.published_at)"'
gh api repos/rust-lang/rust/releases/latest --jq '"rust-lang/rust latest\t\(.tag_name)\t\(.published_at)"' 2>/dev/null || echo "rust-lang/rust releases: 取得不可"
gh api repos/rui314/mold/releases/latest --jq '"rui314/mold latest\t\(.tag_name)\t\(.published_at)"'
gh api repos/LukeMathWalker/cargo-chef/releases/latest --jq '"cargo-chef latest\t\(.tag_name)\t\(.published_at)"'
