-- B03. Запускать на изолированной копии после обработки очереди назначений.
-- psql -X -v tenant_id="$TENANT_ID" -f deploy/self-hosted/enrollment-audit.sql
-- Использовать отдельную роль с SELECT. Не публиковать внутренние идентификаторы.
--
-- Проверяются существующие записи student_courses. Отсутствие записи не доказывает
-- прежнего зачисления. Прямые активные записи без группы не считаются ошибкой.
-- inactive_with_path: доступ снят, но сейчас есть хотя бы одна подходящая группа.
-- stale_source_with_path: текущий источник доступа не подходит, другая группа подходит.
-- stale_source_no_path: источник не подходит, действующих групп нет. Проверить
-- самостоятельную запись, оплату и права до любого решения об отзыве доступа.
--
-- Снимок не восстанавливает историю членства, согласия или первоначальную дату.
-- При нескольких группах источник неоднозначен, single_group_id остаётся пустым.
-- context_check отмечает архивы, удалённые учётные записи, авторов и оплату.
-- Даже для остальных сверить роли, журнал назначений и отложенные события вручную.
\set ON_ERROR_STOP on
\pset pager off
BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL search_path = pg_catalog;
SET LOCAL statement_timeout = '120s';
SET LOCAL lock_timeout = '5s';

-- Обязательный UUID, явная фильтрация и контекст RLS. При неизвестном tenant
-- команда \gset завершится ошибкой вместо выдачи ложного нулевого результата.
SELECT set_config('app.tenant_id', :'tenant_id'::uuid::text, true) AS audit_tenant
\gset
SELECT id AS verified_tenant FROM public.tenants WHERE id = :'audit_tenant'::uuid
\gset
\echo tenant_id = :verified_tenant

WITH checked AS (
  SELECT sc.id AS enrollment_id, sc.course_id,
         paths.group_count,
         CASE WHEN paths.group_count = 1 THEN paths.first_group_id END AS single_group_id,
         (u.archived OR u.deleted_at IS NOT NULL OR c.is_archived
          OR c.author_id = sc.student_id OR sc.payment_id IS NOT NULL) AS context_check,
         CASE
           WHEN sc.status = 'not_enrolled' AND paths.group_count > 0 THEN 'inactive_with_path'
           WHEN sc.status = 'enrolled' AND paths.group_count = 0 THEN 'stale_source_no_path'
           WHEN sc.status = 'enrolled' AND NOT paths.source_valid THEN 'stale_source_with_path'
         END AS reason
  FROM public.student_courses sc
  JOIN public.users u ON u.tenant_id = sc.tenant_id AND u.id = sc.student_id
  JOIN public.courses c ON c.tenant_id = sc.tenant_id AND c.id = sc.course_id
  CROSS JOIN LATERAL (
    SELECT count(*) AS group_count, min(gu.group_id::text)::uuid AS first_group_id,
           bool_or(gu.group_id = sc.enrolled_by_group_id) AS source_valid
    FROM public.group_users gu
    JOIN public.group_courses gc ON gc.tenant_id = gu.tenant_id AND gc.group_id = gu.group_id
    JOIN public.groups g ON g.tenant_id = gu.tenant_id AND g.id = gu.group_id
    WHERE gu.tenant_id = sc.tenant_id AND gu.user_id = sc.student_id AND gc.course_id = sc.course_id
  ) paths
  WHERE sc.tenant_id = :'verified_tenant'::uuid
    AND (sc.status = 'not_enrolled' OR (sc.status = 'enrolled' AND sc.enrolled_by_group_id IS NOT NULL))
), candidates AS (
  SELECT * FROM checked WHERE reason IS NOT NULL
)
SELECT 'TOTAL' AS reason, count(*) AS records, NULL::uuid AS enrollment_id,
       NULL::uuid AS course_id, NULL::bigint AS group_count, NULL::uuid AS single_group_id,
       NULL::boolean AS context_check
FROM candidates
UNION ALL
SELECT reason, count(*), NULL, NULL, NULL, NULL, NULL FROM candidates GROUP BY reason
UNION ALL
SELECT reason, NULL, enrollment_id, course_id, group_count, single_group_id, context_check
FROM candidates
ORDER BY records DESC NULLS LAST, reason, enrollment_id;
ROLLBACK;
