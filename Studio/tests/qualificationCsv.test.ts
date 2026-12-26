import { test } from "node:test";
import assert from "node:assert/strict";
import { qualificationCsv } from "../src/network/qualificationCsv.ts";
import { buildSpecializedDesign } from "../src/network/infrastructureLibrary.ts";
import { projectRevision } from "../src/network/revision.ts";

test("qualification matrix separates matching lab results from declarations", async () => {
  const project = { id: "p", name: "Lab", topology: buildSpecializedDesign("mikrotik-branch", "10.20.0.0") };
  const revision = await projectRevision(project);
  const device = project.topology.nodes[0];
  const report = { version: 1 as const, engine: "batfish" as const, revision, manifestDigest: "a".repeat(64), collectedAt: "2026-01-01", engineVersion: "test", issues: 0,
    checks: [{ deviceId: device.id, status: "pass" as const, code: "parsed" as const }] };
  const csv = await qualificationCsv(project, [report], { [device.id]: { model: "wrong", version: "wrong", reference: "test", passed: true } });
  assert.match(csv, /parsed/);
  assert.match(csv, /Incomplete or mismatched/);
  assert.match(csv, /No matching report/);
  assert.doesNotMatch(await qualificationCsv(project, [{ ...report, revision: "old" }]), /,parsed,/);
});
