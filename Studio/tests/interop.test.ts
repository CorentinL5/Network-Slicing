import { test } from "node:test";
import assert from "node:assert/strict";
import { auditInteroperability } from "../src/network/interop.ts";
import type { Topology } from "../src/network/projects.ts";
import { vendors } from "../src/vendors/index.ts";

function pair(kind: "switch" | "router" | "firewall"): Topology {
  const a = vendors.cisco.createDevice(kind === "firewall" ? "router" : kind, "A");
  const b = (kind === "switch" ? vendors.huawei.createDevice("switch", "B") : vendors.fortinet.createDevice("firewall", "B"));
  const nodes = [a, b].map((data, i) => ({ id: String(i), type: "device" as const, position: { x: i * 100, y: 0 }, data }));
  a.ports[0].enabled = b.ports[0].enabled = true;
  return { nodes, edges: [{ id: "wire", source: "0", target: "1", sourceHandle: a.ports[0].name, targetHandle: b.ports[0].name }] };
}

test("cross-vendor access, trunk and native VLAN checks are advisory", () => {
  const t = pair("switch");
  const [a, b] = t.nodes.map(n => n.data);
  a.ports[0].vlan = 10;
  b.ports[0].vlan = 20;
  assert.ok(auditInteroperability(t).some(f => f.title === "VLAN access différents" && f.severity === "warning"));
  Object.assign(a.ports[0], { mode: "trunk", allowedVlans: "1,10", nativeVlan: 1 });
  Object.assign(b.ports[0], { mode: "trunk", allowedVlans: "10,20", nativeVlan: 20 });
  const titles = auditInteroperability(t).map(f => f.title);
  assert.ok(titles.includes("VLAN natifs différents"));
  assert.ok(titles.includes("VLAN trunk asymétriques"));
  b.ports[0].allowedVlans = "1,10";
  b.ports[0].nativeVlan = 1;
  assert.deepEqual(auditInteroperability(t), []);
  b.ports[0].mode = "access";
  assert.ok(auditInteroperability(t).some(f => f.title === "Modes access et trunk différents"));
  b.ports[0].enabled = false;
  assert.deepEqual(auditInteroperability(t), []);
});

test("direct routed peers check subnet, OSPF area, BGP ASN and VRRP", () => {
  const t = pair("router");
  const [a, b] = t.nodes.map(n => n.data);
  Object.assign(a.ports[0], { address: "10.0.0.1", prefix: 30, ospfArea: 0 });
  Object.assign(b.ports[0], { address: "10.0.1.2", prefix: 30, ospfArea: 1 });
  assert.ok(auditInteroperability(t).some(f => f.title === "Sous-réseaux de liaison différents"));
  b.ports[0].address = "10.0.0.2";
  a.ospf = { process: 1, routerId: "1.1.1.1" };
  b.ospf = { process: 2, routerId: "2.2.2.2" };
  a.bgp = { asn: 65001, neighbors: [{ address: "10.0.0.2", asn: 65003 }], networks: [] };
  b.bgp = { asn: 65002, neighbors: [], networks: [] };
  a.vrrp = [{ interface: a.ports[0].name, group: 1, virtualIp: "10.0.0.1", priority: 100 }];
  b.vrrp = [{ interface: b.ports[0].name, group: 1, virtualIp: "10.0.0.2", priority: 100 }];
  const titles = auditInteroperability(t).map(f => f.title);
  assert.ok(titles.includes("Aires OSPF différentes"));
  assert.ok(titles.includes("ASN BGP incohérent"));
  assert.ok(titles.includes("Adresse virtuelle VRRP différente"));
});

test("paired VPN checks reciprocal gateways and selectors without claiming NAT failure", () => {
  const t = pair("firewall");
  const [a, b] = t.nodes.map(n => n.data);
  a.kind = "firewall";
  Object.assign(a.ports[0], { address: "192.0.2.1", prefix: 30 });
  Object.assign(b.ports[0], { address: "192.0.2.2", prefix: 30 });
  const empty = () => ({ objects: [], policies: [], vips: [], vpn: [], relays: [] });
  a.firewall = { ...empty(), vpn: [{ name: "A", interface: a.ports[0].name, remoteGateway: "192.0.2.2", localNetwork: "10.1.0.0", localPrefix: 24, remoteNetwork: "10.2.0.0", remotePrefix: 24 }] };
  b.firewall = { ...empty(), vpn: [{ name: "B", interface: b.ports[0].name, remoteGateway: "192.0.2.1", localNetwork: "10.2.0.0", localPrefix: 24, remoteNetwork: "10.1.0.0", remotePrefix: 24 }] };
  t.siteLinks = [{ id: "vpn", source: "0", target: "1", transport: "vpn" }];
  assert.deepEqual(auditInteroperability(t), []);
  b.firewall.vpn[0].remotePrefix = 25;
  assert.ok(auditInteroperability(t).some(f => f.title === "Sélecteurs VPN différents"));
  b.firewall.vpn[0].remoteGateway = "198.51.100.1";
  assert.ok(auditInteroperability(t).some(f => f.title === "Passerelles VPN à vérifier"));
});
