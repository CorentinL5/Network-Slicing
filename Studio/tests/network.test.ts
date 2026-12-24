import { test } from "node:test";
import assert from "node:assert/strict";
import { allocateSubnets, subnetMask } from "../src/network/model.ts";
import { ciscoAdapter } from "../src/vendors/cisco.ts";

test("VLSM allocates aligned subnets within the base network", () => {
  const result = allocateSubnets("192.168.1.0", 24, [20, 100, 50]);
  assert.deepEqual(
    result.map((s) => `${s.network}/${s.prefix}`),
    ["192.168.1.0/25", "192.168.1.128/26", "192.168.1.192/27"],
  );
  assert.equal(result[0].first, "192.168.1.1");
  assert.equal(result[0].last, "192.168.1.126");
});
test("VLSM rejects overflow, unaligned addresses and malformed input", () => {
  assert.throws(() => allocateSubnets("192.168.1.0", 24, [200, 100]));
  assert.throws(() => allocateSubnets("255.255.255.252", 30, [2, 2]));
  assert.throws(() => allocateSubnets("999.1.1.0", 24, [10]));
  assert.throws(() => allocateSubnets("192.168.1.1", 24, [10]));
  assert.equal(allocateSubnets("0.0.0.0", 0, [2])[0].network, "0.0.0.0");
  assert.equal(subnetMask(0), "0.0.0.0");
  assert.equal(subnetMask(32), "255.255.255.255");
});
test("Cisco switch emits VLAN, access, trunk and shutdown commands", () => {
  const device = ciscoAdapter.createDevice("switch", "SW1");
  device.vlans = [{ id: 10, name: "USERS" }];
  Object.assign(device.ports[0], { vlan: 10, enabled: true });
  Object.assign(device.ports[1], {
    mode: "trunk",
    allowedVlans: "1,10",
    enabled: true,
  });
  const script = ciscoAdapter.generate(device).text;
  assert.match(script, /vlan 10\n name USERS/);
  assert.match(script, /switchport access vlan 10/);
  assert.match(script, /switchport trunk allowed vlan 1,10/);
  assert.match(script, /\n shutdown/);
  device.ports[0].vlan = 20;
  assert.throws(() => ciscoAdapter.generate(device));
});
test("Cisco router emits an IPv4 interface and rejects invalid input", () => {
  const device = ciscoAdapter.createDevice("router", "R1");
  Object.assign(device.ports[0], {
    address: "10.0.0.1",
    prefix: 24,
    enabled: true,
  });
  assert.match(
    ciscoAdapter.generate(device).text,
    /ip address 10\.0\.0\.1 255\.255\.255\.0/,
  );
  device.ports[0].address = "10.0.0.999";
  assert.throws(() => ciscoAdapter.generate(device));
});
