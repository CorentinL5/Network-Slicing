import { test } from "node:test";
import assert from "node:assert/strict";
import { ciscoAdapter } from "../src/vendors/cisco.ts";
import { createCiscoChangePlan, formatCiscoChangePlan } from "../src/network/ciscoChangePlan.ts";

test("Cisco change plan proposes reversible explicit settings and preserves unknown settings", () => {
  const device = ciscoAdapter.createDevice("switch", "SW1");
  device.vlans = [{ id: 10, name: "USERS" }, { id: 20, name: "GUEST" }];
  device.ports[0].enabled = true;
  const source = `hostname OLD\nusername admin secret PRIVATE_KEY\n!\nvlan 10\n name OLD_USERS\n!\ninterface ${device.ports[0].name}\n shutdown\n description PRIVATE_DESCRIPTION\n!\n`;
  const plan = createCiscoChangePlan(device, source);
  assert.equal(plan.steps.length, 3);
  assert.deepEqual(plan.steps[0].rollback, ["hostname OLD"]);
  assert.deepEqual(plan.steps[1].apply, ["vlan 10", " name USERS", " exit"]);
  assert.deepEqual(plan.steps[2].rollback, [`interface ${device.ports[0].name}`, " shutdown", " exit"]);
  assert.ok(plan.manual.some((item) => item.resource === "VLAN 20"));
  const output = formatCiscoChangePlan(device, plan);
  assert.doesNotMatch(output, /PRIVATE_KEY|PRIVATE_DESCRIPTION|no vlan|default interface|write memory/);
  assert.match(output, /Retour à la valeur observée/);
});

test("Cisco change plan omits ambiguous and unsafe values", () => {
  const device = ciscoAdapter.createDevice("switch", "SW1");
  device.vlans = [{ id: 10, name: "BAD\nend" }];
  const plan = createCiscoChangePlan(device, `hostname OLD\nhostname OTHER\nvlan 10\n name OLD\n!\ninterface ${device.ports[0].name}\n shutdown\n no shutdown\n`);
  assert.equal(plan.steps.length, 0);
  assert.ok(plan.manual.length > 0);
});

test("Cisco plan changes access VLAN only when mode and both VLAN definitions are observed", () => {
  const device = ciscoAdapter.createDevice("switch", "SW1");
  device.vlans = [{ id: 10, name: "USERS" }, { id: 20, name: "GUEST" }];
  const port = device.ports[0];
  Object.assign(port, { enabled: true, mode: "access", vlan: 20 });
  const source = `hostname SW1\nvlan 10\n name USERS\nvlan 20\n name GUEST\ninterface ${port.name}\n switchport mode access\n switchport access vlan 10\n no shutdown\n`;
  const plan = createCiscoChangePlan(device, source);
  assert.deepEqual(plan.steps[0].apply, [`interface ${port.name}`, " switchport access vlan 20", " exit"]);
  assert.deepEqual(plan.steps[0].rollback, [`interface ${port.name}`, " switchport access vlan 10", " exit"]);
  assert.equal(createCiscoChangePlan(device, source.replace("vlan 20\n name GUEST\n", "")).steps.length, 0);
  assert.equal(createCiscoChangePlan(device, source.replace(" switchport mode access\n", "")).steps.length, 0);
});

test("Native VLAN changes require an unchanged explicit trunk and both VLANs", () => {
  const device = ciscoAdapter.createDevice("switch", "SW1");
  device.vlans = [{ id: 10, name: "USERS" }, { id: 20, name: "GUEST" }];
  const port = device.ports[0];
  Object.assign(port, { enabled: true, mode: "trunk", allowedVlans: "10,20", nativeVlan: 20 });
  const source = `hostname SW1\nvlan 10\n name USERS\nvlan 20\n name GUEST\ninterface ${port.name}\n switchport mode trunk\n switchport trunk allowed vlan 10,20\n switchport trunk native vlan 10\n no shutdown\n`;
  const plan = createCiscoChangePlan(device, source);
  assert.deepEqual(plan.steps[0].apply, [`interface ${port.name}`, " switchport trunk native vlan 20", " exit"]);
  assert.deepEqual(plan.steps[0].rollback, [`interface ${port.name}`, " switchport trunk native vlan 10", " exit"]);
  assert.equal(createCiscoChangePlan(device, source.replace("allowed vlan 10,20", "allowed vlan 10")).steps.filter(step => step.setting === "VLAN natif").length, 0);
});

test("Routed switch IPv4 changes require a single explicit address and no VRF", () => {
  const device = ciscoAdapter.createDevice("switch", "SW1");
  const port = device.ports[0];
  Object.assign(port, { enabled: true, mode: "routed", address: "10.2.0.1", prefix: 24 });
  const source = `hostname SW1\ninterface ${port.name}\n no switchport\n ip address 10.1.0.1 255.255.255.0\n no shutdown\n`;
  const plan = createCiscoChangePlan(device, source);
  assert.deepEqual(plan.steps.find(step => step.setting === "IPv4")?.rollback, [`interface ${port.name}`, " ip address 10.1.0.1 255.255.255.0", " exit"]);
  for (const extra of [" ip address 10.3.0.1 255.255.255.0 secondary", " vrf forwarding management"]) {
    assert.equal(createCiscoChangePlan(device, source + extra + "\n").steps.filter(step => step.setting === "IPv4").length, 0);
  }
});

test("DHCP relay changes require one observed helper and an unchanged numbered router interface", () => {
  const device = ciscoAdapter.createDevice("router", "R1");
  const port = device.ports[0];
  Object.assign(port, { enabled: true, mode: "routed", address: "10.1.0.1", prefix: 24, dhcpRelay: "10.2.0.10" });
  const source = `hostname R1\ninterface ${port.name}\n ip address 10.1.0.1 255.255.255.0\n ip helper-address 10.2.0.9\n no shutdown\n`;
  const step = createCiscoChangePlan(device, source).steps.find(item => item.setting === "Relais DHCP");
  assert.deepEqual(step?.apply, [`interface ${port.name}`, " no ip helper-address 10.2.0.9", " ip helper-address 10.2.0.10", " exit"]);
  assert.deepEqual(step?.rollback, [`interface ${port.name}`, " no ip helper-address 10.2.0.10", " ip helper-address 10.2.0.9", " exit"]);
  for (const extra of [" ip helper-address 10.2.0.8", " ip helper-address vrf blue 10.2.0.9", " vrf forwarding blue"]) {
    assert.equal(createCiscoChangePlan(device, source + extra + "\n").steps.filter(item => item.setting === "Relais DHCP").length, 0);
  }
  port.dhcpRelay = "224.0.0.1";
  assert.equal(createCiscoChangePlan(device, source).steps.filter(item => item.setting === "Relais DHCP").length, 0);
});

test("OSPF area changes require an explicit interface and unchanged process and address", () => {
  const device = ciscoAdapter.createDevice("router", "R1");
  device.ospf = { process: 10, routerId: "1.1.1.1" };
  const port = device.ports[0];
  Object.assign(port, { enabled: true, mode: "routed", address: "10.1.0.1", prefix: 24, ospfArea: 2 });
  const source = `hostname R1\nrouter ospf 10\n router-id 1.1.1.1\n!\ninterface ${port.name}\n ip address 10.1.0.1 255.255.255.0\n ip ospf 10 area 1\n no shutdown\n`;
  const step = createCiscoChangePlan(device, source).steps.find(item => item.setting === "Aire OSPF");
  assert.deepEqual(step?.apply, [`interface ${port.name}`, " ip ospf 10 area 2", " exit"]);
  assert.deepEqual(step?.rollback, [`interface ${port.name}`, " ip ospf 10 area 1", " exit"]);
  for (const unsafe of [
    source.replace("router ospf 10", "router ospf 20"),
    source.replace(" ip ospf 10 area 1\n", ""),
    source + " ip ospf 10 area 3\n",
    source + " vrf forwarding blue\n",
    source.replace("area 1", "area 0.0.0.1"),
    source.replace("10.1.0.1 255", "10.1.0.2 255"),
  ]) {
    assert.equal(createCiscoChangePlan(device, unsafe).steps.filter(item => item.setting === "Aire OSPF").length, 0);
  }
});
