import { test } from "node:test";
import assert from "node:assert/strict";
import {
  alcatelAdapter,
  arubaAdapter,
  fortinetAdapter,
  h3cAdapter,
  huaweiAdapter,
  juniperAdapter,
  mikrotikAdapter,
  omadaAdapter,
  unifiAdapter,
} from "../src/vendors/otherVendors.ts";

test("switch CLI profiles generate access and trunk VLAN settings", () => {
  for (const [adapter, access, trunk] of [
    [alcatelAdapter, "vlan 10 members port", "members port 1/1/2 tagged"],
    [arubaAdapter, "vlan access 10", "vlan trunk allowed 1,10"],
    [juniperAdapter, "vlan members USERS", "interface-mode trunk"],
  ] as const) {
    const device = adapter.createDevice("switch", "SW1");
    device.vlans = [{ id: 10, name: "USERS" }];
    Object.assign(device.ports[0], { vlan: 10, enabled: true });
    Object.assign(device.ports[1], {
      mode: "trunk",
      allowedVlans: "1,10",
      enabled: true,
    });
    const text = adapter.generate(device).text;
    assert.ok(text.includes(access), adapter.id);
    assert.ok(text.includes(trunk), adapter.id);
    device.ports[0].vlan = 20;
    assert.throws(() => adapter.generate(device));
  }
});

test("VRP and Comware generate bounded L2 configurations", () => {
  for (const [adapter, access, trunk, remove] of [
    [huaweiAdapter, "port default vlan 10", "port trunk allow-pass vlan 10", "undo port trunk allow-pass vlan 1"],
    [h3cAdapter, "port access vlan 10", "port trunk permit vlan 10", "undo port trunk permit vlan 1"],
  ] as const) {
    const device = adapter.createDevice("switch", "SW1");
    device.vlans = [{ id: 10, name: "USERS" }];
    Object.assign(device.ports[0], { vlan: 10, enabled: true });
    Object.assign(device.ports[1], { mode: "trunk", allowedVlans: "10", enabled: true });
    const text = adapter.generate(device).text;
    assert.ok(text.includes(access));
    assert.ok(text.includes(trunk));
    assert.ok(text.includes(remove));
    assert.ok(text.includes("undo shutdown"));
    device.ports[1].allowedVlans = "10;shutdown";
    assert.throws(() => adapter.generate(device));
    device.ports[1].allowedVlans = "10";
    device.ports[0].address = "192.168.1.1";
    assert.throws(() => adapter.generate(device));
    device.ports[0].address = "";
    device.ospf = { processId: 1, routerId: "1.1.1.1" } as NonNullable<typeof device.ospf>;
    assert.throws(() => adapter.generate(device));
  }
});

test("controller profiles produce operator instructions", () => {
  for (const adapter of [unifiAdapter, omadaAdapter]) {
    const device = adapter.createDevice("switch", "SW1");
    device.vlans = [{ id: 10, name: "USERS" }];
    Object.assign(device.ports[0], { vlan: 10, enabled: true });
    const config = adapter.generate(device);
    assert.equal(config.filename, "SW1.md");
    assert.match(config.text, /VLAN ID 10/);
    assert.match(config.text, /Port1 — activé, VLAN natif 10/);
  }
});

test("routed profiles validate addresses and reject unsupported features", () => {
  for (const [adapter, kind, expected] of [
    [mikrotikAdapter, "router", "address=192.168.10.1/24"],
    [fortinetAdapter, "firewall", "set ip 192.168.10.1 255.255.255.0"],
  ] as const) {
    const device = adapter.createDevice(kind, "R1");
    Object.assign(device.ports[0], {
      address: "192.168.10.1",
      prefix: 24,
      enabled: true,
    });
    assert.ok(adapter.generate(device).text.includes(expected));
    device.ports[0].address = "999.1.1.1";
    assert.throws(() => adapter.generate(device));
    device.ports[0].address = "192.168.10.1";
    device.ports[0].dhcp = true;
    assert.throws(() => adapter.generate(device));
  }
});
