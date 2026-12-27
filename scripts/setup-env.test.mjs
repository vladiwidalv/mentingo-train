import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import {
  cpSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
  mkdirSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { parseEnv } from "node:util";

function workspace(t) {
  const cwd = mkdtempSync(join(tmpdir(), "mentingo-test-"));
  t.after(() => rmSync(cwd, { force: true, recursive: true }));
  return cwd;
}

test("development initialization preserves both existing files and the encryption key", (t) => {
  const cwd = workspace(t);
  for (const app of ["api", "web"]) {
    const path = "apps/" + app;
    mkdirSync(join(cwd, path), { recursive: true });
    cpSync(path + "/.env.example", join(cwd, path, ".env.example"));
  }
  const run = () =>
    execFileSync(process.execPath, [join(process.cwd(), "scripts/setup-env.mjs")], { cwd });
  const api = join(cwd, "apps/api/.env");
  const web = join(cwd, "apps/web/.env");
  writeFileSync(web, "CUSTOM=keep");
  run();
  const first = readFileSync(api, "utf8");
  assert.equal(Buffer.from(parseEnv(first).MASTER_KEY, "base64").length, 32);
  if (process.platform !== "win32") assert.equal(statSync(api).mode & 0o777, 0o600);
  run();
  assert.ok(readFileSync(api, "utf8") === first);
  assert.equal(readFileSync(web, "utf8"), "CUSTOM=keep");
});

test("test and pilot secrets are separate, private and stable on reinitialization", (t) => {
  const cwd = workspace(t);
  cpSync("deploy/self-hosted/init.mjs", join(cwd, "init.mjs"));
  const run = (mode) => execFileSync(process.execPath, ["init.mjs", mode], { cwd });
  const configs = {};
  for (const mode of ["test", "pilot"]) {
    run(mode);
    const file = join(cwd, ".env." + mode);
    const initial = readFileSync(file, "utf8");
    configs[mode] = parseEnv(initial);
    if (process.platform !== "win32") assert.equal(statSync(file).mode & 0o777, 0o600);
    const result = run(mode);
    assert.ok(readFileSync(file, "utf8") === initial);
    assert.ok(!result.includes(configs[mode].MT_MASTER_KEY));
  }
  assert.equal(configs.pilot.MT_HOST, "");
  assert.equal(configs.pilot.MT_ADMIN_EMAIL, "");
  for (const key of [
    "MT_MASTER_KEY",
    "MT_ADMIN_PASSWORD",
    "MT_RUNTIME_PASSWORD",
    "MT_OPS_PASSWORD",
    "MT_PG_PASSWORD",
    "MT_REDIS_PASSWORD",
    "MT_JWT_SECRET",
    "MT_JWT_REFRESH_SECRET",
  ]) {
    assert.ok(configs.test[key] && configs.pilot[key] && configs.test[key] !== configs.pilot[key]);
  }
});

test("release entrypoint rejects demo and reset commands before starting node", () => {
  for (const command of ["seed", "seed-prod", "db:seed", "reset", "db:truncate-tables"]) {
    const result = spawnSync("sh", ["apps/api/entrypoint.sh", command]);
    assert.equal(result.status, 64);
  }
});
