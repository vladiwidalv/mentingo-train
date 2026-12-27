#!/bin/sh
set -eu

case "${1:-server}" in
  server) exec node dist/src/main ;;
  migrate) exec npm run db:migrate:prod ;;
  bootstrap) exec node dist/src/seed/bootstrap.js ;;
  *)
    echo "Usage: entrypoint.sh [server|migrate|bootstrap]. Demo seeds and resets are disabled." >&2
    exit 64
    ;;
esac
