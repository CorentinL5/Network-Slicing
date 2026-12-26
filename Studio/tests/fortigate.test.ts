import { test } from "node:test";
import assert from "node:assert/strict";
import { fortigateAdapter } from "../src/vendors/fortigate.ts";

function fixture() {
  const d = fortigateAdapter.createDevice("firewall", "FG1");
  Object.assign(d.ports[0], {
    address: "192.168.10.1",
    prefix: 24,
    zone: "lan",
    enabled: true,
  });
  Object.assign(d.ports[1], {
    address: "203.0.113.1",
    prefix: 24,
    zone: "wan",
    enabled: true,
  });
  Object.assign(d.ports[2], {
    address: "192.168.20.1",
    prefix: 24,
    zone: "dmz",
    enabled: true,
  });
  return d;
}
test("FortiOS emits ordered filtering, NAT, VIP, DHCP and terminal denies", () => {
  const d = fixture();
  d.firewall = {
    objects: [{ name: "LAN", address: "192.168.10.0", prefix: 24 }],
    vips: [
      {
        name: "Web",
        externalIp: "203.0.113.1",
        mappedIp: "192.168.20.10",
        interface: "port2",
        externalPort: 443,
        mappedPort: 443,
        protocol: "tcp",
      },
    ],
    policies: [
      {
        name: "WebIn",
        from: "port2",
        to: "port3",
        source: "all",
        destination: "Web",
        services: ["HTTPS"],
        action: "accept",
        nat: false,
      },
      {
        name: "Internet",
        from: "port1",
        to: "port2",
        source: "LAN",
        destination: "all",
        services: ["ALL"],
        action: "accept",
        nat: true,
      },
    ],
    vpn: [],
    relays: [],
  };
  d.dhcpPools = [
    {
      name: "LANPool",
      address: "192.168.10.0",
      prefix: 24,
      gateway: "192.168.10.1",
      first: "192.168.10.10",
      last: "192.168.10.99",
      dns: "192.168.10.2",
    },
  ];
  const result = fortigateAdapter.generate(d).text;
  assert.match(result, /config firewall vip/);
  assert.match(result, /set mappedip 192\.168\.20\.10/);
  assert.match(result, /set nat enable/);
  assert.match(result, /set action deny/);
  assert.ok(
    result.indexOf('set name "WebIn"') < result.indexOf('set name "Internet"'),
  );
  assert.match(
    result,
    /set interface "port1"[\s\S]*set start-ip 192\.168\.10\.10/,
  );
});
test("FortiOS supports relay, routing and service configuration without storing secrets", () => {
  const d = fixture();
  d.ports[0].ospfArea = 0;
  d.ports[2].dhcpRelay = "192.168.10.5";
  d.ospf = { process: 1, routerId: "1.1.1.1" };
  d.routes = [{ network: "0.0.0.0", prefix: 0, nextHop: "203.0.113.254" }];
  d.services = {
    ntp: { servers: ["192.0.2.1"] },
    syslog: { destination: "192.0.2.2" },
    snmp: { manager: "192.0.2.3", username: "Monitor" },
  };
  const result = fortigateAdapter.generate(d);
  assert.match(result.text, /set dhcp-relay-ip 192\.168\.10\.5/);
  assert.match(result.text, /config router ospf/);
  assert.match(result.text, /config router static/);
  assert.match(result.text, /config system ntp/);
  assert.match(result.text, /config log syslogd setting/);
  assert.match(result.instructions!, /auth-priv/);
  assert.doesNotMatch(result.text, /set (?:auth-pwd|priv-pwd|psksecret)/);
});
test("FortiOS rejects injection, unsupported options and invalid references", () => {
  const d = fixture();
  d.hostname = "FG\nend";
  assert.throws(() => fortigateAdapter.generate(d));
  d.hostname = "FG1";
  d.firmware = "7.2";
  assert.throws(() => fortigateAdapter.generate(d));
  d.firmware = "7.4";
  d.ports[0].ipv6 = "2001:db8::1/64";
  assert.throws(() => fortigateAdapter.generate(d));
  delete d.ports[0].ipv6;
  d.routes = [{ network: "0.0.0.0", prefix: 0, nextHop: "192.0.2.1" }];
  assert.throws(() => fortigateAdapter.generate(d));
  delete d.routes;
  d.firewall = {
    objects: [],
    vips: [],
    vpn: [],
    relays: [],
    policies: [
      {
        name: "Bad",
        from: "port1",
        to: "port2",
        source: "missing",
        destination: "all",
        services: ["HTTPS"],
        action: "accept",
        nat: false,
      },
    ],
  };
  assert.throws(() => fortigateAdapter.generate(d));
});

test("FortiGate guides both IPsec peers and dual WAN without exporting secrets or SD-WAN commands", () => {
  const d = fixture();
  d.ports[3].address = "198.51.100.1";
  d.ports[3].zone = "wan";
  d.ports[3].enabled = true;
  d.firewall = {objects:[], policies:[], vips:[], relays:[], vpn:[{
    name:"Branch", interface:"port2", remoteGateway:"198.51.100.20",
    localNetwork:"192.168.10.0", localPrefix:24, remoteNetwork:"10.20.0.0", remotePrefix:24,
  }]};
  const result = fortigateAdapter.generate(d);
  assert.match(result.instructions!, /site A 192\.168\.10\.0\/24, site B 10\.20\.0\.0\/24/);
  assert.match(result.instructions!, /inversez exactement les sélecteurs/);
  assert.match(result.instructions!, /Performance SLAs/);
  assert.match(result.text, /# SD-WAN/);
  assert.doesNotMatch(result.text, /^config system sdwan/m);
  assert.doesNotMatch(result.text, /^\s*set (?:psksecret|auth-pwd|priv-pwd)/m);
});

test("FortiGate rejects unsafe or conflicting IPsec endpoint and selector data", () => {
  const d = fixture();
  const vpn = {name:"Branch",interface:"port2",remoteGateway:"198.51.100.20",localNetwork:"192.168.10.0",localPrefix:24,remoteNetwork:"10.20.0.0",remotePrefix:24};
  d.firewall = {objects:[],policies:[],vips:[],relays:[],vpn:[vpn]};
  for (const patch of [
    {remoteGateway:"127.0.0.1"}, {remoteGateway:"203.0.113.1"},
    {interface:"port1"}, {remoteNetwork:"192.168.10.0"},
    {remoteNetwork:"192.168.20.0"}, {localNetwork:"192.168.10.1"},
    {remoteGateway:"10.20.0.1"}, {remoteNetwork:"0.0.0.0",remotePrefix:0},
  ]) {
    Object.assign(vpn, {name:"Branch",interface:"port2",remoteGateway:"198.51.100.20",localNetwork:"192.168.10.0",localPrefix:24,remoteNetwork:"10.20.0.0",remotePrefix:24}, patch);
    assert.throws(() => fortigateAdapter.generate(d));
  }
});

test("FortiGate emits optional administrative route distance and rejects invalid values", () => {
  const d = fixture();
  d.routes = [{network:"0.0.0.0",prefix:0,nextHop:"203.0.113.254",distance:200}];
  assert.match(fortigateAdapter.generate(d).text, /set distance 200/);
  d.routes[0].distance = 255;
  assert.throws(() => fortigateAdapter.generate(d), /Distance/);
});
