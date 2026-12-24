import { useState } from "react";
import type { Device, ServerServices } from "../network/model";

function ListField({
  title,
  value,
  set,
}: {
  title: string;
  value: string[];
  set: (v: string[]) => void;
}) {
  const [text, setText] = useState(value.join(", "));
  return (
    <label>
      {title}
      <input
        value={text}
        placeholder="Séparez par des virgules"
        onChange={(e) => {
          setText(e.target.value);
          set(
            e.target.value
              .split(",")
              .map((x) => x.trim())
              .filter(Boolean),
          );
        }}
      />
    </label>
  );
}

export function ServerSettings({
  device,
  change,
}: {
  device: Device;
  change: (patch: Partial<Device>) => void;
}) {
  const s: ServerServices = device.services ?? { os: "linux" };
  const update = (patch: Partial<ServerServices>) =>
    change({ services: { ...s, ...patch } });
  const field = (
    title: string,
    value: string,
    set: (v: string) => void,
    hint?: string,
  ) => (
    <label>
      {title}
      <input
        value={value}
        placeholder={hint}
        onChange={(e) => set(e.target.value)}
      />
    </label>
  );
  const list = (title: string, value: string[], set: (v: string[]) => void) => (
    <ListField
      key={device.hostname + title}
      title={title}
      value={value}
      set={set}
    />
  );
  return (
    <section className="settings-section">
      <h3>Services du serveur</h3>
      <p>
        Activez les services utiles. Les scripts sont à vérifier et à exécuter
        sur le serveur cible.
      </p>
      <label>
        Système
        <select
          disabled={device.kind === "nas"}
          value={s.os ?? "linux"}
          onChange={(e) => {
            const os = e.target.value as ServerServices["os"];
            const model =
              os === "windows2022"
                ? "Windows Server 2022"
                : os === "windows2025"
                  ? "Windows Server 2025"
                  : "Debian Linux";
            change({
              model,
              services: { ...s, os, ad: os === "linux" ? undefined : s.ad },
            });
          }}
        >
          <option value="linux">Debian Linux</option>
          <option value="windows2022">Windows Server 2022</option>
          <option value="windows2025">Windows Server 2025</option>
        </select>
      </label>
      <label>
        <input
          type="checkbox"
          checked={!!s.dhcp}
          onChange={(e) => update({ dhcp: e.target.checked })}
        />{" "}
        DHCP — distribuer les adresses IP (plages dans les paramètres réseau)
      </label>
      <label>
        <input
          type="checkbox"
          checked={!!s.dns}
          onChange={(e) =>
            update({
              dns: e.target.checked
                ? { zone: "", forwarders: [], records: [] }
                : undefined,
            })
          }
        />{" "}
        DNS — associer les noms aux adresses
      </label>
      {s.dns && (
        <div>
          {field(
            "Zone DNS",
            s.dns.zone,
            (zone) => update({ dns: { ...s.dns!, zone } }),
            "entreprise.example",
          )}
          {list("Serveurs DNS de transfert", s.dns.forwarders, (forwarders) =>
            update({ dns: { ...s.dns!, forwarders } }),
          )}
          {s.dns.records.map((r, i) => (
            <div key={i}>
              {field("Nom de l’hôte", r.name, (name) =>
                update({
                  dns: {
                    ...s.dns!,
                    records: s.dns!.records.map((v, j) =>
                      j === i ? { ...v, name } : v,
                    ),
                  },
                }),
              )}
              {field("Adresse IPv4", r.address, (address) =>
                update({
                  dns: {
                    ...s.dns!,
                    records: s.dns!.records.map((v, j) =>
                      j === i ? { ...v, address } : v,
                    ),
                  },
                }),
              )}
              <button
                type="button"
                onClick={() =>
                  update({
                    dns: {
                      ...s.dns!,
                      records: s.dns!.records.filter((_, j) => j !== i),
                    },
                  })
                }
              >
                Retirer
              </button>
            </div>
          ))}
          <button
            type="button"
            onClick={() =>
              update({
                dns: {
                  ...s.dns!,
                  records: [...s.dns!.records, { name: "", address: "" }],
                },
              })
            }
          >
            Ajouter un enregistrement
          </button>
        </div>
      )}
      {s.os !== "linux" && (
        <>
          <label>
            <input
              type="checkbox"
              checked={!!s.ad}
              onChange={(e) =>
                update({
                  ad: e.target.checked
                    ? { domain: "", netbios: "" }
                    : undefined,
                })
              }
            />{" "}
            Active Directory — créer une forêt
          </label>
          {s.ad && (
            <>
              {field(
                "Domaine AD",
                s.ad.domain,
                (domain) => update({ ad: { ...s.ad!, domain } }),
                "entreprise.example",
              )}
              {field("Nom NetBIOS", s.ad.netbios, (netbios) =>
                update({ ad: { ...s.ad!, netbios } }),
              )}
            </>
          )}
        </>
      )}
      <label>
        <input
          type="checkbox"
          checked={!!s.radius}
          onChange={(e) =>
            update({
              radius: e.target.checked ? { group: "", clients: [] } : undefined,
            })
          }
        />{" "}
        RADIUS — contrôler les accès
      </label>
      {s.radius && (
        <>
          {field("Groupe autorisé", s.radius.group, (group) =>
            update({ radius: { ...s.radius!, group } }),
          )}
          {s.radius.clients.map((c, i) => (
            <div key={i}>
              {field("Nom du client", c.name, (name) =>
                update({
                  radius: {
                    ...s.radius!,
                    clients: s.radius!.clients.map((v, j) =>
                      j === i ? { ...v, name } : v,
                    ),
                  },
                }),
              )}
              {field("IPv4 du client", c.address, (address) =>
                update({
                  radius: {
                    ...s.radius!,
                    clients: s.radius!.clients.map((v, j) =>
                      j === i ? { ...v, address } : v,
                    ),
                  },
                }),
              )}
              <button
                type="button"
                onClick={() =>
                  update({
                    radius: {
                      ...s.radius!,
                      clients: s.radius!.clients.filter((_, j) => j !== i),
                    },
                  })
                }
              >
                Retirer
              </button>
            </div>
          ))}
          <button
            type="button"
            onClick={() =>
              update({
                radius: {
                  ...s.radius!,
                  clients: [...s.radius!.clients, { name: "", address: "" }],
                },
              })
            }
          >
            Ajouter un client
          </button>
        </>
      )}
      <label>
        <input
          type="checkbox"
          checked={!!s.ntp}
          onChange={(e) =>
            update({ ntp: e.target.checked ? { servers: [] } : undefined })
          }
        />{" "}
        NTP — synchroniser l’heure
      </label>
      {s.ntp &&
        list("Serveurs NTP", s.ntp.servers, (servers) =>
          update({ ntp: { servers } }),
        )}
      <label>
        <input
          type="checkbox"
          checked={!!s.snmp}
          onChange={(e) =>
            update({
              snmp: e.target.checked
                ? { manager: "", username: "" }
                : undefined,
            })
          }
        />{" "}
        SNMPv3 — supervision
      </label>
      {s.snmp && (
        <>
          {field("IPv4 du gestionnaire", s.snmp.manager, (manager) =>
            update({ snmp: { ...s.snmp!, manager } }),
          )}
          {field("Utilisateur SNMP", s.snmp.username, (username) =>
            update({ snmp: { ...s.snmp!, username } }),
          )}
        </>
      )}
      <label>
        <input
          type="checkbox"
          checked={!!s.syslog}
          onChange={(e) =>
            update({
              syslog: e.target.checked ? { destination: "" } : undefined,
            })
          }
        />{" "}
        Syslog — centraliser les journaux
      </label>
      {s.syslog &&
        field("IPv4 du collecteur", s.syslog.destination, (destination) =>
          update({ syslog: { destination } }),
        )}
    </section>
  );
}
