import { test } from "node:test";
import assert from "node:assert/strict";
import { allocateIpv664, formatIpv6, ipv6Inventory, ipv6Network, parseIpv6, parseIpv6Cidr } from "../src/network/ipv6.ts";
import { diagnose, simulateIpv6 } from "../src/network/simulation.ts";
import { ciscoAdapter } from "../src/vendors/cisco.ts";
import type { NetworkNode, Topology } from "../src/network/projects.ts";
import type { DeviceKind } from "../src/network/model.ts";

test("IPv6 parsing, compression and subnet allocation", () => {
  for (const [input, expected] of [
    ["0:0:0:0:0:0:0:0", "::"],
    ["2001:0DB8:0:0:1:0:0:1", "2001:db8::1:0:0:1"],
    ["::ffff:192.0.2.1", "::ffff:c000:201"],
    ["2001:db8::1", "2001:db8::1"],
  ]) assert.equal(formatIpv6(parseIpv6(input)), expected);
  for (const invalid of ["", "1:2:3", "1::2::3", "12345::", "fe80::1%eth0", "::ffff:999.1.1.1", "1:2:3:4:5:6:7:8::"])
    assert.throws(() => parseIpv6(invalid));
  assert.equal(allocateIpv664("2001:db8:1200::/48", "65535"), "2001:db8:1200:ffff::/64");
  assert.throws(() => allocateIpv664("2001:db8:1200::/48", "65536"));
  assert.throws(() => allocateIpv664("2001:db8::/65", "0"));
  const parsed = parseIpv6Cidr("2001:db8::1234/64");
  assert.equal(formatIpv6(parsed.network), "2001:db8::");
  assert.equal(ipv6Network(parsed.last, 64), parsed.network);
});

function node(id: string, kind: DeviceKind): NetworkNode {
  return { id, type: "device", position: { x: 0, y: 0 }, data: ciscoAdapter.createDevice(kind, id) };
}
function topology(): Topology {
  const a = node("A", "pc"), b = node("B", "pc"), sw = node("SW", "switch");
  a.data.ports[0].ipv6 = "2001:db8::1/64";
  b.data.ports[0].ipv6 = "2001:db8::2/64";
  const edge = (source: NetworkNode, i: number, target: NetworkNode, j: number) => {
    source.data.ports[i].enabled = true;
    target.data.ports[j].enabled = true;
    return { id: source.id + target.id, source: source.id, target: target.id, sourceHandle: source.data.ports[i].name, targetHandle: target.data.ports[j].name };
  };
  return { nodes: [a, b, sw], edges: [edge(a, 0, sw, 0), edge(sw, 1, b, 0)] };
}
test("IPv6 inventory detects canonical duplicates and invalid addresses", () => {
  const t = topology();
  t.nodes[1].data.ports[0].ipv6 = "2001:0db8:0:0:0:0:0:1/64";
  assert.equal(ipv6Inventory(t)[1].duplicate, "A " + t.nodes[0].data.ports[0].name);
  assert.ok(diagnose(t).some(issue => issue.severity === "error" && issue.message.includes("IPv6 déjà")));
  t.nodes[1].data.ports[0].ipv6 = "ff00::1/64";
  assert.ok(ipv6Inventory(t)[1].error);
});
test("IPv6 checks direct VLAN paths and leaves routing unknown", () => {
  const t = topology(), port = t.nodes[0].data.ports[0].name;
  assert.equal(simulateIpv6(t, "A", port, "2001:db8::2").status, "reachable");
  t.nodes[2].data.ports[1].vlan = 20;
  assert.equal(simulateIpv6(t, "A", port, "2001:db8::2").status, "blocked");
  t.nodes[1].data.ports[0].ipv6 = "2001:db8:1::2/64";
  assert.equal(simulateIpv6(t, "A", port, "2001:db8:1::2").status, "unknown");
});
