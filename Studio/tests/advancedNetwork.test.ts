import { test } from "node:test";
import assert from "node:assert/strict";
import { vendors } from "../src/vendors/index.ts";
import { exportProject, importProject, type Topology } from "../src/network/projects.ts";
import { prepareDeployment } from "../src/network/configurations.ts";
import { verificationCommands } from "../src/network/verification.ts";

const project = (device: ReturnType<typeof vendors.cisco.createDevice>) => ({ id: "p", name: "Advanced", topology: { nodes: [{ id: "r", type: "device" as const, position: { x: 0, y: 0 }, data: device }], edges: [] } satisfies Topology });

test("Cisco floating routes, IPv6 static routing and transport ACLs round trip and generate deterministic CLI", () => {
  const router = vendors.cisco.createDevice("router", "R1");
  Object.assign(router.ports[0], { enabled: true, address: "10.0.0.1", prefix: 24, ipv6: "2001:db8:1::1/64", aclIn: "WEB" });
  router.routes = [{ network: "0.0.0.0", prefix: 0, nextHop: "10.0.0.2", distance: 100 }];
  router.ipv6Routes = [{ destination: "2001:db8:2::/64", nextHop: "2001:db8:1::2", distance: 120 }];
  router.acls = [{ name: "WEB", rules: [{ action: "permit", protocol: "tcp", source: { address: "10.0.0.0", prefix: 24 }, destination: { address: "0.0.0.0", prefix: 0 }, destinationPort: 443 }] }];
  const restored = importProject(exportProject(project(router))).topology.nodes[0].data;
  assert.deepEqual(restored.ipv6Routes, router.ipv6Routes);
  assert.deepEqual(restored.routes, router.routes);
  assert.deepEqual(restored.acls, router.acls);
  const output = vendors.cisco.generate(restored).text;
  assert.match(output, /ip route 0\.0\.0\.0 0\.0\.0\.0 10\.0\.0\.2 100/);
  assert.match(output, /ipv6 unicast-routing/);
  assert.match(output, /ipv6 route 2001:db8:2::\/64 2001:db8:1::2 120/);
  assert.match(output, /permit tcp 10\.0\.0\.0 0\.0\.0\.255 0\.0\.0\.0 255\.255\.255\.255 eq 443/);
  assert.ok(verificationCommands(restored).includes("show ipv6 route"));
  assert.equal(prepareDeployment(project(restored).topology).configurations.length, 1);
  restored.ipv6Routes![0].nextHop = "fe80::1";
  assert.throws(() => vendors.cisco.generate(restored), /IPv6/);
  restored.ipv6Routes = [];
  restored.acls![0].rules[0].destinationPort = 65536;
  assert.throws(() => vendors.cisco.generate(restored), /ACL/);
});

test("MikroTik static routes are generated and unsupported capabilities fail closed", () => {
  const router = vendors.mikrotik.createDevice("router", "MT1");
  Object.assign(router.ports[0], { enabled: true, address: "10.0.0.1", prefix: 24 });
  router.routes = [{ network: "0.0.0.0", prefix: 0, nextHop: "10.0.0.2", distance: 10 }];
  assert.match(vendors.mikrotik.generate(router).text, /\/ip route add dst-address=0\.0\.0\.0\/0 gateway=10\.0\.0\.2 distance=10/);
  assert.equal(prepareDeployment(project(router).topology).configurations.length, 1);
  router.routes[0].distance = 255;
  assert.throws(() => vendors.mikrotik.generate(router), /Distance/);
  router.routes[0].distance = 10;
  router.ospf = { process: 1, routerId: "1.1.1.1" };
  assert.throws(() => vendors.mikrotik.generate(router), /avancées/);
});
