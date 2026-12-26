import {
  ipv4ToNumber,
  numberToIpv4,
  subnetMask,
  type Device,
  type DeviceKind,
  type Port,
  type VendorAdapter,
} from "../network/model.ts";
import { parseIpv6, parseIpv6Cidr, formatIpv6 } from "../network/ipv6.ts";
import { canResizePorts, hasValidGenericPorts } from "../network/portLayouts.ts";
import {
  validateHost,
  validateRouteDistance,
  validateNetwork,
  validateIpv6,
  validIdentifier,
  validateDhcp,
  wildcard,
  contains,
  ensureAdvancedSupport,
} from "../network/validation.ts";

function port(name: string, mode: Port["mode"]): Port {
  return {
    name,
    mode,
    vlan: 1,
    allowedVlans: "1",
    address: "",
    prefix: 24,
    enabled: false,
  };
}
function validVlan(id: number) {
  return (
    Number.isInteger(id) && id >= 1 && id <= 4094 && (id < 1002 || id > 1005)
  );
}
function globalOrUniqueLocalIpv6(address: bigint) {
  return (address >> 125n) === 1n || (address >> 121n) === 0x7en;
}
const hardwareProfiles = [
  {
    id: "c9200l-24t-4g",
    name: "Catalyst C9200L-24T-4G",
    kind: "switch" as const,
  },
  { id: "isr4331", name: "ISR 4331", kind: "router" as const },
];
function createDevice(
  kind: DeviceKind,
  hostname: string,
  profile?: string,
): Device {
  if (!["switch", "router", "pc"].includes(kind))
    throw new Error("Profil Cisco non disponible.");
  const hardware = hardwareProfiles.find(
    (item) => item.id === profile && item.kind === kind,
  );
  if (profile && !hardware) throw new Error("Modèle Cisco inconnu.");
  const ports =
    profile === "c9200l-24t-4g"
      ? [
          ...Array.from({ length: 24 }, (_, i) =>
            port(`GigabitEthernet1/0/${i + 1}`, "access"),
          ),
          ...Array.from({ length: 4 }, (_, i) =>
            port(`GigabitEthernet1/1/${i + 1}`, "access"),
          ),
        ]
      : profile === "isr4331"
        ? Array.from({ length: 3 }, (_, i) =>
            port(`GigabitEthernet0/0/${i}`, "routed"),
          )
        : kind === "switch"
          ? Array.from({ length: 8 }, (_, i) =>
              port(`GigabitEthernet1/0/${i + 1}`, "access"),
            )
          : kind === "router"
            ? [
                port("GigabitEthernet0/0/0", "routed"),
                port("GigabitEthernet0/0/1", "routed"),
              ]
            : [port("Ethernet0", "routed")];
  return {
    kind,
    hostname,
    vendor: "cisco",
    model:
      hardware?.name ??
      (kind === "switch"
        ? "Catalyst L2 (8 ports)"
        : kind === "router"
          ? "ISR IOS XE (2 ports)"
          : "Poste IPv4"),
    ports,
    vlans: [],
  };
}
function switchLines(p: Port, vlanIds: Set<number>) {
  if (p.mode === "access") {
    if (!vlanIds.has(p.vlan))
      throw new Error(`${p.name} : créez d’abord le VLAN ${p.vlan}.`);
    return [
      " switchport mode access",
      ` switchport access vlan ${p.vlan}`,
      ...(p.portfast ? [" spanning-tree portfast"] : []),
    ];
  }
  if (p.mode !== "trunk")
    throw new Error("Ce profil switch L2 accepte les modes access et trunk.");
  const allowed = p.allowedVlans.split(",").map((value) => value.trim());
  if (
    allowed.some((value) => !/^\d+$/.test(value) || !vlanIds.has(Number(value)))
  )
    throw new Error(`${p.name} : VLAN autorisés invalides.`);
  if (p.portfast)
    throw new Error("PortFast est réservé aux ports access de ce profil.");
  if (
    p.nativeVlan !== undefined &&
    (!vlanIds.has(p.nativeVlan) || !allowed.includes(String(p.nativeVlan)))
  )
    throw new Error("Le VLAN natif doit être défini et autorisé sur le trunk.");
  return [
    " switchport mode trunk",
    ...(p.nativeVlan !== undefined
      ? [` switchport trunk native vlan ${p.nativeVlan}`]
      : []),
    ` switchport trunk allowed vlan ${[...new Set(allowed)].join(",")}`,
  ];
}
function routerLines(device: Device, p: Port) {
  const lines: string[] = [];
  if (p.vrf) lines.push(` vrf forwarding ${p.vrf}`);
  if (p.dhcpRelay) {
    ipv4ToNumber(p.dhcpRelay);
    if (!p.address || p.subinterfaces?.length)
      throw new Error(
        "Le relais DHCP requiert une interface IPv4 physique configurée.",
      );
    lines.push(` ip helper-address ${p.dhcpRelay}`);
  }
  if (p.address) {
    validateHost(p.address, p.prefix);
    lines.push(` ip address ${p.address} ${subnetMask(p.prefix)}`);
  }
  if (p.ipv6) {
    validateIpv6(p.ipv6);
    lines.push(` ipv6 address ${p.ipv6}`);
  }
  if (p.ipv6Advertisement) {
    const { mode, dns } = p.ipv6Advertisement;
    if (!p.ipv6 || !p.enabled || p.subinterfaces?.length || p.vrf)
      throw new Error("Les annonces IPv6 exigent une interface physique active avec une adresse IPv6.");
    const subnet = parseIpv6Cidr(p.ipv6);
    if (subnet.prefix !== 64 || !globalOrUniqueLocalIpv6(subnet.address))
      throw new Error("Les annonces IPv6 exigent un préfixe unicast global ou ULA /64.");
    if (!["slaac", "stateless", "stateful"].includes(mode) || (mode === "slaac" && dns))
      throw new Error("Mode d’annonce IPv6 invalide.");
    if (dns) {
      const address = parseIpv6(dns);
      if (!globalOrUniqueLocalIpv6(address))
        throw new Error("Serveur DNS IPv6 unicast global ou ULA requis.");
    }
    if (mode === "stateless" && !dns) throw new Error("Le mode DHCPv6 sans état exige un serveur DNS.");
    if (mode === "stateful") {
      lines.push(" ipv6 nd managed-config-flag", ` ipv6 nd prefix ${formatIpv6(subnet.network)}/64 2592000 604800 no-autoconfig`);
    } else {
      lines.push(" no ipv6 nd managed-config-flag", mode === "stateless" ? " ipv6 nd other-config-flag" : " no ipv6 nd other-config-flag");
    }
    if (mode !== "slaac") lines.push(` ipv6 dhcp server NS_${p.name.replace(/[^a-zA-Z0-9]/g, "_")}`);
  }
  if (p.dhcp) {
    if (p.address)
      throw new Error(
        "Une interface DHCP ne peut pas avoir une IPv4 statique.",
      );
    lines.push(" ip address dhcp");
  }
  if (p.ospfArea !== undefined) {
    if (
      !device.ospf ||
      !Number.isInteger(p.ospfArea) ||
      p.ospfArea < 0 ||
      p.ospfArea > 4294967295
    )
      throw new Error(`${p.name} : aire OSPF invalide.`);
    if (!p.address)
      throw new Error(
        `${p.name} : une adresse statique est nécessaire pour OSPF.`,
      );
    lines.push(` ip ospf ${device.ospf.process} area ${p.ospfArea}`);
  }
  if (p.aclIn) {
    if (!(device.acls ?? []).some((acl) => acl.name === p.aclIn))
      throw new Error(`${p.name} : ACL inconnue.`);
    lines.push(` ip access-group ${p.aclIn} in`);
  }
  if (p.natRole) {
    if (!["inside", "outside"].includes(p.natRole))
      throw new Error("Rôle NAT invalide.");
    lines.push(` ip nat ${p.natRole}`);
  }
  return lines;
}
function generate(device: Device) {
  ensureAdvancedSupport(device);
  if (device.ports.some(port => port.ipv6Advertisement) && device.kind !== "router")
    throw new Error("Annonces IPv6 : utilisez un routeur Cisco.");
  const vrfs = [...new Set(device.ports.flatMap(port => port.vrf ? [port.vrf] : []))];
  if (vrfs.length || device.routes?.some(route => route.vrf)) {
    if (device.kind !== "router" || device.ospf || device.bgp || device.nat || device.dhcpPools?.length || device.vrrp?.length || device.ipv6Routes?.length)
      throw new Error("VRF Lite : OSPF, BGP, NAT, DHCP, VRRP et routes IPv6 ne sont pas pris en charge dans ce profil.");
    if (vrfs.some(name => !/^[A-Za-z][A-Za-z0-9_]{0,31}$/.test(name) || /^(default|global)$/i.test(name)) || new Set(vrfs.map(name => name.toLowerCase())).size !== vrfs.length)
      throw new Error("Nom de VRF invalide ou dupliqué.");
    for (const port of device.ports.filter(port => port.vrf)) {
      if (port.mode !== "routed" || !port.address || port.subinterfaces?.length || port.dhcp || port.dhcpRelay || port.ipv6 || port.ipv6Advertisement || port.ospfArea !== undefined || port.natRole)
        throw new Error("VRF Lite : utilisez une interface physique routée avec IPv4 statique uniquement.");
    }
    for (const port of device.ports.filter(port => port.vrf && port.enabled)) {
      if (device.ports.some(other => other !== port && other.enabled && other.address && other.vrf !== port.vrf &&
        (contains(port, other.address) || contains(other, port.address))))
        throw new Error("VRF Lite : les sous-réseaux qui se chevauchent entre VRF ne sont pas pris en charge.");
    }
    if (device.routes?.some(route => route.vrf && !vrfs.includes(route.vrf)))
      throw new Error("Route associée à une VRF inconnue.");
  }
  if (device.ports.some(port => port.ipv6Gateway)) throw new Error("Passerelle IPv6 sur interface Cisco non prise en charge : utilisez une route statique.");
  if (device.kind !== "switch" && device.kind !== "router")
    throw new Error("Ce profil ne génère pas de configuration Cisco IOS.");
  if (canResizePorts(device) && !hasValidGenericPorts(device))
    throw new Error("Interfaces incompatibles avec le profil Cisco générique.");
  if (device.model === "Catalyst C9200L-24T-4G" || device.model === "ISR 4331") {
    const expected = createDevice(device.kind, device.hostname,
      device.model === "ISR 4331" ? "isr4331" : "c9200l-24t-4g");
    if (expected.ports.length !== device.ports.length ||
        expected.ports.some((port, index) => port.name !== device.ports[index].name))
      throw new Error("Interfaces incompatibles avec le profil matériel Cisco.");
  }
  if (!/^[a-zA-Z][a-zA-Z0-9-]{0,62}$/.test(device.hostname))
    throw new Error("Nom d’équipement invalide.");
  const lines = ["enable", "configure terminal", `hostname ${device.hostname}`];
  const guidance = [
    "Vérifiez le modèle et la version IOS XE puis sauvegardez la configuration existante. Comparez les réglages actuels aux réglages souhaités. Exécutez les commandes en laboratoire via la console. Vérifiez show running-config, show interfaces et les accès de gestion. Enregistrez ensuite manuellement les changements validés avec copy running-config startup-config.",
  ];
  if (
    device.firewall ||
    device.services?.ad ||
    device.services?.dns ||
    device.services?.radius ||
    device.services?.dhcp ||
    device.services?.os
  )
    throw new Error(
      "Ce profil Cisco ne prend pas en charge les services serveur ou les politiques FortiGate.",
    );
  if (device.services?.ntp)
    for (const server of device.services.ntp.servers) {
      if (!/^[a-zA-Z0-9][a-zA-Z0-9.-]{0,252}$/.test(server))
        throw new Error("Serveur NTP invalide.");
      lines.push(`ntp server ${server}`);
    }
  if (device.services?.syslog) {
    ipv4ToNumber(device.services.syslog.destination);
    lines.push(`logging host ${device.services.syslog.destination}`);
  }
  if (device.services?.snmp) {
    const { manager, username } = device.services.snmp;
    ipv4ToNumber(manager);
    if (!validIdentifier(username))
      throw new Error("Utilisateur SNMPv3 invalide.");
    if (device.acls?.some((a) => a.name === "NS_SNMP"))
      throw new Error("Le nom NS_SNMP est réservé au profil SNMP.");
    lines.push(
      "ip access-list standard NS_SNMP",
      ` permit host ${manager}`,
      " exit",
      "snmp-server group NS_MONITOR v3 priv access NS_SNMP",
    );
    guidance.push(
      `SNMPv3 : créez localement l’utilisateur ${username} dans NS_MONITOR avec auth SHA et priv AES, via la commande snmp-server user adaptée à la version. Saisissez des secrets distincts sur l’équipement, sans les enregistrer dans Network Studio. Vérifiez show snmp user et un test SNMPv3 depuis ${manager}.`,
    );
  }
  const vlanIds = new Set([1]);
  const isSwitch = device.kind === "switch";
  if (isSwitch) {
    if (
      device.routes?.length || device.ipv6Routes?.length ||
      device.dhcpPools?.length ||
      device.ospf ||
      device.acls?.length ||
      device.nat ||
      device.bgp ||
      device.vrrp?.length ||
      device.ports.some(
        (p) =>
          p.address ||
          p.ipv6 ||
          p.subinterfaces?.length ||
          p.dhcp ||
          p.aclIn ||
          p.natRole ||
          p.ospfArea !== undefined ||
          p.dhcpRelay,
      )
    )
      throw new Error(
        "Le profil Catalyst L2 ne prend pas en charge les fonctions routées.",
      );
    for (const vlan of device.vlans) {
      if (
        !validVlan(vlan.id) ||
        vlanIds.has(vlan.id) ||
        !/^[a-zA-Z0-9_-]{1,32}$/.test(vlan.name)
      )
        throw new Error(`VLAN invalide ou dupliqué : ${vlan.id}`);
      vlanIds.add(vlan.id);
      lines.push(`vlan ${vlan.id}`, ` name ${vlan.name}`, " exit");
    }
    if (device.stp) {
      if (!["rapid-pvst", "pvst"].includes(device.stp))
        throw new Error("Mode STP invalide.");
      lines.push(`spanning-tree mode ${device.stp}`);
    }
  } else {
    for (const vrf of vrfs) lines.push(`vrf definition ${vrf}`, " address-family ipv4", " exit-address-family", " exit");
    for (const port of device.ports.filter(port => port.ipv6Advertisement && port.ipv6 && port.enabled)) {
      const { mode, dns } = port.ipv6Advertisement!;
      if (mode === "slaac") continue;
      const subnet = parseIpv6Cidr(port.ipv6!);
      lines.push(`ipv6 dhcp pool NS_${port.name.replace(/[^a-zA-Z0-9]/g, "_")}`);
      if (mode === "stateful") lines.push(` address prefix ${formatIpv6(subnet.network)}/${subnet.prefix}`);
      if (dns) {
        const address = parseIpv6(dns);
        lines.push(` dns-server ${formatIpv6(address)}`);
      }
      lines.push(" exit");
    }
    if (device.bgp) {
      const { asn, neighbors, networks } = device.bgp;
      if (!Number.isInteger(asn) || asn < 1 || asn > 4294967295)
        throw new Error("AS BGP invalide.");
      const peers = new Set<string>();
      lines.push(`router bgp ${asn}`);
      for (const peer of neighbors) {
        ipv4ToNumber(peer.address);
        if (
          peers.has(peer.address) ||
          !Number.isInteger(peer.asn) ||
          peer.asn < 1 ||
          peer.asn > 4294967295
        )
          throw new Error("Voisin BGP invalide ou dupliqué.");
        peers.add(peer.address);
        lines.push(` neighbor ${peer.address} remote-as ${peer.asn}`);
      }
      for (const network of networks) {
        validateNetwork(network.address, network.prefix);
        lines.push(
          ` network ${network.address} mask ${subnetMask(network.prefix)}`,
        );
      }
      lines.push(" exit");
      guidance.push(
        "BGP : vérifiez la présence des préfixes annoncés dans la table de routage, la politique du pair et show ip bgp summary. Le studio ne simule pas BGP.",
      );
    }
    if (device.vrrp?.length) {
      lines.push("fhrp version vrrp v3");
      const groups = new Set<string>();
      for (const group of device.vrrp) {
        const p = device.ports.find((p) => p.name === group.interface);
        const key = `${group.interface}/${group.group}`;
        if (
          !p?.enabled ||
          !p.address ||
          !Number.isInteger(group.group) ||
          group.group < 1 ||
          group.group > 255 ||
          !Number.isInteger(group.priority) ||
          group.priority < 1 ||
          group.priority > 254 ||
          groups.has(key)
        )
          throw new Error("Groupe VRRP invalide.");
        validateHost(group.virtualIp, p.prefix);
        if (!contains(p, group.virtualIp) || group.virtualIp === p.address)
          throw new Error(
            "Adresse VRRP hors du réseau ou identique à l’interface.",
          );
        groups.add(key);
        lines.push(
          `interface ${p.name}`,
          ` vrrp ${group.group} address-family ipv4`,
          `  address ${group.virtualIp} primary`,
          `  priority ${group.priority}`,
          "  exit",
          " exit",
        );
      }
      guidance.push(
        "VRRPv3 : configurez le même groupe et la même IP virtuelle sur les deux routeurs. Vérifiez show vrrp detail. Ne mélangez pas VRRPv2 et VRRPv3 sans vérifier la compatibilité.",
      );
    }
    if (device.stp || device.bundles?.length)
      throw new Error(
        "Le profil routeur ne prend pas en charge STP ou EtherChannel.",
      );
    if (device.ports.some((p) => p.ipv6) || device.ipv6Routes?.length) lines.push("ipv6 unicast-routing");
    if (device.ospf) {
      const { process, routerId } = device.ospf;
      if (!Number.isInteger(process) || process < 1 || process > 65535)
        throw new Error("Processus OSPF invalide.");
      ipv4ToNumber(routerId);
      lines.push(`router ospf ${process}`, ` router-id ${routerId}`, " exit");
    }
    const names = new Set<string>();
    for (const acl of device.acls ?? []) {
      if (
        !validIdentifier(acl.name) ||
        names.has(acl.name) ||
        acl.name === "NS_NAT" ||
        !acl.rules.length
      )
        throw new Error(`ACL invalide : ${acl.name}`);
      names.add(acl.name);
      lines.push(`ip access-list extended ${acl.name}`);
      for (const rule of acl.rules) {
        if (
          !["permit", "deny"].includes(rule.action) ||
          !["ip", "icmp", "tcp", "udp"].includes(rule.protocol) ||
          (rule.destinationPort !== undefined && (!["tcp", "udp"].includes(rule.protocol) || !Number.isInteger(rule.destinationPort) || rule.destinationPort < 1 || rule.destinationPort > 65535))
        )
          throw new Error("Règle ACL invalide.");
        validateNetwork(rule.source.address, rule.source.prefix);
        validateNetwork(rule.destination.address, rule.destination.prefix);
        lines.push(
          ` ${rule.action} ${rule.protocol} ${rule.source.address} ${wildcard(rule.source.prefix)} ${rule.destination.address} ${wildcard(rule.destination.prefix)}${rule.destinationPort !== undefined ? ` eq ${rule.destinationPort}` : ""}`,
        );
      }
      lines.push(" exit");
    }
  }
  const bundled = new Set<string>(),
    bundleIds = new Set<number>();
  for (const bundle of device.bundles ?? []) {
    const members = bundle.ports.map((name) =>
      device.ports.find((p) => p.name === name),
    );
    if (
      !Number.isInteger(bundle.id) ||
      bundle.id < 1 ||
      bundle.id > 48 ||
      bundleIds.has(bundle.id) ||
      members.length < 2 ||
      members.some((p) => !p) ||
      new Set(bundle.ports).size !== bundle.ports.length ||
      bundle.ports.some((name) => bundled.has(name))
    )
      throw new Error(`EtherChannel ${bundle.id} invalide.`);
    bundleIds.add(bundle.id);
    const first = members[0]!;
    const settings = switchLines(first, vlanIds).join("\n");
    if (
      members.some(
        (p) => !p!.enabled || switchLines(p!, vlanIds).join("\n") !== settings,
      )
    )
      throw new Error(
        "Les membres EtherChannel doivent être actifs et avoir des paramètres VLAN identiques.",
      );
    for (const name of bundle.ports) bundled.add(name);
    lines.push(
      `interface Port-channel${bundle.id}`,
      ...switchLines(first, vlanIds),
      " no shutdown",
      " exit",
    );
  }
  const seenPorts = new Set<string>();
  for (const p of device.ports) {
    if (
      !/^(?:GigabitEthernet|TenGigabitEthernet)\d+(?:\/\d+){1,2}$/.test(p.name) ||
      seenPorts.has(p.name)
    )
      throw new Error(`Interface invalide : ${p.name}`);
    seenPorts.add(p.name);
    lines.push(`interface ${p.name}`);
    if (isSwitch) {
      lines.push(...switchLines(p, vlanIds));
      const bundle = device.bundles?.find((b) => b.ports.includes(p.name));
      if (bundle) lines.push(` channel-group ${bundle.id} mode active`);
    } else {
      if (p.mode !== "routed" || p.portfast)
        throw new Error("Ce profil routeur requiert des interfaces routées.");
      if (p.subinterfaces?.length && (p.address || p.dhcp))
        throw new Error(
          `${p.name} : retirez l’adresse IPv4 physique pour utiliser des sous-interfaces.`,
        );
      lines.push(...routerLines(device, p));
    }
    lines.push(p.enabled ? " no shutdown" : " shutdown", " exit");
    const tags = new Set<number>();
    for (const sub of p.subinterfaces ?? []) {
      if (!validVlan(sub.vlan) || tags.has(sub.vlan))
        throw new Error("VLAN de sous-interface invalide ou dupliqué.");
      tags.add(sub.vlan);
      validateHost(sub.address, sub.prefix);
      lines.push(
        `interface ${p.name}.${sub.vlan}`,
        ` encapsulation dot1Q ${sub.vlan}`,
        ` ip address ${sub.address} ${subnetMask(sub.prefix)}`,
        sub.enabled ? " no shutdown" : " shutdown",
        " exit",
      );
    }
  }
  for (const route of device.routes ?? []) {
    validateNetwork(route.network, route.prefix);
    ipv4ToNumber(route.nextHop);
    validateRouteDistance(route.distance);
    if (route.vrf && !device.ports.some(port => port.enabled && port.vrf === route.vrf && port.address && contains(port, route.nextHop)))
      throw new Error("VRF Lite : le prochain saut doit être directement joignable dans la VRF.");
    if (vrfs.length && !route.vrf && device.ports.some(port => port.vrf && port.address && contains(port, route.nextHop)))
      throw new Error("Une route globale ne peut pas utiliser un prochain saut dans une VRF.");
    lines.push(
      `ip route ${route.vrf ? `vrf ${route.vrf} ` : ""}${route.network} ${subnetMask(route.prefix)} ${route.nextHop}${route.distance !== undefined ? ` ${route.distance}` : ""}`,
    );
  }
  for (const route of device.ipv6Routes ?? []) {
    validateRouteDistance(route.distance);
    const destination = parseIpv6Cidr(route.destination);
    const next = parseIpv6(route.nextHop);
    if (destination.network !== destination.address || next === 0n || (next >> 120n) === 255n || (next >> 118n) === 0x3fan)
      throw new Error("Route IPv6 : préfixe aligné et prochain saut unicast global requis.");
    const reachable = device.ports.some(port => {
      if (!port.enabled || !port.ipv6) return false;
      const subnet = parseIpv6Cidr(port.ipv6);
      return next >= subnet.network && next <= subnet.last && next !== subnet.address;
    });
    if (!reachable) throw new Error("Route IPv6 : le prochain saut doit être directement joignable sur une interface IPv6 active.");
    lines.push(`ipv6 route ${formatIpv6(destination.network)}/${destination.prefix} ${formatIpv6(next)}${route.distance !== undefined ? ` ${route.distance}` : ""}`);
  }
  validateDhcp(device);
  for (const pool of device.dhcpPools ?? []) {
    const first = ipv4ToNumber(pool.first),
      last = ipv4ToNumber(pool.last),
      network = ipv4ToNumber(pool.address),
      end = network + 2 ** (32 - pool.prefix) - 1;
    const addExcluded = (a: number, b: number) => {
      if (a <= b)
        lines.push(
          `ip dhcp excluded-address ${numberToIpv4(a)} ${numberToIpv4(b)}`,
        );
    };
    addExcluded(network + 1, first - 1);
    addExcluded(last + 1, end - 1);
    if (
      !device.ports.some(
        (p) =>
          p.enabled &&
          ((p.address === pool.gateway && contains(pool, p.address)) ||
            p.subinterfaces?.some(
              (s) => s.enabled && s.address === pool.gateway,
            )),
      )
    )
      throw new Error(
        `Pool ${pool.name} : configurez la passerelle sur une interface active.`,
      );
    lines.push(
      `ip dhcp pool ${pool.name}`,
      ` network ${pool.address} ${subnetMask(pool.prefix)}`,
      ` default-router ${pool.gateway}`,
      ...(pool.dns ? [` dns-server ${pool.dns}`] : []),
      " exit",
    );
  }
  if (device.nat) {
    const { network, prefix, outside } = device.nat;
    validateNetwork(network, prefix);
    if (
      !device.ports.some(
        (p) => p.name === outside && p.natRole === "outside",
      ) ||
      !device.ports.some((p) => p.natRole === "inside")
    )
      throw new Error("Configurez les interfaces NAT inside et outside.");
    lines.push(
      "ip access-list standard NS_NAT",
      ` permit ${network} ${wildcard(prefix)}`,
      " exit",
      `ip nat inside source list NS_NAT interface ${outside} overload`,
    );
  }
  lines.push("end");
  return {
    filename: `${device.hostname}.txt`,
    text: lines.join("\n") + "\n",
    instructions: guidance.join("\n\n"),
  };
}
export const ciscoAdapter: VendorAdapter = {
  id: "cisco",
  name: "Cisco IOS / IOS XE",
  deviceKinds: ["switch", "router", "pc"],
  profiles: hardwareProfiles,
  createDevice,
  generate,
};
