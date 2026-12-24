import type { Device, FirewallSettings } from "../network/model";

type Field<T> = {
  key: keyof T;
  label: string;
  options?: readonly string[];
  number?: boolean;
  list?: boolean;
  check?: boolean;
};
function Section<T extends object>({
  title,
  items,
  fields,
  create,
  change,
}: {
  title: string;
  items: T[];
  fields: Field<T>[];
  create: () => T;
  change: (items: T[]) => void;
}) {
  function update(index: number, key: keyof T, value: unknown) {
    change(
      items.map((item, i) => (i === index ? { ...item, [key]: value } : item)),
    );
  }
  return (
    <details className="settings-section">
      <summary>
        {title} ({items.length})
      </summary>
      {items.map((item, i) => (
        <div className="settings-card" key={i}>
          <div className="settings-grid">
            {fields.map((field) => {
              const value = item[field.key];
              if (field.check)
                return (
                  <label className="check" key={String(field.key)}>
                    <input
                      type="checkbox"
                      checked={Boolean(value)}
                      onChange={(e) => update(i, field.key, e.target.checked)}
                    />
                    {field.label}
                  </label>
                );
              if (field.options)
                return (
                  <label key={String(field.key)}>
                    {field.label}
                    <select
                      value={String(value)}
                      onChange={(e) => update(i, field.key, e.target.value)}
                    >
                      {field.options.map((option) => (
                        <option key={option}>{option}</option>
                      ))}
                    </select>
                  </label>
                );
              return (
                <label key={String(field.key)}>
                  {field.label}
                  <input
                    type={field.number ? "number" : "text"}
                    value={
                      field.list ? (value as string[]).join(",") : String(value)
                    }
                    onChange={(e) =>
                      update(
                        i,
                        field.key,
                        field.number
                          ? Number(e.target.value)
                          : field.list
                            ? e.target.value.split(",").map((v) => v.trim())
                            : e.target.value,
                      )
                    }
                  />
                </label>
              );
            })}
          </div>
          <button
            type="button"
            className="secondary"
            onClick={() => change(items.filter((_, n) => n !== i))}
          >
            Supprimer
          </button>
        </div>
      ))}
      <button
        type="button"
        className="secondary full"
        onClick={() => change([...items, create()])}
      >
        Ajouter
      </button>
    </details>
  );
}
const emptyFirewall = (): FirewallSettings => ({
  objects: [],
  policies: [],
  vips: [],
  vpn: [],
  relays: [],
});
export function FortiGateSettings({
  device,
  change,
}: {
  device: Device;
  change: (patch: Partial<Device>) => void;
}) {
  const fw = device.firewall ?? emptyFirewall();
  const set = <K extends keyof FirewallSettings>(
    key: K,
    value: FirewallSettings[K],
  ) => change({ firewall: { ...fw, [key]: value } });
  const first = device.ports[0]?.name ?? "port1";
  const second = device.ports[1]?.name ?? "port2";
  const portNames = device.ports.map((port) => port.name),
    objectNames = ["all", ...fw.objects.map((object) => object.name)],
    destinationNames = [...objectNames, ...fw.vips.map((vip) => vip.name)];
  const service = device.services ?? {};
  const setService = (patch: Partial<typeof service>) =>
    change({ services: { ...service, ...patch } });
  return (
    <section>
      <h3>FortiGate · FortiOS 7.4</h3>
      <p>
        Les zones indiquent le rôle des ports. Les règles utilisent les
        interfaces physiques. Les règles sont évaluées dans l’ordre affiché.
        Tout autre trafic est refusé.
      </p>
      {device.ports.map((p, i) => (
        <label key={p.name}>
          {p.name} · rôle
          <select
            value={p.zone ?? ""}
            onChange={(e) =>
              change({
                ports: device.ports.map((port, n) =>
                  n === i
                    ? {
                        ...port,
                        zone: (e.target.value || undefined) as typeof p.zone,
                      }
                    : port,
                ),
              })
            }
          >
            <option value="">Non défini</option>
            <option value="lan">LAN</option>
            <option value="wan">WAN</option>
            <option value="dmz">DMZ</option>
            <option value="management">Administration</option>
          </select>
        </label>
      ))}
      <Section
        title="Objets réseau"
        items={fw.objects}
        change={(v) => set("objects", v)}
        create={() => ({
          name: `NET${fw.objects.length + 1}`,
          address: "192.168.10.0",
          prefix: 24,
        })}
        fields={[
          { key: "name", label: "Nom" },
          { key: "address", label: "Adresse réseau" },
          { key: "prefix", label: "Préfixe CIDR", number: true },
        ]}
      />
      <Section
        title="Règles de filtrage et NAT"
        items={fw.policies}
        change={(v) => set("policies", v)}
        create={() => ({
          name: `Rule${fw.policies.length + 1}`,
          from: first,
          to: second,
          source: "all",
          destination: "all",
          services: ["HTTPS"],
          action: "accept" as const,
          nat: false,
        })}
        fields={[
          { key: "name", label: "Nom" },
          { key: "from", label: "Port source", options: portNames },
          { key: "to", label: "Port destination", options: portNames },
          { key: "source", label: "Objet source ou all", options: objectNames },
          {
            key: "destination",
            label: "Objet ou VIP destination",
            options: destinationNames,
          },
          {
            key: "services",
            label:
              "Services séparés par des virgules (HTTPS, DNS, HTTP, SSH, PING, NTP, SMTP, RDP, ALL)",
            list: true,
          },
          { key: "action", label: "Action", options: ["accept", "deny"] },
          { key: "nat", label: "NAT source", check: true },
        ]}
      />
      <Section
        title="Publication de ports (VIP)"
        items={fw.vips}
        change={(v) => set("vips", v)}
        create={() => ({
          name: `VIP${fw.vips.length + 1}`,
          externalIp: "",
          mappedIp: "",
          interface: second,
          externalPort: 443,
          mappedPort: 443,
          protocol: "tcp" as const,
        })}
        fields={[
          { key: "name", label: "Nom" },
          { key: "interface", label: "Interface externe", options: portNames },
          { key: "externalIp", label: "IP externe" },
          { key: "mappedIp", label: "IP du serveur" },
          { key: "externalPort", label: "Port externe", number: true },
          { key: "mappedPort", label: "Port interne", number: true },
          { key: "protocol", label: "Protocole", options: ["tcp", "udp"] },
        ]}
      />
      <Section
        title="Relais DHCP"
        items={fw.relays}
        change={(v) => set("relays", v)}
        create={() => ({ interface: first, server: "" })}
        fields={[
          { key: "interface", label: "Interface cliente" },
          { key: "server", label: "IP du serveur DHCP" },
        ]}
      />
      <Section
        title="VPN IPsec à configurer dans FortiOS"
        items={fw.vpn}
        change={(v) => set("vpn", v)}
        create={() => ({
          name: `VPN${fw.vpn.length + 1}`,
          interface: second,
          remoteGateway: "",
          localNetwork: "192.168.10.0",
          localPrefix: 24,
          remoteNetwork: "",
          remotePrefix: 24,
        })}
        fields={[
          { key: "name", label: "Nom" },
          { key: "interface", label: "Interface WAN" },
          { key: "remoteGateway", label: "IP du pair" },
          { key: "localNetwork", label: "Réseau local" },
          { key: "localPrefix", label: "Préfixe local", number: true },
          { key: "remoteNetwork", label: "Réseau distant" },
          { key: "remotePrefix", label: "Préfixe distant", number: true },
        ]}
      />
      <details className="settings-section">
        <summary>Services de gestion</summary>
        <label className="check">
          <input
            type="checkbox"
            checked={!!service.ntp}
            onChange={(e) =>
              setService({
                ntp: e.target.checked ? { servers: [""] } : undefined,
              })
            }
          />
          Synchronisation NTP
        </label>
        {service.ntp?.servers.map((server, i) => (
          <label key={i}>
            Serveur NTP {i + 1}
            <input
              value={server}
              onChange={(e) =>
                setService({
                  ntp: {
                    servers: service.ntp!.servers.map((s, n) =>
                      n === i ? e.target.value : s,
                    ),
                  },
                })
              }
            />
          </label>
        ))}
        {service.ntp && service.ntp.servers.length < 3 && (
          <button
            type="button"
            className="secondary"
            onClick={() =>
              setService({ ntp: { servers: [...service.ntp!.servers, ""] } })
            }
          >
            Ajouter un serveur NTP
          </button>
        )}
        {service.ntp && service.ntp.servers.length > 1 && (
          <button
            type="button"
            className="secondary"
            onClick={() =>
              setService({
                ntp: { servers: service.ntp!.servers.slice(0, -1) },
              })
            }
          >
            Retirer le dernier serveur NTP
          </button>
        )}
        <label className="check">
          <input
            type="checkbox"
            checked={!!service.syslog}
            onChange={(e) =>
              setService({
                syslog: e.target.checked ? { destination: "" } : undefined,
              })
            }
          />
          Envoi Syslog
        </label>
        {service.syslog && (
          <label>
            IP du serveur Syslog
            <input
              value={service.syslog.destination}
              onChange={(e) =>
                setService({ syslog: { destination: e.target.value } })
              }
            />
          </label>
        )}
        <label className="check">
          <input
            type="checkbox"
            checked={!!service.snmp}
            onChange={(e) =>
              setService({
                snmp: e.target.checked
                  ? { manager: "", username: "Monitor" }
                  : undefined,
              })
            }
          />
          SNMPv3 guidé
        </label>
        {service.snmp && (
          <>
            <label>
              IP du gestionnaire
              <input
                value={service.snmp.manager}
                onChange={(e) =>
                  setService({
                    snmp: { ...service.snmp!, manager: e.target.value },
                  })
                }
              />
            </label>
            <label>
              Utilisateur SNMP
              <input
                value={service.snmp.username}
                onChange={(e) =>
                  setService({
                    snmp: { ...service.snmp!, username: e.target.value },
                  })
                }
              />
            </label>
            <p>
              Configurez les secrets directement dans FortiOS avec les
              instructions de génération.
            </p>
          </>
        )}
      </details>
      <p>
        Le VPN demande une configuration manuelle dans FortiOS. Ne saisissez
        aucune clé dans cet outil.
      </p>
    </section>
  );
}
