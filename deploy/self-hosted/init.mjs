import { randomBytes } from "node:crypto";
import { writeFileSync } from "node:fs";

const mode = process.argv[2];
if (!["test", "pilot"].includes(mode)) throw new Error("Choose test or pilot");
const test = mode === "test";
const secret = () => randomBytes(32).toString("hex");
const config = {
  MT_BIND: "127.0.0.1",
  MT_HOST: test ? "training.localhost" : "",
  MT_SCORM_HOST: test ? "scorm.localhost" : "",
  MT_ADMIN_EMAIL: test ? "operator@training.localhost" : "",
  MT_PG_PASSWORD: secret(),
  MT_ADMIN_PASSWORD: secret(),
  MT_OPS_PASSWORD: secret(),
  MT_RUNTIME_PASSWORD: secret(),
  MT_REDIS_PASSWORD: secret(),
  MT_JWT_SECRET: secret(),
  MT_JWT_REFRESH_SECRET: secret(),
  MT_MASTER_KEY: randomBytes(32).toString("base64"),
  MT_ANALYTICS_SECRET: secret(),
  MT_SMTP_HOST: test ? "mail" : "",
  MT_SMTP_PORT: test ? "1025" : "465",
  MT_SMTP_USER: test ? "unused" : "",
  MT_SMTP_PASSWORD: test ? "unused" : "",
  MT_SMTP_FROM: test ? "no-reply@training.localhost" : "",
  MT_S3_ENDPOINT: test ? "http://storage.localhost:9000" : "",
  MT_S3_REGION: test ? "us-east-1" : "",
  MT_S3_BUCKET: test ? "training-test" : "",
  MT_S3_KEY: test ? randomBytes(10).toString("hex") : "",
  MT_S3_SECRET: test ? secret() : "",
};
const content =
  Object.entries(config)
    .map(([k, v]) => k + "=" + v)
    .join("\n") + "\n";
try {
  writeFileSync(new URL(".env." + mode, import.meta.url), content, { flag: "wx", mode: 0o600 });
  console.log("Created isolated " + mode + " settings. Back up the secrets before first start.");
} catch (error) {
  if (error.code !== "EEXIST") throw error;
  console.log("Existing settings preserved. See docs/self-hosting.md.");
}
