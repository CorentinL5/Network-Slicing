import { test } from "node:test";
import assert from "node:assert/strict";
import { buildTemplate, defaultsFor } from "../src/network/templates.ts";
import { duplicateSite } from "../src/network/siteDuplication.ts";
import { exportProject, importProject } from "../src/network/projects.ts";
import { createFlowTest, runFlowTests, flowTestBlockers, flowTestCsv } from "../src/network/acceptanceTests.ts";
import { addPresetDevice, previewDeviceBatch, readDevicePresets } from "../src/network/deviceLibrary.ts";
import { compareArchitectures, architectureChangeReport } from "../src/network/architectureComparison.ts";
import { vendors } from "../src/vendors/index.ts";
import type { Topology } from "../src/network/projects.ts";
import { emptyPhysical } from "../src/network/physical.ts";

test("acceptance checks persist and unknown never validates expected denial", () => {
  const topology = buildTemplate(defaultsFor("office"));
  const blocked = createFlowTest({ name: "DMZ", source: "PC1", target: "WEB1", protocol: "icmp", sourcePort: 49152, destinationPort: 443, expected: "blocked" });
  topology.flowTests = [blocked, { ...blocked, id: "missing", name: "Missing device", target: "absent" }];
  const restored = importProject(exportProject({ id: "p", name: "Acceptance", topology })).topology;
  assert.deepEqual(restored.flowTests, topology.flowTests);
  assert.equal(runFlowTests(restored)[0].outcome, "pass");
  assert.equal(runFlowTests(restored)[1].outcome, "unknown");
  assert.equal(flowTestBlockers(restored).length, 1);
  assert.match(flowTestCsv(restored), /Missing device/);
});

test("site duplication remaps local addresses, links and racks atomically", () => {
  const topology = buildTemplate(defaultsFor("office"));
  const site = topology.sites![0];
  topology.physical = { ...emptyPhysical(), racks: [{ id: "rack", name: "Rack A", sizeU: 12, siteId: site.id }], placements: [{ nodeId: topology.nodes[0].id, rackId: "rack", bottomU: 1, heightU: 1 }] };
  const originalCount = topology.nodes.length;
  const before = JSON.stringify(topology);
  const result = duplicateSite(topology, site.id, "Copy", "10.90.0.0");
  assert.equal(result.topology.nodes.length, originalCount * 2);
  assert.equal(result.topology.edges.length, topology.edges.length * 2);
  assert.equal(result.topology.sites!.length, topology.sites!.length + 1);
  assert.equal(result.topology.physical!.racks.length, 2);
  assert.equal(result.topology.physical!.placements.length, 2);
  assert.equal(JSON.stringify(topology), before);
  assert.throws(() => duplicateSite(topology, site.id, "Collision", site.network), /chevauche/);
});

test("personal device preset is detached and multi-device port changes are atomic", () => {
  const a = vendors.cisco.createDevice("switch", "SW1"), b = vendors.cisco.createDevice("switch", "SW2");
  a.vlans = [{ id: 10, name: "USERS" }]; b.vlans = [{ id: 10, name: "USERS" }];
  const topology: Topology = { nodes: [a, b].map((data, i) => ({ id: String(i), type: "device", position: { x: 0, y: 0 }, data })), edges: [] };
  const presets = readDevicePresets(JSON.stringify([{ id: "preset", name: "Switch", device: { ...a, password: "secret" } }]));
  assert.equal(presets[0].device.password, undefined);
  const added = addPresetDevice(topology, presets[0], "SW3", "site-default", "new");
  assert.equal(added.nodes.length, 3);
  const preview = previewDeviceBatch(topology, ["0", "1"], { selection: "1-2", mode: "access", accessVlan: 10 });
  assert.equal(preview.topology.nodes[0].data.ports[0].vlan, 10);
  assert.equal(topology.nodes[0].data.ports[0].vlan, 1);
  b.vlans = [];
  assert.throws(() => previewDeviceBatch(topology, ["0", "1"], { selection: "1-2", mode: "access", accessVlan: 10 }));
  assert.equal(topology.nodes[0].data.ports[0].vlan, 1);
});

test("architecture comparison ignores position changes and emits scoped rollback candidates", () => {
  const data = vendors.cisco.createDevice("switch", "SW1");
  const old: Topology = { nodes: [{ id: "s", type: "device", position: { x: 0, y: 0 }, data }], edges: [] };
  const next = structuredClone(old); next.nodes[0].position.x = 150;
  assert.equal(compareArchitectures(old, next).changed.length, 0);
  next.nodes[0].data.hostname = "SW2";
  assert.deepEqual(compareArchitectures(old, next).changed[0].fields, ["hostname"]);
  const report = architectureChangeReport(old, next);
  assert.match(report, /hostname SW2/); assert.match(report, /hostname SW1/);
});
