-- RBAC resource for Novi klijenti (/clients/new).

INSERT INTO "PermissionResource" ("id", "key", "label", "groupKey", "sortOrder")
VALUES ('rbac_res_new_clients', 'newClients', 'Novi klijenti', NULL, 55)
ON CONFLICT ("key") DO UPDATE
SET "label" = EXCLUDED."label",
    "groupKey" = EXCLUDED."groupKey",
    "sortOrder" = EXCLUDED."sortOrder";

-- Default deny for all roles (SUPER_ADMIN still gets full access in code).
INSERT INTO "RolePermission" ("id", "roleId", "resourceId", "canView", "canEdit")
SELECT 'rbac_rp_' || r."slug" || '_newClients', r."id", pr."id", false, false
FROM "Role" r
CROSS JOIN "PermissionResource" pr
WHERE pr."key" = 'newClients'
  AND r."slug" <> 'SUPER_ADMIN'
  AND NOT EXISTS (
    SELECT 1 FROM "RolePermission" rp
    WHERE rp."roleId" = r."id" AND rp."resourceId" = pr."id"
  );

UPDATE "Role"
SET "permissionsVersion" = "permissionsVersion" + 1
WHERE "slug" <> 'SUPER_ADMIN';
