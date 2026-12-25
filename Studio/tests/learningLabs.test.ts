import { test } from "node:test";
import assert from "node:assert/strict";
import { checkLearningLab, createLearningTopology } from "../src/network/learningLabs.ts";

test("VLAN exercise detects and corrects the wrong access VLAN", () => {
  const topology = createLearningTopology("vlan");
  assert.equal(checkLearningLab("vlan", topology).passed, false);
  topology.nodes.find(node => node.id === "SW1")!.data.ports[1].vlan = 10;
  assert.equal(checkLearningLab("vlan", topology).passed, true);
});

test("DHCP exercise requires a valid pool and working lease", () => {
  const topology = createLearningTopology("dhcp");
  assert.equal(checkLearningLab("dhcp", topology).passed, false);
  topology.nodes.find(node => node.id === "R1")!.data.dhcpPools = [{
    name: "USERS", address: "192.168.10.0", prefix: 24, gateway: "192.168.10.1",
    first: "192.168.10.10", last: "192.168.10.20", dns: "1.1.1.1",
  }];
  assert.equal(checkLearningLab("dhcp", topology).passed, true);
});

test("firewall exercise requires scoped access and guest isolation", () => {
  const topology = createLearningTopology("firewall");
  const firewall = topology.nodes.find(node => node.id === "FW1")!.data.firewall!;
  assert.equal(checkLearningLab("firewall", topology).passed, false);
  firewall.policies = firewall.policies.filter(policy => policy.name !== "GUEST-LAN");
  firewall.policies.unshift({
    name: "LAN-DMZ", from: "port2", to: "port4", source: "LAN", destination: "DMZ",
    services: ["PING"], action: "accept", nat: false,
  });
  assert.equal(checkLearningLab("firewall", topology).passed, true);
});
