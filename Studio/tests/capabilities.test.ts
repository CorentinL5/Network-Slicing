import { test } from "node:test";
import assert from "node:assert/strict";
import { vendors } from "../src/vendors/index.ts";
import {
  assessDeviceCompatibility,
  getVendorCapabilityCatalog,
} from "../src/vendors/capabilities.ts";

test("catalog distinguishes declared hardware profiles from controller guides", () => {
  const catalog = getVendorCapabilityCatalog(vendors);
  const catalyst = catalog.find(
    (entry) =>
      entry.vendorId === "cisco" && entry.profileId === "c9200l-24t-4g",
  );
  assert.equal(catalyst?.declaredProfile, true);
  assert.equal(catalyst?.output, "cli");
  assert.equal(catalyst?.features.trunk, "generated");
  const unifi = catalog.find(
    (entry) => entry.vendorId === "unifi" && entry.kind === "ap",
  );
  assert.equal(unifi?.declaredProfile, false);
  assert.equal(unifi?.output, "guide");
  assert.equal(unifi?.features.wifi, "guided");
  assert.equal(unifi?.features.ospf, undefined);
});

test("compatibility reports declared, generic, unknown and unsupported inputs", () => {
  const cisco = vendors.cisco.createDevice("switch", "SW1", "c9200l-24t-4g");
  assert.equal(assessDeviceCompatibility(cisco, vendors).status, "declared");
  cisco.model = "Unknown model";
  assert.equal(assessDeviceCompatibility(cisco, vendors).status, "unknown");
  const fortigate = vendors.fortinet.createDevice("firewall", "FW1");
  assert.equal(assessDeviceCompatibility(fortigate, vendors).status, "generic");
  assert.equal(assessDeviceCompatibility(fortigate, vendors).versionStatus, "missing");
  fortigate.firmware = "7.4.3";
  assert.equal(assessDeviceCompatibility(fortigate, vendors).versionStatus, "target");
  fortigate.firmware = "7.2.1";
  assert.equal(
    assessDeviceCompatibility(fortigate, vendors).status,
    "unsupported",
  );
  assert.equal(assessDeviceCompatibility(fortigate, vendors).versionStatus, "outside");
  cisco.vendor = "unknown";
  assert.equal(assessDeviceCompatibility(cisco, vendors).status, "unsupported");
});
