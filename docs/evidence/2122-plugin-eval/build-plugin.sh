#!/bin/sh
# 配布物（repoのskills/）を評価用pluginへコピーする。配布物は変更しない。
# symlinkはplugin外を指すため拒否される（loading.md）ので、コピーする。
set -eu
here=$(cd "$(dirname "$0")" && pwd)
src=${1:-$here/../../../skills}
dst=$here/plugin/skills
rm -rf "$dst"
mkdir -p "$dst"
for d in "$src"/*/; do
  [ -f "$d/SKILL.md" ] && cp -R "$d" "$dst/$(basename "$d")"
done
ls "$dst"
