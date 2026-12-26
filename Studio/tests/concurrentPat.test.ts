import { test } from "node:test";
import assert from "node:assert/strict";
import { ciscoAdapter } from "../src/vendors/cisco.ts";
import { checkConcurrentPat } from "../src/network/acceptanceTests.ts";
import type { Topology, NetworkNode } from "../src/network/projects.ts";

function fixture(): Topology {
  const nodes: NetworkNode[] = ([["R1", "router"], ["R2", "router"], ["PC1", "pc"], ["PC2", "pc"]] as const).map(([id, kind]) => ({ id, type: "device", position: { x: 0, y: 0 }, data: ciscoAdapter.createDevice(kind, id) }));
  const [a, b, x, y] = nodes;
  Object.assign(a.data.ports[0], { enabled: true, address: "192.168.10.1", natRole: "inside" });
  Object.assign(a.data.ports[1], { enabled: true, address: "10.0.0.1", prefix: 30, natRole: "outside" });
  Object.assign(b.data.ports[0], { enabled: true, address: "192.168.20.1" });
  Object.assign(b.data.ports[1], { enabled: true, address: "10.0.0.2", prefix: 30 });
  Object.assign(x.data.ports[0], { enabled: true, address: "192.168.10.2", gateway: "192.168.10.1" });
  Object.assign(y.data.ports[0], { enabled: true, address: "192.168.20.2", gateway: "192.168.20.1" });
  a.data.routes = [{ network: "192.168.20.0", prefix: 24, nextHop: "10.0.0.2" }];
  a.data.nat = { network: "192.168.10.0", prefix: 24, outside: a.data.ports[1].name };
  const edge = (source: NetworkNode, si: number, target: NetworkNode, ti: number) => ({ id: `${source.id}-${target.id}`, source: source.id, target: target.id, sourceHandle: source.data.ports[si].name, targetHandle: target.data.ports[ti].name });
  return { nodes, edges: [edge(a, 0, x, 0), edge(b, 0, y, 0), edge(a, 1, b, 1)], flowTests: [443, 443, 80].map((port, i) => ({ id: String(i), name: `Flow ${i}`, source: "PC1", target: "PC2", protocol: "tcp", sourcePort: 49152, destinationPort: port, expected: "reachable" })) };
}

test("concurrent PAT reuses identical tuples and detects port exhaustion", () => {
  const topology = fixture();
  const one = checkConcurrentPat(topology, ["0", "1", "2"], 49152, 49152);
  assert.deepEqual(one.map(row => row.status), ["allocated", "allocated", "exhausted"]);
  const two = checkConcurrentPat(topology, ["0", "1", "2"], 49152, 49153);
  assert.deepEqual(two.map(row => row.translatedPort), [49152, 49152, 49153]);
  assert.throws(() => checkConcurrentPat(topology, ["0"], 500, 100));
  topology.flowTests![2].failureEdge = topology.edges[0].id;
  assert.throws(() => checkConcurrentPat(topology, ["0", "2"], 49152, 49153));
});
