import { test } from "node:test";
import assert from "node:assert/strict";
import { buildTemplate, defaultsFor } from "../src/network/templates.ts";
import {
  generateConfigurations,
  createConfigurationArchive,
} from "../src/network/configurations.ts";
import { auditTopology, inspectConfiguration } from "../src/network/audit.ts";
import {
  exportProject,
  importProject,
  loadProjectStore,
} from "../src/network/projects.ts";
import { simulatePing, listDhcpLeases } from "../src/network/simulation.ts";
import {
  exactCpe,
  parseProducts,
  parseCvePage,
} from "../src/network/vulnerabilities.ts";
import { vendors } from "../src/vendors/index.ts";
import { unzipSync, strFromU8 } from "fflate";

for (const scenario of ["home", "office", "school", "multisite"] as const)
  test(`guided ${scenario} project generates all device configurations and DHCP leases`, () => {
    const topology = buildTemplate(defaultsFor(scenario));
    const configs = generateConfigurations(topology);
    assert.equal(configs.length, topology.nodes.length);
    assert.equal(
      listDhcpLeases(topology).filter((x) => x.address).length,
      topology.sites!.length,
    );
    assert.equal(
      auditTopology(topology).filter((x) => x.severity === "critical").length,
      0,
    );
    const project = { id: "p", name: scenario, topology };
    const imported = importProject(exportProject(project));
    assert.deepEqual(
      imported.topology,
      JSON.parse(exportProject(project)).project.topology,
    );
    const archive = unzipSync(createConfigurationArchive(configs, project));
    assert.match(strFromU8(archive["DEPLOIEMENT.md"]), /guide pas à pas/);
    assert.match(strFromU8(archive["VERIFICATION.md"]), /get system status/);
    assert.match(strFromU8(archive["INVENTAIRE.md"]), /Site principal/);
    if (scenario === "multisite") {
      assert.equal(topology.siteLinks?.length, 1);
      assert.equal(topology.sites?.length, 2);
    }
  });
test("FortiGate logical ICMP denies by default and allows the return path of permitted connections", () => {
  const topology = buildTemplate(defaultsFor("office"));
  const firewall = topology.nodes.find((n) => n.data.kind === "firewall")!.data;
  assert.equal(simulatePing(topology, "PC1", "WEB1").reachable, false);
  firewall.firewall!.policies.unshift({
    name: "TestDMZ",
    from: "port2",
    to: "port4",
    source: "LAN",
    destination: "DMZ",
    services: ["PING"],
    action: "accept",
    nat: false,
  });
  assert.equal(simulatePing(topology, "PC1", "WEB1").reachable, true);
  firewall.firewall!.policies[0].nat = true;
  const translated = simulatePing(topology, "PC1", "WEB1");
  assert.equal(translated.status, "reachable");
  assert.ok(translated.decisions?.some(step => step.method === "SNAT"));
});
test("audit identifies overlapping site ranges and unsafe imported settings without reporting terminal deny as broad accept", () => {
  const topology = buildTemplate(defaultsFor("multisite"));
  topology.sites![1].network = topology.sites![0].network;
  assert.ok(
    auditTopology(topology).some((f) => f.title === "Chevauchement des sites"),
  );
  assert.equal(
    inspectConfiguration(
      'config firewall policy\n edit 1\n set action deny\n set service "ALL"\n next\nend',
    ).length,
    0,
  );
  assert.ok(
    inspectConfiguration(
      'config firewall policy\n edit 1\n set action accept\n set service "ALL"\n next\nend',
    ).some((f) => f.title === "Tous les services FortiGate"),
  );
  assert.ok(
    inspectConfiguration("transport input telnet ssh").some(
      (f) => f.severity === "critical",
    ),
  );
});
test("NVD parsing distinguishes precise CPE, KEV, unknown score and pagination", () => {
  const cpe = "cpe:2.3:o:fortinet:fortios:7.4.7:*:*:*:*:*:*:*";
  assert.equal(exactCpe(cpe), true);
  assert.equal(exactCpe("cpe:2.3:o:fortinet:fortios:*:*:*:*:*:*:*:*"), false);
  assert.equal(
    parseProducts({
      products: [
        {
          cpe: {
            cpeName: cpe,
            deprecated: false,
            titles: [{ lang: "en", title: "FortiOS 7.4.7" }],
          },
        },
        { cpe: { cpeName: cpe, deprecated: true } },
      ],
    }).length,
    1,
  );
  const result = parseCvePage(
    {
      totalResults: 2,
      startIndex: 0,
      vulnerabilities: [
        {
          cve: {
            id: "CVE-2025-12345",
            metrics: {
              cvssMetricV31: [
                {
                  type: "Primary",
                  cvssData: { baseSeverity: "CRITICAL", baseScore: 9.8 },
                },
              ],
            },
            cisaExploitAdd: "2025-01-01",
            descriptions: [{ lang: "en", value: "Example" }],
            references: [
              { url: "https://example.test/notice" },
              { url: "javascript:alert(1)" },
            ],
          },
        },
      ],
    },
    "2025-01-02T00:00:00Z",
  );
  assert.equal(result.findings[0].exploited, true);
  assert.equal(result.findings[0].score, 9.8);
  assert.equal(result.findings[0].references.length, 1);
  assert.equal(result.nextIndex, 1);
  assert.equal(
    parseCvePage({ vulnerabilities: [{ cve: { id: "CVE-2025-12346" } }] })
      .findings[0].score,
    null,
  );
});
test("v2 migration and v3 export preserve sites while removing imported credential fields", () => {
  const topology = buildTemplate(defaultsFor("multisite"));
  (topology.nodes[0].data as Record<string, unknown>).password =
    "example-secret";
  const source = JSON.stringify({
    version: 2,
    activeProjectId: "p",
    projects: [{ id: "p", name: "Old", topology }],
  });
  const store = loadProjectStore(source, null, { nodes: [], edges: [] });
  assert.equal(store.version, 3);
  assert.equal(store.projects[0].topology.sites?.length, 2);
  assert.ok(!exportProject(store.projects[0]).includes("example-secret"));
});
test("Cisco BGP VRRP NTP SNMPv3 and DHCP relay produce validated configuration", () => {
  const data = vendors.cisco.createDevice("router", "R1");
  Object.assign(data.ports[0], {
    enabled: true,
    address: "10.0.0.1",
    prefix: 24,
    dhcpRelay: "10.0.1.5",
  });
  data.bgp = {
    asn: 64512,
    neighbors: [{ address: "10.0.0.2", asn: 64513 }],
    networks: [{ address: "10.0.0.0", prefix: 24 }],
  };
  data.vrrp = [
    {
      interface: data.ports[0].name,
      group: 1,
      virtualIp: "10.0.0.254",
      priority: 100,
    },
  ];
  data.services = {
    ntp: { servers: ["10.0.1.5"] },
    snmp: { manager: "10.0.1.5", username: "monitor" },
    syslog: { destination: "10.0.1.5" },
  };
  const result = vendors.cisco.generate(data);
  assert.match(result.text, /router bgp 64512/);
  assert.match(result.text, /vrrp 1 address-family ipv4/);
  assert.match(result.text, /ip helper-address 10\.0\.1\.5/);
  assert.match(
    result.text,
    /snmp-server group NS_MONITOR v3 priv access NS_SNMP/,
  );
  assert.match(result.instructions ?? "", /secrets distincts/);
});
