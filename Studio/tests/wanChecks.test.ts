import { test } from "node:test";
import assert from "node:assert/strict";
import { fortigateAdapter } from "../src/vendors/fortigate.ts";
import { ciscoAdapter } from "../src/vendors/cisco.ts";
import { checkSdwanUnderlay } from "../src/network/fortigateWan.ts";
import { simulatePing } from "../src/network/simulation.ts";
import type { Topology } from "../src/network/projects.ts";

test("SD-WAN distinguishes modeled gateway failures and external gateways", () => {
  const firewall = fortigateAdapter.createDevice("firewall", "FG");
  const router = ciscoAdapter.createDevice("router", "R");
  Object.assign(firewall.ports[0], { enabled: true, zone: "wan", address: "192.0.2.2", prefix: 30 });
  Object.assign(firewall.ports[1], { enabled: true, zone: "wan", address: "198.51.100.2", prefix: 30 });
  Object.assign(router.ports[0], { enabled: true, address: "192.0.2.1", prefix: 30 });
  firewall.firewall = { objects: [], policies: [], vips: [], vpn: [], relays: [], sdwan: {
    members: [{ interface: "port1", gateway: "192.0.2.1", priority: 1 }, { interface: "port2", gateway: "198.51.100.1", priority: 2 }],
    probeTarget: "203.0.113.1", latencyMs: 150, lossPercent: 5,
  } };
  const topology: Topology = {
    nodes: [firewall, router].map((data, index) => ({ id: index ? "r" : "fg", type: "device", position: { x: 0, y: 0 }, data })),
    edges: [{ id: "wan", source: "fg", target: "r", sourceHandle: "port1", targetHandle: router.ports[0].name }],
  };
  assert.deepEqual(checkSdwanUnderlay(topology).map(check => check.status), ["pass", "unverified", "unverified"]);
  assert.deepEqual(checkSdwanUnderlay(topology, "wan").map(check => check.status), ["fail", "unverified", "fail"]);
  assert.throws(() => checkSdwanUnderlay(topology, "missing"), /introuvable/);
});

test("unrelated VPN does not make a local flow unknown", () => {
  const a = ciscoAdapter.createDevice("router", "A");
  const b = ciscoAdapter.createDevice("router", "B");
  const fg = fortigateAdapter.createDevice("firewall", "FG");
  Object.assign(a.ports[0], { enabled: true, address: "192.0.2.1", prefix: 30 });
  Object.assign(b.ports[0], { enabled: true, address: "192.0.2.2", prefix: 30 });
  fg.firewall = { objects: [], policies: [], vips: [], relays: [], vpn: [{ name: "VPN", interface: "port1", remoteGateway: "198.51.100.1", localNetwork: "10.1.0.0", localPrefix: 24, remoteNetwork: "10.2.0.0", remotePrefix: 24 }] };
  const topology: Topology = {
    nodes: [a, b, fg].map((data, index) => ({ id: String(index), type: "device", position: { x: 0, y: 0 }, data })),
    edges: [{ id: "ab", source: "0", target: "1", sourceHandle: a.ports[0].name, targetHandle: b.ports[0].name }],
  };
  assert.equal(simulatePing(topology, "0", "1").status, "reachable");
  topology.siteLinks = [{ id: "vpn", source: "0", target: "2", transport: "vpn" }];
  assert.equal(simulatePing(topology, "0", "1").status, "reachable");
});
