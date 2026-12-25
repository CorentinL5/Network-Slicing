import test from "node:test";
import assert from "node:assert/strict";
import { vendors } from "../src/vendors/index.ts";
import { canResizePorts, getGenericPortLayout, hasValidGenericPorts, resizeDevicePorts } from "../src/network/portLayouts.ts";
import { assessDeviceCompatibility } from "../src/vendors/capabilities.ts";

test("generic switch and firewall layouts generate the requested number of ports", () => {
  for (const [vendor, kind] of [
    ["cisco", "switch"], ["huawei", "switch"], ["h3c", "switch"],
    ["aruba", "switch"], ["juniper", "switch"], ["alcatel", "switch"],
    ["unifi", "switch"], ["omada", "switch"], ["generic-unmanaged", "switch"],
    ["fortinet", "firewall"], ["cisco", "router"],
  ] as const) {
    const original = vendors[vendor].createDevice(kind, "Example");
    assert.equal(canResizePorts(original), true, vendor);
    const resized = resizeDevicePorts(original, 48);
    assert.equal(resized.ports.length, 48, vendor);
    assert.equal(hasValidGenericPorts(resized), true, vendor);
    assert.doesNotThrow(() => vendors[vendor].generate(resized), vendor);
    assert.equal(assessDeviceCompatibility(resized, vendors).status, "generic", vendor);
    const injected = { ...resized, ports: resized.ports.map((p, i) => i ? p : { ...p, name: "port1\nshutdown" }) };
    assert.equal(hasValidGenericPorts(injected), false, vendor);
    assert.throws(() => vendors[vendor].generate(injected), undefined, vendor);
  }
});

test("Cisco uplinks preserve configured ports and hardware profiles stay fixed", () => {
  const original = vendors.cisco.createDevice("switch", "SW1");
  original.ports[0].enabled = true;
  const resized = resizeDevicePorts(original, 48, 4, "Te");
  assert.equal(resized.ports.length, 52);
  assert.equal(resized.ports[0].enabled, true);
  assert.equal(resized.ports[48].name, "TenGigabitEthernet1/1/1");
  assert.deepEqual(getGenericPortLayout(resized), { count: 48, uplinkCount: 4, uplinkType: "Te" });
  assert.match(vendors.cisco.generate(resized).text, /interface TenGigabitEthernet1\/1\/4/);
  assert.throws(() => resizeDevicePorts(original, 64, 1));
  assert.throws(() => resizeDevicePorts(original, 48, 9));
  const fixed = vendors.cisco.createDevice("switch", "SW2", "c9200l-24t-4g");
  assert.equal(canResizePorts(fixed), false);
  assert.throws(() => resizeDevicePorts(fixed, 48));
  assert.throws(() => vendors.cisco.generate({ ...fixed, ports: fixed.ports.slice(1) }));
});
