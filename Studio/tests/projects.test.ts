import { test } from "node:test";
import assert from "node:assert/strict";
import { buildTemplate, defaultsFor } from "../src/network/templates.ts";
import {
  addProject,
  deleteProject,
  duplicateProject,
  createHistory,
  createProjectStore,
  exportProject,
  importProject,
  layoutTopology,
  loadProjectStore,
  isReadableProjectStore,
  readTopology,
  recordHistory,
  redoHistory,
  serializeProjectStore,
  undoHistory,
  type Topology,
} from "../src/network/projects.ts";

function topology(): Topology {
  const port = {
    name: "eth0",
    mode: "routed" as const,
    vlan: 1,
    allowedVlans: "1",
    address: "10.0.0.1",
    prefix: 24,
    enabled: true,
  };
  return {
    nodes: [
      {
        id: "r",
        type: "device",
        position: { x: 10, y: 20 },
        data: {
          vendor: "cisco",
          kind: "router",
          hostname: "R1",
          vlans: [],
          ports: [port],
          routes: [{ network: "192.168.0.0", prefix: 24, nextHop: "10.0.0.2" }],
        },
      },
      {
        id: "pc",
        type: "device",
        position: { x: 30, y: 40 },
        data: {
          vendor: "cisco",
          kind: "pc",
          hostname: "PC1",
          vlans: [],
          ports: [{ ...port, address: "10.0.0.2" }],
        },
      },
    ],
    edges: [
      {
        id: "e",
        source: "r",
        sourceHandle: "eth0",
        target: "pc",
        targetHandle: "eth0",
      },
    ],
  };
}

test("project store migrates existing topology and round trips named projects", () => {
  const original = topology();
  const store = loadProjectStore(null, JSON.stringify(original), {
    nodes: [],
    edges: [],
  });
  assert.equal(store.projects[0].topology.nodes[0].data.hostname, "R1");
  const imported = importProject(exportProject(store.projects[0]));
  const updated = addProject(store, { ...imported, name: "Copie" });
  assert.equal(updated.projects.length, 2);
  assert.notEqual(updated.activeProjectId, store.activeProjectId);
  assert.deepEqual(
    loadProjectStore(serializeProjectStore(updated), null, original),
    updated,
  );
  assert.deepEqual(
    imported.topology.nodes[0].data.routes,
    original.nodes[0].data.routes,
  );
  assert.deepEqual(importProject(JSON.stringify(original)).topology, original);
});

test("reject malformed links, duplicate ports and invalid versions", () => {
  const original = topology();
  assert.throws(() =>
    readTopology({
      ...original,
      edges: [{ ...original.edges[0], targetHandle: "missing" }],
    }),
  );
  assert.throws(() =>
    readTopology({
      ...original,
      edges: [...original.edges, { ...original.edges[0], id: "e2" }],
    }),
  );
  assert.throws(() => importProject('{"version":99,"project":{}}'));
  const invalid = topology();
  invalid.nodes[0].data.ports.push({ ...invalid.nodes[0].data.ports[0] });
  assert.throws(() => readTopology(invalid));
  assert.deepEqual(
    loadProjectStore("invalid", "invalid", original).projects[0].topology
      .nodes[0].data,
    original.nodes[0].data,
  );
});

test("layout preserves links and history supports undo and redo", () => {
  const original = topology();
  const laidOut = layoutTopology(original);
  assert.deepEqual(laidOut.edges, original.edges);
  assert.notDeepEqual(laidOut.nodes[0].position, original.nodes[0].position);
  const history = recordHistory(createHistory(original), laidOut);
  const undone = undoHistory(history);
  assert.deepEqual(undone.present, original);
  assert.deepEqual(redoHistory(undone).present, laidOut);
  assert.equal(recordHistory(undone, { ...original }).future.length, 1);
  assert.equal(
    recordHistory(undone, { nodes: [], edges: [] }).future.length,
    0,
  );
});

test("new project starts with the supplied topology", () => {
  const store = createProjectStore(topology(), "Laboratoire", "lab");
  assert.equal(store.activeProjectId, "lab");
  assert.equal(store.projects[0].name, "Laboratoire");
});

test("saved address plans reject overlapping and malformed subnets", () => {
  const entry = {
    name: "USERS",
    hosts: 10,
    network: "10.0.0.0",
    prefix: 28,
    first: "10.0.0.1",
    last: "10.0.0.14",
    broadcast: "10.0.0.15",
  };
  const original = { ...topology(), plan: [entry] };
  assert.deepEqual(readTopology(original).plan, [entry]);
  assert.throws(() =>
    readTopology({ ...original, plan: [entry, { ...entry, name: "Overlap" }] }),
  );
  assert.throws(() =>
    readTopology({ ...original, plan: [{ ...entry, first: "10.0.0.0" }] }),
  );
});

test("project boundaries strip unknown fields at every level", () => {
  const original = topology();
  const device = original.nodes[0].data;
  device.loginSecret = "sensitive-device-value";
  Object.assign(device.ports[0], { sshPassword: "sensitive-port-value" });
  Object.assign(device.routes![0], { arbitraryCredential: "sensitive-route-value" });
  const project = createProjectStore(original).projects[0];
  const exported = exportProject(project);
  assert.doesNotMatch(exported, /sensitive-/);
  const imported = importProject(JSON.stringify({
    version: 3,
    project: { id: "p", name: "Test", topology: original, password: "sensitive-project-value" },
  }));
  assert.doesNotMatch(JSON.stringify(imported), /sensitive-/);
  assert.deepEqual(imported.topology.nodes[0].data.routes, [
    { network: "192.168.0.0", prefix: 24, nextHop: "10.0.0.2" },
  ]);
});

test("project import rejects oversized, deeply nested and prototype-bearing JSON", () => {
  assert.throws(() => importProject(" ".repeat(5 * 1024 * 1024 + 1)));
  assert.throws(() => importProject('{"x":'.repeat(40) + "0" + "}".repeat(40)));
  assert.throws(() => importProject('{"version":3,"project":{"__proto__":{}}}'));
  const original = topology();
  Object.assign(original.nodes[0].data, { hostname: "x".repeat(4097) });
  assert.throws(() => readTopology(original));
});

test("sector layouts separate equipment in both landscape and portrait orientations", () => {
  const hotel = buildTemplate(defaultsFor("hotel"));
  for (const direction of ["horizontal", "vertical"] as const) {
    const organized = layoutTopology(hotel, direction);
    assert.deepEqual(organized.edges, hotel.edges);
    const gateway = organized.nodes.find(node => node.data.kind === "firewall")!;
    assert.equal(direction === "horizontal" ? gateway.position.x : gateway.position.y, 0);
    for (const [index, node] of organized.nodes.entries()) {
      for (const other of organized.nodes.slice(index + 1)) {
        const dx = Math.abs(node.position.x - other.position.x);
        const dy = Math.abs(node.position.y - other.position.y);
        assert.ok(dx >= 270 || dy >= 210, node.data.hostname + " overlaps " + other.data.hostname);
      }
    }
  }
});


test("duplicate project creates an independent copy including topology and dossier", () => {
  const original = createProjectStore(topology(), "Site A", "a");
  const store = duplicateProject(original, "a", "b", "Site A copy");
  assert.equal(store.activeProjectId, "b");
  assert.equal(store.projects.length, 2);
  assert.deepEqual(store.projects[1].topology, original.projects[0].topology);
  assert.notEqual(store.projects[1].topology, original.projects[0].topology);
  store.projects[1].topology.nodes[0].data.hostname = "COPY";
  assert.notEqual(original.projects[0].topology.nodes[0].data.hostname, "COPY");
});

test("deleting a project selects a remaining project and persists after reload", () => {
  const original = createProjectStore(topology(), "Site A", "a");
  const store = duplicateProject(original, "a", "b", "Site B");
  const replacement = { id: "blank", name: "Project 1", topology: { nodes: [], edges: [] } };
  const removedInactive = deleteProject(store, "a", replacement);
  assert.equal(removedInactive.activeProjectId, "b");
  const removedActive = deleteProject(store, "b", replacement);
  assert.equal(removedActive.activeProjectId, "a");
  assert.deepEqual(loadProjectStore(serializeProjectStore(removedActive), null, topology()), removedActive);
  const emptied = deleteProject(removedActive, "a", replacement);
  assert.deepEqual(emptied.projects, [replacement]);
  assert.equal(emptied.activeProjectId, "blank");
  assert.deepEqual(loadProjectStore(serializeProjectStore(emptied), null, topology()), emptied);
});

test("local saves reject invalid stores before replacing a recoverable save", () => {
  const store = createProjectStore(topology(), "Office", "office");
  const raw = serializeProjectStore(store);
  assert.equal(isReadableProjectStore(raw), true);
  assert.equal(isReadableProjectStore("{broken"), false);
  assert.equal(isReadableProjectStore(JSON.stringify({ ...store, activeProjectId: "missing" })), false);
  assert.throws(() => serializeProjectStore({ ...store, activeProjectId: "missing" }));
  assert.throws(() => serializeProjectStore({ ...store, projects: [...store.projects, store.projects[0]] }));
});
