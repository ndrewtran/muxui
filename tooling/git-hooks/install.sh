#!/bin/sh
# Copies tooling/git-hooks/pre-push into this clone's shared hooks folder, so every worktree gets it and nothing runs on
# a mere checkout. The root package.json `prepare` script runs it from the repository root on every `pnpm install`.
# A `pnpm verify` run never installs: its runner's install sets MUXUI_SKIP_HOOK_INSTALL, which prints one line and
# stops (the run of a commit older than that runner still installs). An installed hook with a higher `muxui-gate-version` than this source's is left alone (no line
# counts as version 1).
# It never fails an install: every path exits 0. See tooling/audits/repository-policy/README.md, "The gate".
marker='# muxui-gate: the pre-push hook copied by tooling/git-hooks/install.sh'
say() { echo "muxui gate: $1" >&2; }
if [ "${MUXUI_SKIP_HOOK_INSTALL-}" = 1 ]; then
  say 'MUXUI_SKIP_HOOK_INSTALL is set, so the pre-push hook is not installed'
  exit 0
fi
# The hook's whole-number version line, or 1 when it has none.
version() {
  found=$(sed -n 's/^# muxui-gate-version: \([0-9][0-9]*\)$/\1/p' "$1" 2>/dev/null | head -n 1)
  echo "${found:-1}"
}
# A variable exported by a calling hook could point git at another repository.
unset GIT_DIR GIT_WORK_TREE GIT_INDEX_FILE GIT_COMMON_DIR GIT_OBJECT_DIRECTORY GIT_ALTERNATE_OBJECT_DIRECTORIES \
  GIT_CONFIG_PARAMETERS GIT_CONFIG_COUNT GIT_PREFIX GIT_NAMESPACE
# Only at the top level of a git work tree, so a copy of this source inside another repository never installs there.
top=$(git rev-parse --show-toplevel 2>/dev/null) || exit 0
[ "$top" = "$(pwd -P)" ] && [ -f tooling/git-hooks/pre-push ] || exit 0
[ "$(git config --get muxui.gate)" = off ] && exit 0
if [ -n "$(git config --get core.hooksPath)" ]; then
  say 'core.hooksPath is set, so the pre-push hook is not installed'
  exit 0
fi
hooks="$(git rev-parse --path-format=absolute --git-common-dir 2>/dev/null)/hooks" || exit 0
target="$hooks/pre-push"
if { [ -e "$target" ] || [ -L "$target" ]; } && ! grep -qxF "$marker" "$target" 2>/dev/null; then
  say "$target is another hook, so it is left as it is"
  exit 0
fi
if [ -f "$target" ] && [ "$(version "$target")" -gt "$(version tooling/git-hooks/pre-push)" ]; then
  say "$target is version $(version "$target"), newer than this checkout's $(version tooling/git-hooks/pre-push), so it is left as it is"
  exit 0
fi
# A temporary file beside the hook, renamed over it, so a push never runs half a copy.
temporary="$target.$$"
if ! { mkdir -p "$hooks" && cp tooling/git-hooks/pre-push "$temporary" && chmod 755 "$temporary" &&
  mv -f "$temporary" "$target"; } 2>/dev/null; then
  rm -f "$temporary" 2>/dev/null
  say "could not write $target"
fi
exit 0
