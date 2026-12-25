import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildIpamInventory,
  escapeCsvCell,
  ipamCsv,
} from "../src/network/ipam.ts";
import type { Topology } from "../src/network/projects.ts";
import { ciscoAdapter } from "../src/vendors/cisco.ts";

function node(id: string, siteId: string, address: string, prefix = 24) {
  const data = ciscoAdapter.createDevice("router", id);
  data.siteId = siteId;
  Object.assign(data.ports[0], { address, prefix, enabled: true });
  return { id, type: "device" as const, position: { x: 0, y: 0 }, data };
}

test("inventory scopes duplicates and overlaps by site and includes subinterfaces and plans", () => {
  const a = node("R1", "a", "10.0.0.1");
  a.data.ports[0].subinterfaces = [
    { vlan: 20, address: "10.0.1.1", prefix: 24, enabled: true },
  ];
  a.data.management = {
    address: "10.0.2.1",
    prefix: 24,
    gateway: "10.0.2.254",
  };
  a.data.dhcpPools = [
    {
      name: "LAN",
      address: "10.0.0.0",
      prefix: 24,
      first: "10.0.0.10",
      last: "10.0.0.20",
      gateway: "10.0.0.1",
      dns: "",
    },
  ];
  const b = node("R2", "a", "10.0.0.1");
  const c = node("R3", "b", "10.0.0.1");
  const topology: Topology = {
    nodes: [a, b, c],
    edges: [],
    sites: [
      { id: "a", name: "A", network: "10.0.0.0", prefix: 16 },
      { id: "b", name: "B", network: "10.0.0.0", prefix: 16 },
    ],
    plan: [
      {
        name: "Plan",
        hosts: 20,
        network: "10.0.0.0",
        prefix: 24,
        first: "10.0.0.1",
        last: "10.0.0.254",
        broadcast: "10.0.0.255",
      },
    ],
  };
  const inventory = buildIpamInventory(topology);
  assert.equal(inventory.addresses.length, 5);
  assert.ok(
    inventory.addresses.some((entry) => entry.source === "subinterface"),
  );
  assert.ok(inventory.addresses.some((entry) => entry.source === "management"));
  assert.equal(inventory.pools[0].capacity, 11);
  assert.equal(
    inventory.issues.filter((issue) => issue.message.includes("en double"))
      .length,
    1,
  );
  assert.ok(
    inventory.issues.some((issue) => issue.message.includes("site ambigu")),
  );
  assert.equal(
    inventory.subnets.find((subnet) => subnet.source === "planned")?.siteId,
    null,
  );
});

test("invalid pools, subnet overlaps and static DHCP collisions are reported", () => {
  const a = node("R1", "a", "10.0.0.10");
  const b = node("R2", "a", "10.0.0.130", 25);
  a.data.dhcpPools = [
    {
      name: "LAN",
      address: "10.0.0.0",
      prefix: 24,
      first: "10.0.0.10",
      last: "10.0.0.20",
      gateway: "10.0.0.1",
      dns: "",
    },
    {
      name: "Invalid",
      address: "10.0.0.0",
      prefix: 24,
      first: "10.0.0.30",
      last: "10.0.0.20",
      gateway: "10.0.0.1",
      dns: "",
    },
    {
      name: "Overlap",
      address: "10.0.0.0",
      prefix: 24,
      first: "10.0.0.15",
      last: "10.0.0.25",
      gateway: "10.0.0.1",
      dns: "",
    },
  ];
  const inventory = buildIpamInventory({
    nodes: [a, b],
    edges: [],
    sites: [{ id: "a", name: "A", network: "10.0.0.0", prefix: 16 }],
  });
  assert.equal(inventory.pools.length, 2);
  for (const fragment of [
    "invalide",
    "Chevauchement",
    "Plages DHCP superposées",
    "Vérifiez les exclusions",
  ]) {
    assert.ok(
      inventory.issues.some((issue) => issue.message.includes(fragment)),
      fragment,
    );
  }
});

test("CSV quotes fields and neutralizes spreadsheet formulas", () => {
  const a = node("R1", "a", "10.0.0.1");
  a.data.hostname = '  =HYPERLINK("bad")';
  const inventory = buildIpamInventory({ nodes: [a], edges: [] });
  const csv = ipamCsv(inventory);
  assert.ok(csv.includes('"\'  =HYPERLINK(""bad"")"'));
  assert.ok(csv.endsWith("\r\n"));
});

test("large conflicting inventories cap findings and CSV escaping is reusable", () => {
  const nodes = Array.from({ length: 1500 }, (_, index) =>
    node(`R${index}`, "a", "10.0.0.1"),
  );
  const inventory = buildIpamInventory({
    nodes,
    edges: [],
    plan: Array.from({ length: 1500 }, (_, index) => ({
      name: `Plan${index}`,
      hosts: 10,
      network: "10.0.0.0",
      prefix: 24,
      first: "10.0.0.1",
      last: "10.0.0.254",
      broadcast: "10.0.0.255",
    })),
  });
  assert.equal(inventory.addresses.length, 1500);
  assert.ok(inventory.issues.length <= 251);
  assert.ok(
    inventory.issues.some((issue) => issue.message.includes("Rapport limité")),
  );
  assert.equal(escapeCsvCell("\t=1+1"), '"\'\t=1+1"');
  assert.equal(escapeCsvCell('a"b'), '"a""b"');
});
