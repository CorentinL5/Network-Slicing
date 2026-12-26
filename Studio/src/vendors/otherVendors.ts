import {
  ipv4ToNumber,
  numberToIpv4,
  subnetMask,
  type Device,
  type DeviceKind,
  type Port,
  type VendorAdapter,
} from "../network/model.ts";
import { validateHost, validateNetwork, validateRouteDistance, ensureAdvancedSupport, validateDhcp, contains, networkOf } from "../network/validation.ts";
import { hasValidGenericPorts } from "../network/portLayouts.ts";

function makePort(name: string, mode: Port["mode"]): Port {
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

function validateDevice(device: Device, vendor: string, kind: DeviceKind) {
  ensureAdvancedSupport(device);
  if (device.vendor !== vendor || device.kind !== kind)
    throw new Error("Profil d’équipement incompatible.");
  if (device.firmware && ((vendor === "aruba" && !/^10\.13(?:\.\d+)*$/.test(device.firmware)) || (vendor === "alcatel" && !/^8(?:\.\d+)*$/.test(device.firmware))))
    throw new Error("Version hors du profil ciblé : Aruba AOS-CX 10.13 ou OmniSwitch AOS 8.");
  if (!/^[a-zA-Z][a-zA-Z0-9-]{0,62}$/.test(device.hostname))
    throw new Error("Nom d’équipement invalide.");
  if (
    (device.routes?.length && vendor !== "mikrotik") ||
    (device.dhcpPools?.length && vendor !== "mikrotik") ||
    device.ospf ||
    device.acls?.length ||
    device.nat ||
    device.stp ||
    device.bundles?.length ||
    device.ports.some(
      (port) =>
        port.gateway ||
        port.dhcp ||
        port.ipv6 ||
        (port.subinterfaces?.length && vendor !== "mikrotik") ||
        port.ospfArea !== undefined ||
        port.natRole ||
        port.aclIn ||
        port.portfast,
    )
  ) {
    throw new Error(
      "Ce profil ne prend pas encore en charge les fonctions réseau avancées.",
    );
  }
  const ids = new Set([1]);
  const names = new Set(["default"]);
  for (const vlan of device.vlans) {
    if (
      !Number.isInteger(vlan.id) ||
      vlan.id < 2 ||
      vlan.id > 4094 ||
      ids.has(vlan.id) ||
      !/^[a-zA-Z][a-zA-Z0-9_-]{0,31}$/.test(vlan.name) ||
      names.has(vlan.name.toLowerCase())
    ) {
      throw new Error(`VLAN invalide ou dupliqué : ${vlan.id}`);
    }
    ids.add(vlan.id);
    names.add(vlan.name.toLowerCase());
  }
  return ids;
}

function trunkVlans(port: Port, ids: Set<number>): number[] {
  const values = port.allowedVlans.split(",").map((value) => value.trim());
  if (values.some((value) => !/^\d+$/.test(value) || !ids.has(Number(value)))) {
    throw new Error(`${port.name} : liste de VLAN invalide.`);
  }
  return [...new Set(values.map(Number))];
}

function switchAdapter(
  id: string,
  name: string,
  portNames: string[],
  render: (device: Device, ids: Set<number>) => string[],
  extension = "txt",
): VendorAdapter {
  return {
    id,
    name,
    deviceKinds: ["switch"],
    createDevice(kind, hostname) {
      if (kind !== "switch")
        throw new Error("Ce profil prend en charge les switches L2.");
      return {
        vendor: id,
        kind,
        hostname,
        vlans: [],
        ports: portNames.map((name) => makePort(name, "access")),
      };
    },
    generate(device) {
      const ids = validateDevice(device, id, "switch");
      if (!hasValidGenericPorts(device)) {
        throw new Error(
          "Les interfaces ne correspondent pas au profil du switch.",
        );
      }
      for (const port of device.ports) {
        if (port.mode === "access" && !ids.has(port.vlan))
          throw new Error(`${port.name} : VLAN ${port.vlan} absent.`);
        if (port.mode === "trunk") trunkVlans(port, ids);
        if (port.mode !== "access" && port.mode !== "trunk")
          throw new Error(`${port.name} : mode de port invalide.`);
      }
      return {
        filename: `${device.hostname}.${extension}`,
        text: render(device, ids).join("\n") + "\n",
      };
    },
  };
}

const cxPorts = Array.from({ length: 8 }, (_, i) => `1/1/${i + 1}`);

// These profiles target a clean Layer 2 switch. Commands are not a migration
// from an arbitrary existing interface configuration.
// Huawei VRP: info.support.huawei.com, S series port link-type/default VLAN.
// H3C Comware: S5130S-HI/S5110V2/S3100V3-EI command reference, VLAN commands.
function vrpComwareSwitch(id: "huawei" | "h3c", name: string, slot: string) {
  return switchAdapter(
    id,
    name,
    Array.from({ length: 8 }, (_, i) => `GigabitEthernet${slot}/${i + 1}`),
    (device, ids) => {
      const lines = ["system-view", `sysname ${device.hostname}`];
      for (const vlan of device.vlans)
        lines.push(`vlan ${vlan.id}`, ` name ${vlan.name}`, " quit");
      for (const port of device.ports) {
        if (port.address)
          throw new Error(`${port.name} : adresse IP non prise en charge sur ce port L2.`);
        lines.push(`interface ${port.name}`, ` port link-type ${port.mode}`);
        if (port.mode === "access") {
          if (id === "h3c")
            lines.push(port.vlan === 1 ? " undo port access vlan" : ` port access vlan ${port.vlan}`);
          else lines.push(` port default vlan ${port.vlan}`);
        } else {
          const members = trunkVlans(port, ids);
          const command = id === "h3c" ? "port trunk permit vlan" : "port trunk allow-pass vlan";
          for (const vlan of members.filter((vlan) => vlan !== 1))
            lines.push(` ${command} ${vlan}`);
          if (!members.includes(1)) lines.push(` undo ${command} 1`);
        }
        lines.push(port.enabled ? " undo shutdown" : " shutdown", " quit");
      }
      return [...lines, "return"];
    },
  );
}

export const huaweiAdapter = vrpComwareSwitch("huawei", "Huawei VRP", "0/0");
export const h3cAdapter = vrpComwareSwitch("h3c", "H3C Comware", "1/0");

export const arubaAdapter = switchAdapter(
  "aruba",
  "Aruba AOS-CX",
  cxPorts,
  (device, ids) => {
    const lines = ["configure terminal", `hostname ${device.hostname}`];
    for (const vlan of device.vlans)
      lines.push(`vlan ${vlan.id}`, ` name ${vlan.name}`, " exit");
    for (const port of device.ports) {
      lines.push(`interface ${port.name}`, " no routing");
      if (port.mode === "access") lines.push(` vlan access ${port.vlan}`);
      else {
        const members = trunkVlans(port, ids);
        const native = port.nativeVlan ?? 1;
        if (!members.includes(native)) throw new Error(`${port.name} : le VLAN natif doit être autorisé.`);
        lines.push(` vlan trunk native ${native}`, ` vlan trunk allowed ${members.join(",")}`);
      }
      lines.push(port.enabled ? " no shutdown" : " shutdown", " exit");
    }
    return [...lines, "end", "write memory"];
  },
);

const junosPorts = Array.from({ length: 8 }, (_, i) => `ge-0/0/${i}`);
export const juniperAdapter = switchAdapter(
  "juniper",
  "Juniper Junos EX (ELS)",
  junosPorts,
  (device, ids) => {
    const lines = ["configure", `set system host-name ${device.hostname}`];
    const vlanName = (id: number) =>
      id === 1 ? "default" : device.vlans.find((vlan) => vlan.id === id)!.name;
    for (const vlan of device.vlans)
      lines.push(`set vlans ${vlan.name} vlan-id ${vlan.id}`);
    for (const port of device.ports) {
      const base = `set interfaces ${port.name} unit 0 family ethernet-switching`;
      const members =
        port.mode === "access" ? [port.vlan] : trunkVlans(port, ids);
      lines.push(`${base} interface-mode ${port.mode}`);
      for (const id of members)
        lines.push(`${base} vlan members ${vlanName(id)}`);
      if (!port.enabled) lines.push(`set interfaces ${port.name} disable`);
    }
    return [...lines, "commit check", "commit", "exit"];
  },
);

export const alcatelAdapter = switchAdapter(
  "alcatel",
  "Alcatel-Lucent OmniSwitch AOS 8",
  cxPorts,
  (device, ids) => {
    const lines = [`system name ${device.hostname}`];
    for (const vlan of device.vlans)
      lines.push(`vlan ${vlan.id} name ${vlan.name}`);
    for (const port of device.ports) {
      if (port.mode === "access")
        lines.push(`vlan ${port.vlan} members port ${port.name} untagged`);
      else {
        const members = trunkVlans(port, ids);
        const native = port.nativeVlan ?? 1;
        if (!members.includes(native)) throw new Error(`${port.name} : le VLAN natif doit être autorisé.`);
        lines.push(`vlan ${native} members port ${port.name} untagged`);
        for (const id of members.filter(id => id !== native)) {
          lines.push(`vlan ${id} members port ${port.name} tagged`);
        }
      }
      lines.push(
        `interfaces port ${port.name} admin-state ${port.enabled ? "enable" : "disable"}`,
      );
    }
    return [...lines, "write memory"];
  },
);

function controllerAdapter(
  id: string,
  name: string,
  platform: string,
  steps: string[],
): VendorAdapter {
  const base = switchAdapter(
    id,
    name,
    Array.from({ length: 8 }, (_, i) => `Port${i + 1}`),
    (device, ids) => {
      const lines = [
        `# ${platform} — ${device.hostname}`,
        "",
        "Réglages à appliquer dans le contrôleur.",
        "",
        "## Réseaux",
        "",
        "VLAN 1 : réseau par défaut.",
      ];
      for (const vlan of device.vlans)
        lines.push(
          `- Créer le réseau ${vlan.name} avec le VLAN ID ${vlan.id}.`,
        );
      lines.push("", "## Ports", "", ...steps, "");
      for (const port of device.ports) {
        const native = port.nativeVlan ?? 1;
        if (port.mode === "trunk" && !trunkVlans(port, ids).includes(native)) {
          throw new Error(`${port.name} : le VLAN natif doit être autorisé.`);
        }
        const vlan =
          port.mode === "access"
            ? `VLAN natif ${port.vlan}, aucun VLAN marqué`
            : `VLAN natif ${native}, VLAN marqués ${
                trunkVlans(port, ids)
                  .filter((id) => id !== native)
                  .join(", ") || "aucun"
              }`;
        lines.push(
          `- ${port.name} — ${port.enabled ? "activé" : "désactivé"}, ${vlan}.`,
        );
      }
      lines.push("", "## Vérification et retour arrière", "", "1. Exporter la configuration du contrôleur et noter les profils actuels avant toute modification.", "2. Vérifier la connexion du contrôleur et le VLAN de gestion avant de modifier un uplink.", "3. Vérifier le VLAN reçu par un client sur chaque port actif et la connectivité vers sa passerelle.", "4. En cas d’échec, restaurer le profil précédent depuis un accès de gestion disponible.");
      lines.push("", id === "unifi" ? "Référence : https://help.ui.com/hc/en-us/articles/26136855808919-Switch-Port-VLAN-Assignment-Trunk-Access-Ports" : "Référence : https://www.tp-link.com/us/user-guides/omada-sdn-software-controller/chapter-6-configure-and-monitor-omada-managed-devices.html");
      return lines;
    },
    "md",
  );
  return {
    ...base,
    deviceKinds: ["switch", "ap"],
    createDevice(kind, hostname) {
      if (kind !== "ap") return base.createDevice(kind, hostname);
      return {
        vendor: id,
        kind,
        hostname,
        model: `${platform} AP`,
        vlans: [],
        ssids: [],
        ports: [{ ...makePort("Uplink", "trunk"), allowedVlans: "1" }],
      };
    },
    generate(device) {
      if (device.kind !== "ap") return base.generate(device);
      const ids = validateDevice(device, id, "ap");
      const uplink = device.ports[0];
      if (
        device.ports.length !== 1 ||
        uplink.name !== "Uplink" ||
        uplink.mode !== "trunk"
      )
        throw new Error("Le profil AP utilise un port uplink trunk.");
      const allowed = trunkVlans(uplink, ids);
      const native = uplink.nativeVlan ?? 1;
      if (!allowed.includes(native))
        throw new Error("Le port uplink doit inclure le VLAN natif.");
      const lines = [
        `# ${platform} — ${device.hostname}`,
        "",
        "## Point d’accès",
        `Uplink ${uplink.enabled ? "actif" : "désactivé"} : VLAN natif ${native}, VLAN marqués ${allowed.filter((v) => v !== native).join(", ") || "aucun"}.`,
        "Configurer ces VLAN sur le switch raccordé. Vérifier la connexion au contrôleur avant de modifier le réseau de gestion.",
        "",
        "## Réseaux Wi-Fi",
      ];
      if (device.management) {
        ipv4ToNumber(device.management.address);
        ipv4ToNumber(device.management.gateway);
        subnetMask(device.management.prefix);
        lines.push(
          `- Configurer l’adresse de gestion ${device.management.address}/${device.management.prefix}, passerelle ${device.management.gateway}, sur le VLAN natif ${native}.`,
        );
      }
      for (const vlan of device.vlans)
        lines.push(`- Créer le réseau VLAN ${vlan.id} (${vlan.name}).`);
      const used = new Set<string>();
      for (const ssid of device.ssids ?? []) {
        if (
          !/^[a-zA-Z0-9 _.-]{1,32}$/.test(ssid.name) ||
          used.has(ssid.name) ||
          !ids.has(ssid.vlan) ||
          !allowed.includes(ssid.vlan)
        )
          throw new Error(`SSID invalide ou VLAN non autorisé : ${ssid.name}`);
        used.add(ssid.name);
        const security = ssid.security ?? "wpa2-personal";
        if (
          ![
            "wpa2-personal",
            "wpa3-personal",
            "wpa2-enterprise",
            "wpa3-enterprise",
          ].includes(security)
        )
          throw new Error("Mode Wi-Fi inconnu.");
        if (security.endsWith("enterprise")) {
          if (!ssid.radius)
            throw new Error(`Le SSID ${ssid.name} requiert un serveur RADIUS.`);
          ipv4ToNumber(ssid.radius);
        }
        lines.push(
          `- Créer le SSID ${ssid.name}, affecter le VLAN ${ssid.vlan}, choisir ${security.toUpperCase()} selon les possibilités du modèle. ${security.endsWith("enterprise") ? `Configurer un profil RADIUS vers ${ssid.radius}, UDP 1812/1813, saisir le secret partagé directement dans le contrôleur et configurer les certificats EAP adaptés.` : "Saisir une phrase secrète forte directement dans le contrôleur."}${ssid.guest ? " Activer l’isolation des clients invités et limiter leur accès au LAN dans le pare-feu." : ""}`,
        );
      }
      lines.push("", "## Vérification et retour arrière", "", "1. Vérifier que le point d’accès reste connecté au contrôleur après la modification.", "2. Connecter un client à chaque SSID et vérifier son adresse DHCP, sa passerelle et les restrictions prévues.", "3. Pour WPA Enterprise, vérifier l’authentification avec un compte de test et la validation du certificat RADIUS.", "4. Si nécessaire, restaurer les anciens paramètres du SSID et du port uplink depuis un accès de gestion.");
      lines.push(id === "unifi" ? "Référence : https://help.ui.com/hc/en-us/articles/32065480092951-UniFi-WiFi-SSID-and-AP-Settings-Overview" : "Référence : https://www.tp-link.com/us/user-guides/omada-sdn-software-controller/chapter-4-configure-the-network-with-omada-sdn-controller.html");
      return {
        filename: `${device.hostname}.md`,
        text: lines.join("\n") + "\n",
      };
    },
  };
}
export const unifiAdapter = controllerAdapter(
  "unifi",
  "Ubiquiti UniFi Network",
  "UniFi Network",
  [
    "Dans Settings > Networks, créer les réseaux VLAN nécessaires.",
    "Dans Devices, sélectionner le switch puis le port. Régler Native VLAN et Tagged VLAN Management selon les valeurs ci-dessous.",
  ],
);
export const omadaAdapter = controllerAdapter(
  "omada",
  "TP-Link Omada",
  "Omada Controller",
  [
    "Créer les réseaux LAN dans les paramètres du site.",
    "Ouvrir le switch dans Devices et modifier les paramètres de chaque port. Affecter le réseau natif et les réseaux marqués, ou un profil équivalent selon la version.",
  ],
);

export const mikrotikAdapter: VendorAdapter = {
  id: "mikrotik",
  name: "MikroTik RouterOS 7",
  deviceKinds: ["router"],
  createDevice(kind, hostname) {
    if (kind !== "router")
      throw new Error("Ce profil prend en charge les routeurs.");
    return {
      vendor: "mikrotik",
      kind,
      hostname,
      vlans: [],
      ports: Array.from({ length: 4 }, (_, i) =>
        makePort(`ether${i + 1}`, "routed"),
      ),
    };
  },
  generate(device) {
    validateDevice(device, "mikrotik", "router");
    if (device.management || device.ssids?.length) throw new Error("Gestion dédiée et Wi-Fi non pris en charge par ce profil RouterOS.");
    if (device.firmware && !/^7\.\d+(?:\.\d+)?$/.test(device.firmware)) throw new Error("Ce générateur cible RouterOS 7 stable.");
    if (device.vlans.length)
      throw new Error(
        "Les VLAN routés ne sont pas pris en charge par ce profil.",
      );
    validateDhcp(device);
    const lines = [`/system identity set name=${device.hostname}`];
    const interfaces: { name: string; address: string; prefix: number }[] = [];
    const names = new Set<string>();
    const ipv4 = (value: string) => {
      if (numberToIpv4(ipv4ToNumber(value)) !== value) throw new Error("Adresse IPv4 non canonique.");
      return value;
    };
    function address(name: string, value: string, prefix: number, enabled: boolean) {
      validateHost(ipv4(value), prefix);
      if (enabled && interfaces.some(item => contains(item, value) || contains({ address: value, prefix }, item.address))) throw new Error("Sous-réseaux RouterOS connectés qui se chevauchent.");
      if (enabled) interfaces.push({ name, address: value, prefix });
      lines.push(`/ip address add address=${value}/${prefix} interface=${name} disabled=${enabled ? "no" : "yes"}`);
    }
    for (const port of device.ports) {
      if (!/^ether[1-4]$/.test(port.name) || port.mode !== "routed" || names.has(port.name))
        throw new Error("Interface RouterOS invalide.");
      names.add(port.name);
      lines.push(
        `/interface ethernet set [find default-name=${port.name}] disabled=${port.enabled ? "no" : "yes"}`,
      );
      if (port.address) address(port.name, port.address, port.prefix, port.enabled);
      const tags = new Set<number>();
      for (const sub of port.subinterfaces ?? []) {
        if (!Number.isInteger(sub.vlan) || sub.vlan < 1 || sub.vlan > 4094 || tags.has(sub.vlan) || (sub.enabled && !port.enabled)) throw new Error("Sous-interface VLAN RouterOS invalide.");
        tags.add(sub.vlan);
        const name = `${port.name}-vlan${sub.vlan}`;
        lines.push(`/interface vlan add name=${name} interface=${port.name} vlan-id=${sub.vlan} disabled=${sub.enabled ? "no" : "yes"}`);
        address(name, sub.address, sub.prefix, sub.enabled);
      }
    }
    for (const pool of device.dhcpPools ?? []) {
      const matches = interfaces.filter(item => item.address === pool.gateway && item.prefix === pool.prefix && networkOf(item.address, item.prefix) === ipv4ToNumber(pool.address));
      if (matches.length !== 1) throw new Error(`Pool ${pool.name} : une interface RouterOS active correspondant à la passerelle est requise.`);
      const name = `ns-${pool.name}`;
      lines.push(`/ip pool add name=${name} ranges=${ipv4(pool.first)}-${ipv4(pool.last)}`,
        `/ip dhcp-server network add address=${ipv4(pool.address)}/${pool.prefix} gateway=${ipv4(pool.gateway)}${pool.dns ? ` dns-server=${ipv4(pool.dns)}` : ""}`,
        `/ip dhcp-server add name=${name} interface=${matches[0].name} address-pool=${name} disabled=no`);
    }
    for (const route of device.routes ?? []) {
      validateNetwork(ipv4(route.network), route.prefix); ipv4(route.nextHop); validateRouteDistance(route.distance);
      lines.push(`/ip route add dst-address=${route.network}/${route.prefix} gateway=${route.nextHop}${route.distance !== undefined ? ` distance=${route.distance}` : ""}`);
    }
    return {
      filename: `${device.hostname}.rsc`,
      text: lines.join("\n") + "\n",
      instructions: "RouterOS 7 : configuration candidate sur interfaces Ethernet routées indépendantes. Vérifiez le bridge et les règles de filtrage existants, les interfaces et la version avant import. Les services de gestion et la politique de sécurité doivent être validés séparément.",
    };
  },
};

export const fortinetAdapter: VendorAdapter = {
  id: "fortinet",
  name: "Fortinet FortiOS 7",
  deviceKinds: ["firewall"],
  createDevice(kind, hostname) {
    if (kind !== "firewall")
      throw new Error("Ce profil prend en charge les FortiGate.");
    return {
      vendor: "fortinet",
      kind,
      hostname,
      vlans: [],
      ports: Array.from({ length: 4 }, (_, i) =>
        makePort(`port${i + 1}`, "routed"),
      ),
    };
  },
  generate(device) {
    validateDevice(device, "fortinet", "firewall");
    if (device.vlans.length)
      throw new Error(
        "Les interfaces VLAN FortiGate ne sont pas prises en charge par ce profil.",
      );
    const lines = [
      "config system global",
      ` set hostname ${device.hostname}`,
      "end",
      "config system interface",
    ];
    for (const port of device.ports) {
      if (!/^port[1-4]$/.test(port.name) || port.mode !== "routed")
        throw new Error("Interface FortiGate invalide.");
      lines.push(
        ` edit ${port.name}`,
        `  set status ${port.enabled ? "up" : "down"}`,
      );
      if (port.address) {
        ipv4ToNumber(port.address);
        lines.push(
          `  set mode static`,
          `  set ip ${port.address} ${subnetMask(port.prefix)}`,
        );
      }
      lines.push(" next");
    }
    return {
      filename: `${device.hostname}.conf`,
      text: [...lines, "end", ""].join("\n"),
    };
  },
};

export const otherVendors = [
  huaweiAdapter,
  h3cAdapter,
  arubaAdapter,
  juniperAdapter,
  alcatelAdapter,
  unifiAdapter,
  omadaAdapter,
  mikrotikAdapter,
  fortinetAdapter,
];
