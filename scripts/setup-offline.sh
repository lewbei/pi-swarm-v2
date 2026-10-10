#!/bin/sh
set -eu

if [ "$(node --version)" != "v22.23.1" ]; then
  echo "Setup requires Node v22.23.1; found $(node --version)." >&2
  exit 2
fi

npm ci --engine-strict --no-audit --no-fund
