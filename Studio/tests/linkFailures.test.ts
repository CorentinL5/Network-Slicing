import { test } from "node:test";
import assert from "node:assert/strict";
import { ciscoAdapter } from "../src/vendors/cisco.ts";
import { simulateLinkFailure, simulateLinkFailures } from "../src/network/simulation.ts";
import { runFailureScenario, failureScenarioMatrix, failureScenarioCsv } from "../src/network/acceptanceTests.ts";
import type { Topology } from "../src/network/projects.ts";

function fixture(): Topology {
  const nodes = ([["A", "pc"], ["S", "switch"], ["B", "pc"]] as const).map(([id, kind]) => ({
    id, type: "device" as const, position: { x: 0, y: 0 }, data: ciscoAdapter.createDevice(kind, id),
  }));
  const [a, sw, b] = nodes;
  Object.assign(a.data.ports[0], { enabled: true, address: "10.0.0.2", prefix: 24 });
  Object.assign(b.data.ports[0], { enabled: true, address: "10.0.0.3", prefix: 24 });
  sw.data.ports.forEach(port => { port.enabled = true; });
  const edge = (id: string, source: typeof a, si: number, target: typeof a, ti: number) => ({
    id, source: source.id, target: target.id, sourceHandle: source.data.ports[si].name, targetHandle: target.data.ports[ti].name,
  });
  return { nodes, edges: [edge("a", a, 0, sw, 0), edge("b", sw, 1, b, 0)],
    flowTests: [{ id: "ping", name: "Ping", source: "A", target: "B", protocol: "icmp", sourcePort: 49152, destinationPort: 443, expected: "reachable" }] };
}

test("simultaneous failures preserve topology and agree with single-link API", () => {
  const topology = fixture();
  const result = runFailureScenario(topology, "ping", ["a", "b"]);
  assert.equal(result.before.status, "reachable", result.before.message);
  assert.equal(result.after.status, "blocked", result.after.message);
  assert.equal(topology.edges.length, 2);
  assert.deepEqual(simulateLinkFailures(topology, "A", "B", ["a"]), simulateLinkFailure(topology, "A", "B", "a"));
});

test("reject invalid failure scenarios", () => {
  const topology = fixture();
  for (const ids of [[], ["a", "a"], ["missing"], Array.from({ length: 9 }, (_, i) => String(i))])
    assert.throws(() => simulateLinkFailures(topology, "A", "B", ids));
  assert.throws(() => runFailureScenario(topology, "missing", ["a"]));
});

test("failure matrix includes baseline, each outage and combined outage", () => {
  const topology = fixture();
  const matrix = failureScenarioMatrix(topology, "ping", ["a", "b"]);
  assert.deepEqual(matrix.rows.map(row => row.scenario), ["baseline", "single", "single", "combined"]);
  assert.deepEqual(matrix.rows.map(row => row.result.status), ["reachable", "blocked", "blocked", "blocked"]);
  assert.equal(failureScenarioMatrix(topology, "ping", ["a"]).rows.length, 2);
  assert.match(failureScenarioCsv(topology, "ping", ["a", "b"]), /combined/);
  assert.throws(() => failureScenarioCsv(topology, "ping", ["missing"]));
});
