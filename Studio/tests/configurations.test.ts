import { test } from "node:test";
import assert from "node:assert/strict";
import { unzipSync, strFromU8 } from "fflate";
import {
  generateConfigurations,
  createConfigurationArchive,
} from "../src/network/configurations.ts";
import { vendors } from "../src/vendors/index.ts";
import type { NetworkNode, Topology } from "../src/network/projects.ts";

test("multi-vendor project exports a ZIP with each device and deployment instructions", () => {
  const nodes: NetworkNode[] = [
    {
      id: "r",
      position: { x: 0, y: 0 },
      type: "device",
      data: vendors.cisco.createDevice("router", "R1", "isr4331"),
    },
    {
      id: "s",
      position: { x: 200, y: 0 },
      type: "device",
      data: vendors.aruba.createDevice("switch", "SW1"),
    },
    {
      id: "ap",
      position: { x: 400, y: 0 },
      type: "device",
      data: vendors.unifi.createDevice("ap", "AP1"),
    },
    {
      id: "pc",
      position: { x: 600, y: 0 },
      type: "device",
      data: vendors.cisco.createDevice("pc", "PC1"),
    },
  ];
  nodes[2].data.ssids = [{ name: "WiFiLab", vlan: 1 }];
  const topology: Topology = { nodes, edges: [] };
  const configs = generateConfigurations(topology);
  assert.equal(configs.length, 4);
  assert.match(configs[0].text, /GigabitEthernet0\/0\/2/);
  assert.match(configs[2].text, /WiFiLab/);
  const archive = unzipSync(
    createConfigurationArchive(configs, { id: "test", name: "Lab", topology }),
  );
  assert.deepEqual(
    Object.keys(archive).sort(),
    [
      ...configs.map((c) => c.filename),
      "DEPLOIEMENT.md",
      "VERIFICATION.md",
      "INVENTAIRE.md",
      "topologie.json",
    ].sort(),
  );
  assert.match(strFromU8(archive["topologie.json"]), /WiFiLab/);
  assert.match(strFromU8(archive["DEPLOIEMENT.md"]), /AP1.md/);
});
test("Cisco model profile includes physical and uplink port names", () => {
  const device = vendors.cisco.createDevice("switch", "SW1", "c9200l-24t-4g");
  assert.equal(device.ports.length, 28);
  assert.equal(device.ports[27].name, "GigabitEthernet1/1/4");
  assert.match(
    vendors.cisco.generate(device).text,
    /interface GigabitEthernet1\/1\/4/,
  );
});
