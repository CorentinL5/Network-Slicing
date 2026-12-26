import { useLanguage } from "../i18n/Language";
import type { Device, FirewallSettings } from "../network/model";
import { fortigateSdwanCandidate, fortigateSdwanProcedure, fortigateVpnProcedure } from "../vendors/fortigate";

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
  const { t } = useLanguage();
  function update(index: number, key: keyof T, value: unknown) {
    change(
      items.map((item, i) => (i === index ? { ...item, [key]: value } : item)),
    );
  }
  return (
    <details className="settings-section">
      <summary>
        {t(title)} ({items.length})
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
                    {t(field.label)}
                  </label>
                );
              if (field.options)
                return (
                  <label key={String(field.key)}>
                    {t(field.label)}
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
                  {t(field.label)}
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
          >{t("Supprimer")}</button>
        </div>
      ))}
      <button
        type="button"
        className="secondary full"
        onClick={() => change([...items, create()])}
      >{t("Ajouter")}</button>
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
  const { t } = useLanguage();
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
  const wans = device.ports.filter(p => p.enabled && p.address && p.zone === "wan");
  let sdwanCandidate: string | undefined;
  let sdwanError: string | undefined;
  if (fw.sdwan) {
    try { sdwanCandidate = fortigateSdwanCandidate(device); }
    catch (error) { sdwanError = (error as Error).message; }
  }
  const setService = (patch: Partial<typeof service>) =>
    change({ services: { ...service, ...patch } });
  return (
    <section>
      <h3>{t("FortiGate · FortiOS 7.4")}</h3>
      <p>{t("Les zones indiquent le rôle des ports. Les règles utilisent les interfaces physiques. Les règles sont évaluées dans l’ordre affiché. Tout autre trafic est refusé.")}</p>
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
            <option value="">{t("Non défini")}</option>
            <option value="lan">{t("LAN")}</option>
            <option value="wan">{t("WAN")}</option>
            <option value="dmz">{t("DMZ")}</option>
            <option value="management">{t("Administration")}</option>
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
      {fw.vpn.map((vpn, index) => <details className="settings-section" key={`${vpn.name}-traffic-${index}`}>
        <summary>{vpn.name} · {t("Profil de trafic simulé")}</summary>
        <p>{t("Déclarez les règles et routes prévues. Configurez et vérifiez ces éléments sur FortiOS avant la mise en service.")}</p>
        {!vpn.traffic && <button type="button" onClick={() => set("vpn", fw.vpn.map((v, i) => i === index ? {
          ...v, traffic: { services: ["PING"], outbound: false, inbound: false, route: false, blackhole: true }
        } : v))}>{t("Déclarer le profil")}</button>}
        {vpn.traffic && <div className="settings-grid">
          <label>{t("Services autorisés (séparés par des virgules)")}
            <input value={vpn.traffic.services.join(", ")} onChange={e => set("vpn", fw.vpn.map((v, i) => i === index && v.traffic ? {
              ...v, traffic: { ...v.traffic, services: e.target.value.split(",").map(s => s.trim().toUpperCase()) }
            } : v))}/>
          </label>
          {([
            ["outbound", "Règle LAN vers tunnel"],
            ["inbound", "Règle tunnel vers LAN"],
            ["route", "Route vers le réseau distant via le tunnel"],
            ["blackhole", "Route de rejet de secours"],
          ] as const).map(([field, label]) => <label className="check" key={field}>
            <input type="checkbox" checked={vpn.traffic![field]} onChange={e => set("vpn", fw.vpn.map((v, i) =>
              i === index && v.traffic ? { ...v, traffic: { ...v.traffic, [field]: e.target.checked } } : v))}/>
            {t(label)}
          </label>)}
        </div>}
      </details>)}
      {fw.vpn.length > 0 && <details className="settings-section">
        <summary>{t("Mise en service IPsec sur les deux sites")}</summary>
        {fw.vpn.map(v => <p key={v.name}>{v.name} · {v.interface} · {v.remoteGateway || "?"} · {v.localNetwork}/{v.localPrefix} ↔ {v.remoteNetwork || "?"}/{v.remotePrefix}</p>)}
        <ol>{fortigateVpnProcedure.map((step, i) => <li key={i}>{t(step)}</li>)}</ol>
      </details>}
      {(wans.length >= 2 || fw.sdwan) && <details className="settings-section">
        <summary>{t("Guide SD-WAN multi-WAN")}</summary>
        <p>{wans.map(p => `${p.name} (${p.address}/${p.prefix})`).join(" · ")}</p>
        <p>{t("Le script conserve les routes et règles physiques. Adaptez-les avant la migration vers SD-WAN.")}</p>
        <label className="check">
          <input type="checkbox" checked={!!fw.sdwan} onChange={event => set("sdwan", event.target.checked ? {
            members: wans.slice(0, 2).map((port, index) => ({ interface: port.name, gateway: "", priority: index + 1 })),
            probeTarget: "", latencyMs: 150, lossPercent: 5,
          } : undefined)} />
          {t("Préparer un plan SD-WAN")}
        </label>
        {fw.sdwan && <>
          <Section title="Membres SD-WAN" items={fw.sdwan.members}
            change={members => set("sdwan", { ...fw.sdwan!, members })}
            create={() => ({ interface: wans.find(p => !fw.sdwan!.members.some(m => m.interface === p.name))?.name ?? "", gateway: "", priority: fw.sdwan!.members.length + 1 })}
            fields={[
              { key: "interface", label: "Interface WAN", options: wans.map(p => p.name) },
              { key: "gateway", label: "Passerelle WAN" },
              { key: "priority", label: "Priorité", number: true },
            ]} />
          <label>{t("Cible de contrôle ICMP")}<input value={fw.sdwan.probeTarget}
            onChange={event => set("sdwan", { ...fw.sdwan!, probeTarget: event.target.value })} /></label>
          <label>{t("Latence maximale (ms)")}<input type="number" min={1} max={60000} value={fw.sdwan.latencyMs}
            onChange={event => set("sdwan", { ...fw.sdwan!, latencyMs: Number(event.target.value) })} /></label>
          <label>{t("Perte maximale (%)")}<input type="number" min={0} max={100} value={fw.sdwan.lossPercent}
            onChange={event => set("sdwan", { ...fw.sdwan!, lossPercent: Number(event.target.value) })} /></label>
          {sdwanError && <p className="error" role="alert">{sdwanError}</p>}
          {sdwanCandidate && <details><summary>{t("Aperçu CLI SD-WAN")}</summary>
            <p>{t("Candidat pour une configuration neuve. Vérifiez les identifiants, les routes et les politiques avant application.")}</p>
            <pre>{sdwanCandidate}</pre>
          </details>}
          <p>{t("La priorité la plus faible est préférée. Vérifiez la cible depuis chaque lien.")}</p>
        </>}
        <ol>{fortigateSdwanProcedure.map((step, i) => <li key={i}>{t(step)}</li>)}</ol>
      </details>}
      <details className="settings-section">
        <summary>{t("Services de gestion")}</summary>
        <label className="check">
          <input
            type="checkbox"
            checked={!!service.ntp}
            onChange={(e) =>
              setService({
                ntp: e.target.checked ? { servers: [""] } : undefined,
              })
            }
          />{t("Synchronisation NTP")}</label>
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
          >{t("Ajouter un serveur NTP")}</button>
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
          >{t("Retirer le dernier serveur NTP")}</button>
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
          />{t("Envoi Syslog")}</label>
        {service.syslog && (
          <label>{t("IP du serveur Syslog")}<input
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
          />{t("SNMPv3 guidé")}</label>
        {service.snmp && (
          <>
            <label>{t("IP du gestionnaire")}<input
                value={service.snmp.manager}
                onChange={(e) =>
                  setService({
                    snmp: { ...service.snmp!, manager: e.target.value },
                  })
                }
              />
            </label>
            <label>{t("Utilisateur SNMP")}<input
                value={service.snmp.username}
                onChange={(e) =>
                  setService({
                    snmp: { ...service.snmp!, username: e.target.value },
                  })
                }
              />
            </label>
            <p>{t("Configurez les secrets directement dans FortiOS avec les instructions de génération.")}</p>
          </>
        )}
      </details>
      <p>{t("Le VPN demande une configuration manuelle dans FortiOS. Ne saisissez aucune clé dans cet outil.")}</p>
    </section>
  );
}
