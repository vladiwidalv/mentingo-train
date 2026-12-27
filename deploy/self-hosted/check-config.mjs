import { readFileSync } from "node:fs";

// Validate the resolved Compose model in memory. Never print it, even on failure.
const mode = process.argv[2];
const { services } = JSON.parse(readFileSync(0, "utf8"));
const api = services.api.environment;
const admin = services.bootstrap.environment;
const db = services.db.environment;
const errors = [];

function check(ok, name) {
  if (!ok) errors.push(name);
}

function validOrigin(value) {
  try {
    const url = new URL(value);
    return (
      url.origin === value &&
      url.protocol === "https:" &&
      !url.port &&
      url.hostname.includes(".") &&
      !url.hostname.includes("*") &&
      (mode === "test" || !url.hostname.endsWith(".localhost"))
    );
  } catch {
    return false;
  }
}

check(validOrigin(api.CORS_ORIGIN), "MT_HOST");
check(
  validOrigin(api.SCORM_CONTENT_ORIGIN) && api.SCORM_CONTENT_ORIGIN !== api.CORS_ORIGIN,
  "MT_SCORM_HOST",
);
check(services.web.build.args.VITE_API_URL === api.CORS_ORIGIN, "VITE_API_URL");
check(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(admin.BOOTSTRAP_ADMIN_EMAIL), "MT_ADMIN_EMAIL");
const masterKey = Buffer.from(api.MASTER_KEY, "base64");
check(masterKey.length === 32 && masterKey.toString("base64") === api.MASTER_KEY, "MT_MASTER_KEY");
const secrets = [
  db.POSTGRES_PASSWORD,
  db.MT_ADMIN_PASSWORD,
  db.MT_RUNTIME_PASSWORD,
  db.MT_OPS_PASSWORD,
  services.redis.environment.REDISCLI_AUTH,
  api.JWT_SECRET,
  api.JWT_REFRESH_SECRET,
  api.ANALYTICS_SECRET,
];
check(
  secrets.every((v) => /^[a-f0-9]{64}$/.test(v)) && new Set(secrets).size === secrets.length,
  "generated secrets (use init.mjs)",
);
check(
  !api.MIGRATOR_DATABASE_URL && api.DB_ADMIN_URL && api.MIGRATIONS_ON_STARTUP === "false",
  "separate migration job",
);
check(
  !services.db.ports && !services.redis.ports && !services.api.ports,
  "private database, Redis and API ports",
);
if (mode === "pilot") {
  check(!services.mail && !services.storage && !services.bucket, "pilot services");
  check(
    api.EMAIL_ADAPTER === "smtp" && Number(api.SMTP_PORT) > 0 && Number(api.SMTP_PORT) <= 65535,
    "MT_SMTP_PORT",
  );
  check(validOrigin(api.S3_ENDPOINT), "MT_S3_ENDPOINT (HTTPS origin)");
} else {
  check(
    api.EMAIL_ADAPTER === "mailhog" && services.mail && services.bucket && services.storage,
    "test services",
  );
}
if (errors.length) {
  console.error("Invalid settings:", errors.join(", "));
  process.exitCode = 1;
}
