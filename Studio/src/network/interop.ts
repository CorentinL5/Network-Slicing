import type { AuditFinding } from "./audit.ts";
import type { Device, Port } from "./model.ts";
import type { Topology } from "./projects.ts";
import { contains, networkOf } from "./validation.ts";

function sameSubnet(a: { address: string; prefix: number }, b: { address: string; prefix: number }): boolean {
  try {
    return a.prefix === b.prefix && networkOf(a.address, a.prefix) === networkOf(b.address, b.prefix);
  } catch { return false; }
}

function vlanSet(port: Port): Set<number> {
  return new Set(port.allowedVlans.split(",").filter(value => /^\d+$/.test(value.trim())).map(Number));
}

function switchport(device: Device, port: Port): boolean {
  return device.kind === "switch" && device.vendor !== "generic-unmanaged" && port.mode !== "routed";
}

/** Conservative checks for directly modeled links and explicitly paired VPN endpoints.
 * Findings are advisory. A routed path, translation or vendor-specific setting may exist outside the model.
 */
export function auditInteroperability(topology: Topology): AuditFinding[] {
  const findings: AuditFinding[] = [];
  const warn = (title: string, explanation: string, device?: string) =>
    findings.push({ severity: "warning", title, explanation, ...(device ? { device } : {}) });
  const nodes = new Map(topology.nodes.map(node => [node.id, node]));
  const ospfRouters = topology.nodes.filter(node => node.data.ospf);
  const routerIds = new Map<string, string>();
  const areas = new Set<number>();
  for (const node of ospfRouters) {
    const id = node.data.ospf!.routerId;
    if (routerIds.has(id)) warn("Identifiant OSPF dupliqué", `${node.data.hostname} et ${routerIds.get(id)} partagent ${id}. Vérifiez les domaines de routage.`, node.data.hostname);
    else routerIds.set(id, node.data.hostname);
    for (const port of node.data.ports) if (port.enabled && port.ospfArea !== undefined) areas.add(port.ospfArea);
  }
  if (areas.size > 1 && !areas.has(0)) warn("Backbone OSPF absent", "Plusieurs aires actives sont déclarées sans aire 0. Vérifiez la conception du backbone et des ABR.");
  for (const { data } of topology.nodes) for (const route of data.routes ?? []) {
    try {
      const addresses = data.ports.filter(port => port.enabled).flatMap(port => [port, ...(port.subinterfaces ?? []).filter(sub => sub.enabled)]);
      if (!addresses.some(address => address.address && contains(address, route.nextHop)))
        warn("Prochain saut à vérifier", `${data.hostname} : ${route.network}/${route.prefix} via ${route.nextHop}. Le prochain saut n’est pas directement connecté dans le modèle; vérifiez la résolution récursive.`, data.hostname);
    } catch { /* malformed input is reported by the generator */ }
  }
  const parallel = new Map<string, { a: Device; b: Device; links: number }>();
  for (const edge of topology.edges) {
    const a = nodes.get(edge.source)?.data, b = nodes.get(edge.target)?.data;
    const p = a?.ports.find(port => port.name === edge.sourceHandle);
    const q = b?.ports.find(port => port.name === edge.targetHandle);
    if (!a || !b || !p?.enabled || !q?.enabled) continue;
    const label = `${a.hostname} (${p.name}) ↔ ${b.hostname} (${q.name})`;
    const aSwitch = switchport(a, p), bSwitch = switchport(b, q);
    if (aSwitch && bSwitch) {
      if (p.mode === "access" && q.mode === "access" && p.vlan !== q.vlan)
        warn("VLAN access différents", label + " : les trames non marquées passent entre deux VLAN distincts. Vérifiez si ce raccordement est voulu.");
      if (p.mode === "trunk" && q.mode === "trunk") {
        const pn = p.nativeVlan ?? 1, qn = q.nativeVlan ?? 1;
        const pv = vlanSet(p), qv = vlanSet(q);
        if (pn !== qn) warn("VLAN natifs différents", label + ` : VLAN natifs ${pn} et ${qn}. Vérifiez les deux extrémités.`);
        if (!pv.has(pn) || !qv.has(qn)) warn("VLAN natif non autorisé", label + " : le VLAN natif doit figurer dans la liste autorisée de chaque port.");
        const onlyA = [...pv].filter(id => !qv.has(id)), onlyB = [...qv].filter(id => !pv.has(id));
        if (onlyA.length || onlyB.length) warn("VLAN trunk asymétriques", label + ` : uniquement côté A [${onlyA.join(", ")}], côté B [${onlyB.join(", ")}]. Vérifiez les VLAN attendus.`);
      } else if (p.mode !== q.mode) {
        const access = p.mode === "access" ? p : q;
        warn("Modes access et trunk différents", label + ` : le port access VLAN ${access.vlan} ne transporte que les trames non marquées. Vérifiez le VLAN natif du trunk.`);
      }
      const key = [edge.source, edge.target].sort().join("\0");
      const entry = parallel.get(key);
      if (entry) entry.links++;
      else parallel.set(key, { a, b, links: 1 });
    }
    if (p.address && q.address && !aSwitch && !bSwitch) {
      if (!sameSubnet(p, q)) {
        warn("Sous-réseaux de liaison différents", label + " : vérifiez les adresses et préfixes des interfaces directement reliées.");
        continue;
      }
      if (p.address === q.address) warn("Adresse de liaison dupliquée", label + " : les deux interfaces utilisent la même adresse IPv4.");
      if (a.ospf && b.ospf && p.ospfArea !== undefined && q.ospfArea !== undefined && p.ospfArea !== q.ospfArea)
        warn("Aires OSPF différentes", label + ` : aire ${p.ospfArea} et aire ${q.ospfArea}. Une adjacence directe demande la même aire.`);
      if (a.ospf && b.ospf && p.ospfArea !== undefined && q.ospfArea !== undefined && a.ospf.routerId && a.ospf.routerId === b.ospf.routerId)
        warn("Identifiant OSPF dupliqué", label + " : les deux routeurs utilisent le même identifiant OSPF.");
      const checkBgp = (local: Device, remote: Device, remotePort: Port) => {
        const neighbor = local.bgp?.neighbors.find(item => item.address === remotePort.address);
        if (neighbor && !remote.bgp) warn("Pair BGP sans configuration visible", `${local.hostname} référence ${remote.hostname}, qui ne présente pas de configuration BGP. Vérifiez le pair ou une configuration externe.`, local.hostname);
        if (neighbor && remote.bgp && neighbor.asn !== remote.bgp.asn)
          warn("ASN BGP incohérent", `${local.hostname} attend l’ASN ${neighbor.asn} pour ${remote.hostname}, configuré avec ${remote.bgp.asn}.`, local.hostname);
      };
      checkBgp(a, b, q);
      checkBgp(b, a, p);
      for (const va of (a.vrrp ?? []).filter(item => item.interface === p.name))
        for (const vb of (b.vrrp ?? []).filter(item => item.interface === q.name && item.group === va.group)) {
          if (va.virtualIp !== vb.virtualIp)
            warn("Adresse virtuelle VRRP différente", label + ` : le groupe ${va.group} utilise deux adresses virtuelles différentes.`);
          else {
            try {
              if (!contains(p, va.virtualIp)) warn("Adresse virtuelle VRRP hors liaison", label + " : vérifiez le sous-réseau de l’adresse virtuelle.");
            } catch { warn("Adresse virtuelle VRRP invalide", label + " : vérifiez l’adresse virtuelle."); }
          }
        }
    }
  }
  for (const { a, b, links } of parallel.values())
    if (links > 1 && (!a.stp || !b.stp) && !a.bundles?.length && !b.bundles?.length)
      warn("Liaisons de commutation parallèles", `${a.hostname} et ${b.hostname} ont ${links} liaisons L2. Vérifiez STP ou l’agrégation des liens avant déploiement.`);

  for (const link of topology.siteLinks ?? []) {
    if (link.transport !== "vpn") continue;
    const a = nodes.get(link.source)?.data, b = nodes.get(link.target)?.data;
    if (!a?.firewall?.vpn.length || !b?.firewall?.vpn.length) continue;
    const addresses = (device: Device) => new Set(device.ports.filter(port => port.enabled && port.address).map(port => port.address));
    const aAddresses = addresses(a), bAddresses = addresses(b);
    const aTunnels = a.firewall.vpn.filter(tunnel => bAddresses.has(tunnel.remoteGateway));
    const bTunnels = b.firewall.vpn.filter(tunnel => aAddresses.has(tunnel.remoteGateway));
    if (!aTunnels.length || !bTunnels.length) {
      warn("Passerelles VPN à vérifier", `${a.hostname} ↔ ${b.hostname} : aucune paire de passerelles réciproques n’est identifiable dans les interfaces actives. Vérifiez aussi une éventuelle traduction NAT.`);
      continue;
    }
    const sameNetwork = (address: string, prefix: number, other: string, otherPrefix: number) =>
      sameSubnet({ address, prefix }, { address: other, prefix: otherPrefix });
    const tunnelAddress = (device: Device, name: string) => device.ports.find(port => port.enabled && port.name === name)?.address;
    const reciprocal = (first: typeof aTunnels[number], second: typeof bTunnels[number]) =>
      first.remoteGateway === tunnelAddress(b, second.interface) && second.remoteGateway === tunnelAddress(a, first.interface);
    for (const tunnel of aTunnels) {
      if (!bTunnels.some(peer => reciprocal(tunnel, peer)))
        warn("Passerelles VPN à vérifier", `${a.hostname} / ${tunnel.name} : aucune interface de tunnel réciproque ne correspond aux adresses déclarées. Vérifiez le choix des WAN et le NAT éventuel.`, a.hostname);
      else if (!bTunnels.some(peer => reciprocal(tunnel, peer) && sameNetwork(tunnel.localNetwork, tunnel.localPrefix, peer.remoteNetwork, peer.remotePrefix) &&
        sameNetwork(tunnel.remoteNetwork, tunnel.remotePrefix, peer.localNetwork, peer.localPrefix)))
        warn("Sélecteurs VPN différents", `${a.hostname} / ${tunnel.name} ↔ ${b.hostname} : vérifiez que les réseaux locaux et distants sont inversés côté pair.`, a.hostname);
    }
    for (const tunnel of bTunnels) {
      if (!aTunnels.some(peer => reciprocal(peer, tunnel)))
        warn("Passerelles VPN à vérifier", `${b.hostname} / ${tunnel.name} : aucune interface de tunnel réciproque ne correspond aux adresses déclarées. Vérifiez le choix des WAN et le NAT éventuel.`, b.hostname);
      else if (!aTunnels.some(peer => reciprocal(peer, tunnel) && sameNetwork(tunnel.localNetwork, tunnel.localPrefix, peer.remoteNetwork, peer.remotePrefix) &&
        sameNetwork(tunnel.remoteNetwork, tunnel.remotePrefix, peer.localNetwork, peer.localPrefix)))
        warn("Sélecteurs VPN différents", `${b.hostname} / ${tunnel.name} ↔ ${a.hostname} : vérifiez que les réseaux locaux et distants sont inversés côté pair.`, b.hostname);
    }
  }
  return findings;
}
