import { test } from "node:test";
import assert from "node:assert/strict";
import { materialSchedule, materialCsv, budgetTotals, priceInCents } from "../src/network/billOfMaterials.ts";
import type { Topology } from "../src/network/projects.ts";
import { ciscoAdapter } from "../src/vendors/cisco.ts";

function fixture(): Topology {
  const node = (id: string) => ({
    id, type: "device" as const, position: { x: 0, y: 0 },
    data: { ...ciscoAdapter.createDevice("switch", id), model: "C9200" },
  });
  const a = node("a"), b = node("b");
  return {
    nodes: [a, b],
    edges: [{ id: "e", source: "a", target: "b", sourceHandle: a.data.ports[0].name, targetHandle: b.data.ports[0].name }],
    physical: {
      racks: [{ id: "r", name: "R1", sizeU: 12 }],
      placements: [], ports: [], power: [],
      cables: [{ edgeId: "e", medium: "fiber" }],
      assets: [{ id: "p", rackId: "r", name: "=1+1", kind: "patch-panel", bottomU: 1, heightU: 1 }],
    },
  };
}

test("schedule counts declared items and does not infer cabling", () => {
  const topology = fixture();
  const schedule = materialSchedule(topology);
  assert.equal(schedule.lines.find((line) => line.category === "device")?.quantity, 2);
  assert.equal(schedule.lines.find((line) => line.category === "cable")?.quantity, 1);
  assert.equal(schedule.lines.find((line) => line.category === "rack")?.quantity, 1);
  assert.equal(schedule.usedPorts, 2);
  topology.physical!.cables = [];
  const withoutCable = materialSchedule(topology);
  assert.equal(withoutCable.summary.uncabledEdges, 1);
  assert.equal(withoutCable.lines.some((line) => line.category === "cable"), false);
});

test("prices use integer cents, missing prices remain unknown, CSV protects formulas", () => {
  assert.equal(priceInCents("12.34"), 1234);
  assert.equal(priceInCents("0"), 0);
  assert.equal(priceInCents("-2"), null);
  assert.equal(priceInCents("1.234"), null);
  assert.equal(priceInCents(""), null);
  const { lines } = materialSchedule(fixture());
  const device = lines.find((line) => line.category === "device")!;
  const prices = { [device.id]: "12.34" };
  assert.deepEqual(budgetTotals(lines, prices), { cents: 2468, priced: 1, missing: 3 });
  const csv = materialCsv(lines, prices, "EUR");
  assert.ok(csv.includes("\"'=1+1\""));
  assert.ok(csv.includes("\"24.68\""));
});
