import { test } from "node:test";
import assert from "node:assert/strict";
import { buildTemplate, defaultsFor, validateWizardOptions } from "../src/network/templates.ts";

test("guided sites use requested private addressing, names and DHCP size", () => {
  const options = { ...defaultsFor("multisite"), addressBase: "172.20.0.0",
    siteNames: ["Siège", "Agence Nord"], userCount: 20 };
  const topology = buildTemplate(options);
  assert.deepEqual(topology.sites?.map((site) => [site.name, site.network]),
    [["Siège", "172.20.0.0"], ["Agence Nord", "172.21.0.0"]]);
  assert.equal(topology.plan?.find((subnet) => subnet.name.includes("Utilisateurs"))?.hosts, 20);
  const pool = topology.nodes.find((node) => node.data.kind === "server")?.data.dhcpPools?.[0];
  assert.equal(pool?.first, "172.20.10.100");
  assert.equal(pool?.last, "172.20.10.119");
});

test("guided addressing rejects public, overflowing and duplicate site plans", () => {
  const options = defaultsFor("multisite");
  for (const addressBase of ["8.8.0.0", "172.31.0.0", "192.168.0.0", "10.1.1.0"])
    assert.throws(() => validateWizardOptions({ ...options, addressBase }));
  assert.throws(() => buildTemplate({ ...options, siteNames: ["A", "A"] }));
  assert.throws(() => buildTemplate({ ...options, userCount: 201 }));
});
