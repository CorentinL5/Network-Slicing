import { test } from "node:test";
import assert from "node:assert/strict";
import { createCloudClient } from "../src/network/cloud.ts";

const id = "12345678-1234-1234-1234-123456789012";
const approval = { revision: 1, decision: "approved", reference: "REC-1", createdAt: "2026-01-01T00:00:00Z" };

test("cloud revision approvals bind the response to the exact requested revision", async () => {
  const client = createCloudClient("/api", async () => "test-token", async (input, init) => {
    if (init?.method === "POST") {
      assert.equal(input, `/api/projects/${id}/approval`);
      assert.deepEqual(JSON.parse(String(init.body)), { revision: 1, decision: "approved", reference: "REC-1" });
      return Response.json(approval);
    }
    return Response.json([{ revision: 1, name: "Lab", createdAt: approval.createdAt, approval }]);
  });
  assert.equal((await client.approve(id, 1, "approved", "REC-1")).reference, "REC-1");
  assert.deepEqual((await client.history(id))[0].approval, approval);
  const mismatched = createCloudClient("/api", async () => "test", async () => Response.json([{ revision: 2, name: "Lab", createdAt: approval.createdAt, approval }]));
  await assert.rejects(mismatched.history(id), /mismatch/);
});
