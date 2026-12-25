import { test } from "node:test";
import assert from "node:assert/strict";
import { unmanagedAdapter } from "../src/vendors/unmanaged.ts";
import { vendors } from "../src/vendors/index.ts";
import { assessDeviceCompatibility } from "../src/vendors/capabilities.ts";
import { ciscoAdapter } from "../src/vendors/cisco.ts";
import { simulatePing } from "../src/network/simulation.ts";
import { prepareDeployment } from "../src/network/configurations.ts";
import type { Device } from "../src/network/model.ts";
import type { NetworkNode, Topology } from "../src/network/projects.ts";

function node(id: string, data: Device): NetworkNode {
  return { id, type: "device", position: { x: 0, y: 0 }, data };
}
function link(a: NetworkNode, ai: number, b: NetworkNode, bi: number) {
  return {
    id: `${a.id}-${ai}-${b.id}-${bi}`,
    source: a.id, sourceHandle: a.data.ports[ai].name,
    target: b.id, targetHandle: b.data.ports[bi].name,
  };
}
function pc(id: string, address: string) {
  const data = ciscoAdapter.createDevice("pc", id);
  Object.assign(data.ports[0], { enabled: true, address, prefix: 24 });
  return node(id, data);
}

test("generic unmanaged profiles produce guides and reject managed settings", () => {
  const data = unmanagedAdapter.createDevice("switch", "SW1", "unmanaged-8");
  assert.equal(data.ports.length, 8);
  assert.ok(data.ports.every((port) => port.enabled));
  assert.equal(assessDeviceCompatibility(data, vendors).profile?.output, "guide");
  const guide = unmanagedAdapter.generate(data);
  assert.equal(guide.filename, "SW1.md");
  assert.match(guide.text, /aucune séparation VLAN/i);
  const deployment = prepareDeployment({ nodes: [node("SW1", data)], edges: [] });
  assert.equal(deployment.devices[0].configuration?.filename, "SW1.md");
  data.ports[0].mode = "trunk";
  assert.throws(() => unmanagedAdapter.generate(data), /non manageable/);
  assert.throws(() => unmanagedAdapter.createDevice("router", "R1"));
  assert.throws(() => unmanagedAdapter.createDevice("switch", "SW2", "unknown"));
});

test("unmanaged switch forwards untagged traffic without managed VLAN settings", () => {
  const a = pc("PC1", "192.168.10.2");
  const b = pc("PC2", "192.168.10.3");
  const sw = node("SW1", unmanagedAdapter.createDevice("switch", "SW1"));
  const topology: Topology = { nodes: [a, sw, b], edges: [link(a, 0, sw, 0), link(sw, 1, b, 0)] };
  assert.equal(simulatePing(topology, a.id, b.id).reachable, true);
  topology.edges.pop();
  assert.equal(simulatePing(topology, a.id, b.id).reachable, false);
});

test("transparent bridge preserves tags between managed trunks", () => {
  const a = pc("PC1", "192.168.10.2");
  const b = pc("PC2", "192.168.10.3");
  const left = node("SW1", ciscoAdapter.createDevice("switch", "SW1"));
  const right = node("SW2", ciscoAdapter.createDevice("switch", "SW2"));
  const bridge = node("HUB1", unmanagedAdapter.createDevice("switch", "HUB1"));
  for (const sw of [left, right]) {
    sw.data.vlans = [{ id: 10, name: "USERS" }, { id: 20, name: "LAB" }];
    Object.assign(sw.data.ports[0], { enabled: true, mode: "trunk", allowedVlans: "10,20" });
    Object.assign(sw.data.ports[1], { enabled: true, vlan: 10 });
  }
  const topology: Topology = {
    nodes: [a, left, bridge, right, b],
    edges: [link(a, 0, left, 1), link(left, 0, bridge, 0), link(bridge, 1, right, 0), link(right, 1, b, 0)],
  };
  assert.equal(simulatePing(topology, a.id, b.id).reachable, true);
  right.data.ports[0].allowedVlans = "20";
  assert.equal(simulatePing(topology, a.id, b.id).reachable, false);
});
