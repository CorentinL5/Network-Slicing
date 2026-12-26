import { test } from "node:test";
import assert from "node:assert/strict";
import { compareConfigurationText, searchConfiguration } from "../src/network/configurationCompare.ts";
import { exportFieldEvidence, importFieldEvidence } from "../src/network/fieldEvidence.ts";
import { buildSpecializedDesign } from "../src/network/infrastructureLibrary.ts";

test("ordered comparison retains repeated commands and search preserves line numbers", () => {
  assert.deepEqual(compareConfigurationText("a\nx\na\n", "a\ny\na\n"), [
    { kind: "removed", line: 2, text: "x" }, { kind: "added", line: 2, text: "y" },
  ]);
  assert.deepEqual(searchConfiguration("interface vlan\nshutdown\nVLAN 10", "VLAN"), [{ line: 1, text: "interface vlan" }, { line: 3, text: "VLAN 10" }]);
  assert.equal(compareConfigurationText("x\n".repeat(1500), "y\n".repeat(1500)), undefined);
});

test("field evidence is revision-bound and allowlisted", async () => {
  const project = { id: "demo", name: "Lab", topology: buildSpecializedDesign("mikrotik-branch", "10.40.0.0") };
  const id = project.topology.nodes[0].id;
  const evidence = { [id]: { model: "MikroTik", version: "7.15", reference: "LAB-1", passed: true, fieldTest: { testedAt: "2026-01-01", positive: "DHCP pass", negative: "ACL deny", recovery: "Backup restored" }, secret: "discard" } };
  const raw = await exportFieldEvidence(project, evidence);
  assert.doesNotMatch(raw, /discard/);
  assert.equal((await importFieldEvidence(raw, project))[id].fieldTest?.positive, "DHCP pass");
  await assert.rejects(importFieldEvidence(raw, { ...project, name: "Changed" }), /revision/);
  const duplicate = JSON.parse(raw); duplicate.entries.push(duplicate.entries[0]);
  await assert.rejects(importFieldEvidence(JSON.stringify(duplicate), project), /device/);
});
