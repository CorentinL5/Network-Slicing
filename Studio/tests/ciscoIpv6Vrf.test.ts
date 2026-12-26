import { test } from "node:test";
import assert from "node:assert/strict";
import { vendors } from "../src/vendors/index.ts";
import { exportProject, importProject, type Topology } from "../src/network/projects.ts";
import { verificationCommands } from "../src/network/verification.ts";

function roundTrip(data: ReturnType<typeof vendors.cisco.createDevice>) {
  const topology: Topology = {
    nodes: [{ id: "router", type: "device", position: { x: 0, y: 0 }, data }], edges: [],
  };
  return importProject(exportProject({ id: "project", name: "Project", topology })).topology.nodes[0].data;
}

test("Cisco IPv6 advertisements and DHCPv6 survive export and generate the selected mode", () => {
  const router = vendors.cisco.createDevice("router", "R1");
  Object.assign(router.ports[0], { enabled: true, ipv6: "2001:db8:1::1/64", ipv6Advertisement: { mode: "stateful", dns: "2001:db8::53" } });
  const restored = roundTrip(router);
  assert.deepEqual(restored.ports[0].ipv6Advertisement, router.ports[0].ipv6Advertisement);
  const script = vendors.cisco.generate(restored).text;
  assert.match(script, /ipv6 dhcp pool NS_GigabitEthernet0_0_0/);
  assert.match(script, /address prefix 2001:db8:1::\/64/);
  assert.match(script, /dns-server 2001:db8::53/);
  assert.match(script, /ipv6 nd managed-config-flag/);
  assert.match(script, /no-autoconfig/);
  assert.ok(verificationCommands(restored).includes("show ipv6 dhcp binding"));
  restored.ports[0].ipv6Advertisement = { mode: "stateless", dns: "2001:db8::53" };
  const stateless = vendors.cisco.generate(restored).text;
  assert.match(stateless, /ipv6 nd other-config-flag/);
  assert.doesNotMatch(stateless, /address prefix/);
  restored.ports[0].ipv6Advertisement = { mode: "slaac" };
  assert.doesNotMatch(vendors.cisco.generate(restored).text, /ipv6 dhcp pool/);
  restored.ports[0].ipv6 = "2001:db8:1::1/80";
  assert.throws(() => vendors.cisco.generate(restored), /\/64/);
});

test("Cisco VRF Lite binds interfaces before addresses and scopes static routes", () => {
  const router = vendors.cisco.createDevice("router", "R2");
  Object.assign(router.ports[0], { enabled: true, address: "10.1.0.1", prefix: 24, vrf: "CLIENT_A" });
  router.routes = [{ network: "10.2.0.0", prefix: 24, nextHop: "10.1.0.2", vrf: "CLIENT_A" }];
  const restored = roundTrip(router);
  assert.equal(restored.ports[0].vrf, "CLIENT_A");
  assert.equal(restored.routes?.[0].vrf, "CLIENT_A");
  const script = vendors.cisco.generate(restored).text;
  assert.match(script, /vrf definition CLIENT_A/);
  assert.match(script, /vrf forwarding CLIENT_A\n ip address 10\.1\.0\.1/);
  assert.match(script, /ip route vrf CLIENT_A 10\.2\.0\.0 255\.255\.255\.0 10\.1\.0\.2/);
  restored.routes![0].vrf = "OTHER";
  assert.throws(() => vendors.cisco.generate(restored), /VRF inconnue/);
  restored.routes![0].vrf = "CLIENT_A";
  restored.ports[0].dhcpRelay = "10.1.0.3";
  assert.throws(() => vendors.cisco.generate(restored), /VRF Lite/);
});
