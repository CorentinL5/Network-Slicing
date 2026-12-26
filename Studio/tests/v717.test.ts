import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { readDossierDetails } from "../src/network/dossierDetails.ts";
import { exportFieldEvidence, importFieldEvidence } from "../src/network/fieldEvidence.ts";
import { buildSpecializedDesign } from "../src/network/infrastructureLibrary.ts";
import { createCloudClient } from "../src/network/cloud.ts";

function luminance(hex: string) {
  const rgb = [1,3,5].map(offset => parseInt(hex.slice(offset, offset + 2), 16) / 255).map(value => value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4);
  return .2126 * rgb[0] + .7152 * rgb[1] + .0722 * rgb[2];
}

test("semantic guidance colors have readable contrast in both themes", () => {
  const css = readFileSync(new URL("../src/atelier.css", import.meta.url), "utf8");
  for (const selector of [":root", ':root[data-theme="dark"]']) {
    const palette = css.split(selector + " {").filter(part => part.trimStart().startsWith("--info-bg:"))[0];
    assert.ok(palette);
    const body = palette.split("}")[0];
    for (const name of ["info", "success", "warning", "error"]) {
      const fg = body.match(new RegExp(`--${name}-fg: (#[a-f0-9]{6})`))?.[1];
      const bg = body.match(new RegExp(`--${name}-bg: (#[a-f0-9]{6})`))?.[1];
      assert.ok(fg && bg);
      const a = luminance(fg), b = luminance(bg);
      assert.ok((Math.max(a,b)+.05)/(Math.min(a,b)+.05) >= 4.5, `${selector} ${name}`);
    }
  }
});

test("dossier tracking accepts only genuine dates and known stages", () => {
  assert.deepEqual(readDossierDetails({ client: "Example", dueDate: "2028-02-29", stage: "review" }), { client: "Example", dueDate: "2028-02-29", stage: "review" });
  assert.equal(readDossierDetails({ dueDate: "2027-02-29", stage: "approved" }), undefined);
});

test("new field reports bind generated commands; legacy reports require reconfirmation", async () => {
  const project = { id: "demo", name: "Lab", topology: buildSpecializedDesign("mikrotik-branch", "10.40.0.0") };
  const id = project.topology.nodes[0].id;
  const evidence = { [id]: { model: "MikroTik", version: "7.15", reference: "LAB-1", passed: true, fieldTest: { testedAt: "2026-01-01", positive: "DHCP", negative: "ACL", recovery: "Backup" } } };
  const report = JSON.parse(await exportFieldEvidence(project,evidence));
  assert.equal(report.version, 2);
  assert.equal((await importFieldEvidence(JSON.stringify(report), project))[id].passed, true);
  await assert.rejects(importFieldEvidence(JSON.stringify({ ...report, configurationDigest: "a".repeat(64) }), project), /generated configurations/);
  assert.equal((await importFieldEvidence(JSON.stringify({ ...report, version: 1 }), project))[id].passed, false);
});

test("review request response is tied to revision", async () => {
  const id = "12345678-1234-1234-1234-123456789012";
  const client = createCloudClient("/api", async () => "test", async (input, init) => {
    assert.equal(input, `/api/projects/${id}/review-request`);
    assert.deepEqual(JSON.parse(String(init?.body)), { revision: 1, reference: "REC-1" });
    return Response.json({ revision: 1, reference: "REC-1", requester: "editor", createdAt: "2026-01-01T00:00:00Z" });
  });
  assert.equal((await client.requestReview(id,1,"REC-1")).requester, "editor");
});
