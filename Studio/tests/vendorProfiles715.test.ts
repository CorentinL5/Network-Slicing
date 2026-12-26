import { test } from "node:test";
import assert from "node:assert/strict";
import { arubaAdapter, alcatelAdapter, unifiAdapter, omadaAdapter } from "../src/vendors/otherVendors.ts";

test("AOS switch profiles apply the declared native VLAN before tagged VLANs", () => {
  for (const adapter of [arubaAdapter, alcatelAdapter]) {
    const device = adapter.createDevice("switch", "SW1");
    device.vlans = [{ id: 10, name: "USERS" }, { id: 20, name: "VOICE" }];
    Object.assign(device.ports[0], { mode: "trunk", nativeVlan: 10, allowedVlans: "10,20", enabled: true });
    const text = adapter.generate(device).text;
    if (adapter === arubaAdapter) assert.match(text, /vlan trunk native 10\n vlan trunk allowed 10,20/);
    else assert.match(text, /vlan 10 members port 1\/1\/1 untagged\nvlan 20 members port 1\/1\/1 tagged/);
    device.ports[0].allowedVlans = "20";
    assert.throws(() => adapter.generate(device), /natif/);
    device.ports[0].allowedVlans = "10,20";
    device.firmware = "1.0";
    assert.throws(() => adapter.generate(device), /Version/);
  }
});

test("controller guides include validation and rollback for switches and access points", () => {
  for (const adapter of [unifiAdapter, omadaAdapter]) {
    const sw = adapter.generate(adapter.createDevice("switch", "SW1"));
    const ap = adapter.generate(adapter.createDevice("ap", "AP1"));
    assert.match(sw.text, /Vérification et retour arrière/);
    assert.match(ap.text, /certificat RADIUS/);
    assert.match(ap.text, /https:\/\//);
  }
});
