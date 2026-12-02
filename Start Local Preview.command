#!/bin/zsh
set -eu
cd -- "${0:A:h}"
# Finder launches often omit the two usual macOS Node installation directories.
export PATH="$PWD/.local-tools/node/bin:$PATH:/usr/local/bin:/opt/homebrew/bin"
if ! command -v npm >/dev/null || ! command -v node >/dev/null; then
  print -u2 "Install Node.js 24 for macOS from https://nodejs.org/en/download and reopen this launcher."
  exit 1
fi
if [[ ! -x node_modules/.bin/vinext ]]; then
  npm ci
fi
exec npm run dev
