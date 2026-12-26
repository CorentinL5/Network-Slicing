import { test } from "node:test";
import assert from "node:assert/strict";
import { ciscoAdapter } from "../src/vendors/cisco.ts";
import { fortigateAdapter } from "../src/vendors/fortigate.ts";
import { createFortigateVpnPair } from "../src/network/fortigateWan.ts";
import { hasRoutedVpnUnderlay, simulatePing } from "../src/network/simulation.ts";
import type { NetworkNode, Topology } from "../src/network/projects.ts";

function routedFixture(): Topology {
  const a = fortigateAdapter.createDevice("firewall", "FGA");
  const b = fortigateAdapter.createDevice("firewall", "FGB");
  a.siteId = "a"; b.siteId = "b";
  for (const [device, wan, lan] of [[a, "192.0.2.2", "10.1.0.1"], [b, "198.51.100.2", "10.2.0.1"]] as const) {
    Object.assign(device.ports[0], { enabled: true, zone: "wan", address: wan, prefix: 30 });
    Object.assign(device.ports[1], { enabled: true, zone: "lan", address: lan, prefix: 24 });
  }
  a.routes = [{ network: "198.51.100.0", prefix: 30, nextHop: "192.0.2.1" }];
  b.routes = [{ network: "192.0.2.0", prefix: 30, nextHop: "198.51.100.1" }];
  const router = ciscoAdapter.createDevice("router", "ISP");
  Object.assign(router.ports[0], { enabled: true, address: "192.0.2.1", prefix: 30 });
  Object.assign(router.ports[1], { enabled: true, address: "198.51.100.1", prefix: 30 });
  const nodes: NetworkNode[] = [a, b, router].map((data, i) => ({ id: ["a", "b", "isp"][i], type: "device", position: { x: 0, y: 0 }, data }));
  for (const [id, address, gateway] of [["p1", "10.1.0.2", "10.1.0.1"], ["p2", "10.2.0.2", "10.2.0.1"]]) {
    const data = ciscoAdapter.createDevice("pc", id);
    Object.assign(data.ports[0], { enabled: true, address, gateway, prefix: 24 });
    nodes.push({ id, type: "device", position: { x: 0, y: 0 }, data });
  }
  const edge = (id: string, source: string, sourceHandle: string, target: string, targetHandle: string) => ({ id, source, sourceHandle, target, targetHandle });
  const topology = createFortigateVpnPair({ nodes,
    edges: [edge("wan-a", "a", "port1", "isp", router.ports[0].name), edge("wan-b", "b", "port1", "isp", router.ports[1].name), edge("lan1", "a", "port2", "p1", "Ethernet0"), edge("lan2", "b", "port2", "p2", "Ethernet0")],
    sites: [{ id: "a", name: "A", network: "10.1.0.0", prefix: 16 }, { id: "b", name: "B", network: "10.2.0.0", prefix: 16 }],
  }, { name: "VPN_AB", source: "a", target: "b", sourceWan: "port1", targetWan: "port1", sourceLan: "port2", targetLan: "port2" }, "vpn");
  for (const node of topology.nodes.slice(0, 2)) node.data.firewall!.vpn[0].traffic = { services: ["PING"], route: true, blackhole: true, inbound: true, outbound: true };
  return topology;
}

test("routed IPsec underlay requires both directions and active links", () => {
  const topology = routedFixture();
  assert.equal(hasRoutedVpnUnderlay(topology, "a", "port1", "b", "port1"), true);
  assert.equal(simulatePing(topology, "p1", "p2").status, "reachable");
  topology.nodes[1].data.routes = [];
  assert.equal(hasRoutedVpnUnderlay(topology, "a", "port1", "b", "port1"), false);
  assert.equal(simulatePing(topology, "p1", "p2").status, "blocked");
});

test("routed IPsec underlay rejects broken links and unsupported transit", () => {
  const topology = routedFixture();
  topology.edges = topology.edges.filter(edge => edge.id !== "wan-b");
  assert.equal(hasRoutedVpnUnderlay(topology, "a", "port1", "b", "port1"), false);
  const other = routedFixture();
  other.nodes[2].data.ospf = { process: 1, routerId: "192.0.2.1" };
  assert.equal(hasRoutedVpnUnderlay(other, "a", "port1", "b", "port1"), false);
});

test("routed IPsec evaluates ingress ACLs for IKE, NAT-T and ESP in both directions", () => {
  const topology = routedFixture();
  const router = topology.nodes[2].data;
  const ingress = router.ports[0];
  ingress.aclIn = "WAN";
  const any = { address: "0.0.0.0", prefix: 0 };
  router.acls = [{ name: "WAN", rules: [
    { action: "permit", protocol: "udp", destinationPort: 500, source: any, destination: any },
    { action: "permit", protocol: "udp", destinationPort: 4500, source: any, destination: any },
  ] }];
  assert.equal(hasRoutedVpnUnderlay(topology, "a", "port1", "b", "port1"), false);
  router.acls[0].rules.push({ action: "permit", protocol: "ip", source: any, destination: any });
  assert.equal(hasRoutedVpnUnderlay(topology, "a", "port1", "b", "port1"), true);
  router.acls[0].rules.unshift({ action: "deny", protocol: "udp", destinationPort: 500, source: any, destination: any });
  assert.equal(hasRoutedVpnUnderlay(topology, "a", "port1", "b", "port1"), false);
});

test("direct IPsec also respects endpoint ingress ACLs", () => {
  const topology = routedFixture();
  const a = topology.nodes[0].data, b = topology.nodes[1].data;
  Object.assign(a.ports[0], { address: "192.0.2.1", prefix: 30 });
  Object.assign(b.ports[0], { address: "192.0.2.2", prefix: 30 });
  topology.edges = topology.edges.filter(edge => !edge.id.startsWith("wan-"));
  topology.edges.push({ id: "direct", source: "a", sourceHandle: "port1", target: "b", targetHandle: "port1" });
  a.ports[0].aclIn = "BLOCK";
  a.acls = [{ name: "BLOCK", rules: [] }];
  assert.equal(hasRoutedVpnUnderlay(topology, "a", "port1", "b", "port1"), false);
  a.acls[0].rules.push({ action: "permit", protocol: "ip", source: { address: "0.0.0.0", prefix: 0 }, destination: { address: "0.0.0.0", prefix: 0 } });
  assert.equal(hasRoutedVpnUnderlay(topology, "a", "port1", "b", "port1"), true);
});
