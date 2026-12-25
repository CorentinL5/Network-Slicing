import { test } from "node:test";
import assert from "node:assert/strict";
import { ciscoAdapter } from "../src/vendors/cisco.ts";
import {
  reviewCiscoConfiguration,
  MAX_CONFIGURATION_LENGTH,
} from "../src/network/ciscoReview.ts";

test("Cisco review compares explicit switch settings without preserving raw configuration", () => {
  const device = ciscoAdapter.createDevice("switch", "SW1");
  device.vlans = [
    { id: 10, name: "USERS" },
    { id: 20, name: "GUEST" },
  ];
  Object.assign(device.ports[0], {
    mode: "trunk",
    allowedVlans: "20,10",
    enabled: true,
  });
  const result = reviewCiscoConfiguration(
    device,
    `hostname SW1\nusername admin secret PRIVATE_KEY\n!\nvlan 10\n name OLD\n!\ninterface ${device.ports[0].name}\n switchport mode trunk\n switchport trunk allowed vlan 10,20\n no shutdown\n!\n`,
  );
  assert.equal(
    result.differences.find(
      (item) => item.resource === "VLAN 10" && item.setting === "Nom",
    )?.status,
    "different",
  );
  assert.equal(
    result.differences.find((item) => item.setting === "VLAN autorisés")
      ?.status,
    "match",
  );
  assert.equal(
    result.differences.find((item) => item.resource === "VLAN 20")?.status,
    "unknown",
  );
  assert.ok(result.unsupportedLines > 0);
  assert.doesNotMatch(JSON.stringify(result), /PRIVATE_KEY/);
});

test("Cisco review rejects oversized input and marks incremental syntax or conflicting observations unknown", () => {
  const device = ciscoAdapter.createDevice("switch", "SW1");
  Object.assign(device.ports[0], {
    mode: "trunk",
    allowedVlans: "10",
    enabled: true,
  });
  const result = reviewCiscoConfiguration(
    device,
    `hostname SW1\ninterface ${device.ports[0].name}\n switchport trunk allowed vlan 10\n switchport trunk allowed vlan add 20\n shutdown\n no shutdown\n`,
  );
  assert.equal(
    result.differences.find((item) => item.setting === "VLAN autorisés")
      ?.status,
    "unknown",
  );
  assert.equal(
    result.differences.find(
      (item) =>
        item.resource === device.ports[0].name &&
        item.setting === "État administratif",
    )?.status,
    "unknown",
  );
  assert.throws(
    () =>
      reviewCiscoConfiguration(
        device,
        "a".repeat(MAX_CONFIGURATION_LENGTH + 1),
      ),
    /volumineuse/,
  );
});

test("Cisco scripts leave startup persistence to verified manual execution", () => {
  const device = ciscoAdapter.createDevice("switch", "SW1");
  const config = ciscoAdapter.generate(device);
  assert.doesNotMatch(config.text, /copy running-config startup-config/);
  assert.match(config.instructions!, /copy running-config startup-config/);
});
