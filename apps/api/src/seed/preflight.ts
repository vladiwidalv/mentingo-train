import "dotenv/config";

import { checkDemoTarget, demoTenants } from "./database-safety";

if (process.env.E2E === "true") throw new Error("Run local setup outside E2E mode");
const required = [
  "DATABASE_URL",
  "CORS_ORIGIN",
  "SCORM_CONTENT_ORIGIN",
  "REDIS_URL",
  "JWT_SECRET",
  "JWT_REFRESH_SECRET",
  "JWT_EXPIRATION_TIME",
  "MASTER_KEY",
  "EMAIL_ADAPTER",
  "SMTP_HOST",
  "SMTP_PORT",
  "SMTP_EMAIL_FROM",
];
const missing = required.filter((key) => !process.env[key]?.trim());
if (missing.length) throw new Error("Missing local settings: " + missing.join(", "));
for (const key of ["DATABASE_URL", "MIGRATOR_DATABASE_URL", "LMS_DATABASE_URL"]) {
  checkDemoTarget(process.env[key] || process.env.DATABASE_URL || "", process.env);
}
demoTenants(process.env);
const key = process.env.MASTER_KEY || "";
const bytes = Buffer.from(key, "base64");
if (bytes.length !== 32 || key !== bytes.toString("base64")) {
  throw new Error("Expected a base64-encoded 32-byte MASTER_KEY in apps/api/.env");
}
