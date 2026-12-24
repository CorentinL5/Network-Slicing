import test from "node:test";
import assert from "node:assert/strict";
import { generateServer, serverAdapters } from "../src/vendors/servers.ts";

const adapter = serverAdapters[0];
test("Windows DHCP, DNS and AD produce commands without stored passwords", () => {
  const d = adapter.createDevice("server", "DC1", "windows2025");
  d.dhcpPools = [
    {
      name: "Office",
      address: "10.0.0.0",
      prefix: 24,
      first: "10.0.0.50",
      last: "10.0.0.100",
      gateway: "10.0.0.1",
      dns: "10.0.0.2",
    },
  ];
  d.services = {
    os: "windows2025",
    dhcp: true,
    dns: {
      zone: "example.test",
      forwarders: ["1.1.1.1"],
      records: [{ name: "web", address: "10.0.0.3" }],
    },
    ad: { domain: "ad.example.test", netbios: "AD" },
  };
  const result = generateServer(d);
  assert.equal(result.filename, "DC1.ps1");
  assert.match(result.text, /Add-DhcpServerv4Scope.*10.0.0.50/);
  assert.match(result.text, /Add-DnsServerResourceRecordA/);
  assert.match(result.text, /Read-Host.*-AsSecureString/);
  assert.match(result.instructions, /redémarre/);
});
test("Linux services and NAS use named files and local secret setup", () => {
  const d = adapter.createDevice("nas", "NAS1", "nas-linux");
  d.services = {
    os: "linux",
    radius: { group: "staff", clients: [{ name: "ap1", address: "10.0.0.4" }] },
    ntp: { servers: ["time.example.test"] },
    snmp: { manager: "10.0.0.5", username: "monitor" },
    syslog: { destination: "10.0.0.6" },
  };
  const result = generateServer(d);
  assert.match(result.text, /client ap1/);
  assert.match(result.text, /server time.example.test iburst/);
  assert.match(result.text, /rouser monitor priv/);
  assert.match(result.text, /\[partage\]/);
  assert.match(result.instructions, /smbpasswd/);
});
test("rejects command injection, unsupported AD and invalid DHCP", () => {
  const d = adapter.createDevice("server", "srv", "linux");
  d.services = {
    os: "linux",
    dns: { zone: "x.test;bad", forwarders: [], records: [] },
  };
  assert.throws(() => generateServer(d), /DNS invalide/);
  d.services = {
    os: "linux",
    ad: { domain: "ad.example.test", netbios: "AD" },
  };
  assert.throws(() => generateServer(d), /Windows Server/);
  d.services = { os: "linux", dhcp: true };
  assert.throws(() => generateServer(d), /plage DHCP/);
  assert.throws(
    () => adapter.createDevice("nas", "nas", "windows2025"),
    /Profil inconnu/,
  );
});
test("validates and renders the server address and gateway", () => {
  const d = adapter.createDevice("server", "srv", "windows2022");
  Object.assign(d.ports[0], {
    enabled: true,
    address: "10.1.2.10",
    prefix: 24,
    gateway: "10.1.2.1",
  });
  assert.match(
    generateServer(d).text,
    /New-NetIPAddress.*10.1.2.10.*PrefixLength 24.*DefaultGateway 10.1.2.1/,
  );
  d.ports[0].gateway = "10.1.3.1";
  assert.throws(() => generateServer(d), /Passerelle/);
  d.services = { os: "linux" };
  d.ports[0].gateway = "10.1.2.1";
  assert.match(generateServer(d).text, /address 10.1.2.10\/24/);
});
