import { test } from "node:test";
import assert from "node:assert/strict";
import { strFromU8, unzipSync } from "fflate";
import { buildDeploymentDependencies } from "../src/network/deploymentDependencies.ts";
import { buildTemplate, defaultsFor } from "../src/network/templates.ts";
import { qualificationMatrix, interventionBlockers, type TestEvidence } from "../src/network/qualification.ts";
import { prepareDeployment, generateConfigurations } from "../src/network/configurations.ts";
import { createDeploymentDossier } from "../src/network/deploymentDossier.ts";
import { projectRevision } from "../src/network/revision.ts";
import { vendors } from "../src/vendors/index.ts";
import type { Topology } from "../src/network/projects.ts";

test("dependency graph places switch, gateway and DHCP/RADIUS server before clients and Wi-Fi", () => {
  const topology = buildTemplate(defaultsFor("school"));
  const graph = buildDeploymentDependencies(topology);
  assert.deepEqual(graph.unresolved, []);
  const stage = (hostname: string) => graph.stages.get(topology.nodes.find((node) => node.data.hostname === hostname)!.id)!;
  assert.ok(stage("SW1") < stage("FW1"));
  assert.ok(stage("FW1") < stage("SRV1"));
  assert.ok(stage("SRV1") < stage("AP1"));
  assert.ok(stage("SRV1") < stage("PC1"));
  assert.ok(graph.dependencies.some((d) => d.target === "SRV1" && d.reason.includes("RADIUS") && d.phase === "configuration"));
  assert.ok(graph.dependencies.some((d) => d.target === "UniFi Network" && d.provider === undefined));
  assert.ok(graph.dependencies.some((d) => d.reason.includes("DHCP") || d.reason.includes("Attribution")));
});

test("intersite verification remains a two-way dependency without a configuration cycle", () => {
  const topology = buildTemplate(defaultsFor("multisite"));
  const graph = buildDeploymentDependencies(topology);
  assert.equal(graph.unresolved.length, 0);
  assert.equal(graph.dependencies.filter((d) => d.reason.startsWith("Liaison intersite")).length, 2);
  assert.ok(graph.dependencies.filter((d) => d.reason.startsWith("Liaison intersite")).every((d) => d.phase === "verification"));
});

test("qualification separates declared/guided capabilities and rejects unknown versions and WAN examples", () => {
  const topology = buildTemplate(defaultsFor("school"));
  const matrix = qualificationMatrix(topology);
  const ap = matrix.find((entry) => entry.hostname === "AP1")!;
  assert.ok(ap.features.some((feature) => feature.capability === "wifi" && feature.mode === "guided"));
  assert.ok(interventionBlockers(topology).some((message) => message.includes("version du système")));
  assert.ok(interventionBlockers(topology).some((message) => message.includes("adresses réservées")));
  assert.ok(prepareDeployment(topology).configurations.length);
});

function qualifiedProject() {
  const device = vendors.cisco.createDevice("switch", "SW1", "c9200l-24t-4g");
  device.firmware = "17.9.4";
  const topology: Topology = {
    nodes: [{ id: "sw", type: "device", data: device, position: { x: 0, y: 0 } }],
    edges: [],
  };
  return { id: "qualified", name: "Essai", topology };
}

test("intervention exports traceable declared evidence and rejects stale or edited configurations", async () => {
  const project = qualifiedProject();
  const configs = generateConfigurations(project.topology);
  const revision = await projectRevision(project);
  const evidence: Record<string, TestEvidence> = {
    sw: { model: "Catalyst C9200L-24T-4G", version: "17.9.4", reference: "REC-TEST-1", passed: true,
      fieldTest: { testedAt: "2026-01-01", positive: "VLAN forwarding verified", negative: "Unauthorized port blocked", recovery: "Backup restored" } },
  };
  assert.deepEqual(interventionBlockers(project.topology, evidence), []);
  assert.match(interventionBlockers(project.topology, { sw: { ...evidence.sw, fieldTest: undefined } }).join(" "), /résultats positifs, négatifs/);
  const options = { mode: "intervention" as const, revision, evidence };
  const zip = unzipSync(await createDeploymentDossier(configs, project, options));
  const manifest = JSON.parse(strFromU8(zip["MANIFESTE.json"]));
  assert.equal(manifest.status, "intervention-essais-declares");
  assert.match(strFromU8(zip["QUALIFICATION.md"]), /REC-TEST-1/);
  assert.match(strFromU8(zip["RECETTE.csv"]), /Résultat attendu/);
  assert.match(strFromU8(zip["CABLAGE.csv"]), /Équipement A/);
  assert.ok(zip["DEPENDANCES.csv"]);
  assert.ok(zip["INTERVENTION.md"]);
  const stale = { ...options, revision: "wrong" };
  await assert.rejects(createDeploymentDossier(configs, project, stale), /autre révision/);
  await assert.rejects(createDeploymentDossier(configs, project, { ...options, evidence: { sw: { ...evidence.sw, version: "17.8.1" } } }), /version testée différente/);
  await assert.rejects(createDeploymentDossier([{ ...configs[0], text: configs[0].text + "\n! edit" }], project, options), /modifiés manuellement/);
  const lab = unzipSync(await createDeploymentDossier(configs, project));
  assert.match(strFromU8(lab["QUALIFICATION.md"]), /Essai matériel : à réaliser/);
  assert.doesNotMatch(strFromU8(lab["QUALIFICATION.md"]), /REC-TEST-1/);
});

test("dependency cycles remain unresolved and block an intervention", () => {
  const first = vendors.servers.createDevice("server", "A", "linux");
  const second = vendors.servers.createDevice("server", "B", "linux");
  Object.assign(first.ports[0], { address: "10.1.1.1", gateway: "10.1.1.2", enabled: true });
  Object.assign(second.ports[0], { address: "10.1.1.2", gateway: "10.1.1.1", enabled: true });
  const topology: Topology = {
    nodes: [
      { id: "a", type: "device", data: first, position: { x: 0, y: 0 } },
      { id: "b", type: "device", data: second, position: { x: 0, y: 0 } },
    ],
    edges: [],
  };
  assert.deepEqual(buildDeploymentDependencies(topology).unresolved, ["a", "b"]);
  assert.ok(interventionBlockers(topology).some((message) => message.includes("dépendances circulaires")));
});

test("direct OSPF neighbors produce verification dependencies without ordering cycles", () => {
  const first = vendors.cisco.createDevice("router", "R1");
  const second = vendors.cisco.createDevice("router", "R2");
  first.ospf = { process: 1, routerId: "1.1.1.1" };
  second.ospf = { process: 2, routerId: "2.2.2.2" };
  Object.assign(first.ports[0], { address: "10.1.1.1", prefix: 30, enabled: true, ospfArea: 0 });
  Object.assign(second.ports[0], { address: "10.1.1.2", prefix: 30, enabled: true, ospfArea: 0 });
  const topology: Topology = {
    nodes: [
      { id: "a", type: "device", data: first, position: { x: 0, y: 0 } },
      { id: "b", type: "device", data: second, position: { x: 0, y: 0 } },
    ],
    edges: [{ id: "link", source: "a", target: "b", sourceHandle: first.ports[0].name, targetHandle: second.ports[0].name }],
  };
  const graph = buildDeploymentDependencies(topology);
  assert.deepEqual(graph.unresolved, []);
  assert.equal(graph.dependencies.filter((item) => item.reason.startsWith("Voisin OSPF")).length, 2);
});
