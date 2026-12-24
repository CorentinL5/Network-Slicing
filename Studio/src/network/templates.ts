import { vendors } from "../vendors/index.ts";
import type { DeviceKind, FirewallSettings, DhcpPool } from "./model.ts";
import type { Topology, NetworkNode, Site } from "./projects.ts";
export type Scenario = "home" | "office" | "school" | "multisite";
export interface WizardOptions {
  name: string;
  scenario: Scenario;
  siteCount: number;
  guest: boolean;
  dmz: boolean;
  windows: boolean;
  radius: boolean;
}
export function defaultsFor(scenario: Scenario): WizardOptions {
  return {
    name: {
      home: "Maison",
      office: "Entreprise",
      school: "École",
      multisite: "Infrastructure multisite",
    }[scenario],
    scenario,
    siteCount: scenario === "multisite" ? 2 : 1,
    guest: true,
    dmz: scenario === "office" || scenario === "multisite",
    windows: scenario !== "home",
    radius: scenario === "school",
  };
}
function device(
  id: string,
  kind: DeviceKind,
  vendor: string,
  site: Site,
  x: number,
  y: number,
  profile?: string,
): NetworkNode {
  return {
    id,
    type: "device",
    position: { x, y },
    data: {
      ...vendors[vendor].createDevice(kind, id, profile),
      siteId: site.id,
    },
  };
}
export function buildTemplate(options: WizardOptions): Topology {
  const count = options.scenario === "multisite" ? options.siteCount : 1;
  if (!Number.isInteger(count) || count < 1 || count > 5)
    throw new Error("Choisissez entre 1 et 5 sites.");
  const topology: Topology = {
    nodes: [],
    edges: [],
    sites: [],
    siteLinks: [],
    plan: [],
  };
  const gateways: NetworkNode[] = [];
  function link(a: NetworkNode, ai: number, b: NetworkNode, bi: number) {
    const p = a.data.ports[ai],
      q = b.data.ports[bi];
    p.enabled = q.enabled = true;
    topology.edges.push({
      id: `${a.id}-${ai}-${b.id}-${bi}`,
      source: a.id,
      sourceHandle: p.name,
      target: b.id,
      targetHandle: q.name,
    });
  }
  for (let index = 1; index <= count; index++) {
    const site: Site = {
      id: `site-${index}`,
      name: index === 1 ? "Site principal" : `Agence ${index}`,
      network: `10.${index}.0.0`,
      prefix: 16,
    };
    topology.sites!.push(site);
    const y = (index - 1) * 680;
    const net = (v: number, host = 0) => `10.${index}.${v}.${host}`;
    const wan = `192.0.2.${index * 4 + 2}`;
    function add(
      kind: DeviceKind,
      vendor: string,
      id: string,
      x: number,
      dy: number,
      profile?: string,
    ) {
      const n = device(`${id}${index}`, kind, vendor, site, x, y + dy, profile);
      topology.nodes.push(n);
      return n;
    }
    function pool(v: number, name: string, dns = "1.1.1.1"): DhcpPool {
      return {
        name,
        address: net(v),
        prefix: 24,
        gateway: net(v, 1),
        first: net(v, 100),
        last: net(v, 254),
        dns,
      };
    }
    function allocation(v: number, name: string, hosts: number) {
      topology.plan!.push({
        name: `${site.name} - ${name}`,
        hosts,
        network: net(v),
        prefix: 24,
        first: net(v, 1),
        last: net(v, 254),
        broadcast: net(v, 255),
      });
    }
    const fw = add("firewall", "fortinet", "FW", 0, 0),
      sw = add("switch", "cisco", "SW", 300, 0),
      pc = add("pc", "cisco", "PC", 600, 0);
    gateways.push(fw);
    fw.data.model = "FortiGate générique (4 ports)";
    fw.data.firmware = undefined;
    Object.assign(fw.data.ports[0], {
      address: wan,
      prefix: 30,
      zone: "wan",
      enabled: true,
    });
    Object.assign(fw.data.ports[1], {
      address: net(10, 1),
      prefix: 24,
      zone: "lan",
      enabled: true,
    });
    Object.assign(fw.data.ports[2], { enabled: false });
    Object.assign(fw.data.ports[3], { enabled: false });
    fw.data.routes = [
      { network: "0.0.0.0", prefix: 0, nextHop: `192.0.2.${index * 4 + 1}` },
    ];
    const firewall: FirewallSettings = {
      objects: [{ name: "LAN", address: net(10), prefix: 24 }],
      policies: [
        {
          name: "LAN-Web",
          from: "port2",
          to: "port1",
          source: "LAN",
          destination: "all",
          services: ["HTTPS", "HTTP", "DNS", "NTP"],
          action: "accept",
          nat: true,
        },
      ],
      vips: [],
      vpn: [],
      relays: [],
    };
    fw.data.firewall = firewall;
    sw.data.vlans = [{ id: 10, name: "USERS" }];
    for (const p of sw.data.ports.slice(0, 4)) p.vlan = 10;
    pc.data.ports[0].dhcp = true;
    link(fw, 1, sw, 0);
    link(sw, 1, pc, 0);
    allocation(10, "Utilisateurs", 200);
    if (options.windows) {
      const srv = add("server", "servers", "SRV", 600, 160, "windows2025");
      Object.assign(srv.data.ports[0], {
        address: net(10, 5),
        prefix: 24,
        gateway: net(10, 1),
        enabled: true,
      });
      srv.data.services = {
        os: "windows2025",
        dhcp: true,
        ad: { domain: `site${index}.example.test`, netbios: `SITE${index}` },
        ...(options.radius
          ? {
              radius: {
                group: "WiFiUsers",
                clients: [{ name: `AP${index}`, address: net(10, 10) }],
              },
            }
          : {}),
      };
      srv.data.dhcpPools = [pool(10, "USERS", net(10, 5))];
      link(sw, 2, srv, 0);
    } else fw.data.dhcpPools = [pool(10, "USERS")];
    const ap = add("ap", "unifi", "AP", 600, 320);
    ap.data.vlans = [{ id: 10, name: "USERS" }];
    ap.data.ports[0].allowedVlans = "10";
    ap.data.ports[0].nativeVlan = 10;
    ap.data.management = {
      address: net(10, 10),
      prefix: 24,
      gateway: net(10, 1),
    };
    ap.data.ssids = [
      {
        name: `Site${index}-WiFi`,
        vlan: 10,
        security:
          options.radius && options.windows
            ? "wpa2-enterprise"
            : "wpa2-personal",
        ...(options.radius && options.windows ? { radius: net(10, 5) } : {}),
      },
    ];
    Object.assign(sw.data.ports[3], {
      mode: "trunk",
      allowedVlans: "10",
      nativeVlan: 10,
    });
    link(sw, 3, ap, 0);
    if (options.guest) {
      const guestSw = add("switch", "cisco", "GSW", 300, 350),
        guestAp = add("ap", "unifi", "GAP", 600, 470);
      Object.assign(fw.data.ports[2], {
        address: net(20, 1),
        prefix: 24,
        zone: "lan",
        enabled: true,
      });
      firewall.objects.push({ name: "GUEST", address: net(20), prefix: 24 });
      firewall.policies.push({
        name: "Guest-Web",
        from: "port3",
        to: "port1",
        source: "GUEST",
        destination: "all",
        services: ["HTTPS", "HTTP", "DNS"],
        action: "accept",
        nat: true,
      });
      fw.data.dhcpPools = [...(fw.data.dhcpPools ?? []), pool(20, "GUEST")];
      guestSw.data.vlans = [{ id: 20, name: "GUEST" }];
      guestSw.data.ports[0].vlan = 20;
      Object.assign(guestSw.data.ports[1], {
        mode: "trunk",
        allowedVlans: "20",
        nativeVlan: 20,
      });
      guestAp.data.vlans = [{ id: 20, name: "GUEST" }];
      guestAp.data.ports[0].allowedVlans = "20";
      guestAp.data.ports[0].nativeVlan = 20;
      guestAp.data.management = {
        address: net(20, 10),
        prefix: 24,
        gateway: net(20, 1),
      };
      guestAp.data.ssids = [
        {
          name: `Site${index}-Invites`,
          vlan: 20,
          security: "wpa2-personal",
          guest: true,
        },
      ];
      link(fw, 2, guestSw, 0);
      link(guestSw, 1, guestAp, 0);
      allocation(20, "Invités", 100);
    }
    if (options.dmz) {
      const web = add("server", "servers", "WEB", 300, 520, "linux");
      Object.assign(fw.data.ports[3], {
        address: net(30, 1),
        prefix: 24,
        zone: "dmz",
        enabled: true,
      });
      Object.assign(web.data.ports[0], {
        address: net(30, 10),
        prefix: 24,
        gateway: net(30, 1),
        enabled: true,
      });
      firewall.objects.push({ name: "DMZ", address: net(30), prefix: 24 });
      firewall.policies.push({
        name: "DMZ-Web",
        from: "port4",
        to: "port1",
        source: "DMZ",
        destination: "all",
        services: ["HTTPS", "DNS", "NTP"],
        action: "accept",
        nat: true,
      });
      link(fw, 3, web, 0);
      allocation(30, "DMZ", 30);
    }
  }
  for (let i = 1; i < gateways.length; i++) {
    const a = gateways[0],
      b = gateways[i],
      siteA = topology.sites![0],
      siteB = topology.sites![i];
    topology.siteLinks!.push({
      id: `VPN-${i}`,
      source: a.id,
      target: b.id,
      transport: "vpn",
    });
    a.data.firewall!.vpn.push({
      name: `VPN-Site${i + 1}`,
      interface: "port1",
      remoteGateway: b.data.ports[0].address,
      localNetwork: siteA.network,
      localPrefix: siteA.prefix,
      remoteNetwork: siteB.network,
      remotePrefix: siteB.prefix,
    });
    b.data.firewall!.vpn.push({
      name: "VPN-Siege",
      interface: "port1",
      remoteGateway: a.data.ports[0].address,
      localNetwork: siteB.network,
      localPrefix: siteB.prefix,
      remoteNetwork: siteA.network,
      remotePrefix: siteA.prefix,
    });
  }
  return topology;
}
