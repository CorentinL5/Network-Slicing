import {
  ipv4ToNumber,
  subnetMask,
  type Device,
  type VendorAdapter,
} from "../network/model.ts";
import { hasValidGenericPorts } from "../network/portLayouts.ts";
import {
  contains,
  networkOf,
  validateDhcp,
  validateHost,
  validateNetwork,
  validIdentifier,
} from "../network/validation.ts";

const services = new Set([
  "ALL",
  "HTTP",
  "HTTPS",
  "DNS",
  "SSH",
  "PING",
  "NTP",
  "SMTP",
  "RDP",
]);
function requireName(name: string) {
  if (!validIdentifier(name))
    throw new Error(`Nom FortiGate invalide : ${name}`);
  return `"${name}"`;
}
function ip(value: string) {
  ipv4ToNumber(value);
  if (value.split(".").some((part) => String(Number(part)) !== part))
    throw new Error(`IPv4 non canonique : ${value}`);
  return value;
}
function unique(values: string[], label: string) {
  if (new Set(values).size !== values.length)
    throw new Error(`${label} en double.`);
}

export const fortigateAdapter: VendorAdapter = {
  id: "fortinet",
  name: "Fortinet FortiGate / FortiOS 7.4",
  deviceKinds: ["firewall"],
  createDevice(kind, hostname) {
    if (kind !== "firewall")
      throw new Error("Ce profil prend en charge les FortiGate.");
    return {
      vendor: "fortinet",
      kind,
      hostname,
      model: "FortiGate générique (4 ports)",
      vlans: [],
      ports: Array.from({ length: 4 }, (_, i) => ({
        name: `port${i + 1}`,
        mode: "routed",
        vlan: 1,
        allowedVlans: "",
        address: "",
        prefix: 24,
        enabled: false,
      })),
    };
  },
  generate(device: Device) {
    if (device.vendor !== "fortinet" || device.kind !== "firewall")
      throw new Error("Profil FortiGate invalide.");
    requireName(device.hostname);
    if (!hasValidGenericPorts(device))
      throw new Error("Interfaces FortiGate incompatibles avec le profil générique.");
    if (device.firmware && !/^7\.4(?:\.\d+)?$/.test(device.firmware))
      throw new Error("Ce générateur cible FortiOS 7.4.");
    if (
      device.vlans.length ||
      device.ssids?.length ||
      device.bgp ||
      device.vrrp?.length ||
      device.acls?.length ||
      device.nat ||
      device.stp ||
      device.bundles?.length ||
      device.services?.os ||
      device.services?.dhcp ||
      device.services?.dns ||
      device.services?.ad ||
      device.services?.radius
    )
      throw new Error(
        "Option non prise en charge par ce profil FortiGate. Retirez-la avant la génération.",
      );
    unique(
      device.ports.map((p) => p.name),
      "Interfaces",
    );
    const portNames = new Set(device.ports.map((p) => p.name));
    const portRef = (name: string) => {
      if (!portNames.has(name)) throw new Error(`Interface inconnue : ${name}`);
      return requireName(name);
    };
    const lines = [
      "# FortiOS 7.4 : vérifier sur un équipement de test avant application.",
      "config system global",
      ` set hostname ${device.hostname}`,
      "end",
      "config system interface",
    ];
    for (const p of device.ports) {
      if (
        p.mode !== "routed" ||
        p.subinterfaces?.length ||
        p.ipv6 ||
        p.gateway ||
        p.aclIn ||
        p.natRole ||
        p.portfast ||
        p.dhcp
      )
        throw new Error(`Option non prise en charge sur ${p.name}.`);
      if (p.zone && !["lan", "wan", "dmz", "management"].includes(p.zone))
        throw new Error("Zone invalide.");
      lines.push(
        ` edit ${p.name}`,
        `  set status ${p.enabled ? "up" : "down"}`,
      );
      if (p.address) {
        validateHost(ip(p.address), p.prefix);
        lines.push(
          "  set mode static",
          `  set ip ${p.address} ${subnetMask(p.prefix)}`,
        );
      }
      if (p.dhcpRelay) {
        if (!p.address)
          throw new Error(`Adresse requise pour le relais ${p.name}.`);
        lines.push(
          "  set dhcp-relay-service enable",
          `  set dhcp-relay-ip ${ip(p.dhcpRelay)}`,
        );
      }
      const relay =
        device.firewall?.relays.filter((r) => r.interface === p.name) ?? [];
      if (relay.length) {
        if (p.dhcpRelay || relay.length !== 1 || !p.address)
          throw new Error(`Relais DHCP invalide sur ${p.name}.`);
        lines.push(
          "  set dhcp-relay-service enable",
          `  set dhcp-relay-ip ${ip(relay[0].server)}`,
        );
      }
      lines.push(" next");
    }
    for (const r of device.firewall?.relays ?? []) portRef(r.interface);
    lines.push("end");
    const connected = (address: string) =>
      device.ports.filter(
        (p) => p.enabled && p.address && contains(p, address),
      );
    if (device.routes?.length) {
      lines.push("config router static");
      device.routes.forEach((r, i) => {
        validateNetwork(ip(r.network), r.prefix);
        ip(r.nextHop);
        const ports = connected(r.nextHop);
        if (ports.length !== 1)
          throw new Error(
            `Interface de route ambiguë ou absente : ${r.nextHop}`,
          );
        lines.push(
          ` edit ${i + 1}`,
          `  set dst ${r.network} ${subnetMask(r.prefix)}`,
          `  set gateway ${r.nextHop}`,
          `  set device ${portRef(ports[0].name)}`,
          " next",
        );
      });
      lines.push("end");
    }
    validateDhcp(device);
    if (device.dhcpPools?.length) {
      lines.push("config system dhcp server");
      device.dhcpPools.forEach((pool, i) => {
        const ports = connected(pool.gateway).filter(
          (p) => p.address === pool.gateway && p.prefix === pool.prefix,
        );
        if (
          ports.length !== 1 ||
          ports[0].dhcpRelay ||
          device.firewall?.relays.some((r) => r.interface === ports[0].name)
        )
          throw new Error(
            `Interface DHCP absente ou relais actif : ${pool.name}`,
          );
        lines.push(
          ` edit ${i + 1}`,
          `  set interface ${portRef(ports[0].name)}`,
          `  set default-gateway ${ip(pool.gateway)}`,
          `  set netmask ${subnetMask(pool.prefix)}`,
        );
        if (pool.dns)
          lines.push(
            "  set dns-service specify",
            `  set dns-server1 ${ip(pool.dns)}`,
          );
        else lines.push("  set dns-service default");
        lines.push(
          "  config ip-range",
          "   edit 1",
          `    set start-ip ${ip(pool.first)}`,
          `    set end-ip ${ip(pool.last)}`,
          "   next",
          "  end",
          " next",
        );
      });
      lines.push("end");
    }
    if (device.ospf) {
      if (device.ospf.process !== 1)
        throw new Error(
          "FortiOS utilise un seul processus OSPF dans ce profil.",
        );
      validateHost(ip(device.ospf.routerId), 32);
      const ports = device.ports.filter((p) => p.ospfArea !== undefined);
      if (!ports.length)
        throw new Error("Définissez une zone OSPF sur une interface.");
      const areas = [...new Set(ports.map((p) => p.ospfArea!))];
      const areaIp = (a: number) => {
        if (!Number.isInteger(a) || a < 0 || a > 4294967295)
          throw new Error("Zone OSPF invalide.");
        return [24, 16, 8, 0].map((s) => (a >>> s) & 255).join(".");
      };
      lines.push(
        "config router ospf",
        ` set router-id ${device.ospf.routerId}`,
        " config area",
      );
      for (const area of areas) lines.push(`  edit ${areaIp(area)}`, "  next");
      lines.push(" end", " config network");
      ports.forEach((p, i) => {
        if (!p.address || !p.enabled)
          throw new Error(`Interface OSPF inactive : ${p.name}`);
        const network = [24, 16, 8, 0]
          .map((s) => (networkOf(p.address, p.prefix) >>> s) & 255)
          .join(".");
        lines.push(
          `  edit ${i + 1}`,
          `   set prefix ${network} ${subnetMask(p.prefix)}`,
          `   set area ${areaIp(p.ospfArea!)}`,
          "  next",
        );
      });
      lines.push(" end", "end");
    } else if (device.ports.some((p) => p.ospfArea !== undefined))
      throw new Error("Processus OSPF manquant.");
    const fw = device.firewall;
    if (fw) {
      unique(
        [...fw.objects.map((o) => o.name), ...fw.vips.map((v) => v.name)],
        "Objets et VIP",
      );
      unique(
        fw.policies.map((p) => p.name),
        "Règles",
      );
      unique(
        fw.vpn.map((v) => v.name),
        "VPN",
      );
      const objects = new Set([
        "all",
        ...fw.objects.map((o) => o.name),
        ...fw.vips.map((v) => v.name),
      ]);
      if (fw.objects.length) {
        lines.push("config firewall address");
        for (const o of fw.objects) {
          validateNetwork(ip(o.address), o.prefix);
          lines.push(
            ` edit ${requireName(o.name)}`,
            `  set subnet ${o.address} ${subnetMask(o.prefix)}`,
            " next",
          );
        }
        lines.push("end");
      }
      if (fw.vips.length) {
        lines.push("config firewall vip");
        for (const v of fw.vips) {
          if (
            ![v.externalPort, v.mappedPort].every(
              (n) => Number.isInteger(n) && n >= 1 && n <= 65535,
            ) ||
            !["tcp", "udp"].includes(v.protocol)
          )
            throw new Error("Port VIP invalide.");
          lines.push(
            ` edit ${requireName(v.name)}`,
            `  set extintf ${portRef(v.interface)}`,
            `  set extip ${ip(v.externalIp)}`,
            `  set mappedip ${ip(v.mappedIp)}`,
            "  set portforward enable",
            `  set protocol ${v.protocol}`,
            `  set extport ${v.externalPort}`,
            `  set mappedport ${v.mappedPort}`,
            " next",
          );
        }
        lines.push("end");
      }
      if (fw.policies.length) {
        if (fw.policies.length > 999)
          throw new Error(
            "Trop de règles pour la plage d’identifiants réservée.",
          );
        lines.push("config firewall policy");
        fw.policies.forEach((p, i) => {
          if (
            !objects.has(p.source) ||
            !objects.has(p.destination) ||
            !p.services.length ||
            p.services.some((s) => !services.has(s)) ||
            !["accept", "deny"].includes(p.action) ||
            (p.action === "deny" && p.nat)
          )
            throw new Error(`Règle invalide : ${p.name}`);
          if (fw.vips.some((v) => v.name === p.source))
            throw new Error("Un VIP ne peut pas être une source.");
          lines.push(
            ` edit ${1000 + i}`,
            `  set name ${requireName(p.name)}`,
            `  set srcintf ${portRef(p.from)}`,
            `  set dstintf ${portRef(p.to)}`,
            `  set srcaddr ${p.source === "all" ? '"all"' : requireName(p.source)}`,
            `  set dstaddr ${p.destination === "all" ? '"all"' : requireName(p.destination)}`,
            `  set action ${p.action}`,
            "  set schedule always",
            `  set service ${p.services.map((s) => `"${s}"`).join(" ")}`,
          );
          if (p.action === "accept")
            lines.push(`  set nat ${p.nat ? "enable" : "disable"}`);
          lines.push(" next");
        });
        // Explicit terminal denies for each active physical interface pair.
        let denyId = 2000;
        for (const from of device.ports.filter((p) => p.enabled)) {
          for (const to of device.ports.filter(
            (p) => p.enabled && p.name !== from.name,
          )) {
            lines.push(
              ` edit ${denyId++}`,
              `  set name "DefaultDeny_${from.name}_${to.name}"`,
              `  set srcintf ${portRef(from.name)}`,
              `  set dstintf ${portRef(to.name)}`,
              '  set srcaddr "all"',
              '  set dstaddr "all"',
              "  set action deny",
              "  set schedule always",
              '  set service "ALL"',
              " next",
            );
          }
        }
        lines.push("end");
      }
      if (fw.vpn.length) {
        lines.push(
          "# VPN : créer les tunnels IPsec dans le GUI avant les règles et routes correspondantes.",
        );
        lines.push(
          "# Utiliser une clé partagée saisie localement et des paramètres IKE compatibles avec le pair.",
        );
        lines.push(
          "# Ajouter les routes et règles du tunnel après sa création.",
        );
        for (const v of fw.vpn) {
          requireName(v.name);
          portRef(v.interface);
          ip(v.remoteGateway);
          validateNetwork(ip(v.localNetwork), v.localPrefix);
          validateNetwork(ip(v.remoteNetwork), v.remotePrefix);
          lines.push(
            `# VPN ${v.name} : interface ${v.interface}, pair ${v.remoteGateway}, local ${v.localNetwork}/${v.localPrefix}, distant ${v.remoteNetwork}/${v.remotePrefix}.`,
          );
        }
      }
    }
    if (device.services?.ntp) {
      const servers = device.services.ntp.servers;
      if (!servers.length || servers.length > 3)
        throw new Error("Indiquez de 1 à 3 serveurs NTP IPv4.");
      unique(servers, "Serveurs NTP");
      lines.push("config system ntp", " set type custom", " config ntpserver");
      servers.forEach((server, i) =>
        lines.push(`  edit ${i + 1}`, `   set server ${ip(server)}`, "  next"),
      );
      lines.push(" end", " set ntpsync enable", "end");
    }
    if (device.services?.syslog) {
      lines.push(
        "config log syslogd setting",
        ` set server ${ip(device.services.syslog.destination)}`,
        " set status enable",
        "end",
      );
    }
    let instructions =
      "FortiOS 7.4. Utilisez une configuration de test sauvegardée. Les zones sont des étiquettes de conception : les règles utilisent les interfaces physiques. Les règles suivent l’ordre indiqué. Vérifiez les ID et l’ordre des règles sur un équipement existant. Les règles de refus finales couvrent les paires de ports actifs. Pour chaque VPN, créez un tunnel IPsec site à site dans le GUI avec les réseaux indiqués, une clé partagée saisie localement et des paramètres IKE compatibles avec le pair. Ajoutez les routes et règles du tunnel après sa création. Documentation : https://docs.fortinet.com/document/fortigate/7.4.0/cli-reference/59620/config-system-dhcp-server";
    for (const vpn of device.firewall?.vpn ?? [])
      instructions += `\n\nVPN ${vpn.name} — étapes guidées :\n1. Dans VPN > IPsec Wizard, choisissez un tunnel site-à-site ou Custom selon la version.\n2. Affectez l’interface ${vpn.interface} et la passerelle distante ${vpn.remoteGateway}. Utilisez l’adresse réelle fournie par le site distant.\n3. Choisissez des paramètres IKEv2 compatibles, des algorithmes de chiffrement modernes et un secret partagé fort saisi localement sur les deux équipements.\n4. Définissez les sélecteurs Phase 2 locaux ${vpn.localNetwork}/${vpn.localPrefix} et distants ${vpn.remoteNetwork}/${vpn.remotePrefix}; inversez-les sur le pair.\n5. Ajoutez une route pour le réseau distant via l’interface IPsec et des politiques dans les deux sens limitées aux services nécessaires, sans NAT entre sites.\n6. Vérifiez get vpn ipsec tunnel summary et la connectivité autorisée entre les sites. Ne modifiez pas les règles existantes sans sauvegarde. Documentation : https://docs.fortinet.com/document/fortigate/7.4.11/administration-guide/806643/vpn-security-policies`;
    if (device.services?.snmp) {
      const { manager, username } = device.services.snmp;
      ip(manager);
      requireName(username);
      lines.push(
        `# SNMPv3 : configurer manuellement l’utilisateur ${username} pour le gestionnaire ${manager}.`,
      );
      lines.push(
        "# System > SNMP : activer SNMP, choisir auth-priv et saisir les deux secrets localement.",
      );
      lines.push(
        "# Limiter les requêtes et notifications au gestionnaire indiqué.",
      );
      lines.push(
        "# Autoriser SNMP sur l’interface de gestion en conservant ses accès existants.",
      );
      instructions += ` SNMPv3 : dans System > SNMP, activez SNMP et créez l’utilisateur ${username} avec le niveau auth-priv. Saisissez séparément les secrets d’authentification et de confidentialité. Limitez les requêtes et notifications au gestionnaire ${manager}. Sur l’interface de gestion, autorisez SNMP sans retirer les accès existants. Documentation : https://docs.fortinet.com/document/fortigate/7.4.0/cli-reference/55620/config-system-snmp-user`;
    }
    return {
      filename: `${device.hostname}.conf`,
      text: lines.join("\n") + "\n",
      instructions,
    };
  },
};
