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
