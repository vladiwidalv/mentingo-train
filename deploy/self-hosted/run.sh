#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")"
mode=${1:-}
case "$mode" in
  test|pilot) shift ;;
  *) echo "Usage: bash deploy/self-hosted/run.sh test|pilot <compose command>" >&2; exit 64 ;;
esac
if [[ ! -f .env.$mode ]]; then
  echo "Missing .env.$mode. Run node deploy/self-hosted/init.mjs $mode first." >&2
  exit 1
fi

# Do not let a previously exported pilot password or hostname override test defaults.
for key in "${!MT_@}"; do
  if [[ "$key" != MT_TAG ]]; then unset "$key"; fi
done
if [[ -z "${MT_TAG:-}" ]]; then
  MT_TAG="$(git rev-parse --short=12 HEAD)" || { echo "Set MT_TAG to a release identifier." >&2; exit 1; }
fi
export MT_TAG="$mode-$MT_TAG"
files=(-f compose.yaml)
if [[ "$mode" == test ]]; then files+=(-f test.yaml); fi
if command -v docker >/dev/null; then
  compose=(docker compose)
else
  compose=(docker-compose)
fi
compose+=(-p "mentingo-$mode" --env-file ".env.$mode" "${files[@]}")
case "${1:-}" in
  up|start|run|build|check)
    "${compose[@]}" config --format json | node check-config.mjs "$mode"
    if [[ "$1" == check ]]; then echo "Configuration validated for $mode"; exit 0; fi
    ;;
esac
exec "${compose[@]}" "$@"
