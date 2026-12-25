import { test } from "node:test";
import assert from "node:assert/strict";
import { vendors } from "../src/vendors/index.ts";
import { resizeTopologyDevice, setDeclaredPortMedia } from "../src/network/portResize.ts";
import { prepareQuickSwitch, defaultQuickSwitch, readQuickSwitchPresets } from "../src/network/quickSwitch.ts";
import { exportProject, importProject, type Topology } from "../src/network/projects.ts";

function fixture(): Topology {
  return { nodes: [
    { id: "sw", type: "device", position: { x: 0, y: 0 }, data: vendors.cisco.createDevice("switch", "SW1") },
    { id: "pc", type: "device", position: { x: 0, y: 0 }, data: vendors.cisco.createDevice("pc", "PC1") }
  ], edges: [] };
}

test("resizing preserves retained port settings and topology and supports 48+4 uplinks", () => {
  const topology = fixture();
  topology.nodes[0].data.ports[0].enabled = true;
  topology.nodes[0].data.ports[0].vlan = 20;
  topology.nodes[0].data.vlans = [{ id: 20, name: "USERS" }];
  const resized = resizeTopologyDevice(topology, "sw", 48, 4, "Te");
  const ports = resized.nodes[0].data.ports;
  assert.equal(ports.length, 52);
  assert.equal(ports[0].vlan, 20);
  assert.equal(ports[51].name, "TenGigabitEthernet1/1/4");
  assert.equal(ports[51].enabled, false);
  assert.equal(topology.nodes[0].data.ports.length, 8);
  assert.deepEqual(importProject(exportProject({ id: "p", name: "Test", topology: resized })).topology.nodes[0].data.ports, ports);
});

test("reducing count protects wired, configured and physically declared ports", () => {
  const topology = fixture();
  const last = topology.nodes[0].data.ports[7];
  const edge = { id: "e", source: "sw", sourceHandle: last.name, target: "pc", targetHandle: topology.nodes[1].data.ports[0].name };
  const wired = { ...topology, edges: [edge] };
  assert.throws(() => resizeTopologyDevice(wired, "sw", 4), /liaison/);
  last.enabled = true;
  assert.throws(() => resizeTopologyDevice(topology, "sw", 4), /désactivez/);
  last.enabled = false;
  const declared = setDeclaredPortMedia(topology, "sw", last.name, ["fiber", "dac"]);
  assert.throws(() => resizeTopologyDevice(declared, "sw", 4), /profil physique/);
  const cleared = setDeclaredPortMedia(declared, "sw", last.name, []);
  assert.equal(resizeTopologyDevice(cleared, "sw", 4).nodes[0].data.ports.length, 4);
});

test("custom quick layouts generate all 52 interfaces and compatible preset round-trips", () => {
  const spec = { ...defaultQuickSwitch(), portCount: 48, uplinkCount: 4, uplinkType: "Te" as const,
    groups: [{ ports: "1-48", mode: "access" as const, vlans: "10" }, { ports: "49-52", mode: "trunk" as const, vlans: "1,10" }] };
  const result = prepareQuickSwitch(spec);
  assert.equal(result.portCount, 52);
  assert.equal(result.assigned, 52);
  assert.match(result.configuration.text, /interface TenGigabitEthernet1\/1\/4/);
  assert.equal(readQuickSwitchPresets(JSON.stringify([{ name: "48+4", spec }]))[0].spec.portCount, 48);
  assert.throws(() => prepareQuickSwitch({ ...spec, profile: "c9200l-24t-4g" }), /Fixed hardware/);
});

test("medium settings preserve declared power and reject an incompatible installed cable", () => {
  const topology = fixture();
  const name = topology.nodes[0].data.ports[0].name;
  const edge = { id: "e", source: "sw", sourceHandle: name, target: "pc", targetHandle: topology.nodes[1].data.ports[0].name };
  const physical = setDeclaredPortMedia({ ...topology, edges: [edge] }, "sw", name, ["copper"]);
  physical.physical!.ports[0].poeMaxWatts = 30;
  physical.physical!.cables.push({ edgeId: "e", medium: "copper" });
  assert.throws(() => setDeclaredPortMedia(physical, "sw", name, ["fiber"]), /incompatible/);
  assert.throws(() => setDeclaredPortMedia(physical, "sw", name, []), /PoE/);
  assert.equal(setDeclaredPortMedia(physical, "sw", name, ["copper", "fiber"]).physical!.ports[0].poeMaxWatts, 30);
});
