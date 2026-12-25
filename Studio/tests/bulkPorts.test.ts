import { test } from "node:test";
import assert from "node:assert/strict";
import { canBulkEditPorts, previewBulkPorts } from "../src/network/bulkPorts.ts";
import { resizeDevicePorts } from "../src/network/portLayouts.ts";
import { vendors } from "../src/vendors/index.ts";

for (const count of [8, 24, 48]) {
  test(`bulk edit preserves other ports and input on a ${count}-port switch`, () => {
    const device = resizeDevicePorts(vendors.cisco.createDevice("switch", "SW1"), count);
    device.vlans.push({ id: 10, name: "USERS" }, { id: 20, name: "GUEST" });
    const original = structuredClone(device);
    const result = previewBulkPorts(device, { selection: `1-3,${count}`, mode: "access", accessVlan: 10, enabled: true });
    assert.equal(result.changed.length, 4);
    assert.deepEqual(device, original);
    assert.equal(result.ports[0].vlan, 10);
    assert.equal(result.ports[count - 1].enabled, true);
    assert.deepEqual(result.ports[3], original.ports[3]);
    const trunk = previewBulkPorts({ ...device, ports: result.ports }, {
      selection: `${count}`, mode: "trunk", trunkVlans: [20, 1, 10],
    });
    assert.equal(trunk.ports[count - 1].allowedVlans, "1,10,20");
    assert.equal(trunk.ports[count - 1].mode, "trunk");
    assert.equal(trunk.ports[count - 1].enabled, true);
  });
}

test("bulk edits reject invalid selections, VLANs and protected ports atomically", () => {
  const device = resizeDevicePorts(vendors.cisco.createDevice("switch", "SW1"), 8);
  for (const selection of ["", "0", "1-9", "2-1", "1,1", "1;shutdown"])
    assert.throws(() => previewBulkPorts(device, { selection, enabled: true }));
  assert.throws(() => previewBulkPorts(device, { selection: "1", mode: "access", accessVlan: 99 }));
  assert.throws(() => previewBulkPorts(device, { selection: "1", mode: "trunk", trunkVlans: [1, 1] }));
  assert.throws(() => previewBulkPorts(device, { selection: "1" }));
  device.bundles = [{ id: 1, ports: [device.ports[1].name] }];
  assert.throws(() => previewBulkPorts(device, { selection: "1-2", enabled: true }), /Protected port/);
  assert.equal(device.ports[0].enabled, false);
  device.bundles = [];
  device.ports[0].ospfArea = 0;
  assert.throws(() => previewBulkPorts(device, { selection: "1", enabled: true }), /Protected port/);
  assert.equal(canBulkEditPorts(vendors.cisco.createDevice("router", "R1")), false);
  assert.equal(canBulkEditPorts(vendors["generic-unmanaged"].createDevice("switch", "SW2")), false);
});

test("trunk changes protect PortFast and native VLAN", () => {
  const device = resizeDevicePorts(vendors.cisco.createDevice("switch", "SW1"), 8);
  device.vlans.push({ id: 10, name: "USERS" });
  device.ports[0].portfast = true;
  assert.throws(() => previewBulkPorts(device, { selection: "1", mode: "trunk", trunkVlans: [1, 10] }));
  device.ports[0].portfast = false;
  device.ports[0].nativeVlan = 10;
  assert.throws(() => previewBulkPorts(device, { selection: "1", mode: "trunk", trunkVlans: [1] }));
});
