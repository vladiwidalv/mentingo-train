#!/usr/bin/env bash
# Exercises the disposable local stack only. Never pass a pilot host or password.
set -euo pipefail
cd "$(dirname "$0")"
stack() { bash ./run.sh test "$@"; }
stack check
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
stack cp proxy:/data/caddy/pki/authorities/local/root.crt "$tmp/root.crt"
https() {
  curl --noproxy '*' --cacert "$tmp/root.crt" --max-time 12 \
    --resolve training.localhost:443:127.0.0.1 --resolve scorm.localhost:443:127.0.0.1 "$@"
}
https -fsS https://training.localhost/ -o "$tmp/index.html"
grep -qi '<html' "$tmp/index.html"
https -fsS https://training.localhost/api/healthcheck -o "$tmp/health"
grep -q '"status":"ok"' "$tmp/health"
test "$(https -sS -o /dev/null -w '%{http_code}' https://scorm.localhost/api/healthcheck)" = 404
stack exec -T api node /app/ready.cjs
stack exec -T api node <<'NODE'
const { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand } = require("@aws-sdk/client-s3");
const env = process.env;
const client = new S3Client({
  region: env.S3_REGION, endpoint: env.S3_ENDPOINT, forcePathStyle: true,
  credentials: { accessKeyId: env.S3_ACCESS_KEY_ID, secretAccessKey: env.S3_SECRET_ACCESS_KEY },
});
const path = { Bucket: env.S3_BUCKET_NAME, Key: "smoke/" + require("node:crypto").randomUUID() };
(async () => {
  await client.send(new PutObjectCommand({ ...path, Body: "test" }));
  try {
    const data = await client.send(new GetObjectCommand(path));
    if (await data.Body.transformToString() !== "test") throw new Error();
  } finally {
    await client.send(new DeleteObjectCommand(path));
  }
})().catch(() => { console.error("S3 round trip failed"); process.exitCode = 1; });
NODE

# A rerun must preserve all existing accounts, including their passwords.
snapshot() {
  stack exec -T db psql -X -U postgres -d mentingo -At -v ON_ERROR_STOP=1 \
    -c "SELECT id, email FROM users ORDER BY id; SELECT user_id, password FROM credentials ORDER BY user_id;" \
    | openssl dgst -sha256
}
before=$(snapshot)
stack run --rm --no-deps bootstrap
test "$before" = "$(snapshot)"
mail_count() {
  curl --noproxy '*' -fsS http://127.0.0.1:8025/api/v1/messages \
    | node -p "JSON.parse(require('node:fs').readFileSync(0, 'utf8')).total"
}
count=$(mail_count)
https -fsS -H 'Content-Type: application/json' -H 'Origin: https://training.localhost' \
  -d '{"email":"operator@training.localhost"}' \
  https://training.localhost/api/auth/forgot-password -o /dev/null
for i in {1..30}; do
  if [[ $(mail_count) -gt "$count" ]]; then
    echo "Web, API, SCORM isolation, Redis, storage, bootstrap and test inbox passed"
    exit 0
  fi
  sleep 2
done
echo "Password email did not reach Mailpit" >&2
exit 1
