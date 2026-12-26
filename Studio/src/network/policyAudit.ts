import type { Address, Device } from "./model.ts";
import type { Topology } from "./projects.ts";
import type { AuditFinding } from "./audit.ts";
import { contains, validateNetwork } from "./validation.ts";
import { simulateFlow, type FlowProbe } from "./simulation.ts";

const all: Address = { address: "0.0.0.0", prefix: 0 };
function covers(container: Address, item: Address) {
  try { validateNetwork(container.address, container.prefix); validateNetwork(item.address, item.prefix); return container.prefix <= item.prefix && contains(container, item.address); } catch { return false; }
}
/** Detect complete shadowing under the modeled first-match IPv4 rule semantics. */
export function auditPolicyCoverage(topology: Topology): AuditFinding[] {
  const findings: AuditFinding[] = [];
  for (const { data } of topology.nodes) {
    const warn = (title: string, explanation: string) => { if (findings.length < 500) findings.push({ severity: "warning", device: data.hostname, title, explanation }); };
    for (const acl of data.acls ?? []) {
      if (!data.ports.some(port => port.enabled && port.aclIn === acl.name)) warn("ACL non appliquée", `${acl.name} : aucune interface active ne référence cette ACL en entrée.`);
      for (let index = 1; index < acl.rules.length; index++) {
        const rule = acl.rules[index];
        const prior = acl.rules.slice(0, index).findIndex(previous => (previous.protocol === "ip" || previous.protocol === rule.protocol) && (previous.destinationPort === undefined || previous.destinationPort === rule.destinationPort) && covers(previous.source, rule.source) && covers(previous.destination, rule.destination));
        if (prior >= 0) warn("Règle ACL masquée", `${acl.name} : la règle ${prior + 1} couvre entièrement la règle ${index + 1}. Vérifiez l’ordre, notamment si les actions diffèrent.`);
      }
    }
    const firewall = data.firewall;
    if (!firewall) continue;
    const objects = new Map(firewall.objects.map(item => [item.name, item]));
    const address = (name: string) => name.toLowerCase() === "all" ? all : objects.get(name);
    for (let index = 0; index < firewall.policies.length; index++) {
      const rule = firewall.policies[index];
      const from = data.ports.find(port => port.name === rule.from), to = data.ports.find(port => port.name === rule.to);
      if (!from?.enabled || !to?.enabled) warn("Politique sur interface inactive", `${rule.name} : vérifiez les interfaces source et destination.`);
      if (rule.action === "accept" && (to?.zone === "management" && from?.zone !== "management" || from?.zone === "dmz" && to?.zone === "lan")) warn("Accès à une zone sensible", `${rule.name} : ${from?.zone ?? rule.from} → ${to?.zone ?? rule.to}. Limitez les services et adresses aux besoins vérifiés.`);
      const source = address(rule.source), destination = address(rule.destination);
      if (!source || !destination) continue; // VIP matching requires separate NAT semantics.
      const prior = firewall.policies.slice(0, index).find(previous => {
        const a = address(previous.source), b = address(previous.destination);
        return previous.from === rule.from && previous.to === rule.to && a && b && covers(a, source) && covers(b, destination) && (previous.services.includes("ALL") || rule.services.every(service => previous.services.includes(service)));
      });
      if (prior) warn("Politique FortiGate masquée", `${prior.name} couvre entièrement ${rule.name} dans l’ordre des règles IPv4. Vérifiez la décision attendue.`);
    }
  }
  return findings;
}

export const managementProbes: { label: string; probe: FlowProbe }[] = [
  { label: "SSH TCP/22", probe: { protocol: "tcp", sourcePort: 49152, destinationPort: 22 } },
  { label: "HTTPS TCP/443", probe: { protocol: "tcp", sourcePort: 49152, destinationPort: 443 } },
  { label: "RDP TCP/3389", probe: { protocol: "tcp", sourcePort: 49152, destinationPort: 3389 } },
  { label: "SNMP UDP/161", probe: { protocol: "udp", sourcePort: 49152, destinationPort: 161 } },
];
function singleAddress(device: Device) { return !["ap", "switch"].includes(device.kind) && device.ports.filter(port => port.enabled).reduce((sum, port) => sum + Number(Boolean(port.address || port.dhcp)) + (port.subinterfaces ?? []).filter(sub => sub.enabled && sub.address).length, 0) === 1; }
export function auditAccessPaths(topology: Topology, source: string, target: string) {
  const a = topology.nodes.find(node => node.id === source), b = topology.nodes.find(node => node.id === target);
  if (!a || !b || a.id === b.id || !singleAddress(a.data) || !singleAddress(b.data)) throw new Error("Choisissez deux équipements avec une interface IPv4 active unique.");
  return managementProbes.map(item => ({ label: item.label, result: simulateFlow(topology, source, target, item.probe) }));
}
