import { test } from "node:test";
import assert from "node:assert/strict";
import { strFromU8, unzipSync } from "fflate";
import { inventoryFiles, inventoryZip } from "../src/network/inventoryExport.ts";
import { buildTemplate, defaultsFor } from "../src/network/templates.ts";
import { createDeploymentDossier } from "../src/network/deploymentDossier.ts";
import { generateConfigurations } from "../src/network/configurations.ts";

test("inventory exports allowlisted device fields, IPv4/IPv6, subinterfaces and link types", () => {
  const topology = buildTemplate(defaultsFor("multisite"));
  const device = topology.nodes[0].data;
  device.hostname = "=UNSAFE";
  device.management = { address: "10.1.1.1", prefix: 24, gateway: "10.1.1.254" };
  device.ports[0].ipv6 = "2001:db8::1/64";
  device.ports[0].subinterfaces = [{ vlan: 42, address: "10.42.0.1", prefix: 24, enabled: true }];
  device.password = "never-export-this";
  const files = inventoryFiles(topology);
  assert.match(files["devices.csv"], /'=UNSAFE/);
  assert.match(files["addresses.csv"], /2001:db8::1","64/);
  assert.match(files["addresses.csv"], /10\.42\.0\.1","24/);
  assert.match(files["addresses.csv"], /10\.1\.1\.1","24/);
  assert.match(files["links.csv"], /physical/);
  assert.match(files["links.csv"], /logical/);
  assert.doesNotMatch(Object.values(files).join("\n"), /never-export-this/);
  assert.equal(strFromU8(unzipSync(inventoryZip(topology))["devices.csv"]), files["devices.csv"]);
});

test("dossier inventory matches the standalone export and is in the manifest", async () => {
  const topology = buildTemplate(defaultsFor("home"));
  const files = unzipSync(await createDeploymentDossier(generateConfigurations(topology), { id: "p", name: "Test", topology }));
  const manifest = JSON.parse(strFromU8(files["MANIFESTE.json"]));
  for (const [name, contents] of Object.entries(inventoryFiles(topology))) {
    assert.equal(strFromU8(files["inventory/" + name]), contents);
    assert.ok(manifest.files.some((entry: { name: string }) => entry.name === "inventory/" + name));
  }
});
