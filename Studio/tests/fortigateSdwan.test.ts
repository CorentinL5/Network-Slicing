import { test } from "node:test";
import assert from "node:assert/strict";
import { fortigateAdapter } from "../src/vendors/fortigate.ts";

function fixture() {
  const device = fortigateAdapter.createDevice("firewall", "FG1");
  Object.assign(device.ports[0], { enabled: true, zone: "lan", address: "10.1.0.1", prefix: 24 });
  Object.assign(device.ports[1], { enabled: true, zone: "wan", address: "192.0.2.2", prefix: 24 });
  Object.assign(device.ports[2], { enabled: true, zone: "wan", address: "198.51.100.2", prefix: 24 });
  device.firewall = {
    objects: [], policies: [], vips: [], vpn: [], relays: [],
    sdwan: {
      members: [
        { interface: "port2", gateway: "192.0.2.1", priority: 1 },
        { interface: "port3", gateway: "198.51.100.1", priority: 2 },
      ],
      probeTarget: "203.0.113.1", latencyMs: 150, lossPercent: 5,
    },
  };
  return device;
}

test("FortiGate SD-WAN produces a specific manual migration guide", () => {
  const device = fixture();
  device.routes = [{ network: "0.0.0.0", prefix: 0, nextHop: "192.0.2.1" }];
  const config = fortigateAdapter.generate(device);
  assert.match(config.instructions!, /port2 · passerelle 192\.0\.2\.1 · priorité 1/);
  assert.match(config.instructions!, /203\.0\.113\.1/);
  assert.match(config.instructions!, /0\.0\.0\.0\/0 via 192\.0\.2\.1/);
  assert.match(config.text, /migration manuelle requise/);
  assert.doesNotMatch(config.text, /config system sdwan/);
});

test("FortiGate SD-WAN rejects invalid member, gateway and threshold", () => {
  const device = fixture();
  const plan = device.firewall!.sdwan!;
  plan.members[1].interface = "port2";
  assert.throws(() => fortigateAdapter.generate(device), /double/);
  plan.members[1].interface = "port3";
  plan.members[1].gateway = "192.0.2.1";
  assert.throws(() => fortigateAdapter.generate(device));
  plan.members[1].gateway = "198.51.100.1";
  plan.lossPercent = 101;
  assert.throws(() => fortigateAdapter.generate(device), /seuil/);
  plan.lossPercent = 5;
  plan.probeTarget = "203.0.113.1\nend";
  assert.throws(() => fortigateAdapter.generate(device));
});
