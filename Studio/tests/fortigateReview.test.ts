import { test } from "node:test";
import assert from "node:assert/strict";
import { parseFortigateBaseline, reviewFortigate } from "../src/network/fortigateReview.ts";
import { fortigateAdapter } from "../src/vendors/fortigate.ts";

const baseline = `#config-version=example
config system global
 set hostname "FW-OLD"
 set password ENC super-secret
end
config system interface
 edit "port1"
  set status up
  set mode static
  set ip 192.0.2.1 255.255.255.0
  set allowaccess ping https
  config secondaryip
   edit 1
    set ip 198.51.100.1 255.255.255.0
   next
  end
 next
end
config system admin
 edit "admin"
  set password ENC another-secret
 next
end
`;
test("FortiGate review extracts only explicit safe fields and creates reversible changes", () => {
  const parsed = parseFortigateBaseline(baseline);
  assert.equal(parsed.hostname, "FW-OLD");
  assert.equal(parsed.interfaces[0].ip, "192.0.2.1");
  assert.doesNotMatch(JSON.stringify(parsed), /secret|allowaccess|198\.51/);
  const desired = fortigateAdapter.createDevice("firewall", "FW-NEW");
  Object.assign(desired.ports[0], { enabled: false, address: "192.0.2.2", prefix: 24 });
  const review = reviewFortigate(parsed, desired, { hostname: true, interfaces: { port1: { status: true, address: true } } });
  assert.equal(review.changes.length, 3);
  assert.match(review.forward, /set hostname FW-NEW/);
  assert.match(review.forward, /set status down/);
  assert.match(review.forward, /set ip 192\.0\.2\.2 255\.255\.255\.0/);
  assert.match(review.rollback, /set hostname FW-OLD/);
  assert.match(review.rollback, /set status up/);
  assert.match(review.rollback, /set ip 192\.0\.2\.1 255\.255\.255\.0/);
  assert.doesNotMatch(review.forward + review.rollback, /secret|allowaccess|secondaryip/);
});
test("FortiGate review rejects ambiguous or nonreversible inputs", () => {
  assert.throws(() => parseFortigateBaseline(baseline.replace("set status up", "unset status")));
  assert.throws(() => parseFortigateBaseline(baseline.replace("255.255.255.0", "255.0.255.0")));
  assert.throws(() => parseFortigateBaseline(baseline + "\nconfig system global\nend"));
  const parsed = parseFortigateBaseline(baseline.replace("set mode static", "set mode dhcp"));
  const desired = fortigateAdapter.createDevice("firewall", "FW-NEW");
  desired.ports[0].address = "192.0.2.2";
  assert.throws(() => reviewFortigate(parsed, desired, { interfaces: { port1: { address: true } } }));
  desired.hostname = "FW\nexecute anything";
  assert.throws(() => reviewFortigate(parsed, desired, { hostname: true, interfaces: {} }));
});
