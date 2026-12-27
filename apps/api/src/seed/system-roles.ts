import {
  SYSTEM_ROLE_PERMISSIONS,
  SYSTEM_ROLE_SLUGS,
  SYSTEM_RULE_SET_SLUGS,
  type SystemRoleSlug,
} from "@repo/shared";
import { and, eq } from "drizzle-orm/sql";

import {
  permissionRoles,
  permissionRoleRuleSets,
  permissionRuleSetPermissions,
  permissionRuleSets,
  permissionUserRoles,
} from "src/storage/schema";

import type { DatabasePg, UUIDType } from "../common";

const SYSTEM_ROLE_DISPLAY_NAME: Record<SystemRoleSlug, string> = {
  [SYSTEM_ROLE_SLUGS.ADMIN]: "Admin",
  [SYSTEM_ROLE_SLUGS.CONTENT_CREATOR]: "Content Creator",
  [SYSTEM_ROLE_SLUGS.TRAINER]: "Trainer",
  [SYSTEM_ROLE_SLUGS.GROUP_MANAGER]: "Group Manager",
  [SYSTEM_ROLE_SLUGS.REVIEWER]: "Reviewer",
  [SYSTEM_ROLE_SLUGS.STUDENT]: "Student",
};

export async function seedSystemRolesForTenant(db: DatabasePg, tenantId: UUIDType) {
  for (const roleSlug of Object.values(SYSTEM_ROLE_SLUGS)) {
    const ruleSetSlug = SYSTEM_RULE_SET_SLUGS[roleSlug];
    const permissions = SYSTEM_ROLE_PERMISSIONS[roleSlug];

    const [role] = await db
      .insert(permissionRoles)
      .values({
        tenantId,
        name: SYSTEM_ROLE_DISPLAY_NAME[roleSlug],
        slug: roleSlug,
        isSystem: true,
      })
      .onConflictDoNothing({
        target: [permissionRoles.tenantId, permissionRoles.slug],
      })
      .returning({ id: permissionRoles.id });
    const roleId = role?.id ?? (await findPermissionRoleId(db, tenantId, roleSlug));

    const [ruleSet] = await db
      .insert(permissionRuleSets)
      .values({
        tenantId,
        name: SYSTEM_ROLE_DISPLAY_NAME[roleSlug],
        slug: ruleSetSlug,
        isSystem: true,
      })
      .onConflictDoNothing({
        target: [permissionRuleSets.tenantId, permissionRuleSets.slug],
      })
      .returning({ id: permissionRuleSets.id });
    const ruleSetId = ruleSet?.id ?? (await findPermissionRuleSetId(db, tenantId, ruleSetSlug));

    await db
      .insert(permissionRoleRuleSets)
      .values({
        tenantId,
        roleId,
        ruleSetId,
      })
      .onConflictDoNothing({
        target: [permissionRoleRuleSets.roleId, permissionRoleRuleSets.ruleSetId],
      });

    await db
      .delete(permissionRuleSetPermissions)
      .where(eq(permissionRuleSetPermissions.ruleSetId, ruleSetId));

    if (permissions.length) {
      await db.insert(permissionRuleSetPermissions).values(
        permissions.map((permission) => ({
          tenantId,
          ruleSetId,
          permission,
        })),
      );
    }
  }
}

async function findPermissionRoleId(db: DatabasePg, tenantId: UUIDType, roleSlug: SystemRoleSlug) {
  const [role] = await db
    .select({ id: permissionRoles.id })
    .from(permissionRoles)
    .where(and(eq(permissionRoles.tenantId, tenantId), eq(permissionRoles.slug, roleSlug)))
    .limit(1);

  if (!role) throw new Error(`System role ${roleSlug} was not inserted or found`);

  return role.id;
}

async function findPermissionRuleSetId(db: DatabasePg, tenantId: UUIDType, ruleSetSlug: string) {
  const [ruleSet] = await db
    .select({ id: permissionRuleSets.id })
    .from(permissionRuleSets)
    .where(and(eq(permissionRuleSets.tenantId, tenantId), eq(permissionRuleSets.slug, ruleSetSlug)))
    .limit(1);

  if (!ruleSet) throw new Error(`System rule set ${ruleSetSlug} was not inserted or found`);

  return ruleSet.id;
}

export async function assignSystemRoleToUser(
  db: DatabasePg,
  userId: UUIDType,
  tenantId: UUIDType,
  roleSlug: SystemRoleSlug,
) {
  const [role] = await db
    .select({ id: permissionRoles.id })
    .from(permissionRoles)
    .where(and(eq(permissionRoles.tenantId, tenantId), eq(permissionRoles.slug, roleSlug)))
    .limit(1);

  if (!role) {
    throw new Error(`System role '${roleSlug}' not found for tenant ${tenantId}`);
  }

  await db.delete(permissionUserRoles).where(eq(permissionUserRoles.userId, userId));

  await db.insert(permissionUserRoles).values({
    userId,
    roleId: role.id,
    tenantId,
  });
}
