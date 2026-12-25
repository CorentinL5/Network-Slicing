import { test } from "node:test";
import assert from "node:assert/strict";
import { defaultQuickSwitch, parsePortSelection, prepareQuickSwitch, quickVendorIds, readQuickSwitchPresets } from "../src/network/quickSwitch.ts";

test("quick preparation produces a valid standalone configuration for each supported switch CLI", () => {
  for (const vendor of quickVendorIds) {
    const result = prepareQuickSwitch({ ...defaultQuickSwitch(), vendor });
    assert.equal(result.assigned, 5);
    assert.ok(result.configuration.text.includes("SW1"));
    const ports = result.topology.nodes[0].data.ports;
    assert.equal(ports[0].vlan, 10);
    assert.equal(ports[4].enabled, false);
    assert.equal(ports[7].mode, "trunk");
    assert.ok(result.checks.length > 0);
  }
  const real = prepareQuickSwitch({ ...defaultQuickSwitch(), profile: "c9200l-24t-4g", groups: [{ ports: "1-24", mode: "access", vlans: "10" }, { ports: "25-28", mode: "trunk", vlans: "1,10" }] });
  assert.equal(real.portCount, 28);
  assert.match(real.configuration.text, /GigabitEthernet1\/1\/4/);
});

test("port group validation blocks overlap, invalid ranges, missing VLAN and injection", () => {
  assert.deepEqual(parsePortSelection("1-3, 5", 8), [0, 1, 2, 4]);
  for (const selection of ["1-9", "2-1", "1,1", "0", "1\nshutdown"]) assert.throws(() => parsePortSelection(selection, 8));
  const spec = defaultQuickSwitch();
  assert.throws(() => prepareQuickSwitch({ ...spec, groups: [...spec.groups, { ports: "2", mode: "access", vlans: "10" }] }), /more than one group/);
  assert.throws(() => prepareQuickSwitch({ ...spec, groups: [{ ports: "1", mode: "access", vlans: "99" }] }));
  assert.throws(() => prepareQuickSwitch({ ...spec, hostname: "SW1\nconfigure terminal" }));
});

test("saved quick profiles validate inputs and retain only supported structured fields", () => {
  const valid = { name: "Office", spec: { ...defaultQuickSwitch(), password: "discard" } };
  const presets = readQuickSwitchPresets(JSON.stringify([valid, { name: "Invalid", spec: { ...defaultQuickSwitch(), hostname: "bad name" } }]));
  assert.equal(presets.length, 1);
  assert.doesNotMatch(JSON.stringify(presets), /password|discard/);
  assert.equal(prepareQuickSwitch(presets[0].spec).assigned, 5);
});
