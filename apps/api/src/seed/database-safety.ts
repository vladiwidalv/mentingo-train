type Env = Record<string, string | undefined>;

export function validateOrigin(value?: string): string {
  let url: URL;
  try {
    url = new URL(value ?? "");
  } catch {
    throw new Error("Missing or invalid tenant origin");
  }
  if (url.origin !== value || !["http:", "https:"].includes(url.protocol)) {
    throw new Error("Use a canonical HTTP(S) tenant origin without a path");
  }
  return url.origin;
}

// Always validate the effective connection, including overrides inherited from the shell.
export function checkDemoTarget(connection: string, env: Env, reset = false) {
  let url: URL;
  try {
    url = new URL(connection);
  } catch {
    throw new Error("Missing or invalid local database URL");
  }
  const e2e = env.E2E === "true";
  const expected = e2e ? "test_db" : "guidebook";
  const allowed =
    ["development", "test", ""].includes(env.NODE_ENV ?? "") &&
    ["postgres:", "postgresql:"].includes(url.protocol) &&
    ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) &&
    (url.port || "5432") === (e2e ? "54321" : "5432") &&
    url.pathname === "/" + expected &&
    !url.search &&
    !url.hash;

  if (!allowed || (reset && !e2e && env.RESET_LOCAL_DATABASE !== expected)) {
    throw new Error("Refusing to reset or seed this database. See docs/development-setup.md.");
  }
  return expected;
}

export function demoTenants(env: Env) {
  const primary = validateOrigin(env.CORS_ORIGIN);
  const items = (env.DEV_TENANT_ORIGINS || primary).split(",").map((s) => validateOrigin(s.trim()));
  if (!items.includes(primary) || new Set(items).size !== items.length) {
    throw new Error("Demo origins must be unique and include CORS_ORIGIN");
  }
  for (const origin of items) {
    const host = new URL(origin).hostname;
    if (host !== "localhost" && !host.endsWith(".localhost") && host !== "127.0.0.1") {
      throw new Error("Demo accounts require a local tenant origin");
    }
  }
  return { primary, items };
}
