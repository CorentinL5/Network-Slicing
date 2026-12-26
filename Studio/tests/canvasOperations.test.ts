import { test } from "node:test";
import assert from "node:assert/strict";
import { alignCanvasSelection, distributeCanvasSelection, duplicateCanvasSelection, removeCanvasSelection, snapCanvasPosition } from "../src/network/canvasOperations.ts";
import { emptyPhysical } from "../src/network/physical.ts";
import type { Topology } from "../src/network/projects.ts";
import { vendors } from "../src/vendors/index.ts";

function fixture(): Topology {
  const nodes = [0, 1, 2, 3].map((n) => ({
    id: "n" + n, type: "device" as const, position: { x: n * 100, y: n * 30 },
    data: vendors.cisco.createDevice("switch", "SW" + n),
  }));
  const edges = [0, 1, 2].map(n => ({
    id: "e" + n, source: "n" + n, target: "n" + (n + 1),
    sourceHandle: nodes[n].data.ports[0].name, targetHandle: nodes[n + 1].data.ports[1].name,
  }));
  return {
    nodes, edges, siteLinks: [{ id: "logical", source: "n0", target: "n1", transport: "vpn" }],
    physical: {
      ...emptyPhysical(),
      racks: [{ id: "rack", name: "R", sizeU: 24 }],
      placements: [{ nodeId: "n0", rackId: "rack", bottomU: 1, heightU: 1 }],
      ports: [{ nodeId: "n0", port: nodes[0].data.ports[0].name, media: ["copper"] }],
      cables: [{ edgeId: "e0", medium: "copper" }, { edgeId: "e1", medium: "fiber" }],
      power: [{ nodeId: "n0", watts: 30 }],
    },
  };
}

test("duplicate copies internal physical links and metadata without rack placement or logical links", () => {
  const original = fixture();
  const snapshot = structuredClone(original);
  original.nodes[3].data.hostname = "sw0-copy";
  let n = 0;
  const { topology, nodeIds } = duplicateCanvasSelection(original, ["n0", "n1"], () => "new" + n++);
  assert.deepEqual(nodeIds, ["new0", "new1"]);
  assert.equal(topology.nodes[4].data.hostname, "SW0-copy-2");
  assert.deepEqual(topology.nodes[4].position, { x: 40, y: 40 });
  assert.equal(topology.edges.length, 4);
  assert.equal(topology.edges[3].source, "new0");
  assert.equal(topology.edges[3].target, "new1");
  assert.equal(topology.physical?.placements.length, 1);
  assert.equal(topology.physical?.ports[1].nodeId, "new0");
  assert.equal(topology.physical?.power[1].nodeId, "new0");
  assert.equal(topology.physical?.cables[2].edgeId, "new2");
  assert.equal(topology.siteLinks?.length, 1);
  assert.deepEqual(original.nodes[0], snapshot.nodes[0]);
  topology.nodes[4].data.ports[0].enabled = true;
  assert.equal(original.nodes[0].data.ports[0].enabled, false);
});

test("remove prunes links and physical references while keeping other assets", () => {
  const original = fixture();
  const result = removeCanvasSelection(original, ["n0", "n1"]);
  assert.deepEqual(result.nodes.map(n => n.id), ["n2", "n3"]);
  assert.deepEqual(result.edges.map(e => e.id), ["e2"]);
  assert.equal(result.siteLinks?.length, 0);
  assert.equal(result.physical?.ports.length, 0);
  assert.equal(result.physical?.cables.length, 0);
  assert.equal(result.physical?.power.length, 0);
  assert.equal(result.physical?.placements.length, 0);
  assert.equal(result.physical?.racks.length, 1);
  assert.equal(original.nodes.length, 4);
});

test("alignment, distribution and snapping preserve other coordinates and input", () => {
  const original = fixture();
  const aligned = alignCanvasSelection(original, ["n1", "n3"], "left");
  assert.equal(aligned.nodes[3].position.x, 100);
  assert.equal(aligned.nodes[3].position.y, 90);
  assert.equal(original.nodes[3].position.x, 300);
  const distributed = distributeCanvasSelection(original, ["n0", "n1", "n3"], "horizontal");
  assert.equal(distributed.nodes[1].position.x, 150);
  assert.equal(distributed.nodes[2].position.x, 200);
  assert.equal(alignCanvasSelection(original, ["n1", "n3"], "top").nodes[3].position.y, 30);
  assert.equal(distributeCanvasSelection(original, ["n0", "n1", "n3"], "vertical").nodes[1].position.y, 45);
  assert.deepEqual(snapCanvasPosition({ x: 31, y: -11 }), { x: 40, y: -20 });
  assert.throws(() => snapCanvasPosition({ x: 1, y: 2 }, 0));
  assert.throws(() => duplicateCanvasSelection(original, ["n0"], () => "n0"));
});
