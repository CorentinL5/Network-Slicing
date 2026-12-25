import { test } from "node:test";
import assert from "node:assert/strict";
import { exportNetboxPlan, importNetbox, readNetboxSnapshot, type NetboxMapping } from "../src/network/netboxExchange.ts";
import { vendors } from "../src/vendors/index.ts";

const fixture = () => ({
  devices: { next: null, results: [{ id: 1, name: "SW1" }, { id: 2, name: "SW2" }] },
  interfaces: [
    { id: 11, device: { id: 1 }, name: "GigabitEthernet1/0/1", enabled: true, mode: { value: "access" }, untagged_vlan: { vid: 10 } },
    { id: 22, device: { id: 2 }, name: "GigabitEthernet1/0/2", enabled: true, mode: { value: "tagged" }, untagged_vlan: { vid: 1 }, tagged_vlans: [{ vid: 10 }] },
  ],
  ipAddresses: [{ address: "192.0.2.1/24", assigned_object_type: "dcim.interface", assigned_object_id: 11 }],
  cables: [{ a_terminations: [{ object_type: "dcim.interface", object_id: 11 }], b_terminations: [{ object_type: "dcim.interface", object_id: 22 }] }],
});
const mapping = (): NetboxMapping => ({
  devices: { 1: { vendor: "cisco", kind: "switch" }, 2: { vendor: "cisco", kind: "switch" } },
  interfaces: { 11: vendors.cisco.createDevice("switch", "SW1").ports[0].name, 22: vendors.cisco.createDevice("switch", "SW2").ports[1].name },
});
test("NetBox snapshots map explicitly into a new topology", () => {
  const raw = fixture(), snapshot = readNetboxSnapshot(raw);
  const topology = importNetbox(snapshot, mapping());
  assert.equal(topology.nodes.length, 2);
  assert.equal(topology.edges.length, 1);
  assert.equal(topology.nodes[0].data.ports[0].address, "192.0.2.1");
  assert.equal(topology.nodes[1].data.ports[1].allowedVlans, "1,10");
  assert.equal(raw.interfaces[0].enabled, true);
  const incomplete = mapping();
  delete incomplete.interfaces[11];
  assert.throws(() => importNetbox(snapshot, incomplete));
  assert.throws(() => readNetboxSnapshot({ ...raw, devices: { ...raw.devices, next: "https://example.invalid/page2" } }));
  assert.throws(() => readNetboxSnapshot({ ...raw, interfaces: [...raw.interfaces, raw.interfaces[0]] }));
  assert.throws(() => readNetboxSnapshot({ ...raw, ipAddresses: [{ ...raw.ipAddresses[0], vrf: { id: 1 } }] }));
});
test("NetBox plan resolves dependencies in order without sending requests", () => {
  const topology = importNetbox(readNetboxSnapshot(fixture()), mapping());
  const ids = Object.fromEntries(topology.nodes.map(node => [node.id, { site: 1, role: 2, deviceType: 3 }]));
  const plan = exportNetboxPlan(topology, ids);
  assert.equal(plan.format, "network-studio-netbox-plan-1");
  assert.equal(plan.requests[0].endpoint, "/api/dcim/devices/");
  const seen = new Set<string>();
  const check = (value: unknown) => {
    if (!value || typeof value !== "object") return;
    if ("$ref" in value) assert.ok(seen.has(String(value.$ref)), String(value.$ref));
    else for (const child of Object.values(value)) check(child);
  };
  for (const request of plan.requests) { check(request.body); seen.add(request.key); }
  assert.ok(plan.requests.some(request => request.endpoint === "/api/dcim/cables/"));
  assert.throws(() => exportNetboxPlan(topology, {}));
  topology.edges.push({ ...topology.edges[0], id: "duplicate" });
  assert.throws(() => exportNetboxPlan(topology, ids));
});
