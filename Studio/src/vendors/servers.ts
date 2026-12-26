import {
  type Device,
  type ServerServices,
  type VendorAdapter,
  ipv4ToNumber,
  subnetMask,
} from "../network/model.ts";
import { validateDhcp, validateHost, contains, ensureAdvancedSupport } from "../network/validation.ts";

function ip(value: string) {
  ipv4ToNumber(value);
  return value;
}
function label(value: string) {
  if (!/^[a-zA-Z][a-zA-Z0-9_-]{0,62}$/.test(value))
    throw new Error("Nom de service invalide : " + value);
  return value;
}
function domain(value: string) {
  if (
    value.length > 253 ||
    !value.includes(".") ||
    !value
      .split(".")
      .every((p) => /^[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?$/.test(p))
  )
    throw new Error("Nom DNS invalide : " + value);
  return value;
}
function host(value: string) {
  try {
    return ip(value);
  } catch {
    return domain(value);
  }
}
function createDevice(
  kind: Device["kind"],
  hostname: string,
  profile?: string,
): Device {
  if (kind !== "server" && kind !== "nas")
    throw new Error("Type de serveur invalide.");
  if (
    profile &&
    !(
      kind === "nas" ? ["nas-linux"] : ["windows2022", "windows2025", "linux"]
    ).includes(profile)
  )
    throw new Error("Profil inconnu.");
  const os = (
    profile === "nas-linux" ? "linux" : (profile ?? "linux")
  ) as NonNullable<ServerServices["os"]>;
  return {
    kind,
    hostname,
    vendor: "servers",
    model:
      kind === "nas"
        ? "NAS Linux générique"
        : os === "linux"
          ? "Debian Linux"
          : os === "windows2022"
            ? "Windows Server 2022"
            : "Windows Server 2025",
    vlans: [],
    ports: [
      {
        name: "Ethernet0",
        mode: "routed",
        vlan: 1,
        allowedVlans: "1",
        address: "",
        prefix: 24,
        enabled: false,
      },
    ],
    services: { os },
  };
}
export function generateServer(device: Device) {
  ensureAdvancedSupport(device);
  if (
    device.vendor !== "servers" ||
    !["server", "nas"].includes(device.kind) ||
    device.vlans.length ||
    device.routes?.length ||
    device.ospf ||
    device.bgp ||
    device.vrrp?.length ||
    device.firewall ||
    device.nat ||
    device.acls?.length ||
    device.bundles?.length ||
    device.stp ||
    device.ssids?.length ||
    device.management ||
    device.ports.some(
      (p) =>
        p.mode !== "routed" ||
        p.ipv6 ||
        p.subinterfaces?.length ||
        p.ospfArea !== undefined ||
        p.aclIn ||
        p.natRole ||
        p.portfast ||
        p.nativeVlan !== undefined ||
        p.dhcpRelay,
    )
  )
    throw new Error("Option non prise en charge par ce profil serveur.");
  const s = device.services ?? {};
  const windows = s.os === "windows2022" || s.os === "windows2025";
  label(device.hostname);
  const lines: string[] = windows
    ? [
        "# Exécuter dans PowerShell administrateur sur le serveur cible.",
        "# Vérifier les prérequis et sauvegarder avant exécution.",
      ]
    : [
        "# Debian Linux — fragments à appliquer séparément aux fichiers indiqués.",
        "# Installer les paquets nécessaires et adapter les chemins à la distribution.",
      ];
  const notes: string[] = [];
  const active = device.ports.filter((p) => p.enabled);
  if (active.filter((p) => p.gateway).length > 1)
    throw new Error(
      "Configurez une seule passerelle par défaut sur le serveur.",
    );
  for (const p of active) {
    if (p.dhcp) {
      notes.push(
        "L’interface DHCP doit être configurée séparément sur le serveur cible.",
      );
      continue;
    }
    validateHost(p.address, p.prefix);
    if (p.gateway) {
      validateHost(p.gateway, p.prefix);
      if (!contains(p, p.gateway) || p.gateway === p.address)
        throw new Error("Passerelle du serveur invalide.");
    }
    if (windows) {
      lines.push(
        "# Saisir le nom réel de l’interface réseau.",
        "$interface = Read-Host 'Alias de l’interface réseau Windows'",
        "Set-NetIPInterface -InterfaceAlias $interface -AddressFamily IPv4 -Dhcp Disabled",
        `New-NetIPAddress -InterfaceAlias $interface -IPAddress ${ip(p.address)} -PrefixLength ${p.prefix}${p.gateway ? " -DefaultGateway " + ip(p.gateway) : ""}`,
      );
    } else {
      if (!/^[a-zA-Z][a-zA-Z0-9_.-]{0,14}$/.test(p.name))
        throw new Error("Nom d’interface Linux invalide.");
      lines.push(
        `# /etc/network/interfaces — remplacer ${p.name} par le nom réel de l’interface\nauto ${p.name}\niface ${p.name} inet static\n  address ${p.address}/${p.prefix}${p.gateway ? "\n  gateway " + p.gateway : ""}`,
      );
    }
  }
  if (s.dhcp) {
    if (!device.dhcpPools?.length)
      throw new Error("Ajoutez au moins une plage DHCP.");
    validateDhcp(device);
    if (windows) {
      lines.push(
        "Install-WindowsFeature DHCP -IncludeManagementTools",
        "Add-DhcpServerSecurityGroup",
        "Restart-Service DHCPServer",
      );
      for (const p of device.dhcpPools) {
        lines.push(
          `Add-DhcpServerv4Scope -Name '${label(p.name)}' -StartRange ${ip(p.first)} -EndRange ${ip(p.last)} -SubnetMask ${subnetMask(p.prefix)}`,
        );
        lines.push(
          `Set-DhcpServerv4OptionValue -ScopeId ${ip(p.address)} -Router ${ip(p.gateway)}${p.dns ? " -DnsServer " + ip(p.dns) : ""}`,
        );
      }
      notes.push(
        "Dans un domaine AD, autorisez le serveur DHCP dans Active Directory avant de distribuer les baux.",
      );
    } else {
      lines.push("# /etc/dhcp/dhcpd.conf — paquet isc-dhcp-server");
      for (const p of device.dhcpPools) {
        lines.push(
          `subnet ${ip(p.address)} netmask ${subnetMask(p.prefix)} {\n  range ${ip(p.first)} ${ip(p.last)};\n  option routers ${ip(p.gateway)};${p.dns ? "\n  option domain-name-servers " + ip(p.dns) + ";" : ""}\n}`,
        );
      }
      notes.push(
        "Définir INTERFACESv4 dans /etc/default/isc-dhcp-server. Vérifier avec dhcpd -t -cf /etc/dhcp/dhcpd.conf.",
      );
    }
  }
  if (s.dns) {
    const d = s.dns;
    domain(d.zone);
    d.forwarders.forEach(ip);
    d.records.forEach((r) => {
      label(r.name);
      ip(r.address);
    });
    if (s.ad?.domain.toLowerCase() === d.zone.toLowerCase())
      throw new Error(
        "La création de la forêt AD crée sa zone DNS. Ajoutez ses enregistrements après la promotion.",
      );
    if (windows) {
      lines.push(
        "Install-WindowsFeature DNS -IncludeManagementTools",
        `Add-DnsServerPrimaryZone -Name '${d.zone}' -ZoneFile '${d.zone}.dns'`,
      );
      for (const r of d.records)
        lines.push(
          `Add-DnsServerResourceRecordA -ZoneName '${d.zone}' -Name '${r.name}' -IPv4Address ${r.address}`,
        );
      if (d.forwarders.length)
        lines.push(
          `Set-DnsServerForwarder -IPAddress ${d.forwarders.join(",")}`,
        );
    } else {
      const nsRecord = d.records.find((r) => r.name.toLowerCase() === "ns");
      const nsAddress =
        nsRecord?.address ?? active.find((p) => !p.dhcp)?.address;
      if (!nsAddress)
        throw new Error(
          "BIND nécessite un enregistrement A nommé ns ou une interface IPv4 statique.",
        );
      lines.push(
        `# /etc/bind/named.conf.local\nzone "${d.zone}" { type master; file "/etc/bind/db.${d.zone}"; };`,
      );
      lines.push(
        `# /etc/bind/db.${d.zone}\n$TTL 3600\n@ IN SOA ns.${d.zone}. hostmaster.${d.zone}. ( 1 3600 900 604800 3600 )\n@ IN NS ns.${d.zone}.\n${nsRecord ? "" : "ns IN A " + ip(nsAddress) + "\n"}${d.records.map((r) => `${r.name} IN A ${r.address}`).join("\n")}`,
      );
      if (d.forwarders.length)
        lines.push(
          `# Ajouter dans options de named.conf.options :\nforwarders { ${d.forwarders.map((a) => a + ";").join(" ")} };`,
        );
      notes.push(
        "Vérifiez avec named-checkconf et named-checkzone avant de recharger BIND.",
      );
    }
  }
  if (s.ad) {
    if (!windows)
      throw new Error("AD DS nécessite Windows Server dans ce profil.");
    domain(s.ad.domain);
    label(s.ad.netbios);
    if (s.ad.netbios.length > 15)
      throw new Error("Le nom NetBIOS est limité à 15 caractères.");
    notes.push(
      "Install-ADDSForest crée une nouvelle forêt et redémarre le serveur. Vérifiez le nom et l’adresse statique avant de lancer cette commande.",
    );
  }
  if (s.radius) {
    label(s.radius.group);
    s.radius.clients.forEach((c) => {
      label(c.name);
      ip(c.address);
    });
    if (windows) {
      lines.push("Install-WindowsFeature NPAS -IncludeManagementTools");
      notes.push(
        `NPS — après installation et éventuel redémarrage :\n1. Ouvrez Gestionnaire de serveur > Outils > Serveur NPS. Enregistrez NPS dans Active Directory si le serveur est joint au domaine.\n2. Dans Clients et serveurs RADIUS > Clients RADIUS, ajoutez chaque client autorisé : ${s.radius.clients.map((c) => `${c.name} (${c.address})`).join(", ") || "aucun client défini"}. Saisissez un secret distinct localement et reportez-le sur le client correspondant.\n3. Créez le groupe AD ${s.radius.group} et ajoutez uniquement les comptes autorisés.\n4. Dans Stratégies réseau, créez une stratégie pour ce groupe, configurez l’authentification EAP-TLS avec des certificats approuvés sur le serveur et les clients.\n5. Sur les bornes ou switches, configurez l’adresse NPS, UDP 1812 (authentification) et UDP 1813 (comptabilité). Limitez ces flux aux clients autorisés.\n6. Testez avec un compte autorisé puis un compte non autorisé. Consultez les événements NPS dans l’observateur d’événements.`,
      );
    } else {
      lines.push(
        "# FreeRADIUS (freeradius/3.0/clients.conf) — remplacer chaque secret localement.",
      );
      for (const c of s.radius.clients)
        lines.push(
          `client ${c.name} {\n  ipaddr = ${c.address}\n  secret = <SAISIR_SECRET_LOCAL>\n}`,
        );
      notes.push(
        `FreeRADIUS — installez le paquet freeradius, ouvrez clients.conf et saisissez localement un secret distinct par client. Ne démarrez pas le service avant d’avoir remplacé toutes les mentions SAISIR_SECRET_LOCAL. Configurez la méthode EAP-TLS, les certificats et l’annuaire pour le groupe ${s.radius.group}. Restreignez UDP 1812/1813 à ces clients. Exécutez freeradius -XC pour contrôler les fichiers, puis testez un terminal autorisé et un terminal refusé.`,
      );
    }
  }
  if (s.ntp) {
    if (!s.ntp.servers.length) throw new Error("Ajoutez un serveur NTP.");
    s.ntp.servers.forEach(host);
    if (windows)
      lines.push(
        `w32tm /config /manualpeerlist:"${s.ntp.servers.join(" ")}" /syncfromflags:manual /update`,
        "Restart-Service W32Time",
        "w32tm /query /status",
      );
    else
      lines.push(
        "# /etc/chrony/chrony.conf",
        ...s.ntp.servers.map((a) => `server ${a} iburst`),
      );
  }
  if (s.snmp) {
    ip(s.snmp.manager);
    label(s.snmp.username);
    if (windows)
      notes.push(
        "Pour SNMPv3 sur Windows, choisissez un agent compatible et configurez localement l’utilisateur " +
          s.snmp.username +
          " et le gestionnaire " +
          s.snmp.manager +
          ". Le service SNMP Windows intégré ne fournit pas SNMPv3.",
      );
    else {
      lines.push(
        "# Net-SNMP : créer l’utilisateur SNMPv3 avec net-snmp-config ou la procédure createUser de la distribution, service arrêté.",
        `# /etc/snmp/snmpd.conf :\nrouser ${s.snmp.username} priv`,
      );
      notes.push(
        "Utilisez des secrets d’authentification et de chiffrement distincts. Restreignez l’accès réseau au gestionnaire " +
          s.snmp.manager +
          ".",
      );
    }
  }
  if (s.syslog) {
    ip(s.syslog.destination);
    if (windows)
      notes.push(
        "Pour transmettre les journaux Windows vers " +
          s.syslog.destination +
          ", configurez un collecteur Windows Event Forwarding ou un agent Syslog compatible.",
      );
    else
      lines.push(
        `# /etc/rsyslog.d/60-forward.conf\n*.* @@${s.syslog.destination}:514`,
      );
  }
  if (windows)
    lines.push(
      "# Vérification",
      "Get-WindowsFeature DHCP,DNS,AD-Domain-Services,NPAS",
    );
  else
    notes.push(
      "Vérifiez les fichiers avant de redémarrer les services. Configurez le pare-feu selon les services retenus.",
    );
  if (device.kind === "nas") {
    if (windows) throw new Error("Le profil NAS utilise Debian Linux.");
    lines.push(
      "# /etc/samba/smb.conf — partage autonome après création du répertoire",
      "[partage]\n  path = /srv/network-studio/share\n  read only = yes\n  guest ok = no",
    );
    notes.push(
      "NAS Debian : installez Samba, montez le volume sur /srv/network-studio/share, créez un compte local puis utilisez smbpasswd -a NOM. Vérifiez avec testparm. Configurez les droits du volume et les sauvegardes.",
    );
  }
  if (s.ad && windows) {
    lines.push(
      "# Dernière étape : promotion du serveur en contrôleur de domaine et redémarrage.",
      "Install-WindowsFeature AD-Domain-Services -IncludeManagementTools",
      `Install-ADDSForest -DomainName '${s.ad.domain}' -DomainNetbiosName '${s.ad.netbios}' -SafeModeAdministratorPassword (Read-Host 'Mot de passe DSRM' -AsSecureString)`,
    );
  }
  if (notes.length) lines.unshift(...notes.map((n) => "# " + n));
  return {
    filename: device.hostname + (windows ? ".ps1" : "-services.txt"),
    text: lines.join("\n") + "\n",
    instructions: notes.join("\n"),
  };
}
export const serverAdapters: VendorAdapter[] = [
  {
    id: "servers",
    name: "Serveurs et NAS",
    deviceKinds: ["server", "nas"],
    profiles: [
      { id: "windows2022", name: "Windows Server 2022", kind: "server" },
      { id: "windows2025", name: "Windows Server 2025", kind: "server" },
      { id: "linux", name: "Debian Linux", kind: "server" },
      { id: "nas-linux", name: "NAS Linux générique", kind: "nas" },
    ],
    createDevice,
    generate: generateServer,
  },
];
