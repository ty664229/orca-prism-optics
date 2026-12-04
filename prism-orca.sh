#!/usr/bin/env bash
# Prism for Orca (macOS / Linux): start Orca with Prism applied.
#   ./prism-orca.sh            start (asks before restarting a running Orca)
#   ./prism-orca.sh status | remove | stop | inject
# Uses Node 22+ when available, otherwise Orca's own runtime.
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SCRIPT="$HERE/injector/prism-orca.mjs"

run() {
  if command -v node >/dev/null 2>&1 && node -e 'process.exit(+process.versions.node.split(".")[0] >= 22 ? 0 : 1)'; then
    node "$SCRIPT" "$@"
  else
    local orca="${PRISM_ORCA_EXE:-}"
    for c in /Applications/Orca.app/Contents/MacOS/Orca "$HOME/Applications/Orca.app/Contents/MacOS/Orca" /opt/Orca/orca-ide; do
      [ -z "$orca" ] && [ -x "$c" ] && orca="$c"
    done
    [ -z "$orca" ] && { echo "Need Node 22+ or Orca installed (set PRISM_ORCA_EXE)."; exit 1; }
    ELECTRON_RUN_AS_NODE=1 "$orca" "$SCRIPT" "$@" --exe "$orca"
  fi
}

if [ $# -gt 0 ]; then
  run "$@"
  exit $?
fi

set +e
run run
code=$?
set -e
if [ $code -eq 2 ]; then
  read -r -p "Orca is running without the DevTools port. Restart it now? [y/N] " answer
  [[ "$answer" =~ ^[Yy] ]] && run run --restart
fi
