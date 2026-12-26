import { test } from "node:test";
import assert from "node:assert/strict";
import { buildSpecializedDesign, instantiateInfrastructure, readInfrastructurePresets } from "../src/network/infrastructureLibrary.ts";
import { generateConfigurations } from "../src/network/configurations.ts";
import { listDhcpLeases } from "../src/network/simulation.ts";
import { runFlowTests } from "../src/network/acceptanceTests.ts";
import { compareCveObservations, appendCveObservation, type CveObservation } from "../src/network/cveHistory.ts";
import { createCloudClient, localCopy } from "../src/network/cloud.ts";

test("specialized designs generate usable configurations and acceptance tests", () => {
  const branch = buildSpecializedDesign("mikrotik-branch", "10.20.0.0");
  const configs = generateConfigurations(branch);
  assert.equal(configs.length, 4);
  const router = configs.find(config => config.filename.startsWith("MT1"));
  assert.ok(router);
  assert.match(router.text, /\/interface vlan/);
  assert.match(router.text, /\/ip dhcp-server/);
  assert.equal(listDhcpLeases(branch).length, 2);
  const preset = readInfrastructurePresets(JSON.stringify([{ id: "branch", name: "Branch", topology: branch }]))[0];
  const copy = instantiateInfrastructure(preset, "New", "new");
  copy.topology.nodes[0].data.hostname = "NEW";
  assert.equal(preset.topology.nodes[0].data.hostname, "MT1");
  const wan = buildSpecializedDesign("redundant-wan", "10.20.0.0");
  assert.equal(generateConfigurations(wan).length, 4);
  assert.deepEqual(runFlowTests(wan).map(result => result.outcome), ["pass", "pass"]);
});

test("CVE history compares complete observations for the same product only", () => {
  const before: CveObservation = { cpe: "cpe:2.3:o:mikrotik:routeros:7.15:*:*:*:*:*:*:*", checkedAt: "2026-01-01T00:00:00Z", total: 1, complete: true, ids: ["CVE-2025-1234"], exploited: [], critical: [] };
  const after = { ...before, checkedAt: "2026-01-02T00:00:00Z", ids: ["CVE-2025-5678"], exploited: ["CVE-2025-5678"] };
  assert.deepEqual(compareCveObservations(before, after), { added: after.ids, absent: before.ids, newlyExploited: after.ids });
  assert.equal(compareCveObservations(before, { ...after, complete: false }), undefined);
  assert.equal(appendCveObservation([before], after).length, 2);
});

test("cloud invitation token stays in request body and dossier metadata survives local copy", async () => {
  const id = "12345678-1234-1234-1234-123456789012";
  const token = "a".repeat(64);
  const client = createCloudClient("/api", async () => "test-token", async (input, init) => {
    assert.equal(input, "/api/invitations/accept");
    assert.deepEqual(JSON.parse(String(init?.body)), { token });
    return Response.json({ projectId: id });
  });
  assert.equal(await client.acceptInvitation(token), id);
  const copy = localCopy({ id, name: "Test", revision: 1, updatedAt: "2026-01-01", topology: buildSpecializedDesign("mikrotik-branch", "10.20.0.0"), dossier: { client: "Example" } }, "local");
  assert.equal(copy.dossier?.client, "Example");
});
