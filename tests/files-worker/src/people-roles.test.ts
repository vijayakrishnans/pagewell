// PW-95: the roles files-worker lists as reading every document are exactly the policy engine's.
import { listEffectivePermissions } from "@saas/policy-engine";
import type { EffectivePermissionsRequest, MembershipFact } from "@saas/contracts/policy";
import { ROLES_READING_ALL } from "@files-worker/handlers/people";

const ORG = "aaaaaaaa-0000-4000-8000-00000000000a";

it("ROLES_READING_ALL matches the org roles that read files with no grant", () => {
  const reads = (["owner", "admin", "builder", "viewer", "billing_admin"] as const).filter((role) => {
    const body: EffectivePermissionsRequest = {
      subject: { type: "user", id: "usr_12121212121212121212121212121212" },
      resource: { kind: "files", id: "document:x", orgId: ORG },
      context: { memberships: [{ kind: "role_assignment", role, scope: { kind: "organization", orgId: ORG } } as MembershipFact], attributes: { files: { principal: "member", grants: [] } } },
    } as EffectivePermissionsRequest;
    return listEffectivePermissions(body).permissions.some((p) => p.allow && p.action === "files.read");
  });
  expect(reads).toEqual([...ROLES_READING_ALL]);
});
