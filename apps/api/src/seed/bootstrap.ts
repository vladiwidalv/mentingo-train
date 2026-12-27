import "dotenv/config";

import { randomBytes } from "node:crypto";

import { SYSTEM_ROLE_SLUGS } from "@repo/shared";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";

import hashPassword from "src/common/helpers/hashPassword";
import {
  DEFAULT_ADMIN_SETTINGS,
  DEFAULT_GLOBAL_SETTINGS,
} from "src/settings/constants/settings.constants";
import {
  credentials,
  settings,
  tenants,
  userDetails,
  userOnboarding,
  users,
} from "src/storage/schema";
import { settingsToJSONBuildObject } from "src/utils/settings-to-json-build-object";

import { validateOrigin } from "./database-safety";
import { assignSystemRoleToUser, seedSystemRolesForTenant } from "./system-roles";

import type { DatabasePg } from "src/common";

export function bootstrapOptions(env: Record<string, string | undefined>) {
  const origin = validateOrigin(env.CORS_ORIGIN);
  if (!origin.startsWith("https://")) throw new Error("Bootstrap requires an HTTPS origin");
  const email = env.BOOTSTRAP_ADMIN_EMAIL?.trim().toLowerCase();
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error("Set BOOTSTRAP_ADMIN_EMAIL to a valid mailbox");
  }
  return { origin, email };
}

// Never promote an existing user, change a password, or overwrite customised system permissions.
export async function bootstrap(db: DatabasePg, options: ReturnType<typeof bootstrapOptions>) {
  const { origin, email } = options;
  return db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(187043, 1)`);
    const installed = await tx
      .select({ host: tenants.host, managing: tenants.isManaging })
      .from(tenants);
    if (installed.some((t) => t.host === origin && t.managing)) return "already-initialized";

    // Migration 0081 inserts a legacy tenant even in a new database.
    const [existingUser] = await tx.select({ id: users.id }).from(users).limit(1);
    if (existingUser || installed.some((t) => t.host !== "legacy.local" || t.managing)) {
      throw new Error("Refusing to bootstrap an existing installation under another origin");
    }

    const [tenant] = await tx
      .insert(tenants)
      .values({
        name: new URL(origin).hostname,
        host: origin,
        isManaging: true,
      })
      .returning({ id: tenants.id });
    const tenantId = tenant.id;
    await tx.execute(sql`SELECT set_config('app.tenant_id', ${tenantId}, true)`);
    await seedSystemRolesForTenant(tx, tenantId);
    const [user] = await tx
      .insert(users)
      .values({
        tenantId,
        email,
        firstName: "Platform",
        lastName: "Admin",
      })
      .returning({ id: users.id });
    const userId = user.id;
    // The operator sets a real password via the standard, expiring email reset flow.
    await tx.insert(credentials).values({
      tenantId,
      userId,
      password: await hashPassword(randomBytes(32).toString("hex")),
    });
    await tx.insert(userDetails).values({ tenantId, userId, contactEmail: email });
    await tx.insert(userOnboarding).values({ tenantId, userId });
    await assignSystemRoleToUser(tx, userId, tenantId, SYSTEM_ROLE_SLUGS.ADMIN);
    await tx.insert(settings).values([
      { tenantId, settings: settingsToJSONBuildObject(DEFAULT_GLOBAL_SETTINGS) },
      { tenantId, userId, settings: settingsToJSONBuildObject(DEFAULT_ADMIN_SETTINGS) },
    ]);
    return "created";
  });
}

async function main() {
  const options = bootstrapOptions(process.env);
  const url = process.env.MIGRATOR_DATABASE_URL;
  if (!url) throw new Error("MIGRATOR_DATABASE_URL is required");
  const client = postgres(url, { max: 1 });
  try {
    const status = await bootstrap(drizzle(client) as DatabasePg, options);
    console.log("Bootstrap:", status);
  } finally {
    await client.end();
  }
}

if (require.main === module) {
  main().catch(() => {
    console.error(
      "Bootstrap failed. Check migrations, database ownership, HTTPS origin and admin email.",
    );
    process.exitCode = 1;
  });
}
