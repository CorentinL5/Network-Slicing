import { test } from "node:test";
import assert from "node:assert/strict";
import {
  readTopology,
  snapshotTopology,
  type Topology,
} from "../src/network/projects.ts";
import {
  prunePhysical,
  summarizePhysical,
  type PhysicalPlan,
} from "../src/network/physical.ts";
import { ciscoAdapter } from "../src/vendors/cisco.ts";

function fixture(): Topology {
  const make = (id: string) => {
    const data = ciscoAdapter.createDevice("switch", id);
    data.siteId = "site";
    return { id, type: "device" as const, position: { x: 0, y: 0 }, data };
  };
  const a = make("A"),
    b = make("B");
  const ap = a.data.ports[0].name,
    bp = b.data.ports[0].name;
  const physical: PhysicalPlan = {
    racks: [{ id: "rack", name: "R1", sizeU: 6, siteId: "site" }],
    placements: [
      { nodeId: "A", rackId: "rack", bottomU: 1, heightU: 2 },
      { nodeId: "B", rackId: "rack", bottomU: 2, heightU: 6 },
    ],
    ports: [
      { nodeId: "A", port: ap, media: ["copper"], poeMaxWatts: 15 },
      { nodeId: "B", port: bp, media: ["fiber"], drawWatts: 30 },
    ],
    cables: [{ edgeId: "edge", medium: "copper" }],
    power: [{ nodeId: "A", watts: 20 }],
  };
  return {
    nodes: [a, b],
    edges: [
      {
        id: "edge",
        source: "A",
        target: "B",
        sourceHandle: ap,
        targetHandle: bp,
      },
    ],
    sites: [{ id: "site", name: "Site", network: "10.0.0.0", prefix: 24 }],
    physical,
  };
}

test("physical data survives snapshots and old projects remain valid", () => {
  const t = fixture();
  const read = readTopology(JSON.parse(JSON.stringify(snapshotTopology(t))));
  assert.deepEqual(read.physical, t.physical);
  const old = { ...t };
  delete old.physical;
  assert.equal(readTopology(old).physical, undefined);
});
test("passive rack assets occupy units, survive export and are pruned with removed racks", () => {
  const topology = fixture();
  topology.physical!.assets = [
    {
      id: "asset",
      rackId: "rack",
      name: "Patch 24",
      kind: "patch-panel",
      bottomU: 1,
      heightU: 1,
    },
  ];
  const restored = readTopology(
    JSON.parse(JSON.stringify(snapshotTopology(topology))),
  );
  assert.equal(restored.physical!.assets?.[0].name, "Patch 24");
  assert.ok(
    summarizePhysical(restored).issues.some(
      (issue) =>
        issue.code === "rack-overlap" && issue.message.includes("Patch 24"),
    ),
  );
  restored.physical!.racks = [];
  assert.deepEqual(prunePhysical(restored).physical!.assets, []);
});

test("physical checks detect overlap, bounds, media and PoE limits", () => {
  const result = summarizePhysical(fixture());
  assert.equal(result.racks[0].usedU, 6);
  assert.deepEqual(
    new Set(result.issues.map((i) => i.code)),
    new Set([
      "rack-overlap",
      "rack-bounds",
      "medium",
      "poe-port",
      "poe-budget",
    ]),
  );
  assert.equal(result.power[0].knownDraw, 30);
});

test("missing PoE source and specifications remain unknown", () => {
  const t = fixture();
  delete t.physical!.ports[0].poeMaxWatts;
  t.physical!.power = [];
  const result = summarizePhysical(t);
  assert.ok(result.issues.some((i) => i.code === "poe-source-unknown"));
  assert.equal(result.power[0].complete, false);
  assert.equal(result.power[0].budget, null);
});

test("reject invalid physical references and unsupported data", () => {
  const t = fixture();
  t.physical!.placements[0].rackId = "missing";
  assert.throws(() => readTopology(t));
  const other = fixture();
  other.physical!.racks[0].sizeU = 5;
  assert.throws(() => readTopology(other));
  const extra = fixture();
  Object.assign(extra.physical!.ports[0], { password: "secret" });
  assert.throws(() => readTopology(extra));
});

test("pruning removes dangling data after logical edits and site moves", () => {
  const t = fixture();
  const next = prunePhysical({
    ...t,
    nodes: t.nodes.filter((n) => n.id === "A"),
    edges: [],
  });
  assert.equal(next.physical!.placements.length, 1);
  assert.equal(next.physical!.ports.length, 1);
  assert.equal(next.physical!.cables.length, 0);
  assert.equal(next.physical!.power.length, 1);
  const moved = prunePhysical({
    ...t,
    nodes: t.nodes.map((n) =>
      n.id === "A" ? { ...n, data: { ...n.data, siteId: undefined } } : n,
    ),
  });
  assert.deepEqual(
    moved.physical!.placements.map((p) => p.nodeId),
    ["B"],
  );
  assert.doesNotThrow(() => readTopology(next));
});
