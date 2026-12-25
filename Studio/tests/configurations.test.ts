import { test } from "node:test";
import assert from "node:assert/strict";
import { unzipSync, strFromU8 } from "fflate";
import {
  generateConfigurations,
  prepareDeployment,
  createConfigurationArchive,
} from "../src/network/configurations.ts";
import { vendors } from "../src/vendors/index.ts";
import type { NetworkNode, Topology } from "../src/network/projects.ts";

test("multi-vendor project exports a ZIP with each device and deployment instructions", () => {
  const nodes: NetworkNode[] = [
    {
      id: "r",
      position: { x: 0, y: 0 },
      type: "device",
      data: vendors.cisco.createDevice("router", "R1", "isr4331"),
    },
    {
      id: "s",
      position: { x: 200, y: 0 },
      type: "device",
      data: vendors.aruba.createDevice("switch", "SW1"),
    },
    {
      id: "ap",
      position: { x: 400, y: 0 },
      type: "device",
      data: vendors.unifi.createDevice("ap", "AP1"),
    },
    {
      id: "pc",
      position: { x: 600, y: 0 },
      type: "device",
      data: vendors.cisco.createDevice("pc", "PC1"),
    },
  ];
  nodes[2].data.ssids = [{ name: "WiFiLab", vlan: 1 }];
  const topology: Topology = { nodes, edges: [] };
  const configs = generateConfigurations(topology);
  assert.equal(configs.length, 4);
  assert.match(configs[0].text, /GigabitEthernet0\/0\/2/);
  assert.match(configs[2].text, /WiFiLab/);
  const archive = unzipSync(
    createConfigurationArchive(configs, { id: "test", name: "Lab", topology }),
  );
  assert.deepEqual(
    Object.keys(archive).sort(),
    [
      ...configs.map((c) => c.filename),
      "DEPLOIEMENT.md",
      "VERIFICATION.md",
      "INVENTAIRE.md",
      "topologie.json",
    ].sort(),
  );
  assert.match(strFromU8(archive["topologie.json"]), /WiFiLab/);
  assert.match(strFromU8(archive["DEPLOIEMENT.md"]), /AP1.md/);
});
test("Cisco model profile includes physical and uplink port names", () => {
  const device = vendors.cisco.createDevice("switch", "SW1", "c9200l-24t-4g");
  assert.equal(device.ports.length, 28);
  assert.equal(device.ports[27].name, "GigabitEthernet1/1/4");
  assert.match(
    vendors.cisco.generate(device).text,
    /interface GigabitEthernet1\/1\/4/,
  );
});

test("preparation aggregates model and design blockers before generation", () => {
  const firewall = vendors.fortinet.createDevice("firewall", "FW1");
  firewall.firmware = "7.2.0";
  const topology: Topology = {
    nodes: [{ id: "fw", type: "device", data: firewall, position: { x: 0, y: 0 } }],
    edges: [],
    sites: [
      { id: "a", name: "Site A", network: "10.0.0.0", prefix: 24 },
      { id: "b", name: "Site B", network: "10.0.0.0", prefix: 24 },
    ],
  };
  const review = prepareDeployment(topology);
  assert.ok(review.findings.some((f) => f.severity === "error" && f.message.includes("FortiOS 7.4")));
  assert.ok(review.findings.some((f) => f.severity === "error" && f.message.includes("Chevauchement")));
  assert.throws(() => generateConfigurations(topology), /FortiOS 7.4/);
});

test("archive orders device guides, labels manual changes and rejects unrelated files", () => {
  const topology: Topology = {
    nodes: [
      { id: "pc", type: "device", position: { x: 0, y: 0 }, data: vendors.cisco.createDevice("pc", "PC1") },
      { id: "sw", type: "device", position: { x: 0, y: 0 }, data: vendors.cisco.createDevice("switch", "SW1") },
    ],
    edges: [],
  };
  const project = { id: "p", name: "Lab", topology };
  const configs = generateConfigurations(topology);
  configs[0].text += "\nModification locale";
  const files = unzipSync(createConfigurationArchive(configs, project));
  const guide = strFromU8(files["DEPLOIEMENT.md"]);
  assert.match(guide, /modifiés manuellement/);
  assert.match(guide, /PC1.md \(Guide poste client, modifié manuellement\)/);
  assert.ok(guide.indexOf("### 1. SW1") < guide.indexOf("### 2. PC1"));
  assert.throws(() => createConfigurationArchive([{ ...configs[0], filename: "other.md" }, configs[1]], project), /ne correspondent plus/);
});

test("complete dossier binds its PDF, configurations and project to SHA-256 manifest", async () => {
  const { createDeploymentDossier } = await import("../src/network/deploymentDossier.ts");
  const { sha256 } = await import("../src/network/revision.ts");
  const topology: Topology = {
    nodes: [{ id: "sw", type: "device", position: { x: 0, y: 0 }, data: vendors.cisco.createDevice("switch", "SW1") }],
    edges: [],
  };
  const project = { id: "p", name: "Lab", topology };
  const configs = generateConfigurations(topology);
  configs[0].text += "\n! modification";
  const files = unzipSync(await createDeploymentDossier(configs, project));
  const manifest = JSON.parse(strFromU8(files["MANIFESTE.json"]));
  assert.equal(manifest.projectRevision, await sha256(files["topologie.json"]));
  assert.equal(manifest.files.length, Object.keys(files).length - 1);
  assert.ok(manifest.files.find((entry: { name: string; modified: boolean }) => entry.name === "SW1.txt")?.modified);
  assert.equal(strFromU8(files["DOSSIER.pdf"].slice(0, 5)), "%PDF-");
  for (const entry of manifest.files)
    assert.equal(entry.sha256, await sha256(files[entry.name]));
});
