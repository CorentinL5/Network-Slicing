import type { Device } from "./model.ts";
export function verificationCommands(device: Device): string[] {
  if (device.vendor === "generic-unmanaged" && device.kind === "switch")
    return [
      "Vérifier l’alimentation et les voyants de liaison.",
      "Comparer les câbles au plan de câblage. Éviter les boucles.",
      "Tester la connectivité autorisée entre les équipements raccordés.",
    ];
  const common = [
    "Vérifier le câblage, les adresses et la passerelle.",
    "Tester la connectivité vers les seules destinations autorisées.",
  ];
  if (device.kind === "pc")
    return [...common, "Windows : ipconfig /all ; Linux : ip address show et ip route.", "Comparer les paramètres IPv4 et tester l’accès aux services prévus."];
  if (device.vendor === "cisco")
    return [
      ...common,
      "show running-config",
      "show ip interface brief",
      ...(device.kind === "switch"
        ? [
            "show vlan brief",
            "show interfaces trunk",
            "show spanning-tree",
            "show etherchannel summary",
          ]
        : [
            "show ip route",
            ...(device.ports.some(port => port.ipv6) || device.ipv6Routes?.length ? ["show ipv6 interface brief", "show ipv6 route"] : []),
            ...(device.ports.some(port => port.ipv6Advertisement && port.ipv6Advertisement.mode !== "slaac") ? ["show ipv6 dhcp pool", "show ipv6 dhcp binding"] : []),
            ...(device.ospf ? ["show ip ospf neighbor"] : []),
            ...(device.bgp ? ["show ip bgp summary"] : []),
            ...(device.ports.some(port => port.vrf) ? ["show vrf", ...Array.from(new Set(device.ports.flatMap(port => port.vrf && /^[a-zA-Z][a-zA-Z0-9_-]{0,62}$/.test(port.vrf) ? [port.vrf] : []))).map(vrf => `show ip route vrf ${vrf}`)] : []),
            ...(device.ports.some(port => port.ipv6Advertisement) ? ["show ipv6 interface"] : []),
            ...(device.vrrp?.length ? ["show vrrp detail"] : []),
            ...(device.dhcpPools?.length ? ["show ip dhcp binding"] : []),
            ...(device.acls?.length ? ["show access-lists"] : []),
            ...(device.nat ? ["show ip nat translations"] : []),
          ]),
      ...(device.services?.snmp ? ["show snmp user"] : []),
    ];
  if (device.vendor === "fortinet")
    return [
      ...common,
      "get system status",
      "show system interface",
      "get router info routing-table all",
      "show firewall policy",
      "show firewall vip",
      "execute dhcp lease-list",
      ...(device.firewall?.vpn.length ? ["get vpn ipsec tunnel summary"] : []),
      ...(device.firewall?.sdwan ? ["diagnose sys sdwan health-check", "diagnose sys sdwan member"] : []),
    ];
  if (device.vendor === "servers")
    return device.services?.os?.startsWith("windows")
      ? [
          ...common,
          "Get-NetIPConfiguration",
          "Get-WindowsFeature DHCP,DNS,AD-Domain-Services,NPAS",
          ...(device.services.dhcp
            ? [
                "Get-DhcpServerv4Scope",
                "Get-DhcpServerv4Lease -ScopeId <adresse du réseau>",
              ]
            : []),
          ...(device.services.dns
            ? ["Get-DnsServerZone", "Resolve-DnsName <nom DNS>"]
            : []),
          ...(device.services.ad ? ["Get-ADDomain", "dcdiag"] : []),
          ...(device.services.radius
            ? [
                "Consulter les événements Network Policy and Access Services dans l’observateur.",
              ]
            : []),
        ]
      : [
          ...common,
          "ip address show",
          "ip route",
          "systemctl --failed",
          ...(device.services?.dns ? ["named-checkconf"] : []),
          ...(device.services?.radius ? ["freeradius -XC"] : []),
          ...(device.services?.ntp ? ["chronyc tracking"] : []),
          ...(device.kind === "nas" ? ["testparm"] : []),
        ];
  if (device.vendor === "unifi" || device.vendor === "omada")
    return [
      ...common,
      "Dans le contrôleur, vérifier le statut de connexion, la version, les VLAN, les profils de port, les SSID et la connexion d’un terminal autorisé.",
    ];
  if (device.vendor === "mikrotik")
    return [
      ...common,
      "/system resource print",
      "/ip address print",
      "/ip route print",
      ...(device.ports.some(port => port.subinterfaces?.length) ? ["/interface vlan print"] : []),
      ...(device.dhcpPools?.length ? ["/ip dhcp-server print", "/ip dhcp-server lease print"] : []),
    ];
  if (device.vendor === "aruba")
    return [...common, "show version", "show vlan", "show interface brief"];
  if (device.vendor === "juniper")
    return [...common, "show version", "show vlans", "show interfaces terse"];
  if (device.vendor === "alcatel")
    return [...common, "show microcode", "show vlan", "show interfaces status"];
  return common;
}
