import { test } from "node:test";
import assert from "node:assert/strict";
import { vendors } from "../src/vendors/index.ts";
import { buildDeviceQuickPreview } from "../src/network/deviceQuickPreview.ts";

test("device preview returns generated configuration and read-only checks", () => {
  const device = vendors.cisco.createDevice("router", "R1", "isr4331");
  const result = buildDeviceQuickPreview(device);
  assert.match(result.configuration?.text ?? "", /hostname R1/);
  assert.ok(result.checks.includes("show ip route"));
  assert.deepEqual(result.errors, []);
});

test("device preview does not produce a configuration for an invalid hostname", () => {
  const device = vendors.cisco.createDevice("router", "bad\nname", "isr4331");
  const result = buildDeviceQuickPreview(device);
  assert.equal(result.configuration, undefined);
  assert.ok(result.errors.length);
});

test("client preview is a guide", () => {
  const device = vendors.cisco.createDevice("pc", "PC1");
  const result = buildDeviceQuickPreview(device);
  assert.equal(result.configuration?.filename, "PC1.md");
});
