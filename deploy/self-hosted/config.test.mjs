import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

test("Compose keeps pilot private and refuses incomplete or mixed configurations", (t) => {
  const cwd = mkdtempSync(join(tmpdir(), "mentingo-compose-"));
  t.after(() => rmSync(cwd, { force: true, recursive: true }));
  for (const file of ["run.sh", "init.mjs", "compose.yaml", "test.yaml", "check-config.mjs"]) {
    cpSync(new URL(file, import.meta.url), join(cwd, file));
  }
  const opts = {
    cwd,
    env: { ...process.env, MT_TAG: "fixture", MT_HOST: "inherited.example.org" },
  };
  const check = (mode) => spawnSync("bash", ["run.sh", mode, "check"], opts).status;
  for (const mode of ["test", "pilot"]) execFileSync(process.execPath, ["init.mjs", mode], opts);
  assert.equal(check("test"), 0);
  assert.notEqual(check("pilot"), 0);
  const path = join(cwd, ".env.pilot");
  const config = readFileSync(path, "utf8")
    .replace(/^MT_HOST=$/m, "MT_HOST=training.example.org")
    .replace(/^MT_SCORM_HOST=$/m, "MT_SCORM_HOST=content.example.net")
    .replace(/^MT_ADMIN_EMAIL=$/m, "MT_ADMIN_EMAIL=admin@example.org")
    .replace(/^MT_S3_ENDPOINT=$/m, "MT_S3_ENDPOINT=https://s3.example.org")
    .replace(/^(MT_[A-Z0-9_]+)=$/gm, "$1=fixture");
  writeFileSync(path, config);
  assert.equal(check("pilot"), 0);
  const model = (mode) =>
    JSON.parse(execFileSync("bash", ["run.sh", mode, "config", "--format", "json"], opts));
  const pilot = model("pilot");
  const local = model("test");
  assert.notEqual(local.name, pilot.name);
  assert.equal(local.services.api.environment.CORS_ORIGIN, "https://training.localhost");
  assert.equal(pilot.services.api.environment.CORS_ORIGIN, "https://training.example.org");
  assert.ok(!pilot.services.api.environment.MIGRATOR_DATABASE_URL);
  assert.ok(!pilot.services.api.environment.POSTGRES_PASSWORD);
  assert.equal(
    pilot.services.bootstrap.depends_on.migrate.condition,
    "service_completed_successfully",
  );
  assert.equal(local.services.api.depends_on.bucket.condition, "service_completed_successfully");
  assert.equal(local.services.api.depends_on.bootstrap.condition, "service_completed_successfully");
  assert.ok(
    Object.keys(pilot.volumes).every((key) => pilot.volumes[key].name !== local.volumes[key].name),
  );
  assert.deepEqual(
    Object.keys(pilot.services).filter((key) => pilot.services[key].ports),
    ["proxy"],
  );
  writeFileSync(path, config.replace("content.example.net", "training.example.org"));
  assert.notEqual(check("pilot"), 0);
  writeFileSync(path, config.replace(/^MT_MASTER_KEY=.*$/m, "MT_MASTER_KEY=broken"));
  assert.notEqual(check("pilot"), 0);
});
