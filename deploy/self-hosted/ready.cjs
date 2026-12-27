// Container readiness goes beyond the public HTTP liveness check.
// Never log connection strings, queries, or client errors from a Docker healthcheck.
const postgres = require("postgres");
const { createClient } = require("redis");

async function check() {
  const sql = postgres(process.env.LMS_DATABASE_URL, { max: 1, connect_timeout: 2 });
  const redis = createClient({
    url: process.env.REDIS_URL,
    socket: { connectTimeout: 2000, reconnectStrategy: false },
  });
  redis.on("error", () => {});
  const [http, rows, pong] = await Promise.all([
    fetch("http://127.0.0.1:3000/api/healthcheck", { signal: AbortSignal.timeout(3000) }),
    sql`SELECT 1 FROM public.tenants WHERE host = ${process.env.CORS_ORIGIN} AND is_managing`,
    redis.connect().then(() => redis.ping()),
  ]);
  if (!http.ok || rows.length !== 1 || pong !== "PONG") throw new Error("Not ready");
}

check().then(
  () => process.exit(0),
  () => process.exit(1),
);
