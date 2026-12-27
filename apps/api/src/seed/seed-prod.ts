import { faker } from "@faker-js/faker";
import { SYSTEM_ROLE_SLUGS, type SystemRoleSlug, requireDefined } from "@repo/shared";
import * as dotenv from "dotenv";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";

import hashPassword from "../common/helpers/hashPassword";
import { credentials, userDetails, users } from "../storage/schema";

import { checkDemoTarget, validateOrigin } from "./database-safety";
import { insertGlobalSettings, insertOnboardingData, insertUserSettings } from "./seed";
import {
  assignSystemRoleToUser,
  ensureSeedTenant,
  seedSystemRolesForTenant,
  seedTruncateAllTables,
  seedUserRoleGrantSql,
} from "./seed-helpers";

import type { DatabasePg, UUIDType } from "../common";

dotenv.config({ path: "./.env" });

if (!("DATABASE_URL" in process.env) && !("MIGRATOR_DATABASE_URL" in process.env)) {
  throw new Error("MIGRATOR_DATABASE_URL or DATABASE_URL not found on .env");
}

const connectionString = requireDefined(
  process.env.MIGRATOR_DATABASE_URL || process.env.DATABASE_URL,
  "MIGRATOR_DATABASE_URL or DATABASE_URL is required",
);
const sql = postgres(connectionString);
const db = drizzle(sql) as DatabasePg;

type SeedProductionOptions = {
  shouldRequirePasswordChange?: boolean;
};

async function createOrFindUser(
  email: string,
  password: string,
  userData: any,
  roleSlug: SystemRoleSlug,
  shouldRequirePasswordChange: boolean,
) {
  const [existingUser] = await db.select().from(users).where(eq(users.email, email));

  if (existingUser) {
    if (roleSlug === SYSTEM_ROLE_SLUGS.ADMIN || roleSlug === SYSTEM_ROLE_SLUGS.CONTENT_CREATOR) {
      await insertUserDetailsIfMissing(existingUser.id, existingUser.tenantId, existingUser.email);
    }

    await assignSystemRoleToUser(db, existingUser.id, existingUser.tenantId, roleSlug);

    return existingUser;
  }

  const [newUser] = await db.insert(users).values(userData).returning();
  await insertCredential(newUser.id, userData.tenantId, password, shouldRequirePasswordChange);
  await insertOnboardingData(newUser.id, userData.tenantId);

  if (roleSlug === SYSTEM_ROLE_SLUGS.ADMIN || roleSlug === SYSTEM_ROLE_SLUGS.CONTENT_CREATOR) {
    await insertUserDetailsIfMissing(newUser.id, userData.tenantId, newUser.email);
  }

  await assignSystemRoleToUser(db, newUser.id, userData.tenantId, roleSlug);

  return newUser;
}

async function insertUserDetailsIfMissing(userId: UUIDType, tenantId: UUIDType, email: string) {
  await db
    .insert(userDetails)
    .values({
      userId,
      tenantId,
      contactEmail: email,
    })
    .onConflictDoNothing({ target: userDetails.userId });
}

async function insertCredential(
  userId: UUIDType,
  tenantId: UUIDType,
  password: string,
  shouldRequirePasswordChange: boolean,
) {
  const credentialData = {
    id: faker.string.uuid(),
    userId,
    password: await hashPassword(password),
    requiresPasswordChange: shouldRequirePasswordChange,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    tenantId,
  };
  return (await db.insert(credentials).values(credentialData).returning())[0];
}

export async function seedProduction({
  shouldRequirePasswordChange = true,
}: SeedProductionOptions = {}) {
  if (process.env.E2E !== "true") throw new Error("Demo accounts are restricted to E2E");
  checkDemoTarget(connectionString, process.env, true);
  const origin = validateOrigin(process.env.CORS_ORIGIN);
  try {
    await seedTruncateAllTables(db);
    await seedUserRoleGrantSql(db);
    const tenant = await ensureSeedTenant(db, {
      name: "Default Tenant",
      host: origin,
      isManaging: true,
    });

    const tenantId = tenant.id;
    await seedSystemRolesForTenant(db, tenantId);

    const adminUser = await createOrFindUser(
      "admin@example.com",
      "password",
      {
        id: faker.string.uuid(),
        email: "admin@example.com",
        firstName: faker.person.firstName(),
        lastName: "Admin",
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        tenantId,
      },
      SYSTEM_ROLE_SLUGS.ADMIN,
      shouldRequirePasswordChange,
    );
    console.log("Created or found admin user:", adminUser);
    const adminSettings = await insertUserSettings(db, adminUser.id, tenantId, true);
    console.log("Inserted admin user settings:", adminSettings);

    const studentUser = await createOrFindUser(
      "user@example.com",
      "password",
      {
        id: faker.string.uuid(),
        email: "user@example.com",
        firstName: faker.person.firstName(),
        lastName: "Student",
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        tenantId,
      },
      SYSTEM_ROLE_SLUGS.STUDENT,
      shouldRequirePasswordChange,
    );
    console.log("Created or found student user:", studentUser);
    const studentSettings = await insertUserSettings(db, studentUser.id, tenantId, false);
    console.log("Inserted student user settings:", studentSettings);

    const contentCreatorUser = await createOrFindUser(
      "contentcreator@example.com",
      "password",
      {
        id: faker.string.uuid(),
        email: "contentcreator@example.com",
        firstName: faker.person.firstName(),
        lastName: "Content Creator",
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        tenantId,
      },
      SYSTEM_ROLE_SLUGS.CONTENT_CREATOR,
      shouldRequirePasswordChange,
    );
    console.log("Created or found content creator user:", contentCreatorUser);
    const contentCreatorSettings = await insertUserSettings(
      db,
      contentCreatorUser.id,
      tenantId,
      false,
    );
    console.log("Inserted content creator user settings:", contentCreatorSettings);

    const trainerUser = await createOrFindUser(
      "trainer@example.com",
      "password",
      {
        id: faker.string.uuid(),
        email: "trainer@example.com",
        firstName: faker.person.firstName(),
        lastName: "Trainer",
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        tenantId,
      },
      SYSTEM_ROLE_SLUGS.TRAINER,
      shouldRequirePasswordChange,
    );
    console.log("Created or found trainer user:", trainerUser);
    const trainerSettings = await insertUserSettings(db, trainerUser.id, tenantId, false);
    console.log("Inserted trainer user settings:", trainerSettings);

    const globalSettings = await insertGlobalSettings(db, tenantId);
    console.log("Inserted global settings:", globalSettings);

    console.log("Seeding completed successfully");
  } finally {
    console.log("Closing database connection");
    try {
      await sql.end();
      console.log("Database connection closed successfully.");
    } catch (error) {
      console.error("Error closing the database connection:", error);
    }
  }
}

if (require.main === module) {
  throw new Error("Production seeding is disabled. See docs/self-hosting.md");
}

export default seedProduction;
