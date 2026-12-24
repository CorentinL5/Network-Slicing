import {
  ipv4ToNumber,
  numberToIpv4,
  subnetMask,
  type Device,
  type DeviceKind,
  type Port,
  type VendorAdapter,
} from "../network/model.ts";
import {
  validateHost,
  validateNetwork,
  validateIpv6,
  validIdentifier,
  validateDhcp,
  wildcard,
  contains,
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
  return [
    " switchport mode trunk",
    ` switchport trunk allowed vlan ${[...new Set(allowed)].join(",")}`,
  ];
}
function routerLines(device: Device, p: Port) {
  const lines: string[] = [];
  if (p.address) {
    validateHost(p.address, p.prefix);
    lines.push(` ip address ${p.address} ${subnetMask(p.prefix)}`);
  }
  if (p.ipv6) {
    validateIpv6(p.ipv6);
    lines.push(` ipv6 address ${p.ipv6}`);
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
  if (device.kind !== "switch" && device.kind !== "router")
    throw new Error("Ce profil ne génère pas de configuration Cisco IOS.");
  if (!/^[a-zA-Z][a-zA-Z0-9-]{0,62}$/.test(device.hostname))
    throw new Error("Nom d’équipement invalide.");
  const lines = ["enable", "configure terminal", `hostname ${device.hostname}`];
  const vlanIds = new Set([1]);
  const isSwitch = device.kind === "switch";
  if (isSwitch) {
    if (
      device.routes?.length ||
      device.dhcpPools?.length ||
      device.ospf ||
      device.acls?.length ||
      device.nat ||
      device.ports.some(
        (p) =>
          p.address ||
          p.ipv6 ||
          p.subinterfaces?.length ||
          p.dhcp ||
          p.aclIn ||
          p.natRole ||
          p.ospfArea !== undefined,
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
    if (device.stp || device.bundles?.length)
      throw new Error(
        "Le profil routeur ne prend pas en charge STP ou EtherChannel.",
      );
    if (device.ports.some((p) => p.ipv6)) lines.push("ipv6 unicast-routing");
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
          !["ip", "icmp"].includes(rule.protocol)
        )
          throw new Error("Règle ACL invalide.");
        validateNetwork(rule.source.address, rule.source.prefix);
        validateNetwork(rule.destination.address, rule.destination.prefix);
        lines.push(
          ` ${rule.action} ${rule.protocol} ${rule.source.address} ${wildcard(rule.source.prefix)} ${rule.destination.address} ${wildcard(rule.destination.prefix)}`,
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
      !/^GigabitEthernet\d+(?:\/\d+){1,2}$/.test(p.name) ||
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
    lines.push(
      `ip route ${route.network} ${subnetMask(route.prefix)} ${route.nextHop}`,
    );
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
  lines.push("end", "copy running-config startup-config");
  return {
    filename: `${device.hostname}.txt`,
    text: lines.join("\n") + "\n",
    instructions:
      "Vérifiez le modèle et la version IOS XE puis exécutez les commandes en laboratoire via la console. Confirmez la copie de la configuration lorsque demandé. Vérifiez show running-config et show interfaces.",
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
