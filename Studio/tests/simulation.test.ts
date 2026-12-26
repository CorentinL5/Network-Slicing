import { test } from "node:test";
import assert from "node:assert/strict";
import { ciscoAdapter } from "../src/vendors/cisco.ts";
import { vendors } from "../src/vendors/index.ts";
import {
  diagnose,
  listDhcpLeases,
  simulatePing,
  simulateFlow,
  simulateLinkFailure,
} from "../src/network/simulation.ts";
import type { NetworkNode, Topology } from "../src/network/projects.ts";
import type { DeviceKind } from "../src/network/model.ts";

function node(id: string, kind: DeviceKind): NetworkNode {
  return {
    id,
    type: "device",
    position: { x: 0, y: 0 },
    data: ciscoAdapter.createDevice(kind, id),
  };
}
function link(a: NetworkNode, ai: number, b: NetworkNode, bi: number) {
  a.data.ports[ai].enabled = true;
  b.data.ports[bi].enabled = true;
  return {
    id: `${a.id}-${ai}-${b.id}-${bi}`,
    source: a.id,
    sourceHandle: a.data.ports[ai].name,
    target: b.id,
    targetHandle: b.data.ports[bi].name,
  };
}
function pc(id: string, address: string, gateway: string) {
  const result = node(id, "pc");
  Object.assign(result.data.ports[0], { address, gateway, prefix: 24 });
  return result;
}
function interVlan(): Topology {
  const r = node("R1", "router"),
    sw = node("SW1", "switch"),
    a = pc("PC1", "192.168.10.2", "192.168.10.1"),
    b = pc("PC2", "192.168.20.2", "192.168.20.1");
  sw.data.vlans = [
    { id: 10, name: "USERS" },
    { id: 20, name: "LAB" },
  ];
  Object.assign(sw.data.ports[0], { mode: "trunk", allowedVlans: "10,20" });
  sw.data.ports[1].vlan = 10;
  sw.data.ports[2].vlan = 20;
  r.data.ports[0].subinterfaces = [
    { vlan: 10, address: "192.168.10.1", prefix: 24, enabled: true },
    { vlan: 20, address: "192.168.20.1", prefix: 24, enabled: true },
  ];
  return {
    nodes: [r, sw, a, b],
    edges: [link(r, 0, sw, 0), link(sw, 1, a, 0), link(sw, 2, b, 0)],
  };
}
test("802.1Q inter-VLAN ping succeeds and fails when the trunk blocks a VLAN", () => {
  const topology = interVlan();
  const r = simulatePing(topology, "PC1", "PC2");
  assert.equal(r.reachable, true);
  assert.deepEqual(r.path, ["PC1", "SW1", "R1", "SW1", "PC2"]);
  topology.nodes[1].data.ports[0].allowedVlans = "10";
  assert.equal(simulatePing(topology, "PC1", "PC2").reachable, false);
});
test("link failure compares before and after without changing the saved topology", () => {
  const topology = interVlan();
  const result = simulateLinkFailure(
    topology,
    "PC1",
    "PC2",
    topology.edges[0].id,
  );
  assert.equal(result.before.status, "reachable");
  assert.equal(result.after.status, "blocked");
  assert.equal(topology.edges.length, 3);
  assert.equal(simulatePing(topology, "PC1", "PC2").reachable, true);
  topology.nodes[0].data.bgp = { asn: 65000, neighbors: [], networks: [] };
  assert.equal(simulatePing(topology, "PC1", "PC2").status, "unknown");
});
test("DHCP assigns unused address and gateway over a VLAN trunk", () => {
  const topology = interVlan(),
    router = topology.nodes[0].data,
    client = topology.nodes[2].data.ports[0];
  router.dhcpPools = [
    {
      name: "USERS",
      address: "192.168.10.0",
      prefix: 24,
      gateway: "192.168.10.1",
      first: "192.168.10.10",
      last: "192.168.10.20",
      dns: "1.1.1.1",
    },
  ];
  client.dhcp = true;
  client.address = "";
  client.gateway = "";
  assert.deepEqual(listDhcpLeases(topology), [
    {
      hostname: "PC1",
      address: "192.168.10.10",
      prefix: 24,
      gateway: "192.168.10.1",
    },
  ]);
  assert.equal(simulatePing(topology, "PC1", "PC2").reachable, true);
  const script = ciscoAdapter.generate(router).text;
  assert.match(script, /encapsulation dot1Q 10/);
  assert.match(
    script,
    /ip dhcp excluded-address 192\.168\.10\.1 192\.168\.10\.9/,
  );
  assert.match(script, /ip dhcp pool USERS/);
  assert.match(script, /default-router 192\.168\.10\.1/);
});
function routed() {
  const r1 = node("R1", "router"),
    r2 = node("R2", "router"),
    a = pc("PC1", "192.168.10.2", "192.168.10.1"),
    b = pc("PC2", "192.168.20.2", "192.168.20.1");
  Object.assign(r1.data.ports[0], { address: "192.168.10.1" });
  Object.assign(r2.data.ports[0], { address: "192.168.20.1" });
  Object.assign(r1.data.ports[1], { address: "10.0.0.1", prefix: 30 });
  Object.assign(r2.data.ports[1], { address: "10.0.0.2", prefix: 30 });
  return {
    nodes: [r1, r2, a, b],
    edges: [link(r1, 0, a, 0), link(r2, 0, b, 0), link(r1, 1, r2, 1)],
  };
}
test("static routing requires a return route and inbound ACL denies ICMP", () => {
  const topology = routed(),
    a = topology.nodes[0].data,
    b = topology.nodes[1].data;
  a.routes = [{ network: "192.168.20.0", prefix: 24, nextHop: "10.0.0.2" }];
  assert.equal(simulatePing(topology, "PC1", "PC2").reachable, false);
  b.routes = [{ network: "192.168.10.0", prefix: 24, nextHop: "10.0.0.1" }];
  assert.equal(simulatePing(topology, "PC1", "PC2").reachable, true);
  b.acls = [
    {
      name: "FILTER",
      rules: [
        {
          action: "deny",
          protocol: "icmp",
          source: { address: "0.0.0.0", prefix: 0 },
          destination: { address: "0.0.0.0", prefix: 0 },
        },
      ],
    },
  ];
  b.ports[1].aclIn = "FILTER";
  assert.match(simulatePing(topology, "PC1", "PC2").message, /ACL/);
  assert.match(ciscoAdapter.generate(b).text, /ip access-group FILTER in/);
});
test("single-area OSPF finds a logical path between routed networks", () => {
  const topology = routed();
  for (const [i, n] of topology.nodes.slice(0, 2).entries()) {
    n.data.ospf = {
      process: 1,
      routerId: `${i + 1}.${i + 1}.${i + 1}.${i + 1}`,
    };
    n.data.ports[0].ospfArea = 0;
    n.data.ports[1].ospfArea = 0;
  }
  assert.equal(simulatePing(topology, "PC1", "PC2").reachable, true);
  assert.match(
    ciscoAdapter.generate(topology.nodes[0].data).text,
    /ip ospf 1 area 0/,
  );
});
test("duplicate IP and invalid DHCP geometry are rejected", () => {
  const topology = interVlan();
  topology.nodes[3].data.ports[0].address = "192.168.10.2";
  assert.ok(diagnose(topology).some((i) => i.severity === "error"));
  assert.equal(simulatePing(topology, "PC1", "PC2").reachable, false);
});
test("Cisco switch emits STP/LACP and router emits IPv6 and NAT configuration", () => {
  const sw = node("SW1", "switch").data;
  sw.stp = "rapid-pvst";
  sw.bundles = [{ id: 1, ports: sw.ports.slice(0, 2).map((p) => p.name) }];
  sw.ports.slice(0, 2).forEach((p) => (p.enabled = true));
  const switchScript = ciscoAdapter.generate(sw).text;
  assert.match(switchScript, /spanning-tree mode rapid-pvst/);
  assert.match(switchScript, /interface Port-channel1/);
  assert.match(switchScript, /channel-group 1 mode active/);
  const router = routed().nodes[0].data;
  router.ports[0].natRole = "inside";
  router.ports[1].natRole = "outside";
  router.ports[0].ipv6 = "2001:db8::1/64";
  router.nat = {
    network: "192.168.10.0",
    prefix: 24,
    outside: router.ports[1].name,
  };
  const script = ciscoAdapter.generate(router).text;
  assert.match(script, /ipv6 unicast-routing/);
  assert.match(script, /ipv6 address 2001:db8::1\/64/);
  assert.match(
    script,
    /ip nat inside source list NS_NAT interface GigabitEthernet0\/0\/1 overload/,
  );
});

test("OSPF does not advertise an interface outside the selected area", () => {
  const topology = routed();
  for (const [i, node] of topology.nodes.slice(0, 2).entries()) {
    node.data.ospf = {
      process: 1,
      routerId: `${i + 1}.${i + 1}.${i + 1}.${i + 1}`,
    };
    node.data.ports[1].ospfArea = 0;
  }
  assert.equal(simulatePing(topology, "PC1", "PC2").reachable, false);
});


test("TCP and UDP logical flows respect transport ACL protocol and destination port", () => {
  const topology = routed();
  const router = topology.nodes[1].data;
  topology.nodes[0].data.routes = [{ network: "192.168.20.0", prefix: 24, nextHop: "10.0.0.2" }];
  router.routes = [{ network: "192.168.10.0", prefix: 24, nextHop: "10.0.0.1" }];
  router.ports[1].aclIn = "WEB";
  router.acls = [{ name: "WEB", rules: [
    { action: "permit", protocol: "tcp", destinationPort: 443, source: { address: "0.0.0.0", prefix: 0 }, destination: { address: "0.0.0.0", prefix: 0 } },
    { action: "permit", protocol: "tcp", destinationPort: 49152, source: { address: "0.0.0.0", prefix: 0 }, destination: { address: "0.0.0.0", prefix: 0 } },
  ] }];
  assert.equal(simulateFlow(topology, "PC1", "PC2", { protocol: "tcp", sourcePort: 49152, destinationPort: 443 }).status, "reachable");
  assert.equal(simulateFlow(topology, "PC1", "PC2", { protocol: "tcp", sourcePort: 49152, destinationPort: 80 }).status, "blocked");
  assert.equal(simulateFlow(topology, "PC1", "PC2", { protocol: "udp", sourcePort: 49152, destinationPort: 443 }).status, "blocked");
  assert.equal(simulatePing(topology, "PC1", "PC2").status, "blocked");
});


test("OSPF multi-area logical path crosses the backbone and rejects broken area adjacencies", () => {
  const topology = routed();
  const [a,b] = topology.nodes;
  a.data.ospf = { process: 1, routerId: "1.1.1.1" };
  b.data.ospf = { process: 10, routerId: "2.2.2.2" };
  a.data.ports[0].ospfArea = 10;
  a.data.ports[1].ospfArea = 0;
  b.data.ports[0].ospfArea = 20;
  b.data.ports[1].ospfArea = 0;
  assert.equal(simulatePing(topology, "PC1", "PC2").status, "reachable");
  b.data.ports[1].ospfArea = 20;
  assert.equal(simulatePing(topology, "PC1", "PC2").status, "blocked");
});

test("floating static routes switch to a modeled backup link in both directions", () => {
  const topology = routed();
  const [a, b] = topology.nodes;
  a.data.ports.push({ ...a.data.ports[1], name: "GigabitEthernet0/0/2", address: "10.0.0.5" });
  b.data.ports.push({ ...b.data.ports[1], name: "GigabitEthernet0/0/2", address: "10.0.0.6" });
  topology.edges.push(link(a, 2, b, 2));
  a.data.routes = [
    { network: "192.168.20.0", prefix: 24, nextHop: "10.0.0.6", distance: 200 },
    { network: "192.168.20.0", prefix: 24, nextHop: "10.0.0.2", distance: 1 },
  ];
  b.data.routes = [
    { network: "192.168.10.0", prefix: 24, nextHop: "10.0.0.1", distance: 1 },
    { network: "192.168.10.0", prefix: 24, nextHop: "10.0.0.5", distance: 200 },
  ];
  const result = simulateLinkFailure(topology, "PC1", "PC2", topology.edges[2].id);
  assert.equal(result.before.status, "reachable");
  assert.equal(result.after.status, "reachable");
  assert.equal(topology.edges.length, 4);
});

test("direct eBGP requires reciprocal ASNs and connected advertisements", () => {
  const topology = routed();
  const [a, b] = topology.nodes;
  a.data.bgp = { asn: 65001, neighbors: [{ address: "10.0.0.2", asn: 65002 }], networks: [{ address: "192.168.10.0", prefix: 24 }] };
  b.data.bgp = { asn: 65002, neighbors: [{ address: "10.0.0.1", asn: 65001 }], networks: [{ address: "192.168.20.0", prefix: 24 }] };
  const result = simulatePing(topology, "PC1", "PC2");
  assert.equal(result.status, "reachable");
  assert.ok(result.decisions?.some(step => step.method === "eBGP"));
  assert.deepEqual(result.returnPath, ["PC2", "R2", "R1", "PC1"]);
  assert.equal(simulateLinkFailure(topology, "PC1", "PC2", topology.edges[2].id).after.status, "blocked");
  b.data.bgp.neighbors[0].asn = 65003;
  assert.equal(simulatePing(topology, "PC1", "PC2").status, "unknown");
});

test("Cisco relay checks DHCP server reachability and return route", () => {
  const topology = routed();
  const [a, b, client, server] = topology.nodes;
  a.data.routes = [{ network: "192.168.20.0", prefix: 24, nextHop: "10.0.0.2" }];
  b.data.routes = [{ network: "192.168.10.0", prefix: 24, nextHop: "10.0.0.1" }];
  a.data.ports[0].dhcpRelay = "192.168.20.2";
  Object.assign(client.data.ports[0], { dhcp: true, address: "", gateway: "" });
  server.data = vendors.servers.createDevice("server", "PC2", "windows2025");
  Object.assign(server.data.ports[0], { enabled: true, address: "192.168.20.2", gateway: "192.168.20.1" });
  server.data.services!.dhcp = true;
  topology.edges[1].targetHandle = server.data.ports[0].name;
  server.data.dhcpPools = [{ name: "REMOTE", address: "192.168.10.0", prefix: 24, gateway: "192.168.10.1", first: "192.168.10.10", last: "192.168.10.20", dns: "192.168.20.2" }];
  assert.equal(listDhcpLeases(topology)[0].address, "192.168.10.10");
  b.data.routes = [];
  assert.equal(listDhcpLeases(topology)[0].address, "");
});

test("VRF Lite separates connected interfaces until explicitly in the same VRF", () => {
  const topology = routed();
  const [router] = topology.nodes;
  router.data.ports[0].vrf = "USERS";
  router.data.ports[1].vrf = "WAN";
  router.data.routes = [{ network: "192.168.20.0", prefix: 24, nextHop: "10.0.0.2", vrf: "USERS" }];
  topology.nodes[1].data.routes = [{ network: "192.168.10.0", prefix: 24, nextHop: "10.0.0.1" }];
  assert.equal(simulatePing(topology, "PC1", "PC2").status, "blocked");
  router.data.ports[1].vrf = "USERS";
  assert.equal(simulatePing(topology, "PC1", "PC2").status, "reachable");
});

test("Cisco source NAT ICMP uses translated return address without internal route on peer", () => {
  const topology = routed();
  const [router] = topology.nodes;
  router.data.routes = [{ network: "192.168.20.0", prefix: 24, nextHop: "10.0.0.2" }];
  router.data.ports[0].natRole = "inside";
  router.data.ports[1].natRole = "outside";
  router.data.nat = { network: "192.168.10.0", prefix: 24, outside: router.data.ports[1].name };
  const result = simulatePing(topology, "PC1", "PC2");
  assert.equal(result.status, "reachable");
  assert.ok(result.decisions?.some(step => step.method === "SNAT" && step.nextHop === "10.0.0.1"));
  assert.equal(simulateFlow(topology, "PC1", "PC2", { protocol: "tcp", sourcePort: 49152, destinationPort: 443 }).status, "reachable");
  assert.equal(simulateFlow(topology, "PC1", "PC2", { protocol: "udp", sourcePort: 49152, destinationPort: 53 }).status, "reachable");
});

test("three-router eBGP propagates connected prefixes and fails when the transit link is lost", () => {
  const topology = routed(), [a, b] = topology.nodes;
  const transit = node("R3", "router");
  Object.assign(transit.data.ports[0], { address: "10.0.0.2", prefix: 30 });
  Object.assign(transit.data.ports[1], { address: "10.0.0.5", prefix: 30 });
  Object.assign(b.data.ports[1], { address: "10.0.0.6", prefix: 30 });
  topology.nodes.push(transit);
  topology.edges = [...topology.edges.slice(0, 2), link(a, 1, transit, 0), link(transit, 1, b, 1)];
  a.data.bgp = { asn: 65001, neighbors: [{ address: "10.0.0.2", asn: 65003 }], networks: [{ address: "192.168.10.0", prefix: 24 }] };
  b.data.bgp = { asn: 65002, neighbors: [{ address: "10.0.0.5", asn: 65003 }], networks: [{ address: "192.168.20.0", prefix: 24 }] };
  transit.data.bgp = { asn: 65003, neighbors: [{ address: "10.0.0.1", asn: 65001 }, { address: "10.0.0.6", asn: 65002 }], networks: [] };
  const result = simulatePing(topology, "PC1", "PC2");
  assert.equal(result.status, "reachable");
  assert.ok(result.path.includes("R3"));
  assert.equal(simulateLinkFailure(topology, "PC1", "PC2", topology.edges[2].id).after.status, "blocked");
});

test("VRRP elects the reachable backup gateway after loss of the preferred LAN link", () => {
  const a = node("R1", "router"), b = node("R2", "router"), lan = node("LAN", "switch"), remote = node("REMOTE", "switch"), client = pc("PC1", "192.168.10.10", "192.168.10.254"), target = pc("PC2", "192.168.20.10", "192.168.20.2");
  for (const [router, suffix] of [[a, 1], [b, 2]] as const) {
    Object.assign(router.data.ports[0], { address: `192.168.10.${suffix}` });
    Object.assign(router.data.ports[1], { address: `192.168.20.${suffix}` });
    router.data.vrrp = [{ interface: router.data.ports[0].name, group: 10, virtualIp: "192.168.10.254", priority: suffix === 1 ? 150 : 100 }];
  }
  const topology: Topology = { nodes: [a, b, lan, remote, client, target], edges: [link(a, 0, lan, 0), link(b, 0, lan, 1), link(client, 0, lan, 2), link(a, 1, remote, 0), link(b, 1, remote, 1), link(target, 0, remote, 2)] };
  const result = simulateLinkFailure(topology, client.id, target.id, topology.edges[0].id);
  assert.equal(result.before.status, "reachable"); assert.ok(result.before.path.includes("R1"));
  assert.equal(result.after.status, "reachable"); assert.ok(result.after.path.includes("R2"));
});

test("LACP logical bundle preserves connectivity with one member and loses it with both", () => {
  const a = node("SW1", "switch"), b = node("SW2", "switch"), client = pc("PC1", "192.168.1.10", ""), target = pc("PC2", "192.168.1.20", "");
  for (const sw of [a, b]) sw.data.bundles = [{ id: 1, ports: sw.data.ports.slice(0, 2).map(port => port.name) }];
  const topology: Topology = { nodes: [a, b, client, target], edges: [link(a, 0, b, 0), link(a, 1, b, 1), link(client, 0, a, 2), link(target, 0, b, 2)] };
  assert.equal(simulateLinkFailure(topology, client.id, target.id, topology.edges[0].id).after.status, "reachable");
  assert.equal(simulatePing({ ...topology, edges: topology.edges.slice(2) }, client.id, target.id).status, "blocked");
});
