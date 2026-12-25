import { test } from "node:test";
import assert from "node:assert/strict";
import { createProjectStore, addProject, exportProject, importProject, loadProjectStore, serializeProjectStore, type Project } from "../src/network/projects.ts";
import { assignFolder, moveProject, purgeProject, removeProjectVersion, restoreProjectVersion, saveProjectVersion } from "../src/network/projectLibrary.ts";
import { buildTemplate, defaultsFor } from "../src/network/templates.ts";

const original = buildTemplate(defaultsFor("home"));
const blank: Project = { id: "blank", name: "Empty", topology: { nodes: [], edges: [] } };
const date = "2026-12-25T10:00:00.000Z";
const reload = (store: ReturnType<typeof createProjectStore>) => loadProjectStore(serializeProjectStore(store), null, original);

test("client folders, version snapshots, archives and trash survive storage and restoration", () => {
  let store = createProjectStore(original, "Office", "a");
  store = assignFolder(store, "a", " Client A ");
  store = saveProjectVersion(store, "a", "v1", "Before changes", date);
  const snapshot = store.projects[0].versions![0].snapshot;
  store.projects[0].topology.nodes[0].data.hostname = "CHANGED";
  assert.notEqual(snapshot.topology.nodes[0].data.hostname, "CHANGED");
  store = reload(moveProject(store, "a", "projects", "archived", blank));
  assert.equal(store.activeProjectId, "blank");
  assert.equal(store.archived![0].folder, "Client A");
  assert.equal(store.archived![0].versions![0].label, "Before changes");
  store = reload(moveProject(store, "a", "archived", "trash", blank));
  assert.equal(store.trash![0].id, "a");
  assert.equal(store.archived, undefined);
  store = reload(moveProject(store, "a", "trash", "projects", blank));
  assert.equal(store.activeProjectId, "a");
  assert.equal(store.trash, undefined);
  store = restoreProjectVersion(store, "a", "v1", "restored", "Restored Office");
  assert.equal(store.activeProjectId, "restored");
  assert.deepEqual(store.projects.find(project => project.id === "restored")!.topology, JSON.parse(JSON.stringify(snapshot.topology)));
  assert.equal(store.projects.find(project => project.id === "a")!.topology.nodes[0].data.hostname, "CHANGED");
});

test("archive and trash prevent ID collisions and permanent deletion removes only the target", () => {
  let store = createProjectStore(original, "Office", "a");
  store = moveProject(store, "a", "projects", "trash", blank);
  store = addProject(store, { ...blank, id: "a", name: "Imported" });
  assert.equal(store.activeProjectId, "a-2");
  store = purgeProject(store, "a");
  assert.equal(store.trash, undefined);
  assert.ok(store.projects.some(project => project.id === "a-2"));
});

test("versioned project export round trips including folder and snapshots", () => {
  let store = assignFolder(createProjectStore(original, "Office", "a"), "a", "Client A");
  store = saveProjectVersion(store, "a", "v1", "Baseline", date);
  const project = store.projects[0];
  assert.deepEqual(importProject(exportProject(project)), JSON.parse(JSON.stringify(project)));
  assert.equal(saveProjectVersion(store, "a", "v1", "Duplicate ID", date).projects[0].versions!.length, 1);
  store = removeProjectVersion(store, "a", "v1");
  assert.equal(reload(store).projects[0].versions, undefined);
});

test("version imports and archived exports retain only supported project fields", () => {
  let store = createProjectStore(original, "Office", "a");
  store = saveProjectVersion(store, "a", "v1", "Baseline", date);
  const raw = JSON.parse(exportProject(store.projects[0]));
  raw.project.versions[0].snapshot.topology.nodes[0].data.password = "not-a-project-field";
  raw.project.versions[0].snapshot.secret = "not-a-project-field";
  const imported = importProject(JSON.stringify(raw));
  assert.ok(!exportProject(imported).includes("not-a-project-field"));
  const archived = moveProject({ ...store, projects: [imported] }, "a", "projects", "archived", blank);
  assert.ok(!serializeProjectStore(archived).includes("not-a-project-field"));
});
