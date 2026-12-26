import { test } from "node:test";
import assert from "node:assert/strict";
import { strFromU8, unzipSync } from "fflate";
import { vendors } from "../src/vendors/index.ts";
import { exportBatfish, exportContainerlab } from "../src/network/labExchange.ts";
import { readLabPlan, readLabReport, validateLabEvidence } from "../src/network/labEvidence.ts";
import { projectRevision, sha256 } from "../src/network/revision.ts";
import { encryptProjectBackup, decryptProjectBackup } from "../src/network/projectBackup.ts";
import { auditPolicyCoverage } from "../src/network/policyAudit.ts";
import { cveCoverageCsv } from "../src/network/vulnerabilities.ts";
import { createCloudClient } from "../src/network/cloud.ts";
import { createDeploymentDossier } from "../src/network/deploymentDossier.ts";
import { generateConfigurations } from "../src/network/configurations.ts";
import type { Project } from "../src/network/projects.ts";

const project = (): Project => ({ id: "p", name: "Private lab", topology: { nodes: [{ id: "sw", type: "device", position: { x: 0, y: 0 }, data: vendors.cisco.createDevice("switch", "SW1") }], edges: [] } });

test("encrypted backup authenticates content, randomizes encryption and rejects a wrong password", async () => {
  const original = project(), password = "example phrase for test";
  const encrypted = await encryptProjectBackup(original, password);
  const second = await encryptProjectBackup(original, password);
  assert.notEqual(encrypted, second);
  assert.ok(!encrypted.includes(original.name));
  assert.deepEqual(await decryptProjectBackup(encrypted, password), original);
  await assert.rejects(decryptProjectBackup(encrypted, "wrong passphrase"), /déchiffrer/);
  const tampered = JSON.parse(encrypted);
  tampered.ciphertext = (tampered.ciphertext[0] === "A" ? "B" : "A") + tampered.ciphertext.slice(1);
  await assert.rejects(decryptProjectBackup(JSON.stringify(tampered), password), /déchiffrer/);
  await assert.rejects(decryptProjectBackup(JSON.stringify({ ...tampered, iterations: 1 }), password), /Format/);
});

test("lab exports bind reports to the design and inputs, including dossier archive", async () => {
  const original = project(), revision = await projectRevision(original);
  const zip = unzipSync(await exportBatfish(original));
  const raw = strFromU8(zip["LAB-MANIFEST.json"]), digest = await sha256(zip["LAB-MANIFEST.json"]);
  const plan = readLabPlan(raw, original, revision);
  for (const file of plan.files) assert.equal(await sha256(zip[file.name]), file.sha256);
  const report = readLabReport(JSON.stringify({ version: 1, engine: "batfish", revision, manifestDigest: digest, collectedAt: "2026-01-01T10:00:00Z", engineVersion: "test", issues: 0, checks: [{ deviceId: "sw", status: "pass", code: "parsed" }] }), plan, digest);
  assert.equal(report.checks[0].status, "pass");
  assert.throws(() => readLabReport(JSON.stringify({ ...report, manifestDigest: "0".repeat(64) }), plan, digest));
  assert.throws(() => readLabReport(JSON.stringify({ ...report, checks: [{ deviceId: "sw", status: "pass", code: "engine-unavailable" }] }), plan, digest));
  assert.throws(() => readLabPlan(JSON.stringify({ ...plan, secret: "unknown" }), original, revision));
  const changed = structuredClone(original); changed.topology.nodes[0].data.hostname = "SW2";
  await assert.rejects(validateLabEvidence({ manifest: raw, report }, changed, await projectRevision(changed)));
  const dossier = unzipSync(await createDeploymentDossier(generateConfigurations(original.topology), original, { mode: "lab" }, [{ manifest: raw, report }]));
  assert.deepEqual(JSON.parse(strFromU8(dossier["laboratoire/batfish-report.json"])), report);
  const clab = unzipSync(await exportContainerlab(original, { sw: { kind: "linux", image: "example/image:1", ports: {} } }));
  assert.equal(readLabPlan(strFromU8(clab["LAB-MANIFEST.json"]), original, revision).devices[0].containerName, "clab-network-studio-lab-sw1");
});

test("ACL and FortiGate first-match shadowing warns without treating VIP as a normal object", () => {
  const original = project();
  const router = vendors.cisco.createDevice("router", "R1");
  const any = { address: "0.0.0.0", prefix: 0 };
  router.acls = [{ name: "FILTER", rules: [{ action: "permit", protocol: "ip", source: any, destination: any }, { action: "deny", protocol: "tcp", source: { address: "10.0.0.0", prefix: 24 }, destination: any, destinationPort: 22 }] }];
  const firewall = vendors.fortinet.createDevice("firewall", "FW1");
  firewall.firewall = { objects: [], vips: [], vpn: [], relays: [], policies: [{ name: "broad", from: "port1", to: "port2", source: "all", destination: "all", services: ["ALL"], action: "accept", nat: false }, { name: "narrow", from: "port1", to: "port2", source: "all", destination: "all", services: ["SSH"], action: "deny", nat: false }] };
  original.topology.nodes.push({ id: "r", type: "device", position: { x: 0, y: 0 }, data: router }, { id: "f", type: "device", position: { x: 0, y: 0 }, data: firewall });
  const findings = auditPolicyCoverage(original.topology);
  assert.ok(findings.some(item => item.title === "Règle ACL masquée"));
  assert.ok(findings.some(item => item.title === "Politique FortiGate masquée"));
  assert.match(cveCoverageCsv(original.topology, {}), /CPE missing/);
});

test("cloud collaboration requests use explicit project scope and accept 204 responses", async () => {
  const id = "12345678-1234-1234-1234-123456789abc";
  const seen: { path: string; method?: string; body?: string }[] = [];
  const client = createCloudClient("/api", async () => "test-token", async (input, init) => {
    seen.push({ path: String(input), method: init?.method, body: init?.body as string | undefined });
    if (init?.method === "PUT" || init?.method === "DELETE") return new Response(null, { status: 204 });
    return Response.json(String(input).endsWith("/session") ? { subject: "owner" } : [{ subject: "member", role: "viewer" }]);
  });
  assert.equal(await client.identity(), "owner");
  assert.deepEqual(await client.members(id), [{ subject: "member", role: "viewer" }]);
  await client.setMember(id, { subject: "member", role: "editor" });
  await client.removeMember(id, "member");
  assert.equal(seen.at(-1)?.path, `/api/projects/${id}/members`);
  assert.equal(seen.at(-1)?.method, "DELETE");
  await assert.rejects(client.setMember(id, { subject: "bad\nsubject", role: "viewer" }));
});
