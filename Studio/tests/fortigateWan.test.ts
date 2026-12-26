import { test } from "node:test";
import assert from "node:assert/strict";
import { fortigateAdapter, fortigateSdwanCandidate } from "../src/vendors/fortigate.ts";
import { checkVpnDesign, checkVpnUnderlay, createFortigateVpnPair, previewFortigateVpnPair, type FortigateVpnPairPlan } from "../src/network/fortigateWan.ts";
import type { Topology } from "../src/network/projects.ts";
import { createConfigurationFiles, generateConfigurations } from "../src/network/configurations.ts";
import { strFromU8 } from "fflate";

function fixture(): { topology: Topology; plan: FortigateVpnPairPlan } {
  const first = fortigateAdapter.createDevice("firewall", "FG_A");
  const second = fortigateAdapter.createDevice("firewall", "FG_B");
  first.siteId = "a";
  second.siteId = "b";
  Object.assign(first.ports[0], { enabled: true, zone: "wan", address: "192.0.2.1", prefix: 30 });
  Object.assign(second.ports[0], { enabled: true, zone: "wan", address: "192.0.2.2", prefix: 30 });
  Object.assign(first.ports[1], { enabled: true, zone: "lan", address: "10.1.0.1", prefix: 24 });
  Object.assign(second.ports[1], { enabled: true, zone: "dmz", address: "10.2.0.1", prefix: 24 });
  return {
    topology: {
      nodes: [first, second].map((data, index) => ({ id: index ? "b" : "a", type: "device", position: { x: index * 100, y: 0 }, data })),
      edges: [{ id: "wan", source: "a", target: "b", sourceHandle: "port1", targetHandle: "port1" }],
      sites: [{ id: "a", name: "A", network: "10.1.0.0", prefix: 16 }, { id: "b", name: "B", network: "10.2.0.0", prefix: 16 }],
    },
    plan: { name: "VPN_AB", source: "a", target: "b", sourceWan: "port1", targetWan: "port1", sourceLan: "port2", targetLan: "port2" },
  };
}

test("VPN pair previews direct underlay and writes reciprocal selectors atomically", () => {
  const { topology, plan } = fixture();
  const preview = previewFortigateVpnPair(topology, plan);
  assert.equal(preview.directUnderlay, true);
  assert.equal(preview.source.remoteGateway, "192.0.2.2");
  assert.equal(preview.target.localNetwork, "10.2.0.0");
  const updated = createFortigateVpnPair(topology, plan, "link");
  assert.equal(topology.nodes[0].data.firewall, undefined);
  assert.equal(updated.nodes[0].data.firewall?.vpn[0].remoteNetwork, "10.2.0.0");
  assert.equal(updated.nodes[1].data.firewall?.vpn[0].remoteNetwork, "10.1.0.0");
  assert.equal(updated.siteLinks?.[0].transport, "vpn");
  const [check] = checkVpnUnderlay(updated, "wan");
  assert.equal(check.tunnels[0].baseline, true);
  assert.equal(check.tunnels[0].after, false);
  assert.deepEqual(checkVpnDesign(updated).map(item => item.status), ["pass", "unverified"]);
  assert.deepEqual(checkVpnDesign(updated, "wan").map(item => item.status), ["fail", "unverified"]);
  updated.nodes[1].data.firewall!.vpn[0].remoteGateway = "192.0.2.3";
  assert.deepEqual(checkVpnDesign(updated).map(item => item.status), ["fail"]);
  assert.throws(() => createFortigateVpnPair(updated, plan, "link2"), /déjà utilisé/);
});

test("VPN pair identifies unknown underlay and rejects overlapping protected networks", () => {
  const { topology, plan } = fixture();
  topology.edges = [];
  assert.equal(previewFortigateVpnPair(topology, plan).directUnderlay, false);
  topology.nodes[1].data.ports[1].address = "10.1.0.2";
  assert.throws(() => previewFortigateVpnPair(topology, plan), /distincts/);
  assert.equal(topology.nodes[0].data.firewall, undefined);
});

test("SD-WAN candidate orders members and declares SLA without altering physical routes", () => {
  const { topology } = fixture();
  const device = topology.nodes[0].data;
  Object.assign(device.ports[2], { enabled: true, zone: "wan", address: "198.51.100.2", prefix: 30 });
  device.firewall = { objects: [], policies: [], vips: [], vpn: [], relays: [], sdwan: {
    members: [{ interface: "port3", gateway: "198.51.100.1", priority: 2 }, { interface: "port1", gateway: "192.0.2.2", priority: 1 }],
    probeTarget: "203.0.113.1", latencyMs: 150, lossPercent: 5,
  } };
  const candidate = fortigateSdwanCandidate(device)!;
  assert.match(candidate, /edit 1\n   set interface "port1"/);
  assert.match(candidate, /set latency-threshold 150/);
  assert.match(candidate, /set packetloss-threshold 5/);
  assert.match(candidate, /set mode sla/);
  assert.match(candidate, /set priority-members 1 2/);
  assert.equal(fortigateAdapter.generate(device).attachments?.[0].text, candidate);
  const configs = generateConfigurations(topology);
  const files = createConfigurationFiles(configs, { id: "wan-test", name: "WAN", topology }).files;
  assert.equal(strFromU8(files["candidates/FG_A-sdwan-candidat.conf"]), candidate);
});
