import { bootstrapOptions } from "./bootstrap";
import { checkDemoTarget, demoTenants, validateOrigin } from "./database-safety";

const dev = "postgres://localhost:5432/guidebook";
const testDb = "postgresql://test_user@127.0.0.1:54321/test_db";
const origin = "https://tenant1.lms.localhost";
const testEnv = { NODE_ENV: "test", E2E: "true" };

describe("database targets", () => {
  it("allows local demo setup but requires separate reset confirmation", () => {
    expect(checkDemoTarget(dev, {})).toBe("guidebook");
    expect(() => checkDemoTarget(dev, {}, true)).toThrow();
    expect(checkDemoTarget(dev, { RESET_LOCAL_DATABASE: "guidebook" }, true)).toBe("guidebook");
  });

  it("isolates the E2E runner from development", () => {
    expect(checkDemoTarget(testDb, testEnv, true)).toBe("test_db");
    expect(() => checkDemoTarget(dev, testEnv, true)).toThrow();
    expect(() => checkDemoTarget(testDb, {}, true)).toThrow();
  });

  it.each([
    "",
    "postgres://db/guidebook",
    "postgres://localhost/pilot",
    "postgres://localhost:6432/guidebook",
    "postgres://localhost:5432/guidebook?host=remote",
    "https://localhost/guidebook",
  ])("rejects %s", (url) => {
    expect(() => checkDemoTarget(url, { RESET_LOCAL_DATABASE: "guidebook" }, true)).toThrow();
  });

  it.each(["staging", "production"])(
    "rejects demo accounts in %s even with E2E flags",
    (NODE_ENV) => {
      expect(() => checkDemoTarget(testDb, { ...testEnv, NODE_ENV })).toThrow();
      expect(() =>
        checkDemoTarget(dev, { NODE_ENV, RESET_LOCAL_DATABASE: "guidebook" }, true),
      ).toThrow();
    },
  );

  it("validates the entire local tenant list before touching the database", () => {
    expect(demoTenants({ CORS_ORIGIN: origin }).items).toEqual([origin]);
    for (const list of [
      "https://other.localhost",
      origin + "," + origin,
      origin + ",https://example.com",
    ]) {
      expect(() => demoTenants({ CORS_ORIGIN: origin, DEV_TENANT_ORIGINS: list })).toThrow();
    }
  });

  it.each(["", origin + "/", origin + "?a=2", "file:///test", "https://account@test.localhost"])(
    "rejects malformed or ambiguous origin %s",
    (value) => {
      expect(() => validateOrigin(value)).toThrow();
    },
  );

  it("requires HTTPS and an administrator mailbox", () => {
    const env = { CORS_ORIGIN: origin, BOOTSTRAP_ADMIN_EMAIL: " Operator@Example.com " };
    expect(bootstrapOptions(env)).toEqual({ origin, email: "operator@example.com" });
    expect(() => bootstrapOptions({ ...env, CORS_ORIGIN: "http://example.com" })).toThrow();
    expect(() => bootstrapOptions({ ...env, BOOTSTRAP_ADMIN_EMAIL: "invalid" })).toThrow();
  });
});
