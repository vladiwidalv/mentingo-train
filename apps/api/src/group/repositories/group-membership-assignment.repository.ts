import { Inject, Injectable } from "@nestjs/common";
import { COURSE_ENROLLMENT } from "@repo/shared";
import { and, eq, inArray, isNull, notInArray, sql } from "drizzle-orm";

import { DatabasePg } from "src/common";
import { LocalizationService } from "src/localization/localization.service";
import { DB } from "src/storage/db/db.providers";
import {
  groupCourses,
  groupUsers,
  groups,
  settings,
  studentCourses,
  users,
} from "src/storage/schema";

import type { SupportedLanguages } from "@repo/shared";
import type { UUIDType } from "src/common";
import type { GroupMembershipAssignmentGroup } from "src/group/types/group-membership-assignment.types";

@Injectable()
export class GroupMembershipAssignmentRepository {
  constructor(
    @Inject(DB) private readonly db: DatabasePg,
    private readonly localizationService: LocalizationService,
  ) {}

  /** Serialize replacements and delayed outbox reconciliation in a stable order. */
  async lockUsersForMembershipChange(userIds: UUIDType[], trx: DatabasePg) {
    if (!userIds.length) return;

    await trx
      .select({ id: users.id })
      .from(users)
      .where(inArray(users.id, userIds))
      .orderBy(users.id)
      .for("no key update");
  }

  async reconcileRemovedGroupEnrollments(
    userId: UUIDType,
    removedGroupIds: UUIDType[],
    trx: DatabasePg,
  ) {
    if (!removedGroupIds.length) return;

    // A delayed bulk event may describe a group the learner has already rejoined.
    const currentGroupIds = trx
      .select({ id: groupUsers.groupId })
      .from(groupUsers)
      .where(eq(groupUsers.userId, userId));

    const affectedEnrollments = and(
      eq(studentCourses.studentId, userId),
      eq(studentCourses.status, COURSE_ENROLLMENT.ENROLLED),
      inArray(studentCourses.enrolledByGroupId, removedGroupIds),
      notInArray(studentCourses.enrolledByGroupId, currentGroupIds),
    );

    // Prefer the oldest remaining membership. Transfer the source in place so the original
    // enrollment date and progress survive even when adding and removing groups together.
    await trx.execute(sql`
      WITH replacements AS (
        SELECT ${studentCourses.id}, (
          SELECT ${groupUsers.groupId}
          FROM ${groupUsers}
          JOIN ${groupCourses} ON ${groupCourses.groupId} = ${groupUsers.groupId}
          WHERE ${groupUsers.userId} = ${studentCourses.studentId}
            AND ${groupCourses.courseId} = ${studentCourses.courseId}
          ORDER BY ${groupUsers.createdAt}, ${groupUsers.groupId}
          LIMIT 1
        ) AS group_id
        FROM ${studentCourses}
        WHERE ${affectedEnrollments}
        FOR UPDATE
      )
      UPDATE ${studentCourses}
      SET enrolled_by_group_id = replacements.group_id,
          status = CASE WHEN replacements.group_id IS NULL
            THEN ${COURSE_ENROLLMENT.NOT_ENROLLED} ELSE ${studentCourses.status} END,
          enrolled_at = CASE WHEN replacements.group_id IS NOT NULL
            THEN ${studentCourses.enrolledAt} END,
          updated_at = CURRENT_TIMESTAMP
      FROM replacements
      WHERE ${studentCourses.id} = replacements.id
    `);
  }

  findUserWithGroupMemberships(userId: UUIDType, trx: DatabasePg = this.db) {
    return trx
      .select({
        tenantId: users.tenantId,
        groupId: groupUsers.groupId,
        id: users.id,
        email: users.email,
        firstName: users.firstName,
        lastName: users.lastName,
        language: sql<string | null>`${settings.settings}->>'language'`,
      })
      .from(users)
      .leftJoin(groupUsers, eq(groupUsers.userId, users.id))
      .leftJoin(settings, and(eq(settings.userId, users.id), eq(settings.tenantId, users.tenantId)))
      .where(and(eq(users.id, userId), isNull(users.deletedAt)));
  }

  async findGroupsByIds(
    groupIds: UUIDType[],
    tenantId: UUIDType,
    language: SupportedLanguages,
    trx: DatabasePg = this.db,
  ): Promise<GroupMembershipAssignmentGroup[]> {
    if (!groupIds.length) return [];

    return trx
      .select({
        id: groups.id,
        name: this.localizationService.getLocalizedSqlField(groups.name, language, groups),
      })
      .from(groups)
      .where(and(inArray(groups.id, groupIds), eq(groups.tenantId, tenantId)));
  }

  async deleteUserGroupMemberships(
    userId: UUIDType,
    groupIds: UUIDType[],
    trx: DatabasePg = this.db,
  ): Promise<void> {
    if (!groupIds.length) return;

    await trx
      .delete(groupUsers)
      .where(and(eq(groupUsers.userId, userId), inArray(groupUsers.groupId, groupIds)));
  }

  async insertUserGroupMemberships(
    userId: UUIDType,
    groupIds: UUIDType[],
    tenantId: UUIDType,
    trx: DatabasePg = this.db,
  ): Promise<{ groupId: UUIDType }[]> {
    if (!groupIds.length) return [];

    return trx
      .insert(groupUsers)
      .values(groupIds.map((groupId) => ({ userId, groupId, tenantId })))
      .onConflictDoNothing()
      .returning({ groupId: groupUsers.groupId });
  }
}
