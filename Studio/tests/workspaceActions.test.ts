import { test } from "node:test";
import assert from "node:assert/strict";
import { actions, actionsForStage, searchActions, projectMenuIds } from "../src/network/workspaceActions.ts";

test("workspace actions have unique IDs and are reachable from stages or project menu", () => {
  assert.equal(new Set(actions.map(action => action.id)).size, actions.length);
  const reachable = new Set([...actionsForStage("design"), ...actionsForStage("verify"), ...actionsForStage("prepare")].map(action => action.id));
  projectMenuIds.forEach(id => reachable.add(id));
  assert.deepEqual(reachable, new Set(actions.map(action => action.id)));
});

test("action search supports both languages and technical keywords", () => {
  assert.equal(searchActions("securite")[0].id, "security");
  assert.equal(searchActions("security CVE")[0].id, "security");
  assert.ok(searchActions("ospf").some(action => action.id === "guide"));
  assert.equal(searchActions("ipv6")[0].id, "ipv6");
  assert.equal(searchActions("nonexistentxyz").length, 0);
});

test("hidden actions are excluded, disabled actions remain discoverable", () => {
  const availability = { cloud: { hidden: true }, device: { disabled: true } };
  assert.ok(!searchActions("", availability).some(action => action.id === "cloud"));
  assert.ok(searchActions("ospf", availability).some(action => action.id === "device"));
});
