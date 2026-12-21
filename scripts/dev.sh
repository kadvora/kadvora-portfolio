#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
# Astro 7 checks its own project lock. Never terminate unrelated listeners.
if [[ -f .env ]]; then
  node scripts/project-images.mjs
  exec node --env-file=.env node_modules/.bin/astro dev --host 127.0.0.1 --port 4322 --force
fi
exec npm run dev -- --force
