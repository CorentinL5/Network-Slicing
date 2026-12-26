import { test } from "node:test";
import assert from "node:assert/strict";
import { ciscoAdapter } from "../src/vendors/cisco.ts";
import { fortigateAdapter } from "../src/vendors/fortigate.ts";
import { createFortigateVpnPair } from "../src/network/fortigateWan.ts";
import { simulatePing, simulateFlow } from "../src/network/simulation.ts";
import type { NetworkNode, Topology } from "../src/network/projects.ts";

function fixture(): Topology {
  const a = fortigateAdapter.createDevice("firewall", "FGA");
  const b = fortigateAdapter.createDevice("firewall", "FGB");
  a.siteId = "a"; b.siteId = "b";
  for (const [device, wan, lan] of [[a, "192.0.2.1", "10.1.0.1"], [b, "192.0.2.2", "10.2.0.1"]] as const) {
    Object.assign(device.ports[0], { enabled: true, zone: "wan", address: wan, prefix: 30 });
    Object.assign(device.ports[1], { enabled: true, zone: "lan", address: lan, prefix: 24 });
  }
  const nodes: NetworkNode[] = [a, b].map((data, i) => ({ id: i ? "b" : "a", type: "device", position: { x: 0, y: 0 }, data }));
  for (const [id, address, gateway] of [["p1", "10.1.0.2", "10.1.0.1"], ["p2", "10.2.0.2", "10.2.0.1"]]) {
    const data = ciscoAdapter.createDevice("pc", id);
    Object.assign(data.ports[0], { enabled: true, address, gateway, prefix: 24 });
    nodes.push({ id, type: "device", position: { x: 0, y: 0 }, data });
  }
  const edge = (id: string, source: string, sourceHandle: string, target: string, targetHandle: string) => ({ id, source, sourceHandle, target, targetHandle });
  return createFortigateVpnPair({
    nodes,
    edges: [edge("wan", "a", "port1", "b", "port1"), edge("lan1", "a", "port2", "p1", "Ethernet0"), edge("lan2", "b", "port2", "p2", "Ethernet0")],
    sites: [{ id: "a", name: "A", network: "10.1.0.0", prefix: 16 }, { id: "b", name: "B", network: "10.2.0.0", prefix: 16 }],
  }, { name: "VPN_AB", source: "a", target: "b", sourceWan: "port1", targetWan: "port1", sourceLan: "port2", targetLan: "port2" }, "vpn");
}

test("VPN requires explicit route and directional policy, and checks reverse state", () => {
  const topology = fixture();
  assert.equal(simulatePing(topology, "p1", "p2").status, "unknown");
  for (const node of topology.nodes.slice(0, 2)) node.data.firewall!.vpn[0].traffic = {
    services: ["PING", "HTTPS"], route: true, outbound: true, inbound: true, blackhole: true,
  };
  const ping = simulatePing(topology, "p1", "p2");
  assert.equal(ping.status, "reachable", ping.message);
  assert.equal(simulateFlow(topology, "p1", "p2", { protocol: "tcp", sourcePort: 50000, destinationPort: 443 }).status, "reachable");
  topology.nodes[1].data.firewall!.vpn[0].traffic!.inbound = false;
  assert.equal(simulatePing(topology, "p1", "p2").status, "blocked");
  topology.nodes[1].data.firewall!.vpn[0].traffic!.inbound = true;
  topology.edges = topology.edges.filter(edge => edge.id !== "wan");
  assert.equal(simulatePing(topology, "p1", "p2").status, "blocked");
  topology.nodes[0].data.firewall!.vpn[0].traffic!.blackhole = false;
  assert.equal(simulatePing(topology, "p1", "p2").status, "unknown");
});

test("SD-WAN chooses the reachable priority member and does not invent an SLA", () => {
  const make = (id: string, kind: "pc" | "router" | "switch" | "firewall"): NetworkNode => ({
    id, type: "device", position: { x: 0, y: 0 },
    data: kind === "firewall" ? fortigateAdapter.createDevice(kind, id) : ciscoAdapter.createDevice(kind, id),
  });
  const fg = make("FG", "firewall"), r1 = make("R1", "router"), r2 = make("R2", "router");
  const sw = make("SW", "switch"), a = make("A", "pc"), b = make("B", "pc");
  sw.data.ports.forEach(port => { port.enabled = true; });
  const address = (node: NetworkNode, index: number, ip: string, zone?: "lan" | "wan", gateway?: string) =>
    Object.assign(node.data.ports[index], { enabled: true, address: ip, prefix: 24, zone, gateway });
  address(fg, 0, "10.1.0.1", "lan"); address(fg, 1, "192.0.2.2", "wan"); address(fg, 2, "198.51.100.2", "wan");
  address(r1, 0, "192.0.2.1"); address(r1, 1, "10.2.0.1");
  address(r2, 0, "198.51.100.1"); address(r2, 1, "10.2.0.2");
  address(a, 0, "10.1.0.2", undefined, "10.1.0.1"); address(b, 0, "10.2.0.3", undefined, "10.2.0.2");
  fg.data.firewall = { objects: [], vips: [], vpn: [], relays: [], policies: [1, 2].map(i => ({
    name: `allow${i}`, from: "port1", to: `port${i + 1}`, source: "all", destination: "all", services: ["ALL"], action: "accept", nat: false,
  })), sdwan: { members: [
    { interface: "port2", gateway: "192.0.2.1", priority: 1 },
    { interface: "port3", gateway: "198.51.100.1", priority: 2 },
  ], probeTarget: "203.0.113.1", latencyMs: 100, lossPercent: 5 } };
  fg.data.routes = ["192.0.2.1", "198.51.100.1"].map(nextHop => ({ network: "0.0.0.0", prefix: 0, nextHop }));
  fg.data.firewall.policies.push({
    name: "return-backup", from: "port3", to: "port1", source: "all", destination: "all", services: ["ALL"], action: "accept", nat: false,
  });
  r1.data.routes = [{ network: "10.1.0.0", prefix: 24, nextHop: "192.0.2.2" }];
  r2.data.routes = [{ network: "10.1.0.0", prefix: 24, nextHop: "198.51.100.2" }];
  const link = (id: string, x: NetworkNode, xi: number, y: NetworkNode, yi: number) => ({
    id, source: x.id, sourceHandle: x.data.ports[xi].name, target: y.id, targetHandle: y.data.ports[yi].name,
  });
  const topology: Topology = { nodes: [fg, r1, r2, sw, a, b], edges: [
    link("lan", a, 0, fg, 0), link("primary", fg, 1, r1, 0), link("backup", fg, 2, r2, 0),
    link("r1sw", r1, 1, sw, 0), link("r2sw", r2, 1, sw, 1), link("end", sw, 2, b, 0),
  ] };
  const first = simulatePing(topology, "A", "B");
  assert.equal(first.status, "reachable", first.message);
  assert.ok(first.path.includes("R1"));
  const failed = simulatePing({ ...topology, edges: topology.edges.filter(e => e.id !== "primary") }, "A", "B");
  assert.equal(failed.status, "reachable", failed.message);
  assert.ok(failed.path.includes("R2"));
  fg.data.routes.pop();
  assert.equal(simulatePing(topology, "A", "B").status, "unknown");
});

test("FortiGate VPN candidate contains declared routes and directional policies without secrets", () => {
  const topology = fixture();
  const device = topology.nodes[0].data;
  device.firewall!.vpn[0].traffic = { services: ["PING"], route: true, blackhole: true, outbound: true, inbound: false };
  const result = fortigateAdapter.generate(device);
  const candidate = result.attachments?.find(item => item.filename.endsWith("-vpn-candidat.conf"));
  assert.ok(candidate);
  assert.match(candidate.text, /set blackhole enable/);
  assert.match(candidate.text, /set service "PING"/);
  assert.match(candidate.text, /set nat disable/);
  assert.doesNotMatch(candidate.text, /_IN"|psksecret/);
});
